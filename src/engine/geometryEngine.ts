import DxfParser from 'dxf-parser';
import { buildCadExtrasDxfSnippet } from './yqArchEngine';
import {
  CadDetectedOpeningOverlay,
  CadLayerCategory,
  CadLayerConfig,
  CadUnitSystem,
  CadVectorPrimitive,
  Direction16,
  Direction8,
  FloorPlan,
  FurnitureBlock,
  Point2D,
  RoomEntity,
  RoomOpening,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';
import {
  bindAndLinkFloorOpenings,
  defaultOpeningDimensions,
  extractOpeningScheduleTable,
  parseOpeningTagAndDims,
} from './openingParsingEngine';

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

/**
 * Exact Shoelace area and area-weighted centroid for a closed 2D polygon.
 */
export function computePolygonAreaAndCentroid(polygon: Point2D[]): {
  area: number;
  centroid: Point2D;
} {
  const n = polygon.length;
  if (n < 3) {
    const avgX = n > 0 ? polygon.reduce((s, p) => s + p.x, 0) / n : 0;
    const avgY = n > 0 ? polygon.reduce((s, p) => s + p.y, 0) / n : 0;
    return { area: 0, centroid: { x: avgX, y: avgY } };
  }
  let twiceArea = 0;
  let cxSum = 0;
  let cySum = 0;
  for (let i = 0; i < n; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % n];
    const cross = p1.x * p2.y - p2.x * p1.y;
    twiceArea += cross;
    cxSum += (p1.x + p2.x) * cross;
    cySum += (p1.y + p2.y) * cross;
  }
  const absArea = Math.abs(twiceArea) * 0.5;
  if (absArea < 1e-6) {
    const avgX = polygon.reduce((s, p) => s + p.x, 0) / n;
    const avgY = polygon.reduce((s, p) => s + p.y, 0) / n;
    return { area: 0, centroid: { x: avgX, y: avgY } };
  }
  return {
    area: absArea,
    centroid: {
      x: cxSum / (3 * twiceArea),
      y: cySum / (3 * twiceArea),
    },
  };
}

/**
 * Sutherland-Hodgman polygon clipper against an axis-aligned rectangle.
 * Used for exact polygon-vs-Brahmasthan core intersection area.
 */
export function clipPolygonToRect(polygon: Point2D[], rect: BoundingBox): Point2D[] {
  if (polygon.length < 3) return [];

  const clipEdge = (
    pts: Point2D[],
    isInside: (p: Point2D) => boolean,
    intersect: (a: Point2D, b: Point2D) => Point2D
  ): Point2D[] => {
    if (pts.length === 0) return [];
    const output: Point2D[] = [];
    let prev = pts[pts.length - 1];
    let prevIn = isInside(prev);
    for (const curr of pts) {
      const currIn = isInside(curr);
      if (currIn) {
        if (!prevIn) output.push(intersect(prev, curr));
        output.push(curr);
      } else if (prevIn) {
        output.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
    return output;
  };

  let out = polygon;
  // Left edge: x >= rect.minX
  out = clipEdge(
    out,
    (p) => p.x >= rect.minX,
    (a, b) => {
      const dx = b.x - a.x;
      const t = Math.abs(dx) < 1e-9 ? 0 : (rect.minX - a.x) / dx;
      return { x: rect.minX, y: a.y + t * (b.y - a.y) };
    }
  );
  // Right edge: x <= rect.maxX
  out = clipEdge(
    out,
    (p) => p.x <= rect.maxX,
    (a, b) => {
      const dx = b.x - a.x;
      const t = Math.abs(dx) < 1e-9 ? 0 : (rect.maxX - a.x) / dx;
      return { x: rect.maxX, y: a.y + t * (b.y - a.y) };
    }
  );
  // Top edge: y >= rect.minY
  out = clipEdge(
    out,
    (p) => p.y >= rect.minY,
    (a, b) => {
      const dy = b.y - a.y;
      const t = Math.abs(dy) < 1e-9 ? 0 : (rect.minY - a.y) / dy;
      return { x: a.x + t * (b.x - a.x), y: rect.minY };
    }
  );
  // Bottom edge: y <= rect.maxY
  out = clipEdge(
    out,
    (p) => p.y <= rect.maxY,
    (a, b) => {
      const dy = b.y - a.y;
      const t = Math.abs(dy) < 1e-9 ? 0 : (rect.maxY - a.y) / dy;
      return { x: a.x + t * (b.x - a.x), y: rect.maxY };
    }
  );
  return out;
}

/**
 * Computes the overall building bounding box from rooms (including polygonal vertices) or floor dimensions if empty.
 */
export function getFloorBounds(floor: FloorPlan): BoundingBox {
  if (!floor.rooms || floor.rooms.length === 0) {
    const w = Math.max(10, floor.widthFt || 40);
    const h = Math.max(10, floor.heightFt || 40);
    return {
      minX: 0,
      minY: 0,
      maxX: w,
      maxY: h,
      width: w,
      height: h,
      centerX: w / 2,
      centerY: h / 2,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const r of floor.rooms) {
    if (r.polygon && r.polygon.length >= 3) {
      for (const pt of r.polygon) {
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          minX = Math.min(minX, pt.x);
          minY = Math.min(minY, pt.y);
          maxX = Math.max(maxX, pt.x);
          maxY = Math.max(maxY, pt.y);
        }
      }
    } else {
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.width);
      maxY = Math.max(maxY, r.y + r.height);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    const w = Math.max(10, floor.widthFt || 40);
    const h = Math.max(10, floor.heightFt || 40);
    return { minX: 0, minY: 0, maxX: w, maxY: h, width: w, height: h, centerX: w / 2, centerY: h / 2 };
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    centerX: minX + width / 2,
    centerY: minY + height / 2,
  };
}

/**
 * Calculates the Brahmasthan rectangle (inner 1/3 x 1/3 central 9-pada core of the 81-pada grid).
 */
export function getBrahmasthanBox(bounds: BoundingBox): BoundingBox {
  const bw = bounds.width / 3;
  const bh = bounds.height / 3;
  const minX = bounds.minX + bw;
  const minY = bounds.minY + bh;
  return {
    minX,
    minY,
    maxX: minX + bw,
    maxY: minY + bh,
    width: bw,
    height: bh,
    centerX: bounds.centerX,
    centerY: bounds.centerY,
  };
}

/**
 * Computes exact overlap percentage between a room (polygon or rectangle) and the Brahmasthan core.
 */
export function getBrahmasthanOverlapPct(room: RoomEntity, brahmasthan: BoundingBox): number {
  const brahmaArea = Math.max(0.01, brahmasthan.width * brahmasthan.height);

  if (room.polygon && room.polygon.length >= 3) {
    const clipped = clipPolygonToRect(room.polygon, brahmasthan);
    if (clipped.length < 3) return 0;
    const { area } = computePolygonAreaAndCentroid(clipped);
    return Math.min(100, Math.max(0, Math.round((area / brahmaArea) * 100)));
  }

  const xOverlap = Math.max(
    0,
    Math.min(room.x + room.width, brahmasthan.maxX) - Math.max(room.x, brahmasthan.minX)
  );
  const yOverlap = Math.max(
    0,
    Math.min(room.y + room.height, brahmasthan.maxY) - Math.max(room.y, brahmasthan.minY)
  );
  const overlapArea = xOverlap * yOverlap;
  return Math.min(100, Math.max(0, Math.round((overlapArea / brahmaArea) * 100)));
}

/**
 * Converts a point in drawing coordinates (X right, Y down) into true geographical azimuth (0 = True North, 90 = East, 180 = South, 270 = West),
 * taking into account northAngleDeg (where True North points on the drawing, clockwise from screen-top).
 */
export function computeTrueAzimuth(
  point: Point2D,
  center: Point2D,
  northAngleDeg: number
): number {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  // Screen-top is (0, -1). Clockwise angle from screen-top:
  const screenAngleDeg = normalizeAngle((Math.atan2(dx, -dy) * 180) / Math.PI);
  // Relative to true north arrow:
  return normalizeAngle(screenAngleDeg - northAngleDeg);
}

export function azimuthToDirection16(azimuthDeg: number): Direction16 {
  const a = normalizeAngle(azimuthDeg);
  const zones: Direction16[] = [
    'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
  ];
  const idx = Math.floor(((a + 11.25) % 360) / 22.5);
  return zones[idx] ?? 'N';
}

export function azimuthToDirection8(azimuthDeg: number): Direction8 {
  const a = normalizeAngle(azimuthDeg);
  const zones: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.floor(((a + 22.5) % 360) / 45);
  return zones[idx] ?? 'N';
}

export function getRoomSpatialZone(
  room: RoomEntity,
  bounds: BoundingBox,
  northAngleDeg: number
): {
  centroid: Point2D;
  areaSqFt: number;
  azimuthDeg: number;
  direction8: Direction8;
  direction16: Direction16;
  brahmasthanOverlapPct: number;
} {
  let centroid: Point2D;
  let areaSqFt: number;

  if (room.polygon && room.polygon.length >= 3) {
    const polyGeom = computePolygonAreaAndCentroid(room.polygon);
    centroid = {
      x: Number(polyGeom.centroid.x.toFixed(2)),
      y: Number(polyGeom.centroid.y.toFixed(2)),
    };
    areaSqFt = Math.max(1, Math.round(polyGeom.area > 0.5 ? polyGeom.area : room.width * room.height));
  } else {
    centroid = {
      x: Number((room.x + room.width / 2).toFixed(2)),
      y: Number((room.y + room.height / 2).toFixed(2)),
    };
    areaSqFt = Math.max(
      1,
      Math.round(
        typeof room.areaSqFt === 'number' && Number.isFinite(room.areaSqFt) && room.areaSqFt > 0
          ? room.areaSqFt
          : room.width * room.height
      )
    );
  }

  const brahmasthan = getBrahmasthanBox(bounds);
  const brahmasthanOverlapPct = getBrahmasthanOverlapPct(room, brahmasthan);

  const distFromCenter = Math.hypot(
    (centroid.x - bounds.centerX) / Math.max(1, bounds.width / 2),
    (centroid.y - bounds.centerY) / Math.max(1, bounds.height / 2)
  );

  const azimuthDeg = Math.round(computeTrueAzimuth(centroid, { x: bounds.centerX, y: bounds.centerY }, northAngleDeg));

  if (distFromCenter < 0.24) {
    return {
      centroid,
      areaSqFt,
      azimuthDeg,
      direction8: 'CENTER',
      direction16: 'CENTER',
      brahmasthanOverlapPct,
    };
  }

  return {
    centroid,
    areaSqFt,
    azimuthDeg,
    direction8: azimuthToDirection8(azimuthDeg),
    direction16: azimuthToDirection16(azimuthDeg),
    brahmasthanOverlapPct,
  };
}

/**
 * Classifies a raw CAD/SVG room label string into a known Sthapati roomType.
 */
export function inferRoomTypeFromLabel(label: string): string {
  const s = label.toLowerCase();
  if (s.includes('master') && s.includes('bed')) return 'master_bedroom';
  if ((s.includes('bed') && /\b1\b/.test(s)) || s.includes('m.bed') || s.includes('mbr')) return 'master_bedroom';
  if (s.includes('guest') && s.includes('bed')) return 'guest_bedroom';
  if (s.includes('bed') && /\b2\b/.test(s)) return 'guest_bedroom';
  if (s.includes('child') || s.includes('kid') || (s.includes('bed') && /\b3\b/.test(s))) return 'children_bedroom';
  if (s.includes('bed')) return 'master_bedroom';
  if (s.includes('comm') && s.includes('kitchen')) return 'commercial_kitchen';
  if (s.includes('kitchen') || s.includes('pantry')) return 'kitchen';
  if (s.includes('pooja') || s.includes('puja') || s.includes('temple') || s.includes('medit')) return 'pooja_room';
  if (s.includes('living') || s.includes('drawing') || s.includes('lounge') || s.includes('hall')) return 'living_room';
  if (s.includes('dining')) return 'dining_room';
  if (s.includes('bath') || s.includes('toilet') || s.includes('wc') || s.includes('washroom') || s.includes('powder')) return 'bathroom';
  if (s.includes('stair')) return 'staircase';
  if (s.includes('study') || s.includes('home office') || s.includes('library')) return 'study_office';
  if (s.includes('balcony') || s.includes('veranda') || s.includes('deck') || s.includes('terrace') || s.includes('sitout')) return 'balcony';
  if (s.includes('court') || s.includes('brahma') || s.includes('atrium') || s.includes('chowk') || s.includes('ots')) return 'courtyard';
  if (s.includes('store') || s.includes('utility') || s.includes('laundry') || s.includes('wash area')) return 'store_utility';
  if (s.includes('foyer') || s.includes('entry') || s.includes('entrance') || s.includes('ent lobby') || s.includes('outside lobby') || s.includes('porch') || s.includes('pass')) return 'main_entrance';
  if (s.includes('reception') || s.includes('lobby') || s.includes('waiting')) return 'reception';
  if (s.includes('director') || s.includes('ceo') || s.includes('md') || s.includes('cabin')) return 'director_cabin';
  if (s.includes('conference') || s.includes('board') || s.includes('meeting')) return 'conference_room';
  if (s.includes('workstation') || s.includes('office') || s.includes('staff')) return 'workstations';
  if (s.includes('server') || s.includes('electric') || s.includes('ups')) return 'server_electrical';
  if (s.includes('cash') || s.includes('account') || s.includes('billing')) return 'cash_accounts';
  if (s.includes('restaurant') || s.includes('cafe') || s.includes('seating')) return 'restaurant_seating';
  if (s.includes('bar')) return 'bar_lounge';
  if (s.includes('banquet')) return 'banquet_hall';
  return 'living_room';
}

type Matrix2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

function mulMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: Matrix2D, x: number, y: number): Point2D {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function parseTransformList(transformStr: string | null): Matrix2D {
  if (!transformStr) return IDENTITY_MATRIX;
  let m: Matrix2D = [1, 0, 0, 1, 0, 0];
  const fnRegex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRegex.exec(transformStr)) !== null) {
    const fn = match[1].toLowerCase();
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    let cur: Matrix2D = IDENTITY_MATRIX;
    if (fn === 'matrix' && args.length >= 6) {
      cur = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (fn === 'translate' && args.length >= 1) {
      cur = [1, 0, 0, 1, args[0], args[1] ?? 0];
    } else if (fn === 'scale' && args.length >= 1) {
      const sx = args[0];
      const sy = args.length >= 2 ? args[1] : sx;
      cur = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && args.length >= 1) {
      const rad = (args[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (args.length >= 3) {
        const cx = args[1];
        const cy = args[2];
        cur = mulMatrix(
          mulMatrix([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
          [1, 0, 0, 1, -cx, -cy]
        );
      } else {
        cur = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx' && args.length >= 1) {
      cur = [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && args.length >= 1) {
      cur = [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    m = mulMatrix(m, cur);
  }
  return m;
}

function matrixRotationDeg(m: Matrix2D): number {
  return normalizeAngle(Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI));
}

function matrixHasRotation(m: Matrix2D): boolean {
  return Math.abs(m[1]) > 1e-4 || Math.abs(m[2]) > 1e-4;
}

function getCumulativeMatrix(el: Element): Matrix2D {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName.toLowerCase() !== 'svg') {
    chain.push(cur);
    cur = cur.parentElement;
  }
  let m: Matrix2D = [1, 0, 0, 1, 0, 0];
  for (let i = chain.length - 1; i >= 0; i--) {
    const tAttr = chain[i].getAttribute('transform');
    if (tAttr) {
      m = mulMatrix(m, parseTransformList(tAttr));
    }
  }
  return m;
}

function getCumulativeTransform(el: Element): { tx: number; ty: number; rot: number | null; matrix: Matrix2D } {
  const matrix = getCumulativeMatrix(el);
  return {
    tx: matrix[4],
    ty: matrix[5],
    rot: matrixHasRotation(matrix) ? matrixRotationDeg(matrix) : null,
    matrix,
  };
}

export interface WallThicknessSummary {
  exteriorIn?: number;
  interiorIn?: number;
  sampleCount: number;
  summary: string;
}

/**
 * Detects exterior and interior architectural wall thicknesses (in inches) by scanning
 * parallel overlapping wall segments spaced 3.2"–16" (0.27–1.35 ft) apart.
 */
export function detectWallThicknessFromSegments(
  segsFt: Array<{ x1: number; y1: number; x2: number; y2: number }>
): WallThicknessSummary | undefined {
  const hSegs: Array<{ y: number; a: number; b: number; len: number }> = [];
  const vSegs: Array<{ x: number; a: number; b: number; len: number }> = [];

  for (const s of segsFt) {
    const dx = Math.abs(s.x2 - s.x1);
    const dy = Math.abs(s.y2 - s.y1);
    const len = Math.hypot(dx, dy);
    if (len < 1.8) continue;
    if (dy <= 0.14 && dx >= 1.8) {
      hSegs.push({ y: (s.y1 + s.y2) / 2, a: Math.min(s.x1, s.x2), b: Math.max(s.x1, s.x2), len });
    } else if (dx <= 0.14 && dy >= 1.8) {
      vSegs.push({ x: (s.x1 + s.x2) / 2, a: Math.min(s.y1, s.y2), b: Math.max(s.y1, s.y2), len });
    }
  }

  const samplesIn: number[] = [];
  const scanPairs = (
    list: Array<{ coord: number; a: number; b: number }>
  ) => {
    const sorted = list.sort((p, q) => p.coord - q.coord).slice(0, 600);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const gapFt = sorted[j].coord - sorted[i].coord;
        if (gapFt > 1.38) break;
        if (gapFt < 0.25) continue;
        const overlap = Math.min(sorted[i].b, sorted[j].b) - Math.max(sorted[i].a, sorted[j].a);
        if (overlap >= 1.5) {
          samplesIn.push(Math.round(gapFt * 12 * 2) / 2);
          if (samplesIn.length >= 240) return;
        }
      }
    }
  };

  scanPairs(hSegs.map((s) => ({ coord: s.y, a: s.a, b: s.b })));
  scanPairs(vSegs.map((s) => ({ coord: s.x, a: s.a, b: s.b })));

  if (samplesIn.length < 2) return undefined;

  const interiorBins = samplesIn.filter((v) => v >= 3 && v <= 7.2);
  const exteriorBins = samplesIn.filter((v) => v > 7.2 && v <= 16.5);
  const median = (arr: number[]) => {
    if (arr.length === 0) return undefined;
    const s = [...arr].sort((a, b) => a - b);
    return Number(s[Math.floor(s.length / 2)].toFixed(1));
  };

  const exteriorIn = median(exteriorBins);
  const interiorIn = median(interiorBins);
  const parts: string[] = [];
  if (exteriorIn) parts.push(`Ext ${exteriorIn}" (${Math.round(exteriorIn * 25.4)}mm)`);
  if (interiorIn) parts.push(`Int ${interiorIn}" (${Math.round(interiorIn * 25.4)}mm)`);

  return {
    exteriorIn,
    interiorIn,
    sampleCount: samplesIn.length,
    summary: parts.length > 0 ? parts.join(' · ') : `~${median(samplesIn)}" walls`,
  };
}

interface EvaluatedSvgSubpath {
  pts: Point2D[];
  closed: boolean;
  arcs: Array<{ cx: number; cy: number; r: number; sweepDeg: number; startAngle: number; endAngle: number }>;
}

/**
 * Full spec-compliant SVG `<path d="...">` command tokenizer and evaluator supporting
 * M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, Z/z (including compact numbers & arc flags).
 */
function parseSvgPathToSubpaths(d: string): EvaluatedSvgSubpath[] {
  const tokens: string[] = [];
  const tokenRe = /([a-zA-Z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(d)) !== null) {
    tokens.push(m[0]);
  }

  const subpaths: EvaluatedSvgSubpath[] = [];
  let curPts: Point2D[] = [];
  let curArcs: EvaluatedSvgSubpath['arcs'] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';
  let idx = 0;

  const isCmd = (tok?: string) => Boolean(tok && /^[a-zA-Z]$/.test(tok));
  const nextNum = (): number => {
    const val = parseFloat(tokens[idx++] || '0');
    return Number.isFinite(val) ? val : 0;
  };
  const nextFlag = (): number => {
    const raw = tokens[idx] || '0';
    if (raw.length > 1 && /^[01]+/.test(raw)) {
      const bit = Number(raw[0]);
      tokens[idx] = raw.slice(1);
      return bit;
    }
    idx++;
    return parseFloat(raw) ? 1 : 0;
  };
  const flush = (closed: boolean) => {
    if (curPts.length >= 2) {
      subpaths.push({ pts: curPts, closed, arcs: curArcs });
    }
    curPts = [];
    curArcs = [];
  };

  while (idx < tokens.length) {
    let cmd = tokens[idx];
    if (isCmd(cmd)) {
      idx++;
    } else {
      cmd = lastCmd === 'M' ? 'L' : lastCmd === 'm' ? 'l' : lastCmd;
      if (!cmd) break;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      if (curPts.length >= 2) flush(false);
      const nx = nextNum() + (rel ? cx : 0);
      const ny = nextNum() + (rel ? cy : 0);
      cx = nx;
      cy = ny;
      startX = nx;
      startY = ny;
      curPts = [{ x: cx, y: cy }];
      curArcs = [];
      lastCmd = cmd;
      while (idx < tokens.length && !isCmd(tokens[idx])) {
        const lx = nextNum() + (rel ? cx : 0);
        const ly = nextNum() + (rel ? cy : 0);
        cx = lx;
        cy = ly;
        curPts.push({ x: cx, y: cy });
        lastCmd = rel ? 'l' : 'L';
      }
    } else if (upper === 'L') {
      do {
        const lx = nextNum() + (rel ? cx : 0);
        const ly = nextNum() + (rel ? cy : 0);
        cx = lx;
        cy = ly;
        curPts.push({ x: cx, y: cy });
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'H') {
      do {
        cx = nextNum() + (rel ? cx : 0);
        curPts.push({ x: cx, y: cy });
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'V') {
      do {
        cy = nextNum() + (rel ? cy : 0);
        curPts.push({ x: cx, y: cy });
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'C') {
      do {
        const x1 = nextNum() + (rel ? cx : 0);
        const y1 = nextNum() + (rel ? cy : 0);
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 6; step++) {
          const t = step / 6;
          const mt = 1 - t;
          curPts.push({
            x: mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x,
            y: mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y,
          });
        }
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'S') {
      do {
        const x1 = /[CcSs]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
        const y1 = /[CcSs]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 6; step++) {
          const t = step / 6;
          const mt = 1 - t;
          curPts.push({
            x: mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x,
            y: mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y,
          });
        }
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'Q') {
      do {
        const x1 = nextNum() + (rel ? cx : 0);
        const y1 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 5; step++) {
          const t = step / 5;
          const mt = 1 - t;
          curPts.push({
            x: mt * mt * cx + 2 * mt * t * x1 + t * t * x,
            y: mt * mt * cy + 2 * mt * t * y1 + t * t * y,
          });
        }
        lastCtrlX = x1;
        lastCtrlY = y1;
        cx = x;
        cy = y;
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'T') {
      do {
        const x1 = /[QqTt]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx;
        const y1 = /[QqTt]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy;
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        for (let step = 1; step <= 5; step++) {
          const t = step / 5;
          const mt = 1 - t;
          curPts.push({
            x: mt * mt * cx + 2 * mt * t * x1 + t * t * x,
            y: mt * mt * cy + 2 * mt * t * y1 + t * t * y,
          });
        }
        lastCtrlX = x1;
        lastCtrlY = y1;
        cx = x;
        cy = y;
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'A') {
      do {
        let rx = Math.abs(nextNum());
        let ry = Math.abs(nextNum());
        const xRotDeg = nextNum();
        const largeArc = nextFlag();
        const sweep = nextFlag();
        const ex = nextNum() + (rel ? cx : 0);
        const ey = nextNum() + (rel ? cy : 0);

        if (rx < 1e-4 || ry < 1e-4 || Math.hypot(ex - cx, ey - cy) < 1e-4) {
          cx = ex;
          cy = ey;
          curPts.push({ x: cx, y: cy });
        } else {
          const phi = (xRotDeg * Math.PI) / 180;
          const cosPhi = Math.cos(phi);
          const sinPhi = Math.sin(phi);
          const dx2 = (cx - ex) / 2;
          const dy2 = (cy - ey) / 2;
          const x1p = cosPhi * dx2 + sinPhi * dy2;
          const y1p = -sinPhi * dx2 + cosPhi * dy2;
          const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
          if (lambda > 1) {
            const s = Math.sqrt(lambda);
            rx *= s;
            ry *= s;
          }
          const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
          const den = Math.max(1e-9, rx * rx * y1p * y1p + ry * ry * x1p * x1p);
          const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(num / den);
          const cxp = (coef * rx * y1p) / ry;
          const cyp = (-coef * ry * x1p) / rx;
          const acx = cosPhi * cxp - sinPhi * cyp + (cx + ex) / 2;
          const acy = sinPhi * cxp + cosPhi * cyp + (cy + ey) / 2;

          const vecAng = (ux: number, uy: number, vx: number, vy: number) => {
            const dot = ux * vx + uy * vy;
            const len = Math.max(1e-9, Math.hypot(ux, uy) * Math.hypot(vx, vy));
            const a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
            return ux * vy - uy * vx < 0 ? -a : a;
          };
          const ux = (x1p - cxp) / rx;
          const uy = (y1p - cyp) / ry;
          const theta1 = vecAng(1, 0, ux, uy);
          let dTheta = vecAng(ux, uy, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
          if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
          if (sweep && dTheta < 0) dTheta += Math.PI * 2;

          for (let step = 1; step <= 8; step++) {
            const ang = theta1 + (dTheta * step) / 8;
            const px = acx + cosPhi * rx * Math.cos(ang) - sinPhi * ry * Math.sin(ang);
            const py = acy + sinPhi * rx * Math.cos(ang) + cosPhi * ry * Math.sin(ang);
            curPts.push({ x: px, y: py });
          }

          if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.25) {
            curArcs.push({
              cx: acx,
              cy: acy,
              r: (rx + ry) / 2,
              sweepDeg: Math.abs((dTheta * 180) / Math.PI),
              startAngle: theta1,
              endAngle: theta1 + dTheta,
            });
          }
          cx = ex;
          cy = ey;
        }
      } while (idx < tokens.length && !isCmd(tokens[idx]));
      lastCmd = cmd;
    } else if (upper === 'Z') {
      cx = startX;
      cy = startY;
      flush(true);
      lastCmd = cmd;
    } else {
      break;
    }
  }
  if (curPts.length >= 2) {
    const first = curPts[0];
    const last = curPts[curPts.length - 1];
    const selfClosed = curPts.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) < 1.5;
    flush(selfClosed);
  }
  return subpaths;
}

function tessellateBulgeArc(
  p1: Point2D,
  p2: Point2D,
  bulge: number
): { pts: Point2D[]; arc?: { cx: number; cy: number; r: number; startAngle: number; endAngle: number } } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-5 || Math.abs(bulge) < 1e-4) {
    return { pts: [p2] };
  }
  const theta = 4 * Math.atan(bulge);
  const r = Math.abs(chord / (2 * Math.sin(theta / 2)));
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dCenter = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge));
  const nx = -dy / chord;
  const ny = dx / chord;
  const cx = mx + nx * dCenter;
  const cy = my + ny * dCenter;
  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const endAngle = startAngle + theta;
  const pts: Point2D[] = [];
  const steps = Math.max(4, Math.min(12, Math.ceil(Math.abs(theta) / (Math.PI / 8))));
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return {
    pts,
    arc: {
      cx,
      cy,
      r,
      startAngle: theta >= 0 ? startAngle : endAngle,
      endAngle: theta >= 0 ? endAngle : startAngle,
    },
  };
}

function sanitizeSvgToDataUrl(svgDoc: Document, fallbackViewBox?: string): string | undefined {
  try {
    const clone = svgDoc.documentElement.cloneNode(true) as Element;
    clone.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((n) => n.remove());
    clone.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (
          name.startsWith('on') ||
          (name === 'href' && attr.value.trim().toLowerCase().startsWith('javascript:'))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    });
    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!clone.getAttribute('viewBox') && fallbackViewBox) {
      clone.setAttribute('viewBox', fallbackViewBox);
    }
    const serialized = new XMLSerializer().serializeToString(clone);
    if (serialized.length > 2_400_000) return undefined;
    const bytes = new TextEncoder().encode(serialized);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:image/svg+xml;base64,${btoa(bin)}`;
  } catch {
    return undefined;
  }
}

function isNonRoomSheetAnnotation(text: string): boolean {
  const s = text.trim();
  if (!s || s.length < 2) return true;
  if (/^[\d\s'"+×x.,\-/()]+$/.test(s)) return true;
  if (/^(odu|frd|ufl|ffl|ssl|toc|tos|lvl|up|dn|down|typ|eq|cl|ed\.?|ch\.?|w\d+|d\d+|v\d+|c\d+|b\d+|s\d+)$/i.test(s)) {
    return true;
  }
  return /(section\s*[a-z0-9'"]*|elevation|window\s+as\s+per|myvan|thk\.?\s*wall|mm\.?\s*thk|sunk\s*\d+|beam\s*bottom|ht\.?\s*slab|glass\s*railing|parapet|plinth|chajja|lintel|sill\s*lvl|scale\s*[:=]|drg\.?\s*no|title\s*block|revision|north\s*arrow|\bed\.?\s*\d+\s*[x×]\s*\d+)/i.test(
    s
  );
}

function isLikelyRoomAnnotation(text: string): boolean {
  const s = text.trim();
  if (s.length < 3 || s.length > 56) return false;
  if (isNonRoomSheetAnnotation(s)) return false;
  return /(bed|kitchen|living|drawing|hall|dining|pooja|puja|temple|bath|toilet|wc|wash|study|office|stair|balcony|veranda|deck|terrace|court|atrium|chowk|foyer|entry|entrance|ent\s*lobby|outside\s*lobby|porch|store|utility|laundry|lounge|lobby|reception|cabin|conference|meeting|workstation|server|pantry|parking|garage|sitout|dress|wardrobe|guest|master|kid|child|room|suite|bar|banquet|cafe|restaurant|pass\.|passage)/i.test(
    s.toLowerCase()
  );
}

interface ParsedRoomDimension {
  cleanName: string;
  hasExplicitDims: boolean;
  widthFt?: number;
  heightFt?: number;
  rawWidth?: number;
  rawHeight?: number;
  unitHint?: 'mm' | 'm' | 'ft';
}

function parseRoomLabelAndDimensions(rawText: string): ParsedRoomDimension {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();

  // Pattern 1: Metric mm or cm (e.g. "BEDROOM 3 4570X3200", "CHOWK 4610x3010", "TOILET 2280 X 1370")
  const mmMatch = cleaned.match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})(?:\s*mm)?/i);
  if (mmMatch) {
    const rawW = parseFloat(mmMatch[1]);
    const rawH = parseFloat(mmMatch[2]);
    if (rawW >= 600 && rawH >= 600 && rawW <= 30000 && rawH <= 30000) {
      const namePart = cleaned.replace(mmMatch[0], '').replace(/[-:,()]+$/g, '').trim();
      return {
        cleanName: (namePart || cleaned).slice(0, 42),
        hasExplicitDims: true,
        widthFt: Number(Math.max(3.5, Math.min(48, rawW / 304.8)).toFixed(1)),
        heightFt: Number(Math.max(3.5, Math.min(48, rawH / 304.8)).toFixed(1)),
        rawWidth: rawW,
        rawHeight: rawH,
        unitHint: 'mm',
      };
    }
  }

  // Pattern 2: Imperial feet/inches (e.g. "BEDROOM 12'-6\" x 14'-0\"", "LIVING 14' x 18'")
  const impMatch = cleaned.match(
    /(\d{1,2})\s*['’]\s*(?:-?\s*(\d{1,2})\s*["”]?)?\s*[x×*]\s*(\d{1,2})\s*['’]\s*(?:-?\s*(\d{1,2})\s*["”]?)?/i
  );
  if (impMatch) {
    const wFt = parseFloat(impMatch[1]) + (impMatch[2] ? parseFloat(impMatch[2]) / 12 : 0);
    const hFt = parseFloat(impMatch[3]) + (impMatch[4] ? parseFloat(impMatch[4]) / 12 : 0);
    if (wFt >= 3 && hFt >= 3 && wFt <= 80 && hFt <= 80) {
      const namePart = cleaned.replace(impMatch[0], '').replace(/[-:,()]+$/g, '').trim();
      return {
        cleanName: (namePart || cleaned).slice(0, 42),
        hasExplicitDims: true,
        widthFt: Number(wFt.toFixed(1)),
        heightFt: Number(hFt.toFixed(1)),
        rawWidth: wFt,
        rawHeight: hFt,
        unitHint: 'ft',
      };
    }
  }

  // Pattern 3: Metric meters with decimals (e.g. "KITCHEN 3.05 x 2.45")
  const mMatch = cleaned.match(/(\d{1,2}\.\d{1,2})\s*[x×*]\s*(\d{1,2}\.\d{1,2})/);
  if (mMatch) {
    const rawW = parseFloat(mMatch[1]);
    const rawH = parseFloat(mMatch[2]);
    if (rawW >= 1.0 && rawH >= 1.0 && rawW <= 25 && rawH <= 25) {
      const namePart = cleaned.replace(mMatch[0], '').replace(/[-:,()]+$/g, '').trim();
      return {
        cleanName: (namePart || cleaned).slice(0, 42),
        hasExplicitDims: true,
        widthFt: Number((rawW * 3.28084).toFixed(1)),
        heightFt: Number((rawH * 3.28084).toFixed(1)),
        rawWidth: rawW,
        rawHeight: rawH,
        unitHint: 'm',
      };
    }
  }

  // Pattern 4: Width-only corridor/balcony (e.g. "1070MM. W. BALCONY", "1050MM. W. PASS.")
  const widthOnlyMatch = cleaned.match(/(\d{3,4})\s*mm\.?\s*w\.?/i);
  if (widthOnlyMatch) {
    const rawW = parseFloat(widthOnlyMatch[1]);
    if (rawW >= 600 && rawW <= 6000) {
      const wFt = Number(Math.max(3.2, rawW / 304.8).toFixed(1));
      const namePart = cleaned.replace(widthOnlyMatch[0], '').replace(/^[\s.\-:]+/, '').trim();
      return {
        cleanName: (namePart || cleaned).slice(0, 42),
        hasExplicitDims: true,
        widthFt: wFt,
        heightFt: Number(Math.max(6.5, wFt * 2.4).toFixed(1)),
        rawWidth: rawW,
        unitHint: 'mm',
      };
    }
  }

  return {
    cleanName: cleaned.slice(0, 42),
    hasExplicitDims: false,
  };
}

/**
 * Deterministic Full-Fidelity SVG Floor Plan Parser:
 * Preserves the ENTIRE authentic SVG CAD drawing (walls, doors, lines, paths, polygons, text)
 * as a crisp vector underlay and extracts room boundaries from closed shapes or room text labels
 * without ever crashing on open-line architectural SVGs.
 */
export function parseSvgFloorPlan(svgText: string, fileName: string): {
  rooms: RoomEntity[];
  widthFt: number;
  heightFt: number;
  entityCount: number;
  layerNames: string[];
  blockNames: string[];
  unitSystem: CadUnitSystem;
  unitDetectionNote: string;
  doorArcsDetected: number;
  windowSegmentsDetected: number;
  detectedFurnitureCount: number;
  wallThicknessSummary?: WallThicknessSummary;
  extractedFloors: ExtractedDxfFloorCluster[];
  cadLayers: CadLayerConfig[];
  cadVectorPrimitives: CadVectorPrimitive[];
  northDetected: boolean;
  detectedNorthAngle: number;
  northMarkerPos?: Point2D;
  northDetectionDetail: string;
  svgPreviewDataUrl?: string;
  needsAiTrace: boolean;
  structuralWalls?: StructuralWallEntity[];
  structuralColumns?: StructuralColumnEntity[];
  structuralShafts?: StructuralShaftEntity[];
  scheduleEntriesCount?: number;
  summary: string;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) {
    throw new Error('Invalid SVG file: missing root <svg> element.');
  }

  // Index defs/elements by id for `<use href="#..."/>` symbol resolution
  const idMap = new Map<string, Element>();
  doc.querySelectorAll('[id]').forEach((el) => {
    const id = el.getAttribute('id');
    if (id) idMap.set(id, el);
  });

  const texts: { text: string; x: number; y: number; layer: string }[] = [];
  let northDetected = false;
  let detectedNorthAngle = 0;
  let rawNorthPos: Point2D | null = null;
  let northDetectionDetail = 'No embedded North arrow found; place North marker interactively on the plan.';

  // 1. Check explicit North marker groups or elements
  const allElements = Array.from(doc.querySelectorAll('*'));
  for (const el of allElements) {
    const id = (el.getAttribute('id') || '').toLowerCase();
    const cls = (el.getAttribute('class') || '').toLowerCase();
    const role = (el.getAttribute('data-role') || '').toLowerCase();
    const explicitAngle = el.getAttribute('data-north-angle');

    if (explicitAngle !== null && !Number.isNaN(parseFloat(explicitAngle))) {
      northDetected = true;
      detectedNorthAngle = normalizeAngle(Math.round(parseFloat(explicitAngle)));
      const mat = getCumulativeMatrix(el);
      const localX = parseFloat(el.getAttribute('x') || el.getAttribute('cx') || '0') || 0;
      const localY = parseFloat(el.getAttribute('y') || el.getAttribute('cy') || '0') || 0;
      rawNorthPos = applyMatrix(mat, localX, localY);
      northDetectionDetail = `Detected explicit data-north-angle="${detectedNorthAngle}°" marker in SVG.`;
      break;
    }

    if (/(^|[-_ ])(north|compass|n[-_]?arrow|north[-_]?marker|true[-_]?north)/.test(`${id} ${cls} ${role}`)) {
      const { rot, matrix } = getCumulativeTransform(el);
      const localX = parseFloat(el.getAttribute('x') || el.getAttribute('cx') || '0') || 0;
      const localY = parseFloat(el.getAttribute('y') || el.getAttribute('cy') || '0') || 0;
      rawNorthPos = applyMatrix(matrix, localX, localY);
      northDetected = true;
      detectedNorthAngle = rot ?? 0;

      if (rot === null) {
        const line = el.querySelector('line');
        if (line) {
          const p1 = applyMatrix(matrix, parseFloat(line.getAttribute('x1') || '0'), parseFloat(line.getAttribute('y1') || '0'));
          const p2 = applyMatrix(matrix, parseFloat(line.getAttribute('x2') || '0'), parseFloat(line.getAttribute('y2') || '0'));
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 2) {
            const ang = (Math.atan2(p2.x - p1.x, -(p2.y - p1.y)) * 180) / Math.PI;
            detectedNorthAngle = normalizeAngle(Math.round(ang));
          }
        }
      }
      northDetectionDetail = `Detected SVG North marker element (#${id || cls || 'north'}) oriented at ${detectedNorthAngle}°.`;
      break;
    }
  }

  // 2. Determine SVG viewport & physical architectural units
  let vbMinX = 0;
  let vbMinY = 0;
  let vbW = 0;
  let vbH = 0;
  const vbAttr = svgEl.getAttribute('viewBox');
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      [vbMinX, vbMinY, vbW, vbH] = parts;
    }
  }
  const rawWidthAttr = (svgEl.getAttribute('width') || '').trim();
  const rawHeightAttr = (svgEl.getAttribute('height') || '').trim();
  const parseUnitAttr = (val: string): { num: number; unit: string } => {
    const m = val.match(/^(-?\d+(?:\.\d+)?)\s*([a-z%]*)$/i);
    return { num: m ? parseFloat(m[1]) : 0, unit: (m?.[2] || '').toLowerCase() };
  };
  const wAttr = parseUnitAttr(rawWidthAttr);
  const hAttr = parseUnitAttr(rawHeightAttr);
  if (vbW <= 0 || vbH <= 0) {
    vbW = wAttr.num || 0;
    vbH = hAttr.num || 0;
  }

  // 3. Walk the entire SVG DOM recursively (expanding <g>, transforms, <use>, <path>, <polygon>, <polyline>, <rect>, <line>, <circle>, <ellipse>, <text>/<tspan>)
  const rawBoxes: { x: number; y: number; w: number; h: number; idAttr: string; layer: string }[] = [];
  const rawSegs: FlatDxfSeg[] = [];
  const rawDoorArcs: Array<{ cx: number; cy: number; r: number; sweepDeg: number; layer: string }> = [];
  const rawWindowSegs: Array<{ x1: number; y1: number; x2: number; y2: number; layer: string }> = [];
  const rawWallSegs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const detectedFurnitureHits: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    rotationDeg: number;
    catalogId: string;
    name: string;
    category: FurnitureBlock['category'];
    widthFt: number;
    depthFt: number;
    blockName: string;
  }> = [];
  const layerSet = new Set<string>();
  const blockNameSet = new Set<string>();
  let entityCount = 0;

  let geomMinX = Infinity;
  let geomMinY = Infinity;
  let geomMaxX = -Infinity;
  let geomMaxY = -Infinity;
  const expandGeom = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    geomMinX = Math.min(geomMinX, x);
    geomMinY = Math.min(geomMinY, y);
    geomMaxX = Math.max(geomMaxX, x);
    geomMaxY = Math.max(geomMaxY, y);
  };

  const getLayerHint = (el: Element, inheritedLayer: string): string => {
    const explicit =
      el.getAttribute('data-layer') ||
      el.getAttribute('inkscape:label') ||
      el.getAttribute('serif:id');
    if (explicit && explicit.trim()) return explicit.trim();
    if (el.tagName.toLowerCase() === 'g') {
      const id = el.getAttribute('id') || '';
      if (id && !/^g\d+$/i.test(id) && !/^layer[_-]?\d*$/i.test(id)) return id;
      const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean)[0];
      if (cls) return cls;
    }
    return inheritedLayer;
  };

  const isNorthEl = (el: Element): boolean => {
    const id = (el.getAttribute('id') || '').toLowerCase();
    const cls = (el.getAttribute('class') || '').toLowerCase();
    const role = (el.getAttribute('data-role') || '').toLowerCase();
    return /(^|[-_ ])(north|compass|n[-_]?arrow|north[-_]?marker|true[-_]?north)/.test(`${id} ${cls} ${role}`);
  };

  const walkNode = (el: Element, parentMatrix: Matrix2D, currentLayer: string, depth: number, visitedIds: Set<string>) => {
    if (depth > 8 || rawSegs.length > 14000) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'defs' || tag === 'clippath' || tag === 'mask' || tag === 'style' || tag === 'script' || tag === 'title' || tag === 'desc' || tag === 'metadata' || tag === 'symbol') {
      return;
    }
    if (isNorthEl(el)) return;

    const localM = el.getAttribute('transform') ? parseTransformList(el.getAttribute('transform')) : IDENTITY_MATRIX;
    const mat = mulMatrix(parentMatrix, localM);
    const layer = getLayerHint(el, currentLayer);
    layerSet.add(layer);
    const strokeAttr = el.getAttribute('stroke');
    const color =
      strokeAttr && strokeAttr !== 'none' && !strokeAttr.startsWith('url(')
        ? strokeAttr
        : classifyCadLayer(layer).color;

    if (tag === 'use') {
      const href = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').trim();
      const refId = href.startsWith('#') ? href.slice(1) : '';
      if (!refId || visitedIds.has(refId)) return;
      const target = idMap.get(refId);
      if (!target) return;

      blockNameSet.add(refId);
      const ux = parseFloat(el.getAttribute('x') || '0') || 0;
      const uy = parseFloat(el.getAttribute('y') || '0') || 0;
      const useMat = ux !== 0 || uy !== 0 ? mulMatrix(mat, [1, 0, 0, 1, ux, uy]) : mat;
      const worldCenter = applyMatrix(useMat, 0, 0);

      // Detect furniture / fixture symbols referenced via <use href="#bed_king"/>
      const furnHit = inferFurnitureTypeFromBlockName(`${refId} ${el.getAttribute('id') || ''} ${el.getAttribute('class') || ''}`, layer);
      if (furnHit && detectedFurnitureHits.length < 240) {
        detectedFurnitureHits.push({
          x: worldCenter.x,
          y: worldCenter.y,
          w: 0,
          h: 0,
          rotationDeg: matrixRotationDeg(useMat),
          ...furnHit,
          blockName: refId,
        });
      }

      const nextVisited = new Set(visitedIds);
      nextVisited.add(refId);
      // Walk children of referenced <symbol> or <g>, or the referenced shape itself
      const refTag = target.tagName.toLowerCase();
      if (refTag === 'symbol' || refTag === 'g') {
        Array.from(target.children).forEach((child) => walkNode(child, useMat, layer, depth + 1, nextVisited));
      } else {
        walkNode(target, useMat, layer, depth + 1, nextVisited);
      }
      return;
    }

    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      const gid = el.getAttribute('id') || el.getAttribute('class') || '';
      if (tag === 'g' && gid) {
        const furnHit = inferFurnitureTypeFromBlockName(gid, layer);
        if (furnHit && detectedFurnitureHits.length < 240) {
          // Estimate center from first shape child or group transform origin
          const firstRect = el.querySelector('rect');
          const firstCirc = el.querySelector('circle, ellipse');
          let lx = 0, ly = 0, lw = 0, lh = 0;
          if (firstRect) {
            lx = (parseFloat(firstRect.getAttribute('x') || '0') || 0) + (parseFloat(firstRect.getAttribute('width') || '0') || 0) / 2;
            ly = (parseFloat(firstRect.getAttribute('y') || '0') || 0) + (parseFloat(firstRect.getAttribute('height') || '0') || 0) / 2;
            lw = parseFloat(firstRect.getAttribute('width') || '0') || 0;
            lh = parseFloat(firstRect.getAttribute('height') || '0') || 0;
          } else if (firstCirc) {
            lx = parseFloat(firstCirc.getAttribute('cx') || '0') || 0;
            ly = parseFloat(firstCirc.getAttribute('cy') || '0') || 0;
          }
          const wc = applyMatrix(mat, lx, ly);
          blockNameSet.add(gid.slice(0, 32));
          detectedFurnitureHits.push({
            x: wc.x,
            y: wc.y,
            w: lw,
            h: lh,
            rotationDeg: matrixRotationDeg(mat),
            ...furnHit,
            blockName: gid.slice(0, 32),
          });
        }
      }
      Array.from(el.children).forEach((child) => walkNode(child, mat, layer, depth + 1, visitedIds));
      return;
    }

    if (tag === 'line') {
      entityCount++;
      const p1 = applyMatrix(mat, parseFloat(el.getAttribute('x1') || '0') || 0, parseFloat(el.getAttribute('y1') || '0') || 0);
      const p2 = applyMatrix(mat, parseFloat(el.getAttribute('x2') || '0') || 0, parseFloat(el.getAttribute('y2') || '0') || 0);
      expandGeom(p1.x, p1.y);
      expandGeom(p2.x, p2.y);
      rawSegs.push({ kind: 'line', layer, color, pts: [p1, p2] });
      if (/win|glaz|glass|fenest/i.test(layer)) {
        rawWindowSegs.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
      } else if (!/furn|dim|grid|hatch|text|anno/i.test(layer)) {
        rawWallSegs.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
      return;
    }

    if (tag === 'rect') {
      entityCount++;
      const x = parseFloat(el.getAttribute('x') || '0') || 0;
      const y = parseFloat(el.getAttribute('y') || '0') || 0;
      const w = parseFloat(el.getAttribute('width') || '0') || 0;
      const h = parseFloat(el.getAttribute('height') || '0') || 0;
      if (w <= 0 || h <= 0) return;
      const corners = [
        applyMatrix(mat, x, y),
        applyMatrix(mat, x + w, y),
        applyMatrix(mat, x + w, y + h),
        applyMatrix(mat, x, y + h),
      ];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const c of corners) {
        expandGeom(c.x, c.y);
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }
      rawSegs.push({ kind: 'polyline', layer, color, pts: corners, closed: true });
      for (let ci = 0; ci < 4; ci++) {
        const a = corners[ci];
        const b = corners[(ci + 1) % 4];
        if (/win|glaz|glass/i.test(layer)) {
          rawWindowSegs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, layer });
        } else if (!/furn|dim|grid|hatch/i.test(layer)) {
          rawWallSegs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      }
      const idAttr = el.getAttribute('data-room') || el.getAttribute('id') || '';
      const clsAttr = el.getAttribute('class') || '';
      const furnHit = inferFurnitureTypeFromBlockName(`${idAttr} ${clsAttr}`, layer);
      if (furnHit && detectedFurnitureHits.length < 240) {
        detectedFurnitureHits.push({
          x: (minX + maxX) / 2,
          y: (minY + maxY) / 2,
          w: maxX - minX,
          h: maxY - minY,
          rotationDeg: matrixRotationDeg(mat),
          ...furnHit,
          blockName: idAttr || clsAttr || layer,
        });
      } else if (maxX - minX > 10 && maxY - minY > 10 && !/furn|door|window|dim|hatch/i.test(layer)) {
        rawBoxes.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY, idAttr, layer });
      }
      return;
    }

    if (tag === 'polygon' || tag === 'polyline') {
      entityCount++;
      const ptsStr = el.getAttribute('points') || '';
      const coords = ptsStr.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
      if (coords.length < 4) return;
      const pts: Point2D[] = [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < coords.length - 1; i += 2) {
        const pt = applyMatrix(mat, coords[i], coords[i + 1]);
        pts.push(pt);
        expandGeom(pt.x, pt.y);
        minX = Math.min(minX, pt.x);
        maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y);
        maxY = Math.max(maxY, pt.y);
      }
      const closed =
        tag === 'polygon' ||
        (pts.length >= 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < Math.max(2, (maxX - minX) * 0.02));
      rawSegs.push({ kind: 'polyline', layer, color, pts, closed });
      for (let i = 0; i < pts.length - 1; i++) {
        if (/win|glaz|glass/i.test(layer)) {
          rawWindowSegs.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y, layer });
        } else if (!/furn|dim|hatch/i.test(layer)) {
          rawWallSegs.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y });
        }
      }
      if (closed && pts.length >= 3 && maxX - minX > 10 && maxY - minY > 10 && !/furn|door|window|dim|hatch/i.test(layer)) {
        const idAttr = el.getAttribute('data-room') || el.getAttribute('id') || '';
        rawBoxes.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY, idAttr, layer });
      }
      return;
    }

    if (tag === 'path') {
      entityCount++;
      const d = el.getAttribute('d') || '';
      const subpaths = parseSvgPathToSubpaths(d);
      const idAttr = el.getAttribute('data-room') || el.getAttribute('id') || '';
      const clsAttr = el.getAttribute('class') || '';
      const scaleEst = Math.hypot(mat[0], mat[1]) || 1;

      for (const sp of subpaths) {
        const tPts = sp.pts.map((pt) => applyMatrix(mat, pt.x, pt.y));
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of tPts) {
          expandGeom(p.x, p.y);
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
        }
        rawSegs.push({ kind: 'polyline', layer, color, pts: tPts, closed: sp.closed });
        for (let i = 0; i < tPts.length - 1; i++) {
          if (/win|glaz|glass/i.test(layer)) {
            rawWindowSegs.push({ x1: tPts[i].x, y1: tPts[i].y, x2: tPts[i + 1].x, y2: tPts[i + 1].y, layer });
          } else if (!/furn|dim|hatch|door/i.test(layer)) {
            rawWallSegs.push({ x1: tPts[i].x, y1: tPts[i].y, x2: tPts[i + 1].x, y2: tPts[i + 1].y });
          }
        }
        for (const arc of sp.arcs) {
          const ac = applyMatrix(mat, arc.cx, arc.cy);
          rawDoorArcs.push({
            cx: ac.x,
            cy: ac.y,
            r: arc.r * scaleEst,
            sweepDeg: arc.sweepDeg,
            layer,
          });
        }
        if (sp.closed && tPts.length >= 3 && maxX - minX > 10 && maxY - minY > 10) {
          const furnHit = inferFurnitureTypeFromBlockName(`${idAttr} ${clsAttr}`, layer);
          if (furnHit && detectedFurnitureHits.length < 240) {
            detectedFurnitureHits.push({
              x: (minX + maxX) / 2,
              y: (minY + maxY) / 2,
              w: maxX - minX,
              h: maxY - minY,
              rotationDeg: matrixRotationDeg(mat),
              ...furnHit,
              blockName: idAttr || clsAttr || layer,
            });
          } else if (!/furn|door|window|dim|hatch/i.test(layer)) {
            rawBoxes.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY, idAttr, layer });
          }
        }
      }
      return;
    }

    if (tag === 'circle' || tag === 'ellipse') {
      entityCount++;
      const cx = parseFloat(el.getAttribute('cx') || '0') || 0;
      const cy = parseFloat(el.getAttribute('cy') || '0') || 0;
      const rx = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'rx') || '0') || 0;
      const ry = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'ry') || '0') || rx;
      if (rx <= 0 && ry <= 0) return;
      const scaleEst = Math.hypot(mat[0], mat[1]) || 1;
      const c = applyMatrix(mat, cx, cy);
      const rWorld = ((rx + ry) / 2) * scaleEst;
      expandGeom(c.x - rWorld, c.y - rWorld);
      expandGeom(c.x + rWorld, c.y + rWorld);
      rawSegs.push({ kind: 'circle', layer, color, cx: c.x, cy: c.y, r: rWorld });
      const idAttr = el.getAttribute('id') || el.getAttribute('class') || '';
      const furnHit = inferFurnitureTypeFromBlockName(idAttr, layer);
      if (furnHit && detectedFurnitureHits.length < 240) {
        detectedFurnitureHits.push({
          x: c.x,
          y: c.y,
          w: rWorld * 2,
          h: rWorld * 2,
          rotationDeg: matrixRotationDeg(mat),
          ...furnHit,
          blockName: idAttr || layer,
        });
      }
      return;
    }

    if (tag === 'text') {
      entityCount++;
      const baseX = parseFloat(el.getAttribute('x') || '0') || 0;
      const baseY = parseFloat(el.getAttribute('y') || '0') || 0;
      const tspans = Array.from(el.querySelectorAll('tspan'));
      let content = '';
      let tx = baseX;
      let ty = baseY;
      if (tspans.length > 0) {
        const parts: string[] = [];
        tspans.forEach((ts, ti) => {
          const s = (ts.textContent || '').trim();
          if (s) parts.push(s);
          if (ti === 0) {
            if (ts.getAttribute('x') !== null) tx = parseFloat(ts.getAttribute('x') || '0') || tx;
            if (ts.getAttribute('y') !== null) ty = parseFloat(ts.getAttribute('y') || '0') || ty;
          }
        });
        content = parts.join(' ').trim();
      } else {
        content = (el.textContent || '').replace(/\s+/g, ' ').trim();
      }
      if (!content) return;
      const p = applyMatrix(mat, tx, ty);
      expandGeom(p.x, p.y);
      rawSegs.push({ kind: 'text', layer, color: '#1B4332', cx: p.x, cy: p.y, text: content.slice(0, 48) });

      const northTextMatch = content.match(/^(?:true\s*)?n(?:orth)?(?:\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*°?)?$/i);
      if (northTextMatch) {
        if (!northDetected) {
          northDetected = true;
          if (northTextMatch[1] !== undefined) {
            detectedNorthAngle = normalizeAngle(Math.round(parseFloat(northTextMatch[1])));
          } else if (matrixHasRotation(mat)) {
            detectedNorthAngle = matrixRotationDeg(mat);
          } else {
            detectedNorthAngle = 0;
          }
          rawNorthPos = p;
          northDetectionDetail = `Detected "${content}" text marker oriented at ${detectedNorthAngle}°.`;
        }
        return;
      }
      texts.push({ text: content, x: p.x, y: p.y, layer });
    }
  };

  walkNode(svgEl, IDENTITY_MATRIX, 'A-WALL-SVG', 0, new Set());

  // 4. Canonical SVG coordinate frame (prefer viewBox so overlay aligns 1:1 with rendered SVG image)
  const minX = vbW > 0 ? vbMinX : Number.isFinite(geomMinX) ? geomMinX : 0;
  const minY = vbH > 0 ? vbMinY : Number.isFinite(geomMinY) ? geomMinY : 0;
  const spanX = Math.max(1, vbW > 0 ? vbW : Number.isFinite(geomMaxX - geomMinX) ? geomMaxX - geomMinX : 800);
  const spanY = Math.max(1, vbH > 0 ? vbH : Number.isFinite(geomMaxY - geomMinY) ? geomMaxY - geomMinY : 600);

  const fallbackViewBox = `${minX} ${minY} ${spanX} ${spanY}`;
  const svgPreviewDataUrl = sanitizeSvgToDataUrl(doc, fallbackViewBox);

  // Merge stacked text labels (e.g. "MASTER BEDROOM" above "4200x3600")
  const mergedTexts: Array<{ text: string; x: number; y: number; layer: string }> = [];
  const usedTxt = new Set<number>();
  for (let i = 0; i < texts.length; i++) {
    if (usedTxt.has(i)) continue;
    const base = texts[i];
    let combined = base.text;
    if (isLikelyRoomAnnotation(base.text) && !parseRoomLabelAndDimensions(base.text).hasExplicitDims) {
      for (let j = 0; j < texts.length; j++) {
        if (i === j || usedTxt.has(j)) continue;
        const cand = texts[j];
        if (
          /^\d{3,5}\s*[x×*]\s*\d{3,5}|^\d{1,2}\s*['’]|^\d{1,2}\.\d{1,2}\s*[x×*]/.test(cand.text.trim()) &&
          Math.abs(cand.x - base.x) <= spanX * 0.08 &&
          Math.abs(cand.y - base.y) <= spanY * 0.05
        ) {
          combined = `${base.text} ${cand.text}`;
          usedTxt.add(j);
          break;
        }
      }
    }
    usedTxt.add(i);
    mergedTexts.push({ ...base, text: combined });
  }

  // 5. Architectural unit & scale calibration (SVG physical units + explicit room dimensions)
  let unitSystem: CadUnitSystem = 'ft';
  let unitDetectionNote = 'Scaled proportionally to feet from SVG viewBox.';
  let scale = 50 / Math.max(spanX, spanY);

  // Check explicit physical SVG length units when viewBox matches or is absent
  const unitFactorMap: Record<string, { sys: CadUnitSystem; toFt: number; label: string }> = {
    mm: { sys: 'mm', toFt: 1 / 304.8, label: 'SVG physical width in millimeters' },
    cm: { sys: 'cm', toFt: 1 / 30.48, label: 'SVG physical width in centimeters' },
    m: { sys: 'm', toFt: 3.28084, label: 'SVG physical width in meters' },
    in: { sys: 'in', toFt: 1 / 12, label: 'SVG physical width in inches' },
  };
  if (wAttr.unit && unitFactorMap[wAttr.unit] && wAttr.num > 0) {
    const uInfo = unitFactorMap[wAttr.unit];
    const physMaxFt = Math.max(wAttr.num, hAttr.num || wAttr.num) * uInfo.toFt;
    if (physMaxFt >= 14 && physMaxFt <= 240) {
      scale = (wAttr.num * uInfo.toFt) / spanX;
      unitSystem = uInfo.sys;
      unitDetectionNote = `${uInfo.label} (${Math.round(physMaxFt)} ft max span)`;
    }
  }

  // Filter out outer canvas frames, tiny ticks, and Brahmasthan overlays
  const totalCanvasArea = spanX * spanY;
  const filteredBoxes = rawBoxes.filter((b) => {
    const areaRatio = (b.w * b.h) / Math.max(1, totalCanvasArea);
    if (areaRatio > 0.85 && !b.idAttr) return false;
    if (areaRatio < 0.006 && !b.idAttr) return false;
    if (/brahma|background|bg|frame|border|titleblock/i.test(b.idAttr)) return false;
    return true;
  });

  // Cross-calibrate scale against explicit room dimension labels inside room boxes (highest accuracy!)
  const calibratedScales: number[] = [];
  for (const b of filteredBoxes) {
    const inside = mergedTexts.find(
      (t) => t.x >= b.x && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h
    );
    if (inside) {
      const p = parseRoomLabelAndDimensions(inside.text);
      if (p.hasExplicitDims && p.widthFt && p.heightFt && b.w > 8 && b.h > 8) {
        calibratedScales.push(p.widthFt / b.w, p.heightFt / b.h);
        if (p.unitHint === 'mm') unitSystem = 'mm';
        else if (p.unitHint === 'm') unitSystem = 'm';
        else if (p.unitHint === 'ft') unitSystem = 'ft';
      }
    }
  }
  if (calibratedScales.length >= 2) {
    calibratedScales.sort((a, b) => a - b);
    const medScale = calibratedScales[Math.floor(calibratedScales.length / 2)];
    const calMaxFt = Math.max(spanX, spanY) * medScale;
    if (calMaxFt >= 14 && calMaxFt <= 240) {
      scale = medScale;
      unitDetectionNote = `Auto-calibrated scale from ${Math.floor(calibratedScales.length / 2)} dimensioned SVG room labels (${unitSystem.toUpperCase()}).`;
    }
  }

  const widthFt = Math.max(16, Math.round(spanX * scale));
  const heightFt = Math.max(16, Math.round(spanY * scale));

  // Measure exterior & interior wall thicknesses from SVG wall segments
  const wallSegsFt = rawWallSegs.map((s) => ({
    x1: (s.x1 - minX) * scale,
    y1: (s.y1 - minY) * scale,
    x2: (s.x2 - minX) * scale,
    y2: (s.y2 - minY) * scale,
  }));
  const wallThicknessSummary = detectWallThicknessFromSegments(wallSegsFt);

  // 6. Build rooms (deduplicating nearly identical overlapping boxes from double-stroke walls)
  const dedupBoxes: typeof filteredBoxes = [];
  for (const b of filteredBoxes) {
    const dup = dedupBoxes.some(
      (e) =>
        Math.abs(e.x - b.x) < spanX * 0.015 &&
        Math.abs(e.y - b.y) < spanY * 0.015 &&
        Math.abs(e.w - b.w) < spanX * 0.025 &&
        Math.abs(e.h - b.h) < spanY * 0.025
    );
    if (!dup) dedupBoxes.push(b);
  }

  let rooms: RoomEntity[] = [];
  let needsAiTrace = false;

  if (dedupBoxes.length >= 2) {
    rooms = dedupBoxes.slice(0, 28).map((b, i) => {
      const insideText = mergedTexts.find(
        (t) => t.x >= b.x && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h
      );
      const parsedLbl = insideText ? parseRoomLabelAndDimensions(insideText.text) : null;
      const rawName =
        parsedLbl?.cleanName ||
        (b.idAttr ? b.idAttr.replace(/[_-]+/g, ' ') : `Zone ${i + 1}`);
      const cleanName = rawName.trim().slice(0, 48);
      return {
        id: `svg_room_${Date.now()}_${i}`,
        name: cleanName,
        roomType: inferRoomTypeFromLabel(cleanName),
        x: Number(Math.max(0, (b.x - minX) * scale).toFixed(1)),
        y: Number(Math.max(0, (b.y - minY) * scale).toFixed(1)),
        width: Math.max(3.5, Number((b.w * scale).toFixed(1))),
        height: Math.max(3.5, Number((b.h * scale).toFixed(1))),
        doorWall: 'N',
        windowWalls: [],
        furniture: [],
        confidencePct: insideText ? (parsedLbl?.hasExplicitDims ? 94 : 88) : 74,
        detectionEvidence: `SVG vector boundary (${b.layer})${insideText ? ` + "${cleanName}"` : ''}`,
      };
    });
  } else {
    const roomTexts = mergedTexts.filter((t) => isLikelyRoomAnnotation(t.text)).slice(0, 20);
    if (roomTexts.length >= 1) {
      rooms = roomTexts.map((t, i) => {
        const parsedLbl = parseRoomLabelAndDimensions(t.text);
        const rType = inferRoomTypeFromLabel(parsedLbl.cleanName);
        const boxW = Math.max(4, Number((parsedLbl.widthFt ?? Math.max(8, widthFt * 0.2)).toFixed(1)));
        const boxH = Math.max(4, Number((parsedLbl.heightFt ?? Math.max(7, heightFt * 0.18)).toFixed(1)));
        const cxFt = (t.x - minX) * scale;
        const cyFt = (t.y - minY) * scale;
        return {
          id: `svg_txt_room_${Date.now()}_${i}`,
          name: parsedLbl.cleanName,
          roomType: rType,
          x: Number(Math.max(0, Math.min(widthFt - boxW, cxFt - boxW / 2)).toFixed(1)),
          y: Number(Math.max(0, Math.min(heightFt - boxH, cyFt - boxH / 2)).toFixed(1)),
          width: boxW,
          height: boxH,
          doorWall: 'N',
          windowWalls: [],
          furniture: [],
          confidencePct: parsedLbl.hasExplicitDims ? 84 : 68,
          detectionEvidence: parsedLbl.hasExplicitDims
            ? `SVG dimensioned text (${boxW}×${boxH} ft)`
            : 'SVG open-line room annotation',
        };
      });
    }
    needsAiTrace = true;
  }

  // 7. Enrich SVG rooms with true door/window openings, schedule tables, structural columns & furniture areas
  const scheduleTable = extractOpeningScheduleTable(mergedTexts);
  const doorArcsFt = rawDoorArcs
    .map((a) => ({
      cxFt: (a.cx - minX) * scale,
      cyFt: (a.cy - minY) * scale,
      rFt: a.r * scale,
      sweepDeg: a.sweepDeg,
      isDoorLayer: /door|dr|open/i.test(a.layer),
    }))
    .filter((a) => a.rFt >= 1.6 && a.rFt <= 5.8 && ((a.sweepDeg >= 55 && a.sweepDeg <= 135) || a.isDoorLayer));

  const windowSegsFt = rawWindowSegs
    .map((w) => ({
      x1: (w.x1 - minX) * scale,
      y1: (w.y1 - minY) * scale,
      x2: (w.x2 - minX) * scale,
      y2: (w.y2 - minY) * scale,
    }))
    .filter((w) => {
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      return len >= 1.2 && len <= 24;
    });

  // Extract inline door/window tag markers from SVG text nodes and enrich from scheduleTable
  const svgOpeningTags = mergedTexts
    .map((t) => {
      const parsed = parseOpeningTagAndDims(t.text);
      if (!parsed) return null;
      const sched = scheduleTable[parsed.normalizedCode];
      return {
        xFt: (t.x - minX) * scale,
        yFt: (t.y - minY) * scale,
        parsed: {
          ...parsed,
          widthFt: parsed.widthFt ?? sched?.widthFt,
          heightFt: parsed.heightFt ?? sched?.heightFt,
          sillHeightFt: parsed.sillHeightFt ?? sched?.sillHeightFt,
          leafStyle: parsed.leafStyle ?? sched?.leafStyle,
          dimensionSource: parsed.hasInlineDims
            ? ('inline_tag' as const)
            : sched
            ? ('schedule_table' as const)
            : ('standard' as const),
        },
      };
    })
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const usedTagIdx = new Set<number>();
  const openingCandidates: CadDetectedOpeningOverlay[] = [];

  doorArcsFt.forEach((arc, idx) => {
    let bestTagI = -1;
    let bestDist = 4.2;
    svgOpeningTags.forEach((tag, ti) => {
      if (usedTagIdx.has(ti) || tag.parsed.kind !== 'door') return;
      const d = Math.hypot(tag.xFt - arc.cxFt, tag.yFt - arc.cyFt);
      if (d < bestDist) {
        bestDist = d;
        bestTagI = ti;
      }
    });
    const matchedTag = bestTagI >= 0 ? svgOpeningTags[bestTagI] : null;
    if (bestTagI >= 0) usedTagIdx.add(bestTagI);
    const leafStyle = matchedTag?.parsed.leafStyle || 'single';
    const defs = defaultOpeningDimensions('door', leafStyle, matchedTag?.parsed.code);
    const widthFt = matchedTag?.parsed.widthFt || Number(Math.max(2.2, Math.min(8, arc.rFt)).toFixed(2));
    openingCandidates.push({
      id: `svg_door_${idx}`,
      kind: 'door',
      leafStyle,
      xFt: arc.cxFt,
      yFt: arc.cyFt,
      widthFt,
      heightFt: matchedTag?.parsed.heightFt || defs.heightFt,
      sillHeightFt: 0,
      orientation: 'H',
      hingeSide: 'left',
      code: matchedTag?.parsed.code,
      isMainEntrance: matchedTag?.parsed.isMainEntrance,
      dimensionSource: matchedTag?.parsed.dimensionSource || 'geometry',
      layer: 'SVG-DOOR',
      source: 'arc_leaf',
    });
  });

  windowSegsFt.forEach((w, idx) => {
    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    const segLen = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const orient: 'H' | 'V' = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1) ? 'H' : 'V';
    let bestTagI = -1;
    let bestDist = 4.2;
    svgOpeningTags.forEach((tag, ti) => {
      if (usedTagIdx.has(ti) || tag.parsed.kind === 'door') return;
      const d = Math.hypot(tag.xFt - mx, tag.yFt - my);
      if (d < bestDist) {
        bestDist = d;
        bestTagI = ti;
      }
    });
    const matchedTag = bestTagI >= 0 ? svgOpeningTags[bestTagI] : null;
    if (bestTagI >= 0) usedTagIdx.add(bestTagI);
    const kind = matchedTag?.parsed.kind || (segLen <= 2.2 ? 'ventilator' : 'window');
    const leafStyle = matchedTag?.parsed.leafStyle || (kind === 'ventilator' ? 'louver' : 'casement');
    const defs = defaultOpeningDimensions(kind, leafStyle, matchedTag?.parsed.code);
    openingCandidates.push({
      id: `svg_win_${idx}`,
      kind,
      leafStyle,
      xFt: mx,
      yFt: my,
      widthFt: matchedTag?.parsed.widthFt || Number(Math.max(1.5, Math.min(14, segLen)).toFixed(2)),
      heightFt: matchedTag?.parsed.heightFt || defs.heightFt,
      sillHeightFt: matchedTag?.parsed.sillHeightFt ?? defs.sillHeightFt,
      orientation: orient,
      code: matchedTag?.parsed.code,
      dimensionSource: matchedTag?.parsed.dimensionSource || 'geometry',
      layer: 'SVG-WINDOW',
      source: 'glazing_lines',
    });
  });

  svgOpeningTags.forEach((tag, ti) => {
    if (usedTagIdx.has(ti)) return;
    const defs = defaultOpeningDimensions(tag.parsed.kind, tag.parsed.leafStyle, tag.parsed.code);
    openingCandidates.push({
      id: `svg_tag_${ti}`,
      kind: tag.parsed.kind,
      leafStyle: tag.parsed.leafStyle,
      xFt: tag.xFt,
      yFt: tag.yFt,
      widthFt: tag.parsed.widthFt || defs.widthFt,
      heightFt: tag.parsed.heightFt || defs.heightFt,
      sillHeightFt: tag.parsed.sillHeightFt ?? defs.sillHeightFt,
      orientation: 'H',
      hingeSide: tag.parsed.kind === 'door' ? 'left' : undefined,
      code: tag.parsed.code,
      isMainEntrance: tag.parsed.isMainEntrance,
      dimensionSource: tag.parsed.dimensionSource,
      layer: 'SVG-TAG',
      source: 'schedule_tag',
    });
  });

  // Extract structural RCC columns from small square/rectangular boxes in rawBoxes
  const structuralColumns: StructuralColumnEntity[] = [];
  rawBoxes.forEach((b, bi) => {
    const bw = b.w * scale;
    const bh = b.h * scale;
    const isColLayer = /col|pil|rcc|struct/i.test(`${b.layer} ${b.idAttr}`);
    const maxDim = Math.max(bw, bh);
    const minDim = Math.min(bw, bh);
    const aspect = maxDim / Math.max(0.05, minDim);
    if (minDim >= 0.5 && maxDim <= 2.8 && aspect <= 2.4 && (isColLayer || maxDim <= 1.8)) {
      const cx = Number(((b.x + b.w / 2 - minX) * scale).toFixed(2));
      const cy = Number(((b.y + b.h / 2 - minY) * scale).toFixed(2));
      const dup = structuralColumns.some((c) => Math.hypot(c.x - cx, c.y - cy) < 1.0);
      if (!dup && structuralColumns.length < 48) {
        structuralColumns.push({
          id: `svg_col_${bi}`,
          code: `C${structuralColumns.length + 1}`,
          x: cx,
          y: cy,
          widthFt: Number(bw.toFixed(2)),
          depthFt: Number(bh.toFixed(2)),
          shape: 'rect',
          isLocked: true,
          layer: b.layer,
        });
      }
    }
  });

  // Build structural wall segments from major wall vectors
  const structuralWalls: StructuralWallEntity[] = wallSegsFt
    .filter((s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= 2.2)
    .slice(0, 140)
    .map((s, wi) => {
      const nearEdge =
        s.x1 <= 1.8 || s.x2 <= 1.8 || s.x1 >= widthFt - 1.8 || s.x2 >= widthFt - 1.8 ||
        s.y1 <= 1.8 || s.y2 <= 1.8 || s.y1 >= heightFt - 1.8 || s.y2 >= heightFt - 1.8;
      return {
        id: `svg_wall_${wi}`,
        x1: Number(s.x1.toFixed(2)),
        y1: Number(s.y1.toFixed(2)),
        x2: Number(s.x2.toFixed(2)),
        y2: Number(s.y2.toFixed(2)),
        thicknessIn: nearEdge ? 9 : 5,
        wallKind: nearEdge ? 'exterior_load_bearing' : 'interior_partition',
        isLocked: nearEdge,
        layer: 'SVG-WALL',
      };
    });

  const structuralShafts: StructuralShaftEntity[] = rooms
    .filter((r) => r.roomType === 'staircase' || /shaft|duct|lift|elevator|ots/i.test(r.name))
    .map((r, si) => ({
      id: `svg_shaft_${si}`,
      label: r.name,
      kind: /lift|elev/i.test(r.name) ? 'lift_core' : r.roomType === 'staircase' ? 'stair_core' : 'plumbing_shaft',
      x: r.x,
      y: r.y,
      widthFt: r.width,
      depthFt: r.height,
      isLocked: true,
    }));

  let detectedFurnitureCount = 0;
  rooms = rooms.map((room) => {
    const rx1 = room.x;
    const ry1 = room.y;
    const rx2 = room.x + room.width;
    const ry2 = room.y + room.height;

    const roomFurn: FurnitureBlock[] = [];
    for (let fIdx = 0; fIdx < detectedFurnitureHits.length; fIdx++) {
      const fi = detectedFurnitureHits[fIdx];
      const fx = (fi.x - minX) * scale;
      const fy = (fi.y - minY) * scale;
      if (fx >= rx1 - 0.5 && fx <= rx2 + 0.5 && fy >= ry1 - 0.5 && fy <= ry2 + 0.5 && roomFurn.length < 14) {
        const rawW = fi.w > 0 ? Math.max(1.4, Math.min(room.width * 0.72, fi.w * scale)) : Math.min(room.width * 0.72, fi.widthFt);
        const rawD = fi.h > 0 ? Math.max(1.2, Math.min(room.height * 0.72, fi.h * scale)) : Math.min(room.height * 0.72, fi.depthFt);
        const fw = Number(rawW.toFixed(1));
        const fd = Number(rawD.toFixed(1));
        const localX = Number(Math.max(0.25, Math.min(room.width - fw - 0.25, fx - rx1 - fw / 2)).toFixed(1));
        const localY = Number(Math.max(0.25, Math.min(room.height - fd - 0.25, fy - ry1 - fd / 2)).toFixed(1));
        roomFurn.push({
          id: `svg_blk_${room.id}_${fIdx}`,
          catalogId: fi.catalogId,
          name: fi.name,
          category: fi.category,
          x: localX,
          y: localY,
          width: fw,
          depth: fd,
          areaSqFt: Number((fw * fd).toFixed(2)),
          rotationDeg: fi.rotationDeg,
          clearanceOk: true,
          source: 'detected_existing',
          cadBlockName: fi.blockName,
          vastuNote: `Extracted from SVG symbol "${fi.blockName}"`,
          originalSnapshot: { x: localX, y: localY, width: fw, depth: fd, rotationDeg: fi.rotationDeg },
        });
        detectedFurnitureCount++;
      }
    }

    const winWalls = new Set<'N' | 'E' | 'S' | 'W'>(room.windowWalls || []);
    if (winWalls.size === 0) {
      if (ry1 <= heightFt * 0.14) winWalls.add('N');
      if (ry2 >= heightFt * 0.86) winWalls.add('S');
      if (rx1 <= widthFt * 0.14) winWalls.add('W');
      if (rx2 >= widthFt * 0.86) winWalls.add('E');
    }

    return {
      ...room,
      areaSqFt: Number((room.width * room.height).toFixed(1)),
      windowWalls: Array.from(winWalls),
      furniture: roomFurn,
    };
  });

  // Snap & link SVG openings across shared interior walls
  if (openingCandidates.length > 0 && rooms.length > 0) {
    rooms = bindAndLinkFloorOpenings(rooms, openingCandidates, widthFt, heightFt);
  }
  const boundDoorCount = rooms.reduce((acc, r) => acc + (r.openings?.filter((o) => o.kind === 'door').length || r.detectedDoorCount || 0), 0);
  const boundWinCount = rooms.reduce((acc, r) => acc + (r.openings?.filter((o) => o.kind !== 'door').length || r.detectedWindowCount || 0), 0);

  // 8. Multi-floor cluster separation on SVG sheets (e.g. Ground + First + Terrace side-by-side)
  const floorTitleMarkers = mergedTexts
    .filter(
      (t) =>
        /(ground|first|second|third|fourth|basement|stilt|terrace|mezzanine|typical|level\s*\d)\s*(floor|plan|lvl)?/i.test(t.text) &&
        !/section|elevation|schedule|detail/i.test(t.text) &&
        t.text.length <= 42
    )
    .slice(0, 6);

  const extractedFloors: ExtractedDxfFloorCluster[] = [];
  if (floorTitleMarkers.length >= 2 && rooms.length >= 4) {
    const clusterBuckets = new Map<number, RoomEntity[]>();
    for (const r of rooms) {
      const rcx = minX + (r.x + r.width / 2) / scale;
      const rcy = minY + (r.y + r.height / 2) / scale;
      let bestIdx = 0;
      let bestDist = Infinity;
      floorTitleMarkers.forEach((m, mIdx) => {
        const d = Math.hypot(rcx - m.x, rcy - m.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = mIdx;
        }
      });
      const arr = clusterBuckets.get(bestIdx) || [];
      arr.push(r);
      clusterBuckets.set(bestIdx, arr);
    }
    const validClusters = Array.from(clusterBuckets.entries()).filter(([, list]) => list.length >= 2);
    if (validClusters.length >= 2) {
      validClusters.forEach(([mIdx, list], fIdx) => {
        const cMinX = Math.min(...list.map((r) => r.x));
        const cMinY = Math.min(...list.map((r) => r.y));
        const cMaxX = Math.max(...list.map((r) => r.x + r.width));
        const cMaxY = Math.max(...list.map((r) => r.y + r.height));
        const fW = Math.max(16, Math.round(cMaxX - cMinX + 4));
        const fH = Math.max(16, Math.round(cMaxY - cMinY + 4));
        extractedFloors.push({
          label: floorTitleMarkers[mIdx].text.trim(),
          floorIndex: fIdx,
          widthFt: fW,
          heightFt: fH,
          rooms: list.map((r, rIdx) => ({
            ...r,
            id: `svg_fl${fIdx}_r_${Date.now()}_${rIdx}`,
            x: Number(Math.max(1, r.x - cMinX + 2).toFixed(1)),
            y: Number(Math.max(1, r.y - cMinY + 2).toFixed(1)),
          })),
        });
      });
    }
  }

  // 9. Build cadLayers & normalized cadVectorPrimitives for full 2D layer toggling & diagnostics
  const layerStats = new Map<string, { count: number; sumX: number; sumY: number; ptCount: number; color: string }>();
  const cadVectorPrimitives: CadVectorPrimitive[] = [];
  const maxPrims = Math.min(rawSegs.length, 3200);
  const stride = rawSegs.length > maxPrims ? Math.ceil(rawSegs.length / maxPrims) : 1;
  const toFtX = (x: number) => Number(((x - minX) * scale).toFixed(2));
  const toFtY = (y: number) => Number(((y - minY) * scale).toFixed(2));

  for (let i = 0; i < rawSegs.length; i++) {
    const seg = rawSegs[i];
    const st = layerStats.get(seg.layer) || { count: 0, sumX: 0, sumY: 0, ptCount: 0, color: seg.color };
    st.count++;
    if (seg.pts) {
      for (const p of seg.pts) {
        st.sumX += toFtX(p.x);
        st.sumY += toFtY(p.y);
        st.ptCount++;
      }
    } else if (seg.cx !== undefined && seg.cy !== undefined) {
      st.sumX += toFtX(seg.cx);
      st.sumY += toFtY(seg.cy);
      st.ptCount++;
    }
    layerStats.set(seg.layer, st);

    if (i % stride === 0 && cadVectorPrimitives.length < maxPrims) {
      if ((seg.kind === 'line' || seg.kind === 'polyline') && seg.pts && seg.pts.length >= 2) {
        cadVectorPrimitives.push({
          kind: seg.kind,
          layer: seg.layer,
          color: seg.color,
          closed: seg.closed,
          pts: seg.pts.map((p) => ({ x: toFtX(p.x), y: toFtY(p.y) })),
        });
      } else if (seg.kind === 'circle' && seg.cx !== undefined && seg.cy !== undefined && seg.r !== undefined) {
        cadVectorPrimitives.push({
          kind: 'circle',
          layer: seg.layer,
          color: seg.color,
          cx: toFtX(seg.cx),
          cy: toFtY(seg.cy),
          r: Number(Math.max(0.15, seg.r * scale).toFixed(2)),
        });
      } else if (seg.kind === 'text' && seg.cx !== undefined && seg.cy !== undefined && seg.text) {
        cadVectorPrimitives.push({
          kind: 'text',
          layer: seg.layer,
          color: seg.color,
          cx: toFtX(seg.cx),
          cy: toFtY(seg.cy),
          text: seg.text,
        });
      }
    }
  }

  const centerPt = { x: widthFt / 2, y: heightFt / 2 };
  const cadLayers: CadLayerConfig[] = Array.from(layerStats.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 32)
    .map(([name, st]) => {
      const meta = classifyCadLayer(name);
      let dominantZone: Direction8 = 'CENTER';
      if (st.ptCount > 0) {
        const avgX = st.sumX / st.ptCount;
        const avgY = st.sumY / st.ptCount;
        if (Math.hypot((avgX - centerPt.x) / Math.max(1, widthFt / 2), (avgY - centerPt.y) / Math.max(1, heightFt / 2)) >= 0.22) {
          dominantZone = azimuthToDirection8(computeTrueAzimuth({ x: avgX, y: avgY }, centerPt, detectedNorthAngle));
        }
      }
      return {
        name,
        category: meta.category,
        color: st.color || meta.color,
        entityCount: st.count,
        visible: true,
        vastuWeight: meta.defaultWeight,
        dominantZone,
        vastuImpactNote: meta.impactNote,
      };
    });

  const northMarkerPos: Point2D | undefined = rawNorthPos
    ? {
        x: Number(Math.max(1, Math.min(widthFt - 1, (rawNorthPos.x - minX) * scale)).toFixed(1)),
        y: Number(Math.max(1, Math.min(heightFt - 1, (rawNorthPos.y - minY) * scale)).toFixed(1)),
      }
    : undefined;

  return {
    rooms,
    widthFt,
    heightFt,
    entityCount,
    layerNames: Array.from(layerSet).slice(0, 32),
    blockNames: Array.from(blockNameSet).slice(0, 40),
    unitSystem,
    unitDetectionNote,
    doorArcsDetected: Math.max(doorArcsFt.length, boundDoorCount),
    windowSegmentsDetected: Math.max(windowSegsFt.length, boundWinCount),
    detectedFurnitureCount,
    wallThicknessSummary,
    extractedFloors,
    cadLayers,
    cadVectorPrimitives,
    northDetected,
    detectedNorthAngle,
    northMarkerPos,
    northDetectionDetail,
    svgPreviewDataUrl,
    needsAiTrace,
    structuralWalls,
    structuralColumns,
    structuralShafts,
    scheduleEntriesCount: Object.keys(scheduleTable).length,
    summary: `Parsed SVG (${fileName}) · ${entityCount} elements · ${rooms.length} rooms · ${structuralColumns.length} RCC cols · ${boundDoorCount} doors · ${boundWinCount} windows · ${detectedFurnitureCount} fixtures${
      Object.keys(scheduleTable).length > 0 ? ` · ${Object.keys(scheduleTable).length} schedule entries` : ''
    }${wallThicknessSummary ? ` · ${wallThicknessSummary.summary}` : ''}.`,
  };
}

/**
 * Classifies an AutoCAD / AIA / ISO-13567 CAD layer name into its architectural/MEP discipline,
 * drafting color, default Vastu scoring weight, and spatial impact guidance.
 */
export function classifyCadLayer(layerName: string): {
  category: CadLayerCategory;
  color: string;
  defaultWeight: number;
  impactNote: string;
} {
  const lyr = layerName.toLowerCase();
  if (/hvac|mech|duct|ac[-_ ]|air[-_ ]|vrv|ahu|fcu|m[-_]|vent|exhaust/.test(lyr)) {
    return {
      category: 'hvac',
      color: '#0E7490',
      defaultWeight: 1.0,
      impactNote: 'Thermal & airflow equipment (Agni/Vayu load; best anchored in SE/NW, avoid NE heavy units).',
    };
  }
  if (/elec|powr|power|ltng|light|panel|db[-_ ]|e[-_]|switch|socket|solar|ups|gen/.test(lyr)) {
    return {
      category: 'electrical',
      color: '#B45309',
      defaultWeight: 1.0,
      impactNote: 'Electrical distribution & Agni fire load (ideal in SE/S; avoid NE/SW wet or master zones).',
    };
  }
  if (/plumb|sanit|water|drain|pipe|sewer|wet|p[-_]|fire[-_]?sprink|sump|tank/.test(lyr)) {
    return {
      category: 'plumbing',
      color: '#1D4ED8',
      defaultWeight: 1.0,
      impactNote: 'Water supply & sanitary drainage risers (clean water NE/N; waste stacks NW/W).',
    };
  }
  if (/furn|fixt|case|mill|joinery|i[-_]|seating|bed|desk|equip|kitch/.test(lyr)) {
    return {
      category: 'furniture',
      color: '#6D4C3D',
      defaultWeight: 0.9,
      impactNote: 'Interior furniture massing, sleeping headboards, and ergonomic orientation blocks.',
    };
  }
  if (/struct|col|beam|slab|footing|rcc|s[-_]|shear|core/.test(lyr)) {
    return {
      category: 'structural',
      color: '#374151',
      defaultWeight: 1.1,
      impactNote: 'Load-bearing columns & beams (heavier SW/S massing; keep central Brahmasthan clear).',
    };
  }
  if (/wall|door|wind|glaz|open|arch|a[-_]wall|a[-_]door|a[-_]glaz|room|space|part|stair/.test(lyr)) {
    return {
      category: 'architecture',
      color: '#1C1F1D',
      defaultWeight: 1.0,
      impactNote: 'Primary architectural envelope, partitions, entrances, and daylight apertures.',
    };
  }
  if (/site|land|tree|pool|road|setback|bound|plot|l[-_]|c[-_]|topo|north/.test(lyr)) {
    return {
      category: 'site',
      color: '#1B6E4A',
      defaultWeight: 0.9,
      impactNote: 'Site perimeter, compound setbacks, external water features, and landscape massing.',
    };
  }
  if (/dim|text|anno|grid|axis|center|title|border|defpoints|hatch|note|sym|tag/.test(lyr)) {
    return {
      category: 'annotations',
      color: '#8C948F',
      defaultWeight: 0.0,
      impactNote: 'Drafting dimensions, grids, and sheet annotations (non-scoring by default).',
    };
  }
  return {
    category: 'other',
    color: '#52615B',
    defaultWeight: 0.5,
    impactNote: 'General CAD entities evaluated proportionally to dominant spatial quadrant.',
  };
}

/**
 * Generates an interactive architectural & MEP CAD Layer set for any floor plan
 * (used when a DXF/DWG wasn't imported yet or to augment PDF/SVG/Template sheets in Layer Inspector).
 */
export function buildDefaultCadLayersForFloor(
  floor: FloorPlan,
  northAngleDeg: number
): CadLayerConfig[] {
  if (floor.cadLayers && floor.cadLayers.length > 0) {
    return floor.cadLayers;
  }

  // If DXF/DWG layer names were recorded previously without full configs, hydrate them directly
  if (floor.cadLayerSummary && floor.cadLayerSummary.length > 0) {
    return floor.cadLayerSummary.slice(0, 30).map((name) => {
      const meta = classifyCadLayer(name);
      return {
        name,
        category: meta.category,
        color: meta.color,
        entityCount: Math.max(4, Math.round((floor.cadDiagnostics?.entityCount || 48) / Math.max(1, floor.cadLayerSummary!.length))),
        visible: true,
        vastuWeight: meta.defaultWeight,
        dominantZone:
          meta.category === 'electrical'
            ? 'SE'
            : meta.category === 'plumbing'
              ? 'NW'
              : meta.category === 'hvac'
                ? 'SE'
                : 'CENTER',
        vastuImpactNote: meta.impactNote,
      };
    });
  }

  const bounds = getFloorBounds(floor);
  const furnCount = floor.rooms.reduce((sum, r) => sum + (r.furniture?.length || 0), 0);
  const wetRoom = floor.rooms.find((r) => r.roomType === 'bathroom' || r.roomType === 'kitchen');
  const wetZone = wetRoom ? getRoomSpatialZone(wetRoom, bounds, northAngleDeg).direction8 : 'NW';
  const kitRoom = floor.rooms.find((r) => r.roomType === 'kitchen' || r.roomType === 'commercial_kitchen' || r.roomType === 'server_electrical');
  const fireZone = kitRoom ? getRoomSpatialZone(kitRoom, bounds, northAngleDeg).direction8 : 'SE';

  return [
    {
      name: 'A-WALL-FULL',
      category: 'architecture',
      color: '#1C1F1D',
      entityCount: Math.max(12, floor.rooms.length * 4),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: 'CENTER',
      vastuImpactNote: 'Primary architectural wall envelope, room boundaries, and door/window openings.',
    },
    {
      name: 'S-COLS-GRID',
      category: 'structural',
      color: '#374151',
      entityCount: Math.max(6, Math.round(floor.rooms.length * 1.5)),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: 'SW',
      vastuImpactNote: 'Structural columns and load-bearing frame evaluated against Brahmasthan openness.',
    },
    {
      name: 'I-FURN-VASTU',
      category: 'furniture',
      color: '#6D4C3D',
      entityCount: Math.max(furnCount, floor.rooms.length * 2),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: 'SW',
      vastuImpactNote: 'Furniture CAD blocks, headboard axes, seating orientation, and ergonomic clearances.',
    },
    {
      name: 'E-POWR-ELEC',
      category: 'electrical',
      color: '#B45309',
      entityCount: Math.max(8, floor.rooms.length * 2),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: fireZone,
      vastuImpactNote: 'Electrical DB, high-load circuits & Agni equipment (ideal in SE/S).',
    },
    {
      name: 'M-HVAC-DUCT',
      category: 'hvac',
      color: '#0E7490',
      entityCount: Math.max(6, floor.rooms.length + 2),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: fireZone,
      vastuImpactNote: 'HVAC condensers, supply diffusers & return air ducts (Agni/Vayu thermal load).',
    },
    {
      name: 'P-SANR-PLUMB',
      category: 'plumbing',
      color: '#1D4ED8',
      entityCount: Math.max(5, floor.rooms.filter((r) => r.roomType === 'bathroom' || r.roomType === 'kitchen').length * 3 + 2),
      visible: true,
      vastuWeight: 1.0,
      dominantZone: wetZone,
      vastuImpactNote: 'Plumbing supply & sanitary wet risers (clean water NE/N; waste NW/W).',
    },
    {
      name: 'A-ANNO-DIMS',
      category: 'annotations',
      color: '#8C948F',
      entityCount: Math.max(10, floor.rooms.length * 3),
      visible: true,
      vastuWeight: 0.0,
      dominantZone: 'CENTER',
      vastuImpactNote: 'Room dimensions, directional callouts, and drafting annotations (non-scoring).',
    },
  ];
}

// AutoCAD ACI color index -> crisp drafting stroke on architectural ivory/white paper
function aciToDraftingStroke(colorIndex?: number, layerName = ''): string {
  const lyr = layerName.toLowerCase();
  if (/hvac|mech|duct|vrv|ahu/.test(lyr)) return '#0E7490';
  if (/elec|powr|power|panel|ltng/.test(lyr)) return '#B45309';
  if (/plumb|sanit|water|drain|pipe/.test(lyr)) return '#1D4ED8';
  if (/wall|struct|col|masonry|beam/.test(lyr)) return '#1C1F1D';
  if (/door|window|glaz|open/.test(lyr)) return '#9A7B3E';
  if (/furn|fixt|kitch|equip/.test(lyr)) return '#6D4C3D';
  if (/dim|grid|axis|center/.test(lyr)) return '#8C948F';
  if (/text|anno|room|label/.test(lyr)) return '#1B4332';
  switch (colorIndex) {
    case 1: return '#B42318';
    case 2: return '#9A7B3E'; // AutoCAD yellow -> architectural brass on light paper
    case 3: return '#1B6E4A';
    case 4: return '#0E7490';
    case 5: return '#1D4ED8';
    case 6: return '#7E22CE';
    case 8:
    case 9: return '#7A817C';
    default: return '#1C1F1D';
  }
}

interface FlatDxfSeg {
  kind: 'line' | 'polyline' | 'circle' | 'arc' | 'text';
  layer: string;
  color: string;
  pts?: Point2D[];
  closed?: boolean;
  cx?: number;
  cy?: number;
  r?: number;
  startAngle?: number;
  endAngle?: number;
  text?: string;
  height?: number;
}

/**
 * Full-Fidelity AutoCAD DXF Parser & Vector CAD Renderer:
 * Walks EVERY entity in model space (plus recursively expands INSERT blocks from dxf.blocks)
 * to render the COMPLETE authentic AutoCAD drawing as a crisp SVG underlay, preserving all walls,
 * doors, arcs, columns, furniture blocks, MEP layers, and text labels — NEVER substituting random rectangles!
 */
export interface ExtractedDxfFloorCluster {
  label: string;
  floorIndex: number;
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
}

function inferFurnitureTypeFromBlockName(blockName: string, layer: string): {
  catalogId: string;
  name: string;
  category: FurnitureBlock['category'];
  widthFt: number;
  depthFt: number;
} | null {
  const s = `${blockName} ${layer}`.toLowerCase().replace(/[_-]+/g, ' ');
  if (/\b(king|queen|double|master|single)?\s?bed\b|\bbed\s?(king|queen|double|single|master|\d)|\bcot\b|\bbunk\b/.test(s)) {
    return { catalogId: 'king_bed', name: 'Detected Bed', category: 'bedroom', widthFt: 6.2, depthFt: 6.6 };
  }
  if (/sofa|couch|sectional|settee|lounge/.test(s)) {
    return { catalogId: 'sofa_3seat', name: 'Detected Sofa', category: 'living', widthFt: 7.0, depthFt: 3.0 };
  }
  if (/\bwc\b|toilet|commode|water\s?closet|\bpan\b/.test(s)) {
    return { catalogId: 'wc_commode', name: 'Detected WC', category: 'sanitary', widthFt: 2.0, depthFt: 2.6 };
  }
  if (/stove|hob|cooktop|burner|range|gas/.test(s)) {
    return { catalogId: 'kitchen_hob', name: 'Detected Cooktop', category: 'kitchen', widthFt: 2.6, depthFt: 2.0 };
  }
  if (/sink|basin|wash[-_ ]?basin|lavatory/.test(s)) {
    return { catalogId: 'kitchen_sink', name: 'Detected Sink', category: 'kitchen', widthFt: 2.4, depthFt: 1.8 };
  }
  if (/dining|din[-_ ]?table/.test(s)) {
    return { catalogId: 'dining_6seat', name: 'Detected Dining Table', category: 'dining', widthFt: 6.0, depthFt: 3.5 };
  }
  if (/desk|study|workstation|office[-_ ]?table/.test(s)) {
    return { catalogId: 'study_desk', name: 'Detected Desk', category: 'office', widthFt: 4.5, depthFt: 2.4 };
  }
  if (/wardrobe|cupboard|closet|almirah|cabinet/.test(s)) {
    return { catalogId: 'wardrobe_6ft', name: 'Detected Wardrobe', category: 'storage', widthFt: 6.0, depthFt: 2.1 };
  }
  if (/mandir|altar|pooja|temple|shrine/.test(s)) {
    return { catalogId: 'pooja_altar', name: 'Detected Mandir', category: 'pooja', widthFt: 3.5, depthFt: 2.2 };
  }
  if (/fridge|refrigerator/.test(s)) {
    return { catalogId: 'refrigerator', name: 'Detected Fridge', category: 'kitchen', widthFt: 2.5, depthFt: 2.4 };
  }
  if (/\btv\b|television|media[-_ ]?unit/.test(s)) {
    return { catalogId: 'tv_console', name: 'Detected TV Unit', category: 'living', widthFt: 5.0, depthFt: 1.5 };
  }
  if (/safe|locker|vault/.test(s)) {
    return { catalogId: 'cash_safe', name: 'Detected Safe', category: 'storage', widthFt: 2.2, depthFt: 1.8 };
  }
  if (/shower|bathtub|tub/.test(s)) {
    return { catalogId: 'shower_enclosure', name: 'Detected Bath/Shower', category: 'sanitary', widthFt: 3.5, depthFt: 3.5 };
  }
  return null;
}

export function parseDxfFloorPlan(dxfText: string, fileName: string): {
  rooms: RoomEntity[];
  widthFt: number;
  heightFt: number;
  entityCount: number;
  layerNames: string[];
  blockNames: string[];
  unitSystem: CadUnitSystem;
  unitDetectionNote: string;
  doorArcsDetected: number;
  windowSegmentsDetected: number;
  detectedFurnitureCount: number;
  wallThicknessSummary?: WallThicknessSummary;
  extractedFloors: ExtractedDxfFloorCluster[];
  cadLayers: CadLayerConfig[];
  cadVectorPrimitives: CadVectorPrimitive[];
  cadPreviewDataUrl?: string;
  northDetected: boolean;
  detectedNorthAngle: number;
  northMarkerPos?: Point2D;
  northDetectionDetail: string;
  needsAiTrace: boolean;
  summary: string;
} {
  const parser = new DxfParser();
  const dxf = parser.parseSync(dxfText);
  if (!dxf || !dxf.entities || dxf.entities.length === 0) {
    throw new Error('DXF file contains no readable geometric entities.');
  }

  const blocksMap = (dxf.blocks || {}) as unknown as Record<
    string,
    { entities?: Array<Record<string, unknown>>; position?: { x?: number; y?: number } }
  >;

  const texts: { text: string; x: number; y: number }[] = [];
  const closedPolyBoxes: { minX: number; minY: number; maxX: number; maxY: number; layer: string; area: number }[] = [];
  const flatSegs: FlatDxfSeg[] = [];
  const layerSet = new Set<string>();
  const blockNameSet = new Set<string>();
  const detectedFurnitureInserts: Array<{
    x: number;
    y: number;
    rotationDeg: number;
    catalogId: string;
    name: string;
    category: FurnitureBlock['category'];
    widthFt: number;
    depthFt: number;
    blockName: string;
  }> = [];
  const rawArcs: Array<{
    cx: number;
    cy: number;
    r: number;
    startAngle: number;
    endAngle: number;
    layer: string;
  }> = [];
  const rawWindowSegs: Array<{ x1: number; y1: number; x2: number; y2: number; layer: string }> = [];
  const rawDimensionHints: Array<{ spanRaw: number; statedValueFt?: number; unitHint?: CadUnitSystem }> = [];

  let northDetected = false;
  let detectedNorthAngle = 0;
  let rawNorthPos: Point2D | null = null;
  let northDetectionDetail = 'No North block detected in DXF; place North marker interactively on the CAD plan.';

  let allMinX = Infinity;
  let allMinY = Infinity;
  let allMaxX = -Infinity;
  let allMaxY = -Infinity;

  const trackPt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    allMinX = Math.min(allMinX, x);
    allMinY = Math.min(allMinY, y);
    allMaxX = Math.max(allMaxX, x);
    allMaxY = Math.max(allMaxY, y);
  };

  const transformPt = (
    px: number,
    py: number,
    ox: number,
    oy: number,
    sx: number,
    sy: number,
    rotRad: number
  ): Point2D => {
    const rx = px * sx;
    const ry = py * sy;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    return {
      x: ox + rx * cos - ry * sin,
      y: oy + rx * sin + ry * cos,
    };
  };

  const parseDimensionStatedFt = (rawTxt: string): { ft: number; unit: CadUnitSystem } | null => {
    const s = rawTxt.trim();
    if (!s || s === '<>') return null;
    const imp = s.match(/(\d{1,3})\s*['’]\s*(?:-?\s*(\d{1,2}(?:\.\d+)?)\s*["”]?)?/);
    if (imp) {
      const ft = parseFloat(imp[1]) + (imp[2] ? parseFloat(imp[2]) / 12 : 0);
      if (ft >= 1 && ft <= 300) return { ft, unit: 'ft' };
    }
    const mm = s.match(/(\d{3,5})\s*(?:mm)?$/i);
    if (mm) {
      const val = parseFloat(mm[1]);
      if (val >= 500 && val <= 60000) return { ft: val / 304.8, unit: 'mm' };
    }
    const meters = s.match(/^(\d{1,2}\.\d{1,3})\s*m?$/i);
    if (meters) {
      const val = parseFloat(meters[1]);
      if (val >= 0.8 && val <= 80) return { ft: val * 3.28084, unit: 'm' };
    }
    return null;
  };

  const pushTextAnnotation = (rawText: string, p: Point2D, layer: string, height?: number, rotation?: number) => {
    const clean = rawText
      .replace(/\\[A-Za-z][^;]*;/g, '')
      .replace(/\\P/g, ' ')
      .replace(/\{|\}/g, '')
      .trim();
    if (!clean) return;
    trackPt(p.x, p.y);
    flatSegs.push({
      kind: 'text',
      layer,
      color: '#1B4332',
      cx: p.x,
      cy: p.y,
      text: clean.slice(0, 48),
      height,
    });
    const northMatch = clean.match(/^(?:true\s*)?n(?:orth)?(?:\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*°?)?$/i);
    if (northMatch) {
      if (!northDetected) {
        northDetected = true;
        if (northMatch[1] !== undefined) {
          detectedNorthAngle = normalizeAngle(Math.round(parseFloat(northMatch[1])));
        } else if (typeof rotation === 'number') {
          detectedNorthAngle = normalizeAngle(Math.round(-rotation));
        }
        rawNorthPos = p;
        northDetectionDetail = `Detected DXF "${clean}" North annotation (${detectedNorthAngle}°).`;
      }
    } else {
      texts.push({ text: clean, x: p.x, y: p.y });
    }
  };

  const collectEntities = (
    entities: Array<Record<string, unknown>>,
    ox = 0,
    oy = 0,
    sx = 1,
    sy = 1,
    rotDeg = 0,
    depth = 0
  ) => {
    if (depth > 4 || flatSegs.length > 22000) return;
    const rotRad = (rotDeg * Math.PI) / 180;

    for (const ent of entities) {
      const type = String(ent.type || '');
      const layer = String(ent.layer || '0');
      layerSet.add(layer);
      const color = aciToDraftingStroke(typeof ent.colorIndex === 'number' ? ent.colorIndex : undefined, layer);

      if (type === 'INSERT') {
        const blockName = String(ent.name || '');
        if (blockName && !blockName.startsWith('*')) {
          blockNameSet.add(blockName);
        }
        const pos = ent.position as { x?: number; y?: number } | undefined;
        const bx = typeof pos?.x === 'number' ? pos.x : 0;
        const by = typeof pos?.y === 'number' ? pos.y : 0;
        const worldPos = transformPt(bx, by, ox, oy, sx, sy, rotRad);
        const bRot = typeof ent.rotation === 'number' ? ent.rotation : 0;
        const bSx = typeof ent.xScale === 'number' && ent.xScale !== 0 ? ent.xScale : 1;
        const bSy = typeof ent.yScale === 'number' && ent.yScale !== 0 ? ent.yScale : 1;

        // Extract AutoCAD block ATTRIBs attached directly to this INSERT (commonly used for room tags!)
        const attribs = Array.isArray(ent.attribs)
          ? (ent.attribs as Array<Record<string, unknown>>)
          : [];
        for (const attr of attribs) {
          const aText = String(attr.text || attr.value || '').trim();
          const aPos = (attr.startPoint || attr.position) as { x?: number; y?: number } | undefined;
          if (aText) {
            const ap =
              aPos && typeof aPos.x === 'number' && typeof aPos.y === 'number'
                ? transformPt(aPos.x, aPos.y, ox, oy, sx, sy, rotRad)
                : worldPos;
            pushTextAnnotation(aText, ap, String(attr.layer || layer));
          }
        }

        if (/(north|compass|n_arrow|n-arrow)/i.test(blockName)) {
          northDetected = true;
          detectedNorthAngle = normalizeAngle(Math.round(-(rotDeg + bRot)));
          rawNorthPos = worldPos;
          northDetectionDetail = `Detected CAD North block "${blockName}" rotated to ${detectedNorthAngle}°.`;
        } else {
          const furnHit = inferFurnitureTypeFromBlockName(blockName, layer);
          if (furnHit && detectedFurnitureInserts.length < 320) {
            detectedFurnitureInserts.push({
              x: worldPos.x,
              y: worldPos.y,
              rotationDeg: normalizeAngle(Math.round(-(rotDeg + bRot))),
              ...furnHit,
              blockName,
            });
          }
        }

        const blockDef = blocksMap[blockName];
        if (blockDef?.entities && blockDef.entities.length > 0) {
          const baseOffX = blockDef.position?.x || 0;
          const baseOffY = blockDef.position?.y || 0;
          const nextSx = sx * bSx;
          const nextSy = sy * bSy;
          const nextRotDeg = rotDeg + bRot;
          const nextRotRad = (nextRotDeg * Math.PI) / 180;
          // Properly rotate block base point offset into world space!
          const rotBase = transformPt(baseOffX, baseOffY, 0, 0, nextSx, nextSy, nextRotRad);
          collectEntities(
            blockDef.entities,
            worldPos.x - rotBase.x,
            worldPos.y - rotBase.y,
            nextSx,
            nextSy,
            nextRotDeg,
            depth + 1
          );
        }
      } else if (type === 'LINE') {
        const verts = (ent.vertices || []) as Array<{ x: number; y: number }>;
        if (verts.length >= 2) {
          const p0 = transformPt(verts[0].x, verts[0].y, ox, oy, sx, sy, rotRad);
          const p1 = transformPt(verts[1].x, verts[1].y, ox, oy, sx, sy, rotRad);
          trackPt(p0.x, p0.y);
          trackPt(p1.x, p1.y);
          flatSegs.push({ kind: 'line', layer, color, pts: [p0, p1] });
          if (/win|glaz|glass|vent|fenest/i.test(layer) && rawWindowSegs.length < 2400) {
            rawWindowSegs.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, layer });
          }
        }
      } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
        const verts = (ent.vertices || []) as Array<{ x: number; y: number; bulge?: number }>;
        if (verts.length >= 2) {
          const basePts = verts.map((v) => transformPt(v.x, v.y, ox, oy, sx, sy, rotRad));
          const closed =
            Boolean(ent.shape) ||
            (basePts.length >= 3 &&
              Math.hypot(basePts[0].x - basePts[basePts.length - 1].x, basePts[0].y - basePts[basePts.length - 1].y) < 0.05);
          // Tessellate LWPOLYLINE bulge arcs accurately so curved walls & bulged door swings are preserved
          const pts: Point2D[] = [basePts[0]];
          trackPt(basePts[0].x, basePts[0].y);
          const segCount = closed ? verts.length : verts.length - 1;
          const mirrorSign = sx * sy < 0 ? -1 : 1;
          for (let vi = 0; vi < segCount; vi++) {
            const vA = verts[vi];
            const pA = basePts[vi];
            const pB = basePts[(vi + 1) % basePts.length];
            const bulge = typeof vA.bulge === 'number' ? vA.bulge * mirrorSign : 0;
            if (Math.abs(bulge) > 1e-4) {
              const tess = tessellateBulgeArc(pA, pB, bulge);
              for (const tp of tess.pts) {
                pts.push(tp);
                trackPt(tp.x, tp.y);
              }
              if (tess.arc && rawArcs.length < 1800) {
                rawArcs.push({ ...tess.arc, layer });
              }
            } else {
              pts.push(pB);
              trackPt(pB.x, pB.y);
            }
          }

          flatSegs.push({ kind: 'polyline', layer, color, pts, closed });
          if (/win|glaz|glass|vent|fenest/i.test(layer) && rawWindowSegs.length < 2400) {
            for (let k = 0; k < pts.length - 1; k++) {
              rawWindowSegs.push({ x1: pts[k].x, y1: pts[k].y, x2: pts[k + 1].x, y2: pts[k + 1].y, layer });
            }
          }

          // Allow closed room polygons inside XREFs / top-level blocks (depth <= 2) as well as model space!
          if (depth <= 2 && pts.length >= 3 && closed) {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const p of pts) {
              minX = Math.min(minX, p.x);
              maxX = Math.max(maxX, p.x);
              minY = Math.min(minY, p.y);
              maxY = Math.max(maxY, p.y);
            }
            const area = (maxX - minX) * (maxY - minY);
            if (area > 0.25 && !/brahma|furniture|furn|door|window|hatch|dim|sanit/i.test(layer)) {
              closedPolyBoxes.push({ minX, minY, maxX, maxY, layer, area });
            } else if (/furn|fixt|sanit|kitch/i.test(layer) && area > 0.2 && detectedFurnitureInserts.length < 320) {
              const layerFurn = inferFurnitureTypeFromBlockName(layer, layer);
              if (layerFurn) {
                detectedFurnitureInserts.push({
                  x: (minX + maxX) / 2,
                  y: (minY + maxY) / 2,
                  rotationDeg: normalizeAngle(Math.round(-rotDeg)),
                  ...layerFurn,
                  blockName: layer,
                });
              }
            }
          }
        }
      } else if (type === 'CIRCLE') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const radius = typeof ent.radius === 'number' ? ent.radius * Math.abs(sx) : 0;
        if (center && typeof center.x === 'number' && typeof center.y === 'number' && radius > 0) {
          const c = transformPt(center.x, center.y, ox, oy, sx, sy, rotRad);
          trackPt(c.x - radius, c.y - radius);
          trackPt(c.x + radius, c.y + radius);
          flatSegs.push({ kind: 'circle', layer, color, cx: c.x, cy: c.y, r: radius });
        }
      } else if (type === 'ARC') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const radius = typeof ent.radius === 'number' ? ent.radius * Math.abs(sx) : 0;
        if (center && typeof center.x === 'number' && typeof center.y === 'number' && radius > 0) {
          const c = transformPt(center.x, center.y, ox, oy, sx, sy, rotRad);
          const sa = (typeof ent.startAngle === 'number' ? ent.startAngle : 0) + rotRad;
          const ea = (typeof ent.endAngle === 'number' ? ent.endAngle : Math.PI / 2) + rotRad;
          trackPt(c.x - radius, c.y - radius);
          trackPt(c.x + radius, c.y + radius);
          flatSegs.push({ kind: 'arc', layer, color, cx: c.x, cy: c.y, r: radius, startAngle: sa, endAngle: ea });
          if (rawArcs.length < 1800) {
            rawArcs.push({ cx: c.x, cy: c.y, r: radius, startAngle: sa, endAngle: ea, layer });
          }
        }
      } else if (type === 'ELLIPSE') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const major = ent.majorAxisEndPoint as { x?: number; y?: number } | undefined;
        const ratio = typeof ent.axisRatio === 'number' && ent.axisRatio > 0 ? ent.axisRatio : 1;
        if (center && major && typeof center.x === 'number' && typeof center.y === 'number') {
          const mx = major.x || 0;
          const my = major.y || 0;
          const aLen = Math.hypot(mx, my);
          const bLen = aLen * ratio;
          const phi = Math.atan2(my, mx);
          const sa = typeof ent.startAngle === 'number' ? ent.startAngle : 0;
          const ea = typeof ent.endAngle === 'number' ? ent.endAngle : Math.PI * 2;
          const span = ea > sa ? ea - sa : Math.PI * 2;
          const pts: Point2D[] = [];
          const steps = 16;
          for (let s = 0; s <= steps; s++) {
            const t = sa + (span * s) / steps;
            const lx = center.x + aLen * Math.cos(t) * Math.cos(phi) - bLen * Math.sin(t) * Math.sin(phi);
            const ly = center.y + aLen * Math.cos(t) * Math.sin(phi) + bLen * Math.sin(t) * Math.cos(phi);
            const wp = transformPt(lx, ly, ox, oy, sx, sy, rotRad);
            trackPt(wp.x, wp.y);
            pts.push(wp);
          }
          flatSegs.push({ kind: 'polyline', layer, color, pts, closed: span >= Math.PI * 1.98 });
        }
      } else if (type === 'SPLINE') {
        const ctrl = (ent.controlPoints || ent.fitPoints || []) as Array<{ x: number; y: number }>;
        if (ctrl.length >= 2) {
          const pts = ctrl.map((v) => {
            const p = transformPt(v.x, v.y, ox, oy, sx, sy, rotRad);
            trackPt(p.x, p.y);
            return p;
          });
          flatSegs.push({ kind: 'polyline', layer, color, pts, closed: false });
        }
      } else if (type === 'SOLID' || type === '3DFACE') {
        const ptsRaw = (ent.points || ent.vertices || []) as Array<{ x: number; y: number }>;
        if (ptsRaw.length >= 3) {
          const pts = ptsRaw.map((v) => {
            const p = transformPt(v.x, v.y, ox, oy, sx, sy, rotRad);
            trackPt(p.x, p.y);
            return p;
          });
          flatSegs.push({ kind: 'polyline', layer, color, pts, closed: true });
        }
      } else if (type === 'DIMENSION') {
        // Use AutoCAD DIMENSION geometry & text overrides for architectural scale verification
        const p1 = ent.linearOrAngularPoint1 as { x?: number; y?: number } | undefined;
        const p2 = ent.linearOrAngularPoint2 as { x?: number; y?: number } | undefined;
        const mid = ent.middleOfText as { x?: number; y?: number } | undefined;
        const dimTxt = String(ent.text || '').trim();
        if (p1 && p2 && typeof p1.x === 'number' && typeof p1.y === 'number' && typeof p2.x === 'number' && typeof p2.y === 'number') {
          const wp1 = transformPt(p1.x, p1.y, ox, oy, sx, sy, rotRad);
          const wp2 = transformPt(p2.x, p2.y, ox, oy, sx, sy, rotRad);
          const spanRaw = Math.hypot(wp2.x - wp1.x, wp2.y - wp1.y);
          const parsedDim = parseDimensionStatedFt(dimTxt);
          if (spanRaw > 0.01 && rawDimensionHints.length < 80) {
            rawDimensionHints.push({
              spanRaw,
              statedValueFt: parsedDim?.ft,
              unitHint: parsedDim?.unit,
            });
          }
        }
        if (dimTxt && dimTxt !== '<>' && mid && typeof mid.x === 'number' && typeof mid.y === 'number') {
          const mp = transformPt(mid.x, mid.y, ox, oy, sx, sy, rotRad);
          trackPt(mp.x, mp.y);
          flatSegs.push({ kind: 'text', layer, color: '#5A625E', cx: mp.x, cy: mp.y, text: dimTxt.slice(0, 28) });
        }
      } else if (type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB' || type === 'ATTDEF') {
        const rawText = String(ent.text || ent.value || '');
        const pos = (ent.startPoint || ent.position) as { x?: number; y?: number } | undefined;
        if (rawText && pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
          const p = transformPt(pos.x, pos.y, ox, oy, sx, sy, rotRad);
          pushTextAnnotation(
            rawText,
            p,
            layer,
            typeof ent.textHeight === 'number' ? ent.textHeight * Math.abs(sy) : undefined,
            typeof ent.rotation === 'number' ? ent.rotation : undefined
          );
        }
      }
    }
  };

  collectEntities(dxf.entities as unknown as Array<Record<string, unknown>>);

  if (!Number.isFinite(allMinX) || !Number.isFinite(allMaxX)) {
    throw new Error('Could not compute geometric extents from DXF entities.');
  }

  const fullSpanX = Math.max(0.01, allMaxX - allMinX);
  const fullSpanY = Math.max(0.01, allMaxY - allMinY);

  // ============================================================================
  // MULTI-VIEW CAD SHEET ISOLATION (Filters out Section AA', Section BB', Legends, ODU)
  // ============================================================================
  // Step 1: Merge nearby stacked text lines (e.g., "BEDROOM 1" directly above "4270X3200")
  const mergedTexts: Array<{ text: string; x: number; y: number }> = [];
  const usedIdx = new Set<number>();
  const mergeThreshY = Math.max(fullSpanY * 0.025, 1);
  const mergeThreshX = Math.max(fullSpanX * 0.055, 1);

  for (let i = 0; i < texts.length; i++) {
    if (usedIdx.has(i)) continue;
    const base = texts[i];
    let combined = base.text;
    // Check if there's an adjacent pure-dimension text right below/beside a room label
    if (isLikelyRoomAnnotation(base.text) && !parseRoomLabelAndDimensions(base.text).hasExplicitDims) {
      for (let j = 0; j < texts.length; j++) {
        if (i === j || usedIdx.has(j)) continue;
        const cand = texts[j];
        if (
          /^\d{3,5}\s*[x×*]\s*\d{3,5}|^\d{1,2}\s*['’]/.test(cand.text.trim()) &&
          Math.abs(cand.x - base.x) <= mergeThreshX &&
          Math.abs(cand.y - base.y) <= mergeThreshY
        ) {
          combined = `${base.text} ${cand.text}`;
          usedIdx.add(j);
          break;
        }
      }
    }
    usedIdx.add(i);
    mergedTexts.push({ text: combined, x: base.x, y: base.y });
  }

  // Step 2: Locate Section / Elevation / Legend exclusion markers on multi-view CAD sheets
  const sectionMarkers = mergedTexts.filter((t) =>
    /(section\s*[a-z0-9'"]*|elevation|window\s+as\s+per|myvan|mm\.?\s*thk)/i.test(t.text)
  );
  const isNearSectionOrLegend = (pt: Point2D): boolean => {
    if (sectionMarkers.length === 0) return false;
    return sectionMarkers.some((m) => {
      const dx = Math.abs(pt.x - m.x) / fullSpanX;
      const dy = Math.abs(pt.y - m.y) / fullSpanY;
      // Section BB' vertical strip or Section AA' horizontal strip
      if (/window\s+as\s+per/i.test(m.text)) {
        return dx < 0.14 && dy < 0.07;
      }
      if (/section/i.test(m.text)) {
        return dx < 0.16 && dy < 0.14;
      }
      if (/myvan|mm\.?\s*thk/i.test(m.text)) {
        return dx < 0.16 && dy < 0.08;
      }
      return false;
    });
  };

  // Step 3: Classify genuine floor-plan room annotations
  const allCandidateRoomTexts = mergedTexts
    .filter((t) => isLikelyRoomAnnotation(t.text))
    .map((t) => ({
      ...t,
      parsed: parseRoomLabelAndDimensions(t.text),
      nearSection: isNearSectionOrLegend(t),
    }));

  const dimensionedPlanTexts = allCandidateRoomTexts.filter(
    (t) => t.parsed.hasExplicitDims && !t.nearSection
  );

  // If the CAD sheet has >= 3 dimensioned floor-plan room annotations (classic Indian/architectural multi-view DWG/DXF),
  // isolate the active Floor Plan viewport strictly around the dimensioned floor-plan cluster!
  const multiViewIsolated = dimensionedPlanTexts.length >= 3;

  let planRoomTexts = multiViewIsolated
    ? dimensionedPlanTexts
    : allCandidateRoomTexts.filter((t) => !t.nearSection);

  if (planRoomTexts.length === 0) {
    planRoomTexts = allCandidateRoomTexts;
  }

  // Deduplicate room labels that sit almost on top of each other
  const dedupedPlanTexts: typeof planRoomTexts = [];
  for (const rt of planRoomTexts) {
    const duplicate = dedupedPlanTexts.some(
      (existing) =>
        Math.hypot(existing.x - rt.x, existing.y - rt.y) < Math.max(fullSpanX, fullSpanY) * 0.028
    );
    if (!duplicate) dedupedPlanTexts.push(rt);
  }
  planRoomTexts = dedupedPlanTexts.slice(0, 24);

  // Step 4: Determine real-world CAD-unit-to-feet scale factor & unit metadata
  const headerObj = (dxf.header || {}) as Record<string, unknown>;
  const insUnits = Number(headerObj.$INSUNITS || 0);
  let unitsToFeet: number | null = null;
  let unitSystem: CadUnitSystem = 'ft';
  let unitDetectionNote = 'Scaled proportionally to feet (no $INSUNITS header).';
  if (insUnits === 4) {
    unitsToFeet = 1 / 304.8;
    unitSystem = 'mm';
    unitDetectionNote = 'DXF $INSUNITS=4 (millimeters)';
  } else if (insUnits === 5) {
    unitsToFeet = 1 / 30.48;
    unitSystem = 'cm';
    unitDetectionNote = 'DXF $INSUNITS=5 (centimeters)';
  } else if (insUnits === 6) {
    unitsToFeet = 3.28084;
    unitSystem = 'm';
    unitDetectionNote = 'DXF $INSUNITS=6 (meters)';
  } else if (insUnits === 1) {
    unitsToFeet = 1 / 12;
    unitSystem = 'in';
    unitDetectionNote = 'DXF $INSUNITS=1 (inches)';
  } else if (insUnits === 2) {
    unitsToFeet = 1;
    unitSystem = 'ft';
    unitDetectionNote = 'DXF $INSUNITS=2 (feet)';
  }

  // Cross-verify or infer scale from explicit mm/m/ft room dimensions vs CAD span!
  const hasMmDims = planRoomTexts.some((t) => t.parsed.unitHint === 'mm');
  const hasMeterDims = planRoomTexts.some((t) => t.parsed.unitHint === 'm');
  if (!unitsToFeet) {
    if (hasMmDims && Math.max(fullSpanX, fullSpanY) > 3000) {
      unitsToFeet = 1 / 304.8;
      unitSystem = 'mm';
      unitDetectionNote = 'Auto-inferred millimeters from room dimensions & CAD span.';
    } else if (hasMeterDims && Math.max(fullSpanX, fullSpanY) >= 5 && Math.max(fullSpanX, fullSpanY) <= 120) {
      unitsToFeet = 3.28084;
      unitSystem = 'm';
      unitDetectionNote = 'Auto-inferred meters from metric room annotations.';
    } else if (Math.max(fullSpanX, fullSpanY) > 6000) {
      unitsToFeet = 1 / 304.8;
      unitSystem = 'mm';
      unitDetectionNote = 'Auto-inferred millimeters from large drawing extents (>6,000 units).';
    } else if (Math.max(fullSpanX, fullSpanY) > 300 && Math.max(fullSpanX, fullSpanY) <= 6000) {
      unitsToFeet = 1 / 12;
      unitSystem = 'in';
      unitDetectionNote = 'Auto-inferred inches from drawing extents.';
    }
  } else if (hasMmDims && Math.max(fullSpanX, fullSpanY) > 3000 && unitsToFeet > 0.05) {
    // Some CAD exports leave $INSUNITS = 1 (inches) or 2 (feet) even when drawn in mm!
    unitsToFeet = 1 / 304.8;
    unitSystem = 'mm';
    unitDetectionNote = 'Overrode $INSUNITS to millimeters based on verified mm room labels.';
  }

  // Cross-calibrate scale using explicit DXF DIMENSION entities when available
  const dimRatios = rawDimensionHints
    .filter((d) => typeof d.statedValueFt === 'number' && d.statedValueFt > 0 && d.spanRaw > 0.01)
    .map((d) => ({ ratio: (d.statedValueFt as number) / d.spanRaw, unit: d.unitHint }));
  if (dimRatios.length >= 1 && !unitsToFeet) {
    dimRatios.sort((a, b) => a.ratio - b.ratio);
    const med = dimRatios[Math.floor(dimRatios.length / 2)];
    const dimMaxFt = Math.max(fullSpanX, fullSpanY) * med.ratio;
    if (dimMaxFt >= 14 && dimMaxFt <= 260) {
      unitsToFeet = med.ratio;
      unitSystem = med.unit || unitSystem;
      unitDetectionNote = `Calibrated directly from ${dimRatios.length} DXF DIMENSION entit${dimRatios.length === 1 ? 'y' : 'ies'} (${unitSystem.toUpperCase()}).`;
    }
  }

  // Step 5: Compute the isolated Active Floor Plan Bounding Box (crops out Section AA', Section BB', Legend margins!)
  let viewMinX = allMinX;
  let viewMinY = allMinY;
  let viewMaxX = allMaxX;
  let viewMaxY = allMaxY;

  if (multiViewIsolated && planRoomTexts.length >= 3) {
    let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
    for (const rt of planRoomTexts) {
      const halfWUnits =
        rt.parsed.widthFt && unitsToFeet ? (rt.parsed.widthFt / unitsToFeet) * 0.55 : fullSpanX * 0.08;
      const halfHUnits =
        rt.parsed.heightFt && unitsToFeet ? (rt.parsed.heightFt / unitsToFeet) * 0.55 : fullSpanY * 0.08;
      pMinX = Math.min(pMinX, rt.x - halfWUnits);
      pMaxX = Math.max(pMaxX, rt.x + halfWUnits);
      pMinY = Math.min(pMinY, rt.y - halfHUnits);
      pMaxY = Math.max(pMaxY, rt.y + halfHUnits);
    }
    const padX = Math.max((pMaxX - pMinX) * 0.12, fullSpanX * 0.03);
    const padY = Math.max((pMaxY - pMinY) * 0.12, fullSpanY * 0.03);
    viewMinX = Math.max(allMinX, pMinX - padX);
    viewMaxX = Math.min(allMaxX, pMaxX + padX);
    viewMinY = Math.max(allMinY, pMinY - padY);
    viewMaxY = Math.min(allMaxY, pMaxY + padY);
  }

  const spanX = Math.max(0.01, viewMaxX - viewMinX);
  const spanY = Math.max(0.01, viewMaxY - viewMinY);

  // Filter segments to the active floor plan viewport when multi-view isolation is active
  const segInViewport = (s: FlatDxfSeg): boolean => {
    if (!multiViewIsolated) return true;
    const tolX = spanX * 0.06;
    const tolY = spanY * 0.06;
    const inPt = (px: number, py: number) =>
      px >= viewMinX - tolX && px <= viewMaxX + tolX && py >= viewMinY - tolY && py <= viewMaxY + tolY;
    if (s.pts && s.pts.length > 0) {
      // Skip giant sheet frame lines that span far beyond the isolated floor plan
      let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
      for (const p of s.pts) {
        sMinX = Math.min(sMinX, p.x);
        sMaxX = Math.max(sMaxX, p.x);
        sMinY = Math.min(sMinY, p.y);
        sMaxY = Math.max(sMaxY, p.y);
      }
      if (sMaxX - sMinX > spanX * 1.45 || sMaxY - sMinY > spanY * 1.45) return false;
      return s.pts.some((p) => inPt(p.x, p.y));
    }
    if (s.cx !== undefined && s.cy !== undefined) {
      if (s.kind === 'text' && s.text && isNonRoomSheetAnnotation(s.text) && /myvan|section|window as per/i.test(s.text)) {
        return false;
      }
      return inPt(s.cx, s.cy);
    }
    return false;
  };

  const activeSegs = flatSegs.filter(segInViewport);
  const segsToRender = activeSegs.length >= 25 ? activeSegs : flatSegs;

  // Render COMPLETE authentic CAD DXF floor-plan geometry into a crisp SVG vector data URL
  const svgW = 1200;
  const svgH = Math.max(420, Math.min(1200, Math.round((spanY / spanX) * 1200)));
  const margin = 16;
  const fitScale = Math.min((svgW - margin * 2) / spanX, (svgH - margin * 2) / spanY);
  const offX = (svgW - spanX * fitScale) / 2;
  const offY = (svgH - spanY * fitScale) / 2;
  const mapX = (x: number) => (offX + (x - viewMinX) * fitScale).toFixed(1);
  const mapY = (y: number) => (offY + (viewMaxY - y) * fitScale).toFixed(1);

  const svgParts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`,
    `<rect width="100%" height="100%" fill="#FFFFFF" />`,
  ];

  const maxRender = Math.min(segsToRender.length, 14000);
  for (let i = 0; i < maxRender; i++) {
    const s = segsToRender[i];
    if (s.kind === 'line' && s.pts && s.pts.length === 2) {
      svgParts.push(
        `<line x1="${mapX(s.pts[0].x)}" y1="${mapY(s.pts[0].y)}" x2="${mapX(s.pts[1].x)}" y2="${mapY(s.pts[1].y)}" stroke="${s.color}" stroke-width="1.2" stroke-linecap="round" />`
      );
    } else if (s.kind === 'polyline' && s.pts && s.pts.length >= 2) {
      const ptsStr = s.pts.map((p) => `${mapX(p.x)},${mapY(p.y)}`).join(' ');
      svgParts.push(
        s.closed
          ? `<polygon points="${ptsStr}" fill="none" stroke="${s.color}" stroke-width="1.35" stroke-linejoin="round" />`
          : `<polyline points="${ptsStr}" fill="none" stroke="${s.color}" stroke-width="1.2" stroke-linejoin="round" />`
      );
    } else if (s.kind === 'circle' && s.cx !== undefined && s.cy !== undefined && s.r !== undefined) {
      const rPx = Math.max(0.8, s.r * fitScale);
      svgParts.push(
        `<circle cx="${mapX(s.cx)}" cy="${mapY(s.cy)}" r="${rPx.toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="1.1" />`
      );
    } else if (
      s.kind === 'arc' &&
      s.cx !== undefined &&
      s.cy !== undefined &&
      s.r !== undefined &&
      s.startAngle !== undefined &&
      s.endAngle !== undefined
    ) {
      const rPx = Math.max(0.8, s.r * fitScale);
      const sxPt = s.cx + s.r * Math.cos(s.startAngle);
      const syPt = s.cy + s.r * Math.sin(s.startAngle);
      const exPt = s.cx + s.r * Math.cos(s.endAngle);
      const eyPt = s.cy + s.r * Math.sin(s.endAngle);
      let sweep = s.endAngle - s.startAngle;
      while (sweep < 0) sweep += Math.PI * 2;
      while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
      const largeArc = sweep > Math.PI ? 1 : 0;
      svgParts.push(
        `<path d="M ${mapX(sxPt)} ${mapY(syPt)} A ${rPx.toFixed(1)} ${rPx.toFixed(1)} 0 ${largeArc} 0 ${mapX(exPt)} ${mapY(eyPt)}" fill="none" stroke="${s.color}" stroke-width="1.05" />`
      );
    } else if (s.kind === 'text' && s.cx !== undefined && s.cy !== undefined && s.text) {
      const fSize = Math.max(8, Math.min(16, (s.height || spanY * 0.014) * fitScale));
      svgParts.push(
        `<text x="${mapX(s.cx)}" y="${mapY(s.cy)}" font-family="sans-serif" font-size="${fSize.toFixed(1)}" fill="${s.color}">${escapeXml(s.text)}</text>`
      );
    }
  }
  svgParts.push('</svg>');

  const svgMarkup = svgParts.join('');
  let cadPreviewDataUrl: string | undefined;
  try {
    const bytes = new TextEncoder().encode(svgMarkup);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    cadPreviewDataUrl = `data:image/svg+xml;base64,${btoa(bin)}`;
  } catch {
    cadPreviewDataUrl = undefined;
  }

  // Final feet scale: prefer verified real-world unitsToFeet when reasonable (16–220 ft), else proportional fallback
  let scale = 54 / Math.max(spanX, spanY);
  if (unitsToFeet) {
    const realMaxFt = Math.max(spanX, spanY) * unitsToFeet;
    if (realMaxFt >= 14 && realMaxFt <= 240) {
      scale = unitsToFeet;
    }
  }
  const widthFt = Math.max(16, Math.round(spanX * scale));
  const heightFt = Math.max(16, Math.round(spanY * scale));

  // Collect orthogonal wall line coordinates inside the active floor plan for snapping room edges
  const hWallsFt: number[] = [];
  const vWallsFt: number[] = [];
  for (const s of segsToRender) {
    if (s.kind === 'line' && s.pts && s.pts.length === 2) {
      const x1 = (s.pts[0].x - viewMinX) * scale;
      const y1 = (viewMaxY - s.pts[0].y) * scale;
      const x2 = (s.pts[1].x - viewMinX) * scale;
      const y2 = (viewMaxY - s.pts[1].y) * scale;
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len >= 3.0) {
        if (Math.abs(y2 - y1) < 0.25) hWallsFt.push((y1 + y2) / 2);
        else if (Math.abs(x2 - x1) < 0.25) vWallsFt.push((x1 + x2) / 2);
      }
    }
  }

  const snapEdgeToWall = (val: number, walls: number[], maxDelta = 2.2): number => {
    let best = val;
    let bestDist = maxDelta;
    for (const w of walls) {
      const d = Math.abs(w - val);
      if (d < bestDist) {
        bestDist = d;
        best = w;
      }
    }
    return best;
  };

  // ============================================================================
  // ACCURATE ROOM EXTRACTION (Never matches outer sheet frames or "ODU" boxes!)
  // ============================================================================
  const activeEnvArea = spanX * spanY;
  // Tight room-sized closed polylines inside the active floor plan (strictly <= 38% of plan area, and containing <= 2 room labels)
  const tightRoomPolys = closedPolyBoxes.filter((b) => {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    if (cx < viewMinX || cx > viewMaxX || cy < viewMinY || cy > viewMaxY) return false;
    const ratio = b.area / Math.max(0.01, activeEnvArea);
    if (ratio < 0.012 || ratio > 0.38) return false;
    const insideRoomLabels = planRoomTexts.filter(
      (t) => t.x >= b.minX && t.x <= b.maxX && t.y >= b.minY && t.y <= b.maxY
    );
    return insideRoomLabels.length <= 2;
  });

  let rooms: RoomEntity[] = [];
  let needsAiTrace = false;

  if (planRoomTexts.length >= 2) {
    // Primary path for real architectural CAD plans: build one exact room per genuine floor-plan room label!
    const usedPolys = new Set<number>();

    rooms = planRoomTexts.map((rt, i) => {
      // 1. Check if a tight closed polyline encloses this room label cleanly
      let matchedPolyIdx = -1;
      let smallestArea = Infinity;
      for (let pIdx = 0; pIdx < tightRoomPolys.length; pIdx++) {
        if (usedPolys.has(pIdx)) continue;
        const b = tightRoomPolys[pIdx];
        if (rt.x >= b.minX && rt.x <= b.maxX && rt.y >= b.minY && rt.y <= b.maxY) {
          if (b.area < smallestArea) {
            smallestArea = b.area;
            matchedPolyIdx = pIdx;
          }
        }
      }

      const rType = inferRoomTypeFromLabel(rt.parsed.cleanName);

      if (matchedPolyIdx >= 0) {
        usedPolys.add(matchedPolyIdx);
        const b = tightRoomPolys[matchedPolyIdx];
        const rx = Number(Math.max(0, (b.minX - viewMinX) * scale).toFixed(1));
        const ry = Number(Math.max(0, (viewMaxY - b.maxY) * scale).toFixed(1));
        const rw = Number(Math.max(3.5, Math.min(widthFt - rx, (b.maxX - b.minX) * scale)).toFixed(1));
        const rh = Number(Math.max(3.5, Math.min(heightFt - ry, (b.maxY - b.minY) * scale)).toFixed(1));
        return {
          id: `dxf_room_${Date.now()}_${i}`,
          name: rt.parsed.cleanName,
          roomType: rType,
          x: rx,
          y: ry,
          width: rw,
          height: rh,
          doorWall: 'N',
          windowWalls: [],
          furniture: [],
          confidencePct: rt.parsed.hasExplicitDims ? 95 : 90,
          detectionEvidence: `Closed LWPOLYLINE (${b.layer}) + label${rt.parsed.hasExplicitDims ? ' + explicit dims' : ''}`,
        };
      }

      // 2. Otherwise use the exact parsed room dimensions (e.g. 4570X3200 -> 15.0x10.5 ft) snapped to nearby DXF walls!
      const cxFt = (rt.x - viewMinX) * scale;
      const cyFt = (viewMaxY - rt.y) * scale;
      const defaultW = rType === 'bathroom' ? 7.5 : rType === 'balcony' || rType === 'main_entrance' ? 6.0 : 12.0;
      const defaultH = rType === 'bathroom' ? 5.0 : rType === 'balcony' ? 10.0 : 10.5;
      let rw = rt.parsed.widthFt ?? defaultW;
      let rh = rt.parsed.heightFt ?? defaultH;

      // Clamp gracefully to active floor envelope
      rw = Math.max(3.5, Math.min(widthFt * 0.58, rw));
      rh = Math.max(3.5, Math.min(heightFt * 0.58, rh));

      let x0 = Math.max(0, Math.min(widthFt - rw, cxFt - rw / 2));
      let y0 = Math.max(0, Math.min(heightFt - rh, cyFt - rh / 2));

      // Gently snap edges to nearby orthogonal DXF wall lines when present
      if (vWallsFt.length >= 4 && hWallsFt.length >= 4) {
        const snappedLeft = snapEdgeToWall(x0, vWallsFt, 1.8);
        const snappedTop = snapEdgeToWall(y0, hWallsFt, 1.8);
        if (snappedLeft + rw <= widthFt + 0.5) x0 = Math.max(0, Math.min(widthFt - rw, snappedLeft));
        if (snappedTop + rh <= heightFt + 0.5) y0 = Math.max(0, Math.min(heightFt - rh, snappedTop));
      }

      return {
        id: `dxf_room_${Date.now()}_${i}`,
        name: rt.parsed.cleanName,
        roomType: rType,
        x: Number(x0.toFixed(1)),
        y: Number(y0.toFixed(1)),
        width: Number(rw.toFixed(1)),
        height: Number(rh.toFixed(1)),
        doorWall: 'N',
        windowWalls: [],
        furniture: [],
        confidencePct: rt.parsed.hasExplicitDims ? 88 : 76,
        detectionEvidence: rt.parsed.hasExplicitDims
          ? `Dimensioned text (${rt.parsed.widthFt?.toFixed(1)}×${rt.parsed.heightFt?.toFixed(1)} ft) + wall snap`
          : 'Room label centroid + orthogonal wall snap',
      };
    });
  } else if (tightRoomPolys.length >= 2) {
    // Fallback when DXF has closed room polylines without room labels
    rooms = tightRoomPolys.slice(0, 24).map((b, i) => {
      const insideText = mergedTexts.find(
        (t) =>
          !isNonRoomSheetAnnotation(t.text) &&
          t.x >= b.minX &&
          t.x <= b.maxX &&
          t.y >= b.minY &&
          t.y <= b.maxY
      );
      const rawLabel = (insideText?.text || b.layer || `DXF Zone ${i + 1}`).slice(0, 48);
      const parsedLbl = parseRoomLabelAndDimensions(rawLabel);
      const yTop = (viewMaxY - b.maxY) * scale;
      return {
        id: `dxf_room_${Date.now()}_${i}`,
        name: parsedLbl.cleanName,
        roomType: inferRoomTypeFromLabel(parsedLbl.cleanName),
        x: Number(Math.max(0, (b.minX - viewMinX) * scale).toFixed(1)),
        y: Number(Math.max(0, yTop).toFixed(1)),
        width: Math.max(4, Number(((b.maxX - b.minX) * scale).toFixed(1))),
        height: Math.max(4, Number(((b.maxY - b.minY) * scale).toFixed(1))),
        doorWall: 'N',
        windowWalls: [],
        furniture: [],
        confidencePct: insideText ? 82 : 68,
        detectionEvidence: insideText ? `Closed polyline + text "${parsedLbl.cleanName}"` : `Unlabeled closed polyline (${b.layer})`,
      };
    });
  } else {
    needsAiTrace = true;
  }

  // ============================================================================
  // ENRICH ROOMS WITH DOOR SWING ARCS, WINDOW GLAZING WALLS & FURNITURE BLOCKS
  // ============================================================================
  const doorSwingArcsFt = rawArcs
    .map((a) => {
      let sweep = a.endAngle - a.startAngle;
      while (sweep < 0) sweep += Math.PI * 2;
      while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
      const sweepDeg = (sweep * 180) / Math.PI;
      const rFt = a.r * scale;
      return {
        cxFt: (a.cx - viewMinX) * scale,
        cyFt: (viewMaxY - a.cy) * scale,
        rFt,
        sweepDeg,
        isDoorLayer: /door|dr|open/i.test(a.layer),
      };
    })
    .filter((a) => a.rFt >= 1.8 && a.rFt <= 5.6 && ((a.sweepDeg >= 55 && a.sweepDeg <= 130) || a.isDoorLayer));

  const windowSegsFt = rawWindowSegs
    .map((w) => ({
      x1: (w.x1 - viewMinX) * scale,
      y1: (viewMaxY - w.y1) * scale,
      x2: (w.x2 - viewMinX) * scale,
      y2: (viewMaxY - w.y2) * scale,
    }))
    .filter((w) => {
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      return len >= 1.2 && len <= 22;
    });

  const enrichRoomGeometry = (
    roomList: RoomEntity[],
    envW: number,
    envH: number,
    refMinX: number,
    refMaxY: number,
    refScale: number
  ): { rooms: RoomEntity[]; doorCount: number; windowCount: number } => {
    let totalDoors = 0;
    let totalWindows = 0;
    const enriched = roomList.map((room) => {
      const rx1 = room.x;
      const ry1 = room.y;
      const rx2 = room.x + room.width;
      const ry2 = room.y + room.height;

      // 1. Detect door swing arcs adjacent to room perimeter
      let bestDoorWall: 'N' | 'E' | 'S' | 'W' = room.doorWall || 'N';
      let bestDoorDist = Infinity;
      let doorHits = 0;
      for (const arc of doorSwingArcsFt) {
        if (arc.cxFt < rx1 - 2.2 || arc.cxFt > rx2 + 2.2 || arc.cyFt < ry1 - 2.2 || arc.cyFt > ry2 + 2.2) {
          continue;
        }
        const dN = Math.abs(arc.cyFt - ry1);
        const dS = Math.abs(arc.cyFt - ry2);
        const dW = Math.abs(arc.cxFt - rx1);
        const dE = Math.abs(arc.cxFt - rx2);
        const minD = Math.min(dN, dS, dW, dE);
        if (minD <= 2.4) {
          doorHits += 1;
          if (minD < bestDoorDist) {
            bestDoorDist = minD;
            if (minD === dN) bestDoorWall = 'N';
            else if (minD === dS) bestDoorWall = 'S';
            else if (minD === dE) bestDoorWall = 'E';
            else bestDoorWall = 'W';
          }
        }
      }
      totalDoors += doorHits;

      // 2. Detect window glazing segments along room walls
      const winWalls = new Set<'N' | 'E' | 'S' | 'W'>();
      let winHits = 0;
      for (const w of windowSegsFt) {
        const mx = (w.x1 + w.x2) / 2;
        const my = (w.y1 + w.y2) / 2;
        if (mx < rx1 - 1.5 || mx > rx2 + 1.5 || my < ry1 - 1.5 || my > ry2 + 1.5) continue;
        const horiz = Math.abs(w.y2 - w.y1) < Math.abs(w.x2 - w.x1);
        if (horiz) {
          if (Math.abs(my - ry1) <= 1.6) { winWalls.add('N'); winHits++; }
          else if (Math.abs(my - ry2) <= 1.6) { winWalls.add('S'); winHits++; }
        } else {
          if (Math.abs(mx - rx1) <= 1.6) { winWalls.add('W'); winHits++; }
          else if (Math.abs(mx - rx2) <= 1.6) { winWalls.add('E'); winHits++; }
        }
      }
      totalWindows += winHits;

      // Fallback exterior wall inference for windowWalls if CAD file had no explicit window layer
      if (winWalls.size === 0) {
        if (ry1 <= envH * 0.14) winWalls.add('N');
        if (ry2 >= envH * 0.86) winWalls.add('S');
        if (rx1 <= envW * 0.14) winWalls.add('W');
        if (rx2 >= envW * 0.86) winWalls.add('E');
      }

      // 3. Inject detected CAD furniture INSERT blocks falling inside this room
      const roomFurn: FurnitureBlock[] = [...(room.furniture || [])];
      for (let fIdx = 0; fIdx < detectedFurnitureInserts.length; fIdx++) {
        const fi = detectedFurnitureInserts[fIdx];
        const fx = (fi.x - refMinX) * refScale;
        const fy = (refMaxY - fi.y) * refScale;
        if (fx >= rx1 - 0.5 && fx <= rx2 + 0.5 && fy >= ry1 - 0.5 && fy <= ry2 + 0.5) {
          const fw = Math.min(room.width * 0.72, fi.widthFt);
          const fd = Math.min(room.height * 0.72, fi.depthFt);
          const localX = Number(Math.max(0.4, Math.min(room.width - fw - 0.4, fx - rx1 - fw / 2)).toFixed(1));
          const localY = Number(Math.max(0.4, Math.min(room.height - fd - 0.4, fy - ry1 - fd / 2)).toFixed(1));
          if (roomFurn.length < 16) {
            const snappedW = Number(fw.toFixed(1));
            const snappedD = Number(fd.toFixed(1));
            roomFurn.push({
              id: `cad_blk_${room.id}_${fIdx}`,
              catalogId: fi.catalogId,
              name: fi.name,
              category: fi.category,
              x: localX,
              y: localY,
              width: snappedW,
              depth: snappedD,
              rotationDeg: fi.rotationDeg,
              clearanceOk: true,
              source: 'detected_existing',
              vastuNote: `Extracted from DXF block "${fi.blockName}"`,
              originalSnapshot: {
                x: localX,
                y: localY,
                width: snappedW,
                depth: snappedD,
                rotationDeg: fi.rotationDeg,
              },
            });
          }
        }
      }

      const evidenceExtras: string[] = [];
      if (doorHits > 0) evidenceExtras.push(`${doorHits} door arc${doorHits > 1 ? 's' : ''}`);
      if (winHits > 0) evidenceExtras.push(`${winHits} window seg${winHits > 1 ? 's' : ''}`);
      if (roomFurn.length > 0) evidenceExtras.push(`${roomFurn.length} block${roomFurn.length > 1 ? 's' : ''}`);

      return {
        ...room,
        doorWall: bestDoorWall,
        windowWalls: Array.from(winWalls),
        furniture: roomFurn,
        detectedDoorCount: doorHits,
        detectedWindowCount: winHits,
        confidencePct: Math.min(99, (room.confidencePct || 80) + (doorHits > 0 ? 3 : 0) + (roomFurn.length > 0 ? 2 : 0)),
        detectionEvidence: [room.detectionEvidence, ...evidenceExtras].filter(Boolean).join(' · '),
      };
    });
    return { rooms: enriched, doorCount: totalDoors, windowCount: totalWindows };
  };

  const enrichedPrimary = enrichRoomGeometry(rooms, widthFt, heightFt, viewMinX, viewMaxY, scale);
  rooms = enrichedPrimary.rooms;
  const doorArcsDetected = Math.max(doorSwingArcsFt.length, enrichedPrimary.doorCount);
  const windowSegmentsDetected = Math.max(windowSegsFt.length, enrichedPrimary.windowCount);
  const detectedFurnitureCount = rooms.reduce((sum, r) => sum + (r.furniture?.length || 0), 0);

  // Measure exterior & interior architectural wall thicknesses from active DXF wall linework
  const dxfWallSegsFt: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (const s of segsToRender) {
    if (/furn|dim|hatch|text|anno|door/i.test(s.layer)) continue;
    if (s.kind === 'line' && s.pts && s.pts.length === 2) {
      dxfWallSegsFt.push({
        x1: (s.pts[0].x - viewMinX) * scale,
        y1: (viewMaxY - s.pts[0].y) * scale,
        x2: (s.pts[1].x - viewMinX) * scale,
        y2: (viewMaxY - s.pts[1].y) * scale,
      });
    } else if (s.kind === 'polyline' && s.pts && s.pts.length >= 2) {
      for (let k = 0; k < s.pts.length - 1; k++) {
        dxfWallSegsFt.push({
          x1: (s.pts[k].x - viewMinX) * scale,
          y1: (viewMaxY - s.pts[k].y) * scale,
          x2: (s.pts[k + 1].x - viewMinX) * scale,
          y2: (viewMaxY - s.pts[k + 1].y) * scale,
        });
      }
    }
  }
  const wallThicknessSummary = detectWallThicknessFromSegments(dxfWallSegsFt);

  // ============================================================================
  // MULTI-FLOOR CLUSTER DETECTION (Splits multi-plan DXF sheets into floor tabs!)
  // ============================================================================
  const floorTitleMarkers = mergedTexts
    .filter((t) =>
      /(ground|first|second|third|fourth|basement|stilt|terrace|mezzanine|typical|level\s*\d)\s*(floor|plan|lvl)?/i.test(t.text) &&
      !/section|elevation|schedule|detail/i.test(t.text) &&
      t.text.length <= 42
    )
    .slice(0, 6);

  const extractedFloors: ExtractedDxfFloorCluster[] = [];
  if (floorTitleMarkers.length >= 2 && allCandidateRoomTexts.length >= 4) {
    // Assign each non-section room annotation to its nearest floor title marker
    const clusterBuckets = new Map<number, typeof allCandidateRoomTexts>();
    for (const rt of allCandidateRoomTexts) {
      if (rt.nearSection) continue;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let mIdx = 0; mIdx < floorTitleMarkers.length; mIdx++) {
        const m = floorTitleMarkers[mIdx];
        const d = Math.hypot(rt.x - m.x, rt.y - m.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = mIdx;
        }
      }
      const arr = clusterBuckets.get(bestIdx) || [];
      arr.push(rt);
      clusterBuckets.set(bestIdx, arr);
    }

    const floorOrderRank = (lbl: string): number => {
      const s = lbl.toLowerCase();
      if (/basement|cellar/.test(s)) return -1;
      if (/stilt|ground|level\s*0|gf\b/.test(s)) return 0;
      if (/first|level\s*1|1st|ff\b/.test(s)) return 1;
      if (/second|level\s*2|2nd|sf\b/.test(s)) return 2;
      if (/third|level\s*3|3rd/.test(s)) return 3;
      if (/terrace|roof/.test(s)) return 4;
      return 5;
    };

    const validClusters = Array.from(clusterBuckets.entries())
      .filter(([, list]) => list.length >= 2)
      .map(([mIdx, list]) => ({ title: floorTitleMarkers[mIdx].text.trim(), list }))
      .sort((a, b) => floorOrderRank(a.title) - floorOrderRank(b.title));

    if (validClusters.length >= 2) {
      validClusters.forEach((cl, fIdx) => {
        let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
        for (const rt of cl.list) {
          cMinX = Math.min(cMinX, rt.x);
          cMaxX = Math.max(cMaxX, rt.x);
          cMinY = Math.min(cMinY, rt.y);
          cMaxY = Math.max(cMaxY, rt.y);
        }
        const padX = Math.max((cMaxX - cMinX) * 0.22, 6 / Math.max(0.0001, scale));
        const padY = Math.max((cMaxY - cMinY) * 0.22, 6 / Math.max(0.0001, scale));
        cMinX -= padX; cMaxX += padX; cMinY -= padY; cMaxY += padY;
        const fW = Math.max(18, Math.round((cMaxX - cMinX) * scale));
        const fH = Math.max(18, Math.round((cMaxY - cMinY) * scale));
        const clusterRooms: RoomEntity[] = cl.list.slice(0, 20).map((rt, rIdx) => {
          const rType = inferRoomTypeFromLabel(rt.parsed.cleanName);
          const rw = Math.max(4, Math.min(fW * 0.55, rt.parsed.widthFt ?? (rType === 'bathroom' ? 7 : 12)));
          const rh = Math.max(4, Math.min(fH * 0.55, rt.parsed.heightFt ?? (rType === 'bathroom' ? 5.5 : 10.5)));
          const rx = Number(Math.max(0, Math.min(fW - rw, (rt.x - cMinX) * scale - rw / 2)).toFixed(1));
          const ry = Number(Math.max(0, Math.min(fH - rh, (cMaxY - rt.y) * scale - rh / 2)).toFixed(1));
          return {
            id: `dxf_fl${fIdx}_r_${Date.now()}_${rIdx}`,
            name: rt.parsed.cleanName,
            roomType: rType,
            x: rx,
            y: ry,
            width: Number(rw.toFixed(1)),
            height: Number(rh.toFixed(1)),
            doorWall: 'N',
            windowWalls: [],
            furniture: [],
            confidencePct: rt.parsed.hasExplicitDims ? 86 : 74,
            detectionEvidence: `Multi-floor sheet cluster "${cl.title}"`,
          };
        });
        const enrichedCluster = enrichRoomGeometry(clusterRooms, fW, fH, cMinX, cMaxY, scale);
        extractedFloors.push({
          label: cl.title,
          floorIndex: fIdx,
          widthFt: fW,
          heightFt: fH,
          rooms: enrichedCluster.rooms,
        });
      });
    }
  }

  const resolvedNorthPt = rawNorthPos as Point2D | null;
  const northMarkerPos: Point2D | undefined = resolvedNorthPt
    ? {
        x: Number(
          Math.max(1, Math.min(widthFt - 1, (resolvedNorthPt.x - viewMinX) * scale)).toFixed(1)
        ),
        y: Number(
          Math.max(1, Math.min(heightFt - 1, (viewMaxY - resolvedNorthPt.y) * scale)).toFixed(1)
        ),
      }
    : undefined;

  // Build per-layer stats (entity counts, centroids -> dominant compass zone, colors) and normalized primitives
  const layerStats = new Map<
    string,
    { count: number; sumX: number; sumY: number; ptCount: number; color: string }
  >();
  const cadVectorPrimitives: CadVectorPrimitive[] = [];
  const maxInteractivePrims = Math.min(segsToRender.length, 3200);
  const stride = segsToRender.length > maxInteractivePrims ? Math.ceil(segsToRender.length / maxInteractivePrims) : 1;

  const toFtX = (x: number) => Number(((x - viewMinX) * scale).toFixed(2));
  const toFtY = (y: number) => Number(((viewMaxY - y) * scale).toFixed(2));

  for (let i = 0; i < segsToRender.length; i++) {
    const seg = segsToRender[i];
    const stat = layerStats.get(seg.layer) || {
      count: 0,
      sumX: 0,
      sumY: 0,
      ptCount: 0,
      color: seg.color,
    };
    stat.count += 1;

    if (seg.pts && seg.pts.length > 0) {
      for (const p of seg.pts) {
        stat.sumX += toFtX(p.x);
        stat.sumY += toFtY(p.y);
        stat.ptCount += 1;
      }
    } else if (seg.cx !== undefined && seg.cy !== undefined) {
      stat.sumX += toFtX(seg.cx);
      stat.sumY += toFtY(seg.cy);
      stat.ptCount += 1;
    }
    layerStats.set(seg.layer, stat);

    if (i % stride === 0 && cadVectorPrimitives.length < maxInteractivePrims) {
      if ((seg.kind === 'line' || seg.kind === 'polyline') && seg.pts && seg.pts.length >= 2) {
        cadVectorPrimitives.push({
          kind: seg.kind,
          layer: seg.layer,
          color: seg.color,
          closed: seg.closed,
          pts: seg.pts.map((p) => ({ x: toFtX(p.x), y: toFtY(p.y) })),
        });
      } else if (seg.kind === 'circle' && seg.cx !== undefined && seg.cy !== undefined && seg.r !== undefined) {
        cadVectorPrimitives.push({
          kind: 'circle',
          layer: seg.layer,
          color: seg.color,
          cx: toFtX(seg.cx),
          cy: toFtY(seg.cy),
          r: Number(Math.max(0.15, seg.r * scale).toFixed(2)),
        });
      } else if (
        seg.kind === 'arc' &&
        seg.cx !== undefined &&
        seg.cy !== undefined &&
        seg.r !== undefined &&
        seg.startAngle !== undefined &&
        seg.endAngle !== undefined
      ) {
        cadVectorPrimitives.push({
          kind: 'arc',
          layer: seg.layer,
          color: seg.color,
          cx: toFtX(seg.cx),
          cy: toFtY(seg.cy),
          r: Number(Math.max(0.15, seg.r * scale).toFixed(2)),
          startAngle: seg.startAngle,
          endAngle: seg.endAngle,
        });
      } else if (seg.kind === 'text' && seg.cx !== undefined && seg.cy !== undefined && seg.text) {
        cadVectorPrimitives.push({
          kind: 'text',
          layer: seg.layer,
          color: seg.color,
          cx: toFtX(seg.cx),
          cy: toFtY(seg.cy),
          text: seg.text,
        });
      }
    }
  }

  const centerPt = { x: widthFt / 2, y: heightFt / 2 };
  const cadLayers: CadLayerConfig[] = Array.from(layerStats.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 32)
    .map(([name, st]) => {
      const meta = classifyCadLayer(name);
      let dominantZone: Direction8 = 'CENTER';
      if (st.ptCount > 0) {
        const avgX = st.sumX / st.ptCount;
        const avgY = st.sumY / st.ptCount;
        const distNorm = Math.hypot(
          (avgX - centerPt.x) / Math.max(1, widthFt / 2),
          (avgY - centerPt.y) / Math.max(1, heightFt / 2)
        );
        if (distNorm >= 0.22) {
          const az = computeTrueAzimuth({ x: avgX, y: avgY }, centerPt, detectedNorthAngle);
          dominantZone = azimuthToDirection8(az);
        }
      }
      return {
        name,
        category: meta.category,
        color: st.color || meta.color,
        entityCount: st.count,
        visible: true,
        vastuWeight: meta.defaultWeight,
        dominantZone,
        vastuImpactNote: meta.impactNote,
      };
    });

  return {
    rooms,
    widthFt,
    heightFt,
    entityCount: dxf.entities.length,
    layerNames: Array.from(layerSet).slice(0, 32),
    blockNames: Array.from(blockNameSet).slice(0, 40),
    unitSystem,
    unitDetectionNote,
    doorArcsDetected,
    windowSegmentsDetected,
    detectedFurnitureCount,
    wallThicknessSummary,
    extractedFloors,
    cadLayers,
    cadVectorPrimitives,
    cadPreviewDataUrl,
    northDetected,
    detectedNorthAngle,
    northMarkerPos,
    northDetectionDetail,
    needsAiTrace,
    summary: `${
      multiViewIsolated
        ? `Auto-isolated floor plan from multi-view sheet · `
        : ''
    }${unitSystem.toUpperCase()} units · ${segsToRender.length}/${dxf.entities.length} entities · ${layerSet.size} layers · ${blockNameSet.size} blocks · ${doorArcsDetected} doors · ${detectedFurnitureCount} fixtures${
      wallThicknessSummary ? ` · ${wallThicknessSummary.summary}` : ''
    } · ${widthFt}×${heightFt} ft${
      extractedFloors.length >= 2 ? ` · ${extractedFloors.length} floors detected` : ''
    }${
      rooms.length > 0
        ? ` · ${rooms.length} rooms mapped.`
        : ' · Run AI Floorplan Intelligence to map rooms over CAD linework.'
    }`,
  };
}

/**
 * Sample architectural SVG floor plan containing a calibrated 35° rotated North compass marker
 * so users can immediately test SVG upload + automatic North marker detection & aiming.
 */
export const SAMPLE_ARCHITECTURAL_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="840" height="640" viewBox="0 0 840 640">
  <rect x="0" y="0" width="840" height="640" fill="#FAF9F6" />
  <g id="north-arrow" data-north-angle="35" transform="translate(765, 68) rotate(35)">
    <circle cx="0" cy="0" r="26" fill="#FFFFFF" stroke="#1B4332" stroke-width="2" />
    <polygon points="0,-20 7,6 0,1 -7,6" fill="#B42318" />
    <polygon points="0,20 5,6 0,9 -5,6" fill="#C7C2B6" />
    <text x="0" y="-29" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="#1B4332">N</text>
  </g>
  <rect id="foyer" x="420" y="60" width="180" height="120" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="510" y="125" text-anchor="middle" font-family="sans-serif" font-size="14">Main Entrance Foyer</text>
  <rect id="pooja_room" x="600" y="60" width="140" height="140" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="670" y="135" text-anchor="middle" font-family="sans-serif" font-size="14">Pooja Room</text>
  <rect id="guest_bedroom" x="80" y="60" width="200" height="220" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="180" y="170" text-anchor="middle" font-family="sans-serif" font-size="14">Guest Bedroom</text>
  <rect id="living_room" x="280" y="180" width="280" height="180" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="420" y="275" text-anchor="middle" font-family="sans-serif" font-size="14">Living Hall</text>
  <rect id="dining_room" x="560" y="200" width="180" height="180" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="650" y="295" text-anchor="middle" font-family="sans-serif" font-size="14">Dining Room</text>
  <rect id="attached_bathroom" x="80" y="280" width="200" height="100" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="180" y="335" text-anchor="middle" font-family="sans-serif" font-size="14">Bathroom</text>
  <rect id="master_bedroom" x="80" y="380" width="260" height="200" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="210" y="485" text-anchor="middle" font-family="sans-serif" font-size="14">Master Bedroom</text>
  <rect id="study_office" x="340" y="360" width="180" height="220" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="430" y="475" text-anchor="middle" font-family="sans-serif" font-size="14">Study Office</text>
  <rect id="kitchen" x="520" y="380" width="220" height="200" fill="#FFFFFF" stroke="#1C1F1D" stroke-width="3" />
  <text x="630" y="485" text-anchor="middle" font-family="sans-serif" font-size="14">Kitchen</text>
</svg>`;

/**
 * Generates a clean, dimensioned architectural SVG export of a floor plan with Vastu overlays and furniture.
 */
export function exportFloorPlanToSvg(
  floor: FloorPlan,
  northAngleDeg: number,
  projectName: string,
  includeFurniture = true
): string {
  const bounds = getFloorBounds(floor);
  const brahma = getBrahmasthanBox(bounds);
  const pxPerFt = 18;
  const pad = 74;
  const svgW = Math.round(bounds.width * pxPerFt + pad * 2);
  const svgH = Math.round(bounds.height * pxPerFt + pad * 2 + 44);

  const tx = (x: number) => Math.round((x - bounds.minX) * pxPerFt + pad);
  const ty = (y: number) => Math.round((y - bounds.minY) * pxPerFt + pad + 22);

  // Respect active CAD layer visibility toggles if present on the floor
  const layerVis = new Map<string, boolean>();
  for (const l of floor.cadLayers || []) {
    layerVis.set(l.name, l.visible);
  }
  const showFurnitureLayer =
    includeFurniture &&
    (!floor.cadLayers ||
      floor.cadLayers.filter((l) => l.category === 'furniture').every((l) => l.visible !== false));

  // Optional underlying CAD primitives for visible layers
  const cadUnderlayMarkup = (floor.cadVectorPrimitives || [])
    .filter((p) => p.layer !== 'I-FURN-VASTU' && layerVis.get(p.layer) !== false)
    .slice(0, 1800)
    .map((p) => {
      if (p.kind === 'line' && p.pts && p.pts.length >= 2) {
        return `<line x1="${tx(p.pts[0].x)}" y1="${ty(p.pts[0].y)}" x2="${tx(p.pts[1].x)}" y2="${ty(p.pts[1].y)}" stroke="${p.color}" stroke-opacity="0.35" stroke-width="0.9" />`;
      }
      if (p.kind === 'polyline' && p.pts && p.pts.length >= 2) {
        const ptsStr = p.pts.map((pt) => `${tx(pt.x)},${ty(pt.y)}`).join(' ');
        return p.closed
          ? `<polygon points="${ptsStr}" fill="none" stroke="${p.color}" stroke-opacity="0.35" stroke-width="0.9" />`
          : `<polyline points="${ptsStr}" fill="none" stroke="${p.color}" stroke-opacity="0.35" stroke-width="0.9" />`;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');

  const wallStrokePx = floor.wallThicknessSummary?.exteriorIn
    ? Math.max(2.4, Math.min(6, (floor.wallThicknessSummary.exteriorIn / 12) * pxPerFt * 0.45))
    : 3.2;

  const roomMarkup = floor.rooms
    .map((r) => {
      const rx = tx(r.x);
      const ry = ty(r.y);
      const rw = Math.round(r.width * pxPerFt);
      const rh = Math.round(r.height * pxPerFt);
      const zone = getRoomSpatialZone(r, bounds, northAngleDeg);

      // Architectural door swing arc
      const swingPx = Math.min(3 * pxPerFt, Math.min(rw, rh) * 0.34);
      let doorMarkup = '';
      if (r.doorWall === 'N') {
        const dx = rx + Math.round(rw * 0.38);
        doorMarkup = `<g data-layer="A-DOOR"><line x1="${dx}" y1="${ry}" x2="${dx + swingPx}" y2="${ry}" stroke="#FAF9F6" stroke-width="${wallStrokePx + 1.5}" /><line x1="${dx}" y1="${ry}" x2="${dx}" y2="${ry + swingPx}" stroke="#8A5A19" stroke-width="1.4" /><path d="M ${dx + swingPx} ${ry} A ${swingPx} ${swingPx} 0 0 1 ${dx} ${ry + swingPx}" fill="none" stroke="#8A5A19" stroke-width="1" stroke-dasharray="3 2" /></g>`;
      } else if (r.doorWall === 'S') {
        const dx = rx + Math.round(rw * 0.38);
        doorMarkup = `<g data-layer="A-DOOR"><line x1="${dx}" y1="${ry + rh}" x2="${dx + swingPx}" y2="${ry + rh}" stroke="#FAF9F6" stroke-width="${wallStrokePx + 1.5}" /><line x1="${dx}" y1="${ry + rh}" x2="${dx}" y2="${ry + rh - swingPx}" stroke="#8A5A19" stroke-width="1.4" /><path d="M ${dx + swingPx} ${ry + rh} A ${swingPx} ${swingPx} 0 0 0 ${dx} ${ry + rh - swingPx}" fill="none" stroke="#8A5A19" stroke-width="1" stroke-dasharray="3 2" /></g>`;
      } else if (r.doorWall === 'E') {
        const dy = ry + Math.round(rh * 0.38);
        doorMarkup = `<g data-layer="A-DOOR"><line x1="${rx + rw}" y1="${dy}" x2="${rx + rw}" y2="${dy + swingPx}" stroke="#FAF9F6" stroke-width="${wallStrokePx + 1.5}" /><line x1="${rx + rw}" y1="${dy}" x2="${rx + rw - swingPx}" y2="${dy}" stroke="#8A5A19" stroke-width="1.4" /><path d="M ${rx + rw} ${dy + swingPx} A ${swingPx} ${swingPx} 0 0 1 ${rx + rw - swingPx} ${dy}" fill="none" stroke="#8A5A19" stroke-width="1" stroke-dasharray="3 2" /></g>`;
      } else if (r.doorWall === 'W') {
        const dy = ry + Math.round(rh * 0.38);
        doorMarkup = `<g data-layer="A-DOOR"><line x1="${rx}" y1="${dy}" x2="${rx}" y2="${dy + swingPx}" stroke="#FAF9F6" stroke-width="${wallStrokePx + 1.5}" /><line x1="${rx}" y1="${dy}" x2="${rx + swingPx}" y2="${dy}" stroke="#8A5A19" stroke-width="1.4" /><path d="M ${rx} ${dy + swingPx} A ${swingPx} ${swingPx} 0 0 0 ${rx + swingPx} ${dy}" fill="none" stroke="#8A5A19" stroke-width="1" stroke-dasharray="3 2" /></g>`;
      }

      // Architectural window glazing mullions
      const winMarkup = (r.windowWalls || [])
        .map((w) => {
          if (w === 'N') {
            return `<line x1="${rx + Math.round(rw * 0.25)}" y1="${ry}" x2="${rx + Math.round(rw * 0.75)}" y2="${ry}" stroke="#0E7490" stroke-width="3.2" />`;
          }
          if (w === 'S') {
            return `<line x1="${rx + Math.round(rw * 0.25)}" y1="${ry + rh}" x2="${rx + Math.round(rw * 0.75)}" y2="${ry + rh}" stroke="#0E7490" stroke-width="3.2" />`;
          }
          if (w === 'E') {
            return `<line x1="${rx + rw}" y1="${ry + Math.round(rh * 0.25)}" x2="${rx + rw}" y2="${ry + Math.round(rh * 0.75)}" stroke="#0E7490" stroke-width="3.2" />`;
          }
          return `<line x1="${rx}" y1="${ry + Math.round(rh * 0.25)}" x2="${rx}" y2="${ry + Math.round(rh * 0.75)}" stroke="#0E7490" stroke-width="3.2" />`;
        })
        .join('\n');

      const furnMarkup = showFurnitureLayer
        ? (r.furniture || [])
            .map((f: FurnitureBlock) => {
              const fx = tx(r.x + f.x);
              const fy = ty(r.y + f.y);
              const fw = Math.round(f.width * pxPerFt);
              const fh = Math.round(f.depth * pxPerFt);
              return `<g id="${escapeXml(f.catalogId)}_${escapeXml(f.id)}" data-layer="I-FURN-VASTU">
                <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="#EFECE4" stroke="#6B675D" stroke-width="1.1" />
                <text x="${fx + fw / 2}" y="${fy + fh / 2 + 3}" text-anchor="middle" font-family="sans-serif" font-size="7" fill="#3A3D3B">${escapeXml(f.name.split('(')[0].trim())}</text>
              </g>`;
            })
            .join('\n')
        : '';

      return `<g id="${escapeXml(r.roomType)}_${escapeXml(r.id)}" data-layer="A-WALL-ROOMS">
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${r.wallColourHex || '#FFFFFF'}" fill-opacity="0.78" stroke="#1C1F1D" stroke-width="${wallStrokePx.toFixed(1)}" />
        ${winMarkup}
        ${doorMarkup}
        ${furnMarkup}
        <text x="${rx + rw / 2}" y="${ry + 16}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="600" fill="#1C1F1D">${escapeXml(r.name)}</text>
        <text x="${rx + rw / 2}" y="${ry + 28}" text-anchor="middle" font-family="monospace" font-size="8.5" fill="#5A625E">${zone.direction16} · ${r.width}×${r.height} ft (${zone.areaSqFt} sq ft)</text>
      </g>`;
    })
    .join('\n');

  const bx = tx(brahma.minX);
  const by = ty(brahma.minY);
  const bw = Math.round(brahma.width * pxPerFt);
  const bh = Math.round(brahma.height * pxPerFt);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="100%" height="100%" fill="#FAF9F6" />
  <text x="${pad}" y="28" font-family="sans-serif" font-size="14" font-weight="700" fill="#1B4332">${escapeXml(projectName)} — ${escapeXml(floor.label)}</text>
  <text x="${pad}" y="44" font-family="monospace" font-size="10" fill="#5A625E">True North: ${northAngleDeg}° · Scale: 1 ft = ${pxPerFt}px${floor.wallThicknessSummary ? ` · ${escapeXml(floor.wallThicknessSummary.summary)}` : ''} · Generated by Sthapati</text>
  <g id="north-arrow" data-north-angle="${northAngleDeg}" transform="translate(${svgW - 44}, 36) rotate(${northAngleDeg})">
    <circle cx="0" cy="0" r="18" fill="#FFFFFF" stroke="#1B4332" stroke-width="1.5" />
    <polygon points="0,-13 5,4 0,0 -5,4" fill="#9A7B3E" />
    <text x="0" y="-20" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="#1B4332">N</text>
  </g>
  <g id="CAD_UNDERLAY" data-layer="A-CAD-REF">${cadUnderlayMarkup}</g>
  <g id="A-WALL-ROOMS" data-layer="A-WALL-ROOMS">${roomMarkup}</g>
  <g id="STHAPATI_BRAHMASTHAN" data-layer="STHAPATI_BRAHMASTHAN">
    <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#9A7B3E" fill-opacity="0.12" stroke="#9A7B3E" stroke-width="1.5" stroke-dasharray="5 3" />
    <text x="${bx + bw / 2}" y="${by + bh / 2}" text-anchor="middle" font-family="monospace" font-size="9" font-weight="600" fill="#82652E">BRAHMASTHAN</text>
  </g>
</svg>`;
}

/**
 * Generates a valid AutoCAD ASCII DXF file with separated A-WALL-ROOMS, A-DOOR, A-GLAZ-WIN,
 * I-FURN-VASTU, A-ANNO-ROOMS, and STHAPATI_BRAHMASTHAN layers respecting active layer visibility.
 */
export function exportFloorPlanToDxf(floor: FloorPlan): string {
  const bounds = getFloorBounds(floor);
  const brahma = getBrahmasthanBox(bounds);
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '2', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  const layerVis = new Map<string, boolean>();
  for (const l of floor.cadLayers || []) {
    layerVis.set(l.name, l.visible);
  }
  const showFurn =
    !floor.cadLayers ||
    floor.cadLayers.filter((l) => l.category === 'furniture').every((l) => l.visible !== false);

  const addRect = (layer: string, x: number, y: number, w: number, h: number, colorAci = 7) => {
    const y0 = bounds.maxY - (y + h);
    const y1 = bounds.maxY - y;
    const pts = [
      [x, y0], [x + w, y0], [x + w, y1], [x, y1],
    ];
    lines.push('0', 'LWPOLYLINE', '8', layer, '62', String(colorAci), '90', '4', '70', '1');
    for (const [px, py] of pts) {
      lines.push('10', px.toFixed(2), '20', py.toFixed(2));
    }
  };

  const addLine = (layer: string, x1: number, y1: number, x2: number, y2: number, colorAci = 7) => {
    lines.push(
      '0', 'LINE', '8', layer, '62', String(colorAci),
      '10', x1.toFixed(2), '20', (bounds.maxY - y1).toFixed(2),
      '11', x2.toFixed(2), '21', (bounds.maxY - y2).toFixed(2)
    );
  };

  const addArc = (layer: string, cx: number, cy: number, r: number, startDeg: number, endDeg: number, colorAci = 40) => {
    lines.push(
      '0', 'ARC', '8', layer, '62', String(colorAci),
      '10', cx.toFixed(2), '20', (bounds.maxY - cy).toFixed(2),
      '40', r.toFixed(2), '50', startDeg.toFixed(1), '51', endDeg.toFixed(1)
    );
  };

  const addText = (layer: string, text: string, x: number, y: number, height = 0.8, colorAci = 7) => {
    const cy = bounds.maxY - y;
    lines.push(
      '0', 'TEXT', '8', layer, '62', String(colorAci),
      '10', x.toFixed(2), '20', cy.toFixed(2), '40', height.toFixed(2), '1', text.replace(/\n/g, ' ')
    );
  };

  const wallOffsetFt = floor.wallThicknessSummary?.interiorIn
    ? Number(Math.max(0.25, Math.min(0.85, floor.wallThicknessSummary.interiorIn / 12)).toFixed(2))
    : 0.4;

  for (const r of floor.rooms) {
    // Double-line architectural wall envelope
    addRect('A-WALL-ROOMS', r.x, r.y, r.width, r.height, 7);
    if (r.width > wallOffsetFt * 3 && r.height > wallOffsetFt * 3) {
      addRect('A-WALL-ROOMS', r.x + wallOffsetFt, r.y + wallOffsetFt, r.width - wallOffsetFt * 2, r.height - wallOffsetFt * 2, 8);
    }

    // Door leaf + quarter-circle swing arc on A-DOOR layer
    const swing = Math.min(3.0, Math.min(r.width, r.height) * 0.34);
    if (r.doorWall === 'N') {
      const dx = r.x + r.width * 0.38;
      addLine('A-DOOR', dx, r.y, dx, r.y + swing, 40);
      addArc('A-DOOR', dx, r.y, swing, 270, 360, 40);
    } else if (r.doorWall === 'S') {
      const dx = r.x + r.width * 0.38;
      addLine('A-DOOR', dx, r.y + r.height, dx, r.y + r.height - swing, 40);
      addArc('A-DOOR', dx, r.y + r.height, swing, 0, 90, 40);
    } else if (r.doorWall === 'E') {
      const dy = r.y + r.height * 0.38;
      addLine('A-DOOR', r.x + r.width, dy, r.x + r.width - swing, dy, 40);
      addArc('A-DOOR', r.x + r.width, dy, swing, 180, 270, 40);
    } else if (r.doorWall === 'W') {
      const dy = r.y + r.height * 0.38;
      addLine('A-DOOR', r.x, dy, r.x + swing, dy, 40);
      addArc('A-DOOR', r.x, dy, swing, 270, 360, 40);
    }

    // Window glazing lines on A-GLAZ-WIN layer
    for (const w of r.windowWalls || []) {
      if (w === 'N') addLine('A-GLAZ-WIN', r.x + r.width * 0.25, r.y, r.x + r.width * 0.75, r.y, 4);
      else if (w === 'S') addLine('A-GLAZ-WIN', r.x + r.width * 0.25, r.y + r.height, r.x + r.width * 0.75, r.y + r.height, 4);
      else if (w === 'E') addLine('A-GLAZ-WIN', r.x + r.width, r.y + r.height * 0.25, r.x + r.width, r.y + r.height * 0.75, 4);
      else addLine('A-GLAZ-WIN', r.x, r.y + r.height * 0.25, r.x, r.y + r.height * 0.75, 4);
    }

    addText('A-ANNO-ROOMS', `${r.name} (${r.width}x${r.height} ft)`, r.x + r.width * 0.12, r.y + r.height * 0.5, 0.75, 3);

    if (showFurn) {
      for (const f of r.furniture || []) {
        addRect('I-FURN-VASTU', r.x + f.x, r.y + f.y, f.width, f.depth, 30);
        addText('I-FURN-VASTU', f.name.split('(')[0].trim().slice(0, 18), r.x + f.x + 0.25, r.y + f.y + f.depth * 0.55, 0.42, 30);
      }
    }
  }

  // Export any MEP elements placed in Drawing Studio
  if (layerVis.get('M-MEP-VASTU') !== false) {
    for (const mep of floor.mepElements || []) {
      addRect('M-MEP-VASTU', mep.x - 0.75, mep.y - 0.75, 1.5, 1.5, 5);
      addText('M-MEP-VASTU', mep.label.slice(0, 18), mep.x + 0.9, mep.y, 0.45, 5);
    }
  }

  addRect('STHAPATI_BRAHMASTHAN', brahma.minX, brahma.minY, brahma.width, brahma.height, 2);
  addText('STHAPATI_BRAHMASTHAN', 'BRAHMASTHAN CORE', brahma.minX + 0.8, brahma.centerY, 0.8, 2);

  const cadExtras = buildCadExtrasDxfSnippet(floor);
  if (cadExtras) lines.push(cadExtras.trimEnd());

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

/**
 * Detects whether an already-imported DXF/CAD floor plan suffered from multi-view sheet
 * outer-frame parsing (e.g., giant "ODU" bounding boxes covering sections & elevations while
 * authentic room annotations like "BEDROOM 3 4570X3200", "KITCHEN 3050X2450" sit in cadVectorPrimitives).
 */
export function hasCorruptedMultiViewRooms(floor?: FloorPlan | null): boolean {
  if (!floor || !floor.cadVectorPrimitives || floor.cadVectorPrimitives.length === 0) {
    return false;
  }

  const hasOduOrJunkRoom = floor.rooms.some((r) =>
    /^(odu|section|elevation|window|myvan|beam|slab|sunk|ufl|frd|zone \d+)$/i.test(r.name.trim())
  );

  // Count authentic room text annotations inside cadVectorPrimitives
  const textPrims = floor.cadVectorPrimitives.filter(
    (p) => p.kind === 'text' && p.text && p.cx !== undefined && p.cy !== undefined
  );
  const sectionCount = textPrims.filter((p) =>
    /\b(section|window\s+as\s+per\s+site|myvan|elevation)\b/i.test(p.text || '')
  ).length;
  const authenticRoomTexts = textPrims.filter((p) => isLikelyRoomAnnotation(p.text || ''));

  if (hasOduOrJunkRoom && authenticRoomTexts.length >= 2) {
    return true;
  }

  // Also detect when <= 3 giant rooms exist while >= 4 authentic room annotations exist in vector data
  if (floor.rooms.length <= 3 && authenticRoomTexts.length >= 4) {
    return true;
  }

  // Or multi-view sheet markers exist and rooms have extreme overlap/oversize ratio
  const sheetArea = Math.max(1, floor.widthFt * floor.heightFt);
  const giantRoom = floor.rooms.some((r) => (r.width * r.height) / sheetArea > 0.65);
  if (giantRoom && (sectionCount >= 1 || authenticRoomTexts.length >= 3)) {
    return true;
  }

  return false;
}

/**
 * Repairs an already-saved multi-view CAD floor plan in-place from its stored `cadVectorPrimitives`
 * without requiring the user to re-upload the DXF file. Isolates the real architectural floor plan
 * from SECTION / WINDOW / MYVAN elevation strips, extracts dimension-accurate rooms, crops the
 * vector primitives & raster preview cleanly, and preserves True North alignment.
 */
export function repairMultiViewCadFloor(floor: FloorPlan): {
  repairedFloor: FloorPlan;
  extractedRoomCount: number;
  summary: string;
} {
  const prims = floor.cadVectorPrimitives || [];
  if (prims.length === 0) {
    return {
      repairedFloor: floor,
      extractedRoomCount: floor.rooms.length,
      summary: 'No stored CAD vector primitives available to repair.',
    };
  }

  // 1. Collect all text primitives
  const rawTexts = prims
    .filter((p) => p.kind === 'text' && p.text && p.cx !== undefined && p.cy !== undefined)
    .map((p) => ({
      text: (p.text || '').trim(),
      x: p.cx as number,
      y: p.cy as number,
      layer: p.layer,
    }));

  // 2. Identify non-floor-plan elevation/section strips (e.g., SECTION AA' at top, SECTION BB' / WINDOW AS PER SITE at left, MYVAN legend at bottom-right)
  const dimRoomTexts = rawTexts
    .map((t) => ({ ...t, parsed: parseRoomLabelAndDimensions(t.text) }))
    .filter((t) => t.parsed.hasExplicitDims && isLikelyRoomAnnotation(t.text));

  // Compute primary floor plan cluster from dimensioned room labels (the most reliable anchor on any architectural CAD sheet!)
  const anchorTexts =
    dimRoomTexts.length >= 3
      ? dimRoomTexts
      : rawTexts
          .map((t) => ({ ...t, parsed: parseRoomLabelAndDimensions(t.text) }))
          .filter((t) => isLikelyRoomAnnotation(t.text) && !isNonRoomSheetAnnotation(t.text));

  if (anchorTexts.length === 0) {
    return {
      repairedFloor: floor,
      extractedRoomCount: floor.rooms.length,
      summary: 'Could not locate room text annotations inside stored CAD geometry.',
    };
  }

  // Compute median & IQR-filtered anchor cluster to automatically exclude stray labels in SECTION AA' / SECTION BB'
  const sortedX = [...anchorTexts.map((a) => a.x)].sort((a, b) => a - b);
  const sortedY = [...anchorTexts.map((a) => a.y)].sort((a, b) => a - b);
  const medX = sortedX[Math.floor(sortedX.length / 2)];
  const medY = sortedY[Math.floor(sortedY.length / 2)];

  // Filter out labels sitting adjacent to "WINDOW AS PER SITE" or "SECTION AA'" / "SECTION BB'"
  const sectionAnchors = rawTexts.filter((t) =>
    /\b(window\s+as\s+per\s+site|section\s+a|section\s+b|section\s+[a-z]['`]?|100mm\.\s*thk|150mm\.\s*thk|200mm\.\s*thk|myvan)\b/i.test(
      t.text
    )
  );

  // Determine left/top cutoff boundaries from section strips relative to main plan median
  let minAllowedX = -Infinity;
  let minAllowedY = -Infinity;
  for (const sa of sectionAnchors) {
    if (/window\s+as\s+per\s+site|section\s+b/i.test(sa.text) && sa.x < medX - floor.widthFt * 0.14) {
      minAllowedX = Math.max(minAllowedX, sa.x + 1.2);
    }
    if (/section\s+a/i.test(sa.text) && sa.y < medY - floor.heightFt * 0.14) {
      minAllowedY = Math.max(minAllowedY, sa.y + 1.0);
    }
  }

  // Merge vertically stacked room label + dimension pairs inside the active plan region
  const planRawTexts = rawTexts.filter(
    (t) => t.x >= minAllowedX && t.y >= minAllowedY && !isNonRoomSheetAnnotation(t.text)
  );
  const usedIdx = new Set<number>();
  const mergedLabels: Array<{
    text: string;
    x: number;
    y: number;
    parsed: ReturnType<typeof parseRoomLabelAndDimensions>;
  }> = [];

  for (let i = 0; i < planRawTexts.length; i++) {
    if (usedIdx.has(i)) continue;
    const t = planRawTexts[i];
    if (!isLikelyRoomAnnotation(t.text)) continue;

    let combined = t.text;
    let parsed = parseRoomLabelAndDimensions(combined);
    usedIdx.add(i);

    if (!parsed.hasExplicitDims) {
      // Look for nearby standalone dimension text (e.g., "4570X3200")
      let bestJ = -1;
      let bestDist = Infinity;
      for (let j = 0; j < planRawTexts.length; j++) {
        if (usedIdx.has(j)) continue;
        const cand = planRawTexts[j];
        if (!/\d{3,4}\s*[xX×]\s*\d{3,4}|\d+(?:\.\d+)?\s*['ft]/.test(cand.text)) continue;
        const d = Math.hypot(cand.x - t.x, cand.y - t.y);
        if (d < Math.max(3.5, floor.widthFt * 0.1) && d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) {
        usedIdx.add(bestJ);
        combined = `${t.text} ${planRawTexts[bestJ].text}`;
        parsed = parseRoomLabelAndDimensions(combined);
      }
    }

    // Skip near-duplicate labels (e.g., overlapping duplicate CAD text layers)
    const dup = mergedLabels.some(
      (m) =>
        m.parsed.cleanName.toLowerCase() === parsed.cleanName.toLowerCase() &&
        Math.hypot(m.x - t.x, m.y - t.y) < 3.5
    );
    if (!dup) {
      mergedLabels.push({ text: combined, x: t.x, y: t.y, parsed });
    }
  }

  // Prefer dimensioned room labels when >= 4 exist, plus any clear named rooms inside the same bounding cluster
  const explicitLabels = mergedLabels.filter((m) => m.parsed.hasExplicitDims);
  const finalLabels =
    explicitLabels.length >= 4
      ? explicitLabels
      : mergedLabels.slice(0, 18);

  if (finalLabels.length === 0) {
    return {
      repairedFloor: floor,
      extractedRoomCount: floor.rooms.length,
      summary: 'No valid floor-plan rooms found after excluding section views.',
    };
  }

  // 3. Calibrate true feet scale by comparing explicit room dimensions against inter-room spacing in stored units
  const lMinX = Math.min(...finalLabels.map((l) => l.x));
  const lMaxX = Math.max(...finalLabels.map((l) => l.x));
  const lMinY = Math.min(...finalLabels.map((l) => l.y));
  const lMaxY = Math.max(...finalLabels.map((l) => l.y));
  const labelSpanX = Math.max(4, lMaxX - lMinX);
  const labelSpanY = Math.max(4, lMaxY - lMinY);

  const avgDeclaredW =
    explicitLabels.length > 0
      ? explicitLabels.reduce((s, l) => s + (l.parsed.widthFt || 10), 0) / explicitLabels.length
      : 10;
  const avgDeclaredH =
    explicitLabels.length > 0
      ? explicitLabels.reduce((s, l) => s + (l.parsed.heightFt || 10), 0) / explicitLabels.length
      : 10;

  // Estimate nearest-neighbor distance among labels to detect if previous full-sheet scaling compressed the floor plan
  let nnSum = 0;
  let nnCount = 0;
  for (let i = 0; i < finalLabels.length; i++) {
    let best = Infinity;
    for (let j = 0; j < finalLabels.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(finalLabels[i].x - finalLabels[j].x, finalLabels[i].y - finalLabels[j].y);
      if (d > 0.5 && d < best) best = d;
    }
    if (Number.isFinite(best)) {
      nnSum += best;
      nnCount += 1;
    }
  }
  const avgNnDist = nnCount > 0 ? nnSum / nnCount : 8;
  const expectedAvgRoomSide = (avgDeclaredW + avgDeclaredH) / 2;
  // Scale factor converts old sheet-compressed coordinates -> authentic architectural feet
  const rawScale =
    explicitLabels.length >= 3 && avgNnDist > 0.5
      ? Math.max(0.85, Math.min(2.8, expectedAvgRoomSide / Math.max(avgNnDist, 2.5)))
      : 1.0;
  const scaleFactor = Number(rawScale.toFixed(3));

  // 4. Compute tight active floor plan crop window in original coordinates
  const padX = Math.max(3.5, labelSpanX * 0.28);
  const padY = Math.max(3.5, labelSpanY * 0.24);
  const cropMinX = Math.max(minAllowedX > -Infinity ? minAllowedX : 0, lMinX - padX);
  const cropMaxX = Math.min(floor.widthFt, lMaxX + padX * 0.9);
  const cropMinY = Math.max(minAllowedY > -Infinity ? minAllowedY : 0, lMinY - padY);
  const cropMaxY = Math.min(floor.heightFt, lMaxY + padY * 0.9);

  // Filter vector primitives to the cropped active floor-plan window and rescale into true feet
  const inCrop = (x: number, y: number) =>
    x >= cropMinX - 1.5 && x <= cropMaxX + 1.5 && y >= cropMinY - 1.5 && y <= cropMaxY + 1.5;

  const mapX = (x: number) => Number(((x - cropMinX) * scaleFactor).toFixed(2));
  const mapY = (y: number) => Number(((y - cropMinY) * scaleFactor).toFixed(2));

  const croppedPrims: CadVectorPrimitive[] = [];
  for (const p of prims) {
    if (p.kind === 'text' && p.cx !== undefined && p.cy !== undefined) {
      if (!inCrop(p.cx, p.cy)) continue;
      if (isNonRoomSheetAnnotation(p.text || '')) continue;
      croppedPrims.push({
        ...p,
        cx: mapX(p.cx),
        cy: mapY(p.cy),
      });
    } else if (p.kind === 'circle' && p.cx !== undefined && p.cy !== undefined && p.r !== undefined) {
      if (!inCrop(p.cx, p.cy)) continue;
      croppedPrims.push({
        ...p,
        cx: mapX(p.cx),
        cy: mapY(p.cy),
        r: Number((p.r * scaleFactor).toFixed(2)),
      });
    } else if ((p.kind === 'line' || p.kind === 'polyline') && p.pts && p.pts.length >= 2) {
      const anyIn = p.pts.some((pt) => inCrop(pt.x, pt.y));
      const allFarOut = p.pts.every(
        (pt) => pt.x < cropMinX - 4 || pt.x > cropMaxX + 4 || pt.y < cropMinY - 4 || pt.y > cropMaxY + 4
      );
      if (!anyIn || allFarOut) continue;
      // Reject giant outer sheet borders
      const xs = p.pts.map((pt) => pt.x);
      const ys = p.pts.map((pt) => pt.y);
      const pSpanX = Math.max(...xs) - Math.min(...xs);
      const pSpanY = Math.max(...ys) - Math.min(...ys);
      if (pSpanX > (cropMaxX - cropMinX) * 1.35 || pSpanY > (cropMaxY - cropMinY) * 1.35) continue;

      croppedPrims.push({
        ...p,
        pts: p.pts.map((pt) => ({ x: mapX(pt.x), y: mapY(pt.y) })),
      });
    }
  }

  // 5. Build dimension-accurate rooms anchored to their exact floor-plan positions
  let planW = Math.max(24, Number(((cropMaxX - cropMinX) * scaleFactor).toFixed(1)));
  let planH = Math.max(24, Number(((cropMaxY - cropMinY) * scaleFactor).toFixed(1)));

  const candidateRooms: RoomEntity[] = finalLabels.slice(0, 18).map((lbl, idx) => {
    const rType = inferRoomTypeFromLabel(lbl.parsed.cleanName);
    const defaultSize =
      rType === 'bathroom'
        ? { w: 7.5, h: 5.0 }
        : rType === 'kitchen'
          ? { w: 10.0, h: 8.0 }
          : rType === 'living_room'
            ? { w: 18.0, h: 14.0 }
            : rType === 'balcony' || rType === 'corridor' || rType === 'entrance'
              ? { w: 5.5, h: 10.0 }
              : { w: 12.5, h: 10.5 };

    const rw = Number(
      Math.max(3.5, Math.min(28, lbl.parsed.widthFt || defaultSize.w)).toFixed(1)
    );
    const rh = Number(
      Math.max(3.5, Math.min(26, lbl.parsed.heightFt || defaultSize.h)).toFixed(1)
    );

    const cxFt = mapX(lbl.x);
    const cyFt = mapY(lbl.y);
    const rx = Number(Math.max(0.5, cxFt - rw / 2).toFixed(1));
    const ry = Number(Math.max(0.5, cyFt - rh / 2).toFixed(1));

    planW = Math.max(planW, Number((rx + rw + 1).toFixed(1)));
    planH = Math.max(planH, Number((ry + rh + 1).toFixed(1)));

    return {
      id: `repaired_room_${Date.now()}_${idx}`,
      name: lbl.parsed.cleanName,
      roomType: rType,
      x: rx,
      y: ry,
      width: rw,
      height: rh,
      doorWall: cyFt < planH * 0.45 ? 'S' : 'N',
      windowWalls: cxFt < planW * 0.5 ? ['W'] : ['E'],
      furniture: [],
    };
  });

  // Gentle de-overlap pass so adjacent dimension-derived rooms don't obscure each other
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < candidateRooms.length; i++) {
      for (let j = i + 1; j < candidateRooms.length; j++) {
        const a = candidateRooms[i];
        const b = candidateRooms[j];
        const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        if (ox > 0.6 && oy > 0.6) {
          if (ox < oy) {
            const shift = ox * 0.48;
            if (a.x <= b.x) {
              a.x = Number(Math.max(0.4, a.x - shift * 0.5).toFixed(1));
              b.x = Number(Math.min(planW - b.width - 0.4, b.x + shift * 0.5).toFixed(1));
            } else {
              b.x = Number(Math.max(0.4, b.x - shift * 0.5).toFixed(1));
              a.x = Number(Math.min(planW - a.width - 0.4, a.x + shift * 0.5).toFixed(1));
            }
          } else {
            const shift = oy * 0.48;
            if (a.y <= b.y) {
              a.y = Number(Math.max(0.4, a.y - shift * 0.5).toFixed(1));
              b.y = Number(Math.min(planH - b.height - 0.4, b.y + shift * 0.5).toFixed(1));
            } else {
              b.y = Number(Math.max(0.4, b.y - shift * 0.5).toFixed(1));
              a.y = Number(Math.min(planH - a.height - 0.4, a.y + shift * 0.5).toFixed(1));
            }
          }
        }
      }
    }
  }

  // Final bounds clamp
  const finalMaxX = Math.max(planW, ...candidateRooms.map((r) => r.x + r.width + 0.8));
  const finalMaxY = Math.max(planH, ...candidateRooms.map((r) => r.y + r.height + 0.8));
  const widthFt = Math.max(20, Math.round(finalMaxX));
  const heightFt = Math.max(20, Math.round(finalMaxY));

  // 6. Regenerate crisp cropped CAD SVG underlay strictly for the isolated floor plan
  const svgParts: string[] = [];
  const pxScale = 14;
  const vbW = Math.round(widthFt * pxScale);
  const vbH = Math.round(heightFt * pxScale);

  for (const p of croppedPrims) {
    if (p.kind === 'line' && p.pts && p.pts.length === 2) {
      svgParts.push(
        `<line x1="${(p.pts[0].x * pxScale).toFixed(1)}" y1="${(p.pts[0].y * pxScale).toFixed(1)}" x2="${(p.pts[1].x * pxScale).toFixed(1)}" y2="${(p.pts[1].y * pxScale).toFixed(1)}" stroke="${p.color || '#3B403D'}" stroke-width="1.15" stroke-opacity="0.72" />`
      );
    } else if (p.kind === 'polyline' && p.pts && p.pts.length >= 2) {
      const ptsAttr = p.pts
        .map((pt) => `${(pt.x * pxScale).toFixed(1)},${(pt.y * pxScale).toFixed(1)}`)
        .join(' ');
      svgParts.push(
        p.closed
          ? `<polygon points="${ptsAttr}" fill="none" stroke="${p.color || '#3B403D'}" stroke-width="1.2" stroke-opacity="0.72" />`
          : `<polyline points="${ptsAttr}" fill="none" stroke="${p.color || '#3B403D'}" stroke-width="1.15" stroke-opacity="0.72" />`
      );
    } else if (p.kind === 'circle' && p.cx !== undefined && p.cy !== undefined && p.r !== undefined) {
      svgParts.push(
        `<circle cx="${(p.cx * pxScale).toFixed(1)}" cy="${(p.cy * pxScale).toFixed(1)}" r="${Math.max(1.5, p.r * pxScale).toFixed(1)}" fill="none" stroke="${p.color || '#5A625E'}" stroke-width="1" stroke-opacity="0.7" />`
      );
    } else if (p.kind === 'text' && p.cx !== undefined && p.cy !== undefined && p.text) {
      svgParts.push(
        `<text x="${(p.cx * pxScale).toFixed(1)}" y="${(p.cy * pxScale).toFixed(1)}" font-size="8" fill="#5A625E" fill-opacity="0.65" font-family="monospace">${escapeXml(p.text.slice(0, 32))}</text>`
      );
    }
  }

  const croppedSvg = `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}"><rect width="100%" height="100%" fill="#FFFFFF"/>${svgParts.join('')}</svg>`;
  const rasterPreviewDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(croppedSvg)}`;

  const repairedFloor: FloorPlan = {
    ...floor,
    widthFt,
    heightFt,
    rooms: candidateRooms,
    cadVectorPrimitives: croppedPrims,
    rasterPreviewDataUrl,
    northMarker: floor.northMarker
      ? {
          ...floor.northMarker,
          x: Number(Math.max(1.5, Math.min(widthFt - 1.5, mapX(floor.northMarker.x))).toFixed(1)),
          y: Number(Math.max(1.5, Math.min(heightFt - 1.5, mapY(floor.northMarker.y))).toFixed(1)),
        }
      : { x: Number((widthFt * 0.88).toFixed(1)), y: Number((heightFt * 0.14).toFixed(1)), source: 'detected' },
  };

  return {
    repairedFloor,
    extractedRoomCount: candidateRooms.length,
    summary: `Isolated active floor plan (${widthFt}×${heightFt} ft) from multi-view CAD sheet, stripped SECTION/WINDOW/MYVAN elevation strips, and extracted ${candidateRooms.length} authentic rooms (${candidateRooms.slice(0, 4).map((r) => r.name).join(', ')}...).`,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

