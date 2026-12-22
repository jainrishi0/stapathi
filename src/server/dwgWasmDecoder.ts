import path from 'path';
import { Dwg_File_Type, LibreDwg, type DwgDatabase } from '@mlightcad/libredwg-web';

export interface NormalizedCadDocument {
  header: Record<string, unknown>;
  tables: {
    layer: {
      layers: Record<
        string,
        {
          name: string;
          colorIndex?: number;
          color?: number;
          frozen?: boolean;
          visible?: boolean;
        }
      >;
    };
  };
  blocks: Record<
    string,
    {
      name: string;
      position?: { x: number; y: number; z?: number };
      entities: Array<Record<string, unknown>>;
    }
  >;
  entities: Array<Record<string, unknown>>;
}

export interface DwgDecodeResult {
  success: boolean;
  cadDoc?: NormalizedCadDocument;
  dxfText?: string;
  entityCount: number;
  layerCount: number;
  blockCount: number;
  thumbnailDataUrl?: string;
  thumbnailBase64?: string;
  thumbnailMimeType?: string;
  versionLabel?: string;
  error?: string;
}

let libreDwgPromise: Promise<LibreDwg> | null = null;

async function getLibreDwg(): Promise<LibreDwg> {
  if (!libreDwgPromise) {
    const wasmDir = path.resolve(process.cwd(), 'node_modules/@mlightcad/libredwg-web/wasm') + path.sep;
    libreDwgPromise = LibreDwg.create(wasmDir).catch((err) => {
      libreDwgPromise = null;
      throw err;
    });
  }
  return libreDwgPromise;
}

function safeNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function safePt(p: unknown): { x: number; y: number } | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const obj = p as Record<string, unknown>;
  const x = safeNum(obj.x, NaN);
  const y = safeNum(obj.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { x, y };
}

function normalizeDwgEntity(raw: Record<string, unknown>): Array<Record<string, unknown>> {
  const type = String(raw.type || '').toUpperCase();
  const layer = String(raw.layer || '0');
  const colorIndex = typeof raw.colorIndex === 'number' ? raw.colorIndex : undefined;

  if (type === 'IMAGE' || type === 'WIPEOUT' || type === 'VIEWPORT') {
    return [];
  }

  if (type === 'HATCH') {
    const boundaryLoops: Array<Array<{ x: number; y: number }>> = [];
    const rawPaths =
      (Array.isArray(raw.boundaryPaths) ? raw.boundaryPaths : null) ||
      (Array.isArray(raw.paths) ? raw.paths : null) ||
      (Array.isArray(raw.loops) ? raw.loops : null) ||
      [];

    for (const bp of rawPaths as Array<Record<string, unknown>>) {
      if (!bp || typeof bp !== 'object') continue;
      const pts: Array<{ x: number; y: number }> = [];

      // Case 1: Polyline boundary path (vertices / polylineVertices)
      const polyVerts =
        (Array.isArray(bp.vertices) ? bp.vertices : null) ||
        (Array.isArray(bp.polylineVertices) ? bp.polylineVertices : null) ||
        (Array.isArray(bp.points) ? bp.points : null);
      if (polyVerts) {
        for (const v of polyVerts as Array<Record<string, unknown>>) {
          const p = safePt(v) || safePt(v?.point);
          if (p) pts.push(p);
        }
      }

      // Case 2: Edge-based boundary path (line / arc edges)
      const edges = Array.isArray(bp.edges) ? (bp.edges as Array<Record<string, unknown>>) : null;
      if (edges && pts.length < 3) {
        for (const edge of edges) {
          if (!edge || typeof edge !== 'object') continue;
          const p1 = safePt(edge.start) || safePt(edge.startPoint) || safePt(edge.from);
          const p2 = safePt(edge.end) || safePt(edge.endPoint) || safePt(edge.to);
          if (p1) pts.push(p1);
          if (p2) pts.push(p2);
          const ctr = safePt(edge.center);
          const rad = safeNum(edge.radius, 0);
          if (ctr && rad > 0 && !p1 && !p2) {
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8;
              pts.push({ x: ctr.x + rad * Math.cos(a), y: ctr.y + rad * Math.sin(a) });
            }
          }
        }
      }

      if (pts.length >= 3) {
        boundaryLoops.push(pts);
      }
    }

    if (boundaryLoops.length === 0) return [];
    const patternName = String(raw.patternName || raw.name || (raw.solidFill || raw.solid ? 'SOLID' : 'HATCH')).trim();
    const solid = Boolean(raw.solidFill || raw.solid || /^solid$/i.test(patternName));
    return [
      {
        type: 'HATCH',
        layer,
        colorIndex,
        patternName,
        solid,
        boundaryLoops,
      },
    ];
  }

  if (type === 'LEADER' || type === 'MLEADER' || type === 'MULTILEADER') {
    const verts: Array<{ x: number; y: number }> = [];
    const rawVerts = Array.isArray(raw.vertices)
      ? (raw.vertices as unknown[])
      : Array.isArray(raw.points)
        ? (raw.points as unknown[])
        : [];
    for (const v of rawVerts) {
      const p = safePt(v);
      if (p) verts.push(p);
    }

    // MLEADER nested leaderLines structure
    const ctx = (raw.contextData || raw.leaderContext || raw) as Record<string, unknown>;
    const rawLeaders = Array.isArray(ctx.leaders) ? (ctx.leaders as Array<Record<string, unknown>>) : [];
    for (const ld of rawLeaders) {
      const lines = Array.isArray(ld.leaderLines) ? (ld.leaderLines as Array<Record<string, unknown>>) : [];
      for (const ll of lines) {
        const lVerts = Array.isArray(ll.vertices) ? (ll.vertices as unknown[]) : [];
        for (const lv of lVerts) {
          const p = safePt(lv);
          if (p) verts.push(p);
        }
      }
      const landing = safePt(ld.lastLeaderLinePoint) || safePt(ld.doglegVector);
      if (landing && verts.length > 0) verts.push(landing);
    }

    if (verts.length < 2) return [];
    const text = String(
      raw.text ||
        (ctx.textString as string | undefined) ||
        (ctx.text as string | undefined) ||
        ''
    ).trim();
    return [
      {
        type: 'LEADER',
        layer,
        colorIndex,
        vertices: verts,
        text: text || undefined,
      },
    ];
  }

  if (type === 'LINE') {
    const p1 = safePt(raw.startPoint);
    const p2 = safePt(raw.endPoint);
    if (!p1 || !p2) return [];
    return [{ type: 'LINE', layer, colorIndex, vertices: [p1, p2] }];
  }

  if (type === 'LWPOLYLINE' || type === 'POLYLINE2D' || type === 'POLYLINE3D' || type === 'POLYLINE') {
    const rawVerts = Array.isArray(raw.vertices) ? (raw.vertices as Array<Record<string, unknown>>) : [];
    const vertices: Array<{ x: number; y: number; bulge?: number }> = [];
    for (const v of rawVerts) {
      const pt = safePt(v) || safePt(v.point);
      if (pt) {
        const bulge = typeof v.bulge === 'number' && Number.isFinite(v.bulge) ? v.bulge : 0;
        vertices.push(bulge !== 0 ? { ...pt, bulge } : pt);
      }
    }
    if (vertices.length < 2) return [];
    const flag = safeNum(raw.flag, 0);
    const closed = Boolean((flag & 1) === 1 || raw.closed === true || raw.shape === true);
    return [{ type: 'LWPOLYLINE', layer, colorIndex, shape: closed, vertices }];
  }

  if (type === 'CIRCLE') {
    const center = safePt(raw.center);
    const radius = safeNum(raw.radius, 0);
    if (!center || radius <= 0) return [];
    return [{ type: 'CIRCLE', layer, colorIndex, center, radius }];
  }

  if (type === 'ARC') {
    const center = safePt(raw.center);
    const radius = safeNum(raw.radius, 0);
    if (!center || radius <= 0) return [];
    return [
      {
        type: 'ARC',
        layer,
        colorIndex,
        center,
        radius,
        startAngle: safeNum(raw.startAngle, 0),
        endAngle: safeNum(raw.endAngle, Math.PI / 2),
      },
    ];
  }

  if (type === 'ELLIPSE') {
    const center = safePt(raw.center);
    const majorAxisEndPoint = safePt(raw.majorAxisEndPoint);
    if (!center || !majorAxisEndPoint) return [];
    return [
      {
        type: 'ELLIPSE',
        layer,
        colorIndex,
        center,
        majorAxisEndPoint,
        axisRatio: safeNum(raw.axisRatio, 1),
        startAngle: safeNum(raw.startAngle, 0),
        endAngle: safeNum(raw.endAngle, Math.PI * 2),
      },
    ];
  }

  if (type === 'SPLINE') {
    const rawCtrl = Array.isArray(raw.controlPoints)
      ? raw.controlPoints
      : Array.isArray(raw.fitPoints)
        ? raw.fitPoints
        : [];
    const controlPoints = (rawCtrl as unknown[])
      .map((p) => safePt(p))
      .filter((p): p is { x: number; y: number } => Boolean(p));
    if (controlPoints.length < 2) return [];
    return [{ type: 'SPLINE', layer, colorIndex, controlPoints }];
  }

  if (type === 'SOLID' || type === '3DFACE') {
    const corners = [raw.corner1, raw.corner2, raw.corner3, raw.corner4]
      .map((c) => safePt(c))
      .filter((c): c is { x: number; y: number } => Boolean(c));
    if (corners.length < 3) return [];
    return [{ type: 'SOLID', layer, colorIndex, points: corners }];
  }

  if (type === 'INSERT') {
    const name = String(raw.name || '');
    const position = safePt(raw.insertionPoint) || safePt(raw.position);
    if (!name || !position) return [];
    // LibreDWG stores INSERT rotation in radians; normalize to degrees to match dxf-parser
    const rotRad = safeNum(raw.rotation, 0);
    const rotationDeg = (rotRad * 180) / Math.PI;
    const attachedAttribs: Array<{ tag?: string; text: string; startPoint: { x: number; y: number }; layer: string }> = [];
    const out: Array<Record<string, unknown>> = [];

    // Preserve attached ATTRIB entities both directly on the INSERT and as standalone ATTRIB items
    if (Array.isArray(raw.attribs)) {
      for (const attr of raw.attribs as Array<Record<string, unknown>>) {
        const txt = String(attr.text || attr.value || '').trim();
        const attrTag = String(attr.tag || attr.prompt || '').trim() || undefined;
        const attrPos = safePt(attr.startPoint) || safePt(attr.endPoint) || safePt(attr.position) || position;
        if (txt) {
          const attrLayer = String(attr.layer || layer);
          attachedAttribs.push({ tag: attrTag, text: txt, startPoint: attrPos, layer: attrLayer });
        }
      }
    }

    out.push({
      type: 'INSERT',
      layer,
      colorIndex,
      name,
      position,
      xScale: safeNum(raw.xScale, 1) || 1,
      yScale: safeNum(raw.yScale, 1) || 1,
      rotation: rotationDeg,
      attribs: attachedAttribs.length > 0 ? attachedAttribs : undefined,
    });

    for (const a of attachedAttribs) {
      out.push({
        type: 'ATTRIB',
        layer: a.layer,
        tag: a.tag,
        text: a.text,
        startPoint: a.startPoint,
      });
    }
    return out;
  }

  if (type === 'TEXT' || type === 'ATTRIB' || type === 'ATTDEF') {
    const text = String(raw.text || raw.value || '').trim();
    const startPoint = safePt(raw.startPoint) || safePt(raw.endPoint) || safePt(raw.position);
    if (!text || !startPoint) return [];
    return [
      {
        type,
        layer,
        colorIndex,
        tag: String(raw.tag || '').trim() || undefined,
        text,
        startPoint,
        textHeight: safeNum(raw.textHeight, 0) || undefined,
        rotation: (safeNum(raw.rotation, 0) * 180) / Math.PI,
      },
    ];
  }

  if (type === 'MTEXT') {
    const text = String(raw.text || '').trim();
    const position = safePt(raw.insertionPoint) || safePt(raw.position);
    if (!text || !position) return [];
    return [
      {
        type: 'MTEXT',
        layer,
        colorIndex,
        text,
        position,
        textHeight: safeNum(raw.textHeight, 0) || undefined,
        rotation: (safeNum(raw.rotation, 0) * 180) / Math.PI,
      },
    ];
  }

  if (type === 'DIMENSION') {
    const p1 = safePt(raw.subDefinitionPoint1) || safePt(raw.definitionPoint);
    const p2 = safePt(raw.subDefinitionPoint2);
    const mid = safePt(raw.textPoint) || safePt(raw.definitionPoint);
    const explicitText = String(raw.text || '').trim();
    const measurement = typeof raw.measurement === 'number' && Number.isFinite(raw.measurement) ? raw.measurement : undefined;
    const text = explicitText && explicitText !== '<>' ? explicitText : measurement ? String(Math.round(measurement * 100) / 100) : '';
    return [
      {
        type: 'DIMENSION',
        layer,
        colorIndex,
        text,
        middleOfText: mid,
        linearOrAngularPoint1: p1,
        linearOrAngularPoint2: p2,
      },
    ];
  }

  return [];
}

function convertDwgDatabaseToCadDoc(db: DwgDatabase): NormalizedCadDocument {
  const headerRaw = (db.header || {}) as Record<string, unknown>;
  const insUnits = safeNum(headerRaw.INSUNITS ?? headerRaw.$INSUNITS, 0);
  const header: Record<string, unknown> = {
    $INSUNITS: insUnits,
    $MEASUREMENT: safeNum(headerRaw.MEASUREMENT ?? headerRaw.$MEASUREMENT, 0),
  };

  const layers: NormalizedCadDocument['tables']['layer']['layers'] = {};
  const layerEntries = db.tables?.LAYER?.entries || [];
  for (const l of layerEntries) {
    if (!l || !l.name) continue;
    layers[l.name] = {
      name: l.name,
      colorIndex: typeof l.colorIndex === 'number' ? l.colorIndex : undefined,
      color: typeof l.color === 'number' ? l.color : undefined,
      frozen: Boolean(l.frozen),
      visible: !l.off && !l.frozen,
    };
  }

  const blocks: NormalizedCadDocument['blocks'] = {};
  const blockEntries = db.tables?.BLOCK_RECORD?.entries || [];
  for (const b of blockEntries) {
    if (!b || !b.name) continue;
    // Skip PaperSpace & ModelSpace container block records
    if (/^\*(model_space|paper_space)/i.test(b.name)) continue;
    const normEnts: Array<Record<string, unknown>> = [];
    const rawBlockEnts = Array.isArray(b.entities) ? b.entities : [];
    for (const ent of rawBlockEnts) {
      if (normEnts.length >= 1200) break;
      const converted = normalizeDwgEntity(ent as unknown as Record<string, unknown>);
      for (const item of converted) normEnts.push(item);
    }
    if (normEnts.length > 0) {
      blocks[b.name] = {
        name: b.name,
        position: safePt(b.basePoint) || { x: 0, y: 0 },
        entities: normEnts,
      };
    }
  }

  const entities: Array<Record<string, unknown>> = [];
  const rawEntities = Array.isArray(db.entities) ? db.entities : [];
  for (const ent of rawEntities) {
    if (entities.length >= 32000) break;
    const converted = normalizeDwgEntity(ent as unknown as Record<string, unknown>);
    for (const item of converted) entities.push(item);
  }

  return {
    header,
    tables: { layer: { layers } },
    blocks,
    entities,
  };
}

export async function decodeBinaryDwgBuffer(rawBuffer: Buffer): Promise<DwgDecodeResult> {
  if (!rawBuffer || rawBuffer.length < 32) {
    return {
      success: false,
      entityCount: 0,
      layerCount: 0,
      blockCount: 0,
      error: 'Binary DWG buffer is empty or truncated.',
    };
  }

  const libredwg = await getLibreDwg();
  const arrayBuffer = new ArrayBuffer(rawBuffer.byteLength);
  new Uint8Array(arrayBuffer).set(rawBuffer);

  let dwgPtr: number | undefined;
  try {
    dwgPtr = libredwg.dwg_read_data(arrayBuffer, Dwg_File_Type.DWG);
    if (!dwgPtr) {
      return {
        success: false,
        entityCount: 0,
        layerCount: 0,
        blockCount: 0,
        error: 'LibreDWG WASM could not open this DWG binary stream.',
      };
    }

    const db = libredwg.convert(dwgPtr);
    const cadDoc = convertDwgDatabaseToCadDoc(db);

    let thumbnailBase64: string | undefined;
    let thumbnailMimeType: string | undefined;
    let thumbnailDataUrl: string | undefined;

    if (db.thumbnailImage && db.thumbnailImage.length > 64) {
      const thumbBuf = Buffer.from(db.thumbnailImage);
      const isPng = thumbBuf[0] === 0x89 && thumbBuf[1] === 0x50 && thumbBuf[2] === 0x4e && thumbBuf[3] === 0x47;
      thumbnailMimeType = isPng ? 'image/png' : 'image/bmp';
      thumbnailBase64 = thumbBuf.toString('base64');
      thumbnailDataUrl = `data:${thumbnailMimeType};base64,${thumbnailBase64}`;
    }

    const hasEntities = cadDoc.entities.length > 0 || Object.keys(cadDoc.blocks).length > 0;
    const layerCount = Object.keys(cadDoc.tables.layer.layers).length;
    const allCollapsedToZero =
      layerCount > 1 &&
      cadDoc.entities.length > 0 &&
      cadDoc.entities.every((e) => !e.layer || String(e.layer) === '0');

    if (hasEntities && !allCollapsedToZero) {
      return {
        success: true,
        cadDoc,
        entityCount: cadDoc.entities.length,
        layerCount,
        blockCount: Object.keys(cadDoc.blocks).length,
        thumbnailBase64,
        thumbnailMimeType,
        thumbnailDataUrl,
      };
    }

    // Use LibreDWG's native C++ DWG -> DXF exporter when convert() collapsed pre-R13 layer indices to '0'
    // or when ModelSpace conversion was empty — preserves exact per-entity custom layer names!
    const dxfBytes = libredwg.dwg_write_dxf(arrayBuffer);
    if (dxfBytes && dxfBytes.length > 100) {
      const dxfText = Buffer.from(dxfBytes).toString('utf8');
      return {
        success: true,
        dxfText,
        entityCount: cadDoc.entities.length,
        layerCount,
        blockCount: Object.keys(cadDoc.blocks).length,
        thumbnailBase64,
        thumbnailMimeType,
        thumbnailDataUrl,
      };
    }

    if (hasEntities) {
      return {
        success: true,
        cadDoc,
        entityCount: cadDoc.entities.length,
        layerCount,
        blockCount: Object.keys(cadDoc.blocks).length,
        thumbnailBase64,
        thumbnailMimeType,
        thumbnailDataUrl,
      };
    }

    return {
      success: false,
      entityCount: 0,
      layerCount: Object.keys(cadDoc.tables.layer.layers).length,
      blockCount: Object.keys(cadDoc.blocks).length,
      thumbnailBase64,
      thumbnailMimeType,
      thumbnailDataUrl,
      error: 'Decoded DWG header, but no drawable ModelSpace vector entities were found.',
    };
  } catch (err) {
    return {
      success: false,
      entityCount: 0,
      layerCount: 0,
      blockCount: 0,
      error: err instanceof Error ? err.message : 'WASM DWG decoding failed.',
    };
  } finally {
    if (dwgPtr) {
      try {
        libredwg.dwg_free(dwgPtr);
      } catch {
        // Ignore WASM double-free edge cases
      }
    }
  }
}
