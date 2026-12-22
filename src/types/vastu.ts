export type VastuSchoolId =
  | 'traditional_vastu_shastra'
  | 'classical_texts'
  | 'modern_residential'
  | 'regional_practices'
  | 'contemporary_architectural';

export type PropertyCategory =
  | 'residential'
  | 'multi_storey'
  | 'commercial'
  | 'hospitality'
  | 'institutional';

export type ProjectStatus = 'draft' | 'in_review' | 'analyzed' | 'finalized';

export type Direction8 = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'CENTER';

export type Direction16 =
  | 'N'
  | 'NNE'
  | 'NE'
  | 'ENE'
  | 'E'
  | 'ESE'
  | 'SE'
  | 'SSE'
  | 'S'
  | 'SSW'
  | 'SW'
  | 'WSW'
  | 'W'
  | 'WNW'
  | 'NW'
  | 'NNW'
  | 'CENTER';

export type ElementType = 'Water' | 'Air' | 'Fire' | 'Earth' | 'Space';

export type SeverityLevel = 'optimal' | 'minor' | 'moderate' | 'critical';

export type NavSectionId =
  | 'dashboard'
  | 'new_project'
  | 'drawing_studio'
  | 'studio_3d'
  | 'cad_plugin'
  | 'site_vastu'
  | 'building_vastu'
  | 'room_vastu'
  | 'furniture_planner'
  | 'landscape_vastu'
  | 'commercial_vastu'
  | 'hospitality_vastu'
  | 'colour_studio'
  | 'remedy_centre'
  | 'ai_consultant'
  | 'reports'
  | 'client_review'
  | 'knowledge_library'
  | 'settings';

export interface Point2D {
  x: number;
  y: number;
}

export interface FurnitureBlockSnapshot {
  x: number;
  y: number;
  width: number;
  depth: number;
  rotationDeg: number;
  facingDirection?: Direction8;
}

export type FurnitureClearanceIssueKind =
  | 'column_overlap'
  | 'door_swing_blocked'
  | 'walkway_pinch'
  | 'furniture_overlap'
  | 'out_of_room';

export type CustomFurnitureShape = 'rect' | 'rounded' | 'l_shape' | 'circle' | 'polygon';

export interface CustomFurnitureTemplate {
  id: string;
  ownerId?: string;
  name: string;
  category: FurnitureBlock['category'];
  shape: CustomFurnitureShape;
  widthFt: number;
  depthFt: number;
  heightFt: number;
  seatHeightFt?: number;
  clearanceFrontFt: number;
  finishHex: string;
  materialLabel: string;
  vastuRule?: string;
  polygonPts?: Point2D[];
  isBuiltIn?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FurnitureBlock {
  id: string;
  catalogId: string;
  name: string;
  category: 'bedroom' | 'living' | 'kitchen' | 'dining' | 'office' | 'hospitality' | 'pooja' | 'storage' | 'sanitary';
  x: number; // In drawing units (feet) relative to room top-left
  y: number;
  width: number; // feet
  depth: number; // feet
  /** Computed footprint area in sq ft (width * depth) */
  areaSqFt?: number;
  rotationDeg: number; // 0 = top/North in local coords, 90, 180, 270
  facingDirection?: Direction8;
  clearanceOk?: boolean;
  clearanceIssues?: FurnitureClearanceIssueKind[];
  vastuNote?: string;
  cadBlockName?: string;
  source?: 'detected_existing' | 'auto_generated' | 'manual';
  manualLocked?: boolean;
  originalSnapshot?: FurnitureBlockSnapshot;
  isFixed?: boolean;
  customTemplateId?: string;
  shape?: CustomFurnitureShape;
  heightFt?: number;
  seatHeightFt?: number;
  clearanceFrontFt?: number;
  colorHex?: string;
  materialLabel?: string;
  polygon?: Point2D[];
  groupId?: string;
}

export type FurnitureAuditSeverity = 'optimal' | 'needs_change' | 'critical';

export interface FurnitureAuditItem {
  blockId: string;
  roomId: string;
  roomName: string;
  roomType: string;
  itemName: string;
  catalogId: string;
  category: FurnitureBlock['category'];
  severity: FurnitureAuditSeverity;
  ruleChecked: string;
  currentWall: 'top' | 'right' | 'bottom' | 'left' | 'center';
  currentDirection: Direction8;
  recommendedWall: 'top' | 'right' | 'bottom' | 'left';
  recommendedDirection: Direction8;
  currentIssue: string;
  whatToChange: string;
  scoreGain: number;
  hasCollision: boolean;
  blocksDoorSwing: boolean;
  isDetectedExisting: boolean;
  fixedBlock: FurnitureBlock;
}

export interface FloorFurnitureAuditReport {
  totalItems: number;
  detectedExistingCount: number;
  alignedCount: number;
  needsChangeCount: number;
  criticalCount: number;
  furnitureVastuScore: number;
  projectedFixedScore: number;
  items: FurnitureAuditItem[];
}

export type OpeningLeafStyle =
  | 'single'
  | 'double'
  | 'sliding'
  | 'pocket'
  | 'bifold'
  | 'french'
  | 'casement'
  | 'arch'
  | 'fixed'
  | 'louver';

export type OpeningFrameFinish =
  | 'teak'
  | 'walnut'
  | 'matte_black'
  | 'champagne_brass'
  | 'white_upvc';

export type OpeningDimensionSource =
  | 'inline_tag'
  | 'schedule_table'
  | 'geometry'
  | 'standard';

export interface RoomOpening {
  id: string;
  kind: 'door' | 'window' | 'ventilator';
  leafStyle?: OpeningLeafStyle;
  wall: 'N' | 'E' | 'S' | 'W';
  /** Distance in feet from wall start (left for N/S, top for E/W) to opening center */
  offsetFt: number;
  widthFt: number;
  heightFt?: number;
  sillHeightFt?: number;
  code?: string;
  swingDir?: 'in' | 'out' | 'sliding' | 'none';
  hingeSide?: 'left' | 'right' | 'both';
  swingAngleDeg?: number;
  frameWidthIn?: number;
  frameFinish?: OpeningFrameFinish;
  archRiseRatio?: number;
  hostWallId?: string;
  isMainEntrance?: boolean;
  /** Shared identifier linking two mirrored openings on opposite faces of an interior partition wall */
  linkedOpeningId?: string;
  /** Adjacent room ID synced automatically when this opening is moved, resized, flipped, or re-tagged */
  pairedRoomId?: string;
  dimensionSource?: OpeningDimensionSource;
  source: 'arc_leaf' | 'block' | 'glazing_lines' | 'schedule_tag' | 'inferred' | 'manual';
  confidencePct?: number;
}

export type OpeningSwingRotation =
  | 'clockwise'
  | 'anticlockwise'
  | 'double_balanced'
  | 'sliding'
  | 'fixed';

export type OpeningConflictKind =
  | 'anticlockwise_swing'
  | 'outward_door_swing'
  | 'pada_avoid'
  | 'pada_caution'
  | 'pada_site_mismatch'
  | 'ventilation_fixed_glazing'
  | 'ventilation_harsh_west'
  | 'ventilation_no_cross'
  | 'ventilation_interior_blocked';

export interface OpeningVastuAuditItem {
  openingId: string;
  roomId: string;
  roomName: string;
  roomType: string;
  code: string;
  kind: RoomOpening['kind'];
  leafStyle: OpeningLeafStyle;
  wall: 'N' | 'E' | 'S' | 'W';
  trueCompassDir: Direction8;
  widthFt: number;
  heightFt: number;
  offsetFt: number;
  isMainEntrance: boolean;
  isExterior: boolean;
  pairedRoomId?: string;
  swingDir: NonNullable<RoomOpening['swingDir']>;
  hingeSide: NonNullable<RoomOpening['hingeSide']>;
  swingRotation: OpeningSwingRotation;
  swingStatus: 'optimal' | 'warning' | 'critical';
  swingNote: string;
  padaCode?: string;
  padaName?: string;
  padaRating?: 'auspicious' | 'neutral' | 'caution' | 'avoid';
  padaNote?: string;
  recommendedPadaCode?: string;
  recommendedPadaName?: string;
  recommendedOffsetFt?: number;
  ventilationStatus: 'optimal' | 'warning' | 'critical';
  ventilationNote: string;
  conflicts: OpeningConflictKind[];
  overallStatus: 'optimal' | 'warning' | 'critical';
  quickFix?: {
    label: string;
    patch: Partial<RoomOpening>;
  };
}

export interface FloorOpeningVastuAuditReport {
  score: number;
  totalOpenings: number;
  doorCount: number;
  windowCount: number;
  clockwiseCount: number;
  anticlockwiseCount: number;
  outwardDoorCount: number;
  ventilationConflictCount: number;
  padaConflictCount: number;
  conflictOpeningIds: string[];
  mainEntrancePadaSummary?: {
    padaCode: string;
    padaName: string;
    rating: 'auspicious' | 'neutral' | 'caution' | 'avoid';
    openingId: string;
    roomId: string;
    roomName: string;
    openingCode: string;
    note: string;
    matchesSiteConfig: boolean;
  };
  items: OpeningVastuAuditItem[];
}

export interface RoomEntity {
  id: string;
  name: string;
  roomType: string; // e.g., 'kitchen', 'master_bedroom', 'pooja_room', 'living_room', 'commercial_kitchen', etc.
  x: number; // top-left X in feet
  y: number; // top-left Y in feet
  width: number; // feet
  height: number; // feet
  /** Optional custom non-rectangular floor polygon in floor feet (e.g. L-shaped living/dining) */
  polygon?: Point2D[];
  /** Exact carpet area in sq ft (computed from polygon when present, else width * height) */
  areaSqFt?: number;
  /** True when attached to immutable structural shafts/plumbing risers so demolition is blocked */
  structuralLocked?: boolean;
  doorWall?: 'N' | 'E' | 'S' | 'W';
  windowWalls?: ('N' | 'E' | 'S' | 'W')[];
  openings?: RoomOpening[];
  bedHeadDirection?: Direction8;
  cookingFacingDirection?: Direction8;
  seatingFacingDirection?: Direction8;
  wallColourHex?: string;
  floorMaterial?: string;
  isLockedByUser?: boolean;
  userVerifiedNote?: string;
  confidencePct?: number;
  detectionEvidence?: string;
  detectedDoorCount?: number;
  detectedWindowCount?: number;
  furniture: FurnitureBlock[];
  activeFurnitureVariant?: 'vastu_priority' | 'balanced' | 'max_function';
}

export interface StructuralWallEntity {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thicknessIn: number;
  wallKind:
    | 'exterior_load_bearing'
    | 'interior_structural'
    | 'interior_partition'
    | 'lightweight_gypsum';
  isLocked: boolean;
  layer?: string;
  note?: string;
  /** Optional 3-point curved arc wall midpoint in floor feet */
  arcMid?: Point2D;
  arcRadiusFt?: number;
  heightFt?: number;
  material?: 'brick' | 'aac_block' | 'rcc' | 'gypsum' | 'glass_partition' | 'stone';
  groupId?: string;
  miterStart?: boolean;
  miterEnd?: boolean;
}

export interface StructuralColumnEntity {
  id: string;
  code: string;
  x: number; // center X in feet
  y: number; // center Y in feet
  widthFt: number;
  depthFt: number;
  shape: 'rect' | 'circle';
  rotationDeg?: number;
  heightFt?: number;
  isLocked: boolean;
  layer?: string;
  roomId?: string;
  groupId?: string;
}

export interface StructuralShaftEntity {
  id: string;
  label: string;
  kind: 'plumbing_shaft' | 'lift_core' | 'stair_core' | 'duct';
  x: number;
  y: number;
  widthFt: number;
  depthFt: number;
  heightFt?: number;
  isLocked: boolean;
  layer?: string;
  groupId?: string;
}

export type StaircaseKind = 'straight' | 'l_shape' | 'u_shape' | 'spiral';

export interface StaircaseEntity {
  id: string;
  label: string;
  kind: StaircaseKind;
  x: number; // top-left X in floor feet
  y: number; // top-left Y in floor feet
  widthFt: number; // flight width
  totalRiseFt: number; // floor-to-floor height
  treadIn: number;
  riserIn: number;
  rotationDeg: number;
  turnDir: 'clockwise' | 'anticlockwise';
  handrailSide?: 'left' | 'right' | 'both';
  layer?: string;
  groupId?: string;
}

export interface CadGroupBlock {
  id: string;
  name: string;
  kind: 'group' | 'block';
  entityIds: string[];
  createdAt?: string;
}

export interface CadCalloutLeader {
  id: string;
  anchor: Point2D;
  elbow: Point2D;
  text: string;
  category?: 'note' | 'material' | 'vastu' | 'dimension';
}

export interface StudioLibraryItem {
  id: string;
  ownerId: string;
  itemKind: 'furniture' | 'block';
  name: string;
  category: string;
  payload: CustomFurnitureTemplate | {
    description: string;
    walls?: Array<Omit<StructuralWallEntity, 'id'>>;
    columns?: Array<Omit<StructuralColumnEntity, 'id'>>;
    furniture?: Array<Omit<FurnitureBlock, 'id'>>;
  };
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TextToCadAction =
  | {
      type: 'add_wall';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      thicknessIn?: number;
      wallKind?: StructuralWallEntity['wallKind'];
      material?: StructuralWallEntity['material'];
      note?: string;
    }
  | {
      type: 'add_curved_wall';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      arcMidX: number;
      arcMidY: number;
      thicknessIn?: number;
      wallKind?: StructuralWallEntity['wallKind'];
    }
  | {
      type: 'add_opening';
      roomId?: string;
      roomNameHint?: string;
      wall: 'N' | 'E' | 'S' | 'W';
      kind: 'door' | 'window' | 'ventilator';
      leafStyle?: OpeningLeafStyle;
      widthFt: number;
      heightFt?: number;
      sillHeightFt?: number;
      offsetFt?: number;
      frameFinish?: OpeningFrameFinish;
    }
  | {
      type: 'add_furniture';
      roomId?: string;
      roomNameHint?: string;
      name: string;
      category: FurnitureBlock['category'];
      shape?: CustomFurnitureShape;
      widthFt: number;
      depthFt: number;
      heightFt?: number;
      colorHex?: string;
      corner?: 'NE' | 'NW' | 'SE' | 'SW' | 'CENTER';
      x?: number;
      y?: number;
      rotationDeg?: number;
    }
  | {
      type: 'add_staircase';
      label?: string;
      kind: StaircaseKind;
      x: number;
      y: number;
      widthFt?: number;
      totalRiseFt?: number;
      turnDir?: 'clockwise' | 'anticlockwise';
      rotationDeg?: number;
    }
  | {
      type: 'add_column';
      code?: string;
      x: number;
      y: number;
      widthFt?: number;
      depthFt?: number;
      shape?: 'rect' | 'circle';
    }
  | {
      type: 'add_callout';
      anchorX: number;
      anchorY: number;
      text: string;
      category?: CadCalloutLeader['category'];
    };

export interface NonStructuralFixOption {
  id: string;
  roomId: string;
  roomName: string;
  roomType: string;
  issueTitle: string;
  structuralBlocker: string;
  strategy:
    | 'furniture_relayout'
    | 'lightweight_partition'
    | 'elemental_colour_light'
    | 'threshold_metal_strip'
    | 'mirror_correction';
  actionTitle: string;
  actionDetail: string;
  vastuGainPts: number;
  estimatedCostInr: number;
  structuralAltCostInr: number;
  durationDays: number;
  structuralAltDays: number;
  canAutoApply: boolean;
  applied?: boolean;
  proposedWallHex?: string;
  proposedPartitionWall?: Omit<StructuralWallEntity, 'id'>;
}

export type CadLayerCategory =
  | 'architecture'
  | 'structural'
  | 'hvac'
  | 'electrical'
  | 'plumbing'
  | 'furniture'
  | 'annotations'
  | 'site'
  | 'other';

export type CadLayerRole =
  | 'auto'
  | 'wall'
  | 'column'
  | 'door'
  | 'window'
  | 'furniture'
  | 'text'
  | 'dimension'
  | 'ignore';

export type CadSheetRegionKind =
  | 'floor_plan'
  | 'section'
  | 'elevation'
  | 'schedule'
  | 'title_block'
  | 'unknown';

export interface CadSheetRegion {
  id: string;
  label: string;
  kind: CadSheetRegionKind;
  selected: boolean;
  boundsRaw: { minX: number; minY: number; maxX: number; maxY: number };
  boundsNorm: { xPct: number; yPct: number; wPct: number; hPct: number };
  entityCount: number;
  roomHintCount: number;
  reason: string;
}

export type CadWallThicknessPreset = 'standard_9_6' | 'standard_9_45' | 'measured';

export type CadWallClass = 'exterior_9in' | 'interior_6in' | 'partition_4_5in';

export interface CadOpeningTagOverride {
  code?: string;
  widthFt?: number;
  heightFt?: number;
  kind?: 'door' | 'window' | 'ventilator';
}

export interface CadDetectedWallOverlay {
  id: string;
  x1Ft: number;
  y1Ft: number;
  x2Ft: number;
  y2Ft: number;
  thicknessIn: number;
  measuredThicknessIn?: number;
  kind: 'exterior' | 'interior';
  /** Auto-classified or user-overridden architectural masonry tier */
  wallClass?: CadWallClass;
  /** Human-readable detection evidence (e.g. "Perimeter · 9.0\" CAD", "Interior · 4.5\" CAD") */
  classificationReason?: string;
  isPerimeter?: boolean;
  angleDeg?: number;
  isLocked?: boolean;
  ignored?: boolean;
  layer: string;
}

export interface CadDetectedColumnOverlay {
  id: string;
  code: string;
  xFt: number;
  yFt: number;
  widthFt: number;
  depthFt: number;
  shape: 'rect' | 'circle';
  sourceKind?: 'hatch' | 'block' | 'polyline' | 'cross_hatch' | 'circle';
  layer: string;
  roomId?: string;
  ignored?: boolean;
}

export interface CadDetectedOpeningOverlay {
  id: string;
  kind: 'door' | 'window' | 'ventilator';
  leafStyle?: OpeningLeafStyle;
  xFt: number;
  yFt: number;
  widthFt: number;
  heightFt?: number;
  sillHeightFt?: number;
  orientation: 'H' | 'V';
  /** World-space direction into which the door leaf swings (+1 = South/East, -1 = North/West) */
  swingNormalSign?: 1 | -1;
  hingeSide?: 'left' | 'right' | 'both';
  isMainEntrance?: boolean;
  code?: string;
  /** Displaced text/callout origin when resolved via LEADER/MLEADER or callout bubble */
  leaderFromFt?: Point2D;
  tagOrigin?: 'block_attrib' | 'leader_callout' | 'callout_bubble' | 'floating_text' | 'schedule_table' | 'geometry' | 'manual_override';
  dimensionSource?: OpeningDimensionSource;
  layer: string;
  source: RoomOpening['source'];
  roomId?: string;
  pairedRoomId?: string;
  ignored?: boolean;
}

export interface CadDetectedFurnitureOverlay {
  id: string;
  catalogId: string;
  name: string;
  category: FurnitureBlock['category'];
  xFt: number;
  yFt: number;
  widthFt: number;
  depthFt: number;
  areaSqFt?: number;
  rotationDeg: number;
  layer: string;
  sourceKind: 'named_block' | 'unnamed_block_fingerprint' | 'exploded_cluster' | 'vision' | 'bim_mesh';
  sourceLabel: string;
  roomId?: string;
  ignored?: boolean;
}

export interface CadLayerConfig {
  name: string;
  category: CadLayerCategory;
  color: string;
  entityCount: number;
  visible: boolean;
  /** 0 = excluded from Vastu analysis, 1.0 = standard 100% weight, up to 2.0 = 200% critical emphasis */
  vastuWeight: number;
  dominantZone?: Direction8;
  vastuImpactNote?: string;
  inferredRole?: CadLayerRole;
  assignedRole?: CadLayerRole;
}

export interface CadVectorPrimitive {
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
}

export type CadUnitSystem = 'ft' | 'in' | 'm' | 'cm' | 'mm';

export interface SkpModelMetadata {
  sketchupVersion: string;
  componentNames: string[];
  tagNames: string[];
  materialNames: string[];
  sceneNames: string[];
  roomHints: string[];
  furnitureHints: string[];
  floorHints: string[];
  hasEmbeddedPreview: boolean;
  solarNorthDeg?: number;
}

export interface CadExtractionDiagnostics {
  fileName: string;
  drawingFormat: 'template' | 'svg' | 'dxf' | 'dwg' | 'skp' | 'ifc' | 'obj' | 'gltf' | 'image' | 'pdf';
  parsedAt: string;
  parserSource:
    | 'svg_dom'
    | 'dxf_parser'
    | 'libredwg_wasm'
    | 'ifc_bim_parser'
    | 'threejs_mesh_slicer'
    | 'pdfjs_canvas'
    | 'gemini_vision'
    | 'dwg_inspector'
    | 'skp_inspector'
    | 'ai_floorplan_intelligence'
    | 'cad_plugin_sync';
  rawEnvelope: {
    widthFt: number;
    heightFt: number;
    aspectRatio: number;
  };
  unitSystem?: CadUnitSystem;
  unitDetectionNote?: string;
  entityCount?: number;
  layerNames?: string[];
  blockNames?: string[];
  doorArcsDetected?: number;
  windowSegmentsDetected?: number;
  detectedFurnitureCount?: number;
  detectedWallPairsCount?: number;
  detectedColumnsCount?: number;
  sheetRegionsCount?: number;
  wallThicknessSummary?: {
    exteriorIn?: number;
    interiorIn?: number;
    partitionIn?: number;
    exteriorCount?: number;
    interiorCount?: number;
    interior6Count?: number;
    partitionCount?: number;
    sampleCount: number;
    summary: string;
  };
  visionCrossChecked?: boolean;
  pdfPageCount?: number;
  pdfPageNumber?: number;
  previewByteLength?: number;
  northDetected: boolean;
  detectedNorthAngleDeg: number;
  northDetectionDetail: string;
  summary: string;
  skpMetadata?: SkpModelMetadata;
  rawTextAnnotations?: Array<{ text: string; xNorm?: number; yNorm?: number }>;
  parserWarnings?: string[];
}

export interface FloorPlan {
  id: string;
  floorIndex: number; // -1 basement, 0 ground, 1 first, 2 second, 99 terrace
  label: string;
  widthFt: number;
  heightFt: number;
  unitSystem?: CadUnitSystem;
  extractedClusterLabel?: string;
  drawingFormat: 'template' | 'svg' | 'dxf' | 'dwg' | 'skp' | 'ifc' | 'obj' | 'gltf' | 'image' | 'pdf';
  sourceFileName?: string;
  rawSvgOverlay?: string; // sanitized vector lines if uploaded
  rasterPreviewDataUrl?: string; // crisp underlay preview of uploaded PDF/DWG/DXF/SKP/SVG/Image
  cadLayerSummary?: string[]; // extracted CAD layer names from DXF/DWG/SKP
  cadLayers?: CadLayerConfig[]; // interactive visibility & Vastu-analysis weight per CAD layer
  cadVectorPrimitives?: CadVectorPrimitive[]; // normalized per-layer DXF/DWG vector geometry for live layer toggling
  cadDiagnostics?: CadExtractionDiagnostics; // raw extraction metadata for CAD JSON Diagnostic Inspector
  wallThicknessSummary?: {
    exteriorIn?: number;
    interiorIn?: number;
    partitionIn?: number;
    exteriorCount?: number;
    interiorCount?: number;
    interior6Count?: number;
    partitionCount?: number;
    sampleCount: number;
    summary: string;
  };
  skpMetadata?: SkpModelMetadata;
  /** True architectural walls with thickness & structural lock flags */
  walls?: StructuralWallEntity[];
  /** Detected RCC structural columns (hatched pillars in 2D, concrete piers in 3D) */
  columns?: StructuralColumnEntity[];
  /** Immutable structural cores (plumbing risers, lift shafts, stair cores) */
  shafts?: StructuralShaftEntity[];
  /** Parametric staircases (straight, L, U, spiral) */
  staircases?: StaircaseEntity[];
  /** Named CAD groups and reusable block instances */
  groups?: CadGroupBlock[];
  /** Architectural callout leaders pinned on floor sheet */
  callouts?: CadCalloutLeader[];
  /** Toggle automatic exterior & interior smart dimension chains */
  autoDimChains?: boolean;
  /** Freeform AutoCAD-class draft entities (lines, polylines, arcs, circles, dims, text, clouds) */
  draftEntities?: CadDraftEntity[];
  /** YQArch structural axis grid (A-B-C / 1-2-3 bubbles & centerlines) */
  axisGrid?: CadAxisGrid;
  /** Architectural hatch & poché regions synced with flooring BOQ & GFC sheets */
  hatches?: CadHatchEntity[];
  /** Smart parametric symbol blocks (vehicles, trees, markers, sanitary, electrical, people) */
  symbolBlocks?: CadSymbolBlockEntity[];
  /** Studio-defined reusable custom block groups */
  customBlocks?: CadCustomBlockDef[];
  /** Per-floor AIA/YQArch architectural layer visibility, lock, color, lineweight state */
  studioLayers?: CadStudioLayer[];
  /** Active YQArch double-line wall defaults */
  doubleWallConfig?: CadDoubleWallConfig;
  /** Applied non-structural interior Vastu remedies & lightweight partitions */
  appliedNonStructuralFixIds?: string[];
  northMarker?: {
    x: number; // in floor feet
    y: number; // in floor feet
    source: 'detected' | 'manual';
  };
  entrancePoint?: Point2D;
  staircaseZone?: Direction8;
  liftZone?: Direction8;
  overheadTankZone?: Direction8;
  undergroundTankZone?: Direction8;
  mepElements?: MepElement[];
  blueprintConfig?: BlueprintUnderlayConfig;
  rooms: RoomEntity[];
}

export interface BlueprintUnderlayConfig {
  opacity: number;
  offsetXFt: number;
  offsetYFt: number;
  scaleMultiplier: number;
  rotationDeg?: number;
  locked?: boolean;
  calibratedRealDistFt?: number;
  calibrationSummary?: string;
}

export interface SiteData {
  plotShape: 'rectangle' | 'square' | 'l_shape' | 'trapezoid' | 'irregular' | 'corner_cut_ne' | 'corner_cut_sw';
  roadSides: Direction8[];
  mainGateDirection: Direction16;
  mainGatePada: string; // e.g. 'E3 - Jayanta'
  slopeDirection: Direction8 | 'flat';
  borewellZone: Direction8 | 'none';
  undergroundTankZone: Direction8 | 'none';
  septicTankZone: Direction8 | 'none';
  overheadTankZone: Direction8 | 'none';
  openSpaceMoreOn: 'N_E' | 'S_W' | 'balanced' | 'unknown';
  surroundingsNote: string;
  geoCoordinates?: { lat: number; lng: number };
  satelliteBearingDeg?: number;
  setbackFrontFt?: number;
  setbackRearFt?: number;
  setbackLeftFt?: number;
  setbackRightFt?: number;
  plotBoundaryGeo?: Array<{ lat: number; lng: number }>;
  plotBoundaryFt?: Array<{ x: number; y: number }>;
  plotEdgeLengthsFt?: number[];
  plotEdgeBearingsDeg?: number[];
  plotPerimeterFt?: number;
  plotReferenceEdgeIdx?: number;
}

export interface BuildingData {
  staircaseDirection: Direction8;
  staircaseRotation: 'clockwise' | 'anticlockwise';
  liftDirection: Direction8 | 'none';
  brahmasthanOpen: boolean;
  compoundWallHeavierOn: 'S_W' | 'N_E' | 'equal';
  parkingZone: Direction8;
  electricalPanelZone: Direction8;
  plumbingShaftZone: Direction8;
  balconyDirections: Direction8[];
  roofSlopeDirection: Direction8 | 'flat';
  occupants?: OccupantProfile[];
  boqCurrency?: 'INR' | 'USD';
  boqTier?: 'standard' | 'premium' | 'luxury';
  boqConfig?: BoqEstimatorConfig;
}

export interface LandscapeFeature {
  id: string;
  type:
    | 'swimming_pool'
    | 'fountain'
    | 'pond'
    | 'tall_trees'
    | 'shrubs_flowers'
    | 'kitchen_garden'
    | 'pergola_gazebo'
    | 'outdoor_kitchen'
    | 'rock_garden'
    | 'pathway'
    | 'sculpture';
  label: string;
  zone: Direction8;
  plantIds?: string[];
}

export interface LandscapeData {
  climate: 'tropical' | 'subtropical' | 'arid' | 'temperate' | 'coastal';
  sunlightExposure: 'full_sun' | 'partial_shade' | 'shaded';
  features: LandscapeFeature[];
  selectedPlantIds: string[];
}

export interface RemedyOption {
  tier: 1 | 2 | 3;
  tierLabel: 'Minimal Intervention' | 'Moderate Intervention' | 'Comprehensive Intervention';
  title: string;
  description: string;
  reasoning: string;
  directionalRelevance: string;
  steps: string[];
  costCategory: 'Low' | 'Medium' | 'High';
  difficulty: 'Easy' | 'Moderate' | 'Complex';
  constructionRequired: boolean;
  advantages: string[];
  limitations: string[];
  expectedScoreGain: number;
  classification: 'Traditional Prescription' | 'Contemporary Interpretation' | 'Practical Design Recommendation';
  sourceRef: string;
  isRecommended: boolean;
}

export interface VastuConcern {
  id: string;
  scope: 'site' | 'building' | 'room' | 'furniture' | 'element' | 'colour' | 'landscape';
  targetId: string;
  targetName: string;
  actualZone: Direction16;
  idealZones: Direction8[];
  severity: SeverityLevel;
  title: string;
  explanation: string;
  traditionalPrinciple: string;
  architecturalNote: string;
  schoolSource: string;
  consensusLevel: 'Widely Accepted' | 'School-Specific' | 'Contemporary Interpretation';
  confidencePercent: number;
  options: [RemedyOption, RemedyOption, RemedyOption];
}

export interface SelectedRemedyRecord {
  concernId: string;
  optionTier: 1 | 2 | 3;
  title: string;
  appliedAt: string;
  expectedScoreGain: number;
  notes?: string;
}

export interface RoomAnalysisResult {
  roomId: string;
  roomName: string;
  roomType: string;
  floorLabel: string;
  areaSqFt: number;
  centroid: Point2D;
  azimuthDeg: number;
  direction8: Direction8;
  direction16: Direction16;
  brahmasthanOverlapPct: number;
  idealZones: Direction8[];
  score: number;
  status: SeverityLevel;
  element: ElementType;
  doorAnalysis: string;
  windowAnalysis: string;
  furnitureAnalysis: string;
  orientationAnalysis: string;
  applianceAnalysis: string;
  storageAnalysis: string;
  colourRecommendation: { name: string; hex: string; rgb: string }[];
  materialRecommendation: string[];
  lightingRecommendation: string;
  circulationNote: string;
  brahmasthanRelationship: string;
  recommendedArrangement: string;
  concerns: VastuConcern[];
}

export interface ProjectAnalysisReport {
  generatedAt: string;
  vastuSchool: VastuSchoolId;
  northAngleDeg: number;
  northConfirmed: boolean;
  overallScore: number;
  projectedScoreWithRemedies: number;
  categoryScores: {
    site: number;
    building: number;
    rooms: number;
    furniture: number;
    elements: number;
    colours: number;
    landscape: number;
  };
  directionScores: Record<Direction8, number>;
  elementBalance: Record<ElementType, number>;
  brahmasthanStatus: {
    status: SeverityLevel;
    clearPercentage: number;
    overlappingRooms: string[];
    summary: string;
  };
  roomAnalyses: RoomAnalysisResult[];
  concerns: VastuConcern[];
  multiFloorInsights: string[];
  missingInformation: string[];
  methodologyNote: string;
  cadLayerImpact?: {
    activeWeightedLayers: number;
    totalLayers: number;
    netScoreDelta: number;
    layerContributions: Array<{
      layerName: string;
      category: CadLayerCategory;
      vastuWeight: number;
      visible: boolean;
      dominantZone: Direction8;
      alignment: 'auspicious' | 'neutral' | 'adverse';
      scoreDelta: number;
      note: string;
    }>;
  };
  furnitureAudit?: FloorFurnitureAuditReport;
}

export interface VastuProject {
  id: string;
  ownerId: string;
  name: string;
  category: PropertyCategory;
  propertyType: string;
  location: string;
  clientName: string;
  plotAreaSqFt: number;
  builtUpAreaSqFt: number;
  floorCount: number;
  northAngleDeg: number; // Degrees clockwise from screen-top (0 = Up is North)
  northConfirmed: boolean;
  vastuSchool: VastuSchoolId;
  status: ProjectStatus;
  siteData: SiteData;
  buildingData: BuildingData;
  landscapeData: LandscapeData;
  floors: FloorPlan[];
  constraints: string[];
  selectedRemedies: SelectedRemedyRecord[];
  colourSelections: Record<string, { wallHex: string; accentHex: string; material: string }>;
  analysisSummary?: {
    overallScore: number;
    projectedScore: number;
    criticalCount: number;
    moderateCount: number;
    minorCount: number;
    roomCount: number;
    lastAnalyzedAt: string;
  };
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectRevision {
  id: string;
  ownerId: string;
  projectId: string;
  label: string;
  summary: string;
  overallScore: number;
  northAngleDeg: number;
  snapshot: {
    northAngleDeg: number;
    vastuSchool: VastuSchoolId;
    floors: FloorPlan[];
    siteData: SiteData;
    buildingData: BuildingData;
    constraints: string[];
    selectedRemedies: SelectedRemedyRecord[];
  };
  createdAt?: unknown;
}

export interface ConsultantMessage {
  id: string;
  ownerId: string;
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  actionsApplied?: string[];
  reasoningSteps?: { stage: string; detail: string }[];
  createdAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  firmName?: string;
  architectTitle?: string;
  councilRegNumber?: string;
  studioContactLine?: string;
  whiteLabelPdf?: boolean;
  firmLogoDataUrl?: string;
  architectSignatureDataUrl?: string;
  defaultSchool: VastuSchoolId;
  brandAccent?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AiProviderId = 'auto' | 'gemini' | 'openai' | 'anthropic' | 'openrouter';
export type AiTaskKey = 'consultation' | 'visionCad' | 'replan' | 'interiorRender';

export interface AiTaskRoutingConfig {
  consultation: AiProviderId;
  visionCad: Exclude<AiProviderId, 'openrouter'>;
  replan: AiProviderId;
  interiorRender: 'auto' | 'openai' | 'gemini';
}

export interface InferredPlanHydration {
  detectedCategory?: PropertyCategory;
  detectedPropertyType?: string;
  detectedUnitSystem?: CadUnitSystem;
  inferredSiteData?: Partial<SiteData>;
  inferredBuildingData?: Partial<BuildingData>;
  inferredLandscapeFeatures?: Array<{
    type: LandscapeFeature['type'];
    label: string;
    zone: Direction8;
  }>;
}

export interface RoomAreaScheduleItem {
  roomId: string;
  roomName: string;
  roomType: string;
  floorLabel: string;
  widthFt: number;
  heightFt: number;
  areaSqFt: number;
  areaSqM: number;
  perimeterFt: number;
  sharePct: number;
  zone16: Direction16;
  categoryGroup: 'habitable' | 'wet_service' | 'circulation' | 'outdoor';
  doorWall: string;
  windowCount: number;
  furnitureCount: number;
}

export interface FloorAreaScheduleReport {
  floorId: string;
  floorLabel: string;
  grossFootprintSqFt: number;
  netCarpetSqFt: number;
  netCarpetSqM: number;
  habitableSqFt: number;
  wetServiceSqFt: number;
  circulationSqFt: number;
  outdoorSqFt: number;
  efficiencyPct: number;
  wetRatioPct: number;
  totalWallPerimeterFt: number;
  items: RoomAreaScheduleItem[];
}

export interface RoomVentilationAudit {
  roomId: string;
  roomName: string;
  roomType: string;
  exteriorWalls: ('N' | 'E' | 'S' | 'W')[];
  windowWalls: ('N' | 'E' | 'S' | 'W')[];
  trueWindowDirections: Direction8[];
  hasCrossVentilation: boolean;
  daylightQuality: 'optimal_morning' | 'balanced' | 'harsh_west' | 'internal_dark';
  airflowVectorFrom?: 'N' | 'E' | 'S' | 'W';
  airflowVectorTo?: 'N' | 'E' | 'S' | 'W';
  score: number;
  recommendation: string;
}

export interface FloorVentilationReport {
  floorId: string;
  floorLabel: string;
  overallVentilationScore: number;
  crossVentilatedCount: number;
  morningDaylightCount: number;
  internalRoomsNeedingShaft: number;
  rooms: RoomVentilationAudit[];
}

export interface VerticalStackConflict {
  id: string;
  severity: 'critical' | 'moderate' | 'aligned';
  title: string;
  lowerFloorIndex: number;
  lowerFloorLabel: string;
  lowerRoomId: string;
  lowerRoomName: string;
  lowerRoomType: string;
  upperFloorIndex: number;
  upperFloorLabel: string;
  upperRoomId: string;
  upperRoomName: string;
  upperRoomType: string;
  overlapSqFt: number;
  overlapPct: number;
  zone8: Direction8;
  explanation: string;
  mitigation: string;
}

export type MepElementKind =
  | 'structural_column'
  | 'overhead_beam'
  | 'plumbing_riser'
  | 'drainage_line'
  | 'water_sump'
  | 'overhead_tank'
  | 'electrical_panel'
  | 'inverter_solar'
  | 'hvac_outdoor';

export interface MepElement {
  id: string;
  kind: MepElementKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  orientation?: 'horizontal' | 'vertical';
  notes?: string;
}

export interface OccupantProfile {
  id: string;
  name: string;
  role: 'head' | 'spouse' | 'child' | 'elder' | 'executive' | 'guest';
  birthYear?: number;
  preferredDirection?: Direction8;
  assignedRoomId?: string;
  focus: 'sleep' | 'work' | 'study' | 'leadership';
}

export interface DevtaCell {
  row: number; // 0..8 (North/Top to South/Bottom in plan coords)
  col: number; // 0..8 (West/Left to East/Right in plan coords)
  code: string;
  sanskritName: string;
  ring: 'brahma' | 'inner' | 'middle' | 'outer';
  element: 'Space' | 'Water' | 'Air' | 'Fire' | 'Earth';
  attribute: string;
  dominantRoomId?: string;
  dominantRoomName?: string;
  dominantRoomType?: string;
  status: 'harmonious' | 'neutral' | 'strained';
  guidance: string;
}

export interface MarmaPointAudit {
  id: string;
  label: string;
  kind: 'brahma_nabhi' | 'mahamarma' | 'marma';
  xFt: number;
  yFt: number;
  xNorm: number;
  yNorm: number;
  status: 'clear' | 'obstructed';
  obstructingEntity?: string;
  guidance: string;
}

export interface PadavinyasaReport {
  cells: DevtaCell[];
  marmaPoints: MarmaPointAudit[];
  brahmaPurityScore: number;
  harmoniousCellCount: number;
  strainedCellCount: number;
  clearMarmaCount: number;
  obstructedMarmaCount: number;
}

export interface MepAuditFinding {
  id: string;
  elementId?: string;
  category: 'structural' | 'plumbing' | 'electrical' | 'hvac';
  severity: 'optimal' | 'moderate' | 'critical';
  title: string;
  zone: Direction16;
  detail: string;
  remedy: string;
}

export interface MepAuditReport {
  score: number;
  totalElements: number;
  criticalCount: number;
  moderateCount: number;
  optimalCount: number;
  findings: MepAuditFinding[];
}

export type BoqTradeCategory =
  | 'Civil & Masonry'
  | 'Carpentry & Joinery'
  | 'Plumbing & Electrical MEP'
  | 'Mineral Finishes & Paint'
  | 'Soft Furnishings & Decor';

export type BoqCityPresetId =
  | 'metro_tier1'
  | 'metro_tier2'
  | 'regional_tier2'
  | 'international_usd';

export type BoqScopeMode = 'selected_only' | 'full_recommended';

export type BoqMilestoneStatus = 'pending' | 'invoiced' | 'paid';

export interface BoqItemOverride {
  quantity?: number;
  unitRateInr?: number;
  materialRatio?: number;
  durationDays?: number;
  notes?: string;
}

export interface BoqCustomItem {
  id: string;
  title: string;
  targetName: string;
  trade: BoqTradeCategory;
  phase: 1 | 2 | 3 | 4;
  unit: string;
  quantity: number;
  unitRateInr: number;
  materialRatio: number;
  durationDays: number;
  notes?: string;
}

export type TimelineZoomScale = 'day' | 'week' | 'month';

export interface BoqTaskState {
  completed: boolean;
  progressPct?: number;
  startDayOffset?: number;
  dependsOnIds?: string[];
  contractor?: string;
  checkedSteps?: number[];
  siteNote?: string;
}

export interface BoqMilestoneConfig {
  id: string;
  label: string;
  triggerLabel: string;
  phaseRef: 1 | 2 | 3 | 4;
  percent: number;
  status: BoqMilestoneStatus;
  progressPct?: number;
}

export interface BoqEstimatorConfig {
  scopeMode?: BoqScopeMode;
  cityPreset?: BoqCityPresetId;
  gstPercent?: number;
  contingencyPercent?: number;
  projectStartDate?: string;
  timelineZoom?: TimelineZoomScale;
  itemOverrides?: Record<string, BoqItemOverride>;
  customItems?: BoqCustomItem[];
  taskStates?: Record<string, BoqTaskState>;
  milestones?: BoqMilestoneConfig[];
}

export interface BoqLineItem {
  id: string;
  concernId: string;
  concernTitle: string;
  targetName: string;
  trade: BoqTradeCategory;
  tier: 1 | 2 | 3;
  unit: string;
  quantity: number;
  unitRateInr: number;
  totalInr: number;
  durationDays: number;
  phase: 1 | 2 | 3 | 4;
  scoreGain: number;
  isCustom?: boolean;
  isSelected?: boolean;
  isOverridden?: boolean;
  defaultQuantity: number;
  defaultUnitRateInr: number;
  materialRatio: number;
  materialInr: number;
  laborInr: number;
  startDayOffset: number;
  endDayOffset: number;
  startDateIso: string;
  endDateIso: string;
  dependsOnPhase?: 1 | 2 | 3;
  dependsOnIds: string[];
  contractor: string;
  progressPct: number;
  isCriticalPath: boolean;
  slackDays: number;
  isDelayed: boolean;
  delayDays: number;
  manualStartOffset?: number;
  checklistSteps: string[];
  completed: boolean;
  checkedSteps: number[];
  notes?: string;
  roiPtsPer10kInr: number;
  tierPreviews?: Array<{
    tier: 1 | 2 | 3;
    label: string;
    estTotalInr: number;
    scoreGain: number;
  }>;
}

export interface BoqReport {
  currency: 'INR' | 'USD';
  tier: 'standard' | 'premium' | 'luxury';
  scopeMode: BoqScopeMode;
  selectedRemedyCount: number;
  totalAvailableConcernCount: number;
  cityPreset: BoqCityPresetId;
  cityPresetLabel: string;
  cityMultiplier: number;
  projectStartDate: string;
  projectEndDate: string;
  todayIso: string;
  todayDayOffset: number;
  totalDurationDays: number;
  totalInr: number;
  totalDisplay: number;
  lowDisplay: number;
  highDisplay: number;
  materialSubtotalInr: number;
  laborSubtotalInr: number;
  directSubtotalInr: number;
  contingencyPercent: number;
  contingencyInr: number;
  gstPercent: number;
  gstInr: number;
  grandTotalInr: number;
  grandTotalDisplay: number;
  materialDisplay: number;
  laborDisplay: number;
  contingencyDisplay: number;
  gstDisplay: number;
  totalDurationWeeks: number;
  projectedScoreGain: number;
  completionPct: number;
  completedTaskCount: number;
  inProgressTaskCount: number;
  delayedTaskCount: number;
  criticalPathIds: string[];
  items: BoqLineItem[];
  phases: Array<{
    phase: 1 | 2 | 3 | 4;
    label: string;
    startWeek: number;
    endWeek: number;
    startDayOffset: number;
    endDayOffset: number;
    durationDays: number;
    startDateIso: string;
    endDateIso: string;
    dependsOnPhase?: 1 | 2 | 3;
    costDisplay: number;
    materialDisplay: number;
    laborDisplay: number;
    itemCount: number;
    completedCount: number;
    progressPct: number;
    delayedCount: number;
    criticalCount: number;
  }>;
  milestones: Array<
    BoqMilestoneConfig & {
      amountInr: number;
      amountDisplay: number;
      dueDateIso: string;
      progressPct: number;
      isAutoProgress: boolean;
    }
  >;
}

export interface OccupantMatchResult {
  occupantId: string;
  name: string;
  role: OccupantProfile['role'];
  favorableDirections: Direction8[];
  assignedRoomId?: string;
  assignedRoomName?: string;
  assignedRoomZone?: Direction8;
  compatibilityScore: number;
  status: 'optimal' | 'moderate' | 'mismatch';
  recommendedHeadDirection: Direction8;
  recommendedWorkFacing: Direction8;
  suggestedRoomId?: string;
  suggestedRoomName?: string;
  insight: string;
}

export interface ReplanVariant {
  id: string;
  tier: 'zero_demolition' | 'balanced_rezoning' | 'paramasayika_ideal';
  name: string;
  tagline: string;
  rationale: string;
  keyChanges: string[];
  rooms: RoomEntity[];
  estimatedScore: number;
  scoreDelta: number;
  areaEfficiencyPct: number;
  ventilationScore: number;
  lockedCount?: number;
  roomShifts?: Array<{
    roomId: string;
    roomName: string;
    fromZone: Direction16;
    toZone: Direction16;
    locked: boolean;
  }>;
}

export interface RevisionDiffReport {
  fromLabel: string;
  toLabel: string;
  fromScore: number;
  toScore: number;
  scoreDelta: number;
  categoryDeltas: Array<{
    category: string;
    from: number;
    to: number;
    delta: number;
  }>;
  addedRooms: string[];
  removedRooms: string[];
  movedRooms: Array<{
    name: string;
    fromZone: string;
    toZone: string;
    areaDeltaSqFt: number;
  }>;
  resolvedConcerns: string[];
  newConcerns: string[];
}

export interface MultiFloorMepFinding {
  id: string;
  domain: 'plumbing' | 'electrical' | 'beam' | 'column_continuity';
  severity: 'critical' | 'moderate' | 'optimal';
  floorLabel: string;
  floorIndex: number;
  zone16: Direction16;
  roomId?: string;
  roomName?: string;
  elementId?: string;
  title: string;
  detail: string;
  remedy: string;
  fixActionKind?: 'relocate_se_panel' | 'align_plumbing_nw' | 'shift_beam_clear' | 'add_floor_mep';
}

export interface MultiFloorMepReport {
  overallScore: number;
  plumbingScore: number;
  electricalScore: number;
  beamScore: number;
  totalElementsPlaced: number;
  criticalCount: number;
  moderateCount: number;
  optimalCount: number;
  findings: MultiFloorMepFinding[];
}

export interface SharedReviewSnapshot {
  shareToken: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  propertyType: string;
  location: string;
  clientName: string;
  firmName: string;
  principalName: string;
  status: 'active' | 'revoked';
  allowClientComments: boolean;
  northAngleDeg: number;
  overallScore: number;
  projectedScore: number;
  brahmasthanClearPct: number;
  floors: Array<{
    id: string;
    floorIndex: number;
    label: string;
    widthFt: number;
    heightFt: number;
    rooms: Array<{
      id: string;
      name: string;
      roomType: string;
      x: number;
      y: number;
      width: number;
      height: number;
      direction16?: Direction16;
      score?: number;
      wallColourHex?: string;
    }>;
  }>;
  concernsSummary: Array<{
    id: string;
    title: string;
    severity: SeverityLevel;
    targetName: string;
    actualZone: string;
    recommendedAction: string;
  }>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SharedReviewComment {
  id: string;
  shareToken: string;
  authorName: string;
  authorRole: 'client' | 'architect';
  floorId: string;
  roomId?: string;
  roomName?: string;
  xPct: number;
  yPct: number;
  message: string;
  pinStatus: 'open' | 'resolved';
  createdAt?: unknown;
}

/* ============================================================================
 * CAD + YQArch Studio on Steroids — Additive Parametric Entity Definitions
 * ========================================================================== */

export type CadDraftEntityKind =
  | 'line'
  | 'polyline'
  | 'rect'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | 'polygon'
  | 'spline'
  | 'xline'
  | 'revcloud'
  | 'point'
  | 'wipeout'
  | 'text'
  | 'leader'
  | 'dim_linear'
  | 'dim_aligned'
  | 'dim_angular'
  | 'dim_radius'
  | 'datum';

export type CadLineType = 'continuous' | 'dashed' | 'dashdot' | 'center' | 'hidden' | 'dotted';

export interface CadDraftEntity {
  id: string;
  kind: CadDraftEntityKind;
  layerId: string;
  points: Point2D[];
  closed?: boolean;
  radiusFt?: number;
  radiusYFt?: number;
  startAngleDeg?: number;
  endAngleDeg?: number;
  sides?: number;
  rotationDeg?: number;
  color?: string;
  lineweightMm?: number;
  lineType?: CadLineType;
  text?: string;
  textHeightFt?: number;
  dimOffsetFt?: number;
  dimValueText?: string;
  groupId?: string;
  locked?: boolean;
}

export interface CadAxisLine {
  id: string;
  label: string;
  coordFt: number;
}

export interface CadAxisGrid {
  enabled: boolean;
  xAxes: CadAxisLine[];
  yAxes: CadAxisLine[];
  bubbleRadiusFt: number;
  extensionFt: number;
  showDims: boolean;
  layerId?: string;
}

export type CadHatchPatternId =
  | 'brick'
  | 'concrete'
  | 'cross_hatch'
  | 'wood_plank'
  | 'tile_grid'
  | 'stone'
  | 'grass'
  | 'water'
  | 'glass'
  | 'insulation'
  | 'solid_poche';

export interface CadHatchEntity {
  id: string;
  pattern: CadHatchPatternId;
  polygon: Point2D[];
  layerId: string;
  scale: number;
  angleDeg: number;
  color?: string;
  bgColor?: string;
  opacity?: number;
  roomId?: string;
  label?: string;
  groupId?: string;
}

export type CadSymbolCategory =
  | 'vehicles'
  | 'landscape'
  | 'markers'
  | 'sanitary'
  | 'kitchen'
  | 'electrical'
  | 'people';

export type CadSymbolBlockKind =
  | 'car_sedan'
  | 'car_suv'
  | 'bike_two_wheeler'
  | 'tree_canopy'
  | 'tree_palm'
  | 'shrub_cluster'
  | 'north_arrow_classic'
  | 'section_tag'
  | 'elevation_pointer'
  | 'level_datum'
  | 'slope_arrow'
  | 'ceiling_height_tag'
  | 'sanitary_wc'
  | 'sanitary_urinal'
  | 'sanitary_basin'
  | 'sanitary_double_basin'
  | 'sanitary_bathtub'
  | 'sanitary_shower'
  | 'sanitary_floor_trap'
  | 'kitchen_sink'
  | 'kitchen_hob_4'
  | 'kitchen_fridge'
  | 'kitchen_washer'
  | 'elec_switch'
  | 'elec_socket_5a'
  | 'elec_socket_15a'
  | 'elec_downlight'
  | 'elec_pendant'
  | 'elec_fan'
  | 'elec_ac_split'
  | 'elec_db_board'
  | 'elec_wifi'
  | 'person_standing'
  | 'person_seated';

export interface CadSymbolBlockEntity {
  id: string;
  kind: CadSymbolBlockKind;
  category: CadSymbolCategory;
  x: number;
  y: number;
  widthFt: number;
  depthFt: number;
  rotationDeg: number;
  scale: number;
  layerId: string;
  label?: string;
  color?: string;
  flipX?: boolean;
  roomId?: string;
  groupId?: string;
}

export interface CadCustomBlockDef {
  id: string;
  name: string;
  origin: Point2D;
  draftEntities: CadDraftEntity[];
  hatches?: CadHatchEntity[];
  symbolBlocks?: CadSymbolBlockEntity[];
  walls?: Array<Omit<StructuralWallEntity, 'id'>>;
  createdAt?: string;
}

export interface CadStudioLayer {
  id: string;
  name: string;
  description: string;
  color: string;
  lineweightMm: number;
  lineType: CadLineType;
  visible: boolean;
  locked: boolean;
  printable: boolean;
}

export interface CadDoubleWallConfig {
  thicknessIn: number;
  justify: 'center' | 'left' | 'right';
  autoHeal: boolean;
  wallKind: StructuralWallEntity['wallKind'];
  material: NonNullable<StructuralWallEntity['material']>;
}

export type CadCommandCategory = 'draw' | 'modify' | 'yqarch' | 'annotate' | 'inquiry' | 'layer' | 'view';

export interface CadCommandDef {
  id: string;
  aliases: string[];
  label: string;
  category: CadCommandCategory;
  syntax: string;
  description: string;
  pinned?: boolean;
  badge?: string;
}




