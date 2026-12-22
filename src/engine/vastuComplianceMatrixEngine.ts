import {
  DIRECTION_16_ZONES,
  getDirection16Info,
  ROOM_RULES,
  VASTU_SCHOOLS,
} from '../data/vastuKnowledge';
import {
  Direction16,
  Direction8,
  ElementType,
  ProjectAnalysisReport,
  RoomAnalysisResult,
  RoomEntity,
  SeverityLevel,
  VastuProject,
} from '../types/vastu';

export type RoomType = RoomEntity['roomType'];

export type MatrixGranularity = '9_zone' | '16_zone';

export type MatrixZoneCode = Direction8 | Direction16;

export type MatrixCellTier = 'ideal' | 'acceptable' | 'suboptimal' | 'avoid';

export interface MatrixZoneColumn {
  code: MatrixZoneCode;
  shortLabel: string;
  fullName: string;
  parent8: Direction8;
  element: ElementType;
  dikpala: string;
  azimuthLabel: string;
}

export interface MatrixCellScore {
  zoneCode: MatrixZoneCode;
  score: number;
  tier: MatrixCellTier;
  isCurrent: boolean;
  isBest: boolean;
  deltaFromCurrent: number;
  element: ElementType;
  dikpala: string;
  rationale: string;
}

export interface ComplianceMatrixRow {
  roomId: string;
  roomName: string;
  roomType: RoomType;
  roomTypeLabel: string;
  floorId: string;
  floorLabel: string;
  areaSqFt: number;
  currentZone8: Direction8;
  currentZone16: Direction16;
  currentZoneCode: MatrixZoneCode;
  currentScore: number;
  currentStatus: SeverityLevel;
  bestZoneCode: MatrixZoneCode;
  bestScore: number;
  potentialGain: number;
  idealZones: Direction8[];
  avoidZones: Direction8[];
  sourceRef: string;
  cells: Record<string, MatrixCellScore>;
}

export interface MatrixZoneColumnSummary {
  zoneCode: MatrixZoneCode;
  occupiedRoomCount: number;
  occupiedRoomNames: string[];
  averageOccupiedScore: number | null;
  averagePotentialScore: number;
  status: 'optimal' | 'moderate' | 'critical' | 'unoccupied';
}

export interface RoomComplianceMatrixReport {
  granularity: MatrixGranularity;
  schoolName: string;
  northAngleDeg: number;
  columns: MatrixZoneColumn[];
  rows: ComplianceMatrixRow[];
  columnSummaries: Record<string, MatrixZoneColumnSummary>;
  kpis: {
    overallMatrixIndex: number;
    totalRooms: number;
    optimalRooms: number;
    needsActionRooms: number;
    criticalRooms: number;
    zonesNeedingAction: number;
    averageGapToIdeal: number;
    maxRelocationUplift: number;
  };
}

const ZONE_8_ORDER: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'CENTER'];

const ZONE_16_ORDER: Direction16[] = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
  'CENTER',
];

const HEAVY_OR_WET_CENTER_RESTRICTED = new Set<RoomType>([
  'bathroom',
  'kitchen',
  'commercial_kitchen',
  'staircase',
  'store_utility',
  'server_electrical',
  'warehouse_storage',
  'production_floor',
]);

const LIGHT_CENTER_FRIENDLY = new Set<RoomType>([
  'courtyard',
  'living_room',
  'dining_room',
  'lobby',
  'foyer',
  'hall',
  'open_workstations',
]);

/**
 * 16-zone MahaVastu micro-adjustments layered on top of canonical 8-direction rules.
 * Reflects established sub-sector attributes (e.g., SSW disposal, ESE churning, NNE vitality, WNW detox).
 */
function getSubZone16Delta(roomType: RoomType, zone16: Direction16): { delta: number; note?: string } {
  switch (zone16) {
    case 'SSW':
      if (roomType === 'bathroom' || roomType === 'store_utility') {
        return { delta: 16, note: 'SSW (Expenditure & Disposal) is classically strong for toilets and utility drainage.' };
      }
      if (roomType === 'master_bedroom' || roomType === 'pooja_room' || roomType === 'kitchen') {
        return { delta: -14, note: 'SSW (Disposal) drains stability for primary bedrooms, kitchens, or sacred spaces.' };
      }
      return { delta: -4 };

    case 'WNW':
      if (roomType === 'bathroom' || roomType === 'guest_bedroom' || roomType === 'store_utility') {
        return { delta: 12, note: 'WNW (Detox & Movement) supports sanitary spaces and transient guest rooms.' };
      }
      if (roomType === 'master_bedroom' || roomType === 'study_office') {
        return { delta: -10, note: 'WNW can induce restlessness for long-term sleep or deep focus.' };
      }
      return { delta: -2 };

    case 'ESE':
      if (roomType === 'kitchen' || roomType === 'commercial_kitchen' || roomType === 'study_office') {
        return { delta: 6, note: 'ESE (Analysis & Churning) supports active analytical work and food prep.' };
      }
      if (roomType === 'master_bedroom' || roomType === 'bedroom' || roomType === 'kids_bedroom') {
        return { delta: -12, note: 'ESE (Churning) is discouraged for restful bedrooms.' };
      }
      if (roomType === 'bathroom') {
        return { delta: 8, note: 'ESE is a widely accepted non-critical secondary sanitary zone in 16-zone practice.' };
      }
      return { delta: -3 };

    case 'NNE':
      if (roomType === 'pooja_room' || roomType === 'study_office' || roomType === 'living_room') {
        return { delta: 7, note: 'NNE (Health & Vitality) amplifies calm, recovery, and clear study.' };
      }
      if (roomType === 'bathroom' || roomType === 'kitchen') {
        return { delta: -10, note: 'NNE vitality sector is highly sensitive to sanitary or heavy fire loads.' };
      }
      return { delta: 2 };

    case 'ENE':
      if (roomType === 'living_room' || roomType === 'foyer' || roomType === 'main_entrance' || roomType === 'kids_bedroom') {
        return { delta: 7, note: 'ENE (Rejuvenation & Joy) invigorates social, entry, and youth spaces.' };
      }
      if (roomType === 'bathroom' || roomType === 'store_utility') {
        return { delta: -8, note: 'ENE rejuvenation suffers from heavy storage or wet utility blocks.' };
      }
      return { delta: 2 };

    case 'SSE':
      if (roomType === 'kitchen' || roomType === 'commercial_kitchen' || roomType === 'dining_room' || roomType === 'living_room') {
        return { delta: 7, note: 'SSE (Power & Confidence) supports nourishment, kitchen warmth, and vitality.' };
      }
      return { delta: 1 };

    case 'WSW':
      if (roomType === 'study_office' || roomType === 'kids_bedroom' || roomType === 'bedroom' || roomType === 'master_bedroom') {
        return { delta: 8, note: 'WSW (Education & Savings) excels for study, knowledge retention, and restful sleep.' };
      }
      return { delta: 2 };

    case 'NNW':
      if (roomType === 'living_room' || roomType === 'guest_bedroom' || roomType === 'reception' || roomType === 'retail_display') {
        return { delta: 6, note: 'NNW (Attraction & Hospitality) favors welcoming guests, reception, and display.' };
      }
      return { delta: 0 };

    default:
      return { delta: 0 };
  }
}

function elementalAffinityDelta(roomElement: ElementType, zoneElement: ElementType): number {
  if (roomElement === zoneElement) return 4;
  // Classical Panchabhuta support/conflict pairs
  if (
    (roomElement === 'Fire' && zoneElement === 'Water') ||
    (roomElement === 'Water' && zoneElement === 'Fire')
  ) {
    return -7;
  }
  if (
    (roomElement === 'Earth' && zoneElement === 'Water') ||
    (roomElement === 'Fire' && zoneElement === 'Earth')
  ) {
    return -2;
  }
  if (
    (roomElement === 'Air' && zoneElement === 'Fire') ||
    (roomElement === 'Water' && zoneElement === 'Air') ||
    (roomElement === 'Space' && zoneElement === 'Earth')
  ) {
    return 2;
  }
  return 0;
}

function buildColumns(granularity: MatrixGranularity): MatrixZoneColumn[] {
  if (granularity === '9_zone') {
    return ZONE_8_ORDER.map((dir8) => {
      const info = getDirection16Info(dir8 as Direction16);
      const az =
        dir8 === 'CENTER'
          ? 'Core 1/9'
          : `${Math.round((info.centerDeg - 22.5 + 360) % 360)}°–${Math.round((info.centerDeg + 22.5) % 360)}°`;
      return {
        code: dir8,
        shortLabel: dir8 === 'CENTER' ? 'CTR' : dir8,
        fullName: info.name,
        parent8: dir8,
        element: info.element,
        dikpala: info.dikpala,
        azimuthLabel: az,
      };
    });
  }

  return ZONE_16_ORDER.map((dir16) => {
    const info = DIRECTION_16_ZONES.find((z) => z.code === dir16) || getDirection16Info(dir16);
    const az =
      dir16 === 'CENTER'
        ? 'Core 1/9'
        : `${info.azimuthStart.toFixed(1)}°–${info.azimuthEnd.toFixed(1)}°`;
    return {
      code: dir16,
      shortLabel: dir16 === 'CENTER' ? 'CTR' : dir16,
      fullName: info.name,
      parent8: info.parent8,
      element: info.element,
      dikpala: info.dikpala,
      azimuthLabel: az,
    };
  });
}

function clampScore(val: number): number {
  return Math.max(18, Math.min(98, Math.round(val)));
}

function scoreToTier(score: number): MatrixCellTier {
  if (score >= 80) return 'ideal';
  if (score >= 65) return 'acceptable';
  if (score >= 50) return 'suboptimal';
  return 'avoid';
}

/**
 * Evaluates a room's deterministic suitability score (0–100) if placed in `col`,
 * respecting canonical ROOM_RULES, active Vastu school strictness, Panchabhuta harmony,
 * Brahmasthan center protection, and 16-zone MahaVastu sub-sector rules.
 */
function scoreRoomInZone(
  room: RoomEntity,
  col: MatrixZoneColumn,
  granularity: MatrixGranularity,
  schoolStrictness: 'strict' | 'moderate' | 'adaptive'
): { score: number; tier: MatrixCellTier; rationale: string } {
  const rule = ROOM_RULES[room.roomType] || ROOM_RULES.living_room;
  const parent8 = col.parent8;
  const isIdeal8 = rule.idealZones.includes(parent8);
  const isAcceptable8 = rule.acceptableZones.includes(parent8);
  const isAvoid8 = rule.avoidZones.includes(parent8);

  let base = 70;
  let primaryReason = '';

  if (parent8 === 'CENTER') {
    if (HEAVY_OR_WET_CENTER_RESTRICTED.has(room.roomType)) {
      base = schoolStrictness === 'strict' ? 28 : schoolStrictness === 'moderate' ? 36 : 46;
      primaryReason = `${rule.label} overloads the Brahmasthan (Space core) and disrupts central circulation and light.`;
    } else if (LIGHT_CENTER_FRIENDLY.has(room.roomType)) {
      base = room.roomType === 'courtyard' ? 96 : 86;
      primaryReason = `${rule.label} keeps the central Brahmasthan open, airy, and structurally unencumbered.`;
    } else if (isAvoid8) {
      base = schoolStrictness === 'strict' ? 38 : 48;
      primaryReason = `Enclosed ${rule.label.toLowerCase()} massing is discouraged in the central Brahmasthan.`;
    } else {
      base = 64;
      primaryReason = `Permitted centrally only if kept visually light without heavy structural partitions.`;
    }
  } else if (isIdeal8) {
    base = 92;
    primaryReason = `Canonical primary zone for ${rule.label} (${rule.element} aligned with ${col.fullName}).`;
  } else if (isAvoid8) {
    const severePair =
      ((room.roomType === 'kitchen' || room.roomType === 'commercial_kitchen') && (parent8 === 'NE' || parent8 === 'SW')) ||
      (room.roomType === 'bathroom' && parent8 === 'NE') ||
      (room.roomType === 'pooja_room' && (parent8 === 'SW' || parent8 === 'SE')) ||
      (room.roomType === 'master_bedroom' && parent8 === 'NE');
    base = severePair ? 34 : 46;
    if (schoolStrictness === 'adaptive') base += 8;
    primaryReason = `Conflicting sector for ${rule.label} — ${rule.element} function clashes with ${col.fullName} (${col.element}).`;
  } else if (isAcceptable8) {
    base = 76;
    primaryReason = `Acceptable secondary zone for ${rule.label}; works well with orientation and colour balancing.`;
  } else {
    base = 60;
    primaryReason = `Neutral transitional sector for ${rule.label}; lower alignment than ${rule.idealZones.join(' / ')}.`;
  }

  // Elemental affinity refinement
  const elemDelta = elementalAffinityDelta(rule.element, col.element);
  base += elemDelta;

  // 16-zone micro-sector nuance
  let subNote = '';
  if (granularity === '16_zone') {
    const sub = getSubZone16Delta(room.roomType, col.code as Direction16);
    base += sub.delta;
    if (sub.note) subNote = ` ${sub.note}`;
  }

  const finalScore = clampScore(base);
  return {
    score: finalScore,
    tier: scoreToTier(finalScore),
    rationale: `${primaryReason}${subNote}`.trim(),
  };
}

/**
 * Builds the complete deterministic Room × Cardinal Zone Vastu Compliance Matrix
 * for either 9-Zone (8 cardinal + Center) or 16-Zone (MahaVastu + Center) granularity.
 */
export function buildRoomComplianceMatrix(
  project: VastuProject,
  analysis: ProjectAnalysisReport,
  granularity: MatrixGranularity = '9_zone'
): RoomComplianceMatrixReport {
  const school = VASTU_SCHOOLS[project.vastuSchool] || VASTU_SCHOOLS.traditional_vastu_shastra;
  const columns = buildColumns(granularity);
  const analysisByRoomId = new Map<string, RoomAnalysisResult>();
  for (const ra of analysis.roomAnalyses) {
    analysisByRoomId.set(ra.roomId, ra);
  }

  const rows: ComplianceMatrixRow[] = [];

  for (const floor of project.floors) {
    for (const room of floor.rooms) {
      const ra = analysisByRoomId.get(room.id);
      const rule = ROOM_RULES[room.roomType] || ROOM_RULES.living_room;
      const currentZone8: Direction8 = ra?.direction8 || 'CENTER';
      const currentZone16: Direction16 = ra?.direction16 || 'CENTER';
      const currentZoneCode: MatrixZoneCode =
        granularity === '9_zone' ? currentZone8 : currentZone16;
      const currentScore = ra?.score ?? 75;
      const currentStatus: SeverityLevel = ra?.status ?? 'optimal';

      const cells: Record<string, MatrixCellScore> = {};
      let bestZoneCode: MatrixZoneCode = currentZoneCode;
      let bestScore = -1;

      for (const col of columns) {
        const isCurrent = col.code === currentZoneCode;
        const evaluated = scoreRoomInZone(room, col, granularity, school.brahmasthanStrictness);
        const cellScore = isCurrent ? currentScore : evaluated.score;
        const cellTier = scoreToTier(cellScore);

        if (cellScore > bestScore) {
          bestScore = cellScore;
          bestZoneCode = col.code;
        }

        const rationale = isCurrent
          ? `Current placement (${cellScore}/100): ${evaluated.rationale} Includes live orientation, daylight, opening & furniture modifiers.`
          : evaluated.rationale;

        cells[col.code] = {
          zoneCode: col.code,
          score: cellScore,
          tier: cellTier,
          isCurrent,
          isBest: false,
          deltaFromCurrent: cellScore - currentScore,
          element: col.element,
          dikpala: col.dikpala,
          rationale,
        };
      }

      // Mark best-scoring zone cell(s) (prefer primary canonical ideal zone on ties)
      for (const col of columns) {
        const cell = cells[col.code];
        if (cell.score === bestScore) {
          cell.isBest = true;
          if (rule.idealZones.includes(col.parent8)) {
            bestZoneCode = col.code;
          }
        }
      }

      const potentialGain = Math.max(0, bestScore - currentScore);

      rows.push({
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        roomTypeLabel: rule.label,
        floorId: floor.id,
        floorLabel: floor.label,
        areaSqFt: Number((room.width * room.height).toFixed(0)),
        currentZone8,
        currentZone16,
        currentZoneCode,
        currentScore,
        currentStatus,
        bestZoneCode,
        bestScore,
        potentialGain,
        idealZones: rule.idealZones,
        avoidZones: rule.avoidZones,
        sourceRef: rule.sourceRef,
        cells,
      });
    }
  }

  // Compute per-zone column summaries
  const columnSummaries: Record<string, MatrixZoneColumnSummary> = {};
  let zonesNeedingAction = 0;

  for (const col of columns) {
    const occupiedRows = rows.filter((r) => r.currentZoneCode === col.code);
    const avgOccupied =
      occupiedRows.length > 0
        ? Math.round(
            occupiedRows.reduce((acc, r) => acc + r.currentScore, 0) / occupiedRows.length
          )
        : null;
    const avgPotential =
      rows.length > 0
        ? Math.round(
            rows.reduce((acc, r) => acc + (r.cells[col.code]?.score ?? 0), 0) / rows.length
          )
        : 0;

    let status: MatrixZoneColumnSummary['status'] = 'unoccupied';
    if (avgOccupied !== null) {
      if (avgOccupied >= 80) status = 'optimal';
      else if (avgOccupied >= 62) status = 'moderate';
      else status = 'critical';

      if (avgOccupied < 75) zonesNeedingAction++;
    }

    columnSummaries[col.code] = {
      zoneCode: col.code,
      occupiedRoomCount: occupiedRows.length,
      occupiedRoomNames: occupiedRows.map((r) => r.roomName),
      averageOccupiedScore: avgOccupied,
      averagePotentialScore: avgPotential,
      status,
    };
  }

  const totalRooms = rows.length;
  const overallMatrixIndex =
    totalRooms > 0
      ? Math.round(rows.reduce((sum, r) => sum + r.currentScore, 0) / totalRooms)
      : analysis.overallScore;
  const optimalRooms = rows.filter((r) => r.currentScore >= 80).length;
  const criticalRooms = rows.filter((r) => r.currentStatus === 'critical' || r.currentScore < 58).length;
  const needsActionRooms = rows.filter((r) => r.currentScore < 80).length;
  const averageGapToIdeal =
    totalRooms > 0
      ? Number((rows.reduce((sum, r) => sum + r.potentialGain, 0) / totalRooms).toFixed(1))
      : 0;
  const maxRelocationUplift =
    totalRooms > 0 ? Math.max(...rows.map((r) => r.potentialGain)) : 0;

  return {
    granularity,
    schoolName: school.name,
    northAngleDeg: project.northAngleDeg,
    columns,
    rows,
    columnSummaries,
    kpis: {
      overallMatrixIndex,
      totalRooms,
      optimalRooms,
      needsActionRooms,
      criticalRooms,
      zonesNeedingAction,
      averageGapToIdeal,
      maxRelocationUplift,
    },
  };
}

/**
 * Exports the Room × Cardinal Zone compliance matrix as a clean RFC-4180 CSV file.
 */
export function exportComplianceMatrixToCsv(matrix: RoomComplianceMatrixReport): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const headers = [
    'Room Name',
    'Room Type',
    'Floor',
    'Area (sq ft)',
    'Current Zone',
    'Current Score',
    'Best Zone',
    'Best Score',
    'Potential Gain (+)',
    ...matrix.columns.map((c) => `${c.shortLabel} (${c.element})`),
  ];

  const lines: string[] = [headers.map(esc).join(',')];

  for (const row of matrix.rows) {
    lines.push(
      [
        row.roomName,
        row.roomTypeLabel,
        row.floorLabel,
        row.areaSqFt,
        row.currentZoneCode,
        row.currentScore,
        row.bestZoneCode,
        row.bestScore,
        row.potentialGain,
        ...matrix.columns.map((c) => {
          const cell = row.cells[c.code];
          if (!cell) return '';
          return cell.isCurrent ? `${cell.score} [CURRENT]` : String(cell.score);
        }),
      ]
        .map(esc)
        .join(',')
    );
  }

  // Append zone average summary row
  lines.push(
    [
      'ZONE OCCUPIED AVG',
      '',
      '',
      '',
      '',
      matrix.kpis.overallMatrixIndex,
      '',
      '',
      matrix.kpis.averageGapToIdeal,
      ...matrix.columns.map((c) => {
        const s = matrix.columnSummaries[c.code];
        return s?.averageOccupiedScore !== null && s?.averageOccupiedScore !== undefined
          ? `${s.averageOccupiedScore} (${s.occupiedRoomCount} rm)`
          : '—';
      }),
    ]
      .map(esc)
      .join(',')
  );

  return lines.join('\n');
}
