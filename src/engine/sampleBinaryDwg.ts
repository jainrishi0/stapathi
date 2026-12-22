/**
 * Pure browser-and-Node binary AutoCAD DWG (AC1006 / R10) builder.
 * Produces a genuine spec-compliant binary .dwg stream decoded natively by LibreDWG WASM,
 * featuring open double-line walls (230mm exterior, 115mm interior, zero closed room loops),
 * non-standard custom firm layer names, door swing arcs + schedule tags (MD/D1/D2/D3),
 * multi-line glazing windows (W1/W2/W3), exploded furniture geometry, and a separate SECTION A-A view.
 */

interface DwgLayerDef {
  name: string;
  color: number;
}

class BinaryDwgBuilder {
  private layers: DwgLayerDef[] = [];
  private layerMap = new Map<string, number>();
  private entityChunks: Uint8Array[] = [];

  private ensureLayer(name: string, color = 7): number {
    const existing = this.layerMap.get(name);
    if (existing !== undefined) return existing;
    const idx = this.layers.length;
    this.layers.push({ name, color });
    this.layerMap.set(name, idx);
    return idx;
  }

  defineLayer(name: string, color: number): void {
    this.ensureLayer(name, color);
  }

  addLine(layer: string, x1: number, y1: number, x2: number, y2: number): void {
    const layerIdx = this.ensureLayer(layer);
    const buf = new Uint8Array(56);
    const dv = new DataView(buf.buffer);
    dv.setUint8(0, 1); // DWG_TYPE_LINE_r11
    dv.setUint8(1, 0); // flag_r11
    dv.setUint16(2, 56, true); // size
    dv.setUint16(4, layerIdx, true); // layer index
    dv.setUint16(6, 0, true); // opts_r11
    dv.setFloat64(8, x1, true);
    dv.setFloat64(16, y1, true);
    dv.setFloat64(24, 0, true);
    dv.setFloat64(32, x2, true);
    dv.setFloat64(40, y2, true);
    dv.setFloat64(48, 0, true);
    this.entityChunks.push(buf);
  }

  addCircle(layer: string, cx: number, cy: number, r: number): void {
    const layerIdx = this.ensureLayer(layer);
    const buf = new Uint8Array(32);
    const dv = new DataView(buf.buffer);
    dv.setUint8(0, 3); // DWG_TYPE_CIRCLE_r11
    dv.setUint8(1, 0);
    dv.setUint16(2, 32, true);
    dv.setUint16(4, layerIdx, true);
    dv.setUint16(6, 0, true);
    dv.setFloat64(8, cx, true);
    dv.setFloat64(16, cy, true);
    dv.setFloat64(24, r, true);
    this.entityChunks.push(buf);
  }

  addArc(layer: string, cx: number, cy: number, r: number, startRad: number, endRad: number): void {
    const layerIdx = this.ensureLayer(layer);
    const buf = new Uint8Array(48);
    const dv = new DataView(buf.buffer);
    dv.setUint8(0, 8); // DWG_TYPE_ARC_r11
    dv.setUint8(1, 0);
    dv.setUint16(2, 48, true);
    dv.setUint16(4, layerIdx, true);
    dv.setUint16(6, 0, true);
    dv.setFloat64(8, cx, true);
    dv.setFloat64(16, cy, true);
    dv.setFloat64(24, r, true);
    dv.setFloat64(32, startRad, true);
    dv.setFloat64(40, endRad, true);
    this.entityChunks.push(buf);
  }

  addText(layer: string, x: number, y: number, height: number, text: string): void {
    const layerIdx = this.ensureLayer(layer);
    const ascii: number[] = [];
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      ascii.push(code >= 32 && code <= 126 ? code : 32);
    }
    const size = 34 + ascii.length;
    const buf = new Uint8Array(size);
    const dv = new DataView(buf.buffer);
    dv.setUint8(0, 7); // DWG_TYPE_TEXT_r11
    dv.setUint8(1, 0);
    dv.setUint16(2, size, true);
    dv.setUint16(4, layerIdx, true);
    dv.setUint16(6, 0, true);
    dv.setFloat64(8, x, true);
    dv.setFloat64(16, y, true);
    dv.setFloat64(24, height, true);
    dv.setUint16(32, ascii.length, true);
    for (let i = 0; i < ascii.length; i++) {
      buf[34 + i] = ascii[i];
    }
    this.entityChunks.push(buf);
  }

  addRectLines(layer: string, x1: number, y1: number, x2: number, y2: number): void {
    this.addLine(layer, x1, y1, x2, y1);
    this.addLine(layer, x2, y1, x2, y2);
    this.addLine(layer, x2, y2, x1, y2);
    this.addLine(layer, x1, y2, x1, y1);
  }

  addDoubleWallH(layer: string, x1: number, x2: number, yMid: number, thickness: number): void {
    const half = thickness / 2;
    this.addLine(layer, x1, yMid - half, x2, yMid - half);
    this.addLine(layer, x1, yMid + half, x2, yMid + half);
  }

  addDoubleWallV(layer: string, xMid: number, y1: number, y2: number, thickness: number): void {
    const half = thickness / 2;
    this.addLine(layer, xMid - half, y1, xMid - half, y2);
    this.addLine(layer, xMid + half, y1, xMid + half, y2);
  }

  addGlazingWindowH(layer: string, x1: number, x2: number, yMid: number, thickness: number): void {
    const half = thickness / 2;
    this.addLine(layer, x1, yMid - half, x2, yMid - half);
    this.addLine(layer, x1, yMid - half * 0.35, x2, yMid - half * 0.35);
    this.addLine(layer, x1, yMid + half * 0.35, x2, yMid + half * 0.35);
    this.addLine(layer, x1, yMid + half, x2, yMid + half);
  }

  addGlazingWindowV(layer: string, xMid: number, y1: number, y2: number, thickness: number): void {
    const half = thickness / 2;
    this.addLine(layer, xMid - half, y1, xMid - half, y2);
    this.addLine(layer, xMid - half * 0.35, y1, xMid - half * 0.35, y2);
    this.addLine(layer, xMid + half * 0.35, y1, xMid + half * 0.35, y2);
    this.addLine(layer, xMid + half, y1, xMid + half, y2);
  }

  build(): Uint8Array {
    if (this.layers.length === 0) {
      this.ensureLayer('0', 7);
    }

    let entLen = 0;
    for (const c of this.entityChunks) entLen += c.length;
    const entBuf = new Uint8Array(entLen);
    let offset = 0;
    for (const c of this.entityChunks) {
      entBuf.set(c, offset);
      offset += c.length;
    }

    const layerSize = 38;
    const layerBuf = new Uint8Array(this.layers.length * layerSize);
    const layerDv = new DataView(layerBuf.buffer);
    this.layers.forEach((l, idx) => {
      const base = idx * layerSize;
      layerDv.setUint8(base, 0);
      const cleanName = l.name.slice(0, 31);
      for (let i = 0; i < cleanName.length; i++) {
        layerBuf[base + 1 + i] = cleanName.charCodeAt(i);
      }
      layerDv.setInt16(base + 33, l.color, true);
      layerDv.setUint16(base + 35, 0, true);
      layerDv.setUint8(base + 37, 0);
    });

    const entitiesStart = 0x512;
    const entitiesEnd = entitiesStart + entBuf.length;
    const layerAddr = entitiesEnd;
    const totalLen = layerAddr + layerBuf.length;
    const out = new Uint8Array(totalLen);
    const dv = new DataView(out.buffer);

    // Binary AutoCAD R10 (AC1006) header
    const magic = 'AC1006';
    for (let i = 0; i < magic.length; i++) {
      out[i] = magic.charCodeAt(i);
    }
    dv.setUint8(11, 0); // maint_rel_version
    dv.setUint8(12, 3); // zero_one_or_three
    dv.setUint16(13, 3, true); // numentity_sections
    dv.setUint16(15, 5, true); // sections
    dv.setUint16(17, 158, true); // numheader_vars
    dv.setUint8(19, 0); // dwg_version
    dv.setUint32(20, entitiesStart, true);
    dv.setUint32(24, entitiesEnd, true);
    dv.setUint32(28, totalLen, true); // blocks_start
    dv.setUint32(32, 0, true); // blocks_size
    dv.setUint32(36, totalLen, true); // extras_start
    dv.setUint32(40, 0, true); // extras_size

    // 5 table headers at 0x2C (44): BLOCK(44), LAYER(54), STYLE(64), LTYPE(74), VIEW(84)
    dv.setUint16(54, layerSize, true);
    dv.setUint16(56, this.layers.length, true);
    dv.setUint16(58, 0, true);
    dv.setUint32(60, layerAddr, true);

    out.set(entBuf, entitiesStart);
    out.set(layerBuf, layerAddr);
    return out;
  }
}

/**
 * Generates a realistic architectural binary AutoCAD .dwg (millimeters) with:
 * - 230mm open double-line exterior masonry walls on custom layer `FIRM_BRICK_230`
 * - 115mm interior double-line partitions on custom layer `X_PART_115`
 * - 4 rooms (Master Bedroom, Living Hall, Kitchen, Toilet) with ZERO closed room polylines
 * - Door swing arcs + leaf lines (`MD`, `D1`, `D2`, `D3`) on `SITE_SWING_ARCS`
 * - 4-line glazing windows (`W1`, `W2`, `W3`) on `GLAZ_CUSTOM`
 * - Exploded furniture (Bed, Sofa, 4-burner Cooktop, WC) on `MY_FURN_FIX` and default layer `0`
 * - A separate `SECTION A-A` view on `SHEET_SEC_ELEV` to test Multi-Sheet Region Filtering
 */
export function buildSampleArchitecturalBinaryDwg(): Uint8Array {
  const b = new BinaryDwgBuilder();

  // Custom non-standard firm layer names
  const L_EXT = 'FIRM_BRICK_230';
  const L_INT = 'X_PART_115';
  const L_COL = 'STR_RCC_COL';
  const L_ARC = 'SITE_SWING_ARCS';
  const L_GLAZ = 'GLAZ_CUSTOM';
  const L_FURN = 'MY_FURN_FIX';
  const L_TAG = 'RM_ANNO_TAGS';
  const L_ZERO = '0';
  const L_SEC = 'FIRM_SEC_VIEW';

  b.defineLayer(L_EXT, 1);
  b.defineLayer(L_INT, 7);
  b.defineLayer(L_COL, 5);
  b.defineLayer(L_ARC, 2);
  b.defineLayer(L_GLAZ, 4);
  b.defineLayer(L_FURN, 6);
  b.defineLayer(L_TAG, 3);
  b.defineLayer(L_ZERO, 7);
  b.defineLayer(L_SEC, 8);

  const addRccCol = (cx: number, cy: number, w: number, h: number, label: string) => {
    const x1 = cx - w / 2;
    const y1 = cy - h / 2;
    const x2 = cx + w / 2;
    const y2 = cy + h / 2;
    b.addRectLines(L_COL, x1, y1, x2, y2);
    // Classic architectural X-hatch inside RCC pillar
    b.addLine(L_COL, x1, y1, x2, y2);
    b.addLine(L_COL, x1, y2, x2, y1);
    b.addText(L_TAG, cx + w * 0.6, cy + h * 0.2, 160, label);
  };

  // Plan envelope: 10,400mm x 8,400mm (~34.1 ft x 27.6 ft), exterior walls 230mm, partitions 115mm
  const T_EXT = 230;
  const T_INT = 115;

  // --- 6 RCC STRUCTURAL COLUMNS (300mm x 450mm) ON CUSTOM STRUCTURAL LAYER ---
  addRccCol(150, 8250, 300, 450, 'C1');
  addRccCol(5000, 8250, 300, 450, 'C2');
  addRccCol(10250, 8250, 300, 450, 'C3');
  addRccCol(150, 150, 300, 450, 'C4');
  addRccCol(5000, 4200, 300, 450, 'C5');
  addRccCol(10250, 150, 300, 450, 'C6');

  // --- EXTERIOR OPEN DOUBLE-LINE WALLS (with gaps for MD, W1, W2, W3) ---
  b.addDoubleWallH(L_EXT, 0, 1800, 8400, T_EXT);
  b.addDoubleWallH(L_EXT, 2850, 10400, 8400, T_EXT);

  b.addDoubleWallH(L_EXT, 0, 2000, 0, T_EXT);
  b.addDoubleWallH(L_EXT, 3800, 10400, 0, T_EXT);

  b.addDoubleWallV(L_EXT, 0, 0, 5500, T_EXT);
  b.addDoubleWallV(L_EXT, 0, 7100, 8400, T_EXT);

  b.addDoubleWallV(L_EXT, 10400, 0, 5400, T_EXT);
  b.addDoubleWallV(L_EXT, 10400, 6900, 8400, T_EXT);

  // --- INTERIOR OPEN DOUBLE-LINE PARTITIONS (with doorway gaps for D1, D2, D3) ---
  b.addDoubleWallH(L_INT, 115, 3500, 4200, T_INT);
  b.addDoubleWallH(L_INT, 4450, 10285, 4200, T_INT);

  b.addDoubleWallV(L_INT, 5000, 4258, 4700, T_INT);
  b.addDoubleWallV(L_INT, 5000, 5600, 8285, T_INT);

  b.addDoubleWallV(L_INT, 6400, 115, 2600, T_INT);
  b.addDoubleWallV(L_INT, 6400, 3400, 4142, T_INT);

  // --- DOORS: 90-degree SWING ARCS + PERPENDICULAR LEAF LINES + SCHEDULE TAGS ---
  // MD (Main Entrance Door, R = 1050mm, hinges at (1800, 8285), swings inward S)
  b.addLine(L_ARC, 1800, 8285, 1800, 7235);
  b.addArc(L_ARC, 1800, 8285, 1050, (3 * Math.PI) / 2, 2 * Math.PI);
  b.addText(L_TAG, 2150, 8000, 220, 'MD');

  // D1 (Kitchen Door, R = 900mm, hinges at (5058, 4700), swings E into Kitchen)
  b.addLine(L_ARC, 5058, 4700, 5958, 4700);
  b.addArc(L_ARC, 5058, 4700, 900, 0, Math.PI / 2);
  b.addText(L_TAG, 5200, 5150, 200, 'D1 (900x2100)');

  // D2 (Master Bedroom Door, R = 950mm, hinges at (3500, 4142), swings S into Master Bed)
  b.addLine(L_ARC, 3500, 4142, 3500, 3192);
  b.addArc(L_ARC, 3500, 4142, 950, (3 * Math.PI) / 2, 2 * Math.PI);
  b.addText(L_TAG, 3800, 3850, 200, 'D2');

  // D3 (Toilet Door, R = 800mm, hinges at (6458, 2600), swings E into Toilet)
  b.addLine(L_ARC, 6458, 2600, 7258, 2600);
  b.addArc(L_ARC, 6458, 2600, 800, 0, Math.PI / 2);
  b.addText(L_TAG, 6650, 3000, 200, 'D3');

  // --- WINDOWS: 4-LINE PARALLEL GLAZING BUNDLES + SCHEDULE TAGS ---
  b.addGlazingWindowV(L_GLAZ, 0, 5500, 7100, T_EXT);
  b.addText(L_TAG, 300, 6250, 200, 'W1');

  b.addGlazingWindowV(L_GLAZ, 10400, 5400, 6900, T_EXT);
  b.addText(L_TAG, 9500, 6100, 200, 'W2 (1500x1200)');

  b.addGlazingWindowH(L_GLAZ, 2000, 3800, 0, T_EXT);
  b.addText(L_TAG, 2800, 320, 200, 'W3');

  // --- EXPLODED FURNITURE & FIXTURES (custom layer + default Layer 0) ---
  b.addRectLines(L_FURN, 700, 600, 2700, 2700);
  b.addLine(L_FURN, 700, 950, 2700, 950);
  b.addRectLines(L_FURN, 850, 680, 1600, 900);
  b.addRectLines(L_FURN, 1800, 680, 2550, 900);

  b.addRectLines(L_FURN, 700, 4900, 2900, 5800);
  b.addLine(L_FURN, 700, 5120, 2900, 5120);
  b.addLine(L_FURN, 1430, 5120, 1430, 5800);
  b.addLine(L_FURN, 2160, 5120, 2160, 5800);

  b.addRectLines(L_ZERO, 8800, 6800, 9650, 7450);
  b.addCircle(L_ZERO, 9020, 6980, 105);
  b.addCircle(L_ZERO, 9430, 6980, 105);
  b.addCircle(L_ZERO, 9020, 7280, 105);
  b.addCircle(L_ZERO, 9430, 7280, 105);

  b.addRectLines(L_ZERO, 9400, 1200, 9860, 1450);
  b.addCircle(L_ZERO, 9630, 1680, 210);
  b.addLine(L_ZERO, 9420, 1450, 9420, 1680);
  b.addLine(L_ZERO, 9840, 1450, 9840, 1680);

  // --- ROOM TEXT LABELS ---
  b.addText(L_TAG, 1500, 6500, 260, 'LIVING HALL');
  b.addText(L_TAG, 6800, 6300, 260, 'KITCHEN');
  b.addText(L_TAG, 2900, 2100, 260, 'MASTER BEDROOM');
  b.addText(L_TAG, 7600, 1800, 240, 'TOILET');

  // --- SEPARATE MULTI-SHEET VIEW: SECTION A-A + DOOR & WINDOW SCHEDULE TABLE ---
  b.addRectLines(L_SEC, 15000, 1000, 22000, 4800);
  b.addLine(L_SEC, 15000, 1300, 22000, 1300);
  b.addLine(L_SEC, 15000, 4400, 22000, 4400);
  b.addLine(L_SEC, 17500, 1300, 17500, 4400);
  b.addLine(L_SEC, 19800, 1300, 19800, 4400);
  b.addText(L_SEC, 17200, 400, 320, 'SECTION A-A');

  // On-sheet Door & Window Schedule Table (auto-parsed across sheet regions!)
  b.addText(L_SEC, 15200, 8200, 240, 'DOOR & WINDOW SCHEDULE');
  b.addText(L_SEC, 15200, 7700, 200, 'MD = 1050x2100 TEAK MAIN');
  b.addText(L_SEC, 15200, 7300, 200, 'D1 = 900x2100 FLUSH');
  b.addText(L_SEC, 15200, 6900, 200, 'D2 = 950x2100 FLUSH');
  b.addText(L_SEC, 15200, 6500, 200, 'D3 = 800x2100 WPVC');
  b.addText(L_SEC, 15200, 6100, 200, 'W1 = 1600x1350 SILL 900');
  b.addText(L_SEC, 15200, 5700, 200, 'W3 = 1800x1350 SILL 900');

  return b.build();
}
