import {
  CadLayerCategory,
  CadLayerConfig,
  CadVectorPrimitive,
  Direction8,
  FloorPlan,
  ProjectAnalysisReport,
  RemedyOption,
  RoomEntity,
  SelectedRemedyRecord,
  VastuConcern,
  VastuProject,
} from '../types/vastu';
import {
  applyAllRoomFurnitureFixes,
  auditRoomFurniture,
  generateTrueNorthFurnitureVariants,
  recordSpatialDiagnosticEvent,
  syncFurnitureCadLayer,
} from './furnitureAuditEngine';
import {
  buildDefaultCadLayersForFloor,
  getBrahmasthanBox,
  getFloorBounds,
  getRoomSpatialZone,
} from './geometryEngine';
import { runCompleteVastuAnalysis } from './vastuAnalysisEngine';

export type RemedySetId =
  | 'furniture_orientation'
  | 'colour_surface'
  | 'mep_agni_water'
  | 'arch_structural';

export interface RemedySetDefinition {
  id: RemedySetId;
  name: string;
  shortName: string;
  description: string;
  demolitionFree: boolean;
  cadLayers: string[];
  accentHex: string;
}

export const REMEDY_SETS: RemedySetDefinition[] = [
  {
    id: 'furniture_orientation',
    name: 'Furniture & Orientation Set',
    shortName: 'Furniture & Axis',
    description:
      'Re-orients beds, desks, cooktops, sofas, and pooja units to True North, clears overlaps/door swings, and rebuilds I-FURN-VASTU CAD blocks.',
    demolitionFree: true,
    cadLayers: ['I-FURN-VASTU', 'V-REMEDY-ANNO'],
    accentHex: '#6D4C3D',
  },
  {
    id: 'colour_surface',
    name: 'Elemental Colour & Surface Set',
    shortName: 'Colour & Surface',
    description:
      'Synchronizes Panchabhuta mineral wall palettes, accent tones, and threshold brass divider markers across selected rooms.',
    demolitionFree: true,
    cadLayers: ['A-WALL-FULL', 'V-REMEDY-ANNO'],
    accentHex: '#9A7B3E',
  },
  {
    id: 'mep_agni_water',
    name: 'MEP, Plumbing & Agni Set',
    shortName: 'MEP & Utilities',
    description:
      'Balances plumbing drainage stacks, electrical Agni circuits, and HVAC diffusers with dedicated CAD overlay markers.',
    demolitionFree: false,
    cadLayers: ['P-SANR-PLUMB', 'E-POWR-ELEC', 'M-HVAC-DUCT', 'V-REMEDY-MEP'],
    accentHex: '#0E7490',
  },
  {
    id: 'arch_structural',
    name: 'Threshold & Brahmasthan Set',
    shortName: 'Arch & Structure',
    description:
      'Adds doorway threshold baffles, partition alignments, and Brahmasthan core relief reference geometry on architectural and structural layers.',
    demolitionFree: false,
    cadLayers: ['A-WALL-FULL', 'S-COLS-GRID', 'V-REMEDY-ARCH'],
    accentHex: '#1B4332',
  },
];

export const ALL_REMEDY_SET_IDS: RemedySetId[] = REMEDY_SETS.map((s) => s.id);

export interface BatchRemedyExecutionOptions {
  activeRemedySets?: RemedySetId[];
  explicitRoomIds?: string[];
  emitDiagnosticLog?: boolean;
}

export interface BatchRemedySelectionItem {
  concern: VastuConcern;
  option: RemedyOption;
  targetRoomIds: string[];
}

export interface CadLayerChangePreview {
  layerName: string;
  category: CadLayerCategory;
  color: string;
  action: string;
  zoneBefore?: Direction8;
  zoneAfter: Direction8;
  weightAfter: number;
  entityCountBefore: number;
  entityCountAfter: number;
  primitivesAdded: number;
}

export interface BatchRemedyPreview {
  targetRoomCount: number;
  targetRoomNames: string[];
  concernCount: number;
  activeSetCount: number;
  affectedCadLayers: CadLayerChangePreview[];
  furnitureFixesCount: number;
  colourUpdatesCount: number;
  totalPrimitivesSynced: number;
  baselineScore: number;
  projectedScore: number;
  scoreDelta: number;
}

export interface BatchRemedyExecutionResult {
  updates: Partial<VastuProject>;
  summary: {
    appliedRemediesCount: number;
    appliedSets: RemedySetId[];
    updatedRoomsCount: number;
    updatedRoomNames: string[];
    updatedCadLayers: string[];
    layerDeltas: CadLayerChangePreview[];
    furnitureFixesCount: number;
    colourUpdatesCount: number;
    totalPrimitivesSynced: number;
    previousScore: number;
    newScore: number;
    projectedScore: number;
  };
}

interface LayerMutationSpec {
  layerName: string;
  category: CadLayerCategory;
  color: string;
  targetZone: Direction8;
  weightDelta?: number;
  targetWeight?: number;
  entityIncrement: number;
  action: string;
}

const MANAGED_REMEDY_OVERLAY_LAYERS = new Set([
  'V-REMEDY-ANNO',
  'V-REMEDY-MEP',
  'V-REMEDY-ARCH',
]);

/**
 * Maps a Vastu concern and chosen intervention tier (1 Minimal, 2 Moderate, 3 Comprehensive)
 * to the specific architectural & MEP CAD layers impacted by the remedy.
 */
export function getAffectedLayerSpecsForRemedy(
  concern: VastuConcern,
  tier: 1 | 2 | 3
): LayerMutationSpec[] {
  const specs: LayerMutationSpec[] = [];
  const text = `${concern.title} ${concern.targetName} ${concern.explanation}`.toLowerCase();

  // Every batch remedy writes a tracked annotation & shielding layer in CAD
  specs.push({
    layerName: 'V-REMEDY-ANNO',
    category: 'annotations',
    color: '#9A7B3E',
    targetZone: concern.idealZones[0] || 'NE',
    targetWeight: 0.4,
    entityIncrement: 3,
    action: `Added Option ${tier} Vastu remedy callout & boundary strip for ${concern.targetName}.`,
  });

  // Furniture CAD layer (always touched for room/furniture concerns)
  if (concern.scope === 'room' || concern.scope === 'furniture') {
    specs.push({
      layerName: 'I-FURN-VASTU',
      category: 'furniture',
      color: '#6D4C3D',
      targetZone: 'SW',
      targetWeight: 1.2,
      entityIncrement: 2,
      action: `Re-oriented furniture blocks in ${concern.targetName} to True-North Vastu alignment.`,
    });
  }

  // Wet/Plumbing CAD layer
  if (
    text.includes('bath') ||
    text.includes('toilet') ||
    text.includes('wc') ||
    text.includes('sink') ||
    text.includes('kitchen') ||
    text.includes('plumb') ||
    text.includes('septic') ||
    text.includes('water')
  ) {
    specs.push({
      layerName: 'P-SANR-PLUMB',
      category: 'plumbing',
      color: '#1D4ED8',
      targetZone: tier >= 2 ? 'NW' : 'N',
      targetWeight: tier >= 2 ? 1.1 : 1.0,
      entityIncrement: tier >= 2 ? 4 : 2,
      action:
        tier >= 2
          ? `Re-routed wet plumbing risers & water points toward NW/N auspicious sector.`
          : `Annotated water/drainage isolation shielding on plumbing layer.`,
    });
  }

  // Electrical / Agni CAD layer
  if (
    text.includes('kitchen') ||
    text.includes('hob') ||
    text.includes('fire') ||
    text.includes('electrical') ||
    text.includes('server') ||
    text.includes('agni') ||
    concern.scope === 'building'
  ) {
    specs.push({
      layerName: 'E-POWR-ELEC',
      category: 'electrical',
      color: '#B45309',
      targetZone: 'SE',
      targetWeight: 1.15,
      entityIncrement: tier >= 2 ? 4 : 2,
      action:
        tier >= 2
          ? `Balanced electrical & Agni appliance circuits into SE Fire quadrant.`
          : `Marked Agni heat-load equilibrium & circuit balancing notes.`,
    });
  }

  // HVAC / Thermal Airflow CAD layer for Moderate/Comprehensive or kitchen/bedroom/office
  if (
    tier >= 2 ||
    text.includes('hvac') ||
    text.includes('ventilat') ||
    text.includes('air') ||
    text.includes('bedroom')
  ) {
    specs.push({
      layerName: 'M-HVAC-DUCT',
      category: 'hvac',
      color: '#0E7490',
      targetZone: tier >= 2 ? 'SE' : 'NW',
      targetWeight: 1.0,
      entityIncrement: 2,
      action: `Calibrated HVAC airflow & supply diffuser balance away from Brahmasthan.`,
    });
  }

  // Architectural Walls / Partitions CAD layer for Tier 2 & Tier 3
  if (tier >= 2 || text.includes('door') || text.includes('entrance') || text.includes('wall')) {
    specs.push({
      layerName: 'A-WALL-FULL',
      category: 'architecture',
      color: '#1C1F1D',
      targetZone: 'CENTER',
      targetWeight: 1.1,
      entityIncrement: tier === 3 ? 6 : 3,
      action:
        tier === 3
          ? `Updated architectural partition walls, door thresholds, & spatial zoning.`
          : `Added non-structural screen baffles, threshold strips, & doorway adjustments.`,
    });
  }

  // Structural Columns & Grid CAD layer for Tier 3 Comprehensive
  if (tier === 3 || text.includes('brahmasthan') || text.includes('stair')) {
    specs.push({
      layerName: 'S-COLS-GRID',
      category: 'structural',
      color: '#374151',
      targetZone: 'SW',
      targetWeight: 1.1,
      entityIncrement: 2,
      action: `Verified structural massing emphasis toward S/SW while relieving Brahmasthan core.`,
    });
  }

  return specs;
}

/**
 * Maps explicit user-selected Remedy Sets to the CAD layer mutations they drive
 * across all checked rooms simultaneously.
 */
export function getLayerSpecsForRemedySets(
  activeSets: RemedySetId[],
  roomCount: number
): LayerMutationSpec[] {
  const specs: LayerMutationSpec[] = [];
  const mult = Math.max(1, roomCount);

  if (activeSets.length > 0) {
    specs.push({
      layerName: 'V-REMEDY-ANNO',
      category: 'annotations',
      color: '#9A7B3E',
      targetZone: 'NE',
      targetWeight: 0.45,
      entityIncrement: mult * 3,
      action: `Plotted multi-room Vastu remedy boundary frames & callout tags across ${mult} space(s).`,
    });
  }

  if (activeSets.includes('furniture_orientation')) {
    specs.push({
      layerName: 'I-FURN-VASTU',
      category: 'furniture',
      color: '#6D4C3D',
      targetZone: 'SW',
      targetWeight: 1.2,
      entityIncrement: mult * 2,
      action: `Rebuilt True-North aligned furniture CAD polylines & clearances across ${mult} room(s).`,
    });
  }

  if (activeSets.includes('colour_surface')) {
    specs.push({
      layerName: 'A-WALL-FULL',
      category: 'architecture',
      color: '#1C1F1D',
      targetZone: 'CENTER',
      targetWeight: 1.1,
      entityIncrement: mult * 2,
      action: `Synchronized Panchabhuta mineral wall palettes & brass threshold dividers on ${mult} room(s).`,
    });
  }

  if (activeSets.includes('mep_agni_water')) {
    specs.push(
      {
        layerName: 'P-SANR-PLUMB',
        category: 'plumbing',
        color: '#1D4ED8',
        targetZone: 'NW',
        targetWeight: 1.1,
        entityIncrement: mult * 2,
        action: `Aligned wet-zone plumbing risers & water containment nodes toward NW/N.`,
      },
      {
        layerName: 'E-POWR-ELEC',
        category: 'electrical',
        color: '#B45309',
        targetZone: 'SE',
        targetWeight: 1.15,
        entityIncrement: mult * 2,
        action: `Balanced electrical & Agni thermal load markers into SE Fire sector.`,
      },
      {
        layerName: 'M-HVAC-DUCT',
        category: 'hvac',
        color: '#0E7490',
        targetZone: 'SE',
        targetWeight: 1.0,
        entityIncrement: mult,
        action: `Rebalanced HVAC diffuser supply paths away from the Brahmasthan core.`,
      },
      {
        layerName: 'V-REMEDY-MEP',
        category: 'hvac',
        color: '#0E7490',
        targetZone: 'SE',
        targetWeight: 0.75,
        entityIncrement: mult * 3,
        action: `Generated live CAD MEP balancing symbols (Plumbing, Agni & Airflow) across ${mult} room(s).`,
      }
    );
  }

  if (activeSets.includes('arch_structural')) {
    specs.push(
      {
        layerName: 'A-WALL-FULL',
        category: 'architecture',
        color: '#1C1F1D',
        targetZone: 'CENTER',
        targetWeight: 1.15,
        entityIncrement: mult * 2,
        action: `Plotted threshold screen baffles & auspicious doorway alignment markers.`,
      },
      {
        layerName: 'S-COLS-GRID',
        category: 'structural',
        color: '#374151',
        targetZone: 'SW',
        targetWeight: 1.15,
        entityIncrement: Math.max(2, mult),
        action: `Verified structural massing emphasis toward S/SW with Brahmasthan core relief.`,
      },
      {
        layerName: 'V-REMEDY-ARCH',
        category: 'architecture',
        color: '#1B4332',
        targetZone: 'CENTER',
        targetWeight: 0.8,
        entityIncrement: mult * 2 + 2,
        action: `Plotted architectural threshold strips & Brahmasthan relief frame in CAD vector space.`,
      }
    );
  }

  return specs;
}

/**
 * Generates clean vector CAD primitives on `V-REMEDY-ANNO` for each room that received a batch remedy,
 * so Drawing Studio and DXF exports visibly reflect the applied remedies on the CAD layer.
 */
function buildRemedyPrimitivesForRoom(
  room: RoomEntity,
  tier: 1 | 2 | 3,
  remedyLabel: string,
  activeSetIds: Set<RemedySetId>
): CadVectorPrimitive[] {
  const inset = Math.min(0.45, Math.min(room.width, room.height) * 0.08);
  const x1 = Number((room.x + inset).toFixed(2));
  const y1 = Number((room.y + inset).toFixed(2));
  const x2 = Number((room.x + room.width - inset).toFixed(2));
  const y2 = Number((room.y + room.height - inset).toFixed(2));
  const color = tier === 3 ? '#1B4332' : tier === 2 ? '#9A7B3E' : '#1B6E4A';

  const primitives: CadVectorPrimitive[] = [
    // Inner architectural remedy alignment frame on V-REMEDY-ANNO
    {
      kind: 'polyline',
      layer: 'V-REMEDY-ANNO',
      color,
      closed: true,
      pts: [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
      ],
    },
    // Corner anchor node signifying Vastu calibration applied
    {
      kind: 'circle',
      layer: 'V-REMEDY-ANNO',
      color,
      cx: Number((x1 + 0.65).toFixed(2)),
      cy: Number((y1 + 0.65).toFixed(2)),
      r: 0.45,
    },
    // CAD callout tag
    {
      kind: 'text',
      layer: 'V-REMEDY-ANNO',
      color,
      cx: Number((room.x + room.width * 0.5).toFixed(2)),
      cy: Number((room.y + room.height - inset - 0.5).toFixed(2)),
      text: `T${tier} REMEDY: ${remedyLabel.slice(0, 22).toUpperCase()}`,
    },
  ];

  // MEP Balancing Vector Primitives on V-REMEDY-MEP (Plumbing NW node, Agni SE diamond, HVAC crosshair)
  if (activeSetIds.has('mep_agni_water')) {
    const isWet =
      room.roomType === 'bathroom' ||
      room.roomType === 'kitchen' ||
      room.roomType === 'commercial_kitchen' ||
      room.roomType === 'store_utility';
    const isFire =
      room.roomType === 'kitchen' ||
      room.roomType === 'commercial_kitchen' ||
      room.roomType === 'server_electrical';

    // Water/Plumbing containment node near top-left (NW/N)
    if (isWet) {
      primitives.push({
        kind: 'circle',
        layer: 'V-REMEDY-MEP',
        color: '#1D4ED8',
        cx: Number((x1 + 0.9).toFixed(2)),
        cy: Number((y1 + 0.9).toFixed(2)),
        r: 0.42,
      });
    }

    // Electrical / Agni balance diamond near bottom-right (SE)
    const agniCx = Number((x2 - 0.85).toFixed(2));
    const agniCy = Number((y2 - 0.85).toFixed(2));
    const d = isFire ? 0.55 : 0.38;
    primitives.push({
      kind: 'polyline',
      layer: 'V-REMEDY-MEP',
      color: '#B45309',
      closed: true,
      pts: [
        { x: agniCx, y: Number((agniCy - d).toFixed(2)) },
        { x: Number((agniCx + d).toFixed(2)), y: agniCy },
        { x: agniCx, y: Number((agniCy + d).toFixed(2)) },
        { x: Number((agniCx - d).toFixed(2)), y: agniCy },
      ],
    });

    // HVAC diffuser supply vector near top-right
    const hvacX = Number((x2 - 0.85).toFixed(2));
    const hvacY = Number((y1 + 0.85).toFixed(2));
    primitives.push(
      {
        kind: 'line',
        layer: 'V-REMEDY-MEP',
        color: '#0E7490',
        pts: [
          { x: Number((hvacX - 0.35).toFixed(2)), y: hvacY },
          { x: Number((hvacX + 0.35).toFixed(2)), y: hvacY },
        ],
      },
      {
        kind: 'line',
        layer: 'V-REMEDY-MEP',
        color: '#0E7490',
        pts: [
          { x: hvacX, y: Number((hvacY - 0.35).toFixed(2)) },
          { x: hvacX, y: Number((hvacY + 0.35).toFixed(2)) },
        ],
      }
    );
  }

  // Architectural Threshold Brass Strip & Doorway Calibration on V-REMEDY-ARCH
  if (activeSetIds.has('arch_structural') || activeSetIds.has('colour_surface')) {
    const doorWall = room.doorWall || 'N';
    const midX = Number((room.x + room.width / 2).toFixed(2));
    const midY = Number((room.y + room.height / 2).toFixed(2));
    const halfSpan = Number(Math.min(1.8, Math.min(room.width, room.height) * 0.22).toFixed(2));

    const stripPts =
      doorWall === 'N'
        ? [
            { x: midX - halfSpan, y: room.y },
            { x: midX + halfSpan, y: room.y },
          ]
        : doorWall === 'S'
          ? [
              { x: midX - halfSpan, y: room.y + room.height },
              { x: midX + halfSpan, y: room.y + room.height },
            ]
          : doorWall === 'E'
            ? [
                { x: room.x + room.width, y: midY - halfSpan },
                { x: room.x + room.width, y: midY + halfSpan },
              ]
            : [
                { x: room.x, y: midY - halfSpan },
                { x: room.x, y: midY + halfSpan },
              ];

    primitives.push({
      kind: 'line',
      layer: 'V-REMEDY-ARCH',
      color: '#9A7B3E',
      pts: stripPts,
    });
  }

  return primitives;
}

/**
 * Computes a deterministic live preview of all rooms, CAD layers, furniture fixes,
 * and Vastu score impact before the user clicks Apply Batch.
 */
export function previewBatchRemedySet(
  project: VastuProject,
  analysis: ProjectAnalysisReport,
  items: BatchRemedySelectionItem[],
  options?: BatchRemedyExecutionOptions
): BatchRemedyPreview {
  const result = buildBatchRemedyPatch(project, analysis, items, {
    ...options,
    emitDiagnosticLog: false,
  });

  return {
    targetRoomCount: result.summary.updatedRoomsCount,
    targetRoomNames: result.summary.updatedRoomNames,
    concernCount: items.length,
    activeSetCount: result.summary.appliedSets.length,
    affectedCadLayers: result.summary.layerDeltas,
    furnitureFixesCount: result.summary.furnitureFixesCount,
    colourUpdatesCount: result.summary.colourUpdatesCount,
    totalPrimitivesSynced: result.summary.totalPrimitivesSynced,
    baselineScore: analysis.overallScore,
    projectedScore: result.summary.projectedScore,
    scoreDelta: Math.max(0, result.summary.projectedScore - analysis.overallScore),
  };
}

/**
 * Builds an atomic project update patch applying selected remedy sets & concern options
 * across multiple target rooms simultaneously and updating all affected CAD layers + vector geometry.
 */
export function buildBatchRemedyPatch(
  project: VastuProject,
  analysis: ProjectAnalysisReport,
  items: BatchRemedySelectionItem[],
  options?: BatchRemedyExecutionOptions
): BatchRemedyExecutionResult {
  const nowIso = new Date().toISOString();
  const activeSets: RemedySetId[] =
    options?.activeRemedySets !== undefined ? options.activeRemedySets : ALL_REMEDY_SET_IDS;
  const activeSetIds = new Set<RemedySetId>(activeSets);

  const targetRoomIdSet = new Set<string>(options?.explicitRoomIds || []);
  const roomTierMap = new Map<string, { tier: 1 | 2 | 3; titles: string[] }>();

  for (const item of items) {
    for (const rid of item.targetRoomIds) {
      targetRoomIdSet.add(rid);
      const curr = roomTierMap.get(rid) || { tier: item.option.tier, titles: [] };
      curr.tier = Math.max(curr.tier, item.option.tier) as 1 | 2 | 3;
      curr.titles.push(item.option.title);
      roomTierMap.set(rid, curr);
    }
  }

  const setNamesLabel = REMEDY_SETS.filter((s) => activeSetIds.has(s.id))
    .map((s) => s.shortName)
    .join(' + ');

  // 1. Merge SelectedRemedyRecords
  const nextSelectedMap = new Map<string, SelectedRemedyRecord>(
    (project.selectedRemedies || []).map((r) => [r.concernId, r])
  );
  for (const item of items) {
    nextSelectedMap.set(item.concern.id, {
      concernId: item.concern.id,
      optionTier: item.option.tier,
      title: item.option.title,
      appliedAt: nowIso,
      expectedScoreGain: item.option.expectedScoreGain,
      notes: `Batch applied (${setNamesLabel || 'Selected Set'}) across ${
        Math.max(targetRoomIdSet.size, item.targetRoomIds.length, 1)
      } space(s) with CAD layer sync.`,
    });
  }
  const nextSelectedRemedies = Array.from(nextSelectedMap.values());

  // 2. Collect all CAD layer mutation specs across both concern items & selected Remedy Sets
  const aggregatedSpecs = new Map<string, LayerMutationSpec>();
  const mergeSpec = (spec: LayerMutationSpec) => {
    const prev = aggregatedSpecs.get(spec.layerName);
    if (!prev) {
      aggregatedSpecs.set(spec.layerName, { ...spec });
    } else {
      aggregatedSpecs.set(spec.layerName, {
        ...prev,
        entityIncrement: prev.entityIncrement + spec.entityIncrement,
        targetZone: spec.targetZone,
        targetWeight: Math.max(prev.targetWeight ?? 1, spec.targetWeight ?? 1),
        action:
          prev.action === spec.action
            ? prev.action
            : `${prev.action} ${spec.action}`.slice(0, 180),
      });
    }
  };

  for (const item of items) {
    for (const spec of getAffectedLayerSpecsForRemedy(item.concern, item.option.tier)) {
      mergeSpec(spec);
    }
  }

  if (targetRoomIdSet.size > 0 && activeSets.length > 0) {
    for (const spec of getLayerSpecsForRemedySets(activeSets, targetRoomIdSet.size)) {
      mergeSpec(spec);
    }
  }

  // 3. Harmonize rooms (furniture fixes, colours, verified notes) & sync CAD layers + vectors per floor
  const nextColours = { ...(project.colourSelections || {}) };
  let furnitureFixesCount = 0;
  let colourUpdatesCount = 0;
  let totalPrimitivesSynced = 0;
  const updatedRoomNames: string[] = [];
  const updatedCadLayerNames = new Set<string>();
  const layerDeltaAccumulator = new Map<string, CadLayerChangePreview>();

  const shouldRunFurniture =
    activeSetIds.has('furniture_orientation') ||
    items.some((i) => i.concern.scope === 'furniture');
  const shouldRunColours =
    activeSetIds.has('colour_surface') ||
    items.some((i) => i.concern.scope === 'colour');

  const nextFloors: FloorPlan[] = project.floors.map((floor, floorIdx) => {
    const floorHasTargetRooms = floor.rooms.some((r) => targetRoomIdSet.has(r.id));
    const applyFloorLayers =
      floorHasTargetRooms || (floorIdx === 0 && (items.length > 0 || targetRoomIdSet.size > 0));
    const newRemedyPrimitives: CadVectorPrimitive[] = [];

    const nextRooms = floor.rooms.map((room) => {
      if (!targetRoomIdSet.has(room.id)) return room;

      updatedRoomNames.push(room.name);
      const roomMeta = roomTierMap.get(room.id);
      const defaultTier: 1 | 2 | 3 = activeSetIds.has('arch_structural')
        ? 3
        : activeSetIds.has('mep_agni_water')
          ? 2
          : 1;
      const tier = roomMeta?.tier || defaultTier;
      let updatedRoom: RoomEntity = { ...room };

      // A. Furniture fixes or True-North furnishing
      if (shouldRunFurniture) {
        const beforeAudit = auditRoomFurniture(updatedRoom, project.northAngleDeg);
        const beforeViolations = beforeAudit.filter((a) => a.severity !== 'optimal').length;
        if (!updatedRoom.furniture || updatedRoom.furniture.length === 0) {
          const gen = generateTrueNorthFurnitureVariants(updatedRoom, project.northAngleDeg);
          updatedRoom = {
            ...updatedRoom,
            furniture: tier === 3 ? gen.vastu_priority : gen.balanced,
            activeFurnitureVariant: tier === 3 ? 'vastu_priority' : 'balanced',
          };
          furnitureFixesCount += updatedRoom.furniture.length;
        } else if (beforeViolations > 0) {
          updatedRoom = applyAllRoomFurnitureFixes(updatedRoom, project.northAngleDeg);
          furnitureFixesCount += beforeViolations;
        }
      }

      // B. Element-aligned colour synchronization
      if (shouldRunColours) {
        const ra = analysis.roomAnalyses.find((x) => x.roomId === room.id);
        const idealColour = ra?.colourRecommendation?.[0];
        if (idealColour) {
          updatedRoom = {
            ...updatedRoom,
            wallColourHex: idealColour.hex,
          };
          nextColours[room.id] = {
            wallHex: idealColour.hex,
            accentHex: ra?.colourRecommendation?.[1]?.hex || '#9A7B3E',
            material: ra?.materialRecommendation?.[0] || 'Natural Matte Lime Plaster',
          };
          colourUpdatesCount += 1;
        }
      }

      // C. Stamp room advisory note
      const primaryTitle =
        roomMeta?.titles?.[0] ||
        (setNamesLabel ? `${setNamesLabel} Applied` : `Option ${tier} Vastu Remedy`);
      updatedRoom.userVerifiedNote = `Batch Remedy (Option ${tier}): ${primaryTitle}`;

      // D. Emit CAD vector primitives on V-REMEDY-ANNO / V-REMEDY-MEP / V-REMEDY-ARCH
      newRemedyPrimitives.push(
        ...buildRemedyPrimitivesForRoom(updatedRoom, tier, primaryTitle, activeSetIds)
      );

      return updatedRoom;
    });

    if (!applyFloorLayers) {
      return { ...floor, rooms: nextRooms };
    }

    const bounds = getFloorBounds({ ...floor, rooms: nextRooms });

    // Add Brahmasthan relief frame on V-REMEDY-ARCH when Architectural & Structural set is active
    if (activeSetIds.has('arch_structural')) {
      const brahma = getBrahmasthanBox(bounds);
      newRemedyPrimitives.push(
        {
          kind: 'polyline',
          layer: 'V-REMEDY-ARCH',
          color: '#1B4332',
          closed: true,
          pts: [
            { x: Number(brahma.minX.toFixed(2)), y: Number(brahma.minY.toFixed(2)) },
            { x: Number(brahma.maxX.toFixed(2)), y: Number(brahma.minY.toFixed(2)) },
            { x: Number(brahma.maxX.toFixed(2)), y: Number(brahma.maxY.toFixed(2)) },
            { x: Number(brahma.minX.toFixed(2)), y: Number(brahma.maxY.toFixed(2)) },
          ],
        },
        {
          kind: 'text',
          layer: 'V-REMEDY-ARCH',
          color: '#1B4332',
          cx: Number(brahma.centerX.toFixed(2)),
          cy: Number((brahma.minY + 0.7).toFixed(2)),
          text: 'BRAHMASTHAN RELIEF ZONE',
        }
      );
    }

    // Hydrate floor CAD layers and record before-counts
    const baseLayers = buildDefaultCadLayersForFloor(
      { ...floor, rooms: nextRooms },
      project.northAngleDeg
    );
    const layerMap = new Map<string, CadLayerConfig>(baseLayers.map((l) => [l.name, { ...l }]));
    const beforeCounts = new Map<string, number>(baseLayers.map((l) => [l.name, l.entityCount]));
    const beforeZones = new Map<string, Direction8 | undefined>(
      baseLayers.map((l) => [l.name, l.dominantZone])
    );

    const firstUpdatedRoom = nextRooms.find((r) => targetRoomIdSet.has(r.id));
    const roomZoneFallback: Direction8 = firstUpdatedRoom
      ? getRoomSpatialZone(firstUpdatedRoom, bounds, project.northAngleDeg).direction8
      : 'NE';

    // Replace previous managed batch remedy overlay primitives while preserving all imported DXF/DWG geometry
    const preservedPrimitives = (floor.cadVectorPrimitives || []).filter(
      (p) => !MANAGED_REMEDY_OVERLAY_LAYERS.has(p.layer)
    );
    let workingFloor: FloorPlan = {
      ...floor,
      rooms: nextRooms,
      cadLayers: Array.from(layerMap.values()),
      cadVectorPrimitives: [...preservedPrimitives, ...newRemedyPrimitives],
    };

    // Synchronize real I-FURN-VASTU vector primitives whenever furniture was modified or set is active
    let furnPrimitivesSynced = 0;
    if (shouldRunFurniture) {
      workingFloor = syncFurnitureCadLayer(workingFloor);
      furnPrimitivesSynced = (workingFloor.cadVectorPrimitives || []).filter(
        (p) => p.layer === 'I-FURN-VASTU'
      ).length;
      // Sync refreshed I-FURN-VASTU layer entry back into layerMap
      const furnLayer = (workingFloor.cadLayers || []).find((l) => l.name === 'I-FURN-VASTU');
      if (furnLayer) {
        layerMap.set('I-FURN-VASTU', { ...furnLayer });
      }
    }

    // Count newly emitted primitives per layer
    const addedByLayer = new Map<string, number>();
    for (const prim of newRemedyPrimitives) {
      addedByLayer.set(prim.layer, (addedByLayer.get(prim.layer) || 0) + 1);
    }
    if (furnPrimitivesSynced > 0) {
      addedByLayer.set('I-FURN-VASTU', furnPrimitivesSynced);
    }
    totalPrimitivesSynced += newRemedyPrimitives.length + furnPrimitivesSynced;

    // Apply every affected layer mutation cleanly
    for (const [layerName, spec] of aggregatedSpecs.entries()) {
      const existing = layerMap.get(layerName);
      const beforeCount = beforeCounts.get(layerName) ?? 0;
      const beforeZone = beforeZones.get(layerName);
      const primCount = addedByLayer.get(layerName) ?? 0;
      updatedCadLayerNames.add(layerName);

      const nextEntityCount =
        layerName === 'I-FURN-VASTU' && furnPrimitivesSynced > 0
          ? Math.max(furnPrimitivesSynced, beforeCount)
          : MANAGED_REMEDY_OVERLAY_LAYERS.has(layerName)
            ? Math.max(primCount, spec.entityIncrement)
            : beforeCount + spec.entityIncrement;

      const resolvedZone = spec.targetZone || existing?.dominantZone || roomZoneFallback;
      const resolvedWeight = spec.targetWeight ?? existing?.vastuWeight ?? 1.0;

      if (existing) {
        layerMap.set(layerName, {
          ...existing,
          visible: true,
          entityCount: nextEntityCount,
          dominantZone: resolvedZone,
          vastuWeight: resolvedWeight,
          vastuImpactNote: `Updated via Batch Remedy: ${spec.action}`,
        });
      } else {
        layerMap.set(layerName, {
          name: layerName,
          category: spec.category,
          color: spec.color,
          entityCount: Math.max(3, nextEntityCount),
          visible: true,
          vastuWeight: resolvedWeight,
          dominantZone: resolvedZone,
          vastuImpactNote: `Created via Batch Remedy: ${spec.action}`,
        });
      }

      const prevDelta = layerDeltaAccumulator.get(layerName);
      layerDeltaAccumulator.set(layerName, {
        layerName,
        category: spec.category,
        color: spec.color,
        action: spec.action,
        zoneBefore: prevDelta?.zoneBefore ?? beforeZone,
        zoneAfter: resolvedZone,
        weightAfter: resolvedWeight,
        entityCountBefore: (prevDelta?.entityCountBefore ?? 0) + beforeCount,
        entityCountAfter: (prevDelta?.entityCountAfter ?? 0) + nextEntityCount,
        primitivesAdded: (prevDelta?.primitivesAdded ?? 0) + primCount,
      });
    }

    const nextCadLayers = Array.from(layerMap.values());
    const nextCadLayerSummary = nextCadLayers.map((l) => l.name);

    return {
      ...workingFloor,
      cadLayers: nextCadLayers,
      cadLayerSummary: nextCadLayerSummary,
    };
  });

  // 4. Synchronize building-level MEP zones when MEP set or building concerns are included in batch
  let nextBuildingData = project.buildingData;
  const shouldSyncBuildingMep =
    activeSetIds.has('mep_agni_water') ||
    items.some((i) => i.concern.scope === 'building' && i.option.tier >= 2);
  if (shouldSyncBuildingMep) {
    nextBuildingData = {
      ...project.buildingData,
      electricalPanelZone: 'SE',
      plumbingShaftZone: 'NW',
    };
  }

  const updates: Partial<VastuProject> = {
    floors: nextFloors,
    selectedRemedies: nextSelectedRemedies,
    colourSelections: nextColours,
    ...(shouldSyncBuildingMep ? { buildingData: nextBuildingData } : {}),
  };

  const postReport = runCompleteVastuAnalysis({
    ...project,
    ...updates,
  });

  if (options?.emitDiagnosticLog !== false) {
    recordSpatialDiagnosticEvent({
      source: 'CAD_SPATIAL_SYNC',
      level: 'info',
      stage: 'BATCH_REMEDY_SYNC',
      message: `Batch remedy applied (${setNamesLabel || 'Custom'}) across ${updatedRoomNames.length} room(s) and ${updatedCadLayerNames.size} CAD layer(s).`,
      details: {
        appliedSets: activeSets,
        appliedRemediesCount: items.length,
        updatedRoomsCount: updatedRoomNames.length,
        updatedCadLayers: Array.from(updatedCadLayerNames),
        furnitureFixesCount,
        colourUpdatesCount,
        totalPrimitivesSynced,
        scoreBefore: analysis.overallScore,
        scoreAfter: postReport.overallScore,
      },
    });
  }

  return {
    updates,
    summary: {
      appliedRemediesCount: items.length,
      appliedSets: activeSets,
      updatedRoomsCount: updatedRoomNames.length,
      updatedRoomNames,
      updatedCadLayers: Array.from(updatedCadLayerNames),
      layerDeltas: Array.from(layerDeltaAccumulator.values()),
      furnitureFixesCount,
      colourUpdatesCount,
      totalPrimitivesSynced,
      previousScore: analysis.overallScore,
      newScore: postReport.overallScore,
      projectedScore: postReport.projectedScoreWithRemedies,
    },
  };
}
