import {
  FURNITURE_LIBRARY,
  FurnitureCatalogItem,
  VastuFurnitureSuite,
} from '../data/vastuKnowledge';
import {
  CadLayerConfig,
  CadVectorPrimitive,
  Direction8,
  FloorFurnitureAuditReport,
  FloorPlan,
  FurnitureAuditItem,
  FurnitureAuditSeverity,
  FurnitureBlock,
  RoomEntity,
} from '../types/vastu';
import { getFloorBounds, normalizeAngle } from './geometryEngine';

export type RoomWall = 'top' | 'right' | 'bottom' | 'left';
export type Cardinal4 = 'N' | 'E' | 'S' | 'W';

export type SpatialDiagnosticSource =
  | 'STHAPATI_CAD_SYNC'
  | 'FURNITURE_AUDIT'
  | 'FURNITURE_FIX'
  | 'CAD_SPATIAL_SYNC';

export type SpatialDiagnosticLevel = 'info' | 'ok' | 'warn' | 'error';

export interface SpatialDiagnosticEvent {
  id: string;
  timestamp: string;
  source: SpatialDiagnosticSource;
  level: SpatialDiagnosticLevel;
  stage: string;
  message: string;
  details?: Record<string, unknown>;
}

const MAX_DIAGNOSTIC_EVENTS = 120;
const diagnosticEventLog: SpatialDiagnosticEvent[] = [];
const diagnosticSubscribers = new Set<(events: SpatialDiagnosticEvent[]) => void>();
let lastAuditSignature = '';
let diagnosticNotifyScheduled = false;

function notifyDiagnosticSubscribers() {
  if (diagnosticNotifyScheduled) return;
  diagnosticNotifyScheduled = true;
  setTimeout(() => {
    diagnosticNotifyScheduled = false;
    const snapshot = [...diagnosticEventLog];
    diagnosticSubscribers.forEach((cb) => {
      try {
        cb(snapshot);
      } catch {
        // ignore listener errors
      }
    });
  }, 0);
}

export function recordSpatialDiagnosticEvent(input: {
  source: SpatialDiagnosticSource;
  level: SpatialDiagnosticLevel;
  stage: string;
  message: string;
  details?: Record<string, unknown>;
}): SpatialDiagnosticEvent {
  const evt: SpatialDiagnosticEvent = {
    id: `diag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...input,
  };
  diagnosticEventLog.unshift(evt);
  if (diagnosticEventLog.length > MAX_DIAGNOSTIC_EVENTS) {
    diagnosticEventLog.length = MAX_DIAGNOSTIC_EVENTS;
  }

  const tag = `[Sthapati:${input.source}:${input.stage}]`;
  if (input.level === 'error') {
    console.error(tag, input.message, input.details || '');
  } else if (input.level === 'warn') {
    console.warn(tag, input.message, input.details || '');
  } else {
    console.debug(tag, input.message, input.details || '');
  }

  notifyDiagnosticSubscribers();
  return evt;
}

export function getSpatialDiagnosticEvents(): SpatialDiagnosticEvent[] {
  return [...diagnosticEventLog];
}

export function clearSpatialDiagnosticEvents(): void {
  diagnosticEventLog.length = 0;
  lastAuditSignature = '';
  notifyDiagnosticSubscribers();
}

export function subscribeSpatialDiagnosticEvents(
  listener: (events: SpatialDiagnosticEvent[]) => void
): () => void {
  diagnosticSubscribers.add(listener);
  return () => {
    diagnosticSubscribers.delete(listener);
  };
}

export interface FloorCadSpatialSyncReport {
  floorId: string;
  floorLabel: string;
  roomCount: number;
  furnitureBlockCount: number;
  hasCadPrimitives: boolean;
  cadPrimitiveCount: number;
  furnLayerPrimitiveCount: number;
  cadLayerCount: number;
  floorEnvelopeFt: { width: number; height: number };
  roomsBoundsFt: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  cadBoundsFt: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } | null;
  cadDriftFt: number;
  outOfBoundsRoomIds: string[];
  outOfBoundsBlockIds: Array<{ roomId: string; roomName: string; blockId: string; itemName: string }>;
  isSynced: boolean;
  issues: string[];
}

export function computeFloorCadSpatialSyncReport(
  floor: FloorPlan,
  northAngleDeg: number
): FloorCadSpatialSyncReport {
  const roomsBounds = getFloorBounds(floor);
  const prims = floor.cadVectorPrimitives || [];
  const furnLayerPrims = prims.filter((p) => p.layer === 'I-FURN-VASTU');
  const nonFurnPrims = prims.filter((p) => p.layer !== 'I-FURN-VASTU');

  let cadMinX = Infinity;
  let cadMinY = Infinity;
  let cadMaxX = -Infinity;
  let cadMaxY = -Infinity;
  for (const p of nonFurnPrims.length > 0 ? nonFurnPrims : prims) {
    if (p.pts) {
      for (const pt of p.pts) {
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          cadMinX = Math.min(cadMinX, pt.x);
          cadMinY = Math.min(cadMinY, pt.y);
          cadMaxX = Math.max(cadMaxX, pt.x);
          cadMaxY = Math.max(cadMaxY, pt.y);
        }
      }
    }
    if (typeof p.cx === 'number' && typeof p.cy === 'number' && Number.isFinite(p.cx) && Number.isFinite(p.cy)) {
      const rad = typeof p.r === 'number' && Number.isFinite(p.r) ? p.r : 0;
      cadMinX = Math.min(cadMinX, p.cx - rad);
      cadMinY = Math.min(cadMinY, p.cy - rad);
      cadMaxX = Math.max(cadMaxX, p.cx + rad);
      cadMaxY = Math.max(cadMaxY, p.cy + rad);
    }
  }

  const cadBoundsFt =
    Number.isFinite(cadMinX) && Number.isFinite(cadMaxX)
      ? {
          minX: Number(cadMinX.toFixed(2)),
          minY: Number(cadMinY.toFixed(2)),
          maxX: Number(cadMaxX.toFixed(2)),
          maxY: Number(cadMaxY.toFixed(2)),
          width: Number(Math.max(0, cadMaxX - cadMinX).toFixed(2)),
          height: Number(Math.max(0, cadMaxY - cadMinY).toFixed(2)),
        }
      : null;

  const cadDriftFt = cadBoundsFt
    ? Number(
        Math.max(
          Math.abs(cadBoundsFt.minX - roomsBounds.minX),
          Math.abs(cadBoundsFt.minY - roomsBounds.minY),
          Math.abs(cadBoundsFt.width - roomsBounds.width),
          Math.abs(cadBoundsFt.height - roomsBounds.height)
        ).toFixed(2)
      )
    : 0;

  const outOfBoundsRoomIds: string[] = [];
  const outOfBoundsBlockIds: Array<{ roomId: string; roomName: string; blockId: string; itemName: string }> = [];
  let furnitureBlockCount = 0;

  for (const r of floor.rooms) {
    if (cadBoundsFt) {
      const outsideCad =
        r.x + r.width < cadBoundsFt.minX - 1 ||
        r.y + r.height < cadBoundsFt.minY - 1 ||
        r.x > cadBoundsFt.maxX + 1 ||
        r.y > cadBoundsFt.maxY + 1;
      if (outsideCad) {
        outOfBoundsRoomIds.push(r.id);
      }
    }
    for (const b of r.furniture || []) {
      furnitureBlockCount += 1;
      const oob =
        b.x < -0.15 ||
        b.y < -0.15 ||
        b.x + b.width > r.width + 0.15 ||
        b.y + b.depth > r.height + 0.15;
      if (oob) {
        outOfBoundsBlockIds.push({
          roomId: r.id,
          roomName: r.name,
          blockId: b.id,
          itemName: b.name,
        });
      }
    }
  }

  const issues: string[] = [];
  if (floor.rooms.length === 0) {
    issues.push('No room polygons extracted on active floor.');
  }
  if (prims.length > 0 && cadDriftFt > 2.5) {
    issues.push(
      `CAD vector bounds (${cadBoundsFt?.width}×${cadBoundsFt?.height} ft) drift ${cadDriftFt} ft from room bounds (${roomsBounds.width.toFixed(1)}×${roomsBounds.height.toFixed(1)} ft).`
    );
  }
  if (outOfBoundsRoomIds.length > 0) {
    issues.push(`${outOfBoundsRoomIds.length} room(s) sit outside imported CAD vector extents.`);
  }
  if (outOfBoundsBlockIds.length > 0) {
    issues.push(`${outOfBoundsBlockIds.length} furniture block(s) extend outside their parent room walls.`);
  }
  if (furnitureBlockCount > 0 && furnLayerPrims.length === 0) {
    issues.push(`I-FURN-VASTU CAD layer has 0 synced vector primitives for ${furnitureBlockCount} placed furniture blocks.`);
  }
  if (!Number.isFinite(northAngleDeg)) {
    issues.push('True North angle is non-finite.');
  }

  return {
    floorId: floor.id,
    floorLabel: floor.label,
    roomCount: floor.rooms.length,
    furnitureBlockCount,
    hasCadPrimitives: prims.length > 0,
    cadPrimitiveCount: prims.length,
    furnLayerPrimitiveCount: furnLayerPrims.length,
    cadLayerCount: floor.cadLayers?.length || 0,
    floorEnvelopeFt: { width: Number(floor.widthFt.toFixed(1)), height: Number(floor.heightFt.toFixed(1)) },
    roomsBoundsFt: {
      minX: Number(roomsBounds.minX.toFixed(2)),
      minY: Number(roomsBounds.minY.toFixed(2)),
      maxX: Number((roomsBounds.minX + roomsBounds.width).toFixed(2)),
      maxY: Number((roomsBounds.minY + roomsBounds.height).toFixed(2)),
      width: Number(roomsBounds.width.toFixed(2)),
      height: Number(roomsBounds.height.toFixed(2)),
    },
    cadBoundsFt,
    cadDriftFt,
    outOfBoundsRoomIds,
    outOfBoundsBlockIds,
    isSynced: issues.length === 0,
    issues,
  };
}

const WALL_ORDER: RoomWall[] = ['top', 'right', 'bottom', 'left'];
const CARDINAL_ORDER: Cardinal4[] = ['N', 'E', 'S', 'W'];

/**
 * Given a desired compass direction (N, E, S, W) and the plan's True North bearing
 * (degrees clockwise from screen-top; 0 = top is North, 90 = right is North, etc.),
 * returns which physical wall of the upright room rectangle corresponds to that compass side.
 */
export function compassToRoomWall(compassDir: Cardinal4, northAngleDeg: number): RoomWall {
  const nSteps = Math.round(normalizeAngle(northAngleDeg) / 90) % 4; // wall index where North sits
  const dirOffset = CARDINAL_ORDER.indexOf(compassDir);
  return WALL_ORDER[(nSteps + dirOffset) % 4];
}

/**
 * Inverse mapping: given a physical room wall ('top'|'right'|'bottom'|'left'),
 * returns the real compass cardinal direction it faces outward toward.
 */
export function roomWallToCompass(wall: RoomWall, northAngleDeg: number): Cardinal4 {
  const nSteps = Math.round(normalizeAngle(northAngleDeg) / 90) % 4;
  const wIdx = WALL_ORDER.indexOf(wall);
  return CARDINAL_ORDER[(wIdx - nSteps + 4) % 4];
}

/**
 * Returns the 4 compass labels around an upright room canvas for the current northAngleDeg.
 */
export function getRoomWallCompassLabels(northAngleDeg: number): Record<RoomWall, Cardinal4> {
  return {
    top: roomWallToCompass('top', northAngleDeg),
    right: roomWallToCompass('right', northAngleDeg),
    bottom: roomWallToCompass('bottom', northAngleDeg),
    left: roomWallToCompass('left', northAngleDeg),
  };
}

/**
 * Rotation (degrees clockwise, where 0° means primary back/headboard touches bottom wall and faces top):
 * - backed against 'bottom' wall => faces top => 0°
 * - backed against 'left' wall   => faces right => 90°
 * - backed against 'top' wall    => faces bottom => 180°
 * - backed against 'right' wall  => faces left => 270°
 */
export function wallToFacingRotationDeg(backedWall: RoomWall): number {
  switch (backedWall) {
    case 'bottom':
      return 0;
    case 'left':
      return 90;
    case 'top':
      return 180;
    case 'right':
      return 270;
  }
}

/**
 * Inverse of wallToFacingRotationDeg: derives which physical room wall the block's
 * back/headboard points toward from its current live `rotationDeg`.
 */
export function rotationDegToBackedWall(rotationDeg: number): RoomWall {
  const norm = ((Math.round((rotationDeg || 0) / 90) * 90) % 360 + 360) % 360;
  switch (norm) {
    case 90:
      return 'left';
    case 180:
      return 'top';
    case 270:
      return 'right';
    default:
      return 'bottom';
  }
}

/**
 * Shortest angular delta (0, 90, or 180 deg) between two 90-degree CAD rotations.
 */
export function angularRotationDeltaDeg(rotA: number, rotB: number): number {
  const a = ((Math.round((rotA || 0) / 90) * 90) % 360 + 360) % 360;
  const b = ((Math.round((rotB || 0) / 90) * 90) % 360 + 360) % 360;
  const diff = Math.abs(a - b);
  return Math.min(diff, 360 - diff);
}

/**
 * Computes live compass directions from a furniture block's actual rotation & position
 * so manual drags and 90-degree rotations are always audited accurately (never stale!).
 */
export function getLiveBlockDirections(
  room: RoomEntity,
  block: FurnitureBlock,
  northAngleDeg: number
): {
  backedWall: RoomWall;
  backedCompass: Cardinal4;
  facingCompass: Cardinal4;
  nearestWall: RoomWall | 'center';
} {
  const backedWall = rotationDegToBackedWall(block.rotationDeg);
  const backedCompass = roomWallToCompass(backedWall, northAngleDeg);
  const facingCompass = oppositeCardinal(backedCompass);
  const nearestWall = inferBlockWall(room, block);
  return { backedWall, backedCompass, facingCompass, nearestWall };
}

export function oppositeWall(wall: RoomWall): RoomWall {
  switch (wall) {
    case 'top':
      return 'bottom';
    case 'bottom':
      return 'top';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

export function oppositeCardinal(dir: Cardinal4): Cardinal4 {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

/**
 * Maps room.doorWall ('N'|'E'|'S'|'W' in local room coordinates: N=top, E=right, S=bottom, W=left)
 * to a physical RoomWall.
 */
export function doorWallToRoomWall(doorWall?: 'N' | 'E' | 'S' | 'W'): RoomWall {
  switch (doorWall) {
    case 'E':
      return 'right';
    case 'S':
      return 'bottom';
    case 'W':
      return 'left';
    default:
      return 'top';
  }
}

/**
 * Computes the door-swing clearance bounding box inside room coordinates (feet).
 */
export function getDoorSwingBox(room: RoomEntity): { x: number; y: number; w: number; h: number } {
  const swing = Math.min(3.0, Math.min(room.width, room.height) * 0.34);
  const wall = doorWallToRoomWall(room.doorWall);
  if (wall === 'top') {
    return { x: room.width * 0.36, y: 0, w: swing + 0.4, h: swing + 0.4 };
  }
  if (wall === 'bottom') {
    return { x: room.width * 0.36, y: Math.max(0, room.height - swing - 0.4), w: swing + 0.4, h: swing + 0.4 };
  }
  if (wall === 'right') {
    return { x: Math.max(0, room.width - swing - 0.4), y: room.height * 0.36, w: swing + 0.4, h: swing + 0.4 };
  }
  return { x: 0, y: room.height * 0.36, w: swing + 0.4, h: swing + 0.4 };
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  margin = 0.25
): boolean {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > margin && oy > margin;
}

/**
 * Safely clamps a furniture block strictly inside room bounds (even for compact rooms < 6 ft).
 */
export function clampBlockInsideRoom(
  room: RoomEntity,
  x: number,
  y: number,
  width: number,
  depth: number
): { x: number; y: number; width: number; depth: number } {
  const pad = Math.min(0.4, Math.min(room.width, room.height) * 0.06);
  const availW = Math.max(1.2, room.width - pad * 2);
  const availD = Math.max(1.2, room.height - pad * 2);
  const baseW = Math.max(0.35, width);
  const baseD = Math.max(0.35, depth);
  // Uniformly scale down ONLY if oversized so furniture aspect ratio never distorts
  const shrink = Math.min(1, availW / baseW, availD / baseD);
  const safeW = Number((baseW * shrink).toFixed(2));
  const safeD = Number((baseD * shrink).toFixed(2));
  const maxX = Math.max(pad, room.width - safeW - pad);
  const maxY = Math.max(pad, room.height - safeD - pad);
  const safeX = Number(Math.max(pad, Math.min(maxX, x)).toFixed(2));
  const safeY = Number(Math.max(pad, Math.min(maxY, y)).toFixed(2));
  return { x: safeX, y: safeY, width: safeW, depth: safeD };
}

/**
 * Places a furniture block flush against a specific physical RoomWall, automatically orienting
 * width/depth for vertical vs. horizontal walls and clamping cleanly inside room walls.
 */
export function placeBlockOnWall(params: {
  room: RoomEntity;
  wall: RoomWall;
  naturalWidth: number;
  naturalDepth: number;
  alongRatio?: number; // 0..1 along that wall (0.5 = centered)
  cornerBias?: 'start' | 'center' | 'end';
}): { x: number; y: number; width: number; depth: number; rotationDeg: number } {
  const { room, wall, naturalWidth, naturalDepth, alongRatio = 0.5, cornerBias } = params;
  const pad = Math.min(0.45, Math.min(room.width, room.height) * 0.06);
  const isSideWall = wall === 'left' || wall === 'right';
  const rawW = isSideWall ? naturalDepth : naturalWidth;
  const rawD = isSideWall ? naturalWidth : naturalDepth;

  const w = Math.max(1.2, Math.min(rawW, Math.max(1.4, room.width - pad * 2)));
  const d = Math.max(1.2, Math.min(rawD, Math.max(1.4, room.height - pad * 2)));

  const ratio = cornerBias === 'start' ? 0.08 : cornerBias === 'end' ? 0.92 : alongRatio;
  let x = pad;
  let y = pad;

  if (wall === 'bottom') {
    x = pad + (room.width - w - pad * 2) * ratio;
    y = room.height - d - pad;
  } else if (wall === 'top') {
    x = pad + (room.width - w - pad * 2) * ratio;
    y = pad;
  } else if (wall === 'left') {
    x = pad;
    y = pad + (room.height - d - pad * 2) * ratio;
  } else {
    x = room.width - w - pad;
    y = pad + (room.height - d - pad * 2) * ratio;
  }

  const clamped = clampBlockInsideRoom(room, x, y, w, d);
  return {
    ...clamped,
    rotationDeg: wallToFacingRotationDeg(wall),
  };
}

/**
 * Infers which physical wall a block is currently anchored/closest to.
 */
export function inferBlockWall(room: RoomEntity, block: FurnitureBlock): RoomWall | 'center' {
  const distTop = block.y;
  const distBottom = room.height - (block.y + block.depth);
  const distLeft = block.x;
  const distRight = room.width - (block.x + block.width);
  const minDist = Math.min(distTop, distBottom, distLeft, distRight);
  if (minDist > Math.min(room.width, room.height) * 0.24) {
    return 'center';
  }
  if (minDist === distTop) return 'top';
  if (minDist === distBottom) return 'bottom';
  if (minDist === distLeft) return 'left';
  return 'right';
}

function getBlockQuadrant(room: RoomEntity, block: FurnitureBlock, northAngleDeg: number): Direction8 {
  const cx = block.x + block.width / 2;
  const cy = block.y + block.depth / 2;
  const rx = cx / Math.max(1, room.width) - 0.5;
  const ry = cy / Math.max(1, room.height) - 0.5;
  if (Math.hypot(rx, ry) < 0.14) return 'CENTER';
  const screenAngle = normalizeAngle((Math.atan2(rx, -ry) * 180) / Math.PI);
  const compassAngle = normalizeAngle(screenAngle - northAngleDeg);
  const dirs: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.floor(((compassAngle + 22.5) % 360) / 45)] || 'CENTER';
}

function findCatalogNaturalSize(block: FurnitureBlock): { w: number; d: number } {
  const item = FURNITURE_LIBRARY.find((f) => f.id === block.catalogId);
  if (item) return { w: item.widthFt, d: item.depthFt };
  return { w: Math.max(block.width, block.depth), d: Math.min(block.width, block.depth) };
}

function pickBestFreeWall(
  room: RoomEntity,
  preferredCompassWalls: Cardinal4[],
  northAngleDeg: number
): { wall: RoomWall; compass: Cardinal4 } {
  const doorRoomWall = doorWallToRoomWall(room.doorWall);
  for (const c of preferredCompassWalls) {
    const rw = compassToRoomWall(c, northAngleDeg);
    if (rw !== doorRoomWall) {
      return { wall: rw, compass: c };
    }
  }
  const fallbackCompass = preferredCompassWalls[0] || 'S';
  return { wall: compassToRoomWall(fallbackCompass, northAngleDeg), compass: fallbackCompass };
}

/**
 * Picks the NEAREST Vastu-compliant physical wall from `preferredCompassWalls` relative to
 * the furniture block's current position and rotation (minimizing angular rotation + move distance
 * while avoiding the room's door wall).
 */
function pickNearestVastuWall(
  room: RoomEntity,
  block: FurnitureBlock,
  preferredCompassWalls: Cardinal4[],
  northAngleDeg: number
): { wall: RoomWall; compass: Cardinal4 } {
  const doorRoomWall = doorWallToRoomWall(room.doorWall);
  const candidates = preferredCompassWalls.map((c, idx) => ({
    compass: c,
    wall: compassToRoomWall(c, northAngleDeg),
    priorityIdx: idx,
  }));
  const nonDoor = candidates.filter((c) => c.wall !== doorRoomWall);
  const pool = nonDoor.length > 0 ? nonDoor : candidates;
  if (pool.length === 1) {
    return { wall: pool[0].wall, compass: pool[0].compass };
  }

  const cx = block.x + block.width / 2;
  const cy = block.y + block.depth / 2;
  const wallDist = (w: RoomWall): number => {
    if (w === 'top') return Math.max(0, cy);
    if (w === 'bottom') return Math.max(0, room.height - cy);
    if (w === 'left') return Math.max(0, cx);
    return Math.max(0, room.width - cx);
  };

  let best = pool[0];
  let bestCost = Infinity;
  for (const cand of pool) {
    const rotCost = angularRotationDeltaDeg(block.rotationDeg, wallToFacingRotationDeg(cand.wall)) / 30; // 0, 3, or 6
    const distCost = wallDist(cand.wall);
    // Slight preference bias (0.75 ft per rank) so primary Vastu wall wins ties cleanly
    const cost = distCost + rotCost + cand.priorityIdx * 0.75;
    if (cost < bestCost) {
      bestCost = cost;
      best = cand;
    }
  }
  return { wall: best.wall, compass: best.compass };
}

/**
 * Computes the block's current normalized along-wall ratio (0.12..0.88) so nearest-position fixes
 * preserve proximity to where the user originally placed the block along that wall.
 */
function getBlockAlongWallRatio(room: RoomEntity, block: FurnitureBlock, wall: RoomWall): number {
  const cx = block.x + block.width / 2;
  const cy = block.y + block.depth / 2;
  const raw =
    wall === 'top' || wall === 'bottom'
      ? cx / Math.max(1, room.width)
      : cy / Math.max(1, room.height);
  return Number(Math.max(0.12, Math.min(0.88, raw)).toFixed(2));
}

/**
 * Places a block on a chosen wall while nudging along that wall to avoid colliding with already-placed blocks
 * and the room's door swing arc. When `anchorBlock` is provided, picks the collision-free position
 * with minimum Euclidean distance from the block's current center (nearest Vastu-compliant adjustment).
 */
function placeWithoutCollision(params: {
  room: RoomEntity;
  wall: RoomWall;
  naturalWidth: number;
  naturalDepth: number;
  existingBlocks: FurnitureBlock[];
  preferredRatios?: number[];
  anchorBlock?: FurnitureBlock;
}): { x: number; y: number; width: number; depth: number; rotationDeg: number; clearanceOk: boolean } {
  const {
    room,
    wall,
    naturalWidth,
    naturalDepth,
    existingBlocks,
    preferredRatios = [0.5, 0.18, 0.82, 0.34, 0.66],
    anchorBlock,
  } = params;
  const doorBox = getDoorSwingBox(room);

  const ratiosToTry = anchorBlock
    ? Array.from(
        new Set([
          getBlockAlongWallRatio(room, anchorBlock, wall),
          ...preferredRatios,
          0.14,
          0.32,
          0.5,
          0.68,
          0.86,
        ])
      )
    : preferredRatios;

  const anchorCx = anchorBlock ? anchorBlock.x + anchorBlock.width / 2 : room.width / 2;
  const anchorCy = anchorBlock ? anchorBlock.y + anchorBlock.depth / 2 : room.height / 2;

  let bestCandidate = placeBlockOnWall({
    room,
    wall,
    naturalWidth,
    naturalDepth,
    alongRatio: ratiosToTry[0],
  });
  let bestScore = -9999;

  for (const ratio of ratiosToTry) {
    const cand = placeBlockOnWall({ room, wall, naturalWidth, naturalDepth, alongRatio: ratio });
    const candRect = { x: cand.x, y: cand.y, w: cand.width, h: cand.depth };
    const hitsDoor = rectsOverlap(candRect, doorBox, 0.2);
    const hitsBlock = existingBlocks.some((eb) =>
      rectsOverlap(candRect, { x: eb.x, y: eb.y, w: eb.width, h: eb.depth }, 0.2)
    );
    const moveDist = anchorBlock
      ? Math.hypot(cand.x + cand.width / 2 - anchorCx, cand.y + cand.depth / 2 - anchorCy)
      : 0;
    const score = (hitsDoor ? -40 : 20) + (hitsBlock ? -60 : 30) - moveDist * 1.1;
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = cand;
    }
    if (!anchorBlock && !hitsDoor && !hitsBlock) {
      return { ...cand, clearanceOk: true };
    }
  }

  return { ...bestCandidate, clearanceOk: bestScore >= 0 };
}

/**
 * True-North-Aware 3-Alternative Furniture Layout Generator.
 * Every compass wall (South headboard, East cooking hob, West wardrobe, NE pooja/sink)
 * dynamically resolves to the real physical wall based on `northAngleDeg`.
 */
export function generateTrueNorthFurnitureVariants(
  room: RoomEntity,
  northAngleDeg: number
): Record<'vastu_priority' | 'balanced' | 'max_function', FurnitureBlock[]> {
  const wallN = compassToRoomWall('N', northAngleDeg);
  const wallE = compassToRoomWall('E', northAngleDeg);
  const wallS = compassToRoomWall('S', northAngleDeg);
  const wallW = compassToRoomWall('W', northAngleDeg);

  const buildSet = (
    specs: Array<{
      catalogId: string;
      wall: RoomWall;
      facing: Direction8;
      note: string;
      ratios?: number[];
      overrideW?: number;
      overrideD?: number;
      centerOverride?: boolean;
    }>
  ): FurnitureBlock[] => {
    const placed: FurnitureBlock[] = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const lib = FURNITURE_LIBRARY.find((f) => f.id === s.catalogId) || FURNITURE_LIBRARY[0];
      const natW = s.overrideW ?? lib.widthFt;
      const natD = s.overrideD ?? lib.depthFt;

      if (s.centerOverride) {
        const clamped = clampBlockInsideRoom(
          room,
          (room.width - natW) / 2,
          (room.height - natD) / 2,
          natW,
          natD
        );
        placed.push({
          id: `${room.id}_${s.catalogId}_${i}`,
          catalogId: lib.id,
          name: lib.name,
          category: lib.category,
          ...clamped,
          rotationDeg: wallToFacingRotationDeg(s.wall),
          facingDirection: s.facing,
          clearanceOk: true,
          vastuNote: s.note,
          source: 'auto_generated',
        });
        continue;
      }

      const pos = placeWithoutCollision({
        room,
        wall: s.wall,
        naturalWidth: natW,
        naturalDepth: natD,
        existingBlocks: placed,
        preferredRatios: s.ratios || [0.5, 0.16, 0.84, 0.33, 0.67],
      });
      placed.push({
        id: `${room.id}_${s.catalogId}_${i}`,
        catalogId: lib.id,
        name: lib.name,
        category: lib.category,
        x: pos.x,
        y: pos.y,
        width: pos.width,
        depth: pos.depth,
        rotationDeg: pos.rotationDeg,
        facingDirection: s.facing,
        clearanceOk: pos.clearanceOk,
        vastuNote: s.note,
        source: 'auto_generated',
      });
    }
    return placed;
  };

  // BEDROOMS
  if (['master_bedroom', 'guest_bedroom', 'children_bedroom'].includes(room.roomType)) {
    const bedId = room.roomType === 'master_bedroom' ? 'king_bed' : 'queen_bed';
    const southPick = pickBestFreeWall(room, ['S', 'E', 'W'], northAngleDeg);
    const westPick = pickBestFreeWall(room, ['W', 'S'], northAngleDeg);
    return {
      vastu_priority: buildSet([
        {
          catalogId: bedId,
          wall: southPick.wall,
          facing: southPick.compass,
          note: `Headboard anchored to physical ${southPick.compass} wall (calibrated to N ${northAngleDeg}°).`,
          ratios: [0.5, 0.35, 0.65],
        },
        {
          catalogId: 'wardrobe',
          wall: westPick.wall,
          facing: oppositeCardinal(westPick.compass),
          note: `Heavy wardrobe anchors ${westPick.compass} wall; opens toward ${oppositeCardinal(westPick.compass)}.`,
          ratios: [0.22, 0.78, 0.5],
          overrideW: Math.min(6, room.width * 0.48),
          overrideD: 2.0,
        },
        {
          catalogId: 'study_desk',
          wall: wallE,
          facing: 'E',
          note: 'Study desk aligned on East edge so occupant faces East.',
          ratios: [0.2, 0.8, 0.5],
          overrideW: 4.2,
          overrideD: 2.1,
        },
        {
          catalogId: 'nightstand',
          wall: southPick.wall,
          facing: southPick.compass,
          note: 'Bedside table supporting headboard symmetry.',
          ratios: [0.12, 0.88],
        },
      ]),
      balanced: buildSet([
        {
          catalogId: bedId,
          wall: southPick.wall,
          facing: southPick.compass,
          note: `${southPick.compass}-wall headboard with 3.5 ft ergonomic aisle clearance.`,
          ratios: [0.46, 0.6, 0.3],
        },
        {
          catalogId: 'wardrobe',
          wall: westPick.wall,
          facing: oppositeCardinal(westPick.compass),
          note: `${westPick.compass}-wall built-in storage clear of door swing.`,
          ratios: [0.25, 0.75],
          overrideW: Math.min(5.5, room.width * 0.45),
          overrideD: 2.0,
        },
        {
          catalogId: 'dressing_table',
          wall: wallN,
          facing: 'N',
          note: 'North-wall dressing console angled clear of direct bed reflection.',
          ratios: [0.82, 0.18],
        },
      ]),
      max_function: buildSet([
        {
          catalogId: bedId,
          wall: pickBestFreeWall(room, ['W', 'S'], northAngleDeg).wall,
          facing: pickBestFreeWall(room, ['W', 'S'], northAngleDeg).compass,
          note: 'Side-wall headboard maximizes central floor circulation.',
          ratios: [0.5, 0.3],
        },
        {
          catalogId: 'wardrobe',
          wall: wallS,
          facing: 'N',
          note: 'Full-length South storage wall for maximum capacity.',
          ratios: [0.5, 0.2],
          overrideW: Math.min(7.5, room.width * 0.62),
          overrideD: 2.0,
        },
        {
          catalogId: 'study_desk',
          wall: wallN,
          facing: 'N',
          note: 'Work-from-home desk facing North light.',
          ratios: [0.75, 0.25],
        },
        {
          catalogId: 'lounge_chair',
          wall: wallE,
          facing: 'W',
          note: 'Reading corner chair.',
          ratios: [0.8, 0.2],
        },
      ]),
    };
  }

  // KITCHENS
  if (room.roomType === 'kitchen' || room.roomType === 'commercial_kitchen') {
    const hobId = room.roomType === 'commercial_kitchen' ? 'comm_cookline' : 'kitchen_hob';
    return {
      vastu_priority: buildSet([
        {
          catalogId: hobId,
          wall: wallE,
          facing: 'E',
          note: `Cooking hob placed on physical East/SE wall so cook faces East (N ${northAngleDeg}°).`,
          ratios: [0.78, 0.65, 0.5],
          overrideW: Math.min(5.2, room.height * 0.44),
          overrideD: 2.2,
        },
        {
          catalogId: 'kitchen_sink',
          wall: wallN,
          facing: 'N',
          note: 'Water sink placed on physical North/NE edge, cleanly separated from Fire hob.',
          ratios: [0.82, 0.65, 0.2],
          overrideW: Math.min(4.2, room.width * 0.38),
          overrideD: 2.1,
        },
        {
          catalogId: 'refrigerator',
          wall: wallS,
          facing: 'N',
          note: 'Heavy refrigerator anchored in South-West corner.',
          ratios: [0.15, 0.3, 0.85],
        },
        {
          catalogId: 'crockery_unit',
          wall: wallW,
          facing: 'E',
          note: 'Tall pantry & dry grain storage along West wall.',
          ratios: [0.5, 0.25, 0.75],
          overrideW: Math.min(4.5, room.height * 0.4),
          overrideD: 1.8,
        },
      ]),
      balanced: buildSet([
        {
          catalogId: hobId,
          wall: wallE,
          facing: 'E',
          note: 'Ergonomic work triangle with East-facing hob.',
          ratios: [0.72, 0.5],
          overrideW: Math.min(4.8, room.height * 0.42),
          overrideD: 2.2,
        },
        {
          catalogId: 'kitchen_sink',
          wall: wallN,
          facing: 'N',
          note: 'North wet counter & sink with >= 3.5 ft Fire-Water separation.',
          ratios: [0.75, 0.5],
          overrideW: Math.min(4.2, room.width * 0.4),
          overrideD: 2.1,
        },
        {
          catalogId: 'refrigerator',
          wall: wallW,
          facing: 'E',
          note: 'West/NW cold storage for direct grocery access.',
          ratios: [0.2, 0.8],
        },
        {
          catalogId: 'kitchen_island',
          wall: wallS,
          facing: 'N',
          note: 'Central prep island with wrap-around aisle.',
          overrideW: Math.min(4.2, room.width * 0.34),
          overrideD: 2.2,
          centerOverride: true,
        },
      ]),
      max_function: buildSet([
        {
          catalogId: hobId,
          wall: wallE,
          facing: 'E',
          note: 'Extended East cooking run.',
          ratios: [0.65, 0.5],
          overrideW: Math.min(6, room.height * 0.52),
          overrideD: 2.2,
        },
        {
          catalogId: 'kitchen_sink',
          wall: wallN,
          facing: 'N',
          note: 'Full North prep & dishwasher counter.',
          ratios: [0.6, 0.8],
          overrideW: Math.min(5, room.width * 0.48),
          overrideD: 2.1,
        },
        {
          catalogId: 'refrigerator',
          wall: wallS,
          facing: 'N',
          note: 'Double-door fridge anchored on South wall.',
          ratios: [0.16, 0.84],
        },
        {
          catalogId: 'crockery_unit',
          wall: wallW,
          facing: 'E',
          note: 'Full-height West appliance & pantry wall.',
          ratios: [0.5, 0.75],
          overrideW: Math.min(5.5, room.height * 0.5),
          overrideD: 1.9,
        },
      ]),
    };
  }

  // LIVING ROOM
  if (room.roomType === 'living_room') {
    const mainWall = pickBestFreeWall(room, ['S', 'W'], northAngleDeg);
    return {
      vastu_priority: buildSet([
        {
          catalogId: 'sofa_3seat',
          wall: mainWall.wall,
          facing: oppositeCardinal(mainWall.compass),
          note: `Primary sofa anchored against ${mainWall.compass} wall so hosts face ${oppositeCardinal(mainWall.compass)}.`,
          ratios: [0.5, 0.35, 0.65],
        },
        {
          catalogId: 'lounge_chair',
          wall: wallW === mainWall.wall ? wallS : wallW,
          facing: wallW === mainWall.wall ? 'N' : 'E',
          note: 'Secondary lounge chair welcoming morning East/North light.',
          ratios: [0.45, 0.25, 0.75],
        },
        {
          catalogId: 'coffee_table',
          wall: mainWall.wall,
          facing: 'N',
          note: 'Centered conversation table keeping circulation paths >= 3 ft.',
          centerOverride: true,
        },
        {
          catalogId: 'tv_unit',
          wall: wallE,
          facing: 'W',
          note: 'Media console placed on East/SE wall minimizing screen glare.',
          ratios: [0.5, 0.75, 0.25],
          overrideW: Math.min(5.5, room.height * 0.44),
          overrideD: 1.6,
        },
      ]),
      balanced: buildSet([
        {
          catalogId: 'sofa_3seat',
          wall: mainWall.wall,
          facing: oppositeCardinal(mainWall.compass),
          note: 'Anchored conversation sofa facing open light.',
          ratios: [0.45, 0.6],
        },
        {
          catalogId: 'lounge_chair',
          wall: wallW,
          facing: 'E',
          note: 'Accent armchair.',
          ratios: [0.35, 0.7],
        },
        {
          catalogId: 'coffee_table',
          wall: mainWall.wall,
          facing: 'N',
          note: 'Center table.',
          centerOverride: true,
        },
        {
          catalogId: 'tv_unit',
          wall: wallN,
          facing: 'S',
          note: 'Clean opposite-wall media unit.',
          ratios: [0.5, 0.7],
        },
      ]),
      max_function: buildSet([
        {
          catalogId: 'sofa_3seat',
          wall: wallS,
          facing: 'N',
          note: 'Main 3-seat sofa on South wall.',
          ratios: [0.5, 0.3],
        },
        {
          catalogId: 'sofa_3seat',
          wall: wallW,
          facing: 'E',
          note: 'Secondary 3-seat sofa along West wall for L-seating capacity.',
          ratios: [0.5, 0.25],
          overrideW: Math.min(6.2, room.height * 0.48),
          overrideD: 2.8,
        },
        {
          catalogId: 'coffee_table',
          wall: wallS,
          facing: 'N',
          note: 'Central table.',
          centerOverride: true,
        },
        {
          catalogId: 'tv_unit',
          wall: wallE,
          facing: 'W',
          note: 'East-wall entertainment console.',
          ratios: [0.5, 0.7],
        },
      ]),
    };
  }

  // POOJA ROOM
  if (room.roomType === 'pooja_room') {
    return {
      vastu_priority: buildSet([
        {
          catalogId: 'pooja_mandap',
          wall: wallE,
          facing: 'E',
          note: 'Mandir placed along East/NE wall so worshipper faces East while praying.',
          ratios: [0.22, 0.5],
        },
      ]),
      balanced: buildSet([
        {
          catalogId: 'pooja_mandap',
          wall: wallN,
          facing: 'N',
          note: 'Mandir aligned on North-East perimeter with uncluttered meditation floor.',
          ratios: [0.78, 0.5],
        },
      ]),
      max_function: buildSet([
        {
          catalogId: 'pooja_mandap',
          wall: wallE,
          facing: 'E',
          note: 'East-facing altar.',
          ratios: [0.25, 0.5],
        },
        {
          catalogId: 'crockery_unit',
          wall: wallS,
          facing: 'N',
          note: 'Compact South wall storage for sacred texts & lamps.',
          ratios: [0.5, 0.2],
          overrideW: Math.min(3.5, room.width * 0.45),
          overrideD: 1.4,
        },
      ]),
    };
  }

  // BATHROOM / TOILET
  if (room.roomType === 'bathroom') {
    const wcWall = pickBestFreeWall(room, ['S', 'N', 'W'], northAngleDeg);
    return {
      vastu_priority: buildSet([
        {
          catalogId: 'wc_fixture',
          wall: wcWall.wall,
          facing: oppositeCardinal(wcWall.compass),
          note: `WC aligned along North–South axis (${wcWall.compass} wall) avoiding NE corner.`,
          ratios: [0.22, 0.78, 0.5],
        },
        {
          catalogId: 'vanity_counter',
          wall: wallN === wcWall.wall ? wallE : wallN,
          facing: wallN === wcWall.wall ? 'E' : 'N',
          note: 'Wash basin positioned on North/East wall for Water harmony.',
          ratios: [0.75, 0.25],
        },
      ]),
      balanced: buildSet([
        {
          catalogId: 'wc_fixture',
          wall: wallS,
          facing: 'N',
          note: 'N–S seated WC clear of door swing.',
          ratios: [0.25, 0.75],
        },
        {
          catalogId: 'vanity_counter',
          wall: wallE,
          facing: 'W',
          note: 'East-wall vanity.',
          ratios: [0.25, 0.75],
        },
      ]),
      max_function: buildSet([
        {
          catalogId: 'wc_fixture',
          wall: wallS,
          facing: 'N',
          note: 'Compact N–S WC.',
          ratios: [0.2, 0.8],
        },
        {
          catalogId: 'vanity_counter',
          wall: wallN,
          facing: 'S',
          note: 'Double-length vanity.',
          ratios: [0.5, 0.8],
        },
      ]),
    };
  }

  // DINING ROOM
  if (room.roomType === 'dining_room') {
    return {
      vastu_priority: buildSet([
        {
          catalogId: 'dining_6',
          wall: wallW,
          facing: 'E',
          note: 'Dining table centered with primary family seating facing East/North.',
          centerOverride: true,
        },
        {
          catalogId: 'crockery_unit',
          wall: wallS,
          facing: 'N',
          note: 'Crockery sideboard anchored on South/West wall.',
          ratios: [0.5, 0.25, 0.75],
        },
      ]),
      balanced: buildSet([
        {
          catalogId: 'dining_6',
          wall: wallW,
          facing: 'E',
          note: 'Balanced 6-seat dining arrangement with 3 ft pull-out clearance.',
          centerOverride: true,
        },
        {
          catalogId: 'crockery_unit',
          wall: wallW,
          facing: 'E',
          note: 'West wall crockery console.',
          ratios: [0.5, 0.25],
        },
      ]),
      max_function: buildSet([
        {
          catalogId: 'dining_6',
          wall: wallW,
          facing: 'E',
          note: 'Extended dining table.',
          centerOverride: true,
        },
        {
          catalogId: 'crockery_unit',
          wall: wallS,
          facing: 'N',
          note: 'South buffet counter.',
          ratios: [0.5],
        },
      ]),
    };
  }

  // STUDY / OFFICE / DIRECTOR CABIN / WORKSTATIONS / RECEPTION / CASH
  const officeDeskId =
    room.roomType === 'director_cabin'
      ? 'exec_desk'
      : room.roomType === 'reception'
        ? 'reception_desk'
        : room.roomType === 'cash_accounts'
          ? 'cash_counter'
          : room.roomType === 'conference_room'
            ? 'conf_table'
            : 'study_desk';

  const anchor = pickBestFreeWall(room, ['S', 'W'], northAngleDeg);
  return {
    vastu_priority: buildSet([
      {
        catalogId: officeDeskId,
        wall: anchor.wall,
        facing: oppositeCardinal(anchor.compass),
        note: `Primary workstation anchored with solid ${anchor.compass}-wall backing facing ${oppositeCardinal(anchor.compass)}.`,
        ratios: [0.5, 0.35, 0.65],
      },
      {
        catalogId: room.roomType === 'cash_accounts' ? 'safe_locker' : 'bookshelf',
        wall: wallS === anchor.wall ? wallW : wallS,
        facing: wallS === anchor.wall ? 'E' : 'N',
        note: 'Heavy storage/safe anchored on South-West perimeter opening North/East.',
        ratios: [0.22, 0.78],
      },
    ]),
    balanced: buildSet([
      {
        catalogId: officeDeskId,
        wall: anchor.wall,
        facing: oppositeCardinal(anchor.compass),
        note: `Ergonomic desk facing ${oppositeCardinal(anchor.compass)} with glare-free side daylight.`,
        ratios: [0.5, 0.3],
      },
      {
        catalogId: 'bookshelf',
        wall: wallW,
        facing: 'E',
        note: 'West wall reference storage.',
        ratios: [0.5, 0.25],
      },
    ]),
    max_function: buildSet([
      {
        catalogId: officeDeskId,
        wall: wallS,
        facing: 'N',
        note: 'Primary desk facing North.',
        ratios: [0.35, 0.5],
      },
      {
        catalogId: 'workstation',
        wall: wallW,
        facing: 'E',
        note: 'Secondary collaborative workstation facing East.',
        ratios: [0.35, 0.7],
      },
      {
        catalogId: 'bookshelf',
        wall: wallS,
        facing: 'N',
        note: 'Compact South storage.',
        ratios: [0.85, 0.15],
      },
    ]),
  };
}

/**
 * Audits EVERY furniture item in a single room against 8 True-North Vastu & ergonomic rules
 * and computes exact Before -> After fix blocks with plain-language "What to Change" guidance.
 */
export function auditRoomFurniture(
  room: RoomEntity,
  northAngleDeg: number
): FurnitureAuditItem[] {
  const blocks = room.furniture || [];
  if (blocks.length === 0) return [];

  const doorBox = getDoorSwingBox(room);
  const results: FurnitureAuditItem[] = [];

  // Identify key companion items in the same room for cross-item checks (e.g. Hob vs Sink, Bed vs Mirror)
  const hobBlock = blocks.find(
    (b) =>
      b.catalogId === 'kitchen_hob' ||
      b.catalogId === 'l_kitchen_counter' ||
      b.catalogId === 'comm_cookline' ||
      /hob|stove|cook|gas|range/i.test(b.name)
  );
  const bedBlock = blocks.find(
    (b) => b.catalogId.includes('bed') || (b.category === 'bedroom' && /bed/i.test(b.name))
  );

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const bRect = { x: b.x, y: b.y, w: b.width, h: b.depth };
    const otherBlocks = blocks.filter((o) => o.id !== b.id);

    const isOutOfBounds =
      b.x < -0.15 ||
      b.y < -0.15 ||
      b.x + b.width > room.width + 0.15 ||
      b.y + b.depth > room.height + 0.15;

    const hasCollision = otherBlocks.some((o) =>
      rectsOverlap(bRect, { x: o.x, y: o.y, w: o.width, h: o.depth }, 0.3)
    );
    const blocksDoorSwing = rectsOverlap(bRect, doorBox, 0.3);

    const currentWall = inferBlockWall(room, b);
    const quadrant = getBlockQuadrant(room, b, northAngleDeg);
    // Always derive live orientation from actual rotationDeg + True North (fixes stale facingDirection after drag/rotate!)
    const liveDirs = getLiveBlockDirections(room, b, northAngleDeg);
    const currentDir: Direction8 = liveDirs.facingCompass;

    const { w: natW, d: natD } = findCatalogNaturalSize(b);
    const lowerName = b.name.toLowerCase();

    let severity: FurnitureAuditSeverity = 'optimal';
    let ruleChecked = 'Ergonomic Clearance & Wall Anchoring';
    let recommendedCompass: Cardinal4 = liveDirs.backedCompass;
    let recommendedDirection: Direction8 = liveDirs.facingCompass;
    let currentIssue = `Well-aligned in ${quadrant} sector with clear circulation.`;
    let whatToChange = 'No move needed — keep current orientation and 3 ft walkway clear.';
    let scoreGain = 0;

    // 1. BEDS (Headboard direction rule — uses live backed wall from rotationDeg)
    if (b.catalogId.includes('bed') || (b.category === 'bedroom' && /\bbed\b/i.test(lowerName))) {
      ruleChecked = 'Bed Headboard Direction (South / East Preferred)';
      const headDir: Direction8 = liveDirs.backedCompass;
      const bestTarget = pickNearestVastuWall(room, b, ['S', 'E', 'W'], northAngleDeg);
      recommendedCompass = bestTarget.compass;
      recommendedDirection = bestTarget.compass;

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 14;
        currentIssue = `Bed extends outside ${room.name} walls (${room.width}×${room.height} ft) — spatial sync mismatch.`;
        whatToChange = `Clamp and anchor ${b.name} inside ${room.name} with headboard against the nearest ${bestTarget.compass} wall.`;
      } else if (headDir === 'N') {
        severity = 'critical';
        scoreGain = 14;
        currentIssue = `Bed headboard currently points ${headDir} (discouraged in Vastu Shastra — disrupts restful alignment).`;
        whatToChange = `Rotate and move ${b.name} to the nearest compliant ${bestTarget.compass} wall (head pointing ${bestTarget.compass}, feet toward ${oppositeCardinal(bestTarget.compass)}).`;
      } else if (currentWall === 'center') {
        severity = 'needs_change';
        scoreGain = 8;
        currentIssue = 'Bed is floating away from a solid backing wall.';
        whatToChange = `Anchor the headboard firmly against the nearest solid ${bestTarget.compass} wall for grounding and 3 ft side aisles.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 7;
        currentIssue = blocksDoorSwing
          ? 'Bed footprint encroaches on the 3 ft door-swing clearance arc.'
          : 'Bed overlaps an adjacent furniture piece.';
        whatToChange = `Shift ${b.name} cleanly along the ${bestTarget.compass} wall to restore >= 3 ft clear entry walkway.`;
      } else {
        currentIssue = `Headboard anchored toward ${headDir} wall with verified walkway clearance.`;
      }
    }
    // 2. KITCHEN HOB / STOVE / L-KITCHEN COUNTER
    else if (
      b.catalogId === 'kitchen_hob' ||
      b.catalogId === 'l_kitchen_counter' ||
      b.catalogId === 'comm_cookline' ||
      /hob|stove|cook|gas|range|burner|l-shaped kitchen/i.test(lowerName)
    ) {
      ruleChecked = 'Agni (Fire) Cooking Alignment — SE Quadrant Facing East';
      // For wall-mounted cooking counters, the cook stands facing the counter wall (`backedCompass`)
      const cookFaces: Cardinal4 = liveDirs.backedCompass;
      recommendedCompass = 'E';
      recommendedDirection = 'E';
      const badDir = cookFaces === 'S' || cookFaces === 'W';
      const badZone = quadrant === 'NE' || quadrant === 'SW' || quadrant === 'N';

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 13;
        currentIssue = `${b.name} extends outside ${room.name} walls — CAD spatial alignment defect.`;
        whatToChange = `Relocate ${b.name} inside the physical East/SE counter wall so the cook faces East.`;
      } else if (badZone || badDir) {
        severity = quadrant === 'NE' || cookFaces === 'S' ? 'critical' : 'needs_change';
        scoreGain = severity === 'critical' ? 13 : 9;
        currentIssue = `${b.name} sits in the ${quadrant} micro-zone with cook facing ${cookFaces} (conflicts with Fire / East-facing Agni alignment).`;
        whatToChange = `Relocate ${b.name} onto the physical East/SE counter wall so the cook faces East while preparing meals (minimum 3 ft from water sink).`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'Cooking counter crowds adjacent appliance or door clearance.';
        whatToChange = 'Slide cooking counter along the East wall to restore safe 3.5 ft prep aisle.';
      }
    }
    // 3. KITCHEN SINK & RO WATER PURIFIER (Fire-Water separation + NE/N placement)
    else if (
      b.catalogId === 'kitchen_sink' ||
      b.catalogId === 'water_purifier' ||
      /sink|dishwash|purifier|ro water/i.test(lowerName)
    ) {
      ruleChecked = 'Jal (Water) Alignment & Fire–Water Separation (>= 3 ft)';
      recommendedCompass = 'N';
      recommendedDirection = 'N';
      const distToHob = hobBlock
        ? Math.hypot(
            b.x + b.width / 2 - (hobBlock.x + hobBlock.width / 2),
            b.y + b.depth / 2 - (hobBlock.y + hobBlock.depth / 2)
          )
        : 99;
      const fireWaterClash = distToHob < 3.4;

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 12;
        currentIssue = `${b.name} extends outside ${room.name} walls.`;
        whatToChange = 'Clamp water fixture inside the physical North/NE countertop edge.';
      } else if (fireWaterClash) {
        severity = 'critical';
        scoreGain = 12;
        currentIssue = `${b.name} is only ${distToHob.toFixed(1)} ft from the cooking stove — direct Fire–Water elemental clash.`;
        whatToChange = 'Shift water fixture to the physical North/NE countertop edge at least 3.5–4 ft away from the cooking hob.';
      } else if (quadrant === 'SE' || quadrant === 'SW' || quadrant === 'S') {
        severity = 'needs_change';
        scoreGain = 8;
        currentIssue = `${b.name} sits in the ${quadrant} sector rather than North / Northeast Jal zone.`;
        whatToChange = 'Move water fixture to the physical North or Northeast edge for Jal purity.';
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = `${b.name} overlaps adjacent fixture or entry clearance.`;
        whatToChange = 'Slide water fixture cleanly along the North wall away from door swing.';
      }
    }
    // 4. WC / TOILET
    else if (b.catalogId === 'wc_toilet' || b.catalogId === 'wc_fixture' || /wc|toilet|commode/i.test(lowerName)) {
      ruleChecked = 'Sanitary WC Axis (North–South Seating & NE Avoidance)';
      const bestWc = pickNearestVastuWall(room, b, ['S', 'N'], northAngleDeg);
      recommendedCompass = bestWc.compass;
      recommendedDirection = oppositeCardinal(bestWc.compass);
      const isEastWest = currentDir === 'E' || currentDir === 'W';

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 12;
        currentIssue = `WC/Toilet extends outside ${room.name} walls.`;
        whatToChange = `Place WC strictly inside room bounds on the nearest ${bestWc.compass} wall facing North or South.`;
      } else if (quadrant === 'NE' || quadrant === 'CENTER') {
        severity = 'critical';
        scoreGain = 12;
        currentIssue = `WC/Toilet occupies the ${quadrant} micro-zone of the room.`;
        whatToChange = `Re-axis the WC onto the nearest ${bestWc.compass} wall facing North or South, keeping the Northeast corner strictly open for wash/shower.`;
      } else if (isEastWest) {
        severity = 'needs_change';
        scoreGain = 8;
        currentIssue = `WC currently faces ${currentDir} (East–West axis instead of preferred North–South seating axis).`;
        whatToChange = `Rotate WC pan 90° onto the nearest ${bestWc.compass} wall so seating aligns North–South.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'WC overlaps adjacent sanitary fixture or door-swing clearance.';
        whatToChange = `Slide WC along the ${bestWc.compass} wall maintaining North–South alignment.`;
      }
    }
    // 5. WASHING MACHINE / LAUNDRY BAY (NW/SE preferred, avoid NE/SW)
    else if (b.catalogId === 'washing_machine' || /washing|laundry|dryer/i.test(lowerName)) {
      ruleChecked = 'Appliance Agitation Rule (NW Air / SE Zone — Avoid NE & SW)';
      const bestWash = pickNearestVastuWall(room, b, ['W', 'N', 'E'], northAngleDeg);
      recommendedCompass = bestWash.compass;
      recommendedDirection = oppositeCardinal(bestWash.compass);
      if (isOutOfBounds || quadrant === 'NE' || quadrant === 'SW') {
        severity = 'critical';
        scoreGain = 10;
        currentIssue = isOutOfBounds
          ? `Washing Machine extends outside ${room.name} perimeter.`
          : `Washing Machine occupies the sensitive ${quadrant} corner, causing water-agitation or stability disruption.`;
        whatToChange = `Move Washing Machine to the nearest ${bestWash.compass} (NW or SE utility) wall with clean drainage.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'Washing machine blocks utility circulation or door arc.';
        whatToChange = `Slide Washing Machine neatly along the ${bestWash.compass} wall for 3 ft front-load clearance.`;
      }
    }
    // 6. BATHTUB / JACUZZI (N/E/W wet zone draining NE)
    else if (b.catalogId === 'bathtub_jacuzzi' || /bathtub|jacuzzi|tub/i.test(lowerName)) {
      ruleChecked = 'Wet Bathing Zone (N / E / W Wall Draining Toward NE)';
      const bestTub = pickNearestVastuWall(room, b, ['N', 'E', 'W'], northAngleDeg);
      recommendedCompass = bestTub.compass;
      recommendedDirection = oppositeCardinal(bestTub.compass);
      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 9;
        currentIssue = `Bathtub extends beyond ${room.name} boundaries.`;
        whatToChange = `Clamp Bathtub cleanly along the nearest ${bestTub.compass} wall.`;
      } else if (quadrant === 'SE' || quadrant === 'S') {
        severity = 'needs_change';
        scoreGain = 7;
        currentIssue = `Bathtub sits in the ${quadrant} fire/south quadrant.`;
        whatToChange = `Zone Bathtub along the nearest ${bestTub.compass} wall with waste slope oriented toward Northeast.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'Bathtub crowds door-swing or adjacent fixture.';
        whatToChange = `Shift Bathtub along the ${bestTub.compass} wall for unobstructed entry.`;
      }
    }
    // 7. SAFE / TIJORI VAULT (Backed S/W, opening North to Kuber)
    else if (b.catalogId === 'safe_locker' || /safe|tijori|vault|locker/i.test(lowerName)) {
      ruleChecked = 'Kuber Wealth Vault Rule (South/West Backing Opening North)';
      const bestSafe = pickNearestVastuWall(room, b, ['S', 'W'], northAngleDeg);
      recommendedCompass = bestSafe.compass;
      recommendedDirection = oppositeCardinal(bestSafe.compass);
      if (isOutOfBounds || quadrant === 'NE' || quadrant === 'SE' || currentDir === 'S' || currentDir === 'W') {
        severity = 'critical';
        scoreGain = 11;
        currentIssue = isOutOfBounds
          ? `Safe/Tijori lies outside ${room.name} walls.`
          : `Safe/Tijori is positioned in ${quadrant} opening ${currentDir} instead of anchored South/West opening North/East.`;
        whatToChange = `Anchor the vault back flush against the nearest ${bestSafe.compass} wall so the door opens ${oppositeCardinal(bestSafe.compass)} (Kuber prosperity axis).`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'Safe/Tijori crowds entry swing or neighboring storage.';
        whatToChange = `Shift Safe along the ${bestSafe.compass} wall maintaining ${oppositeCardinal(bestSafe.compass)} opening.`;
      }
    }
    // 8. MIRROR / DRESSING TABLE (Mirror facing bed check)
    else if (b.catalogId === 'dressing_table' || /mirror|dressing|dresser/i.test(lowerName)) {
      ruleChecked = 'Mirror Reflection & North/East Wall Placement';
      const bestMirror = pickNearestVastuWall(room, b, ['N', 'E'], northAngleDeg);
      recommendedCompass = bestMirror.compass;
      recommendedDirection = oppositeCardinal(bestMirror.compass);
      const facingBed =
        bedBlock &&
        Math.abs(b.x + b.width / 2 - (bedBlock.x + bedBlock.width / 2)) < Math.max(bedBlock.width, 4.5) &&
        Math.abs(b.y + b.depth / 2 - (bedBlock.y + bedBlock.depth / 2)) > 2;

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 9;
        currentIssue = `Dressing table extends beyond ${room.name} boundary.`;
        whatToChange = `Place dressing table cleanly along the nearest ${bestMirror.compass} wall.`;
      } else if (facingBed) {
        severity = 'needs_change';
        scoreGain = 9;
        currentIssue = 'Dressing mirror aligns directly across from the bed — reflects sleeping occupants.';
        whatToChange = `Shift dressing table sideways to the ${bestMirror.compass} corner wall (out of direct bed sightline) or use a concealed-mirror cabinet.`;
      } else if (quadrant === 'SW' || quadrant === 'S') {
        severity = 'needs_change';
        scoreGain = 5;
        currentIssue = `Dressing table sits on the ${quadrant} wall where daylight is weaker.`;
        whatToChange = `Relocate dressing console to the nearest ${bestMirror.compass} wall.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 5;
        currentIssue = 'Dressing console encroaches on walkway or door arc.';
        whatToChange = `Shift dressing console along the ${bestMirror.compass} wall.`;
      }
    }
    // 9. POOJA MANDIR & MEDITATION PLATFORM
    else if (
      b.catalogId === 'pooja_mandir' ||
      b.catalogId === 'pooja_mandap' ||
      b.catalogId === 'meditation_platform' ||
      b.category === 'pooja' ||
      /mandir|pooja|altar|meditation/i.test(lowerName)
    ) {
      ruleChecked = 'Ishan (NE / East) Sacred & Meditation Alignment';
      const bestPooja = pickNearestVastuWall(room, b, ['E', 'N'], northAngleDeg);
      recommendedCompass = bestPooja.compass;
      recommendedDirection = bestPooja.compass;
      if (isOutOfBounds || quadrant === 'SW' || quadrant === 'S' || quadrant === 'SE' || liveDirs.backedCompass === 'S') {
        severity = 'critical';
        scoreGain = 13;
        currentIssue = isOutOfBounds
          ? `${b.name} sits outside ${room.name} envelope.`
          : `${b.name} is positioned in ${quadrant} backed to ${liveDirs.backedCompass} instead of Northeast/East.`;
        whatToChange = `Move sacred piece to the nearest ${bestPooja.compass}/Northeast wall so worshippers face East or North.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = `${b.name} crowds door clearance or adjacent storage.`;
        whatToChange = `Slide ${b.name} cleanly along the ${bestPooja.compass} wall.`;
      }
    }
    // 10. WORKSTATION / POD / STUDY DESK / EXECUTIVE DESK / MANAGER L-DESK / CASH COUNTER
    else if (
      [
        'study_desk',
        'exec_desk',
        'manager_l_desk',
        'workstation',
        'workstation_pod_4',
        'reception_desk',
        'cash_counter',
      ].includes(b.catalogId) ||
      /desk|workstation|study|cash|billing/i.test(lowerName)
    ) {
      ruleChecked = 'Work & Prosperity Facing (Face North/East with S/W Solid Backing)';
      const bestDesk = pickNearestVastuWall(room, b, ['S', 'W'], northAngleDeg);
      recommendedCompass = bestDesk.compass;
      recommendedDirection = oppositeCardinal(bestDesk.compass);

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 10;
        currentIssue = `${b.name} extends beyond ${room.name} walls.`;
        whatToChange = `Clamp and align ${b.name} on the nearest ${bestDesk.compass} wall facing ${oppositeCardinal(bestDesk.compass)}.`;
      } else if (currentDir === 'S' || currentDir === 'W') {
        severity = 'needs_change';
        scoreGain = 9;
        currentIssue = `${b.name} currently faces ${currentDir} (rotation ${b.rotationDeg}°), leaving occupant facing South/West instead of North/East.`;
        whatToChange = `Rotate and anchor ${b.name} against the nearest ${bestDesk.compass} wall so occupant faces ${oppositeCardinal(bestDesk.compass)} with clear door sightline.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = 'Workstation interferes with entry clearance or neighboring furniture.';
        whatToChange = `Shift ${b.name} along the ${bestDesk.compass} wall for a clear 3 ft entry corridor.`;
      }
    }
    // 11. SOFA / L-SOFA / JHULA / HEAVY STORAGE / WARDROBE / CREDENZA / REFRIGERATOR
    else if (
      [
        'sofa_3seat',
        'l_shaped_sofa',
        'jhula_swing',
        'lounge_chair',
        'waiting_bench',
        'wardrobe',
        'bookshelf',
        'study_credenza',
        'crockery_unit',
        'refrigerator',
      ].includes(b.catalogId) ||
      /sofa|couch|jhula|swing|wardrobe|almirah|closet|credenza|fridge|refrigerator|cupboard/i.test(lowerName)
    ) {
      const isHeavyStorage =
        b.category === 'storage' ||
        b.catalogId === 'refrigerator' ||
        /wardrobe|almirah|closet|credenza|fridge|cupboard/i.test(lowerName);
      ruleChecked = isHeavyStorage
        ? 'Heavy Massing Rule (South / West Wall Anchoring — Keep NE Light)'
        : b.catalogId === 'jhula_swing'
          ? 'Jhula Swing Alignment (East–West Axis Leaving Brahmasthan Clear)'
          : 'Host Seating Alignment (South / West Backing Facing North / East)';
      const bestHeavy = pickNearestVastuWall(
        room,
        b,
        b.catalogId === 'jhula_swing' ? ['N', 'E'] : ['S', 'W'],
        northAngleDeg
      );
      recommendedCompass = bestHeavy.compass;
      recommendedDirection = oppositeCardinal(bestHeavy.compass);

      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 10;
        currentIssue = `${b.name} extends outside ${room.name} walls.`;
        whatToChange = `Clamp ${b.name} inside room perimeter along the nearest ${bestHeavy.compass} wall.`;
      } else if (quadrant === 'NE' || (isHeavyStorage && quadrant === 'N')) {
        severity = isHeavyStorage && quadrant === 'NE' ? 'critical' : 'needs_change';
        scoreGain = severity === 'critical' ? 10 : 7;
        currentIssue = `${b.name} loads the light ${quadrant} sector of ${room.name}, obstructing morning light & openness.`;
        whatToChange = `Move ${b.name} to the nearest ${bestHeavy.compass} wall so heavy mass anchors stability while opening the Northeast corner.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = blocksDoorSwing
          ? `${b.name} blocks the 3 ft door-swing arc.`
          : `${b.name} overlaps another block inside ${room.name}.`;
        whatToChange = `Shift ${b.name} cleanly along the ${bestHeavy.compass} wall to restore ergonomic walkways.`;
      }
    }
    // 12. GENERAL FALLBACK (Out-of-bounds / Collision / Door Clearance check for dining tables, TV units, coffee tables, etc.)
    else {
      const bestGen = pickNearestVastuWall(room, b, ['E', 'S', 'W', 'N'], northAngleDeg);
      recommendedCompass = bestGen.compass;
      recommendedDirection = oppositeCardinal(bestGen.compass);
      if (isOutOfBounds) {
        severity = 'critical';
        scoreGain = 8;
        currentIssue = `${b.name} extends outside ${room.name} walls.`;
        whatToChange = `Reposition ${b.name} cleanly inside ${room.name} bounds along the ${bestGen.compass} edge.`;
      } else if (blocksDoorSwing || hasCollision) {
        severity = 'needs_change';
        scoreGain = 6;
        currentIssue = blocksDoorSwing
          ? `${b.name} intrudes into the 3 ft entry door-swing zone.`
          : `${b.name} overlaps adjacent furniture in ${room.name}.`;
        whatToChange = `Reposition ${b.name} away from the door arc along the nearest ${bestGen.compass} edge to guarantee >= 3 ft clearance.`;
      }
    }

    const recommendedWall = compassToRoomWall(recommendedCompass, northAngleDeg);
    const fixedPos =
      severity === 'optimal'
        ? {
            x: b.x,
            y: b.y,
            width: b.width,
            depth: b.depth,
            rotationDeg: b.rotationDeg,
            clearanceOk: true,
          }
        : placeWithoutCollision({
            room,
            wall: recommendedWall,
            naturalWidth: natW,
            naturalDepth: natD,
            existingBlocks: otherBlocks,
            anchorBlock: b,
            preferredRatios:
              b.catalogId === 'kitchen_hob' || b.catalogId === 'l_kitchen_counter'
                ? [0.78, 0.65, 0.5]
                : b.catalogId === 'kitchen_sink' ||
                    b.catalogId === 'water_purifier' ||
                    b.catalogId === 'pooja_mandir' ||
                    b.catalogId === 'pooja_mandap'
                  ? [0.82, 0.2, 0.5]
                  : [0.5, 0.22, 0.78, 0.35, 0.65],
          });

    const fixedBlock: FurnitureBlock = {
      ...b,
      x: fixedPos.x,
      y: fixedPos.y,
      width: fixedPos.width,
      depth: fixedPos.depth,
      rotationDeg: fixedPos.rotationDeg,
      facingDirection: recommendedDirection,
      clearanceOk: true,
      vastuNote: whatToChange,
      isFixed: severity !== 'optimal',
      originalSnapshot: b.originalSnapshot || {
        x: b.x,
        y: b.y,
        width: b.width,
        depth: b.depth,
        rotationDeg: b.rotationDeg,
        facingDirection: currentDir,
      },
    };

    results.push({
      blockId: b.id,
      roomId: room.id,
      roomName: room.name,
      roomType: room.roomType,
      itemName: b.name,
      catalogId: b.catalogId,
      category: b.category,
      severity,
      ruleChecked,
      currentWall,
      currentDirection: currentDir,
      recommendedWall,
      recommendedDirection,
      currentIssue,
      whatToChange,
      scoreGain,
      hasCollision,
      blocksDoorSwing,
      isDetectedExisting: b.source === 'detected_existing',
      fixedBlock,
    });
  }

  return results;
}

/**
 * Runs a complete whole-floor Furniture Vastu Audit across every room on a floor,
 * emitting deduplicated spatial diagnostic trace events for CAD sync verification.
 */
export function auditFloorFurniture(
  floor: FloorPlan,
  northAngleDeg: number
): FloorFurnitureAuditReport {
  const allItems: FurnitureAuditItem[] = [];
  for (const room of floor.rooms) {
    allItems.push(...auditRoomFurniture(room, northAngleDeg));
  }

  const totalItems = allItems.length;
  const detectedExistingCount = allItems.filter((i) => i.isDetectedExisting).length;
  const criticalCount = allItems.filter((i) => i.severity === 'critical').length;
  const needsChangeCount = allItems.filter((i) => i.severity === 'needs_change').length;
  const alignedCount = allItems.filter((i) => i.severity === 'optimal').length;

  const baseScore =
    totalItems === 0
      ? 74
      : Math.max(
          28,
          Math.min(
            98,
            Math.round(
              95 -
                (criticalCount * 15 + needsChangeCount * 7) /
                  Math.max(1, Math.sqrt(totalItems * 0.65))
            )
          )
        );
  const totalPotentialGain = allItems.reduce((sum, item) => sum + item.scoreGain, 0);
  const projectedFixedScore =
    totalItems === 0
      ? 92
      : Math.min(98, Math.max(baseScore, Math.round(baseScore + Math.min(98 - baseScore, totalPotentialGain * 0.65))));

  const rank: Record<FurnitureAuditSeverity, number> = { critical: 0, needs_change: 1, optimal: 2 };
  allItems.sort((a, b) => rank[a.severity] - rank[b.severity]);

  const syncReport = computeFloorCadSpatialSyncReport(floor, northAngleDeg);
  const sig = `${floor.id}|${northAngleDeg}|${floor.rooms.length}|${totalItems}|${criticalCount}|${needsChangeCount}|${alignedCount}|${syncReport.cadPrimitiveCount}|${syncReport.furnLayerPrimitiveCount}|${syncReport.cadDriftFt}|${syncReport.outOfBoundsBlockIds.length}`;
  if (sig !== lastAuditSignature) {
    lastAuditSignature = sig;
    recordSpatialDiagnosticEvent({
      source: 'FURNITURE_AUDIT',
      level: criticalCount > 0 || syncReport.outOfBoundsBlockIds.length > 0 ? 'warn' : 'ok',
      stage: 'FLOOR_AUDIT',
      message: `Audited ${totalItems} block(s) across ${floor.rooms.length} room(s) at N ${northAngleDeg}° — ${alignedCount} compliant, ${needsChangeCount} adjustment, ${criticalCount} critical (Score ${baseScore} → ${projectedFixedScore}).`,
      details: {
        floorId: floor.id,
        northAngleDeg,
        totalItems,
        alignedCount,
        needsChangeCount,
        criticalCount,
        cadPrimitiveCount: syncReport.cadPrimitiveCount,
        furnLayerPrimitiveCount: syncReport.furnLayerPrimitiveCount,
        cadDriftFt: syncReport.cadDriftFt,
        outOfBoundsBlocks: syncReport.outOfBoundsBlockIds.length,
      },
    });
    if (!syncReport.isSynced) {
      recordSpatialDiagnosticEvent({
        source: 'CAD_SPATIAL_SYNC',
        level: 'warn',
        stage: 'SYNC_DRIFT_CHECK',
        message: syncReport.issues.join(' | '),
        details: {
          roomsBoundsFt: syncReport.roomsBoundsFt,
          cadBoundsFt: syncReport.cadBoundsFt,
          cadDriftFt: syncReport.cadDriftFt,
          outOfBoundsRoomIds: syncReport.outOfBoundsRoomIds,
          outOfBoundsBlockCount: syncReport.outOfBoundsBlockIds.length,
        },
      });
    }
  }

  return {
    totalItems,
    detectedExistingCount,
    alignedCount,
    needsChangeCount,
    criticalCount,
    furnitureVastuScore: baseScore,
    projectedFixedScore,
    items: allItems,
  };
}

/**
 * Applies a 1-click Vastu fix to a single furniture item inside a room, preserving its originalSnapshot.
 */
export function applySingleFurnitureFix(
  room: RoomEntity,
  blockId: string,
  northAngleDeg: number
): RoomEntity {
  const auditItems = auditRoomFurniture(room, northAngleDeg);
  const targetAudit = auditItems.find((a) => a.blockId === blockId);
  if (!targetAudit || targetAudit.severity === 'optimal') return room;

  const orig = (room.furniture || []).find((b) => b.id === blockId);
  const nextFurniture = (room.furniture || []).map((b) =>
    b.id === blockId ? targetAudit.fixedBlock : b
  );

  // Sync room-level bed/cooking/seating direction metadata so Room Vastu & overall score immediately improve too!
  const patch: Partial<RoomEntity> = { furniture: nextFurniture };
  if (targetAudit.catalogId.includes('bed')) {
    patch.bedHeadDirection = targetAudit.recommendedDirection;
  }
  if (
    targetAudit.catalogId === 'kitchen_hob' ||
    targetAudit.catalogId === 'l_kitchen_counter' ||
    targetAudit.catalogId === 'comm_cookline'
  ) {
    patch.cookingFacingDirection = targetAudit.recommendedDirection;
  }
  if (
    targetAudit.catalogId.includes('sofa') ||
    targetAudit.catalogId.includes('desk') ||
    targetAudit.catalogId === 'workstation'
  ) {
    patch.seatingFacingDirection = targetAudit.recommendedDirection;
  }

  if (orig) {
    const moveDistFt = Number(
      Math.hypot(targetAudit.fixedBlock.x - orig.x, targetAudit.fixedBlock.y - orig.y).toFixed(2)
    );
    const rotDelta = angularRotationDeltaDeg(orig.rotationDeg, targetAudit.fixedBlock.rotationDeg);
    recordSpatialDiagnosticEvent({
      source: 'FURNITURE_FIX',
      level: 'ok',
      stage: 'SINGLE_ITEM_FIX',
      message: `Resolved ${targetAudit.itemName} in ${room.name}: rot ${orig.rotationDeg}° → ${targetAudit.fixedBlock.rotationDeg}° (Δ${rotDelta}°), shift ${moveDistFt} ft to ${targetAudit.recommendedWall} wall.`,
      details: {
        roomId: room.id,
        blockId,
        from: { x: orig.x, y: orig.y, rot: orig.rotationDeg, dir: targetAudit.currentDirection },
        to: {
          x: targetAudit.fixedBlock.x,
          y: targetAudit.fixedBlock.y,
          rot: targetAudit.fixedBlock.rotationDeg,
          dir: targetAudit.recommendedDirection,
        },
      },
    });
  }

  return { ...room, ...patch };
}

/**
 * Fixes ALL critical & needs_change furniture violations inside a room sequentially using nearest
 * Vastu-compliant rotation & wall-anchored position adjustments so fixed pieces never collide!
 */
export function applyAllRoomFurnitureFixes(room: RoomEntity, northAngleDeg: number): RoomEntity {
  const auditItems = auditRoomFurniture(room, northAngleDeg);
  const actionable = auditItems.filter((a) => a.severity !== 'optimal');
  if (actionable.length === 0) return room;

  const settled: FurnitureBlock[] = [];
  let nextBedHead = room.bedHeadDirection;
  let nextCookingFacing = room.cookingFacingDirection;
  let nextSeatingFacing = room.seatingFacingDirection;

  // Keep already-optimal items anchored first
  for (const b of room.furniture || []) {
    const a = auditItems.find((x) => x.blockId === b.id);
    if (!a || a.severity === 'optimal') {
      settled.push(b);
    }
  }

  // Place each fixed item sequentially with nearest-position collision avoidance against already-settled pieces
  for (const item of actionable) {
    const orig = (room.furniture || []).find((b) => b.id === item.blockId);
    if (!orig) continue;
    const { w: natW, d: natD } = findCatalogNaturalSize(orig);
    const pos = placeWithoutCollision({
      room,
      wall: item.recommendedWall,
      naturalWidth: natW,
      naturalDepth: natD,
      existingBlocks: settled,
      anchorBlock: orig,
      preferredRatios:
        item.catalogId === 'kitchen_hob' || item.catalogId === 'l_kitchen_counter'
          ? [0.78, 0.62, 0.45]
          : item.catalogId === 'kitchen_sink' ||
              item.catalogId === 'water_purifier' ||
              item.catalogId === 'pooja_mandir' ||
              item.catalogId === 'pooja_mandap'
            ? [0.82, 0.18, 0.5]
            : [0.5, 0.2, 0.8, 0.35, 0.65],
    });
    settled.push({
      ...orig,
      x: pos.x,
      y: pos.y,
      width: pos.width,
      depth: pos.depth,
      rotationDeg: pos.rotationDeg,
      facingDirection: item.recommendedDirection,
      clearanceOk: true,
      vastuNote: item.whatToChange,
      isFixed: true,
      originalSnapshot: orig.originalSnapshot || {
        x: orig.x,
        y: orig.y,
        width: orig.width,
        depth: orig.depth,
        rotationDeg: orig.rotationDeg,
        facingDirection: item.currentDirection,
      },
    });
    if (item.catalogId.includes('bed')) nextBedHead = item.recommendedDirection;
    if (
      item.catalogId === 'kitchen_hob' ||
      item.catalogId === 'l_kitchen_counter' ||
      item.catalogId === 'comm_cookline'
    ) {
      nextCookingFacing = item.recommendedDirection;
    }
    if (item.catalogId.includes('sofa') || item.catalogId.includes('desk') || item.catalogId === 'workstation') {
      nextSeatingFacing = item.recommendedDirection;
    }
  }

  recordSpatialDiagnosticEvent({
    source: 'FURNITURE_FIX',
    level: 'ok',
    stage: 'ROOM_FIX_ALL',
    message: `Applied nearest Vastu rotation & position fixes to ${actionable.length} block(s) in ${room.name}.`,
    details: { roomId: room.id, fixedCount: actionable.length, northAngleDeg },
  });

  return {
    ...room,
    bedHeadDirection: nextBedHead,
    cookingFacingDirection: nextCookingFacing,
    seatingFacingDirection: nextSeatingFacing,
    furniture: settled,
  };
}

/**
 * Resolves ALL non-compliant furniture placement issues across the ENTIRE floor plan
 * by applying nearest Vastu-compliant rotation & position adjustments automatically,
 * updating room metadata, and re-syncing `I-FURN-VASTU` CAD vector primitives.
 */
export function applyAllFloorFurnitureFixes(
  floor: FloorPlan,
  northAngleDeg: number
): {
  floor: FloorPlan;
  fixedCount: number;
  roomsTouched: number;
  remainingIssues: number;
  beforeScore: number;
  afterScore: number;
} {
  const beforeAudit = auditFloorFurniture(floor, northAngleDeg);
  let fixedCount = 0;
  let roomsTouched = 0;

  const updatedRooms = floor.rooms.map((r) => {
    const roomBefore = auditRoomFurniture(r, northAngleDeg);
    const actionableCount = roomBefore.filter((i) => i.severity !== 'optimal').length;
    if (actionableCount === 0) return r;
    fixedCount += actionableCount;
    roomsTouched += 1;
    return applyAllRoomFurnitureFixes(r, northAngleDeg);
  });

  const syncedFloor = syncFurnitureCadLayer({
    ...floor,
    rooms: updatedRooms,
  });

  const afterAudit = auditFloorFurniture(syncedFloor, northAngleDeg);
  const remainingIssues = afterAudit.criticalCount + afterAudit.needsChangeCount;

  recordSpatialDiagnosticEvent({
    source: 'FURNITURE_FIX',
    level: remainingIssues === 0 ? 'ok' : 'warn',
    stage: 'FLOOR_FIX_ALL',
    message: `Whole-floor Fix All resolved ${fixedCount} non-compliant block(s) across ${roomsTouched} room(s). Furniture score ${beforeAudit.furnitureVastuScore} → ${afterAudit.furnitureVastuScore}/100 (${remainingIssues} remaining).`,
    details: {
      floorId: floor.id,
      fixedCount,
      roomsTouched,
      remainingIssues,
      beforeScore: beforeAudit.furnitureVastuScore,
      afterScore: afterAudit.furnitureVastuScore,
    },
  });

  return {
    floor: syncedFloor,
    fixedCount,
    roomsTouched,
    remainingIssues,
    beforeScore: beforeAudit.furnitureVastuScore,
    afterScore: afterAudit.furnitureVastuScore,
  };
}

/**
 * Reverts any fixed furniture blocks back to their originally detected/uploaded positions.
 */
export function revertRoomFurnitureToOriginal(room: RoomEntity): RoomEntity {
  const reverted = (room.furniture || []).map((b) => {
    if (!b.originalSnapshot) return b;
    return {
      ...b,
      x: b.originalSnapshot.x,
      y: b.originalSnapshot.y,
      width: b.originalSnapshot.width,
      depth: b.originalSnapshot.depth,
      rotationDeg: b.originalSnapshot.rotationDeg,
      facingDirection: b.originalSnapshot.facingDirection,
      isFixed: false,
    };
  });
  return { ...room, furniture: reverted };
}

/**
 * Preserves existing furniture coordinates when a room is moved or resized.
 * Never resets or regenerates manually placed blocks; only gently clamps coordinates
 * if the room shrinks smaller than a block's footprint, and refreshes directional tags.
 */
export function reconcileFurnitureAfterRoomEdit(
  prevRoom: RoomEntity,
  nextRoom: RoomEntity,
  northAngleDeg: number
): FurnitureBlock[] {
  const existing = prevRoom.furniture || [];
  if (existing.length === 0) return nextRoom.furniture || [];

  return existing.map((b) => {
    const fitsInside =
      b.x >= 0 &&
      b.y >= 0 &&
      b.x + b.width <= nextRoom.width + 0.05 &&
      b.y + b.depth <= nextRoom.height + 0.05;

    const clamped = fitsInside
      ? { x: b.x, y: b.y, width: b.width, depth: b.depth }
      : clampBlockInsideRoom(nextRoom, b.x, b.y, b.width, b.depth);

    const draft: FurnitureBlock = {
      ...b,
      x: Number(clamped.x.toFixed(2)),
      y: Number(clamped.y.toFixed(2)),
      width: Number(clamped.width.toFixed(2)),
      depth: Number(clamped.depth.toFixed(2)),
    };

    const live = getLiveBlockDirections(nextRoom, draft, northAngleDeg);
    return {
      ...draft,
      facingDirection: draft.catalogId.includes('bed')
        ? live.backedCompass
        : live.facingCompass,
    };
  });
}

/**
 * Updates directional facing metadata across all rooms when True North changes,
 * strictly preserving every furniture block's placed (x, y, width, depth, rotationDeg).
 */
export function recalculateFurnitureDirectionsForNorth(
  rooms: RoomEntity[],
  northAngleDeg: number
): RoomEntity[] {
  return rooms.map((r) => {
    if (!r.furniture || r.furniture.length === 0) return r;
    const updatedFurniture = r.furniture.map((b) => {
      const live = getLiveBlockDirections(r, b, northAngleDeg);
      return {
        ...b,
        facingDirection: b.catalogId.includes('bed')
          ? live.backedCompass
          : live.facingCompass,
      };
    });
    return {
      ...r,
      furniture: updatedFurniture,
    };
  });
}

export interface DroppedPlacementResolution {
  blocks: FurnitureBlock[];
  snappedWall?: RoomWall;
  snappedWallLabel: string;
  complianceStatus: FurnitureAuditSeverity;
  hasConflict: boolean;
  conflictReason?: string;
}

/**
 * Resolves live ghost preview & final drop coordinates when dragging an individual architectural
 * Vastu CAD block onto either the Whole-Floor or Single-Room canvas.
 */
export function resolveDroppedBlockPlacement(params: {
  room: RoomEntity;
  catalogItem: FurnitureCatalogItem;
  dropXFt?: number;
  dropYFt?: number;
  northAngleDeg: number;
  snapToVastuWall: boolean;
  manualRotationOffset?: number;
  existingBlocks?: FurnitureBlock[];
}): DroppedPlacementResolution {
  const {
    room,
    catalogItem,
    dropXFt,
    dropYFt,
    northAngleDeg,
    snapToVastuWall,
    manualRotationOffset = 0,
    existingBlocks = room.furniture || [],
  } = params;

  const doorBox = getDoorSwingBox(room);
  const idealWalls: Cardinal4[] =
    catalogItem.idealAnchorWalls && catalogItem.idealAnchorWalls.length > 0
      ? catalogItem.idealAnchorWalls
      : ['S', 'W'];
  const bestIdeal = pickBestFreeWall(room, idealWalls, northAngleDeg);

  let placedX: number;
  let placedY: number;
  let placedW: number;
  let placedD: number;
  let rotDeg: number;
  let snappedWall: RoomWall | undefined;
  let snappedWallLabel: string;
  let facingDir: Direction8;

  if (snapToVastuWall) {
    // Allow dropping near a preferred along-wall ratio when dragging in Single-Room view
    let preferredRatio = 0.5;
    if (typeof dropXFt === 'number' && typeof dropYFt === 'number') {
      if (bestIdeal.wall === 'top' || bestIdeal.wall === 'bottom') {
        preferredRatio = Math.max(0.12, Math.min(0.88, dropXFt / Math.max(1, room.width)));
      } else {
        preferredRatio = Math.max(0.12, Math.min(0.88, dropYFt / Math.max(1, room.height)));
      }
    }
    const pos = placeWithoutCollision({
      room,
      wall: bestIdeal.wall,
      naturalWidth: catalogItem.widthFt,
      naturalDepth: catalogItem.depthFt,
      existingBlocks,
      preferredRatios: [preferredRatio, 0.5, 0.2, 0.8, 0.35, 0.65],
    });
    const finalRot = ((pos.rotationDeg + manualRotationOffset) % 360 + 360) % 360;
    const extraSwap = (manualRotationOffset % 180) !== 0;
    const clamped = extraSwap
      ? clampBlockInsideRoom(room, pos.x, pos.y, pos.depth, pos.width)
      : { x: pos.x, y: pos.y, width: pos.width, depth: pos.depth };

    placedX = clamped.x;
    placedY = clamped.y;
    placedW = clamped.width;
    placedD = clamped.depth;
    rotDeg = finalRot;
    snappedWall = bestIdeal.wall;
    facingDir = catalogItem.id.includes('bed')
      ? bestIdeal.compass
      : oppositeCardinal(bestIdeal.compass);
    snappedWallLabel = `Snapped to True ${bestIdeal.compass} Wall · ${catalogItem.badgeLabel || `Faces ${facingDir}`}`;
  } else {
    const finalRot = ((manualRotationOffset % 360) + 360) % 360;
    const swapped = finalRot === 90 || finalRot === 270;
    const natW = swapped ? catalogItem.depthFt : catalogItem.widthFt;
    const natD = swapped ? catalogItem.widthFt : catalogItem.depthFt;
    const rawX =
      typeof dropXFt === 'number'
        ? Math.round((dropXFt - natW / 2) * 4) / 4
        : (room.width - natW) / 2;
    const rawY =
      typeof dropYFt === 'number'
        ? Math.round((dropYFt - natD / 2) * 4) / 4
        : (room.height - natD) / 2;
    const clamped = clampBlockInsideRoom(room, rawX, rawY, natW, natD);
    placedX = clamped.x;
    placedY = clamped.y;
    placedW = clamped.width;
    placedD = clamped.depth;
    rotDeg = finalRot;
    const inferredW = inferBlockWall(room, {
      id: 'preview',
      catalogId: catalogItem.id,
      name: catalogItem.name,
      category: catalogItem.category,
      x: placedX,
      y: placedY,
      width: placedW,
      depth: placedD,
      rotationDeg: rotDeg,
    });
    snappedWall = inferredW === 'center' ? undefined : inferredW;
    const wallCompass = inferredW === 'center' ? 'CENTER' : roomWallToCompass(inferredW, northAngleDeg);
    facingDir = wallCompass === 'CENTER' ? 'N' : oppositeCardinal(wallCompass);
    snappedWallLabel = `Free Place (${placedX.toFixed(1)}, ${placedY.toFixed(1)} ft) · Rot ${rotDeg}°`;
  }

  const candRect = { x: placedX, y: placedY, w: placedW, h: placedD };
  const hitsDoor = rectsOverlap(candRect, doorBox, 0.25);
  const hitsBlock = existingBlocks.some((eb) =>
    rectsOverlap(candRect, { x: eb.x, y: eb.y, w: eb.width, h: eb.depth }, 0.25)
  );

  const previewBlock: FurnitureBlock = {
    id: `fb_drop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    catalogId: catalogItem.id,
    name: catalogItem.name,
    category: catalogItem.category,
    x: placedX,
    y: placedY,
    width: placedW,
    depth: placedD,
    rotationDeg: rotDeg,
    facingDirection: facingDir,
    clearanceOk: !hitsDoor && !hitsBlock,
    vastuNote: catalogItem.vastuRule,
    source: 'manual',
    manualLocked: true,
  };

  // Run live audit on temporary room to compute real compliance badge
  const tempAudit = auditRoomFurniture(
    { ...room, furniture: [...existingBlocks, previewBlock] },
    northAngleDeg
  );
  const selfAudit = tempAudit.find((a) => a.blockId === previewBlock.id);

  return {
    blocks: [previewBlock],
    snappedWall,
    snappedWallLabel,
    complianceStatus: selfAudit?.severity || (hitsDoor || hitsBlock ? 'needs_change' : 'optimal'),
    hasConflict: hitsDoor || hitsBlock,
    conflictReason: hitsDoor
      ? 'Door swing clearance zone'
      : hitsBlock
        ? 'Overlaps existing block'
        : undefined,
  };
}

/**
 * Resolves a pre-aligned multi-piece Vastu suite dynamically calibrated to True North (`northAngleDeg`),
 * scaling proportionally for compact rooms without overlapping existing pieces or door swing.
 */
export function resolveDroppedSuitePlacement(params: {
  room: RoomEntity;
  suite: VastuFurnitureSuite;
  northAngleDeg: number;
  existingBlocks?: FurnitureBlock[];
}): DroppedPlacementResolution {
  const { room, suite, northAngleDeg, existingBlocks = room.furniture || [] } = params;
  const settled: FurnitureBlock[] = [...existingBlocks];
  const created: FurnitureBlock[] = [];
  const scaleFactor = Math.min(1, Math.min(room.width / 11.5, room.height / 10.0));
  const clampedScale = Math.max(0.68, scaleFactor);

  for (let i = 0; i < suite.items.length; i++) {
    const spec = suite.items[i];
    const lib = FURNITURE_LIBRARY.find((f) => f.id === spec.catalogId);
    if (!lib) continue;

    const natW = Number(Math.max(1.5, lib.widthFt * clampedScale).toFixed(1));
    const natD = Number(Math.max(1.4, lib.depthFt * clampedScale).toFixed(1));
    const wallPick = pickBestFreeWall(room, spec.preferredCompassWalls, northAngleDeg);

    let block: FurnitureBlock;
    if (spec.centerOverride) {
      const c = clampBlockInsideRoom(
        room,
        (room.width - natW) / 2,
        (room.height - natD) / 2,
        natW,
        natD
      );
      block = {
        id: `suite_${suite.id}_${Date.now()}_${i}`,
        catalogId: lib.id,
        name: lib.name,
        category: lib.category,
        ...c,
        rotationDeg: wallToFacingRotationDeg(wallPick.wall),
        facingDirection: spec.facing,
        clearanceOk: true,
        vastuNote: spec.note,
        source: 'manual',
        manualLocked: true,
      };
    } else {
      const pos = placeWithoutCollision({
        room,
        wall: wallPick.wall,
        naturalWidth: natW,
        naturalDepth: natD,
        existingBlocks: settled,
        preferredRatios: spec.ratios || [0.5, 0.2, 0.8, 0.35, 0.65],
      });
      block = {
        id: `suite_${suite.id}_${Date.now()}_${i}`,
        catalogId: lib.id,
        name: lib.name,
        category: lib.category,
        x: pos.x,
        y: pos.y,
        width: pos.width,
        depth: pos.depth,
        rotationDeg: pos.rotationDeg,
        facingDirection: spec.facing,
        clearanceOk: pos.clearanceOk,
        vastuNote: spec.note,
        source: 'manual',
      };
    }
    settled.push(block);
    created.push(block);
  }

  const anyConflict = created.some((b) => !b.clearanceOk);
  return {
    blocks: created,
    snappedWallLabel: `${suite.name} · ${suite.vastuSummary}`,
    complianceStatus: anyConflict ? 'needs_change' : 'optimal',
    hasConflict: anyConflict,
    conflictReason: anyConflict ? 'Compact room — minor clearance squeeze' : undefined,
  };
}

/**
 * Keeps the `I-FURN-VASTU` CAD layer entity count AND actual vector polyline primitives
 * synchronized in floor feet coordinates with placed furniture across a floor.
 */
export function syncFurnitureCadLayer(floor: FloorPlan): FloorPlan {
  const totalFurn = floor.rooms.reduce((sum, r) => sum + (r.furniture?.length || 0), 0);
  const existingLayers: CadLayerConfig[] = floor.cadLayers || [];
  const hasLayer = existingLayers.some((l) => l.name === 'I-FURN-VASTU');

  const nextLayers: CadLayerConfig[] = hasLayer
    ? existingLayers.map((l) =>
        l.name === 'I-FURN-VASTU'
          ? { ...l, entityCount: Math.max(1, totalFurn), visible: true }
          : l
      )
    : [
        ...existingLayers,
        {
          name: 'I-FURN-VASTU',
          category: 'furniture',
          color: '#7C3AED',
          entityCount: Math.max(1, totalFurn),
          visible: true,
          vastuWeight: 1.0,
          dominantZone: 'CENTER',
          vastuImpactNote: 'True-North calibrated Vastu furniture & fixture CAD blocks.',
        },
      ];

  // Emit authentic I-FURN-VASTU closed polyline footprints in floor-feet space for spatial sync
  const basePrimitives = (floor.cadVectorPrimitives || []).filter(
    (p) => p.layer !== 'I-FURN-VASTU'
  );
  const furnPrimitives: CadVectorPrimitive[] = [];
  for (const r of floor.rooms) {
    for (const b of r.furniture || []) {
      const fx = r.x + b.x;
      const fy = r.y + b.y;
      const fw = b.width;
      const fd = b.depth;
      const cx = fx + fw / 2;
      const cy = fy + fd / 2;
      const rad = ((b.rotationDeg || 0) * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const rotCorner = (dx: number, dy: number) => ({
        x: Number((cx + dx * cosR - dy * sinR).toFixed(2)),
        y: Number((cy + dx * sinR + dy * cosR).toFixed(2)),
      });
      furnPrimitives.push({
        kind: 'polyline',
        layer: 'I-FURN-VASTU',
        color: '#7C3AED',
        closed: true,
        pts: [
          rotCorner(-fw / 2, -fd / 2),
          rotCorner(fw / 2, -fd / 2),
          rotCorner(fw / 2, fd / 2),
          rotCorner(-fw / 2, fd / 2),
        ],
      });
    }
  }

  return {
    ...floor,
    cadLayers: nextLayers,
    cadVectorPrimitives: [...basePrimitives, ...furnPrimitives],
  };
}

