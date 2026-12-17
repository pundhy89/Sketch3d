import * as THREE from 'three';
import { autoCorrectStroke, PLANE_BASES } from './autocorrect';
import {
  buildStrokeGeometry,
  computeCoplanarLayerIndex,
  computeStrokeLengthMeters,
  computeStrokeVolumeCubicMeters,
} from './geometry';
import { buildLoftSurface } from './loft';
import { computeSmartPaintRegion } from './paintFill';
import type {
  AxisLock,
  BrushStyle,
  GuideShape,
  LayerItem,
  MirrorAxis,
  PlaneType,
  Point4,
  SelectionFootnoteInfo,
  SnapCandidate,
  StrokeData,
  ThemeMode,
  ToolType,
  TransformMode,
  UndoAction,
  UnitType,
  ViewPreset,
} from './types';

const STORAGE_KEY = 'sketch3d.v1';
const SELECT_TINT = new THREE.Color(0xff6b35);
const LOFT_TINT = new THREE.Color(0x38bdf8);
const PERSP_CAM = { theta: 0.75, phi: 1.12 };
const DRAW_TOOLS: ToolType[] = ['pen', 'fill'];
const GRID_SNAP_STEP = 0.5;

export interface MarqueeRect {
  visible: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface EngineSnapshot {
  tool: ToolType;
  plane: PlaneType;
  activeView: ViewPreset;
  guideShape: GuideShape;
  brushStyle: BrushStyle;
  theme: ThemeMode;
  mirrorEnabled: boolean;
  mirrorAxis: MirrorAxis;
  loftQueueCount: number;
  offset: number;
  color: string;
  size: number;
  showPlane: boolean;
  snap: boolean;
  snapToGrid: boolean;
  autoCorrect: boolean;
  deep: boolean;
  xf: TransformMode;
  axis: AxisLock;
  unit: UnitType;
  canUndo: boolean;
  canRedo: boolean;
  hasStrokes: boolean;
  selectedCount: number;
  selectedGroupCount: number;
  selectedColor: string | null;
  layers: LayerItem[];
  activeLayerId: string;
  footnote: SelectionFootnoteInfo | null;
  snapDot: { sx: number; sy: number; kind: 'v' | 'e' | 'g' } | null;
  marquee: MarqueeRect;
  toast: { text: string; key: number } | null;
  contextLost: boolean;
}

interface ActiveStroke {
  s: StrokeData;
  mesh: THREE.Mesh;
  n: THREE.Vector3;
  w: number;
  id: number;
  type: string;
  lastX: number;
  lastY: number;
  dirty: boolean;
  startSnapped: boolean;
  endSnapped: boolean;
}

interface ActiveTransform {
  mode: Exclude<TransformMode, null>;
  axis: AxisLock;
  x0: number;
  y0: number;
  pivot: THREE.Vector3;
  snap: Array<{ s: StrokeData; pts: Point4[] }>;
  targets: THREE.Vector3[];
  ends: THREE.Vector3[];
  moved: boolean;
}

interface FlyAnim {
  t0: number;
  dur: number;
  th0: number;
  ph0: number;
  r0: number;
  tg0: THREE.Vector3;
  dth: number;
  ph1: number;
  r1: number;
  tg1: THREE.Vector3;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ptToV3 = (p: Point4) => new THREE.Vector3(p[0], p[1], p[2]);

function smoothPenPts(pts: Point4[]): Point4[] {
  if (pts.length < 4) return pts;
  const out: Point4[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    out.push([
      a[0] * 0.75 + b[0] * 0.25,
      a[1] * 0.75 + b[1] * 0.25,
      a[2] * 0.75 + b[2] * 0.25,
      a[3] * 0.75 + b[3] * 0.25,
    ]);
    out.push([
      a[0] * 0.25 + b[0] * 0.75,
      a[1] * 0.25 + b[1] * 0.75,
      a[2] * 0.25 + b[2] * 0.75,
      a[3] * 0.25 + b[3] * 0.75,
    ]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function pointSegDist2D(px: number, py: number, a: [number, number, number], b: [number, number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function pointInPoly2D(px: number, py: number, poly: Array<[number, number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > py !== b[1] > py && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

function hitDistStroke2D(
  stroke: StrokeData,
  px: number,
  py: number,
  screenPts: Array<[number, number, number]>
): number {
  const n = screenPts.length;
  if (!n) return Infinity;
  if (n === 1) return Math.hypot(screenPts[0][0] - px, screenPts[0][1] - py);
  let best = Infinity;
  const isClosed = stroke.kind === 'fill' || Boolean(stroke.closed);
  const segs = isClosed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = screenPts[i];
    const b = screenPts[(i + 1) % n];
    if (a[2] >= 1 || b[2] >= 1) continue;
    best = Math.min(best, pointSegDist2D(px, py, a, b));
  }
  return best;
}

function mirrorPoint4(p: Point4, axis: MirrorAxis): Point4 {
  if (axis === 'x') return [-p[0], p[1], p[2], p[3]];
  if (axis === 'y') return [p[0], -p[1], p[2], p[3]];
  return [p[0], p[1], -p[2], p[3]];
}

export class SketchEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private camState = {
    target: new THREE.Vector3(0, 0, 0),
    theta: 0,
    phi: Math.PI / 2,
    radius: 8,
  };
  private viewWidth = 1;
  private viewHeight = 1;
  private needsRender = true;
  private rafId = 0;
  private saveTimer = 0;
  private toastSeq = 0;
  private toastTimer = 0;
  private contextLost = false;

  // Scene helpers & Feather 3D Guides
  private planeGroup: THREE.Group;
  private flatGuideGroup: THREE.Group;
  private flatFillMesh: THREE.Mesh;
  private flatGrid: THREE.GridHelper;
  private flatBorder: THREE.LineSegments;

  private cylinderGuideGroup: THREE.Group;
  private cylinderSurfaceMesh: THREE.Mesh;
  private cylinderWireMesh: THREE.LineSegments;
  private cylinderHitMesh: THREE.Mesh;

  private sphereGuideGroup: THREE.Group;
  private sphereSurfaceMesh: THREE.Mesh;
  private sphereWireMesh: THREE.LineSegments;
  private sphereHitMesh: THREE.Mesh;

  private originMarkerGroup: THREE.Group;

  private mirrorGroup: THREE.Group;
  private mirrorFillMesh: THREE.Mesh;
  private mirrorBorder: THREE.LineSegments;

  private boxHelper: THREE.Box3Helper;
  private axisGroup: THREE.Group;
  private axisLines: Record<'x' | 'y' | 'z', THREE.Line>;

  // Data state
  private tool: ToolType = 'pen';
  private plane: PlaneType = 'front';
  private activeView: ViewPreset = 'front';
  private guideShape: GuideShape = 'plane';
  private brushStyle: BrushStyle = 'tube';
  private theme: ThemeMode = 'dark';
  private mirrorEnabled = false;
  private mirrorAxis: MirrorAxis = 'x';
  private offsets: Record<PlaneType, number> = { front: 0, side: 0, top: 0 };
  private color = '#f2f3f6';
  private size = 0.065;
  private showPlane = true;
  private snap = true;
  private snapR = 18;
  private snapToGrid = false;
  private autoCorrect = true;
  private deep = false;
  private xf: TransformMode = null;
  private axis: AxisLock = null;
  private unit: UnitType = 'cm';

  private layers: LayerItem[] = [{ id: 'layer-1', name: 'Layer 1', visible: true }];
  private activeLayerId = 'layer-1';
  private nextLayerNum = 2;

  private strokes: StrokeData[] = [];
  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private nextId = 1;
  private nextGroup = 1;

  private selected = new Set<StrokeData>();
  private loftQueue: StrokeData[] = [];
  private meshMap = new Map<number, THREE.Mesh>();
  private dirtyMeshes = new Set<StrokeData>();

  // Raycaster & scratch vectors
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private scratchV3 = new THREE.Vector3();

  // Active interactions
  private activeStroke: ActiveStroke | null = null;
  private activeTransform: ActiveTransform | null = null;
  private flyAnim: FlyAnim | null = null;
  private pointers = new Map<number, { x: number; y: number; btn: number }>();
  private pinchStart: { x: number; y: number; d: number } | null = null;
  private eraseBatch: StrokeData[] | null = null;
  private selectSession: { x0: number; y0: number; moved: boolean; id: number } | null = null;
  private handTapCandidate: { x0: number; y0: number; moved: boolean; id: number } | null = null;

  private snapDot: { sx: number; sy: number; kind: 'v' | 'e' | 'g' } | null = null;
  private marquee: MarqueeRect = { visible: false, left: 0, top: 0, width: 0, height: 0 };
  private toast: { text: string; key: number } | null = null;

  private onChange: (snapshot: EngineSnapshot) => void;

  constructor(canvas: HTMLCanvasElement, onChange: (snapshot: EngineSnapshot) => void) {
    this.canvas = canvas;
    this.onChange = onChange;

    let isSoftwareGl = false;
    try {
      const testGl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (testGl) {
        const dbg = testGl.getExtension('WEBGL_debug_renderer_info');
        const rStr = dbg ? String(testGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
        isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rStr);
      }
    } catch {
      isSoftwareGl = false;
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16171b);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

    // Feather Airbreath 3-point studio lighting
    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    const keyLight = new THREE.DirectionalLight(0xfff9f0, 1.1);
    keyLight.position.set(6, 9, 8);
    const rimLight = new THREE.DirectionalLight(0xc8dcff, 0.55);
    rimLight.position.set(-7, -5, -6);
    this.scene.add(ambient, keyLight, rimLight);

    // 3D Guide root group
    this.planeGroup = new THREE.Group();
    this.scene.add(this.planeGroup);

    // 1. Flat Plane Guide
    this.flatGuideGroup = new THREE.Group();
    this.flatFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 4,
      })
    );
    this.flatFillMesh.renderOrder = 1000;

    this.flatGrid = new THREE.GridHelper(8, 16, 0x626b7a, 0x2d313c);
    this.flatGrid.rotation.x = Math.PI / 2;
    const gridMat = this.flatGrid.material as THREE.LineBasicMaterial;
    gridMat.transparent = true;
    gridMat.opacity = 0.65;
    gridMat.depthWrite = false;
    this.flatGrid.renderOrder = 1001;

    this.flatBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(8, 8)),
      new THREE.LineBasicMaterial({ color: 0xff6b35, transparent: true, opacity: 0.6 })
    );
    this.flatBorder.renderOrder = 1002;
    this.flatGuideGroup.add(this.flatFillMesh, this.flatGrid, this.flatBorder);

    // 2. Cylinder 3D Guide
    this.cylinderGuideGroup = new THREE.Group();
    const cylGeom = new THREE.CylinderGeometry(2.0, 2.0, 5.2, 42, 1, true);
    this.cylinderSurfaceMesh = new THREE.Mesh(
      cylGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.cylinderSurfaceMesh.renderOrder = 1000;

    const cylWireGeom = new THREE.WireframeGeometry(new THREE.CylinderGeometry(2.004, 2.004, 5.2, 18, 6, true));
    this.cylinderWireMesh = new THREE.LineSegments(
      cylWireGeom,
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.42, depthWrite: false })
    );
    this.cylinderWireMesh.renderOrder = 1001;

    this.cylinderHitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(2.0, 2.0, 5.2, 48, 1, true),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    this.cylinderGuideGroup.add(this.cylinderSurfaceMesh, this.cylinderWireMesh, this.cylinderHitMesh);

    // 3. Sphere 3D Guide
    this.sphereGuideGroup = new THREE.Group();
    const sphGeom = new THREE.SphereGeometry(2.2, 36, 24);
    this.sphereSurfaceMesh = new THREE.Mesh(
      sphGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.sphereSurfaceMesh.renderOrder = 1000;

    const sphWireGeom = new THREE.WireframeGeometry(new THREE.SphereGeometry(2.205, 18, 12));
    this.sphereWireMesh = new THREE.LineSegments(
      sphWireGeom,
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.42, depthWrite: false })
    );
    this.sphereWireMesh.renderOrder = 1001;

    this.sphereHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 40, 28),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    this.sphereGuideGroup.add(this.sphereSurfaceMesh, this.sphereWireMesh, this.sphereHitMesh);

    // Feather signature orange origin marker on 3D Guide
    this.originMarkerGroup = new THREE.Group();
    const originDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff6b35, depthTest: false })
    );
    originDot.renderOrder = 1005;
    const originRing = new THREE.Mesh(
      new THREE.RingGeometry(0.095, 0.125, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff6b35,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthTest: false,
      })
    );
    originRing.renderOrder = 1005;
    this.originMarkerGroup.add(originDot, originRing);

    this.planeGroup.add(
      this.flatGuideGroup,
      this.cylinderGuideGroup,
      this.sphereGuideGroup,
      this.originMarkerGroup
    );

    // Live Mirror symmetry plane indicator
    this.mirrorGroup = new THREE.Group();
    this.mirrorFillMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.mirrorFillMesh.renderOrder = 995;
    this.mirrorBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(8, 8)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 })
    );
    this.mirrorBorder.renderOrder = 996;
    this.mirrorGroup.add(this.mirrorFillMesh, this.mirrorBorder);
    this.mirrorGroup.visible = false;
    this.scene.add(this.mirrorGroup);

    // Selection bounding box
    this.boxHelper = new THREE.Box3Helper(
      new THREE.Box3(v3(-1, -1, -1), v3(1, 1, 1)),
      0xff6b35
    );
    const boxMat = this.boxHelper.material as THREE.LineBasicMaterial;
    boxMat.depthTest = false;
    boxMat.transparent = true;
    this.boxHelper.renderOrder = 3000;
    this.boxHelper.visible = false;
    this.scene.add(this.boxHelper);

    // Transform axes gizmo
    this.axisGroup = new THREE.Group();
    const axisColors: Record<'x' | 'y' | 'z', number> = {
      x: 0xe03b3b,
      y: 0x2fa84f,
      z: 0x2f6fe0,
    };
    const axesRec = {} as Record<'x' | 'y' | 'z', THREE.Line>;
    for (const ax of ['x', 'y', 'z'] as const) {
      const dir = ax === 'x' ? v3(1, 0, 0) : ax === 'y' ? v3(0, 1, 0) : v3(0, 0, 1);
      const geom = new THREE.BufferGeometry().setFromPoints([
        dir.clone().multiplyScalar(-1.5),
        dir.clone().multiplyScalar(1.5),
      ]);
      const line = new THREE.Line(
        geom,
        new THREE.LineBasicMaterial({
          color: axisColors[ax],
          depthTest: false,
          transparent: true,
        })
      );
      line.renderOrder = 3001;
      this.axisGroup.add(line);
      axesRec[ax] = line;
    }
    this.axisLines = axesRec;
    this.axisGroup.visible = false;
    this.scene.add(this.axisGroup);

    this.loadFromStorage();
    this.syncThemeVisuals();
    this.resize();
    this.setPlane('front', false);
    this.syncMirrorVisuals();
    this.camState.theta = PLANE_BASES.front.cam.theta;
    this.camState.phi = PLANE_BASES.front.cam.phi;
    this.syncCamera();
    this.bindEvents();
    this.emit();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private bindEvents() {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    window.addEventListener('resize', this.resize);
    window.addEventListener('pagehide', this.persistNow);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('keydown', this.onKeyDown);
  }

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.saveTimer);
    window.clearTimeout(this.toastTimer);

    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pagehide', this.persistNow);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('keydown', this.onKeyDown);

    for (const mesh of this.meshMap.values()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.meshMap.clear();
    const disposeGroup = (group: THREE.Object3D) => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    };
    disposeGroup(this.planeGroup);
    disposeGroup(this.mirrorGroup);
    this.boxHelper.dispose();
    for (const ax of ['x', 'y', 'z'] as const) {
      this.axisLines[ax].geometry.dispose();
      (this.axisLines[ax].material as THREE.Material).dispose();
    }
    this.renderer.dispose();
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.emit();
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.needsRender = true;
    this.emit();
  };

  private onContextMenu = (e: Event) => e.preventDefault();

  private onVisibilityChange = () => {
    if (document.hidden) this.persistNow();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.tool === 'select') {
      this.deleteSelected();
    }
  };

  public resize = () => {
    this.viewWidth = window.innerWidth;
    this.viewHeight = window.innerHeight;
    this.renderer.setSize(this.viewWidth, this.viewHeight, false);
    this.camera.aspect = this.viewWidth / Math.max(1, this.viewHeight);
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  };

  private loop = (now: number) => {
    this.stepFly(now);
    this.flushActiveStrokeGeometry();
    this.flushDirtyMeshes();
    if (this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private syncCamera() {
    const sinPhi = Math.sin(this.camState.phi);
    this.camera.position.set(
      this.camState.target.x + this.camState.radius * sinPhi * Math.sin(this.camState.theta),
      this.camState.target.y + this.camState.radius * Math.cos(this.camState.phi),
      this.camState.target.z + this.camState.radius * sinPhi * Math.cos(this.camState.theta)
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camState.target);
    this.camera.updateMatrixWorld();
    this.needsRender = true;
  }

  public orbitDelta(dx: number, dy: number) {
    this.camState.theta -= dx * 0.0085;
    this.camState.phi = clamp(this.camState.phi - dy * 0.0085, 0.01, Math.PI - 0.01);
    this.flyAnim = null;
    this.syncCamera();
  }

  private panDelta(dx: number, dy: number) {
    const scale =
      (2 * this.camState.radius * Math.tan((this.camera.fov * Math.PI) / 360)) /
      Math.max(1, this.viewHeight);
    const right = v3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = v3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.camState.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
    this.camState.target.clamp(v3(-12, -12, -12), v3(12, 12, 12));
    this.flyAnim = null;
    this.syncCamera();
  }

  private zoomBy(factor: number) {
    this.camState.radius = clamp(this.camState.radius / factor, 2, 30);
    this.flyAnim = null;
    this.syncCamera();
  }

  public flyTo(theta: number, phi: number, radius: number, target?: THREE.Vector3) {
    const dth =
      (((theta - this.camState.theta + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) -
      Math.PI;
    this.flyAnim = {
      t0: performance.now(),
      dur: 320,
      th0: this.camState.theta,
      ph0: this.camState.phi,
      r0: this.camState.radius,
      tg0: this.camState.target.clone(),
      dth,
      ph1: phi,
      r1: radius,
      tg1: target || this.camState.target.clone(),
    };
  }

  private stepFly(now: number) {
    if (!this.flyAnim) return;
    const t = clamp((now - this.flyAnim.t0) / this.flyAnim.dur, 0, 1);
    const e = 1 - Math.pow(1 - t, 3);
    this.camState.theta = this.flyAnim.th0 + this.flyAnim.dth * e;
    this.camState.phi = this.flyAnim.ph0 + (this.flyAnim.ph1 - this.flyAnim.ph0) * e;
    this.camState.radius = this.flyAnim.r0 + (this.flyAnim.r1 - this.flyAnim.r0) * e;
    this.camState.target.lerpVectors(this.flyAnim.tg0, this.flyAnim.tg1, e);
    this.syncCamera();
    if (t >= 1) this.flyAnim = null;
  }

  private syncThemeVisuals() {
    document.documentElement.setAttribute('data-theme', this.theme);
    const isDark = this.theme === 'dark';

    this.scene.background = new THREE.Color(isDark ? 0x16171b : 0xf3eee4);

    // Flat plane fill & grid
    const flatFillMat = this.flatFillMesh.material as THREE.MeshBasicMaterial;
    flatFillMat.color.setHex(isDark ? 0xffffff : 0xffffff);
    flatFillMat.opacity = isDark ? 0.05 : 0.28;

    const colorsAttr = this.flatGrid.geometry.getAttribute('color');
    // Rebuild GridHelper if colors differ between themes for crisp lines
    if (colorsAttr) {
      this.flatGrid.dispose();
      this.flatGuideGroup.remove(this.flatGrid);
      this.flatGrid = new THREE.GridHelper(
        8,
        16,
        isDark ? 0x525a6a : 0xb5af98,
        isDark ? 0x2a2e38 : 0xd6d1c5
      );
      this.flatGrid.rotation.x = Math.PI / 2;
      const gMat = this.flatGrid.material as THREE.LineBasicMaterial;
      gMat.transparent = true;
      gMat.opacity = isDark ? 0.72 : 0.58;
      gMat.depthWrite = false;
      this.flatGrid.renderOrder = 1001;
      this.flatGuideGroup.add(this.flatGrid);
    }

    (this.cylinderSurfaceMesh.material as THREE.MeshBasicMaterial).opacity = isDark ? 0.08 : 0.14;
    (this.sphereSurfaceMesh.material as THREE.MeshBasicMaterial).opacity = isDark ? 0.08 : 0.14;
    (this.cylinderWireMesh.material as THREE.LineBasicMaterial).color.setHex(isDark ? 0x718096 : 0x64748b);
    (this.sphereWireMesh.material as THREE.LineBasicMaterial).color.setHex(isDark ? 0x718096 : 0x64748b);

    this.needsRender = true;
  }

  private syncPlaneVisuals() {
    const b = PLANE_BASES[this.plane];
    this.planeGroup.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(b.u, b.v, b.n)
    );
    this.planeGroup.position.copy(b.n).multiplyScalar(this.offsets[this.plane]);
    this.planeGroup.visible = true;

    this.flatGuideGroup.visible = this.showPlane && this.guideShape === 'plane';
    this.originMarkerGroup.visible = this.showPlane;

    this.cylinderGuideGroup.visible = this.guideShape === 'cylinder';
    this.cylinderSurfaceMesh.visible = this.showPlane;
    this.cylinderWireMesh.visible = this.showPlane;

    this.sphereGuideGroup.visible = this.guideShape === 'sphere';
    this.sphereSurfaceMesh.visible = this.showPlane;
    this.sphereWireMesh.visible = this.showPlane;

    this.planeGroup.updateMatrixWorld(true);
    this.needsRender = true;
  }

  private syncMirrorVisuals() {
    this.mirrorGroup.visible = this.mirrorEnabled;
    if (this.mirrorAxis === 'x') {
      this.mirrorGroup.rotation.set(0, Math.PI / 2, 0);
    } else if (this.mirrorAxis === 'y') {
      this.mirrorGroup.rotation.set(Math.PI / 2, 0, 0);
    } else {
      this.mirrorGroup.rotation.set(0, 0, 0);
    }
    this.needsRender = true;
  }

  // Layer helpers
  private getLayerIndex(layerId: string): number {
    const idx = this.layers.findIndex((l) => l.id === layerId);
    return idx >= 0 ? idx : 0;
  }

  private isLayerVisible(layerId: string): boolean {
    const layer = this.layers.find((l) => l.id === layerId);
    return layer ? layer.visible : true;
  }

  private getStrokeRenderOrder(s: StrokeData): number {
    const layerIdx = this.getLayerIndex(s.layerId);
    return layerIdx * 10000 + s.id;
  }

  private syncLayerMeshes() {
    for (const s of this.strokes) {
      const mesh = this.meshMap.get(s.id);
      if (!mesh) continue;
      const vis = this.isLayerVisible(s.layerId);
      mesh.visible = vis;
      mesh.renderOrder = this.getStrokeRenderOrder(s);
      if (!vis && this.selected.has(s)) {
        this.selected.delete(s);
        this.refreshMeshTint(s);
      }
      if (!vis && this.loftQueue.includes(s)) {
        this.loftQueue = this.loftQueue.filter((item) => item !== s);
        this.refreshMeshTint(s);
      }
    }
    this.updateSelectionBoxes();
    this.needsRender = true;
  }

  private getDisplayColor(s: StrokeData): THREE.Color {
    const c = new THREE.Color(s.color);
    if (this.selected.has(s)) c.lerp(SELECT_TINT, 0.5);
    else if (this.loftQueue.includes(s)) c.lerp(LOFT_TINT, 0.55);
    return c;
  }

  private getEmissiveColor(s: StrokeData): THREE.Color {
    if (this.selected.has(s)) return SELECT_TINT.clone();
    if (this.loftQueue.includes(s)) return LOFT_TINT.clone();
    if (s.brushStyle === 'glow') return new THREE.Color(s.color);
    return new THREE.Color(0x000000);
  }

  private getEmissiveIntensity(s: StrokeData): number {
    if (this.selected.has(s) || this.loftQueue.includes(s)) return 0.35;
    if (s.brushStyle === 'glow') return 0.52;
    return 0;
  }

  private createStrokeMaterial(s: StrokeData): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: this.getDisplayColor(s),
      roughness: s.kind === 'surface' ? 0.56 : 0.72,
      metalness: 0.04,
      emissive: this.getEmissiveColor(s),
      emissiveIntensity: this.getEmissiveIntensity(s),
      side: THREE.DoubleSide,
    });
  }

  private refreshMeshTint(s: StrokeData) {
    const m = this.meshMap.get(s.id);
    if (m) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.color.copy(this.getDisplayColor(s));
      mat.emissive.copy(this.getEmissiveColor(s));
      mat.emissiveIntensity = this.getEmissiveIntensity(s);
      this.needsRender = true;
    }
  }

  private addStrokeInternal = (s: StrokeData) => {
    const mesh = new THREE.Mesh(
      buildStrokeGeometry(s),
      this.createStrokeMaterial(s)
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = this.getStrokeRenderOrder(s);
    mesh.visible = this.isLayerVisible(s.layerId);
    this.meshMap.set(s.id, mesh);
    this.scene.add(mesh);
    this.strokes.push(s);
    this.needsRender = true;
  };

  private removeStrokeInternal = (s: StrokeData) => {
    const mesh = this.meshMap.get(s.id);
    if (mesh) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.meshMap.delete(s.id);
    }
    const idx = this.strokes.indexOf(s);
    if (idx >= 0) this.strokes.splice(idx, 1);
    this.selected.delete(s);
    this.loftQueue = this.loftQueue.filter((item) => item !== s);
    this.dirtyMeshes.delete(s);
    this.needsRender = true;
  };

  private flushDirtyMeshes() {
    if (!this.dirtyMeshes.size) return;
    for (const s of this.dirtyMeshes) {
      const m = this.meshMap.get(s.id);
      if (m) {
        m.geometry.dispose();
        m.geometry = buildStrokeGeometry(s);
      }
    }
    this.dirtyMeshes.clear();
    this.needsRender = true;
  }

  private applyAction(act: UndoAction, revert: boolean) {
    switch (act.t) {
      case 'add':
        act.list.forEach(revert ? this.removeStrokeInternal : this.addStrokeInternal);
        break;
      case 'del':
        act.list.forEach(revert ? this.addStrokeInternal : this.removeStrokeInternal);
        break;
      case 'props':
        act.list.forEach((item) => {
          const val = revert ? item.o : item.n;
          if (item.k === 'color') {
            item.s.color = String(val);
            this.refreshMeshTint(item.s);
          } else if (item.k === 'group') {
            item.s.group = val === null ? null : Number(val);
          } else if (item.k === 'layerId') {
            item.s.layerId = String(val);
            this.syncLayerMeshes();
          }
        });
        break;
      case 'pts':
        act.list.forEach((item) => {
          item.s.pts = revert ? item.o : item.n;
          item.s.layer = computeCoplanarLayerIndex(item.s, this.strokes);
          this.dirtyMeshes.add(item.s);
        });
        break;
    }
  }

  private pushUndo(act: UndoAction) {
    this.undoStack.push(act);
    this.redoStack.length = 0;
    this.onHistoryUpdated();
  }

  private commitAction(act: UndoAction) {
    this.applyAction(act, false);
    this.pushUndo(act);
  }

  public undo() {
    const act = this.undoStack.pop();
    if (!act) return;
    this.applyAction(act, true);
    this.redoStack.push(act);
    this.onHistoryUpdated();
  }

  public redo() {
    const act = this.redoStack.pop();
    if (!act) return;
    this.applyAction(act, false);
    this.undoStack.push(act);
    this.onHistoryUpdated();
  }

  private onHistoryUpdated() {
    this.flushDirtyMeshes();
    this.updateSelectionBoxes();
    this.needsRender = true;
    this.scheduleSave();
    this.emit();
  }

  private scheduleSave() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(this.persistNow, 400);
  }

  private persistNow = () => {
    try {
      const payload = {
        v: 4,
        nextId: this.nextId,
        nextGroup: this.nextGroup,
        nextLayerNum: this.nextLayerNum,
        offsets: this.offsets,
        color: this.color,
        size: this.size,
        theme: this.theme,
        guideShape: this.guideShape,
        brushStyle: this.brushStyle,
        mirrorEnabled: this.mirrorEnabled,
        mirrorAxis: this.mirrorAxis,
        snap: this.snap,
        snapToGrid: this.snapToGrid,
        autoCorrect: this.autoCorrect,
        unit: this.unit,
        layers: this.layers,
        activeLayerId: this.activeLayerId,
        strokes: this.strokes.map((s) => ({
          id: s.id,
          kind: s.kind,
          brushStyle: s.brushStyle || 'tube',
          shapeType: s.shapeType || 'free',
          closed: Boolean(s.closed),
          noBorder: Boolean(s.noBorder),
          holes: s.holes,
          surfaceRows: s.surfaceRows,
          surfaceCols: s.surfaceCols,
          color: s.color,
          size: s.size,
          group: s.group == null ? null : s.group,
          layerId: s.layerId,
          pts: s.pts.map((p) => [
            +p[0].toFixed(4),
            +p[1].toFixed(4),
            +p[2].toFixed(4),
            +(p[3] === undefined ? 1 : p[3]).toFixed(2),
          ]),
        })),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  };

  private loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      this.nextId = data.nextId || 1;
      this.nextGroup = data.nextGroup || 1;
      this.nextLayerNum = data.nextLayerNum || 2;
      Object.assign(this.offsets, data.offsets || {});
      if (data.theme === 'dark' || data.theme === 'light') this.theme = data.theme;
      this.guideShape = 'plane';
      this.brushStyle = 'tube';
      if (typeof data.mirrorEnabled === 'boolean') this.mirrorEnabled = data.mirrorEnabled;
      if (data.mirrorAxis === 'x' || data.mirrorAxis === 'y' || data.mirrorAxis === 'z') {
        this.mirrorAxis = data.mirrorAxis;
      }
      if (data.color) this.color = data.color;
      if (typeof data.size === 'number') this.size = data.size;
      if (typeof data.snap === 'boolean') this.snap = data.snap;
      if (typeof data.snapToGrid === 'boolean') this.snapToGrid = data.snapToGrid;
      if (typeof data.autoCorrect === 'boolean') this.autoCorrect = data.autoCorrect;
      if (data.unit) this.unit = data.unit;

      if (Array.isArray(data.layers) && data.layers.length > 0) {
        this.layers = data.layers.map((l: Partial<LayerItem>, idx: number) => ({
          id: l.id || `layer-${idx + 1}`,
          name: l.name || `Layer ${idx + 1}`,
          visible: typeof l.visible === 'boolean' ? l.visible : true,
        }));
      }
      if (
        data.activeLayerId &&
        this.layers.some((l) => l.id === data.activeLayerId)
      ) {
        this.activeLayerId = data.activeLayerId;
      } else {
        this.activeLayerId = this.layers[0].id;
      }

      const defaultLayerId = this.layers[0].id;
      for (const item of data.strokes || []) {
        let stroke: StrokeData;
        if (item.plane && PLANE_BASES[item.plane as PlaneType]) {
          const basis = PLANE_BASES[item.plane as PlaneType];
          stroke = {
            id: item.id,
            kind: item.kind,
            brushStyle: item.brushStyle || 'tube',
            shapeType: item.shapeType || 'free',
            closed: Boolean(item.closed),
            color: item.color,
            size: item.size,
            group: null,
            layerId:
              item.layerId && this.layers.some((l) => l.id === item.layerId)
                ? item.layerId
                : defaultLayerId,
            layer: item.layer || 0,
            pts: (item.pts || []).map((p: number[]) => {
              const v = basis.u
                .clone()
                .multiplyScalar(p[0])
                .addScaledVector(basis.v, p[1])
                .addScaledVector(basis.n, (item.offset || 0) + (item.layer || 0) * 4e-4);
              return [v.x, v.y, v.z, p[2] ?? 1] as Point4;
            }),
          };
        } else {
          stroke = {
            id: item.id,
            kind: item.kind,
            brushStyle: item.brushStyle || 'tube',
            shapeType: item.shapeType || 'free',
            closed: Boolean(item.closed),
            noBorder: Boolean(item.noBorder),
            holes: Array.isArray(item.holes) ? item.holes : undefined,
            surfaceRows: typeof item.surfaceRows === 'number' ? item.surfaceRows : undefined,
            surfaceCols: typeof item.surfaceCols === 'number' ? item.surfaceCols : undefined,
            color: item.color,
            size: item.size,
            group: item.group == null ? null : item.group,
            layerId:
              item.layerId && this.layers.some((l) => l.id === item.layerId)
                ? item.layerId
                : defaultLayerId,
            layer: 0,
            pts: item.pts,
          };
        }
        this.addStrokeInternal(stroke);
      }

      for (const s of this.strokes) {
        if (s.kind === 'fill') {
          s.layer = computeCoplanarLayerIndex(s, this.strokes);
          this.dirtyMeshes.add(s);
        }
      }
      this.flushDirtyMeshes();
      this.syncLayerMeshes();
    } catch {
      // Ignore corrupt storage
    }
  }

  // Projection & Raycasting
  private toScreen = (p: [number, number, number]): [number, number, number] => {
    this.scratchV3.set(p[0], p[1], p[2]).project(this.camera);
    return [
      (this.scratchV3.x * 0.5 + 0.5) * this.viewWidth,
      (-this.scratchV3.y * 0.5 + 0.5) * this.viewHeight,
      this.scratchV3.z,
    ];
  };

  private strokeScreenPts(s: StrokeData): Array<[number, number, number]> {
    return s.pts.map((p) => this.toScreen([p[0], p[1], p[2]]));
  }

  private setRay(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  private hitDrawingPlane(clientX: number, clientY: number, n: THREE.Vector3, w: number): THREE.Vector3 | null {
    this.setRay(clientX, clientY);
    const denom = this.raycaster.ray.direction.dot(n);
    if (Math.abs(denom) < 0.07) return null;
    const t = (w - this.raycaster.ray.origin.dot(n)) / denom;
    if (t < 0) return null;
    return this.raycaster.ray.at(t, new THREE.Vector3());
  }

  private hitActiveGuide(
    clientX: number,
    clientY: number,
    n: THREE.Vector3,
    w: number
  ): THREE.Vector3 | null {
    if (this.guideShape === 'cylinder') {
      this.setRay(clientX, clientY);
      const hits = this.raycaster.intersectObject(this.cylinderHitMesh, false);
      return hits.length ? hits[0].point.clone() : null;
    }
    if (this.guideShape === 'sphere') {
      this.setRay(clientX, clientY);
      const hits = this.raycaster.intersectObject(this.sphereHitMesh, false);
      return hits.length ? hits[0].point.clone() : null;
    }
    return this.hitDrawingPlane(clientX, clientY, n, w);
  }

  private closestPointRaySegment(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
    const ab = b.clone().sub(a);
    const ao = a.clone().sub(this.raycaster.ray.origin);
    const rd = this.raycaster.ray.direction;
    const ab2 = ab.dot(ab);
    const abRd = ab.dot(rd);
    const abAo = ab.dot(ao);
    const rdAo = rd.dot(ao);
    const denom = ab2 - abRd * abRd;
    const t = denom < 1e-9 ? 0 : clamp((abRd * rdAo - abAo) / denom, 0, 1);
    return a.clone().addScaledVector(ab, t);
  }

  private snapWorldToGrid(world: THREE.Vector3, plane: PlaneType, w: number): THREE.Vector3 {
    const b = PLANE_BASES[plane];
    const u = Math.round(world.dot(b.u) / GRID_SNAP_STEP) * GRID_SNAP_STEP;
    const v = Math.round(world.dot(b.v) / GRID_SNAP_STEP) * GRID_SNAP_STEP;
    return b.u
      .clone()
      .multiplyScalar(u)
      .addScaledVector(b.v, v)
      .addScaledVector(b.n, w);
  }

  private findSnap(clientX: number, clientY: number): SnapCandidate | null {
    let best: SnapCandidate | null = null;

    if (this.snap) {
      const maxR = this.snapR;
      this.setRay(clientX, clientY);

      for (const s of this.strokes) {
        if (!this.isLayerVisible(s.layerId) || s.kind === 'surface') continue;
        const scr = this.strokeScreenPts(s);
        const n = scr.length;

        for (let i = 0; i < n; i++) {
          if (scr[i][2] >= 1) continue;
          const d = Math.hypot(scr[i][0] - clientX, scr[i][1] - clientY);
          if (d < maxR) {
            const score = d - (i === 0 || i === n - 1 ? 9 : 5);
            if (!best || score < best.score) {
              best = {
                score,
                p: { x: s.pts[i][0], y: s.pts[i][1], z: s.pts[i][2] },
                sx: scr[i][0],
                sy: scr[i][1],
                kind: 'v',
              };
            }
          }
        }

        const isClosed = s.kind === 'fill' || Boolean(s.closed);
        const segCount = isClosed ? n : n - 1;
        for (let i = 0; i < segCount; i++) {
          const next = (i + 1) % n;
          const a = scr[i];
          const b = scr[next];
          if (a[2] >= 1 || b[2] >= 1) continue;
          if (pointSegDist2D(clientX, clientY, a, b) > maxR) continue;
          const worldPt = this.closestPointRaySegment(ptToV3(s.pts[i]), ptToV3(s.pts[next]));
          const f = this.toScreen([worldPt.x, worldPt.y, worldPt.z]);
          const d = Math.hypot(f[0] - clientX, f[1] - clientY);
          if (d < maxR * 0.8 && (!best || d < best.score)) {
            best = {
              score: d,
              p: { x: worldPt.x, y: worldPt.y, z: worldPt.z },
              sx: f[0],
              sy: f[1],
              kind: 'e',
            };
          }
        }
      }
    }

    if (!best && this.snapToGrid && this.guideShape === 'plane') {
      const basis = PLANE_BASES[this.plane];
      const w = this.offsets[this.plane];
      const hit = this.hitDrawingPlane(clientX, clientY, basis.n, w);
      if (hit) {
        const snapped = this.snapWorldToGrid(hit, this.plane, w);
        const scr = this.toScreen([snapped.x, snapped.y, snapped.z]);
        if (scr[2] < 1) {
          best = {
            score: Math.hypot(scr[0] - clientX, scr[1] - clientY),
            p: { x: snapped.x, y: snapped.y, z: snapped.z },
            sx: scr[0],
            sy: scr[1],
            kind: 'g',
          };
        }
      }
    }

    return best;
  }

  private pickStrokeAt(clientX: number, clientY: number, radius = 16): StrokeData | null {
    let best: StrokeData | null = null;
    let bestDist = radius;
    for (const s of this.strokes) {
      if (!this.isLayerVisible(s.layerId) || s.kind === 'surface') continue;
      const d = hitDistStroke2D(s, clientX, clientY, this.strokeScreenPts(s));
      if (d < bestDist || (d === bestDist && best && s.id > best.id)) {
        best = s;
        bestDist = d;
      }
    }
    if (best) return best;

    // Check Loft / 3D Surface meshes via raycaster
    this.setRay(clientX, clientY);
    const surfaceMeshes: THREE.Mesh[] = [];
    const meshToStroke = new Map<THREE.Object3D, StrokeData>();
    for (const s of this.strokes) {
      if (s.kind !== 'surface' || !this.isLayerVisible(s.layerId)) continue;
      const m = this.meshMap.get(s.id);
      if (m) {
        surfaceMeshes.push(m);
        meshToStroke.set(m, s);
      }
    }
    if (surfaceMeshes.length) {
      const hits = this.raycaster.intersectObjects(surfaceMeshes, false);
      if (hits.length) {
        const hitStroke = meshToStroke.get(hits[0].object);
        if (hitStroke) return hitStroke;
      }
    }

    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i];
      if (!this.isLayerVisible(s.layerId)) continue;
      if (s.kind === 'fill' && pointInPoly2D(clientX, clientY, this.strokeScreenPts(s))) {
        return s;
      }
    }
    return null;
  }

  private setSnapDot(cand: SnapCandidate | null) {
    const next = cand ? { sx: cand.sx, sy: cand.sy, kind: cand.kind } : null;
    if (
      (next === null && this.snapDot === null) ||
      (next &&
        this.snapDot &&
        Math.abs(next.sx - this.snapDot.sx) < 0.5 &&
        Math.abs(next.sy - this.snapDot.sy) < 0.5 &&
        next.kind === this.snapDot.kind)
    ) {
      return;
    }
    this.snapDot = next;
    this.emit();
  }

  private setSnapDotFromWorld(pt: THREE.Vector3 | null) {
    if (!pt) {
      this.setSnapDot(null);
      return;
    }
    const scr = this.toScreen([pt.x, pt.y, pt.z]);
    this.snapDot = { sx: scr[0], sy: scr[1], kind: 'v' };
    this.emit();
  }

  private getStrokePressure(e: PointerEvent): number {
    return e.pointerType === 'pen' ? clamp(0.35 + e.pressure * 0.9, 0.3, 1.3) : 1;
  }

  private createMirroredStroke(src: StrokeData): StrokeData {
    const reversedNeeded = src.kind === 'fill';
    const pts = src.pts.map((p) => mirrorPoint4(p, this.mirrorAxis));
    const mirroredPts = reversedNeeded ? pts.reverse() : pts;
    const mirroredHoles = src.holes
      ? src.holes.map((hole) => {
          const h = hole.map((p) => mirrorPoint4(p, this.mirrorAxis));
          return reversedNeeded ? h.reverse() : h;
        })
      : undefined;

    const copy: StrokeData = {
      id: this.nextId++,
      kind: src.kind,
      brushStyle: src.brushStyle,
      shapeType: src.shapeType,
      closed: src.closed,
      noBorder: src.noBorder,
      holes: mirroredHoles,
      surfaceRows: src.surfaceRows,
      surfaceCols: src.surfaceCols,
      color: src.color,
      size: src.size,
      group: null,
      layerId: src.layerId,
      layer: 0,
      pts: mirroredPts,
    };
    copy.layer = computeCoplanarLayerIndex(copy, [...this.strokes, src]);
    return copy;
  }

  // Drawing lifecycle
  private beginDraw(e: PointerEvent): boolean {
    const activeLayer = this.layers.find((l) => l.id === this.activeLayerId);
    if (activeLayer && !activeLayer.visible) {
      activeLayer.visible = true;
      this.syncLayerMeshes();
      this.showToast(`Layer "${activeLayer.name}" ditampilkan untuk menggambar`);
    }

    const basis = PLANE_BASES[this.plane];
    let w = this.offsets[this.plane];
    const snap = this.findSnap(e.clientX, e.clientY);
    let pos: THREE.Vector3 | null = null;
    let startSnapped = false;

    if (snap) {
      pos = new THREE.Vector3(snap.p.x, snap.p.y, snap.p.z);
      w = pos.dot(basis.n);
      startSnapped = true;
      this.setSnapDot(snap);
    } else {
      pos = this.hitActiveGuide(e.clientX, e.clientY, basis.n, w);
      if (!pos) {
        this.showToast(
          this.guideShape === 'plane'
            ? 'Bidang tegak lurus layar — putar kamera dulu'
            : 'Sentuh langsung di permukaan 3D Guide'
        );
        return false;
      }
    }

    const stroke: StrokeData = {
      id: this.nextId,
      kind: this.tool === 'fill' ? 'fill' : 'pen',
      brushStyle: this.tool === 'pen' ? this.brushStyle : 'tube',
      shapeType: 'free',
      closed: this.tool === 'fill',
      color: this.color,
      size: this.size,
      group: null,
      layerId: this.activeLayerId,
      layer: 0,
      pts: [[pos.x, pos.y, pos.z, this.getStrokePressure(e)]],
    };

    const mesh = new THREE.Mesh(
      buildStrokeGeometry(stroke),
      this.createStrokeMaterial(stroke)
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 1000000;
    this.scene.add(mesh);

    this.activeStroke = {
      s: stroke,
      mesh,
      n: basis.n,
      w,
      id: e.pointerId,
      type: e.pointerType,
      lastX: e.clientX,
      lastY: e.clientY,
      dirty: true,
      startSnapped,
      endSnapped: false,
    };
    this.needsRender = true;
    this.emit();
    return true;
  }

  private moveDraw(e: PointerEvent) {
    if (!this.activeStroke) return;
    const dx = e.clientX - this.activeStroke.lastX;
    const dy = e.clientY - this.activeStroke.lastY;
    if (dx * dx + dy * dy < 4) return;

    this.activeStroke.lastX = e.clientX;
    this.activeStroke.lastY = e.clientY;

    const snap = this.findSnap(e.clientX, e.clientY);
    this.setSnapDot(snap);
    const pos = snap
      ? new THREE.Vector3(snap.p.x, snap.p.y, snap.p.z)
      : this.hitActiveGuide(e.clientX, e.clientY, this.activeStroke.n, this.activeStroke.w);
    if (!pos) return;

    this.activeStroke.endSnapped = Boolean(snap);
    const prev = this.activeStroke.s.pts[this.activeStroke.s.pts.length - 1];
    if (
      snap?.kind === 'g' &&
      Math.hypot(prev[0] - pos.x, prev[1] - pos.y, prev[2] - pos.z) < 1e-4
    ) {
      return;
    }
    const nextP =
      e.pointerType === 'pen' ? prev[3] * 0.6 + this.getStrokePressure(e) * 0.4 : 1;
    this.activeStroke.s.pts.push([pos.x, pos.y, pos.z, nextP]);
    this.activeStroke.dirty = true;
  }

  private flushActiveStrokeGeometry() {
    if (!this.activeStroke || !this.activeStroke.dirty) return;
    this.activeStroke.dirty = false;
    this.activeStroke.mesh.geometry.dispose();
    this.activeStroke.mesh.geometry = buildStrokeGeometry(this.activeStroke.s);
    this.needsRender = true;
  }

  private finishDraw(commit: boolean, e?: PointerEvent) {
    if (!this.activeStroke) return;
    const { s, mesh, startSnapped } = this.activeStroke;
    let { endSnapped } = this.activeStroke;

    this.scene.remove(mesh);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    this.activeStroke = null;
    this.setSnapDot(null);

    if (commit && e) {
      const endSnap = this.findSnap(e.clientX, e.clientY);
      if (endSnap) {
        endSnapped = true;
        if (s.pts.length === 1) {
          s.pts.push([endSnap.p.x, endSnap.p.y, endSnap.p.z, 1]);
        } else {
          const last = s.pts[s.pts.length - 1];
          last[0] = endSnap.p.x;
          last[1] = endSnap.p.y;
          last[2] = endSnap.p.z;
        }
      }
    }

    let valid = false;
    if (commit) {
      if (s.kind === 'fill') {
        valid = s.pts.length >= 3;
      } else {
        valid = true;
      }
    }

    if (valid) {
      if (
        this.guideShape === 'plane' &&
        this.autoCorrect &&
        s.pts.length >= 3 &&
        (s.kind === 'pen' || s.kind === 'fill')
      ) {
        const res = autoCorrectStroke(
          s.pts,
          s.kind,
          this.plane,
          startSnapped,
          endSnapped
        );
        if (res.applied) {
          s.pts = res.pts;
          s.shapeType = res.shapeType;
          s.closed = res.closed;
          if (res.toastLabel) this.showToast(res.toastLabel);
        } else if (s.kind === 'pen') {
          s.pts = smoothPenPts(s.pts);
          s.shapeType = 'free';
        }
      } else if (s.kind === 'pen') {
        s.pts = smoothPenPts(s.pts);
        s.shapeType = 'free';
      }

      s.id = this.nextId++;
      s.layer = computeCoplanarLayerIndex(s, this.strokes);
      const listToCommit: StrokeData[] = [s];
      if (this.mirrorEnabled) {
        listToCommit.push(this.createMirroredStroke(s));
      }
      this.commitAction({ t: 'add', list: listToCommit });
    } else {
      this.onHistoryUpdated();
    }
    this.needsRender = true;
  }

  private eraseAt(clientX: number, clientY: number, checkFillInside: boolean, batch: StrokeData[]) {
    const hits: StrokeData[] = [];
    for (const s of this.strokes) {
      if (!this.isLayerVisible(s.layerId)) continue;
      if (s.kind !== 'surface' && hitDistStroke2D(s, clientX, clientY, this.strokeScreenPts(s)) < 16) {
        hits.push(s);
      }
    }
    if (!hits.length && checkFillInside) {
      const picked = this.pickStrokeAt(clientX, clientY, 16);
      if (picked && (picked.kind === 'fill' || picked.kind === 'surface')) {
        hits.push(picked);
      }
    }
    for (const s of hits) {
      this.removeStrokeInternal(s);
      batch.push(s);
    }
  }

  private pickFillInside(clientX: number, clientY: number): StrokeData | null {
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i];
      if (!this.isLayerVisible(s.layerId)) continue;
      if (s.kind === 'fill' && pointInPoly2D(clientX, clientY, this.strokeScreenPts(s))) {
        return s;
      }
    }
    return null;
  }

  private polyAreaPlane(pts: Point4[], plane: PlaneType): number {
    const b = PLANE_BASES[plane];
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const px = p[0] * b.u.x + p[1] * b.u.y + p[2] * b.u.z;
      const py = p[0] * b.v.x + p[1] * b.v.y + p[2] * b.v.z;
      const qx = q[0] * b.u.x + q[1] * b.u.y + q[2] * b.u.z;
      const qy = q[0] * b.v.x + q[1] * b.v.y + q[2] * b.v.z;
      area += px * qy - qx * py;
    }
    return Math.abs(area) * 0.5;
  }

  private paintAt(clientX: number, clientY: number) {
    const activeLayer = this.layers.find((l) => l.id === this.activeLayerId);
    if (activeLayer && !activeLayer.visible) {
      activeLayer.visible = true;
      this.syncLayerMeshes();
      this.showToast(`Layer "${activeLayer.name}" ditampilkan untuk mewarnai`);
    }

    const basis = PLANE_BASES[this.plane];
    const w = this.offsets[this.plane];
    const pos = this.hitDrawingPlane(clientX, clientY, basis.n, w);
    if (!pos) {
      this.showToast('Bidang tegak lurus layar — putar kamera dulu');
      return;
    }

    const existingFill = this.pickFillInside(clientX, clientY);
    const smart = computeSmartPaintRegion(
      pos,
      this.plane,
      w,
      this.strokes,
      (id) => this.isLayerVisible(id)
    );

    if (smart.ok) {
      if (existingFill) {
        const smartArea = this.polyAreaPlane(smart.pts, this.plane);
        const existingArea = this.polyAreaPlane(existingFill.pts, this.plane);
        if (Math.abs(smartArea - existingArea) / Math.max(existingArea, 1e-6) < 0.28) {
          if (existingFill.color !== this.color) {
            this.commitAction({
              t: 'props',
              list: [{ s: existingFill, k: 'color', o: existingFill.color, n: this.color }],
            });
          }
          return;
        }
      }

      const painted: StrokeData = {
        id: this.nextId++,
        kind: 'fill',
        shapeType: 'polygon',
        closed: true,
        noBorder: true,
        holes: smart.holes.length ? smart.holes : undefined,
        color: this.color,
        size: this.size,
        group: null,
        layerId: this.activeLayerId,
        layer: 0,
        pts: smart.pts,
      };
      painted.layer = computeCoplanarLayerIndex(painted, this.strokes);
      const listToCommit: StrokeData[] = [painted];
      if (this.mirrorEnabled) {
        listToCommit.push(this.createMirroredStroke(painted));
      }
      this.commitAction({ t: 'add', list: listToCommit });
      return;
    }

    if (existingFill) {
      if (existingFill.color !== this.color) {
        this.commitAction({
          t: 'props',
          list: [{ s: existingFill, k: 'color', o: existingFill.color, n: this.color }],
        });
      }
      return;
    }

    this.showToast(smart.reason);
  }

  // Loft tool interaction
  private tapLoftAt(x: number, y: number) {
    const hit = this.pickStrokeAt(x, y);
    if (!hit || hit.kind === 'surface') {
      this.showToast('Ketuk minimal 2 kurva untuk membuat permukaan Loft');
      return;
    }
    const idx = this.loftQueue.indexOf(hit);
    if (idx >= 0) {
      this.loftQueue.splice(idx, 1);
    } else {
      this.loftQueue.push(hit);
    }
    this.refreshMeshTint(hit);
    this.emit();
  }

  public createLoftSurface() {
    if (this.loftQueue.length < 2) {
      this.showToast('Pilih minimal 2 kurva terlebih dahulu');
      return;
    }
    const surface = buildLoftSurface(
      this.loftQueue,
      this.color,
      this.size,
      this.activeLayerId,
      this.nextId++
    );
    if (!surface) {
      this.showToast('Gagal membuat permukaan Loft dari kurva ini');
      return;
    }
    const prevQueue = [...this.loftQueue];
    this.loftQueue = [];
    prevQueue.forEach((s) => this.refreshMeshTint(s));

    const list: StrokeData[] = [surface];
    if (this.mirrorEnabled) {
      list.push(this.createMirroredStroke(surface));
    }
    this.commitAction({ t: 'add', list });
    this.showToast('Permukaan 3D Loft berhasil dibuat');
  }

  public clearLoftQueue() {
    if (!this.loftQueue.length) return;
    const prev = [...this.loftQueue];
    this.loftQueue = [];
    prev.forEach((s) => this.refreshMeshTint(s));
    this.emit();
  }

  // Selection & Transform
  private getSelectedArray(): StrokeData[] {
    return [...this.selected];
  }

  private expandSelectionUnit(s: StrokeData): StrokeData[] {
    if (s.group != null && !this.deep) {
      return this.strokes.filter(
        (item) => item.group === s.group && this.isLayerVisible(item.layerId)
      );
    }
    return [s];
  }

  private setSelection(list: StrokeData[]) {
    const prev = [...this.selected];
    this.selected.clear();
    list.forEach((s) => {
      if (this.isLayerVisible(s.layerId)) this.selected.add(s);
    });
    prev.forEach((s) => this.refreshMeshTint(s));
    this.selected.forEach((s) => this.refreshMeshTint(s));
    this.updateSelectionBoxes();
    this.emit();
  }

  private getSelectionBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const s of this.selected) {
      for (const p of s.pts) {
        box.expandByPoint(this.scratchV3.set(p[0], p[1], p[2]));
      }
    }
    return box;
  }

  private updateSelectionBoxes() {
    if (!this.selected.size) {
      this.boxHelper.visible = false;
      this.axisGroup.visible = false;
      this.needsRender = true;
      return;
    }
    const box = this.getSelectionBounds();
    const boxSize = box.getSize(new THREE.Vector3()).addScalar(0.06);
    const center = box.getCenter(new THREE.Vector3());
    this.boxHelper.box.setFromCenterAndSize(center, boxSize);
    this.boxHelper.visible = true;
    this.axisGroup.position.copy(center);
    this.axisGroup.visible = Boolean(this.xf);
    for (const ax of ['x', 'y', 'z'] as const) {
      (this.axisLines[ax].material as THREE.LineBasicMaterial).opacity = this.axis
        ? this.axis === ax
          ? 1
          : 0.15
        : 0.55;
    }
    this.needsRender = true;
  }

  private beginTransform(x: number, y: number) {
    if (!this.xf || !this.selected.size) return;
    const sel = this.getSelectedArray();
    const selSet = new Set(sel);
    const targets: THREE.Vector3[] = [];
    for (const s of this.strokes) {
      if (selSet.has(s) || !this.isLayerVisible(s.layerId)) continue;
      for (const p of s.pts) targets.push(ptToV3(p));
    }
    const ends: THREE.Vector3[] = [];
    for (const s of sel) {
      ends.push(ptToV3(s.pts[0]));
      if (s.pts.length > 1) ends.push(ptToV3(s.pts[s.pts.length - 1]));
    }
    this.activeTransform = {
      mode: this.xf,
      axis: this.axis,
      x0: x,
      y0: y,
      pivot: this.getSelectionBounds().getCenter(new THREE.Vector3()),
      snap: sel.map((s) => ({ s, pts: s.pts })),
      targets,
      ends,
      moved: false,
    };
  }

  private moveTransform(x: number, y: number) {
    if (!this.activeTransform) return;
    const xf = this.activeTransform;
    const dx = x - xf.x0;
    const dy = y - xf.y0;
    const pivot = xf.pivot;
    const axisVec =
      xf.axis === 'x'
        ? v3(1, 0, 0)
        : xf.axis === 'y'
        ? v3(0, 1, 0)
        : xf.axis === 'z'
        ? v3(0, 0, 1)
        : null;

    const worldPerPx =
      (2 *
        this.camera.position.distanceTo(pivot) *
        Math.tan((this.camera.fov * Math.PI) / 360)) /
      Math.max(1, this.viewHeight);
    let mat = new THREE.Matrix4();
    let snapTarget: THREE.Vector3 | null = null;
    const aroundPivot = (m: THREE.Matrix4) =>
      new THREE.Matrix4()
        .makeTranslation(pivot.x, pivot.y, pivot.z)
        .multiply(m)
        .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));

    if (xf.mode === 'move') {
      let delta: THREE.Vector3;
      if (axisVec) {
        const pScr = this.toScreen([pivot.x, pivot.y, pivot.z]);
        const end = pivot.clone().add(axisVec);
        const eScr = this.toScreen([end.x, end.y, end.z]);
        const sx = eScr[0] - pScr[0];
        const sy = eScr[1] - pScr[1];
        const l2 = sx * sx + sy * sy;
        const proj = l2 > 1 ? (dx * sx + dy * sy) / l2 : -dy * worldPerPx;
        delta = axisVec.clone().multiplyScalar(proj);
      } else {
        const right = v3(1, 0, 0).applyQuaternion(this.camera.quaternion);
        const up = v3(0, 1, 0).applyQuaternion(this.camera.quaternion);
        delta = right.multiplyScalar(dx * worldPerPx).addScaledVector(up, -dy * worldPerPx);
      }

      if (this.snap) {
        const maxDist = this.snapR * worldPerPx;
        let bestSnap: { dd: number; delta: THREE.Vector3; t: THREE.Vector3 } | null = null;
        for (const endPt of xf.ends) {
          const moved = endPt.clone().add(delta);
          for (const tgt of xf.targets) {
            const d = moved.distanceTo(tgt);
            if (d < maxDist && (!bestSnap || d < bestSnap.dd)) {
              bestSnap = { dd: d, delta: tgt.clone().sub(moved), t: tgt };
            }
          }
        }
        if (bestSnap) {
          if (axisVec) {
            const proj = bestSnap.delta.dot(axisVec);
            if (bestSnap.delta.clone().addScaledVector(axisVec, -proj).length() < maxDist * 0.6) {
              delta.addScaledVector(axisVec, proj);
              snapTarget = bestSnap.t;
            }
          } else {
            delta.add(bestSnap.delta);
            snapTarget = bestSnap.t;
          }
        }
      }
      if (this.snapToGrid && !snapTarget) {
        const b = PLANE_BASES[this.plane];
        const du = Math.round(delta.dot(b.u) / GRID_SNAP_STEP) * GRID_SNAP_STEP;
        const dv = Math.round(delta.dot(b.v) / GRID_SNAP_STEP) * GRID_SNAP_STEP;
        const dn = delta.dot(b.n);
        delta = b.u
          .clone()
          .multiplyScalar(du)
          .addScaledVector(b.v, dv)
          .addScaledVector(b.n, dn);
      }
      mat.makeTranslation(delta.x, delta.y, delta.z);
    } else if (xf.mode === 'rotate') {
      if (axisVec) {
        let ang = dx * 0.012;
        if (this.snap) {
          const step = Math.PI / 36;
          ang = Math.round(ang / step) * step;
        }
        mat = aroundPivot(new THREE.Matrix4().makeRotationAxis(axisVec, ang));
      } else {
        const upAxis = v3(0, 1, 0).applyQuaternion(this.camera.quaternion);
        const rightAxis = v3(1, 0, 0).applyQuaternion(this.camera.quaternion);
        const q = new THREE.Quaternion()
          .setFromAxisAngle(rightAxis, dy * 0.01)
          .multiply(new THREE.Quaternion().setFromAxisAngle(upAxis, dx * 0.01));
        mat = aroundPivot(new THREE.Matrix4().makeRotationFromQuaternion(q));
      }
    } else {
      const s = clamp(Math.exp((dx - dy) * 0.006), 0.05, 20);
      const scaleMat = axisVec
        ? new THREE.Matrix4().makeScale(
            axisVec.x ? s : 1,
            axisVec.y ? s : 1,
            axisVec.z ? s : 1
          )
        : new THREE.Matrix4().makeScale(s, s, s);
      mat = aroundPivot(scaleMat);
    }

    for (const item of xf.snap) {
      item.s.pts = item.pts.map((p) => {
        const v = ptToV3(p).applyMatrix4(mat);
        return [v.x, v.y, v.z, p[3]];
      });
      this.dirtyMeshes.add(item.s);
    }
    this.setSnapDotFromWorld(snapTarget);
    this.updateSelectionBoxes();
    this.emit();
  }

  private endTransform(commit: boolean) {
    if (!this.activeTransform) return;
    const { snap, moved } = this.activeTransform;
    this.activeTransform = null;
    this.setSnapDot(null);
    if (commit && moved) {
      snap.forEach((item) => {
        item.s.layer = computeCoplanarLayerIndex(item.s, this.strokes);
        this.dirtyMeshes.add(item.s);
      });
      this.pushUndo({
        t: 'pts',
        list: snap.map((item) => ({ s: item.s, o: item.pts, n: item.s.pts })),
      });
    } else {
      snap.forEach((item) => {
        item.s.pts = item.pts;
        this.dirtyMeshes.add(item.s);
      });
      this.flushDirtyMeshes();
      this.updateSelectionBoxes();
      this.emit();
    }
  }

  private tapSelectAt(x: number, y: number, additive: boolean) {
    const hit = this.pickStrokeAt(x, y);
    if (!hit) {
      this.setSelection([]);
      return;
    }
    const unit = this.expandSelectionUnit(hit);
    if (!additive) {
      this.setSelection(unit);
      return;
    }
    const allSel = unit.every((item) => this.selected.has(item));
    const next = new Set(this.selected);
    unit.forEach((item) => (allSel ? next.delete(item) : next.add(item)));
    this.setSelection([...next]);
  }

  private marqueeSelect(x0: number, y0: number, x1: number, y1: number) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const picked = new Set<StrokeData>();
    for (const s of this.strokes) {
      if (!this.isLayerVisible(s.layerId)) continue;
      const hit = this.strokeScreenPts(s).some(
        (p) => p[2] < 1 && p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY
      );
      if (hit) this.expandSelectionUnit(s).forEach((item) => picked.add(item));
    }
    this.setSelection([...picked]);
  }

  private pinchInfo(): { x: number; y: number; d: number } | null {
    const vals = [...this.pointers.values()];
    if (vals.length < 2) return null;
    return {
      x: (vals[0].x + vals[1].x) * 0.5,
      y: (vals[0].y + vals[1].y) * 0.5,
      d: Math.hypot(vals[0].x - vals[1].x, vals[0].y - vals[1].y) || 1,
    };
  }

  private cancelSelectSession() {
    if (this.activeTransform) this.endTransform(false);
    this.selectSession = null;
    if (this.marquee.visible) {
      this.marquee = { visible: false, left: 0, top: 0, width: 0, height: 0 };
      this.emit();
    }
  }

  // Pointer event handlers
  private onPointerDown = (e: PointerEvent) => {
    if (this.activeStroke && this.activeStroke.type === 'pen' && e.pointerType === 'touch') {
      return;
    }
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported
    }

    if (e.pointerType === 'mouse' && e.button !== 0) {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
      return;
    }

    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: 0 });
    if (this.pointers.size === 1) {
      if (DRAW_TOOLS.includes(this.tool)) {
        this.beginDraw(e);
      } else if (this.tool === 'paint') {
        this.paintAt(e.clientX, e.clientY);
      } else if (this.tool === 'loft') {
        this.tapLoftAt(e.clientX, e.clientY);
      } else if (this.tool === 'erase') {
        this.eraseBatch = [];
        this.eraseAt(e.clientX, e.clientY, true, this.eraseBatch);
        this.needsRender = true;
      } else if (this.tool === 'select') {
        this.selectSession = {
          x0: e.clientX,
          y0: e.clientY,
          moved: false,
          id: e.pointerId,
        };
        if (this.xf && this.selected.size) {
          this.beginTransform(e.clientX, e.clientY);
        }
      } else if (this.tool === 'hand') {
        this.handTapCandidate = {
          x0: e.clientX,
          y0: e.clientY,
          moved: false,
          id: e.pointerId,
        };
      }
    } else {
      if (this.activeStroke) this.finishDraw(false);
      this.cancelSelectSession();
      this.handTapCandidate = null;
      if (this.eraseBatch && this.eraseBatch.length) {
        this.pushUndo({ t: 'del', list: this.eraseBatch });
      }
      this.eraseBatch = null;
      const p = this.pinchInfo();
      if (p) this.pinchStart = p;
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const rec = this.pointers.get(e.pointerId);
    if (!rec) {
      if (e.pointerType === 'mouse' && DRAW_TOOLS.includes(this.tool)) {
        this.setSnapDot(this.findSnap(e.clientX, e.clientY));
      }
      return;
    }

    const coalesced = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const events = coalesced.length ? coalesced : [e];
    const prevX = rec.x;
    const prevY = rec.y;
    rec.x = e.clientX;
    rec.y = e.clientY;

    if (this.pointers.size >= 2) {
      const p = this.pinchInfo();
      if (!p) return;
      if (!this.pinchStart) this.pinchStart = p;
      const dx = p.x - this.pinchStart.x;
      const dy = p.y - this.pinchStart.y;
      if (this.tool === 'hand') this.panDelta(dx, dy);
      else this.orbitDelta(dx, dy);
      if (Math.abs(p.d - this.pinchStart.d) > 0.5) {
        this.zoomBy(p.d / this.pinchStart.d);
      }
      this.pinchStart = p;
      return;
    }

    if (rec.btn === 2) {
      this.orbitDelta(e.clientX - prevX, e.clientY - prevY);
      return;
    }
    if (rec.btn === 1) {
      this.panDelta(e.clientX - prevX, e.clientY - prevY);
      return;
    }
    if (this.tool === 'hand') {
      if (
        this.handTapCandidate &&
        this.handTapCandidate.id === e.pointerId &&
        !this.handTapCandidate.moved &&
        Math.hypot(e.clientX - this.handTapCandidate.x0, e.clientY - this.handTapCandidate.y0) > 5
      ) {
        this.handTapCandidate.moved = true;
      }
      this.orbitDelta(e.clientX - prevX, e.clientY - prevY);
      return;
    }

    if (this.activeStroke && this.activeStroke.id === e.pointerId) {
      for (const ev of events) this.moveDraw(ev);
    } else if (this.tool === 'erase' && this.eraseBatch) {
      this.eraseAt(e.clientX, e.clientY, false, this.eraseBatch);
      this.needsRender = true;
    } else if (
      this.tool === 'select' &&
      this.selectSession &&
      this.selectSession.id === e.pointerId
    ) {
      if (
        !this.selectSession.moved &&
        Math.hypot(e.clientX - this.selectSession.x0, e.clientY - this.selectSession.y0) > 7
      ) {
        this.selectSession.moved = true;
      }
      if (this.selectSession.moved) {
        if (this.activeTransform) {
          this.activeTransform.moved = true;
          this.moveTransform(e.clientX, e.clientY);
        } else {
          this.marquee = {
            visible: true,
            left: Math.min(this.selectSession.x0, e.clientX),
            top: Math.min(this.selectSession.y0, e.clientY),
            width: Math.abs(e.clientX - this.selectSession.x0),
            height: Math.abs(e.clientY - this.selectSession.y0),
          };
          this.emit();
        }
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    const isDrawingPointer = this.activeStroke && this.activeStroke.id === e.pointerId;
    this.pointers.delete(e.pointerId);

    if (isDrawingPointer) {
      this.flushActiveStrokeGeometry();
      this.finishDraw(e.type !== 'pointercancel', e);
    }

    if (this.selectSession && this.selectSession.id === e.pointerId) {
      const cancelled = e.type === 'pointercancel';
      if (this.selectSession.moved) {
        if (this.activeTransform) this.endTransform(!cancelled);
        else if (!cancelled) {
          this.marqueeSelect(
            this.selectSession.x0,
            this.selectSession.y0,
            e.clientX,
            e.clientY
          );
        }
      } else {
        if (this.activeTransform) this.endTransform(false);
        this.tapSelectAt(e.clientX, e.clientY, true);
      }
      this.selectSession = null;
      if (this.marquee.visible) {
        this.marquee = { visible: false, left: 0, top: 0, width: 0, height: 0 };
        this.emit();
      }
    }

    if (this.handTapCandidate && this.handTapCandidate.id === e.pointerId) {
      if (!this.handTapCandidate.moved && e.type !== 'pointercancel') {
        this.tapSelectAt(e.clientX, e.clientY, false);
      }
      this.handTapCandidate = null;
    }

    if (this.pointers.size < 2) this.pinchStart = null;
    if (this.pointers.size === 0 && this.eraseBatch) {
      if (this.eraseBatch.length) this.pushUndo({ t: 'del', list: this.eraseBatch });
      this.eraseBatch = null;
    }

    if (DRAW_TOOLS.includes(this.tool) && e.pointerType !== 'mouse') {
      this.setSnapDot(null);
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoomBy(Math.exp(-e.deltaY * 0.0012));
  };

  // Public UI actions
  public setTool(next: ToolType) {
    if (this.tool === 'select' && next !== 'select') {
      this.cancelSelectSession();
      this.setSelection([]);
      this.xf = null;
    } else if (this.tool === 'hand' && next !== 'hand' && next !== 'select') {
      this.setSelection([]);
    } else if (this.tool === 'loft' && next !== 'loft') {
      this.clearLoftQueue();
    }

    this.tool = next;
    if (next !== 'erase' && next !== 'select' && next !== 'hand') {
      this.setSnapDot(null);
    }

    if (next === 'select' && !this.selected.size) {
      this.showToast('Ketuk objek atau seret kotak untuk memilih');
    } else if (next === 'paint') {
      this.showToast('Ketuk di dalam bidang untuk mewarnai');
    } else if (next === 'loft') {
      this.showToast('Ketuk 2 atau lebih kurva untuk membuat permukaan 3D');
    }
    this.emit();
  }

  public setPlane(next: PlaneType, animate = true) {
    this.plane = next;
    this.activeView = next;
    this.syncPlaneVisuals();
    if (animate) {
      const b = PLANE_BASES[next];
      this.flyTo(b.cam.theta, b.cam.phi, Math.min(this.camState.radius, 8), v3(0, 0, 0));
    }
    this.emit();
  }

  public setGuideShape(shape: GuideShape) {
    this.guideShape = shape;
    if (!this.showPlane) this.showPlane = true;
    this.syncPlaneVisuals();
    const labelMap: Record<GuideShape, string> = {
      plane: '3D Guide: Bidang Datar',
      cylinder: '3D Guide: Silinder',
      sphere: '3D Guide: Bola',
    };
    this.showToast(labelMap[shape]);
    this.scheduleSave();
    this.emit();
  }

  public setBrushStyle(style: BrushStyle) {
    this.brushStyle = style;
    const labels: Record<BrushStyle, string> = {
      tube: 'Kuas: Solid 3D',
      ribbon: 'Kuas: Pita (Ribbon)',
      glow: 'Kuas: Pijar (Glow)',
    };
    this.showToast(labels[style]);
    this.scheduleSave();
    this.emit();
  }

  public toggleTheme() {
    const prevTheme = this.theme;
    this.theme = prevTheme === 'dark' ? 'light' : 'dark';
    if (this.theme === 'light' && this.color.toLowerCase() === '#f2f3f6') {
      this.color = '#2b2b2e';
    } else if (this.theme === 'dark' && this.color.toLowerCase() === '#2b2b2e') {
      this.color = '#f2f3f6';
    }
    this.syncThemeVisuals();
    this.scheduleSave();
    this.emit();
  }

  public toggleMirror() {
    this.mirrorEnabled = !this.mirrorEnabled;
    this.syncMirrorVisuals();
    this.showToast(
      this.mirrorEnabled
        ? `Cermin aktif (Sumbu ${this.mirrorAxis.toUpperCase()})`
        : 'Cermin dimatikan'
    );
    this.scheduleSave();
    this.emit();
  }

  public setMirrorAxis(axis: MirrorAxis) {
    this.mirrorAxis = axis;
    this.syncMirrorVisuals();
    this.showToast(`Sumbu cermin: ${axis.toUpperCase()}`);
    this.scheduleSave();
    this.emit();
  }

  public setPerspView() {
    this.activeView = 'persp';
    this.flyTo(PERSP_CAM.theta, PERSP_CAM.phi, 8, v3(0, 0, 0));
    this.emit();
  }

  public resetCamera() {
    this.activeView = 'persp';
    this.flyTo(PERSP_CAM.theta, PERSP_CAM.phi, 8, v3(0, 0, 0));
    this.emit();
  }

  public setOffset(val: number) {
    this.offsets[this.plane] = val;
    this.syncPlaneVisuals();
    this.scheduleSave();
    this.emit();
  }

  public setColor(c: string) {
    this.color = c;
    if (this.tool === 'erase' || this.tool === 'hand') {
      this.setTool('pen');
    }
    if (this.tool === 'select' && this.selected.size) {
      const list = this.getSelectedArray().filter((s) => s.color !== c);
      if (list.length) {
        this.commitAction({
          t: 'props',
          list: list.map((s) => ({ s, k: 'color', o: s.color, n: c })),
        });
      }
    }
    this.scheduleSave();
    this.emit();
  }

  public setSize(val: number) {
    this.size = val;
    this.scheduleSave();
    this.emit();
  }

  public toggleSnap() {
    this.snap = !this.snap;
    if (!this.snap && !this.snapToGrid) this.setSnapDot(null);
    this.showToast(this.snap ? 'Magnet aktif' : 'Magnet mati');
    this.scheduleSave();
    this.emit();
  }

  public toggleSnapToGrid() {
    this.snapToGrid = !this.snapToGrid;
    if (!this.snap && !this.snapToGrid) this.setSnapDot(null);
    this.showToast(this.snapToGrid ? 'Snap ke Grid aktif' : 'Snap ke Grid mati');
    this.scheduleSave();
    this.emit();
  }

  public toggleAutoCorrect() {
    this.autoCorrect = !this.autoCorrect;
    this.showToast(
      this.autoCorrect
        ? 'Auto Correct aktif: garis, bidang & lingkaran otomatis'
        : 'Auto Correct mati'
    );
    this.scheduleSave();
    this.emit();
  }

  public toggleShowPlane() {
    this.showPlane = !this.showPlane;
    this.syncPlaneVisuals();
    this.emit();
  }

  public setUnit(unit: UnitType) {
    this.unit = unit;
    this.scheduleSave();
    this.emit();
  }

  // Selection actions
  public selectAll() {
    const visibleStrokes = this.strokes.filter((s) => this.isLayerVisible(s.layerId));
    this.setSelection(visibleStrokes);
  }

  public groupSelected() {
    const sel = this.getSelectedArray();
    if (sel.length < 2) {
      this.showToast('Pilih minimal 2 objek');
      return;
    }
    const g = this.nextGroup++;
    this.commitAction({
      t: 'props',
      list: sel.map((s) => ({ s, k: 'group', o: s.group, n: g })),
    });
    this.showToast('Digrup');
  }

  public ungroupSelected() {
    const groups = new Set(
      this.getSelectedArray()
        .map((s) => s.group)
        .filter((g): g is number => g != null)
    );
    if (!groups.size) {
      this.showToast('Tidak ada grup di pilihan');
      return;
    }
    const targets = this.strokes.filter((s) => s.group != null && groups.has(s.group));
    this.commitAction({
      t: 'props',
      list: targets.map((s) => ({ s, k: 'group', o: s.group, n: null })),
    });
    this.showToast('Grup dilepas');
  }

  public duplicateSelected() {
    const sel = this.getSelectedArray();
    if (!sel.length) return;
    const shift = v3(1, 0, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(0.5);
    const groupMap = new Map<number, number>();
    const clones: StrokeData[] = sel.map((s) => {
      const copy: StrokeData = {
        id: this.nextId++,
        kind: s.kind,
        brushStyle: s.brushStyle,
        shapeType: s.shapeType,
        closed: s.closed,
        noBorder: s.noBorder,
        holes: s.holes
          ? s.holes.map((h) => h.map((p) => [p[0] + shift.x, p[1] + shift.y, p[2] + shift.z, p[3]] as Point4))
          : undefined,
        surfaceRows: s.surfaceRows,
        surfaceCols: s.surfaceCols,
        color: s.color,
        size: s.size,
        group: null,
        layerId: s.layerId,
        layer: 0,
        pts: s.pts.map((p) => [p[0] + shift.x, p[1] + shift.y, p[2] + shift.z, p[3]]),
      };
      if (s.group != null) {
        if (!groupMap.has(s.group)) groupMap.set(s.group, this.nextGroup++);
        copy.group = groupMap.get(s.group)!;
      }
      return copy;
    });
    clones.forEach((c) => {
      c.layer = computeCoplanarLayerIndex(c, this.strokes);
    });
    this.commitAction({ t: 'add', list: clones });
    this.setSelection(clones);
    this.setTransformMode('move');
    this.showToast('Duplikat dibuat — geser ke posisi baru');
  }

  public deleteSelected() {
    const sel = this.getSelectedArray();
    if (sel.length) {
      this.commitAction({ t: 'del', list: sel });
    }
  }

  public clearAll() {
    if (this.strokes.length) {
      this.commitAction({ t: 'del', list: this.strokes.slice() });
      this.showToast('Semua objek dihapus');
    }
  }

  public toggleDeepMode() {
    this.deep = !this.deep;
    this.showToast(
      this.deep
        ? 'Mode anggota: pilih per objek'
        : 'Mode grup: pilih seluruh grup'
    );
    this.emit();
  }

  public setTransformMode(mode: Exclude<TransformMode, null>) {
    this.xf = this.xf === mode ? null : mode;
    this.updateSelectionBoxes();
    if (this.xf) {
      const hints: Record<Exclude<TransformMode, null>, string> = {
        move: 'Seret untuk menggeser',
        rotate: 'Seret untuk memutar',
        scale: 'Seret untuk skala',
      };
      this.showToast(hints[this.xf]);
    }
    this.emit();
  }

  public setAxis(axis: AxisLock) {
    this.axis = axis;
    this.updateSelectionBoxes();
    this.emit();
  }

  // Layer actions
  public addLayer(name?: string) {
    const id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const layerName = name?.trim() || `Layer ${this.nextLayerNum++}`;
    this.layers = [{ id, name: layerName, visible: true }, ...this.layers];
    this.activeLayerId = id;
    this.syncLayerMeshes();
    this.scheduleSave();
    this.showToast(`"${layerName}" dibuat & aktif`);
    this.emit();
  }

  public setActiveLayer(id: string) {
    if (!this.layers.some((l) => l.id === id)) return;
    this.activeLayerId = id;
    this.scheduleSave();
    this.emit();
  }

  public toggleLayerVisibility(id: string) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.visible = !layer.visible;
    this.layers = [...this.layers];
    this.syncLayerMeshes();
    this.scheduleSave();
    this.emit();
  }

  public renameLayer(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.name = trimmed;
    this.layers = [...this.layers];
    this.scheduleSave();
    this.emit();
  }

  public moveLayerOrder(id: string, direction: 'up' | 'down') {
    const idx = this.layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= this.layers.length) return;
    const next = [...this.layers];
    const [removed] = next.splice(idx, 1);
    next.splice(targetIdx, 0, removed);
    this.layers = next;
    this.syncLayerMeshes();
    this.scheduleSave();
    this.emit();
  }

  public deleteLayer(id: string) {
    if (this.layers.length <= 1) {
      this.showToast('Minimal harus ada 1 layer');
      return;
    }
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    const layerStrokes = this.strokes.filter((s) => s.layerId === id);
    if (layerStrokes.length > 0) {
      this.commitAction({ t: 'del', list: layerStrokes });
    }
    this.layers = this.layers.filter((l) => l.id !== id);
    if (this.activeLayerId === id) {
      this.activeLayerId = this.layers[0].id;
    }
    this.syncLayerMeshes();
    this.scheduleSave();
    this.showToast(`Layer "${layer.name}" dihapus`);
    this.emit();
  }

  public moveSelectedToLayer(targetLayerId: string) {
    const targetLayer = this.layers.find((l) => l.id === targetLayerId);
    if (!targetLayer) return;
    const sel = this.getSelectedArray();
    if (!sel.length) {
      this.showToast('Pilih objek terlebih dahulu untuk dipindahkan');
      return;
    }
    const toMove = sel.filter((s) => s.layerId !== targetLayerId);
    if (!toMove.length) {
      this.showToast(`Objek sudah berada di "${targetLayer.name}"`);
      return;
    }
    if (!targetLayer.visible) {
      targetLayer.visible = true;
      this.layers = [...this.layers];
    }
    this.commitAction({
      t: 'props',
      list: toMove.map((s) => ({ s, k: 'layerId', o: s.layerId, n: targetLayerId })),
    });
    this.activeLayerId = targetLayerId;
    this.syncLayerMeshes();
    this.showToast(`${toMove.length} objek dipindahkan ke "${targetLayer.name}"`);
    this.emit();
  }

  public exportPNG() {
    const prevPlane = this.planeGroup.visible;
    const prevMirror = this.mirrorGroup.visible;
    const prevBox = this.boxHelper.visible;
    const prevAxis = this.axisGroup.visible;
    this.planeGroup.visible = false;
    this.mirrorGroup.visible = false;
    this.boxHelper.visible = false;
    this.axisGroup.visible = false;

    const highlighted = [...new Set([...this.selected, ...this.loftQueue])];
    const prevMats = highlighted.map((s) => {
      const m = this.meshMap.get(s.id)!.material as THREE.MeshStandardMaterial;
      return {
        color: m.color.clone(),
        emissive: m.emissive.clone(),
        emissiveIntensity: m.emissiveIntensity,
      };
    });
    highlighted.forEach((s) => {
      const m = this.meshMap.get(s.id)!.material as THREE.MeshStandardMaterial;
      m.color.set(s.color);
      if (s.brushStyle === 'glow') {
        m.emissive.set(s.color);
        m.emissiveIntensity = 0.52;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    });

    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.canvas.toDataURL('image/png');

    this.planeGroup.visible = prevPlane;
    this.mirrorGroup.visible = prevMirror;
    this.boxHelper.visible = prevBox;
    this.axisGroup.visible = prevAxis;
    highlighted.forEach((s, i) => {
      const m = this.meshMap.get(s.id)!.material as THREE.MeshStandardMaterial;
      m.color.copy(prevMats[i].color);
      m.emissive.copy(prevMats[i].emissive);
      m.emissiveIntensity = prevMats[i].emissiveIntensity;
    });
    this.needsRender = true;

    const fileName = `sketch3d-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
    const bridge = (window as unknown as { AndroidBridge?: { saveImage?: (b64: string, name: string) => boolean } })
      .AndroidBridge;
    if (bridge?.saveImage) {
      const ok = bridge.saveImage(dataUrl.split(',')[1], fileName);
      this.showToast(
        ok ? 'Tersimpan di Galeri (Pictures/Sketch3D)' : 'Gagal menyimpan gambar'
      );
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      this.showToast('Gambar diunduh');
    }
  }

  public showToast(text: string) {
    this.toast = { text, key: ++this.toastSeq };
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast = null;
      this.emit();
    }, 2200);
    this.emit();
  }

  private buildFootnote(): SelectionFootnoteInfo | null {
    const sel = this.getSelectedArray();
    if (!sel.length) return null;

    const layerNameMap = new Map(this.layers.map((l) => [l.id, l.name]));
    const layerIds: string[] = [];
    const layerNames: string[] = [];
    for (const s of sel) {
      if (!layerIds.includes(s.layerId)) {
        layerIds.push(s.layerId);
        layerNames.push(layerNameMap.get(s.layerId) || 'Layer 1');
      }
    }

    if (sel.length === 1) {
      const s = sel[0];
      const metrics = computeStrokeLengthMeters(s);
      const volumeCubicMeters = computeStrokeVolumeCubicMeters(s);
      return {
        count: 1,
        layerNames,
        primaryLayerId: s.layerId,
        isSingleLine: metrics.isStraightLine,
        lineLengthMeters: metrics.isStraightLine ? metrics.length : null,
        totalLengthMeters: metrics.length,
        diameterMeters: metrics.diameter,
        volumeCubicMeters,
        shapeType: s.shapeType || (s.kind === 'fill' ? 'polygon' : 'free'),
      };
    }

    let totalLen = 0;
    let totalVol = 0;
    let allStraightLines = true;
    for (const s of sel) {
      const m = computeStrokeLengthMeters(s);
      totalLen += m.length;
      totalVol += computeStrokeVolumeCubicMeters(s);
      if (!m.isStraightLine) allStraightLines = false;
    }

    return {
      count: sel.length,
      layerNames,
      primaryLayerId: layerIds.length === 1 ? layerIds[0] : null,
      isSingleLine: allStraightLines,
      lineLengthMeters: allStraightLines ? totalLen : null,
      totalLengthMeters: totalLen,
      diameterMeters: null,
      volumeCubicMeters: totalVol,
      shapeType: 'mixed',
    };
  }

  public getLayerStrokeCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const l of this.layers) counts[l.id] = 0;
    for (const s of this.strokes) {
      counts[s.layerId] = (counts[s.layerId] || 0) + 1;
    }
    return counts;
  }

  public emit() {
    const sel = this.getSelectedArray();
    const groups = new Set(sel.map((s) => s.group).filter((g): g is number => g != null));
    const singleColor =
      sel.length > 0 && sel.every((s) => s.color === sel[0].color) ? sel[0].color : null;

    this.onChange({
      tool: this.tool,
      plane: this.plane,
      activeView: this.activeView,
      guideShape: this.guideShape,
      brushStyle: this.brushStyle,
      theme: this.theme,
      mirrorEnabled: this.mirrorEnabled,
      mirrorAxis: this.mirrorAxis,
      loftQueueCount: this.loftQueue.length,
      offset: this.offsets[this.plane],
      color: this.color,
      size: this.size,
      showPlane: this.showPlane,
      snap: this.snap,
      snapToGrid: this.snapToGrid,
      autoCorrect: this.autoCorrect,
      deep: this.deep,
      xf: this.xf,
      axis: this.axis,
      unit: this.unit,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      hasStrokes: this.strokes.length > 0,
      selectedCount: sel.length,
      selectedGroupCount: groups.size,
      selectedColor: singleColor,
      layers: this.layers.map((l) => ({ ...l })),
      activeLayerId: this.activeLayerId,
      footnote: this.buildFootnote(),
      snapDot: this.snapDot,
      marquee: { ...this.marquee },
      toast: this.toast,
      contextLost: this.contextLost,
    });
  }
}
