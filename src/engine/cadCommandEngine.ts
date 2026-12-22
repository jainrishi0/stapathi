import {
  CadAxisGrid,
  CadCustomBlockDef,
  CadCommandDef,
  CadDraftEntity,
  CadStudioLayer,
  FloorPlan,
  Point2D,
  StructuralColumnEntity,
  StructuralWallEntity,
} from '../types/vastu';

export const DEFAULT_STUDIO_CAD_LAYERS: CadStudioLayer[] = [
  { id: 'A-WALL', name: 'A-WALL', description: 'Exterior & load-bearing walls', color: '#241B16', lineweightMm: 0.35, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-WALL-INT', name: 'A-WALL-INT', description: 'Interior partitions & drywall', color: '#5A4B42', lineweightMm: 0.25, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-DOOR', name: 'A-DOOR', description: 'Doors, frames & swing arcs', color: '#A64E35', lineweightMm: 0.18, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-WIND', name: 'A-WIND', description: 'Windows, louvers & glazing', color: '#3E6F80', lineweightMm: 0.18, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-GRID', name: 'A-GRID', description: 'Structural axis grid & bubbles', color: '#C45B54', lineweightMm: 0.13, lineType: 'dashdot', visible: true, locked: false, printable: true },
  { id: 'A-COLS', name: 'A-COLS', description: 'RCC columns & structural piers', color: '#161210', lineweightMm: 0.4, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-FURN', name: 'A-FURN', description: 'Furniture & millwork blocks', color: '#78685C', lineweightMm: 0.15, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-HATCH', name: 'A-HATCH', description: 'Patterns, poché & flooring hatches', color: '#96877B', lineweightMm: 0.1, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-SYMB', name: 'A-SYMB', description: 'Vehicles, trees, markers & people', color: '#8E4E39', lineweightMm: 0.15, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-DIM', name: 'A-DIM', description: 'Dimensions, chains & datum ticks', color: '#9E533B', lineweightMm: 0.13, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-TEXT', name: 'A-TEXT', description: 'Room labels, notes & leaders', color: '#261E1A', lineweightMm: 0.18, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-ELEC', name: 'A-ELEC', description: 'Lighting, sockets, fans & DB', color: '#C8782B', lineweightMm: 0.15, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-PLMB', name: 'A-PLMB', description: 'Sanitary, traps & kitchen fixtures', color: '#2E6F88', lineweightMm: 0.15, lineType: 'continuous', visible: true, locked: false, printable: true },
  { id: 'A-SITE', name: 'A-SITE', description: 'Setbacks, landscape & plot lines', color: '#6E7F5B', lineweightMm: 0.2, lineType: 'dashed', visible: true, locked: false, printable: true },
  { id: 'G-GUIDE', name: 'G-GUIDE', description: 'Construction xlines (non-printing)', color: '#9B8F82', lineweightMm: 0.1, lineType: 'dotted', visible: true, locked: false, printable: false },
];

export function resolveStudioLayers(floor?: FloorPlan): CadStudioLayer[] {
  if (!floor?.studioLayers || floor.studioLayers.length === 0) {
    return DEFAULT_STUDIO_CAD_LAYERS;
  }
  const byId = new Map(floor.studioLayers.map((l) => [l.id, l]));
  const merged = DEFAULT_STUDIO_CAD_LAYERS.map((base) => byId.get(base.id) || base);
  for (const custom of floor.studioLayers) {
    if (!DEFAULT_STUDIO_CAD_LAYERS.some((b) => b.id === custom.id)) {
      merged.push(custom);
    }
  }
  return merged;
}

export function isLayerVisible(layers: CadStudioLayer[], layerId: string): boolean {
  const found = layers.find((l) => l.id === layerId);
  return found ? found.visible : true;
}

export function isLayerLocked(layers: CadStudioLayer[], layerId: string): boolean {
  const found = layers.find((l) => l.id === layerId);
  return found ? found.locked : false;
}

/* ============================================================================
 * Complete 65+ AutoCAD & YQArch Command Catalog
 * ========================================================================== */

export const CAD_COMMAND_CATALOG: CadCommandDef[] = [
  // Draw Primitives
  { id: 'L', aliases: ['L', 'LINE'], label: 'Line', category: 'draw', syntax: 'L → P1 → P2 (@dist<ang)', description: 'Continuous precision line segments', pinned: true },
  { id: 'PL', aliases: ['PL', 'PLINE', 'POLYLINE'], label: 'Polyline', category: 'draw', syntax: 'PL → pts → Enter/C', description: 'Multi-segment polyline with close option' },
  { id: 'REC', aliases: ['REC', 'RECT', 'RECTANG'], label: 'Rectangle', category: 'draw', syntax: 'REC → P1 → P2 or W,D', description: 'Corner-to-corner or exact dimension rectangle' },
  { id: 'C', aliases: ['C', 'CIR', 'CIRCLE'], label: 'Circle', category: 'draw', syntax: 'C → Center → Radius', description: 'Center-radius precision circle' },
  { id: 'A', aliases: ['A', 'ARC'], label: 'Arc (3-Pt)', category: 'draw', syntax: 'A → P1 → Mid → P2', description: 'Smooth 3-point architectural arc' },
  { id: 'EL', aliases: ['EL', 'ELLIPSE'], label: 'Ellipse', category: 'draw', syntax: 'EL → Center → Corner', description: 'Axis-aligned ellipse curve' },
  { id: 'POL', aliases: ['POL', 'POLYGON'], label: 'Polygon', category: 'draw', syntax: 'POL → Center → Edge (6 sides)', description: 'Regular 3–24 sided inscribed polygon' },
  { id: 'SPL', aliases: ['SPL', 'SPLINE'], label: 'Spline', category: 'draw', syntax: 'SPL → pts → Enter', description: 'Smooth organic landscape/ceiling curve' },
  { id: 'XL', aliases: ['XL', 'XLINE'], label: 'XLine Guide', category: 'draw', syntax: 'XL → P1 → Direction', description: 'Infinite non-printing construction guide' },
  { id: 'REVCLOUD', aliases: ['REVCLOUD', 'RC', 'CLOUD'], label: 'Rev Cloud', category: 'draw', syntax: 'REVCLOUD → P1 → P2', description: 'Scalloped revision highlight cloud' },
  { id: 'PO', aliases: ['PO', 'POINT'], label: 'Point / Node', category: 'draw', syntax: 'PO → Pick point', description: 'Precision datum reference node' },
  { id: 'WIPE', aliases: ['WIPE', 'WIPEOUT'], label: 'Wipeout Mask', category: 'draw', syntax: 'WIPE → P1 → P2', description: 'Opaque foreground mask behind tags' },
  { id: 'ROOM', aliases: ['ROOM', 'RM'], label: 'Rect Room', category: 'draw', syntax: 'ROOM → Drag box', description: 'Parametric rectangular room with Vastu zone' },
  { id: 'PROOM', aliases: ['PROOM', 'POLYROOM'], label: 'Poly Room', category: 'draw', syntax: 'PROOM → pts → Enter', description: 'Custom polygon room with live area' },

  // YQArch Architectural Super-Macros
  { id: 'XW', aliases: ['XW', 'WW', 'DWALL', 'WALL'], label: 'Double-Line Wall', category: 'yqarch', syntax: 'XW → P1 → P2 (Auto L/T/X heal)', description: 'YQArch smart double-line wall with auto-miters', pinned: true, badge: 'YQ' },
  { id: 'AWALL', aliases: ['AWALL', 'ARCWALL'], label: 'Curved Wall', category: 'yqarch', syntax: 'AWALL → P1 → Mid → P2', description: '3-point parametric curved masonry wall', badge: 'YQ' },
  { id: 'WT', aliases: ['WT', 'WALLTHICK'], label: 'Wall Thickness', category: 'yqarch', syntax: 'WT → Click wall', description: 'Toggle thickness 4.5" / 6" / 9" / 12" & heal', badge: 'YQ' },
  { id: 'AD', aliases: ['AD', 'AW', 'DOOR', 'WIN'], label: 'Auto Door/Win', category: 'yqarch', syntax: 'AD → Hover wall → Click', description: 'Magnetic wall-hosted opening cut with jambs', pinned: true, badge: 'YQ' },
  { id: 'BG', aliases: ['BG', 'AX', 'AXIS', 'GRIDGEN'], label: 'Axis Grid', category: 'yqarch', syntax: 'BG → Auto-detect or customize', description: 'One-click A-B-C / 1-2-3 bubbles & centerlines', pinned: true, badge: 'YQ' },
  { id: 'ZZ', aliases: ['ZZ', 'COL', 'COLS', 'COLUMN'], label: 'Auto Columns', category: 'yqarch', syntax: 'ZZ → Place at grid intersections', description: 'One-click RCC columns on every axis intersection', pinned: true, badge: 'YQ' },
  { id: 'DD', aliases: ['DD', 'AUTODIM', 'DDIM'], label: 'Auto Dimension', category: 'yqarch', syntax: 'DD → Generate 3-tier chains', description: 'One-click exterior/interior dims & room stamps', pinned: true, badge: 'YQ' },
  { id: 'JJ', aliases: ['JJ', 'FURN', 'QUICKFURN'], label: 'Quick Furnish', category: 'yqarch', syntax: 'JJ → Click room', description: 'One-click Vastu & clearance-aware room furniture', pinned: true, badge: 'YQ' },
  { id: 'ZX', aliases: ['ZX', 'FIXTURE', 'KITCHEN', 'BATH'], label: 'Smart Fixture', category: 'yqarch', syntax: 'ZX → Click room edge', description: 'Wall-hugging wardrobe, kitchen counter & bath suite', badge: 'YQ' },
  { id: 'TC', aliases: ['TC', 'MH', 'HATCH', 'H'], label: 'Hatch & Poché', category: 'yqarch', syntax: 'TC → Open library / click room', description: '11 architectural hatches synced with flooring BOQ', pinned: true, badge: 'YQ' },
  { id: 'YQ', aliases: ['YQ', 'SYM', 'SYMBOL', 'BLOCKS'], label: 'Symbol Blocks', category: 'yqarch', syntax: 'YQ → Pick symbol → Stamp', description: '34+ cars, trees, markers, sanitary & electrical blocks', pinned: true, badge: 'YQ' },
  { id: 'ST', aliases: ['ST', 'STAIR', 'STAIRS'], label: 'Smart Staircase', category: 'yqarch', syntax: 'ST → Open stair macro', description: 'Straight / L / U / Spiral with riser ergonomics', badge: 'YQ' },
  { id: 'CE', aliases: ['CE', 'CEIL', 'TILE'], label: 'False Ceiling', category: 'yqarch', syntax: 'CE → Click room', description: 'Cove border, LED downlight grid, fan & CH height tag', badge: 'YQ' },
  { id: 'AUTOARCH', aliases: ['AUTOARCH', 'BUILDALL', 'SUPERARCH', 'MAGIC'], label: 'Auto-Arch Suite', category: 'yqarch', syntax: 'AUTOARCH → 1-click full plan', description: 'Heal walls + Grid + Columns + Dims + Furnish + Smart Hatches', pinned: true, badge: 'PRO' },

  // Precision Modify Kit
  { id: 'TR', aliases: ['TR', 'TRIM'], label: 'Trim', category: 'modify', syntax: 'TR → Click segment to trim', description: 'Trim lines/walls cleanly at nearest intersection', pinned: true },
  { id: 'EX', aliases: ['EX', 'EXT', 'EXTEND'], label: 'Extend', category: 'modify', syntax: 'EX → Click near endpoint', description: 'Extend line/wall to nearest boundary intersection', pinned: true },
  { id: 'O', aliases: ['O', 'OFF', 'OFFSET'], label: 'Offset', category: 'modify', syntax: 'O → dist → Click side', description: 'Parallel offset walls, lines & rooms by distance', pinned: true },
  { id: 'M', aliases: ['M', 'MOVE'], label: 'Move', category: 'modify', syntax: 'M → Select → Base → Target', description: 'Precision move with OSNAP or @dx,dy' },
  { id: 'CO', aliases: ['CO', 'CP', 'COPY'], label: 'Copy', category: 'modify', syntax: 'CO → Select → Base → Target', description: 'Copy selected elements with exact displacement' },
  { id: 'RO', aliases: ['RO', 'ROT', 'ROTATE'], label: 'Rotate', category: 'modify', syntax: 'RO → Base → Angle (°)', description: 'Rotate selection/element around base point', pinned: true },
  { id: 'MI', aliases: ['MI', 'MIRROR'], label: 'Mirror', category: 'modify', syntax: 'MI → Axis H/V', description: 'Mirror selected objects across horizontal/vertical axis' },
  { id: 'SC', aliases: ['SC', 'SCALE'], label: 'Scale', category: 'modify', syntax: 'SC → Base → Factor', description: 'Uniformly scale selected lines, blocks & walls', pinned: true },
  { id: 'AR', aliases: ['AR', 'ARRAY'], label: 'Array (Lin/Polar)', category: 'modify', syntax: 'AR → Rows/Cols or Polar count', description: 'Rectangular grid or circular polar array with preview', pinned: true },
  { id: 'F', aliases: ['F', 'FILLET'], label: 'Fillet', category: 'modify', syntax: 'F → Radius → Click corner', description: 'Round room/wall corners with exact radius R', pinned: true },
  { id: 'CHA', aliases: ['CHA', 'CHAMFER'], label: 'Chamfer', category: 'modify', syntax: 'CHA → Dist → Click corner', description: 'Bevel corners with exact chamfer distance' },
  { id: 'S', aliases: ['S', 'STRETCH'], label: 'Stretch', category: 'modify', syntax: 'S → Drag window → Shift', description: 'Stretch endpoints inside crossing window' },
  { id: 'BR', aliases: ['BR', 'BREAK'], label: 'Break', category: 'modify', syntax: 'BR → Click wall/line to split', description: 'Split a line or wall cleanly into two segments' },
  { id: 'J', aliases: ['J', 'JOIN'], label: 'Join', category: 'modify', syntax: 'J → Auto-weld collinear lines', description: 'Weld collinear touching draft lines into one' },
  { id: 'X', aliases: ['X', 'EXPLODE'], label: 'Explode', category: 'modify', syntax: 'X → Select group/rect/room', description: 'Decompose compound shapes into editable lines' },
  { id: 'MA', aliases: ['MA', 'MATCHPROP'], label: 'Match Props', category: 'modify', syntax: 'MA → Source → Target', description: 'Sample layer/color/thickness and paint onto targets' },
  { id: 'AL', aliases: ['AL', 'ALIGN'], label: 'Align / Dist', category: 'modify', syntax: 'AL → Use selection bar', description: 'Align Left/Top or Distribute H/V across selection' },
  { id: 'DRAWORDER', aliases: ['DRAWORDER', 'DR', 'FRONT', 'BACK'], label: 'Draw Order', category: 'modify', syntax: 'DR → Bring selected to front', description: 'Reorder overlapping hatch/draft entities' },
  { id: 'E', aliases: ['E', 'DEL', 'ERASE'], label: 'Erase', category: 'modify', syntax: 'E → Click object or Delete', description: 'Erase clicked entity or active selection' },

  // Annotation
  { id: 'DLI', aliases: ['DLI', 'DIM', 'DIMLINEAR'], label: 'Linear Dim', category: 'annotate', syntax: 'DLI → P1 → P2 → Offset', description: 'Orthogonal horizontal/vertical dimension line' },
  { id: 'DAL', aliases: ['DAL', 'DIMALIGNED'], label: 'Aligned Dim', category: 'annotate', syntax: 'DAL → P1 → P2', description: 'True slope-aligned distance dimension' },
  { id: 'DAN', aliases: ['DAN', 'DIMANGULAR'], label: 'Angular Dim', category: 'annotate', syntax: 'DAN → Vertex → Ray1 → Ray2', description: 'Measure & annotate interior angle in degrees' },
  { id: 'DRA', aliases: ['DRA', 'DIMRADIUS'], label: 'Radius Dim', category: 'annotate', syntax: 'DRA → Pick circle/arc', description: 'Annotate arc/circle radius R' },
  { id: 'T', aliases: ['T', 'MT', 'TEXT', 'MTEXT'], label: 'Text Note', category: 'annotate', syntax: 'T → Pick point → Enter note', description: 'Place architectural annotation text on sheet' },
  { id: 'LE', aliases: ['LE', 'LEADER', 'CALLOUT'], label: 'Leader Callout', category: 'annotate', syntax: 'LE → Anchor → Elbow → Text', description: 'Arrowed callout note pinned to drawing' },
  { id: 'ELV', aliases: ['ELV', 'DATUM', 'LEVEL'], label: 'Level Datum', category: 'annotate', syntax: 'ELV → Pick point → Level', description: 'Place FFL/SSL elevation datum tag (e.g. +10\'-0")' },
  { id: 'ROOMTAG', aliases: ['ROOMTAG', 'RTAG'], label: 'Room Stamp', category: 'annotate', syntax: 'ROOMTAG → Click room', description: 'Stamp Name + W×D + Carpet Area sq ft' },

  // Inquiry, Layers & Blocks
  { id: 'DI', aliases: ['DI', 'DIST', 'MEASURE'], label: 'Distance', category: 'inquiry', syntax: 'DI → P1 → P2', description: 'Measure distance, angle, ΔX, ΔY, slope %', pinned: true },
  { id: 'AA', aliases: ['AA', 'AREA'], label: 'Area & Perim', category: 'inquiry', syntax: 'AA → Click room or polygon', description: 'Compute exact area (sq ft / sq m) & perimeter', pinned: true },
  { id: 'ID', aliases: ['ID', 'COORD'], label: 'ID Point', category: 'inquiry', syntax: 'ID → Pick point', description: 'Display exact world X, Y coordinates in ft' },
  { id: 'LIST', aliases: ['LIST', 'LI', 'INSPECT'], label: 'List Entity', category: 'inquiry', syntax: 'LIST → Click entity', description: 'Inspect geometry, layer, volume & area metadata' },
  { id: 'CLASH', aliases: ['CLASH', 'AUDIT'], label: 'Clash Audit', category: 'inquiry', syntax: 'CLASH → Toggle audit rail', description: 'Real-time ergonomic, door & overlap warnings' },
  { id: 'LA', aliases: ['LA', 'LAYER', 'LAYERS'], label: 'Layer Manager', category: 'layer', syntax: 'LA → Toggle drawer', description: 'Visibility, lock, color, lineweight, Isolate/Thaw', pinned: true },
  { id: 'QSEL', aliases: ['QSEL', 'SELECTSIM'], label: 'Quick Select', category: 'layer', syntax: 'QSEL → Filter by layer/type', description: 'Batch-select entities across active floor' },
  { id: 'B', aliases: ['B', 'BLOCK'], label: 'Create Block', category: 'layer', syntax: 'B → Name selected group', description: 'Save current selection as reusable studio block' },
  { id: 'I', aliases: ['I', 'INSERT'], label: 'Insert Block', category: 'layer', syntax: 'I → Place saved custom block', description: 'Stamp reusable block definition onto active floor' },

  // View & Toggles
  { id: 'ZE', aliases: ['ZE', 'Z E', 'ZOOMEXT', 'FIT'], label: 'Zoom Extents', category: 'view', syntax: 'ZE → Reset view to fit sheet', description: 'Frame entire drawing cleanly inside viewport' },
  { id: 'ZIN', aliases: ['Z+', 'ZIN'], label: 'Zoom In', category: 'view', syntax: 'Z+', description: 'Zoom in 25%' },
  { id: 'ZOUT', aliases: ['Z-', 'ZOUT'], label: 'Zoom Out', category: 'view', syntax: 'Z-', description: 'Zoom out 25%' },
  { id: 'GRID', aliases: ['GRID', 'F7'], label: 'Toggle Grid', category: 'view', syntax: 'GRID', description: 'Toggle snap drafting grid (F7)' },
  { id: 'ORTHO', aliases: ['ORTHO', 'F8'], label: 'Toggle Ortho', category: 'view', syntax: 'ORTHO', description: 'Toggle orthogonal 90° lock (F8)' },
  { id: 'POLAR', aliases: ['POLAR', 'F10'], label: 'Toggle Polar', category: 'view', syntax: 'POLAR', description: 'Toggle 15°/45° polar angle tracking (F10)' },
  { id: 'OSNAP', aliases: ['OSNAP', 'F3'], label: 'Toggle OSNAP', category: 'view', syntax: 'OSNAP', description: 'Toggle object snaps (F3)' },
  { id: 'DYN', aliases: ['DYN', 'F12'], label: 'Dynamic Input', category: 'view', syntax: 'DYN', description: 'Toggle live floating cursor readout (F12)' },
  { id: 'DARKCAD', aliases: ['DARKCAD', 'BLUEPRINT'], label: 'Dark CAD Sheet', category: 'view', syntax: 'DARKCAD', description: 'Switch sheet between Parchment & Dark CAD mode' },
  { id: 'UNDO', aliases: ['U', 'UNDO'], label: 'Undo', category: 'view', syntax: 'U', description: 'Undo last CAD operation or macro' },
  { id: 'REDO', aliases: ['REDO', 'Y'], label: 'Redo', category: 'view', syntax: 'REDO', description: 'Redo undone operation' },
  { id: 'ELEV', aliases: ['ELEV', 'ELVS', 'SECT'], label: 'Elevations', category: 'view', syntax: 'ELEV', description: 'Open live N/E/S/W & Section A-A / B-B viewer' },
  { id: '3D', aliases: ['3D', 'SPLIT3D'], label: '3D Split View', category: 'view', syntax: '3D', description: 'Toggle live 2D / 3D split preview' },
];

export const QUICK_BAR_COMMAND_IDS = [
  'AUTOARCH', 'XW', 'AD', 'TR', 'EX', 'O', 'RO', 'SC', 'AR', 'F', 'BG', 'ZZ', 'DD', 'JJ', 'CE', 'TC', 'YQ', 'DI', 'AA', 'LA',
];

export function matchCommands(query: string): CadCommandDef[] {
  const q = query.trim().toUpperCase();
  if (!q) return CAD_COMMAND_CATALOG.filter((c) => c.pinned);
  const scored: Array<{ cmd: CadCommandDef; score: number }> = [];
  for (const cmd of CAD_COMMAND_CATALOG) {
    let score = 0;
    if (cmd.id === q || cmd.aliases.includes(q)) score = 100;
    else if (cmd.aliases.some((a) => a.startsWith(q))) score = 70;
    else if (cmd.label.toUpperCase().startsWith(q)) score = 55;
    else if (cmd.label.toUpperCase().includes(q) || cmd.description.toUpperCase().includes(q)) score = 25;
    if (score > 0) scored.push({ cmd, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 10).map((s) => s.cmd);
}

export function resolveCommandAlias(raw: string): { cmd: CadCommandDef | null; arg: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { cmd: null, arg: '' };
  const [head, ...rest] = trimmed.split(/\s+/);
  const key = head.toUpperCase();
  const arg = rest.join(' ');
  const exact = CAD_COMMAND_CATALOG.find((c) => c.id === key || c.aliases.includes(key));
  return { cmd: exact || null, arg };
}

/* ============================================================================
 * Coordinate Parser: Absolute (x,y), Relative (@dx,dy), Polar (@dist<ang), Scalar
 * ========================================================================== */

export type ParsedCadInput =
  | { kind: 'point'; pt: Point2D }
  | { kind: 'number'; value: number }
  | { kind: 'pair'; a: number; b: number }
  | { kind: 'keyword'; word: string }
  | { kind: 'empty' };

export function parseCadInput(raw: string, lastPt?: Point2D | null, cursorPt?: Point2D | null): ParsedCadInput {
  const s = raw.trim();
  if (!s) return { kind: 'empty' };

  // Polar relative: @dist<angle
  const polarMatch = s.match(/^@(-?\d+(?:\.\d+)?)\s*<\s*(-?\d+(?:\.\d+)?)$/);
  if (polarMatch && lastPt) {
    const dist = Number(polarMatch[1]);
    const angRad = (Number(polarMatch[2]) * Math.PI) / 180;
    return {
      kind: 'point',
      pt: {
        x: Number((lastPt.x + Math.cos(angRad) * dist).toFixed(3)),
        y: Number((lastPt.y + Math.sin(angRad) * dist).toFixed(3)),
      },
    };
  }

  // Cartesian relative: @dx,dy
  const relMatch = s.match(/^@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (relMatch && lastPt) {
    return {
      kind: 'point',
      pt: {
        x: Number((lastPt.x + Number(relMatch[1])).toFixed(3)),
        y: Number((lastPt.y + Number(relMatch[2])).toFixed(3)),
      },
    };
  }

  // Absolute pair: x,y or W,D
  const pairMatch = s.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (pairMatch) {
    const a = Number(pairMatch[1]);
    const b = Number(pairMatch[2]);
    return { kind: 'point', pt: { x: a, y: b } };
  }

  // Direct distance along cursor ray when lastPt & cursorPt exist
  const numMatch = s.match(/^(-?\d+(?:\.\d+)?)$/);
  if (numMatch) {
    const val = Number(numMatch[1]);
    if (lastPt && cursorPt) {
      const dx = cursorPt.x - lastPt.x;
      const dy = cursorPt.y - lastPt.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        return { kind: 'point', pt: { x: Number((lastPt.x + (dx / len) * val).toFixed(3)), y: Number((lastPt.y + (dy / len) * val).toFixed(3)) } };
      }
    }
    return { kind: 'number', value: val };
  }

  return { kind: 'keyword', word: s.toUpperCase() };
}

/* ============================================================================
 * Pure 2D Geometry & Precision Modify Kernel (TR, EX, O, RO, SC, AR, BR, J, S)
 * ========================================================================== */

const EPS = 1e-5;

export interface Segment2D {
  p1: Point2D;
  p2: Point2D;
  sourceKind: 'wall' | 'draft' | 'room_edge' | 'grid';
  sourceId: string;
  segIdx?: number;
}

export function distPt(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function projectPointOnSegment(pt: Point2D, a: Point2D, b: Point2D): { proj: Point2D; t: number; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return { proj: { ...a }, t: 0, dist: distPt(pt, a) };
  const tRaw = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2;
  const t = Math.max(0, Math.min(1, tRaw));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { proj, t, dist: distPt(pt, proj) };
}

export function intersectSegments(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): { pt: Point2D; tA: number; tB: number } | null {
  const rX = a2.x - a1.x;
  const rY = a2.y - a1.y;
  const sX = b2.x - b1.x;
  const sY = b2.y - b1.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-7) return null;
  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const tA = (qpx * sY - qpy * sX) / denom;
  const tB = (qpx * rY - qpy * rX) / denom;
  if (tA >= -EPS && tA <= 1 + EPS && tB >= -EPS && tB <= 1 + EPS) {
    return {
      pt: { x: a1.x + tA * rX, y: a1.y + tA * rY },
      tA: Math.max(0, Math.min(1, tA)),
      tB: Math.max(0, Math.min(1, tB)),
    };
  }
  return null;
}

/** Intersects ray starting at `origin` in direction `dir` with segment `b1-b2`. Returns positive ray parameter `tRay` */
export function intersectRaySegment(origin: Point2D, dir: Point2D, b1: Point2D, b2: Point2D): { pt: Point2D; tRay: number } | null {
  const sX = b2.x - b1.x;
  const sY = b2.y - b1.y;
  const denom = dir.x * sY - dir.y * sX;
  if (Math.abs(denom) < 1e-7) return null;
  const qpx = b1.x - origin.x;
  const qpy = b1.y - origin.y;
  const tRay = (qpx * sY - qpy * sX) / denom;
  const tB = (qpx * dir.y - qpy * dir.x) / denom;
  if (tRay > 0.05 && tB >= -EPS && tB <= 1 + EPS) {
    return { pt: { x: origin.x + tRay * dir.x, y: origin.y + tRay * dir.y }, tRay };
  }
  return null;
}

export function collectFloorBoundarySegments(floor: FloorPlan, includeWalls = true, includeDraft = true): Segment2D[] {
  const segs: Segment2D[] = [];
  if (includeWalls) {
    for (const w of floor.walls || []) {
      segs.push({ p1: { x: w.x1, y: w.y1 }, p2: { x: w.x2, y: w.y2 }, sourceKind: 'wall', sourceId: w.id });
    }
  }
  if (includeDraft) {
    for (const d of floor.draftEntities || []) {
      if (d.kind === 'line' && d.points.length >= 2) {
        segs.push({ p1: d.points[0], p2: d.points[1], sourceKind: 'draft', sourceId: d.id, segIdx: 0 });
      } else if (d.kind === 'polyline' && d.points.length >= 2) {
        for (let i = 0; i < d.points.length - 1; i++) {
          segs.push({ p1: d.points[i], p2: d.points[i + 1], sourceKind: 'draft', sourceId: d.id, segIdx: i });
        }
        if (d.closed && d.points.length >= 3) {
          segs.push({ p1: d.points[d.points.length - 1], p2: d.points[0], sourceKind: 'draft', sourceId: d.id, segIdx: d.points.length - 1 });
        }
      } else if (d.kind === 'rect' && d.points.length >= 2) {
        const [a, b] = d.points;
        const c1 = { x: a.x, y: a.y }, c2 = { x: b.x, y: a.y }, c3 = { x: b.x, y: b.y }, c4 = { x: a.x, y: b.y };
        segs.push({ p1: c1, p2: c2, sourceKind: 'draft', sourceId: d.id, segIdx: 0 });
        segs.push({ p1: c2, p2: c3, sourceKind: 'draft', sourceId: d.id, segIdx: 1 });
        segs.push({ p1: c3, p2: c4, sourceKind: 'draft', sourceId: d.id, segIdx: 2 });
        segs.push({ p1: c4, p2: c1, sourceKind: 'draft', sourceId: d.id, segIdx: 3 });
      }
    }
  }
  for (const rm of floor.rooms) {
    const pts = rm.polygon && rm.polygon.length >= 3
      ? rm.polygon
      : [{ x: rm.x, y: rm.y }, { x: rm.x + rm.width, y: rm.y }, { x: rm.x + rm.width, y: rm.y + rm.height }, { x: rm.x, y: rm.y + rm.height }];
    for (let i = 0; i < pts.length; i++) {
      segs.push({ p1: pts[i], p2: pts[(i + 1) % pts.length], sourceKind: 'room_edge', sourceId: rm.id, segIdx: i });
    }
  }
  if (floor.axisGrid?.enabled) {
    const maxW = floor.widthFt + 20;
    const maxH = floor.heightFt + 20;
    for (const ax of floor.axisGrid.xAxes) {
      segs.push({ p1: { x: ax.coordFt, y: -20 }, p2: { x: ax.coordFt, y: maxH }, sourceKind: 'grid', sourceId: ax.id });
    }
    for (const ay of floor.axisGrid.yAxes) {
      segs.push({ p1: { x: -20, y: ay.coordFt }, p2: { x: maxW, y: ay.coordFt }, sourceKind: 'grid', sourceId: ay.id });
    }
  }
  return segs;
}

export interface TrimPreview {
  targetKind: 'wall' | 'draft';
  targetId: string;
  removeStart: Point2D;
  removeEnd: Point2D;
  keepPieces: Array<{ p1: Point2D; p2: Point2D }>;
}

/** Computes exact trim removal span for the closest wall or draft line near `cursorPt` */
export function computeTrimPreview(cursorPt: Point2D, floor: FloorPlan, maxDistFt = 1.6): TrimPreview | null {
  const allSegs = collectFloorBoundarySegments(floor, true, true);
  let bestTarget: Segment2D | null = null;
  let bestProj: { proj: Point2D; t: number; dist: number } | null = null;

  for (const s of allSegs) {
    if (s.sourceKind !== 'wall' && s.sourceKind !== 'draft') continue;
    const pr = projectPointOnSegment(cursorPt, s.p1, s.p2);
    if (pr.dist <= maxDistFt && (!bestProj || pr.dist < bestProj.dist)) {
      bestTarget = s;
      bestProj = pr;
    }
  }
  if (!bestTarget || !bestProj) return null;

  // Gather split parameters along bestTarget from all other segments
  const cuts: number[] = [0, 1];
  for (const other of allSegs) {
    if (other.sourceKind === bestTarget.sourceKind && other.sourceId === bestTarget.sourceId) continue;
    const hit = intersectSegments(bestTarget.p1, bestTarget.p2, other.p1, other.p2);
    if (hit && hit.tA > 0.015 && hit.tA < 0.985) {
      cuts.push(hit.tA);
    }
  }
  cuts.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const c of cuts) {
    if (dedup.length === 0 || c - dedup[dedup.length - 1] > 0.015) dedup.push(c);
  }
  if (dedup.length < 3) {
    // Whole segment trim (erase)
    return {
      targetKind: bestTarget.sourceKind as 'wall' | 'draft',
      targetId: bestTarget.sourceId,
      removeStart: bestTarget.p1,
      removeEnd: bestTarget.p2,
      keepPieces: [],
    };
  }

  let spanIdx = 0;
  for (let i = 0; i < dedup.length - 1; i++) {
    if (bestProj.t >= dedup[i] && bestProj.t <= dedup[i + 1]) {
      spanIdx = i;
      break;
    }
  }
  const lerp = (t: number): Point2D => ({
    x: Number((bestTarget!.p1.x + (bestTarget!.p2.x - bestTarget!.p1.x) * t).toFixed(3)),
    y: Number((bestTarget!.p1.y + (bestTarget!.p2.y - bestTarget!.p1.y) * t).toFixed(3)),
  });

  const keepPieces: Array<{ p1: Point2D; p2: Point2D }> = [];
  if (spanIdx > 0) keepPieces.push({ p1: lerp(0), p2: lerp(dedup[spanIdx]) });
  if (spanIdx < dedup.length - 2) keepPieces.push({ p1: lerp(dedup[spanIdx + 1]), p2: lerp(1) });

  return {
    targetKind: bestTarget.sourceKind as 'wall' | 'draft',
    targetId: bestTarget.sourceId,
    removeStart: lerp(dedup[spanIdx]),
    removeEnd: lerp(dedup[spanIdx + 1]),
    keepPieces,
  };
}

export function applyTrimPreviewToFloor(floor: FloorPlan, preview: TrimPreview): FloorPlan {
  if (preview.targetKind === 'wall') {
    const src = (floor.walls || []).find((w) => w.id === preview.targetId);
    if (!src) return floor;
    const rest = (floor.walls || []).filter((w) => w.id !== preview.targetId);
    const added: StructuralWallEntity[] = preview.keepPieces
      .filter((kp) => distPt(kp.p1, kp.p2) > 0.25)
      .map((kp, idx) => ({
        ...src,
        id: `${src.id}_tr_${Date.now()}_${idx}`,
        x1: kp.p1.x,
        y1: kp.p1.y,
        x2: kp.p2.x,
        y2: kp.p2.y,
        arcMid: undefined,
      }));
    return { ...floor, walls: [...rest, ...added] };
  }
  const srcD = (floor.draftEntities || []).find((d) => d.id === preview.targetId);
  if (!srcD) return floor;
  const restD = (floor.draftEntities || []).filter((d) => d.id !== preview.targetId);
  const addedD: CadDraftEntity[] = preview.keepPieces
    .filter((kp) => distPt(kp.p1, kp.p2) > 0.1)
    .map((kp, idx) => ({
      ...srcD,
      id: `${srcD.id}_tr_${Date.now()}_${idx}`,
      kind: 'line',
      points: [kp.p1, kp.p2],
    }));
  return { ...floor, draftEntities: [...restD, ...addedD] };
}

export interface ExtendPreview {
  targetKind: 'wall' | 'draft';
  targetId: string;
  endIndex: 0 | 1;
  fromPt: Point2D;
  toPt: Point2D;
}

/** Finds closest boundary intersection along the extension ray from the nearest endpoint */
export function computeExtendPreview(cursorPt: Point2D, floor: FloorPlan, maxDistFt = 2.0): ExtendPreview | null {
  const allSegs = collectFloorBoundarySegments(floor, true, true);
  let bestTarget: Segment2D | null = null;
  let bestProj: { proj: Point2D; t: number; dist: number } | null = null;

  for (const s of allSegs) {
    if (s.sourceKind !== 'wall' && s.sourceKind !== 'draft') continue;
    const pr = projectPointOnSegment(cursorPt, s.p1, s.p2);
    if (pr.dist <= maxDistFt && (!bestProj || pr.dist < bestProj.dist)) {
      bestTarget = s;
      bestProj = pr;
    }
  }
  if (!bestTarget || !bestProj) return null;

  const endIndex: 0 | 1 = bestProj.t < 0.5 ? 0 : 1;
  const origin = endIndex === 0 ? bestTarget.p1 : bestTarget.p2;
  const otherEnd = endIndex === 0 ? bestTarget.p2 : bestTarget.p1;
  const len = distPt(otherEnd, origin);
  if (len < EPS) return null;
  const dir = { x: (origin.x - otherEnd.x) / len, y: (origin.y - otherEnd.y) / len };

  let bestHit: { pt: Point2D; tRay: number } | null = null;
  for (const b of allSegs) {
    if (b.sourceKind === bestTarget.sourceKind && b.sourceId === bestTarget.sourceId) continue;
    const hit = intersectRaySegment(origin, dir, b.p1, b.p2);
    if (hit && hit.tRay <= 120 && (!bestHit || hit.tRay < bestHit.tRay)) {
      bestHit = hit;
    }
  }
  if (!bestHit) return null;
  return {
    targetKind: bestTarget.sourceKind as 'wall' | 'draft',
    targetId: bestTarget.sourceId,
    endIndex,
    fromPt: origin,
    toPt: { x: Number(bestHit.pt.x.toFixed(3)), y: Number(bestHit.pt.y.toFixed(3)) },
  };
}

export function applyExtendPreviewToFloor(floor: FloorPlan, preview: ExtendPreview): FloorPlan {
  if (preview.targetKind === 'wall') {
    return {
      ...floor,
      walls: (floor.walls || []).map((w) => {
        if (w.id !== preview.targetId) return w;
        return preview.endIndex === 0
          ? { ...w, x1: preview.toPt.x, y1: preview.toPt.y }
          : { ...w, x2: preview.toPt.x, y2: preview.toPt.y };
      }),
    };
  }
  return {
    ...floor,
    draftEntities: (floor.draftEntities || []).map((d) => {
      if (d.id !== preview.targetId || d.points.length < 2) return d;
      const pts = [...d.points];
      pts[preview.endIndex === 0 ? 0 : pts.length - 1] = preview.toPt;
      return { ...d, points: pts };
    }),
  };
}

export function offsetWallEntity(wall: StructuralWallEntity, distFt: number, sidePt: Point2D): StructuralWallEntity {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mid = { x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 };
  const sign = (sidePt.x - mid.x) * nx + (sidePt.y - mid.y) * ny >= 0 ? 1 : -1;
  const ox = nx * distFt * sign;
  const oy = ny * distFt * sign;
  return {
    ...wall,
    id: `w_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    x1: Number((wall.x1 + ox).toFixed(2)),
    y1: Number((wall.y1 + oy).toFixed(2)),
    x2: Number((wall.x2 + ox).toFixed(2)),
    y2: Number((wall.y2 + oy).toFixed(2)),
    arcMid: wall.arcMid
      ? { x: Number((wall.arcMid.x + ox).toFixed(2)), y: Number((wall.arcMid.y + oy).toFixed(2)) }
      : undefined,
  };
}

export function offsetDraftEntity(entity: CadDraftEntity, distFt: number, sidePt: Point2D): CadDraftEntity | null {
  const nid = `dr_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (entity.kind === 'line' && entity.points.length >= 2) {
    const [a, b] = entity.points;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sign = (sidePt.x - mid.x) * nx + (sidePt.y - mid.y) * ny >= 0 ? 1 : -1;
    return {
      ...entity,
      id: nid,
      points: [
        { x: Number((a.x + nx * distFt * sign).toFixed(2)), y: Number((a.y + ny * distFt * sign).toFixed(2)) },
        { x: Number((b.x + nx * distFt * sign).toFixed(2)), y: Number((b.y + ny * distFt * sign).toFixed(2)) },
      ],
    };
  }
  if (entity.kind === 'circle' && entity.points[0] && entity.radiusFt) {
    const d = distPt(sidePt, entity.points[0]);
    const nextR = d >= entity.radiusFt ? entity.radiusFt + distFt : Math.max(0.25, entity.radiusFt - distFt);
    return { ...entity, id: nid, radiusFt: Number(nextR.toFixed(2)) };
  }
  if (entity.kind === 'rect' && entity.points.length >= 2) {
    const [a, b] = entity.points;
    const xMin = Math.min(a.x, b.x), xMax = Math.max(a.x, b.x);
    const yMin = Math.min(a.y, b.y), yMax = Math.max(a.y, b.y);
    const inside = sidePt.x > xMin && sidePt.x < xMax && sidePt.y > yMin && sidePt.y < yMax;
    const delta = inside ? -distFt : distFt;
    if (xMax - xMin + 2 * delta < 0.5 || yMax - yMin + 2 * delta < 0.5) return null;
    return {
      ...entity,
      id: nid,
      points: [
        { x: Number((xMin - delta).toFixed(2)), y: Number((yMin - delta).toFixed(2)) },
        { x: Number((xMax + delta).toFixed(2)), y: Number((yMax + delta).toFixed(2)) },
      ],
    };
  }
  return null;
}

export function rotatePointAround(pt: Point2D, pivot: Point2D, angleDeg: number): Point2D {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - pivot.x;
  const dy = pt.y - pivot.y;
  return {
    x: Number((pivot.x + dx * cos - dy * sin).toFixed(3)),
    y: Number((pivot.y + dx * sin + dy * cos).toFixed(3)),
  };
}

export function rotateFloorEntities(
  floor: FloorPlan,
  ids: { wallIds?: string[]; draftIds?: string[]; colIds?: string[]; symbolIds?: string[] },
  pivot: Point2D,
  angleDeg: number
): FloorPlan {
  const wSet = new Set(ids.wallIds || []);
  const dSet = new Set(ids.draftIds || []);
  const cSet = new Set(ids.colIds || []);
  const sSet = new Set(ids.symbolIds || []);
  return {
    ...floor,
    walls: (floor.walls || []).map((w) => {
      if (!wSet.has(w.id)) return w;
      const p1 = rotatePointAround({ x: w.x1, y: w.y1 }, pivot, angleDeg);
      const p2 = rotatePointAround({ x: w.x2, y: w.y2 }, pivot, angleDeg);
      const arcMid = w.arcMid ? rotatePointAround(w.arcMid, pivot, angleDeg) : undefined;
      return { ...w, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, arcMid };
    }),
    draftEntities: (floor.draftEntities || []).map((d) => {
      if (!dSet.has(d.id)) return d;
      return {
        ...d,
        points: d.points.map((pt) => rotatePointAround(pt, pivot, angleDeg)),
        rotationDeg: ((d.rotationDeg || 0) + angleDeg) % 360,
      };
    }),
    columns: (floor.columns || []).map((c) => {
      if (!cSet.has(c.id)) return c;
      const p = rotatePointAround({ x: c.x, y: c.y }, pivot, angleDeg);
      return { ...c, x: p.x, y: p.y, rotationDeg: ((c.rotationDeg || 0) + angleDeg) % 360 };
    }),
    symbolBlocks: (floor.symbolBlocks || []).map((s) => {
      if (!sSet.has(s.id)) return s;
      const p = rotatePointAround({ x: s.x, y: s.y }, pivot, angleDeg);
      return { ...s, x: p.x, y: p.y, rotationDeg: ((s.rotationDeg || 0) + angleDeg) % 360 };
    }),
  };
}

export function scaleFloorEntities(
  floor: FloorPlan,
  ids: { wallIds?: string[]; draftIds?: string[]; colIds?: string[]; symbolIds?: string[] },
  pivot: Point2D,
  factor: number
): FloorPlan {
  if (factor <= 0.05 || factor > 20) return floor;
  const sc = (p: Point2D): Point2D => ({
    x: Number((pivot.x + (p.x - pivot.x) * factor).toFixed(3)),
    y: Number((pivot.y + (p.y - pivot.y) * factor).toFixed(3)),
  });
  const wSet = new Set(ids.wallIds || []);
  const dSet = new Set(ids.draftIds || []);
  const cSet = new Set(ids.colIds || []);
  const sSet = new Set(ids.symbolIds || []);
  return {
    ...floor,
    walls: (floor.walls || []).map((w) => {
      if (!wSet.has(w.id)) return w;
      const p1 = sc({ x: w.x1, y: w.y1 });
      const p2 = sc({ x: w.x2, y: w.y2 });
      return { ...w, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, arcMid: w.arcMid ? sc(w.arcMid) : undefined };
    }),
    draftEntities: (floor.draftEntities || []).map((d) => {
      if (!dSet.has(d.id)) return d;
      return {
        ...d,
        points: d.points.map(sc),
        radiusFt: d.radiusFt ? Number((d.radiusFt * factor).toFixed(2)) : undefined,
        radiusYFt: d.radiusYFt ? Number((d.radiusYFt * factor).toFixed(2)) : undefined,
      };
    }),
    columns: (floor.columns || []).map((c) => {
      if (!cSet.has(c.id)) return c;
      const p = sc({ x: c.x, y: c.y });
      return { ...c, x: p.x, y: p.y };
    }),
    symbolBlocks: (floor.symbolBlocks || []).map((s) => {
      if (!sSet.has(s.id)) return s;
      const p = sc({ x: s.x, y: s.y });
      return { ...s, x: p.x, y: p.y, scale: Number((s.scale * factor).toFixed(2)) };
    }),
  };
}

export function arrayRectangularEntities(
  floor: FloorPlan,
  sel: { wallIds?: string[]; draftIds?: string[]; colIds?: string[]; symbolIds?: string[] },
  rows: number,
  cols: number,
  spacingXFt: number,
  spacingYFt: number
): FloorPlan {
  const stamp = Date.now();
  const rCount = Math.max(1, Math.min(20, Math.round(rows)));
  const cCount = Math.max(1, Math.min(20, Math.round(cols)));
  const newWalls: StructuralWallEntity[] = [];
  const newDraft: CadDraftEntity[] = [];
  const newCols: StructuralColumnEntity[] = [];
  const newSyms = [...(floor.symbolBlocks || [])];

  const srcWalls = (floor.walls || []).filter((w) => sel.wallIds?.includes(w.id));
  const srcDraft = (floor.draftEntities || []).filter((d) => sel.draftIds?.includes(d.id));
  const srcCols = (floor.columns || []).filter((c) => sel.colIds?.includes(c.id));
  const srcSyms = (floor.symbolBlocks || []).filter((s) => sel.symbolIds?.includes(s.id));

  for (let r = 0; r < rCount; r++) {
    for (let c = 0; c < cCount; c++) {
      if (r === 0 && c === 0) continue;
      const dx = c * spacingXFt;
      const dy = r * spacingYFt;
      srcWalls.forEach((w, i) => newWalls.push({ ...w, id: `w_ar_${stamp}_${r}_${c}_${i}`, x1: w.x1 + dx, y1: w.y1 + dy, x2: w.x2 + dx, y2: w.y2 + dy, arcMid: w.arcMid ? { x: w.arcMid.x + dx, y: w.arcMid.y + dy } : undefined }));
      srcDraft.forEach((d, i) => newDraft.push({ ...d, id: `dr_ar_${stamp}_${r}_${c}_${i}`, points: d.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }));
      srcCols.forEach((col, i) => newCols.push({ ...col, id: `c_ar_${stamp}_${r}_${c}_${i}`, code: `${col.code}_${r}${c}`, x: col.x + dx, y: col.y + dy }));
      srcSyms.forEach((sym, i) => newSyms.push({ ...sym, id: `sym_ar_${stamp}_${r}_${c}_${i}`, x: sym.x + dx, y: sym.y + dy }));
    }
  }
  return {
    ...floor,
    walls: [...(floor.walls || []), ...newWalls],
    draftEntities: [...(floor.draftEntities || []), ...newDraft],
    columns: [...(floor.columns || []), ...newCols],
    symbolBlocks: newSyms,
  };
}

export function arrayPolarEntities(
  floor: FloorPlan,
  sel: { wallIds?: string[]; draftIds?: string[]; colIds?: string[]; symbolIds?: string[] },
  center: Point2D,
  count: number,
  totalAngleDeg = 360
): FloorPlan {
  const n = Math.max(2, Math.min(36, Math.round(count)));
  const stepDeg = totalAngleDeg >= 360 ? 360 / n : totalAngleDeg / (n - 1);
  const stamp = Date.now();
  const srcWalls = (floor.walls || []).filter((w) => sel.wallIds?.includes(w.id));
  const srcDraft = (floor.draftEntities || []).filter((d) => sel.draftIds?.includes(d.id));
  const srcCols = (floor.columns || []).filter((c) => sel.colIds?.includes(c.id));
  const srcSyms = (floor.symbolBlocks || []).filter((s) => sel.symbolIds?.includes(s.id));

  const newWalls: StructuralWallEntity[] = [];
  const newDraft: CadDraftEntity[] = [];
  const newCols: StructuralColumnEntity[] = [];
  const newSyms = [...(floor.symbolBlocks || [])];

  for (let k = 1; k < n; k++) {
    const ang = k * stepDeg;
    srcWalls.forEach((w, i) => {
      const p1 = rotatePointAround({ x: w.x1, y: w.y1 }, center, ang);
      const p2 = rotatePointAround({ x: w.x2, y: w.y2 }, center, ang);
      newWalls.push({ ...w, id: `w_par_${stamp}_${k}_${i}`, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, arcMid: w.arcMid ? rotatePointAround(w.arcMid, center, ang) : undefined });
    });
    srcDraft.forEach((d, i) => newDraft.push({ ...d, id: `dr_par_${stamp}_${k}_${i}`, points: d.points.map((p) => rotatePointAround(p, center, ang)), rotationDeg: ((d.rotationDeg || 0) + ang) % 360 }));
    srcCols.forEach((c, i) => {
      const p = rotatePointAround({ x: c.x, y: c.y }, center, ang);
      newCols.push({ ...c, id: `c_par_${stamp}_${k}_${i}`, code: `${c.code}P${k}`, x: p.x, y: p.y, rotationDeg: ((c.rotationDeg || 0) + ang) % 360 });
    });
    srcSyms.forEach((s, i) => {
      const p = rotatePointAround({ x: s.x, y: s.y }, center, ang);
      newSyms.push({ ...s, id: `sym_par_${stamp}_${k}_${i}`, x: p.x, y: p.y, rotationDeg: ((s.rotationDeg || 0) + ang) % 360 });
    });
  }
  return {
    ...floor,
    walls: [...(floor.walls || []), ...newWalls],
    draftEntities: [...(floor.draftEntities || []), ...newDraft],
    columns: [...(floor.columns || []), ...newCols],
    symbolBlocks: newSyms,
  };
}

/** Splits the closest wall or draft line at click point (`BR`) */
export function breakNearestEntityAtPoint(floor: FloorPlan, pt: Point2D, maxDistFt = 1.5): { floor: FloorPlan; broken: boolean } {
  const segs = collectFloorBoundarySegments(floor, true, true);
  let best: Segment2D | null = null;
  let bestPr: { proj: Point2D; t: number; dist: number } | null = null;
  for (const s of segs) {
    if (s.sourceKind !== 'wall' && s.sourceKind !== 'draft') continue;
    const pr = projectPointOnSegment(pt, s.p1, s.p2);
    if (pr.dist <= maxDistFt && pr.t > 0.08 && pr.t < 0.92 && (!bestPr || pr.dist < bestPr.dist)) {
      best = s;
      bestPr = pr;
    }
  }
  if (!best || !bestPr) return { floor, broken: false };
  const mid = { x: Number(bestPr.proj.x.toFixed(2)), y: Number(bestPr.proj.y.toFixed(2)) };
  if (best.sourceKind === 'wall') {
    const src = (floor.walls || []).find((w) => w.id === best!.sourceId);
    if (!src) return { floor, broken: false };
    const others = (floor.walls || []).filter((w) => w.id !== src.id);
    const stamp = Date.now();
    return {
      broken: true,
      floor: {
        ...floor,
        walls: [
          ...others,
          { ...src, id: `${src.id}_b1_${stamp}`, x2: mid.x, y2: mid.y, arcMid: undefined },
          { ...src, id: `${src.id}_b2_${stamp}`, x1: mid.x, y1: mid.y, arcMid: undefined },
        ],
      },
    };
  }
  const srcD = (floor.draftEntities || []).find((d) => d.id === best!.sourceId);
  if (!srcD || srcD.kind !== 'line') return { floor, broken: false };
  const othersD = (floor.draftEntities || []).filter((d) => d.id !== srcD.id);
  const stamp = Date.now();
  return {
    broken: true,
    floor: {
      ...floor,
      draftEntities: [
        ...othersD,
        { ...srcD, id: `${srcD.id}_b1_${stamp}`, points: [srcD.points[0], mid] },
        { ...srcD, id: `${srcD.id}_b2_${stamp}`, points: [mid, srcD.points[1]] },
      ],
    },
  };
}

/** Welds collinear touching draft line segments into unified longer segments (`J`) */
export function joinCollinearDraftLines(floor: FloorPlan): { floor: FloorPlan; joinedCount: number } {
  const list = [...(floor.draftEntities || [])];
  let joinedCount = 0;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.kind !== 'line' || a.points.length < 2) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.kind !== 'line' || b.points.length < 2 || b.layerId !== a.layerId) continue;
        // Check collinearity
        const ax = a.points[1].x - a.points[0].x, ay = a.points[1].y - a.points[0].y;
        const bx = b.points[1].x - b.points[0].x, by = b.points[1].y - b.points[0].y;
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la < EPS || lb < EPS) continue;
        const cross = Math.abs((ax * by - ay * bx) / (la * lb));
        if (cross > 0.04) continue;
        const d00 = distPt(a.points[0], b.points[0]);
        const d01 = distPt(a.points[0], b.points[1]);
        const d10 = distPt(a.points[1], b.points[0]);
        const d11 = distPt(a.points[1], b.points[1]);
        const minGap = Math.min(d00, d01, d10, d11);
        if (minGap > 0.35) continue;
        let pStart = a.points[0], pEnd = a.points[1];
        if (minGap === d10) pEnd = b.points[1];
        else if (minGap === d11) pEnd = b.points[0];
        else if (minGap === d00) { pStart = b.points[1]; pEnd = a.points[1]; }
        else { pStart = b.points[0]; pEnd = a.points[1]; }
        list[i] = { ...a, points: [pStart, pEnd] };
        list.splice(j, 1);
        joinedCount += 1;
        changed = true;
        break;
      }
      if (changed) break;
    }
  }
  return { floor: { ...floor, draftEntities: list }, joinedCount };
}

/** Auto-heals L, T, and X junctions between structural double-line walls (`XW` auto-heal) */
export function healDoubleLineWallJunctions(walls: StructuralWallEntity[]): {
  walls: StructuralWallEntity[];
  junctionsHealed: number;
  junctionPoints: Point2D[];
} {
  const next = walls.map((w) => ({ ...w }));
  const junctionPoints: Point2D[] = [];
  let junctionsHealed = 0;

  for (let i = 0; i < next.length; i++) {
    const a = next[i];
    if (a.arcMid) continue;
    for (let j = i + 1; j < next.length; j++) {
      const b = next[j];
      if (b.arcMid) continue;
      // 1) L-junction snap if endpoints nearly touch (within 0.9 ft)
      const pairs: Array<[0 | 1, 0 | 1, number]> = [
        [0, 0, distPt({ x: a.x1, y: a.y1 }, { x: b.x1, y: b.y1 })],
        [0, 1, distPt({ x: a.x1, y: a.y1 }, { x: b.x2, y: b.y2 })],
        [1, 0, distPt({ x: a.x2, y: a.y2 }, { x: b.x1, y: b.y1 })],
        [1, 1, distPt({ x: a.x2, y: a.y2 }, { x: b.x2, y: b.y2 })],
      ];
      const closest = pairs.sort((p, q) => p[2] - q[2])[0];
      if (closest[2] <= 0.9 && closest[2] > 0.01) {
        // Compute infinite line intersection for exact crisp miter corner
        const a1 = { x: a.x1, y: a.y1 }, a2 = { x: a.x2, y: a.y2 };
        const b1 = { x: b.x1, y: b.y1 }, b2 = { x: b.x2, y: b.y2 };
        const rX = a2.x - a1.x, rY = a2.y - a1.y;
        const sX = b2.x - b1.x, sY = b2.y - b1.y;
        const denom = rX * sY - rY * sX;
        if (Math.abs(denom) > 0.2) {
          const tA = ((b1.x - a1.x) * sY - (b1.y - a1.y) * sX) / denom;
          const corner = { x: Number((a1.x + tA * rX).toFixed(3)), y: Number((a1.y + tA * rY).toFixed(3)) };
          if (closest[0] === 0) { a.x1 = corner.x; a.y1 = corner.y; a.miterStart = true; }
          else { a.x2 = corner.x; a.y2 = corner.y; a.miterEnd = true; }
          if (closest[1] === 0) { b.x1 = corner.x; b.y1 = corner.y; b.miterStart = true; }
          else { b.x2 = corner.x; b.y2 = corner.y; b.miterEnd = true; }
          junctionPoints.push(corner);
          junctionsHealed += 1;
          continue;
        }
      }

      // 2) T / X intersection marker
      const hit = intersectSegments({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
      if (hit) {
        junctionPoints.push(hit.pt);
        if (hit.tA < 0.08) a.miterStart = true;
        if (hit.tA > 0.92) a.miterEnd = true;
        if (hit.tB < 0.08) b.miterStart = true;
        if (hit.tB > 0.92) b.miterEnd = true;
        junctionsHealed += 1;
      }
    }
  }
  return { walls: next, junctionsHealed, junctionPoints };
}

export function buildEntityListSummary(floor: FloorPlan, pt: Point2D): string[] | null {
  const segs = collectFloorBoundarySegments(floor, true, true);
  let best: Segment2D | null = null;
  let bestD = 1.8;
  for (const s of segs) {
    const pr = projectPointOnSegment(pt, s.p1, s.p2);
    if (pr.dist < bestD) { bestD = pr.dist; best = s; }
  }
  if (!best) return null;
  const len = distPt(best.p1, best.p2);
  const ang = ((Math.atan2(best.p2.y - best.p1.y, best.p2.x - best.p1.x) * 180) / Math.PI + 360) % 360;
  if (best.sourceKind === 'wall') {
    const w = (floor.walls || []).find((x) => x.id === best!.sourceId);
    if (w) {
      const h = w.heightFt || 10;
      const volCft = len * (w.thicknessIn / 12) * h;
      return [
        `WALL · ${w.wallKind.replace(/_/g, ' ')}`,
        `Layer: ${w.layer || 'A-WALL'} · Thick: ${w.thicknessIn}"`,
        `Length: ${len.toFixed(2)} ft · Angle: ${ang.toFixed(1)}°`,
        `Masonry Vol: ${volCft.toFixed(1)} cu.ft`,
      ];
    }
  }
  if (best.sourceKind === 'draft') {
    const d = (floor.draftEntities || []).find((x) => x.id === best!.sourceId);
    if (d) {
      return [
        `${d.kind.toUpperCase()} · Layer: ${d.layerId}`,
        `Length: ${len.toFixed(2)} ft · Angle: ${ang.toFixed(1)}°`,
        `Start: (${best.p1.x.toFixed(1)}, ${best.p1.y.toFixed(1)}) → End: (${best.p2.x.toFixed(1)}, ${best.p2.y.toFixed(1)})`,
      ];
    }
  }
  if (best.sourceKind === 'room_edge') {
    const rm = floor.rooms.find((r) => r.id === best!.sourceId);
    if (rm) {
      const area = rm.areaSqFt || rm.width * rm.height;
      return [
        `ROOM · ${rm.name} (${rm.roomType.replace(/_/g, ' ')})`,
        `Size: ${rm.width.toFixed(1)}' × ${rm.height.toFixed(1)}' · Area: ${area.toFixed(0)} sq ft`,
        `Edge Length: ${len.toFixed(2)} ft`,
      ];
    }
  }
  return [`AXIS GRID · ${best.sourceId}`];
}

/* ============================================================================
 * Next-Level CAD Kernel: Polar Tracking (F10), Offset Preview, Explode (X),
 * Match Properties (MA), Custom Reusable Blocks (B/I), Quick Select (QSEL)
 * ========================================================================== */

export interface PolarSnapResult {
  snapped: Point2D;
  angleDeg: number;
  rayEnd: Point2D;
  distFt: number;
}

export function computePolarSnap(
  origin: Point2D,
  cursor: Point2D,
  stepDeg = 15,
  toleranceDeg = 4.2,
  rayLengthFt = 42
): PolarSnapResult | null {
  const dx = cursor.x - origin.x;
  const dy = cursor.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.35) return null;
  const rawDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const nearest = Math.round(rawDeg / stepDeg) * stepDeg;
  const diff = Math.abs(rawDeg - nearest);
  if (diff > toleranceDeg) return null;
  const normDeg = nearest % 360;
  const rad = (normDeg * Math.PI) / 180;
  return {
    snapped: {
      x: Number((origin.x + Math.cos(rad) * dist).toFixed(2)),
      y: Number((origin.y + Math.sin(rad) * dist).toFixed(2)),
    },
    angleDeg: normDeg,
    rayEnd: {
      x: Number((origin.x + Math.cos(rad) * Math.max(dist + 8, rayLengthFt)).toFixed(2)),
      y: Number((origin.y + Math.sin(rad) * Math.max(dist + 8, rayLengthFt)).toFixed(2)),
    },
    distFt: Number(dist.toFixed(2)),
  };
}

export interface OffsetGhostPreview {
  kind: 'line' | 'circle' | 'rect';
  p1?: Point2D;
  p2?: Point2D;
  center?: Point2D;
  radiusFt?: number;
  sourceLabel: string;
}

export function computeOffsetPreview(
  cursor: Point2D,
  floor: FloorPlan,
  distFt: number,
  maxPickDistFt = 2.6
): OffsetGhostPreview | null {
  let bestWall: StructuralWallEntity | null = null;
  let bestWallDist = maxPickDistFt;
  for (const w of floor.walls || []) {
    const pr = projectPointOnSegment(cursor, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    if (pr.dist < bestWallDist) {
      bestWallDist = pr.dist;
      bestWall = w;
    }
  }
  if (bestWall) {
    const off = offsetWallEntity(bestWall, distFt, cursor);
    return {
      kind: 'line',
      p1: { x: off.x1, y: off.y1 },
      p2: { x: off.x2, y: off.y2 },
      sourceLabel: `Wall +${distFt}'`,
    };
  }
  let bestDraft: CadDraftEntity | null = null;
  let bestDraftDist = maxPickDistFt;
  for (const d of floor.draftEntities || []) {
    if (d.kind === 'line' && d.points.length >= 2) {
      const pr = projectPointOnSegment(cursor, d.points[0], d.points[1]);
      if (pr.dist < bestDraftDist) {
        bestDraftDist = pr.dist;
        bestDraft = d;
      }
    } else if (d.kind === 'circle' && d.points[0] && d.radiusFt) {
      const edgeDist = Math.abs(distPt(cursor, d.points[0]) - d.radiusFt);
      if (edgeDist < bestDraftDist) {
        bestDraftDist = edgeDist;
        bestDraft = d;
      }
    } else if (d.kind === 'rect' && d.points.length >= 2) {
      const [a, b] = d.points;
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
      const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      const edges: Array<[Point2D, Point2D]> = [
        [{ x: x1, y: y1 }, { x: x2, y: y1 }],
        [{ x: x2, y: y1 }, { x: x2, y: y2 }],
        [{ x: x2, y: y2 }, { x: x1, y: y2 }],
        [{ x: x1, y: y2 }, { x: x1, y: y1 }],
      ];
      for (const [e1, e2] of edges) {
        const pr = projectPointOnSegment(cursor, e1, e2);
        if (pr.dist < bestDraftDist) {
          bestDraftDist = pr.dist;
          bestDraft = d;
        }
      }
    }
  }
  if (!bestDraft) return null;
  const offD = offsetDraftEntity(bestDraft, distFt, cursor);
  if (!offD) return null;
  if (offD.kind === 'line' && offD.points.length >= 2) {
    return { kind: 'line', p1: offD.points[0], p2: offD.points[1], sourceLabel: `Line +${distFt}'` };
  }
  if (offD.kind === 'circle' && offD.points[0] && offD.radiusFt) {
    return { kind: 'circle', center: offD.points[0], radiusFt: offD.radiusFt, sourceLabel: `R=${offD.radiusFt}'` };
  }
  if (offD.kind === 'rect' && offD.points.length >= 2) {
    return { kind: 'rect', p1: offD.points[0], p2: offD.points[1], sourceLabel: `Rect ±${distFt}'` };
  }
  return null;
}

export function explodeEntityToDraftLines(
  floor: FloorPlan,
  target: { kind: 'room'; id: string } | { kind: 'draft'; id: string }
): { floor: FloorPlan; linesCreated: number } {
  const stamp = Date.now();
  const nextDraft = [...(floor.draftEntities || [])];
  let created = 0;

  if (target.kind === 'room') {
    const rm = floor.rooms.find((r) => r.id === target.id);
    if (!rm) return { floor, linesCreated: 0 };
    const pts = rm.polygon && rm.polygon.length >= 3
      ? rm.polygon
      : [
          { x: rm.x, y: rm.y },
          { x: rm.x + rm.width, y: rm.y },
          { x: rm.x + rm.width, y: rm.y + rm.height },
          { x: rm.x, y: rm.y + rm.height },
        ];
    for (let i = 0; i < pts.length; i++) {
      nextDraft.push({
        id: `dr_exp_${stamp}_${i}`,
        kind: 'line',
        layerId: 'A-WALL-INT',
        points: [{ ...pts[i] }, { ...pts[(i + 1) % pts.length] }],
        lineType: 'continuous',
      });
      created += 1;
    }
    return { floor: { ...floor, draftEntities: nextDraft }, linesCreated: created };
  }

  const ent = nextDraft.find((d) => d.id === target.id);
  if (!ent) return { floor, linesCreated: 0 };
  const idx = nextDraft.findIndex((d) => d.id === target.id);
  let pts: Point2D[] = [];
  let close = false;
  if (ent.kind === 'rect' && ent.points.length >= 2) {
    const [a, b] = ent.points;
    pts = [
      { x: a.x, y: a.y },
      { x: b.x, y: a.y },
      { x: b.x, y: b.y },
      { x: a.x, y: b.y },
    ];
    close = true;
  } else if ((ent.kind === 'polyline' || ent.kind === 'polygon') && ent.points.length >= 2) {
    pts = ent.points;
    close = Boolean(ent.closed || ent.kind === 'polygon');
  } else {
    return { floor, linesCreated: 0 };
  }
  const exploded: CadDraftEntity[] = [];
  const count = close ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    exploded.push({
      id: `dr_exp_${stamp}_${i}`,
      kind: 'line',
      layerId: ent.layerId,
      color: ent.color,
      lineType: ent.lineType,
      lineweightMm: ent.lineweightMm,
      points: [{ ...pts[i] }, { ...pts[(i + 1) % pts.length] }],
    });
  }
  nextDraft.splice(idx, 1, ...exploded);
  return { floor: { ...floor, draftEntities: nextDraft }, linesCreated: exploded.length };
}

export interface MatchPropsPayload {
  layerId: string;
  color?: string;
  lineType?: CadDraftEntity['lineType'];
  lineweightMm?: number;
  thicknessIn?: number;
}

export function createCustomBlockFromFloor(
  floor: FloorPlan,
  name: string,
  sel: { draftIds?: string[]; symbolIds?: string[]; wallIds?: string[] }
): CadCustomBlockDef | null {
  const drafts = (floor.draftEntities || []).filter((d) => sel.draftIds?.includes(d.id));
  const syms = (floor.symbolBlocks || []).filter((s) => sel.symbolIds?.includes(s.id));
  const walls = (floor.walls || []).filter((w) => sel.wallIds?.includes(w.id));
  if (drafts.length === 0 && syms.length === 0 && walls.length === 0) return null;

  const xs: number[] = [];
  const ys: number[] = [];
  drafts.forEach((d) => d.points.forEach((p) => { xs.push(p.x); ys.push(p.y); }));
  syms.forEach((s) => { xs.push(s.x); ys.push(s.y); });
  walls.forEach((w) => { xs.push(w.x1, w.x2); ys.push(w.y1, w.y2); });
  const origin: Point2D = {
    x: Number((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)).toFixed(2)),
    y: Number((ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length)).toFixed(2)),
  };

  return {
    id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim().toUpperCase() || `BLK-${(floor.customBlocks?.length || 0) + 1}`,
    origin,
    draftEntities: drafts.map((d) => ({
      ...d,
      points: d.points.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y })),
    })),
    symbolBlocks: syms.map((s) => ({
      ...s,
      x: s.x - origin.x,
      y: s.y - origin.y,
    })),
    walls: walls.map(({ id: _ignore, ...w }) => ({
      ...w,
      x1: w.x1 - origin.x,
      y1: w.y1 - origin.y,
      x2: w.x2 - origin.x,
      y2: w.y2 - origin.y,
      arcMid: w.arcMid ? { x: w.arcMid.x - origin.x, y: w.arcMid.y - origin.y } : undefined,
    })),
    createdAt: new Date().toISOString(),
  };
}

export function insertCustomBlockAtPoint(
  floor: FloorPlan,
  blockDef: CadCustomBlockDef,
  pt: Point2D
): FloorPlan {
  const stamp = Date.now();
  const groupId = `grp_${blockDef.id}_${stamp}`;
  const addedDrafts = (blockDef.draftEntities || []).map((d, i) => ({
    ...d,
    id: `dr_blk_${stamp}_${i}`,
    groupId,
    points: d.points.map((p) => ({
      x: Number((pt.x + p.x).toFixed(2)),
      y: Number((pt.y + p.y).toFixed(2)),
    })),
  }));
  const addedSyms = (blockDef.symbolBlocks || []).map((s, i) => ({
    ...s,
    id: `sym_blk_${stamp}_${i}`,
    groupId,
    x: Number((pt.x + s.x).toFixed(2)),
    y: Number((pt.y + s.y).toFixed(2)),
  }));
  const addedWalls = (blockDef.walls || []).map((w, i) => ({
    ...w,
    id: `w_blk_${stamp}_${i}`,
    x1: Number((pt.x + w.x1).toFixed(2)),
    y1: Number((pt.y + w.y1).toFixed(2)),
    x2: Number((pt.x + w.x2).toFixed(2)),
    y2: Number((pt.y + w.y2).toFixed(2)),
    arcMid: w.arcMid ? { x: Number((pt.x + w.arcMid.x).toFixed(2)), y: Number((pt.y + w.arcMid.y).toFixed(2)) } : undefined,
  }));
  return {
    ...floor,
    draftEntities: [...(floor.draftEntities || []), ...addedDrafts],
    symbolBlocks: [...(floor.symbolBlocks || []), ...addedSyms],
    walls: [...(floor.walls || []), ...addedWalls],
  };
}

export function quickSelectEntities(
  floor: FloorPlan,
  filter: { kind: 'all' | 'wall' | 'draft' | 'symbol' | 'hatch'; layerId?: string }
): { wallIds: string[]; draftIds: string[]; symbolIds: string[]; hatchIds: string[] } {
  const byLayer = (lid?: string) => !filter.layerId || lid === filter.layerId;
  return {
    wallIds:
      filter.kind === 'all' || filter.kind === 'wall'
        ? (floor.walls || []).filter((w) => byLayer(w.layer || 'A-WALL')).map((w) => w.id)
        : [],
    draftIds:
      filter.kind === 'all' || filter.kind === 'draft'
        ? (floor.draftEntities || []).filter((d) => byLayer(d.layerId)).map((d) => d.id)
        : [],
    symbolIds:
      filter.kind === 'all' || filter.kind === 'symbol'
        ? (floor.symbolBlocks || []).filter((s) => byLayer(s.layerId)).map((s) => s.id)
        : [],
    hatchIds:
      filter.kind === 'all' || filter.kind === 'hatch'
        ? (floor.hatches || []).filter((h) => byLayer(h.layerId)).map((h) => h.id)
        : [],
  };
}
