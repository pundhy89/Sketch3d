import * as THREE from 'three';
import type { Point4, StrokeData } from './types';

export const LAYER_OFFSET_EPS = 4e-4;

function pushVec3(arr: number[], v: THREE.Vector3) {
  arr.push(v.x, v.y, v.z);
}

export function dedupePts(pts: Point4[], closed = false): Point4[] {
  if (!pts.length) return [];
  const out: Point4[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    if (
      Math.hypot(prev[0] - pts[i][0], prev[1] - pts[i][1], prev[2] - pts[i][2]) > 1e-5
    ) {
      out.push(pts[i]);
    }
  }
  if (closed && out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-5) {
      out.pop();
    }
  }
  return out;
}

export function buildRibbonPositions(pts: Point4[], size: number, closed = false): number[] {
  const out: number[] = [];
  if (!pts.length) return out;
  const clean = dedupePts(pts, closed);
  const n = clean.length;
  if (n === 1) {
    return buildTubePositions(pts, size, closed);
  }

  const vecs = clean.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const halfWidths = clean.map((p) =>
    Math.max(size * (p[3] === undefined ? 1 : p[3]) * 0.9, 0.008)
  );
  const leftPts: THREE.Vector3[] = [];
  const rightPts: THREE.Vector3[] = [];

  let refUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const prev = vecs[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = vecs[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tan = next.clone().sub(prev);
    if (tan.lengthSq() < 1e-12) tan.set(1, 0, 0);
    else tan.normalize();

    if (Math.abs(tan.dot(refUp)) > 0.92) {
      refUp = Math.abs(tan.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    }
    const side = tan.clone().cross(refUp).normalize();
    leftPts.push(vecs[i].clone().addScaledVector(side, halfWidths[i]));
    rightPts.push(vecs[i].clone().addScaledVector(side, -halfWidths[i]));
  }

  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    pushVec3(out, leftPts[i]);
    pushVec3(out, rightPts[i]);
    pushVec3(out, leftPts[j]);

    pushVec3(out, rightPts[i]);
    pushVec3(out, rightPts[j]);
    pushVec3(out, leftPts[j]);
  }
  return out;
}

export function buildTubePositions(pts: Point4[], size: number, closed = false): number[] {
  const out: number[] = [];
  if (!pts.length) return out;
  const clean = dedupePts(pts, closed);
  const n = clean.length;
  const radii = clean.map((p) => Math.max(size * (p[3] === undefined ? 1 : p[3]) * 0.5, 0.004));

  if (n === 1) {
    const ico = new THREE.IcosahedronGeometry(radii[0], 1).toNonIndexed();
    const pos = ico.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      out.push(pos[i] + clean[0][0], pos[i + 1] + clean[0][1], pos[i + 2] + clean[0][2]);
    }
    ico.dispose();
    return out;
  }

  const vecs = clean.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const tangents = vecs.map((_, i) => {
    const prev = vecs[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = vecs[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const dir = next.clone().sub(prev);
    return dir.lengthSq() < 1e-12 ? new THREE.Vector3(1, 0, 0) : dir.normalize();
  });

  const sides = 6;
  const rings: THREE.Vector3[][] = [];
  let normal = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);

  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    normal = normal.clone().addScaledVector(t, -normal.dot(t));
    if (normal.lengthSq() < 1e-8) {
      normal =
        Math.abs(t.y) < 0.9
          ? new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y)
          : new THREE.Vector3(1, 0, 0).addScaledVector(t, -t.x);
    }
    normal.normalize();
    const binormal = t.clone().cross(normal);
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      ring.push(
        vecs[i]
          .clone()
          .addScaledVector(normal, Math.cos(ang) * radii[i])
          .addScaledVector(binormal, Math.sin(ang) * radii[i])
      );
    }
    rings.push(ring);
  }

  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const rA = rings[i];
    const rB = rings[(i + 1) % n];
    for (let s = 0; s < sides; s++) {
      const sNext = (s + 1) % sides;
      pushVec3(out, rA[s]);
      pushVec3(out, rA[sNext]);
      pushVec3(out, rB[s]);
      pushVec3(out, rA[sNext]);
      pushVec3(out, rB[sNext]);
      pushVec3(out, rB[s]);
    }
  }

  if (!closed) {
    for (const [ringIdx, centerIdx] of [
      [0, 0],
      [n - 1, n - 1],
    ] as const) {
      for (let s = 0; s < sides; s++) {
        pushVec3(out, vecs[centerIdx]);
        pushVec3(out, rings[ringIdx][s]);
        pushVec3(out, rings[ringIdx][(s + 1) % sides]);
      }
    }
  }

  return out;
}

export function computePolygonPlane(pts: Point4[]): { n: THREE.Vector3; d: number } | null {
  const nVec = new THREE.Vector3(0, 0, 0);
  const len = pts.length;
  for (let i = 0; i < len; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % len];
    nVec.x += (a[1] - b[1]) * (a[2] + b[2]);
    nVec.y += (a[2] - b[2]) * (a[0] + b[0]);
    nVec.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  if (nVec.lengthSq() < 1e-12) return null;
  nVec.normalize();
  const ax = Math.abs(nVec.x);
  const ay = Math.abs(nVec.y);
  const az = Math.abs(nVec.z);
  const dominant = ax >= ay && ax >= az ? nVec.x : ay >= az ? nVec.y : nVec.z;
  if (dominant < 0) nVec.negate();

  let sumD = 0;
  for (const p of pts) {
    sumD += p[0] * nVec.x + p[1] * nVec.y + p[2] * nVec.z;
  }
  return { n: nVec, d: sumD / len };
}

export function buildFillPositions(stroke: StrokeData): number[] {
  const out: number[] = [];
  const clean = dedupePts(stroke.pts, true);
  if (clean.length < 3) return out;
  const plane = computePolygonPlane(clean);
  if (!plane) return out;

  const u = (Math.abs(plane.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0))
    .clone()
    .cross(plane.n)
    .normalize();
  const v = plane.n.clone().cross(u);
  const vecs = clean.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const contour = vecs.map((p) => new THREE.Vector2(p.dot(u), p.dot(v)));

  const allVerts: THREE.Vector3[] = [...vecs];
  const holeContours: THREE.Vector2[][] = [];
  if (stroke.holes && stroke.holes.length > 0) {
    for (const hPts of stroke.holes) {
      const cleanHole = dedupePts(hPts, true);
      if (cleanHole.length < 3) continue;
      const holeVecs = cleanHole.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      holeContours.push(holeVecs.map((p) => new THREE.Vector2(p.dot(u), p.dot(v))));
      allVerts.push(...holeVecs);
    }
  }

  let tris: number[][] = [];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, holeContours);
  } catch {
    tris = [];
  }

  if (tris.length) {
    for (const tri of tris) {
      for (const idx of tri) {
        if (allVerts[idx]) pushVec3(out, allVerts[idx]);
      }
    }
  } else {
    const center = new THREE.Vector3(0, 0, 0);
    vecs.forEach((p) => center.add(p));
    center.divideScalar(vecs.length);
    for (let i = 0; i < vecs.length; i++) {
      pushVec3(out, center);
      pushVec3(out, vecs[i]);
      pushVec3(out, vecs[(i + 1) % vecs.length]);
    }
  }

  const offset = (stroke.layer || 0) * LAYER_OFFSET_EPS;
  if (offset) {
    for (let i = 0; i < out.length; i += 3) {
      out[i] += plane.n.x * offset;
      out[i + 1] += plane.n.y * offset;
      out[i + 2] += plane.n.z * offset;
    }
  }
  return out;
}

export function buildSurfacePositions(stroke: StrokeData): number[] {
  const out: number[] = [];
  const rows = stroke.surfaceRows || 0;
  const cols = stroke.surfaceCols || 0;
  if (rows < 2 || cols < 2 || stroke.pts.length < rows * cols) return out;

  const at = (r: number, c: number) => stroke.pts[r * cols + c];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const p00 = at(r, c);
      const p10 = at(r + 1, c);
      const p11 = at(r + 1, c + 1);
      const p01 = at(r, c + 1);

      out.push(p00[0], p00[1], p00[2]);
      out.push(p10[0], p10[1], p10[2]);
      out.push(p01[0], p01[1], p01[2]);

      out.push(p10[0], p10[1], p10[2]);
      out.push(p11[0], p11[1], p11[2]);
      out.push(p01[0], p01[1], p01[2]);
    }
  }
  return out;
}

export function buildStrokePositions(stroke: StrokeData): number[] {
  if (stroke.kind === 'surface') {
    return buildSurfacePositions(stroke);
  }
  if (stroke.kind === 'fill') {
    const fill = buildFillPositions(stroke);
    if (stroke.noBorder) return fill;
    const borderPts: Point4[] = stroke.pts.map((p) => [p[0], p[1], p[2], 1]);
    return fill.concat(
      buildTubePositions(borderPts, Math.max(0.012, stroke.size * 0.3), true)
    );
  }
  if (stroke.brushStyle === 'ribbon') {
    return buildRibbonPositions(stroke.pts, stroke.size, Boolean(stroke.closed));
  }
  if (stroke.brushStyle === 'glow') {
    return buildTubePositions(stroke.pts, stroke.size * 1.15, Boolean(stroke.closed));
  }
  return buildTubePositions(stroke.pts, stroke.size, Boolean(stroke.closed));
}

export function buildStrokeGeometry(stroke: StrokeData): THREE.BufferGeometry {
  const positions = buildStrokePositions(stroke);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geom.computeVertexNormals();
  return geom;
}

export function computeCoplanarLayerIndex(target: StrokeData, allStrokes: StrokeData[]): number {
  if (target.kind !== 'fill') return 0;
  const targetPlane = computePolygonPlane(dedupePts(target.pts, true));
  if (!targetPlane) return 0;
  let maxLayer = -1;
  for (const s of allStrokes) {
    if (s === target || s.kind !== 'fill') continue;
    const plane = computePolygonPlane(dedupePts(s.pts, true));
    if (
      plane &&
      Math.abs(targetPlane.n.dot(plane.n)) > 0.9995 &&
      Math.abs(targetPlane.d - plane.d) < 0.003
    ) {
      maxLayer = Math.max(maxLayer, s.layer || 0);
    }
  }
  return maxLayer + 1;
}

export function computeStrokeLengthMeters(stroke: StrokeData): {
  length: number;
  isStraightLine: boolean;
  diameter: number | null;
} {
  if (stroke.kind === 'surface') {
    const rows = stroke.surfaceRows || 0;
    const cols = stroke.surfaceCols || 0;
    if (rows < 2 || cols < 2 || stroke.pts.length < rows * cols) {
      return { length: 0, isStraightLine: false, diameter: null };
    }
    let perim = 0;
    for (let c = 1; c < cols; c++) {
      const a = stroke.pts[c - 1];
      const b = stroke.pts[c];
      perim += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const c2 = stroke.pts[(rows - 1) * cols + c - 1];
      const d2 = stroke.pts[(rows - 1) * cols + c];
      perim += Math.hypot(d2[0] - c2[0], d2[1] - c2[1], d2[2] - c2[2]);
    }
    for (let r = 1; r < rows; r++) {
      const a = stroke.pts[(r - 1) * cols];
      const b = stroke.pts[r * cols];
      perim += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const c2 = stroke.pts[(r - 1) * cols + cols - 1];
      const d2 = stroke.pts[r * cols + cols - 1];
      perim += Math.hypot(d2[0] - c2[0], d2[1] - c2[1], d2[2] - c2[2]);
    }
    return { length: perim, isStraightLine: false, diameter: null };
  }

  const pts = stroke.pts;
  if (pts.length < 2) {
    return { length: 0, isStraightLine: false, diameter: null };
  }
  const closed = stroke.kind === 'fill' || Boolean(stroke.closed);
  let length = 0;
  for (let i = 1; i < pts.length; i++) {
    length += Math.hypot(
      pts[i][0] - pts[i - 1][0],
      pts[i][1] - pts[i - 1][1],
      pts[i][2] - pts[i - 1][2]
    );
  }
  if (closed && pts.length >= 3) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    length += Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]);
  }

  let isStraightLine = false;
  if (!closed && stroke.kind === 'pen') {
    if (pts.length === 2 || stroke.shapeType === 'line') {
      isStraightLine = true;
    } else {
      const a = new THREE.Vector3(pts[0][0], pts[0][1], pts[0][2]);
      const b = new THREE.Vector3(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[pts.length - 1][2]);
      const chord = a.distanceTo(b);
      if (chord > 0.02 && length / chord < 1.015) {
        isStraightLine = true;
      }
    }
  }

  let diameter: number | null = null;
  if (stroke.shapeType === 'circle' && pts.length >= 6) {
    diameter = length / Math.PI;
  }

  return { length, isStraightLine, diameter };
}

function polygonArea2D(pts: Point4[], u: THREE.Vector3, v: THREE.Vector3): number {
  if (pts.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ax = a[0] * u.x + a[1] * u.y + a[2] * u.z;
    const ay = a[0] * v.x + a[1] * v.y + a[2] * v.z;
    const bx = b[0] * u.x + b[1] * u.y + b[2] * u.z;
    const by = b[0] * v.x + b[1] * v.y + b[2] * v.z;
    area += ax * by - bx * ay;
  }
  return Math.abs(area) * 0.5;
}

export function computeStrokeVolumeCubicMeters(stroke: StrokeData): number {
  if (stroke.kind === 'surface') {
    const pos = buildSurfacePositions(stroke);
    let area = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    for (let i = 0; i + 8 < pos.length; i += 9) {
      a.set(pos[i], pos[i + 1], pos[i + 2]);
      b.set(pos[i + 3], pos[i + 4], pos[i + 5]);
      c.set(pos[i + 6], pos[i + 7], pos[i + 8]);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      area += ab.cross(ac).length() * 0.5;
    }
    const thickness = Math.max(stroke.size, 0.02);
    return area * thickness;
  }

  if (stroke.kind === 'fill') {
    const clean = dedupePts(stroke.pts, true);
    if (clean.length < 3) return 0;
    const plane = computePolygonPlane(clean);
    if (!plane) return 0;
    const u = (Math.abs(plane.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0))
      .clone()
      .cross(plane.n)
      .normalize();
    const v = plane.n.clone().cross(u);

    let area = polygonArea2D(clean, u, v);
    if (stroke.holes) {
      for (const hole of stroke.holes) {
        area = Math.max(0, area - polygonArea2D(dedupePts(hole, true), u, v));
      }
    }
    const thickness = Math.max(stroke.size, 0.02);
    let vol = area * thickness;

    if (!stroke.noBorder) {
      const { length } = computeStrokeLengthMeters(stroke);
      const rBorder = Math.max(0.012, stroke.size * 0.3) * 0.5;
      vol += Math.PI * rBorder * rBorder * length;
    }
    return vol;
  }

  // 'pen' cylindrical tube volume (with conical frustum segments for variable pressure)
  const clean = dedupePts(stroke.pts, Boolean(stroke.closed));
  if (!clean.length) return 0;
  if (clean.length === 1) {
    const r = Math.max(stroke.size * (clean[0][3] ?? 1) * 0.5, 0.004);
    return (4 / 3) * Math.PI * r * r * r;
  }

  const closed = Boolean(stroke.closed);
  const segCount = closed ? clean.length : clean.length - 1;
  let vol = 0;
  for (let i = 0; i < segCount; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % clean.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const rA = Math.max(stroke.size * (a[3] ?? 1) * 0.5, 0.004);
    const rB = Math.max(stroke.size * (b[3] ?? 1) * 0.5, 0.004);
    vol += ((Math.PI * segLen) / 3) * (rA * rA + rA * rB + rB * rB);
  }
  return vol;
}
