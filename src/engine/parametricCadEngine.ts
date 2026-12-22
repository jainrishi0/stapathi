import {
  CustomFurnitureTemplate,
  FloorPlan,
  FurnitureBlock,
  Point2D,
  RoomEntity,
  RoomOpening,
  StaircaseEntity,
  StructuralColumnEntity,
  StructuralWallEntity,
  TextToCadAction,
} from '../types/vastu';

export type OsnapKind = 'endpoint' | 'midpoint' | 'center' | 'perpendicular' | 'intersection';

export interface OsnapResult {
  point: Point2D;
  kind: OsnapKind;
  label: string;
  distFt: number;
}

export interface OsnapModes {
  endpoint: boolean;
  midpoint: boolean;
  center: boolean;
  perpendicular: boolean;
  intersection: boolean;
}

export const DEFAULT_OSNAP_MODES: OsnapModes = {
  endpoint: true,
  midpoint: true,
  center: true,
  perpendicular: true,
  intersection: true,
};

export interface CircleArcSolution {
  cx: number;
  cy: number;
  radiusFt: number;
  startAngle: number;
  midAngle: number;
  endAngle: number;
  anticlockwise: boolean;
  arcLengthFt: number;
}

function segmentIntersection(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): Point2D | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { x: a1.x + t * dax, y: a1.y + t * day };
  }
  return null;
}

function closestPointOnSegment(p: Point2D, a: Point2D, b: Point2D): { pt: Point2D; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { pt: { x: a.x, y: a.y }, t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { pt: { x: a.x + t * dx, y: a.y + t * dy }, t };
}

export function applyAngleSnap(
  start: Point2D,
  cursor: Point2D,
  orthoOn: boolean,
  polarStepDeg = 0
): { point: Point2D; lengthFt: number; angleDeg: number } {
  const dx = cursor.x - start.x;
  const dy = cursor.y - start.y;
  const rawLen = Math.hypot(dx, dy);
  if (rawLen < 1e-4) {
    return { point: cursor, lengthFt: 0, angleDeg: 0 };
  }
  let angleRad = Math.atan2(dy, dx);
  if (orthoOn) {
    angleRad = Math.round(angleRad / (Math.PI / 2)) * (Math.PI / 2);
  } else if (polarStepDeg > 0) {
    const stepRad = (polarStepDeg * Math.PI) / 180;
    angleRad = Math.round(angleRad / stepRad) * stepRad;
  }
  const snapped = {
    x: Number((start.x + Math.cos(angleRad) * rawLen).toFixed(3)),
    y: Number((start.y + Math.sin(angleRad) * rawLen).toFixed(3)),
  };
  let angleDeg = (-angleRad * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 360;
  return {
    point: snapped,
    lengthFt: Number(rawLen.toFixed(2)),
    angleDeg: Number(angleDeg.toFixed(1)),
  };
}

export function findNearestOsnap(
  cursor: Point2D,
  floor: FloorPlan,
  thresholdFt = 1.15,
  modes: OsnapModes = DEFAULT_OSNAP_MODES
): OsnapResult | null {
  const segments: Array<[Point2D, Point2D]> = [];
  let best: OsnapResult | null = null;

  const consider = (pt: Point2D, kind: OsnapKind, label: string) => {
    if (!modes[kind]) return;
    const d = Math.hypot(pt.x - cursor.x, pt.y - cursor.y);
    if (d <= thresholdFt && (!best || d < best.distFt)) {
      best = {
        point: { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) },
        kind,
        label,
        distFt: d,
      };
    }
  };

  for (const r of floor.rooms || []) {
    const corners: Point2D[] =
      r.polygon && r.polygon.length >= 3
        ? r.polygon
        : [
            { x: r.x, y: r.y },
            { x: r.x + r.width, y: r.y },
            { x: r.x + r.width, y: r.y + r.height },
            { x: r.x, y: r.y + r.height },
          ];
    consider({ x: r.x + r.width / 2, y: r.y + r.height / 2 }, 'center', 'CEN');
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      consider(a, 'endpoint', 'END');
      consider({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'midpoint', 'MID');
      segments.push([a, b]);
    }
  }

  for (const w of floor.walls || []) {
    const a = { x: w.x1, y: w.y1 };
    const b = { x: w.x2, y: w.y2 };
    consider(a, 'endpoint', 'END');
    consider(b, 'endpoint', 'END');
    consider(w.arcMid || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'midpoint', 'MID');
    if (!w.arcMid) segments.push([a, b]);
  }

  for (const col of floor.columns || []) {
    consider({ x: col.x, y: col.y }, 'center', 'CEN');
  }

  if (modes.perpendicular) {
    for (const [a, b] of segments) {
      const { pt, t } = closestPointOnSegment(cursor, a, b);
      if (t > 0.04 && t < 0.96) {
        consider(pt, 'perpendicular', 'PERP');
      }
    }
  }

  if (modes.intersection && segments.length <= 60) {
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const hit = segmentIntersection(
          segments[i][0],
          segments[i][1],
          segments[j][0],
          segments[j][1]
        );
        if (hit) consider(hit, 'intersection', 'INT');
      }
    }
  }

  return best;
}

// ============================================================================
// CURVED ARC WALLS & AUTO-MITER POLYGONS
// ============================================================================

export function computeCircleFrom3Points(p1: Point2D, p2: Point2D, p3: Point2D): CircleArcSolution | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-4) return null;
  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;
  const p3Sq = p3.x * p3.x + p3.y * p3.y;
  const cx = (p1Sq * (p2.y - p3.y) + p2Sq * (p3.y - p1.y) + p3Sq * (p1.y - p2.y)) / d;
  const cy = (p1Sq * (p3.x - p2.x) + p2Sq * (p1.x - p3.x) + p3Sq * (p2.x - p1.x)) / d;
  const radiusFt = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(radiusFt) || radiusFt < 0.5 || radiusFt > 600) return null;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const midAngle = Math.atan2(p2.y - cy, p2.x - cx);
  const endAngle = Math.atan2(p3.y - cy, p3.x - cx);

  const norm = (a: number) => {
    let r = a % (Math.PI * 2);
    if (r < 0) r += Math.PI * 2;
    return r;
  };
  const s = norm(startAngle);
  const m = norm(midAngle);
  const e = norm(endAngle);
  const spanCCW = (e - s + Math.PI * 2) % (Math.PI * 2);
  const midCCW = (m - s + Math.PI * 2) % (Math.PI * 2);
  const goCCW = midCCW <= spanCCW;
  const sweep = goCCW ? spanCCW : Math.PI * 2 - spanCCW;

  return {
    cx,
    cy,
    radiusFt,
    startAngle: s,
    midAngle: m,
    endAngle: e,
    anticlockwise: !goCCW,
    arcLengthFt: sweep * radiusFt,
  };
}

export function tessellateArcWall(wall: StructuralWallEntity, segments = 20): {
  points: Point2D[];
  lengthFt: number;
} {
  const p1 = { x: wall.x1, y: wall.y1 };
  const p3 = { x: wall.x2, y: wall.y2 };
  if (!wall.arcMid) {
    return {
      points: [p1, p3],
      lengthFt: Math.hypot(p3.x - p1.x, p3.y - p1.y),
    };
  }
  const sol = computeCircleFrom3Points(p1, wall.arcMid, p3);
  if (!sol) {
    // Fallback quadratic Bezier curve
    const pts: Point2D[] = [];
    let len = 0;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const omt = 1 - t;
      const pt = {
        x: omt * omt * p1.x + 2 * omt * t * wall.arcMid.x + t * t * p3.x,
        y: omt * omt * p1.y + 2 * omt * t * wall.arcMid.y + t * t * p3.y,
      };
      if (i > 0) len += Math.hypot(pt.x - pts[i - 1].x, pt.y - pts[i - 1].y);
      pts.push(pt);
    }
    return { points: pts, lengthFt: len };
  }

  const pts: Point2D[] = [];
  let span = (sol.endAngle - sol.startAngle + Math.PI * 2) % (Math.PI * 2);
  if (sol.anticlockwise) {
    span = -((Math.PI * 2 - span) % (Math.PI * 2));
  }
  for (let i = 0; i <= segments; i++) {
    const a = sol.startAngle + (span * i) / segments;
    pts.push({
      x: sol.cx + Math.cos(a) * sol.radiusFt,
      y: sol.cy + Math.sin(a) * sol.radiusFt,
    });
  }
  return { points: pts, lengthFt: sol.arcLengthFt };
}

export function computeWallStripPolygon(wall: StructuralWallEntity, allWalls: StructuralWallEntity[] = []): Point2D[] {
  const halfT = Math.max(0.14, (wall.thicknessIn || 6) / 24);
  const { points } = tessellateArcWall(wall, wall.arcMid ? 20 : 1);
  if (points.length < 2) return [];

  const left: Point2D[] = [];
  const right: Point2D[] = [];

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    left.push({ x: points[i].x + nx * halfT, y: points[i].y + ny * halfT });
    right.push({ x: points[i].x - nx * halfT, y: points[i].y - ny * halfT });
  }

  // Auto-miter straight wall endpoints against touching straight walls
  if (!wall.arcMid && allWalls.length > 1) {
    const applyMiter = (endIdx: 0 | 1) => {
      const pt = endIdx === 0 ? points[0] : points[1];
      const other = endIdx === 0 ? points[1] : points[0];
      const dirX = pt.x - other.x;
      const dirY = pt.y - other.y;
      const dLen = Math.hypot(dirX, dirY);
      if (dLen < 0.01) return;
      const ux = dirX / dLen;
      const uy = dirY / dLen;
      const neighbor = allWalls.find(
        (w) =>
          w.id !== wall.id &&
          !w.arcMid &&
          (Math.hypot(w.x1 - pt.x, w.y1 - pt.y) < 0.45 || Math.hypot(w.x2 - pt.x, w.y2 - pt.y) < 0.45)
      );
      if (!neighbor) return;
      const nHalf = Math.max(0.14, (neighbor.thicknessIn || 6) / 24);
      const extend = Math.min(nHalf, 0.75);
      const targetLeft = endIdx === 0 ? left[0] : left[left.length - 1];
      const targetRight = endIdx === 0 ? right[0] : right[right.length - 1];
      targetLeft.x += ux * extend;
      targetLeft.y += uy * extend;
      targetRight.x += ux * extend;
      targetRight.y += uy * extend;
    };
    if (wall.miterStart !== false) applyMiter(0);
    if (wall.miterEnd !== false) applyMiter(1);
  }

  return [...left, ...right.reverse()];
}

export function buildWallSvgPath(wall: StructuralWallEntity, allWalls: StructuralWallEntity[] = []): string {
  const poly = computeWallStripPolygon(wall, allWalls);
  if (poly.length < 3) return '';
  return poly.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ') + ' Z';
}

// ============================================================================
// PARAMETRIC STAIRCASE CALCULATOR
// ============================================================================

export interface StaircaseComputedSpec {
  riserCount: number;
  actualRiserIn: number;
  treadCount: number;
  runLengthFt: number;
  footprintWidthFt: number;
  footprintDepthFt: number;
  blondelSumIn: number;
  blondelStatus: 'optimal' | 'caution' | 'non_compliant';
  vastuStatus: 'auspicious' | 'caution';
  vastuNote: string;
  headroomOk: boolean;
}

export function computeStaircaseSpec(stair: StaircaseEntity): StaircaseComputedSpec {
  const riseIn = Math.max(72, Math.min(240, (stair.totalRiseFt || 10) * 12));
  const targetRiser = Math.max(5.5, Math.min(8.5, stair.riserIn || 7));
  const riserCount = Math.max(8, Math.round(riseIn / targetRiser));
  const actualRiserIn = Number((riseIn / riserCount).toFixed(2));
  const treadIn = Math.max(9, Math.min(13, stair.treadIn || 10.5));
  const treadCount = Math.max(1, riserCount - 1);
  const runLengthFt = Number(((treadCount * treadIn) / 12).toFixed(2));
  const w = Math.max(2.75, stair.widthFt || 3.5);

  let footprintWidthFt = runLengthFt;
  let footprintDepthFt = w;
  if (stair.kind === 'l_shape') {
    const leg1 = Math.ceil(treadCount / 2);
    const leg2 = treadCount - leg1;
    footprintWidthFt = Number((w + (leg1 * treadIn) / 12).toFixed(2));
    footprintDepthFt = Number((w + (leg2 * treadIn) / 12).toFixed(2));
  } else if (stair.kind === 'u_shape') {
    const half = Math.ceil(treadCount / 2);
    footprintWidthFt = Number((w + (half * treadIn) / 12).toFixed(2));
    footprintDepthFt = Number((w * 2 + 0.5).toFixed(2));
  } else if (stair.kind === 'spiral') {
    const dia = Math.max(5, w * 1.8);
    footprintWidthFt = Number(dia.toFixed(2));
    footprintDepthFt = Number(dia.toFixed(2));
  }

  const blondelSumIn = Number((2 * actualRiserIn + treadIn).toFixed(1));
  const blondelStatus =
    actualRiserIn <= 7.5 && treadIn >= 10 && blondelSumIn >= 23 && blondelSumIn <= 26
      ? 'optimal'
      : actualRiserIn <= 8.0 && treadIn >= 9.25
        ? 'caution'
        : 'non_compliant';

  const vastuStatus = stair.turnDir === 'clockwise' ? 'auspicious' : 'caution';
  const vastuNote =
    stair.turnDir === 'clockwise'
      ? 'Ascending clockwise aligns with classical Vastu solar flow.'
      : 'Anticlockwise ascent; consider reversing direction to clockwise.';

  return {
    riserCount,
    actualRiserIn,
    treadCount,
    runLengthFt,
    footprintWidthFt,
    footprintDepthFt,
    blondelSumIn,
    blondelStatus,
    vastuStatus,
    vastuNote,
    headroomOk: actualRiserIn <= 7.75,
  };
}

// ============================================================================
// REAL-TIME CLASH, DOOR-SWING, ADA / ERGONOMIC & VASTU AUDIT
// ============================================================================

export type ClashSeverity = 'critical' | 'warning' | 'info';

export interface ParametricClashIssue {
  id: string;
  severity: ClashSeverity;
  category: 'door_swing' | 'ada_clearance' | 'column_clash' | 'beam_over_bed' | 'stair_code' | 'furniture_overlap';
  title: string;
  detail: string;
  locationFt: Point2D;
  roomId?: string;
  entityId?: string;
  autoFixLabel?: string;
  fixType?: 'nudge_furniture' | 'flip_door_cw' | 'stair_cw' | 'widen_stair';
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 0
): boolean {
  return (
    a.x + pad < b.x + b.w &&
    a.x + a.w - pad > b.x &&
    a.y + pad < b.y + b.h &&
    a.y + a.h - pad > b.y
  );
}

function getDoorSwingBox(room: RoomEntity, op: RoomOpening): { x: number; y: number; w: number; h: number } | null {
  if (op.kind !== 'door' || op.swingDir === 'sliding' || op.swingDir === 'none' || op.leafStyle === 'arch' || op.leafStyle === 'pocket') {
    return null;
  }
  const r = op.widthFt || 3;
  const s = op.swingDir === 'out' ? -1 : 1;
  if (op.wall === 'N') {
    return { x: room.x + op.offsetFt - r / 2, y: s > 0 ? room.y : room.y - r, w: r, h: r };
  }
  if (op.wall === 'S') {
    return { x: room.x + op.offsetFt - r / 2, y: s > 0 ? room.y + room.height - r : room.y + room.height, w: r, h: r };
  }
  if (op.wall === 'W') {
    return { x: s > 0 ? room.x : room.x - r, y: room.y + op.offsetFt - r / 2, w: r, h: r };
  }
  return { x: s > 0 ? room.x + room.width - r : room.x + room.width, y: room.y + op.offsetFt - r / 2, w: r, h: r };
}

export function runParametricClashAudit(floor: FloorPlan): ParametricClashIssue[] {
  const issues: ParametricClashIssue[] = [];

  for (const room of floor.rooms || []) {
    const fItems = room.furniture || [];
    // 1. Furniture-to-furniture overlaps & pinched walkways (< 2.5 ft clearance)
    for (let i = 0; i < fItems.length; i++) {
      const a = fItems[i];
      const ra = { x: room.x + a.x, y: room.y + a.y, w: a.width, h: a.depth };

      // Door swing vs furniture
      for (const op of room.openings || []) {
        const swing = getDoorSwingBox(room, op);
        if (swing && rectsOverlap(ra, swing, 0.12)) {
          issues.push({
            id: `clash_swing_${room.id}_${op.id}_${a.id}`,
            severity: 'critical',
            category: 'door_swing',
            title: `Door swing hits ${a.name}`,
            detail: `${room.name}: ${op.code || 'Door'} on ${op.wall} wall sweeps into ${a.name}. Switch to pocket/sliding or nudge item clear.`,
            locationFt: { x: swing.x + swing.w / 2, y: swing.y + swing.h / 2 },
            roomId: room.id,
            entityId: a.id,
            autoFixLabel: 'Nudge Clear',
            fixType: 'nudge_furniture',
          });
        }
      }

      // Column overlap
      for (const col of floor.columns || []) {
        const cr = {
          x: col.x - col.widthFt / 2,
          y: col.y - col.depthFt / 2,
          w: col.widthFt,
          h: col.depthFt,
        };
        if (rectsOverlap(ra, cr, 0.05)) {
          issues.push({
            id: `clash_col_${col.id}_${a.id}`,
            severity: 'critical',
            category: 'column_clash',
            title: `${col.code} pier clashes ${a.name}`,
            detail: `${room.name}: Structural column intersects ${a.name}. Relocate fixture outside pier footprint.`,
            locationFt: { x: col.x, y: col.y },
            roomId: room.id,
            entityId: a.id,
            autoFixLabel: 'Nudge Clear',
            fixType: 'nudge_furniture',
          });
        }
      }

      // Overhead beam over bed or study desk
      const isSleepOrWork = /bed|desk|study|sofa|seating/i.test(`${a.name} ${a.category}`);
      if (isSleepOrWork) {
        for (const el of floor.mepElements || []) {
          if (el.kind !== 'overhead_beam') continue;
          const br = { x: el.x, y: el.y, w: el.width, h: el.height };
          if (rectsOverlap(ra, br, 0.1)) {
            issues.push({
              id: `clash_beam_${el.id}_${a.id}`,
              severity: 'warning',
              category: 'beam_over_bed',
              title: `Beam over ${a.name}`,
              detail: `${room.name}: Overhead structural beam crosses above ${a.name}. Consider false ceiling relief or shift placement.`,
              locationFt: { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 },
              roomId: room.id,
              entityId: a.id,
              autoFixLabel: 'Shift Clear',
              fixType: 'nudge_furniture',
            });
          }
        }
      }

      for (let j = i + 1; j < fItems.length; j++) {
        const b = fItems[j];
        const rb = { x: room.x + b.x, y: room.y + b.y, w: b.width, h: b.depth };
        if (rectsOverlap(ra, rb, 0.1)) {
          issues.push({
            id: `clash_furn_${room.id}_${a.id}_${b.id}`,
            severity: 'critical',
            category: 'furniture_overlap',
            title: `${a.name} overlaps ${b.name}`,
            detail: `${room.name}: Placed furniture footprints collide. Adjust spacing for usable access.`,
            locationFt: { x: (ra.x + rb.x + rb.w) / 2, y: (ra.y + rb.y + rb.h) / 2 },
            roomId: room.id,
            entityId: b.id,
            autoFixLabel: 'Separate',
            fixType: 'nudge_furniture',
          });
        } else {
          // Check ADA / ergonomic pinch between adjacent items
          const xGap = Math.max(rb.x - (ra.x + ra.w), ra.x - (rb.x + rb.w));
          const yGap = Math.max(rb.y - (ra.y + ra.h), ra.y - (rb.y + rb.h));
          const overlapY = Math.min(ra.y + ra.h, rb.y + rb.h) - Math.max(ra.y, rb.y);
          const overlapX = Math.min(ra.x + ra.w, rb.x + rb.w) - Math.max(ra.x, rb.x);
          if ((overlapY > 1.5 && xGap > 0 && xGap < 2.2) || (overlapX > 1.5 && yGap > 0 && yGap < 2.2)) {
            const gap = Math.max(xGap, yGap);
            issues.push({
              id: `ada_gap_${room.id}_${a.id}_${b.id}`,
              severity: 'warning',
              category: 'ada_clearance',
              title: `Tight passage (${gap.toFixed(1)} ft)`,
              detail: `${room.name}: Gap between ${a.name} and ${b.name} is under ergonomic 3.0 ft ADA clearance.`,
              locationFt: { x: (ra.x + ra.w / 2 + rb.x + rb.w / 2) / 2, y: (ra.y + ra.h / 2 + rb.y + rb.h / 2) / 2 },
              roomId: room.id,
              entityId: b.id,
            });
          }
        }
      }
    }

    // Room opening check: anticlockwise door warning
    for (const op of room.openings || []) {
      if (op.kind === 'door' && op.hingeSide === 'left' && op.swingDir === 'in' && op.leafStyle !== 'double') {
        // lightweight informational Vastu check only for main entrance
        if (op.isMainEntrance) {
          issues.push({
            id: `clash_op_cw_${room.id}_${op.id}`,
            severity: 'warning',
            category: 'door_swing',
            title: 'Main door anticlockwise',
            detail: `${room.name}: Main entrance opens anticlockwise; right-hand CW swing preferred.`,
            locationFt: { x: room.x + room.width / 2, y: room.y + room.height / 2 },
            roomId: room.id,
            entityId: op.id,
            autoFixLabel: 'Flip CW',
            fixType: 'flip_door_cw',
          });
        }
      }
    }
  }

  // 2. Staircase ergonomic & Vastu checks
  for (const stair of floor.staircases || []) {
    const spec = computeStaircaseSpec(stair);
    if (spec.blondelStatus === 'non_compliant') {
      issues.push({
        id: `stair_code_${stair.id}`,
        severity: 'critical',
        category: 'stair_code',
        title: `${stair.label}: Steep riser (${spec.actualRiserIn}")`,
        detail: `Exceeds code comfort (<= 7.5" riser, >= 10" tread). Blondel 2R+T = ${spec.blondelSumIn}".`,
        locationFt: { x: stair.x + spec.footprintWidthFt / 2, y: stair.y + spec.footprintDepthFt / 2 },
        entityId: stair.id,
      });
    }
    if (stair.widthFt < 3.0) {
      issues.push({
        id: `stair_width_${stair.id}`,
        severity: 'warning',
        category: 'ada_clearance',
        title: `${stair.label}: Narrow flight (${stair.widthFt.toFixed(1)} ft)`,
        detail: `Recommended minimum residential stair width is 3.0–3.5 ft.`,
        locationFt: { x: stair.x + spec.footprintWidthFt / 2, y: stair.y + spec.footprintDepthFt / 2 },
        entityId: stair.id,
        autoFixLabel: 'Widen 3.5 ft',
        fixType: 'widen_stair',
      });
    }
    if (stair.turnDir === 'anticlockwise') {
      issues.push({
        id: `stair_ccw_${stair.id}`,
        severity: 'info',
        category: 'stair_code',
        title: `${stair.label}: Anticlockwise climb`,
        detail: spec.vastuNote,
        locationFt: { x: stair.x + spec.footprintWidthFt / 2, y: stair.y + spec.footprintDepthFt / 2 },
        entityId: stair.id,
        autoFixLabel: 'Set CW',
        fixType: 'stair_cw',
      });
    }
  }

  return issues;
}

// ============================================================================
// SMART EXTERIOR & INTERIOR DIMENSION CHAINS
// ============================================================================

export interface DimensionChain {
  id: string;
  axis: 'H' | 'V';
  offsetCoord: number;
  segments: Array<{ start: number; end: number; label: string }>;
  totalLabel: string;
}

export function computeSmartDimensionChains(floor: FloorPlan): DimensionChain[] {
  const rooms = floor.rooms || [];
  if (rooms.length === 0) return [];
  const minX = Math.min(...rooms.map((r) => r.x));
  const maxX = Math.max(...rooms.map((r) => r.x + r.width));
  const minY = Math.min(...rooms.map((r) => r.y));
  const maxY = Math.max(...rooms.map((r) => r.y + r.height));

  const xStops = Array.from(new Set(rooms.flatMap((r) => [Math.round(r.x * 2) / 2, Math.round((r.x + r.width) * 2) / 2]))).sort((a, b) => a - b);
  const yStops = Array.from(new Set(rooms.flatMap((r) => [Math.round(r.y * 2) / 2, Math.round((r.y + r.height) * 2) / 2]))).sort((a, b) => a - b);

  const fmt = (ft: number) => {
    const whole = Math.floor(ft);
    const inches = Math.round((ft - whole) * 12);
    if (inches === 12) return `${whole + 1}'-0"`;
    return `${whole}'-${inches}"`;
  };

  const hSegs: DimensionChain['segments'] = [];
  for (let i = 0; i < xStops.length - 1; i++) {
    const len = xStops[i + 1] - xStops[i];
    if (len >= 1.5) hSegs.push({ start: xStops[i], end: xStops[i + 1], label: fmt(len) });
  }
  const vSegs: DimensionChain['segments'] = [];
  for (let i = 0; i < yStops.length - 1; i++) {
    const len = yStops[i + 1] - yStops[i];
    if (len >= 1.5) vSegs.push({ start: yStops[i], end: yStops[i + 1], label: fmt(len) });
  }

  return [
    { id: 'dim_chain_top', axis: 'H', offsetCoord: minY - 2.6, segments: hSegs, totalLabel: fmt(maxX - minX) },
    { id: 'dim_chain_left', axis: 'V', offsetCoord: minX - 2.6, segments: vSegs, totalLabel: fmt(maxY - minY) },
  ];
}

// ============================================================================
// LIVE BOQ QUANTITY SCHEDULE & CSV EXPORT
// ============================================================================

export type ParametricBoqCategory = 'Walls' | 'Openings' | 'Structure' | 'Staircases' | 'Furniture';

export interface ParametricBoqRow {
  id: string;
  category: ParametricBoqCategory;
  code: string;
  description: string;
  spec: string;
  quantity: number;
  unit: string;
  areaOrVol: string;
}

export interface ParametricBoqSchedule {
  totalWallLinearFt: number;
  netWallAreaSqFt: number;
  wallConcreteOrMasonryCuFt: number;
  doorCount: number;
  windowCount: number;
  archCount: number;
  columnCount: number;
  stairCount: number;
  furnitureCount: number;
  rows: ParametricBoqRow[];
}

export function computeParametricBoqSchedule(floor: FloorPlan): ParametricBoqSchedule {
  const rows: ParametricBoqRow[] = [];
  let totalWallLinearFt = 0;
  let grossWallAreaSqFt = 0;
  let wallCuFt = 0;
  let openingDeductionSqFt = 0;

  // 1. Walls
  const wallGroups = new Map<string, { len: number; thickIn: number; hFt: number; count: number; curved: number }>();
  for (const w of floor.walls || []) {
    const { lengthFt } = tessellateArcWall(w, w.arcMid ? 20 : 1);
    const thickIn = w.thicknessIn || 6;
    const hFt = w.heightFt || 10;
    const key = `${w.wallKind}_${thickIn}_${w.material || 'brick'}`;
    const prev = wallGroups.get(key) || { len: 0, thickIn, hFt, count: 0, curved: 0 };
    prev.len += lengthFt;
    prev.count += 1;
    if (w.arcMid) prev.curved += 1;
    wallGroups.set(key, prev);
    totalWallLinearFt += lengthFt;
    grossWallAreaSqFt += lengthFt * hFt;
    wallCuFt += lengthFt * hFt * (thickIn / 12);
  }

  let wallIdx = 1;
  wallGroups.forEach((g, key) => {
    const area = g.len * g.hFt;
    const vol = area * (g.thickIn / 12);
    rows.push({
      id: `boq_wall_${wallIdx}`,
      category: 'Walls',
      code: `W-${wallIdx}`,
      description: `${key.split('_')[0].replace(/_/g, ' ')} (${g.thickIn}")${g.curved ? ` · ${g.curved} curved` : ''}`,
      spec: `${g.count} seg · ${g.hFt} ft ht`,
      quantity: Number(g.len.toFixed(1)),
      unit: 'LF',
      areaOrVol: `${Math.round(area)} sf / ${Math.round(vol)} cf`,
    });
    wallIdx += 1;
  });

  // 2. Openings
  let doorCount = 0;
  let windowCount = 0;
  let archCount = 0;
  const opGroups = new Map<string, { count: number; wFt: number; hFt: number; kind: string; style: string; finish: string }>();
  for (const room of floor.rooms || []) {
    for (const op of room.openings || []) {
      const h = op.heightFt || (op.kind === 'door' ? 7 : op.kind === 'window' ? 4.5 : 2);
      const area = op.widthFt * h;
      openingDeductionSqFt += area;
      if (op.leafStyle === 'arch') archCount += 1;
      else if (op.kind === 'door') doorCount += 1;
      else windowCount += 1;

      const style = op.leafStyle || (op.kind === 'door' ? 'single' : 'sliding');
      const key = `${op.kind}_${style}_${op.widthFt.toFixed(1)}_${h.toFixed(1)}_${op.frameFinish || 'teak'}`;
      const prev = opGroups.get(key) || {
        count: 0,
        wFt: op.widthFt,
        hFt: h,
        kind: op.kind,
        style,
        finish: op.frameFinish || 'teak',
      };
      prev.count += 1;
      opGroups.set(key, prev);
    }
  }

  let opIdx = 1;
  opGroups.forEach((g) => {
    const prefix = g.style === 'arch' ? 'A' : g.kind === 'door' ? 'D' : g.kind === 'window' ? 'WN' : 'V';
    rows.push({
      id: `boq_op_${opIdx}`,
      category: 'Openings',
      code: `${prefix}-${opIdx}`,
      description: `${g.style.replace(/_/g, ' ')} ${g.kind}`,
      spec: `${g.wFt.toFixed(1)}' × ${g.hFt.toFixed(1)}' · ${g.finish.replace(/_/g, ' ')}`,
      quantity: g.count,
      unit: 'NOS',
      areaOrVol: `${Math.round(g.count * g.wFt * g.hFt)} sf`,
    });
    opIdx += 1;
  });

  // 3. Structural Columns & Shafts
  for (const col of floor.columns || []) {
    const h = col.heightFt || 10;
    const area =
      col.shape === 'circle'
        ? Math.PI * (col.widthFt / 2) * (col.widthFt / 2)
        : col.widthFt * col.depthFt;
    rows.push({
      id: `boq_col_${col.id}`,
      category: 'Structure',
      code: col.code,
      description: `${col.shape === 'circle' ? 'Circular' : 'Rect'} RCC Column`,
      spec: `${col.widthFt.toFixed(2)}' × ${col.depthFt.toFixed(2)}' × ${h}'`,
      quantity: 1,
      unit: 'NOS',
      areaOrVol: `${(area * h).toFixed(1)} cf`,
    });
  }

  for (const sh of floor.shafts || []) {
    const h = sh.heightFt || 10;
    rows.push({
      id: `boq_sh_${sh.id}`,
      category: 'Structure',
      code: sh.label.slice(0, 6).toUpperCase(),
      description: sh.label,
      spec: `${sh.kind.replace(/_/g, ' ')} · ${sh.widthFt}' × ${sh.depthFt}'`,
      quantity: 1,
      unit: 'NOS',
      areaOrVol: `${(sh.widthFt * sh.depthFt * h).toFixed(0)} cf`,
    });
  }

  // 4. Staircases
  for (const st of floor.staircases || []) {
    const spec = computeStaircaseSpec(st);
    rows.push({
      id: `boq_st_${st.id}`,
      category: 'Staircases',
      code: `ST-${st.label.slice(0, 3).toUpperCase()}`,
      description: `${st.label} (${st.kind.replace(/_/g, ' ')})`,
      spec: `${spec.riserCount}R @ ${spec.actualRiserIn}" · ${st.treadIn}"T · ${st.turnDir}`,
      quantity: spec.riserCount,
      unit: 'STEPS',
      areaOrVol: `${Math.round(spec.footprintWidthFt * spec.footprintDepthFt)} sf`,
    });
  }

  // 5. Furniture
  const furnGroups = new Map<string, { count: number; name: string; w: number; d: number; h: number; mat: string }>();
  let furnitureCount = 0;
  for (const room of floor.rooms || []) {
    for (const f of room.furniture || []) {
      furnitureCount += 1;
      const key = `${f.name}_${f.width.toFixed(1)}_${f.depth.toFixed(1)}`;
      const prev = furnGroups.get(key) || {
        count: 0,
        name: f.name,
        w: f.width,
        d: f.depth,
        h: f.heightFt || 2.5,
        mat: f.materialLabel || f.category,
      };
      prev.count += 1;
      furnGroups.set(key, prev);
    }
  }
  let fIdx = 1;
  furnGroups.forEach((g) => {
    rows.push({
      id: `boq_f_${fIdx}`,
      category: 'Furniture',
      code: `FN-${fIdx}`,
      description: g.name,
      spec: `${g.w.toFixed(1)}' × ${g.d.toFixed(1)}' × ${g.h.toFixed(1)}' · ${g.mat}`,
      quantity: g.count,
      unit: 'NOS',
      areaOrVol: `${Math.round(g.count * g.w * g.d)} sf`,
    });
    fIdx += 1;
  });

  return {
    totalWallLinearFt: Number(totalWallLinearFt.toFixed(1)),
    netWallAreaSqFt: Math.max(0, Math.round(grossWallAreaSqFt - openingDeductionSqFt * 0.5)),
    wallConcreteOrMasonryCuFt: Math.round(wallCuFt),
    doorCount,
    windowCount,
    archCount,
    columnCount: (floor.columns || []).length,
    stairCount: (floor.staircases || []).length,
    furnitureCount,
    rows,
  };
}

export function exportParametricBoqCsv(schedule: ParametricBoqSchedule, projectName: string): void {
  const header = ['Category', 'Code', 'Description', 'Specification', 'Qty', 'Unit', 'Area / Volume'];
  const lines = [
    header.join(','),
    ...schedule.rows.map((r) =>
      [r.category, r.code, `"${r.description.replace(/"/g, '""')}"`, `"${r.spec.replace(/"/g, '""')}"`, r.quantity, r.unit, `"${r.areaOrVol}"`].join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${projectName.replace(/[^a-z0-9]+/gi, '_')}_CAD_BOQ.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// OFFSET, LINEAR/POLAR ARRAY & MIRROR UTILITIES
// ============================================================================

export function createOffsetWall(wall: StructuralWallEntity, offsetFt: number): StructuralWallEntity {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return {
    ...wall,
    id: `wall_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    x1: Number((wall.x1 + nx * offsetFt).toFixed(2)),
    y1: Number((wall.y1 + ny * offsetFt).toFixed(2)),
    x2: Number((wall.x2 + nx * offsetFt).toFixed(2)),
    y2: Number((wall.y2 + ny * offsetFt).toFixed(2)),
    arcMid: wall.arcMid
      ? {
          x: Number((wall.arcMid.x + nx * offsetFt).toFixed(2)),
          y: Number((wall.arcMid.y + ny * offsetFt).toFixed(2)),
        }
      : undefined,
    note: `Offset ${offsetFt > 0 ? '+' : ''}${offsetFt} ft`,
  };
}

export function createLinearArrayWalls(
  wall: StructuralWallEntity,
  count: number,
  dxFt: number,
  dyFt: number
): StructuralWallEntity[] {
  const out: StructuralWallEntity[] = [];
  for (let i = 1; i < Math.max(2, Math.min(16, count)); i++) {
    out.push({
      ...wall,
      id: `wall_arr_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      x1: Number((wall.x1 + dxFt * i).toFixed(2)),
      y1: Number((wall.y1 + dyFt * i).toFixed(2)),
      x2: Number((wall.x2 + dxFt * i).toFixed(2)),
      y2: Number((wall.y2 + dyFt * i).toFixed(2)),
      arcMid: wall.arcMid
        ? { x: Number((wall.arcMid.x + dxFt * i).toFixed(2)), y: Number((wall.arcMid.y + dyFt * i).toFixed(2)) }
        : undefined,
    });
  }
  return out;
}

export function createPolarArrayColumns(
  source: StructuralColumnEntity,
  center: Point2D,
  count: number,
  totalAngleDeg = 360
): StructuralColumnEntity[] {
  const n = Math.max(2, Math.min(16, count));
  const out: StructuralColumnEntity[] = [];
  const baseAngle = Math.atan2(source.y - center.y, source.x - center.x);
  const radius = Math.hypot(source.x - center.x, source.y - center.y) || 6;
  const stepRad = ((totalAngleDeg * Math.PI) / 180) / (totalAngleDeg >= 359 ? n : n - 1);
  for (let i = 1; i < n; i++) {
    const a = baseAngle + stepRad * i;
    out.push({
      ...source,
      id: `col_arr_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      code: `${source.code}${i + 1}`,
      x: Number((center.x + Math.cos(a) * radius).toFixed(2)),
      y: Number((center.y + Math.sin(a) * radius).toFixed(2)),
    });
  }
  return out;
}

export function applyTextToCadActionsToFloor(
  floor: FloorPlan,
  actions: TextToCadAction[]
): { nextFloor: FloorPlan; appliedLabels: string[] } {
  let rooms = (floor.rooms || []).map((r) => ({
    ...r,
    openings: [...(r.openings || [])],
    furniture: [...(r.furniture || [])],
  }));
  const walls = [...(floor.walls || [])];
  const columns = [...(floor.columns || [])];
  const staircases = [...(floor.staircases || [])];
  const callouts = [...(floor.callouts || [])];
  const appliedLabels: string[] = [];

  const findRoom = (id?: string, hint?: string): RoomEntity | undefined => {
    if (id) {
      const exact = rooms.find((r) => r.id === id);
      if (exact) return exact;
    }
    if (hint) {
      const q = hint.toLowerCase();
      return rooms.find((r) => r.name.toLowerCase().includes(q) || r.roomType.toLowerCase().includes(q));
    }
    return rooms[0];
  };

  for (const act of actions) {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (act.type === 'add_wall') {
      walls.push({
        id: `wall_ai_${stamp}`,
        x1: Number(act.x1.toFixed(2)),
        y1: Number(act.y1.toFixed(2)),
        x2: Number(act.x2.toFixed(2)),
        y2: Number(act.y2.toFixed(2)),
        thicknessIn: act.thicknessIn || 6,
        wallKind: act.wallKind || 'interior_partition',
        material: act.material || 'brick',
        heightFt: 10,
        isLocked: false,
        note: act.note || 'AI CAD wall',
      });
      appliedLabels.push(`Wall ${Math.hypot(act.x2 - act.x1, act.y2 - act.y1).toFixed(1)} ft`);
    } else if (act.type === 'add_curved_wall') {
      walls.push({
        id: `arc_ai_${stamp}`,
        x1: Number(act.x1.toFixed(2)),
        y1: Number(act.y1.toFixed(2)),
        x2: Number(act.x2.toFixed(2)),
        y2: Number(act.y2.toFixed(2)),
        arcMid: { x: Number(act.arcMidX.toFixed(2)), y: Number(act.arcMidY.toFixed(2)) },
        thicknessIn: act.thicknessIn || 6,
        wallKind: act.wallKind || 'interior_partition',
        heightFt: 10,
        isLocked: false,
        note: 'AI curved wall',
      });
      appliedLabels.push('Curved arc wall');
    } else if (act.type === 'add_opening') {
      const target = findRoom(act.roomId, act.roomNameHint);
      if (target) {
        const wallLen = act.wall === 'N' || act.wall === 'S' ? target.width : target.height;
        const widthFt = Math.max(2, Math.min(wallLen - 0.5, act.widthFt || 3));
        const offsetFt =
          typeof act.offsetFt === 'number'
            ? Math.max(widthFt / 2 + 0.25, Math.min(wallLen - widthFt / 2 - 0.25, act.offsetFt))
            : Number((wallLen / 2).toFixed(2));
        target.openings = [
          ...(target.openings || []),
          {
            id: `op_ai_${stamp}`,
            kind: act.kind,
            leafStyle: act.leafStyle || (act.kind === 'door' ? 'single' : 'sliding'),
            wall: act.wall,
            offsetFt,
            widthFt,
            heightFt: act.heightFt || (act.kind === 'door' ? 7 : 4.5),
            sillHeightFt: act.sillHeightFt ?? (act.kind === 'window' ? 3 : 0),
            frameFinish: act.frameFinish || 'teak',
            swingDir: act.leafStyle === 'arch' || act.leafStyle === 'pocket' || act.leafStyle === 'sliding' ? 'sliding' : 'in',
            hingeSide: 'right',
            code: act.leafStyle === 'arch' ? 'AR' : act.kind === 'door' ? 'D' : 'W',
            source: 'manual',
          },
        ];
        appliedLabels.push(`${act.leafStyle || act.kind} ${widthFt.toFixed(1)}' on ${target.name} ${act.wall}`);
      }
    } else if (act.type === 'add_furniture') {
      const target = findRoom(act.roomId, act.roomNameHint);
      if (target) {
        const w = Math.max(1, Math.min(target.width - 0.5, act.widthFt || 4));
        const d = Math.max(1, Math.min(target.height - 0.5, act.depthFt || 3));
        let lx = target.width / 2 - w / 2;
        let ly = target.height / 2 - d / 2;
        if (act.corner === 'NW') { lx = 0.8; ly = 0.8; }
        else if (act.corner === 'NE') { lx = Math.max(0.5, target.width - w - 0.8); ly = 0.8; }
        else if (act.corner === 'SW') { lx = 0.8; ly = Math.max(0.5, target.height - d - 0.8); }
        else if (act.corner === 'SE') { lx = Math.max(0.5, target.width - w - 0.8); ly = Math.max(0.5, target.height - d - 0.8); }
        if (typeof act.x === 'number') lx = Math.max(0.2, Math.min(target.width - w - 0.2, act.x));
        if (typeof act.y === 'number') ly = Math.max(0.2, Math.min(target.height - d - 0.2, act.y));

        const item: FurnitureBlock = {
          id: `furn_ai_${stamp}`,
          catalogId: `custom_ai_${act.category}`,
          name: act.name,
          category: act.category,
          shape: act.shape || 'rect',
          x: Number(lx.toFixed(2)),
          y: Number(ly.toFixed(2)),
          width: Number(w.toFixed(2)),
          depth: Number(d.toFixed(2)),
          heightFt: act.heightFt || 2.5,
          colorHex: act.colorHex || '#8D6E49',
          rotationDeg: act.rotationDeg || 0,
          source: 'manual',
          areaSqFt: Number((w * d).toFixed(1)),
        };
        target.furniture = [...(target.furniture || []), item];
        appliedLabels.push(`${act.name} in ${target.name}`);
      }
    } else if (act.type === 'add_staircase') {
      staircases.push({
        id: `stair_ai_${stamp}`,
        label: act.label || 'Staircase',
        kind: act.kind || 'straight',
        x: Number(act.x.toFixed(2)),
        y: Number(act.y.toFixed(2)),
        widthFt: act.widthFt || 3.5,
        totalRiseFt: act.totalRiseFt || 10,
        riserIn: 7,
        treadIn: 10.5,
        rotationDeg: act.rotationDeg || 0,
        turnDir: act.turnDir || 'clockwise',
        handrailSide: 'both',
      });
      appliedLabels.push(`${act.kind} staircase`);
    } else if (act.type === 'add_column') {
      columns.push({
        id: `col_ai_${stamp}`,
        code: act.code || `C${columns.length + 1}`,
        x: Number(act.x.toFixed(2)),
        y: Number(act.y.toFixed(2)),
        widthFt: act.widthFt || 1.0,
        depthFt: act.depthFt || 1.0,
        shape: act.shape || 'rect',
        heightFt: 10,
        isLocked: false,
      });
      appliedLabels.push(`Column ${act.code || `C${columns.length}`}`);
    } else if (act.type === 'add_callout') {
      callouts.push({
        id: `call_ai_${stamp}`,
        anchor: { x: Number(act.anchorX.toFixed(2)), y: Number(act.anchorY.toFixed(2)) },
        elbow: { x: Number((act.anchorX + 3.2).toFixed(2)), y: Number((act.anchorY - 2.6).toFixed(2)) },
        text: act.text,
        category: act.category || 'note',
      });
      appliedLabels.push(`Callout "${act.text.slice(0, 22)}"`);
    }
  }

  return {
    nextFloor: {
      ...floor,
      rooms,
      walls,
      columns,
      staircases,
      callouts,
    },
    appliedLabels,
  };
}

// ============================================================================
// BUILT-IN BESPOKE FURNITURE TEMPLATES
// ============================================================================

export const DEFAULT_STUDIO_FURNITURE_TEMPLATES: CustomFurnitureTemplate[] = [
  {
    id: 'tpl_round_teak_dining',
    name: 'Circular Teak Dining (4-Seat)',
    category: 'dining',
    shape: 'circle',
    widthFt: 4.5,
    depthFt: 4.5,
    heightFt: 2.5,
    seatHeightFt: 1.5,
    clearanceFrontFt: 2.5,
    finishHex: '#8E623A',
    materialLabel: 'Burma Teak',
    vastuRule: 'Ideal in NW / W / E dining zone',
    isBuiltIn: true,
  },
  {
    id: 'tpl_l_sectional_sofa',
    name: 'Atelier L-Sectional Sofa',
    category: 'living',
    shape: 'l_shape',
    widthFt: 9.0,
    depthFt: 6.0,
    heightFt: 2.8,
    seatHeightFt: 1.4,
    clearanceFrontFt: 3.0,
    finishHex: '#516A5B',
    materialLabel: 'Bouclé & Brass',
    vastuRule: 'Anchor along S / W wall facing N or E',
    isBuiltIn: true,
  },
  {
    id: 'tpl_rounded_pooja_mandap',
    name: 'Arch-Niche Pooja Mandap',
    category: 'pooja',
    shape: 'rounded',
    widthFt: 4.0,
    depthFt: 2.0,
    heightFt: 7.0,
    clearanceFrontFt: 3.0,
    finishHex: '#DFC078',
    materialLabel: 'Carved Makrana & Teak',
    vastuRule: 'Place in NE Ishanya facing East or North',
    isBuiltIn: true,
  },
  {
    id: 'tpl_island_counter',
    name: 'Kitchen Waterfall Island',
    category: 'kitchen',
    shape: 'rounded',
    widthFt: 7.0,
    depthFt: 3.2,
    heightFt: 3.0,
    clearanceFrontFt: 3.5,
    finishHex: '#D5D0C5',
    materialLabel: 'Quartzite & Walnut',
    vastuRule: 'Keep 3.5 ft clear aisle around stove triangle',
    isBuiltIn: true,
  },
  {
    id: 'tpl_exec_desk_curved',
    name: 'Executive Curved Desk',
    category: 'office',
    shape: 'rounded',
    widthFt: 6.0,
    depthFt: 2.8,
    heightFt: 2.5,
    clearanceFrontFt: 3.0,
    finishHex: '#634935',
    materialLabel: 'Smoked Oak & Brass',
    vastuRule: 'Solid S/W backing; face North or East',
    isBuiltIn: true,
  },
];

// ============================================================================
// WALL-HOSTED OPENING CUT SNAP SOLVER
// ============================================================================

export interface WallCutTarget {
  targetKind: 'room_edge';
  roomId: string;
  roomName: string;
  wall: 'N' | 'E' | 'S' | 'W';
  wallLenFt: number;
  offsetFt: number;
  startDistFt: number;
  endDistFt: number;
  worldPt: Point2D;
  angleDeg: number;
  distFt: number;
}

export function findNearestWallCutTarget(
  cursor: Point2D,
  floor: FloorPlan,
  openingWidthFt = 3.5,
  maxDistFt = 2.6
): WallCutTarget | null {
  let best: WallCutTarget | null = null;
  const halfW = openingWidthFt / 2;

  for (const r of floor.rooms || []) {
    const edges: Array<{
      wall: 'N' | 'E' | 'S' | 'W';
      a: Point2D;
      b: Point2D;
      len: number;
      angleDeg: number;
    }> = [
      { wall: 'N', a: { x: r.x, y: r.y }, b: { x: r.x + r.width, y: r.y }, len: r.width, angleDeg: 0 },
      { wall: 'S', a: { x: r.x, y: r.y + r.height }, b: { x: r.x + r.width, y: r.y + r.height }, len: r.width, angleDeg: 0 },
      { wall: 'W', a: { x: r.x, y: r.y }, b: { x: r.x, y: r.y + r.height }, len: r.height, angleDeg: 90 },
      { wall: 'E', a: { x: r.x + r.width, y: r.y }, b: { x: r.x + r.width, y: r.y + r.height }, len: r.height, angleDeg: 90 },
    ];

    for (const edge of edges) {
      if (edge.len < Math.max(2.0, openingWidthFt * 0.6)) continue;
      const { pt, t } = closestPointOnSegment(cursor, edge.a, edge.b);
      const dist = Math.hypot(cursor.x - pt.x, cursor.y - pt.y);
      if (dist > maxDistFt) continue;
      if (best && dist >= best.distFt) continue;
      const rawOffset = t * edge.len;
      const minCenter = Math.min(edge.len / 2, halfW + 0.25);
      const maxCenter = Math.max(edge.len / 2, edge.len - halfW - 0.25);
      const offsetFt = Number(Math.max(minCenter, Math.min(maxCenter, rawOffset)).toFixed(2));
      const clampedT = edge.len > 0 ? offsetFt / edge.len : 0.5;
      best = {
        targetKind: 'room_edge',
        roomId: r.id,
        roomName: r.name,
        wall: edge.wall,
        wallLenFt: edge.len,
        offsetFt,
        startDistFt: Number(Math.max(0, offsetFt - halfW).toFixed(2)),
        endDistFt: Number(Math.max(0, edge.len - (offsetFt + halfW)).toFixed(2)),
        worldPt: {
          x: Number((edge.a.x + (edge.b.x - edge.a.x) * clampedT).toFixed(2)),
          y: Number((edge.a.y + (edge.b.y - edge.a.y) * clampedT).toFixed(2)),
        },
        angleDeg: edge.angleDeg,
        distFt: dist,
      };
    }
  }
  return best;
}

// ============================================================================
// CUSTOM POLYGON ROOM EDITOR: VERTEX, FILLET & CHAMFER
// ============================================================================

export function getRoomPolygonPoints(room: RoomEntity): Point2D[] {
  if (room.polygon && room.polygon.length >= 3) {
    return room.polygon.map((p) => ({ x: p.x, y: p.y }));
  }
  return [
    { x: room.x, y: room.y },
    { x: room.x + room.width, y: room.y },
    { x: room.x + room.width, y: room.y + room.height },
    { x: room.x, y: room.y + room.height },
  ];
}

export function computePolygonAreaFt(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Number((Math.abs(sum) / 2).toFixed(1));
}

export function syncRoomBoundsFromPolygon(room: RoomEntity, pts: Point2D[]): RoomEntity {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    ...room,
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number(Math.max(2, maxX - minX).toFixed(2)),
    height: Number(Math.max(2, maxY - minY).toFixed(2)),
    polygon: pts.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
    areaSqFt: computePolygonAreaFt(pts),
  };
}

export function applyPolygonChamfer(pts: Point2D[], vertexIdx: number, distFt: number): Point2D[] {
  const n = pts.length;
  if (n < 3 || vertexIdx < 0 || vertexIdx >= n) return pts;
  const prev = pts[(vertexIdx - 1 + n) % n];
  const curr = pts[vertexIdx];
  const next = pts[(vertexIdx + 1) % n];

  const v1x = prev.x - curr.x;
  const v1y = prev.y - curr.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 0.4 || len2 < 0.4) return pts;

  const d = Math.max(0.25, Math.min(distFt, len1 * 0.45, len2 * 0.45));
  const pA = { x: Number((curr.x + (v1x / len1) * d).toFixed(2)), y: Number((curr.y + (v1y / len1) * d).toFixed(2)) };
  const pB = { x: Number((curr.x + (v2x / len2) * d).toFixed(2)), y: Number((curr.y + (v2y / len2) * d).toFixed(2)) };

  return [...pts.slice(0, vertexIdx), pA, pB, ...pts.slice(vertexIdx + 1)];
}

export function applyPolygonFillet(
  pts: Point2D[],
  vertexIdx: number,
  radiusFt: number,
  arcSteps = 5
): Point2D[] {
  const n = pts.length;
  if (n < 3 || vertexIdx < 0 || vertexIdx >= n) return pts;
  const prev = pts[(vertexIdx - 1 + n) % n];
  const curr = pts[vertexIdx];
  const next = pts[(vertexIdx + 1) % n];

  const v1x = prev.x - curr.x;
  const v1y = prev.y - curr.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 0.4 || len2 < 0.4) return pts;

  const u1x = v1x / len1;
  const u1y = v1y / len1;
  const u2x = v2x / len2;
  const u2y = v2y / len2;
  const dot = Math.max(-0.98, Math.min(0.98, u1x * u2x + u1y * u2y));
  const halfAngle = Math.acos(dot) / 2;
  if (halfAngle < 0.1 || halfAngle > Math.PI / 2 - 0.05) {
    return applyPolygonChamfer(pts, vertexIdx, radiusFt);
  }
  const tanHalf = Math.tan(halfAngle);
  const maxTangentDist = Math.min(len1 * 0.45, len2 * 0.45);
  const tangentDist = Math.min(radiusFt / Math.max(0.1, tanHalf), maxTangentDist);
  const pA = { x: curr.x + u1x * tangentDist, y: curr.y + u1y * tangentDist };
  const pB = { x: curr.x + u2x * tangentDist, y: curr.y + u2y * tangentDist };

  const arcPts: Point2D[] = [];
  for (let i = 0; i <= arcSteps; i++) {
    const t = i / arcSteps;
    const omt = 1 - t;
    // Quadratic Bezier tangent curve gives smooth, watertight architectural arc fillet
    arcPts.push({
      x: Number((omt * omt * pA.x + 2 * omt * t * curr.x + t * t * pB.x).toFixed(2)),
      y: Number((omt * omt * pA.y + 2 * omt * t * curr.y + t * t * pB.y).toFixed(2)),
    });
  }
  return [...pts.slice(0, vertexIdx), ...arcPts, ...pts.slice(vertexIdx + 1)];
}

// ============================================================================
// MULTI-SELECT MARQUEE, COPY, PASTE, MIRROR & DELETE
// ============================================================================

export interface CadMultiSelection {
  roomIds: string[];
  wallIds: string[];
  stairIds: string[];
  columnIds: string[];
  calloutIds: string[];
}

export const EMPTY_SELECTION: CadMultiSelection = {
  roomIds: [],
  wallIds: [],
  stairIds: [],
  columnIds: [],
  calloutIds: [],
};

export interface CadClipboardPayload {
  rooms: RoomEntity[];
  walls: StructuralWallEntity[];
  staircases: StaircaseEntity[];
  columns: StructuralColumnEntity[];
  callouts: NonNullable<FloorPlan['callouts']>;
}

export function getSelectionCount(sel: CadMultiSelection): number {
  return sel.roomIds.length + sel.wallIds.length + sel.stairIds.length + sel.columnIds.length + sel.calloutIds.length;
}

export function selectEntitiesInMarquee(
  floor: FloorPlan,
  p1: Point2D,
  p2: Point2D
): CadMultiSelection {
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);
  const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;

  return {
    roomIds: (floor.rooms || [])
      .filter((r) => inside(r.x + r.width / 2, r.y + r.height / 2) || (r.x >= minX && r.x + r.width <= maxX && r.y >= minY && r.y + r.height <= maxY))
      .map((r) => r.id),
    wallIds: (floor.walls || [])
      .filter((w) => inside((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2))
      .map((w) => w.id),
    stairIds: (floor.staircases || [])
      .filter((s) => {
        const sp = computeStaircaseSpec(s);
        return inside(s.x + sp.footprintWidthFt / 2, s.y + sp.footprintDepthFt / 2);
      })
      .map((s) => s.id),
    columnIds: (floor.columns || []).filter((c) => inside(c.x, c.y)).map((c) => c.id),
    calloutIds: (floor.callouts || []).filter((c) => inside(c.anchor.x, c.anchor.y)).map((c) => c.id),
  };
}

export function copySelectionFromFloor(floor: FloorPlan, sel: CadMultiSelection): CadClipboardPayload {
  return {
    rooms: JSON.parse(JSON.stringify((floor.rooms || []).filter((r) => sel.roomIds.includes(r.id)))),
    walls: JSON.parse(JSON.stringify((floor.walls || []).filter((w) => sel.wallIds.includes(w.id)))),
    staircases: JSON.parse(JSON.stringify((floor.staircases || []).filter((s) => sel.stairIds.includes(s.id)))),
    columns: JSON.parse(JSON.stringify((floor.columns || []).filter((c) => sel.columnIds.includes(c.id)))),
    callouts: JSON.parse(JSON.stringify((floor.callouts || []).filter((c) => sel.calloutIds.includes(c.id)))),
  };
}

export function pasteClipboardIntoFloor(
  floor: FloorPlan,
  clip: CadClipboardPayload,
  offsetFt = 2.0
): { nextFloor: FloorPlan; newSelection: CadMultiSelection } {
  const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const newRooms = clip.rooms.map((r, i) => ({
    ...r,
    id: `rm_cp_${stamp}_${i}`,
    name: `${r.name} Copy`,
    x: Number((r.x + offsetFt).toFixed(2)),
    y: Number((r.y + offsetFt).toFixed(2)),
    polygon: r.polygon ? r.polygon.map((p) => ({ x: Number((p.x + offsetFt).toFixed(2)), y: Number((p.y + offsetFt).toFixed(2)) })) : undefined,
    openings: (r.openings || []).map((o, j) => ({ ...o, id: `op_cp_${stamp}_${i}_${j}`, linkedOpeningId: undefined, pairedRoomId: undefined })),
    furniture: (r.furniture || []).map((f, j) => ({ ...f, id: `fn_cp_${stamp}_${i}_${j}` })),
  }));
  const newWalls = clip.walls.map((w, i) => ({
    ...w,
    id: `wl_cp_${stamp}_${i}`,
    x1: Number((w.x1 + offsetFt).toFixed(2)),
    y1: Number((w.y1 + offsetFt).toFixed(2)),
    x2: Number((w.x2 + offsetFt).toFixed(2)),
    y2: Number((w.y2 + offsetFt).toFixed(2)),
    arcMid: w.arcMid ? { x: Number((w.arcMid.x + offsetFt).toFixed(2)), y: Number((w.arcMid.y + offsetFt).toFixed(2)) } : undefined,
  }));
  const newStairs = clip.staircases.map((s, i) => ({
    ...s,
    id: `st_cp_${stamp}_${i}`,
    x: Number((s.x + offsetFt).toFixed(2)),
    y: Number((s.y + offsetFt).toFixed(2)),
  }));
  const newCols = clip.columns.map((c, i) => ({
    ...c,
    id: `cl_cp_${stamp}_${i}`,
    code: `${c.code}′`,
    x: Number((c.x + offsetFt).toFixed(2)),
    y: Number((c.y + offsetFt).toFixed(2)),
  }));
  const newCalls = clip.callouts.map((c, i) => ({
    ...c,
    id: `ca_cp_${stamp}_${i}`,
    anchor: { x: Number((c.anchor.x + offsetFt).toFixed(2)), y: Number((c.anchor.y + offsetFt).toFixed(2)) },
    elbow: { x: Number((c.elbow.x + offsetFt).toFixed(2)), y: Number((c.elbow.y + offsetFt).toFixed(2)) },
  }));

  return {
    nextFloor: {
      ...floor,
      rooms: [...(floor.rooms || []), ...newRooms],
      walls: [...(floor.walls || []), ...newWalls],
      staircases: [...(floor.staircases || []), ...newStairs],
      columns: [...(floor.columns || []), ...newCols],
      callouts: [...(floor.callouts || []), ...newCalls],
    },
    newSelection: {
      roomIds: newRooms.map((r) => r.id),
      wallIds: newWalls.map((w) => w.id),
      stairIds: newStairs.map((s) => s.id),
      columnIds: newCols.map((c) => c.id),
      calloutIds: newCalls.map((c) => c.id),
    },
  };
}

export function moveSelectionInFloor(
  floor: FloorPlan,
  sel: CadMultiSelection,
  dx: number,
  dy: number
): FloorPlan {
  return {
    ...floor,
    rooms: (floor.rooms || []).map((r) =>
      sel.roomIds.includes(r.id)
        ? {
            ...r,
            x: Number((r.x + dx).toFixed(2)),
            y: Number((r.y + dy).toFixed(2)),
            polygon: r.polygon ? r.polygon.map((p) => ({ x: Number((p.x + dx).toFixed(2)), y: Number((p.y + dy).toFixed(2)) })) : undefined,
          }
        : r
    ),
    walls: (floor.walls || []).map((w) =>
      sel.wallIds.includes(w.id)
        ? {
            ...w,
            x1: Number((w.x1 + dx).toFixed(2)),
            y1: Number((w.y1 + dy).toFixed(2)),
            x2: Number((w.x2 + dx).toFixed(2)),
            y2: Number((w.y2 + dy).toFixed(2)),
            arcMid: w.arcMid ? { x: Number((w.arcMid.x + dx).toFixed(2)), y: Number((w.arcMid.y + dy).toFixed(2)) } : undefined,
          }
        : w
    ),
    staircases: (floor.staircases || []).map((s) =>
      sel.stairIds.includes(s.id) ? { ...s, x: Number((s.x + dx).toFixed(2)), y: Number((s.y + dy).toFixed(2)) } : s
    ),
    columns: (floor.columns || []).map((c) =>
      sel.columnIds.includes(c.id) ? { ...c, x: Number((c.x + dx).toFixed(2)), y: Number((c.y + dy).toFixed(2)) } : c
    ),
    callouts: (floor.callouts || []).map((c) =>
      sel.calloutIds.includes(c.id)
        ? {
            ...c,
            anchor: { x: Number((c.anchor.x + dx).toFixed(2)), y: Number((c.anchor.y + dy).toFixed(2)) },
            elbow: { x: Number((c.elbow.x + dx).toFixed(2)), y: Number((c.elbow.y + dy).toFixed(2)) },
          }
        : c
    ),
  };
}

export function mirrorSelectionInFloor(
  floor: FloorPlan,
  sel: CadMultiSelection,
  axis: 'H' | 'V'
): FloorPlan {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of floor.rooms || []) {
    if (!sel.roomIds.includes(r.id)) continue;
    xs.push(r.x, r.x + r.width);
    ys.push(r.y, r.y + r.height);
  }
  for (const w of floor.walls || []) {
    if (!sel.wallIds.includes(w.id)) continue;
    xs.push(w.x1, w.x2);
    ys.push(w.y1, w.y2);
  }
  for (const s of floor.staircases || []) {
    if (!sel.stairIds.includes(s.id)) continue;
    const sp = computeStaircaseSpec(s);
    xs.push(s.x, s.x + sp.footprintWidthFt);
    ys.push(s.y, s.y + sp.footprintDepthFt);
  }
  for (const c of floor.columns || []) {
    if (!sel.columnIds.includes(c.id)) continue;
    xs.push(c.x);
    ys.push(c.y);
  }
  if (xs.length === 0) return floor;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const mx = (x: number) => (axis === 'H' ? Number((2 * cx - x).toFixed(2)) : x);
  const my = (y: number) => (axis === 'V' ? Number((2 * cy - y).toFixed(2)) : y);

  return {
    ...floor,
    rooms: (floor.rooms || []).map((r) => {
      if (!sel.roomIds.includes(r.id)) return r;
      const nx = axis === 'H' ? mx(r.x + r.width) : r.x;
      const ny = axis === 'V' ? my(r.y + r.height) : r.y;
      return {
        ...r,
        x: nx,
        y: ny,
        polygon: r.polygon ? r.polygon.map((p) => ({ x: mx(p.x), y: my(p.y) })) : undefined,
        openings: (r.openings || []).map((o) => {
          if (axis === 'H' && (o.wall === 'E' || o.wall === 'W')) return { ...o, wall: o.wall === 'E' ? 'W' : 'E' };
          if (axis === 'V' && (o.wall === 'N' || o.wall === 'S')) return { ...o, wall: o.wall === 'N' ? 'S' : 'N' };
          return o;
        }),
      };
    }),
    walls: (floor.walls || []).map((w) =>
      sel.wallIds.includes(w.id)
        ? {
            ...w,
            x1: mx(w.x1),
            y1: my(w.y1),
            x2: mx(w.x2),
            y2: my(w.y2),
            arcMid: w.arcMid ? { x: mx(w.arcMid.x), y: my(w.arcMid.y) } : undefined,
          }
        : w
    ),
    staircases: (floor.staircases || []).map((s) => {
      if (!sel.stairIds.includes(s.id)) return s;
      const sp = computeStaircaseSpec(s);
      return {
        ...s,
        x: axis === 'H' ? mx(s.x + sp.footprintWidthFt) : s.x,
        y: axis === 'V' ? my(s.y + sp.footprintDepthFt) : s.y,
        turnDir: s.turnDir === 'clockwise' ? 'anticlockwise' : 'clockwise',
      };
    }),
    columns: (floor.columns || []).map((c) =>
      sel.columnIds.includes(c.id) ? { ...c, x: mx(c.x), y: my(c.y) } : c
    ),
    callouts: (floor.callouts || []).map((c) =>
      sel.calloutIds.includes(c.id)
        ? { ...c, anchor: { x: mx(c.anchor.x), y: my(c.anchor.y) }, elbow: { x: mx(c.elbow.x), y: my(c.elbow.y) } }
        : c
    ),
  };
}

export function deleteSelectionFromFloor(floor: FloorPlan, sel: CadMultiSelection): FloorPlan {
  return {
    ...floor,
    rooms: (floor.rooms || []).filter((r) => !sel.roomIds.includes(r.id)),
    walls: (floor.walls || []).filter((w) => !sel.wallIds.includes(w.id)),
    staircases: (floor.staircases || []).filter((s) => !sel.stairIds.includes(s.id)),
    columns: (floor.columns || []).filter((c) => !sel.columnIds.includes(c.id)),
    callouts: (floor.callouts || []).filter((c) => !sel.calloutIds.includes(c.id)),
  };
}

