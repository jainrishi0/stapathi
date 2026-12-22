import { Direction8, Point2D, SiteData } from '../types/vastu';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ProjectedPlotGeometry {
  centroidGeo: GeoPoint;
  pointsFt: Point2D[]; // Normalized so minX=0, minY=0 (North-up or rotated by alignAngleDeg)
  rawCenteredFt: Point2D[];
  widthFt: number;
  heightFt: number;
  edgeLengthsFt: number[];
  edgeBearingsDeg: number[]; // Compass bearing from vertex i -> (i+1)%n (0=N, 90=E, 180=S, 270=W)
  perimeterFt: number;
  areaSqFt: number;
  areaSqM: number;
  detectedShape: SiteData['plotShape'];
  cornerNotes: string[];
}

const EARTH_RADIUS_FT = 20902231; // mean radius in feet
const FT_TO_M = 0.3048;
const SQFT_TO_SQM = 0.092903;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Great-circle distance between two WGS84 coordinates in feet. */
export function haversineFeet(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_FT * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing (0° = True North, clockwise) from a -> b. */
export function initialBearingDeg(a: GeoPoint, b: GeoPoint): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((toDeg(Math.atan2(y, x)) % 360) + 360) % 360;
}

export function feetToMeters(ft: number): number {
  return ft * FT_TO_M;
}

export function computePolygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(sum) / 2;
}

export function computePolygonCentroid(pts: Point2D[]): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length < 3) {
    const sx = pts.reduce((a, p) => a + p.x, 0);
    const sy = pts.reduce((a, p) => a + p.y, 0);
    return { x: sx / pts.length, y: sy / pts.length };
  }
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    const cross = p0.x * p1.y - p1.x * p0.y;
    signedArea += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  signedArea *= 0.5;
  if (Math.abs(signedArea) < 1e-6) {
    const sx = pts.reduce((a, p) => a + p.x, 0);
    const sy = pts.reduce((a, p) => a + p.y, 0);
    return { x: sx / pts.length, y: sy / pts.length };
  }
  return { x: cx / (6 * signedArea), y: cy / (6 * signedArea) };
}

export function computePolygonBounds(pts: Point2D[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  if (pts.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Rotate 2D points around an origin by angleDeg clockwise in screen coords (+Y down). */
export function rotatePolygonPoints(
  pts: Point2D[],
  angleDeg: number,
  origin: Point2D = { x: 0, y: 0 }
): Point2D[] {
  const rad = toRad(angleDeg);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return pts.map((p) => {
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    return {
      x: origin.x + dx * c - dy * s,
      y: origin.y + dx * s + dy * c,
    };
  });
}

/** Ensure polygon winding is counter-clockwise in standard math coords (positive shoelace with +Y down means CW visually). */
function ensurePositiveSignedArea(pts: Point2D[]): Point2D[] {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum < 0 ? [...pts].reverse() : pts;
}

/**
 * Compute an inward setback polygon for irregular or rectangular site boundaries.
 * Uses mitered edge-normal offsetting clamped safely so narrow plots never invert.
 */
export function computeInsetPolygon(pts: Point2D[], offsetFt: number): Point2D[] {
  if (pts.length < 3 || offsetFt <= 0) return pts.map((p) => ({ ...p }));
  const ordered = ensurePositiveSignedArea(pts);
  const bounds = computePolygonBounds(ordered);
  const maxSafe = Math.max(0, Math.min(bounds.width, bounds.height) * 0.34);
  const d = Math.min(offsetFt, maxSafe);
  if (d <= 0.1) return ordered.map((p) => ({ ...p }));

  const n = ordered.length;
  const result: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const prev = ordered[(i - 1 + n) % n];
    const curr = ordered[i];
    const next = ordered[(i + 1) % n];

    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const len1 = Math.hypot(e1x, e1y) || 1;
    // Inward normal for positive signed-area polygon in screen coords (+Y down)
    const n1x = -e1y / len1;
    const n1y = e1x / len1;

    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const len2 = Math.hypot(e2x, e2y) || 1;
    const n2x = -e2y / len2;
    const n2y = e2x / len2;

    // Offset lines: p1 = curr + n1*d along d1, p2 = curr + n2*d along d2
    const p1x = curr.x + n1x * d;
    const p1y = curr.y + n1y * d;
    const p2x = curr.x + n2x * d;
    const p2y = curr.y + n2y * d;

    const denom = (e1x / len1) * (e2y / len2) - (e1y / len1) * (e2x / len2);
    if (Math.abs(denom) < 0.08) {
      result.push({
        x: curr.x + ((n1x + n2x) / 2) * d,
        y: curr.y + ((n1y + n2y) / 2) * d,
      });
    } else {
      const dx = p2x - p1x;
      const dy = p2y - p1y;
      const t = (dx * (e2y / len2) - dy * (e2x / len2)) / denom;
      const ix = p1x + t * (e1x / len1);
      const iy = p1y + t * (e1y / len1);
      const miterDist = Math.hypot(ix - curr.x, iy - curr.y);
      if (miterDist > d * 2.4) {
        const scale = (d * 2.0) / miterDist;
        result.push({
          x: curr.x + (ix - curr.x) * scale,
          y: curr.y + (iy - curr.y) * scale,
        });
      } else {
        result.push({ x: ix, y: iy });
      }
    }
  }
  return result;
}

/**
 * Classifies an irregular traced polygon into Vastu/architectural plot typologies.
 */
export function classifyIrregularPlotShape(pts: Point2D[]): SiteData['plotShape'] {
  if (pts.length < 3) return 'rectangle';
  const bounds = computePolygonBounds(pts);
  const bboxArea = bounds.width * bounds.height;
  const polyArea = computePolygonArea(pts);
  const fillRatio = bboxArea > 0 ? polyArea / bboxArea : 1;
  const aspect =
    bounds.width > 0 && bounds.height > 0
      ? Math.max(bounds.width, bounds.height) / Math.min(bounds.width, bounds.height)
      : 1;

  if (pts.length === 4 && fillRatio > 0.9) {
    return aspect <= 1.15 ? 'square' : 'rectangle';
  }
  if (pts.length === 4 && fillRatio <= 0.9) {
    return 'trapezoid';
  }
  if (pts.length === 6 && fillRatio >= 0.52 && fillRatio <= 0.86) {
    return 'l_shape';
  }
  if (pts.length >= 5 && fillRatio > 0.8 && fillRatio < 0.96) {
    const cornerFlags = detectCornerDeficits(pts, 0);
    if (cornerFlags.includes('NE cut')) return 'corner_cut_ne';
    if (cornerFlags.includes('SW cut')) return 'corner_cut_sw';
  }
  return 'irregular';
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Inspects the 4 bounding corners (NE, NW, SE, SW) relative to True North
 * to flag Vastu corner cuts or chamfered/extended corners.
 */
export function detectCornerDeficits(pts: Point2D[], northAngleDeg = 0): string[] {
  if (pts.length < 3) return [];
  const centroid = computePolygonCentroid(pts);
  // Rotate opposite northAngleDeg so North aligns to -Y (top)
  const northUp = rotatePolygonPoints(pts, -northAngleDeg, centroid);
  const b = computePolygonBounds(northUp);
  if (b.width < 1 || b.height < 1) return [];

  const padX = b.width * 0.1;
  const padY = b.height * 0.1;
  const probes: Array<{ label: string; pt: Point2D; severity: 'critical' | 'watch' }> = [
    { label: 'NE', pt: { x: b.maxX - padX, y: b.minY + padY }, severity: 'critical' },
    { label: 'SW', pt: { x: b.minX + padX, y: b.maxY - padY }, severity: 'critical' },
    { label: 'NW', pt: { x: b.minX + padX, y: b.minY + padY }, severity: 'watch' },
    { label: 'SE', pt: { x: b.maxX - padX, y: b.maxY - padY }, severity: 'watch' },
  ];

  const notes: string[] = [];
  for (const probe of probes) {
    if (!pointInPolygon(probe.pt, northUp)) {
      notes.push(`${probe.label} cut`);
    }
  }

  // Check if fill ratio indicates an extension rather than rectangular symmetry
  const bboxArea = b.width * b.height;
  const polyArea = computePolygonArea(northUp);
  const fillRatio = bboxArea > 0 ? polyArea / bboxArea : 1;
  if (fillRatio >= 0.94 && notes.length === 0) {
    return ['Balanced 4-corner envelope'];
  }
  return notes.length > 0 ? notes : ['Irregular tapered parcel'];
}

export function getBearingDirection8(bearingDeg: number): Direction8 {
  const norm = ((bearingDeg % 360) + 360) % 360;
  const dirs: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(norm / 45) % 8];
}

/**
 * Projects ordered WGS84 satellite boundary coordinates into a local tangent-plane
 * feet polygon suitable for Drawing Studio, Three.js 3D view, and A4 PDF vectors.
 */
export function projectGeoPolygonToFeet(
  coords: GeoPoint[],
  alignBearingDeg = 0
): ProjectedPlotGeometry | null {
  if (coords.length < 3) return null;

  const avgLat = coords.reduce((s, c) => s + c.lat, 0) / coords.length;
  const avgLng = coords.reduce((s, c) => s + c.lng, 0) / coords.length;
  const cosLat = Math.cos(toRad(avgLat));

  const ftPerDegLat = (Math.PI / 180) * EARTH_RADIUS_FT;
  const ftPerDegLng = ftPerDegLat * cosLat;

  // Screen/CAD coords: +X = East, +Y = South (down)
  const rawNorthUp: Point2D[] = coords.map((c) => ({
    x: (c.lng - avgLng) * ftPerDegLng,
    y: -(c.lat - avgLat) * ftPerDegLat,
  }));

  const edgeLengthsFt: number[] = [];
  const edgeBearingsDeg: number[] = [];
  let perimeterFt = 0;

  for (let i = 0; i < coords.length; i++) {
    const a = coords[i];
    const b = coords[(i + 1) % coords.length];
    const len = Math.round(haversineFeet(a, b) * 10) / 10;
    const brg = Math.round(initialBearingDeg(a, b) * 10) / 10;
    edgeLengthsFt.push(len);
    edgeBearingsDeg.push(brg);
    perimeterFt += len;
  }

  // Optionally rotate so building North sits straight up in the CAD canvas
  const aligned =
    Math.abs(alignBearingDeg) > 0.05
      ? rotatePolygonPoints(rawNorthUp, -alignBearingDeg, { x: 0, y: 0 })
      : rawNorthUp;

  const bounds = computePolygonBounds(aligned);
  const pointsFt = aligned.map((p) => ({
    x: Math.round((p.x - bounds.minX) * 100) / 100,
    y: Math.round((p.y - bounds.minY) * 100) / 100,
  }));

  const areaSqFt = Math.round(computePolygonArea(pointsFt));
  const areaSqM = Math.round(areaSqFt * SQFT_TO_SQM * 10) / 10;

  return {
    centroidGeo: { lat: avgLat, lng: avgLng },
    pointsFt,
    rawCenteredFt: rawNorthUp,
    widthFt: Math.round(bounds.width * 10) / 10,
    heightFt: Math.round(bounds.height * 10) / 10,
    edgeLengthsFt,
    edgeBearingsDeg,
    perimeterFt: Math.round(perimeterFt * 10) / 10,
    areaSqFt,
    areaSqM,
    detectedShape: classifyIrregularPlotShape(pointsFt),
    cornerNotes: detectCornerDeficits(rawNorthUp, alignBearingDeg),
  };
}

/**
 * Generates a fallback rectangular plot polygon in feet when no satellite polygon
 * has been traced yet, so PDF site overlays and 3D plots always render cleanly.
 */
export function resolveSitePolygonFt(
  siteData: SiteData,
  floorWidthFt: number,
  floorHeightFt: number
): {
  polygonFt: Point2D[];
  isTraced: boolean;
  insetFt: Point2D[];
  offsetXFt: number;
  offsetYFt: number;
} {
  const fSet = siteData.setbackFrontFt ?? 8;
  const rSet = siteData.setbackRearFt ?? 6;
  const lSet = siteData.setbackLeftFt ?? 5;
  const rightSet = siteData.setbackRightFt ?? 7;
  const avgSetback = Math.max(2, (fSet + rSet + lSet + rightSet) / 4);

  if (siteData.plotBoundaryFt && siteData.plotBoundaryFt.length >= 3) {
    const raw = siteData.plotBoundaryFt;
    const b = computePolygonBounds(raw);
    const polyCentroid = computePolygonCentroid(raw);
    const insetFt = computeInsetPolygon(raw, avgSetback);
    // Center the building floor plan cleanly inside the traced site polygon
    const offsetXFt = Math.max(0, polyCentroid.x - b.minX) - floorWidthFt / 2;
    const offsetYFt = Math.max(0, polyCentroid.y - b.minY) - floorHeightFt / 2;
    return {
      polygonFt: raw.map((p) => ({ x: p.x - b.minX, y: p.y - b.minY })),
      isTraced: true,
      insetFt: insetFt.map((p) => ({ x: p.x - b.minX, y: p.y - b.minY })),
      offsetXFt,
      offsetYFt,
    };
  }

  const totalW = floorWidthFt + lSet + rightSet;
  const totalH = floorHeightFt + fSet + rSet;
  const polygonFt: Point2D[] = [
    { x: 0, y: 0 },
    { x: totalW, y: 0 },
    { x: totalW, y: totalH },
    { x: 0, y: totalH },
  ];
  const insetFt: Point2D[] = [
    { x: lSet, y: rSet },
    { x: totalW - rightSet, y: rSet },
    { x: totalW - rightSet, y: totalH - fSet },
    { x: lSet, y: totalH - fSet },
  ];
  return {
    polygonFt,
    isTraced: false,
    insetFt,
    offsetXFt: lSet,
    offsetYFt: rSet,
  };
}
