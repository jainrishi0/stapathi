/**
 * Deep Furniture Area, Clearance Collision, Non-Structural Vastu Auto-Solver,
 * and Zero-Demolition Interior Remedy Workbench Engine.
 *
 * Computes exact furniture area footprints, room coverage %, net open walkway area,
 * True-North facing orientations, geometric clashes against locked RCC structural
 * columns / door 90° swing zones / walkway pinch points, and deterministic
 * zero-demolition interior fixes without touching load-bearing walls or wet shafts.
 */

import {
  Direction8,
  FloorPlan,
  FurnitureBlock,
  FurnitureClearanceIssueKind,
  NonStructuralFixOption,
  Point2D,
  ProjectAnalysisReport,
  RoomEntity,
  RoomOpening,
  StructuralColumnEntity,
  StructuralWallEntity,
} from '../types/vastu';
import { normalizeAngle } from './geometryEngine';

export interface FurnitureClearanceConflict {
  furnitureId: string;
  furnitureName: string;
  roomId: string;
  roomName: string;
  kind: FurnitureClearanceIssueKind;
  severity: 'critical' | 'warning';
  detail: string;
}

export interface EnrichedFurnitureMetric {
  id: string;
  name: string;
  category: FurnitureBlock['category'];
  areaSqFt: number;
  facingDirection: Direction8;
  facingIdeal: boolean;
  idealNote: string;
  clearanceIssues: FurnitureClearanceIssueKind[];
}

export interface RoomFurnitureMetrics {
  roomId: string;
  roomName: string;
  roomType: RoomEntity['roomType'];
  grossCarpetSqFt: number;
  totalFurnitureSqFt: number;
  coveragePct: number;
  netWalkwaySqFt: number;
  columnCountInside: number;
  doorSwingSqFt: number;
  items: EnrichedFurnitureMetric[];
  conflicts: FurnitureClearanceConflict[];
  ergonomicScore: number;
}

export interface FloorFurnitureMetrics {
  grossCarpetSqFt: number;
  totalFurnitureSqFt: number;
  coveragePct: number;
  netWalkwaySqFt: number;
  totalItems: number;
  conflictCount: number;
  columnClashCount: number;
  doorClashCount: number;
  walkwayPinchCount: number;
  facingAlignedCount: number;
  facingTotalCount: number;
  overallScore: number;
  rooms: RoomFurnitureMetrics[];
  conflicts: FurnitureClearanceConflict[];
}

export interface FurnitureSolverResult {
  rooms: RoomEntity[];
  beforeMetrics: FloorFurnitureMetrics;
  afterMetrics: FloorFurnitureMetrics;
  movedCount: number;
  rotatedCount: number;
  resolvedConflicts: number;
  summary: string;
}

export interface NonStructuralComparisonSummary {
  zeroDemoScore: number;
  structuralScore: number;
  baselineScore: number;
  zeroDemoCostInr: string;
  structuralCostInr: string;
  zeroDemoDays: string;
  structuralDays: string;
  lockedColumnsCount: number;
  lockedWallsCount: number;
  lockedShaftsCount: number;
  options: NonStructuralFixOption[];
}

interface Rect2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const COMPASS_8_ORDER: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function computePolygonAreaSqFt(poly?: Point2D[], fallbackW = 0, fallbackH = 0): number {
  if (!poly || poly.length < 3) return Number(Math.max(0, fallbackW * fallbackH).toFixed(2));
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.y - b.x * a.y;
  }
  const absArea = Math.abs(area) * 0.5;
  return Number((absArea > 1 ? absArea : fallbackW * fallbackH).toFixed(2));
}

export function getFurnitureEffectiveSize(item: FurnitureBlock): { effW: number; effD: number } {
  const rot = normalizeAngle(item.rotationDeg || 0);
  const rotated90 = (rot >= 45 && rot < 135) || (rot >= 225 && rot < 315);
  return {
    effW: rotated90 ? item.depth : item.width,
    effD: rotated90 ? item.width : item.depth,
  };
}

export function getFurnitureWorldRect(room: RoomEntity, item: FurnitureBlock): Rect2D {
  const { effW, effD } = getFurnitureEffectiveSize(item);
  const x1 = room.x + item.x;
  const y1 = room.y + item.y;
  return { x1, y1, x2: x1 + effW, y2: y1 + effD };
}

function rectsOverlap(a: Rect2D, b: Rect2D, margin = 0): boolean {
  return (
    a.x1 < b.x2 + margin &&
    a.x2 > b.x1 - margin &&
    a.y1 < b.y2 + margin &&
    a.y2 > b.y1 - margin
  );
}

/**
 * Converts a furniture block's local plan rotation (0° = facing North / top of plan)
 * into a True-North 8-way compass facing direction.
 */
export function getFurnitureTrueFacingDirection(
  rotationDeg: number,
  northAngleDeg: number
): Direction8 {
  // rotationDeg 0 => facing screen-top (plan N). True North is rotated by northAngleDeg clockwise from screen-top.
  const trueAz = normalizeAngle((rotationDeg || 0) - northAngleDeg);
  const idx = Math.round(trueAz / 45) % 8;
  return COMPASS_8_ORDER[idx];
}

/**
 * Evaluates whether a furniture item's True-North facing/head direction is Vastu-compliant.
 */
export function evaluateFurnitureVastuOrientation(
  item: FurnitureBlock,
  facing: Direction8
): { ideal: boolean; preferred: Direction8[]; note: string } {
  const n = `${item.name} ${item.catalogId}`.toLowerCase();
  if (item.category === 'bedroom' || /bed/.test(n)) {
    // For beds, rotationDeg encodes head-wall direction or sleeping orientation; South/East head is optimal
    const preferred: Direction8[] = ['S', 'E', 'SE', 'SW'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal
        ? `Head aligned ${facing} (restful magnetic polarity)`
        : `Avoid North head (${facing}); rotate bed head to South or East`,
    };
  }
  if (/stove|hob|cook|burner|range/.test(n)) {
    const preferred: Direction8[] = ['E', 'SE'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `Cook faces ${facing} (Agni compliant)` : `Rotate hob so cook faces East (currently ${facing})`,
    };
  }
  if (item.category === 'pooja' || /mandir|pooja|altar|temple/.test(n)) {
    const preferred: Direction8[] = ['E', 'N', 'NE'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `Mandir aligned ${facing} (Ishanya/East)` : `Face Mandir East or North (currently ${facing})`,
    };
  }
  if (/safe|locker|vault|cash/.test(n)) {
    const preferred: Direction8[] = ['N', 'E', 'NE'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `Safe opens ${facing} (Kuber North)` : `Place safe on South wall opening North (currently ${facing})`,
    };
  }
  if (item.category === 'office' || /desk|study|workstation|exec/.test(n)) {
    const preferred: Direction8[] = ['N', 'E', 'NE'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `Desk faces ${facing} (clarity & focus)` : `Orient desk facing North or East (currently ${facing})`,
    };
  }
  if (/wc|toilet|commode/.test(n)) {
    const preferred: Direction8[] = ['N', 'S'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `WC aligned N–S axis (${facing})` : `Align WC along North–South axis (currently ${facing})`,
    };
  }
  if (item.category === 'living' || /sofa|couch|lounge/.test(n)) {
    const preferred: Direction8[] = ['N', 'E', 'NE'];
    const ideal = preferred.includes(facing);
    return {
      ideal,
      preferred,
      note: ideal ? `Seating faces ${facing} (backed by S/W)` : `Anchor sofa on South/West wall facing North/East`,
    };
  }
  return {
    ideal: true,
    preferred: ['N', 'E', 'S', 'W'],
    note: `Oriented ${facing}`,
  };
}

/**
 * Returns the world-space door swing clearance box for every inward/double door on a room.
 */
export function getRoomDoorSwingZones(room: RoomEntity): Array<{ opening: RoomOpening; rect: Rect2D; areaSqFt: number }> {
  const openings: RoomOpening[] =
    room.openings && room.openings.length > 0
      ? room.openings
      : room.doorWall
      ? [
          {
            id: `${room.id}_default_door`,
            kind: 'door',
            wall: room.doorWall,
            offsetFt:
              room.doorWall === 'N' || room.doorWall === 'S'
                ? Math.max(1.5, room.width * 0.25)
                : Math.max(1.5, room.height * 0.25),
            widthFt: 3.0,
            swingDir: 'in',
            source: 'inferred',
          },
        ]
      : [];

  const zones: Array<{ opening: RoomOpening; rect: Rect2D; areaSqFt: number }> = [];
  for (const op of openings) {
    if (op.kind !== 'door') continue;
    if (op.swingDir === 'out' || op.swingDir === 'sliding' || op.leafStyle === 'sliding') {
      // Still keep a 2.0 ft approach clearance inside the room
      const approach = 2.0;
      const w = Math.max(2.2, op.widthFt || 3.0);
      const half = w / 2;
      let rect: Rect2D;
      if (op.wall === 'N') rect = { x1: room.x + op.offsetFt - half, y1: room.y, x2: room.x + op.offsetFt + half, y2: room.y + approach };
      else if (op.wall === 'S') rect = { x1: room.x + op.offsetFt - half, y1: room.y + room.height - approach, x2: room.x + op.offsetFt + half, y2: room.y + room.height };
      else if (op.wall === 'W') rect = { x1: room.x, y1: room.y + op.offsetFt - half, x2: room.x + approach, y2: room.y + op.offsetFt + half };
      else rect = { x1: room.x + room.width - approach, y1: room.y + op.offsetFt - half, x2: room.x + room.width, y2: room.y + op.offsetFt + half };
      zones.push({ opening: op, rect, areaSqFt: Number((w * approach).toFixed(2)) });
      continue;
    }

    const w = Math.max(2.4, op.widthFt || 3.0);
    const swingDepth = op.leafStyle === 'double' || op.leafStyle === 'french' ? w * 0.55 : Math.min(w, 3.6);
    const half = w / 2;
    let rect: Rect2D;
    if (op.wall === 'N') {
      rect = { x1: room.x + op.offsetFt - half, y1: room.y, x2: room.x + op.offsetFt + half, y2: room.y + swingDepth };
    } else if (op.wall === 'S') {
      rect = { x1: room.x + op.offsetFt - half, y1: room.y + room.height - swingDepth, x2: room.x + op.offsetFt + half, y2: room.y + room.height };
    } else if (op.wall === 'W') {
      rect = { x1: room.x, y1: room.y + op.offsetFt - half, x2: room.x + swingDepth, y2: room.y + op.offsetFt + half };
    } else {
      rect = { x1: room.x + room.width - swingDepth, y1: room.y + op.offsetFt - half, x2: room.x + room.width, y2: room.y + op.offsetFt + half };
    }
    const quarterCircleArea =
      op.leafStyle === 'double' || op.leafStyle === 'french'
        ? (Math.PI * (w / 2) * (w / 2)) / 2
        : (Math.PI * swingDepth * swingDepth) / 4;
    zones.push({ opening: op, rect, areaSqFt: Number(quarterCircleArea.toFixed(2)) });
  }
  return zones;
}

function getColumnsTouchingRoom(room: RoomEntity, columns: StructuralColumnEntity[]): Array<{ col: StructuralColumnEntity; rect: Rect2D }> {
  const roomRect: Rect2D = { x1: room.x, y1: room.y, x2: room.x + room.width, y2: room.y + room.height };
  const result: Array<{ col: StructuralColumnEntity; rect: Rect2D }> = [];
  for (const col of columns) {
    const hw = Math.max(0.35, col.widthFt / 2);
    const hd = Math.max(0.35, col.depthFt / 2);
    const rect: Rect2D = { x1: col.x - hw, y1: col.y - hd, x2: col.x + hw, y2: col.y + hd };
    if (rectsOverlap(roomRect, rect, 0.15)) {
      result.push({ col, rect });
    }
  }
  return result;
}

/**
 * Computes exact furniture areas, room coverage %, net open walkway area,
 * True-North facing orientation checks, and geometric clearance conflicts.
 */
export function computeFloorFurnitureMetrics(
  floor: FloorPlan,
  northAngleDeg: number
): FloorFurnitureMetrics {
  const columns = floor.columns || [];
  const allConflicts: FurnitureClearanceConflict[] = [];
  let grossCarpetSqFt = 0;
  let totalFurnitureSqFt = 0;
  let totalItems = 0;
  let facingAlignedCount = 0;
  let facingTotalCount = 0;

  const roomMetrics: RoomFurnitureMetrics[] = (floor.rooms || []).map((room) => {
    const roomArea = computePolygonAreaSqFt(room.polygon, room.width, room.height);
    grossCarpetSqFt += roomArea;

    const furnList = room.furniture || [];
    const swingZones = getRoomDoorSwingZones(room);
    const roomColumns = getColumnsTouchingRoom(room, columns);
    const doorSwingSqFt = Number(swingZones.reduce((a, z) => a + z.areaSqFt, 0).toFixed(1));

    const worldRects = furnList.map((f) => ({ item: f, rect: getFurnitureWorldRect(room, f) }));
    let roomFurnArea = 0;
    const roomConflicts: FurnitureClearanceConflict[] = [];
    const enrichedItems: EnrichedFurnitureMetric[] = [];

    for (let i = 0; i < worldRects.length; i++) {
      const { item, rect } = worldRects[i];
      const itemArea = Number((item.areaSqFt ?? item.width * item.depth).toFixed(2));
      roomFurnArea += itemArea;
      totalItems++;

      const facing = getFurnitureTrueFacingDirection(item.rotationDeg || 0, northAngleDeg);
      const orient = evaluateFurnitureVastuOrientation(item, facing);
      facingTotalCount++;
      if (orient.ideal) facingAlignedCount++;

      const issues: FurnitureClearanceIssueKind[] = [];

      // 1. RCC Column overlap check
      for (const { col, rect: colRect } of roomColumns) {
        if (rectsOverlap(rect, colRect, -0.05)) {
          if (!issues.includes('column_overlap')) issues.push('column_overlap');
          roomConflicts.push({
            furnitureId: item.id,
            furnitureName: item.name,
            roomId: room.id,
            roomName: room.name,
            kind: 'column_overlap',
            severity: 'critical',
            detail: `${item.name} overlaps locked RCC column ${col.code} (${col.widthFt}×${col.depthFt} ft).`,
          });
        }
      }

      // 2. Door swing arc / approach clearance check
      for (const z of swingZones) {
        if (rectsOverlap(rect, z.rect, -0.1)) {
          if (!issues.includes('door_swing_blocked')) issues.push('door_swing_blocked');
          roomConflicts.push({
            furnitureId: item.id,
            furnitureName: item.name,
            roomId: room.id,
            roomName: room.name,
            kind: 'door_swing_blocked',
            severity: 'critical',
            detail: `${item.name} obstructs ${z.opening.code || 'door'} (${z.opening.widthFt} ft) swing clearance on ${z.opening.wall} wall.`,
          });
        }
      }

      // 3. Pairwise furniture overlap & 2.2 ft walkway pinch check
      for (let j = i + 1; j < worldRects.length; j++) {
        const other = worldRects[j];
        if (rectsOverlap(rect, other.rect, -0.08)) {
          if (!issues.includes('furniture_overlap')) issues.push('furniture_overlap');
          roomConflicts.push({
            furnitureId: item.id,
            furnitureName: item.name,
            roomId: room.id,
            roomName: room.name,
            kind: 'furniture_overlap',
            severity: 'critical',
            detail: `${item.name} overlaps ${other.item.name} in ${room.name}.`,
          });
        } else {
          // Check tight walkway pinch between two large pieces (gap > 0.15 ft and < 2.2 ft)
          const dx = Math.max(0, Math.max(rect.x1 - other.rect.x2, other.rect.x1 - rect.x2));
          const dy = Math.max(0, Math.max(rect.y1 - other.rect.y2, other.rect.y1 - rect.y2));
          const gap = Math.hypot(dx, dy);
          const isLargePair =
            itemArea >= 10 &&
            (other.item.width * other.item.depth) >= 10 &&
            !(item.category === 'dining' && other.item.category === 'living');
          if (isLargePair && gap >= 0.45 && gap < 2.15) {
            if (!issues.includes('walkway_pinch')) issues.push('walkway_pinch');
            roomConflicts.push({
              furnitureId: item.id,
              furnitureName: item.name,
              roomId: room.id,
              roomName: room.name,
              kind: 'walkway_pinch',
              severity: 'warning',
              detail: `Tight ${gap.toFixed(1)} ft aisle between ${item.name} and ${other.item.name} (recommended ≥ 2.5 ft).`,
            });
          }
        }
      }

      // 4. Out-of-bounds wall clash
      if (
        rect.x1 < room.x - 0.15 ||
        rect.y1 < room.y - 0.15 ||
        rect.x2 > room.x + room.width + 0.15 ||
        rect.y2 > room.y + room.height + 0.15
      ) {
        if (!issues.includes('out_of_room')) issues.push('out_of_room');
        roomConflicts.push({
          furnitureId: item.id,
          furnitureName: item.name,
          roomId: room.id,
          roomName: room.name,
          kind: 'out_of_room',
          severity: 'warning',
          detail: `${item.name} extends beyond ${room.name} interior wall boundary.`,
        });
      }

      enrichedItems.push({
        id: item.id,
        name: item.name,
        category: item.category,
        areaSqFt: itemArea,
        facingDirection: facing,
        facingIdeal: orient.ideal,
        idealNote: orient.note,
        clearanceIssues: issues,
      });
    }

    totalFurnitureSqFt += roomFurnArea;
    allConflicts.push(...roomConflicts);

    const coveragePct = roomArea > 0 ? Math.min(100, Number(((roomFurnArea / roomArea) * 100).toFixed(1))) : 0;
    const netWalkwaySqFt = Number(Math.max(0, roomArea - roomFurnArea).toFixed(1));

    let roomScore = 92;
    roomScore -= roomConflicts.filter((c) => c.severity === 'critical').length * 14;
    roomScore -= roomConflicts.filter((c) => c.severity === 'warning').length * 6;
    roomScore -= enrichedItems.filter((i) => !i.facingIdeal).length * 7;
    if (coveragePct > 65) roomScore -= 12;
    else if (coveragePct > 52) roomScore -= 5;
    const ergonomicScore = Math.max(20, Math.min(100, Math.round(roomScore)));

    return {
      roomId: room.id,
      roomName: room.name,
      roomType: room.roomType,
      grossCarpetSqFt: Number(roomArea.toFixed(1)),
      totalFurnitureSqFt: Number(roomFurnArea.toFixed(1)),
      coveragePct,
      netWalkwaySqFt,
      columnCountInside: roomColumns.length,
      doorSwingSqFt,
      items: enrichedItems,
      conflicts: roomConflicts,
      ergonomicScore,
    };
  });

  const coveragePct =
    grossCarpetSqFt > 0 ? Math.min(100, Number(((totalFurnitureSqFt / grossCarpetSqFt) * 100).toFixed(1))) : 0;
  const netWalkwaySqFt = Number(Math.max(0, grossCarpetSqFt - totalFurnitureSqFt).toFixed(1));
  const columnClashCount = allConflicts.filter((c) => c.kind === 'column_overlap').length;
  const doorClashCount = allConflicts.filter((c) => c.kind === 'door_swing_blocked').length;
  const walkwayPinchCount = allConflicts.filter((c) => c.kind === 'walkway_pinch').length;

  const overallScore =
    roomMetrics.length > 0
      ? Math.round(roomMetrics.reduce((acc, r) => acc + r.ergonomicScore, 0) / roomMetrics.length)
      : 100;

  return {
    grossCarpetSqFt: Number(grossCarpetSqFt.toFixed(1)),
    totalFurnitureSqFt: Number(totalFurnitureSqFt.toFixed(1)),
    coveragePct,
    netWalkwaySqFt,
    totalItems,
    conflictCount: allConflicts.length,
    columnClashCount,
    doorClashCount,
    walkwayPinchCount,
    facingAlignedCount,
    facingTotalCount,
    overallScore,
    rooms: roomMetrics,
    conflicts: allConflicts,
  };
}

/**
 * Maps a desired True-North direction (e.g. 'S', 'E', 'N') to the nearest 90° local plan rotation.
 */
function desiredTrueDirToPlanRotation(targetDir: Direction8, northAngleDeg: number): number {
  const targetAz = COMPASS_8_ORDER.indexOf(targetDir) * 45;
  const planDeg = normalizeAngle(targetAz + northAngleDeg);
  return (Math.round(planDeg / 90) * 90) % 360;
}

/**
 * One-click deterministic constraint-aware Vastu Furniture Solver.
 * Optimizes unlocked furniture placement & rotation inside every room while strictly
 * avoiding locked RCC columns, door 90° swing arcs, wall boundaries, and overlaps.
 */
export function solveNonStructuralFurnitureLayout(
  floor: FloorPlan,
  northAngleDeg: number
): FurnitureSolverResult {
  const beforeMetrics = computeFloorFurnitureMetrics(floor, northAngleDeg);
  const columns = floor.columns || [];
  let movedCount = 0;
  let rotatedCount = 0;

  const nextRooms: RoomEntity[] = (floor.rooms || []).map((room) => {
    const items = room.furniture || [];
    if (items.length === 0) return room;

    const swingZones = getRoomDoorSwingZones(room);
    const roomColumns = getColumnsTouchingRoom(room, columns);

    // Keep manually locked items anchored first; place largest unlocked items first
    const lockedItems = items.filter((f) => f.manualLocked || f.isFixed);
    const unlockedItems = items
      .filter((f) => !f.manualLocked && !f.isFixed)
      .sort((a, b) => b.width * b.depth - a.width * a.depth);

    const placedRects: Rect2D[] = lockedItems.map((f) => getFurnitureWorldRect(room, f));
    const updatedMap = new Map<string, FurnitureBlock>();
    lockedItems.forEach((f) => updatedMap.set(f.id, f));

    for (const item of unlockedItems) {
      const currentFacing = getFurnitureTrueFacingDirection(item.rotationDeg || 0, northAngleDeg);
      const orientInfo = evaluateFurnitureVastuOrientation(item, currentFacing);

      // Build candidate rotations prioritized by Vastu preference
      const preferredRots = Array.from(
        new Set<number>([
          ...orientInfo.preferred.map((d) => desiredTrueDirToPlanRotation(d, northAngleDeg)),
          normalizeAngle(item.rotationDeg || 0),
          0,
          90,
          180,
          270,
        ])
      );

      let bestCandidate: { x: number; y: number; rot: number; penalty: number } | null = null;
      const step = Math.max(0.5, Math.min(1.0, Math.min(room.width, room.height) / 14));

      for (const rot of preferredRots) {
        const effW = rot === 90 || rot === 270 ? item.depth : item.width;
        const effD = rot === 90 || rot === 270 ? item.width : item.depth;
        if (effW > room.width - 0.2 || effD > room.height - 0.2) continue;

        const facing = getFurnitureTrueFacingDirection(rot, northAngleDeg);
        const facingEval = evaluateFurnitureVastuOrientation(item, facing);
        const baseOrientPenalty = facingEval.ideal ? 0 : 18;

        // Candidate anchor coordinates (perimeter walls + grid samples)
        const xs = new Set<number>([
          0.35,
          Number(Math.max(0.35, room.width - effW - 0.35).toFixed(2)),
          Number(Math.max(0.35, (room.width - effW) / 2).toFixed(2)),
        ]);
        const ys = new Set<number>([
          0.35,
          Number(Math.max(0.35, room.height - effD - 0.35).toFixed(2)),
          Number(Math.max(0.35, (room.height - effD) / 2).toFixed(2)),
        ]);
        for (let gx = 0.4; gx <= room.width - effW - 0.35; gx += step) xs.add(Number(gx.toFixed(2)));
        for (let gy = 0.4; gy <= room.height - effD - 0.35; gy += step) ys.add(Number(gy.toFixed(2)));

        for (const cx of xs) {
          for (const cy of ys) {
            const rect: Rect2D = {
              x1: room.x + cx,
              y1: room.y + cy,
              x2: room.x + cx + effW,
              y2: room.y + cy + effD,
            };

            let penalty = baseOrientPenalty;
            // Heavy penalty for RCC column collision
            for (const { rect: colRect } of roomColumns) {
              if (rectsOverlap(rect, colRect, 0.05)) penalty += 140;
            }
            // Heavy penalty for blocking door swing
            for (const z of swingZones) {
              if (rectsOverlap(rect, z.rect, 0.05)) penalty += 120;
            }
            // Heavy penalty for overlapping already-placed furniture + walkway buffer
            for (const pr of placedRects) {
              if (rectsOverlap(rect, pr, -0.05)) penalty += 160;
              else if (rectsOverlap(rect, pr, 1.4)) penalty += 16;
            }
            // Slight preference for anchoring beds/sofas/wardrobes/desks neatly against a wall
            const againstWall =
              cx <= 0.55 || cy <= 0.55 || cx + effW >= room.width - 0.55 || cy + effD >= room.height - 0.55;
            if (!againstWall && item.category !== 'dining') penalty += 5;

            // Gentle tie-breaker: keep close to original position when scores tie
            const drift = Math.hypot(cx - item.x, cy - item.y);
            penalty += drift * 0.25;

            if (!bestCandidate || penalty < bestCandidate.penalty) {
              bestCandidate = { x: cx, y: cy, rot, penalty };
            }
          }
        }
      }

      if (bestCandidate) {
        const didMove = Math.hypot(bestCandidate.x - item.x, bestCandidate.y - item.y) > 0.2;
        const didRotate = normalizeAngle(bestCandidate.rot) !== normalizeAngle(item.rotationDeg || 0);
        if (didMove) movedCount++;
        if (didRotate) rotatedCount++;

        const nextFacing = getFurnitureTrueFacingDirection(bestCandidate.rot, northAngleDeg);
        const nextEval = evaluateFurnitureVastuOrientation(item, nextFacing);
        const nextBlock: FurnitureBlock = {
          ...item,
          x: Number(bestCandidate.x.toFixed(1)),
          y: Number(bestCandidate.y.toFixed(1)),
          rotationDeg: bestCandidate.rot,
          areaSqFt: Number((item.width * item.depth).toFixed(2)),
          clearanceOk: bestCandidate.penalty < 60,
          vastuNote: `Auto-solved: ${nextEval.note}`,
          originalSnapshot: item.originalSnapshot || {
            x: item.x,
            y: item.y,
            width: item.width,
            depth: item.depth,
            rotationDeg: item.rotationDeg || 0,
          },
        };
        updatedMap.set(item.id, nextBlock);
        placedRects.push(getFurnitureWorldRect(room, nextBlock));
      } else {
        updatedMap.set(item.id, item);
        placedRects.push(getFurnitureWorldRect(room, item));
      }
    }

    return {
      ...room,
      furniture: items.map((orig) => updatedMap.get(orig.id) || orig),
    };
  });

  const solvedFloor: FloorPlan = { ...floor, rooms: nextRooms };
  const afterMetrics = computeFloorFurnitureMetrics(solvedFloor, northAngleDeg);
  const resolvedConflicts = Math.max(0, beforeMetrics.conflictCount - afterMetrics.conflictCount);

  return {
    rooms: nextRooms,
    beforeMetrics,
    afterMetrics,
    movedCount,
    rotatedCount,
    resolvedConflicts,
    summary: `Zero-demolition solver repositioned ${movedCount} & rotated ${rotatedCount} items, resolved ${resolvedConflicts} column/door clashes, raising ergonomic Vastu score from ${beforeMetrics.overallScore}% to ${afterMetrics.overallScore}%.`,
  };
}

/**
 * Generates concrete zero-demolition interior remedy options around locked structural
 * walls, RCC columns, and wet shafts, plus a side-by-side Zero-Demolition vs.
 * Structural Renovation comparison scorecard.
 */
export function buildNonStructuralRemedyPlan(
  floor: FloorPlan,
  northAngleDeg: number,
  analysis?: ProjectAnalysisReport | null
): NonStructuralComparisonSummary {
  const columns = floor.columns || [];
  const walls = floor.walls || [];
  const shafts = floor.shafts || [];
  const lockedColumnsCount = columns.filter((c) => c.isLocked).length;
  const lockedWallsCount = walls.filter((w) => w.isLocked || w.wallKind === 'exterior_load_bearing').length;
  const lockedShaftsCount = shafts.filter((s) => s.isLocked).length;

  const furnMetrics = computeFloorFurnitureMetrics(floor, northAngleDeg);
  const baselineScore = analysis?.overallScore ?? furnMetrics.overallScore;
  const options: NonStructuralFixOption[] = [];

  // 1. Furniture Auto-Layout Option (when any conflicts or misaligned facings exist)
  const misalignedCount = furnMetrics.facingTotalCount - furnMetrics.facingAlignedCount;
  if (furnMetrics.conflictCount > 0 || misalignedCount > 0) {
    options.push({
      id: 'ns_fix_furniture_solver',
      roomId: floor.rooms[0]?.id || 'floor',
      roomName: floor.label || 'All Rooms',
      roomType: 'living_room',
      issueTitle: `${furnMetrics.conflictCount} Clearance Clashes & ${misalignedCount} Misaligned Facings`,
      structuralBlocker: `${lockedColumnsCount} locked RCC columns & ${lockedWallsCount} load-bearing walls preserved`,
      strategy: 'furniture_relayout',
      actionTitle: 'Zero-Demolition Vastu Furniture & Clearance Re-Layout',
      actionDetail: `Re-orient ${misalignedCount} bed/stove/desk facings to True North and clear ${furnMetrics.conflictCount} RCC column & door-swing clashes while keeping ≥ 2.5 ft walkways and preserving all walls.`,
      vastuGainPts: Math.min(12, Math.max(4, furnMetrics.conflictCount * 2 + misalignedCount)),
      estimatedCostInr: 15000,
      structuralAltCostInr: 450000,
      durationDays: 1,
      structuralAltDays: 45,
      canAutoApply: true,
    });
  }

  // 2. Analyze weak/critical rooms from Vastu analysis to propose lightweight partitions, colour, or metal strips
  const floorRoomIds = new Set((floor.rooms || []).map((r) => r.id));
  const weakRooms = (analysis?.roomAnalyses || [])
    .filter((ra) => floorRoomIds.has(ra.roomId) && ra.score < 72)
    .sort((a, b) => a.score - b.score)
    .slice(0, 4);

  for (const ra of weakRooms) {
    const room = (floor.rooms || []).find((r) => r.id === ra.roomId);
    if (!room) continue;

    if (room.roomType === 'kitchen' || room.roomType === 'commercial_kitchen') {
      options.push({
        id: `ns_fix_kitchen_${room.id}`,
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        issueTitle: `${room.name} in ${ra.direction8} Zone`,
        structuralBlocker: 'Existing wet plumbing & gas shaft locked in place (zero civil breaking)',
        strategy: 'elemental_colour_light',
        actionTitle: `Elemental Balance & Dry Partition Screen for ${room.name}`,
        actionDetail: `${room.name} sits in ${ra.direction8} with fixed plumbing/gas risers. Re-balance Fire/Water with warm terracotta/cream palette, green Baroda stone beneath the hob, and brass strip isolation without relocating the wet shaft.`,
        vastuGainPts: 7,
        estimatedCostInr: 28000,
        structuralAltCostInr: 520000,
        durationDays: 2,
        structuralAltDays: 40,
        canAutoApply: true,
        proposedWallHex: '#F3E5D8',
      });
    } else if (room.roomType === 'bathroom' || room.roomType === 'utility') {
      options.push({
        id: `ns_fix_wet_${room.id}`,
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        issueTitle: `Fixed Wet Shaft in ${ra.direction8}`,
        structuralBlocker: 'Vertical drainage shaft & sunken slab kept intact (zero waterproofing disturbance)',
        strategy: 'threshold_metal_strip',
        actionTitle: `Copper/Brass Threshold & Dry-Zone Partition for ${room.name}`,
        actionDetail: `Since ${room.name} (${ra.direction8}) shares a locked vertical soil shaft, insert a flush brass/copper floor threshold strip along the door sill, add a frosted glass dry-partition, and apply pale earth-cream tiles.`,
        vastuGainPts: 8,
        estimatedCostInr: 22000,
        structuralAltCostInr: 680000,
        durationDays: 2,
        structuralAltDays: 55,
        canAutoApply: true,
        proposedWallHex: '#EDE8DC',
      });
    } else if (room.width >= 11 || room.height >= 11) {
      // Propose a lightweight gypsum/glass partition wall inside a large room to carve a study/pooja/buffer zone
      const splitVertical = room.width >= room.height;
      const partWall: Omit<StructuralWallEntity, 'id'> = splitVertical
        ? {
            x1: Number((room.x + room.width * 0.68).toFixed(2)),
            y1: Number((room.y + 0.5).toFixed(2)),
            x2: Number((room.x + room.width * 0.68).toFixed(2)),
            y2: Number((room.y + room.height - 2.8).toFixed(2)),
            thicknessIn: 4,
            wallKind: 'lightweight_gypsum',
            isLocked: false,
            layer: 'REMEDY-GYPSUM',
            note: `Zero-demo partition in ${room.name}`,
          }
        : {
            x1: Number((room.x + 0.5).toFixed(2)),
            y1: Number((room.y + room.height * 0.68).toFixed(2)),
            x2: Number((room.x + room.width - 2.8).toFixed(2)),
            y2: Number((room.y + room.height * 0.68).toFixed(2)),
            thicknessIn: 4,
            wallKind: 'lightweight_gypsum',
            isLocked: false,
            layer: 'REMEDY-GYPSUM',
            note: `Zero-demo partition in ${room.name}`,
          };

      options.push({
        id: `ns_fix_part_${room.id}`,
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        issueTitle: `Zone Re-Balancing inside ${room.name} (${ra.direction8})`,
        structuralBlocker: 'Load-bearing walls & RCC columns untouched (fully reversible dry-wall assembly)',
        strategy: 'lightweight_partition',
        actionTitle: `Lightweight Gypsum / Fluted-Glass Partition inside ${room.name}`,
        actionDetail: `Carve a dedicated Vastu-aligned alcove inside ${room.name} (${ra.direction8}) using a reversible 4" acoustic gypsum/glass partition with a 2.8 ft open walk-through — zero structural demolition.`,
        vastuGainPts: 6,
        estimatedCostInr: 65000,
        structuralAltCostInr: 480000,
        durationDays: 3,
        structuralAltDays: 35,
        canAutoApply: true,
        proposedPartitionWall: partWall,
      });
    } else {
      options.push({
        id: `ns_fix_color_${room.id}`,
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        issueTitle: `Elemental Tuning for ${room.name} (${ra.direction8})`,
        structuralBlocker: 'All masonry & structural elements preserved',
        strategy: 'elemental_colour_light',
        actionTitle: `Zone-Tuned Elemental Palette & Lighting for ${room.name}`,
        actionDetail: `Harmonize ${room.name} (${ra.direction8}) via zone-calibrated matte paint, warm 3000K/4000K uplighting, and mirror/art redirection without moving walls.`,
        vastuGainPts: 5,
        estimatedCostInr: 18000,
        structuralAltCostInr: 320000,
        durationDays: 2,
        structuralAltDays: 30,
        canAutoApply: true,
        proposedWallHex: '#F4F1EA',
      });
    }
  }

  // Always offer at least one constructive zero-demolition interior option if plan is already clean
  if (options.length === 0 && (floor.rooms || []).length > 0) {
    const largest = [...(floor.rooms || [])].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    options.push({
      id: `ns_fix_brahma_${largest.id}`,
      roomId: largest.id,
      roomName: largest.name,
      roomType: largest.roomType,
      issueTitle: `Entry Flow & Brahmasthan Clarity in ${largest.name}`,
      structuralBlocker: `${lockedColumnsCount} RCC columns & ${lockedWallsCount} exterior walls locked`,
      strategy: 'lightweight_partition',
      actionTitle: `Brahmasthan Energy Clear-Path & Accent Partition for ${largest.name}`,
      actionDetail: `Keep the central Brahmasthan open and add a lightweight slatted timber/glass screen in ${largest.name} to define entry flow cleanly.`,
      vastuGainPts: 4,
      estimatedCostInr: 35000,
      structuralAltCostInr: 360000,
      durationDays: 2,
      structuralAltDays: 30,
      canAutoApply: true,
      proposedPartitionWall: {
        x1: Number((largest.x + largest.width * 0.25).toFixed(2)),
        y1: Number((largest.y + 0.4).toFixed(2)),
        x2: Number((largest.x + largest.width * 0.25).toFixed(2)),
        y2: Number((largest.y + Math.min(largest.height - 2.5, 5.5)).toFixed(2)),
        thicknessIn: 4,
        wallKind: 'lightweight_gypsum',
        isLocked: false,
        layer: 'REMEDY-GYPSUM',
        note: `Accent partition in ${largest.name}`,
      },
    });
  }

  const totalZeroDemoGain = Math.min(
    24,
    options.reduce((sum, o) => sum + o.vastuGainPts, 0)
  );
  const zeroDemoScore = Math.min(96, Math.round(baselineScore + totalZeroDemoGain));
  const structuralScore = Math.min(99, Math.max(zeroDemoScore + 3, Math.round(baselineScore + totalZeroDemoGain + 5)));
  const totalEstInr = options.reduce((sum, o) => sum + o.estimatedCostInr, 0);

  return {
    baselineScore: Math.round(baselineScore),
    zeroDemoScore,
    structuralScore,
    zeroDemoCostInr: totalEstInr > 60000 ? '₹35k – ₹1.4L' : '₹12k – ₹48k',
    structuralCostInr: '₹6.5L – ₹18L+',
    zeroDemoDays: '2 – 5 Days (No Demolition)',
    structuralDays: '45 – 90 Days (Civil Breaking)',
    lockedColumnsCount,
    lockedWallsCount,
    lockedShaftsCount,
    options,
  };
}

/**
 * Applies a single NonStructuralFixOption directly onto the active FloorPlan
 * (furniture re-layout, lightweight gypsum partition wall, or room colour patch).
 */
export function applyNonStructuralFixToFloor(
  floor: FloorPlan,
  fix: NonStructuralFixOption,
  northAngleDeg: number
): FloorPlan {
  const applied = new Set(floor.appliedNonStructuralFixIds || []);
  applied.add(fix.id);

  if (fix.strategy === 'furniture_relayout') {
    const solved = solveNonStructuralFurnitureLayout(floor, northAngleDeg);
    return {
      ...floor,
      rooms: solved.rooms,
      appliedNonStructuralFixIds: Array.from(applied),
    };
  }

  const nextWalls = [...(floor.walls || [])];
  if (fix.proposedPartitionWall) {
    const wallId = `ns_wall_${fix.id}`;
    const exists = nextWalls.some((w) => w.id === wallId);
    if (!exists) {
      nextWalls.push({ id: wallId, ...fix.proposedPartitionWall });
    }
  }

  let nextRooms = floor.rooms || [];
  if (fix.roomId && fix.proposedWallHex) {
    nextRooms = nextRooms.map((r) =>
      r.id === fix.roomId
        ? {
            ...r,
            wallColourHex: fix.proposedWallHex,
          }
        : r
    );
  }

  return {
    ...floor,
    rooms: nextRooms,
    walls: nextWalls,
    appliedNonStructuralFixIds: Array.from(applied),
  };
}
