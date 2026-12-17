import * as THREE from 'three';
import type { PlaneType, Point4, ShapeType } from './types';

interface Vec2 {
  x: number;
  y: number;
}

export interface PlaneBasis {
  label: string;
  u: THREE.Vector3;
  v: THREE.Vector3;
  n: THREE.Vector3;
  cam: { theta: number; phi: number };
}

export const PLANE_BASES: Record<PlaneType, PlaneBasis> = {
  front: {
    label: 'Depan',
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 1, 0),
    n: new THREE.Vector3(0, 0, 1),
    cam: { theta: 0, phi: Math.PI / 2 },
  },
  side: {
    label: 'Samping',
    u: new THREE.Vector3(0, 0, -1),
    v: new THREE.Vector3(0, 1, 0),
    n: new THREE.Vector3(1, 0, 0),
    cam: { theta: Math.PI / 2, phi: Math.PI / 2 },
  },
  top: {
    label: 'Atas',
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 0, -1),
    n: new THREE.Vector3(0, 1, 0),
    cam: { theta: 0, phi: 0.01 },
  },
};

function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return dist2(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdp(points: Vec2[], eps: number): Vec2[] {
  if (points.length <= 2) return points.slice();
  let maxDist = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = pointSegDist(points[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > eps) {
    const left = rdp(points.slice(0, index + 1), eps);
    const right = rdp(points.slice(index), eps);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function fitCircleKasa(pts: Vec2[]): { cx: number; cy: number; r: number; relRmse: number; maxRel: number } | null {
  const n = pts.length;
  if (n < 6) return null;
  let sumX = 0;
  let sumY = 0;
  for (const p of pts) {
    sumX += p.x;
    sumY += p.y;
  }
  const mx = sumX / n;
  const my = sumY / n;

  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;

  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    const u2 = u * u;
    const v2 = v * v;
    suu += u2;
    svv += v2;
    suv += u * v;
    suuu += u2 * u;
    svvv += v2 * v;
    suvv += u * v2;
    svuu += v * u2;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-10) return null;

  const b1 = 0.5 * (suuu + suvv);
  const b2 = 0.5 * (svvv + svuu);
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (suu * b2 - suv * b1) / det;

  const cx = mx + uc;
  const cy = my + vc;
  const radii = pts.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const r = radii.reduce((acc, v) => acc + v, 0) / n;
  if (r < 0.04) return null;

  let sqErr = 0;
  let maxErr = 0;
  for (const rad of radii) {
    const err = Math.abs(rad - r);
    sqErr += err * err;
    if (err > maxErr) maxErr = err;
  }
  const relRmse = Math.sqrt(sqErr / n) / r;
  const maxRel = maxErr / r;
  return { cx, cy, r, relRmse, maxRel };
}

function simplifyClosedPolygon(pts: Vec2[], diag: number): Vec2[] {
  if (pts.length < 4) return pts;
  const p0 = pts[0];
  let farIdx = 0;
  let farDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = dist2(p0, pts[i]);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const eps = Math.max(0.025, diag * 0.065);
  const half1 = rdp(pts.slice(0, farIdx + 1), eps);
  const half2 = rdp(pts.slice(farIdx).concat([pts[0]]), eps);
  let poly = half1.slice(0, -1).concat(half2.slice(0, -1));

  // Merge overly short segments and near-collinear corners
  let changed = true;
  while (changed && poly.length > 3) {
    changed = false;
    for (let i = 0; i < poly.length; i++) {
      const prev = poly[(i - 1 + poly.length) % poly.length];
      const curr = poly[i];
      const next = poly[(i + 1) % poly.length];

      if (dist2(curr, next) < diag * 0.08) {
        poly.splice((i + 1) % poly.length, 1);
        changed = true;
        break;
      }

      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        const turnAngle = Math.acos(cos);
        if (turnAngle < (22 * Math.PI) / 180) {
          poly.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
  }
  return poly;
}

function fitOrientedRectangle(pts: Vec2[], poly4: Vec2[]): { corners: Vec2[]; isSquare: boolean; relRmse: number } {
  // Estimate dominant edge orientation modulo 90 degrees
  let sumCos = 0;
  let sumSin = 0;
  for (let i = 0; i < poly4.length; i++) {
    const a = poly4[i];
    const b = poly4[(i + 1) % poly4.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ang = Math.atan2(dy, dx);
    sumCos += Math.cos(4 * ang) * len;
    sumSin += Math.sin(4 * ang) * len;
  }
  let theta = Math.atan2(sumSin, sumCos) / 4;
  // Snap close to 0 or 90 degrees on the plane
  const deg = (theta * 180) / Math.PI;
  const nearest90 = Math.round(deg / 90) * 90;
  if (Math.abs(deg - nearest90) < 11) {
    theta = (nearest90 * Math.PI) / 180;
  }

  const cos = Math.cos(-theta);
  const sin = Math.sin(-theta);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    const rx = p.x * cos - p.y * sin;
    const ry = p.x * sin + p.y * cos;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }

  let w = maxX - minX;
  let h = maxY - minY;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const isSquare = Math.abs(w - h) / Math.max(w, h, 1e-6) < 0.16;
  if (isSquare) {
    const side = (w + h) * 0.5;
    w = side;
    h = side;
  }

  const hw = w * 0.5;
  const hh = h * 0.5;
  const localCorners: Vec2[] = [
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
  ];

  const cPos = Math.cos(theta);
  const sPos = Math.sin(theta);
  const corners = localCorners.map((p) => ({
    x: p.x * cPos - p.y * sPos,
    y: p.x * sPos + p.y * cPos,
  }));

  // Compute normalized error of original points to the fitted rectangle edges
  const scale = Math.max(w, h, 1e-6);
  let sqErr = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      best = Math.min(best, pointSegDist(p, corners[i], corners[(i + 1) % 4]));
    }
    sqErr += best * best;
  }
  const relRmse = Math.sqrt(sqErr / pts.length) / scale;

  return { corners, isSquare, relRmse };
}

function fitTriangle(pts: Vec2[], tri: Vec2[]): { corners: Vec2[]; relRmse: number } {
  // Check if nearly equilateral (sides within 16% of mean)
  const s0 = dist2(tri[0], tri[1]);
  const s1 = dist2(tri[1], tri[2]);
  const s2 = dist2(tri[2], tri[0]);
  const meanS = (s0 + s1 + s2) / 3;
  let corners = tri.slice(0, 3);

  if (
    meanS > 0.05 &&
    Math.max(Math.abs(s0 - meanS), Math.abs(s1 - meanS), Math.abs(s2 - meanS)) / meanS < 0.16
  ) {
    const cx = (tri[0].x + tri[1].x + tri[2].x) / 3;
    const cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
    const r = meanS / Math.sqrt(3);
    // Align base horizontal if close
    let baseAngle = Math.atan2(tri[1].y - tri[0].y, tri[1].x - tri[0].x);
    const deg = (baseAngle * 180) / Math.PI;
    const near90 = Math.round(deg / 90) * 90;
    if (Math.abs(deg - near90) < 12) {
      baseAngle = (near90 * Math.PI) / 180;
    }
    const startAng = baseAngle - Math.PI / 6;
    corners = [0, 1, 2].map((k) => {
      const ang = startAng + (k * Math.PI * 2) / 3;
      return { x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r };
    });
  } else {
    // Gently snap near-horizontal/vertical triangle edges
    for (let i = 0; i < 3; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 3];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dy) < Math.abs(dx) * 0.08) {
        const avgY = (a.y + b.y) * 0.5;
        a.y = avgY;
        b.y = avgY;
      } else if (Math.abs(dx) < Math.abs(dy) * 0.08) {
        const avgX = (a.x + b.x) * 0.5;
        a.x = avgX;
        b.x = avgX;
      }
    }
  }

  const scale = Math.max(meanS, 1e-6);
  let sqErr = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      best = Math.min(best, pointSegDist(p, corners[i], corners[(i + 1) % 3]));
    }
    sqErr += best * best;
  }
  const relRmse = Math.sqrt(sqErr / pts.length) / scale;
  return { corners, relRmse };
}

export interface AutoCorrectResult {
  applied: boolean;
  pts: Point4[];
  shapeType: ShapeType;
  closed: boolean;
  toastLabel: string | null;
}

export function autoCorrectStroke(
  pts: Point4[],
  kind: 'pen' | 'fill',
  plane: PlaneType,
  startSnapped: boolean,
  endSnapped: boolean
): AutoCorrectResult {
  if (pts.length < 3) {
    return {
      applied: false,
      pts,
      shapeType: pts.length === 2 ? 'line' : 'free',
      closed: kind === 'fill',
      toastLabel: null,
    };
  }

  const basis = PLANE_BASES[plane];
  const avgPressure =
    pts.reduce((acc, p) => acc + (p[3] === undefined ? 1 : p[3]), 0) / pts.length;
  const cleanPressure = Math.max(0.45, Math.min(1.2, avgPressure));

  // Project 3D points onto active plane basis (u, v) and compute average normal offset w
  let sumW = 0;
  const uv: Vec2[] = pts.map((p) => {
    sumW += p[0] * basis.n.x + p[1] * basis.n.y + p[2] * basis.n.z;
    return {
      x: p[0] * basis.u.x + p[1] * basis.u.y + p[2] * basis.u.z,
      y: p[0] * basis.v.x + p[1] * basis.v.y + p[2] * basis.v.z,
    };
  });
  const avgW = sumW / pts.length;

  const to3D = (v2: Vec2, w: number, pressure = cleanPressure): Point4 => [
    basis.u.x * v2.x + basis.v.x * v2.y + basis.n.x * w,
    basis.u.y * v2.x + basis.v.y * v2.y + basis.n.y * w,
    basis.u.z * v2.x + basis.v.z * v2.y + basis.n.z * w,
    pressure,
  ];

  // Bounding box & path stats
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < uv.length; i++) {
    const p = uv[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += dist2(uv[i - 1], p);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 0.06 || pathLen < 0.06) {
    return { applied: false, pts, shapeType: 'free', closed: kind === 'fill', toastLabel: null };
  }

  const start2 = uv[0];
  const end2 = uv[uv.length - 1];
  const chord = dist2(start2, end2);

  // 1. Check Straight Line (for 'pen' only)
  if (kind === 'pen' && chord > 0.08 && chord / diag > 0.85) {
    let maxPerp = 0;
    for (let i = 1; i < uv.length - 1; i++) {
      maxPerp = Math.max(maxPerp, pointSegDist(uv[i], start2, end2));
    }
    if (maxPerp / chord < 0.11 && pathLen / chord < 1.2) {
      let a = { ...start2 };
      let b = { ...end2 };
      // Preserve exact magnetic snaps at endpoints; otherwise align near H/V axis
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dy) < Math.abs(dx) * 0.095) {
        if (startSnapped && !endSnapped) b.y = a.y;
        else if (endSnapped && !startSnapped) a.y = b.y;
        else if (!startSnapped && !endSnapped) {
          const my = (a.y + b.y) * 0.5;
          a.y = my;
          b.y = my;
        }
      } else if (Math.abs(dx) < Math.abs(dy) * 0.095) {
        if (startSnapped && !endSnapped) b.x = a.x;
        else if (endSnapped && !startSnapped) a.x = b.x;
        else if (!startSnapped && !endSnapped) {
          const mx = (a.x + b.x) * 0.5;
          a.x = mx;
          b.x = mx;
        }
      }

      const startW = startSnapped
        ? pts[0][0] * basis.n.x + pts[0][1] * basis.n.y + pts[0][2] * basis.n.z
        : avgW;
      const endW = endSnapped
        ? pts[pts.length - 1][0] * basis.n.x +
          pts[pts.length - 1][1] * basis.n.y +
          pts[pts.length - 1][2] * basis.n.z
        : avgW;

      return {
        applied: true,
        pts: [
          startSnapped ? [pts[0][0], pts[0][1], pts[0][2], cleanPressure] : to3D(a, startW),
          endSnapped
            ? [pts[pts.length - 1][0], pts[pts.length - 1][1], pts[pts.length - 1][2], cleanPressure]
            : to3D(b, endW),
        ],
        shapeType: 'line',
        closed: false,
        toastLabel: 'Auto Correct: Garis lurus sempurna',
      };
    }
  }

  // 2. Check Closed or Nearly-Closed Shapes (Circle vs Bidang Sempurna)
  const isClosedIntent = kind === 'fill' || (chord <= diag * 0.52 && pathLen >= diag * 1.9);
  if (!isClosedIntent) {
    return { applied: false, pts, shapeType: 'free', closed: false, toastLabel: null };
  }

  const circleFit = fitCircleKasa(uv);
  const poly = simplifyClosedPolygon(uv, diag);

  let rectFit: ReturnType<typeof fitOrientedRectangle> | null = null;
  if (poly.length === 4) {
    rectFit = fitOrientedRectangle(uv, poly);
  }

  let triFit: ReturnType<typeof fitTriangle> | null = null;
  if (poly.length === 3) {
    triFit = fitTriangle(uv, poly);
  }

  // Compare Circle vs Triangle vs Rectangle goodness of fit
  if (circleFit && circleFit.relRmse < 0.13 && circleFit.maxRel < 0.25) {
    const circleScore = circleFit.relRmse;
    const rectScore = rectFit ? rectFit.relRmse * 0.92 : Infinity;
    const triScore = triFit ? triFit.relRmse * 0.92 : Infinity;

    if (circleScore <= rectScore && circleScore <= triScore) {
      const segs = 48;
      const circlePts: Point4[] = [];
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        circlePts.push(
          to3D(
            {
              x: circleFit.cx + Math.cos(ang) * circleFit.r,
              y: circleFit.cy + Math.sin(ang) * circleFit.r,
            },
            avgW
          )
        );
      }
      return {
        applied: true,
        pts: circlePts,
        shapeType: 'circle',
        closed: true,
        toastLabel: 'Auto Correct: Lingkaran sempurna',
      };
    }
  }

  if (triFit && poly.length === 3 && triFit.relRmse < 0.16) {
    return {
      applied: true,
      pts: triFit.corners.map((c) => to3D(c, avgW)),
      shapeType: 'triangle',
      closed: true,
      toastLabel: 'Auto Correct: Segitiga sempurna',
    };
  }

  if (rectFit && poly.length === 4 && rectFit.relRmse < 0.16) {
    return {
      applied: true,
      pts: rectFit.corners.map((c) => to3D(c, avgW)),
      shapeType: 'rect',
      closed: true,
      toastLabel: rectFit.isSquare
        ? 'Auto Correct: Persegi sempurna'
        : 'Auto Correct: Persegi panjang sempurna',
    };
  }

  // General clean planar polygon (5-6 regular polygon or clean straight-sided polygon)
  if (poly.length >= 3 && poly.length <= 8) {
    if (poly.length === 5 || poly.length === 6) {
      const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
      const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
      const radii = poly.map((p) => Math.hypot(p.x - cx, p.y - cy));
      const meanR = radii.reduce((s, r) => s + r, 0) / poly.length;
      const maxDev = Math.max(...radii.map((r) => Math.abs(r - meanR))) / Math.max(meanR, 1e-6);
      if (maxDev < 0.22) {
        const startAng = Math.atan2(poly[0].y - cy, poly[0].x - cx);
        const regPts = poly.map((_, i) => {
          const ang = startAng + (i * Math.PI * 2) / poly.length;
          return to3D({ x: cx + Math.cos(ang) * meanR, y: cy + Math.sin(ang) * meanR }, avgW);
        });
        return {
          applied: true,
          pts: regPts,
          shapeType: 'polygon',
          closed: true,
          toastLabel: 'Auto Correct: Bidang poligon sempurna',
        };
      }
    }

    return {
      applied: true,
      pts: poly.map((c) => to3D(c, avgW)),
      shapeType: 'polygon',
      closed: true,
      toastLabel: 'Auto Correct: Bidang sempurna',
    };
  }

  return {
    applied: false,
    pts,
    shapeType: 'free',
    closed: kind === 'fill',
    toastLabel: null,
  };
}
