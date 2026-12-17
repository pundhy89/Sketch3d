import type * as THREE from 'three';
import { PLANE_BASES } from './autocorrect';
import type { PlaneType, Point4, StrokeData } from './types';

interface Vec2 {
  x: number;
  y: number;
}

interface Seg2 {
  a: Vec2;
  b: Vec2;
  radius: number;
  strokeId: number;
}

export type SmartPaintOutcome =
  | { ok: true; pts: Point4[]; holes: Point4[][] }
  | { ok: false; reason: string };

function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointSegDistSq(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return (p.x - (a.x + t * dx)) ** 2 + (p.y - (a.y + t * dy)) ** 2;
}

function closestPointOnSeg(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function raySegmentIntersect(
  origin: Vec2,
  dir: Vec2,
  a: Vec2,
  b: Vec2,
  maxDist: number
): Vec2 | null {
  const rx = dir.x;
  const ry = dir.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const rxs = rx * sy - ry * sx;
  if (Math.abs(rxs) < 1e-8) return null;
  const qpx = a.x - origin.x;
  const qpy = a.y - origin.y;
  const t = (qpx * sy - qpy * sx) / rxs;
  const u = (qpx * ry - qpy * rx) / rxs;
  if (t > 1e-4 && t <= maxDist && u >= -0.02 && u <= 1.02) {
    return { x: origin.x + t * rx, y: origin.y + t * ry };
  }
  return null;
}

function rdp2D(points: Vec2[], eps: number): Vec2[] {
  if (points.length <= 2) return points.slice();
  let maxDistSq = 0;
  let idx = 0;
  const start = points[0];
  const end = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d2 = pointSegDistSq(points[i], start, end);
    if (d2 > maxDistSq) {
      maxDistSq = d2;
      idx = i;
    }
  }
  if (maxDistSq > eps * eps) {
    const left = rdp2D(points.slice(0, idx + 1), eps);
    const right = rdp2D(points.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function simplifyClosedContour(pts: Vec2[], eps: number): Vec2[] {
  if (pts.length < 4) return pts;
  let farIdx = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = dist2(pts[0], pts[i]);
    if (d > farD) {
      farD = d;
      farIdx = i;
    }
  }
  const h1 = rdp2D(pts.slice(0, farIdx + 1), eps);
  const h2 = rdp2D(pts.slice(farIdx).concat([pts[0]]), eps);
  return h1.slice(0, -1).concat(h2.slice(0, -1));
}

function buildSmartGapBridges(
  strokesOnPlane: Array<{ stroke: StrokeData; pts2: Vec2[] }>,
  baseSegs: Seg2[],
  seed: Vec2,
  maxBridgeDist: number
): Seg2[] {
  const bridges: Seg2[] = [];

  // Identify open endpoints (start and end of open 'pen' strokes)
  interface OpenEnd {
    pt: Vec2;
    outDir: Vec2;
    strokeId: number;
  }
  const openEnds: OpenEnd[] = [];

  for (const { stroke, pts2 } of strokesOnPlane) {
    const isClosed = stroke.kind === 'fill' || Boolean(stroke.closed);
    if (isClosed || pts2.length < 2) continue;
    const first = pts2[0];
    const last = pts2[pts2.length - 1];
    if (dist2(first, last) < 0.025) continue;

    // Start endpoint outward tangent points opposite to (pts2[1] - pts2[0])
    const dStart = { x: pts2[0].x - pts2[1].x, y: pts2[0].y - pts2[1].y };
    const lenS = Math.hypot(dStart.x, dStart.y) || 1;
    openEnds.push({
      pt: first,
      outDir: { x: dStart.x / lenS, y: dStart.y / lenS },
      strokeId: stroke.id,
    });

    // End endpoint outward tangent points along (pts2[last] - pts2[last-1])
    const n = pts2.length;
    const dEnd = { x: pts2[n - 1].x - pts2[n - 2].x, y: pts2[n - 1].y - pts2[n - 2].y };
    const lenE = Math.hypot(dEnd.x, dEnd.y) || 1;
    openEnds.push({
      pt: last,
      outDir: { x: dEnd.x / lenE, y: dEnd.y / lenE },
      strokeId: stroke.id,
    });
  }

  for (let i = 0; i < openEnds.length; i++) {
    const e = openEnds[i];
    // Skip if already touching another segment closely
    let alreadyConnected = false;
    for (const seg of baseSegs) {
      if (seg.strokeId === e.strokeId) continue;
      if (pointSegDistSq(e.pt, seg.a, seg.b) < 0.03 * 0.03) {
        alreadyConnected = true;
        break;
      }
    }
    if (alreadyConnected) continue;

    let bestTarget: Vec2 | null = null;
    let bestScore = Infinity;

    // 1) Ray extension along tangent direction to any nearby stroke segment
    for (const seg of baseSegs) {
      if (seg.strokeId === e.strokeId) continue;
      const hit = raySegmentIntersect(e.pt, e.outDir, seg.a, seg.b, maxBridgeDist);
      if (hit) {
        const d = dist2(e.pt, hit);
        if (d < bestScore && pointSegDistSq(seed, e.pt, hit) > 0.03 * 0.03) {
          bestScore = d * 0.7; // Strong preference for natural line continuation
          bestTarget = hit;
        }
      }
    }

    // 2) Nearest other open endpoint within bridge radius
    for (let j = 0; j < openEnds.length; j++) {
      if (i === j) continue;
      const other = openEnds[j];
      const d = dist2(e.pt, other.pt);
      if (d > maxBridgeDist || d < 1e-4) continue;
      if (pointSegDistSq(seed, e.pt, other.pt) <= 0.03 * 0.03) continue;
      if (d < bestScore) {
        bestScore = d;
        bestTarget = other.pt;
      }
    }

    // 3) Nearest perpendicular snap onto any other segment if very close gap
    for (const seg of baseSegs) {
      if (seg.strokeId === e.strokeId) continue;
      const proj = closestPointOnSeg(e.pt, seg.a, seg.b);
      const d = dist2(e.pt, proj);
      if (d <= maxBridgeDist * 0.72 && d < bestScore && pointSegDistSq(seed, e.pt, proj) > 0.03 * 0.03) {
        bestScore = d;
        bestTarget = proj;
      }
    }

    if (bestTarget) {
      bridges.push({
        a: e.pt,
        b: bestTarget,
        radius: 0.015,
        strokeId: -1,
      });
    }
  }

  return bridges;
}

// Trace outer contour (CCW / CW) of a connected binary mask using edge-loop walking
function traceMaskContours(
  mask: Uint8Array,
  w: number,
  h: number,
  originX: number,
  originY: number,
  cellSize: number
): Vec2[][] {
  // Directed half-edges around grid corners (0..w, 0..h)
  // A filled pixel (gx, gy) sits in [gx, gx+1] x [gy, gy+1]
  // Collect directed boundary edges keeping filled pixel on the left
  const edgeMap = new Map<number, number[]>();
  const key = (cx: number, cy: number) => cy * (w + 1) + cx;

  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const k0 = key(x0, y0);
    const k1 = key(x1, y1);
    const arr = edgeMap.get(k0);
    if (arr) arr.push(k1);
    else edgeMap.set(k0, [k1]);
  };

  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      if (!mask[gy * w + gx]) continue;
      // Top edge (gy - 1 is empty) -> (gx+1, gy) to (gx, gy)
      if (gy === 0 || !mask[(gy - 1) * w + gx]) addEdge(gx + 1, gy, gx, gy);
      // Bottom edge (gy + 1 is empty) -> (gx, gy+1) to (gx+1, gy+1)
      if (gy === h - 1 || !mask[(gy + 1) * w + gx]) addEdge(gx, gy + 1, gx + 1, gy + 1);
      // Left edge (gx - 1 is empty) -> (gx, gy) to (gx, gy+1)
      if (gx === 0 || !mask[gy * w + (gx - 1)]) addEdge(gx, gy, gx, gy + 1);
      // Right edge (gx + 1 is empty) -> (gx+1, gy+1) to (gx+1, gy)
      if (gx === w - 1 || !mask[gy * w + (gx + 1)]) addEdge(gx + 1, gy + 1, gx + 1, gy);
    }
  }

  const loops: Vec2[][] = [];
  for (const [startKey, nexts] of edgeMap) {
    while (nexts.length > 0) {
      const loop: Vec2[] = [];
      let curr = startKey;
      let next = nexts.pop()!;
      const start = curr;
      let guard = 0;

      while (guard++ < (w + 1) * (h + 1) * 2) {
        const cx = curr % (w + 1);
        const cy = Math.floor(curr / (w + 1));
        loop.push({
          x: originX + cx * cellSize,
          y: originY + cy * cellSize,
        });
        if (next === start) break;
        const candidates = edgeMap.get(next);
        if (!candidates || candidates.length === 0) break;
        curr = next;
        next = candidates.pop()!;
      }

      if (loop.length >= 4) {
        loops.push(loop);
      }
    }
  }

  // Sort loops by absolute signed area descending (largest = outer boundary, smaller = holes)
  const areaOf = (pts: Vec2[]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return a * 0.5;
  };

  loops.sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)));
  return loops;
}

export function computeSmartPaintRegion(
  seedWorld: THREE.Vector3,
  plane: PlaneType,
  planeOffset: number,
  strokes: StrokeData[],
  isLayerVisible: (layerId: string) => boolean
): SmartPaintOutcome {
  const basis = PLANE_BASES[plane];
  const project2 = (x: number, y: number, z: number): Vec2 => ({
    x: x * basis.u.x + y * basis.u.y + z * basis.u.z,
    y: x * basis.v.x + y * basis.v.y + z * basis.v.z,
  });
  const to3D = (p: Vec2): Point4 => [
    basis.u.x * p.x + basis.v.x * p.y + basis.n.x * planeOffset,
    basis.u.y * p.x + basis.v.y * p.y + basis.n.y * planeOffset,
    basis.u.z * p.x + basis.v.z * p.y + basis.n.z * planeOffset,
    1,
  ];

  const seed = project2(seedWorld.x, seedWorld.y, seedWorld.z);

  // Collect all visible strokes lying close to the active drawing plane
  const strokesOnPlane: Array<{ stroke: StrokeData; pts2: Vec2[] }> = [];
  const baseSegs: Seg2[] = [];
  let minX = seed.x;
  let maxX = seed.x;
  let minY = seed.y;
  let maxY = seed.y;

  const PLANE_TOL = 0.16;

  for (const s of strokes) {
    if (!isLayerVisible(s.layerId)) continue;
    const nearPts: Vec2[] = [];
    let anyNear = false;
    for (const p of s.pts) {
      const nDist = Math.abs(
        p[0] * basis.n.x + p[1] * basis.n.y + p[2] * basis.n.z - planeOffset
      );
      if (nDist <= PLANE_TOL) anyNear = true;
      const p2 = project2(p[0], p[1], p[2]);
      nearPts.push(p2);
    }
    if (!anyNear || nearPts.length < 2) continue;

    strokesOnPlane.push({ stroke: s, pts2: nearPts });
    for (const p2 of nearPts) {
      if (p2.x < minX) minX = p2.x;
      if (p2.x > maxX) maxX = p2.x;
      if (p2.y < minY) minY = p2.y;
      if (p2.y > maxY) maxY = p2.y;
    }

    const isClosed = s.kind === 'fill' || Boolean(s.closed);
    const segCount = isClosed ? nearPts.length : nearPts.length - 1;
    const strokeR = Math.max(0.015, (s.size || 0.05) * 0.45);
    for (let i = 0; i < segCount; i++) {
      baseSegs.push({
        a: nearPts[i],
        b: nearPts[(i + 1) % nearPts.length],
        radius: strokeR,
        strokeId: s.id,
      });
    }
  }

  if (baseSegs.length === 0) {
    return { ok: false, reason: 'Buat garis pembatas bidang terlebih dahulu' };
  }

  const span = Math.max(maxX - minX, maxY - minY, 1.0);
  const pad = Math.max(0.35, span * 0.12);
  const boxMinX = minX - pad;
  const boxMaxX = maxX + pad;
  const boxMinY = minY - pad;
  const boxMaxY = maxY + pad;
  const widthWorld = boxMaxX - boxMinX;
  const heightWorld = boxMaxY - boxMinY;

  const GRID_MAX = 360;
  const cellSize = Math.max(widthWorld, heightWorld) / GRID_MAX;
  const gw = Math.max(32, Math.ceil(widthWorld / cellSize));
  const gh = Math.max(32, Math.ceil(heightWorld / cellSize));

  // Progressive bridge passes: try gentle bridge first (0.45m), then adaptive bridge if needed
  const bridgeRadii = [
    Math.min(0.45, Math.max(0.22, span * 0.09)),
    Math.min(0.85, Math.max(0.45, span * 0.18)),
  ];

  for (const maxBridgeDist of bridgeRadii) {
    const bridges = buildSmartGapBridges(strokesOnPlane, baseSegs, seed, maxBridgeDist);
    const allSegs = baseSegs.concat(bridges);

    const barrier = new Uint8Array(gw * gh);
    const drawSegOnGrid = (seg: Seg2) => {
      const rCells = Math.max(1, Math.ceil(seg.radius / cellSize));
      const x0 = Math.floor((seg.a.x - boxMinX) / cellSize);
      const y0 = Math.floor((seg.a.y - boxMinY) / cellSize);
      const x1 = Math.floor((seg.b.x - boxMinX) / cellSize);
      const y1 = Math.floor((seg.b.y - boxMinY) / cellSize);
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);

      for (let s = 0; s <= steps; s++) {
        const cx = Math.round(x0 + ((x1 - x0) * s) / steps);
        const cy = Math.round(y0 + ((y1 - y0) * s) / steps);
        for (let oy = -rCells; oy <= rCells; oy++) {
          const py = cy + oy;
          if (py < 0 || py >= gh) continue;
          for (let ox = -rCells; ox <= rCells; ox++) {
            const px = cx + ox;
            if (px < 0 || px >= gw) continue;
            if (ox * ox + oy * oy <= rCells * rCells + 0.5) {
              barrier[py * gw + px] = 1;
            }
          }
        }
      }
    };

    for (const seg of allSegs) drawSegOnGrid(seg);

    // Find non-barrier seed cell close to clicked point
    let sx = Math.max(1, Math.min(gw - 2, Math.floor((seed.x - boxMinX) / cellSize)));
    let sy = Math.max(1, Math.min(gh - 2, Math.floor((seed.y - boxMinY) / cellSize)));

    if (barrier[sy * gw + sx]) {
      let found = false;
      for (let r = 1; r <= 4 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          for (let dx = -r; dx <= r && !found; dx++) {
            const nx = sx + dx;
            const ny = sy + dy;
            if (nx > 0 && nx < gw - 1 && ny > 0 && ny < gh - 1 && !barrier[ny * gw + nx]) {
              sx = nx;
              sy = ny;
              found = true;
            }
          }
        }
      }
      if (!found) continue;
    }

    // BFS flood fill from seed
    const mask = new Uint8Array(gw * gh);
    const queue = new Int32Array(gw * gh);
    let head = 0;
    let tail = 0;
    const startIdx = sy * gw + sx;
    mask[startIdx] = 1;
    queue[tail++] = startIdx;

    let escaped = false;
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % gw;
      const y = (idx - x) / gw;
      if (x === 0 || x === gw - 1 || y === 0 || y === gh - 1) {
        escaped = true;
        break;
      }
      const neighbors = [idx - 1, idx + 1, idx - gw, idx + gw];
      for (const nIdx of neighbors) {
        if (!barrier[nIdx] && !mask[nIdx]) {
          mask[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }

    if (escaped || tail < 6) {
      continue;
    }

    // Dilate mask by 1 cell into barrier edges so painted fill meets the center of bounding lines cleanly
    const dilated = new Uint8Array(mask);
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1; x < gw - 1; x++) {
        const idx = y * gw + x;
        if (mask[idx]) continue;
        if (
          mask[idx - 1] ||
          mask[idx + 1] ||
          mask[idx - gw] ||
          mask[idx + gw]
        ) {
          dilated[idx] = 1;
        }
      }
    }

    const loops = traceMaskContours(dilated, gw, gh, boxMinX, boxMinY, cellSize);
    if (!loops.length) continue;

    const simpEps = cellSize * 1.45;
    const outer2D = simplifyClosedContour(loops[0], simpEps);
    if (outer2D.length < 3) continue;

    const holes3D: Point4[][] = [];
    for (let i = 1; i < loops.length; i++) {
      if (loops[i].length < 8) continue;
      const h2 = simplifyClosedContour(loops[i], simpEps);
      if (h2.length >= 3) {
        holes3D.push(h2.map(to3D));
      }
    }

    return {
      ok: true,
      pts: outer2D.map(to3D),
      holes: holes3D,
    };
  }

  return {
    ok: false,
    reason: 'Bidang belum tertutup — dekatkan garis pembatas agar warna tidak melubar',
  };
}
