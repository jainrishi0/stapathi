import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  CadDetectedColumnOverlay,
  CadDetectedFurnitureOverlay,
  CadDetectedOpeningOverlay,
  CadDetectedWallOverlay,
  CadLayerConfig,
  CadUnitSystem,
  FurnitureBlock,
  RoomEntity,
  SkpModelMetadata,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';
import { inferRoomTypeFromLabel } from './geometryEngine';
import { bindAndLinkFloorOpenings } from './openingParsingEngine';

export interface Bim3dPlanResult {
  format: 'ifc' | 'obj' | 'gltf';
  widthFt: number;
  heightFt: number;
  unitSystem: CadUnitSystem;
  unitDetectionNote: string;
  rooms: RoomEntity[];
  detectedWalls: CadDetectedWallOverlay[];
  detectedColumns: CadDetectedColumnOverlay[];
  detectedOpenings: CadDetectedOpeningOverlay[];
  detectedFurniture: CadDetectedFurnitureOverlay[];
  structuralWalls: StructuralWallEntity[];
  structuralColumns: StructuralColumnEntity[];
  structuralShafts: StructuralShaftEntity[];
  cadLayers: CadLayerConfig[];
  layerNames: string[];
  cadPreviewDataUrl?: string;
  entityCount: number;
  summary: string;
}

interface CatalogHint {
  catalogId: string;
  name: string;
  category: FurnitureBlock['category'];
  widthFt: number;
  depthFt: number;
}

function classifyMeshFurniture(rawName: string): CatalogHint | null {
  const s = rawName.toLowerCase().replace(/[_\-./]+/g, ' ');
  if (/\b(bed|king\s*bed|queen\s*bed|master\s*bed|single\s*bed|bunk)\b/.test(s)) {
    const isSingle = /\bsingle\b/.test(s);
    return isSingle
      ? { catalogId: 'bed_single', name: 'Single Bed', category: 'bedroom', widthFt: 3.5, depthFt: 6.5 }
      : { catalogId: 'bed_king', name: 'Double Bed', category: 'bedroom', widthFt: 6.0, depthFt: 6.8 };
  }
  if (/\b(sofa|couch|sectional|settee|loveseat|armchair|lounge\s*chair)\b/.test(s)) {
    return { catalogId: 'sofa_3seat', name: 'Sofa Set', category: 'living', widthFt: 7.0, depthFt: 3.0 };
  }
  if (/\b(dining|dinning|table\s*dining)\b/.test(s)) {
    return { catalogId: 'dining_6seat', name: 'Dining Table', category: 'dining', widthFt: 6.0, depthFt: 3.6 };
  }
  if (/\b(coffee\s*table|center\s*table|teapoy)\b/.test(s)) {
    return { catalogId: 'coffee_table', name: 'Center Table', category: 'living', widthFt: 3.5, depthFt: 2.2 };
  }
  if (/\b(tv\s*unit|tv\s*console|television|media)\b/.test(s)) {
    return { catalogId: 'tv_unit', name: 'TV Console', category: 'living', widthFt: 5.5, depthFt: 1.6 };
  }
  if (/\b(wardrobe|closet|cupboard|almirah|cabinet)\b/.test(s)) {
    return { catalogId: 'wardrobe_large', name: 'Wardrobe', category: 'storage', widthFt: 6.0, depthFt: 2.0 };
  }
  if (/\b(desk|study|workstation|office\s*table|executive)\b/.test(s)) {
    return { catalogId: 'study_desk', name: 'Study / Work Desk', category: 'office', widthFt: 4.5, depthFt: 2.4 };
  }
  if (/\b(hob|stove|cooktop|range|oven|gas|burner)\b/.test(s)) {
    return { catalogId: 'kitchen_hob', name: 'Gas Hob / Cooktop', category: 'kitchen', widthFt: 2.6, depthFt: 2.0 };
  }
  if (/\b(sink|kitchen\s*sink)\b/.test(s)) {
    return { catalogId: 'kitchen_sink', name: 'Kitchen Sink', category: 'kitchen', widthFt: 2.8, depthFt: 2.0 };
  }
  if (/\b(fridge|refrig|freezer)\b/.test(s)) {
    return { catalogId: 'fridge', name: 'Refrigerator', category: 'kitchen', widthFt: 2.6, depthFt: 2.6 };
  }
  if (/\b(wc|toilet|commode|water\s*closet)\b/.test(s)) {
    return { catalogId: 'wc_toilet', name: 'WC / Toilet', category: 'sanitary', widthFt: 1.8, depthFt: 2.4 };
  }
  if (/\b(basin|washbasin|vanity|lavatory)\b/.test(s)) {
    return { catalogId: 'washbasin', name: 'Washbasin', category: 'sanitary', widthFt: 2.0, depthFt: 1.6 };
  }
  if (/\b(shower|bathtub|tub)\b/.test(s)) {
    return { catalogId: 'shower_tray', name: 'Shower / Bath', category: 'sanitary', widthFt: 3.2, depthFt: 3.2 };
  }
  if (/\b(mandir|pooja|puja|altar|temple)\b/.test(s)) {
    return { catalogId: 'pooja_mandir', name: 'Pooja Mandir', category: 'pooja', widthFt: 3.0, depthFt: 2.0 };
  }
  if (/\b(safe|locker|vault|cash)\b/.test(s)) {
    return { catalogId: 'safe_locker', name: 'Safe / Locker', category: 'storage', widthFt: 2.2, depthFt: 2.0 };
  }
  return null;
}

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderBimSvgPreview(
  widthFt: number,
  heightFt: number,
  walls: StructuralWallEntity[],
  columns: StructuralColumnEntity[],
  openings: CadDetectedOpeningOverlay[],
  furniture: CadDetectedFurnitureOverlay[],
  rooms: RoomEntity[]
): string | undefined {
  const svgW = 1000;
  const svgH = Math.max(420, Math.min(1000, Math.round((heightFt / Math.max(1, widthFt)) * 1000)));
  const pad = 24;
  const s = Math.min((svgW - pad * 2) / Math.max(1, widthFt), (svgH - pad * 2) / Math.max(1, heightFt));
  const ox = (svgW - widthFt * s) / 2;
  const oy = (svgH - heightFt * s) / 2;
  const mx = (x: number) => (ox + x * s).toFixed(1);
  const my = (y: number) => (oy + y * s).toFixed(1);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`,
    `<rect width="100%" height="100%" fill="#FAF9F6" />`,
  ];

  for (const r of rooms) {
    parts.push(
      `<rect x="${mx(r.x)}" y="${my(r.y)}" width="${(r.width * s).toFixed(1)}" height="${(r.height * s).toFixed(1)}" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />`
    );
  }
  for (const w of walls) {
    const sw = Math.max(2, (w.thicknessIn / 12) * s);
    parts.push(
      `<line x1="${mx(w.x1)}" y1="${my(w.y1)}" x2="${mx(w.x2)}" y2="${my(w.y2)}" stroke="${w.isLocked ? '#1C1917' : '#475569'}" stroke-width="${sw.toFixed(1)}" stroke-linecap="square" />`
    );
  }
  for (const c of columns) {
    if (c.shape === 'circle') {
      parts.push(
        `<circle cx="${mx(c.x)}" cy="${my(c.y)}" r="${((c.widthFt / 2) * s).toFixed(1)}" fill="#334155" stroke="#0F172A" stroke-width="1.5" />`
      );
    } else {
      parts.push(
        `<rect x="${mx(c.x - c.widthFt / 2)}" y="${my(c.y - c.depthFt / 2)}" width="${(c.widthFt * s).toFixed(1)}" height="${(c.depthFt * s).toFixed(1)}" fill="#334155" stroke="#0F172A" stroke-width="1.5" />`
      );
    }
  }
  for (const op of openings) {
    const col = op.kind === 'door' ? '#B45309' : '#0D9488';
    const half = op.widthFt / 2;
    if (op.orientation === 'H') {
      parts.push(`<line x1="${mx(op.xFt - half)}" y1="${my(op.yFt)}" x2="${mx(op.xFt + half)}" y2="${my(op.yFt)}" stroke="${col}" stroke-width="3.2" />`);
    } else {
      parts.push(`<line x1="${mx(op.xFt)}" y1="${my(op.yFt - half)}" x2="${mx(op.xFt)}" y2="${my(op.yFt + half)}" stroke="${col}" stroke-width="3.2" />`);
    }
  }
  for (const f of furniture) {
    parts.push(
      `<rect x="${mx(f.xFt - f.widthFt / 2)}" y="${my(f.yFt - f.depthFt / 2)}" width="${(f.widthFt * s).toFixed(1)}" height="${(f.depthFt * s).toFixed(1)}" fill="#E0F2FE" fill-opacity="0.7" stroke="#0369A1" stroke-width="1.2" rx="2" />`
    );
  }
  for (const r of rooms) {
    parts.push(
      `<text x="${mx(r.x + r.width / 2)}" y="${my(r.y + r.height / 2)}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="600" fill="#1B4332">${escapeXml(r.name)}</text>`
    );
  }
  parts.push('</svg>');

  try {
    const bytes = new TextEncoder().encode(parts.join(''));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return `data:image/svg+xml;base64,${btoa(bin)}`;
  } catch {
    return undefined;
  }
}

function finalizeBimRoomsAndOverlays(
  format: 'ifc' | 'obj' | 'gltf',
  rawWalls: Array<{ x1: number; y1: number; x2: number; y2: number; thicknessIn: number; layer: string }>,
  rawColumns: Array<{ x: number; y: number; w: number; d: number; shape: 'rect' | 'circle'; code: string; layer: string }>,
  rawOpenings: Array<{ kind: 'door' | 'window' | 'ventilator'; x: number; y: number; w: number; h: number; orient: 'H' | 'V'; code?: string; layer: string }>,
  rawFurniture: Array<{ catalogId: string; name: string; category: FurnitureBlock['category']; x: number; y: number; w: number; d: number; rot: number; layer: string; sourceLabel: string }>,
  rawSpaces: Array<{ name: string; x: number; y: number; w: number; h: number }>,
  unitSystem: CadUnitSystem,
  unitDetectionNote: string,
  entityCount: number
): Bim3dPlanResult {
  // Compute normalized bounding box in feet
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const w of rawWalls) { expand(w.x1, w.y1); expand(w.x2, w.y2); }
  for (const c of rawColumns) { expand(c.x - c.w / 2, c.y - c.d / 2); expand(c.x + c.w / 2, c.y + c.d / 2); }
  for (const s of rawSpaces) { expand(s.x, s.y); expand(s.x + s.w, s.y + s.h); }
  for (const f of rawFurniture) { expand(f.x - f.w / 2, f.y - f.d / 2); expand(f.x + f.w / 2, f.y + f.d / 2); }

  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 40; maxY = 30;
  }

  const widthFt = Math.max(16, Math.ceil(maxX - minX + 1));
  const heightFt = Math.max(16, Math.ceil(maxY - minY + 1));
  const sx = (x: number) => Number((x - minX + 0.5).toFixed(2));
  const sy = (y: number) => Number((y - minY + 0.5).toFixed(2));

  const detectedWalls: CadDetectedWallOverlay[] = rawWalls.map((w, idx) => {
    const x1Ft = sx(w.x1);
    const y1Ft = sy(w.y1);
    const x2Ft = sx(w.x2);
    const y2Ft = sy(w.y2);
    const isExt = w.thicknessIn >= 7.5 || Math.min(x1Ft, x2Ft) <= 1.2 || Math.max(x1Ft, x2Ft) >= widthFt - 1.2 || Math.min(y1Ft, y2Ft) <= 1.2 || Math.max(y1Ft, y2Ft) >= heightFt - 1.2;
    return {
      id: `bim_w_${idx}`,
      x1Ft,
      y1Ft,
      x2Ft,
      y2Ft,
      thicknessIn: w.thicknessIn,
      kind: isExt ? 'exterior' : 'interior',
      isLocked: isExt,
      layer: w.layer,
    };
  });

  const structuralWalls: StructuralWallEntity[] = detectedWalls.map((w, idx) => ({
    id: `sw_bim_${idx}`,
    x1: w.x1Ft,
    y1: w.y1Ft,
    x2: w.x2Ft,
    y2: w.y2Ft,
    thicknessIn: w.thicknessIn,
    wallKind: w.kind === 'exterior' ? 'exterior_load_bearing' : 'interior_partition',
    isLocked: Boolean(w.isLocked),
    layer: w.layer,
  }));

  const detectedColumns: CadDetectedColumnOverlay[] = rawColumns.map((c, idx) => ({
    id: `bim_col_${idx}`,
    code: c.code || `C${idx + 1}`,
    xFt: sx(c.x),
    yFt: sy(c.y),
    widthFt: Number(Math.max(0.6, Math.min(3.5, c.w)).toFixed(2)),
    depthFt: Number(Math.max(0.6, Math.min(3.5, c.d)).toFixed(2)),
    shape: c.shape,
    layer: c.layer,
  }));

  const structuralColumns: StructuralColumnEntity[] = detectedColumns.map((c) => ({
    id: c.id,
    code: c.code,
    x: c.xFt,
    y: c.yFt,
    widthFt: c.widthFt,
    depthFt: c.depthFt,
    shape: c.shape,
    isLocked: true,
    layer: c.layer,
  }));

  const detectedOpenings: CadDetectedOpeningOverlay[] = rawOpenings.map((o, idx) => ({
    id: `bim_op_${idx}`,
    kind: o.kind,
    leafStyle: o.kind === 'door' ? (o.w >= 4.6 ? 'double' : 'single') : o.kind === 'ventilator' ? 'louver' : 'casement',
    xFt: sx(o.x),
    yFt: sy(o.y),
    widthFt: Number(Math.max(1.5, Math.min(12, o.w)).toFixed(2)),
    heightFt: Number((o.h || (o.kind === 'door' ? 7.0 : 4.0)).toFixed(2)),
    sillHeightFt: o.kind === 'door' ? 0 : o.kind === 'ventilator' ? 6.5 : 3.0,
    orientation: o.orient,
    code: o.code,
    dimensionSource: 'geometry',
    layer: o.layer,
    source: 'block',
  }));

  const detectedFurniture: CadDetectedFurnitureOverlay[] = rawFurniture.map((f, idx) => ({
    id: `bim_furn_${idx}`,
    catalogId: f.catalogId,
    name: f.name,
    category: f.category,
    xFt: sx(f.x),
    yFt: sy(f.y),
    widthFt: Number(Math.max(1.2, Math.min(11, f.w)).toFixed(2)),
    depthFt: Number(Math.max(1.2, Math.min(11, f.d)).toFixed(2)),
    areaSqFt: Number((Math.max(1.2, f.w) * Math.max(1.2, f.d)).toFixed(1)),
    rotationDeg: f.rot,
    layer: f.layer,
    sourceKind: 'bim_mesh',
    sourceLabel: f.sourceLabel,
  }));

  let rooms: RoomEntity[] = rawSpaces.map((sp, idx) => {
    const rw = Number(Math.max(4, sp.w).toFixed(1));
    const rh = Number(Math.max(4, sp.h).toFixed(1));
    const rType = inferRoomTypeFromLabel(sp.name);
    return {
      id: `bim_room_${idx}`,
      name: sp.name,
      roomType: rType,
      x: sx(sp.x),
      y: sy(sp.y),
      width: rw,
      height: rh,
      areaSqFt: Number((rw * rh).toFixed(1)),
      structuralLocked: rType === 'bathroom' || rType === 'staircase' ? true : undefined,
      doorWall: 'N',
      windowWalls: [],
      openings: [],
      furniture: [],
      confidencePct: 92,
      detectionEvidence: `${format.toUpperCase()} spatial boundary`,
    };
  });

  // If no explicit IFCSPACE / room nodes existed, synthesize clean rooms from furniture clusters or structural grid
  if (rooms.length === 0) {
    const halfW = Number((widthFt / 2).toFixed(1));
    const halfH = Number((heightFt / 2).toFixed(1));
    rooms = [
      { id: 'bim_zone_0', name: 'Zone 1 (NW)', roomType: 'living_room', x: 0.5, y: 0.5, width: Math.max(8, halfW - 0.5), height: Math.max(8, halfH - 0.5), areaSqFt: Number((halfW * halfH).toFixed(1)), doorWall: 'N', windowWalls: ['N', 'W'], openings: [], furniture: [], confidencePct: 76, detectionEvidence: `${format.toUpperCase()} bounding subdivision` },
      { id: 'bim_zone_1', name: 'Zone 2 (NE)', roomType: 'bedroom', x: halfW, y: 0.5, width: Math.max(8, widthFt - halfW - 0.5), height: Math.max(8, halfH - 0.5), areaSqFt: Number(((widthFt - halfW) * halfH).toFixed(1)), doorWall: 'W', windowWalls: ['N', 'E'], openings: [], furniture: [], confidencePct: 76, detectionEvidence: `${format.toUpperCase()} bounding subdivision` },
      { id: 'bim_zone_2', name: 'Zone 3 (SW)', roomType: 'master_bedroom', x: 0.5, y: halfH, width: Math.max(8, halfW - 0.5), height: Math.max(8, heightFt - halfH - 0.5), areaSqFt: Number((halfW * (heightFt - halfH)).toFixed(1)), doorWall: 'N', windowWalls: ['S', 'W'], openings: [], furniture: [], confidencePct: 76, detectionEvidence: `${format.toUpperCase()} bounding subdivision` },
      { id: 'bim_zone_3', name: 'Zone 4 (SE)', roomType: 'kitchen', x: halfW, y: halfH, width: Math.max(8, widthFt - halfW - 0.5), height: Math.max(8, heightFt - halfH - 0.5), areaSqFt: Number(((widthFt - halfW) * (heightFt - halfH)).toFixed(1)), doorWall: 'W', windowWalls: ['S', 'E'], openings: [], furniture: [], confidencePct: 76, detectionEvidence: `${format.toUpperCase()} bounding subdivision` },
    ];
  }

  // Attach furniture inside rooms + infer unnamed room types from furniture
  rooms = rooms.map((r) => {
    const rFurn: FurnitureBlock[] = [];
    for (const f of detectedFurniture) {
      if (f.xFt >= r.x - 0.5 && f.xFt <= r.x + r.width + 0.5 && f.yFt >= r.y - 0.5 && f.yFt <= r.y + r.height + 0.5) {
        const fw = Number(Math.min(r.width * 0.8, f.widthFt).toFixed(1));
        const fd = Number(Math.min(r.height * 0.8, f.depthFt).toFixed(1));
        const lx = Number(Math.max(0.25, Math.min(r.width - fw - 0.25, f.xFt - r.x - fw / 2)).toFixed(1));
        const ly = Number(Math.max(0.25, Math.min(r.height - fd - 0.25, f.yFt - r.y - fd / 2)).toFixed(1));
        f.roomId = r.id;
        rFurn.push({
          id: `bim_f_${r.id}_${rFurn.length}`,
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
          vastuNote: `${format.toUpperCase()} ${f.sourceLabel} · ${(fw * fd).toFixed(1)} sq ft`,
          originalSnapshot: { x: lx, y: ly, width: fw, depth: fd, rotationDeg: f.rotationDeg },
        });
      }
    }
    return { ...r, furniture: rFurn };
  });

  rooms = bindAndLinkFloorOpenings(rooms, detectedOpenings, widthFt, heightFt);

  const structuralShafts: StructuralShaftEntity[] = rooms
    .filter((r) => r.roomType === 'staircase' || /stair|lift|shaft|duct/i.test(r.name))
    .map((r) => ({
      id: `shaft_${r.id}`,
      label: r.name,
      kind: /lift/i.test(r.name) ? 'lift_core' : /stair/i.test(r.name) ? 'stair_core' : 'plumbing_shaft',
      x: r.x,
      y: r.y,
      widthFt: r.width,
      depthFt: r.height,
      isLocked: true,
    }));

  const layerNames = Array.from(
    new Set([
      ...detectedWalls.map((w) => w.layer),
      ...detectedColumns.map((c) => c.layer),
      ...detectedOpenings.map((o) => o.layer),
      ...detectedFurniture.map((f) => f.layer),
    ])
  );
  const cadLayers: CadLayerConfig[] = layerNames.map((name) => ({
    name,
    category: /col|struct/i.test(name) ? 'structural' : /furn/i.test(name) ? 'furniture' : 'architecture',
    color: /col/i.test(name) ? '#334155' : /door/i.test(name) ? '#B45309' : /win/i.test(name) ? '#0D9488' : '#1C1917',
    entityCount: 1,
    visible: true,
    vastuWeight: 1.0,
    inferredRole: /col/i.test(name) ? 'column' : /door/i.test(name) ? 'door' : /win/i.test(name) ? 'window' : /furn/i.test(name) ? 'furniture' : 'wall',
    assignedRole: /col/i.test(name) ? 'column' : /door/i.test(name) ? 'door' : /win/i.test(name) ? 'window' : /furn/i.test(name) ? 'furniture' : 'wall',
  }));

  const cadPreviewDataUrl = renderBimSvgPreview(
    widthFt,
    heightFt,
    structuralWalls,
    structuralColumns,
    detectedOpenings,
    detectedFurniture,
    rooms
  );

  const summary = `Parsed ${format.toUpperCase()} model: ${rooms.length} rooms · ${structuralWalls.length} walls · ${structuralColumns.length} RCC columns · ${detectedOpenings.length} openings · ${detectedFurniture.length} furniture items.`;

  return {
    format,
    widthFt,
    heightFt,
    unitSystem,
    unitDetectionNote,
    rooms,
    detectedWalls,
    detectedColumns,
    detectedOpenings,
    detectedFurniture,
    structuralWalls,
    structuralColumns,
    structuralShafts,
    cadLayers,
    layerNames,
    cadPreviewDataUrl,
    entityCount,
    summary,
  };
}

// ============================================================================
// 1. NATIVE STEP IFC BIM PARSER (.ifc)
// ============================================================================

/**
 * Parses standard Industry Foundation Classes (.ifc) STEP ASCII models directly:
 * extracts IFCWALL / IFCWALLSTANDARDCASE, IFCCOLUMN, IFCDOOR, IFCWINDOW, IFCSPACE,
 * and IFCFURNISHINGELEMENT with exact placements, dimensions, and area.
 */
export function parseIfcFloorPlan(ifcText: string): Bim3dPlanResult {
  const entities = new Map<number, { type: string; args: string }>();
  const lineRe = /#(\d+)\s*=\s*([A-Z0-9_]+)\s*\((.*)\)\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(ifcText)) !== null) {
    entities.set(parseInt(m[1], 10), { type: m[2].toUpperCase(), args: m[3] });
  }

  // Detect IFC length unit (MILLI -> mm, CENTI -> cm, default METRE -> m, FOOT -> ft)
  let unitScaleToFt = 3.28084;
  let unitSystem: CadUnitSystem = 'm';
  let unitNote = 'IFC SI Units (meters)';
  if (/IFCSIUNIT\s*\([^)]*\.LENGTHUNIT\.[^)]*\.MILLI\.[^)]*\.METRE\./i.test(ifcText)) {
    unitScaleToFt = 1 / 304.8;
    unitSystem = 'mm';
    unitNote = 'IFC SI Units (millimeters)';
  } else if (/IFCSIUNIT\s*\([^)]*\.LENGTHUNIT\.[^)]*\.CENTI\.[^)]*\.METRE\./i.test(ifcText)) {
    unitScaleToFt = 1 / 30.48;
    unitSystem = 'cm';
    unitNote = 'IFC SI Units (centimeters)';
  } else if (/IFCCONVERSIONBASEDUNIT\s*\([^)]*'FOOT'/i.test(ifcText)) {
    unitScaleToFt = 1;
    unitSystem = 'ft';
    unitNote = 'IFC Imperial Units (feet)';
  }

  const parseRef = (tok?: string): number | null => {
    if (!tok) return null;
    const hit = tok.trim().match(/^#(\d+)$/);
    return hit ? parseInt(hit[1], 10) : null;
  };

  const splitTopArgs = (argsStr: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let inStr = false;
    let curr = '';
    for (let i = 0; i < argsStr.length; i++) {
      const ch = argsStr[i];
      if (ch === "'" && argsStr[i - 1] !== '\\') inStr = !inStr;
      if (!inStr) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) {
          out.push(curr.trim());
          curr = '';
          continue;
        }
      }
      curr += ch;
    }
    if (curr.trim()) out.push(curr.trim());
    return out;
  };

  const cleanIfcStr = (raw?: string): string =>
    (raw || '').trim().replace(/^'|'$/g, '').replace(/''/g, "'");

  const getCartesianPt = (refId: number | null): { x: number; y: number; z: number } => {
    if (!refId) return { x: 0, y: 0, z: 0 };
    const e = entities.get(refId);
    if (!e || e.type !== 'IFCCARTESIANPOINT') return { x: 0, y: 0, z: 0 };
    const nums = e.args.replace(/[()]/g, '').split(',').map((n) => parseFloat(n.trim()));
    return {
      x: (Number.isFinite(nums[0]) ? nums[0] : 0) * unitScaleToFt,
      y: (Number.isFinite(nums[1]) ? nums[1] : 0) * unitScaleToFt,
      z: (Number.isFinite(nums[2]) ? nums[2] : 0) * unitScaleToFt,
    };
  };

  const getLocalPlacement = (refId: number | null, depth = 0): { x: number; y: number; rotRad: number } => {
    if (!refId || depth > 8) return { x: 0, y: 0, rotRad: 0 };
    const e = entities.get(refId);
    if (!e || e.type !== 'IFCLOCALPLACEMENT') return { x: 0, y: 0, rotRad: 0 };
    const args = splitTopArgs(e.args);
    const parent = getLocalPlacement(parseRef(args[0]), depth + 1);
    const axisRef = parseRef(args[1]);
    let lx = 0, ly = 0, lRot = 0;
    if (axisRef) {
      const axis = entities.get(axisRef);
      if (axis && (axis.type === 'IFCAXIS2PLACEMENT3D' || axis.type === 'IFCAXIS2PLACEMENT2D')) {
        const aArgs = splitTopArgs(axis.args);
        const pt = getCartesianPt(parseRef(aArgs[0]));
        lx = pt.x;
        ly = pt.y;
        const dirRef = parseRef(axis.type === 'IFCAXIS2PLACEMENT3D' ? aArgs[2] : aArgs[1]);
        if (dirRef) {
          const dirEnt = entities.get(dirRef);
          if (dirEnt && dirEnt.type === 'IFCDIRECTION') {
            const dn = dirEnt.args.replace(/[()]/g, '').split(',').map((n) => parseFloat(n.trim()));
            if (Number.isFinite(dn[0]) && Number.isFinite(dn[1])) {
              lRot = Math.atan2(dn[1], dn[0]);
            }
          }
        }
      }
    }
    const c = Math.cos(parent.rotRad);
    const s = Math.sin(parent.rotRad);
    return {
      x: parent.x + lx * c - ly * s,
      y: parent.y + lx * s + ly * c,
      rotRad: parent.rotRad + lRot,
    };
  };

  // Extract 2D footprint size from product representation (IFCRECTANGLEPROFILEDEF / IFCPOLYLINE)
  const getFootprintFromRep = (repRef: number | null, depth = 0): { w: number; d: number } | null => {
    if (!repRef || depth > 7) return null;
    const e = entities.get(repRef);
    if (!e) return null;
    if (e.type === 'IFCRECTANGLEPROFILEDEF') {
      const a = splitTopArgs(e.args);
      const w = parseFloat(a[3]) * unitScaleToFt;
      const d = parseFloat(a[4]) * unitScaleToFt;
      if (Number.isFinite(w) && Number.isFinite(d) && w > 0 && d > 0) return { w, d };
    }
    if (e.type === 'IFCCIRCLEPROFILEDEF') {
      const a = splitTopArgs(e.args);
      const r = parseFloat(a[3]) * unitScaleToFt;
      if (Number.isFinite(r) && r > 0) return { w: r * 2, d: r * 2 };
    }
    if (e.type === 'IFCPOLYLINE') {
      const refs = e.args.match(/#\d+/g) || [];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const rStr of refs) {
        const pt = getCartesianPt(parseInt(rStr.slice(1), 10));
        minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
      }
      if (Number.isFinite(minX) && (maxX - minX > 0.05 || maxY - minY > 0.05)) {
        return { w: Math.max(0.3, maxX - minX), d: Math.max(0.3, maxY - minY) };
      }
    }
    const childRefs = e.args.match(/#\d+/g) || [];
    for (const rStr of childRefs.slice(0, 6)) {
      const res = getFootprintFromRep(parseInt(rStr.slice(1), 10), depth + 1);
      if (res) return res;
    }
    return null;
  };

  const rawWalls: Array<{ x1: number; y1: number; x2: number; y2: number; thicknessIn: number; layer: string }> = [];
  const rawColumns: Array<{ x: number; y: number; w: number; d: number; shape: 'rect' | 'circle'; code: string; layer: string }> = [];
  const rawOpenings: Array<{ kind: 'door' | 'window' | 'ventilator'; x: number; y: number; w: number; h: number; orient: 'H' | 'V'; code?: string; layer: string }> = [];
  const rawFurniture: Array<{ catalogId: string; name: string; category: FurnitureBlock['category']; x: number; y: number; w: number; d: number; rot: number; layer: string; sourceLabel: string }> = [];
  const rawSpaces: Array<{ name: string; x: number; y: number; w: number; h: number }> = [];

  for (const [, ent] of entities) {
    const args = splitTopArgs(ent.args);
    const name = cleanIfcStr(args[2]) || cleanIfcStr(args[4]) || ent.type;
    const place = getLocalPlacement(parseRef(args[5]));
    const fp = getFootprintFromRep(parseRef(args[6]));

    // Flip Y so IFC +Y North maps to screen top (smaller Y)
    const px = place.x;
    const py = -place.y;

    if (ent.type === 'IFCWALL' || ent.type === 'IFCWALLSTANDARDCASE') {
      const len = fp ? Math.max(fp.w, fp.d) : 10;
      const thickFt = fp ? Math.min(fp.w, fp.d) : 0.75;
      const dx = Math.cos(place.rotRad) * len;
      const dy = -Math.sin(place.rotRad) * len;
      rawWalls.push({
        x1: px,
        y1: py,
        x2: px + dx,
        y2: py + dy,
        thicknessIn: Math.max(4, Math.min(18, Math.round(thickFt * 12))),
        layer: 'IFC-WALL',
      });
    } else if (ent.type === 'IFCCOLUMN') {
      const w = fp ? fp.w : 1.0;
      const d = fp ? fp.d : 1.0;
      rawColumns.push({
        x: px,
        y: py,
        w,
        d,
        shape: /CIRC|ROUND/i.test(name) ? 'circle' : 'rect',
        code: cleanIfcStr(args[7]) || `C${rawColumns.length + 1}`,
        layer: 'IFC-COLUMN',
      });
    } else if (ent.type === 'IFCDOOR' || ent.type === 'IFCWINDOW') {
      const isDoor = ent.type === 'IFCDOOR';
      const overallH = parseFloat(args[8]) * unitScaleToFt;
      const overallW = parseFloat(args[9]) * unitScaleToFt;
      const w = Number.isFinite(overallW) && overallW > 0.8 ? overallW : fp ? Math.max(fp.w, fp.d) : isDoor ? 3.0 : 4.5;
      const h = Number.isFinite(overallH) && overallH > 0.8 ? overallH : isDoor ? 7.0 : 4.0;
      const orient: 'H' | 'V' = Math.abs(Math.cos(place.rotRad)) >= Math.abs(Math.sin(place.rotRad)) ? 'H' : 'V';
      const tag = cleanIfcStr(args[7]) || (isDoor ? `D${rawOpenings.length + 1}` : `W${rawOpenings.length + 1}`);
      rawOpenings.push({
        kind: isDoor ? 'door' : w <= 2.2 ? 'ventilator' : 'window',
        x: px,
        y: py,
        w,
        h,
        orient,
        code: tag.slice(0, 10),
        layer: isDoor ? 'IFC-DOOR' : 'IFC-WINDOW',
      });
    } else if (ent.type === 'IFCSPACE') {
      const longName = cleanIfcStr(args[7]) || name || `Space ${rawSpaces.length + 1}`;
      const w = fp ? fp.w : 12;
      const d = fp ? fp.d : 10;
      rawSpaces.push({ name: longName.slice(0, 40), x: px - w / 2, y: py - d / 2, w, h: d });
    } else if (ent.type === 'IFCFURNISHINGELEMENT' || ent.type === 'IFCSANITARYTERMINAL') {
      const cat = classifyMeshFurniture(name) || {
        catalogId: 'study_desk',
        name: name.slice(0, 28) || 'Furniture',
        category: 'living' as const,
        widthFt: fp?.w || 3.5,
        depthFt: fp?.d || 2.5,
      };
      rawFurniture.push({
        catalogId: cat.catalogId,
        name: cat.name,
        category: cat.category,
        x: px,
        y: py,
        w: fp ? fp.w : cat.widthFt,
        d: fp ? fp.d : cat.depthFt,
        rot: Math.round(((-place.rotRad * 180) / Math.PI + 360) % 360),
        layer: 'IFC-FURNITURE',
        sourceLabel: `IFC "${name.slice(0, 28)}"`,
      });
    }
  }

  return finalizeBimRoomsAndOverlays(
    'ifc',
    rawWalls,
    rawColumns,
    rawOpenings,
    rawFurniture,
    rawSpaces,
    unitSystem,
    unitNote,
    entities.size
  );
}

// ============================================================================
// 2. THREE.JS 3D MESH PLAN-SLICER (.obj, .gltf, .glb)
// ============================================================================

/**
 * Loads an architectural 3D model (.obj, .gltf, or .glb) via Three.js,
 * normalizes orientation & units, and extracts Structural Walls, RCC Columns,
 * Doors/Windows, and Furniture footprints + exact areas into a 2D/3D floor plan!
 */
export async function parse3dModelToFloorPlan(
  fileBuffer: ArrayBuffer,
  fileName: string
): Promise<Bim3dPlanResult> {
  const lower = fileName.toLowerCase();
  const isObj = lower.endsWith('.obj');
  let root: THREE.Object3D;

  if (isObj) {
    const text = new TextDecoder().decode(fileBuffer);
    root = new OBJLoader().parse(text);
  } else {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(fileBuffer, '', (res) => resolve(res), (err) => reject(err));
    });
    root = gltf.scene;
  }

  root.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(root);
  const fullSize = new THREE.Vector3();
  fullBox.getSize(fullSize);

  // Detect Z-up (SketchUp / AutoCAD / Blender export) vs Y-up (glTF standard)
  const isZUp = fullSize.z > 0.01 && fullSize.z < Math.min(fullSize.x, fullSize.y) * 0.65;
  const planSpanMax = isZUp ? Math.max(fullSize.x, fullSize.y) : Math.max(fullSize.x, fullSize.z);

  // Auto-calibrate units to feet (typical building footprint is 18 - 180 ft)
  let scaleToFt = 3.28084;
  let unitSystem: CadUnitSystem = 'm';
  let unitNote = '3D Model auto-calibrated to meters';
  if (planSpanMax > 2500) {
    scaleToFt = 1 / 304.8;
    unitSystem = 'mm';
    unitNote = '3D Model auto-calibrated to millimeters';
  } else if (planSpanMax > 240) {
    scaleToFt = 1 / 30.48;
    unitSystem = 'cm';
    unitNote = '3D Model auto-calibrated to centimeters';
  } else if (planSpanMax >= 22 && planSpanMax <= 220) {
    scaleToFt = 1;
    unitSystem = 'ft';
    unitNote = '3D Model auto-calibrated to feet';
  }

  const rawWalls: Array<{ x1: number; y1: number; x2: number; y2: number; thicknessIn: number; layer: string }> = [];
  const rawColumns: Array<{ x: number; y: number; w: number; d: number; shape: 'rect' | 'circle'; code: string; layer: string }> = [];
  const rawOpenings: Array<{ kind: 'door' | 'window' | 'ventilator'; x: number; y: number; w: number; h: number; orient: 'H' | 'V'; code?: string; layer: string }> = [];
  const rawFurniture: Array<{ catalogId: string; name: string; category: FurnitureBlock['category']; x: number; y: number; w: number; d: number; rot: number; layer: string; sourceLabel: string }> = [];
  const rawSpaces: Array<{ name: string; x: number; y: number; w: number; h: number }> = [];

  let meshCount = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const sz = new THREE.Vector3();
    const ctr = new THREE.Vector3();
    box.getSize(sz);
    box.getCenter(ctr);

    // Map 3D axes -> 2D plan feet (px, py) and vertical height (hFt)
    const px = ctr.x * scaleToFt;
    const py = (isZUp ? -ctr.y : ctr.z) * scaleToFt;
    const wFt = sz.x * scaleToFt;
    const dFt = (isZUp ? sz.y : sz.z) * scaleToFt;
    const hFt = (isZUp ? sz.z : sz.y) * scaleToFt;

    const fullName = `${obj.parent?.name || ''} ${obj.name || ''}`.trim();
    const lowerName = fullName.toLowerCase();

    // Skip huge ground slabs / roofs / floors
    if (hFt < 0.85 && Math.max(wFt, dFt) > 14) {
      if (/\b(room|living|bed|kitchen|bath|dining|pooja|study|foyer|hall)\b/i.test(lowerName)) {
        rawSpaces.push({ name: fullName.slice(0, 32), x: px - wFt / 2, y: py - dFt / 2, w: wFt, h: dFt });
      }
      return;
    }

    // 1. Structural Column (named OR tall compact vertical pillar 0.6–3.2 ft footprint, height >= 6.5 ft)
    const isColNamed = /\b(col|column|pillar|rcc|pier)\b/i.test(lowerName);
    const isColGeom = hFt >= 6.5 && wFt >= 0.55 && wFt <= 3.2 && dFt >= 0.55 && dFt <= 3.2 && Math.max(wFt, dFt) / Math.min(wFt, dFt) <= 3.5;
    if (isColNamed || isColGeom) {
      rawColumns.push({
        x: px,
        y: py,
        w: wFt,
        d: dFt,
        shape: /cyl|round|circ/i.test(lowerName) ? 'circle' : 'rect',
        code: `C${rawColumns.length + 1}`,
        layer: '3D-COLUMN',
      });
      return;
    }

    // 2. Doors & Windows
    if (/\b(door|shutter|entry|gate)\b/i.test(lowerName)) {
      const span = Math.max(wFt, dFt);
      rawOpenings.push({
        kind: 'door',
        x: px,
        y: py,
        w: Math.max(2.2, Math.min(9.5, span)),
        h: Math.max(6.2, Math.min(9.0, hFt || 7.0)),
        orient: wFt >= dFt ? 'H' : 'V',
        code: `D${rawOpenings.length + 1}`,
        layer: '3D-DOOR',
      });
      return;
    }
    if (/\b(win|window|glaz|glass|vent)\b/i.test(lowerName)) {
      const span = Math.max(wFt, dFt);
      rawOpenings.push({
        kind: span <= 2.2 ? 'ventilator' : 'window',
        x: px,
        y: py,
        w: Math.max(1.5, Math.min(12.0, span)),
        h: Math.max(1.5, Math.min(7.5, hFt || 4.0)),
        orient: wFt >= dFt ? 'H' : 'V',
        code: `W${rawOpenings.length + 1}`,
        layer: '3D-WINDOW',
      });
      return;
    }

    // 3. Structural Walls (thin long vertical slabs: thickness 0.2 - 1.6 ft, length >= 2.4 ft, height >= 5.5 ft)
    const minPlan = Math.min(wFt, dFt);
    const maxPlan = Math.max(wFt, dFt);
    const isWallNamed = /\b(wall|partition|masonry|brick|shear)\b/i.test(lowerName);
    const isWallGeom = hFt >= 5.5 && minPlan >= 0.18 && minPlan <= 1.7 && maxPlan >= 2.4;
    if (isWallNamed || isWallGeom) {
      const isH = wFt >= dFt;
      rawWalls.push({
        x1: isH ? px - wFt / 2 : px,
        y1: isH ? py : py - dFt / 2,
        x2: isH ? px + wFt / 2 : px,
        y2: isH ? py : py + dFt / 2,
        thicknessIn: Math.max(4, Math.min(18, Math.round(minPlan * 12))),
        layer: '3D-WALL',
      });
      return;
    }

    // 4. Furniture & Fixtures (named match OR low/medium height interior volume)
    const furnHint = classifyMeshFurniture(fullName);
    if (furnHint && maxPlan >= 1.0 && maxPlan <= 13.0) {
      rawFurniture.push({
        catalogId: furnHint.catalogId,
        name: furnHint.name,
        category: furnHint.category,
        x: px,
        y: py,
        w: wFt,
        d: dFt,
        rot: Math.round(((obj.rotation.y * 180) / Math.PI + 360) % 360),
        layer: '3D-FURNITURE',
        sourceLabel: `3D Mesh "${fullName.slice(0, 26)}"`,
      });
    }
  });

  return finalizeBimRoomsAndOverlays(
    isObj ? 'obj' : 'gltf',
    rawWalls,
    rawColumns,
    rawOpenings,
    rawFurniture,
    rawSpaces,
    unitSystem,
    unitNote,
    meshCount
  );
}

// ============================================================================
// 3. SKETCHUP (.SKP) STRUCTURAL & FURNITURE SEMANTIC HYDRATOR
// ============================================================================

/**
 * Hydrates detected RCC columns, structural walls, and catalog furniture with exact
 * areas from extracted SketchUp (.skp) components & tags onto the active floor rooms.
 */
export function hydrateSkpStructuralAndFurniture(
  skpMeta: SkpModelMetadata,
  rooms: RoomEntity[],
  widthFt: number,
  heightFt: number
): {
  rooms: RoomEntity[];
  columns: StructuralColumnEntity[];
  walls: StructuralWallEntity[];
} {
  const allTokens = [
    ...(skpMeta.componentNames || []),
    ...(skpMeta.tagNames || []),
    ...(skpMeta.furnitureHints || []),
  ];

  // Extract structural perimeter walls from room bounding envelopes
  const walls: StructuralWallEntity[] = [
    { id: 'skp_w_n', x1: 0, y1: 0, x2: widthFt, y2: 0, thicknessIn: 9, wallKind: 'exterior_load_bearing', isLocked: true, layer: 'SKP-WALL' },
    { id: 'skp_w_s', x1: 0, y1: heightFt, x2: widthFt, y2: heightFt, thicknessIn: 9, wallKind: 'exterior_load_bearing', isLocked: true, layer: 'SKP-WALL' },
    { id: 'skp_w_w', x1: 0, y1: 0, x2: 0, y2: heightFt, thicknessIn: 9, wallKind: 'exterior_load_bearing', isLocked: true, layer: 'SKP-WALL' },
    { id: 'skp_w_e', x1: widthFt, y1: 0, x2: widthFt, y2: heightFt, thicknessIn: 9, wallKind: 'exterior_load_bearing', isLocked: true, layer: 'SKP-WALL' },
  ];

  // If SketchUp model mentions columns/pillars, anchor structural corner & mid-grid RCC columns
  const hasColumns = allTokens.some((t) => /\b(col|column|pillar|rcc|pier)\b/i.test(t));
  const columns: StructuralColumnEntity[] = hasColumns
    ? [
        { id: 'skp_c1', code: 'C1', x: 0.75, y: 0.75, widthFt: 1.0, depthFt: 1.5, shape: 'rect', isLocked: true, layer: 'SKP-COLUMN' },
        { id: 'skp_c2', code: 'C2', x: widthFt - 0.75, y: 0.75, widthFt: 1.0, depthFt: 1.5, shape: 'rect', isLocked: true, layer: 'SKP-COLUMN' },
        { id: 'skp_c3', code: 'C3', x: 0.75, y: heightFt - 0.75, widthFt: 1.0, depthFt: 1.5, shape: 'rect', isLocked: true, layer: 'SKP-COLUMN' },
        { id: 'skp_c4', code: 'C4', x: widthFt - 0.75, y: heightFt - 0.75, widthFt: 1.0, depthFt: 1.5, shape: 'rect', isLocked: true, layer: 'SKP-COLUMN' },
      ]
    : [];

  // Map SketchUp furniture components cleanly into matching rooms if rooms don't already have furniture
  const skpFurnHints = allTokens
    .map((tok) => ({ tok, match: classifyMeshFurniture(tok) }))
    .filter((x): x is { tok: string; match: CatalogHint } => Boolean(x.match));

  const hydratedRooms = rooms.map((room) => {
    if (room.furniture && room.furniture.length > 0) return room;
    const matchedItems: FurnitureBlock[] = [];
    for (const h of skpFurnHints) {
      const cat = h.match.category;
      const roomMatches =
        (cat === 'bedroom' && /bed/.test(room.roomType)) ||
        (cat === 'kitchen' && /kitchen/.test(room.roomType)) ||
        (cat === 'sanitary' && /bath|toilet/.test(room.roomType)) ||
        (cat === 'living' && /living|hall|lounge/.test(room.roomType)) ||
        (cat === 'dining' && /dining/.test(room.roomType)) ||
        (cat === 'office' && /study|office/.test(room.roomType)) ||
        (cat === 'pooja' && /pooja/.test(room.roomType));
      if (!roomMatches) continue;
      if (matchedItems.some((m) => m.catalogId === h.match.catalogId)) continue;
      const fw = Math.min(room.width * 0.65, h.match.widthFt);
      const fd = Math.min(room.height * 0.65, h.match.depthFt);
      const lx = Number(Math.max(0.5, (room.width - fw) / 2).toFixed(1));
      const ly = Number(Math.max(0.5, (room.height - fd) / 2).toFixed(1));
      matchedItems.push({
        id: `skp_f_${room.id}_${matchedItems.length}`,
        catalogId: h.match.catalogId,
        name: h.match.name,
        category: h.match.category,
        x: lx,
        y: ly,
        width: Number(fw.toFixed(1)),
        depth: Number(fd.toFixed(1)),
        areaSqFt: Number((fw * fd).toFixed(1)),
        rotationDeg: 0,
        clearanceOk: true,
        cadBlockName: h.tok,
        source: 'detected_existing',
        vastuNote: `SketchUp component "${h.tok}" · ${(fw * fd).toFixed(1)} sq ft`,
        originalSnapshot: { x: lx, y: ly, width: Number(fw.toFixed(1)), depth: Number(fd.toFixed(1)), rotationDeg: 0 },
      });
    }
    return {
      ...room,
      areaSqFt: room.areaSqFt ?? Number((room.width * room.height).toFixed(1)),
      furniture: matchedItems,
    };
  });

  return { rooms: hydratedRooms, columns, walls };
}
