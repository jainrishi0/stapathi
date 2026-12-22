import {
  FloorPlan,
  FurnitureBlock,
  Point2D,
  RoomEntity,
  RoomOpening,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';
import { getFloorBounds } from './geometryEngine';

export interface ResolvedArchitecturalFloor {
  walls: StructuralWallEntity[];
  columns: StructuralColumnEntity[];
  shafts: StructuralShaftEntity[];
  rooms: RoomEntity[];
  openingsByRoomId: Record<string, RoomOpening[]>;
  wallThicknessSummary: {
    exteriorIn: number;
    interiorIn: number;
    partitionIn?: number;
    exteriorCount: number;
    interior6Count: number;
    partitionCount: number;
    sampleCount: number;
    summary: string;
  };
  synthesized: {
    walls: boolean;
    columns: boolean;
    shafts: boolean;
    openings: boolean;
  };
}

export interface ArchitecturalClearanceZone {
  id: string;
  roomId: string;
  kind: 'door_swing' | 'window_light' | 'column_keepout';
  label: string;
  /** Room-local coordinates in feet */
  xFt: number;
  yFt: number;
  widthFt: number;
  depthFt: number;
  blocked: boolean;
  blockingFurnitureIds: string[];
  blockingFurnitureNames: string[];
}

export interface FurnitureClearanceSummary {
  zones: ArchitecturalClearanceZone[];
  blockedCount: number;
  doorConflicts: number;
  windowConflicts: number;
  columnConflicts: number;
  blockedFurnitureIds: Set<string>;
}

const WET_OR_THIN_PARTITION_TYPES = new Set<RoomEntity['roomType']>([
  'bathroom',
  'toilet',
  'utility',
  'storage',
  'wardrobe',
  'pantry',
  'balcony',
  'server_room',
]);

const TALL_WINDOW_BLOCKERS = /wardrobe|cupboard|almirah|closet|fridge|refrigerator|bookshelf|bookcase|cabinet|tall|locker|rack|shelf|safe/i;

function isPointInsideRoomBox(px: number, py: number, r: RoomEntity, pad = 0.05): boolean {
  if (r.polygon && r.polygon.length >= 3) {
    let inside = false;
    for (let i = 0, j = r.polygon.length - 1; i < r.polygon.length; j = i++) {
      const xi = r.polygon[i].x;
      const yi = r.polygon[i].y;
      const xj = r.polygon[j].x;
      const yj = r.polygon[j].y;
      const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }
  return px >= r.x + pad && px <= r.x + r.width - pad && py >= r.y + pad && py <= r.y + r.height - pad;
}

function getRoomBoundaryEdges(r: RoomEntity): Array<{ x1: number; y1: number; x2: number; y2: number; room: RoomEntity }> {
  if (r.polygon && r.polygon.length >= 3) {
    const edges: Array<{ x1: number; y1: number; x2: number; y2: number; room: RoomEntity }> = [];
    for (let i = 0; i < r.polygon.length; i++) {
      const a = r.polygon[i];
      const b = r.polygon[(i + 1) % r.polygon.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) >= 0.4) {
        edges.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, room: r });
      }
    }
    return edges;
  }
  return [
    { x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y, room: r },
    { x1: r.x + r.width, y1: r.y, x2: r.x + r.width, y2: r.y + r.height, room: r },
    { x1: r.x + r.width, y1: r.y + r.height, x2: r.x, y2: r.y + r.height, room: r },
    { x1: r.x, y1: r.y + r.height, x2: r.x, y2: r.y, room: r },
  ];
}

/**
 * Synthesizes deduplicated 9" exterior perimeter walls, 6" interior structural walls,
 * and 4.5" thin wet/utility partition walls from room footprints (rectangular or polygonal).
 */
function synthesizeArchitecturalWalls(floor: FloorPlan): StructuralWallEntity[] {
  const rooms = floor.rooms || [];
  if (rooms.length === 0) return [];

  const bounds = getFloorBounds(floor);
  const rawEdges = rooms.flatMap(getRoomBoundaryEdges);

  // Deduplicate overlapping collinear orthogonal edges and keep angled edges directly
  const walls: StructuralWallEntity[] = [];

  type OrthoSeg = { fixed: number; start: number; end: number; rooms: RoomEntity[] };
  const horizGroups = new Map<number, OrthoSeg[]>();
  const vertGroups = new Map<number, OrthoSeg[]>();
  const angledEdges: Array<{ x1: number; y1: number; x2: number; y2: number; room: RoomEntity }> = [];

  const snapCoord = (v: number) => Math.round(v * 4) / 4; // 0.25 ft snap

  for (const e of rawEdges) {
    const dx = Math.abs(e.x2 - e.x1);
    const dy = Math.abs(e.y2 - e.y1);
    if (dy <= 0.12 && dx >= 0.5) {
      const y = snapCoord((e.y1 + e.y2) / 2);
      const s = Math.min(e.x1, e.x2);
      const t = Math.max(e.x1, e.x2);
      const list = horizGroups.get(y) || [];
      list.push({ fixed: y, start: s, end: t, rooms: [e.room] });
      horizGroups.set(y, list);
    } else if (dx <= 0.12 && dy >= 0.5) {
      const x = snapCoord((e.x1 + e.x2) / 2);
      const s = Math.min(e.y1, e.y2);
      const t = Math.max(e.y1, e.y2);
      const list = vertGroups.get(x) || [];
      list.push({ fixed: x, start: s, end: t, rooms: [e.room] });
      vertGroups.set(x, list);
    } else if (Math.hypot(dx, dy) >= 0.6) {
      angledEdges.push(e);
    }
  }

  const emitAtomicOrthoWalls = (
    groups: Map<number, OrthoSeg[]>,
    orientation: 'H' | 'V'
  ) => {
    for (const [fixed, segs] of groups) {
      // Collect all split points along this wall line so exterior and interior sub-spans are classified accurately
      const cutsSet = new Set<number>();
      for (const seg of segs) {
        cutsSet.add(Number(seg.start.toFixed(2)));
        cutsSet.add(Number(seg.end.toFixed(2)));
      }
      const cuts = Array.from(cutsSet).sort((a, b) => a - b);

      // Build atomic intervals and merge adjacent intervals that have identical wall class + thickness
      interface AtomicRun {
        start: number;
        end: number;
        isExterior: boolean;
        thicknessIn: number;
      }
      const runs: AtomicRun[] = [];

      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i];
        const b = cuts[i + 1];
        if (b - a < 0.4) continue;
        const mid = (a + b) / 2;

        // Find rooms bordering this atomic interval
        const touching = segs
          .filter((s) => s.start <= mid + 0.08 && s.end >= mid - 0.08)
          .flatMap((s) => s.rooms);
        if (touching.length === 0) continue;

        const probeOffset = 0.65;
        const p1 = orientation === 'H' ? { x: mid, y: fixed - probeOffset } : { x: fixed - probeOffset, y: mid };
        const p2 = orientation === 'H' ? { x: mid, y: fixed + probeOffset } : { x: fixed + probeOffset, y: mid };
        const side1Inside = rooms.some((r) => isPointInsideRoomBox(p1.x, p1.y, r));
        const side2Inside = rooms.some((r) => isPointInsideRoomBox(p2.x, p2.y, r));

        const nearOuterBound =
          orientation === 'H'
            ? Math.abs(fixed - bounds.minY) <= 0.85 || Math.abs(fixed - bounds.maxY) <= 0.85
            : Math.abs(fixed - bounds.minX) <= 0.85 || Math.abs(fixed - bounds.maxX) <= 0.85;

        const isExterior = nearOuterBound || !(side1Inside && side2Inside);
        const touchesWetOrPartition = touching.some((r) => WET_OR_THIN_PARTITION_TYPES.has(r.roomType));
        const thicknessIn = isExterior ? 9 : touchesWetOrPartition ? 4.5 : 6;

        const prev = runs[runs.length - 1];
        if (prev && Math.abs(prev.end - a) <= 0.15 && prev.isExterior === isExterior && prev.thicknessIn === thicknessIn) {
          prev.end = b;
        } else {
          runs.push({ start: a, end: b, isExterior, thicknessIn });
        }
      }

      for (const run of runs) {
        walls.push({
          id: `synth_w_${orientation.toLowerCase()}_${walls.length}`,
          x1: Number((orientation === 'H' ? run.start : fixed).toFixed(2)),
          y1: Number((orientation === 'H' ? fixed : run.start).toFixed(2)),
          x2: Number((orientation === 'H' ? run.end : fixed).toFixed(2)),
          y2: Number((orientation === 'H' ? fixed : run.end).toFixed(2)),
          thicknessIn: run.thicknessIn,
          wallKind: run.isExterior ? 'exterior_load_bearing' : 'interior_partition',
          isLocked: run.isExterior,
          layer: run.isExterior ? 'A-WALL-EXT' : run.thicknessIn <= 4.9 ? 'A-WALL-PART' : 'A-WALL-INT',
        });
      }
    }
  };

  emitAtomicOrthoWalls(horizGroups, 'H');
  emitAtomicOrthoWalls(vertGroups, 'V');

  for (const ae of angledEdges) {
    const mx = (ae.x1 + ae.x2) / 2;
    const my = (ae.y1 + ae.y2) / 2;
    const dx = ae.x2 - ae.x1;
    const dy = ae.y2 - ae.y1;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len;
    const ny = dx / len;
    const s1 = rooms.some((r) => isPointInsideRoomBox(mx + nx * 0.65, my + ny * 0.65, r));
    const s2 = rooms.some((r) => isPointInsideRoomBox(mx - nx * 0.65, my - ny * 0.65, r));
    const isExt = !(s1 && s2);
    const isThin = !isExt && WET_OR_THIN_PARTITION_TYPES.has(ae.room.roomType);
    walls.push({
      id: `synth_w_a_${walls.length}`,
      x1: Number(ae.x1.toFixed(2)),
      y1: Number(ae.y1.toFixed(2)),
      x2: Number(ae.x2.toFixed(2)),
      y2: Number(ae.y2.toFixed(2)),
      thicknessIn: isExt ? 9 : isThin ? 4.5 : 6,
      wallKind: isExt ? 'exterior_load_bearing' : 'interior_partition',
      isLocked: isExt,
      layer: isExt ? 'A-WALL-EXT' : isThin ? 'A-WALL-PART' : 'A-WALL-INT',
    });
  }

  return walls;
}

/**
 * Synthesizes realistic structured doors (MD, D1, D2), windows (W1, W2), and ventilators (V1)
 * for any room whose openings[] array is empty, honoring doorWall & windowWalls.
 */
function synthesizeRoomOpenings(floor: FloorPlan): {
  rooms: RoomEntity[];
  openingsByRoomId: Record<string, RoomOpening[]>;
  anySynthesized: boolean;
} {
  const bounds = getFloorBounds(floor);
  const openingsByRoomId: Record<string, RoomOpening[]> = {};
  let anySynthesized = false;
  let doorSeq = 1;
  let winSeq = 1;
  let ventSeq = 1;
  let hasMainDoor = floor.rooms.some((r) => (r.openings || []).some((o) => o.isMainEntrance));

  const rooms = floor.rooms.map((room) => {
    if (room.openings && room.openings.length > 0) {
      openingsByRoomId[room.id] = room.openings;
      return room;
    }

    anySynthesized = true;
    const synth: RoomOpening[] = [];
    const doorWall = room.doorWall || 'N';
    const doorWallLen = doorWall === 'N' || doorWall === 'S' ? room.width : room.height;

    const isOuterWall = (side: 'N' | 'S' | 'E' | 'W') =>
      (side === 'N' && Math.abs(room.y - bounds.minY) <= 1.2) ||
      (side === 'S' && Math.abs(room.y + room.height - bounds.maxY) <= 1.2) ||
      (side === 'W' && Math.abs(room.x - bounds.minX) <= 1.2) ||
      (side === 'E' && Math.abs(room.x + room.width - bounds.maxX) <= 1.2);

    const isBath = room.roomType === 'bathroom' || room.roomType === 'toilet' || room.roomType === 'utility';
    const isMainCandidate =
      !hasMainDoor &&
      (room.roomType === 'main_entrance' ||
        room.roomType === 'reception' ||
        room.roomType === 'foyer' ||
        (room.roomType === 'living_room' && isOuterWall(doorWall)));

    if (doorWallLen >= 3.2) {
      if (isMainCandidate) hasMainDoor = true;
      const dWidth = isMainCandidate
        ? Math.min(3.5, Math.max(3.0, doorWallLen * 0.34))
        : isBath
        ? Math.min(2.5, Math.max(2.2, doorWallLen * 0.35))
        : Math.min(3.0, Math.max(2.6, doorWallLen * 0.3));
      const offsetFt = Number(
        Math.max(dWidth / 2 + 0.6, Math.min(doorWallLen - dWidth / 2 - 0.6, doorWallLen * 0.5)).toFixed(2)
      );
      const code = isMainCandidate ? 'MD' : `D${doorSeq++}`;
      synth.push({
        id: `synth_op_${room.id}_d`,
        kind: 'door',
        leafStyle: isMainCandidate && dWidth >= 3.4 ? 'single' : 'single',
        wall: doorWall,
        offsetFt,
        widthFt: Number(dWidth.toFixed(1)),
        heightFt: 7.0,
        sillHeightFt: 0,
        swingDir: 'in',
        hingeSide: 'left',
        isMainEntrance: isMainCandidate,
        code,
        dimensionSource: 'standard',
        source: 'inferred',
      });
    }

    const winWalls = room.windowWalls && room.windowWalls.length > 0 ? room.windowWalls : [];
    for (const ww of winWalls) {
      const wLen = ww === 'N' || ww === 'S' ? room.width : room.height;
      if (wLen < 3.0) continue;
      // Avoid overlapping the door on the same wall by offsetting to 28% or 72%
      const sameAsDoor = ww === doorWall && synth.length > 0;
      const isVent = isBath;
      const winW = isVent
        ? Math.min(2.0, Math.max(1.6, wLen * 0.28))
        : Math.min(5.0, Math.max(3.0, wLen * (sameAsDoor ? 0.28 : 0.42)));
      const offsetRatio = sameAsDoor ? 0.76 : 0.5;
      const offsetFt = Number(
        Math.max(winW / 2 + 0.5, Math.min(wLen - winW / 2 - 0.5, wLen * offsetRatio)).toFixed(2)
      );
      // Skip if it still collides with the door on the same wall
      if (sameAsDoor && Math.abs(offsetFt - synth[0].offsetFt) < (winW + synth[0].widthFt) / 2 + 0.4) {
        continue;
      }
      synth.push({
        id: `synth_op_${room.id}_w_${ww}`,
        kind: isVent ? 'ventilator' : 'window',
        leafStyle: isVent ? 'louver' : 'casement',
        wall: ww,
        offsetFt,
        widthFt: Number(winW.toFixed(1)),
        heightFt: isVent ? 1.5 : 4.5,
        sillHeightFt: isVent ? 6.5 : 3.0,
        swingDir: isVent ? 'none' : 'in',
        hingeSide: 'left',
        code: isVent ? `V${ventSeq++}` : `W${winSeq++}`,
        dimensionSource: 'standard',
        source: 'inferred',
      });
    }

    // Ensure wet rooms on an outer wall get at least one ventilator if windowWalls was empty
    if (isBath && winWalls.length === 0) {
      const outerSide = (['N', 'E', 'S', 'W'] as const).find((s) => s !== doorWall && isOuterWall(s));
      if (outerSide) {
        const wLen = outerSide === 'N' || outerSide === 'S' ? room.width : room.height;
        if (wLen >= 3.0) {
          synth.push({
            id: `synth_op_${room.id}_v_${outerSide}`,
            kind: 'ventilator',
            leafStyle: 'louver',
            wall: outerSide,
            offsetFt: Number((wLen * 0.5).toFixed(2)),
            widthFt: 2.0,
            heightFt: 1.5,
            sillHeightFt: 6.5,
            swingDir: 'none',
            code: `V${ventSeq++}`,
            dimensionSource: 'standard',
            source: 'inferred',
          });
        }
      }
    }

    openingsByRoomId[room.id] = synth;
    return { ...room, openings: synth };
  });

  return { rooms, openingsByRoomId, anySynthesized };
}

/**
 * Synthesizes realistic structural RCC columns at outer building corners and key interior
 * structural wall intersections when CAD column data is absent.
 */
function synthesizeGridColumns(
  floor: FloorPlan,
  walls: StructuralWallEntity[]
): StructuralColumnEntity[] {
  if (floor.rooms.length === 0) return [];
  const bounds = getFloorBounds(floor);
  const candidates: Point2D[] = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.minX, y: bounds.maxY },
    { x: bounds.maxX, y: bounds.maxY },
  ];

  // Add major exterior/6" interior wall intersections
  const loadWalls = walls.filter((w) => w.thicknessIn >= 5.5);
  for (let i = 0; i < loadWalls.length; i++) {
    const a = loadWalls[i];
    const aH = Math.abs(a.y2 - a.y1) <= 0.25;
    const aV = Math.abs(a.x2 - a.x1) <= 0.25;
    if (!aH && !aV) continue;
    for (let j = i + 1; j < loadWalls.length; j++) {
      const b = loadWalls[j];
      const bH = Math.abs(b.y2 - b.y1) <= 0.25;
      const bV = Math.abs(b.x2 - b.x1) <= 0.25;
      if (aH && bV) {
        const ix = (b.x1 + b.x2) / 2;
        const iy = (a.y1 + a.y2) / 2;
        if (
          ix >= Math.min(a.x1, a.x2) - 0.5 &&
          ix <= Math.max(a.x1, a.x2) + 0.5 &&
          iy >= Math.min(b.y1, b.y2) - 0.5 &&
          iy <= Math.max(b.y1, b.y2) + 0.5
        ) {
          candidates.push({ x: ix, y: iy });
        }
      } else if (aV && bH) {
        const ix = (a.x1 + a.x2) / 2;
        const iy = (b.y1 + b.y2) / 2;
        if (
          ix >= Math.min(b.x1, b.x2) - 0.5 &&
          ix <= Math.max(b.x1, b.x2) + 0.5 &&
          iy >= Math.min(a.y1, a.y2) - 0.5 &&
          iy <= Math.max(a.y1, a.y2) + 0.5
        ) {
          candidates.push({ x: ix, y: iy });
        }
      }
    }
  }

  // Deduplicate within 7.5 ft so columns form a clean structural grid without cluttering closets/baths
  const kept: Point2D[] = [];
  for (const pt of candidates) {
    if (kept.some((k) => Math.hypot(k.x - pt.x, k.y - pt.y) < 7.5)) continue;
    kept.push(pt);
    if (kept.length >= 16) break;
  }

  return kept.map((pt, idx) => ({
    id: `synth_col_${idx}`,
    code: `C${idx + 1}`,
    x: Number(pt.x.toFixed(2)),
    y: Number(pt.y.toFixed(2)),
    widthFt: 1.0,
    depthFt: 1.0,
    shape: 'rect',
    isLocked: true,
    layer: 'S-COLS',
  }));
}

function synthesizeShafts(floor: FloorPlan): StructuralShaftEntity[] {
  const shafts: StructuralShaftEntity[] = [];
  for (const r of floor.rooms) {
    if (r.roomType === 'staircase' || /stair/i.test(r.name)) {
      shafts.push({
        id: `synth_shaft_stair_${r.id}`,
        label: 'Stair Core',
        kind: 'stair_core',
        x: r.x,
        y: r.y,
        widthFt: r.width,
        depthFt: r.height,
        isLocked: true,
      });
    } else if (/lift|elev/i.test(r.name)) {
      shafts.push({
        id: `synth_shaft_lift_${r.id}`,
        label: 'Lift Core',
        kind: 'lift_core',
        x: r.x,
        y: r.y,
        widthFt: r.width,
        depthFt: r.height,
        isLocked: true,
      });
    }
  }
  return shafts;
}

/**
 * Unified pure architectural floor resolver consumed by Drawing Studio, Furniture Planner,
 * Remedy Centre, and Spatial Blueprint views.
 * Always preserves CAD-imported or manually edited geometry; synthesizes missing walls,
 * openings, RCC columns, and wet/stair shafts deterministically so no view renders bare boxes.
 */
export function resolveFloorArchitecture(floor: FloorPlan | undefined): ResolvedArchitecturalFloor {
  if (!floor) {
    return {
      walls: [],
      columns: [],
      shafts: [],
      rooms: [],
      openingsByRoomId: {},
      wallThicknessSummary: {
        exteriorIn: 9,
        interiorIn: 6,
        exteriorCount: 0,
        interior6Count: 0,
        partitionCount: 0,
        sampleCount: 0,
        summary: 'No walls defined',
      },
      synthesized: { walls: false, columns: false, shafts: false, openings: false },
    };
  }

  const hasExplicitWalls = Boolean(floor.walls && floor.walls.length > 0);
  const walls = hasExplicitWalls ? floor.walls! : synthesizeArchitecturalWalls(floor);

  const hasExplicitColumns = Boolean(floor.columns && floor.columns.length > 0);
  const columns = hasExplicitColumns ? floor.columns! : synthesizeGridColumns(floor, walls);

  const hasExplicitShafts = Boolean(floor.shafts && floor.shafts.length > 0);
  const shafts = hasExplicitShafts ? floor.shafts! : synthesizeShafts(floor);

  const openingResult = synthesizeRoomOpenings(floor);

  const extWalls = walls.filter((w) => w.wallKind === 'exterior_load_bearing' || (w.wallKind !== 'lightweight_gypsum' && w.thicknessIn >= 7.5));
  const intWalls = walls.filter((w) => w.wallKind === 'interior_partition' && w.thicknessIn < 7.5);
  const part45Walls = intWalls.filter((w) => w.thicknessIn <= 5.15);
  const int6Walls = intWalls.filter((w) => w.thicknessIn > 5.15);

  const parts: string[] = [];
  if (extWalls.length > 0) parts.push(`9" exterior (${extWalls.length})`);
  if (int6Walls.length > 0) parts.push(`6" inner (${int6Walls.length})`);
  if (part45Walls.length > 0) parts.push(`4.5" partition (${part45Walls.length})`);

  return {
    walls,
    columns,
    shafts,
    rooms: openingResult.rooms,
    openingsByRoomId: openingResult.openingsByRoomId,
    wallThicknessSummary: {
      exteriorIn: floor.wallThicknessSummary?.exteriorIn ?? 9,
      interiorIn: floor.wallThicknessSummary?.interiorIn ?? 6,
      partitionIn: part45Walls.length > 0 ? 4.5 : undefined,
      exteriorCount: extWalls.length,
      interior6Count: int6Walls.length,
      partitionCount: part45Walls.length,
      sampleCount: walls.length,
      summary: parts.join(' · ') || floor.wallThicknessSummary?.summary || '9" exterior · 6" inner',
    },
    synthesized: {
      walls: !hasExplicitWalls && walls.length > 0,
      columns: !hasExplicitColumns && columns.length > 0,
      shafts: !hasExplicitShafts && shafts.length > 0,
      openings: openingResult.anySynthesized,
    },
  };
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  tol = 0.08
): boolean {
  return ax + tol < bx + bw && ax + aw - tol > bx && ay + tol < by + bh && ay + ah - tol > by;
}

/**
 * Computes real-time door-swing arc clearances, window daylight access zones,
 * and structural RCC column keep-out collisions for a room's furniture layout.
 */
export function computeFurnitureOpeningClearances(
  room: RoomEntity,
  openings: RoomOpening[],
  columns: StructuralColumnEntity[] = [],
  furnitureBlocks?: FurnitureBlock[]
): FurnitureClearanceSummary {
  const blocks = furnitureBlocks ?? room.furniture ?? [];
  const zones: ArchitecturalClearanceZone[] = [];
  const blockedFurnitureIds = new Set<string>();
  let doorConflicts = 0;
  let windowConflicts = 0;
  let columnConflicts = 0;

  for (const op of openings) {
    const isDoor = op.kind === 'door';
    const isVent = op.kind === 'ventilator';
    if (isVent) continue; // high sill ventilator does not conflict with floor furniture

    const wLen = op.wall === 'N' || op.wall === 'S' ? room.width : room.height;
    const span = Math.max(1.5, Math.min(wLen - 0.4, op.widthFt || (isDoor ? 3.0 : 4.0)));
    const center = Math.max(span / 2 + 0.15, Math.min(wLen - span / 2 - 0.15, op.offsetFt));
    const depth = isDoor
      ? op.swingDir === 'out' || op.swingDir === 'sliding' || op.leafStyle === 'sliding'
        ? 2.2
        : Math.min(3.5, Math.max(2.4, span))
      : 1.35;

    let zx = 0;
    let zy = 0;
    let zw = span;
    let zd = depth;

    if (op.wall === 'N') {
      zx = center - span / 2;
      zy = 0;
      zw = span;
      zd = depth;
    } else if (op.wall === 'S') {
      zx = center - span / 2;
      zy = Math.max(0, room.height - depth);
      zw = span;
      zd = depth;
    } else if (op.wall === 'W') {
      zx = 0;
      zy = center - span / 2;
      zw = depth;
      zd = span;
    } else {
      zx = Math.max(0, room.width - depth);
      zy = center - span / 2;
      zw = depth;
      zd = span;
    }

    const blockers = blocks.filter((b) => {
      if (!rectsOverlap(zx, zy, zw, zd, b.x, b.y, b.width, b.depth)) return false;
      if (!isDoor) {
        // Windows only conflict with tall blocking furniture (wardrobes, fridges, bookshelves)
        return TALL_WINDOW_BLOCKERS.test(b.name) || b.category === 'storage';
      }
      return true;
    });

    const blocked = blockers.length > 0;
    if (blocked) {
      for (const b of blockers) blockedFurnitureIds.add(b.id);
      if (isDoor) doorConflicts++;
      else windowConflicts++;
    }

    zones.push({
      id: `clr_${room.id}_${op.id}`,
      roomId: room.id,
      kind: isDoor ? 'door_swing' : 'window_light',
      label: isDoor
        ? `${op.code || 'Door'} Swing Clearance`
        : `${op.code || 'Window'} Glazing Clearance`,
      xFt: Number(zx.toFixed(2)),
      yFt: Number(zy.toFixed(2)),
      widthFt: Number(zw.toFixed(2)),
      depthFt: Number(zd.toFixed(2)),
      blocked,
      blockingFurnitureIds: blockers.map((b) => b.id),
      blockingFurnitureNames: blockers.map((b) => (b.name || b.category || 'Item').split('(')[0].trim()),
    });
  }

  for (const col of columns) {
    const lx = col.x - col.widthFt / 2 - room.x;
    const ly = col.y - col.depthFt / 2 - room.y;
    if (!rectsOverlap(lx, ly, col.widthFt, col.depthFt, 0, 0, room.width, room.height, -0.05)) {
      continue;
    }
    const blockers = blocks.filter((b) =>
      rectsOverlap(lx, ly, col.widthFt, col.depthFt, b.x, b.y, b.width, b.depth, 0.02)
    );
    const blocked = blockers.length > 0;
    if (blocked) {
      columnConflicts++;
      for (const b of blockers) blockedFurnitureIds.add(b.id);
    }
    zones.push({
      id: `clr_col_${room.id}_${col.id}`,
      roomId: room.id,
      kind: 'column_keepout',
      label: `${col.code || 'RCC'} Column Keep-Out`,
      xFt: Number(Math.max(0, lx).toFixed(2)),
      yFt: Number(Math.max(0, ly).toFixed(2)),
      widthFt: Number(col.widthFt.toFixed(2)),
      depthFt: Number(col.depthFt.toFixed(2)),
      blocked,
      blockingFurnitureIds: blockers.map((b) => b.id),
      blockingFurnitureNames: blockers.map((b) => (b.name || b.category || 'Item').split('(')[0].trim()),
    });
  }

  return {
    zones,
    blockedCount: doorConflicts + windowConflicts + columnConflicts,
    doorConflicts,
    windowConflicts,
    columnConflicts,
    blockedFurnitureIds,
  };
}
