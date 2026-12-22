import DxfParser from 'dxf-parser';
import {
  CadDetectedColumnOverlay,
  CadDetectedFurnitureOverlay,
  CadDetectedOpeningOverlay,
  CadDetectedWallOverlay,
  CadLayerCategory,
  CadLayerConfig,
  CadLayerRole,
  CadOpeningTagOverride,
  CadSheetRegion,
  CadSheetRegionKind,
  CadUnitSystem,
  CadVectorPrimitive,
  CadWallClass,
  CadWallThicknessPreset,
  FurnitureBlock,
  Point2D,
  RoomEntity,
  RoomOpening,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';
import {
  detectWallThicknessFromSegments,
  inferRoomTypeFromLabel,
  normalizeAngle,
} from './geometryEngine';
import {
  bindAndLinkFloorOpenings,
  defaultOpeningDimensions,
  detectSegmentedPolylineArcs,
  detectSlidingDoorTracks,
  extractOpeningScheduleTable,
  normalizeOpeningCode,
  OpeningArcFt,
  OpeningSegFt,
  pairDoubleLeafDoorArcs,
  parseOpeningTagAndDims,
  resolveArcDoorGeometry,
  ScheduleOpeningSpec,
  snapOpeningToWallGap,
} from './openingParsingEngine';

// ============================================================================
// UNIFIED RAW CAD AST (Shared by ASCII .DXF & Binary .DWG via LibreDWG WASM)
// ============================================================================

export interface CadRawDocument {
  header?: Record<string, unknown>;
  tables?: {
    layer?: {
      layers?: Record<
        string,
        {
          name?: string;
          colorIndex?: number;
          color?: number;
          frozen?: boolean;
          visible?: boolean;
        }
      >;
    };
  };
  blocks?: Record<
    string,
    {
      name?: string;
      position?: { x?: number; y?: number };
      entities?: Array<Record<string, unknown>>;
    }
  >;
  entities?: Array<Record<string, unknown>>;
}

interface RawLineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: string;
  color: string;
  fromBlockId?: string;
  closedPolyId?: number;
}

interface RawArcEntity {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  layer: string;
  color: string;
  fromBlockId?: string;
}

interface RawCircleEntity {
  cx: number;
  cy: number;
  r: number;
  layer: string;
  color: string;
  fromBlockId?: string;
}

interface RawTextEntity {
  text: string;
  x: number;
  y: number;
  layer: string;
  height?: number;
  rotation?: number;
  tag?: string;
  fromBlockId?: string;
  isAttrib?: boolean;
}

interface RawClosedPoly {
  id: number;
  pts: Point2D[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  layer: string;
  fromBlockId?: string;
}

interface RawHatchRegion {
  pts: Point2D[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  patternName: string;
  solid: boolean;
  layer: string;
  fromBlockId?: string;
}

interface RawLeaderEntity {
  vertices: Point2D[];
  text?: string;
  layer: string;
}

interface RawDimHint {
  spanRaw: number;
  statedValueFt?: number;
  unitHint?: CadUnitSystem;
}

interface RawBlockInstance {
  id: string;
  blockName: string;
  layer: string;
  depth?: number;
  x: number;
  y: number;
  rotationDeg: number;
  scaleX: number;
  scaleY: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Exact unrotated local extents measured in the block's own rotated axes (prevents AABB inflation & W/D swap) */
  localMinX: number;
  localMinY: number;
  localMaxX: number;
  localMaxY: number;
  /** Exact world-space rotation in radians (AutoCAD CCW) used to map points into local axes */
  worldRotRad: number;
  lineCount: number;
  circleCount: number;
  arcCount: number;
  closedRectCount: number;
  doorSwingArcs: Array<{ cx: number; cy: number; r: number; sweepDeg: number }>;
  parallelLineRuns: number;
  hasDiagonalCross: boolean;
  attribs?: Array<{ tag?: string; text: string; x: number; y: number }>;
}

export interface CadPreparedAst {
  sourceKind: 'dxf' | 'dwg';
  headerInsUnits: number;
  layerColors: Record<string, string>;
  layerCounts: Record<string, number>;
  lines: RawLineSeg[];
  arcs: RawArcEntity[];
  circles: RawCircleEntity[];
  texts: RawTextEntity[];
  closedPolys: RawClosedPoly[];
  hatches: RawHatchRegion[];
  leaders: RawLeaderEntity[];
  dimHints: RawDimHint[];
  blockInstances: RawBlockInstance[];
  blockNames: string[];
  allMinX: number;
  allMinY: number;
  allMaxX: number;
  allMaxY: number;
  northDetected: boolean;
  northAngleDeg: number;
  northPosRaw?: Point2D;
  northDetectionDetail: string;
  entityCount: number;
}

export interface CadSolveOptions {
  layerRoleOverrides?: Record<string, CadLayerRole>;
  selectedRegionIds?: string[];
  unitOverride?: CadUnitSystem;
  /** Tolerance in feet (0.15 - 1.25, default 0.40) for healing small drafting gaps & T-junction snapping */
  gapSnapToleranceFt?: number;
  /** Wall thickness standard: 'standard_9_6' (9" ext / 6" inner / 4.5" thin), 'standard_9_45', or 'measured' */
  wallThicknessPreset?: CadWallThicknessPreset;
  /** Per-wall manual reclassification (9" exterior / 6" interior / 4.5" partition / ignore) during pre-import mapping */
  wallClassOverrides?: Record<string, CadWallClass | 'ignore'>;
  /** Layer-wide wall class assignment (e.g. map entire A-WALL-PART layer to 4.5" partition) */
  wallLayerClassOverrides?: Record<string, CadWallClass>;
  ignoredOpeningIds?: string[];
  ignoredColumnIds?: string[];
  ignoredFurnitureIds?: string[];
  openingKindOverrides?: Record<string, 'door' | 'window' | 'ventilator'>;
  /** Per-opening tag code (e.g. D1, W1) and dimension overrides from interactive review */
  openingTagOverrides?: Record<string, CadOpeningTagOverride>;
  furnitureCatalogOverrides?: Record<
    string,
    { catalogId: string; name: string; category: FurnitureBlock['category'] }
  >;
}

export interface CadSolvedFloorCluster {
  label: string;
  floorIndex: number;
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
  walls?: StructuralWallEntity[];
  columns?: StructuralColumnEntity[];
  shafts?: StructuralShaftEntity[];
  regionId: string;
}

export interface CadRecognitionResult {
  ast: CadPreparedAst;
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
  extractedFloors: CadSolvedFloorCluster[];
  sheetRegions: CadSheetRegion[];
  detectedWalls: CadDetectedWallOverlay[];
  detectedColumns: CadDetectedColumnOverlay[];
  detectedOpenings: CadDetectedOpeningOverlay[];
  detectedFurniture: CadDetectedFurnitureOverlay[];
  structuralWalls: StructuralWallEntity[];
  structuralColumns: StructuralColumnEntity[];
  structuralShafts: StructuralShaftEntity[];
  scheduleEntriesCount: number;
  northDetected: boolean;
  northAngleDeg: number;
  northDetectionDetail: string;
  northMarkerPos?: Point2D;
  cadPreviewDataUrl?: string;
  layerNames: string[];
  cadLayers: CadLayerConfig[];
  cadVectorPrimitives: CadVectorPrimitive[];
  entityCount: number;
  unitSystem: CadUnitSystem;
  unitDetectionNote: string;
  blockNames: string[];
  doorArcsDetected: number;
  windowSegmentsDetected: number;
  detectedFurnitureCount: number;
  detectedWallPairsCount: number;
  wallThicknessSummary: {
    exteriorIn?: number;
    interiorIn?: number;
    partitionIn?: number;
    exteriorCount?: number;
    interiorCount?: number;
    interior6Count?: number;
    partitionCount?: number;
    preset?: CadWallThicknessPreset;
    sampleCount: number;
    summary: string;
  };
  rawTextAnnotations: Array<{ text: string; xNorm?: number; yNorm?: number }>;
  needsAiTrace: boolean;
  summary: string;
}

// ============================================================================
// COLOR, TEXT & CLASSIFICATION HELPERS
// ============================================================================

const ACI_HEX: Record<number, string> = {
  1: '#C53030',
  2: '#B7791F',
  3: '#2F855A',
  4: '#0D9488',
  5: '#2B6CB0',
  6: '#805AD5',
  7: '#1F2933',
  8: '#64748B',
  9: '#94A3B8',
};

function aciToHex(colorIndex?: number): string {
  if (!colorIndex || colorIndex < 1) return '#1F2933';
  return ACI_HEX[colorIndex] || (colorIndex % 2 === 0 ? '#334155' : '#1F362C');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanCadText(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%c/gi, 'Ø')
    .replace(/%%d/gi, '°')
    .replace(/\\U\+00B0/gi, '°')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDimensionStatedFt(raw: string): { ft: number; unit: CadUnitSystem } | null {
  const s = cleanCadText(raw);
  if (!s || s === '<>') return null;
  const ftIn = s.match(/(\d{1,3})\s*['’]\s*-?\s*(\d{1,2}(?:\.\d+)?)\s*["”]?/);
  if (ftIn) {
    const ft = parseFloat(ftIn[1]) + parseFloat(ftIn[2]) / 12;
    if (ft > 0.2 && ft < 500) return { ft, unit: 'ft' };
  }
  const ftOnly = s.match(/^(\d{1,3}(?:\.\d+)?)\s*(?:'|’|ft\b)/i);
  if (ftOnly) {
    const ft = parseFloat(ftOnly[1]);
    if (ft > 0.2 && ft < 500) return { ft, unit: 'ft' };
  }
  const mOnly = s.match(/^(\d{1,3}(?:\.\d+)?)\s*m\b/i);
  if (mOnly) {
    const ft = parseFloat(mOnly[1]) * 3.28084;
    if (ft > 0.2 && ft < 500) return { ft, unit: 'm' };
  }
  const mmOnly = s.match(/^(\d{3,5})\s*(?:mm)?$/i);
  if (mmOnly) {
    const val = parseFloat(mmOnly[1]);
    if (val >= 100 && val <= 60000) return { ft: val / 304.8, unit: 'mm' };
  }
  return null;
}

function parseRoomLabelAndDims(raw: string): {
  cleanName: string;
  widthFt?: number;
  heightFt?: number;
  hasExplicitDims: boolean;
  unitHint?: CadUnitSystem;
} {
  const text = cleanCadText(raw);
  // 4270 X 3200 or 4270x3200 (mm)
  const mmMatch = text.match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})/i);
  if (mmMatch) {
    const wMm = parseFloat(mmMatch[1]);
    const hMm = parseFloat(mmMatch[2]);
    if (wMm >= 600 && hMm >= 600 && wMm <= 30000 && hMm <= 30000) {
      const cleanName = text.replace(mmMatch[0], '').replace(/\bmm\b/gi, '').replace(/[-:()]/g, ' ').replace(/\s+/g, ' ').trim();
      return {
        cleanName: cleanName || 'Room',
        widthFt: wMm / 304.8,
        heightFt: hMm / 304.8,
        hasExplicitDims: true,
        unitHint: 'mm',
      };
    }
  }
  // 12'0" X 10'6" or 12'-0" x 10'-6" or 12' x 10'
  const ftMatch = text.match(
    /(\d{1,2}(?:\.\d+)?)\s*['’]\s*-?\s*(\d{1,2})?\s*["”]?\s*[x×*]\s*(\d{1,2}(?:\.\d+)?)\s*['’]\s*-?\s*(\d{1,2})?\s*["”]?/i
  );
  if (ftMatch) {
    const wFt = parseFloat(ftMatch[1]) + (ftMatch[2] ? parseFloat(ftMatch[2]) / 12 : 0);
    const hFt = parseFloat(ftMatch[3]) + (ftMatch[4] ? parseFloat(ftMatch[4]) / 12 : 0);
    if (wFt >= 2 && hFt >= 2 && wFt <= 120 && hFt <= 120) {
      const cleanName = text.replace(ftMatch[0], '').replace(/[-:()]/g, ' ').replace(/\s+/g, ' ').trim();
      return {
        cleanName: cleanName || 'Room',
        widthFt: wFt,
        heightFt: hFt,
        hasExplicitDims: true,
        unitHint: 'ft',
      };
    }
  }
  // 3.6m x 4.2m or 3.60 X 4.20
  const mMatch = text.match(/(\d{1,2}\.\d{1,2})\s*m?\s*[x×*]\s*(\d{1,2}\.\d{1,2})\s*m?/i);
  if (mMatch) {
    const wM = parseFloat(mMatch[1]);
    const hM = parseFloat(mMatch[2]);
    if (wM >= 1 && hM >= 1 && wM <= 40 && hM <= 40) {
      const cleanName = text.replace(mMatch[0], '').replace(/[-:()]/g, ' ').replace(/\s+/g, ' ').trim();
      return {
        cleanName: cleanName || 'Room',
        widthFt: wM * 3.28084,
        heightFt: hM * 3.28084,
        hasExplicitDims: true,
        unitHint: 'm',
      };
    }
  }
  return { cleanName: text, hasExplicitDims: false };
}

const DOOR_CODE_RE = /^(?:M\.?D\.?|S\.?D\.?|F\.?D\.?|G\.?D\.?|E\.?D\.?|D\s*[-.]?\s*\d{0,2}[A-Z]?|DR\s*[-.]?\s*\d{0,2})$/i;
const WINDOW_CODE_RE = /^(?:W\s*[-.]?\s*\d{0,2}[A-Z]?|V\s*[-.]?\s*\d{0,2}[A-Z]?|K\.?W\.?\s*\d?|G\.?W\.?\s*\d?|F\.?W\.?\s*\d?|C\.?W\.?\s*\d?|WIN\s*\d?|VENT\s*\d?)$/i;

const ROOM_KEYWORD_RE =
  /\b(bed\s*room|m\.?\s*bed|master\s*bed|kids?\s*bed|guest\s*bed|bedroom|kitchen|pantry|utility|wash|living|drawing|hall|lounge|family|dining|toilet|bath|w\.?c\.?|powder|restroom|pooja|puja|mandir|temple|prayer|study|office|home\s*office|library|store|storage|stair|staircase|lift|elevator|lobby|foyer|entry|entrance|verandah|veranda|sit\s*out|balcony|deck|terrace|garage|parking|car\s*park|porch|passage|corridor|dress|dressing|closet|wardrobe|courtyard|brahmasthan|reception|conference|cabin|pantry|laundry|servant|maid|shaft|duct|ots|open\s*to\s*sky)\b/i;

const NON_ROOM_SHEET_RE =
  /\b(section|elevation|detail|schedule|legend|notes?|general\s*notes|scale|drg|drawing\s*no|project|client|architect|checked\s*by|approved|date|rev|revision|north|true\s*north|myvan|mm\.?\s*thk|slab|beam|column|plinth|lintel|parapet|gl\b|ffl\b|ssl\b|lvl|level|up\b|dn\b|down\b|slope|riser|tread|odu\b)\b/i;

function isLikelyRoomText(raw: string): boolean {
  const s = cleanCadText(raw);
  if (s.length < 2 || s.length > 52) return false;
  if (DOOR_CODE_RE.test(s) || WINDOW_CODE_RE.test(s)) return false;
  if (NON_ROOM_SHEET_RE.test(s) && !ROOM_KEYWORD_RE.test(s)) return false;
  if (/^[\d\s.,'"+\-*/=°Øx×]+$/i.test(s)) return false;
  if (ROOM_KEYWORD_RE.test(s)) return true;
  const parsed = parseRoomLabelAndDims(s);
  if (parsed.hasExplicitDims && parsed.cleanName.length >= 2 && /[A-Za-z]{2,}/.test(parsed.cleanName)) {
    return true;
  }
  return false;
}

interface CatalogMatch {
  catalogId: string;
  name: string;
  category: FurnitureBlock['category'];
  widthFt: number;
  depthFt: number;
}

function matchFurnitureByName(blockName: string, layerName = ''): CatalogMatch | null {
  const norm = `${blockName} ${layerName}`.toLowerCase().replace(/[_\-./]+/g, ' ');
  // Skip anonymous block names here — they go to the geometric fingerprinter!
  if (/^\*?u\d+$|^a\$c[0-9a-f]+$/i.test(blockName.trim()) && !/furn|bed|sofa|wc|toilet|sink|hob|stove|table|desk|wardrobe/i.test(layerName)) {
    return null;
  }
  if (/\b(king\s*bed|master\s*bed|double\s*bed|queen\s*bed|bed\s*double|bed\s*king|bed\s*2|bed\s*1|bed)\b/.test(norm)) {
    const isSingle = /\bsingle\b/.test(norm);
    return isSingle
      ? { catalogId: 'bed_single', name: 'Single Bed', category: 'bedroom', widthFt: 3.5, depthFt: 6.5 }
      : { catalogId: 'bed_king', name: 'Double Bed', category: 'bedroom', widthFt: 6.0, depthFt: 6.8 };
  }
  if (/\b(wc|w c|toilet|commode|water\s*closet|e\.?w\.?c)\b/.test(norm)) {
    return { catalogId: 'wc_toilet', name: 'WC / Toilet', category: 'sanitary', widthFt: 1.8, depthFt: 2.4 };
  }
  if (/\b(basin|wash\s*basin|vanity|lavatory|whb)\b/.test(norm)) {
    return { catalogId: 'washbasin', name: 'Washbasin', category: 'sanitary', widthFt: 2.0, depthFt: 1.6 };
  }
  if (/\b(shower|bathtub|bath\s*tub|jacuzzi)\b/.test(norm)) {
    return { catalogId: 'shower_tray', name: 'Shower / Bath', category: 'sanitary', widthFt: 3.2, depthFt: 3.2 };
  }
  if (/\b(hob|stove|burner|gas|cooktop|range|oven)\b/.test(norm)) {
    return { catalogId: 'kitchen_hob', name: 'Gas Hob / Stove', category: 'kitchen', widthFt: 2.6, depthFt: 2.0 };
  }
  if (/\b(sink|kitchen\s*sink)\b/.test(norm)) {
    return { catalogId: 'kitchen_sink', name: 'Kitchen Sink', category: 'kitchen', widthFt: 2.8, depthFt: 2.0 };
  }
  if (/\b(fridge|refrig|freezer)\b/.test(norm)) {
    return { catalogId: 'fridge', name: 'Refrigerator', category: 'kitchen', widthFt: 2.6, depthFt: 2.6 };
  }
  if (/\b(sofa|couch|sectional|settee|lounge\s*seat)\b/.test(norm)) {
    return { catalogId: 'sofa_3seat', name: 'Sofa Set', category: 'living', widthFt: 7.0, depthFt: 3.0 };
  }
  if (/\b(tv\s*unit|tv\s*console|media\s*unit|television)\b/.test(norm)) {
    return { catalogId: 'tv_unit', name: 'TV Console', category: 'living', widthFt: 5.5, depthFt: 1.6 };
  }
  if (/\b(coffee\s*table|center\s*table|centre\s*table|teapoy)\b/.test(norm)) {
    return { catalogId: 'coffee_table', name: 'Center Table', category: 'living', widthFt: 3.5, depthFt: 2.2 };
  }
  if (/\b(dining|dinning|din\s*table)\b/.test(norm)) {
    return { catalogId: 'dining_6seat', name: 'Dining Table', category: 'dining', widthFt: 6.0, depthFt: 3.6 };
  }
  if (/\b(wardrobe|almirah|cupboard|closet|cabinet|storage)\b/.test(norm)) {
    return { catalogId: 'wardrobe_large', name: 'Wardrobe', category: 'storage', widthFt: 6.0, depthFt: 2.0 };
  }
  if (/\b(mandir|pooja|puja|altar|temple)\b/.test(norm)) {
    return { catalogId: 'pooja_mandir', name: 'Pooja Mandir', category: 'pooja', widthFt: 3.0, depthFt: 2.0 };
  }
  if (/\b(desk|study|workstation|exec\s*table|office\s*table|computer\s*table)\b/.test(norm)) {
    return { catalogId: 'study_desk', name: 'Study / Work Desk', category: 'office', widthFt: 4.5, depthFt: 2.4 };
  }
  if (/\b(conference|meeting\s*table|boardroom)\b/.test(norm)) {
    return { catalogId: 'conference_table', name: 'Conference Table', category: 'office', widthFt: 8.0, depthFt: 4.0 };
  }
  if (/\b(reception|front\s*desk|cash\s*counter)\b/.test(norm)) {
    return { catalogId: 'reception_desk', name: 'Reception Counter', category: 'office', widthFt: 6.5, depthFt: 2.5 };
  }
  return null;
}

export function inferLayerRole(
  layerName: string,
  stats?: { lines: number; arcs: number; circles: number; texts: number; inserts: number }
): CadLayerRole {
  // Strip XREF prefixes like "XREF-ARCH|A-WALL" or "PLAN$0$S-COL" before role inference
  const stripped = layerName.includes('|')
    ? layerName.split('|').pop() || layerName
    : layerName.includes('$0$')
      ? layerName.split('$0$').pop() || layerName
      : layerName;
  const s = stripped.toLowerCase();
  if (/^(0|defpoints|default|plan|arch|layer\s*\d*|misc)$/i.test(stripped.trim())) {
    if (s === 'defpoints') return 'ignore';
    return 'auto';
  }
  // Preserve RCC column & masonry wall hatch layers instead of blanket-ignoring hatches!
  if (/(col|column|pillar|rcc|pier|struct).*hatch|hatch.*(col|column|pillar|rcc|pier)/i.test(s)) {
    return 'column';
  }
  if (/(wall|masonry|brick|partit).*hatch|hatch.*(wall|masonry|brick|partit)/i.test(s)) {
    return 'wall';
  }
  if (/hatch|patt|tile|flooring|border|title|tblock|frame|sheet|grid|axis|centerline|cl\b|viewport|phantom/i.test(s)) {
    return 'ignore';
  }
  if (/leader|callout|mleader/i.test(s)) {
    return 'text';
  }
  if (/dim|dimension|measur|scale/i.test(s)) {
    return 'dimension';
  }
  if (/text|txt|anno|label|note|room\s*name|tag/i.test(s)) {
    return 'text';
  }
  if (/(?:^|[\s_-])(col|cols|column|columns|pillar|rcc[\s_-]?col|str[\s_-]?col)(?:$|[\s_-])/i.test(s) || /rcc.*col|struct.*col/i.test(s)) {
    return 'column';
  }
  if (/wall|masonry|brick|partit|struct|beam|rcc|concrete|core|shear/i.test(s)) {
    return 'wall';
  }
  if (/door|dr\b|shutter|swing|entry|gate/i.test(s)) {
    return 'door';
  }
  if (/win|glaz|glass|vent|fenest|louv|curtain\s*wall|mullion/i.test(s)) {
    return 'window';
  }
  if (/furn|fixt|sanit|plumb|kitch|equip|bed|sofa|wc|bath|interior|int\b|casework|millwork|appliance/i.test(s)) {
    return 'furniture';
  }
  // Heuristic fallback by entity composition
  if (stats) {
    const total = stats.lines + stats.arcs + stats.circles + stats.texts + stats.inserts;
    if (total > 0 && stats.texts / total > 0.72) return 'text';
  }
  return 'auto';
}

function inferLayerCategory(layerName: string, role: CadLayerRole): CadLayerCategory {
  const s = layerName.toLowerCase();
  if (role === 'furniture') return 'furniture';
  if (role === 'column') return 'structural';
  if (role === 'text' || role === 'dimension') return 'annotations';
  if (/struct|col|beam|rcc|slab|found/i.test(s)) return 'structural';
  if (/hvac|ac\b|duct|mech/i.test(s)) return 'hvac';
  if (/elec|light|power|switch/i.test(s)) return 'electrical';
  if (/plumb|sanit|water|drain|pipe|sewer/i.test(s)) return 'plumbing';
  if (/site|plot|bound|setback|road|landsc|tree/i.test(s)) return 'site';
  if (role === 'wall' || role === 'door' || role === 'window') return 'architecture';
  return 'other';
}

// ============================================================================
// STEP 1: TRANSFORM & EXTRACT UNIFIED CAD AST (DXF OR LIBREDWG WASM DOC)
// ============================================================================

function transformPoint(
  x: number,
  y: number,
  ox: number,
  oy: number,
  sx: number,
  sy: number,
  rotRad: number
): Point2D {
  const lx = x * sx;
  const ly = y * sy;
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  return {
    x: ox + lx * c - ly * s,
    y: oy + lx * s + ly * c,
  };
}

function tessellateBulge(
  p1: Point2D,
  p2: Point2D,
  bulge: number
): { pts: Point2D[]; arc?: { cx: number; cy: number; r: number; startAngle: number; endAngle: number } } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6 || Math.abs(bulge) < 1e-4) return { pts: [p2] };
  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  if (sinHalf < 1e-5) return { pts: [p2] };
  const radius = chord / (2 * sinHalf);
  const distToCenter = radius * Math.cos(Math.abs(theta) / 2);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const sign = bulge >= 0 ? 1 : -1;
  const cx = mx + nx * distToCenter * sign;
  const cy = my + ny * distToCenter * sign;
  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const endAngle = startAngle + theta;
  const steps = Math.max(4, Math.min(18, Math.ceil((Math.abs(theta) / Math.PI) * 10)));
  const pts: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push({ x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) });
  }
  const a0 = bulge >= 0 ? startAngle : endAngle;
  const a1 = bulge >= 0 ? endAngle : startAngle;
  return { pts, arc: { cx, cy, r: radius, startAngle: a0, endAngle: a1 } };
}

/**
 * Lightweight ASCII DXF scanner for entity types that `dxf-parser` skips or drops:
 * HATCH boundary loops (RCC column fills), LEADER / MULTILEADER arrow chains, and INSERT->ATTRIB chains.
 */
function extractSupplementalDxfEntities(dxfText: string): {
  hatches: Array<Record<string, unknown>>;
  leaders: Array<Record<string, unknown>>;
  insertAttribs: Array<{ blockName: string; x: number; y: number; attribs: Array<{ tag?: string; text: string; startPoint: Point2D; layer: string }> }>;
} {
  const hatches: Array<Record<string, unknown>> = [];
  const leaders: Array<Record<string, unknown>> = [];
  const insertAttribs: Array<{ blockName: string; x: number; y: number; attribs: Array<{ tag?: string; text: string; startPoint: Point2D; layer: string }> }> = [];

  const rawLines = dxfText.split(/\r?\n/);
  let inEntities = false;
  let i = 0;

  const nextPair = (): { code: number; val: string } | null => {
    while (i + 1 < rawLines.length) {
      const code = Number(rawLines[i].trim());
      const val = rawLines[i + 1].trim();
      i += 2;
      if (Number.isFinite(code)) return { code, val };
    }
    return null;
  };

  let curPair = nextPair();
  while (curPair) {
    if (curPair.code === 0 && curPair.val === 'SECTION') {
      const namePair = nextPair();
      if (namePair && namePair.code === 2 && namePair.val.toUpperCase() === 'ENTITIES') {
        inEntities = true;
      }
      curPair = nextPair();
      continue;
    }
    if (curPair.code === 0 && curPair.val === 'ENDSEC') {
      if (inEntities) break;
      curPair = nextPair();
      continue;
    }

    if (!inEntities) {
      curPair = nextPair();
      continue;
    }

    if (curPair.code === 0) {
      const entType = curPair.val.toUpperCase();

      if (entType === 'HATCH') {
        let layer = '0';
        let patternName = 'SOLID';
        let solid = false;
        const boundaryLoops: Point2D[][] = [];
        let activeLoop: Point2D[] = [];
        let pendingX: number | null = null;
        let inBoundary = false;

        curPair = nextPair();
        while (curPair && curPair.code !== 0) {
          if (curPair.code === 8) layer = curPair.val || '0';
          else if (curPair.code === 2) patternName = curPair.val || 'SOLID';
          else if (curPair.code === 70) solid = Number(curPair.val) === 1;
          else if (curPair.code === 91) {
            inBoundary = true;
          } else if (curPair.code === 92 && inBoundary) {
            if (activeLoop.length >= 3) boundaryLoops.push(activeLoop);
            activeLoop = [];
            pendingX = null;
          } else if (curPair.code === 75 || curPair.code === 76 || curPair.code === 98) {
            // Seed points / style section begins after boundary paths
            if (activeLoop.length >= 3) boundaryLoops.push(activeLoop);
            activeLoop = [];
            inBoundary = false;
          } else if (inBoundary && (curPair.code === 10 || curPair.code === 11)) {
            const nx = Number(curPair.val);
            if (Number.isFinite(nx)) pendingX = nx;
          } else if (inBoundary && (curPair.code === 20 || curPair.code === 21) && pendingX !== null) {
            const ny = Number(curPair.val);
            if (Number.isFinite(ny)) activeLoop.push({ x: pendingX, y: ny });
            pendingX = null;
          }
          curPair = nextPair();
        }
        if (activeLoop.length >= 3) boundaryLoops.push(activeLoop);
        if (boundaryLoops.length > 0) {
          hatches.push({
            type: 'HATCH',
            layer,
            patternName,
            solid: solid || /^solid$/i.test(patternName),
            boundaryLoops,
          });
        }
        continue;
      }

      if (entType === 'LEADER' || entType === 'MULTILEADER' || entType === 'MLEADER') {
        let layer = '0';
        let text = '';
        const vertices: Point2D[] = [];
        let pendingX: number | null = null;
        curPair = nextPair();
        while (curPair && curPair.code !== 0) {
          if (curPair.code === 8) layer = curPair.val || '0';
          else if (curPair.code === 304 || curPair.code === 302 || curPair.code === 1) {
            if (curPair.val && !/^LEADER/i.test(curPair.val)) {
              text = text ? `${text} ${curPair.val}` : curPair.val;
            }
          } else if (curPair.code === 10) {
            const nx = Number(curPair.val);
            if (Number.isFinite(nx)) pendingX = nx;
          } else if (curPair.code === 20 && pendingX !== null) {
            const ny = Number(curPair.val);
            if (Number.isFinite(ny)) vertices.push({ x: pendingX, y: ny });
            pendingX = null;
          }
          curPair = nextPair();
        }
        if (vertices.length >= 2) {
          leaders.push({
            type: 'LEADER',
            layer,
            vertices,
            text: text.trim() || undefined,
          });
        }
        continue;
      }

      if (entType === 'INSERT') {
        let blockName = '';
        let layer = '0';
        let ix = 0;
        let iy = 0;
        let attribsFollow = false;
        curPair = nextPair();
        while (curPair && curPair.code !== 0) {
          if (curPair.code === 2) blockName = curPair.val;
          else if (curPair.code === 8) layer = curPair.val || '0';
          else if (curPair.code === 10) ix = Number(curPair.val) || 0;
          else if (curPair.code === 20) iy = Number(curPair.val) || 0;
          else if (curPair.code === 66) attribsFollow = Number(curPair.val) === 1;
          curPair = nextPair();
        }
        if (attribsFollow && blockName) {
          const attribs: Array<{ tag?: string; text: string; startPoint: Point2D; layer: string }> = [];
          while (curPair && curPair.code === 0 && curPair.val.toUpperCase() === 'ATTRIB') {
            let aLayer = layer;
            let aTag = '';
            let aText = '';
            let ax = ix;
            let ay = iy;
            curPair = nextPair();
            while (curPair && curPair.code !== 0) {
              if (curPair.code === 8) aLayer = curPair.val || layer;
              else if (curPair.code === 2) aTag = curPair.val;
              else if (curPair.code === 1) aText = curPair.val;
              else if (curPair.code === 10) ax = Number(curPair.val) || ix;
              else if (curPair.code === 20) ay = Number(curPair.val) || iy;
              curPair = nextPair();
            }
            if (aText.trim()) {
              attribs.push({ tag: aTag.trim() || undefined, text: aText.trim(), startPoint: { x: ax, y: ay }, layer: aLayer });
            }
          }
          if (attribs.length > 0) {
            insertAttribs.push({ blockName, x: ix, y: iy, attribs });
          }
        }
        continue;
      }
    }

    curPair = nextPair();
  }

  return { hatches, leaders, insertAttribs };
}

export function extractCadAstFromDxfString(dxfText: string): CadPreparedAst {
  const parser = new DxfParser();
  const parsed = parser.parseSync(dxfText) as unknown as CadRawDocument | null;
  if (!parsed || (!Array.isArray(parsed.entities) && !parsed.blocks)) {
    throw new Error('Could not parse DXF entities. Ensure this is a valid ASCII DXF file.');
  }

  // Supplement dxf-parser with HATCH boundaries, LEADER/MLEADER callout chains, and INSERT->ATTRIB bindings
  const supp = extractSupplementalDxfEntities(dxfText);
  const existingEntities = Array.isArray(parsed.entities) ? [...parsed.entities] : [];

  if (supp.insertAttribs.length > 0) {
    for (const ia of supp.insertAttribs) {
      const match = existingEntities.find((ent) => {
        if (String(ent.type || '').toUpperCase() !== 'INSERT') return false;
        if (String(ent.name || '') !== ia.blockName) return false;
        const pos = (ent.position || ent.insertionPoint) as { x?: number; y?: number } | undefined;
        if (!pos) return false;
        return Math.hypot((pos.x || 0) - ia.x, (pos.y || 0) - ia.y) < 0.05;
      });
      if (match) {
        const prev = Array.isArray(match.attribs) ? (match.attribs as Array<Record<string, unknown>>) : [];
        match.attribs = [...prev, ...ia.attribs];
      } else {
        for (const a of ia.attribs) {
          existingEntities.push({
            type: 'ATTRIB',
            layer: a.layer,
            tag: a.tag,
            text: a.text,
            startPoint: a.startPoint,
          });
        }
      }
    }
  }

  if (supp.hatches.length > 0 || supp.leaders.length > 0) {
    const hasNativeHatch = existingEntities.some((e) => String(e.type || '').toUpperCase() === 'HATCH');
    const hasNativeLeader = existingEntities.some((e) => /^(LEADER|MLEADER|MULTILEADER)$/i.test(String(e.type || '')));
    if (!hasNativeHatch) existingEntities.push(...supp.hatches);
    if (!hasNativeLeader) existingEntities.push(...supp.leaders);
  }

  return extractCadAstFromDocument({ ...parsed, entities: existingEntities }, 'dxf');
}

export function extractCadAstFromDocument(
  doc: CadRawDocument,
  sourceKind: 'dxf' | 'dwg' = 'dxf'
): CadPreparedAst {
  const layerColors: Record<string, string> = {};
  const layerCounts: Record<string, number> = {};
  const rawLayers = doc.tables?.layer?.layers || {};
  for (const [key, val] of Object.entries(rawLayers)) {
    const name = val?.name || key;
    layerColors[name] = aciToHex(val?.colorIndex ?? val?.color);
  }

  const blocksMap = doc.blocks || {};
  const lines: RawLineSeg[] = [];
  const arcs: RawArcEntity[] = [];
  const circles: RawCircleEntity[] = [];
  const texts: RawTextEntity[] = [];
  const closedPolys: RawClosedPoly[] = [];
  const hatches: RawHatchRegion[] = [];
  const leaders: RawLeaderEntity[] = [];
  const dimHints: RawDimHint[] = [];
  const blockInstances: RawBlockInstance[] = [];
  const blockNameSet = new Set<string>();

  let allMinX = Infinity;
  let allMinY = Infinity;
  let allMaxX = -Infinity;
  let allMaxY = -Infinity;
  let polyCounter = 0;
  let entityCount = 0;

  let northDetected = false;
  let northAngleDeg = 0;
  let northPosRaw: Point2D | undefined;
  let northDetectionDetail = 'No North symbol block found in CAD; please confirm True North on canvas.';

  const trackPt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (Math.abs(x) > 1e8 || Math.abs(y) > 1e8) return;
    if (x < allMinX) allMinX = x;
    if (x > allMaxX) allMaxX = x;
    if (y < allMinY) allMinY = y;
    if (y > allMaxY) allMaxY = y;
  };

  const getColor = (ent: Record<string, unknown>, layer: string): string => {
    const ci = typeof ent.colorIndex === 'number' ? ent.colorIndex : undefined;
    if (ci && ci > 0 && ci < 256) return aciToHex(ci);
    return layerColors[layer] || '#1F2933';
  };

  const bumpLayer = (layer: string) => {
    layerCounts[layer] = (layerCounts[layer] || 0) + 1;
  };

  const polygonShoelaceArea = (pts: Point2D[]): number => {
    if (pts.length < 3) return 0;
    let sum = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) * 0.5;
  };

  const trackBlockPt = (bs: RawBlockInstance | undefined, wx: number, wy: number) => {
    if (!bs) return;
    bs.minX = Math.min(bs.minX, wx);
    bs.maxX = Math.max(bs.maxX, wx);
    bs.minY = Math.min(bs.minY, wy);
    bs.maxY = Math.max(bs.maxY, wy);
    const dx = wx - bs.x;
    const dy = wy - bs.y;
    const c = Math.cos(-bs.worldRotRad);
    const s = Math.sin(-bs.worldRotRad);
    const lu = dx * c - dy * s;
    const lv = dx * s + dy * c;
    bs.localMinX = Math.min(bs.localMinX, lu);
    bs.localMaxX = Math.max(bs.localMaxX, lu);
    bs.localMinY = Math.min(bs.localMinY, lv);
    bs.localMaxY = Math.max(bs.localMaxY, lv);
  };

  const collect = (
    entities: Array<Record<string, unknown>>,
    ox: number,
    oy: number,
    sx: number,
    sy: number,
    rotDeg: number,
    depth: number,
    parentBlockId?: string,
    parentLayer?: string,
    blockStats?: RawBlockInstance
  ) => {
    if (depth > 6 || !Array.isArray(entities)) return;
    const rotRad = (rotDeg * Math.PI) / 180;
    let lastInsertInst: RawBlockInstance | undefined;

    for (const ent of entities) {
      if (!ent || typeof ent !== 'object') continue;
      if (lines.length + arcs.length + circles.length > 42000) break;
      const type = String(ent.type || '').toUpperCase();
      const rawLayer = String(ent.layer || '0');
      const layer = rawLayer === '0' && parentLayer ? parentLayer : rawLayer;
      const color = getColor(ent, layer);
      entityCount += 1;
      bumpLayer(layer);

      if (type !== 'ATTRIB') {
        lastInsertInst = undefined;
      }

      if (type === 'INSERT') {
        const blockName = String(ent.name || '');
        const pos = (ent.position || ent.insertionPoint || { x: 0, y: 0 }) as { x?: number; y?: number };
        const bSx = typeof ent.xScale === 'number' && Math.abs(ent.xScale) > 1e-6 ? ent.xScale : 1;
        const bSy = typeof ent.yScale === 'number' && Math.abs(ent.yScale) > 1e-6 ? ent.yScale : 1;
        const bRot = typeof ent.rotation === 'number' && Number.isFinite(ent.rotation) ? ent.rotation : 0;
        const worldPos = transformPoint(pos.x || 0, pos.y || 0, ox, oy, sx, sy, rotRad);

        if (blockName) blockNameSet.add(blockName);

        // North block detection
        if (/north|compass|n_arrow|north_arrow|n_sym/i.test(blockName) && !northDetected) {
          northDetected = true;
          northAngleDeg = normalizeAngle(Math.round(-(rotDeg + bRot)));
          northPosRaw = worldPos;
          northDetectionDetail = `Detected CAD North block "${blockName}" rotated ${northAngleDeg}°.`;
        }

        // Collect directly attached ATTRIB tags on the INSERT (from LibreDWG or DXF scanner)
        const instAttribs: Array<{ tag?: string; text: string; x: number; y: number }> = [];
        if (Array.isArray(ent.attribs)) {
          for (const rawAttr of ent.attribs as Array<Record<string, unknown>>) {
            const cleaned = cleanCadText(String(rawAttr.text || rawAttr.value || ''));
            if (!cleaned) continue;
            const aPosRaw = (rawAttr.startPoint || rawAttr.position || pos) as { x?: number; y?: number };
            const aWorld = transformPoint(aPosRaw.x || 0, aPosRaw.y || 0, ox, oy, sx, sy, rotRad);
            instAttribs.push({
              tag: String(rawAttr.tag || '').trim() || undefined,
              text: cleaned,
              x: aWorld.x,
              y: aWorld.y,
            });
            trackPt(aWorld.x, aWorld.y);
            texts.push({
              text: cleaned,
              x: aWorld.x,
              y: aWorld.y,
              layer: String(rawAttr.layer || layer),
              tag: String(rawAttr.tag || '').trim() || undefined,
              isAttrib: true,
            });
          }
        }

        const blockDef = blocksMap[blockName];
        if (blockDef?.entities && blockDef.entities.length > 0 && depth < 5) {
          const baseOffX = blockDef.position?.x || 0;
          const baseOffY = blockDef.position?.y || 0;
          const nextSx = sx * bSx;
          const nextSy = sy * bSy;
          const nextRotDeg = rotDeg + bRot;
          const nextRotRad = (nextRotDeg * Math.PI) / 180;
          const rotBase = transformPoint(baseOffX, baseOffY, 0, 0, nextSx, nextSy, nextRotRad);

          // Track sub-blocks up to depth 3 so doors, windows, columns & furniture nested inside XREFs are preserved!
          const trackOwnInstance = depth <= 3;
          const instId = trackOwnInstance ? `blk_${blockInstances.length}_${depth}` : parentBlockId;
          const inst: RawBlockInstance | undefined = trackOwnInstance
            ? {
                id: instId!,
                blockName,
                layer,
                depth,
                x: worldPos.x,
                y: worldPos.y,
                rotationDeg: normalizeAngle(Math.round(-nextRotDeg)),
                scaleX: Math.abs(nextSx),
                scaleY: Math.abs(nextSy),
                minX: Infinity,
                minY: Infinity,
                maxX: -Infinity,
                maxY: -Infinity,
                localMinX: Infinity,
                localMinY: Infinity,
                localMaxX: -Infinity,
                localMaxY: -Infinity,
                worldRotRad: nextRotRad,
                lineCount: 0,
                circleCount: 0,
                arcCount: 0,
                closedRectCount: 0,
                doorSwingArcs: [],
                parallelLineRuns: 0,
                hasDiagonalCross: false,
                attribs: instAttribs.length > 0 ? instAttribs : undefined,
              }
            : blockStats;

          collect(
            blockDef.entities,
            worldPos.x - rotBase.x,
            worldPos.y - rotBase.y,
            nextSx,
            nextSy,
            nextRotDeg,
            depth + 1,
            instId,
            layer,
            inst
          );

          if (trackOwnInstance && inst && Number.isFinite(inst.minX) && Number.isFinite(inst.maxX)) {
            blockInstances.push(inst);
            lastInsertInst = inst;
            // Propagate child bounds up to parent blockStats (both world AABB and parent's oriented local frame)
            if (depth > 0 && blockStats) {
              blockStats.minX = Math.min(blockStats.minX, inst.minX);
              blockStats.maxX = Math.max(blockStats.maxX, inst.maxX);
              blockStats.minY = Math.min(blockStats.minY, inst.minY);
              blockStats.maxY = Math.max(blockStats.maxY, inst.maxY);
              // Map child's 4 oriented corners into parent's oriented local frame
              const childCorners = Number.isFinite(inst.localMinX)
                ? [
                    { u: inst.localMinX, v: inst.localMinY },
                    { u: inst.localMaxX, v: inst.localMinY },
                    { u: inst.localMaxX, v: inst.localMaxY },
                    { u: inst.localMinX, v: inst.localMaxY },
                  ]
                : [];
              const cc = Math.cos(inst.worldRotRad);
              const cs = Math.sin(inst.worldRotRad);
              const pc = Math.cos(-blockStats.worldRotRad);
              const ps = Math.sin(-blockStats.worldRotRad);
              for (const corner of childCorners) {
                const wx = inst.x + corner.u * cc - corner.v * cs;
                const wy = inst.y + corner.u * cs + corner.v * cc;
                const dx = wx - blockStats.x;
                const dy = wy - blockStats.y;
                const lu = dx * pc - dy * ps;
                const lv = dx * ps + dy * pc;
                blockStats.localMinX = Math.min(blockStats.localMinX, lu);
                blockStats.localMaxX = Math.max(blockStats.localMaxX, lu);
                blockStats.localMinY = Math.min(blockStats.localMinY, lv);
                blockStats.localMaxY = Math.max(blockStats.localMaxY, lv);
              }
              blockStats.lineCount += inst.lineCount;
              blockStats.circleCount += inst.circleCount;
              blockStats.arcCount += inst.arcCount;
              blockStats.closedRectCount += inst.closedRectCount;
              if (inst.hasDiagonalCross) blockStats.hasDiagonalCross = true;
            }
          }
        }
      } else if (type === 'HATCH') {
        const rawLoops =
          (Array.isArray(ent.boundaryLoops) ? (ent.boundaryLoops as Array<Array<{ x: number; y: number }>>) : null) ||
          [];
        const patternName = String(ent.patternName || 'SOLID');
        const solid = Boolean(ent.solid || /^solid$/i.test(patternName));

        for (const rawPts of rawLoops) {
          if (!Array.isArray(rawPts) || rawPts.length < 3) continue;
          const pts = rawPts.map((p) => transformPoint(p.x, p.y, ox, oy, sx, sy, rotRad));
          let hMinX = Infinity, hMinY = Infinity, hMaxX = -Infinity, hMaxY = -Infinity;
          for (const p of pts) {
            trackPt(p.x, p.y);
            if (p.x < hMinX) hMinX = p.x;
            if (p.x > hMaxX) hMaxX = p.x;
            if (p.y < hMinY) hMinY = p.y;
            if (p.y > hMaxY) hMaxY = p.y;
          }
          const area = polygonShoelaceArea(pts);
          if (hMaxX > hMinX && hMaxY > hMinY && area > 1e-4) {
            hatches.push({
              pts,
              minX: hMinX,
              minY: hMinY,
              maxX: hMaxX,
              maxY: hMaxY,
              area,
              patternName,
              solid,
              layer,
              fromBlockId: parentBlockId,
            });
            if (blockStats) {
              for (const p of pts) trackBlockPt(blockStats, p.x, p.y);
              blockStats.closedRectCount += 1;
            }
          }
        }
      } else if (type === 'LEADER' || type === 'MLEADER' || type === 'MULTILEADER') {
        const rawVerts = (ent.vertices || ent.points || []) as Array<{ x: number; y: number }>;
        if (rawVerts.length >= 2) {
          const vertices = rawVerts.map((v) => transformPoint(v.x, v.y, ox, oy, sx, sy, rotRad));
          for (const v of vertices) trackPt(v.x, v.y);
          const lText = ent.text ? cleanCadText(String(ent.text)) : undefined;
          leaders.push({ vertices, text: lText || undefined, layer });
          if (lText) {
            const tail = vertices[vertices.length - 1];
            texts.push({ text: lText, x: tail.x, y: tail.y, layer });
          }
        }
      } else if (type === 'LINE') {
        const verts = (ent.vertices || []) as Array<{ x: number; y: number }>;
        let p0: Point2D | undefined;
        let p1: Point2D | undefined;
        if (verts.length >= 2) {
          p0 = transformPoint(verts[0].x, verts[0].y, ox, oy, sx, sy, rotRad);
          p1 = transformPoint(verts[1].x, verts[1].y, ox, oy, sx, sy, rotRad);
        } else if (ent.startPoint && ent.endPoint) {
          const sp = ent.startPoint as { x: number; y: number };
          const ep = ent.endPoint as { x: number; y: number };
          p0 = transformPoint(sp.x, sp.y, ox, oy, sx, sy, rotRad);
          p1 = transformPoint(ep.x, ep.y, ox, oy, sx, sy, rotRad);
        }
        if (p0 && p1 && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1e-5) {
          trackPt(p0.x, p0.y);
          trackPt(p1.x, p1.y);
          lines.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, layer, color, fromBlockId: parentBlockId });
          if (blockStats) {
            blockStats.lineCount += 1;
            trackBlockPt(blockStats, p0.x, p0.y);
            trackBlockPt(blockStats, p1.x, p1.y);
            const ang = Math.abs(Math.atan2(p1.y - p0.y, p1.x - p0.x) * (180 / Math.PI)) % 90;
            if (ang > 20 && ang < 70) blockStats.hasDiagonalCross = true;
          }
        }
      } else if (type === 'LWPOLYLINE' || type === 'POLYLINE' || type === 'POLYLINE2D') {
        const verts = (ent.vertices || []) as Array<{ x: number; y: number; bulge?: number }>;
        if (verts.length >= 2) {
          const basePts = verts.map((v) => transformPoint(v.x, v.y, ox, oy, sx, sy, rotRad));
          const closed =
            Boolean(ent.shape) ||
            Boolean(typeof ent.flag === 'number' && (ent.flag & 1) === 1) ||
            (basePts.length >= 3 &&
              Math.hypot(basePts[0].x - basePts[basePts.length - 1].x, basePts[0].y - basePts[basePts.length - 1].y) < 0.05);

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
              const tess = tessellateBulge(pA, pB, bulge);
              for (const tp of tess.pts) {
                pts.push(tp);
                trackPt(tp.x, tp.y);
              }
              if (tess.arc) {
                arcs.push({ ...tess.arc, layer, color, fromBlockId: parentBlockId });
                if (blockStats) {
                  blockStats.arcCount += 1;
                  let sw = tess.arc.endAngle - tess.arc.startAngle;
                  while (sw < 0) sw += Math.PI * 2;
                  while (sw > Math.PI * 2) sw -= Math.PI * 2;
                  const swDeg = (sw * 180) / Math.PI;
                  if (swDeg >= 55 && swDeg <= 130) {
                    blockStats.doorSwingArcs.push({ cx: tess.arc.cx, cy: tess.arc.cy, r: tess.arc.r, sweepDeg: swDeg });
                  }
                }
              }
            } else {
              pts.push(pB);
              trackPt(pB.x, pB.y);
            }
          }

          let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
          for (const p of pts) {
            if (p.x < pMinX) pMinX = p.x;
            if (p.x > pMaxX) pMaxX = p.x;
            if (p.y < pMinY) pMinY = p.y;
            if (p.y > pMaxY) pMaxY = p.y;
          }

          const pid = closed && pts.length >= 4 ? ++polyCounter : undefined;
          for (let k = 0; k < pts.length - 1; k++) {
            const a = pts[k];
            const b = pts[k + 1];
            if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-5) {
              lines.push({
                x1: a.x,
                y1: a.y,
                x2: b.x,
                y2: b.y,
                layer,
                color,
                fromBlockId: parentBlockId,
                closedPolyId: pid,
              });
            }
          }

          if (pid && pMaxX > pMinX && pMaxY > pMinY) {
            closedPolys.push({
              id: pid,
              pts,
              minX: pMinX,
              minY: pMinY,
              maxX: pMaxX,
              maxY: pMaxY,
              area: polygonShoelaceArea(pts) || (pMaxX - pMinX) * (pMaxY - pMinY),
              layer,
              fromBlockId: parentBlockId,
            });
          }

          if (blockStats) {
            blockStats.lineCount += Math.max(0, pts.length - 1);
            if (closed && pts.length >= 4 && pts.length <= 7) blockStats.closedRectCount += 1;
            for (const p of pts) trackBlockPt(blockStats, p.x, p.y);
          }
        }
      } else if (type === 'CIRCLE') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const rawR = typeof ent.radius === 'number' ? ent.radius : 0;
        const absSx = Math.abs(sx);
        const absSy = Math.abs(sy);
        if (center && typeof center.x === 'number' && typeof center.y === 'number' && rawR > 1e-5) {
          if (Math.abs(absSx - absSy) > 1e-3 * Math.max(absSx, absSy)) {
            // Non-uniformly scaled INSERT block: tessellate circle accurately as ellipse
            const steps = 20;
            let prev: Point2D | null = null;
            for (let s = 0; s <= steps; s++) {
              const t = (Math.PI * 2 * s) / steps;
              const wp = transformPoint(
                center.x + rawR * Math.cos(t),
                center.y + rawR * Math.sin(t),
                ox,
                oy,
                sx,
                sy,
                rotRad
              );
              trackPt(wp.x, wp.y);
              if (prev) lines.push({ x1: prev.x, y1: prev.y, x2: wp.x, y2: wp.y, layer, color, fromBlockId: parentBlockId });
              prev = wp;
              if (blockStats) trackBlockPt(blockStats, wp.x, wp.y);
            }
            if (blockStats) blockStats.circleCount += 1;
          } else {
            const r = rawR * absSx;
            const c = transformPoint(center.x, center.y, ox, oy, sx, sy, rotRad);
            trackPt(c.x - r, c.y - r);
            trackPt(c.x + r, c.y + r);
            circles.push({ cx: c.x, cy: c.y, r, layer, color, fromBlockId: parentBlockId });
            if (blockStats) {
              blockStats.circleCount += 1;
              trackBlockPt(blockStats, c.x - r, c.y - r);
              trackBlockPt(blockStats, c.x + r, c.y - r);
              trackBlockPt(blockStats, c.x + r, c.y + r);
              trackBlockPt(blockStats, c.x - r, c.y + r);
            }
          }
        }
      } else if (type === 'ARC') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const rawR = typeof ent.radius === 'number' ? ent.radius : 0;
        const absSx = Math.abs(sx);
        const absSy = Math.abs(sy);
        if (center && typeof center.x === 'number' && typeof center.y === 'number' && rawR > 1e-5) {
          const rawSa = typeof ent.startAngle === 'number' ? ent.startAngle : 0;
          const rawEa = typeof ent.endAngle === 'number' ? ent.endAngle : Math.PI / 2;
          if (Math.abs(absSx - absSy) > 1e-3 * Math.max(absSx, absSy)) {
            let sweep = rawEa - rawSa;
            while (sweep < 0) sweep += Math.PI * 2;
            const steps = Math.max(8, Math.min(20, Math.ceil((sweep / Math.PI) * 10)));
            let prev: Point2D | null = null;
            for (let s = 0; s <= steps; s++) {
              const t = rawSa + (sweep * s) / steps;
              const wp = transformPoint(
                center.x + rawR * Math.cos(t),
                center.y + rawR * Math.sin(t),
                ox,
                oy,
                sx,
                sy,
                rotRad
              );
              trackPt(wp.x, wp.y);
              if (prev) lines.push({ x1: prev.x, y1: prev.y, x2: wp.x, y2: wp.y, layer, color, fromBlockId: parentBlockId });
              prev = wp;
              if (blockStats) trackBlockPt(blockStats, wp.x, wp.y);
            }
            if (blockStats) blockStats.arcCount += 1;
          } else {
            const r = rawR * absSx;
            const c = transformPoint(center.x, center.y, ox, oy, sx, sy, rotRad);
            // Handle mirrored INSERT transforms cleanly
            let sa = rawSa + rotRad;
            let ea = rawEa + rotRad;
            if (sx * sy < 0) {
              const flippedSa = (sx < 0 ? Math.PI - rawEa : -rawEa) + rotRad;
              const flippedEa = (sx < 0 ? Math.PI - rawSa : -rawSa) + rotRad;
              sa = flippedSa;
              ea = flippedEa;
            }
            let sw = ea - sa;
            while (sw < 0) sw += Math.PI * 2;
            while (sw > Math.PI * 2) sw -= Math.PI * 2;
            // Track exact arc endpoints & cardinal extrema instead of full circle box
            const arcPts: Point2D[] = [
              { x: c.x + r * Math.cos(sa), y: c.y + r * Math.sin(sa) },
              { x: c.x + r * Math.cos(ea), y: c.y + r * Math.sin(ea) },
            ];
            for (const ang of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
              let diff = ang - sa;
              while (diff < 0) diff += Math.PI * 2;
              if (diff <= sw) arcPts.push({ x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) });
            }
            for (const ap of arcPts) {
              trackPt(ap.x, ap.y);
              if (blockStats) trackBlockPt(blockStats, ap.x, ap.y);
            }
            arcs.push({ cx: c.x, cy: c.y, r, startAngle: sa, endAngle: ea, layer, color, fromBlockId: parentBlockId });
            if (blockStats) {
              blockStats.arcCount += 1;
              const swDeg = (sw * 180) / Math.PI;
              if (swDeg >= 55 && swDeg <= 130) {
                blockStats.doorSwingArcs.push({ cx: c.x, cy: c.y, r, sweepDeg: swDeg });
              }
            }
          }
        }
      } else if (type === 'ELLIPSE') {
        const center = ent.center as { x?: number; y?: number } | undefined;
        const major = ent.majorAxisEndPoint as { x?: number; y?: number } | undefined;
        const ratio = typeof ent.axisRatio === 'number' && ent.axisRatio > 0 ? ent.axisRatio : 1;
        if (center && major && typeof center.x === 'number' && typeof center.y === 'number') {
          const aLen = Math.hypot(major.x || 0, major.y || 0);
          const bLen = aLen * ratio;
          const phi = Math.atan2(major.y || 0, major.x || 0);
          const sa = typeof ent.startAngle === 'number' ? ent.startAngle : 0;
          const ea = typeof ent.endAngle === 'number' ? ent.endAngle : Math.PI * 2;
          const span = ea > sa ? ea - sa : Math.PI * 2;
          const steps = 14;
          let prev: Point2D | null = null;
          for (let s = 0; s <= steps; s++) {
            const t = sa + (span * s) / steps;
            const lx = center.x + aLen * Math.cos(t) * Math.cos(phi) - bLen * Math.sin(t) * Math.sin(phi);
            const ly = center.y + aLen * Math.cos(t) * Math.sin(phi) + bLen * Math.sin(t) * Math.cos(phi);
            const wp = transformPoint(lx, ly, ox, oy, sx, sy, rotRad);
            trackPt(wp.x, wp.y);
            if (prev) {
              lines.push({ x1: prev.x, y1: prev.y, x2: wp.x, y2: wp.y, layer, color, fromBlockId: parentBlockId });
            }
            prev = wp;
            if (blockStats) trackBlockPt(blockStats, wp.x, wp.y);
          }
          if (blockStats) blockStats.circleCount += 1;
        }
      } else if (type === 'SPLINE') {
        const ctrl = (ent.controlPoints || ent.fitPoints || []) as Array<{ x: number; y: number }>;
        if (ctrl.length >= 2) {
          let prev: Point2D | null = null;
          for (const v of ctrl) {
            const wp = transformPoint(v.x, v.y, ox, oy, sx, sy, rotRad);
            trackPt(wp.x, wp.y);
            if (prev) lines.push({ x1: prev.x, y1: prev.y, x2: wp.x, y2: wp.y, layer, color, fromBlockId: parentBlockId });
            prev = wp;
          }
        }
      } else if (type === 'SOLID' || type === '3DFACE') {
        const ptsRaw = (ent.points || ent.vertices || []) as Array<{ x: number; y: number }>;
        if (ptsRaw.length >= 3) {
          const pts = ptsRaw.map((v) => transformPoint(v.x, v.y, ox, oy, sx, sy, rotRad));
          let sMinX = Infinity, sMinY = Infinity, sMaxX = -Infinity, sMaxY = -Infinity;
          for (let k = 0; k < pts.length; k++) {
            const a = pts[k];
            const b = pts[(k + 1) % pts.length];
            trackPt(a.x, a.y);
            sMinX = Math.min(sMinX, a.x);
            sMaxX = Math.max(sMaxX, a.x);
            sMinY = Math.min(sMinY, a.y);
            sMaxY = Math.max(sMaxY, a.y);
            lines.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, layer, color, fromBlockId: parentBlockId });
          }
          const area = polygonShoelaceArea(pts);
          if (area > 1e-4 && sMaxX > sMinX && sMaxY > sMinY) {
            hatches.push({
              pts,
              minX: sMinX,
              minY: sMinY,
              maxX: sMaxX,
              maxY: sMaxY,
              area,
              patternName: 'SOLID',
              solid: true,
              layer,
              fromBlockId: parentBlockId,
            });
          }
        }
      } else if (type === 'DIMENSION') {
        const p1 = ent.linearOrAngularPoint1 as { x?: number; y?: number } | undefined;
        const p2 = ent.linearOrAngularPoint2 as { x?: number; y?: number } | undefined;
        const mid = ent.middleOfText as { x?: number; y?: number } | undefined;
        const dimTxt = String(ent.text || '').trim();
        if (p1 && p2 && typeof p1.x === 'number' && typeof p1.y === 'number' && typeof p2.x === 'number' && typeof p2.y === 'number') {
          const wp1 = transformPoint(p1.x, p1.y, ox, oy, sx, sy, rotRad);
          const wp2 = transformPoint(p2.x, p2.y, ox, oy, sx, sy, rotRad);
          const spanRaw = Math.hypot(wp2.x - wp1.x, wp2.y - wp1.y);
          const parsedDim = parseDimensionStatedFt(dimTxt);
          if (spanRaw > 0.01 && dimHints.length < 120) {
            dimHints.push({ spanRaw, statedValueFt: parsedDim?.ft, unitHint: parsedDim?.unit });
          }
        }
        if (dimTxt && dimTxt !== '<>' && mid && typeof mid.x === 'number' && typeof mid.y === 'number') {
          const mp = transformPoint(mid.x, mid.y, ox, oy, sx, sy, rotRad);
          trackPt(mp.x, mp.y);
          texts.push({ text: cleanCadText(dimTxt).slice(0, 32), x: mp.x, y: mp.y, layer });
        }
      } else if (type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB' || type === 'ATTDEF') {
        const rawText = String(ent.text || ent.value || '');
        const cleaned = cleanCadText(rawText);
        const pos = (ent.startPoint || ent.position || ent.insertionPoint) as { x?: number; y?: number } | undefined;
        if (cleaned && pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
          const p = transformPoint(pos.x, pos.y, ox, oy, sx, sy, rotRad);
          trackPt(p.x, p.y);
          const tagStr = String(ent.tag || '').trim() || undefined;
          const isAttrib = type === 'ATTRIB' || type === 'ATTDEF';
          texts.push({
            text: cleaned,
            x: p.x,
            y: p.y,
            layer,
            tag: tagStr,
            fromBlockId: parentBlockId || (isAttrib ? lastInsertInst?.id : undefined),
            isAttrib,
            height: typeof ent.textHeight === 'number' ? ent.textHeight * Math.abs(sy) : undefined,
            rotation: typeof ent.rotation === 'number' ? ent.rotation : undefined,
          });
          // Also attach trailing ATTRIBs to the immediately preceding INSERT block instance
          if (type === 'ATTRIB' && lastInsertInst) {
            if (!lastInsertInst.attribs) lastInsertInst.attribs = [];
            if (!lastInsertInst.attribs.some((a) => a.text === cleaned && Math.hypot(a.x - p.x, a.y - p.y) < 0.05)) {
              lastInsertInst.attribs.push({ tag: tagStr, text: cleaned, x: p.x, y: p.y });
            }
          }
          if (blockStats && (type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB')) {
            if (!blockStats.attribs) blockStats.attribs = [];
            blockStats.attribs.push({ tag: tagStr, text: cleaned, x: p.x, y: p.y });
          }
          if (/^n$|^north$|^true\s*north$/i.test(cleaned) && !northDetected) {
            northDetected = true;
            northPosRaw = p;
            northAngleDeg = normalizeAngle(Math.round(-(typeof ent.rotation === 'number' ? ent.rotation : 0)));
            northDetectionDetail = `Detected CAD North annotation "${cleaned}" (${northAngleDeg}°).`;
          }
        }
      }
    }
  };

  collect(doc.entities || [], 0, 0, 1, 1, 0, 0);

  if (!Number.isFinite(allMinX) || !Number.isFinite(allMaxX)) {
    throw new Error('No drawable geometric extents were found in this CAD file.');
  }

  const headerObj = (doc.header || {}) as Record<string, unknown>;
  const headerInsUnits = Number(headerObj.$INSUNITS ?? headerObj.INSUNITS ?? 0);

  return {
    sourceKind,
    headerInsUnits,
    layerColors,
    layerCounts,
    lines,
    arcs,
    circles,
    texts,
    closedPolys,
    hatches,
    leaders,
    dimHints,
    blockInstances,
    blockNames: Array.from(blockNameSet).slice(0, 120),
    allMinX,
    allMinY,
    allMaxX,
    allMaxY,
    northDetected,
    northAngleDeg,
    northPosRaw,
    northDetectionDetail,
    entityCount,
  };
}

// ============================================================================
// STEP 2: MULTI-SHEET SPATIAL REGION SEGMENTER
// ============================================================================

function detectSheetRegions(
  ast: CadPreparedAst,
  layerRoleMap: Record<string, CadLayerRole>
): CadSheetRegion[] {
  const fullSpanX = Math.max(0.01, ast.allMaxX - ast.allMinX);
  const fullSpanY = Math.max(0.01, ast.allMaxY - ast.allMinY);

  // Filter out giant outer sheet borders (> 82% of full span) so islands separate cleanly
  const activeLines = ast.lines.filter((l) => {
    if (layerRoleMap[l.layer] === 'ignore') return false;
    const dx = Math.abs(l.x2 - l.x1);
    const dy = Math.abs(l.y2 - l.y1);
    return dx < fullSpanX * 0.82 && dy < fullSpanY * 0.82;
  });

  if (activeLines.length < 30) {
    return [
      {
        id: 'region_0',
        label: 'Main Floor Plan',
        kind: 'floor_plan',
        selected: true,
        boundsRaw: { minX: ast.allMinX, minY: ast.allMinY, maxX: ast.allMaxX, maxY: ast.allMaxY },
        boundsNorm: { xPct: 0, yPct: 0, wPct: 100, hPct: 100 },
        entityCount: ast.entityCount,
        roomHintCount: ast.texts.filter((t) => isLikelyRoomText(t.text)).length,
        reason: 'Single unified drawing region',
      },
    ];
  }

  // 140x140 occupancy grid to find spatially separated sheets (Plans vs Elevations vs Sections vs Schedules)
  const GW = 140;
  const GH = 140;
  const grid = new Uint8Array(GW * GH);
  const toGX = (x: number) => Math.max(0, Math.min(GW - 1, Math.floor(((x - ast.allMinX) / fullSpanX) * (GW - 1))));
  const toGY = (y: number) => Math.max(0, Math.min(GH - 1, Math.floor(((ast.allMaxY - y) / fullSpanY) * (GH - 1))));

  for (const l of activeLines) {
    const gx0 = toGX(l.x1);
    const gy0 = toGY(l.y1);
    const gx1 = toGX(l.x2);
    const gy1 = toGY(l.y2);
    const steps = Math.max(1, Math.min(40, Math.max(Math.abs(gx1 - gx0), Math.abs(gy1 - gy0))));
    for (let s = 0; s <= steps; s++) {
      const gx = Math.round(gx0 + ((gx1 - gx0) * s) / steps);
      const gy = Math.round(gy0 + ((gy1 - gy0) * s) / steps);
      grid[gy * GW + gx] = 1;
    }
  }

  // Rasterize lines, arcs & circles so door swings connect adjacent walls inside the same floor plan
  for (const a of ast.arcs) {
    if (layerRoleMap[a.layer] === 'ignore') continue;
    const gx = toGX(a.cx);
    const gy = toGY(a.cy);
    grid[gy * GW + gx] = 1;
  }

  // Dilate by 4 cells to bridge door/window gaps within the same drawing while preserving inter-sheet gutters
  const dilated = new Uint8Array(GW * GH);
  const dilR = 4;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (!grid[y * GW + x]) continue;
      for (let dy = -dilR; dy <= dilR; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= GH) continue;
        for (let dx = -dilR; dx <= dilR; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= GW) continue;
          dilated[ny * GW + nx] = 1;
        }
      }
    }
  }

  // Connected components
  const visited = new Uint8Array(GW * GH);
  const rawIslands: Array<{ minGX: number; maxGX: number; minGY: number; maxGY: number; cells: number }> = [];
  const queue = new Int32Array(GW * GH);

  for (let i = 0; i < GW * GH; i++) {
    if (!dilated[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    let minGX = GW, maxGX = 0, minGY = GH, maxGY = 0, cells = 0;
    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % GW;
      const cy = (curr - cx) / GW;
      cells++;
      if (cx < minGX) minGX = cx;
      if (cx > maxGX) maxGX = cx;
      if (cy < minGY) minGY = cy;
      if (cy > maxGY) maxGY = cy;
      const nbrs = [
        cx > 0 ? curr - 1 : -1,
        cx < GW - 1 ? curr + 1 : -1,
        cy > 0 ? curr - GW : -1,
        cy < GH - 1 ? curr + GW : -1,
      ];
      for (const n of nbrs) {
        if (n >= 0 && dilated[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    if (cells >= 18) {
      rawIslands.push({ minGX, maxGX, minGY, maxGY, cells });
    }
  }

  // Merge closely adjacent sub-islands belonging to the same floor plan (gutter < 6% of grid)
  let merged = true;
  while (merged && rawIslands.length > 1) {
    merged = false;
    for (let i = 0; i < rawIslands.length && !merged; i++) {
      for (let j = i + 1; j < rawIslands.length && !merged; j++) {
        const a = rawIslands[i];
        const b = rawIslands[j];
        const gapX = Math.max(0, b.minGX - a.maxGX, a.minGX - b.maxGX);
        const gapY = Math.max(0, b.minGY - a.maxGY, a.minGY - b.maxGY);
        if (gapX <= 7 && gapY <= 7) {
          a.minGX = Math.min(a.minGX, b.minGX);
          a.maxGX = Math.max(a.maxGX, b.maxGX);
          a.minGY = Math.min(a.minGY, b.minGY);
          a.maxGY = Math.max(a.maxGY, b.maxGY);
          a.cells += b.cells;
          rawIslands.splice(j, 1);
          merged = true;
        }
      }
    }
  }

  const computeActiveBounds = () => {
    if (activeLines.length === 0) {
      return { minX: ast.allMinX, minY: ast.allMinY, maxX: ast.allMaxX, maxY: ast.allMaxY };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const l of activeLines) {
      if (l.x1 < minX) minX = l.x1;
      if (l.x2 < minX) minX = l.x2;
      if (l.x1 > maxX) maxX = l.x1;
      if (l.x2 > maxX) maxX = l.x2;
      if (l.y1 < minY) minY = l.y1;
      if (l.y2 < minY) minY = l.y2;
      if (l.y1 > maxY) maxY = l.y1;
      if (l.y2 > maxY) maxY = l.y2;
    }
    return Number.isFinite(minX) && maxX > minX && maxY > minY
      ? { minX, minY, maxX, maxY }
      : { minX: ast.allMinX, minY: ast.allMinY, maxX: ast.allMaxX, maxY: ast.allMaxY };
  };

  if (rawIslands.length <= 1) {
    const tight = computeActiveBounds();
    return [
      {
        id: 'region_0',
        label: 'Main Floor Plan',
        kind: 'floor_plan',
        selected: true,
        boundsRaw: tight,
        boundsNorm: {
          xPct: Number((((tight.minX - ast.allMinX) / fullSpanX) * 100).toFixed(1)),
          yPct: Number((((ast.allMaxY - tight.maxY) / fullSpanY) * 100).toFixed(1)),
          wPct: Number((((tight.maxX - tight.minX) / fullSpanX) * 100).toFixed(1)),
          hPct: Number((((tight.maxY - tight.minY) / fullSpanY) * 100).toFixed(1)),
        },
        entityCount: activeLines.length,
        roomHintCount: ast.texts.filter((t) => layerRoleMap[t.layer] !== 'ignore' && isLikelyRoomText(t.text)).length,
        reason: 'Single unified drawing region',
      },
    ];
  }

  // Classify each spatial island
  const regions: CadSheetRegion[] = rawIslands.slice(0, 12).map((isl, idx) => {
    const padGX = 1;
    const minX = ast.allMinX + (Math.max(0, isl.minGX - padGX) / (GW - 1)) * fullSpanX;
    const maxX = ast.allMinX + (Math.min(GW - 1, isl.maxGX + padGX) / (GW - 1)) * fullSpanX;
    const maxY = ast.allMaxY - (Math.max(0, isl.minGY - padGX) / (GH - 1)) * fullSpanY;
    const minY = ast.allMaxY - (Math.min(GH - 1, isl.maxGY + padGX) / (GH - 1)) * fullSpanY;

    const rW = Math.max(0.01, maxX - minX);
    const rH = Math.max(0.01, maxY - minY);
    const aspect = Math.max(rW / rH, rH / rW);

    // Gather texts inside or slightly below the island (AutoCAD titles often sit just under the view!)
    const padTitleY = rH * 0.22;
    const islandTexts = ast.texts.filter(
      (t) => t.x >= minX - rW * 0.08 && t.x <= maxX + rW * 0.08 && t.y >= minY - padTitleY && t.y <= maxY + rH * 0.1
    );
    const islandLineCount = activeLines.filter(
      (l) => l.x1 >= minX && l.x1 <= maxX && l.y1 >= minY && l.y1 <= maxY
    ).length;

    const roomHintCount = islandTexts.filter((t) => isLikelyRoomText(t.text)).length;
    const joined = islandTexts.map((t) => t.text).join(' | ');

    let kind: CadSheetRegionKind = 'unknown';
    let label = `Sheet View ${idx + 1}`;
    let reason = `${islandLineCount} lines · ${roomHintCount} room cues`;

    const floorTitle = islandTexts.find((t) =>
      /(ground|first|second|third|fourth|basement|stilt|terrace|typical|level\s*\d|floor\s*plan|plan\s*at)/i.test(t.text) &&
      !/section|elevation/i.test(t.text) &&
      t.text.length <= 44
    );
    const sectionTitle = islandTexts.find((t) => /\bsection\b/i.test(t.text) && t.text.length <= 44);
    const elevationTitle = islandTexts.find((t) => /\belevation\b/i.test(t.text) && t.text.length <= 44);
    const scheduleTitle = islandTexts.find((t) => /\b(schedule|legend|general\s*notes|specifications)\b/i.test(t.text));
    const titleBlockHit = islandTexts.some((t) => /\b(drg\.?\s*no|drawn\s*by|checked\s*by|approved\s*by|rev\.?\s*no)\b/i.test(t.text));

    if (sectionTitle && roomHintCount <= 1) {
      kind = 'section';
      label = sectionTitle.text.slice(0, 36);
      reason = 'Auto-excluded vertical Section cut';
    } else if (elevationTitle && roomHintCount <= 1) {
      kind = 'elevation';
      label = elevationTitle.text.slice(0, 36);
      reason = 'Auto-excluded building Elevation';
    } else if (scheduleTitle && roomHintCount <= 1) {
      kind = 'schedule';
      label = scheduleTitle.text.slice(0, 36);
      reason = 'Auto-excluded Schedule / Legend table';
    } else if (titleBlockHit && roomHintCount === 0) {
      kind = 'title_block';
      label = 'Title Block';
      reason = 'Auto-excluded sheet title block';
    } else if (floorTitle || roomHintCount >= 2) {
      kind = 'floor_plan';
      label = floorTitle ? floorTitle.text.slice(0, 36) : `Floor Plan ${idx + 1}`;
      reason = floorTitle
        ? `Matched plan title + ${roomHintCount} room labels`
        : `${roomHintCount} interior room labels detected`;
    } else if (aspect > 4.2 && roomHintCount === 0 && !/plan/i.test(joined)) {
      kind = 'schedule';
      label = `Strip / Legend ${idx + 1}`;
      reason = 'High aspect-ratio margin strip';
    } else {
      kind = islandLineCount >= 40 ? 'floor_plan' : 'unknown';
      label = kind === 'floor_plan' ? `Drawing Plan ${idx + 1}` : `Auxiliary View ${idx + 1}`;
    }

    return {
      id: `region_${idx}`,
      label,
      kind,
      selected: kind === 'floor_plan',
      boundsRaw: { minX, minY, maxX, maxY },
      boundsNorm: {
        xPct: Number((((minX - ast.allMinX) / fullSpanX) * 100).toFixed(1)),
        yPct: Number((((ast.allMaxY - maxY) / fullSpanY) * 100).toFixed(1)),
        wPct: Number(((rW / fullSpanX) * 100).toFixed(1)),
        hPct: Number(((rH / fullSpanY) * 100).toFixed(1)),
      },
      entityCount: islandLineCount,
      roomHintCount,
      reason,
    };
  });

  // Guarantee at least one region is selected (pick the largest / highest room-count region)
  if (!regions.some((r) => r.selected) && regions.length > 0) {
    regions.sort((a, b) => b.roomHintCount - a.roomHintCount || b.entityCount - a.entityCount);
    regions[0].selected = true;
    regions[0].kind = 'floor_plan';
  }

  return regions;
}

// ============================================================================
// STEP 3: ARCHITECTURAL SCALE CALIBRATION (HEADER + DIMS + DOOR ARC INVARIANT)
// ============================================================================

function calibrateCadScale(
  ast: CadPreparedAst,
  spanX: number,
  spanY: number,
  planRoomTexts: Array<{ parsed: ReturnType<typeof parseRoomLabelAndDims> }>,
  activeArcs: RawArcEntity[],
  unitOverride?: CadUnitSystem
): { scale: number; unitSystem: CadUnitSystem; note: string } {
  if (unitOverride) {
    const unitScaleMap: Record<CadUnitSystem, number> = {
      mm: 1 / 304.8,
      cm: 1 / 30.48,
      m: 3.28084,
      in: 1 / 12,
      ft: 1,
    };
    return {
      scale: unitScaleMap[unitOverride],
      unitSystem: unitOverride,
      note: `User-selected CAD drawing units: ${unitOverride.toUpperCase()}.`,
    };
  }

  let unitsToFeet: number | null = null;
  let unitSystem: CadUnitSystem = 'ft';
  let note = 'Scaled proportionally to feet.';

  if (ast.headerInsUnits === 4) {
    unitsToFeet = 1 / 304.8;
    unitSystem = 'mm';
    note = 'CAD $INSUNITS=4 (millimeters)';
  } else if (ast.headerInsUnits === 5) {
    unitsToFeet = 1 / 30.48;
    unitSystem = 'cm';
    note = 'CAD $INSUNITS=5 (centimeters)';
  } else if (ast.headerInsUnits === 6) {
    unitsToFeet = 3.28084;
    unitSystem = 'm';
    note = 'CAD $INSUNITS=6 (meters)';
  } else if (ast.headerInsUnits === 1) {
    unitsToFeet = 1 / 12;
    unitSystem = 'in';
    note = 'CAD $INSUNITS=1 (inches)';
  } else if (ast.headerInsUnits === 2) {
    unitsToFeet = 1;
    unitSystem = 'ft';
    note = 'CAD $INSUNITS=2 (feet)';
  }

  const maxSpan = Math.max(spanX, spanY);
  const hasMmDims = planRoomTexts.some((t) => t.parsed.unitHint === 'mm');
  const hasMeterDims = planRoomTexts.some((t) => t.parsed.unitHint === 'm');

  // Override bad $INSUNITS when explicit room dims prove millimeters
  if (hasMmDims && maxSpan > 3000 && (!unitsToFeet || unitsToFeet > 0.05)) {
    unitsToFeet = 1 / 304.8;
    unitSystem = 'mm';
    note = 'Calibrated to millimeters from room dimension labels.';
  }

  // Calibrate via DIMENSION entities
  if (!unitsToFeet) {
    const dimRatios = ast.dimHints
      .filter((d) => typeof d.statedValueFt === 'number' && d.statedValueFt > 0 && d.spanRaw > 0.01)
      .map((d) => ({ ratio: (d.statedValueFt as number) / d.spanRaw, unit: d.unitHint }));
    if (dimRatios.length >= 1) {
      dimRatios.sort((a, b) => a.ratio - b.ratio);
      const med = dimRatios[Math.floor(dimRatios.length / 2)];
      const realFt = maxSpan * med.ratio;
      if (realFt >= 12 && realFt <= 320) {
        unitsToFeet = med.ratio;
        unitSystem = med.unit || 'ft';
        note = `Calibrated directly from ${dimRatios.length} CAD DIMENSION entities (${unitSystem.toUpperCase()}).`;
      }
    }
  }

  // Physical invariant: standard 90-degree door swing arc radii (typically ~2.5-3.5 ft = 750-1050mm = 30-42in = 0.75-1.05m)
  if (!unitsToFeet && activeArcs.length >= 2) {
    const swingRadii = activeArcs
      .filter((a) => {
        let sw = a.endAngle - a.startAngle;
        while (sw < 0) sw += Math.PI * 2;
        while (sw > Math.PI * 2) sw -= Math.PI * 2;
        const deg = (sw * 180) / Math.PI;
        return deg >= 70 && deg <= 115 && a.r > 0.1;
      })
      .map((a) => a.r)
      .sort((a, b) => a - b);

    if (swingRadii.length >= 2) {
      const medR = swingRadii[Math.floor(swingRadii.length / 2)];
      if (medR >= 600 && medR <= 1350 && maxSpan > 3000) {
        unitsToFeet = 1 / 304.8;
        unitSystem = 'mm';
        note = `Auto-calibrated millimeters from ${swingRadii.length} door swing arcs (median R=${Math.round(medR)}mm).`;
      } else if (medR >= 60 && medR <= 135 && maxSpan > 300) {
        unitsToFeet = 1 / 30.48;
        unitSystem = 'cm';
        note = `Auto-calibrated centimeters from ${swingRadii.length} door swing arcs (median R=${Math.round(medR)}cm).`;
      } else if (medR >= 24 && medR <= 48 && maxSpan > 220) {
        unitsToFeet = 1 / 12;
        unitSystem = 'in';
        note = `Auto-calibrated inches from ${swingRadii.length} door swing arcs (median R=${Math.round(medR)}").`;
      } else if (medR >= 0.65 && medR <= 1.35 && maxSpan >= 5 && maxSpan <= 110) {
        unitsToFeet = 3.28084;
        unitSystem = 'm';
        note = `Auto-calibrated meters from ${swingRadii.length} door swing arcs (median R=${medR.toFixed(2)}m).`;
      } else if (medR >= 2.0 && medR <= 4.2 && maxSpan >= 14 && maxSpan <= 260) {
        unitsToFeet = 1;
        unitSystem = 'ft';
        note = `Auto-calibrated feet from ${swingRadii.length} door swing arcs (median R=${medR.toFixed(1)} ft).`;
      }
    }
  }

  // Fallback by drawing extent magnitude
  if (!unitsToFeet) {
    if (hasMeterDims && maxSpan >= 5 && maxSpan <= 120) {
      unitsToFeet = 3.28084;
      unitSystem = 'm';
      note = 'Inferred meters from metric room annotations.';
    } else if (maxSpan > 5000) {
      unitsToFeet = 1 / 304.8;
      unitSystem = 'mm';
      note = 'Inferred millimeters from drawing extents (>5,000 units).';
    } else if (maxSpan > 260 && maxSpan <= 5000) {
      unitsToFeet = 1 / 12;
      unitSystem = 'in';
      note = 'Inferred inches from drawing extents.';
    } else if (maxSpan >= 6 && maxSpan <= 18) {
      unitsToFeet = 3.28084;
      unitSystem = 'm';
      note = 'Inferred meters from compact drawing extents.';
    }
  }

  let scale = 52 / maxSpan;
  if (unitsToFeet) {
    const realMaxFt = maxSpan * unitsToFeet;
    if (realMaxFt >= 12 && realMaxFt <= 280) {
      scale = unitsToFeet;
    }
  }

  return { scale, unitSystem, note };
}

// ============================================================================
// STEP 4: DOUBLE-LINE WALL PAIR DETECTOR & GAP-BRIDGED FLOOD-FILL ROOM SOLVER
// ============================================================================

interface WallSegFt {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
  horiz: boolean;
  vert: boolean;
  layer: string;
  fromBlockId?: string;
  usedAsWallPair?: boolean;
  usedAsWindow?: boolean;
  usedAsColumn?: boolean;
  usedAsDoor?: boolean;
}

interface HealedWallFace {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  angleDeg: number; // [0, 180)
  d: number; // perpendicular offset from origin
  tMin: number;
  tMax: number;
  len: number;
  layer: string;
  sourceIndices: number[];
}

function inferWallClassFromLayerName(layerName: string): { wallClass: CadWallClass; cue: string } | null {
  const clean = layerName.replace(/^[^|$]+[|$]+/g, '').trim();
  if (!clean) return null;
  if (/(?:115\s*mm|100\s*mm|4\.?5\s*(?:in|")?|half[\s_-]*brick|part(?:ition)?|drywall|gypsum|stud|thin[\s_-]*wall)/i.test(clean)) {
    return { wallClass: 'partition_4_5in', cue: clean };
  }
  if (/(?:150\s*mm|6\s*(?:in|")|block[\s_-]*wall|inner[\s_-]*wall|int(?:erior)?[\s_-]*wall|wall[\s_-]*int)/i.test(clean)) {
    return { wallClass: 'interior_6in', cue: clean };
  }
  if (/(?:230\s*mm|225\s*mm|250\s*mm|9\s*(?:in|")|ext(?:erior)?|outer|perim(?:eter)?|envelope|facade|load[\s_-]*bear)/i.test(clean)) {
    return { wallClass: 'exterior_9in', cue: clean };
  }
  return null;
}

function classifyWallThicknessByPreset(
  measuredIn: number,
  isPerimeter: boolean,
  preset: CadWallThicknessPreset,
  layerName = '',
  hasMeasuredPair = true,
  layerClassOverride?: CadWallClass
): {
  thicknessIn: number;
  kind: 'exterior' | 'interior';
  wallClass: CadWallClass;
  classificationReason: string;
} {
  // 1. Explicit layer-wide user override during pre-import mapping
  if (layerClassOverride) {
    if (layerClassOverride === 'exterior_9in') {
      return {
        thicknessIn: preset === 'measured' && hasMeasuredPair ? Math.max(3, Math.round(measuredIn * 2) / 2) : 9,
        kind: 'exterior',
        wallClass: 'exterior_9in',
        classificationReason: `Layer mapped (${layerName}) · 9"`,
      };
    }
    if (layerClassOverride === 'partition_4_5in') {
      return {
        thicknessIn: preset === 'measured' && hasMeasuredPair ? Math.max(3, Math.round(measuredIn * 2) / 2) : 4.5,
        kind: 'interior',
        wallClass: 'partition_4_5in',
        classificationReason: `Layer mapped (${layerName}) · 4.5"`,
      };
    }
    return {
      thicknessIn: preset === 'measured' && hasMeasuredPair ? Math.max(3, Math.round(measuredIn * 2) / 2) : 6,
      kind: 'interior',
      wallClass: 'interior_6in',
      classificationReason: `Layer mapped (${layerName}) · 6"`,
    };
  }

  const layerCue = inferWallClassFromLayerName(layerName);

  // 2. Determine 3-tier architectural class from measured CAD width + ray-cast perimeter + layer naming cue
  //    - Exterior 9" (230mm / 8"-14"): perimeter wall (unless explicitly drawn as thin <= 5.1" partition on a partition layer) OR measured >= 7.4"
  //    - Interior 4.5" (100-115mm / 3"-5.15"): interior wall with measured <= 5.15", OR explicit 4.5"/partition layer cue when measured <= 5.4"
  //    - Interior 6" (150mm / 5.2"-7.35"): interior wall with measured 5.2"-7.35" (or single-line interior wall in standard_9_6)
  let wallClass: CadWallClass;
  let reason: string;

  if (hasMeasuredPair && measuredIn >= 7.4) {
    wallClass = 'exterior_9in';
    reason = isPerimeter
      ? `Perimeter · ${measuredIn.toFixed(1)}" CAD`
      : layerCue?.wallClass === 'exterior_9in'
      ? `Layer cue (${layerCue.cue}) · ${measuredIn.toFixed(1)}" CAD`
      : `Thick structural · ${measuredIn.toFixed(1)}" CAD`;
  } else if (hasMeasuredPair && measuredIn > 0 && measuredIn <= 5.15) {
    if (isPerimeter && layerCue?.wallClass === 'exterior_9in') {
      wallClass = 'exterior_9in';
      reason = `Perimeter + layer (${layerCue.cue})`;
    } else if (isPerimeter && !layerCue && measuredIn >= 4.9) {
      wallClass = 'interior_6in';
      reason = `Thin perimeter · ${measuredIn.toFixed(1)}" CAD`;
    } else {
      wallClass = 'partition_4_5in';
      reason = layerCue?.wallClass === 'partition_4_5in'
        ? `Layer (${layerCue.cue}) · ${measuredIn.toFixed(1)}" CAD`
        : `Interior partition · ${measuredIn.toFixed(1)}" CAD`;
    }
  } else if (hasMeasuredPair && measuredIn > 5.15 && measuredIn < 7.4) {
    if (layerCue?.wallClass === 'exterior_9in' && isPerimeter) {
      wallClass = 'exterior_9in';
      reason = `Perimeter + layer (${layerCue.cue})`;
    } else if (layerCue?.wallClass === 'partition_4_5in' && measuredIn <= 5.5) {
      wallClass = 'partition_4_5in';
      reason = `Layer (${layerCue.cue}) · ${measuredIn.toFixed(1)}" CAD`;
    } else {
      wallClass = 'interior_6in';
      reason = isPerimeter
        ? `Perimeter 6" wall · ${measuredIn.toFixed(1)}" CAD`
        : layerCue?.wallClass === 'interior_6in'
        ? `Layer (${layerCue.cue}) · ${measuredIn.toFixed(1)}" CAD`
        : `Interior wall · ${measuredIn.toFixed(1)}" CAD`;
    }
  } else {
    // Single-line schematic wall without double-line pair
    if (layerCue) {
      wallClass = layerCue.wallClass;
      reason = `Single-line layer (${layerCue.cue})`;
    } else if (isPerimeter) {
      wallClass = 'exterior_9in';
      reason = 'Outer perimeter (single-line)';
    } else {
      wallClass = preset === 'standard_9_45' ? 'partition_4_5in' : 'interior_6in';
      reason = 'Interior wall (single-line)';
    }
  }

  // 3. Apply thickness preset while honoring the 3-tier wall class
  if (preset === 'measured') {
    const exactIn = hasMeasuredPair
      ? Math.max(3, Math.round(measuredIn * 2) / 2)
      : wallClass === 'exterior_9in'
      ? 9
      : wallClass === 'partition_4_5in'
      ? 4.5
      : 6;
    return {
      thicknessIn: exactIn,
      kind: wallClass === 'exterior_9in' ? 'exterior' : 'interior',
      wallClass,
      classificationReason: reason,
    };
  }

  if (preset === 'standard_9_45') {
    if (wallClass === 'exterior_9in') {
      return {
        thicknessIn: hasMeasuredPair && measuredIn >= 11.5 ? Math.round(measuredIn * 2) / 2 : 9,
        kind: 'exterior',
        wallClass: 'exterior_9in',
        classificationReason: reason,
      };
    }
    return {
      thicknessIn: 4.5,
      kind: 'interior',
      wallClass: 'partition_4_5in',
      classificationReason: `${reason} (4.5" std)`,
    };
  }

  // Default 'standard_9_6': 9" Exterior, 6" Interior, 4.5" Thin Partition
  if (wallClass === 'exterior_9in') {
    return {
      thicknessIn: hasMeasuredPair && measuredIn >= 11.5 ? Math.round(measuredIn * 2) / 2 : 9,
      kind: 'exterior',
      wallClass: 'exterior_9in',
      classificationReason: reason,
    };
  }
  if (wallClass === 'partition_4_5in') {
    return {
      thicknessIn: 4.5,
      kind: 'interior',
      wallClass: 'partition_4_5in',
      classificationReason: reason,
    };
  }
  return {
    thicknessIn: 6,
    kind: 'interior',
    wallClass: 'interior_6in',
    classificationReason: reason,
  };
}

function detectDoubleLineWalls(
  segsFt: WallSegFt[],
  layerRoleMap: Record<string, CadLayerRole>,
  gapSnapToleranceFt = 0.4,
  wallThicknessPreset: CadWallThicknessPreset = 'standard_9_6',
  wallLayerClassOverrides?: Record<string, CadWallClass>
): {
  walls: CadDetectedWallOverlay[];
  pairedIndices: Set<number>;
  hWallCoords: number[];
  vWallCoords: number[];
} {
  const walls: CadDetectedWallOverlay[] = [];
  const pairedIndices = new Set<number>();
  const hWallCoords: number[] = [];
  const vWallCoords: number[] = [];

  const snapTol = Math.max(0.15, Math.min(1.25, gapSnapToleranceFt));
  const perpMergeTol = Math.min(0.22, Math.max(0.08, snapTol * 0.42));

  // 1. Collect candidate wall segments (orthogonal AND angled >= 0.45 ft) and bucket by 2-degree orientation
  const angleBuckets = new Map<number, Array<{ idx: number; s: WallSegFt; ux: number; uy: number; nx: number; ny: number; angleDeg: number; d: number; tMin: number; tMax: number }>>();

  let envMinX = Infinity, envMaxX = -Infinity, envMinY = Infinity, envMaxY = -Infinity;

  for (let i = 0; i < segsFt.length; i++) {
    const s = segsFt[i];
    const role = layerRoleMap[s.layer] || 'auto';
    if (role !== 'wall' && role !== 'auto') continue;
    if (s.len < 0.45) continue;

    envMinX = Math.min(envMinX, s.x1, s.x2);
    envMaxX = Math.max(envMaxX, s.x1, s.x2);
    envMinY = Math.min(envMinY, s.y1, s.y2);
    envMaxY = Math.max(envMaxY, s.y1, s.y2);

    let dx = s.x2 - s.x1;
    let dy = s.y2 - s.y1;
    // Canonicalize direction into [0, 180) deg so opposite-drawn parallel faces align
    if (dx < -1e-6 || (Math.abs(dx) <= 1e-6 && dy < 0)) {
      dx = -dx;
      dy = -dy;
    }
    const len = Math.hypot(dx, dy);
    if (len < 0.45) continue;
    let ux = dx / len;
    let uy = dy / len;
    let angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (angleDeg < 0) angleDeg += 180;
    if (angleDeg >= 178.5) {
      angleDeg = 0;
      ux = 1;
      uy = 0;
    } else if (Math.abs(angleDeg - 90) <= 1.5) {
      angleDeg = 90;
      ux = 0;
      uy = 1;
    }
    const nx = -uy;
    const ny = ux;
    const d = (s.x1 * nx + s.y1 * ny + s.x2 * nx + s.y2 * ny) / 2;
    const t1 = s.x1 * ux + s.y1 * uy;
    const t2 = s.x2 * ux + s.y2 * uy;
    const bucketKey = Math.round(angleDeg / 2) % 90;
    const arr = angleBuckets.get(bucketKey) || [];
    arr.push({
      idx: i,
      s,
      ux,
      uy,
      nx,
      ny,
      angleDeg,
      d,
      tMin: Math.min(t1, t2),
      tMax: Math.max(t1, t2),
    });
    angleBuckets.set(bucketKey, arr);
  }

  // 2. Heal collinear overlapping / micro-gap wall face segments within gapSnapToleranceFt
  const healedFaces: HealedWallFace[] = [];
  for (const [, bucket] of angleBuckets) {
    // Sort by perpendicular offset d, then along-line tMin
    bucket.sort((a, b) => (Math.abs(a.d - b.d) > perpMergeTol ? a.d - b.d : a.tMin - b.tMin));

    const used = new Uint8Array(bucket.length);
    for (let i = 0; i < bucket.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const seed = bucket[i];
      const group = [seed];
      let dSum = seed.d * seed.s.len;
      let wSum = seed.s.len;
      let dMean = seed.d;

      for (let j = i + 1; j < bucket.length; j++) {
        if (used[j]) continue;
        const cand = bucket[j];
        if (Math.abs(cand.d - dMean) > perpMergeTol) {
          if (cand.d - dMean > perpMergeTol * 2) break;
          continue;
        }
        // Check angle closeness (<= 3.5 deg)
        const angDiff = Math.abs(cand.angleDeg - seed.angleDeg);
        if (Math.min(angDiff, 180 - angDiff) > 3.5) continue;
        group.push(cand);
        used[j] = 1;
        dSum += cand.d * cand.s.len;
        wSum += cand.s.len;
        dMean = dSum / Math.max(1e-5, wSum);
      }

      // Merge intervals along t within snapTol
      group.sort((a, b) => a.tMin - b.tMin);
      let curMin = group[0].tMin;
      let curMax = group[0].tMax;
      let curLayer = group[0].s.layer;
      let curIndices = [group[0].idx];

      const flushFace = () => {
        const faceLen = curMax - curMin;
        if (faceLen < 0.95) return;
        const x1 = seed.ux * curMin + seed.nx * dMean;
        const y1 = seed.uy * curMin + seed.ny * dMean;
        const x2 = seed.ux * curMax + seed.nx * dMean;
        const y2 = seed.uy * curMax + seed.ny * dMean;
        healedFaces.push({
          x1,
          y1,
          x2,
          y2,
          ux: seed.ux,
          uy: seed.uy,
          nx: seed.nx,
          ny: seed.ny,
          angleDeg: seed.angleDeg,
          d: dMean,
          tMin: curMin,
          tMax: curMax,
          len: faceLen,
          layer: curLayer,
          sourceIndices: curIndices,
        });
      };

      for (let g = 1; g < group.length; g++) {
        const item = group[g];
        if (item.tMin <= curMax + snapTol) {
          curMax = Math.max(curMax, item.tMax);
          curIndices.push(item.idx);
          if (layerRoleMap[item.s.layer] === 'wall') curLayer = item.s.layer;
        } else {
          flushFace();
          curMin = item.tMin;
          curMax = item.tMax;
          curLayer = item.s.layer;
          curIndices = [item.idx];
        }
      }
      flushFace();
    }
  }

  // True ray-cast building perimeter detector:
  // Checks bounding envelope edges AND casts 3 perpendicular rays (+n / -n) from 25%, 50%, 75% along the wall
  // against ALL healed wall faces (exact ray-segment intersection) so interior T-junction walls in L-shaped,
  // U-shaped, courtyard, and open-plan layouts are NEVER misclassified as exterior perimeter walls!
  const rayHitsAnyFace = (ox: number, oy: number, dx: number, dy: number): boolean => {
    for (const f of healedFaces) {
      if (f.len < 1.2) continue;
      const sx = f.x2 - f.x1;
      const sy = f.y2 - f.y1;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-6) continue;
      const qx = f.x1 - ox;
      const qy = f.y1 - oy;
      const tRay = (qx * sy - qy * sx) / denom;
      if (tRay <= 1.15) continue; // ignore own opposite wall face within 1.15 ft
      const uSeg = (qx * dy - qy * dx) / denom;
      if (uSeg >= -0.05 && uSeg <= 1.05) return true;
    }
    return false;
  };

  const isOnBuildingPerimeter = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    nx: number,
    ny: number
  ): boolean => {
    if (!Number.isFinite(envMinX) || envMaxX - envMinX < 6 || envMaxY - envMinY < 6) return false;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const isH = Math.abs(y2 - y1) <= Math.max(0.35, Math.abs(x2 - x1) * 0.08);
    const isV = Math.abs(x2 - x1) <= Math.max(0.35, Math.abs(y2 - y1) * 0.08);
    const edgeTol = 1.2;
    if (isH && (Math.abs(my - envMinY) <= edgeTol || Math.abs(my - envMaxY) <= edgeTol)) return true;
    if (isV && (Math.abs(mx - envMinX) <= edgeTol || Math.abs(mx - envMaxX) <= edgeTol)) return true;

    // Cast 3 sample rays along +n and -n for stepped / L-shaped / angled exterior walls
    const samples = [0.25, 0.5, 0.75];
    let posEscapes = 0;
    let negEscapes = 0;
    for (const frac of samples) {
      const px = x1 + (x2 - x1) * frac;
      const py = y1 + (y2 - y1) * frac;
      if (!rayHitsAnyFace(px, py, nx, ny)) posEscapes++;
      if (!rayHitsAnyFace(px, py, -nx, -ny)) negEscapes++;
    }
    return posEscapes >= 2 || negEscapes >= 2;
  };

  // 3. Pair parallel double-line wall faces (orthogonal AND angled, supporting T-junctions where 1 long face pairs with multiple inner faces!)
  const faceBuckets = new Map<number, number[]>();
  for (let i = 0; i < healedFaces.length; i++) {
    const key = Math.round(healedFaces[i].angleDeg / 2) % 90;
    const arr = faceBuckets.get(key) || [];
    arr.push(i);
    faceBuckets.set(key, arr);
  }

  const dedupWallRun = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    angleDeg: number
  ): boolean => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const len = Math.hypot(x2 - x1, y2 - y1);
    return walls.some((w) => {
      const angDiff = Math.abs((w.angleDeg ?? 0) - angleDeg);
      if (Math.min(angDiff, 180 - angDiff) > 5) return false;
      const wmx = (w.x1Ft + w.x2Ft) / 2;
      const wmy = (w.y1Ft + w.y2Ft) / 2;
      const wLen = Math.hypot(w.x2Ft - w.x1Ft, w.y2Ft - w.y1Ft);
      return Math.hypot(wmx - mx, wmy - my) < 0.45 && Math.abs(wLen - len) < 0.75;
    });
  };

  for (const [bKey, indices] of faceBuckets) {
    // Also compare against adjacent angle bucket (+/- 2 deg) for slight drafting skew
    const nextKey = (bKey + 1) % 90;
    const candIndices = faceBuckets.has(nextKey) ? [...indices, ...(faceBuckets.get(nextKey) || [])] : indices;

    for (let a = 0; a < indices.length; a++) {
      const ia = indices[a];
      const fa = healedFaces[ia];

      // Find all non-overlapping opposite partner faces separated by 3.0" - 19.5" (0.24 - 1.62 ft)
      const partners: Array<{ ib: number; fb: HealedWallFace; thickFt: number; ovStart: number; ovEnd: number; ovLen: number }> = [];

      for (let b = 0; b < candIndices.length; b++) {
        const ib = candIndices[b];
        if (ib <= ia) continue;
        const fb = healedFaces[ib];
        const angDiff = Math.abs(fa.angleDeg - fb.angleDeg);
        if (Math.min(angDiff, 180 - angDiff) > 3.5) continue;

        // Compute perpendicular distance from fb midpoint to fa line
        const fbMx = (fb.x1 + fb.x2) / 2;
        const fbMy = (fb.y1 + fb.y2) / 2;
        const signedDist = (fbMx - fa.x1) * fa.nx + (fbMy - fa.y1) * fa.ny;
        const thickFt = Math.abs(signedDist);
        if (thickFt < 0.24 || thickFt > 1.62) continue;

        // Project fb onto fa axis
        const tb1 = fb.x1 * fa.ux + fb.y1 * fa.uy;
        const tb2 = fb.x2 * fa.ux + fb.y2 * fa.uy;
        const ovStart = Math.max(fa.tMin, Math.min(tb1, tb2));
        const ovEnd = Math.min(fa.tMax, Math.max(tb1, tb2));
        const ovLen = ovEnd - ovStart;
        if (ovLen >= 1.0) {
          partners.push({ ib, fb, thickFt, ovStart, ovEnd, ovLen });
        }
      }

      if (partners.length === 0) continue;

      // Prefer closest standard wall thickness first, then longest overlap; allow multiple non-overlapping partners (T-junction!)
      partners.sort((p1, p2) => {
        // Favor realistic masonry widths (4.5"–10.5") over wider gaps
        const score1 = (p1.thickFt <= 0.95 ? 0 : 1) * 10 - p1.ovLen;
        const score2 = (p2.thickFt <= 0.95 ? 0 : 1) * 10 - p2.ovLen;
        return score1 - score2;
      });

      const coveredRanges: Array<[number, number]> = [];
      for (const p of partners) {
        // Skip if this longitudinal span on fa is already paired with a closer face
        const alreadyCovered = coveredRanges.some(
          ([c0, c1]) => Math.min(c1, p.ovEnd) - Math.max(c0, p.ovStart) > p.ovLen * 0.45
        );
        if (alreadyCovered) continue;
        coveredRanges.push([p.ovStart, p.ovEnd]);

        const fbMx = (p.fb.x1 + p.fb.x2) / 2;
        const fbMy = (p.fb.y1 + p.fb.y2) / 2;
        const signedDist = (fbMx - fa.x1) * fa.nx + (fbMy - fa.y1) * fa.ny;
        const midD = fa.d + signedDist / 2;

        const wx1 = fa.ux * p.ovStart + fa.nx * midD;
        const wy1 = fa.uy * p.ovStart + fa.ny * midD;
        const wx2 = fa.ux * p.ovEnd + fa.nx * midD;
        const wy2 = fa.uy * p.ovEnd + fa.ny * midD;

        if (dedupWallRun(wx1, wy1, wx2, wy2, fa.angleDeg)) continue;

        const measuredIn = Math.round(p.thickFt * 12 * 2) / 2;
        const wallLayer = layerRoleMap[fa.layer] === 'wall' ? fa.layer : p.fb.layer;
        const isPerim = isOnBuildingPerimeter(wx1, wy1, wx2, wy2, fa.nx, fa.ny);
        const classified = classifyWallThicknessByPreset(
          measuredIn,
          isPerim,
          wallThicknessPreset,
          wallLayer,
          true,
          wallLayerClassOverrides?.[wallLayer]
        );

        for (const si of fa.sourceIndices) {
          pairedIndices.add(si);
          segsFt[si].usedAsWallPair = true;
        }
        for (const si of p.fb.sourceIndices) {
          pairedIndices.add(si);
          segsFt[si].usedAsWallPair = true;
        }

        if (Math.abs(wy2 - wy1) < 0.25) hWallCoords.push((wy1 + wy2) / 2);
        else if (Math.abs(wx2 - wx1) < 0.25) vWallCoords.push((wx1 + wx2) / 2);

        const tagPrefix =
          Math.abs(wy2 - wy1) < 0.25 ? 'wall_h' : Math.abs(wx2 - wx1) < 0.25 ? 'wall_v' : 'wall_a';
        walls.push({
          id: `${tagPrefix}_${walls.length}`,
          x1Ft: Number(wx1.toFixed(2)),
          y1Ft: Number(wy1.toFixed(2)),
          x2Ft: Number(wx2.toFixed(2)),
          y2Ft: Number(wy2.toFixed(2)),
          thicknessIn: classified.thicknessIn,
          measuredThicknessIn: measuredIn,
          kind: classified.kind,
          wallClass: classified.wallClass,
          classificationReason: classified.classificationReason,
          isPerimeter: isPerim,
          angleDeg: Number(fa.angleDeg.toFixed(1)),
          layer: wallLayer,
        });
      }
    }
  }

  // 4. Include explicit single-line walls on layers assigned 'wall' (9" exterior if perimeter, 6" inner or 4.5" partition via layer cue!)
  const includeSingleWallLines = walls.length < 6;
  for (let i = 0; i < segsFt.length; i++) {
    if (pairedIndices.has(i)) continue;
    const s = segsFt[i];
    const role = layerRoleMap[s.layer] || 'auto';
    if (role === 'wall' && s.len >= 2.0) {
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      const nx = -dy / Math.max(1e-5, len);
      const ny = dx / Math.max(1e-5, len);
      let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angleDeg < 0) angleDeg += 180;
      if (angleDeg >= 180) angleDeg -= 180;
      const isPerim = isOnBuildingPerimeter(s.x1, s.y1, s.x2, s.y2, nx, ny);
      const classified = classifyWallThicknessByPreset(
        isPerim ? 9 : 6,
        isPerim,
        wallThicknessPreset,
        s.layer,
        false,
        wallLayerClassOverrides?.[s.layer]
      );
      if (s.horiz) hWallCoords.push((s.y1 + s.y2) / 2);
      else if (s.vert) vWallCoords.push((s.x1 + s.x2) / 2);
      walls.push({
        id: `wall_s_${walls.length}`,
        x1Ft: Number(s.x1.toFixed(2)),
        y1Ft: Number(s.y1.toFixed(2)),
        x2Ft: Number(s.x2.toFixed(2)),
        y2Ft: Number(s.y2.toFixed(2)),
        thicknessIn: classified.thicknessIn,
        measuredThicknessIn: classified.thicknessIn,
        kind: classified.kind,
        wallClass: classified.wallClass,
        classificationReason: classified.classificationReason,
        isPerimeter: isPerim,
        angleDeg: Number(angleDeg.toFixed(1)),
        layer: s.layer,
      });
    } else if (includeSingleWallLines && role === 'auto' && s.len >= 5.5 && (s.horiz || s.vert)) {
      if (s.horiz) hWallCoords.push((s.y1 + s.y2) / 2);
      else if (s.vert) vWallCoords.push((s.x1 + s.x2) / 2);
    }
  }

  return { walls, pairedIndices, hWallCoords, vWallCoords };
}

interface FloodFillCavity {
  x: number;
  y: number;
  width: number;
  height: number;
  areaSqFt: number;
  fillRatio: number;
  polygon?: Point2D[];
  isPolygonal?: boolean;
}

function pointToLineDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

function rdpSimplifyClosed(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 4) return pts;
  const rdpOpen = (arr: Point2D[]): Point2D[] => {
    if (arr.length <= 2) return arr;
    let maxDist = 0;
    let idx = 0;
    const first = arr[0];
    const last = arr[arr.length - 1];
    for (let i = 1; i < arr.length - 1; i++) {
      const d = pointToLineDist(arr[i], first, last);
      if (d > maxDist) {
        maxDist = d;
        idx = i;
      }
    }
    if (maxDist > epsilon) {
      const left = rdpOpen(arr.slice(0, idx + 1));
      const right = rdpOpen(arr.slice(idx));
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  // Pick farthest point from pts[0] to split closed loop into 2 open chains
  let farIdx = Math.floor(pts.length / 2);
  let farDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const chainA = rdpOpen(pts.slice(0, farIdx + 1));
  const chainB = rdpOpen([...pts.slice(farIdx), pts[0]]);
  const merged = [...chainA.slice(0, -1), ...chainB.slice(0, -1)];

  // Remove nearly collinear consecutive vertices
  const cleaned: Point2D[] = [];
  for (let i = 0; i < merged.length; i++) {
    const prev = merged[(i - 1 + merged.length) % merged.length];
    const curr = merged[i];
    const next = merged[(i + 1) % merged.length];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) < 0.35) continue;
    if (pointToLineDist(curr, prev, next) < epsilon * 0.45) continue;
    cleaned.push(curr);
  }
  return cleaned.length >= 3 ? cleaned : merged;
}

function traceCavityBoundaryPolygon(
  labelGrid: Int32Array,
  gw: number,
  gh: number,
  tag: number,
  minGX: number,
  maxGX: number,
  minGY: number,
  maxGY: number,
  cellFt: number,
  widthFt: number,
  heightFt: number,
  hWallCoords: number[],
  vWallCoords: number[]
): Point2D[] | undefined {
  // Collect directed grid boundary edges keeping interior (`tag`) on the right (clockwise in screen coords)
  const outgoing = new Map<number, number[]>();
  const keyOf = (gx: number, gy: number) => gy * (gw + 1) + gx;
  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const k0 = keyOf(x0, y0);
    const k1 = keyOf(x1, y1);
    const arr = outgoing.get(k0);
    if (arr) arr.push(k1);
    else outgoing.set(k0, [k1]);
  };

  for (let gy = minGY; gy <= maxGY; gy++) {
    for (let gx = minGX; gx <= maxGX; gx++) {
      if (labelGrid[gy * gw + gx] !== tag) continue;
      // Top edge
      if (gy === 0 || labelGrid[(gy - 1) * gw + gx] !== tag) addEdge(gx, gy, gx + 1, gy);
      // Right edge
      if (gx === gw - 1 || labelGrid[gy * gw + (gx + 1)] !== tag) addEdge(gx + 1, gy, gx + 1, gy + 1);
      // Bottom edge
      if (gy === gh - 1 || labelGrid[(gy + 1) * gw + gx] !== tag) addEdge(gx + 1, gy + 1, gx, gy + 1);
      // Left edge
      if (gx === 0 || labelGrid[gy * gw + (gx - 1)] !== tag) addEdge(gx, gy + 1, gx, gy);
    }
  }

  // Chain edges into closed loops and pick the outer loop (largest area)
  const visitedEdge = new Set<string>();
  let bestLoop: Array<{ gx: number; gy: number }> = [];
  let bestLoopArea = 0;

  for (const [startKey, targets] of outgoing) {
    for (const firstNext of targets) {
      const startEdgeId = `${startKey}->${firstNext}`;
      if (visitedEdge.has(startEdgeId)) continue;

      const loop: Array<{ gx: number; gy: number }> = [];
      let prevKey = startKey;
      let currKey = firstNext;
      visitedEdge.add(startEdgeId);
      loop.push({ gx: startKey % (gw + 1), gy: Math.floor(startKey / (gw + 1)) });

      let guard = 0;
      while (currKey !== startKey && guard < 12000) {
        guard++;
        const cx = currKey % (gw + 1);
        const cy = Math.floor(currKey / (gw + 1));
        loop.push({ gx: cx, gy: cy });

        const nextList = outgoing.get(currKey);
        if (!nextList || nextList.length === 0) break;

        // Prefer right-most / straight turn to stay on outer contour when corners touch
        const px = prevKey % (gw + 1);
        const py = Math.floor(prevKey / (gw + 1));
        const dxIn = cx - px;
        const dyIn = cy - py;

        let chosen = -1;
        let bestTurnScore = -999;
        for (const cand of nextList) {
          const eid = `${currKey}->${cand}`;
          if (visitedEdge.has(eid)) continue;
          const nx = cand % (gw + 1);
          const ny = Math.floor(cand / (gw + 1));
          const dxOut = nx - cx;
          const dyOut = ny - cy;
          const cross = dxIn * dyOut - dyIn * dxOut;
          const dot = dxIn * dxOut + dyIn * dyOut;
          const score = cross > 0 ? 3 : dot > 0 ? 2 : cross < 0 ? 1 : 0;
          if (score > bestTurnScore) {
            bestTurnScore = score;
            chosen = cand;
          }
        }
        if (chosen < 0) break;
        visitedEdge.add(`${currKey}->${chosen}`);
        prevKey = currKey;
        currKey = chosen;
      }

      if (currKey === startKey && loop.length >= 4) {
        let sum = 0;
        for (let k = 0; k < loop.length; k++) {
          const a = loop[k];
          const b = loop[(k + 1) % loop.length];
          sum += a.gx * b.gy - b.gx * a.gy;
        }
        const area = Math.abs(sum) * 0.5;
        if (area > bestLoopArea) {
          bestLoopArea = area;
          bestLoop = loop;
        }
      }
    }
  }

  if (bestLoop.length < 4) return undefined;

  // Compress grid collinear runs first
  const compressed: Point2D[] = [];
  for (let i = 0; i < bestLoop.length; i++) {
    const prev = bestLoop[(i - 1 + bestLoop.length) % bestLoop.length];
    const curr = bestLoop[i];
    const next = bestLoop[(i + 1) % bestLoop.length];
    const d1x = curr.gx - prev.gx;
    const d1y = curr.gy - prev.gy;
    const d2x = next.gx - curr.gx;
    const d2y = next.gy - curr.gy;
    if (d1x * d2y - d1y * d2x === 0) continue;
    const wx = Math.max(0, Math.min(widthFt, (curr.gx - 2) * cellFt));
    const wy = Math.max(0, Math.min(heightFt, (curr.gy - 2) * cellFt));
    compressed.push({ x: wx, y: wy });
  }

  if (compressed.length < 3) return undefined;

  // Simplify stair-stepping on angled walls via Ramer-Douglas-Peucker
  const simplified = rdpSimplifyClosed(compressed, Math.max(0.32, cellFt * 1.45));
  if (simplified.length < 3) return undefined;

  // Snap nearly horizontal/vertical segments cleanly onto nearest detected wall centerlines
  const snapCoord = (val: number, coords: number[], maxSnap = 0.72): number => {
    let best = val;
    let bestD = maxSnap;
    for (const c of coords) {
      const d = Math.abs(c - val);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  };

  const snapped = simplified.map((p) => ({ ...p }));
  for (let i = 0; i < snapped.length; i++) {
    const a = snapped[i];
    const b = snapped[(i + 1) % snapped.length];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dy <= 0.35 && dx >= 1.2) {
      const avgY = snapCoord((a.y + b.y) / 2, hWallCoords, 0.72);
      a.y = avgY;
      b.y = avgY;
    } else if (dx <= 0.35 && dy >= 1.2) {
      const avgX = snapCoord((a.x + b.x) / 2, vWallCoords, 0.72);
      a.x = avgX;
      b.x = avgX;
    }
  }

  // Final cleanup of tiny duplicate/collinear points after snapping
  const finalPts: Point2D[] = [];
  for (let i = 0; i < snapped.length; i++) {
    const pt = {
      x: Number(Math.max(0, Math.min(widthFt, snapped[i].x)).toFixed(2)),
      y: Number(Math.max(0, Math.min(heightFt, snapped[i].y)).toFixed(2)),
    };
    const prev = finalPts[finalPts.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.35) {
      finalPts.push(pt);
    }
  }
  if (
    finalPts.length > 3 &&
    Math.hypot(finalPts[0].x - finalPts[finalPts.length - 1].x, finalPts[0].y - finalPts[finalPts.length - 1].y) < 0.35
  ) {
    finalPts.pop();
  }

  return finalPts.length >= 3 && finalPts.length <= 28 ? finalPts : undefined;
}

function computePolygonAreaSqFt(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function reconstructRoomsByGapBridgedFloodFill(
  widthFt: number,
  heightFt: number,
  walls: CadDetectedWallOverlay[],
  segsFt: WallSegFt[],
  openings: CadDetectedOpeningOverlay[],
  layerRoleMap: Record<string, CadLayerRole>,
  hWallCoords: number[] = [],
  vWallCoords: number[] = [],
  gapSnapToleranceFt = 0.4
): FloodFillCavity[] {
  if (widthFt < 8 || heightFt < 8) return [];

  const snapTol = Math.max(0.15, Math.min(1.25, gapSnapToleranceFt));

  // Target ~0.25 ft (3 inch) grid resolution, capped at 320 cells on max axis for <18ms execution
  const maxAxis = Math.max(widthFt, heightFt);
  const cellFt = Math.max(0.22, maxAxis / 300);
  const gw = Math.min(340, Math.max(40, Math.ceil(widthFt / cellFt) + 4));
  const gh = Math.min(340, Math.max(40, Math.ceil(heightFt / cellFt) + 4));
  const blocked = new Uint8Array(gw * gh);

  const toGX = (x: number) => Math.max(1, Math.min(gw - 2, Math.round(x / cellFt) + 2));
  const toGY = (y: number) => Math.max(1, Math.min(gh - 2, Math.round(y / cellFt) + 2));

  const drawSeg = (x1: number, y1: number, x2: number, y2: number, thickCells = 1) => {
    const gx0 = toGX(x1);
    const gy0 = toGY(y1);
    const gx1 = toGX(x2);
    const gy1 = toGY(y2);
    const steps = Math.max(1, Math.max(Math.abs(gx1 - gx0), Math.abs(gy1 - gy0)));
    for (let s = 0; s <= steps; s++) {
      const gx = Math.round(gx0 + ((gx1 - gx0) * s) / steps);
      const gy = Math.round(gy0 + ((gy1 - gy0) * s) / steps);
      for (let dy = -thickCells; dy <= thickCells; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -thickCells; dx <= thickCells; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= gw) continue;
          blocked[ny * gw + nx] = 1;
        }
      }
    }
  };

  // 1. Rasterize paired double-line walls (orthogonal AND angled), extending endpoints by snapTol + 0.35 ft to seal micro-gaps & T-junctions!
  const wallEndpointExt = Math.max(0.5, snapTol + 0.32);
  for (const w of walls) {
    const dx = w.x2Ft - w.x1Ft;
    const dy = w.y2Ft - w.y1Ft;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const ux = (dx / len) * wallEndpointExt;
    const uy = (dy / len) * wallEndpointExt;
    drawSeg(w.x1Ft - ux, w.y1Ft - uy, w.x2Ft + ux, w.y2Ft + uy, 1);
  }

  // Also rasterize wall-layer / paired segments (including angled walls) to seal corners cleanly
  const hasRichWalls = walls.length >= 8;
  for (const s of segsFt) {
    const role = layerRoleMap[s.layer] || 'auto';
    if (s.usedAsWallPair || role === 'wall' || (!hasRichWalls && role === 'auto' && s.len >= 4.2)) {
      drawSeg(s.x1, s.y1, s.x2, s.y2, 0);
    }
  }

  // 2. Rasterize detected door & window openings across wall breaks so rooms become watertight!
  for (const op of openings) {
    if (op.ignored) continue;
    const half = Math.max(1.2, op.widthFt / 2 + 0.45 + snapTol * 0.4);
    if (op.orientation === 'H') {
      drawSeg(op.xFt - half, op.yFt, op.xFt + half, op.yFt, 1);
    } else {
      drawSeg(op.xFt, op.yFt - half, op.xFt, op.yFt + half, 1);
    }
  }

  // 3. Bridge collinear architectural wall gaps (orthogonal AND angled door/opening breaks up to 7.8 ft + tolerance)
  const maxBridgeGap = 7.6 + snapTol;
  const alignTol = 0.65 + snapTol * 0.5;
  for (let i = 0; i < walls.length; i++) {
    const a = walls[i];
    const adx = a.x2Ft - a.x1Ft;
    const ady = a.y2Ft - a.y1Ft;
    const alen = Math.hypot(adx, ady);
    if (alen < 0.5) continue;
    const aux = adx / alen;
    const auy = ady / alen;
    const anx = -auy;
    const any = aux;
    const at1 = a.x1Ft * aux + a.y1Ft * auy;
    const at2 = a.x2Ft * aux + a.y2Ft * auy;
    const aMin = Math.min(at1, at2);
    const aMax = Math.max(at1, at2);

    for (let j = i + 1; j < walls.length; j++) {
      const b = walls[j];
      const bdx = b.x2Ft - b.x1Ft;
      const bdy = b.y2Ft - b.y1Ft;
      const blen = Math.hypot(bdx, bdy);
      if (blen < 0.5) continue;
      const dot = Math.abs((adx * bdx + ady * bdy) / (alen * blen));
      if (dot < 0.992) continue; // within ~7 deg parallel

      const bMx = (b.x1Ft + b.x2Ft) / 2;
      const bMy = (b.y1Ft + b.y2Ft) / 2;
      const perpDist = Math.abs((bMx - a.x1Ft) * anx + (bMy - a.y1Ft) * any);
      if (perpDist > alignTol) continue;

      const bt1 = b.x1Ft * aux + b.y1Ft * auy;
      const bt2 = b.x2Ft * aux + b.y2Ft * auy;
      const bMin = Math.min(bt1, bt2);
      const bMax = Math.max(bt1, bt2);
      const gap = Math.max(bMin - aMax, aMin - bMax);
      if (gap >= 0.15 && gap <= maxBridgeGap) {
        const gStart = aMax < bMin ? aMax : bMax;
        const gEnd = aMax < bMin ? bMin : aMin;
        const dLine = ((a.x1Ft + bMx) / 2) * anx + ((a.y1Ft + bMy) / 2) * any;
        const gx1 = aux * gStart + anx * dLine;
        const gy1 = auy * gStart + any * dLine;
        const gx2 = aux * gEnd + anx * dLine;
        const gy2 = auy * gEnd + any * dLine;
        drawSeg(gx1, gy1, gx2, gy2, 1);
      }
    }
  }

  // 4. Exterior flood-fill from border ring (0 = unvisited, 1 = wall, 2 = exterior void, 3+ = room cavities)
  const labelGrid = new Int32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    if (blocked[i]) labelGrid[i] = 1;
  }

  const queue = new Int32Array(gw * gh);
  const floodFrom = (seedIdx: number, tag: number) => {
    let head = 0;
    let tail = 0;
    queue[tail++] = seedIdx;
    labelGrid[seedIdx] = tag;
    let minX = gw, maxX = 0, minY = gh, maxY = 0, count = 0;
    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % gw;
      const cy = (curr - cx) / gw;
      count++;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      if (cx > 0 && labelGrid[curr - 1] === 0) {
        labelGrid[curr - 1] = tag;
        queue[tail++] = curr - 1;
      }
      if (cx < gw - 1 && labelGrid[curr + 1] === 0) {
        labelGrid[curr + 1] = tag;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && labelGrid[curr - gw] === 0) {
        labelGrid[curr - gw] = tag;
        queue[tail++] = curr - gw;
      }
      if (cy < gh - 1 && labelGrid[curr + gw] === 0) {
        labelGrid[curr + gw] = tag;
        queue[tail++] = curr + gw;
      }
    }
    return { minX, maxX, minY, maxY, count };
  };

  // Flood exterior from all 4 outer edges
  for (let x = 0; x < gw; x++) {
    if (labelGrid[x] === 0) floodFrom(x, 2);
    const bot = (gh - 1) * gw + x;
    if (labelGrid[bot] === 0) floodFrom(bot, 2);
  }
  for (let y = 0; y < gh; y++) {
    const left = y * gw;
    const right = y * gw + gw - 1;
    if (labelGrid[left] === 0) floodFrom(left, 2);
    if (labelGrid[right] === 0) floodFrom(right, 2);
  }

  // 5. Extract every enclosed interior room cavity AND trace its exact closed loop polygon!
  const cavities: FloodFillCavity[] = [];
  const totalEnvArea = widthFt * heightFt;
  let nextTag = 3;

  for (let i = 0; i < gw * gh; i++) {
    if (labelGrid[i] !== 0) continue;
    const tag = nextTag++;
    const comp = floodFrom(i, tag);
    const gridAreaSqFt = comp.count * cellFt * cellFt;
    if (gridAreaSqFt < 14 || gridAreaSqFt > totalEnvArea * 0.72) continue;

    // Expand bbox slightly by half a wall thickness (1 cell) so rooms touch wall centerlines cleanly
    let x = Math.max(0, (comp.minX - 2 - 1) * cellFt);
    let y = Math.max(0, (comp.minY - 2 - 1) * cellFt);
    let x2 = Math.min(widthFt, (comp.maxX - 2 + 2) * cellFt);
    let y2 = Math.min(heightFt, (comp.maxY - 2 + 2) * cellFt);
    let w = x2 - x;
    let h = y2 - y;
    if (w < 3.0 || h < 3.0) continue;
    const bboxArea = Math.max(1, w * h);
    const fillRatio = gridAreaSqFt / bboxArea;
    if (fillRatio < 0.24) continue;

    // Trace exact closed boundary polygon for L-shaped, T-junction, stepped & angled rooms
    const tracedPoly = traceCavityBoundaryPolygon(
      labelGrid,
      gw,
      gh,
      tag,
      comp.minX,
      comp.maxX,
      comp.minY,
      comp.maxY,
      cellFt,
      widthFt,
      heightFt,
      hWallCoords,
      vWallCoords
    );

    let hasAngledEdge = false;
    if (tracedPoly && tracedPoly.length >= 3) {
      for (let k = 0; k < tracedPoly.length; k++) {
        const a = tracedPoly[k];
        const b = tracedPoly[(k + 1) % tracedPoly.length];
        const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (edgeLen < 1.2) continue;
        const ang = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90;
        if (ang > 8 && ang < 82) {
          hasAngledEdge = true;
          break;
        }
      }
    }

    const isPolygonal = Boolean(
      tracedPoly &&
        tracedPoly.length >= 3 &&
        (tracedPoly.length >= 5 || hasAngledEdge || fillRatio < 0.84)
    );

    let finalArea = gridAreaSqFt;
    if (isPolygonal && tracedPoly) {
      let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
      for (const p of tracedPoly) {
        if (p.x < pMinX) pMinX = p.x;
        if (p.x > pMaxX) pMaxX = p.x;
        if (p.y < pMinY) pMinY = p.y;
        if (p.y > pMaxY) pMaxY = p.y;
      }
      x = pMinX;
      y = pMinY;
      x2 = pMaxX;
      y2 = pMaxY;
      w = Math.max(3.0, x2 - x);
      h = Math.max(3.0, y2 - y);
      const polyArea = computePolygonAreaSqFt(tracedPoly);
      if (polyArea >= 14) finalArea = polyArea;
    }

    cavities.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      width: Number(w.toFixed(1)),
      height: Number(h.toFixed(1)),
      areaSqFt: Number(finalArea.toFixed(1)),
      fillRatio,
      polygon: isPolygonal ? tracedPoly : undefined,
      isPolygonal,
    });
  }

  return cavities.sort((a, b) => b.areaSqFt - a.areaSqFt).slice(0, 32);
}

// ============================================================================
// STEP 4B: RCC STRUCTURAL COLUMN DETECTOR (HATCHES, RECT/CIRCULAR PILLARS, CROSS-HATCH, BLOCKS)
// ============================================================================

function detectStructuralColumns(
  segsFt: WallSegFt[],
  circlesFt: Array<{ cx: number; cy: number; r: number; layer: string; fromBlockId?: string }>,
  closedPolys: RawClosedPoly[],
  hatches: RawHatchRegion[],
  blockInstances: RawBlockInstance[],
  textsFt: Array<{ text: string; x: number; y: number; layer: string }>,
  walls: CadDetectedWallOverlay[],
  layerRoleMap: Record<string, CadLayerRole>,
  viewMinX: number,
  viewMaxY: number,
  scale: number
): CadDetectedColumnOverlay[] {
  const cols: CadDetectedColumnOverlay[] = [];
  const isDupCol = (x: number, y: number) =>
    cols.some((c) => Math.hypot(c.xFt - x, c.yFt - y) < 1.15);

  const findNearbyColCode = (x: number, y: number, fallbackIdx: number): string => {
    const hit = textsFt.find(
      (t) => /^(?:C|COL|P)\s*[-.]?\s*\d{1,2}[A-Z]?$/i.test(t.text.trim()) && Math.hypot(t.x - x, t.y - y) <= 2.8
    );
    return hit ? hit.text.trim().toUpperCase().replace(/\s+/g, '') : `C${fallbackIdx + 1}`;
  };

  // Detect small callout circles enclosing door/window tags (D1/W1/MD/V1) so they are never misclassified as circular columns!
  const isOpeningCalloutCircle = (cx: number, cy: number, r: number): boolean =>
    textsFt.some((t) => {
      if (Math.hypot(t.x - cx, t.y - cy) > Math.max(r * 1.25, 0.9)) return false;
      return Boolean(parseOpeningTagAndDims(t.text));
    });

  const isNearWall = (x: number, y: number, tol = 1.6): boolean =>
    walls.some((w) => {
      const dx = w.x2Ft - w.x1Ft;
      const dy = w.y2Ft - w.y1Ft;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-4) return Math.hypot(x - w.x1Ft, y - w.y1Ft) <= tol;
      const t = Math.max(0, Math.min(1, ((x - w.x1Ft) * dx + (y - w.y1Ft) * dy) / lenSq));
      const px = w.x1Ft + t * dx;
      const py = w.y1Ft + t * dy;
      return Math.hypot(x - px, y - py) <= tol;
    });

  // 0. Solid / Cross-Hatched RCC Columns from HATCH & SOLID entities (highest confidence in real structural DWGs!)
  for (const h of hatches) {
    const role = layerRoleMap[h.layer] || 'auto';
    if (role === 'ignore' || role === 'furniture' || role === 'door' || role === 'window' || role === 'dimension' || role === 'text') continue;
    const cx = ((h.minX + h.maxX) / 2 - viewMinX) * scale;
    const cy = (viewMaxY - (h.minY + h.maxY) / 2) * scale;
    const w = (h.maxX - h.minX) * scale;
    const d = (h.maxY - h.minY) * scale;
    if (w < 0.52 || w > 3.5 || d < 0.52 || d > 3.5) continue;
    if (Math.max(w, d) / Math.min(w, d) > 3.8) continue;
    const isConcreteHatch =
      h.solid || /solid|ansi|ar-conc|conc|cross|net|rcc|col/i.test(h.patternName) || role === 'column';
    if (!isConcreteHatch) continue;
    if (role !== 'column' && !isNearWall(cx, cy, 1.8)) continue;
    if (!isDupCol(cx, cy)) {
      const areaFt = h.area * scale * scale;
      const circleRatio = areaFt / Math.max(0.01, w * d);
      const isRound = h.pts.length >= 7 && Math.abs(w - d) < 0.25 && circleRatio > 0.68 && circleRatio < 0.85;
      cols.push({
        id: `col_${cols.length}`,
        code: findNearbyColCode(cx, cy, cols.length),
        xFt: Number(cx.toFixed(2)),
        yFt: Number(cy.toFixed(2)),
        widthFt: Number(w.toFixed(2)),
        depthFt: Number(d.toFixed(2)),
        shape: isRound ? 'circle' : 'rect',
        sourceKind: 'hatch',
        layer: h.layer,
      });
    }
  }

  // 1. Named / nested column blocks (e.g. COL_300x450, RCC_PILLAR, including blocks nested inside XREFs!)
  for (const blk of blockInstances) {
    const role = layerRoleMap[blk.layer] || 'auto';
    if (role === 'ignore') continue;
    const isColNamed = /\b(col|column|pillar|rcc|pier)\b|^c\d{1,2}$/i.test(blk.blockName);
    if (!isColNamed && role !== 'column') continue;
    const bx = ((blk.minX + blk.maxX) / 2 - viewMinX) * scale;
    const by = (viewMaxY - (blk.minY + blk.maxY) / 2) * scale;
    const bw = (blk.maxX - blk.minX) * scale;
    const bh = (blk.maxY - blk.minY) * scale;
    if (bw >= 0.55 && bw <= 3.5 && bh >= 0.55 && bh <= 3.5 && !isDupCol(bx, by)) {
      const attribCode = blk.attribs?.find((a) => /^(?:C|COL|P)\s*[-.]?\s*\d{1,2}[A-Z]?$/i.test(a.text.trim()))?.text.trim().toUpperCase().replace(/\s+/g, '');
      cols.push({
        id: `col_${cols.length}`,
        code: attribCode || findNearbyColCode(bx, by, cols.length),
        xFt: Number(bx.toFixed(2)),
        yFt: Number(by.toFixed(2)),
        widthFt: Number(bw.toFixed(2)),
        depthFt: Number(bh.toFixed(2)),
        shape: blk.circleCount > 0 && blk.lineCount <= 2 ? 'circle' : 'rect',
        sourceKind: 'block',
        layer: blk.layer,
      });
    }
  }

  // 2. Closed rectangular polylines of structural column proportions (0.6 - 3.2 ft)
  for (const poly of closedPolys) {
    const role = layerRoleMap[poly.layer] || 'auto';
    if (role === 'ignore' || role === 'furniture' || role === 'door' || role === 'window' || role === 'dimension' || role === 'text') continue;
    const cx = ((poly.minX + poly.maxX) / 2 - viewMinX) * scale;
    const cy = (viewMaxY - (poly.minY + poly.maxY) / 2) * scale;
    const w = (poly.maxX - poly.minX) * scale;
    const h = (poly.maxY - poly.minY) * scale;
    if (w < 0.6 || w > 3.2 || h < 0.6 || h > 3.2) continue;
    if (Math.max(w, h) / Math.min(w, h) > 3.6) continue;
    if (role !== 'column' && !isNearWall(cx, cy, 1.4)) continue;
    if (!isDupCol(cx, cy)) {
      cols.push({
        id: `col_${cols.length}`,
        code: findNearbyColCode(cx, cy, cols.length),
        xFt: Number(cx.toFixed(2)),
        yFt: Number(cy.toFixed(2)),
        widthFt: Number(w.toFixed(2)),
        depthFt: Number(h.toFixed(2)),
        shape: 'rect',
        sourceKind: 'polyline',
        layer: poly.layer,
      });
    }
  }

  // 3. Exploded small rectangle clusters on column layers OR with diagonal X cross-hatching (classic AutoCAD RCC column)
  const smallSegIdxs: number[] = [];
  for (let i = 0; i < segsFt.length; i++) {
    const s = segsFt[i];
    const role = layerRoleMap[s.layer] || 'auto';
    if (role === 'ignore' || role === 'furniture' || role === 'door' || role === 'window' || role === 'dimension' || role === 'text') continue;
    if (s.len >= 0.55 && s.len <= 4.2 && (role === 'column' || (!s.horiz && !s.vert))) {
      smallSegIdxs.push(i);
    }
  }
  const usedColSeg = new Set<number>();
  for (let i = 0; i < smallSegIdxs.length; i++) {
    const ia = smallSegIdxs[i];
    if (usedColSeg.has(ia)) continue;
    const sa = segsFt[ia];
    const roleA = layerRoleMap[sa.layer] || 'auto';
    const mx = (sa.x1 + sa.x2) / 2;
    const my = (sa.y1 + sa.y2) / 2;

    const cluster: number[] = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let diagCount = 0;
    let orthoCount = 0;

    for (let j = 0; j < segsFt.length; j++) {
      const sb = segsFt[j];
      if (sb.layer !== sa.layer) continue;
      if (sb.len < 0.5 || sb.len > 4.2) continue;
      const smx = (sb.x1 + sb.x2) / 2;
      const smy = (sb.y1 + sb.y2) / 2;
      if (Math.hypot(smx - mx, smy - my) <= 2.0) {
        cluster.push(j);
        minX = Math.min(minX, sb.x1, sb.x2);
        maxX = Math.max(maxX, sb.x1, sb.x2);
        minY = Math.min(minY, sb.y1, sb.y2);
        maxY = Math.max(maxY, sb.y1, sb.y2);
        if (sb.horiz || sb.vert) orthoCount++;
        else diagCount++;
      }
    }

    const cw = maxX - minX;
    const ch = maxY - minY;
    const isColumnShape =
      cw >= 0.6 &&
      cw <= 3.2 &&
      ch >= 0.6 &&
      ch <= 3.2 &&
      Math.max(cw, ch) / Math.min(cw, ch) <= 3.6 &&
      ((roleA === 'column' && cluster.length >= 4) || (orthoCount >= 4 && diagCount >= 2));

    if (isColumnShape) {
      for (const ci of cluster) {
        usedColSeg.add(ci);
        segsFt[ci].usedAsColumn = true;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      if (!isDupCol(cx, cy)) {
        cols.push({
          id: `col_${cols.length}`,
          code: findNearbyColCode(cx, cy, cols.length),
          xFt: Number(cx.toFixed(2)),
          yFt: Number(cy.toFixed(2)),
          widthFt: Number(cw.toFixed(2)),
          depthFt: Number(ch.toFixed(2)),
          shape: 'rect',
          sourceKind: 'cross_hatch',
          layer: sa.layer,
        });
      }
    }
  }

  // 4. Circular RCC columns on structural/column layers (excluding D1/W1 callout circles!)
  for (const c of circlesFt) {
    const role = layerRoleMap[c.layer] || 'auto';
    if (role !== 'column' && !isNearWall(c.cx, c.cy, 0.9)) continue;
    if (isOpeningCalloutCircle(c.cx, c.cy, c.r)) continue;
    const dia = c.r * 2;
    if (dia >= 0.65 && dia <= 2.8 && role !== 'furniture' && role !== 'ignore' && !isDupCol(c.cx, c.cy)) {
      if (role === 'column') {
        cols.push({
          id: `col_${cols.length}`,
          code: findNearbyColCode(c.cx, c.cy, cols.length),
          xFt: Number(c.cx.toFixed(2)),
          yFt: Number(c.cy.toFixed(2)),
          widthFt: Number(dia.toFixed(2)),
          depthFt: Number(dia.toFixed(2)),
          shape: 'circle',
          sourceKind: 'circle',
          layer: c.layer,
        });
      }
    }
  }

  // Mark any segment inside a detected column box as usedAsColumn so furniture fingerprinter ignores it
  for (const col of cols) {
    for (const s of segsFt) {
      const smx = (s.x1 + s.x2) / 2;
      const smy = (s.y1 + s.y2) / 2;
      if (
        Math.abs(smx - col.xFt) <= col.widthFt * 0.62 &&
        Math.abs(smy - col.yFt) <= col.depthFt * 0.62 &&
        s.len <= Math.max(col.widthFt, col.depthFt) * 1.55
      ) {
        s.usedAsColumn = true;
      }
    }
  }

  return cols.slice(0, 80);
}

// ============================================================================
// STEP 5: GEOMETRY-FIRST DOOR & WINDOW RECOGNIZER (ARCS, ATTRIB, LEADERS, CALLOUTS, SCHEDULES)
// ============================================================================

function recognizeOpenings(
  segsFt: WallSegFt[],
  arcsFt: Array<{ cx: number; cy: number; r: number; sweepDeg: number; startAngle: number; endAngle: number; layer: string }>,
  circlesFt: Array<{ cx: number; cy: number; r: number; layer: string; fromBlockId?: string }>,
  leadersFt: Array<{ vertices: Point2D[]; text?: string; layer: string }>,
  blockInstances: RawBlockInstance[],
  textsFt: Array<{ text: string; x: number; y: number; layer: string; isAttrib?: boolean; fromBlockId?: string }>,
  scheduleTable: Record<string, ScheduleOpeningSpec>,
  walls: CadDetectedWallOverlay[],
  layerRoleMap: Record<string, CadLayerRole>,
  viewMinX: number,
  viewMaxY: number,
  scale: number
): CadDetectedOpeningOverlay[] {
  const openings: CadDetectedOpeningOverlay[] = [];

  const isDuplicate = (
    kind: 'door' | 'window' | 'ventilator',
    x: number,
    y: number,
    tol = 2.0
  ): CadDetectedOpeningOverlay | undefined =>
    openings.find(
      (o) =>
        (o.kind === kind || (o.kind !== 'door' && kind !== 'door')) &&
        Math.hypot(o.xFt - x, o.yFt - y) < tol
    );

  const distToNearestWall = (x: number, y: number): number => {
    let best = Infinity;
    for (const w of walls) {
      const dx = w.x2Ft - w.x1Ft;
      const dy = w.y2Ft - w.y1Ft;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1e-4 ? Math.max(0, Math.min(1, ((x - w.x1Ft) * dx + (y - w.y1Ft) * dy) / lenSq)) : 0;
      const d = Math.hypot(x - (w.x1Ft + t * dx), y - (w.y1Ft + t * dy));
      if (d < best) best = d;
    }
    return best;
  };

  // Helper to apply a parsed D1/W1/MD/V1 tag onto an opening overlay
  const applyTagToOpening = (
    op: CadDetectedOpeningOverlay,
    rawText: string,
    origin: NonNullable<CadDetectedOpeningOverlay['tagOrigin']>,
    leaderFromFt?: Point2D
  ): boolean => {
    const parsedTag = parseOpeningTagAndDims(rawText);
    if (!parsedTag) return false;
    const sched = scheduleTable[parsedTag.normalizedCode];
    const defaults = defaultOpeningDimensions(parsedTag.kind, parsedTag.leafStyle || sched?.leafStyle, parsedTag.code);
    const tagWidth = parsedTag.widthFt ?? sched?.widthFt;
    const tagHeight = parsedTag.heightFt ?? sched?.heightFt ?? defaults.heightFt;
    const tagSill = parsedTag.sillHeightFt ?? sched?.sillHeightFt ?? defaults.sillHeightFt;
    const dimSource = parsedTag.hasInlineDims
      ? 'inline_tag'
      : sched?.widthFt !== undefined
        ? 'schedule_table'
        : op.dimensionSource || 'standard';

    op.code = parsedTag.code;
    op.tagOrigin = origin;
    if (leaderFromFt) op.leaderFromFt = leaderFromFt;
    if (parsedTag.isMainEntrance || sched?.isMainEntrance) op.isMainEntrance = true;
    if (parsedTag.leafStyle && (parsedTag.leafStyle !== 'single' || !op.leafStyle)) {
      op.leafStyle = parsedTag.leafStyle;
    } else if (sched?.leafStyle && (!op.leafStyle || op.leafStyle === 'single')) {
      op.leafStyle = sched.leafStyle;
    }
    if (tagWidth !== undefined) {
      op.widthFt = tagWidth;
      op.dimensionSource = dimSource;
    }
    op.heightFt = tagHeight;
    op.sillHeightFt = tagSill;
    if (parsedTag.kind === 'ventilator') op.kind = 'ventilator';
    return true;
  };

  // 1A. Combine native ARC + LWPOLYLINE bulge arcs WITH segmented polyline/spline fitted arcs!
  const openingSegs: OpeningSegFt[] = segsFt.map((s) => ({
    x1: s.x1,
    y1: s.y1,
    x2: s.x2,
    y2: s.y2,
    len: s.len,
    horiz: s.horiz,
    vert: s.vert,
    layer: s.layer,
    usedAsWall: s.usedAsWallPair || s.usedAsColumn,
    usedAsWindow: s.usedAsWindow,
    usedAsDoor: s.usedAsDoor,
  }));

  const nativeArcs: OpeningArcFt[] = arcsFt
    .filter((arc) => {
      const role = layerRoleMap[arc.layer] || 'auto';
      if (role === 'ignore' || role === 'furniture' || role === 'dimension' || role === 'text' || role === 'column') {
        return false;
      }
      const isSwingAngle = arc.sweepDeg >= 52 && arc.sweepDeg <= 135;
      const isDoorRadius = arc.r >= 1.65 && arc.r <= 5.5;
      return isDoorRadius && (isSwingAngle || role === 'door');
    })
    .map((a) => ({ ...a, yDown: false }));

  const segmentedArcs = detectSegmentedPolylineArcs(openingSegs, nativeArcs).filter((arc) => {
    const role = layerRoleMap[arc.layer] || 'auto';
    return role !== 'ignore' && role !== 'furniture' && role !== 'dimension' && role !== 'text' && role !== 'column';
  });

  const allDoorArcs = [...nativeArcs, ...segmentedArcs];
  const resolvedArcDoors = allDoorArcs.map((arc) => resolveArcDoorGeometry(arc, openingSegs, walls));
  const pairedArcDoors = pairDoubleLeafDoorArcs(resolvedArcDoors);

  for (const d of pairedArcDoors) {
    const snapped = snapOpeningToWallGap(d.xFt, d.yFt, d.widthFt, d.orientation, walls, 3.0);
    if (!isDuplicate('door', snapped.xFt, snapped.yFt, Math.max(2.1, snapped.widthFt * 0.48))) {
      openings.push({
        id: `op_door_${openings.length}`,
        kind: 'door',
        leafStyle: d.leafStyle,
        xFt: snapped.xFt,
        yFt: snapped.yFt,
        widthFt: Number(Math.max(2.0, Math.min(10.0, snapped.widthFt)).toFixed(2)),
        heightFt: 7.0,
        sillHeightFt: 0,
        orientation: snapped.orientation,
        swingNormalSign: d.swingNormalSign,
        hingeSide: d.hingeSide,
        tagOrigin: 'geometry',
        dimensionSource: 'geometry',
        layer: d.layer,
        source: 'arc_leaf',
      });
    }
  }

  // 1B. Sliding / pocket doors from staggered offset parallel panels
  const slidingDoors = detectSlidingDoorTracks(openingSegs, walls, (layer) => {
    const role = layerRoleMap[layer] || 'auto';
    return role !== 'ignore' && role !== 'furniture' && role !== 'dimension' && role !== 'text' && role !== 'column';
  });
  for (const sd of slidingDoors) {
    if (!isDuplicate('door', sd.xFt, sd.yFt, Math.max(2.4, sd.widthFt * 0.45))) {
      openings.push({
        id: `op_door_${openings.length}`,
        kind: 'door',
        leafStyle: 'sliding',
        xFt: sd.xFt,
        yFt: sd.yFt,
        widthFt: sd.widthFt,
        heightFt: 7.0,
        sillHeightFt: 0,
        orientation: sd.orientation,
        hingeSide: 'both',
        tagOrigin: 'geometry',
        dimensionSource: 'geometry',
        layer: sd.layer,
        source: 'arc_leaf',
      });
    }
  }

  // 1C. Doors from named OR unnamed INSERT blocks (including nested XREF blocks!) + direct ATTRIB tag binding!
  const consumedAttribTextCoords: Point2D[] = [];
  for (const blk of blockInstances) {
    const role = layerRoleMap[blk.layer] || 'auto';
    if (role === 'ignore' || role === 'column') continue;
    const bx = ((blk.minX + blk.maxX) / 2 - viewMinX) * scale;
    const by = (viewMaxY - (blk.minY + blk.maxY) / 2) * scale;
    const bw = (blk.maxX - blk.minX) * scale;
    const bh = (blk.maxY - blk.minY) * scale;
    const isDoorNamed = /\b(door|dr\b|shutter|d1|d2|d3|md\b|sd\d?|fd\d?|entry|sliding)/i.test(blk.blockName);
    const hasDoorSwing = blk.doorSwingArcs.some((a) => a.r * scale >= 1.65 && a.r * scale <= 5.5);
    const doorAttrib = blk.attribs?.find((a) => {
      const p = parseOpeningTagAndDims(a.text);
      return p?.kind === 'door';
    });

    if ((isDoorNamed || hasDoorSwing || role === 'door' || Boolean(doorAttrib)) && Math.max(bw, bh) >= 1.6 && Math.max(bw, bh) <= 10.5) {
      const prefOrient: 'H' | 'V' = bw >= bh ? 'H' : 'V';
      const snapped = snapOpeningToWallGap(bx, by, Math.max(bw, bh), prefOrient, walls, 2.8);
      const existing = isDuplicate('door', snapped.xFt, snapped.yFt, 2.5);
      if (existing) {
        // Bind block ATTRIB directly onto the already-detected arc door!
        if (doorAttrib && !existing.code) {
          applyTagToOpening(existing, doorAttrib.text, 'block_attrib');
          consumedAttribTextCoords.push({
            x: (doorAttrib.x - viewMinX) * scale,
            y: (viewMaxY - doorAttrib.y) * scale,
          });
        }
      } else {
        const blkUpper = blk.blockName.toUpperCase();
        const leafStyle =
          /SLID|POCKET/.test(blkUpper)
            ? 'sliding'
            : /FRENCH/.test(blkUpper)
              ? 'french'
              : /DOUBLE|DBL|TWIN/.test(blkUpper) || blk.doorSwingArcs.length >= 2 || snapped.widthFt >= 4.7
                ? 'double'
                : 'single';
        const op: CadDetectedOpeningOverlay = {
          id: `op_door_${openings.length}`,
          kind: 'door',
          leafStyle,
          xFt: snapped.xFt,
          yFt: snapped.yFt,
          widthFt: Number(Math.max(2.2, Math.min(9.5, snapped.widthFt)).toFixed(2)),
          heightFt: 7.0,
          sillHeightFt: 0,
          orientation: snapped.orientation,
          hingeSide: leafStyle === 'double' || leafStyle === 'french' || leafStyle === 'sliding' ? 'both' : 'left',
          tagOrigin: 'geometry',
          dimensionSource: 'geometry',
          layer: blk.layer,
          source: 'block',
        };
        if (doorAttrib) {
          applyTagToOpening(op, doorAttrib.text, 'block_attrib');
          consumedAttribTextCoords.push({
            x: (doorAttrib.x - viewMinX) * scale,
            y: (viewMaxY - doorAttrib.y) * scale,
          });
        }
        openings.push(op);
      }
    }
  }

  // 2A. Windows from 3–4 parallel collinear glazing LINE bundles (works on Layer 0!)
  const candWinH: number[] = [];
  const candWinV: number[] = [];
  for (let i = 0; i < segsFt.length; i++) {
    const s = segsFt[i];
    if (s.usedAsColumn || s.usedAsDoor) continue;
    const role = layerRoleMap[s.layer] || 'auto';
    if (role === 'ignore' || role === 'dimension' || role === 'text' || role === 'furniture' || role === 'column') continue;
    if (s.len < 1.4 || s.len > 14.5) continue;
    if (s.horiz) candWinH.push(i);
    else if (s.vert) candWinV.push(i);
  }

  const visitedWin = new Set<number>();
  const scanGlazingBundles = (indices: number[], isHoriz: boolean) => {
    for (let a = 0; a < indices.length; a++) {
      const ia = indices[a];
      if (visitedWin.has(ia)) continue;
      const sa = segsFt[ia];
      const aMin = isHoriz ? Math.min(sa.x1, sa.x2) : Math.min(sa.y1, sa.y2);
      const aMax = isHoriz ? Math.max(sa.x1, sa.x2) : Math.max(sa.y1, sa.y2);
      const aPerp = isHoriz ? (sa.y1 + sa.y2) / 2 : (sa.x1 + sa.x2) / 2;

      const group = [ia];
      let minPerp = aPerp;
      let maxPerp = aPerp;
      let minSpan = aMin;
      let maxSpan = aMax;

      for (let b = a + 1; b < indices.length; b++) {
        const ib = indices[b];
        if (visitedWin.has(ib)) continue;
        const sb = segsFt[ib];
        const bMin = isHoriz ? Math.min(sb.x1, sb.x2) : Math.min(sb.y1, sb.y2);
        const bMax = isHoriz ? Math.max(sb.x1, sb.x2) : Math.max(sb.y1, sb.y2);
        const bPerp = isHoriz ? (sb.y1 + sb.y2) / 2 : (sb.x1 + sb.x2) / 2;

        if (Math.abs(bPerp - aPerp) > 1.25) continue;
        const overlap = Math.min(aMax, bMax) - Math.max(aMin, bMin);
        const minLen = Math.min(sa.len, sb.len);
        if (overlap >= minLen * 0.72 && Math.abs(sa.len - sb.len) <= Math.max(1.2, sa.len * 0.25)) {
          group.push(ib);
          minPerp = Math.min(minPerp, bPerp);
          maxPerp = Math.max(maxPerp, bPerp);
          minSpan = Math.min(minSpan, bMin);
          maxSpan = Math.max(maxSpan, bMax);
        }
      }

      const roleA = layerRoleMap[sa.layer] || 'auto';
      const bandThicknessFt = maxPerp - minPerp;
      const spanFt = maxSpan - minSpan;
      const isGlazingBundle =
        (group.length >= 3 && group.length <= 7 && bandThicknessFt >= 0.12 && bandThicknessFt <= 1.35) ||
        (roleA === 'window' && group.length >= 2 && bandThicknessFt <= 1.5);

      if (isGlazingBundle && spanFt >= 1.4 && spanFt <= 14.5) {
        for (const gi of group) {
          visitedWin.add(gi);
          segsFt[gi].usedAsWindow = true;
        }
        const cx = isHoriz ? (minSpan + maxSpan) / 2 : (minPerp + maxPerp) / 2;
        const cy = isHoriz ? (minPerp + maxPerp) / 2 : (minSpan + maxSpan) / 2;
        const snapped = snapOpeningToWallGap(cx, cy, spanFt, isHoriz ? 'H' : 'V', walls, 2.2);
        if (!isDuplicate('window', snapped.xFt, snapped.yFt, 2.2)) {
          openings.push({
            id: `op_win_${openings.length}`,
            kind: spanFt <= 2.3 ? 'ventilator' : 'window',
            leafStyle: spanFt <= 2.3 ? 'louver' : 'casement',
            xFt: snapped.xFt,
            yFt: snapped.yFt,
            widthFt: Number(spanFt.toFixed(2)),
            heightFt: spanFt <= 2.3 ? 1.5 : 4.0,
            sillHeightFt: spanFt <= 2.3 ? 6.5 : 3.0,
            orientation: snapped.orientation,
            tagOrigin: 'geometry',
            dimensionSource: 'geometry',
            layer: sa.layer,
            source: 'glazing_lines',
          });
        }
      }
    }
  };

  scanGlazingBundles(candWinH, true);
  scanGlazingBundles(candWinV, false);

  // 2B. Windows from explicit 'window' layer blocks (with direct ATTRIB tag binding!)
  for (const blk of blockInstances) {
    const role = layerRoleMap[blk.layer] || 'auto';
    if (role === 'ignore' || role === 'column') continue;
    const isWinNamed = /\b(win|window|glaz|vent|w1|w2|w3|v1|v2|kw|bw)\b/i.test(blk.blockName);
    const winAttrib = blk.attribs?.find((a) => {
      const p = parseOpeningTagAndDims(a.text);
      return p?.kind === 'window' || p?.kind === 'ventilator';
    });
    if (!isWinNamed && role !== 'window' && !winAttrib) continue;
    const bx = ((blk.minX + blk.maxX) / 2 - viewMinX) * scale;
    const by = (viewMaxY - (blk.minY + blk.maxY) / 2) * scale;
    const bw = (blk.maxX - blk.minX) * scale;
    const bh = (blk.maxY - blk.minY) * scale;
    const span = Math.max(bw, bh);
    if (span >= 1.2 && span <= 15) {
      const snapped = snapOpeningToWallGap(bx, by, span, bw >= bh ? 'H' : 'V', walls, 2.4);
      const existing = isDuplicate('window', snapped.xFt, snapped.yFt, 2.4);
      if (existing) {
        if (winAttrib && !existing.code) {
          applyTagToOpening(existing, winAttrib.text, 'block_attrib');
          consumedAttribTextCoords.push({
            x: (winAttrib.x - viewMinX) * scale,
            y: (viewMaxY - winAttrib.y) * scale,
          });
        }
      } else {
        const isVent = /\b(vent|v1|v2|lv|exh)\b/i.test(blk.blockName) || (winAttrib && /^V\d/i.test(winAttrib.text.trim()));
        const op: CadDetectedOpeningOverlay = {
          id: `op_win_${openings.length}`,
          kind: isVent ? 'ventilator' : 'window',
          leafStyle: isVent ? 'louver' : 'casement',
          xFt: snapped.xFt,
          yFt: snapped.yFt,
          widthFt: Number(span.toFixed(2)),
          heightFt: isVent ? 1.5 : 4.0,
          sillHeightFt: isVent ? 6.5 : 3.0,
          orientation: snapped.orientation,
          tagOrigin: 'geometry',
          dimensionSource: 'geometry',
          layer: blk.layer,
          source: 'block',
        };
        if (winAttrib) {
          applyTagToOpening(op, winAttrib.text, 'block_attrib');
          consumedAttribTextCoords.push({
            x: (winAttrib.x - viewMinX) * scale,
            y: (viewMaxY - winAttrib.y) * scale,
          });
        }
        openings.push(op);
      }
    }
  }

  // 3A. Callout Bubbles (small circles r = 0.32 - 1.95 ft enclosing D1/W1/MD/V1 text)
  const calloutTextIdxSet = new Set<number>();
  const calloutBubbles: Array<{ cx: number; cy: number; r: number; textIdx: number; text: string; layer: string }> = [];
  for (const c of circlesFt) {
    if (c.r < 0.3 || c.r > 2.0) continue;
    for (let ti = 0; ti < textsFt.length; ti++) {
      const t = textsFt[ti];
      if (Math.hypot(t.x - c.cx, t.y - c.cy) <= Math.max(c.r * 1.25, 0.95) && parseOpeningTagAndDims(t.text)) {
        calloutBubbles.push({ cx: c.cx, cy: c.cy, r: c.r, textIdx: ti, text: t.text, layer: t.layer });
        calloutTextIdxSet.add(ti);
        break;
      }
    }
  }

  // 3B. LEADER / MLEADER Arrow Callout Linking (connects displaced D1/W1/MD/V1 tag or callout bubble straight to wall gap!)
  const consumedTextIdx = new Set<number>();
  for (const ld of leadersFt) {
    if (ld.vertices.length < 2) continue;
    const pFirst = ld.vertices[0];
    const pLast = ld.vertices[ld.vertices.length - 1];

    // Check which end has a nearby opening tag (or inline leader.text)
    const findTagNear = (pt: Point2D): { text: string; idx?: number; originPt: Point2D } | null => {
      // Check callout bubbles first
      const bubble = calloutBubbles.find((b) => Math.hypot(b.cx - pt.x, b.cy - pt.y) <= Math.max(b.r + 1.4, 2.8));
      if (bubble) return { text: bubble.text, idx: bubble.textIdx, originPt: { x: bubble.cx, y: bubble.cy } };
      // Check floating texts
      let bestIdx = -1;
      let bestD = 3.2;
      for (let ti = 0; ti < textsFt.length; ti++) {
        if (!parseOpeningTagAndDims(textsFt[ti].text)) continue;
        const d = Math.hypot(textsFt[ti].x - pt.x, textsFt[ti].y - pt.y);
        if (d < bestD) {
          bestD = d;
          bestIdx = ti;
        }
      }
      if (bestIdx >= 0) {
        return { text: textsFt[bestIdx].text, idx: bestIdx, originPt: { x: textsFt[bestIdx].x, y: textsFt[bestIdx].y } };
      }
      return null;
    };

    let tagHit: { text: string; idx?: number; originPt: Point2D } | null = null;
    let tipPt = pFirst;
    let tailPt = pLast;

    if (ld.text && parseOpeningTagAndDims(ld.text)) {
      // Inline MLEADER text sits at the tail; pick whichever endpoint is closer to a wall as tip
      const dFirst = distToNearestWall(pFirst.x, pFirst.y);
      const dLast = distToNearestWall(pLast.x, pLast.y);
      tipPt = dFirst <= dLast ? pFirst : pLast;
      tailPt = dFirst <= dLast ? pLast : pFirst;
      tagHit = { text: ld.text, originPt: tailPt };
    } else {
      const atLast = findTagNear(pLast);
      const atFirst = findTagNear(pFirst);
      if (atLast && !atFirst) {
        tagHit = atLast;
        tipPt = pFirst;
        tailPt = atLast.originPt;
      } else if (atFirst && !atLast) {
        tagHit = atFirst;
        tipPt = pLast;
        tailPt = atFirst.originPt;
      } else if (atLast && atFirst) {
        const dFirst = distToNearestWall(pFirst.x, pFirst.y);
        const dLast = distToNearestWall(pLast.x, pLast.y);
        if (dFirst <= dLast) {
          tagHit = atLast;
          tipPt = pFirst;
          tailPt = atLast.originPt;
        } else {
          tagHit = atFirst;
          tipPt = pLast;
          tailPt = atFirst.originPt;
        }
      }
    }

    if (!tagHit) continue;
    const parsedTag = parseOpeningTagAndDims(tagHit.text);
    if (!parsedTag) continue;
    if (tagHit.idx !== undefined) consumedTextIdx.add(tagHit.idx);

    const existing = isDuplicate(parsedTag.kind, tipPt.x, tipPt.y, 3.2);
    if (existing) {
      applyTagToOpening(existing, tagHit.text, 'leader_callout', {
        x: Number(tailPt.x.toFixed(2)),
        y: Number(tailPt.y.toFixed(2)),
      });
    } else {
      const sched = scheduleTable[parsedTag.normalizedCode];
      const defaults = defaultOpeningDimensions(parsedTag.kind, parsedTag.leafStyle || sched?.leafStyle, parsedTag.code);
      const widthFt = parsedTag.widthFt ?? sched?.widthFt ?? defaults.widthFt;
      const snapped = snapOpeningToWallGap(tipPt.x, tipPt.y, widthFt, null, walls, 3.8);
      const op: CadDetectedOpeningOverlay = {
        id: `op_tag_${openings.length}`,
        kind: parsedTag.kind,
        leafStyle: parsedTag.leafStyle || sched?.leafStyle || (parsedTag.kind === 'door' ? 'single' : parsedTag.kind === 'ventilator' ? 'louver' : 'casement'),
        xFt: snapped.xFt,
        yFt: snapped.yFt,
        widthFt: Number(widthFt.toFixed(2)),
        heightFt: parsedTag.heightFt ?? sched?.heightFt ?? defaults.heightFt,
        sillHeightFt: parsedTag.sillHeightFt ?? sched?.sillHeightFt ?? defaults.sillHeightFt,
        orientation: snapped.orientation,
        isMainEntrance: parsedTag.isMainEntrance || sched?.isMainEntrance,
        code: parsedTag.code,
        leaderFromFt: {
          x: Number(tailPt.x.toFixed(2)),
          y: Number(tailPt.y.toFixed(2)),
        },
        tagOrigin: 'leader_callout',
        dimensionSource: parsedTag.hasInlineDims ? 'inline_tag' : sched?.widthFt !== undefined ? 'schedule_table' : 'standard',
        layer: ld.layer,
        source: 'schedule_tag',
      };
      openings.push(op);
    }
  }

  // 3C. Remaining Floating TEXT / MTEXT & Callout Bubble Tags (D1 (900x2100), W2 5'x4', SD1, FD1, MD, V1)
  for (let ti = 0; ti < textsFt.length; ti++) {
    if (consumedTextIdx.has(ti)) continue;
    const t = textsFt[ti];
    if (consumedAttribTextCoords.some((p) => Math.hypot(p.x - t.x, p.y - t.y) < 0.35)) continue;

    const parsedTag = parseOpeningTagAndDims(t.text);
    if (!parsedTag) continue;

    const isBubble = calloutTextIdxSet.has(ti);
    const origin: NonNullable<CadDetectedOpeningOverlay['tagOrigin']> = t.isAttrib
      ? 'block_attrib'
      : isBubble
        ? 'callout_bubble'
        : 'floating_text';

    const existing = isDuplicate(parsedTag.kind, t.x, t.y, 4.8);
    if (existing) {
      applyTagToOpening(
        existing,
        t.text,
        origin,
        isBubble && Math.hypot(t.x - existing.xFt, t.y - existing.yFt) > 1.2
          ? { x: Number(t.x.toFixed(2)), y: Number(t.y.toFixed(2)) }
          : undefined
      );
      continue;
    }

    // No geometry hit nearby — require proximity to an actual structural wall so schedule table cells off to the side never spawn phantom openings!
    if (walls.length > 0) {
      let nearestWallDist = Infinity;
      for (const w of walls) {
        const dx = w.x2Ft - w.x1Ft;
        const dy = w.y2Ft - w.y1Ft;
        const l2 = dx * dx + dy * dy;
        const proj = l2 > 1e-6 ? Math.max(0, Math.min(1, ((t.x - w.x1Ft) * dx + (t.y - w.y1Ft) * dy) / l2)) : 0;
        const d = Math.hypot(t.x - (w.x1Ft + proj * dx), t.y - (w.y1Ft + proj * dy));
        if (d < nearestWallDist) nearestWallDist = d;
      }
      if (nearestWallDist > 5.5) continue;
    }

    const sched = scheduleTable[parsedTag.normalizedCode];
    const defaults = defaultOpeningDimensions(parsedTag.kind, parsedTag.leafStyle || sched?.leafStyle, parsedTag.code);
    const tagWidth = parsedTag.widthFt ?? sched?.widthFt;
    const tagHeight = parsedTag.heightFt ?? sched?.heightFt ?? defaults.heightFt;
    const tagSill = parsedTag.sillHeightFt ?? sched?.sillHeightFt ?? defaults.sillHeightFt;
    const dimSource = parsedTag.hasInlineDims
      ? 'inline_tag'
      : sched?.widthFt !== undefined
        ? 'schedule_table'
        : 'standard';
    const widthFt = tagWidth ?? defaults.widthFt;
    const snapped = snapOpeningToWallGap(t.x, t.y, widthFt, null, walls, 4.8);
    openings.push({
      id: `op_tag_${openings.length}`,
      kind: parsedTag.kind,
      leafStyle: parsedTag.leafStyle || sched?.leafStyle || (parsedTag.kind === 'door' ? 'single' : parsedTag.kind === 'ventilator' ? 'louver' : 'casement'),
      xFt: snapped.xFt,
      yFt: snapped.yFt,
      widthFt: Number((tagWidth ?? snapped.widthFt).toFixed(2)),
      heightFt: tagHeight,
      sillHeightFt: tagSill,
      orientation: snapped.orientation,
      isMainEntrance: parsedTag.isMainEntrance || sched?.isMainEntrance,
      code: parsedTag.code,
      leaderFromFt:
        isBubble && Math.hypot(t.x - snapped.xFt, t.y - snapped.yFt) > 1.2
          ? { x: Number(t.x.toFixed(2)), y: Number(t.y.toFixed(2)) }
          : undefined,
      tagOrigin: origin,
      dimensionSource: dimSource,
      layer: t.layer,
      source: 'schedule_tag',
    });
  }

  // Pass 4: Hydrate any remaining coded openings from the Sheet Schedule Table
  for (const op of openings) {
    if (!op.code) continue;
    const sched = scheduleTable[normalizeOpeningCode(op.code)];
    if (!sched) continue;
    if (op.dimensionSource !== 'inline_tag') {
      if (sched.widthFt !== undefined) {
        op.widthFt = sched.widthFt;
        op.dimensionSource = 'schedule_table';
      }
      if (sched.heightFt !== undefined) op.heightFt = sched.heightFt;
      if (sched.sillHeightFt !== undefined) op.sillHeightFt = sched.sillHeightFt;
      if (sched.leafStyle && (!op.leafStyle || op.leafStyle === 'single')) {
        op.leafStyle = sched.leafStyle;
      }
      if (!op.tagOrigin || op.tagOrigin === 'geometry') op.tagOrigin = 'schedule_table';
    }
  }

  return openings.slice(0, 160);
}

// ============================================================================
// STEP 6: GEOMETRIC FINGERPRINTING FOR UNNAMED BLOCKS & EXPLODED FURNITURE
// ============================================================================

function fingerprintFurnitureShape(
  wFt: number,
  dFt: number,
  stats: { lineCount: number; circleCount: number; arcCount: number; closedRectCount: number; hasDiagonalCross: boolean },
  roomTypeHint?: string
): CatalogMatch | null {
  const longSide = Math.max(wFt, dFt);
  const shortSide = Math.min(wFt, dFt);
  if (longSide < 1.1 || longSide > 11.5 || shortSide < 0.9 || shortSide > 8.5) return null;

  const rType = (roomTypeHint || '').toLowerCase();
  const isBath = /bath|toilet|wc|powder|restroom/.test(rType);
  const isKitchen = /kitchen|pantry/.test(rType);
  const isBed = /bed/.test(rType);
  const isLiving = /living|drawing|hall|lounge|family/.test(rType);
  const isDining = /dining/.test(rType);
  const isOffice = /study|office|cabin|library/.test(rType);
  const isPooja = /pooja|puja|mandir/.test(rType);

  // 1. Kitchen Hob (rect + 2-4 burner circles)
  if (stats.circleCount >= 2 && stats.circleCount <= 6 && longSide >= 1.6 && longSide <= 3.8 && shortSide >= 1.2 && shortSide <= 2.8) {
    if (isKitchen || stats.circleCount === 4 || stats.circleCount === 3) {
      return { catalogId: 'kitchen_hob', name: 'Gas Hob / Cooktop', category: 'kitchen', widthFt: wFt, depthFt: dFt };
    }
  }

  // 2. WC / Toilet (compact fixture with bowl circle/arc + cistern rect)
  if (
    longSide >= 1.6 &&
    longSide <= 3.0 &&
    shortSide >= 1.1 &&
    shortSide <= 2.3 &&
    (stats.circleCount >= 1 || stats.arcCount >= 1) &&
    (isBath || stats.lineCount >= 2)
  ) {
    if (isBath && longSide <= 1.85 && shortSide <= 1.65) {
      return { catalogId: 'washbasin', name: 'Washbasin', category: 'sanitary', widthFt: wFt, depthFt: dFt };
    }
    if (isBath || (stats.closedRectCount >= 1 && (stats.circleCount >= 1 || stats.arcCount >= 1))) {
      return { catalogId: 'wc_toilet', name: 'WC / Toilet', category: 'sanitary', widthFt: wFt, depthFt: dFt };
    }
  }

  // 3. Kitchen Sink (inside kitchen with 1-2 inner rects/drain circle)
  if (isKitchen && longSide >= 1.8 && longSide <= 4.0 && shortSide >= 1.3 && shortSide <= 2.6 && (stats.closedRectCount >= 1 || stats.circleCount >= 1)) {
    return { catalogId: 'kitchen_sink', name: 'Kitchen Sink', category: 'kitchen', widthFt: wFt, depthFt: dFt };
  }

  // 4. Double / King Bed (large rect ~5-7.5 ft x 5.5-8 ft with pillow/headboard sub-lines)
  if (longSide >= 5.6 && longSide <= 8.2 && shortSide >= 4.4 && shortSide <= 7.4 && (isBed || stats.lineCount >= 6 || stats.closedRectCount >= 2)) {
    return { catalogId: 'bed_king', name: 'Double Bed', category: 'bedroom', widthFt: wFt, depthFt: dFt };
  }

  // 5. Single Bed inside bedroom
  if (isBed && longSide >= 5.5 && longSide <= 7.4 && shortSide >= 2.6 && shortSide <= 4.3 && stats.lineCount >= 4) {
    return { catalogId: 'bed_single', name: 'Single Bed', category: 'bedroom', widthFt: wFt, depthFt: dFt };
  }

  // 6. Wardrobe (long shallow rect with cross/diagonal lines or sliding leaves)
  if (longSide >= 3.2 && longSide <= 10.5 && shortSide >= 1.3 && shortSide <= 2.6 && (stats.hasDiagonalCross || isBed)) {
    return { catalogId: 'wardrobe_large', name: 'Wardrobe', category: 'storage', widthFt: wFt, depthFt: dFt };
  }

  // 7. Sofa (wide rect ~4.8-9.5 ft x 2.2-3.8 ft with cushion/backrest divisions)
  if (longSide >= 4.6 && longSide <= 9.6 && shortSide >= 2.2 && shortSide <= 3.9 && (isLiving || stats.lineCount >= 6 || stats.closedRectCount >= 3)) {
    return { catalogId: 'sofa_3seat', name: 'Sofa Set', category: 'living', widthFt: wFt, depthFt: dFt };
  }

  // 8. Dining Table (medium-large rect surrounded by chair strokes)
  if (longSide >= 3.8 && longSide <= 9.0 && shortSide >= 2.6 && shortSide <= 5.8 && (isDining || (isLiving && stats.lineCount >= 10))) {
    return { catalogId: 'dining_6seat', name: 'Dining Table', category: 'dining', widthFt: wFt, depthFt: dFt };
  }

  // 9. Study / Work Desk
  if (isOffice && longSide >= 3.0 && longSide <= 6.8 && shortSide >= 1.6 && shortSide <= 3.4) {
    return { catalogId: 'study_desk', name: 'Study / Work Desk', category: 'office', widthFt: wFt, depthFt: dFt };
  }

  // 10. Pooja Mandir
  if (isPooja && longSide >= 1.8 && longSide <= 4.8 && shortSide >= 1.2 && shortSide <= 3.0) {
    return { catalogId: 'pooja_mandir', name: 'Pooja Mandir', category: 'pooja', widthFt: wFt, depthFt: dFt };
  }

  return null;
}

function recognizeFurniture(
  rooms: RoomEntity[],
  blockInstances: RawBlockInstance[],
  segsFt: WallSegFt[],
  circlesFt: Array<{ cx: number; cy: number; r: number; layer: string; fromBlockId?: string }>,
  arcsFt: Array<{ cx: number; cy: number; r: number; sweepDeg: number; layer: string; fromBlockId?: string }>,
  openings: CadDetectedOpeningOverlay[],
  layerRoleMap: Record<string, CadLayerRole>,
  viewMinX: number,
  viewMaxY: number,
  scale: number
): CadDetectedFurnitureOverlay[] {
  const detected: CadDetectedFurnitureOverlay[] = [];

  const findContainingRoom = (x: number, y: number): RoomEntity | undefined =>
    rooms.find((r) => x >= r.x - 0.5 && x <= r.x + r.width + 0.5 && y >= r.y - 0.5 && y <= r.y + r.height + 0.5);

  const isNearExisting = (x: number, y: number, tol = 1.6): boolean =>
    detected.some((d) => Math.hypot(d.xFt - x, d.yFt - y) < tol);

  const isNearOpening = (x: number, y: number): boolean =>
    openings.some((o) => Math.hypot(o.xFt - x, o.yFt - y) < Math.max(1.5, o.widthFt * 0.45));

  // Tier 1 & Tier 2: Named INSERT blocks AND Unnamed INSERT block geometry fingerprinting!
  const matchedBlockIds = new Set<string>();
  for (const blk of blockInstances) {
    const role = layerRoleMap[blk.layer] || 'auto';
    if (role === 'ignore' || role === 'wall' || role === 'column' || role === 'door' || role === 'window' || role === 'dimension' || role === 'text') {
      continue;
    }
    const hasLocalBounds =
      Number.isFinite(blk.localMinX) &&
      Number.isFinite(blk.localMaxX) &&
      blk.localMaxX > blk.localMinX &&
      blk.localMaxY > blk.localMinY;
    let cxRaw: number;
    let cyRaw: number;
    let wFt: number;
    let dFt: number;
    if (hasLocalBounds) {
      const midU = (blk.localMinX + blk.localMaxX) / 2;
      const midV = (blk.localMinY + blk.localMaxY) / 2;
      const cosR = Math.cos(blk.worldRotRad);
      const sinR = Math.sin(blk.worldRotRad);
      cxRaw = blk.x + midU * cosR - midV * sinR;
      cyRaw = blk.y + midU * sinR + midV * cosR;
      wFt = (blk.localMaxX - blk.localMinX) * scale;
      dFt = (blk.localMaxY - blk.localMinY) * scale;
    } else {
      cxRaw = (blk.minX + blk.maxX) / 2;
      cyRaw = (blk.minY + blk.maxY) / 2;
      wFt = (blk.maxX - blk.minX) * scale;
      dFt = (blk.maxY - blk.minY) * scale;
    }
    const cx = (cxRaw - viewMinX) * scale;
    const cy = (viewMaxY - cyRaw) * scale;
    wFt = Math.max(0.35, wFt);
    dFt = Math.max(0.35, dFt);
    if (wFt > 16 || dFt > 16) continue;
    // Skip door blocks that contain full door swing arcs
    if (blk.doorSwingArcs.some((a) => a.r * scale >= 1.8 && a.r * scale <= 5.0)) continue;

    const room = findContainingRoom(cx, cy);
    const namedHit = matchFurnitureByName(blk.blockName, blk.layer);
    if (namedHit) {
      if (!isNearExisting(cx, cy, 1.0)) {
        matchedBlockIds.add(blk.id);
        const rw = Number(Math.max(0.35, wFt || namedHit.widthFt).toFixed(2));
        const rd = Number(Math.max(0.35, dFt || namedHit.depthFt).toFixed(2));
        detected.push({
          id: `furn_blk_${detected.length}`,
          catalogId: namedHit.catalogId,
          name: namedHit.name,
          category: namedHit.category,
          xFt: Number(cx.toFixed(2)),
          yFt: Number(cy.toFixed(2)),
          widthFt: rw,
          depthFt: rd,
          areaSqFt: Number((rw * rd).toFixed(1)),
          rotationDeg: hasLocalBounds ? blk.rotationDeg : 0,
          layer: blk.layer,
          sourceKind: 'named_block',
          sourceLabel: `Block "${blk.blockName}"`,
          roomId: room?.id,
        });
      }
      continue;
    }

    // Tier 2: Unnamed / anonymous block geometric fingerprint (A$C..., *U..., BLK_01)
    const fpHit = fingerprintFurnitureShape(
      wFt,
      dFt,
      {
        lineCount: blk.lineCount,
        circleCount: blk.circleCount,
        arcCount: blk.arcCount,
        closedRectCount: blk.closedRectCount,
        hasDiagonalCross: blk.hasDiagonalCross,
      },
      room?.roomType
    );
    if (fpHit && !isNearExisting(cx, cy, 1.2)) {
      matchedBlockIds.add(blk.id);
      detected.push({
        id: `furn_fp_${detected.length}`,
        catalogId: fpHit.catalogId,
        name: fpHit.name,
        category: fpHit.category,
        xFt: Number(cx.toFixed(2)),
        yFt: Number(cy.toFixed(2)),
        widthFt: Number(wFt.toFixed(2)),
        depthFt: Number(dFt.toFixed(2)),
        rotationDeg: hasLocalBounds ? blk.rotationDeg : 0,
        layer: blk.layer,
        sourceKind: 'unnamed_block_fingerprint',
        sourceLabel: `Shape fingerprint (${blk.blockName})`,
        roomId: room?.id,
      });
    }
  }

  // Tier 3: Exploded raw lines/circles inside rooms -> Spatial Proximity Clustering!
  interface ClusterPrim {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    kind: 'line' | 'circle' | 'arc';
    layer: string;
    isDiag?: boolean;
  }

  for (const room of rooms) {
    const prims: ClusterPrim[] = [];
    const padIn = 0.25;
    const rx1 = room.x + padIn;
    const ry1 = room.y + padIn;
    const rx2 = room.x + room.width - padIn;
    const ry2 = room.y + room.height - padIn;
    if (rx2 <= rx1 || ry2 <= ry1) continue;

    for (const s of segsFt) {
      if (s.usedAsWallPair || s.usedAsWindow || s.usedAsColumn || s.usedAsDoor) continue;
      if (s.fromBlockId && matchedBlockIds.has(s.fromBlockId)) continue;
      const role = layerRoleMap[s.layer] || 'auto';
      if (role !== 'furniture' && role !== 'auto') continue;
      if (s.len > 8.5 || s.len < 0.2) continue;
      const mx = (s.x1 + s.x2) / 2;
      const my = (s.y1 + s.y2) / 2;
      if (mx < rx1 || mx > rx2 || my < ry1 || my > ry2) continue;
      if (isNearOpening(mx, my)) continue;
      const ang = Math.abs(Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * (180 / Math.PI)) % 90;
      prims.push({
        minX: Math.min(s.x1, s.x2),
        maxX: Math.max(s.x1, s.x2),
        minY: Math.min(s.y1, s.y2),
        maxY: Math.max(s.y1, s.y2),
        kind: 'line',
        layer: s.layer,
        isDiag: ang > 20 && ang < 70,
      });
    }

    for (const c of circlesFt) {
      if (c.fromBlockId && matchedBlockIds.has(c.fromBlockId)) continue;
      const role = layerRoleMap[c.layer] || 'auto';
      if (role !== 'furniture' && role !== 'auto') continue;
      if (c.r > 2.5 || c.r < 0.08) continue;
      if (c.cx < rx1 || c.cx > rx2 || c.cy < ry1 || c.cy > ry2) continue;
      prims.push({
        minX: c.cx - c.r,
        maxX: c.cx + c.r,
        minY: c.cy - c.r,
        maxY: c.cy + c.r,
        kind: 'circle',
        layer: c.layer,
      });
    }

    for (const a of arcsFt) {
      if (a.fromBlockId && matchedBlockIds.has(a.fromBlockId)) continue;
      const role = layerRoleMap[a.layer] || 'auto';
      if (role !== 'furniture' && role !== 'auto') continue;
      if (a.r > 2.0 || a.r < 0.1) continue; // skip door swings (>2 ft)
      if (a.cx < rx1 || a.cx > rx2 || a.cy < ry1 || a.cy > ry2) continue;
      prims.push({
        minX: a.cx - a.r,
        maxX: a.cx + a.r,
        minY: a.cy - a.r,
        maxY: a.cy + a.r,
        kind: 'arc',
        layer: a.layer,
      });
    }

    // Skip overly dense hatch noise inside a room
    if (prims.length < 3 || prims.length > 420) continue;

    // Proximity clustering (0.42 ft touch tolerance)
    const used = new Uint8Array(prims.length);
    const tol = 0.42;
    for (let i = 0; i < prims.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const stack = [i];
      let cMinX = prims[i].minX;
      let cMaxX = prims[i].maxX;
      let cMinY = prims[i].minY;
      let cMaxY = prims[i].maxY;
      let lineCount = 0;
      let circleCount = 0;
      let arcCount = 0;
      let hasDiagonalCross = false;
      const layer = prims[i].layer;

      while (stack.length > 0) {
        const idx = stack.pop()!;
        const p = prims[idx];
        if (p.kind === 'line') lineCount++;
        else if (p.kind === 'circle') circleCount++;
        else arcCount++;
        if (p.isDiag) hasDiagonalCross = true;

        cMinX = Math.min(cMinX, p.minX);
        cMaxX = Math.max(cMaxX, p.maxX);
        cMinY = Math.min(cMinY, p.minY);
        cMaxY = Math.max(cMaxY, p.maxY);

        for (let j = 0; j < prims.length; j++) {
          if (used[j]) continue;
          const q = prims[j];
          if (
            q.minX <= p.maxX + tol &&
            q.maxX >= p.minX - tol &&
            q.minY <= p.maxY + tol &&
            q.maxY >= p.minY - tol
          ) {
            used[j] = 1;
            stack.push(j);
          }
        }
      }

      const wFt = cMaxX - cMinX;
      const dFt = cMaxY - cMinY;
      const cx = (cMinX + cMaxX) / 2;
      const cy = (cMinY + cMaxY) / 2;
      if (lineCount + circleCount + arcCount < 3) continue;
      if (isNearExisting(cx, cy, 1.5)) continue;

      const hit = fingerprintFurnitureShape(
        wFt,
        dFt,
        {
          lineCount,
          circleCount,
          arcCount,
          closedRectCount: lineCount >= 4 ? 1 : 0,
          hasDiagonalCross,
        },
        room.roomType
      );
      if (hit) {
        detected.push({
          id: `furn_exp_${detected.length}`,
          catalogId: hit.catalogId,
          name: hit.name,
          category: hit.category,
          xFt: Number(cx.toFixed(2)),
          yFt: Number(cy.toFixed(2)),
          widthFt: Number(wFt.toFixed(1)),
          depthFt: Number(dFt.toFixed(1)),
          rotationDeg: 0,
          layer,
          sourceKind: 'exploded_cluster',
          sourceLabel: `Exploded lines (${lineCount}L·${circleCount}C)`,
          roomId: room.id,
        });
      }
    }
  }

  return detected.slice(0, 160);
}

// ============================================================================
// MAIN SOLVER: RE-RUNNABLE LIVE IN <150ms WHEN USER REMAPS LAYERS OR SHEETS!
// ============================================================================

export function solveCadAst(ast: CadPreparedAst, options: CadSolveOptions = {}): CadRecognitionResult {
  const overrides = options.layerRoleOverrides || {};

  // 1. Compute per-layer stats & effective role map
  const layerDetailStats = new Map<string, { lines: number; arcs: number; circles: number; texts: number; inserts: number }>();
  const ensureStat = (layer: string) => {
    let st = layerDetailStats.get(layer);
    if (!st) {
      st = { lines: 0, arcs: 0, circles: 0, texts: 0, inserts: 0 };
      layerDetailStats.set(layer, st);
    }
    return st;
  };
  for (const l of ast.lines) ensureStat(l.layer).lines++;
  for (const a of ast.arcs) ensureStat(a.layer).arcs++;
  for (const c of ast.circles) ensureStat(c.layer).circles++;
  for (const t of ast.texts) ensureStat(t.layer).texts++;
  for (const b of ast.blockInstances) ensureStat(b.layer).inserts++;

  const layerNames = Array.from(new Set([...Object.keys(ast.layerCounts), ...layerDetailStats.keys()])).sort((a, b) => {
    return (ast.layerCounts[b] || 0) - (ast.layerCounts[a] || 0);
  });

  const inferredRoleMap: Record<string, CadLayerRole> = {};
  const effectiveRoleMap: Record<string, CadLayerRole> = {};
  for (const name of layerNames) {
    const inferred = inferLayerRole(name, layerDetailStats.get(name));
    inferredRoleMap[name] = inferred;
    effectiveRoleMap[name] = overrides[name] && overrides[name] !== 'auto' ? overrides[name] : overrides[name] === 'auto' ? 'auto' : inferred;
  }

  // 2. Detect multi-sheet regions & apply user selection
  const sheetRegions = detectSheetRegions(ast, effectiveRoleMap);
  if (options.selectedRegionIds && options.selectedRegionIds.length > 0) {
    const selSet = new Set(options.selectedRegionIds);
    for (const r of sheetRegions) {
      r.selected = selSet.has(r.id);
    }
  }
  const activeRegions = sheetRegions.filter((r) => r.selected);
  const primaryRegion = activeRegions[0] || sheetRegions[0];

  // Primary viewport bounds
  const viewMinX = primaryRegion.boundsRaw.minX;
  const viewMinY = primaryRegion.boundsRaw.minY;
  const viewMaxX = primaryRegion.boundsRaw.maxX;
  const viewMaxY = primaryRegion.boundsRaw.maxY;
  const spanX = Math.max(0.01, viewMaxX - viewMinX);
  const spanY = Math.max(0.01, viewMaxY - viewMinY);

  const inView = (x: number, y: number, padFrac = 0.05) =>
    x >= viewMinX - spanX * padFrac &&
    x <= viewMaxX + spanX * padFrac &&
    y >= viewMinY - spanY * padFrac &&
    y <= viewMaxY + spanY * padFrac;

  const gapSnapToleranceFt = Math.max(0.15, Math.min(1.25, options.gapSnapToleranceFt ?? 0.4));
  const wallThicknessPreset: CadWallThicknessPreset = options.wallThicknessPreset ?? 'standard_9_6';

  // 3. Merge nearby room text + dimension text lines inside active viewport
  const viewTextsRaw = ast.texts.filter((t) => effectiveRoleMap[t.layer] !== 'ignore' && inView(t.x, t.y));
  const mergedTexts: Array<{ text: string; x: number; y: number; layer: string; isAttrib?: boolean; fromBlockId?: string }> = [];
  const usedTxt = new Set<number>();
  const mergeY = Math.max(spanY * 0.03, 0.5);
  const mergeX = Math.max(spanX * 0.06, 0.5);

  for (let i = 0; i < viewTextsRaw.length; i++) {
    if (usedTxt.has(i)) continue;
    const base = viewTextsRaw[i];
    let combined = base.text;
    if (isLikelyRoomText(base.text) && !parseRoomLabelAndDims(base.text).hasExplicitDims) {
      for (let j = 0; j < viewTextsRaw.length; j++) {
        if (i === j || usedTxt.has(j)) continue;
        const cand = viewTextsRaw[j];
        if (
          /^\d{3,5}\s*[x×*]\s*\d{3,5}|^\d{1,2}\s*['’]/.test(cand.text.trim()) &&
          Math.abs(cand.x - base.x) <= mergeX &&
          Math.abs(cand.y - base.y) <= mergeY
        ) {
          combined = `${base.text} ${cand.text}`;
          usedTxt.add(j);
          break;
        }
      }
    }
    usedTxt.add(i);
    mergedTexts.push({
      text: combined,
      x: base.x,
      y: base.y,
      layer: base.layer,
      isAttrib: base.isAttrib,
      fromBlockId: base.fromBlockId,
    });
  }

  const planRoomTexts = mergedTexts
    .filter((t) => effectiveRoleMap[t.layer] === 'text' ? !DOOR_CODE_RE.test(t.text) && !WINDOW_CODE_RE.test(t.text) && t.text.length >= 2 && /[A-Za-z]{2,}/.test(t.text) && !NON_ROOM_SHEET_RE.test(t.text) : isLikelyRoomText(t.text))
    .map((t) => ({ ...t, parsed: parseRoomLabelAndDims(t.text) }));

  const viewArcsRaw = ast.arcs.filter((a) => effectiveRoleMap[a.layer] !== 'ignore' && inView(a.cx, a.cy));

  // 4. Calibrate CAD-to-feet scale
  const calibrated = calibrateCadScale(ast, spanX, spanY, planRoomTexts, viewArcsRaw, options.unitOverride);
  const scale = calibrated.scale;
  const rawWFt = spanX * scale;
  const rawHFt = spanY * scale;
  const minDimBoost = Math.max(rawWFt, rawHFt) < 14 ? 14 / Math.max(0.01, Math.max(rawWFt, rawHFt)) : 1;
  const widthFt = Number((rawWFt * minDimBoost).toFixed(2));
  const heightFt = Number((rawHFt * minDimBoost).toFixed(2));

  // Transform active viewport primitives into feet (top-left origin!)
  const viewLinesRaw = ast.lines.filter(
    (l) => effectiveRoleMap[l.layer] !== 'ignore' && (inView(l.x1, l.y1) || inView(l.x2, l.y2))
  );
  const segsFt: WallSegFt[] = [];
  for (const l of viewLinesRaw) {
    const x1 = (l.x1 - viewMinX) * scale;
    const y1 = (viewMaxY - l.y1) * scale;
    const x2 = (l.x2 - viewMinX) * scale;
    const y2 = (viewMaxY - l.y2) * scale;
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    const len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    segsFt.push({
      x1,
      y1,
      x2,
      y2,
      len,
      horiz: dy <= Math.max(0.18, len * 0.06),
      vert: dx <= Math.max(0.18, len * 0.06),
      layer: l.layer,
      fromBlockId: l.fromBlockId,
    });
  }

  const arcsFt = viewArcsRaw.map((a) => {
    let sw = a.endAngle - a.startAngle;
    while (sw < 0) sw += Math.PI * 2;
    while (sw > Math.PI * 2) sw -= Math.PI * 2;
    return {
      cx: (a.cx - viewMinX) * scale,
      cy: (viewMaxY - a.cy) * scale,
      r: a.r * scale,
      sweepDeg: (sw * 180) / Math.PI,
      startAngle: a.startAngle,
      endAngle: a.endAngle,
      layer: a.layer,
      fromBlockId: a.fromBlockId,
    };
  });

  const circlesFt = ast.circles
    .filter((c) => effectiveRoleMap[c.layer] !== 'ignore' && inView(c.cx, c.cy))
    .map((c) => ({
      cx: (c.cx - viewMinX) * scale,
      cy: (viewMaxY - c.cy) * scale,
      r: c.r * scale,
      layer: c.layer,
      fromBlockId: c.fromBlockId,
    }));

  const textsFt = mergedTexts.map((t) => ({
    text: t.text,
    x: (t.x - viewMinX) * scale,
    y: (viewMaxY - t.y) * scale,
    layer: t.layer,
    isAttrib: t.isAttrib,
    fromBlockId: t.fromBlockId,
  }));

  const leadersFt = (ast.leaders || [])
    .filter((ld) => effectiveRoleMap[ld.layer] !== 'ignore' && ld.vertices.some((v) => inView(v.x, v.y)))
    .map((ld) => ({
      vertices: ld.vertices.map((v) => ({
        x: (v.x - viewMinX) * scale,
        y: (viewMaxY - v.y) * scale,
      })),
      text: ld.text,
      layer: ld.layer,
    }));

  const viewHatches = (ast.hatches || []).filter(
    (h) => effectiveRoleMap[h.layer] !== 'ignore' && inView((h.minX + h.maxX) / 2, (h.minY + h.maxY) / 2)
  );

  // Exclude giant whole-plan XREF container wrappers (>60% of drawing span) while keeping nested component blocks!
  const viewBlocks = ast.blockInstances.filter((b) => {
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    if (!inView(cx, cy)) return false;
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    if (bw > spanX * 0.62 && bh > spanY * 0.62) return false;
    return true;
  });

  // 5. Detect Open Double-Line Walls (with micro-gap healing, angled walls, ray-cast perimeter & 9"/6"/4.5" auto-classification) & RCC Structural Columns
  const wallSolve = detectDoubleLineWalls(
    segsFt,
    effectiveRoleMap,
    gapSnapToleranceFt,
    wallThicknessPreset,
    options.wallLayerClassOverrides
  );
  if (options.wallClassOverrides) {
    for (const w of wallSolve.walls) {
      const ov = options.wallClassOverrides[w.id];
      if (!ov) continue;
      if (ov === 'ignore') {
        w.ignored = true;
        w.classificationReason = 'Excluded in pre-import mapping';
      } else if (ov === 'exterior_9in') {
        w.ignored = false;
        w.wallClass = 'exterior_9in';
        w.kind = 'exterior';
        w.thicknessIn = 9;
        w.classificationReason = 'Manual override · 9" exterior';
      } else if (ov === 'interior_6in') {
        w.ignored = false;
        w.wallClass = 'interior_6in';
        w.kind = 'interior';
        w.thicknessIn = 6;
        w.classificationReason = 'Manual override · 6" interior';
      } else if (ov === 'partition_4_5in') {
        w.ignored = false;
        w.wallClass = 'partition_4_5in';
        w.kind = 'interior';
        w.thicknessIn = 4.5;
        w.classificationReason = 'Manual override · 4.5" partition';
      }
    }
  }
  const detectedColumns = detectStructuralColumns(
    segsFt,
    circlesFt,
    ast.closedPolys,
    viewHatches,
    viewBlocks,
    textsFt,
    wallSolve.walls,
    effectiveRoleMap,
    viewMinX,
    viewMaxY,
    scale
  );
  const ignoredColSet = new Set(options.ignoredColumnIds || []);
  for (const col of detectedColumns) {
    if (ignoredColSet.has(col.id)) col.ignored = true;
  }

  // 5B. Extract Sheet-Wide Door & Window Schedule Table (scans entire drawing, including schedule margins!)
  const scheduleTable = extractOpeningScheduleTable(
    ast.texts.map((t) => ({ text: t.text, x: t.x, y: t.y, layer: t.layer }))
  );
  const scheduleEntriesCount = Object.keys(scheduleTable).length;

  // 6. Recognize Doors, Windows & Ventilators (Arcs, Block ATTRIBs, Leaders, Callout Bubbles, Schedule Tables)
  const detectedOpenings = recognizeOpenings(
    segsFt,
    arcsFt,
    circlesFt,
    leadersFt,
    viewBlocks,
    textsFt,
    scheduleTable,
    wallSolve.walls,
    effectiveRoleMap,
    viewMinX,
    viewMaxY,
    scale
  );

  // Apply user overrides on openings (Door <-> Window <-> Ventilator / Ignore / Inline Tag & Dimension Overrides)
  const ignoredOpSet = new Set(options.ignoredOpeningIds || []);
  for (const op of detectedOpenings) {
    if (ignoredOpSet.has(op.id)) op.ignored = true;
    if (options.openingKindOverrides?.[op.id]) {
      op.kind = options.openingKindOverrides[op.id];
    }
    const tagOv = options.openingTagOverrides?.[op.id];
    if (tagOv) {
      if (tagOv.kind) op.kind = tagOv.kind;
      if (tagOv.code !== undefined) {
        const cleanCode = tagOv.code.trim().toUpperCase();
        op.code = cleanCode || undefined;
        op.tagOrigin = 'manual_override';
        if (cleanCode) {
          const parsedOv = parseOpeningTagAndDims(cleanCode);
          if (parsedOv?.isMainEntrance) op.isMainEntrance = true;
          const sched = scheduleTable[normalizeOpeningCode(cleanCode)];
          if (sched) {
            if (tagOv.widthFt === undefined && sched.widthFt !== undefined) {
              op.widthFt = sched.widthFt;
              op.dimensionSource = 'schedule_table';
            }
            if (tagOv.heightFt === undefined && sched.heightFt !== undefined) {
              op.heightFt = sched.heightFt;
            }
            if (sched.isMainEntrance) op.isMainEntrance = true;
          }
        }
      }
      if (typeof tagOv.widthFt === 'number' && Number.isFinite(tagOv.widthFt) && tagOv.widthFt >= 1 && tagOv.widthFt <= 20) {
        op.widthFt = Number(tagOv.widthFt.toFixed(2));
        op.dimensionSource = 'inline_tag';
        op.tagOrigin = 'manual_override';
      }
      if (typeof tagOv.heightFt === 'number' && Number.isFinite(tagOv.heightFt) && tagOv.heightFt >= 1 && tagOv.heightFt <= 14) {
        op.heightFt = Number(tagOv.heightFt.toFixed(2));
        op.tagOrigin = 'manual_override';
      }
    }
  }

  // 7. Reconstruct Closed Room Loops via Tolerance-Aware Flood-Fill Polygon Tracer + Closed Polylines + Labels
  const cavities = reconstructRoomsByGapBridgedFloodFill(
    widthFt,
    heightFt,
    wallSolve.walls,
    segsFt,
    detectedOpenings,
    effectiveRoleMap,
    wallSolve.hWallCoords,
    wallSolve.vWallCoords,
    gapSnapToleranceFt
  );

  const pointInPolygon = (px: number, py: number, poly: Point2D[]): boolean => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const planTextsFt = planRoomTexts.map((rt) => ({
    ...rt,
    xFt: (rt.x - viewMinX) * scale,
    yFt: (viewMaxY - rt.y) * scale,
  }));

  let rooms: RoomEntity[] = [];
  const usedLabelIndices = new Set<number>();

  // Strategy A: Use flood-fill wall cavities with true closed loop polygons (L-shaped, T-junction & angled rooms!)
  if (cavities.length >= 2) {
    cavities.forEach((cav, cIdx) => {
      const insideLabels = planTextsFt
        .map((pt, idx) => ({ pt, idx }))
        .filter(({ pt, idx }) => {
          if (usedLabelIndices.has(idx)) return false;
          if (cav.polygon && cav.polygon.length >= 3) {
            return pointInPolygon(pt.xFt, pt.yFt, cav.polygon);
          }
          return (
            pt.xFt >= cav.x - 0.8 &&
            pt.xFt <= cav.x + cav.width + 0.8 &&
            pt.yFt >= cav.y - 0.8 &&
            pt.yFt <= cav.y + cav.height + 0.8
          );
        });

      const loopKindTag = cav.isPolygonal && cav.polygon ? `Polygonal loop (${cav.polygon.length}v)` : 'Closed wall loop';

      if (insideLabels.length === 0) {
        rooms.push({
          id: `cad_room_${cIdx}`,
          name: `Space ${cIdx + 1}`,
          roomType: cav.areaSqFt < 48 ? 'bathroom' : cav.areaSqFt > 180 ? 'living_room' : 'bedroom',
          x: cav.x,
          y: cav.y,
          width: cav.width,
          height: cav.height,
          polygon: cav.polygon,
          areaSqFt: cav.areaSqFt,
          doorWall: 'N',
          windowWalls: [],
          openings: [],
          furniture: [],
          confidencePct: 84,
          detectionEvidence: `${loopKindTag} (${Math.round(cav.areaSqFt)} sq.ft)`,
        });
      } else if (insideLabels.length === 1) {
        const { pt, idx } = insideLabels[0];
        usedLabelIndices.add(idx);
        rooms.push({
          id: `cad_room_${cIdx}`,
          name: pt.parsed.cleanName,
          roomType: inferRoomTypeFromLabel(pt.parsed.cleanName),
          x: cav.x,
          y: cav.y,
          width: cav.width,
          height: cav.height,
          polygon: cav.polygon,
          areaSqFt: cav.areaSqFt,
          doorWall: 'N',
          windowWalls: [],
          openings: [],
          furniture: [],
          confidencePct: 95,
          detectionEvidence: `${loopKindTag} + label "${pt.parsed.cleanName}"`,
        });
      } else {
        // Subdivide large open-plan cavity (e.g., Living + Dining) cleanly between labels
        const sorted = [...insideLabels].sort((a, b) =>
          cav.width >= cav.height ? a.pt.xFt - b.pt.xFt : a.pt.yFt - b.pt.yFt
        );
        sorted.forEach(({ pt, idx }, sIdx) => {
          usedLabelIndices.add(idx);
          const fracStart = sIdx / sorted.length;
          const fracEnd = (sIdx + 1) / sorted.length;
          const rx = cav.width >= cav.height ? cav.x + cav.width * fracStart : cav.x;
          const rw = cav.width >= cav.height ? cav.width * (fracEnd - fracStart) : cav.width;
          const ry = cav.width >= cav.height ? cav.y : cav.y + cav.height * fracStart;
          const rh = cav.width >= cav.height ? cav.height : cav.height * (fracEnd - fracStart);
          rooms.push({
            id: `cad_room_${cIdx}_${sIdx}`,
            name: pt.parsed.cleanName,
            roomType: inferRoomTypeFromLabel(pt.parsed.cleanName),
            x: Number(rx.toFixed(1)),
            y: Number(ry.toFixed(1)),
            width: Number(Math.max(3.5, rw).toFixed(1)),
            height: Number(Math.max(3.5, rh).toFixed(1)),
            doorWall: 'N',
            windowWalls: [],
            openings: [],
            furniture: [],
            confidencePct: 90,
            detectionEvidence: `Open-plan wall cavity split + label "${pt.parsed.cleanName}"`,
          });
        });
      }
    });
  }

  // Strategy B: Fallback to closed polylines + dimensioned room labels if flood-fill didn't form >= 2 cavities
  if (rooms.length < 2) {
    const viewClosedPolys = ast.closedPolys
      .filter((p) => {
        const role = effectiveRoleMap[p.layer] || 'auto';
        if (role !== 'wall' && role !== 'auto') return false;
        const cx = (p.minX + p.maxX) / 2;
        const cy = (p.minY + p.maxY) / 2;
        if (!inView(cx, cy)) return false;
        const w = (p.maxX - p.minX) * scale;
        const h = (p.maxY - p.minY) * scale;
        const area = w * h;
        return w >= 3.2 && h >= 3.2 && area >= 14 && area <= widthFt * heightFt * 0.52;
      })
      .sort((a, b) => a.area - b.area);

    const buildPolyMeta = (p: RawClosedPoly, rx: number, ry: number, rw: number, rh: number) => {
      const polyPtsFt: Point2D[] = p.pts.map((pt) => ({
        x: Number(Math.max(0, Math.min(widthFt, (pt.x - viewMinX) * scale)).toFixed(2)),
        y: Number(Math.max(0, Math.min(heightFt, (viewMaxY - pt.y) * scale)).toFixed(2)),
      }));
      const uniquePoly = polyPtsFt.filter(
        (pt, pi) => pi === 0 || Math.hypot(pt.x - polyPtsFt[pi - 1].x, pt.y - polyPtsFt[pi - 1].y) > 0.25
      );
      if (
        uniquePoly.length > 3 &&
        Math.hypot(uniquePoly[0].x - uniquePoly[uniquePoly.length - 1].x, uniquePoly[0].y - uniquePoly[uniquePoly.length - 1].y) < 0.25
      ) {
        uniquePoly.pop();
      }
      const hasAngled = uniquePoly.some((a, i) => {
        const b = uniquePoly[(i + 1) % uniquePoly.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 1.0) return false;
        const ang = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90;
        return ang > 8 && ang < 82;
      });
      const isNonRectPoly = uniquePoly.length >= 3 && uniquePoly.length <= 26 && (uniquePoly.length >= 5 || hasAngled);
      const areaSqFt = isNonRectPoly ? computePolygonAreaSqFt(uniquePoly) : rw * rh;
      return {
        polygon: isNonRectPoly ? uniquePoly : undefined,
        areaSqFt: Number((areaSqFt > 10 ? areaSqFt : rw * rh).toFixed(1)),
      };
    };

    if (planTextsFt.length >= 2) {
      const usedPoly = new Set<number>();
      rooms = planTextsFt.slice(0, 26).map((rt, idx) => {
        const rType = inferRoomTypeFromLabel(rt.parsed.cleanName);
        const matchIdx = viewClosedPolys.findIndex(
          (p, pi) =>
            !usedPoly.has(pi) &&
            rt.x >= p.minX &&
            rt.x <= p.maxX &&
            rt.y >= p.minY &&
            rt.y <= p.maxY
        );
        if (matchIdx >= 0) {
          usedPoly.add(matchIdx);
          const p = viewClosedPolys[matchIdx];
          const rx = Number(Math.max(0, (p.minX - viewMinX) * scale).toFixed(1));
          const ry = Number(Math.max(0, (viewMaxY - p.maxY) * scale).toFixed(1));
          const rw = Number(Math.max(3.5, Math.min(widthFt - rx, (p.maxX - p.minX) * scale)).toFixed(1));
          const rh = Number(Math.max(3.5, Math.min(heightFt - ry, (p.maxY - p.minY) * scale)).toFixed(1));
          const meta = buildPolyMeta(p, rx, ry, rw, rh);
          return {
            id: `cad_room_${idx}`,
            name: rt.parsed.cleanName,
            roomType: rType,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            polygon: meta.polygon,
            areaSqFt: meta.areaSqFt,
            doorWall: 'N',
            windowWalls: [],
            openings: [],
            furniture: [],
            confidencePct: 92,
            detectionEvidence: `Closed CAD polyline (${p.layer}) + label`,
          };
        }
        const rw = Math.max(4, Math.min(widthFt * 0.55, rt.parsed.widthFt ?? (rType === 'bathroom' ? 7 : 11.5)));
        const rh = Math.max(4, Math.min(heightFt * 0.55, rt.parsed.heightFt ?? (rType === 'bathroom' ? 5.5 : 10.5)));
        const rx = Number(Math.max(0, Math.min(widthFt - rw, rt.xFt - rw / 2)).toFixed(1));
        const ry = Number(Math.max(0, Math.min(heightFt - rh, rt.yFt - rh / 2)).toFixed(1));
        return {
          id: `cad_room_${idx}`,
          name: rt.parsed.cleanName,
          roomType: rType,
          x: rx,
          y: ry,
          width: Number(rw.toFixed(1)),
          height: Number(rh.toFixed(1)),
          doorWall: 'N',
          windowWalls: [],
          openings: [],
          furniture: [],
          confidencePct: rt.parsed.hasExplicitDims ? 86 : 74,
          detectionEvidence: rt.parsed.hasExplicitDims ? 'Explicit label dimensions' : 'Label centroid layout',
        };
      });
    } else if (viewClosedPolys.length >= 2) {
      rooms = viewClosedPolys.slice(0, 24).map((p, idx) => {
        const rx = Number(Math.max(0, (p.minX - viewMinX) * scale).toFixed(1));
        const ry = Number(Math.max(0, (viewMaxY - p.maxY) * scale).toFixed(1));
        const rw = Number(Math.max(3.5, Math.min(widthFt - rx, (p.maxX - p.minX) * scale)).toFixed(1));
        const rh = Number(Math.max(3.5, Math.min(heightFt - ry, (p.maxY - p.minY) * scale)).toFixed(1));
        const meta = buildPolyMeta(p, rx, ry, rw, rh);
        return {
          id: `cad_room_${idx}`,
          name: `Zone ${idx + 1}`,
          roomType: meta.areaSqFt < 48 ? 'bathroom' : 'bedroom',
          x: rx,
          y: ry,
          width: rw,
          height: rh,
          polygon: meta.polygon,
          areaSqFt: meta.areaSqFt,
          doorWall: 'N',
          windowWalls: [],
          openings: [],
          furniture: [],
          confidencePct: 78,
          detectionEvidence: `Closed CAD polyline (${p.layer})`,
        };
      });
    }
  }

  // 8. Recognize Furniture (Named Blocks + Unnamed Block Fingerprints + Exploded Clusters)
  const detectedFurniture = recognizeFurniture(
    rooms,
    viewBlocks,
    segsFt,
    circlesFt,
    arcsFt,
    detectedOpenings,
    effectiveRoleMap,
    viewMinX,
    viewMaxY,
    scale
  );

  // Apply user furniture overrides/ignores
  const ignoredFurnSet = new Set(options.ignoredFurnitureIds || []);
  for (const f of detectedFurniture) {
    if (ignoredFurnSet.has(f.id)) f.ignored = true;
    const ov = options.furnitureCatalogOverrides?.[f.id];
    if (ov) {
      f.catalogId = ov.catalogId;
      f.name = ov.name;
      f.category = ov.category;
    }
  }

  // 9. Attach Furniture onto a single best-owning Room with EXACT CAD coordinates & dimensions (zero shifting/resizing/duplication!)
  const furnOwnerByRoom = new Map<string, CadDetectedFurnitureOverlay[]>();
  for (const r of rooms) furnOwnerByRoom.set(r.id, []);
  const roomsByAreaAsc = [...rooms].sort((a, b) => a.width * a.height - b.width * b.height);
  for (const f of detectedFurniture) {
    if (f.ignored) continue;
    let owner = f.roomId ? rooms.find((r) => r.id === f.roomId) : undefined;
    if (!owner) {
      owner = roomsByAreaAsc.find(
        (r) => f.xFt >= r.x - 0.15 && f.xFt <= r.x + r.width + 0.15 && f.yFt >= r.y - 0.15 && f.yFt <= r.y + r.height + 0.15
      );
    }
    if (!owner) continue;
    f.roomId = owner.id;
    furnOwnerByRoom.get(owner.id)!.push(f);
  }

  rooms = rooms.map((room) => {
    const rx1 = room.x;
    const ry1 = room.y;
    const roomFurn: FurnitureBlock[] = [];
    for (const f of furnOwnerByRoom.get(room.id) || []) {
      const fw = Number(Math.max(0.35, f.widthFt).toFixed(2));
      const fd = Number(Math.max(0.35, f.depthFt).toFixed(2));
      const lx = Number((f.xFt - rx1 - fw / 2).toFixed(2));
      const ly = Number((f.yFt - ry1 - fd / 2).toFixed(2));
      f.areaSqFt = Number((fw * fd).toFixed(1));
      roomFurn.push({
        id: `cad_f_${room.id}_${roomFurn.length}`,
        catalogId: f.catalogId,
        name: f.name,
        category: f.category,
        x: lx,
        y: ly,
        width: fw,
        depth: fd,
        areaSqFt: Number((fw * fd).toFixed(1)),
        rotationDeg: f.rotationDeg,
        clearanceOk: true,
        cadBlockName: f.sourceLabel,
        source: 'detected_existing',
        vastuNote: `CAD ${f.sourceLabel} (layer "${f.layer}") · ${(fw * fd).toFixed(1)} sq ft`,
        originalSnapshot: { x: lx, y: ly, width: fw, depth: fd, rotationDeg: f.rotationDeg },
      });
    }

    let finalName = room.name;
    let finalType = room.roomType;
    if (/^(Space|Zone)\s+\d+$/i.test(finalName) && roomFurn.length > 0) {
      if (roomFurn.some((b) => b.catalogId === 'wc_toilet' || b.catalogId === 'washbasin')) {
        finalName = 'Bathroom / Toilet';
        finalType = 'bathroom';
      } else if (roomFurn.some((b) => b.catalogId === 'kitchen_hob' || b.catalogId === 'kitchen_sink')) {
        finalName = 'Kitchen';
        finalType = 'kitchen';
      } else if (roomFurn.some((b) => b.catalogId.includes('bed'))) {
        finalName = 'Bedroom';
        finalType = 'bedroom';
      } else if (roomFurn.some((b) => b.catalogId === 'sofa_3seat')) {
        finalName = 'Living Room';
        finalType = 'living_room';
      } else if (roomFurn.some((b) => b.catalogId === 'dining_6seat')) {
        finalName = 'Dining Room';
        finalType = 'dining_room';
      } else if (roomFurn.some((b) => b.catalogId === 'pooja_mandir')) {
        finalName = 'Pooja Room';
        finalType = 'pooja_room';
      }
    }

    return {
      ...room,
      name: finalName,
      roomType: finalType,
      areaSqFt: room.areaSqFt ?? Number((room.width * room.height).toFixed(1)),
      structuralLocked:
        finalType === 'bathroom' || finalType === 'staircase' || finalType === 'lift_core'
          ? true
          : undefined,
      furniture: roomFurn,
    };
  });

  // 9B. Snap openings to exact walls & link shared interior partition openings across BOTH adjacent rooms!
  rooms = bindAndLinkFloorOpenings(rooms, detectedOpenings, widthFt, heightFt).map((room) => {
    const doorCount = (room.openings || []).filter((o) => o.kind === 'door').length;
    const winCount = (room.openings || []).filter((o) => o.kind === 'window' || o.kind === 'ventilator').length;
    const extras: string[] = [];
    if (doorCount > 0) extras.push(`${doorCount} door${doorCount > 1 ? 's' : ''}`);
    if (winCount > 0) extras.push(`${winCount} window${winCount > 1 ? 's' : ''}`);
    if (room.furniture.length > 0) extras.push(`${room.furniture.length} fixture${room.furniture.length > 1 ? 's' : ''}`);
    return {
      ...room,
      detectionEvidence: [room.detectionEvidence, ...extras].filter(Boolean).join(' · '),
    };
  });

  // 9C. Build true StructuralWallEntity[], StructuralColumnEntity[], and StructuralShaftEntity[] for active 2D/3D floor!
  const structuralWalls: StructuralWallEntity[] = wallSolve.walls
    .filter((w) => !w.ignored)
    .map((w, idx) => {
      const isExtLoadBearing = w.wallClass === 'exterior_9in' || w.kind === 'exterior' || w.thicknessIn >= 7.5;
      w.isLocked = isExtLoadBearing;
      return {
        id: `sw_${idx}`,
        x1: w.x1Ft,
        y1: w.y1Ft,
        x2: w.x2Ft,
        y2: w.y2Ft,
        thicknessIn: w.thicknessIn,
        wallKind: isExtLoadBearing ? 'exterior_load_bearing' : 'interior_partition',
        isLocked: isExtLoadBearing,
        layer: w.layer,
      };
    });

  const structuralColumns: StructuralColumnEntity[] = detectedColumns
    .filter((c) => !c.ignored)
    .map((c) => {
      const hostRoom = rooms.find(
        (r) => c.xFt >= r.x - 0.8 && c.xFt <= r.x + r.width + 0.8 && c.yFt >= r.y - 0.8 && c.yFt <= r.y + r.height + 0.8
      );
      if (hostRoom) c.roomId = hostRoom.id;
      return {
        id: c.id,
        code: c.code,
        x: c.xFt,
        y: c.yFt,
        widthFt: c.widthFt,
        depthFt: c.depthFt,
        shape: c.shape,
        isLocked: true,
        layer: c.layer,
        roomId: hostRoom?.id,
      };
    });

  const structuralShafts: StructuralShaftEntity[] = [];
  for (const r of rooms) {
    if (r.roomType === 'staircase' || /stair/i.test(r.name)) {
      structuralShafts.push({
        id: `shaft_stair_${r.id}`,
        label: 'Stair Core',
        kind: 'stair_core',
        x: r.x,
        y: r.y,
        widthFt: r.width,
        depthFt: r.height,
        isLocked: true,
      });
    } else if (/lift|elev/i.test(r.name)) {
      structuralShafts.push({
        id: `shaft_lift_${r.id}`,
        label: 'Lift Core',
        kind: 'lift_core',
        x: r.x,
        y: r.y,
        widthFt: r.width,
        depthFt: r.height,
        isLocked: true,
      });
    } else if (/shaft|duct|ots/i.test(r.name)) {
      structuralShafts.push({
        id: `shaft_duct_${r.id}`,
        label: r.name,
        kind: 'plumbing_shaft',
        x: r.x,
        y: r.y,
        widthFt: r.width,
        depthFt: r.height,
        isLocked: true,
      });
    }
  }

  // 10. Multi-floor sheet extraction for additional selected Floor Plan regions
  const extractedFloors: CadSolvedFloorCluster[] = [];
  if (activeRegions.length >= 2) {
    activeRegions.forEach((reg, fIdx) => {
      if (fIdx === 0) {
        extractedFloors.push({
          label: reg.label,
          floorIndex: 0,
          widthFt,
          heightFt,
          rooms,
          walls: structuralWalls,
          columns: structuralColumns,
          shafts: structuralShafts,
          regionId: reg.id,
        });
      } else {
        const subResult = solveCadAst(ast, {
          ...options,
          selectedRegionIds: [reg.id],
        });
        extractedFloors.push({
          label: reg.label,
          floorIndex: fIdx,
          widthFt: subResult.widthFt,
          heightFt: subResult.heightFt,
          rooms: subResult.rooms,
          walls: subResult.structuralWalls,
          columns: subResult.structuralColumns,
          shafts: subResult.structuralShafts,
          regionId: reg.id,
        });
      }
    });
  }

  // 11. Render exact 1:1 SVG underlay preview (ZERO padding/margin drift so coordinates match floor feet precisely!)
  const maxSvgEdge = 1200;
  const svgW = spanX >= spanY ? maxSvgEdge : Math.max(240, Math.round((spanX / spanY) * maxSvgEdge));
  const svgH = spanY > spanX ? maxSvgEdge : Math.max(240, Math.round((spanY / spanX) * maxSvgEdge));
  const fitScaleX = svgW / spanX;
  const fitScaleY = svgH / spanY;
  const fitScale = Math.min(fitScaleX, fitScaleY);
  const mapX = (x: number) => ((x - viewMinX) * fitScaleX).toFixed(1);
  const mapY = (y: number) => ((viewMaxY - y) * fitScaleY).toFixed(1);

  const svgParts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`,
    `<rect width="100%" height="100%" fill="#FFFFFF" />`,
  ];
  const maxLinesRender = Math.min(viewLinesRaw.length, 13000);
  for (let i = 0; i < maxLinesRender; i++) {
    const l = viewLinesRaw[i];
    svgParts.push(
      `<line x1="${mapX(l.x1)}" y1="${mapY(l.y1)}" x2="${mapX(l.x2)}" y2="${mapY(l.y2)}" stroke="${l.color}" stroke-width="1.15" stroke-linecap="round" />`
    );
  }
  for (let i = 0; i < Math.min(viewArcsRaw.length, 1800); i++) {
    const a = viewArcsRaw[i];
    const rPx = Math.max(0.8, a.r * fitScale);
    const sxPt = a.cx + a.r * Math.cos(a.startAngle);
    const syPt = a.cy + a.r * Math.sin(a.startAngle);
    const exPt = a.cx + a.r * Math.cos(a.endAngle);
    const eyPt = a.cy + a.r * Math.sin(a.endAngle);
    let sweep = a.endAngle - a.startAngle;
    while (sweep < 0) sweep += Math.PI * 2;
    while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
    const largeArc = sweep > Math.PI ? 1 : 0;
    svgParts.push(
      `<path d="M ${mapX(sxPt)} ${mapY(syPt)} A ${rPx.toFixed(1)} ${rPx.toFixed(1)} 0 ${largeArc} 0 ${mapX(exPt)} ${mapY(eyPt)}" fill="none" stroke="${a.color}" stroke-width="1.05" />`
    );
  }
  const viewCirclesRaw = ast.circles.filter((c) => effectiveRoleMap[c.layer] !== 'ignore' && inView(c.cx, c.cy));
  for (let i = 0; i < Math.min(viewCirclesRaw.length, 1200); i++) {
    const c = viewCirclesRaw[i];
    svgParts.push(
      `<circle cx="${mapX(c.cx)}" cy="${mapY(c.cy)}" r="${Math.max(0.8, c.r * fitScale).toFixed(1)}" fill="none" stroke="${c.color}" stroke-width="1.05" />`
    );
  }
  for (let i = 0; i < Math.min(viewTextsRaw.length, 600); i++) {
    const t = viewTextsRaw[i];
    const fSize = Math.max(8, Math.min(15, (t.height || spanY * 0.014) * fitScale));
    svgParts.push(
      `<text x="${mapX(t.x)}" y="${mapY(t.y)}" font-family="sans-serif" font-size="${fSize.toFixed(1)}" fill="#334155">${escapeXml(t.text.slice(0, 32))}</text>`
    );
  }
  svgParts.push('</svg>');

  let cadPreviewDataUrl: string | undefined;
  try {
    const bytes = new TextEncoder().encode(svgParts.join(''));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    cadPreviewDataUrl = `data:image/svg+xml;base64,${btoa(bin)}`;
  } catch {
    cadPreviewDataUrl = undefined;
  }

  // 12. Build CadLayerConfig[] + normalized CadVectorPrimitive[] for 2D Studio live layer toggling
  const cadLayers: CadLayerConfig[] = layerNames.map((name) => {
    const role = effectiveRoleMap[name];
    return {
      name,
      category: inferLayerCategory(name, role),
      color: ast.layerColors[name] || '#1F2933',
      entityCount: ast.layerCounts[name] || 0,
      visible: role !== 'ignore',
      vastuWeight: role === 'ignore' ? 0 : 1.0,
      inferredRole: inferredRoleMap[name],
      assignedRole: overrides[name] || inferredRoleMap[name],
    };
  });

  const cadVectorPrimitives: CadVectorPrimitive[] = [];
  for (let i = 0; i < Math.min(segsFt.length, 10000); i++) {
    const s = segsFt[i];
    cadVectorPrimitives.push({
      kind: 'line',
      layer: s.layer,
      color: ast.layerColors[s.layer] || '#1F2933',
      pts: [
        { x: Number(s.x1.toFixed(2)), y: Number(s.y1.toFixed(2)) },
        { x: Number(s.x2.toFixed(2)), y: Number(s.y2.toFixed(2)) },
      ],
    });
  }
  for (let i = 0; i < Math.min(arcsFt.length, 1400); i++) {
    const a = arcsFt[i];
    cadVectorPrimitives.push({
      kind: 'arc',
      layer: a.layer,
      color: ast.layerColors[a.layer] || '#B7791F',
      cx: Number(a.cx.toFixed(2)),
      cy: Number(a.cy.toFixed(2)),
      r: Number(a.r.toFixed(2)),
      startAngle: a.startAngle,
      endAngle: a.endAngle,
    });
  }
  for (let i = 0; i < Math.min(circlesFt.length, 900); i++) {
    const c = circlesFt[i];
    cadVectorPrimitives.push({
      kind: 'circle',
      layer: c.layer,
      color: ast.layerColors[c.layer] || '#334155',
      cx: Number(c.cx.toFixed(2)),
      cy: Number(c.cy.toFixed(2)),
      r: Number(c.r.toFixed(2)),
    });
  }
  for (let i = 0; i < Math.min(textsFt.length, 450); i++) {
    const t = textsFt[i];
    cadVectorPrimitives.push({
      kind: 'text',
      layer: t.layer,
      color: ast.layerColors[t.layer] || '#334155',
      cx: Number(t.x.toFixed(2)),
      cy: Number(t.y.toFixed(2)),
      text: t.text.slice(0, 32),
    });
  }

  const activeWalls = wallSolve.walls.filter((w) => !w.ignored);
  const extWalls = activeWalls.filter((w) => w.wallClass === 'exterior_9in' || w.kind === 'exterior');
  const intWalls = activeWalls.filter((w) => w.wallClass !== 'exterior_9in' && w.kind === 'interior');
  const thinParts = intWalls.filter((w) => w.wallClass === 'partition_4_5in' || w.thicknessIn <= 5.15);
  const stdInnerWalls = intWalls.filter((w) => w.wallClass !== 'partition_4_5in' && w.thicknessIn > 5.15);
  const medianVal = (vals: number[]) => {
    if (vals.length === 0) return undefined;
    const sorted = [...vals].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const fallbackSegSummary = detectWallThicknessFromSegments(
    segsFt.filter((s) => effectiveRoleMap[s.layer] === 'wall' || effectiveRoleMap[s.layer] === 'auto')
  );
  const extIn = medianVal(extWalls.map((w) => w.thicknessIn)) ?? fallbackSegSummary?.exteriorIn ?? 9;
  const intIn =
    medianVal(stdInnerWalls.map((w) => w.thicknessIn)) ??
    medianVal(intWalls.map((w) => w.thicknessIn)) ??
    fallbackSegSummary?.interiorIn ??
    (wallThicknessPreset === 'standard_9_45' ? 4.5 : 6);
  const partIn = medianVal(thinParts.map((w) => w.thicknessIn));

  const summaryParts: string[] = [];
  if (extWalls.length > 0) summaryParts.push(`${extIn}" exterior (${extWalls.length})`);
  if (stdInnerWalls.length > 0) summaryParts.push(`${intIn}" inner (${stdInnerWalls.length})`);
  if (thinParts.length > 0) summaryParts.push(`${partIn ?? 4.5}" partition (${thinParts.length})`);

  const wallThicknessSummary = {
    sampleCount: activeWalls.length,
    exteriorIn: extIn,
    interiorIn: intIn,
    partitionIn: partIn,
    exteriorCount: extWalls.length,
    interiorCount: intWalls.length,
    interior6Count: stdInnerWalls.length,
    partitionCount: thinParts.length,
    preset: wallThicknessPreset,
    summary:
      summaryParts.length > 0
        ? summaryParts.join(' · ')
        : fallbackSegSummary?.summary || 'Single-line / schematic wall geometry',
  };

  const activeDoors = detectedOpenings.filter((o) => !o.ignored && o.kind === 'door').length;
  const activeWins = detectedOpenings.filter((o) => !o.ignored && (o.kind === 'window' || o.kind === 'ventilator')).length;
  const activeCols = structuralColumns.length;
  const activeFurn = detectedFurniture.filter((f) => !f.ignored).length;

  const northMarkerPos: Point2D | undefined = ast.northPosRaw
    ? {
        x: Number(Math.max(1, Math.min(widthFt - 1, (ast.northPosRaw.x - viewMinX) * scale)).toFixed(1)),
        y: Number(Math.max(1, Math.min(heightFt - 1, (viewMaxY - ast.northPosRaw.y) * scale)).toFixed(1)),
      }
    : undefined;

  const polyRoomsCount = rooms.filter((r) => r.polygon && r.polygon.length >= 3).length;
  const summary = `Recognized ${rooms.length} rooms${polyRoomsCount > 0 ? ` (${polyRoomsCount} polygonal)` : ''} · ${wallSolve.walls.length} walls (${wallThicknessSummary.summary}) · ${activeCols} RCC columns · ${activeDoors} doors · ${activeWins} windows · ${activeFurn} furniture items${scheduleEntriesCount > 0 ? ` · ${scheduleEntriesCount} schedule specs` : ''} (${calibrated.unitSystem.toUpperCase()}, ${layerNames.length} layers${sheetRegions.length > 1 ? `, ${sheetRegions.length} sheet views` : ''}).`;

  return {
    ast,
    widthFt,
    heightFt,
    rooms,
    extractedFloors,
    sheetRegions,
    detectedWalls: wallSolve.walls,
    detectedColumns,
    detectedOpenings,
    detectedFurniture,
    structuralWalls,
    structuralColumns,
    structuralShafts,
    scheduleEntriesCount,
    northDetected: ast.northDetected,
    northAngleDeg: ast.northAngleDeg,
    northDetectionDetail: ast.northDetectionDetail,
    northMarkerPos,
    cadPreviewDataUrl,
    layerNames,
    cadLayers,
    cadVectorPrimitives,
    entityCount: ast.entityCount,
    unitSystem: calibrated.unitSystem,
    unitDetectionNote: calibrated.note,
    blockNames: ast.blockNames,
    doorArcsDetected: activeDoors,
    windowSegmentsDetected: activeWins,
    detectedFurnitureCount: activeFurn,
    detectedWallPairsCount: wallSolve.walls.length,
    wallThicknessSummary,
    rawTextAnnotations: textsFt.slice(0, 120).map((t) => ({
      text: t.text,
      xNorm: Number((t.x / Math.max(1, widthFt)).toFixed(3)),
      yNorm: Number((t.y / Math.max(1, heightFt)).toFixed(3)),
    })),
    needsAiTrace: rooms.length < 2,
    summary,
  };
}

export function parseDxfWithRecognition(
  dxfText: string,
  options?: CadSolveOptions
): CadRecognitionResult {
  const ast = extractCadAstFromDxfString(dxfText);
  return solveCadAst(ast, options);
}

export function parseDwgDocWithRecognition(
  cadDoc: CadRawDocument,
  options?: CadSolveOptions
): CadRecognitionResult {
  const ast = extractCadAstFromDocument(cadDoc, 'dwg');
  return solveCadAst(ast, options);
}
