import * as THREE from 'three';
import type { Point4, StrokeData } from './types';

function resamplePolyline(pts: Point4[], count: number, closed: boolean): THREE.Vector3[] {
  if (pts.length === 0) return [];
  const src = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  if (closed && src.length > 2) src.push(src[0].clone());
  if (src.length === 1) return Array.from({ length: count }, () => src[0].clone());

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < src.length; i++) {
    total += src[i].distanceTo(src[i - 1]);
    cum.push(total);
  }
  if (total < 1e-6) return Array.from({ length: count }, () => src[0].clone());

  const out: THREE.Vector3[] = [];
  for (let k = 0; k < count; k++) {
    const target = (k / (count - 1)) * total;
    let idx = 0;
    while (idx < cum.length - 2 && cum[idx + 1] < target) idx++;
    const segLen = cum[idx + 1] - cum[idx];
    const t = segLen > 1e-8 ? (target - cum[idx]) / segLen : 0;
    out.push(src[idx].clone().lerp(src[idx + 1], t));
  }
  return out;
}

export function buildLoftSurface(
  curves: StrokeData[],
  color: string,
  size: number,
  layerId: string,
  id: number
): StrokeData | null {
  const validCurves = curves.filter((c) => c.kind !== 'surface' && c.pts.length >= 2);
  if (validCurves.length < 2) return null;

  const cols = 28;
  const rowsPerSpan = 8;
  const resampled: THREE.Vector3[][] = [];

  for (let i = 0; i < validCurves.length; i++) {
    const c = validCurves[i];
    let pts = resamplePolyline(c.pts, cols, Boolean(c.closed) || c.kind === 'fill');
    if (i > 0) {
      const prev = resampled[i - 1];
      let forwardDist = 0;
      let reverseDist = 0;
      for (let k = 0; k < cols; k++) {
        forwardDist += prev[k].distanceToSquared(pts[k]);
        reverseDist += prev[k].distanceToSquared(pts[cols - 1 - k]);
      }
      if (reverseDist < forwardDist) {
        pts = pts.reverse();
      }
    }
    resampled.push(pts);
  }

  // Interpolate smoothly across curve sequence (Catmull-Rom when >= 3 curves, linear when 2)
  const totalRows = (resampled.length - 1) * rowsPerSpan + 1;
  const gridPts: Point4[] = [];

  for (let c = 0; c < cols; c++) {
    const spinePts = resampled.map((row) => row[c]);
    if (spinePts.length === 2) {
      for (let r = 0; r < totalRows; r++) {
        const t = r / (totalRows - 1);
        const p = spinePts[0].clone().lerp(spinePts[1], t);
        gridPts[r * cols + c] = [p.x, p.y, p.z, 1];
      }
    } else {
      const curve = new THREE.CatmullRomCurve3(spinePts, false, 'centripetal', 0.5);
      for (let r = 0; r < totalRows; r++) {
        const t = r / (totalRows - 1);
        const p = curve.getPoint(t);
        gridPts[r * cols + c] = [p.x, p.y, p.z, 1];
      }
    }
  }

  return {
    id,
    kind: 'surface',
    shapeType: 'surface',
    closed: false,
    color,
    size,
    group: null,
    layerId,
    layer: 0,
    surfaceRows: totalRows,
    surfaceCols: cols,
    pts: gridPts,
  };
}
