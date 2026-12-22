import {
  BoqCityPresetId,
  BoqEstimatorConfig,
  BoqLineItem,
  BoqMilestoneConfig,
  BoqReport,
  BoqScopeMode,
  BoqTaskState,
  BoqTradeCategory,
  BuildingData,
  DevtaCell,
  Direction16,
  Direction8,
  FloorPlan,
  MarmaPointAudit,
  MepAuditFinding,
  MepAuditReport,
  MepElement,
  OccupantMatchResult,
  OccupantProfile,
  PadavinyasaReport,
  ProjectAnalysisReport,
  ProjectRevision,
  ReplanVariant,
  RevisionDiffReport,
  RoomEntity,
  VastuConcern,
  VastuProject,
} from '../types/vastu';
import {
  computeFloorAreaSchedule,
  computeFloorVentilationAudit,
} from './architecturalIntelligenceEngine';
import {
  azimuthToDirection16,
  azimuthToDirection8,
  computeTrueAzimuth,
  getFloorBounds,
} from './geometryEngine';
import {
  generateThreeFurnitureVariants,
  runCompleteVastuAnalysis,
} from './vastuAnalysisEngine';

// ============================================================================
// 1. 45-DEVTA PARAMASAYIKA PADAVINYASA (9x9) & MARMA POINT ENGINE
// ============================================================================

interface DevtaSpec {
  code: string;
  name: string;
  ring: DevtaCell['ring'];
  element: DevtaCell['element'];
  attribute: string;
}

const OUTER_NORTH: DevtaSpec[] = [
  { code: 'N1', name: 'Roga', ring: 'outer', element: 'Air', attribute: 'Drainage & release edge' },
  { code: 'N2', name: 'Naga', ring: 'outer', element: 'Air', attribute: 'Threshold sensitivity' },
  { code: 'N3', name: 'Mukhya', ring: 'outer', element: 'Water', attribute: 'Primary purpose & order' },
  { code: 'N4', name: 'Bhallata', ring: 'outer', element: 'Water', attribute: 'Abundance & prosperity' },
  { code: 'N5', name: 'Soma', ring: 'outer', element: 'Water', attribute: 'Clarity, flow & nourishment' },
  { code: 'N6', name: 'Bhujaga', ring: 'outer', element: 'Water', attribute: 'Immunity & stillness' },
  { code: 'N7', name: 'Aditi', ring: 'outer', element: 'Water', attribute: 'Sanctuary & receptivity' },
  { code: 'N8', name: 'Diti', ring: 'outer', element: 'Water', attribute: 'Vision & foresight' },
];

const OUTER_EAST: DevtaSpec[] = [
  { code: 'E1', name: 'Shikhi', ring: 'outer', element: 'Water', attribute: 'Dawn clarity & spirit' },
  { code: 'E2', name: 'Parjanya', ring: 'outer', element: 'Water', attribute: 'Renewal & morning light' },
  { code: 'E3', name: 'Jayanta', ring: 'outer', element: 'Air', attribute: 'Victory & fresh vitality' },
  { code: 'E4', name: 'Mahendra', ring: 'outer', element: 'Air', attribute: 'Leadership & connectivity' },
  { code: 'E5', name: 'Surya', ring: 'outer', element: 'Fire', attribute: 'Solar radiance & prominence' },
  { code: 'E6', name: 'Satya', ring: 'outer', element: 'Fire', attribute: 'Integrity & transparency' },
  { code: 'E7', name: 'Bhrisha', ring: 'outer', element: 'Fire', attribute: 'Kinetic drive & churn' },
  { code: 'E8', name: 'Antariksha', ring: 'outer', element: 'Fire', attribute: 'Transition & heat boundary' },
];

const OUTER_SOUTH: DevtaSpec[] = [
  { code: 'S1', name: 'Anila', ring: 'outer', element: 'Fire', attribute: 'Thermal spark & Agni edge' },
  { code: 'S2', name: 'Pusha', ring: 'outer', element: 'Fire', attribute: 'Nourishment & execution' },
  { code: 'S3', name: 'Vitatha', ring: 'outer', element: 'Fire', attribute: 'Grounding & discipline' },
  { code: 'S4', name: 'Grihakshata', ring: 'outer', element: 'Earth', attribute: 'Fame & domestic balance' },
  { code: 'S5', name: 'Yama', ring: 'outer', element: 'Earth', attribute: 'Order, rest & endurance' },
  { code: 'S6', name: 'Gandharva', ring: 'outer', element: 'Earth', attribute: 'Artistry & expression' },
  { code: 'S7', name: 'Bhringaraj', ring: 'outer', element: 'Earth', attribute: 'Discernment & disposal' },
  { code: 'S8', name: 'Mriga', ring: 'outer', element: 'Earth', attribute: 'Skill & quiet focus' },
];

const OUTER_WEST: DevtaSpec[] = [
  { code: 'W1', name: 'Pitra', ring: 'outer', element: 'Earth', attribute: 'Ancestry & deep stability' },
  { code: 'W2', name: 'Dauvarika', ring: 'outer', element: 'Earth', attribute: 'Guardianship & mastery' },
  { code: 'W3', name: 'Sugriva', ring: 'outer', element: 'Earth', attribute: 'Knowledge & learning' },
  { code: 'W4', name: 'Pushpadanta', ring: 'outer', element: 'Earth', attribute: 'Growth & fruition' },
  { code: 'W5', name: 'Varuna', ring: 'outer', element: 'Air', attribute: 'Observation & harmony' },
  { code: 'W6', name: 'Asura', ring: 'outer', element: 'Air', attribute: 'Depth & intensity' },
  { code: 'W7', name: 'Shosha', ring: 'outer', element: 'Air', attribute: 'Dryness & boundary' },
  { code: 'W8', name: 'Papayakshma', ring: 'outer', element: 'Air', attribute: 'Release & movement' },
];

function getParamasayikaDevtaSpec(row: number, col: number): DevtaSpec {
  // Brahma 3x3 core (rows 3..5, cols 3..5)
  if (row >= 3 && row <= 5 && col >= 3 && col <= 5) {
    return {
      code: 'BRH',
      name: 'Brahma',
      ring: 'brahma',
      element: 'Space',
      attribute: 'Sacred open core, circulation & sky-light equilibrium',
    };
  }

  // Outer perimeter (row 0, col 8, row 8, col 0)
  if (row === 0 && col <= 7) return OUTER_NORTH[col];
  if (col === 8 && row <= 7) return OUTER_EAST[row];
  if (row === 8 && col >= 1) return OUTER_SOUTH[8 - col];
  if (col === 0 && row >= 1) return OUTER_WEST[8 - row];

  // Inner ring (4 directional Devtas hugging Brahma 3x3)
  if (row === 2 && col >= 3 && col <= 5) {
    return { code: 'BHD', name: 'Bhudhar', ring: 'inner', element: 'Water', attribute: 'Manifestation & support (North inner)' };
  }
  if (col === 6 && row >= 3 && row <= 5) {
    return { code: 'ARY', name: 'Aryama', ring: 'inner', element: 'Air', attribute: 'Social harmony & noble connections (East inner)' };
  }
  if (row === 6 && col >= 3 && col <= 5) {
    return { code: 'VIV', name: 'Vivaswan', ring: 'inner', element: 'Fire', attribute: 'Transformation & initiative (South inner)' };
  }
  if (col === 2 && row >= 3 && row <= 5) {
    return { code: 'MTR', name: 'Mitra', ring: 'inner', element: 'Earth', attribute: 'Trust, collaboration & grounding (West inner)' };
  }

  // Middle ring (8 diagonal & sub-cardinal Devtas)
  if (row <= 2 && col >= 6) {
    return row === 1 && col === 7
      ? { code: 'APA', name: 'Apa', ring: 'middle', element: 'Water', attribute: 'Healing & pure fluid flow (NE)' }
      : { code: 'APV', name: 'Apavatsa', ring: 'middle', element: 'Water', attribute: 'Nourishment & resilience (NE inner)' };
  }
  if (row >= 6 && col >= 6) {
    return row === 7 && col === 7
      ? { code: 'SAV', name: 'Savita', ring: 'middle', element: 'Fire', attribute: 'Catalytic action & warmth (SE)' }
      : { code: 'SVT', name: 'Savitra', ring: 'middle', element: 'Fire', attribute: 'Resource energy & hearth vitality (SE inner)' };
  }
  if (row >= 6 && col <= 2) {
    return row === 7 && col === 1
      ? { code: 'IND', name: 'Indra / Jaya', ring: 'middle', element: 'Earth', attribute: 'Steadfast skill & command (SW)' }
      : { code: 'JYA', name: 'Jaya', ring: 'middle', element: 'Earth', attribute: 'Precision & stability (SW inner)' };
  }
  // NW middle
  return row === 1 && col === 1
    ? { code: 'RUD', name: 'Rudra', ring: 'middle', element: 'Air', attribute: 'Dynamic motion & release (NW)' }
    : { code: 'RAJ', name: 'Rajyakshma', ring: 'middle', element: 'Air', attribute: 'Support & momentum (NW inner)' };
}

function evaluateDevtaCompatibility(
  spec: DevtaSpec,
  room?: RoomEntity
): { status: DevtaCell['status']; guidance: string } {
  if (!room) {
    if (spec.ring === 'brahma') {
      return {
        status: 'harmonious',
        guidance: 'Open Brahmasthan cell preserves central daylight, airflow, and spatial calm.',
      };
    }
    return {
      status: 'neutral',
      guidance: `Unenclosed / setback zone aligned to ${spec.name} (${spec.element}).`,
    };
  }

  const t = room.roomType.toLowerCase();
  const isWetHeavy = /(toilet|bath|wc|septic|stair|storage|utility|machinery)/.test(t);
  const isFire = /(kitchen|pantry|electrical|boiler|server)/.test(t);
  const isSanctuary = /(pooja|meditation|temple|prayer|courtyard|living|foyer|entrance|lobby)/.test(t);
  const isMaster = /(master_bedroom|director_cabin|suite)/.test(t);

  if (spec.ring === 'brahma') {
    if (isWetHeavy || isFire) {
      return {
        status: 'strained',
        guidance: `${room.name} loads the central Brahma field. Keep the center light, open, or buffered with neutral limestone finishes.`,
      };
    }
    if (isSanctuary || /dining|hall/.test(t)) {
      return {
        status: 'harmonious',
        guidance: `${room.name} allows light circulation across Brahma without heavy partitions.`,
      };
    }
    return {
      status: 'neutral',
      guidance: `${room.name} overlaps Brahma; avoid placing heavy wardrobes or pillars at the exact center.`,
    };
  }

  if (spec.element === 'Water' && (isFire || /(toilet|bath|wc)/.test(t))) {
    return {
      status: 'strained',
      guidance: `${room.name} introduces ${isFire ? 'Fire' : 'waste water'} into ${spec.name}'s Water sector; balance with pale off-white/aqua finishes and dry separation.`,
    };
  }
  if (spec.element === 'Fire' && isFire) {
    return {
      status: 'harmonious',
      guidance: `${room.name} resonates cleanly with ${spec.name}'s Agni/Fire energy field.`,
    };
  }
  if (spec.element === 'Earth' && (isMaster || /storage|stair/.test(t))) {
    return {
      status: 'harmonious',
      guidance: `${room.name} anchors cleanly within ${spec.name}'s Earth stability field.`,
    };
  }
  if (spec.element === 'Water' && isSanctuary) {
    return {
      status: 'harmonious',
      guidance: `${room.name} harmonizes with ${spec.name} (${spec.attribute}).`,
    };
  }
  return {
    status: 'neutral',
    guidance: `${room.name} occupies ${spec.name} (${spec.attribute}).`,
  };
}

export function computePadavinyasaAndMarma(
  floor: FloorPlan,
  northAngleDeg: number
): PadavinyasaReport {
  const bounds = getFloorBounds(floor);
  const cellW = bounds.width / 9;
  const cellH = bounds.height / 9;
  const rooms = floor.rooms || [];
  const mep = floor.mepElements || [];

  // Map plan coordinates to rotated True North grid indices
  const northRad = (northAngleDeg * Math.PI) / 180;
  const cosN = Math.cos(northRad);
  const sinN = Math.sin(northRad);

  const cells: DevtaCell[] = [];
  let brahmaHarmonious = 0;
  let harmoniousCellCount = 0;
  let strainedCellCount = 0;

  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const cx = bounds.minX + (col + 0.5) * cellW;
      const cy = bounds.minY + (row + 0.5) * cellH;

      // Rotate cell offset into True North frame to identify classical Devta row/col
      const dx = (col - 4) / 4;
      const dy = (row - 4) / 4;
      const rx = dx * cosN - dy * sinN;
      const ry = dx * sinN + dy * cosN;
      const trueCol = Math.max(0, Math.min(8, Math.round(rx * 4 + 4)));
      const trueRow = Math.max(0, Math.min(8, Math.round(ry * 4 + 4)));
      const spec = getParamasayikaDevtaSpec(trueRow, trueCol);

      // Find room covering this cell center (or largest overlap)
      let hitRoom: RoomEntity | undefined;
      for (const r of rooms) {
        if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
          hitRoom = r;
          break;
        }
      }

      const evalRes = evaluateDevtaCompatibility(spec, hitRoom);
      if (evalRes.status === 'harmonious') harmoniousCellCount++;
      if (evalRes.status === 'strained') strainedCellCount++;
      if (spec.ring === 'brahma' && evalRes.status !== 'strained') brahmaHarmonious++;

      cells.push({
        row,
        col,
        code: spec.code,
        sanskritName: spec.name,
        ring: spec.ring,
        element: spec.element,
        attribute: spec.attribute,
        dominantRoomId: hitRoom?.id,
        dominantRoomName: hitRoom?.name,
        dominantRoomType: hitRoom?.roomType,
        status: evalRes.status,
        guidance: evalRes.guidance,
      });
    }
  }

  // 9 Classical Marma & Vansha Intersection Points (normalized 0..1)
  const marmaDefs: Array<{
    id: string;
    label: string;
    kind: MarmaPointAudit['kind'];
    xNorm: number;
    yNorm: number;
  }> = [
    { id: 'marma_nabhi', label: 'Brahma-Nabhi (Core Axis)', kind: 'brahma_nabhi', xNorm: 0.5, yNorm: 0.5 },
    { id: 'marma_ne', label: 'Ishanya Mahamarma', kind: 'mahamarma', xNorm: 6 / 9, yNorm: 3 / 9 },
    { id: 'marma_se', label: 'Agneya Mahamarma', kind: 'mahamarma', xNorm: 6 / 9, yNorm: 6 / 9 },
    { id: 'marma_sw', label: 'Nairutya Mahamarma', kind: 'mahamarma', xNorm: 3 / 9, yNorm: 6 / 9 },
    { id: 'marma_nw', label: 'Vayavya Mahamarma', kind: 'mahamarma', xNorm: 3 / 9, yNorm: 3 / 9 },
    { id: 'marma_n', label: 'Uttara Vansha Node', kind: 'marma', xNorm: 0.5, yNorm: 2 / 9 },
    { id: 'marma_e', label: 'Purva Vansha Node', kind: 'marma', xNorm: 7 / 9, yNorm: 0.5 },
    { id: 'marma_s', label: 'Dakshina Vansha Node', kind: 'marma', xNorm: 0.5, yNorm: 7 / 9 },
    { id: 'marma_w', label: 'Paschima Vansha Node', kind: 'marma', xNorm: 2 / 9, yNorm: 0.5 },
  ];

  const marmaPoints: MarmaPointAudit[] = marmaDefs.map((def) => {
    const xFt = Number((bounds.minX + def.xNorm * bounds.width).toFixed(1));
    const yFt = Number((bounds.minY + def.yNorm * bounds.height).toFixed(1));
    let obstructingEntity: string | undefined;

    // 1. Check MEP columns / beams / risers piercing within 1.5 ft
    for (const el of mep) {
      if (
        el.kind === 'structural_column' ||
        el.kind === 'overhead_beam' ||
        el.kind === 'plumbing_riser'
      ) {
        const pad = 1.2;
        if (
          xFt >= el.x - pad &&
          xFt <= el.x + el.width + pad &&
          yFt >= el.y - pad &&
          yFt <= el.y + el.height + pad
        ) {
          obstructingEntity = `${el.label} (${el.kind.replace(/_/g, ' ')})`;
          break;
        }
      }
    }

    // 2. Check toilets, staircases, or heavy room-edge partition corners piercing Marma
    if (!obstructingEntity) {
      for (const r of rooms) {
        const inside = xFt >= r.x && xFt <= r.x + r.width && yFt >= r.y && yFt <= r.y + r.height;
        if (!inside) continue;
        if (/(toilet|bath|wc|stair)/.test(r.roomType)) {
          obstructingEntity = `${r.name} (${r.roomType.replace(/_/g, ' ')})`;
          break;
        }
        // Check if a room wall edge passes within 0.65 ft of the Marma node
        const nearWall =
          Math.abs(xFt - r.x) < 0.65 ||
          Math.abs(xFt - (r.x + r.width)) < 0.65 ||
          Math.abs(yFt - r.y) < 0.65 ||
          Math.abs(yFt - (r.y + r.height)) < 0.65;
        if (nearWall && def.kind !== 'marma') {
          obstructingEntity = `Partition Wall (${r.name})`;
          break;
        }
      }
    }

    return {
      id: def.id,
      label: def.label,
      kind: def.kind,
      xFt,
      yFt,
      xNorm: def.xNorm,
      yNorm: def.yNorm,
      status: obstructingEntity ? 'obstructed' : 'clear',
      obstructingEntity,
      guidance: obstructingEntity
        ? `Sensitive ${def.label} is pierced by ${obstructingEntity}. Shift column/partition by 1.5–2 ft during design or soften visually with recessed brass floor inlay and warm uplift lighting.`
        : `${def.label} is unobstructed — energy lines flow cleanly across the node.`,
    };
  });

  const brahmaPurityScore = Math.round((brahmaHarmonious / 9) * 100);
  const clearMarmaCount = marmaPoints.filter((m) => m.status === 'clear').length;
  const obstructedMarmaCount = marmaPoints.length - clearMarmaCount;

  return {
    cells,
    marmaPoints,
    brahmaPurityScore,
    harmoniousCellCount,
    strainedCellCount,
    clearMarmaCount,
    obstructedMarmaCount,
  };
}

// ============================================================================
// 2. MEP PLUMBING, ELECTRICAL & STRUCTURAL BEAM VASTU AUDIT ENGINE
// ============================================================================

export function createDefaultMepStarterForFloor(floor: FloorPlan): MepElement[] {
  const bounds = getFloorBounds(floor);
  const w = Math.max(24, bounds.width);
  const h = Math.max(20, bounds.height);
  const x0 = bounds.minX;
  const y0 = bounds.minY;

  return [
    {
      id: `mep_col_sw_${Date.now()}`,
      kind: 'structural_column',
      label: 'SW Load Column C1',
      x: Number((x0 + 1.5).toFixed(1)),
      y: Number((y0 + h - 3.5).toFixed(1)),
      width: 2,
      height: 2,
      notes: 'Primary structural grid column in Southwest grounding corner.',
    },
    {
      id: `mep_beam_main_${Date.now() + 1}`,
      kind: 'overhead_beam',
      label: 'Primary Span Beam B1',
      x: Number((x0 + w * 0.12).toFixed(1)),
      y: Number((y0 + h * 0.48).toFixed(1)),
      width: Number((w * 0.76).toFixed(1)),
      height: 1.4,
      orientation: 'horizontal',
      notes: 'Verify clearance above beds and study seating.',
    },
    {
      id: `mep_elec_se_${Date.now() + 2}`,
      kind: 'electrical_panel',
      label: 'Main DB & Inverter',
      x: Number((x0 + w - 4.5).toFixed(1)),
      y: Number((y0 + h - 4.5).toFixed(1)),
      width: 3,
      height: 2,
      notes: 'Electrical distribution board positioned near Agni SE.',
    },
    {
      id: `mep_plumb_nw_${Date.now() + 3}`,
      kind: 'plumbing_riser',
      label: 'Wet Riser & Soil Stack',
      x: Number((x0 + 2).toFixed(1)),
      y: Number((y0 + 3).toFixed(1)),
      width: 2.5,
      height: 2.5,
      notes: 'Drainage stack serving bathrooms & utility.',
    },
    {
      id: `mep_sump_ne_${Date.now() + 4}`,
      kind: 'water_sump',
      label: 'Underground Sump',
      x: Number((x0 + w - 5).toFixed(1)),
      y: Number((y0 + 1.5).toFixed(1)),
      width: 3.5,
      height: 3.5,
      notes: 'Fresh water storage in Ishanya NE.',
    },
  ];
}

export function computeMepStructuralAudit(
  floor: FloorPlan,
  buildingData: BuildingData,
  northAngleDeg: number
): MepAuditReport {
  const bounds = getFloorBounds(floor);
  const center = { x: bounds.centerX, y: bounds.centerY };
  const elements = floor.mepElements || [];
  const rooms = floor.rooms || [];
  const findings: MepAuditFinding[] = [];

  for (const el of elements) {
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const az = computeTrueAzimuth({ x: cx, y: cy }, center, northAngleDeg);
    const zone16: Direction16 = azimuthToDirection16(az);
    const zone8: Direction8 = azimuthToDirection8(az);

    const inBrahmasthan =
      Math.abs(cx - center.x) < bounds.width / 6 && Math.abs(cy - center.y) < bounds.height / 6;

    if (el.kind === 'structural_column') {
      if (inBrahmasthan) {
        findings.push({
          id: `f_${el.id}`,
          elementId: el.id,
          category: 'structural',
          severity: 'critical',
          title: `${el.label} pierces the Brahmasthan Core`,
          zone: zone16,
          detail: 'A central load-bearing column inside the Brahmasthan interrupts open central circulation and spatial calm.',
          remedy: 'Shift column to the outer 1/3 structural grid if unbuilt, or wrap in pale chamfered travertine with indirect cove uplighting.',
        });
      } else {
        findings.push({
          id: `f_${el.id}`,
          elementId: el.id,
          category: 'structural',
          severity: 'optimal',
          title: `${el.label} clear of Brahmasthan`,
          zone: zone16,
          detail: `Column sits cleanly in the ${zone16} structural bay outside the central courtyard.`,
          remedy: 'Maintain flush wall alignment with no sharp protruding corners facing beds.',
        });
      }
    } else if (el.kind === 'overhead_beam') {
      // Check if overhead beam crosses any bed, stove, or executive desk
      let hitFurniture: string | null = null;
      for (const r of rooms) {
        for (const f of r.furniture || []) {
          const fx1 = r.x + f.x;
          const fy1 = r.y + f.y;
          const fx2 = fx1 + f.width;
          const fy2 = fy1 + f.depth;
          const overlaps =
            el.x < fx2 && el.x + el.width > fx1 && el.y < fy2 && el.y + el.height > fy1;
          if (overlaps && /(bed|desk|stove|pooja|sofa|dining)/i.test(`${f.name} ${f.catalogId}`)) {
            hitFurniture = `${f.name} in ${r.name}`;
            break;
          }
        }
        if (hitFurniture) break;
      }

      if (hitFurniture) {
        findings.push({
          id: `f_${el.id}`,
          elementId: el.id,
          category: 'structural',
          severity: 'critical',
          title: `Overhead Beam crosses directly above ${hitFurniture}`,
          zone: zone16,
          detail: 'Exposed overhead structural beams directly over sleeping heads, work desks, or cooktops create oppressive visual weight.',
          remedy: 'Conceal with a continuous flush gypsum false ceiling or shift the bed/desk by 2–3 ft clear of the beam line.',
        });
      } else if (inBrahmasthan) {
        findings.push({
          id: `f_${el.id}`,
          elementId: el.id,
          category: 'structural',
          severity: 'moderate',
          title: `${el.label} spans across Central Brahmasthan`,
          zone: zone16,
          detail: 'A deep drop-beam bisecting the central ceiling creates visual compression.',
          remedy: 'Use an upturned slab beam or cove-lit recessed gypsum coffering to restore ceiling lightness.',
        });
      } else {
        findings.push({
          id: `f_${el.id}`,
          elementId: el.id,
          category: 'structural',
          severity: 'optimal',
          title: `${el.label} Clear of Primary Seating & Beds`,
          zone: zone16,
          detail: `Structural span in ${zone16} avoids direct load over primary furniture blocks.`,
          remedy: 'No false-ceiling correction required.',
        });
      }
    } else if (el.kind === 'electrical_panel' || el.kind === 'inverter_solar') {
      const ideal = ['SE', 'S', 'E', 'NW'].includes(zone8);
      findings.push({
        id: `f_${el.id}`,
        elementId: el.id,
        category: 'electrical',
        severity: zone8 === 'NE' ? 'critical' : ideal ? 'optimal' : 'moderate',
        title: `${el.label} located in ${zone16}`,
        zone: zone16,
        detail:
          zone8 === 'NE'
            ? 'High-heat electrical switchgear / inverter in the Northeast Water zone conflicts with Ishanya tranquility.'
            : ideal
            ? 'Electrical load aligns cleanly with the Agni (SE/S) or Vayu (NW) energy axis.'
            : `Electrical equipment sits in ${zone16}; Agni SE/SSE is preferred for thermal & power hubs.`,
        remedy:
          zone8 === 'NE'
            ? 'Relocate main distribution board to Southeast or Northwest service wall during conduit routing.'
            : 'Keep neat concealed fire-rated timber enclosure and dedicated earthing.',
      });
    } else if (el.kind === 'water_sump') {
      const ideal = ['NE', 'N', 'E'].includes(zone8);
      findings.push({
        id: `f_${el.id}`,
        elementId: el.id,
        category: 'plumbing',
        severity: ['SW', 'SE', 'S'].includes(zone8) ? 'critical' : ideal ? 'optimal' : 'moderate',
        title: `${el.label} in ${zone16}`,
        zone: zone16,
        detail: ideal
          ? 'Underground water storage in North/Northeast reinforces natural hydrology and Vastu Jal alignment.'
          : `Sub-surface water void in ${zone16} weakens Earth/Fire grounding.`,
        remedy: ideal
          ? 'Keep inspection cover flush and well-drained.'
          : 'Plan primary underground sump in NNE/NE; keep SW solid and elevated.',
      });
    } else if (el.kind === 'overhead_tank') {
      const ideal = ['SW', 'W', 'S'].includes(zone8);
      findings.push({
        id: `f_${el.id}`,
        elementId: el.id,
        category: 'plumbing',
        severity: zone8 === 'NE' ? 'critical' : ideal ? 'optimal' : 'moderate',
        title: `${el.label} Roof Load in ${zone16}`,
        zone: zone16,
        detail: ideal
          ? 'Heavy overhead water tank anchors the South-West / West earth zone effectively.'
          : `Heavy elevated water mass in ${zone16} overloads the lighter N/NE quadrant.`,
        remedy: ideal
          ? 'Maintain elevated slab pedestal on SW/W roof grid.'
          : 'Shift overhead tank pedestal to SW or W structural columns to balance static load.',
      });
    } else if (el.kind === 'plumbing_riser' || el.kind === 'drainage_line') {
      const bad = zone8 === 'NE' || zone8 === 'SW';
      findings.push({
        id: `f_${el.id}`,
        elementId: el.id,
        category: 'plumbing',
        severity: bad ? 'critical' : 'optimal',
        title: `${el.label} Wet Stack in ${zone16}`,
        zone: zone16,
        detail: bad
          ? `Soil/drainage stack in ${zone16} interferes with sensitive ${zone8 === 'NE' ? 'Ishanya Water' : 'Nairutya Earth'} stability.`
          : `Plumbing/drainage stack in ${zone16} aligns well with NW/W/N service channels.`,
        remedy: bad
          ? 'Route waste pipes along external North-West or West ducts with acoustic insulation.'
          : 'Ensure continuous gravity fall toward North/East municipal outfall.',
      });
    } else {
      // hvac_outdoor
      const ideal = ['SE', 'NW', 'W', 'S'].includes(zone8);
      findings.push({
        id: `f_${el.id}`,
        elementId: el.id,
        category: 'hvac',
        severity: zone8 === 'NE' ? 'moderate' : ideal ? 'optimal' : 'moderate',
        title: `${el.label} Condenser in ${zone16}`,
        zone: zone16,
        detail:
          zone8 === 'NE'
            ? 'Warm HVAC exhaust in Northeast obstructs cool morning breeze.'
            : `HVAC unit in ${zone16} vents heat safely away from the Northeast intake.`,
        remedy:
          zone8 === 'NE'
            ? 'Mount outdoor condenser on SE, S, or NW utility ledge with vibration isolators.'
            : 'Keep condensate drain piped cleanly into nearest wet trap.',
      });
    }
  }

  // Always synthesize building-level MEP checks even if canvas has 0 placed MEP markers
  if (elements.length === 0) {
    const elecGood = ['SE', 'S', 'NW'].includes(buildingData.electricalPanelZone);
    findings.push({
      id: 'bldg_elec_core',
      category: 'electrical',
      severity: buildingData.electricalPanelZone === 'NE' ? 'critical' : elecGood ? 'optimal' : 'moderate',
      title: `Building Electrical Panel (${buildingData.electricalPanelZone})`,
      zone: buildingData.electricalPanelZone as Direction16,
      detail: elecGood
        ? 'Primary electrical panel matches Agni/Vayu engineering guidelines.'
        : 'Electrical panel is outside the ideal Southeast Agni sector.',
      remedy: 'Place MEP markers directly on the 2D floor plan to verify exact beam, column, and riser coordinates.',
    });
    const plumbGood = ['NW', 'W', 'N', 'E'].includes(buildingData.plumbingShaftZone);
    findings.push({
      id: 'bldg_plumb_core',
      category: 'plumbing',
      severity: ['NE', 'SW'].includes(buildingData.plumbingShaftZone) ? 'critical' : plumbGood ? 'optimal' : 'moderate',
      title: `Primary Plumbing Shaft (${buildingData.plumbingShaftZone})`,
      zone: buildingData.plumbingShaftZone as Direction16,
      detail: plumbGood
        ? 'Central wet shaft supports efficient vertical stacking and outward drainage.'
        : 'Wet shaft in NE or SW should be acoustically isolated and inspected for seepage.',
      remedy: 'Use the MEP Drafting Tool in Drawing Studio to pin exact columns, beams, and risers.',
    });
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const moderateCount = findings.filter((f) => f.severity === 'moderate').length;
  const optimalCount = findings.filter((f) => f.severity === 'optimal').length;
  const score = Math.max(
    38,
    Math.min(100, 92 - criticalCount * 16 - moderateCount * 7 + Math.min(8, optimalCount * 2))
  );

  return {
    score,
    totalElements: elements.length,
    criticalCount,
    moderateCount,
    optimalCount,
    findings,
  };
}

// ============================================================================
// 3. PRO REMEDY COST BOQ ESTIMATOR & AUTOMATED EXECUTION TIMELINE ENGINE
// ============================================================================

const TIER_MULTIPLIER: Record<'standard' | 'premium' | 'luxury', number> = {
  standard: 1.0,
  premium: 1.45,
  luxury: 2.15,
};

export const BOQ_USD_PER_INR = 1 / 84;

export interface BoqCityPresetMeta {
  id: BoqCityPresetId;
  label: string;
  shortLabel: string;
  regionNote: string;
  multiplier: number;
  recommendedCurrency: 'INR' | 'USD';
}

export const BOQ_CITY_PRESETS: Record<BoqCityPresetId, BoqCityPresetMeta> = {
  metro_tier1: {
    id: 'metro_tier1',
    label: 'Mumbai / Delhi NCR (Tier-1 Metro)',
    shortLabel: 'Tier-1 Metro (1.20×)',
    regionNote: 'High-density metro contractor & finish rates',
    multiplier: 1.2,
    recommendedCurrency: 'INR',
  },
  metro_tier2: {
    id: 'metro_tier2',
    label: 'Bengaluru / Pune / Hyderabad (Metro)',
    shortLabel: 'Standard Metro (1.00×)',
    regionNote: 'Baseline urban architectural contracting index',
    multiplier: 1.0,
    recommendedCurrency: 'INR',
  },
  regional_tier2: {
    id: 'regional_tier2',
    label: 'Jaipur / Indore / Tier-2 Cities',
    shortLabel: 'Tier-2 City (0.82×)',
    regionNote: 'Regional labor & local stone/timber sourcing index',
    multiplier: 0.82,
    recommendedCurrency: 'INR',
  },
  international_usd: {
    id: 'international_usd',
    label: 'International / US & UAE Market',
    shortLabel: 'International (1.65×)',
    regionNote: 'Overseas turnkey contracting benchmark (USD)',
    multiplier: 1.65,
    recommendedCurrency: 'USD',
  },
};

export const DEFAULT_BOQ_MILESTONES: BoqMilestoneConfig[] = [
  {
    id: 'ms_mobilization',
    label: 'Mobilization & Material Procurement',
    triggerLabel: 'On Quotation Sign-Off & Kickoff',
    phaseRef: 1,
    percent: 20,
    status: 'pending',
  },
  {
    id: 'ms_civil_mep',
    label: 'Civil & MEP Rough-In Sign-Off',
    triggerLabel: 'Completion of Phase 1 & 2',
    phaseRef: 2,
    percent: 30,
    status: 'pending',
  },
  {
    id: 'ms_finishes',
    label: 'Joinery, Finishes & Surface Treatments',
    triggerLabel: 'Completion of Phase 3',
    phaseRef: 3,
    percent: 35,
    status: 'pending',
  },
  {
    id: 'ms_handover',
    label: 'Final Vastu Audit & Client Handover',
    triggerLabel: 'Completion of Phase 4 & Punch-List',
    phaseRef: 4,
    percent: 15,
    status: 'pending',
  },
];

const TRADE_MATERIAL_RATIO: Record<BoqTradeCategory, number> = {
  'Civil & Masonry': 0.58,
  'Plumbing & Electrical MEP': 0.62,
  'Carpentry & Joinery': 0.65,
  'Mineral Finishes & Paint': 0.52,
  'Soft Furnishings & Decor': 0.78,
};

const DEFAULT_TRADE_CONTRACTOR: Record<BoqTradeCategory, string> = {
  'Civil & Masonry': 'Civil & Masonry Lead',
  'Plumbing & Electrical MEP': 'MEP Services Contractor',
  'Carpentry & Joinery': 'Master Carpenter & Joinery',
  'Mineral Finishes & Paint': 'Architectural Finishes Crew',
  'Soft Furnishings & Decor': 'Interior Styling & Vastu Team',
};

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86400000);
}

/** Checks whether adding edge candidatePred -> taskId would introduce a cycle */
export function wouldIntroduceDependencyCycle(
  taskId: string,
  candidatePredId: string,
  depMap: Map<string, string[]>
): boolean {
  if (taskId === candidatePredId) return true;
  const visited = new Set<string>();
  const stack = [candidatePredId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const preds = depMap.get(cur) || [];
    for (const p of preds) {
      if (!visited.has(p)) stack.push(p);
    }
  }
  return false;
}

export function getDefaultProjectStartDateIso(): string {
  const d = new Date();
  const day = d.getDay();
  const daysUntilMonday = day === 1 ? 0 : day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + daysUntilMonday);
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(baseIso: string, addDays: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseIso)
    ? baseIso
    : getDefaultProjectStartDateIso();
  const [y, m, d] = safeBase.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + Math.max(0, Math.round(addDays)));
  return dt.toISOString().slice(0, 10);
}

export function formatShortCalendarDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function classifyRemedyTrade(concern: VastuConcern, tier: 1 | 2 | 3): {
  trade: BoqTradeCategory;
  unit: string;
  quantity: number;
  baseRateInr: number;
  durationDays: number;
  phase: 1 | 2 | 3 | 4;
  materialRatio: number;
} {
  if (tier === 1) {
    if (concern.scope === 'colour') {
      return {
        trade: 'Mineral Finishes & Paint',
        unit: 'sq.ft',
        quantity: 320,
        baseRateInr: 48,
        durationDays: 3,
        phase: 3,
        materialRatio: 0.52,
      };
    }
    if (concern.scope === 'furniture') {
      return {
        trade: 'Soft Furnishings & Decor',
        unit: 'lot',
        quantity: 1,
        baseRateInr: 14500,
        durationDays: 2,
        phase: 4,
        materialRatio: 0.78,
      };
    }
    return {
      trade: 'Soft Furnishings & Decor',
      unit: 'set',
      quantity: 1,
      baseRateInr: 18500,
      durationDays: 2,
      phase: 4,
      materialRatio: 0.76,
    };
  }

  if (tier === 2) {
    if (concern.scope === 'site' || concern.scope === 'landscape') {
      return {
        trade: 'Plumbing & Electrical MEP',
        unit: 'job',
        quantity: 1,
        baseRateInr: 48000,
        durationDays: 6,
        phase: 2,
        materialRatio: 0.62,
      };
    }
    if (/kitchen|bath|toilet|plumb|water/i.test(`${concern.targetName} ${concern.title}`)) {
      return {
        trade: 'Plumbing & Electrical MEP',
        unit: 'point',
        quantity: 4,
        baseRateInr: 13500,
        durationDays: 7,
        phase: 2,
        materialRatio: 0.62,
      };
    }
    return {
      trade: 'Carpentry & Joinery',
      unit: 'sq.ft',
      quantity: 65,
      baseRateInr: 950,
      durationDays: 6,
      phase: 3,
      materialRatio: 0.65,
    };
  }

  // Tier 3 — Comprehensive architectural / civil intervention
  if (concern.scope === 'site' || concern.scope === 'building') {
    return {
      trade: 'Civil & Masonry',
      unit: 'sq.ft',
      quantity: 140,
      baseRateInr: 1250,
      durationDays: 14,
      phase: 1,
      materialRatio: 0.58,
    };
  }
  return {
    trade: 'Civil & Masonry',
    unit: 'sq.ft',
    quantity: 110,
    baseRateInr: 1150,
    durationDays: 12,
    phase: 1,
    materialRatio: 0.58,
  };
}

function buildDefaultChecklist(concernTitle: string, trade: BoqTradeCategory, steps?: string[]): string[] {
  const cleaned = (steps || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (cleaned.length >= 2) {
    return [...cleaned, `Verify True-North compliance sign-off for ${concernTitle.slice(0, 42)}`];
  }
  if (trade === 'Civil & Masonry') {
    return [
      'Mark structural & True-North layout grid on slab before cutting',
      'Complete masonry/partition rework and curing inspection',
      'Verify clear Brahmasthan & finished alignment tolerance',
    ];
  }
  if (trade === 'Plumbing & Electrical MEP') {
    return [
      'Isolate supply/circuit lines and confirm Agni/Jal routing zone',
      'Execute pipework or panel relocation and pressure/load test',
      'Seal floor sleeve and complete consultant sign-off',
    ];
  }
  if (trade === 'Carpentry & Joinery' || trade === 'Mineral Finishes & Paint') {
    return [
      'Approve material sample, directional hue swatch, and hardware',
      'Install joinery/finish coat with surface protection',
      'Inspect finish quality under natural morning daylight',
    ];
  }
  return [
    'Position element aligned to confirmed True-North directional axis',
    'Verify door swing and ergonomic circulation clearance',
    'Capture post-remedy handover photo for client dossier',
  ];
}

export function computeRemedyBoqReport(
  project: VastuProject,
  analysis: ProjectAnalysisReport,
  overrideTier?: 'standard' | 'premium' | 'luxury',
  overrideCurrency?: 'INR' | 'USD'
): BoqReport {
  const cfg: BoqEstimatorConfig = project.buildingData.boqConfig || {};
  const tier = overrideTier || project.buildingData.boqTier || 'standard';
  const cityPresetId: BoqCityPresetId =
    cfg.cityPreset && BOQ_CITY_PRESETS[cfg.cityPreset] ? cfg.cityPreset : 'metro_tier2';
  const cityMeta = BOQ_CITY_PRESETS[cityPresetId];
  const currency = overrideCurrency || project.buildingData.boqCurrency || 'INR';
  const combinedMult = TIER_MULTIPLIER[tier] * cityMeta.multiplier;
  const gstPercent =
    typeof cfg.gstPercent === 'number' && Number.isFinite(cfg.gstPercent)
      ? Math.max(0, Math.min(28, cfg.gstPercent))
      : 18;
  const contingencyPercent =
    typeof cfg.contingencyPercent === 'number' && Number.isFinite(cfg.contingencyPercent)
      ? Math.max(0, Math.min(25, cfg.contingencyPercent))
      : 10;
  const projectStartDate =
    cfg.projectStartDate && /^\d{4}-\d{2}-\d{2}$/.test(cfg.projectStartDate)
      ? cfg.projectStartDate
      : getDefaultProjectStartDateIso();

  const selectedMap = new Map(
    (project.selectedRemedies || []).map((r) => [r.concernId, r])
  );

  const scopeMode: BoqScopeMode =
    cfg.scopeMode || (selectedMap.size > 0 ? 'selected_only' : 'full_recommended');

  const targetConcerns =
    scopeMode === 'selected_only'
      ? analysis.concerns.filter((c) => selectedMap.has(c.id))
      : analysis.concerns;

  const overrides = cfg.itemOverrides || {};
  const taskStates = cfg.taskStates || {};

  const resolveTaskProgress = (
    tState: BoqTaskState | undefined,
    checklistLen: number,
    checkedSteps: number[]
  ): { progressPct: number; completed: boolean } => {
    if (typeof tState?.progressPct === 'number' && Number.isFinite(tState.progressPct)) {
      const pct = Math.max(0, Math.min(100, Math.round(tState.progressPct)));
      return { progressPct: pct, completed: pct >= 100 };
    }
    if (tState?.completed) return { progressPct: 100, completed: true };
    if (checklistLen > 0 && checkedSteps.length > 0) {
      const pct = Math.round((checkedSteps.length / checklistLen) * 100);
      return { progressPct: pct, completed: pct >= 100 };
    }
    return { progressPct: 0, completed: false };
  };

  const draftRemedyItems = targetConcerns.map((c) => {
    const sel = selectedMap.get(c.id);
    const chosenTier: 1 | 2 | 3 =
      sel?.optionTier || (c.options.find((o) => o.isRecommended)?.tier ?? 2);
    const opt = c.options.find((o) => o.tier === chosenTier) || c.options[1];
    const spec = classifyRemedyTrade(c, chosenTier);
    const defaultQuantity = spec.quantity;
    const defaultUnitRateInr = Math.round(spec.baseRateInr * combinedMult);
    const ov = overrides[c.id];
    const quantity =
      ov?.quantity !== undefined && Number.isFinite(ov.quantity)
        ? Math.max(0.5, Number(ov.quantity))
        : defaultQuantity;
    const unitRateInr =
      ov?.unitRateInr !== undefined && Number.isFinite(ov.unitRateInr)
        ? Math.max(0, Math.round(ov.unitRateInr))
        : defaultUnitRateInr;
    const materialRatio =
      ov?.materialRatio !== undefined && Number.isFinite(ov.materialRatio)
        ? Math.max(0.1, Math.min(0.95, ov.materialRatio))
        : spec.materialRatio;
    const durationDays =
      ov?.durationDays !== undefined && Number.isFinite(ov.durationDays)
        ? Math.max(1, Math.min(90, Math.round(ov.durationDays)))
        : spec.durationDays;

    const totalInr = Math.round(unitRateInr * quantity);
    const materialInr = Math.round(totalInr * materialRatio);
    const laborInr = Math.max(0, totalInr - materialInr);
    const isOverridden = Boolean(
      ov &&
        ((ov.quantity !== undefined && ov.quantity !== defaultQuantity) ||
          (ov.unitRateInr !== undefined && Math.round(ov.unitRateInr) !== defaultUnitRateInr) ||
          (ov.durationDays !== undefined && ov.durationDays !== spec.durationDays) ||
          (ov.materialRatio !== undefined && Math.abs(ov.materialRatio - spec.materialRatio) > 0.01))
    );

    const tierPreviews = ([1, 2, 3] as const).map((t) => {
      const tOpt = c.options.find((o) => o.tier === t) || c.options[0];
      const tSpec = classifyRemedyTrade(c, t);
      const tRate = Math.round(tSpec.baseRateInr * combinedMult);
      return {
        tier: t,
        label: t === 1 ? 'Opt 1 · Non-Invasive' : t === 2 ? 'Opt 2 · Interior' : 'Opt 3 · Structural',
        estTotalInr: Math.round(tRate * tSpec.quantity),
        scoreGain: tOpt.expectedScoreGain,
      };
    });

    const checklistSteps = buildDefaultChecklist(opt.title, spec.trade, opt.steps);
    const tState = taskStates[c.id];
    const checkedSteps = Array.isArray(tState?.checkedSteps)
      ? tState.checkedSteps.filter((idx) => idx >= 0 && idx < checklistSteps.length)
      : tState?.completed
        ? checklistSteps.map((_, idx) => idx)
        : [];
    const { progressPct, completed } = resolveTaskProgress(tState, checklistSteps.length, checkedSteps);
    const roiPtsPer10kInr =
      totalInr > 0 ? Number(((opt.expectedScoreGain / (totalInr / 10000))).toFixed(2)) : 0;

    return {
      id: `boq_${c.id}`,
      concernId: c.id,
      concernTitle: opt.title,
      targetName: c.targetName,
      trade: spec.trade,
      tier: chosenTier,
      unit: spec.unit,
      quantity,
      unitRateInr,
      totalInr,
      durationDays,
      phase: spec.phase,
      scoreGain: opt.expectedScoreGain,
      isCustom: false,
      isSelected: Boolean(sel),
      isOverridden,
      defaultQuantity,
      defaultUnitRateInr,
      materialRatio,
      materialInr,
      laborInr,
      checklistSteps,
      completed,
      progressPct,
      contractor: (tState?.contractor || '').trim() || DEFAULT_TRADE_CONTRACTOR[spec.trade],
      manualStartOffset:
        typeof tState?.startDayOffset === 'number' && Number.isFinite(tState.startDayOffset)
          ? Math.max(0, Math.round(tState.startDayOffset))
          : undefined,
      explicitDependsOnIds: Array.isArray(tState?.dependsOnIds) ? tState.dependsOnIds : undefined,
      checkedSteps,
      notes: ov?.notes,
      roiPtsPer10kInr,
      tierPreviews,
    };
  });

  const draftCustomItems = (cfg.customItems || []).map((ci) => {
    const qty = Math.max(0.5, Number(ci.quantity) || 1);
    const rate = Math.max(0, Math.round(Number(ci.unitRateInr) || 0));
    const totalInr = Math.round(qty * rate);
    const matRatio =
      typeof ci.materialRatio === 'number' && Number.isFinite(ci.materialRatio)
        ? Math.max(0.1, Math.min(0.95, ci.materialRatio))
        : TRADE_MATERIAL_RATIO[ci.trade] ?? 0.6;
    const materialInr = Math.round(totalInr * matRatio);
    const laborInr = Math.max(0, totalInr - materialInr);
    const checklistSteps = buildDefaultChecklist(ci.title, ci.trade);
    const tState = taskStates[ci.id];
    const checkedSteps = Array.isArray(tState?.checkedSteps)
      ? tState.checkedSteps.filter((idx) => idx >= 0 && idx < checklistSteps.length)
      : tState?.completed
        ? checklistSteps.map((_, idx) => idx)
        : [];
    const { progressPct, completed } = resolveTaskProgress(tState, checklistSteps.length, checkedSteps);

    return {
      id: ci.id,
      concernId: ci.id,
      concernTitle: ci.title,
      targetName: ci.targetName || 'General Site Scope',
      trade: ci.trade,
      tier: 2 as 1 | 2 | 3,
      unit: ci.unit || 'lot',
      quantity: qty,
      unitRateInr: rate,
      totalInr,
      durationDays: Math.max(1, Math.min(90, Math.round(ci.durationDays || 3))),
      phase: ci.phase,
      scoreGain: 0,
      isCustom: true,
      isSelected: true,
      isOverridden: false,
      defaultQuantity: qty,
      defaultUnitRateInr: rate,
      materialRatio: matRatio,
      materialInr,
      laborInr,
      checklistSteps,
      completed,
      progressPct,
      contractor: (tState?.contractor || '').trim() || DEFAULT_TRADE_CONTRACTOR[ci.trade],
      manualStartOffset:
        typeof tState?.startDayOffset === 'number' && Number.isFinite(tState.startDayOffset)
          ? Math.max(0, Math.round(tState.startDayOffset))
          : undefined,
      explicitDependsOnIds: Array.isArray(tState?.dependsOnIds) ? tState.dependsOnIds : undefined,
      checkedSteps,
      notes: ci.notes,
      roiPtsPer10kInr: 0,
      tierPreviews: undefined,
    };
  });

  const combinedDraft = [...draftRemedyItems, ...draftCustomItems].sort(
    (a, b) => a.phase - b.phase || b.durationDays - a.durationDays
  );

  const toDisplay = (inr: number) =>
    currency === 'USD' ? Math.round(inr * BOQ_USD_PER_INR) : Math.round(inr);

  // --------------------------------------------------------------------------
  // TOPOLOGICAL FINISH-TO-START DEPENDENCY RESOLVER + AUTO-CASCADE + CPM ENGINE
  // --------------------------------------------------------------------------
  const validTaskIds = new Set(combinedDraft.map((d) => d.concernId));
  const phaseAnchorTask = new Map<1 | 2 | 3 | 4, string>();
  for (const ph of [1, 2, 3, 4] as const) {
    const inPhase = combinedDraft.filter((d) => d.phase === ph);
    if (inPhase.length > 0) {
      // Pick the longest duration task in that phase as its default handoff anchor
      const anchor = [...inPhase].sort((a, b) => b.durationDays - a.durationDays)[0];
      phaseAnchorTask.set(ph, anchor.concernId);
    }
  }

  const depMap = new Map<string, string[]>();
  for (const task of combinedDraft) {
    let rawPreds: string[] = [];
    if (task.explicitDependsOnIds !== undefined) {
      rawPreds = task.explicitDependsOnIds.filter(
        (pid) => pid !== task.concernId && validTaskIds.has(pid)
      );
    } else {
      // Auto-chain to nearest preceding active phase anchor
      for (let prevPh = task.phase - 1; prevPh >= 1; prevPh--) {
        const anchorId = phaseAnchorTask.get(prevPh as 1 | 2 | 3 | 4);
        if (anchorId && anchorId !== task.concernId) {
          rawPreds = [anchorId];
          break;
        }
      }
    }
    const safePreds: string[] = [];
    for (const pid of rawPreds) {
      if (!wouldIntroduceDependencyCycle(task.concernId, pid, depMap)) {
        safePreds.push(pid);
      }
    }
    depMap.set(task.concernId, safePreds);
  }

  // Build adjacency & Kahn's topological order
  const succMap = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const task of combinedDraft) {
    succMap.set(task.concernId, []);
    inDegree.set(task.concernId, 0);
  }
  for (const task of combinedDraft) {
    const preds = depMap.get(task.concernId) || [];
    inDegree.set(task.concernId, preds.length);
    for (const p of preds) {
      succMap.get(p)?.push(task.concernId);
    }
  }

  const queue: string[] = [];
  for (const task of combinedDraft) {
    if ((inDegree.get(task.concernId) || 0) === 0) queue.push(task.concernId);
  }
  const topoOrder: string[] = [];
  const taskById = new Map(combinedDraft.map((d) => [d.concernId, d]));
  while (queue.length > 0) {
    const id = queue.shift()!;
    topoOrder.push(id);
    for (const succ of succMap.get(id) || []) {
      const nextDeg = (inDegree.get(succ) || 1) - 1;
      inDegree.set(succ, nextDeg);
      if (nextDeg === 0) queue.push(succ);
    }
  }
  // Fallback append any remaining tasks (should never occur due to cycle guard)
  for (const task of combinedDraft) {
    if (!topoOrder.includes(task.concernId)) topoOrder.push(task.concernId);
  }

  // Forward pass: Auto-cascade startDayOffset & endDayOffset
  const earlyStart = new Map<string, number>();
  const earlyFinish = new Map<string, number>();
  const phaseIdxCounter: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const id of topoOrder) {
    const task = taskById.get(id)!;
    const preds = depMap.get(id) || [];
    const depMinStart = preds.reduce((mx, p) => Math.max(mx, earlyFinish.get(p) || 0), 0);
    const idxInPhase = phaseIdxCounter[task.phase]++;
    const naturalStagger =
      task.manualStartOffset === undefined && idxInPhase > 0 ? Math.min(idxInPhase, 3) : 0;
    const startOffset =
      task.manualStartOffset !== undefined
        ? Math.max(depMinStart, task.manualStartOffset)
        : depMinStart + naturalStagger;
    const finishOffset = startOffset + task.durationDays;
    earlyStart.set(id, startOffset);
    earlyFinish.set(id, finishOffset);
  }

  const totalDurationDays = combinedDraft.reduce(
    (mx, t) => Math.max(mx, earlyFinish.get(t.concernId) || 0),
    0
  );

  // Backward pass: Compute Late Start, Late Finish, Slack & Critical Path
  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const id = topoOrder[i];
    const task = taskById.get(id)!;
    const succs = succMap.get(id) || [];
    const lf =
      succs.length > 0
        ? succs.reduce((mn, s) => Math.min(mn, lateStart.get(s) ?? totalDurationDays), totalDurationDays)
        : totalDurationDays;
    const ls = lf - task.durationDays;
    lateFinish.set(id, lf);
    lateStart.set(id, ls);
  }

  const todayIso = getTodayIso();
  const todayDayOffset = diffDaysIso(projectStartDate, todayIso);

  const items: BoqLineItem[] = combinedDraft.map((it) => {
    const startDayOffset = earlyStart.get(it.concernId) || 0;
    const endDayOffset = earlyFinish.get(it.concernId) || it.durationDays;
    const startDateIso = addDaysIso(projectStartDate, startDayOffset);
    const endDateIso = addDaysIso(projectStartDate, endDayOffset);
    const slackDays = Math.max(0, (lateStart.get(it.concernId) ?? startDayOffset) - startDayOffset);
    const isCriticalPath = totalDurationDays > 0 && slackDays === 0;
    const isDelayed = it.progressPct < 100 && endDateIso < todayIso;
    const delayDays = isDelayed ? Math.max(1, diffDaysIso(endDateIso, todayIso)) : 0;

    return {
      id: it.id,
      concernId: it.concernId,
      concernTitle: it.concernTitle,
      targetName: it.targetName,
      trade: it.trade,
      tier: it.tier,
      unit: it.unit,
      quantity: it.quantity,
      unitRateInr: it.unitRateInr,
      totalInr: it.totalInr,
      durationDays: it.durationDays,
      phase: it.phase,
      scoreGain: it.scoreGain,
      isCustom: it.isCustom,
      isSelected: it.isSelected,
      isOverridden: it.isOverridden,
      defaultQuantity: it.defaultQuantity,
      defaultUnitRateInr: it.defaultUnitRateInr,
      materialRatio: it.materialRatio,
      materialInr: it.materialInr,
      laborInr: it.laborInr,
      startDayOffset,
      endDayOffset,
      startDateIso,
      endDateIso,
      dependsOnPhase: it.phase > 1 ? ((it.phase - 1) as 1 | 2 | 3) : undefined,
      dependsOnIds: depMap.get(it.concernId) || [],
      contractor: it.contractor,
      progressPct: it.progressPct,
      isCriticalPath,
      slackDays,
      isDelayed,
      delayDays,
      manualStartOffset: it.manualStartOffset,
      checklistSteps: it.checklistSteps,
      completed: it.completed,
      checkedSteps: it.checkedSteps,
      notes: it.notes,
      roiPtsPer10kInr: it.roiPtsPer10kInr,
      tierPreviews: it.tierPreviews,
    };
  });

  const phaseDefs: Array<{
    phase: 1 | 2 | 3 | 4;
    label: string;
    dependsOnPhase?: 1 | 2 | 3;
  }> = [
    { phase: 1, label: 'Civil, Partitions & Site Prep' },
    { phase: 2, label: 'MEP Plumbing & Electrical Routing', dependsOnPhase: 1 },
    { phase: 3, label: 'Joinery, Carpentry & Mineral Finishes', dependsOnPhase: 2 },
    { phase: 4, label: 'Furniture Re-Axis, Energization & Handover', dependsOnPhase: 3 },
  ];

  const phaseScheduleMap = new Map<
    1 | 2 | 3 | 4,
    {
      startDayOffset: number;
      endDayOffset: number;
      durationDays: number;
      startDateIso: string;
      endDateIso: string;
      progressPct: number;
    }
  >();

  const phases = phaseDefs.map((pd) => {
    const pItems = items.filter((i) => i.phase === pd.phase);
    const hasItems = pItems.length > 0;
    const startDayOffset = hasItems
      ? pItems.reduce((mn, i) => Math.min(mn, i.startDayOffset), Infinity)
      : 0;
    const endDayOffset = hasItems
      ? pItems.reduce((mx, i) => Math.max(mx, i.endDayOffset), 0)
      : 0;
    const durationDays = hasItems ? Math.max(1, endDayOffset - startDayOffset) : 0;
    const startWeek = hasItems ? Math.floor(startDayOffset / 7) + 1 : 1;
    const endWeek = hasItems ? Math.max(startWeek, Math.ceil(endDayOffset / 7)) : startWeek;
    const startDateIso = addDaysIso(projectStartDate, startDayOffset);
    const endDateIso = addDaysIso(projectStartDate, Math.max(startDayOffset, endDayOffset));

    const phaseInr = pItems.reduce((s, i) => s + i.totalInr, 0);
    const phaseMatInr = pItems.reduce((s, i) => s + i.materialInr, 0);
    const phaseLabInr = pItems.reduce((s, i) => s + i.laborInr, 0);
    const completedCount = pItems.filter((i) => i.completed).length;
    const delayedCount = pItems.filter((i) => i.isDelayed).length;
    const criticalCount = pItems.filter((i) => i.isCriticalPath).length;
    const progressPct = hasItems
      ? Math.round(pItems.reduce((s, i) => s + i.progressPct, 0) / pItems.length)
      : 0;

    phaseScheduleMap.set(pd.phase, {
      startDayOffset,
      endDayOffset,
      durationDays,
      startDateIso,
      endDateIso,
      progressPct,
    });

    return {
      phase: pd.phase,
      label: pd.label,
      startWeek,
      endWeek,
      startDayOffset,
      endDayOffset,
      durationDays,
      startDateIso,
      endDateIso,
      dependsOnPhase: pd.dependsOnPhase,
      costDisplay: toDisplay(phaseInr),
      materialDisplay: toDisplay(phaseMatInr),
      laborDisplay: toDisplay(phaseLabInr),
      itemCount: pItems.length,
      completedCount,
      progressPct,
      delayedCount,
      criticalCount,
    };
  });

  const materialSubtotalInr = items.reduce((s, it) => s + it.materialInr, 0);
  const laborSubtotalInr = items.reduce((s, it) => s + it.laborInr, 0);
  const directSubtotalInr = materialSubtotalInr + laborSubtotalInr;
  const contingencyInr = Math.round(directSubtotalInr * (contingencyPercent / 100));
  const taxableBaseInr = directSubtotalInr + contingencyInr;
  const gstInr = Math.round(taxableBaseInr * (gstPercent / 100));
  const grandTotalInr = taxableBaseInr + gstInr;

  const totalDurationWeeks = Math.max(1, Math.ceil(totalDurationDays / 7));
  const projectEndDate = addDaysIso(projectStartDate, totalDurationDays);

  const projectedScoreGain = Math.min(
    100 - analysis.overallScore,
    items.reduce((s, i) => s + i.scoreGain, 0)
  );

  const completedTaskCount = items.filter((i) => i.completed).length;
  const inProgressTaskCount = items.filter((i) => !i.completed && i.progressPct > 0).length;
  const delayedTaskCount = items.filter((i) => i.isDelayed).length;
  const criticalPathIds = items.filter((i) => i.isCriticalPath).map((i) => i.concernId);
  const completionPct =
    items.length > 0
      ? Math.round(items.reduce((s, i) => s + i.progressPct, 0) / items.length)
      : 0;

  const baseMilestones =
    Array.isArray(cfg.milestones) && cfg.milestones.length > 0
      ? cfg.milestones
      : DEFAULT_BOQ_MILESTONES;

  const milestones = baseMilestones.map((ms, idx) => {
    const amountInr = Math.round((grandTotalInr * ms.percent) / 100);
    const refPhase = phaseScheduleMap.get(ms.phaseRef);
    const dueDateIso =
      idx === 0
        ? projectStartDate
        : refPhase && refPhase.durationDays > 0
          ? refPhase.endDateIso
          : projectEndDate;
    const hasManualPct = typeof ms.progressPct === 'number' && Number.isFinite(ms.progressPct);
    const autoPct =
      ms.status === 'paid'
        ? 100
        : refPhase && refPhase.durationDays > 0
          ? refPhase.progressPct
          : completionPct;
    const progressPct = hasManualPct
      ? Math.max(0, Math.min(100, Math.round(ms.progressPct!)))
      : autoPct;

    return {
      ...ms,
      amountInr,
      amountDisplay: toDisplay(amountInr),
      dueDateIso,
      progressPct,
      isAutoProgress: !hasManualPct,
    };
  });

  const totalDisplay = toDisplay(directSubtotalInr);
  const grandTotalDisplay = toDisplay(grandTotalInr);

  return {
    currency,
    tier,
    scopeMode,
    selectedRemedyCount: selectedMap.size,
    totalAvailableConcernCount: analysis.concerns.length,
    cityPreset: cityPresetId,
    cityPresetLabel: cityMeta.label,
    cityMultiplier: cityMeta.multiplier,
    projectStartDate,
    projectEndDate,
    todayIso,
    todayDayOffset,
    totalDurationDays,
    totalInr: directSubtotalInr,
    totalDisplay,
    lowDisplay: Math.round(grandTotalDisplay * 0.92),
    highDisplay: Math.round(grandTotalDisplay * 1.12),
    materialSubtotalInr,
    laborSubtotalInr,
    directSubtotalInr,
    contingencyPercent,
    contingencyInr,
    gstPercent,
    gstInr,
    grandTotalInr,
    grandTotalDisplay,
    materialDisplay: toDisplay(materialSubtotalInr),
    laborDisplay: toDisplay(laborSubtotalInr),
    contingencyDisplay: toDisplay(contingencyInr),
    gstDisplay: toDisplay(gstInr),
    totalDurationWeeks,
    projectedScoreGain,
    completionPct,
    completedTaskCount,
    inProgressTaskCount,
    delayedTaskCount,
    criticalPathIds,
    items,
    phases,
    milestones,
  };
}

/** Generates a standards-compliant RFC 5545 iCalendar (.ics) schedule for Google/Apple/Outlook */
export function generateExecutionTimelineIcs(project: VastuProject, report: BoqReport): string {
  const esc = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  const toIcsDate = (iso: string) => iso.replace(/-/g, '');
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sthapati Architectural Vastu Studio//Execution Timeline//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(`${project.name} — Vastu Execution Timeline`)}`,
  ];

  for (const item of report.items) {
    const dtStart = toIcsDate(item.startDateIso);
    // RFC 5545 all-day DTEND is exclusive (+1 day beyond endDateIso)
    const dtEnd = toIcsDate(addDaysIso(item.endDateIso, 1));
    const descParts = [
      `Phase ${item.phase} · ${item.trade}`,
      `Target Space: ${item.targetName}`,
      `Contractor: ${item.contractor}`,
      `Progress: ${item.progressPct}%`,
      item.isCriticalPath ? 'CRITICAL PATH TASK (0d slack)' : `Schedule Slack: ${item.slackDays}d`,
      item.isDelayed ? `DELAY WARNING: Overdue by ${item.delayDays} day(s)` : '',
      item.notes ? `Notes: ${item.notes}` : '',
    ].filter(Boolean);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${item.id.replace(/[^a-zA-Z0-9_-]/g, '')}@sthapati.studio`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:${esc(`[P${item.phase}] ${item.concernTitle} (${item.targetName})`)}`,
      `DESCRIPTION:${esc(descParts.join('\n'))}`,
      `CATEGORIES:${esc(item.trade)}`,
      item.completed ? 'STATUS:COMPLETED' : 'STATUS:CONFIRMED',
      'END:VEVENT'
    );
  }

  for (const ms of report.milestones) {
    const dtStart = toIcsDate(ms.dueDateIso);
    const dtEnd = toIcsDate(addDaysIso(ms.dueDateIso, 1));
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ms.id.replace(/[^a-zA-Z0-9_-]/g, '')}@sthapati.studio`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:${esc(`Milestone: ${ms.label} (${ms.progressPct}%)`)}`,
      `DESCRIPTION:${esc(`${ms.triggerLabel}\nPayment Weight: ${ms.percent}%\nCompletion: ${ms.progressPct}%\nPayment Status: ${ms.status.toUpperCase()}`)}`,
      'CATEGORIES:Milestone',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportBoqCsv(report: BoqReport, projectName: string): string {
  const conv = (inr: number) =>
    report.currency === 'USD' ? Math.round(inr * BOQ_USD_PER_INR) : Math.round(inr);
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

  const headers = [
    'Project',
    'Phase',
    'Trade Category',
    'Space / Target',
    'Remedy Specification',
    'Tier / Type',
    'Qty',
    'Unit',
    `Unit Rate (${report.currency})`,
    `Material Cost (${report.currency})`,
    `Labor Cost (${report.currency})`,
    `Line Total (${report.currency})`,
    'Duration (Days)',
    'Start Date',
    'End Date',
    'Status',
    'Est. Vastu Gain (pts)',
  ];

  const rows = report.items.map((it) => [
    q(projectName),
    `Phase ${it.phase}`,
    q(it.trade),
    q(it.targetName),
    q(it.concernTitle),
    it.isCustom ? 'Custom Scope' : `Option ${it.tier}`,
    it.quantity,
    q(it.unit),
    conv(it.unitRateInr),
    conv(it.materialInr),
    conv(it.laborInr),
    conv(it.totalInr),
    it.durationDays,
    it.startDateIso,
    it.endDateIso,
    it.completed ? 'Completed' : 'Pending',
    it.scoreGain > 0 ? `+${it.scoreGain}` : '0',
  ]);

  const summaryRows = [
    [],
    ['FINANCIAL SUMMARY', '', '', '', '', '', '', '', '', '', '', `Amount (${report.currency})`],
    ['Direct Material Subtotal', '', '', '', '', '', '', '', '', '', '', report.materialDisplay],
    ['Direct Labor Subtotal', '', '', '', '', '', '', '', '', '', '', report.laborDisplay],
    ['Direct Works Subtotal', '', '', '', '', '', '', '', '', '', '', report.totalDisplay],
    [`Contingency (${report.contingencyPercent}%)`, '', '', '', '', '', '', '', '', '', '', report.contingencyDisplay],
    [`GST / Tax (${report.gstPercent}%)`, '', '', '', '', '', '', '', '', '', '', report.gstDisplay],
    ['GRAND TOTAL ESTIMATE', '', '', '', '', '', '', '', '', '', '', report.grandTotalDisplay],
    [],
    ['CONTRACTOR MILESTONE PAYMENTS', 'Trigger', 'Share %', `Amount (${report.currency})`, 'Target Date', 'Status'],
    ...report.milestones.map((m) => [
      q(m.label),
      q(m.triggerLabel),
      `${m.percent}%`,
      m.amountDisplay,
      m.dueDateIso,
      m.status.toUpperCase(),
    ]),
  ];

  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(',')), ...summaryRows.map((r) => r.join(','))].join('\n');
}

// ============================================================================
// 4. OCCUPANT & FAMILY PERSONALIZED VASTU MAPPING ENGINE
// ============================================================================

const ROLE_IDEAL_ZONES: Record<OccupantProfile['role'], Direction8[]> = {
  head: ['SW', 'S', 'W'],
  spouse: ['SW', 'S', 'W'],
  child: ['W', 'NW', 'E', 'N'],
  elder: ['NE', 'SW', 'N'],
  executive: ['SW', 'S', 'W', 'N'],
  guest: ['NW', 'E', 'N'],
};

const ROLE_WORK_FACING: Record<OccupantProfile['role'], Direction8> = {
  head: 'N',
  spouse: 'E',
  child: 'E',
  elder: 'E',
  executive: 'N',
  guest: 'E',
};

const ROLE_HEAD_DIRECTION: Record<OccupantProfile['role'], Direction8> = {
  head: 'S',
  spouse: 'S',
  child: 'E',
  elder: 'E',
  executive: 'S',
  guest: 'S',
};

export function computeOccupantVastuMatches(
  project: VastuProject,
  analysis: ProjectAnalysisReport
): OccupantMatchResult[] {
  const occupants = project.buildingData.occupants || [];
  const allRooms = project.floors.flatMap((fl) =>
    fl.rooms.map((rm) => ({
      room: rm,
      analysis: analysis.roomAnalyses.find((ra) => ra.roomId === rm.id),
    }))
  );

  return occupants.map((occ) => {
    const baseDirs = [...ROLE_IDEAL_ZONES[occ.role]];
    // Blend birth-year parity directional affinity (traditional East/West group harmony)
    if (occ.birthYear && Number.isFinite(occ.birthYear)) {
      const sum = String(occ.birthYear)
        .split('')
        .reduce((a, ch) => a + (Number(ch) || 0), 0);
      const eastGroup = sum % 2 === 0;
      const bonus: Direction8 = eastGroup ? 'E' : 'W';
      if (!baseDirs.includes(bonus)) baseDirs.push(bonus);
    }
    if (occ.preferredDirection && !baseDirs.includes(occ.preferredDirection)) {
      baseDirs.unshift(occ.preferredDirection);
    }
    const favorableDirections = baseDirs.slice(0, 4);

    const assignedEntry = occ.assignedRoomId
      ? allRooms.find((e) => e.room.id === occ.assignedRoomId)
      : undefined;
    const assignedZone = assignedEntry?.analysis?.direction8;

    let compatibilityScore = 72;
    let status: OccupantMatchResult['status'] = 'moderate';
    if (assignedEntry && assignedZone) {
      const idx = favorableDirections.indexOf(assignedZone);
      if (idx === 0) {
        compatibilityScore = 95;
        status = 'optimal';
      } else if (idx >= 1) {
        compatibilityScore = 86;
        status = 'optimal';
      } else if (assignedZone === 'SE' && occ.focus === 'sleep') {
        compatibilityScore = 54;
        status = 'mismatch';
      } else if (assignedZone === 'NE' && occ.role === 'head') {
        compatibilityScore = 60;
        status = 'mismatch';
      } else {
        compatibilityScore = 69;
        status = 'moderate';
      }
    }

    // Suggest best candidate bedroom/cabin if current assignment is suboptimal or unset
    const candidateRooms = allRooms.filter((e) =>
      occ.focus === 'work' || occ.focus === 'leadership'
        ? /(study|office|cabin|work|bedroom)/.test(e.room.roomType)
        : /(bedroom|suite|study|guest)/.test(e.room.roomType)
    );
    const bestCandidate = candidateRooms
      .slice()
      .sort((a, b) => {
        const ia = a.analysis ? favorableDirections.indexOf(a.analysis.direction8) : -1;
        const ib = b.analysis ? favorableDirections.indexOf(b.analysis.direction8) : -1;
        const sa = ia >= 0 ? 100 - ia * 15 : 40;
        const sb = ib >= 0 ? 100 - ib * 15 : 40;
        return sb - sa;
      })[0];

    const headDir = occ.focus === 'study' ? 'E' : ROLE_HEAD_DIRECTION[occ.role];
    const workDir = occ.focus === 'study' ? 'E' : ROLE_WORK_FACING[occ.role];

    const insight = !assignedEntry
      ? `Assign a room in ${favorableDirections.slice(0, 2).join(' or ')}${
          bestCandidate ? ` (best available: ${bestCandidate.room.name})` : ''
        } with ${headDir} sleeping head and ${workDir} work facing.`
      : status === 'optimal'
      ? `${assignedEntry.room.name} (${assignedZone}) strongly supports ${occ.name}'s ${occ.focus} focus. Orient bed head toward ${headDir} and desk facing ${workDir}.`
      : `${assignedEntry.room.name} (${assignedZone}) is secondary for ${occ.name}'s role.${
          bestCandidate && bestCandidate.room.id !== assignedEntry.room.id
            ? ` Consider swapping to ${bestCandidate.room.name} (${bestCandidate.analysis?.direction8 || 'ideal'}) or orienting headboard strictly toward ${headDir}.`
            : ` Compensate by anchoring headboard along ${headDir} wall and keeping NE corner uncluttered.`
        }`;

    return {
      occupantId: occ.id,
      name: occ.name,
      role: occ.role,
      favorableDirections,
      assignedRoomId: assignedEntry?.room.id,
      assignedRoomName: assignedEntry?.room.name,
      assignedRoomZone: assignedZone,
      compatibilityScore,
      status,
      recommendedHeadDirection: headDir,
      recommendedWorkFacing: workDir,
      suggestedRoomId: bestCandidate?.room.id,
      suggestedRoomName: bestCandidate?.room.name,
      insight,
    };
  });
}

// ============================================================================
// 5. DETERMINISTIC & AI-ENRICHED FLOOR PLAN AUTO-REPLAN VARIANTS ENGINE
// ============================================================================

const IDEAL_TARGET_NORM: Record<string, { nx: number; ny: number }> = {
  pooja_room: { nx: 0.85, ny: 0.15 },
  meditation_room: { nx: 0.85, ny: 0.15 },
  main_entrance: { nx: 0.72, ny: 0.14 },
  living_room: { nx: 0.65, ny: 0.25 },
  reception: { nx: 0.68, ny: 0.22 },
  kitchen: { nx: 0.84, ny: 0.84 },
  commercial_kitchen: { nx: 0.84, ny: 0.84 },
  master_bedroom: { nx: 0.16, ny: 0.84 },
  director_cabin: { nx: 0.16, ny: 0.84 },
  bedroom: { nx: 0.22, ny: 0.56 },
  kids_bedroom: { nx: 0.18, ny: 0.35 },
  children_bedroom: { nx: 0.18, ny: 0.35 },
  guest_bedroom: { nx: 0.16, ny: 0.18 },
  dining_room: { nx: 0.62, ny: 0.72 },
  bathroom: { nx: 0.15, ny: 0.26 },
  toilet: { nx: 0.15, ny: 0.26 },
  study_room: { nx: 0.52, ny: 0.18 },
  study_office: { nx: 0.52, ny: 0.18 },
  home_office: { nx: 0.5, ny: 0.2 },
  staircase: { nx: 0.25, ny: 0.82 },
  store_room: { nx: 0.2, ny: 0.7 },
  store_utility: { nx: 0.2, ny: 0.7 },
};

function isRoomConstraintLocked(
  room: RoomEntity,
  constraints: string[] | undefined,
  explicitLockedIds: Set<string>
): boolean {
  if (room.isLockedByUser || explicitLockedIds.has(room.id)) return true;
  if (!constraints || constraints.length === 0) return false;
  const rName = room.name.toLowerCase();
  const rType = room.roomType.replace(/_/g, ' ').toLowerCase();
  return constraints.some((raw) => {
    const c = raw.toLowerCase();
    const mentionsFix = /(fix|fixed|lock|locked|cannot|don't move|do not move|keep|immutable|structural|no demolition)/.test(
      c
    );
    if (!mentionsFix) return false;
    return c.includes(rName) || (rType.length > 3 && c.includes(rType));
  });
}

function rectsOverlapWithMargin(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  margin = 0.2
): boolean {
  return !(
    a.x + a.width <= b.x + margin ||
    b.x + b.width <= a.x + margin ||
    a.y + a.height <= b.y + margin ||
    b.y + b.height <= a.y + margin
  );
}

function computeRoomZone16ForBounds(
  room: RoomEntity,
  centerX: number,
  centerY: number,
  northDeg: number
): Direction16 {
  const cx = room.x + room.width / 2;
  const cy = room.y + room.height / 2;
  return azimuthToDirection16(
    computeTrueAzimuth({ x: cx, y: cy }, { x: centerX, y: centerY }, northDeg)
  );
}

function buildRoomShifts(
  origRooms: RoomEntity[],
  nextRooms: RoomEntity[],
  boundsCenter: { x: number; y: number },
  northDeg: number,
  lockedSet: Set<string>
): NonNullable<ReplanVariant['roomShifts']> {
  const origZoneById = new Map<string, Direction16>();
  for (const r of origRooms) {
    origZoneById.set(r.id, computeRoomZone16ForBounds(r, boundsCenter.x, boundsCenter.y, northDeg));
  }
  return nextRooms.map((nr) => ({
    roomId: nr.id,
    roomName: nr.name,
    fromZone: origZoneById.get(nr.id) || 'CENTER',
    toZone: computeRoomZone16ForBounds(nr, boundsCenter.x, boundsCenter.y, northDeg),
    locked: lockedSet.has(nr.id),
  }));
}

function scoreVariantRooms(
  project: VastuProject,
  floorIdx: number,
  candidateRooms: RoomEntity[]
): { score: number; efficiencyPct: number; ventilationScore: number } {
  const nextFloors = project.floors.map((fl, idx) =>
    idx === floorIdx ? { ...fl, rooms: candidateRooms } : fl
  );
  const simProject: VastuProject = { ...project, floors: nextFloors };
  const simAnalysis = runCompleteVastuAnalysis(simProject);
  const simFloor = nextFloors[floorIdx] || nextFloors[0];
  const area = computeFloorAreaSchedule(simFloor, project.northAngleDeg);
  const vent = computeFloorVentilationAudit(simFloor, project.northAngleDeg);
  return {
    score: simAnalysis.overallScore,
    efficiencyPct: area.efficiencyPct,
    ventilationScore: vent.overallVentilationScore,
  };
}

export function generateDeterministicReplanVariants(
  project: VastuProject,
  floorIdx: number,
  baseScore: number,
  lockedRoomIds: string[] = []
): ReplanVariant[] {
  const floor = project.floors[floorIdx] || project.floors[0];
  if (!floor || floor.rooms.length === 0) return [];
  const bounds = getFloorBounds(floor);
  const boundsCenter = { x: bounds.centerX, y: bounds.centerY };
  const northDeg = project.northAngleDeg;
  const explicitLocked = new Set(lockedRoomIds);
  const lockedIds = new Set<string>(
    floor.rooms
      .filter((r) => isRoomConstraintLocked(r, project.constraints, explicitLocked))
      .map((r) => r.id)
  );

  // Variant 1: Zero-Demolition Micro-Replan (same room geometry, optimized openings + furniture + Brahmasthan clearance)
  const v1Rooms: RoomEntity[] = floor.rooms.map((r) => {
    const extWalls: ('N' | 'E' | 'S' | 'W')[] = [];
    if (r.y <= bounds.minY + 1.5) extWalls.push('N');
    if (r.x + r.width >= bounds.maxX - 1.5) extWalls.push('E');
    if (r.y + r.height >= bounds.maxY - 1.5) extWalls.push('S');
    if (r.x <= bounds.minX + 1.5) extWalls.push('W');
    const idealWindows = extWalls.length > 0 ? extWalls.slice(0, 2) : (['N', 'E'] as ('N' | 'E')[]);
    const optimalDoor: 'N' | 'E' | 'S' | 'W' = extWalls.includes('N')
      ? 'N'
      : extWalls.includes('E')
      ? 'E'
      : r.doorWall || 'E';
    const upgraded: RoomEntity = {
      ...r,
      doorWall: optimalDoor,
      windowWalls: idealWindows,
      activeFurnitureVariant: 'vastu_priority',
    };
    upgraded.furniture = generateThreeFurnitureVariants(upgraded, northDeg).vastu_priority;
    return upgraded;
  });
  const s1 = scoreVariantRooms(project, floorIdx, v1Rooms);

  // Variant 2: Balanced Vastu Re-Zoning (intelligent pair swaps of unlocked rooms inside existing shells)
  const v2Rooms: RoomEntity[] = v1Rooms.map((r) => ({ ...r }));
  const swapNotes: string[] = [];
  const shells = v2Rooms.map((r) => ({
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    nx: (r.x + r.width / 2 - bounds.minX) / Math.max(1, bounds.width),
    ny: (r.y + r.height / 2 - bounds.minY) / Math.max(1, bounds.height),
  }));

  const priorityTypes = [
    'pooja_room',
    'kitchen',
    'master_bedroom',
    'living_room',
    'dining_room',
    'toilet',
    'bathroom',
    'guest_bedroom',
  ];
  const assignedShell = new Set<number>();
  const remappedV2: RoomEntity[] = new Array(v2Rooms.length);

  // Pin all locked rooms strictly to their exact shell first
  v2Rooms.forEach((r, idx) => {
    if (lockedIds.has(r.id)) {
      assignedShell.add(idx);
      remappedV2[idx] = { ...r };
    }
  });

  const unlockedOrder = v2Rooms
    .map((r, idx) => ({ r, idx, p: priorityTypes.indexOf(r.roomType) }))
    .filter((item) => !lockedIds.has(item.r.id))
    .sort((a, b) => (a.p === -1 ? 99 : a.p) - (b.p === -1 ? 99 : b.p));

  for (const item of unlockedOrder) {
    const target = IDEAL_TARGET_NORM[item.r.roomType];
    let bestShellIdx = !assignedShell.has(item.idx)
      ? item.idx
      : shells.findIndex((_, si) => !assignedShell.has(si));
    if (target) {
      let bestDist = Infinity;
      for (let si = 0; si < shells.length; si++) {
        if (assignedShell.has(si)) continue;
        const origArea = item.r.width * item.r.height;
        const candArea = shells[si].width * shells[si].height;
        const ratio = Math.max(origArea, candArea) / Math.max(1, Math.min(origArea, candArea));
        if (ratio > 2.6) continue;
        const d = Math.hypot(shells[si].nx - target.nx, shells[si].ny - target.ny);
        if (d < bestDist) {
          bestDist = d;
          bestShellIdx = si;
        }
      }
    }
    if (bestShellIdx < 0 || assignedShell.has(bestShellIdx)) {
      bestShellIdx = shells.findIndex((_, si) => !assignedShell.has(si));
    }
    assignedShell.add(bestShellIdx);
    const sh = shells[bestShellIdx];
    if (bestShellIdx !== item.idx) {
      swapNotes.push(`Re-zoned ${item.r.name} to optimal sector shell`);
    }
    const nextRoom: RoomEntity = {
      ...item.r,
      x: sh.x,
      y: sh.y,
      width: sh.width,
      height: sh.height,
    };
    nextRoom.furniture = generateThreeFurnitureVariants(nextRoom, northDeg).vastu_priority;
    remappedV2[item.idx] = nextRoom;
  }
  const s2 = scoreVariantRooms(project, floorIdx, remappedV2);

  // Variant 3: Pure Paramasayika Ideal Layout (3x3 Courtyard-Centric Grid packing, non-overlapping & lock-preserving)
  const W = Math.max(30, bounds.width);
  const H = Math.max(26, bounds.height);
  const cW = Number((W / 3).toFixed(1));
  const cH = Number((H / 3).toFixed(1));
  const paramasayikaSlots: Array<{ col: number; row: number; zone: Direction8 }> = [
    { col: 2, row: 0, zone: 'NE' },
    { col: 1, row: 0, zone: 'N' },
    { col: 2, row: 1, zone: 'E' },
    { col: 2, row: 2, zone: 'SE' },
    { col: 1, row: 2, zone: 'S' },
    { col: 0, row: 2, zone: 'SW' },
    { col: 0, row: 1, zone: 'W' },
    { col: 0, row: 0, zone: 'NW' },
  ];

  const lockedRoomsV3: RoomEntity[] = v1Rooms
    .filter((r) => lockedIds.has(r.id))
    .map((r) => ({ ...r }));

  // Check which perimeter cells intersect locked rooms so unlocked placement routes around them cleanly
  const slotBlockedByLocked = paramasayikaSlots.map((sl) => {
    const cellRect = {
      x: bounds.minX + sl.col * cW,
      y: bounds.minY + sl.row * cH,
      width: cW,
      height: cH,
    };
    return lockedRoomsV3.some((lr) => rectsOverlapWithMargin(cellRect, lr, 0.5));
  });

  const slotOccupancy = new Array(paramasayikaSlots.length).fill(0);
  const v3Unlocked: RoomEntity[] = [];
  const v3Order = v1Rooms.filter((r) => !lockedIds.has(r.id));

  for (const r of v3Order) {
    const target = IDEAL_TARGET_NORM[r.roomType] || { nx: 0.5, ny: 0.2 };
    let bestSlot = 0;
    let bestScore = Infinity;
    paramasayikaSlots.forEach((sl, idx) => {
      const sx = (sl.col + 0.5) / 3;
      const sy = (sl.row + 0.5) / 3;
      const lockPenalty = slotBlockedByLocked[idx] ? 1.8 : 0;
      const d = Math.hypot(sx - target.nx, sy - target.ny) + slotOccupancy[idx] * 0.55 + lockPenalty;
      if (d < bestScore) {
        bestScore = d;
        bestSlot = idx;
      }
    });
    slotOccupancy[bestSlot] += 1;
    const sl = paramasayikaSlots[bestSlot];
    const rx = Number((bounds.minX + sl.col * cW).toFixed(1));
    const ry = Number((bounds.minY + sl.row * cH).toFixed(1));
    const extWin: ('N' | 'E' | 'S' | 'W')[] = [];
    if (sl.row === 0) extWin.push('N');
    if (sl.col === 2) extWin.push('E');
    if (sl.row === 2) extWin.push('S');
    if (sl.col === 0) extWin.push('W');
    const rm: RoomEntity = {
      ...r,
      x: rx,
      y: ry,
      width: cW,
      height: cH,
      windowWalls: extWin.length > 0 ? extWin : ['N', 'E'],
      doorWall: sl.col === 0 ? 'E' : sl.col === 2 ? 'W' : sl.row === 0 ? 'S' : 'N',
      activeFurnitureVariant: 'vastu_priority',
    };
    v3Unlocked.push(rm);
  }

  // Subdivide any perimeter cell shared by 2+ unlocked rooms cleanly & guarantee zero overlap against locked rooms
  const slotGroups = new Map<string, RoomEntity[]>();
  for (const rm of v3Unlocked) {
    const key = `${Math.round(rm.x * 10)}_${Math.round(rm.y * 10)}`;
    const list = slotGroups.get(key) || [];
    list.push(rm);
    slotGroups.set(key, list);
  }
  slotGroups.forEach((list) => {
    if (list.length > 1) {
      const subH = Number(((cH - 0.3 * (list.length - 1)) / list.length).toFixed(1));
      const baseTop = list[0].y;
      list.forEach((r, idx) => {
        r.y = Number((baseTop + idx * (subH + 0.3)).toFixed(1));
        r.height = Math.max(4.5, subH);
      });
    }
  });

  // Resolve any residual overlap with locked rooms by trimming/shifting into clear free strip
  for (const rm of v3Unlocked) {
    for (const lr of lockedRoomsV3) {
      if (!rectsOverlapWithMargin(rm, lr, 0.15)) continue;
      const roomRight = rm.x + rm.width;
      const lockRight = lr.x + lr.width;
      const roomBottom = rm.y + rm.height;
      const lockBottom = lr.y + lr.height;
      const candidates: Array<{ x: number; y: number; width: number; height: number }> = [];
      if (lr.x - rm.x >= 5) {
        candidates.push({ x: rm.x, y: rm.y, width: Number((lr.x - rm.x - 0.3).toFixed(1)), height: rm.height });
      }
      if (roomRight - lockRight >= 5) {
        candidates.push({
          x: Number((lockRight + 0.3).toFixed(1)),
          y: rm.y,
          width: Number((roomRight - lockRight - 0.3).toFixed(1)),
          height: rm.height,
        });
      }
      if (lr.y - rm.y >= 5) {
        candidates.push({ x: rm.x, y: rm.y, width: rm.width, height: Number((lr.y - rm.y - 0.3).toFixed(1)) });
      }
      if (roomBottom - lockBottom >= 5) {
        candidates.push({
          x: rm.x,
          y: Number((lockBottom + 0.3).toFixed(1)),
          width: rm.width,
          height: Number((roomBottom - lockBottom - 0.3).toFixed(1)),
        });
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.width * b.height - a.width * a.height);
        rm.x = candidates[0].x;
        rm.y = candidates[0].y;
        rm.width = candidates[0].width;
        rm.height = candidates[0].height;
      }
    }
    rm.furniture = generateThreeFurnitureVariants(rm, northDeg).vastu_priority;
  }

  // Reassemble in original floor order
  const v3ById = new Map<string, RoomEntity>();
  lockedRoomsV3.forEach((r) => v3ById.set(r.id, r));
  v3Unlocked.forEach((r) => v3ById.set(r.id, r));
  const v3Rooms = floor.rooms.map((orig) => v3ById.get(orig.id) || orig);
  const s3 = scoreVariantRooms(project, floorIdx, v3Rooms);

  const lockSummaryNote =
    lockedIds.size > 0
      ? `Respects ${lockedIds.size} locked room${lockedIds.size > 1 ? 's' : ''} without overlap`
      : 'Balances proportions across all unlocked rooms';

  return [
    {
      id: 'replan_zero_demo',
      tier: 'zero_demolition',
      name: 'Zero-Demolition Micro-Replan',
      tagline: 'Preserves 100% of walls · Optimizes openings & furniture axes',
      rationale:
        'Retains every existing room shell while aligning door entrances, dual-aspect cross-ventilation windows, and Vastu-optimized furniture facing across the entire floor.',
      keyChanges: [
        'Preserves all structural walls and existing room boundaries',
        'Aligns perimeter window openings for East/North daylight and cross-breeze',
        'Applies Vastu-optimized furniture orientation across all rooms',
      ],
      rooms: v1Rooms,
      estimatedScore: s1.score,
      scoreDelta: s1.score - baseScore,
      areaEfficiencyPct: s1.efficiencyPct,
      ventilationScore: s1.ventilationScore,
      lockedCount: lockedIds.size,
      roomShifts: buildRoomShifts(floor.rooms, v1Rooms, boundsCenter, northDeg, lockedIds),
    },
    {
      id: 'replan_balanced',
      tier: 'balanced_rezoning',
      name: 'Balanced Vastu Re-Zoning',
      tagline:
        lockedIds.size > 0
          ? `Lock-respecting bay swaps · ${lockedIds.size} room(s) anchored`
          : 'Smart functional room swaps inside existing structural bays',
      rationale:
        'Re-assigns key unlocked functions (Pooja, Kitchen, Master Suite, Wet Cores) into their closest directional bays while holding locked rooms and structural bays fixed.',
      keyChanges:
        swapNotes.length > 0
          ? [lockSummaryNote, ...swapNotes.slice(0, 3)]
          : [
              lockSummaryNote,
              'Aligns hearth/kitchen toward Agni SE and master suite toward Nairutya SW',
              'Balances wet service rooms toward NW/W perimeter bays',
            ],
      rooms: remappedV2,
      estimatedScore: s2.score,
      scoreDelta: s2.score - baseScore,
      areaEfficiencyPct: s2.efficiencyPct,
      ventilationScore: s2.ventilationScore,
      lockedCount: lockedIds.size,
      roomShifts: buildRoomShifts(floor.rooms, remappedV2, boundsCenter, northDeg, lockedIds),
    },
    {
      id: 'replan_paramasayika',
      tier: 'paramasayika_ideal',
      name: 'Pure Paramasayika Courtyard Ideal',
      tagline:
        lockedIds.size > 0
          ? `Open Brahmasthan courtyard · Preserves ${lockedIds.size} locked room(s)`
          : 'Open central Brahmasthan · Classical 9-grid perimeter zoning',
      rationale:
        'Reconfigures unlocked bays into a zero-overlap Paramasayika courtyard scheme ringing the open sacred center while respecting locked rooms and clearances.',
      keyChanges: [
        lockSummaryNote,
        'Opens central 1/9th Brahmasthan courtyard for daylight and stack ventilation',
        'Places Pooja/Living in NE/N/E, Kitchen in SE, Master in SW, and Guests/Wet in NW/W',
      ],
      rooms: v3Rooms,
      estimatedScore: s3.score,
      scoreDelta: s3.score - baseScore,
      areaEfficiencyPct: s3.efficiencyPct,
      ventilationScore: s3.ventilationScore,
      lockedCount: lockedIds.size,
      roomShifts: buildRoomShifts(floor.rooms, v3Rooms, boundsCenter, northDeg, lockedIds),
    },
  ];
}

// ============================================================================
// 6. VISUAL REVISION TIMELINE & SIDE-BY-SIDE DIFF ENGINE
// ============================================================================

export function buildLiveRevisionSnapshot(
  project: VastuProject,
  analysis: ProjectAnalysisReport
): ProjectRevision {
  return {
    id: '__live_current__',
    ownerId: project.ownerId,
    projectId: project.id,
    label: 'Current Live Workspace',
    summary: `Live studio state (${analysis.overallScore}/100 · ${analysis.roomAnalyses.length} rooms)`,
    overallScore: analysis.overallScore,
    northAngleDeg: project.northAngleDeg,
    snapshot: {
      northAngleDeg: project.northAngleDeg,
      vastuSchool: project.vastuSchool,
      floors: project.floors,
      siteData: project.siteData,
      buildingData: project.buildingData,
      constraints: project.constraints,
      selectedRemedies: project.selectedRemedies,
    },
    createdAt: new Date().toISOString(),
  };
}

export function computeRevisionDiff(
  project: VastuProject,
  fromRev: ProjectRevision,
  toRev: ProjectRevision
): RevisionDiffReport {
  const projFrom: VastuProject = {
    ...project,
    northAngleDeg: fromRev.snapshot.northAngleDeg,
    vastuSchool: fromRev.snapshot.vastuSchool,
    floors: fromRev.snapshot.floors,
    siteData: fromRev.snapshot.siteData,
    buildingData: fromRev.snapshot.buildingData,
    constraints: fromRev.snapshot.constraints,
    selectedRemedies: fromRev.snapshot.selectedRemedies,
  };
  const projTo: VastuProject = {
    ...project,
    northAngleDeg: toRev.snapshot.northAngleDeg,
    vastuSchool: toRev.snapshot.vastuSchool,
    floors: toRev.snapshot.floors,
    siteData: toRev.snapshot.siteData,
    buildingData: toRev.snapshot.buildingData,
    constraints: toRev.snapshot.constraints,
    selectedRemedies: toRev.snapshot.selectedRemedies,
  };

  const aFrom = runCompleteVastuAnalysis(projFrom);
  const aTo = runCompleteVastuAnalysis(projTo);

  const cats: Array<[keyof ProjectAnalysisReport['categoryScores'], string]> = [
    ['site', 'Site & Gate'],
    ['building', 'Building Core'],
    ['rooms', 'Room Matrix'],
    ['furniture', 'Furniture Axes'],
    ['colours', 'Colour Palette'],
    ['landscape', 'Landscape'],
  ];

  const categoryDeltas = cats.map(([k, label]) => ({
    category: label,
    from: aFrom.categoryScores[k],
    to: aTo.categoryScores[k],
    delta: aTo.categoryScores[k] - aFrom.categoryScores[k],
  }));

  const fromRooms = new Map(aFrom.roomAnalyses.map((r) => [r.roomName, r]));
  const toRooms = new Map(aTo.roomAnalyses.map((r) => [r.roomName, r]));

  const fromRoomGeom = new Map(
    fromRev.snapshot.floors.flatMap((fl) => fl.rooms).map((r) => [r.name, r])
  );
  const toRoomGeom = new Map(
    toRev.snapshot.floors.flatMap((fl) => fl.rooms).map((r) => [r.name, r])
  );

  const addedRooms: string[] = [];
  const removedRooms: string[] = [];
  const movedRooms: RevisionDiffReport['movedRooms'] = [];

  toRooms.forEach((tr, name) => {
    const fr = fromRooms.get(name);
    if (!fr) {
      addedRooms.push(name);
    } else {
      const gFrom = fromRoomGeom.get(name);
      const gTo = toRoomGeom.get(name);
      const areaDelta =
        gFrom && gTo ? Math.round(gTo.width * gTo.height - gFrom.width * gFrom.height) : 0;
      if (fr.direction16 !== tr.direction16 || Math.abs(areaDelta) >= 8) {
        movedRooms.push({
          name,
          fromZone: fr.direction16,
          toZone: tr.direction16,
          areaDeltaSqFt: areaDelta,
        });
      }
    }
  });

  fromRooms.forEach((_, name) => {
    if (!toRooms.has(name)) removedRooms.push(name);
  });

  const fromConcernTitles = new Set(aFrom.concerns.map((c) => c.title));
  const toConcernTitles = new Set(aTo.concerns.map((c) => c.title));
  const resolvedConcerns = [...fromConcernTitles].filter((t) => !toConcernTitles.has(t));
  const newConcerns = [...toConcernTitles].filter((t) => !fromConcernTitles.has(t));

  return {
    fromLabel: fromRev.label,
    toLabel: toRev.label,
    fromScore: aFrom.overallScore,
    toScore: aTo.overallScore,
    scoreDelta: aTo.overallScore - aFrom.overallScore,
    categoryDeltas,
    addedRooms,
    removedRooms,
    movedRooms,
    resolvedConcerns,
    newConcerns,
  };
}
