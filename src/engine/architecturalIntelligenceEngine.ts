import { DIRECTION_16_ZONES, getDirection16Info } from '../data/vastuKnowledge';
import {
  BuildingData,
  Direction16,
  Direction8,
  FloorAreaScheduleReport,
  FloorPlan,
  FloorVentilationReport,
  InferredPlanHydration,
  LandscapeFeature,
  MepElement,
  MultiFloorMepFinding,
  MultiFloorMepReport,
  ProjectAnalysisReport,
  PropertyCategory,
  RoomAreaScheduleItem,
  RoomEntity,
  RoomVentilationAudit,
  SelectedRemedyRecord,
  SiteData,
  VastuConcern,
  VastuProject,
  VerticalStackConflict,
} from '../types/vastu';
import { applyAllRoomFurnitureFixes, roomWallToCompass } from './furnitureAuditEngine';
import {
  azimuthToDirection16,
  azimuthToDirection8,
  computeTrueAzimuth,
  getFloorBounds,
} from './geometryEngine';
import { deriveMainEntrancePadaFromFloor } from './openingParsingEngine';

function computeRoomCentroid(r: RoomEntity): { x: number; y: number } {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

const SQFT_TO_SQM = 0.092903;

function classifyRoomProgramCategory(
  roomType: string
): RoomAreaScheduleItem['categoryGroup'] {
  const t = roomType.toLowerCase();
  if (/(bath|toilet|wc|utility|laundry|wash|kitchen|pantry|store|storage|server|electrical|machinery)/.test(t)) {
    return 'wet_service';
  }
  if (/(stair|corridor|passage|hallway|foyer|entrance|lobby|lift|elevator|shaft|circulation|vestibule)/.test(t)) {
    return 'circulation';
  }
  if (/(balcony|terrace|deck|verandah|veranda|patio|courtyard|garden|lawn|porch|parking|garage|carport|sitout)/.test(t)) {
    return 'outdoor';
  }
  return 'habitable';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mapPlanWallToRoomWall(w: 'N' | 'E' | 'S' | 'W'): 'top' | 'right' | 'bottom' | 'left' {
  if (w === 'N') return 'top';
  if (w === 'E') return 'right';
  if (w === 'S') return 'bottom';
  return 'left';
}

// ============================================================================
// 1. SMART AREA SCHEDULE & ARCHITECTURAL TAKE-OFF ENGINE
// ============================================================================

export function computeFloorAreaSchedule(
  floor: FloorPlan,
  northAngleDeg: number
): FloorAreaScheduleReport {
  const bounds = getFloorBounds(floor);
  const center = { x: bounds.centerX, y: bounds.centerY };
  const rooms = floor.rooms || [];

  const netCarpetSqFt = rooms.reduce((acc, r) => acc + Math.max(0, r.width * r.height), 0);
  const grossFootprintSqFt = Math.max(
    Math.round(netCarpetSqFt * 1.14),
    Math.round((floor.widthFt || bounds.width || 40) * (floor.heightFt || bounds.height || 40))
  );

  let habitableSqFt = 0;
  let wetServiceSqFt = 0;
  let circulationSqFt = 0;
  let outdoorSqFt = 0;
  let totalWallPerimeterFt = 0;

  const items: RoomAreaScheduleItem[] = rooms.map((r) => {
    const areaSqFt = Number((r.width * r.height).toFixed(1));
    const areaSqM = Number((areaSqFt * SQFT_TO_SQM).toFixed(2));
    const perimeterFt = Number((2 * (r.width + r.height)).toFixed(1));
    totalWallPerimeterFt += perimeterFt;
    const categoryGroup = classifyRoomProgramCategory(r.roomType);
    if (categoryGroup === 'habitable') habitableSqFt += areaSqFt;
    else if (categoryGroup === 'wet_service') wetServiceSqFt += areaSqFt;
    else if (categoryGroup === 'circulation') circulationSqFt += areaSqFt;
    else outdoorSqFt += areaSqFt;

    const az = computeTrueAzimuth(computeRoomCentroid(r), center, northAngleDeg);
    const zone16 = azimuthToDirection16(az);
    const sharePct = netCarpetSqFt > 0 ? Number(((areaSqFt / netCarpetSqFt) * 100).toFixed(1)) : 0;

    return {
      roomId: r.id,
      roomName: r.name,
      roomType: r.roomType,
      floorLabel: floor.label,
      widthFt: Number(r.width.toFixed(1)),
      heightFt: Number(r.height.toFixed(1)),
      areaSqFt,
      areaSqM,
      perimeterFt,
      sharePct,
      zone16,
      categoryGroup,
      doorWall: r.doorWall || 'N',
      windowCount: r.detectedWindowCount ?? (r.windowWalls?.length || 0),
      furnitureCount: r.furniture?.length || 0,
    };
  });

  items.sort((a, b) => b.areaSqFt - a.areaSqFt);

  const efficiencyPct =
    grossFootprintSqFt > 0
      ? Math.min(96, Math.round((netCarpetSqFt / grossFootprintSqFt) * 100))
      : 0;
  const wetRatioPct =
    netCarpetSqFt > 0 ? Number(((wetServiceSqFt / netCarpetSqFt) * 100).toFixed(1)) : 0;

  return {
    floorId: floor.id,
    floorLabel: floor.label,
    grossFootprintSqFt,
    netCarpetSqFt: Number(netCarpetSqFt.toFixed(1)),
    netCarpetSqM: Number((netCarpetSqFt * SQFT_TO_SQM).toFixed(2)),
    habitableSqFt: Number(habitableSqFt.toFixed(1)),
    wetServiceSqFt: Number(wetServiceSqFt.toFixed(1)),
    circulationSqFt: Number(circulationSqFt.toFixed(1)),
    outdoorSqFt: Number(outdoorSqFt.toFixed(1)),
    efficiencyPct,
    wetRatioPct,
    totalWallPerimeterFt: Number(totalWallPerimeterFt.toFixed(1)),
    items,
  };
}

export function exportAreaScheduleCsv(
  report: FloorAreaScheduleReport,
  projectName: string
): string {
  const headers = [
    'Project',
    'Floor',
    'Room Name',
    'Room Type',
    'Program Group',
    '16-Zone',
    'Width (ft)',
    'Length (ft)',
    'Carpet Area (sq.ft)',
    'Carpet Area (sq.m)',
    'Perimeter (ft)',
    'Share (%)',
    'Door Wall',
    'Windows',
    'Furniture Blocks',
  ];
  const rows = report.items.map((item) => [
    `"${projectName.replace(/"/g, '""')}"`,
    `"${report.floorLabel.replace(/"/g, '""')}"`,
    `"${item.roomName.replace(/"/g, '""')}"`,
    item.roomType,
    item.categoryGroup,
    item.zone16,
    item.widthFt,
    item.heightFt,
    item.areaSqFt,
    item.areaSqM,
    item.perimeterFt,
    item.sharePct,
    item.doorWall,
    item.windowCount,
    item.furnitureCount,
  ]);
  rows.push([
    `"${projectName.replace(/"/g, '""')}"`,
    `"${report.floorLabel.replace(/"/g, '""')}"`,
    '"TOTAL CARPET AREA"',
    'summary',
    'all',
    '-',
    '-',
    '-',
    report.netCarpetSqFt,
    report.netCarpetSqM,
    report.totalWallPerimeterFt,
    100,
    '-',
    report.items.reduce((a, b) => a + b.windowCount, 0),
    report.items.reduce((a, b) => a + b.furnitureCount, 0),
  ]);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

// ============================================================================
// 2. DAYLIGHT & CROSS-VENTILATION AUDIT ENGINE
// ============================================================================

export function computeFloorVentilationAudit(
  floor: FloorPlan,
  northAngleDeg: number
): FloorVentilationReport {
  const bounds = getFloorBounds(floor);
  const rooms = floor.rooms || [];

  const roomAudits: RoomVentilationAudit[] = rooms.map((r) => {
    const tol = 1.6;
    const exteriorWalls: ('N' | 'E' | 'S' | 'W')[] = [];
    if (r.y <= bounds.minY + tol) exteriorWalls.push('N');
    if (r.x + r.width >= bounds.maxX - tol) exteriorWalls.push('E');
    if (r.y + r.height >= bounds.maxY - tol) exteriorWalls.push('S');
    if (r.x <= bounds.minX + tol) exteriorWalls.push('W');

    const roomOpenings = r.openings || [];
    const windowOpenings = roomOpenings.filter((o) => o.kind === 'window' || o.kind === 'ventilator');
    const doorOpenings = roomOpenings.filter((o) => o.kind === 'door');

    const windowWalls: ('N' | 'E' | 'S' | 'W')[] =
      windowOpenings.length > 0
        ? Array.from(new Set(windowOpenings.map((o) => o.wall)))
        : r.windowWalls && r.windowWalls.length > 0
        ? r.windowWalls
        : exteriorWalls;

    const doorWalls: ('N' | 'E' | 'S' | 'W')[] =
      doorOpenings.length > 0
        ? Array.from(new Set(doorOpenings.map((o) => o.wall)))
        : r.doorWall
        ? [r.doorWall]
        : [];

    const trueWindowDirections = Array.from(
      new Set<Direction8>(
        windowWalls.map((w) => roomWallToCompass(mapPlanWallToRoomWall(w), northAngleDeg))
      )
    );

    // Exact daylight & operable airflow aperture area from parsed/edited RoomOpening records
    const roomAreaSqFt = Math.max(12, r.areaSqFt || r.width * r.height);
    let daylightApertureSqFt = 0;
    let operableAirflowSqFt = 0;
    let eastNorthApertureSqFt = 0;
    let westSouthApertureSqFt = 0;

    if (windowOpenings.length > 0) {
      for (const op of windowOpenings) {
        const wFt = Math.max(1.2, op.widthFt || 4);
        const hFt = Math.max(1.2, op.heightFt || (op.kind === 'ventilator' ? 1.5 : 4));
        const area = wFt * hFt;
        const operabilityFactor =
          op.leafStyle === 'fixed'
            ? 0
            : op.leafStyle === 'sliding'
            ? 0.5
            : op.leafStyle === 'louver'
            ? 0.75
            : 1.0;
        daylightApertureSqFt += area;
        operableAirflowSqFt += area * operabilityFactor;
        const dir = roomWallToCompass(mapPlanWallToRoomWall(op.wall), northAngleDeg);
        if (dir === 'E' || dir === 'N') eastNorthApertureSqFt += area;
        else if (dir === 'W' || dir === 'S') westSouthApertureSqFt += area;
      }
    } else {
      // Fallback aperture estimate when no explicit RoomOpening records exist yet
      daylightApertureSqFt = windowWalls.length * 16;
      operableAirflowSqFt = windowWalls.length * 12;
      if (trueWindowDirections.includes('E') || trueWindowDirections.includes('N')) eastNorthApertureSqFt = 16;
      if (trueWindowDirections.includes('W') || trueWindowDirections.includes('S')) westSouthApertureSqFt = 16;
    }

    const glazingRatio = daylightApertureSqFt / roomAreaSqFt;
    const hasMorningEastLight =
      eastNorthApertureSqFt > 0 || trueWindowDirections.includes('E') || trueWindowDirections.includes('N');
    const hasNorthLight = trueWindowDirections.includes('N');
    const hasWestHeat =
      westSouthApertureSqFt > eastNorthApertureSqFt && (trueWindowDirections.includes('W') || trueWindowDirections.includes('S'));
    const hasCrossVentilation =
      (trueWindowDirections.length >= 2 && operableAirflowSqFt >= 8) ||
      (windowWalls.length >= 1 &&
        operableAirflowSqFt >= 4 &&
        doorWalls.some((dw) => !windowWalls.includes(dw)));

    let score = 52;
    if (trueWindowDirections.length >= 2) score += 22;
    else if (trueWindowDirections.length === 1) score += 12;
    else score -= 24;

    if (glazingRatio >= 0.14) score += 10;
    else if (glazingRatio >= 0.08) score += 5;
    else if (windowOpenings.length > 0 && glazingRatio < 0.05) score -= 8;

    if (hasMorningEastLight) score += 10;
    if (hasNorthLight) score += 5;
    if (hasCrossVentilation) score += 9;
    if (windowOpenings.length > 0 && operableAirflowSqFt < 2) score -= 10; // all-fixed glazing
    if (hasWestHeat && !hasMorningEastLight) score -= 12;
    if (r.roomType === 'bathroom' && exteriorWalls.length === 0 && windowOpenings.length === 0) score -= 10;
    if (r.roomType === 'balcony' || r.roomType === 'courtyard') score = Math.max(90, score);

    score = Math.max(18, Math.min(100, Math.round(score)));

    let daylightQuality: RoomVentilationAudit['daylightQuality'] = 'balanced';
    if (windowWalls.length === 0) {
      daylightQuality = 'internal_dark';
    } else if (hasMorningEastLight && score >= 76) {
      daylightQuality = 'optimal_morning';
    } else if (hasWestHeat && !hasMorningEastLight) {
      daylightQuality = 'harsh_west';
    }

    const apertureNote =
      windowOpenings.length > 0
        ? ` (${daylightApertureSqFt.toFixed(0)} sq ft glazing · ${Math.round(glazingRatio * 100)}% floor ratio)`
        : '';

    let recommendation = `Balanced natural daylight and cross-breeze corridor${apertureNote}.`;
    if (daylightQuality === 'internal_dark') {
      recommendation =
        r.roomType === 'bathroom'
          ? 'Interior wet core: provide dedicated ducted exhaust shaft (100+ CFM) and warm 3000K task lighting.'
          : 'No exterior opening detected: add clerestory transom, solar light-tube, or glazed partition borrowing North/East light.';
    } else if (windowOpenings.length > 0 && operableAirflowSqFt < 2) {
      recommendation = `Fixed-only glazing detected${apertureNote}: convert at least one window panel to casement/louver for fresh air exchange.`;
    } else if (daylightQuality === 'harsh_west') {
      recommendation = `Afternoon South/West solar load${apertureNote}: add deep overhang (chajja), Low-E glazing, or external timber/bamboo louvers.`;
    } else if (!hasCrossVentilation) {
      recommendation = `Single-sided airflow${apertureNote}: add an operable casement/ventilator on an opposite wall or door transom.`;
    } else if (daylightQuality === 'optimal_morning') {
      recommendation = `Excellent morning East/North solar exposure${apertureNote} with cross-breeze path; keep window sills unobstructed.`;
    }

    const airflowVectorFrom = windowWalls[0];
    const airflowVectorTo = windowWalls.length >= 2 ? windowWalls[1] : doorWalls[0] || r.doorWall;

    return {
      roomId: r.id,
      roomName: r.name,
      roomType: r.roomType,
      exteriorWalls,
      windowWalls,
      trueWindowDirections,
      hasCrossVentilation,
      daylightQuality,
      airflowVectorFrom,
      airflowVectorTo,
      score,
      recommendation,
    };
  });

  const avgScore =
    roomAudits.length > 0
      ? Math.round(roomAudits.reduce((sum, r) => sum + r.score, 0) / roomAudits.length)
      : 0;

  return {
    floorId: floor.id,
    floorLabel: floor.label,
    overallVentilationScore: avgScore,
    crossVentilatedCount: roomAudits.filter((r) => r.hasCrossVentilation).length,
    morningDaylightCount: roomAudits.filter((r) => r.daylightQuality === 'optimal_morning').length,
    internalRoomsNeedingShaft: roomAudits.filter((r) => r.daylightQuality === 'internal_dark').length,
    rooms: roomAudits,
  };
}

// ============================================================================
// 3. MULTI-FLOOR VERTICAL STACK CONFLICT CHECKER
// ============================================================================

export function computeVerticalStackConflicts(
  floors: FloorPlan[],
  northAngleDeg: number
): VerticalStackConflict[] {
  if (!floors || floors.length < 2) return [];

  const sorted = [...floors].sort((a, b) => a.floorIndex - b.floorIndex);
  const conflicts: VerticalStackConflict[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const lower = sorted[i];
    const upper = sorted[i + 1];
    const lowerBounds = getFloorBounds(lower);
    const center = { x: lowerBounds.centerX, y: lowerBounds.centerY };

    for (const rLow of lower.rooms || []) {
      const rLowArea = Math.max(1, rLow.width * rLow.height);
      for (const rUp of upper.rooms || []) {
        const ix1 = Math.max(rLow.x, rUp.x);
        const iy1 = Math.max(rLow.y, rUp.y);
        const ix2 = Math.min(rLow.x + rLow.width, rUp.x + rUp.width);
        const iy2 = Math.min(rLow.y + rLow.height, rUp.y + rUp.height);
        const ow = ix2 - ix1;
        const oh = iy2 - iy1;
        if (ow <= 0.8 || oh <= 0.8) continue;

        const overlapSqFt = Number((ow * oh).toFixed(1));
        const rUpArea = Math.max(1, rUp.width * rUp.height);
        const overlapPct = Math.min(
          100,
          Math.round((overlapSqFt / Math.min(rLowArea, rUpArea)) * 100)
        );
        if (overlapPct < 18) continue;

        const overlapCenter = { x: (ix1 + ix2) / 2, y: (iy1 + iy2) / 2 };
        const zone8 = azimuthToDirection8(
          computeTrueAzimuth(overlapCenter, center, northAngleDeg)
        );

        const lowT = rLow.roomType;
        const upT = rUp.roomType;
        const id = `stack_${lower.id}_${rLow.id}_${upper.id}_${rUp.id}`;

        if (upT === 'bathroom' && (lowT === 'pooja_room' || lowT === 'kitchen' || lowT === 'master_bedroom')) {
          conflicts.push({
            id,
            severity: 'critical',
            title: `Wet Core (${rUp.name}) Directly Over ${rLow.name}`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: rLow.id,
            lowerRoomName: rLow.name,
            lowerRoomType: lowT,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: rUp.id,
            upperRoomName: rUp.name,
            upperRoomType: upT,
            overlapSqFt,
            overlapPct,
            zone8,
            explanation: `${overlapSqFt} sq.ft (${overlapPct}%) of "${rUp.name}" on ${upper.label} overlaps "${rLow.name}" on ${lower.label} (${zone8} zone). Soil stacks over ${lowT.replace(/_/g, ' ')} create acoustic, waterproofing, and elemental conflicts.`,
            mitigation:
              lowT === 'pooja_room'
                ? 'Shift either the upper WC seat or lower Pooja altar outside the overlap shaft and add waterproofed sunken-slab isolation.'
                : 'Route vertical soil pipes along the exterior wall, acoustically wrap the shaft, and keep the bed head or stove out of the wet footprint.',
          });
        } else if (upT === 'kitchen' && (lowT === 'pooja_room' || lowT === 'master_bedroom')) {
          conflicts.push({
            id,
            severity: 'moderate',
            title: `Upper Kitchen (${rUp.name}) Over ${rLow.name}`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: rLow.id,
            lowerRoomName: rLow.name,
            lowerRoomType: lowT,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: rUp.id,
            upperRoomName: rUp.name,
            upperRoomType: upT,
            overlapSqFt,
            overlapPct,
            zone8,
            explanation: `Thermal/fire activity in "${rUp.name}" sits over "${rLow.name}" (${overlapSqFt} sq.ft, ${overlapPct}% overlap).`,
            mitigation:
              'Keep the upper cooktop off the bed head or altar axis below, and line the lower ceiling with acoustic thermal board.',
          });
        } else if (upT === 'pooja_room' && (lowT === 'bathroom' || lowT === 'kitchen')) {
          conflicts.push({
            id,
            severity: 'moderate',
            title: `Sanctuary (${rUp.name}) Above ${rLow.name}`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: rLow.id,
            lowerRoomName: rLow.name,
            lowerRoomType: lowT,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: rUp.id,
            upperRoomName: rUp.name,
            upperRoomType: upT,
            overlapSqFt,
            overlapPct,
            zone8,
            explanation: `"${rUp.name}" on ${upper.label} sits above "${rLow.name}" on ${lower.label} (${overlapPct}% overlap).`,
            mitigation:
              'Elevate the sanctuary platform on natural stone and shift the altar off the lower wet/fire service shaft.',
          });
        } else if (upT === 'bathroom' && lowT === 'bathroom') {
          conflicts.push({
            id,
            severity: 'aligned',
            title: `Aligned Wet Wall Stack (${rLow.name} ↔ ${rUp.name})`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: rLow.id,
            lowerRoomName: rLow.name,
            lowerRoomType: lowT,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: rUp.id,
            upperRoomName: rUp.name,
            upperRoomType: upT,
            overlapSqFt,
            overlapPct,
            zone8,
            explanation: `Wet cores align cleanly across ${lower.label} and ${upper.label} (${overlapPct}% overlap), minimizing horizontal soil runs.`,
            mitigation: 'Maintain a single vertical plumbing duct with accessible service traps.',
          });
        } else if (upT === 'staircase' && lowT === 'staircase') {
          conflicts.push({
            id,
            severity: 'aligned',
            title: `Continuous Stair Core (${rLow.name} ↔ ${rUp.name})`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: rLow.id,
            lowerRoomName: rLow.name,
            lowerRoomType: lowT,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: rUp.id,
            upperRoomName: rUp.name,
            upperRoomType: upT,
            overlapSqFt,
            overlapPct,
            zone8,
            explanation: `Vertical circulation shaft stacks cleanly (${overlapPct}% overlap) between ${lower.label} and ${upper.label}.`,
            mitigation: 'Maintain clockwise ascent and top-of-shaft daylight vent.',
          });
        }
      }
    }

    // Check staircase discontinuity across levels
    const lowerStairs = (lower.rooms || []).filter((r) => r.roomType === 'staircase');
    const upperStairs = (upper.rooms || []).filter((r) => r.roomType === 'staircase');
    if (lowerStairs.length > 0 && upperStairs.length > 0) {
      for (const ls of lowerStairs) {
        const hasOverlap = upperStairs.some((us) => {
          const ow = Math.min(ls.x + ls.width, us.x + us.width) - Math.max(ls.x, us.x);
          const oh = Math.min(ls.y + ls.height, us.y + us.height) - Math.max(ls.y, us.y);
          return ow > 1.5 && oh > 1.5;
        });
        if (!hasOverlap) {
          const az = computeTrueAzimuth(computeRoomCentroid(ls), center, northAngleDeg);
          conflicts.push({
            id: `stack_stair_misalign_${lower.id}_${ls.id}_${upper.id}`,
            severity: 'moderate',
            title: `Offset Staircase Core (${lower.label} → ${upper.label})`,
            lowerFloorIndex: lower.floorIndex,
            lowerFloorLabel: lower.label,
            lowerRoomId: ls.id,
            lowerRoomName: ls.name,
            lowerRoomType: ls.roomType,
            upperFloorIndex: upper.floorIndex,
            upperFloorLabel: upper.label,
            upperRoomId: upperStairs[0].id,
            upperRoomName: upperStairs[0].name,
            upperRoomType: upperStairs[0].roomType,
            overlapSqFt: 0,
            overlapPct: 0,
            zone8: azimuthToDirection8(az),
            explanation: `"${ls.name}" on ${lower.label} does not align vertically with "${upperStairs[0].name}" on ${upper.label}.`,
            mitigation: 'Verify structural headroom clearance and align stair landings along a common column grid.',
          });
        }
      }
    }
  }

  const order = { critical: 0, moderate: 1, aligned: 2 };
  return conflicts.sort((a, b) => order[a.severity] - order[b.severity]);
}

// ============================================================================
// 3B. MULTI-FLOOR PLUMBING, ELECTRICAL & STRUCTURAL BEAM VASTU AUDIT ENGINE
// ============================================================================

export function autoSynthesizeMepForFloor(
  floor: FloorPlan,
  buildingData: BuildingData,
  _northAngleDeg: number
): MepElement[] {
  const existing = floor.mepElements || [];
  if (existing.length > 0) return existing;

  const bounds = getFloorBounds(floor);
  const w = Math.max(24, bounds.width);
  const h = Math.max(20, bounds.height);
  const generated: MepElement[] = [];
  const ts = Date.now();

  // 1. Detect wet cores (bathrooms & kitchens) to seed vertical plumbing risers
  const wetRooms = (floor.rooms || []).filter((r) =>
    /(bath|toilet|wc|kitchen|utility|laundry)/i.test(r.roomType)
  );
  wetRooms.slice(0, 3).forEach((rm, idx) => {
    generated.push({
      id: `mep_riser_${floor.floorIndex}_${ts}_${idx}`,
      kind: 'plumbing_riser',
      label: `${rm.name} Wet Stack`,
      x: Number((rm.x + Math.max(0.5, rm.width - 2.6)).toFixed(1)),
      y: Number((rm.y + 0.6).toFixed(1)),
      width: 2.0,
      height: 2.0,
      notes: `Auto-detected vertical soil/water riser serving ${rm.name}.`,
    });
  });

  // 2. Place Electrical DB Panel according to buildingData.electricalPanelZone
  const elecZone = buildingData.electricalPanelZone || 'SE';
  const elecX =
    elecZone.includes('E')
      ? bounds.maxX - 3.6
      : elecZone.includes('W')
      ? bounds.minX + 1.2
      : bounds.centerX - 1.2;
  const elecY =
    elecZone.includes('S')
      ? bounds.maxY - 2.8
      : elecZone.includes('N')
      ? bounds.minY + 1.2
      : bounds.centerY - 1.0;

  generated.push({
    id: `mep_elec_${floor.floorIndex}_${ts}`,
    kind: 'electrical_panel',
    label: floor.floorIndex === 0 ? 'Main Electrical DB & Meter' : `Sub-DB Panel (${floor.label})`,
    x: Number(elecX.toFixed(1)),
    y: Number(elecY.toFixed(1)),
    width: 2.4,
    height: 1.6,
    notes: `Distribution board anchored in ${elecZone} zone.`,
  });

  // 3. Synthesize primary structural grid columns along perimeter + span beams across major bays
  const colPositions: Array<[number, number, string]> = [
    [bounds.minX + 0.8, bounds.minY + 0.8, 'NW Corner Column C1'],
    [bounds.maxX - 2.4, bounds.minY + 0.8, 'NE Corner Column C2'],
    [bounds.minX + 0.8, bounds.maxY - 2.4, 'SW Load Column C3'],
    [bounds.maxX - 2.4, bounds.maxY - 2.4, 'SE Load Column C4'],
  ];
  colPositions.forEach(([cx, cy, lbl], idx) => {
    generated.push({
      id: `mep_col_${floor.floorIndex}_${ts}_${idx}`,
      kind: 'structural_column',
      label: lbl,
      x: Number(cx.toFixed(1)),
      y: Number(cy.toFixed(1)),
      width: 1.5,
      height: 1.5,
      notes: 'Primary perimeter RCC grid column.',
    });
  });

  // 4. Perimeter & major bay structural span beams avoiding center core where possible
  generated.push({
    id: `mep_beam_bay1_${floor.floorIndex}_${ts}`,
    kind: 'overhead_beam',
    label: `Upper Bay Beam B1 (${floor.label})`,
    x: Number((bounds.minX + 1.5).toFixed(1)),
    y: Number((bounds.minY + h * 0.28).toFixed(1)),
    width: Number(Math.max(10, w - 3.0).toFixed(1)),
    height: 1.2,
    orientation: 'horizontal',
    notes: 'Structural ceiling tie-beam; check furniture clearance below.',
  });
  generated.push({
    id: `mep_beam_bay2_${floor.floorIndex}_${ts}`,
    kind: 'overhead_beam',
    label: `Lower Bay Beam B2 (${floor.label})`,
    x: Number((bounds.minX + 1.5).toFixed(1)),
    y: Number((bounds.minY + h * 0.72).toFixed(1)),
    width: Number(Math.max(10, w - 3.0).toFixed(1)),
    height: 1.2,
    orientation: 'horizontal',
    notes: 'Structural ceiling tie-beam; check bed headboard alignment below.',
  });

  if (floor.floorIndex === 0) {
    generated.push({
      id: `mep_sump_${ts}`,
      kind: 'water_sump',
      label: 'Fresh Water Sump',
      x: Number((bounds.maxX - 4.8).toFixed(1)),
      y: Number((bounds.minY + 1.4).toFixed(1)),
      width: 3.4,
      height: 3.2,
      notes: 'Underground potable storage sump.',
    });
  } else if (floor.floorIndex >= 1) {
    generated.push({
      id: `mep_oht_${floor.floorIndex}_${ts}`,
      kind: 'overhead_tank',
      label: 'Overhead Water Tank Riser',
      x: Number((bounds.minX + 1.8).toFixed(1)),
      y: Number((bounds.maxY - 5.2).toFixed(1)),
      width: 3.8,
      height: 3.8,
      notes: 'SW elevated storage mass alignment.',
    });
  }

  return generated;
}

export function computeMultiFloorMepAudit(
  floors: FloorPlan[],
  buildingData: BuildingData,
  northAngleDeg: number
): MultiFloorMepReport {
  const sorted = [...(floors || [])].sort((a, b) => a.floorIndex - b.floorIndex);
  const findings: MultiFloorMepFinding[] = [];
  let totalElementsPlaced = 0;

  let plumbPenalty = 0;
  let elecPenalty = 0;
  let beamPenalty = 0;

  for (const fl of sorted) {
    const bounds = getFloorBounds(fl);
    const center = { x: bounds.centerX, y: bounds.centerY };
    const elems = fl.mepElements || [];
    totalElementsPlaced += elems.length;

    if (elems.length === 0) {
      findings.push({
        id: `mep_empty_${fl.id}`,
        domain: 'plumbing',
        severity: 'moderate',
        floorLabel: fl.label,
        floorIndex: fl.floorIndex,
        zone16: 'CENTER',
        title: `No MEP / Beam Nodes Mapped on ${fl.label}`,
        detail: `${fl.label} does not yet have explicit plumbing risers, electrical DB panels, or overhead RCC beam lines mapped for clash auditing.`,
        remedy: 'Click Auto-Detect MEP & Beams to synthesize risers, DB panels, columns, and beams from your rooms.',
        fixActionKind: 'add_floor_mep',
      });
      continue;
    }

    for (const el of elems) {
      const cx = el.x + el.width / 2;
      const cy = el.y + el.height / 2;
      const az = computeTrueAzimuth({ x: cx, y: cy }, center, northAngleDeg);
      const zone16 = azimuthToDirection16(az);
      const zone8 = azimuthToDirection8(az);
      const inBrahma =
        Math.abs(cx - center.x) < bounds.width / 6 && Math.abs(cy - center.y) < bounds.height / 6;

      if (el.kind === 'plumbing_riser' || el.kind === 'drainage_line' || el.kind === 'water_sump' || el.kind === 'overhead_tank') {
        const isFreshWater = el.kind === 'water_sump';
        const isTank = el.kind === 'overhead_tank';
        const isBad = isFreshWater
          ? ['SW', 'SE', 'S'].includes(zone8)
          : isTank
          ? zone8 === 'NE' || inBrahma
          : zone8 === 'NE' || zone8 === 'SW' || inBrahma;

        if (isBad) {
          plumbPenalty += 14;
          findings.push({
            id: `mf_plumb_${fl.id}_${el.id}`,
            domain: 'plumbing',
            severity: 'critical',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            elementId: el.id,
            title: `${el.label} conflicts with ${zone16} on ${fl.label}`,
            detail: isFreshWater
              ? `Sub-surface water storage in ${zone16} weakens South-West earth massing.`
              : isTank
              ? `Heavy overhead tank load in ${zone16} compresses the open Ishanya quadrant.`
              : `Soil/drainage stack in ${zone16} disturbs sacred ${zone8 === 'NE' ? 'Ishanya NE' : inBrahma ? 'Brahmasthan Core' : 'SW stability'}.`,
            remedy: isFreshWater
              ? 'Relocate sump to NNE/NE open corner.'
              : isTank
              ? 'Shift overhead tank plinth to West/South-West columns.'
              : 'Re-route wet riser stack into NW or West external service shaft.',
            fixActionKind: 'align_plumbing_nw',
          });
        } else {
          findings.push({
            id: `mf_plumb_ok_${fl.id}_${el.id}`,
            domain: 'plumbing',
            severity: 'optimal',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            elementId: el.id,
            title: `${el.label} harmonized in ${zone16} (${fl.label})`,
            detail: `Hydrology & waste routing on ${fl.label} avoids sensitive NE/Brahmasthan interference.`,
            remedy: 'Maintain acoustic pipe sleeving and vertical inspection cleanouts.',
          });
        }
      } else if (el.kind === 'electrical_panel' || el.kind === 'inverter_solar') {
        // Check EMF proximity to any bed within 4.0 ft + Vastu zone check
        let nearBedRoom: RoomEntity | null = null;
        for (const r of fl.rooms || []) {
          for (const f of r.furniture || []) {
            if (!/bed/i.test(`${f.name} ${f.catalogId} ${f.category}`)) continue;
            const bx = r.x + f.x + f.width / 2;
            const by = r.y + f.y + f.depth / 2;
            const dist = Math.hypot(bx - cx, by - cy);
            if (dist < Math.max(4.5, (f.width + el.width) * 0.55)) {
              nearBedRoom = r;
              break;
            }
          }
          if (nearBedRoom) break;
        }

        const isIdeal = ['SE', 'S', 'E', 'NW'].includes(zone8);
        if (zone8 === 'NE' || nearBedRoom) {
          elecPenalty += 15;
          findings.push({
            id: `mf_elec_${fl.id}_${el.id}`,
            domain: 'electrical',
            severity: 'critical',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            roomId: nearBedRoom?.id,
            roomName: nearBedRoom?.name,
            elementId: el.id,
            title: nearBedRoom
              ? `${el.label} within EMF buffer of bed in ${nearBedRoom.name} (${fl.label})`
              : `${el.label} placed in Ishanya ${zone16} (${fl.label})`,
            detail: nearBedRoom
              ? `Main switchgear / inverter panel sits within 4 ft of sleeping position in "${nearBedRoom.name}".`
              : `High-thermal electrical panel in Northeast Water quadrant conflicts with Agni SE Vastu alignment.`,
            remedy: 'Shift electrical DB enclosure to Southeast (Agni) or NW utility passage wall.',
            fixActionKind: 'relocate_se_panel',
          });
        } else {
          findings.push({
            id: `mf_elec_ok_${fl.id}_${el.id}`,
            domain: 'electrical',
            severity: isIdeal ? 'optimal' : 'moderate',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            elementId: el.id,
            title: `${el.label} in ${zone16} (${fl.label})`,
            detail: isIdeal
              ? `Electrical hub sits cleanly in Agni/Vayu sector away from sleeping headboards.`
              : `Distribution panel is clear of beds and NE water; SE Agni corridor remains preferred.`,
            remedy: isIdeal ? 'Keep concealed timber shutter with earthing.' : 'Prefer SE Agni wall if conduit rework is feasible.',
          });
        }
      } else if (el.kind === 'overhead_beam') {
        let hitRoom: RoomEntity | null = null;
        let hitItemName: string | null = null;
        for (const r of fl.rooms || []) {
          for (const f of r.furniture || []) {
            if (!/(bed|desk|stove|pooja|dining|sofa)/i.test(`${f.name} ${f.catalogId}`)) continue;
            const fx1 = r.x + f.x;
            const fy1 = r.y + f.y;
            const fx2 = fx1 + f.width;
            const fy2 = fy1 + f.depth;
            if (el.x < fx2 && el.x + el.width > fx1 && el.y < fy2 && el.y + el.height > fy1) {
              hitRoom = r;
              hitItemName = f.name;
              break;
            }
          }
          if (hitRoom) break;
        }
        if (hitRoom && hitItemName) {
          beamPenalty += 15;
          findings.push({
            id: `mf_beam_${fl.id}_${el.id}`,
            domain: 'beam',
            severity: 'critical',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            roomId: hitRoom.id,
            roomName: hitRoom.name,
            elementId: el.id,
            title: `${el.label} spans above ${hitItemName} in ${hitRoom.name} (${fl.label})`,
            detail: `Structural drop-beam directly overhead "${hitItemName}" causes visual and psychological compression.`,
            remedy: 'Shift ceiling beam toward partition line or finish with flush coffered acoustic gypsum ceiling.',
            fixActionKind: 'shift_beam_clear',
          });
        } else if (inBrahma) {
          beamPenalty += 8;
          findings.push({
            id: `mf_beam_br_${fl.id}_${el.id}`,
            domain: 'beam',
            severity: 'moderate',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            elementId: el.id,
            title: `${el.label} crosses Central Brahmasthan (${fl.label})`,
            detail: 'Central skylight/courtyard zone is bisected by an exposed drop-beam.',
            remedy: 'Use upturned slab beam or cove-lit flush ceiling soffit across the center.',
            fixActionKind: 'shift_beam_clear',
          });
        } else {
          findings.push({
            id: `mf_beam_ok_${fl.id}_${el.id}`,
            domain: 'beam',
            severity: 'optimal',
            floorLabel: fl.label,
            floorIndex: fl.floorIndex,
            zone16,
            elementId: el.id,
            title: `${el.label} aligned clear of beds & altars (${fl.label})`,
            detail: `Beam span aligns cleanly along partition/corridor boundaries in ${zone16}.`,
            remedy: 'No drop-ceiling remediation required.',
          });
        }
      }
    }
  }

  // Cross-floor vertical MEP continuity checks (risers & columns between adjacent floors)
  for (let i = 0; i < sorted.length - 1; i++) {
    const low = sorted[i];
    const up = sorted[i + 1];
    const lowBounds = getFloorBounds(low);
    const lowRisers = (low.mepElements || []).filter((m) => m.kind === 'plumbing_riser');
    const upRisers = (up.mepElements || []).filter((m) => m.kind === 'plumbing_riser');

    for (const ur of upRisers) {
      if (lowRisers.length === 0) break;
      const ucx = ur.x + ur.width / 2;
      const ucy = ur.y + ur.height / 2;
      const minDist = Math.min(
        ...lowRisers.map((lr) => Math.hypot(lr.x + lr.width / 2 - ucx, lr.y + lr.height / 2 - ucy))
      );
      if (minDist > 4.0) {
        plumbPenalty += 10;
        const az = computeTrueAzimuth({ x: ucx, y: ucy }, { x: lowBounds.centerX, y: lowBounds.centerY }, northAngleDeg);
        findings.push({
          id: `mf_riser_offset_${low.id}_${up.id}_${ur.id}`,
          domain: 'plumbing',
          severity: 'moderate',
          floorLabel: `${low.label} → ${up.label}`,
          floorIndex: up.floorIndex,
          zone16: azimuthToDirection16(az),
          elementId: ur.id,
          title: `Offset Plumbing Stack (${ur.label} · ${Math.round(minDist)} ft horizontal offset)`,
          detail: `"${ur.label}" on ${up.label} is offset by ${minDist.toFixed(1)} ft from lower wet stacks on ${low.label}, forcing horizontal slab piping.`,
          remedy: 'Align vertical soil stack directly over lower shaft to eliminate sunken-slab leaks.',
          fixActionKind: 'align_plumbing_nw',
        });
      }
    }

    const lowCols = (low.mepElements || []).filter((m) => m.kind === 'structural_column');
    const upCols = (up.mepElements || []).filter((m) => m.kind === 'structural_column');
    if (lowCols.length > 0 && upCols.length > 0) {
      let floatingCount = 0;
      for (const uc of upCols) {
        const ucx = uc.x + uc.width / 2;
        const ucy = uc.y + uc.height / 2;
        const aligned = lowCols.some(
          (lc) => Math.hypot(lc.x + lc.width / 2 - ucx, lc.y + lc.height / 2 - ucy) <= 2.2
        );
        if (!aligned) floatingCount++;
      }
      if (floatingCount > 0) {
        beamPenalty += 10;
        findings.push({
          id: `mf_col_floating_${low.id}_${up.id}`,
          domain: 'column_continuity',
          severity: 'critical',
          floorLabel: `${low.label} → ${up.label}`,
          floorIndex: up.floorIndex,
          zone16: 'CENTER',
          title: `${floatingCount} Floating Column(s) Between ${low.label} & ${up.label}`,
          detail: 'Upper-floor structural columns do not land cleanly over lower-floor columns, creating transfer-beam shear.',
          remedy: 'Snap upper columns to the ground structural grid.',
        });
      }
    }
  }

  // Synthesize building-level summary checks if all floors lack specific DB/riser nodes
  if (totalElementsPlaced === 0 && buildingData.electricalPanelZone === 'NE') {
    elecPenalty += 16;
    findings.push({
      id: 'mf_bldg_elec_ne',
      domain: 'electrical',
      severity: 'critical',
      floorLabel: 'All Floors',
      floorIndex: 0,
      zone16: 'NE',
      title: 'Building Electrical Panel Assigned to Northeast (NE)',
      detail: 'Central transformer/DB room in Ishanya NE conflicts with Fire-Water element separation.',
      remedy: 'Reassign Building Electrical Panel to Southeast (SE) Agni sector.',
      fixActionKind: 'relocate_se_panel',
    });
  }

  const order = { critical: 0, moderate: 1, optimal: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  const plumbingScore = Math.max(40, Math.min(100, 96 - plumbPenalty));
  const electricalScore = Math.max(40, Math.min(100, 96 - elecPenalty));
  const beamScore = Math.max(40, Math.min(100, 96 - beamPenalty));
  const overallScore = Math.round((plumbingScore + electricalScore + beamScore) / 3);

  return {
    overallScore,
    plumbingScore,
    electricalScore,
    beamScore,
    totalElementsPlaced,
    criticalCount: findings.filter((f) => f.severity === 'critical').length,
    moderateCount: findings.filter((f) => f.severity === 'moderate').length,
    optimalCount: findings.filter((f) => f.severity === 'optimal').length,
    findings,
  };
}

export function applyMultiFloorMepFix(
  project: VastuProject,
  finding: MultiFloorMepFinding
): Partial<VastuProject> {
  if (finding.fixActionKind === 'add_floor_mep') {
    const nextFloors = project.floors.map((fl) => ({
      ...fl,
      mepElements: autoSynthesizeMepForFloor(fl, project.buildingData, project.northAngleDeg),
    }));
    return { floors: nextFloors };
  }

  if (finding.fixActionKind === 'relocate_se_panel') {
    const nextFloors = project.floors.map((fl) => {
      if (finding.floorIndex !== fl.floorIndex && finding.floorLabel !== 'All Floors') return fl;
      const b = getFloorBounds(fl);
      return {
        ...fl,
        mepElements: (fl.mepElements || []).map((el) =>
          el.id === finding.elementId || el.kind === 'electrical_panel'
            ? {
                ...el,
                x: Number((b.maxX - el.width - 1.2).toFixed(1)),
                y: Number((b.maxY - el.height - 1.2).toFixed(1)),
                notes: 'Relocated to Agni SE corner clear of sleeping headboards.',
              }
            : el
        ),
      };
    });
    return {
      floors: nextFloors,
      buildingData: { ...project.buildingData, electricalPanelZone: 'SE' },
    };
  }

  if (finding.fixActionKind === 'align_plumbing_nw') {
    const nextFloors = project.floors.map((fl) => {
      if (finding.floorIndex !== fl.floorIndex) return fl;
      const b = getFloorBounds(fl);
      return {
        ...fl,
        mepElements: (fl.mepElements || []).map((el) => {
          if (el.id !== finding.elementId) return el;
          if (el.kind === 'water_sump') {
            return {
              ...el,
              x: Number((b.maxX - el.width - 1.4).toFixed(1)),
              y: Number((b.minY + 1.4).toFixed(1)),
              notes: 'Relocated to NE hydrology sector.',
            };
          }
          if (el.kind === 'overhead_tank') {
            return {
              ...el,
              x: Number((b.minX + 1.6).toFixed(1)),
              y: Number((b.maxY - el.height - 1.6).toFixed(1)),
              notes: 'Anchored on SW structural corner columns.',
            };
          }
          return {
            ...el,
            x: Number((b.minX + 1.4).toFixed(1)),
            y: Number((b.minY + 2.2).toFixed(1)),
            notes: 'Re-routed to NW external vertical service duct.',
          };
        }),
      };
    });
    return { floors: nextFloors };
  }

  if (finding.fixActionKind === 'shift_beam_clear') {
    const nextFloors = project.floors.map((fl) => {
      if (finding.floorIndex !== fl.floorIndex) return fl;
      const b = getFloorBounds(fl);
      return {
        ...fl,
        mepElements: (fl.mepElements || []).map((el) =>
          el.id === finding.elementId
            ? {
                ...el,
                y: Number((b.minY + 1.0).toFixed(1)),
                notes: 'Re-aligned flush with perimeter structural grid / concealed soffit.',
              }
            : el
        ),
      };
    });
    return { floors: nextFloors };
  }

  return {};
}

// ============================================================================
// 4. LIVE PLAN-TO-REMEDY AUTO-FIX MUTATOR
// ============================================================================

export function applyLiveRemedyToProject(
  project: VastuProject,
  concern: VastuConcern,
  optionTier: 1 | 2 | 3
): {
  updates: Partial<VastuProject>;
  summary: string;
  changedRoomId?: string;
} {
  const zoneInfo = getDirection16Info(concern.actualZone);
  const idealWallHex = zoneInfo.recommendedColours[0]?.hex || '#F4F1EA';
  const idealWallName = zoneInfo.recommendedColours[0]?.name || 'Warm Alabaster';
  const accentHex = zoneInfo.recommendedColours[1]?.hex || '#C8A862';
  const opt = concern.options.find((o) => o.tier === optionTier) || concern.options[0];

  const existingRemedies = (project.selectedRemedies || []).filter(
    (r) => r.concernId !== concern.id
  );
  const nextRemedyRecord: SelectedRemedyRecord = {
    concernId: concern.id,
    optionTier,
    title: opt.title,
    appliedAt: new Date().toISOString(),
    expectedScoreGain: opt.expectedScoreGain,
    notes: `Applied live to studio plan (${idealWallName} calibration).`,
  };
  const updatedRemedies: SelectedRemedyRecord[] = [...existingRemedies, nextRemedyRecord];

  // Check if concern maps to a room in any floor
  let matchedRoom: RoomEntity | null = null;
  for (const fl of project.floors || []) {
    const found = fl.rooms.find((r) => r.id === concern.targetId);
    if (found) {
      matchedRoom = found;
      break;
    }
  }

  if (matchedRoom) {
    const targetRoomId = matchedRoom.id;
    const targetRoomName = matchedRoom.name;
    const updatedFloors = project.floors.map((fl) => ({
      ...fl,
      rooms: fl.rooms.map((room) => {
        if (room.id !== targetRoomId) return room;
        let nextRoom: RoomEntity = applyAllRoomFurnitureFixes(room, project.northAngleDeg);

        if (
          room.roomType === 'master_bedroom' ||
          room.roomType === 'bedroom' ||
          room.roomType === 'kids_bedroom' ||
          room.roomType === 'guest_bedroom'
        ) {
          nextRoom = { ...nextRoom, bedHeadDirection: 'S' };
        } else if (room.roomType === 'kitchen' || room.roomType === 'commercial_kitchen') {
          nextRoom = { ...nextRoom, cookingFacingDirection: 'E' };
        } else if (
          room.roomType === 'living_room' ||
          room.roomType === 'study_office' ||
          room.roomType === 'dining_room' ||
          room.roomType === 'pooja_room'
        ) {
          nextRoom = { ...nextRoom, seatingFacingDirection: 'E' };
        }

        nextRoom = {
          ...nextRoom,
          wallColourHex: idealWallHex,
          userVerifiedNote: `${opt.tierLabel} applied live (${idealWallName} · ${concern.actualZone})`,
        };
        return nextRoom;
      }),
    }));

    const nextColours: Record<string, { wallHex: string; accentHex: string; material: string }> = {
      ...(project.colourSelections || {}),
      [targetRoomId]: {
        wallHex: idealWallHex,
        accentHex,
        material: zoneInfo.recommendedMaterials?.[0] || 'Matte Mineral Limewash',
      },
    };

    return {
      updates: {
        floors: updatedFloors,
        colourSelections: nextColours,
        selectedRemedies: updatedRemedies,
      },
      changedRoomId: targetRoomId,
      summary: `Applied ${opt.tierLabel} live to ${targetRoomName}: realigned furniture & compass orientation and synced ${idealWallName} finish.`,
    };
  }

  if (concern.scope === 'site') {
    const nextSite: SiteData = { ...project.siteData };
    const titleLower = concern.title.toLowerCase();
    if (/borewell|water|sump|underground/.test(titleLower)) {
      nextSite.borewellZone = 'NE';
      nextSite.undergroundTankZone = 'NE';
    } else if (/septic|drain/.test(titleLower)) {
      nextSite.septicTankZone = 'NW';
    } else if (/overhead/.test(titleLower)) {
      nextSite.overheadTankZone = 'SW';
    } else if (/gate|entrance|pada/.test(titleLower)) {
      nextSite.mainGateDirection = 'N';
      nextSite.mainGatePada = 'N4 - Bhallata';
    } else if (/slope/.test(titleLower)) {
      nextSite.slopeDirection = 'NE';
    } else if (/open space|setback/.test(titleLower)) {
      nextSite.openSpaceMoreOn = 'N_E';
    }
    return {
      updates: {
        siteData: nextSite,
        selectedRemedies: updatedRemedies,
      },
      summary: `Applied ${opt.tierLabel} live to Site Vastu parameters (${concern.title}).`,
    };
  }

  if (concern.scope === 'building') {
    const nextBld: BuildingData = { ...project.buildingData };
    const titleLower = concern.title.toLowerCase();
    if (/stair/.test(titleLower)) {
      nextBld.staircaseDirection = 'SW';
      nextBld.staircaseRotation = 'clockwise';
    } else if (/brahmasthan/.test(titleLower)) {
      nextBld.brahmasthanOpen = true;
    } else if (/electrical|panel|inverter/.test(titleLower)) {
      nextBld.electricalPanelZone = 'SE';
    } else if (/compound|wall/.test(titleLower)) {
      nextBld.compoundWallHeavierOn = 'S_W';
    } else if (/roof|slope/.test(titleLower)) {
      nextBld.roofSlopeDirection = 'NE';
    }
    return {
      updates: {
        buildingData: nextBld,
        selectedRemedies: updatedRemedies,
      },
      summary: `Applied ${opt.tierLabel} live to Building Core specifications (${concern.title}).`,
    };
  }

  return {
    updates: {
      selectedRemedies: updatedRemedies,
    },
    summary: `Applied ${opt.tierLabel} remedy (${opt.title}).`,
  };
}

// ============================================================================
// 5. ROUND-TRIP SKETCHUP 3D COLLADA (.DAE) & RUBY (.RB) EXPORTERS
// ============================================================================

function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#D8D2C5').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, 'D');
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [
    Number.isFinite(r) ? Number(r.toFixed(3)) : 0.85,
    Number.isFinite(g) ? Number(g.toFixed(3)) : 0.82,
    Number.isFinite(b) ? Number(b.toFixed(3)) : 0.76,
  ];
}

function buildColladaBoxGeometryXml(
  geomId: string,
  w: number,
  d: number,
  h: number,
  matSymbol: string
): string {
  const x0 = 0, x1 = Number(w.toFixed(3));
  const y0 = 0, y1 = Number(d.toFixed(3));
  const z0 = 0, z1 = Number(h.toFixed(3));
  const pos = [
    x0, y0, z0,  x1, y0, z0,  x1, y1, z0,  x0, y1, z0,
    x0, y0, z1,  x1, y0, z1,  x1, y1, z1,  x0, y1, z1,
  ].join(' ');
  const tris = [
    0, 2, 1,  0, 3, 2,
    4, 5, 6,  4, 6, 7,
    0, 1, 5,  0, 5, 4,
    1, 2, 6,  1, 6, 5,
    2, 3, 7,  2, 7, 6,
    3, 0, 4,  3, 4, 7,
  ].join(' ');

  return `    <geometry id="${geomId}" name="${geomId}">
      <mesh>
        <source id="${geomId}-pos">
          <float_array id="${geomId}-pos-arr" count="24">${pos}</float_array>
          <technique_common>
            <accessor source="#${geomId}-pos-arr" count="8" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${geomId}-verts">
          <input semantic="POSITION" source="#${geomId}-pos"/>
        </vertices>
        <triangles material="${matSymbol}" count="12">
          <input semantic="VERTEX" source="#${geomId}-verts" offset="0"/>
          <p>${tris}</p>
        </triangles>
      </mesh>
    </geometry>`;
}

export function exportProjectToSketchUpCollada(
  project: VastuProject,
  analysis?: ProjectAnalysisReport | null
): string {
  const geometries: string[] = [];
  const nodes: string[] = [];
  const effects: string[] = [];
  const materials: string[] = [];

  const paletteDefs: Array<{ id: string; hex: string }> = [
    { id: 'mat_slab', hex: '#E8E3D8' },
    { id: 'mat_wall_aligned', hex: '#D8E3DA' },
    { id: 'mat_wall_remedy', hex: '#EAE0CC' },
    { id: 'mat_wall_conflict', hex: '#E8D2CD' },
    { id: 'mat_furniture', hex: '#8F6F49' },
    { id: 'mat_brahmasthan', hex: '#C8A862' },
  ];

  for (const p of paletteDefs) {
    const [r, g, b] = hexToRgb01(p.hex);
    effects.push(`    <effect id="${p.id}-fx">
      <profile_COMMON>
        <technique sid="common">
          <lambert>
            <diffuse><color>${r} ${g} ${b} 1</color></diffuse>
          </lambert>
        </technique>
      </profile_COMMON>
    </effect>`);
    materials.push(`    <material id="${p.id}" name="${p.id}">
      <instance_effect url="#${p.id}-fx"/>
    </material>`);
  }

  const floorHeightFt = 10.5;
  const wallThickFt = 0.65;
  let idCounter = 0;

  const sortedFloors = [...(project.floors || [])].sort((a, b) => a.floorIndex - b.floorIndex);

  for (const floor of sortedFloors) {
    const zBase = floor.floorIndex * floorHeightFt;
    const fW = floor.widthFt || 44;
    const fH = floor.heightFt || 40;
    const floorNodes: string[] = [];

    const slabId = `slab_${++idCounter}`;
    geometries.push(buildColladaBoxGeometryXml(slabId, fW, fH, 0.5, 'mat_slab'));
    floorNodes.push(`        <node id="node_${slabId}" name="${escapeXml(floor.label)}_Slab">
          <translate>0 0 ${zBase.toFixed(2)}</translate>
          <instance_geometry url="#${slabId}">
            <bind_material><technique_common><instance_material symbol="mat_slab" target="#mat_slab"/></technique_common></bind_material>
          </instance_geometry>
        </node>`);

    for (const room of floor.rooms || []) {
      const roomEval = analysis?.roomAnalyses.find((e) => e.roomId === room.id);
      const wallMat =
        roomEval?.status === 'critical'
          ? 'mat_wall_conflict'
          : roomEval?.status === 'moderate'
          ? 'mat_wall_remedy'
          : 'mat_wall_aligned';

      const rx = room.x;
      const ry = Math.max(0, fH - (room.y + room.height));
      const rw = Math.max(2, room.width);
      const rh = Math.max(2, room.height);
      const wallH = floorHeightFt - 0.5;

      const walls: Array<{ suffix: string; x: number; y: number; w: number; d: number }> = [
        { suffix: 'N', x: rx, y: ry + rh - wallThickFt, w: rw, d: wallThickFt },
        { suffix: 'S', x: rx, y: ry, w: rw, d: wallThickFt },
        { suffix: 'W', x: rx, y: ry, w: wallThickFt, d: rh },
        { suffix: 'E', x: rx + rw - wallThickFt, y: ry, w: wallThickFt, d: rh },
      ];

      for (const wl of walls) {
        const gId = `wall_${++idCounter}`;
        geometries.push(buildColladaBoxGeometryXml(gId, wl.w, wl.d, wallH, wallMat));
        floorNodes.push(`        <node id="node_${gId}" name="${escapeXml(room.name)}_Wall_${wl.suffix}">
          <translate>${wl.x.toFixed(2)} ${wl.y.toFixed(2)} ${(zBase + 0.5).toFixed(2)}</translate>
          <instance_geometry url="#${gId}">
            <bind_material><technique_common><instance_material symbol="${wallMat}" target="#${wallMat}"/></technique_common></bind_material>
          </instance_geometry>
        </node>`);
      }

      for (const furn of room.furniture || []) {
        const fgId = `furn_${++idCounter}`;
        const fh =
          furn.category === 'storage' || furn.catalogId.includes('fridge')
            ? 6.5
            : furn.category === 'bedroom' || furn.category === 'living'
            ? 2.4
            : 3.0;
        const fx = rx + furn.x;
        const fy = ry + Math.max(0, rh - (furn.y + furn.depth));
        geometries.push(
          buildColladaBoxGeometryXml(fgId, Math.max(1, furn.width), Math.max(1, furn.depth), fh, 'mat_furniture')
        );
        floorNodes.push(`        <node id="node_${fgId}" name="${escapeXml(room.name)}_${escapeXml(furn.name)}">
          <translate>${fx.toFixed(2)} ${fy.toFixed(2)} ${(zBase + 0.5).toFixed(2)}</translate>
          <instance_geometry url="#${fgId}">
            <bind_material><technique_common><instance_material symbol="mat_furniture" target="#mat_furniture"/></technique_common></bind_material>
          </instance_geometry>
        </node>`);
      }
    }

    if (floor.floorIndex === 0) {
      const bmId = `brahmasthan_${++idCounter}`;
      const bw = fW / 3;
      const bd = fH / 3;
      geometries.push(buildColladaBoxGeometryXml(bmId, bw, bd, 0.12, 'mat_brahmasthan'));
      floorNodes.push(`        <node id="node_${bmId}" name="Brahmasthan_Sacred_Core">
          <translate>${bw.toFixed(2)} ${bd.toFixed(2)} ${(zBase + 0.52).toFixed(2)}</translate>
          <instance_geometry url="#${bmId}">
            <bind_material><technique_common><instance_material symbol="mat_brahmasthan" target="#mat_brahmasthan"/></technique_common></bind_material>
          </instance_geometry>
        </node>`);
    }

    nodes.push(`      <node id="floor_${floor.floorIndex}" name="${escapeXml(floor.label)}">
${floorNodes.join('\n')}
      </node>`);
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor>
      <author>Sthapati Architectural Vastu Studio</author>
      <authoring_tool>Sthapati Round-Trip SketchUp Exporter</authoring_tool>
    </contributor>
    <created>${new Date().toISOString()}</created>
    <modified>${new Date().toISOString()}</modified>
    <unit name="foot" meter="0.3048"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_effects>
${effects.join('\n')}
  </library_effects>
  <library_materials>
${materials.join('\n')}
  </library_materials>
  <library_geometries>
${geometries.join('\n')}
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="SthapatiScene" name="${escapeXml(project.name)}">
${nodes.join('\n')}
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#SthapatiScene"/>
  </scene>
</COLLADA>`;
}

export function exportProjectToSketchUpRubyScript(
  project: VastuProject,
  analysis?: ProjectAnalysisReport | null
): string {
  const safeName = project.name.replace(/"/g, '\\"');
  const lines: string[] = [
    `# ==============================================================================`,
    `# Sthapati Architectural Vastu Studio — Native SketchUp Ruby Builder (.rb)`,
    `# Project: ${project.name} | True North: ${project.northAngleDeg} deg | Score: ${analysis?.overallScore ?? 'N/A'}/100`,
    `# Usage in SketchUp: Window -> Ruby Console -> load '/path/to/this_file.rb'`,
    `# ==============================================================================`,
    ``,
    `model = Sketchup.active_model`,
    `model.start_operation("Import Sthapati Vastu Model: ${safeName}", true)`,
    `ents = model.active_entities`,
    `layers = model.layers`,
    ``,
    `tag_walls = layers.add("Sthapati_Walls")`,
    `tag_slabs = layers.add("Sthapati_Slabs")`,
    `tag_furn  = layers.add("Sthapati_Furniture")`,
    `tag_vastu = layers.add("Sthapati_16Zones_Brahmasthan")`,
    `tag_text  = layers.add("Sthapati_Room_Labels")`,
    ``,
    `def sthapati_box(parent_ents, x_ft, y_ft, z_ft, w_ft, d_ft, h_ft, tag, color_hex)`,
    `  grp = parent_ents.add_group`,
    `  grp.layer = tag`,
    `  x = x_ft.feet; y = y_ft.feet; z = z_ft.feet`,
    `  w = w_ft.feet; d = d_ft.feet; h = h_ft.feet`,
    `  pts = [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]]`,
    `  face = grp.entities.add_face(pts)`,
    `  if face`,
    `    face.reverse! if face.normal.z < 0`,
    `    face.pushpull(h)`,
    `    grp.material = Sketchup::Color.new(color_hex)`,
    `  end`,
    `  grp`,
    `end`,
    ``,
  ];

  const sortedFloors = [...(project.floors || [])].sort((a, b) => a.floorIndex - b.floorIndex);
  const floorH = 10.5;

  for (const floor of sortedFloors) {
    const zFt = floor.floorIndex * floorH;
    const fW = floor.widthFt || 44;
    const fH = floor.heightFt || 40;
    const fSafe = floor.label.replace(/"/g, '\\"');
    lines.push(`# --- ${floor.label} (Elevation ${zFt} ft) ---`);
    lines.push(`fl_grp = ents.add_group`);
    lines.push(`fl_grp.name = "${fSafe}"`);
    lines.push(`sthapati_box(fl_grp.entities, 0, 0, ${zFt}, ${fW}, ${fH}, 0.5, tag_slabs, "#E8E3D8")`);

    for (const room of floor.rooms || []) {
      const rSafe = room.name.replace(/"/g, '\\"');
      const ry = Number(Math.max(0, fH - (room.y + room.height)).toFixed(2));
      const roomEval = analysis?.roomAnalyses.find((e) => e.roomId === room.id);
      const wallHex =
        roomEval?.status === 'critical'
          ? '#E8D2CD'
          : roomEval?.status === 'moderate'
          ? '#EAE0CC'
          : '#D8E3DA';
      const wt = 0.6;
      const wh = floorH - 0.5;
      lines.push(`# Room: ${rSafe} (${room.width}x${room.height} ft, Zone: ${roomEval?.direction16 ?? '-'})`);
      lines.push(`sthapati_box(fl_grp.entities, ${room.x}, ${(ry + room.height - wt).toFixed(2)}, ${(zFt + 0.5).toFixed(2)}, ${room.width}, ${wt}, ${wh}, tag_walls, "${wallHex}")`);
      lines.push(`sthapati_box(fl_grp.entities, ${room.x}, ${ry}, ${(zFt + 0.5).toFixed(2)}, ${room.width}, ${wt}, ${wh}, tag_walls, "${wallHex}")`);
      lines.push(`sthapati_box(fl_grp.entities, ${room.x}, ${ry}, ${(zFt + 0.5).toFixed(2)}, ${wt}, ${room.height}, ${wh}, tag_walls, "${wallHex}")`);
      lines.push(`sthapati_box(fl_grp.entities, ${(room.x + room.width - wt).toFixed(2)}, ${ry}, ${(zFt + 0.5).toFixed(2)}, ${wt}, ${room.height}, ${wh}, tag_walls, "${wallHex}")`);
      lines.push(`txt = fl_grp.entities.add_text("${rSafe} (${roomEval?.direction16 ?? room.roomType})", [${(room.x + room.width / 2).toFixed(1)}.feet, ${(ry + room.height / 2).toFixed(1)}.feet, ${(zFt + 9.2).toFixed(1)}.feet])`);
      lines.push(`txt.layer = tag_text`);

      for (const furn of room.furniture || []) {
        const fx = Number((room.x + furn.x).toFixed(2));
        const fy = Number((ry + Math.max(0, room.height - (furn.y + furn.depth))).toFixed(2));
        const fh = furn.category === 'storage' || furn.catalogId.includes('fridge') ? 6.5 : 2.6;
        lines.push(`sthapati_box(fl_grp.entities, ${fx}, ${fy}, ${(zFt + 0.5).toFixed(2)}, ${furn.width}, ${furn.depth}, ${fh}, tag_furn, "#8F6F49")`);
      }
    }

    if (floor.floorIndex === 0) {
      lines.push(`# Brahmasthan 3x3 Center Core`);
      lines.push(`sthapati_box(fl_grp.entities, ${(fW / 3).toFixed(2)}, ${(fH / 3).toFixed(2)}, 0.55, ${(fW / 3).toFixed(2)}, ${(fH / 3).toFixed(2)}, 0.1, tag_vastu, "#C8A862")`);
    }
    lines.push(``);
  }

  lines.push(`model.commit_operation`);
  lines.push(`model.active_view.zoom_extents`);
  lines.push(`puts "Sthapati Vastu Model '${safeName}' imported successfully."`);

  return lines.join('\n');
}

// ============================================================================
// 6. AUTO-HYDRATION ENGINE (Populates ALL Studio Modules from ANY Uploaded Plan)
// ============================================================================

function direction8ToDefaultPadaLabel(dir: Direction8): string {
  switch (dir) {
    case 'N': return 'N4 - Bhallata';
    case 'NE': return 'N8 - Diti';
    case 'E': return 'E3 - Jayanta';
    case 'SE': return 'E6 - Antariksha';
    case 'S': return 'S4 - Grihakshata';
    case 'SW': return 'S8 - Mriga';
    case 'W': return 'W4 - Pushpadanta';
    case 'NW': return 'W7 - Shosha';
    default: return 'N4 - Bhallata';
  }
}

export function deriveAutoHydrationFromPlan(
  floors: FloorPlan[],
  northAngleDeg: number,
  rawHydration?: InferredPlanHydration | null
): {
  category?: PropertyCategory;
  propertyType?: string;
  siteDataPatch: Partial<SiteData>;
  buildingDataPatch: Partial<BuildingData>;
  colourSelections: Record<string, { wallHex: string; accentHex: string; material: string }>;
  landscapeFeatures: LandscapeFeature[];
  totalCarpetSqFt: number;
  estimatedBuiltUpSqFt: number;
  summaryItems: string[];
} {
  const ground = floors.find((f) => f.floorIndex === 0) || floors[0];
  const allRooms = floors.flatMap((f) => f.rooms || []);
  const summaryItems: string[] = [];

  let totalCarpetSqFt = 0;
  for (const r of allRooms) {
    totalCarpetSqFt += Math.max(0, r.width * r.height);
  }
  const estimatedBuiltUpSqFt = Math.max(450, Math.round(totalCarpetSqFt * 1.16));

  let category: PropertyCategory | undefined = rawHydration?.detectedCategory;
  let propertyType: string | undefined = rawHydration?.detectedPropertyType;

  if (!category) {
    const types = new Set(allRooms.map((r) => r.roomType));
    if (types.has('machinery_zone') || types.has('warehouse_storage') || types.has('dispatch_bay')) {
      category = 'commercial';
      propertyType = 'Industrial / Manufacturing Facility';
    } else if (types.has('restaurant_seating') || types.has('commercial_kitchen') || types.has('bar_lounge')) {
      category = 'hospitality';
      propertyType = 'Boutique Restaurant / Hotel';
    } else if (types.has('reception') || types.has('director_cabin') || types.has('conference_room') || types.has('workstations')) {
      category = 'commercial';
      propertyType = 'Corporate Office Suite';
    } else {
      category = 'residential';
      const bedCount = allRooms.filter((r) => /bedroom/.test(r.roomType)).length;
      propertyType =
        floors.length >= 2
          ? `${Math.max(2, bedCount)}BHK Duplex Residence`
          : bedCount >= 3
          ? `${bedCount}BHK Residence`
          : 'Contemporary Apartment';
    }
  }

  const siteDataPatch: Partial<SiteData> = {
    ...(rawHydration?.inferredSiteData || {}),
  };
  const buildingDataPatch: Partial<BuildingData> = {
    ...(rawHydration?.inferredBuildingData || {}),
  };

  if (ground && ground.rooms.length > 0) {
    const bounds = getFloorBounds(ground);
    const center = { x: bounds.centerX, y: bounds.centerY };

    // Precision 32-Pada main entrance derivation from exact perimeter Door opening
    const derivedEntrance = deriveMainEntrancePadaFromFloor(ground, northAngleDeg);
    if (derivedEntrance) {
      siteDataPatch.mainGateDirection = derivedEntrance.mainGateDirection;
      siteDataPatch.mainGatePada = derivedEntrance.mainGatePada;
      const roadDir8: Direction8 = derivedEntrance.padaCode.startsWith('N')
        ? 'N'
        : derivedEntrance.padaCode.startsWith('E')
        ? 'E'
        : derivedEntrance.padaCode.startsWith('S')
        ? 'S'
        : 'W';
      siteDataPatch.roadSides = siteDataPatch.roadSides || [roadDir8];
      summaryItems.push(
        `Main Entrance mapped to ${derivedEntrance.mainGatePada} (${derivedEntrance.mainGateDirection} · ${derivedEntrance.confidenceNote})`
      );
    } else {
      const entranceRoom = ground.rooms.find(
        (r) =>
          r.roomType === 'main_entrance' ||
          r.roomType === 'reception' ||
          /foyer|entry|entrance|porch|lobby/i.test(r.name)
      );
      if (entranceRoom && !siteDataPatch.mainGateDirection) {
        const az = computeTrueAzimuth(computeRoomCentroid(entranceRoom), center, northAngleDeg);
        const dir16 = azimuthToDirection16(az);
        const dir8 = azimuthToDirection8(az);
        if (dir8 !== 'CENTER') {
          siteDataPatch.mainGateDirection = dir16;
          siteDataPatch.mainGatePada = siteDataPatch.mainGatePada || direction8ToDefaultPadaLabel(dir8);
          siteDataPatch.roadSides = siteDataPatch.roadSides || [dir8];
          summaryItems.push(`Main Gate inferred at ${dir16} (${siteDataPatch.mainGatePada})`);
        }
      }
    }

    const stairRoom = allRooms.find((r) => r.roomType === 'staircase');
    if (stairRoom && !buildingDataPatch.staircaseDirection) {
      const az = computeTrueAzimuth(computeRoomCentroid(stairRoom), center, northAngleDeg);
      const dir8 = azimuthToDirection8(az);
      buildingDataPatch.staircaseDirection = dir8;
      buildingDataPatch.staircaseRotation = buildingDataPatch.staircaseRotation || 'clockwise';
      summaryItems.push(`Staircase core mapped to ${dir8}`);
    }

    const bMinX = bounds.minX + bounds.width / 3;
    const bMaxX = bounds.minX + (bounds.width * 2) / 3;
    const bMinY = bounds.minY + bounds.height / 3;
    const bMaxY = bounds.minY + (bounds.height * 2) / 3;
    const blockingBrahmasthan = ground.rooms.some((r) => {
      const heavy =
        r.roomType === 'bathroom' ||
        r.roomType === 'staircase' ||
        r.roomType === 'kitchen' ||
        r.roomType === 'store_room';
      if (!heavy) return false;
      const c = computeRoomCentroid(r);
      return c.x >= bMinX && c.x <= bMaxX && c.y >= bMinY && c.y <= bMaxY;
    });
    if (buildingDataPatch.brahmasthanOpen === undefined) {
      buildingDataPatch.brahmasthanOpen = !blockingBrahmasthan;
    }

    const parkingRoom = ground.rooms.find(
      (r) => r.roomType === 'parking' || /garage|car|parking/i.test(r.name)
    );
    if (parkingRoom && !buildingDataPatch.parkingZone) {
      const az = computeTrueAzimuth(computeRoomCentroid(parkingRoom), center, northAngleDeg);
      const dir8 = azimuthToDirection8(az);
      if (dir8 !== 'CENTER') buildingDataPatch.parkingZone = dir8;
    }

    const wetRoom = ground.rooms.find((r) => r.roomType === 'bathroom' || r.roomType === 'utility');
    if (wetRoom) {
      const az = computeTrueAzimuth(computeRoomCentroid(wetRoom), center, northAngleDeg);
      const dir8 = azimuthToDirection8(az);
      if (dir8 !== 'CENTER') {
        if (!siteDataPatch.septicTankZone) siteDataPatch.septicTankZone = dir8;
        if (!buildingDataPatch.plumbingShaftZone) buildingDataPatch.plumbingShaftZone = dir8;
      }
    }

    const kitchenRoom = ground.rooms.find(
      (r) => r.roomType === 'kitchen' || r.roomType === 'commercial_kitchen'
    );
    if (kitchenRoom && !buildingDataPatch.electricalPanelZone) {
      const az = computeTrueAzimuth(computeRoomCentroid(kitchenRoom), center, northAngleDeg);
      const dir8 = azimuthToDirection8(az);
      if (dir8 !== 'CENTER') buildingDataPatch.electricalPanelZone = dir8;
    }

    const balconyDirs = Array.from(
      new Set(
        allRooms
          .filter((r) => r.roomType === 'balcony' || /balcony|deck|terrace/i.test(r.name))
          .map((r) => azimuthToDirection8(computeTrueAzimuth(computeRoomCentroid(r), center, northAngleDeg)))
          .filter((d): d is Direction8 => d !== 'CENTER')
      )
    );
    if (balconyDirs.length > 0 && !buildingDataPatch.balconyDirections) {
      buildingDataPatch.balconyDirections = balconyDirs;
    }
  }

  const colourSelections: Record<string, { wallHex: string; accentHex: string; material: string }> = {};
  if (ground) {
    const bounds = getFloorBounds(ground);
    const center = { x: bounds.centerX, y: bounds.centerY };
    for (const r of ground.rooms.slice(0, 18)) {
      const az = computeTrueAzimuth(computeRoomCentroid(r), center, northAngleDeg);
      const zone16: Direction16 = azimuthToDirection16(az);
      const zInfo = getDirection16Info(zone16) || DIRECTION_16_ZONES[0];
      const primary = zInfo.recommendedColours[0] || { name: 'Warm Alabaster', hex: '#F4F1EA' };
      const accent = zInfo.recommendedColours[1] || { name: 'Burnished Brass', hex: '#C8A862' };
      colourSelections[r.id] = {
        wallHex: r.wallColourHex || primary.hex,
        accentHex: accent.hex,
        material: zInfo.recommendedMaterials?.[0] || 'Matte Limewash',
      };
    }
    if (Object.keys(colourSelections).length > 0) {
      summaryItems.push(
        `Calibrated ${Object.keys(colourSelections).length} room colour & finish palettes`
      );
    }
  }

  const landscapeFeatures: LandscapeFeature[] = (
    rawHydration?.inferredLandscapeFeatures || []
  ).map((lf, idx) => ({
    id: `ai_land_${Date.now()}_${idx}`,
    type: lf.type,
    label: lf.label,
    zone: lf.zone,
  }));

  if (ground && landscapeFeatures.length === 0) {
    const bounds = getFloorBounds(ground);
    const center = { x: bounds.centerX, y: bounds.centerY };
    const outdoorRooms = allRooms.filter(
      (r) =>
        r.roomType === 'balcony' ||
        r.roomType === 'courtyard' ||
        /garden|lawn|terrace|deck|veranda|patio|pool/i.test(r.name)
    );
    outdoorRooms.slice(0, 6).forEach((r, idx) => {
      const az = computeTrueAzimuth(computeRoomCentroid(r), center, northAngleDeg);
      const dir8 = azimuthToDirection8(az);
      const isPool = /pool|fountain|water/i.test(r.name);
      landscapeFeatures.push({
        id: `auto_land_${Date.now()}_${idx}`,
        type: isPool ? 'swimming_pool' : r.roomType === 'courtyard' ? 'shrubs_flowers' : 'pergola_gazebo',
        label: r.name,
        zone: dir8 === 'CENTER' ? 'NE' : dir8,
      });
    });
    if (landscapeFeatures.length > 0) {
      summaryItems.push(`Extracted ${landscapeFeatures.length} outdoor/landscape zone(s)`);
    }
  }

  return {
    category,
    propertyType,
    siteDataPatch,
    buildingDataPatch,
    colourSelections,
    landscapeFeatures,
    totalCarpetSqFt: Math.round(totalCarpetSqFt),
    estimatedBuiltUpSqFt,
    summaryItems,
  };
}
