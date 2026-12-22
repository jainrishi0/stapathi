import { ENTRANCE_32_PADAS } from '../data/vastuKnowledge';
import {
  CadDetectedOpeningOverlay,
  CadDetectedWallOverlay,
  Direction16,
  Direction8,
  FloorOpeningVastuAuditReport,
  FloorPlan,
  OpeningConflictKind,
  OpeningDimensionSource,
  OpeningLeafStyle,
  OpeningSwingRotation,
  OpeningVastuAuditItem,
  RoomEntity,
  RoomOpening,
  SiteData,
} from '../types/vastu';

// ============================================================================
// 1. INLINE OPENING TAG & DIMENSION PARSER + SHEET SCHEDULE TABLE EXTRACTOR
// ============================================================================

export interface ParsedOpeningTag {
  code: string;
  normalizedCode: string;
  kind: 'door' | 'window' | 'ventilator';
  leafStyle?: OpeningLeafStyle;
  isMainEntrance?: boolean;
  widthFt?: number;
  heightFt?: number;
  sillHeightFt?: number;
  hasInlineDims: boolean;
}

export interface ScheduleOpeningSpec {
  code: string;
  normalizedCode: string;
  kind: 'door' | 'window' | 'ventilator';
  leafStyle?: OpeningLeafStyle;
  isMainEntrance?: boolean;
  widthFt?: number;
  heightFt?: number;
  sillHeightFt?: number;
  rawText: string;
}

export interface OpeningTextItem {
  text: string;
  x: number;
  y: number;
  layer?: string;
}

export interface OpeningSegFt {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
  horiz: boolean;
  vert: boolean;
  layer: string;
  usedAsWall?: boolean;
  usedAsWindow?: boolean;
  usedAsDoor?: boolean;
}

export interface OpeningArcFt {
  cx: number;
  cy: number;
  r: number;
  sweepDeg: number;
  startAngle: number; // math radians (0 = +X, CCW in DXF / converted cleanly)
  endAngle: number;
  layer: string;
  fromBlockId?: string;
  /** True when angles are in screen/SVG Y-down coordinates; false when DXF Y-up math radians */
  yDown?: boolean;
}

export function normalizeOpeningCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s._-]+/g, '')
    .replace(/^DOOR/, 'D')
    .replace(/^WIN(?:DOW)?/, 'W')
    .replace(/^VENT(?:ILATOR)?/, 'V');
}

function parseSingleLengthFt(rawVal: string, unitHint?: string): number | undefined {
  const s = rawVal.trim();
  if (!s) return undefined;

  // Imperial feet-inches: 3'-6", 5'0", 6'
  const ftIn = s.match(/^(\d{1,2})\s*['’]\s*-?\s*(\d{1,2}(?:\.\d+)?)?\s*["”]?$/);
  if (ftIn) {
    const ft = parseFloat(ftIn[1]) + (ftIn[2] ? parseFloat(ftIn[2]) / 12 : 0);
    if (ft >= 0.5 && ft <= 28) return Number(ft.toFixed(2));
  }

  // Inches only: 36", 42in
  const inOnly = s.match(/^(\d{2,3}(?:\.\d+)?)\s*(?:"|”|in\b)/i);
  if (inOnly) {
    const ft = parseFloat(inOnly[1]) / 12;
    if (ft >= 0.5 && ft <= 28) return Number(ft.toFixed(2));
  }

  // Explicit meters: 1.2m, 2.10 m
  const mExplicit = s.match(/^(\d{1,2}(?:\.\d{1,3})?)\s*m\b/i);
  if (mExplicit) {
    const ft = parseFloat(mExplicit[1]) * 3.28084;
    if (ft >= 0.5 && ft <= 28) return Number(ft.toFixed(2));
  }

  // Explicit cm: 90cm, 120cm
  const cmExplicit = s.match(/^(\d{2,4}(?:\.\d+)?)\s*cm\b/i);
  if (cmExplicit) {
    const ft = parseFloat(cmExplicit[1]) / 30.48;
    if (ft >= 0.5 && ft <= 28) return Number(ft.toFixed(2));
  }

  // Explicit mm or 3-4 digit bare millimeter value (300 - 6000)
  const mmMatch = s.match(/^(\d{3,4}(?:\.\d+)?)\s*(?:mm)?$/i);
  if (mmMatch) {
    const v = parseFloat(mmMatch[1]);
    if (v >= 250 && v <= 6500) {
      return Number((v / 304.8).toFixed(2));
    }
  }

  // Decimal bare value (meters vs feet based on unitHint)
  const numMatch = s.match(/^(\d{1,2}(?:\.\d{1,3})?)$/);
  if (numMatch) {
    const v = parseFloat(numMatch[1]);
    if (unitHint === 'm' && v >= 0.3 && v <= 8) return Number((v * 3.28084).toFixed(2));
    if (unitHint === 'ft' && v >= 1.0 && v <= 24) return Number(v.toFixed(2));
    if (v >= 0.45 && v <= 3.6 && s.includes('.')) return Number((v * 3.28084).toFixed(2));
    if (v >= 1.5 && v <= 18) return Number(v.toFixed(2));
  }
  return undefined;
}

/**
 * Extracts W x H (and optional SILL) from a text string like:
 * "900x2100", "(1200 x 2100 mm)", "5'x4'", "3'-6\" x 7'-0\"", "1.50x1.20m SILL 900"
 */
export function parseOpeningDimensionPair(text: string): {
  widthFt?: number;
  heightFt?: number;
  sillHeightFt?: number;
} {
  const s = text.replace(/\s+/g, ' ').trim();
  let widthFt: number | undefined;
  let heightFt: number | undefined;
  let sillHeightFt: number | undefined;

  // 1. Sill height annotation (e.g. "SILL 900", "SL: 3'-0\"", "SILL=0.9m", "SL 750")
  const sillMatch = s.match(
    /(?:sill|s\.?l\.?|sh)\s*[:=\-]?\s*(\d{1,2}\s*['’]\s*-?\s*\d{0,2}\s*["”]?|\d{3,4}\s*(?:mm)?|\d{1,2}(?:\.\d{1,2})?\s*(?:m|ft|cm)?)/i
  );
  if (sillMatch) {
    const parsedSill = parseSingleLengthFt(sillMatch[1]);
    if (parsedSill !== undefined && parsedSill >= 0 && parsedSill <= 8.5) {
      sillHeightFt = parsedSill;
    }
  }

  // 2. Imperial feet/inches pair: 5'x4', 3'-6" x 7'-0", 6'0" x 7'0"
  const impPair = s.match(
    /(\d{1,2})\s*['’]\s*(?:-?\s*(\d{1,2})\s*["”]?)?\s*[x×*]\s*(\d{1,2})\s*['’]\s*(?:-?\s*(\d{1,2})\s*["”]?)?/i
  );
  if (impPair) {
    const w = parseFloat(impPair[1]) + (impPair[2] ? parseFloat(impPair[2]) / 12 : 0);
    const h = parseFloat(impPair[3]) + (impPair[4] ? parseFloat(impPair[4]) / 12 : 0);
    if (w >= 1.0 && w <= 24 && h >= 0.8 && h <= 14) {
      widthFt = Number(w.toFixed(2));
      heightFt = Number(h.toFixed(2));
    }
  }

  // 3. Metric millimeters pair: 900x2100, 1500 x 1200 mm, 600*450
  if (widthFt === undefined) {
    const mmPair = s.match(/(\d{3,4})\s*[x×*]\s*(\d{3,4})(?:\s*mm)?/i);
    if (mmPair) {
      const wMm = parseFloat(mmPair[1]);
      const hMm = parseFloat(mmPair[2]);
      if (wMm >= 300 && wMm <= 6500 && hMm >= 250 && hMm <= 4200) {
        widthFt = Number((wMm / 304.8).toFixed(2));
        heightFt = Number((hMm / 304.8).toFixed(2));
      }
    }
  }

  // 4. Metric meters pair: 0.90x2.10, 1.5 x 1.2m
  if (widthFt === undefined) {
    const mPair = s.match(/(\d{1,2}\.\d{1,2})\s*[x×*]\s*(\d{1,2}\.\d{1,2})(?:\s*m\b)?/i);
    if (mPair) {
      const wM = parseFloat(mPair[1]);
      const hM = parseFloat(mPair[2]);
      if (wM >= 0.35 && wM <= 6.5 && hM >= 0.3 && hM <= 4.2) {
        widthFt = Number((wM * 3.28084).toFixed(2));
        heightFt = Number((hM * 3.28084).toFixed(2));
      }
    }
  }

  // 5. Centimeters explicit pair: 90x210cm
  if (widthFt === undefined) {
    const cmPair = s.match(/(\d{2,3})\s*[x×*]\s*(\d{2,3})\s*cm\b/i);
    if (cmPair) {
      const wCm = parseFloat(cmPair[1]);
      const hCm = parseFloat(cmPair[2]);
      if (wCm >= 35 && wCm <= 650 && hCm >= 30 && hCm <= 420) {
        widthFt = Number((wCm / 30.48).toFixed(2));
        heightFt = Number((hCm / 30.48).toFixed(2));
      }
    }
  }

  return { widthFt, heightFt, sillHeightFt };
}

function inferLeafStyleFromText(codeUpper: string, fullUpper: string, kind: 'door' | 'window' | 'ventilator'): OpeningLeafStyle {
  if (kind === 'ventilator') return 'louver';
  if (kind === 'window') {
    if (/\b(SLID|SLD|SW)\b/.test(fullUpper)) return 'sliding';
    if (/\b(FIX|FIXED|FW)\b/.test(fullUpper) || /^FW\d?$/.test(codeUpper)) return 'fixed';
    if (/\b(LOUV|LV)\b/.test(fullUpper)) return 'louver';
    return 'casement';
  }
  // Door styles
  if (/\b(FRENCH|FR\s*DOOR)\b/.test(fullUpper) || /^F\.?D\.?\d?[A-Z]?$/.test(codeUpper)) return 'french';
  if (/\b(SLID|SLIDING|POCKET)\b/.test(fullUpper) || /^(?:S\.?D\.?|SLD|PD)\d?[A-Z]?$/.test(codeUpper)) return 'sliding';
  if (/\b(DOUBLE|DBL|TWIN|2\s*LEAF)\b/.test(fullUpper) || /^D\.?D\.?\d?[A-Z]?$/.test(codeUpper)) return 'double';
  return 'single';
}

// Prefix regex for bare OR inline-dimensioned opening codes (e.g. "D1", "D1 (900x2100)", "W2 - 5'x4'", "MD 1200x2100", "SD1 1800x2100")
const DOOR_PREFIX_RE =
  /^(M\.?D\.?\s*\d?[A-Z]?|S\.?D\.?\s*\d?[A-Z]?|F\.?D\.?\s*\d?[A-Z]?|D\.?D\.?\s*\d?[A-Z]?|G\.?D\.?\s*\d?[A-Z]?|E\.?D\.?\s*\d?[A-Z]?|P\.?D\.?\s*\d?[A-Z]?|SLD\s*[-.]?\s*\d{0,2}[A-Z]?|DR\s*[-.]?\s*\d{1,2}[A-Z]?|D\s*[-.]?\s*\d{1,2}[A-Z]?)(?:\s*[-:=(/]|\s+\d|\s+(?:DOUBLE|SLIDING|FRENCH|MAIN|SINGLE)|$)/i;

const WINDOW_PREFIX_RE =
  /^(B\.?W\.?\s*\d{0,2}[A-Z]?|K\.?W\.?\s*\d{0,2}[A-Z]?|G\.?W\.?\s*\d{0,2}[A-Z]?|F\.?W\.?\s*\d{0,2}[A-Z]?|C\.?W\.?\s*\d{0,2}[A-Z]?|S\.?W\.?\s*\d{0,2}[A-Z]?|WIN\s*[-.]?\s*\d{0,2}[A-Z]?|W\s*[-.]?\s*\d{1,2}[A-Z]?|W)(?:\s*[-:=(/]|\s+\d|\s+(?:SLIDING|FIXED|BAY|CASEMENT)|$)/i;

const VENT_PREFIX_RE =
  /^(L\.?V\.?\s*\d{0,2}[A-Z]?|VENT\s*[-.]?\s*\d{0,2}[A-Z]?|EXH\s*[-.]?\s*\d{0,2}|V\s*[-.]?\s*\d{1,2}[A-Z]?|V)(?:\s*[-:=(/]|\s+\d|\s+(?:LOUV|EXHAUST|VENT)|$)/i;

/**
 * Parses architectural door/window/ventilator tags with optional inline sizes:
 * e.g. "D1", "MD", "D1 (900x2100)", "W2 5'x4'", "SD1 - 1800x2100 SLIDING", "V1 600x450"
 */
export function parseOpeningTagAndDims(rawText: string): ParsedOpeningTag | null {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 64) return null;

  // Guard against room names like "DINING", "DRESSING", "WASH", "VERANDAH", "MAIN ENTRANCE"
  if (
    /\b(BEDROOM|DINING|DRESSING|DRAWING|LIVING|KITCHEN|TOILET|BATHROOM|VERANDA|VERANDAH|BALCONY|FOYER|HALL|STUDY|OFFICE|GARAGE|PARKING|STAIR|STORE|UTILITY|WASH|WARDROBE|DECK|TERRACE|COURTYARD)\b/i.test(
      cleaned
    )
  ) {
    return null;
  }

  let match: RegExpMatchArray | null = null;
  let kind: 'door' | 'window' | 'ventilator' = 'door';

  if ((match = cleaned.match(DOOR_PREFIX_RE))) {
    kind = 'door';
  } else if ((match = cleaned.match(VENT_PREFIX_RE))) {
    kind = 'ventilator';
  } else if ((match = cleaned.match(WINDOW_PREFIX_RE))) {
    kind = 'window';
  } else {
    return null;
  }

  const rawCode = match[1].replace(/\s+/g, '').toUpperCase();
  const remainder = cleaned.slice(match[1].length).trim();

  // If there is trailing text, ensure it looks like opening specs/dimensions/symbols, NOT a random sentence
  if (remainder.length > 0) {
    const dims = parseOpeningDimensionPair(remainder);
    const hasSpecWords = /\b(DOUBLE|DBL|SLIDING|SLID|FRENCH|SINGLE|FIXED|CASEMENT|LOUV|SILL|LINTEL|MM|FT|MAIN|ENTRY|DOOR|WINDOW|VENT|ALUM|TEAK|FLUSH|GLASS|PANEL)\b/i.test(
      remainder
    );
    const isShortPunctOrSize = /^[\s\-:=(/)[\]\d.'"’”x×*,]+$/i.test(remainder);
    if (!dims.widthFt && !hasSpecWords && !isShortPunctOrSize) {
      return null;
    }
  }

  const dims = parseOpeningDimensionPair(remainder);
  const upperAll = cleaned.toUpperCase();
  const normCode = normalizeOpeningCode(rawCode);
  const isMainEntrance =
    kind === 'door' &&
    (/^M\.?D\.?\d?$/.test(rawCode) || /^E\.?D\.?\d?$/.test(rawCode) || /\bMAIN\b/.test(upperAll));
  const leafStyle = inferLeafStyleFromText(rawCode, upperAll, kind);

  // If double-width inline door > 4.6 ft with no explicit sliding/french style, promote to double leaf
  const resolvedLeafStyle: OpeningLeafStyle =
    kind === 'door' && leafStyle === 'single' && dims.widthFt !== undefined && dims.widthFt >= 4.6
      ? 'double'
      : leafStyle;

  return {
    code: rawCode,
    normalizedCode: normCode,
    kind,
    leafStyle: resolvedLeafStyle,
    isMainEntrance,
    widthFt: dims.widthFt,
    heightFt: dims.heightFt,
    sillHeightFt: dims.sillHeightFt,
    hasInlineDims: dims.widthFt !== undefined,
  };
}

/**
 * Extracts a Door & Window Schedule Table from ALL text entities on the CAD/SVG sheet.
 * Handles both single-line rows ("D1 = 900x2100", "W1 : 1500x1200 SILL 900")
 * and multi-column table rows aligned on the same horizontal row Y coordinate.
 */
export function extractOpeningScheduleTable(
  allTexts: OpeningTextItem[]
): Record<string, ScheduleOpeningSpec> {
  const table: Record<string, ScheduleOpeningSpec> = {};
  if (!allTexts || allTexts.length === 0) return table;

  // Estimate row Y tolerance from vertical spacing of text items
  const ys = allTexts.map((t) => t.y).sort((a, b) => a - b);
  const spanY = ys.length >= 2 ? Math.max(1, ys[ys.length - 1] - ys[0]) : 100;
  const rowTol = Math.max(0.45, Math.min(spanY * 0.014, 260));

  // Pass A: Single-string schedule rows (e.g. "D1 - 900 x 2100", "W2 (5'x4') SILL 3'")
  for (const t of allTexts) {
    const parsed = parseOpeningTagAndDims(t.text);
    if (parsed && parsed.hasInlineDims) {
      const existing = table[parsed.normalizedCode];
      if (!existing || (parsed.sillHeightFt !== undefined && existing.sillHeightFt === undefined)) {
        table[parsed.normalizedCode] = {
          code: parsed.code,
          normalizedCode: parsed.normalizedCode,
          kind: parsed.kind,
          leafStyle: parsed.leafStyle,
          isMainEntrance: parsed.isMainEntrance,
          widthFt: parsed.widthFt,
          heightFt: parsed.heightFt,
          sillHeightFt: parsed.sillHeightFt,
          rawText: t.text,
        };
      }
    }
  }

  // Pass B: Multi-column tabular schedule rows aligned along Y (code in col 1, dims/W/H/sill/type to its right)
  const sortedByY = [...allTexts].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: OpeningTextItem[][] = [];
  for (const item of sortedByY) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(item.y - lastRow[0].y) <= rowTol) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  for (const row of rows) {
    if (row.length < 2) continue;
    row.sort((a, b) => a.x - b.x);

    for (let i = 0; i < row.length - 1; i++) {
      const codeCell = row[i];
      const tag = parseOpeningTagAndDims(codeCell.text);
      if (!tag) continue;

      // Combine neighboring cells to the right on the same row (up to 4 columns)
      const rightCells = row.slice(i + 1, Math.min(row.length, i + 5));
      const rightCombined = rightCells.map((c) => c.text.trim()).join(' ');
      let dims = parseOpeningDimensionPair(rightCombined);

      // Handle separate Width | Height | Sill numeric columns (e.g. "D1" | "900" | "2100" | "0")
      if (dims.widthFt === undefined) {
        const numericVals: number[] = [];
        for (const c of rightCells) {
          const val = parseSingleLengthFt(c.text);
          if (val !== undefined) numericVals.push(val);
        }
        if (numericVals.length >= 2) {
          const w = numericVals[0];
          const h = numericVals[1];
          if (w >= 1.0 && w <= 24 && h >= 0.8 && h <= 14) {
            dims.widthFt = w;
            dims.heightFt = h;
            if (numericVals.length >= 3 && numericVals[2] <= 8.5) {
              dims.sillHeightFt = numericVals[2];
            }
          }
        }
      }

      if (dims.widthFt !== undefined) {
        const upperRow = `${codeCell.text} ${rightCombined}`.toUpperCase();
        const leafStyle = inferLeafStyleFromText(tag.code, upperRow, tag.kind);
        const resolvedStyle: OpeningLeafStyle =
          tag.kind === 'door' && leafStyle === 'single' && dims.widthFt >= 4.6 ? 'double' : leafStyle;

        table[tag.normalizedCode] = {
          code: tag.code,
          normalizedCode: tag.normalizedCode,
          kind: tag.kind,
          leafStyle: resolvedStyle,
          isMainEntrance: tag.isMainEntrance,
          widthFt: dims.widthFt,
          heightFt: dims.heightFt ?? tag.heightFt,
          sillHeightFt: dims.sillHeightFt ?? tag.sillHeightFt,
          rawText: `${codeCell.text} | ${rightCombined}`.slice(0, 80),
        };
      }
    }
  }

  return table;
}

// ============================================================================
// 2. SEGMENTED POLYLINE / FACETED ARC CIRCLE FITTER (KÅSA ALGEBRAIC FIT)
// ============================================================================

function fitCircleKasa(pts: Array<{ x: number; y: number }>): {
  cx: number;
  cy: number;
  r: number;
  maxResidualRatio: number;
} | null {
  const n = pts.length;
  if (n < 4) return null;

  let sumX = 0, sumY = 0;
  for (const p of pts) {
    sumX += p.x;
    sumY += p.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const p of pts) {
    const u = p.x - meanX;
    const v = p.y - meanY;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-8) return null;

  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + svuu);
  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;

  const cx = meanX + uc;
  const cy = meanY + vc;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  if (!Number.isFinite(r) || r <= 0.1) return null;

  let maxErr = 0;
  for (const p of pts) {
    const err = Math.abs(Math.hypot(p.x - cx, p.y - cy) - r);
    if (err > maxErr) maxErr = err;
  }
  return { cx, cy, r, maxResidualRatio: maxErr / r };
}

/**
 * Detects exploded / faceted door swing arcs made of 3+ short chained segments
 * (common in Revit DXF exports, AutoCAD splines, and tessellated SVG paths).
 */
export function detectSegmentedPolylineArcs(
  segsFt: OpeningSegFt[],
  existingArcs: OpeningArcFt[]
): OpeningArcFt[] {
  const candidates: number[] = [];
  for (let i = 0; i < segsFt.length; i++) {
    const s = segsFt[i];
    if (s.usedAsWall || s.usedAsWindow || s.usedAsDoor) continue;
    // Faceted door arc chords are short (0.08 ft to 1.65 ft)
    if (s.len >= 0.08 && s.len <= 1.65) {
      candidates.push(i);
    }
  }
  if (candidates.length < 3) return [];

  // Build endpoint spatial adjacency map (bucketed by 0.14 ft)
  const bucketKey = (x: number, y: number) => `${Math.round(x / 0.14)},${Math.round(y / 0.14)}`;
  const endpointBuckets = new Map<string, number[]>();
  const addEnd = (x: number, y: number, idx: number) => {
    const k = bucketKey(x, y);
    const list = endpointBuckets.get(k);
    if (list) list.push(idx);
    else endpointBuckets.set(k, [idx]);
  };
  for (const idx of candidates) {
    const s = segsFt[idx];
    addEnd(s.x1, s.y1, idx);
    addEnd(s.x2, s.y2, idx);
  }

  const findNeighbors = (x: number, y: number, exclude: Set<number>): number[] => {
    const bx = Math.round(x / 0.14);
    const by = Math.round(y / 0.14);
    const out: number[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = endpointBuckets.get(`${bx + dx},${by + dy}`);
        if (!list) continue;
        for (const idx of list) {
          if (exclude.has(idx)) continue;
          const s = segsFt[idx];
          if (Math.hypot(s.x1 - x, s.y1 - y) <= 0.16 || Math.hypot(s.x2 - x, s.y2 - y) <= 0.16) {
            out.push(idx);
          }
        }
      }
    }
    return out;
  };

  const visited = new Set<number>();
  const syntheticArcs: OpeningArcFt[] = [];

  for (const startIdx of candidates) {
    if (visited.has(startIdx)) continue;
    const s0 = segsFt[startIdx];
    const chainIdx = new Set<number>([startIdx]);
    const chainPts: Array<{ x: number; y: number }> = [
      { x: s0.x1, y: s0.y1 },
      { x: s0.x2, y: s0.y2 },
    ];

    // Grow forward & backward while consecutive segments turn smoothly in the same direction
    const extendChain = (atEnd: boolean) => {
      let guard = 0;
      while (guard++ < 40) {
        const tip = atEnd ? chainPts[chainPts.length - 1] : chainPts[0];
        const prev = atEnd ? chainPts[chainPts.length - 2] : chainPts[1];
        const vx = tip.x - prev.x;
        const vy = tip.y - prev.y;
        const vLen = Math.hypot(vx, vy);
        if (vLen < 1e-4) break;

        const neighbors = findNeighbors(tip.x, tip.y, chainIdx);
        let bestIdx = -1;
        let bestNextPt: { x: number; y: number } | null = null;
        let bestAngle = Infinity;

        for (const ni of neighbors) {
          if (visited.has(ni)) continue;
          const ns = segsFt[ni];
          if (ns.layer !== s0.layer) continue;
          const d1 = Math.hypot(ns.x1 - tip.x, ns.y1 - tip.y);
          const d2 = Math.hypot(ns.x2 - tip.x, ns.y2 - tip.y);
          const nextPt = d1 <= d2 ? { x: ns.x2, y: ns.y2 } : { x: ns.x1, y: ns.y1 };
          const nx = nextPt.x - tip.x;
          const ny = nextPt.y - tip.y;
          const nLen = Math.hypot(nx, ny);
          if (nLen < 1e-4) continue;
          // Similar chord length (within 2.2x) and gentle curved deflection (3° to 38°)
          if (Math.max(nLen, vLen) / Math.min(nLen, vLen) > 2.3) continue;
          const dot = Math.max(-1, Math.min(1, (vx * nx + vy * ny) / (vLen * nLen)));
          const turnDeg = (Math.acos(dot) * 180) / Math.PI;
          if (turnDeg >= 2.5 && turnDeg <= 38 && turnDeg < bestAngle) {
            bestAngle = turnDeg;
            bestIdx = ni;
            bestNextPt = nextPt;
          }
        }

        if (bestIdx === -1 || !bestNextPt) break;
        chainIdx.add(bestIdx);
        if (atEnd) chainPts.push(bestNextPt);
        else chainPts.unshift(bestNextPt);
      }
    };

    extendChain(true);
    extendChain(false);

    for (const ci of chainIdx) visited.add(ci);
    if (chainPts.length < 4) continue;

    // Verify monotonic curvature sign (not an S-curve)
    let posCross = 0;
    let negCross = 0;
    let totalTurnDeg = 0;
    for (let k = 1; k < chainPts.length - 1; k++) {
      const ax = chainPts[k].x - chainPts[k - 1].x;
      const ay = chainPts[k].y - chainPts[k - 1].y;
      const bx = chainPts[k + 1].x - chainPts[k].x;
      const by = chainPts[k + 1].y - chainPts[k].y;
      const cross = ax * by - ay * bx;
      if (cross > 0) posCross++;
      else if (cross < 0) negCross++;
      const dot = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)));
      totalTurnDeg += (Math.acos(dot) * 180) / Math.PI;
    }
    if (posCross > 0 && negCross > 0) continue;
    if (totalTurnDeg < 50 || totalTurnDeg > 135) continue;

    const fit = fitCircleKasa(chainPts);
    if (!fit) continue;
    if (fit.r < 1.65 || fit.r > 5.6 || fit.maxResidualRatio > 0.085) continue;

    // Compute angles in DXF-like math coords (yUp = -yDown) so downstream arc math is unified
    const aFirst = Math.atan2(-(chainPts[0].y - fit.cy), chainPts[0].x - fit.cx);
    const aLast = Math.atan2(-(chainPts[chainPts.length - 1].y - fit.cy), chainPts[chainPts.length - 1].x - fit.cx);
    const aMid = Math.atan2(
      -(chainPts[Math.floor(chainPts.length / 2)].y - fit.cy),
      chainPts[Math.floor(chainPts.length / 2)].x - fit.cx
    );

    const norm2Pi = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const ccwSpan = (from: number, to: number) => norm2Pi(to - from);

    let startAngle = aFirst;
    let endAngle = aLast;
    let sweep = ccwSpan(aFirst, aLast);
    const midFromStart = ccwSpan(aFirst, aMid);
    if (midFromStart > sweep) {
      startAngle = aLast;
      endAngle = aFirst;
      sweep = ccwSpan(startAngle, endAngle);
    }
    const sweepDeg = (sweep * 180) / Math.PI;
    if (sweepDeg < 60 || sweepDeg > 128) continue;

    const alreadyExists = [...existingArcs, ...syntheticArcs].some(
      (ea) => Math.hypot(ea.cx - fit.cx, ea.cy - fit.cy) < 0.7 && Math.abs(ea.r - fit.r) < 0.6
    );
    if (!alreadyExists) {
      for (const ci of chainIdx) segsFt[ci].usedAsDoor = true;
      syntheticArcs.push({
        cx: fit.cx,
        cy: fit.cy,
        r: fit.r,
        startAngle,
        endAngle,
        sweepDeg,
        layer: s0.layer,
        yDown: false,
      });
    }
  }

  return syntheticArcs;
}

// ============================================================================
// 3. DOUBLE-LEAF / FRENCH DOOR PAIRING, SLIDING TRACKS & WALL-GAP SNAPPING
// ============================================================================

export interface WallGapSnapResult {
  xFt: number;
  yFt: number;
  widthFt: number;
  orientation: 'H' | 'V';
  snappedToWallGap: boolean;
}

/**
 * Projects a candidate opening midpoint onto the nearest collinear wall centerline,
 * and if two collinear wall segments cleanly bracket a masonry doorway/window break,
 * snaps the opening center & width directly into that exact wall gap.
 */
export function snapOpeningToWallGap(
  rawX: number,
  rawY: number,
  rawWidthFt: number,
  preferredOrientation: 'H' | 'V' | null,
  walls: CadDetectedWallOverlay[],
  maxDistFt = 3.2
): WallGapSnapResult {
  if (!walls || walls.length === 0) {
    return {
      xFt: Number(rawX.toFixed(2)),
      yFt: Number(rawY.toFixed(2)),
      widthFt: Number(rawWidthFt.toFixed(2)),
      orientation: preferredOrientation || 'H',
      snappedToWallGap: false,
    };
  }

  // Group horizontal and vertical wall segments by centerline coordinate
  type AxisWall = { orient: 'H' | 'V'; axis: number; min: number; max: number; wall: CadDetectedWallOverlay };
  const axisWalls: AxisWall[] = walls.map((w) => {
    const isH = Math.abs(w.y2Ft - w.y1Ft) <= Math.abs(w.x2Ft - w.x1Ft);
    return isH
      ? { orient: 'H', axis: (w.y1Ft + w.y2Ft) / 2, min: Math.min(w.x1Ft, w.x2Ft), max: Math.max(w.x1Ft, w.x2Ft), wall: w }
      : { orient: 'V', axis: (w.x1Ft + w.x2Ft) / 2, min: Math.min(w.y1Ft, w.y2Ft), max: Math.max(w.y1Ft, w.y2Ft), wall: w };
  });

  // 1. Check for an explicit masonry gap between two collinear wall segments bracketing (rawX, rawY)
  let bestGap: { x: number; y: number; width: number; orient: 'H' | 'V'; score: number } | null = null;
  for (let i = 0; i < axisWalls.length; i++) {
    const wa = axisWalls[i];
    if (preferredOrientation && wa.orient !== preferredOrientation) continue;
    const perpDist = wa.orient === 'H' ? Math.abs(rawY - wa.axis) : Math.abs(rawX - wa.axis);
    if (perpDist > maxDistFt) continue;

    for (let j = i + 1; j < axisWalls.length; j++) {
      const wb = axisWalls[j];
      if (wb.orient !== wa.orient) continue;
      if (Math.abs(wb.axis - wa.axis) > 0.75) continue;

      const left = wa.max <= wb.min ? wa : wb.max <= wa.min ? wb : null;
      if (!left) continue;
      const right = left === wa ? wb : wa;
      const gapSpan = right.min - left.max;
      if (gapSpan < 1.6 || gapSpan > 12.5) continue;

      const gapMid = (left.max + right.min) / 2;
      const alongCoord = wa.orient === 'H' ? rawX : rawY;
      const alongDist = Math.abs(alongCoord - gapMid);
      if (alongDist > Math.max(2.4, gapSpan * 0.65)) continue;

      const axisAvg = (wa.axis + wb.axis) / 2;
      const score = perpDist * 1.4 + alongDist + Math.abs(gapSpan - rawWidthFt) * 0.45;
      if (!bestGap || score < bestGap.score) {
        bestGap = {
          x: wa.orient === 'H' ? gapMid : axisAvg,
          y: wa.orient === 'H' ? axisAvg : gapMid,
          width: gapSpan,
          orient: wa.orient,
          score,
        };
      }
    }
  }

  if (bestGap) {
    const useGapWidth = Math.abs(bestGap.width - rawWidthFt) <= Math.max(1.3, rawWidthFt * 0.35);
    return {
      xFt: Number(bestGap.x.toFixed(2)),
      yFt: Number(bestGap.y.toFixed(2)),
      widthFt: Number((useGapWidth ? bestGap.width : rawWidthFt).toFixed(2)),
      orientation: bestGap.orient,
      snappedToWallGap: true,
    };
  }

  // 2. Otherwise project onto the closest structural wall segment centerline
  let bestProj: { x: number; y: number; orient: 'H' | 'V'; dist: number } | null = null;
  for (const w of axisWalls) {
    const orientPenalty = preferredOrientation && w.orient !== preferredOrientation ? 1.15 : 0;
    const along = w.orient === 'H' ? rawX : rawY;
    const perp = w.orient === 'H' ? rawY : rawX;
    const clampedAlong = Math.max(w.min - 2.6, Math.min(w.max + 2.6, along));
    const d = Math.hypot(along - clampedAlong, perp - w.axis) + orientPenalty;
    if (d <= maxDistFt + 0.6 && (!bestProj || d < bestProj.dist)) {
      bestProj = {
        x: w.orient === 'H' ? clampedAlong : w.axis,
        y: w.orient === 'H' ? w.axis : clampedAlong,
        orient: w.orient,
        dist: d,
      };
    }
  }

  if (bestProj) {
    return {
      xFt: Number(bestProj.x.toFixed(2)),
      yFt: Number(bestProj.y.toFixed(2)),
      widthFt: Number(rawWidthFt.toFixed(2)),
      orientation: bestProj.orient,
      snappedToWallGap: false,
    };
  }

  return {
    xFt: Number(rawX.toFixed(2)),
    yFt: Number(rawY.toFixed(2)),
    widthFt: Number(rawWidthFt.toFixed(2)),
    orientation: preferredOrientation || 'H',
    snappedToWallGap: false,
  };
}

export interface ArcDoorGeometry {
  hingeX: number;
  hingeY: number;
  openingMidX: number;
  openingMidY: number;
  tipX: number;
  tipY: number;
  widthFt: number;
  orientation: 'H' | 'V';
  /** World normal into which the leaf swings: +1 = South/East, -1 = North/West */
  swingNormalSign: 1 | -1;
  hingeSide: 'left' | 'right';
  layer: string;
}

/**
 * Extracts exact hinge, closed-leaf wall midpoint, swing normal, and hinge side
 * from a door swing arc + optional perpendicular open-leaf segment.
 */
export function resolveArcDoorGeometry(
  arc: OpeningArcFt,
  segsFt: OpeningSegFt[],
  walls: CadDetectedWallOverlay[]
): ArcDoorGeometry {
  // Endpoints of the arc in screen-space feet (yDown: +Y is South)
  const ptAt = (ang: number) =>
    arc.yDown
      ? { x: arc.cx + Math.cos(ang) * arc.r, y: arc.cy + Math.sin(ang) * arc.r }
      : { x: arc.cx + Math.cos(ang) * arc.r, y: arc.cy - Math.sin(ang) * arc.r };

  const pStart = ptAt(arc.startAngle);
  const pEnd = ptAt(arc.endAngle);
  const pMid = ptAt(arc.startAngle + ((arc.sweepDeg * Math.PI) / 180) / 2);

  // Determine which endpoint lies on the open door leaf (a line from hinge to arc endpoint)
  let openLeafPt: { x: number; y: number } | null = null;
  let closedWallPt: { x: number; y: number } | null = null;

  for (const seg of segsFt) {
    if (seg.len < arc.r * 0.68 || seg.len > arc.r * 1.35) continue;
    const d1Hinge = Math.hypot(seg.x1 - arc.cx, seg.y1 - arc.cy);
    const d2Hinge = Math.hypot(seg.x2 - arc.cx, seg.y2 - arc.cy);
    if (Math.min(d1Hinge, d2Hinge) > 0.55) continue;
    const far = d1Hinge <= d2Hinge ? { x: seg.x2, y: seg.y2 } : { x: seg.x1, y: seg.y1 };
    const distToStart = Math.hypot(far.x - pStart.x, far.y - pStart.y);
    const distToEnd = Math.hypot(far.x - pEnd.x, far.y - pEnd.y);
    if (Math.min(distToStart, distToEnd) <= Math.max(0.6, arc.r * 0.25)) {
      if (distToStart <= distToEnd) {
        openLeafPt = pStart;
        closedWallPt = pEnd;
      } else {
        openLeafPt = pEnd;
        closedWallPt = pStart;
      }
      break;
    }
  }

  // If no explicit leaf line matched, pick whichever arc endpoint lies closer to a wall centerline!
  if (!openLeafPt || !closedWallPt) {
    const wallDist = (pt: { x: number; y: number }) => {
      let best = Infinity;
      for (const w of walls) {
        const isH = Math.abs(w.y2Ft - w.y1Ft) <= Math.abs(w.x2Ft - w.x1Ft);
        const d = isH
          ? Math.hypot(pt.x - Math.max(Math.min(w.x1Ft, w.x2Ft) - 2, Math.min(Math.max(w.x1Ft, w.x2Ft) + 2, pt.x)), pt.y - (w.y1Ft + w.y2Ft) / 2)
          : Math.hypot(pt.x - (w.x1Ft + w.x2Ft) / 2, pt.y - Math.max(Math.min(w.y1Ft, w.y2Ft) - 2, Math.min(Math.max(w.y1Ft, w.y2Ft) + 2, pt.y)));
        if (d < best) best = d;
      }
      return best;
    };

    const dS = wallDist(pStart);
    const dE = wallDist(pEnd);
    if (dS <= dE) {
      closedWallPt = pStart;
      openLeafPt = pEnd;
    } else {
      closedWallPt = pEnd;
      openLeafPt = pStart;
    }
  }

  const dxWall = closedWallPt.x - arc.cx;
  const dyWall = closedWallPt.y - arc.cy;
  const orientation: 'H' | 'V' = Math.abs(dxWall) >= Math.abs(dyWall) ? 'H' : 'V';

  // Exact midpoint of the doorway opening ON THE WALL (not floating inside the room!)
  const openingMidX = (arc.cx + closedWallPt.x) / 2;
  const openingMidY = (arc.cy + closedWallPt.y) / 2;

  const swingNormalSign: 1 | -1 =
    orientation === 'H'
      ? openLeafPt.y >= arc.cy
        ? 1
        : -1
      : openLeafPt.x >= arc.cx
      ? 1
      : -1;

  // For H walls: left = smaller X, right = larger X. For V walls: left = smaller Y (top), right = larger Y (bottom)
  const hingeSide: 'left' | 'right' =
    orientation === 'H'
      ? arc.cx <= closedWallPt.x
        ? 'left'
        : 'right'
      : arc.cy <= closedWallPt.y
      ? 'left'
      : 'right';

  return {
    hingeX: arc.cx,
    hingeY: arc.cy,
    openingMidX,
    openingMidY,
    tipX: pMid.x,
    tipY: pMid.y,
    widthFt: Math.max(1.8, Math.min(5.5, arc.r)),
    orientation,
    swingNormalSign,
    hingeSide,
    layer: arc.layer,
  };
}

/**
 * Pairs adjacent mirrored door arcs along the same wall line into Double / French doors.
 */
export function pairDoubleLeafDoorArcs(
  resolvedArcs: ArcDoorGeometry[]
): Array<{
  xFt: number;
  yFt: number;
  widthFt: number;
  orientation: 'H' | 'V';
  leafStyle: 'single' | 'double';
  swingNormalSign: 1 | -1;
  hingeSide: 'left' | 'right' | 'both';
  layer: string;
}> {
  const used = new Set<number>();
  const out: Array<{
    xFt: number;
    yFt: number;
    widthFt: number;
    orientation: 'H' | 'V';
    leafStyle: 'single' | 'double';
    swingNormalSign: 1 | -1;
    hingeSide: 'left' | 'right' | 'both';
    layer: string;
  }> = [];

  for (let i = 0; i < resolvedArcs.length; i++) {
    if (used.has(i)) continue;
    const a = resolvedArcs[i];
    let pairedIdx = -1;

    for (let j = i + 1; j < resolvedArcs.length; j++) {
      if (used.has(j)) continue;
      const b = resolvedArcs[j];
      if (b.orientation !== a.orientation) continue;
      if (b.swingNormalSign !== a.swingNormalSign) continue;
      if (b.hingeSide === a.hingeSide) continue;
      if (Math.abs(a.widthFt - b.widthFt) > Math.max(0.8, a.widthFt * 0.35)) continue;

      const sameWallAxis =
        a.orientation === 'H'
          ? Math.abs(a.openingMidY - b.openingMidY) <= 0.85
          : Math.abs(a.openingMidX - b.openingMidX) <= 0.85;
      if (!sameWallAxis) continue;

      const hingeDist = Math.hypot(a.hingeX - b.hingeX, a.hingeY - b.hingeY);
      const expectedSpan = a.widthFt + b.widthFt;
      if (Math.abs(hingeDist - expectedSpan) <= 1.15) {
        pairedIdx = j;
        break;
      }
    }

    if (pairedIdx !== -1) {
      used.add(i);
      used.add(pairedIdx);
      const b = resolvedArcs[pairedIdx];
      out.push({
        xFt: (a.hingeX + b.hingeX) / 2,
        yFt: (a.hingeY + b.hingeY) / 2,
        widthFt: Number(Math.min(10.0, a.widthFt + b.widthFt).toFixed(2)),
        orientation: a.orientation,
        leafStyle: 'double',
        swingNormalSign: a.swingNormalSign,
        hingeSide: 'both',
        layer: a.layer,
      });
    } else {
      used.add(i);
      out.push({
        xFt: a.openingMidX,
        yFt: a.openingMidY,
        widthFt: Number(a.widthFt.toFixed(2)),
        orientation: a.orientation,
        leafStyle: 'single',
        swingNormalSign: a.swingNormalSign,
        hingeSide: a.hingeSide,
        layer: a.layer,
      });
    }
  }

  return out;
}

/**
 * Detects sliding / pocket doors drafted as 2–3 staggered overlapping parallel panels
 * (distinct from collinear multi-line windows because panels are offset along the run!).
 */
export function detectSlidingDoorTracks(
  segsFt: OpeningSegFt[],
  walls: CadDetectedWallOverlay[],
  isAllowedLayer: (layer: string) => boolean
): Array<{
  xFt: number;
  yFt: number;
  widthFt: number;
  orientation: 'H' | 'V';
  layer: string;
}> {
  const results: Array<{ xFt: number; yFt: number; widthFt: number; orientation: 'H' | 'V'; layer: string }> = [];
  const used = new Set<number>();

  const scanAxis = (isHoriz: boolean) => {
    const idxs: number[] = [];
    for (let i = 0; i < segsFt.length; i++) {
      const s = segsFt[i];
      if (s.usedAsWall || s.usedAsWindow || s.usedAsDoor) continue;
      if (!isAllowedLayer(s.layer)) continue;
      if ((isHoriz ? s.horiz : s.vert) && s.len >= 1.9 && s.len <= 7.5) {
        idxs.push(i);
      }
    }

    for (let a = 0; a < idxs.length; a++) {
      const ia = idxs[a];
      if (used.has(ia)) continue;
      const sa = segsFt[ia];
      const aMin = isHoriz ? Math.min(sa.x1, sa.x2) : Math.min(sa.y1, sa.y2);
      const aMax = isHoriz ? Math.max(sa.x1, sa.x2) : Math.max(sa.y1, sa.y2);
      const aPerp = isHoriz ? (sa.y1 + sa.y2) / 2 : (sa.x1 + sa.x2) / 2;

      for (let b = a + 1; b < idxs.length; b++) {
        const ib = idxs[b];
        if (used.has(ib)) continue;
        const sb = segsFt[ib];
        if (sb.layer !== sa.layer) continue;
        const bMin = isHoriz ? Math.min(sb.x1, sb.x2) : Math.min(sb.y1, sb.y2);
        const bMax = isHoriz ? Math.max(sb.x1, sb.x2) : Math.max(sb.y1, sb.y2);
        const bPerp = isHoriz ? (sb.y1 + sb.y2) / 2 : (sb.x1 + sb.x2) / 2;

        const perpGap = Math.abs(bPerp - aPerp);
        if (perpGap < 0.08 || perpGap > 0.65) continue;

        // Sliding leaves have similar lengths and are staggered along the opening (10% - 62% overlap, NOT 100% aligned!)
        const minLen = Math.min(sa.len, sb.len);
        const maxLen = Math.max(sa.len, sb.len);
        if (maxLen / minLen > 1.38) continue;

        const overlap = Math.min(aMax, bMax) - Math.max(aMin, bMin);
        const totalSpan = Math.max(aMax, bMax) - Math.min(aMin, bMin);
        const overlapFrac = overlap / minLen;

        if (overlapFrac >= 0.06 && overlapFrac <= 0.62 && totalSpan >= 3.6 && totalSpan <= 13.5) {
          const cx = isHoriz ? (Math.min(aMin, bMin) + Math.max(aMax, bMax)) / 2 : (aPerp + bPerp) / 2;
          const cy = isHoriz ? (aPerp + bPerp) / 2 : (Math.min(aMin, bMin) + Math.max(aMax, bMax)) / 2;

          // Must sit near a wall line or wall gap (within 1.5 ft) so we don't catch furniture
          const snapped = snapOpeningToWallGap(cx, cy, totalSpan, isHoriz ? 'H' : 'V', walls, 1.6);
          const distToSnap = Math.hypot(snapped.xFt - cx, snapped.yFt - cy);
          if (walls.length === 0 || distToSnap <= 1.5) {
            used.add(ia);
            used.add(ib);
            sa.usedAsDoor = true;
            sb.usedAsDoor = true;
            results.push({
              xFt: snapped.xFt,
              yFt: snapped.yFt,
              widthFt: Number(totalSpan.toFixed(2)),
              orientation: isHoriz ? 'H' : 'V',
              layer: sa.layer,
            });
            break;
          }
        }
      }
    }
  };

  scanAxis(true);
  scanAxis(false);
  return results;
}

// ============================================================================
// 4. DUAL-ROOM OPENING BINDING, SHARED-WALL LINKING & LIVE SYNC MUTATIONS
// ============================================================================

export function defaultOpeningDimensions(
  kind: 'door' | 'window' | 'ventilator',
  leafStyle?: OpeningLeafStyle,
  code?: string
): { widthFt: number; heightFt: number; sillHeightFt: number } {
  const upper = (code || '').toUpperCase();
  if (kind === 'ventilator') {
    return { widthFt: 2.0, heightFt: 1.5, sillHeightFt: 6.5 };
  }
  if (kind === 'window') {
    if (/^BW/i.test(upper)) return { widthFt: 6.0, heightFt: 4.5, sillHeightFt: 2.5 };
    if (/^KW/i.test(upper)) return { widthFt: 3.5, heightFt: 3.5, sillHeightFt: 3.5 };
    return { widthFt: 4.5, heightFt: 4.0, sillHeightFt: 3.0 };
  }
  if (leafStyle === 'sliding') return { widthFt: 6.0, heightFt: 7.0, sillHeightFt: 0 };
  if (leafStyle === 'double' || leafStyle === 'french') return { widthFt: 5.0, heightFt: 7.0, sillHeightFt: 0 };
  if (/^M\.?D/i.test(upper)) return { widthFt: 3.5, heightFt: 7.0, sillHeightFt: 0 };
  if (/^D2/i.test(upper)) return { widthFt: 2.5, heightFt: 7.0, sillHeightFt: 0 };
  return { widthFt: 3.0, heightFt: 7.0, sillHeightFt: 0 };
}

export function oppositeWall(wall: 'N' | 'E' | 'S' | 'W'): 'N' | 'E' | 'S' | 'W' {
  if (wall === 'N') return 'S';
  if (wall === 'S') return 'N';
  if (wall === 'E') return 'W';
  return 'E';
}

export function mirrorSwingDir(
  swing?: RoomOpening['swingDir']
): RoomOpening['swingDir'] {
  if (swing === 'in') return 'out';
  if (swing === 'out') return 'in';
  return swing;
}

/**
 * Keeps legacy `doorWall`, `windowWalls`, `detectedDoorCount`, and `detectedWindowCount`
 * cleanly derived from `room.openings` so all downstream Vastu / PDF / CAD modules stay in sync.
 */
export function syncRoomLegacyOpeningFields(room: RoomEntity): RoomEntity {
  const ops = room.openings || [];
  if (ops.length === 0) return room;

  const doors = ops.filter((o) => o.kind === 'door');
  const wins = ops.filter((o) => o.kind === 'window' || o.kind === 'ventilator');

  const mainDoor =
    doors.find((d) => d.isMainEntrance || /^M\.?D/i.test(d.code || '')) || doors[0];
  const winWalls = Array.from(new Set(wins.map((w) => w.wall)));

  return {
    ...room,
    doorWall: mainDoor ? mainDoor.wall : room.doorWall,
    windowWalls: winWalls.length > 0 ? winWalls : room.windowWalls,
    detectedDoorCount: doors.length,
    detectedWindowCount: wins.length,
  };
}

/**
 * Binds detected CAD/SVG openings onto rooms by snapping each opening to exact room walls,
 * resolving room-relative swing directions, and linking BOTH rooms whenever an opening
 * lies on an interior shared partition wall.
 */
export function bindAndLinkFloorOpenings(
  rooms: RoomEntity[],
  detectedOpenings: CadDetectedOpeningOverlay[],
  floorWidthFt: number,
  floorHeightFt: number
): RoomEntity[] {
  const roomOpeningMap = new Map<string, RoomOpening[]>();
  for (const r of rooms) roomOpeningMap.set(r.id, []);

  // Determine floor outer perimeter to detect exterior Main Entrance candidates
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = floorWidthFt; maxY = floorHeightFt;
  }

  for (const op of detectedOpenings) {
    if (op.ignored) continue;
    const defaults = defaultOpeningDimensions(op.kind, op.leafStyle, op.code);
    const widthFt = Number(Math.max(1.2, Math.min(14, op.widthFt || defaults.widthFt)).toFixed(2));
    const heightFt = Number((op.heightFt ?? defaults.heightFt).toFixed(2));
    const sillHeightFt = Number((op.sillHeightFt ?? defaults.sillHeightFt).toFixed(2));

    // Find ALL rooms touching this opening along a matching wall edge (1 for exterior, 2 for shared interior partition!)
    const hits: Array<{
      room: RoomEntity;
      wall: 'N' | 'E' | 'S' | 'W';
      offsetFt: number;
      dist: number;
    }> = [];

    for (const room of rooms) {
      const rx1 = room.x;
      const ry1 = room.y;
      const rx2 = room.x + room.width;
      const ry2 = room.y + room.height;

      const candWalls: Array<{ wall: 'N' | 'E' | 'S' | 'W'; dist: number; along: number; span: number; orient: 'H' | 'V' }> = [
        { wall: 'N', dist: Math.abs(op.yFt - ry1), along: op.xFt - rx1, span: room.width, orient: 'H' },
        { wall: 'S', dist: Math.abs(op.yFt - ry2), along: op.xFt - rx1, span: room.width, orient: 'H' },
        { wall: 'W', dist: Math.abs(op.xFt - rx1), along: op.yFt - ry1, span: room.height, orient: 'V' },
        { wall: 'E', dist: Math.abs(op.xFt - rx2), along: op.yFt - ry1, span: room.height, orient: 'V' },
      ];

      let best: typeof candWalls[number] | null = null;
      for (const cw of candWalls) {
        if (cw.dist > 2.15) continue;
        // Must fall within the wall's span (small tolerance for corner jambs)
        if (cw.along < -1.1 || cw.along > cw.span + 1.1) continue;
        const orientPenalty = cw.orient !== op.orientation ? 0.85 : 0;
        if (!best || cw.dist + orientPenalty < best.dist + (best.orient !== op.orientation ? 0.85 : 0)) {
          best = cw;
        }
      }

      if (best) {
        const halfW = Math.min(widthFt / 2, Math.max(0.5, best.span / 2 - 0.35));
        const clampedOffset = Number(
          Math.max(halfW + 0.2, Math.min(best.span - halfW - 0.2, best.along)).toFixed(2)
        );
        hits.push({ room, wall: best.wall, offsetFt: clampedOffset, dist: best.dist });
      }
    }

    if (hits.length === 0) continue;

    // Sort closest rooms first; keep at most 2 opposite faces for a shared interior partition
    hits.sort((a, b) => a.dist - b.dist);
    const selectedHits = [hits[0]];
    for (let k = 1; k < hits.length; k++) {
      if (hits[k].room.id !== hits[0].room.id && hits[k].wall === oppositeWall(hits[0].wall)) {
        selectedHits.push(hits[k]);
        break;
      }
    }

    const isSharedPartition = selectedHits.length === 2;
    const sharedLinkId = isSharedPartition ? `link_${op.id}` : undefined;

    op.roomId = selectedHits[0].room.id;
    if (isSharedPartition) {
      op.pairedRoomId = selectedHits[1].room.id;
    }

    selectedHits.forEach((h, hIdx) => {
      const list = roomOpeningMap.get(h.room.id)!;
      // Avoid duplicate opening on exact same wall spot
      const dup = list.some(
        (existing) =>
          existing.kind === op.kind &&
          existing.wall === h.wall &&
          Math.abs(existing.offsetFt - h.offsetFt) < 1.3
      );
      if (dup) return;

      // Determine swing direction relative to THIS room
      let swingDir: RoomOpening['swingDir'] = op.kind === 'door' ? 'in' : 'none';
      if (op.kind === 'door') {
        if (op.leafStyle === 'sliding') {
          swingDir = 'sliding';
        } else if (op.swingNormalSign !== undefined) {
          // Room interior lies in +Y for N wall, -Y for S wall, +X for W wall, -X for E wall
          const inwardSign = h.wall === 'N' || h.wall === 'W' ? 1 : -1;
          swingDir = op.swingNormalSign === inwardSign ? 'in' : 'out';
        } else if (isSharedPartition && hIdx === 1) {
          swingDir = 'out';
        }
      }

      const isExteriorEdge =
        (h.wall === 'N' && h.room.y <= minY + 1.5) ||
        (h.wall === 'S' && h.room.y + h.room.height >= maxY - 1.5) ||
        (h.wall === 'W' && h.room.x <= minX + 1.5) ||
        (h.wall === 'E' && h.room.x + h.room.width >= maxX - 1.5);

      const isMainEntrance =
        Boolean(op.isMainEntrance) ||
        (op.kind === 'door' &&
          isExteriorEdge &&
          (/^M\.?D/i.test(op.code || '') ||
            h.room.roomType === 'main_entrance' ||
            h.room.roomType === 'reception'));

      const pairedHit = isSharedPartition ? selectedHits[hIdx === 0 ? 1 : 0] : undefined;

      list.push({
        id: `${h.room.id}_${op.id}`,
        kind: op.kind,
        leafStyle:
          op.leafStyle ||
          (op.kind === 'door' ? 'single' : op.kind === 'ventilator' ? 'louver' : 'casement'),
        wall: h.wall,
        offsetFt: h.offsetFt,
        widthFt: Number(Math.min(Math.max(1.4, (h.wall === 'N' || h.wall === 'S' ? h.room.width : h.room.height) - 0.6), widthFt).toFixed(2)),
        heightFt,
        sillHeightFt,
        code: op.code,
        swingDir,
        hingeSide: op.hingeSide || (op.leafStyle === 'double' || op.leafStyle === 'french' ? 'both' : 'left'),
        isMainEntrance: isMainEntrance || undefined,
        linkedOpeningId: sharedLinkId,
        pairedRoomId: pairedHit?.room.id,
        dimensionSource: op.dimensionSource || (op.source === 'schedule_tag' ? 'schedule_table' : 'geometry'),
        source: op.source,
        confidencePct: op.source === 'arc_leaf' || op.source === 'glazing_lines' ? 95 : 89,
      });
    });
  }

  return rooms.map((room) => {
    const openings = roomOpeningMap.get(room.id) || [];
    const updated = syncRoomLegacyOpeningFields({
      ...room,
      openings,
    });

    // Preserve perimeter fallback windows ONLY if zero openings of kind window/ventilator exist
    const hasExplicitWin = openings.some((o) => o.kind === 'window' || o.kind === 'ventilator');
    if (!hasExplicitWin && (!updated.windowWalls || updated.windowWalls.length === 0)) {
      const fbWinWalls: ('N' | 'E' | 'S' | 'W')[] = [];
      if (room.y <= minY + 1.5) fbWinWalls.push('N');
      if (room.y + room.height >= maxY - 1.5) fbWinWalls.push('S');
      if (room.x <= minX + 1.5) fbWinWalls.push('W');
      if (room.x + room.width >= maxX - 1.5) fbWinWalls.push('E');
      updated.windowWalls = fbWinWalls;
    }

    return updated;
  });
}

/**
 * Finds an adjacent room sharing the given wall segment at the specified world point.
 */
export function findAdjacentRoomForOpening(
  rooms: RoomEntity[],
  sourceRoom: RoomEntity,
  wall: 'N' | 'E' | 'S' | 'W',
  offsetFt: number
): { room: RoomEntity; wall: 'N' | 'E' | 'S' | 'W'; offsetFt: number } | null {
  const worldX =
    wall === 'N' || wall === 'S'
      ? sourceRoom.x + offsetFt
      : wall === 'W'
      ? sourceRoom.x
      : sourceRoom.x + sourceRoom.width;
  const worldY =
    wall === 'E' || wall === 'W'
      ? sourceRoom.y + offsetFt
      : wall === 'N'
      ? sourceRoom.y
      : sourceRoom.y + sourceRoom.height;

  const opp = oppositeWall(wall);
  let best: { room: RoomEntity; wall: 'N' | 'E' | 'S' | 'W'; offsetFt: number; dist: number } | null = null;

  for (const r of rooms) {
    if (r.id === sourceRoom.id) continue;
    const wallCoordDist =
      opp === 'N'
        ? Math.abs(worldY - r.y)
        : opp === 'S'
        ? Math.abs(worldY - (r.y + r.height))
        : opp === 'W'
        ? Math.abs(worldX - r.x)
        : Math.abs(worldX - (r.x + r.width));
    if (wallCoordDist > 1.35) continue;

    const along = opp === 'N' || opp === 'S' ? worldX - r.x : worldY - r.y;
    const span = opp === 'N' || opp === 'S' ? r.width : r.height;
    if (along < 0.4 || along > span - 0.4) continue;

    if (!best || wallCoordDist < best.dist) {
      best = { room: r, wall: opp, offsetFt: Number(along.toFixed(2)), dist: wallCoordDist };
    }
  }

  return best ? { room: best.room, wall: best.wall, offsetFt: best.offsetFt } : null;
}

/**
 * Mutates (updates or deletes) an opening on `roomId` and automatically mirrors
 * every change (dragged offset, resized width/height/sill, flipped swing, tag code,
 * leaf style, main-entrance flag, or deletion) onto its linked room opening!
 */
export function applyOpeningMutationToRooms(
  rooms: RoomEntity[],
  roomId: string,
  openingId: string,
  mutation: Partial<RoomOpening> | 'DELETE'
): RoomEntity[] {
  const sourceRoom = rooms.find((r) => r.id === roomId);
  if (!sourceRoom) return rooms;
  const targetOp = (sourceRoom.openings || []).find((o) => o.id === openingId);
  if (!targetOp) return rooms;

  const linkedId = targetOp.linkedOpeningId;
  const settingMainEntrance = mutation !== 'DELETE' && mutation.isMainEntrance === true;

  // Compute updated world coordinate if offsetFt changed so paired room gets exact aligned offset
  const nextWall = mutation !== 'DELETE' && mutation.wall ? mutation.wall : targetOp.wall;
  const nextOffset = mutation !== 'DELETE' && mutation.offsetFt !== undefined ? mutation.offsetFt : targetOp.offsetFt;
  const worldX =
    nextWall === 'N' || nextWall === 'S'
      ? sourceRoom.x + nextOffset
      : nextWall === 'W'
      ? sourceRoom.x
      : sourceRoom.x + sourceRoom.width;
  const worldY =
    nextWall === 'E' || nextWall === 'W'
      ? sourceRoom.y + nextOffset
      : nextWall === 'N'
      ? sourceRoom.y
      : sourceRoom.y + sourceRoom.height;

  return rooms.map((r) => {
    const ops = r.openings || [];
    let touched = false;

    const nextOps: RoomOpening[] = [];
    for (const op of ops) {
      const isSource = r.id === roomId && op.id === openingId;
      const isPaired = !isSource && Boolean(linkedId) && op.linkedOpeningId === linkedId;

      if (isSource || isPaired) {
        touched = true;
        if (mutation === 'DELETE') continue;

        if (isSource) {
          const span = nextWall === 'N' || nextWall === 'S' ? r.width : r.height;
          const nextW = Number(Math.max(1.2, Math.min(Math.max(1.5, span - 0.5), mutation.widthFt ?? op.widthFt)).toFixed(2));
          const clampedOff = Number(
            Math.max(nextW / 2 + 0.2, Math.min(span - nextW / 2 - 0.2, nextOffset)).toFixed(2)
          );
          nextOps.push({
            ...op,
            ...mutation,
            wall: nextWall,
            widthFt: nextW,
            offsetFt: clampedOff,
          });
        } else {
          // Paired opening on the opposite side of the shared partition wall
          const pairedSpan = op.wall === 'N' || op.wall === 'S' ? r.width : r.height;
          const nextW = Number(Math.max(1.2, Math.min(Math.max(1.5, pairedSpan - 0.5), mutation.widthFt ?? op.widthFt)).toFixed(2));
          const rawPairedOff = op.wall === 'N' || op.wall === 'S' ? worldX - r.x : worldY - r.y;
          const clampedPairedOff = Number(
            Math.max(nextW / 2 + 0.2, Math.min(pairedSpan - nextW / 2 - 0.2, rawPairedOff)).toFixed(2)
          );
          const nextSwing =
            mutation.swingDir !== undefined
              ? mirrorSwingDir(mutation.swingDir)
              : mutation.leafStyle === 'sliding'
              ? 'sliding'
              : op.swingDir;

          nextOps.push({
            ...op,
            kind: mutation.kind ?? op.kind,
            leafStyle: mutation.leafStyle ?? op.leafStyle,
            widthFt: nextW,
            heightFt: mutation.heightFt ?? op.heightFt,
            sillHeightFt: mutation.sillHeightFt ?? op.sillHeightFt,
            code: mutation.code !== undefined ? mutation.code : op.code,
            swingDir: nextSwing,
            hingeSide: mutation.hingeSide ?? op.hingeSide,
            offsetFt: clampedPairedOff,
            isMainEntrance: settingMainEntrance ? false : op.isMainEntrance,
          });
        }
      } else if (settingMainEntrance && op.isMainEntrance) {
        touched = true;
        nextOps.push({ ...op, isMainEntrance: false });
      } else {
        nextOps.push(op);
      }
    }

    if (!touched) return r;
    return syncRoomLegacyOpeningFields({ ...r, openings: nextOps });
  });
}

/**
 * Adds a new opening onto `roomId` and automatically creates a synced twin opening
 * on the adjacent room if placed on an interior shared partition wall.
 */
export function addOpeningToRoomWithLink(
  rooms: RoomEntity[],
  roomId: string,
  newOp: Omit<RoomOpening, 'id' | 'linkedOpeningId' | 'pairedRoomId'>
): { rooms: RoomEntity[]; createdOpeningId: string } {
  const sourceRoom = rooms.find((r) => r.id === roomId);
  const baseId = `op_manual_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  if (!sourceRoom) return { rooms, createdOpeningId: baseId };

  const adj = findAdjacentRoomForOpening(rooms, sourceRoom, newOp.wall, newOp.offsetFt);
  const sharedLinkId = adj ? `link_${baseId}` : undefined;

  const sourceSpan = newOp.wall === 'N' || newOp.wall === 'S' ? sourceRoom.width : sourceRoom.height;
  const clampedW = Number(Math.max(1.4, Math.min(Math.max(1.6, sourceSpan - 0.5), newOp.widthFt)).toFixed(2));
  const clampedOff = Number(
    Math.max(clampedW / 2 + 0.2, Math.min(sourceSpan - clampedW / 2 - 0.2, newOp.offsetFt)).toFixed(2)
  );

  const primaryOpening: RoomOpening = {
    ...newOp,
    id: `${roomId}_${baseId}`,
    widthFt: clampedW,
    offsetFt: clampedOff,
    linkedOpeningId: sharedLinkId,
    pairedRoomId: adj?.room.id,
  };

  const nextRooms = rooms.map((r) => {
    if (r.id === roomId) {
      const existing = newOp.isMainEntrance
        ? (r.openings || []).map((o) => ({ ...o, isMainEntrance: false }))
        : r.openings || [];
      return syncRoomLegacyOpeningFields({ ...r, openings: [...existing, primaryOpening] });
    }
    if (adj && r.id === adj.room.id) {
      const pSpan = adj.wall === 'N' || adj.wall === 'S' ? r.width : r.height;
      const pW = Number(Math.max(1.4, Math.min(Math.max(1.6, pSpan - 0.5), clampedW)).toFixed(2));
      const pOff = Number(Math.max(pW / 2 + 0.2, Math.min(pSpan - pW / 2 - 0.2, adj.offsetFt)).toFixed(2));
      const pairedOpening: RoomOpening = {
        ...newOp,
        id: `${r.id}_${baseId}`,
        wall: adj.wall,
        offsetFt: pOff,
        widthFt: pW,
        swingDir: mirrorSwingDir(newOp.swingDir),
        isMainEntrance: false,
        linkedOpeningId: sharedLinkId,
        pairedRoomId: roomId,
      };
      return syncRoomLegacyOpeningFields({ ...r, openings: [...(r.openings || []), pairedOpening] });
    }
    if (newOp.isMainEntrance && (r.openings || []).some((o) => o.isMainEntrance)) {
      return syncRoomLegacyOpeningFields({
        ...r,
        openings: (r.openings || []).map((o) => ({ ...o, isMainEntrance: false })),
      });
    }
    return r;
  });

  return { rooms: nextRooms, createdOpeningId: primaryOpening.id };
}

// ============================================================================
// 5. EXACT 32-PADA MAIN ENTRANCE CALCULATOR FROM MAPPED FLOOR OPENINGS
// ============================================================================

function computeOpeningWorldCoords(
  room: RoomEntity,
  op: RoomOpening
): { x: number; y: number } {
  if (op.wall === 'N') return { x: room.x + op.offsetFt, y: room.y };
  if (op.wall === 'S') return { x: room.x + op.offsetFt, y: room.y + room.height };
  if (op.wall === 'W') return { x: room.x, y: room.y + op.offsetFt };
  return { x: room.x + room.width, y: room.y + op.offsetFt };
}

function compassDegToDirection16(deg: number): Direction16 {
  const norm = ((deg % 360) + 360) % 360;
  const dirs: Direction16[] = [
    'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
  ];
  return dirs[Math.floor(((norm + 11.25) % 360) / 22.5)];
}

/**
 * Computes the exact 32-Pada Main Entrance (`N1..W8`) and 16-zone compass direction
 * from the active floor plan's mapped Main Entrance opening (`MD` / `isMainEntrance` /
 * exterior entry door) rotated cleanly by True North (`northAngleDeg`).
 */
export function deriveMainEntrancePadaFromFloor(
  floor: FloorPlan,
  northAngleDeg: number
): {
  mainGateDirection: Direction16;
  mainGatePada: string;
  padaCode: string;
  openingId: string;
  roomId: string;
  confidenceNote: string;
} | null {
  const rooms = floor.rooms || [];
  if (rooms.length === 0) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const isExteriorDoor = (r: RoomEntity, op: RoomOpening): boolean => {
    if (op.kind !== 'door') return false;
    if (op.pairedRoomId) return false;
    const p = computeOpeningWorldCoords(r, op);
    return (
      Math.abs(p.y - minY) <= 1.8 ||
      Math.abs(p.y - maxY) <= 1.8 ||
      Math.abs(p.x - minX) <= 1.8 ||
      Math.abs(p.x - maxX) <= 1.8
    );
  };

  // Rank candidate Main Entrance openings deterministically
  let bestCand: { room: RoomEntity; op: RoomOpening; score: number } | null = null;
  for (const r of rooms) {
    for (const op of r.openings || []) {
      if (op.kind !== 'door') continue;
      const ext = isExteriorDoor(r, op);
      let score = 0;
      if (op.isMainEntrance) score += 100;
      if (/^M\.?D/i.test(op.code || '') || /^MAIN/i.test(op.code || '')) score += 75;
      if (r.roomType === 'main_entrance' || r.roomType === 'reception' || /foyer|entry|entrance/i.test(r.name)) score += 45;
      if (r.roomType === 'living_room') score += 20;
      if (ext) score += 35;
      else if (op.pairedRoomId) score -= 40;
      if (op.widthFt >= 3.2) score += 8;

      if (score >= 40 && (!bestCand || score > bestCand.score)) {
        bestCand = { room: r, op, score };
      }
    }
  }

  if (!bestCand) return null;

  const pt = computeOpeningWorldCoords(bestCand.room, bestCand.op);
  // True compass azimuth from building center to door opening
  // Plan coords: +X = Right (Plan East), -Y = Up (Plan North)
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const planAzimuthDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const trueAzimuthDeg = ((planAzimuthDeg - northAngleDeg) % 360 + 360) % 360;

  // Map true perimeter azimuth onto the 32-Pada ring (clockwise starting at NW = 315°):
  // N1..N8 span 315° -> 45° (90° = 8 padas × 11.25° each)
  // E1..E8 span 45° -> 135°
  // S1..S8 span 135° -> 225°
  // W1..W8 span 225° -> 315°
  // For exact perimeter placement when North is cardinal (0/90/180/270), use linear wall fraction for pinpoint accuracy!
  let padaIndex = Math.floor((((trueAzimuthDeg + 45) % 360) / 360) * 32);

  const normNorth = ((northAngleDeg % 360) + 360) % 360;
  if (Math.min(normNorth % 90, 90 - (normNorth % 90)) < 5) {
    // Cardinal orientation: use linear fraction along the building edge rotated by 90° steps
    const dN = Math.abs(pt.y - minY);
    const dE = Math.abs(pt.x - maxX);
    const dS = Math.abs(pt.y - maxY);
    const dW = Math.abs(pt.x - minX);
    const minEdge = Math.min(dN, dE, dS, dW);

    let planFaceIdx = 0; // 0=N, 1=E, 2=S, 3=W
    let frac = 0.5; // 0..1 clockwise along face
    if (minEdge === dN) {
      planFaceIdx = 0;
      frac = Math.max(0, Math.min(0.999, (pt.x - minX) / spanX));
    } else if (minEdge === dE) {
      planFaceIdx = 1;
      frac = Math.max(0, Math.min(0.999, (pt.y - minY) / spanY));
    } else if (minEdge === dS) {
      planFaceIdx = 2;
      frac = Math.max(0, Math.min(0.999, (maxX - pt.x) / spanX));
    } else {
      planFaceIdx = 3;
      frac = Math.max(0, Math.min(0.999, (maxY - pt.y) / spanY));
    }

    const quarterShift = Math.round(normNorth / 90) % 4;
    const trueFaceIdx = (planFaceIdx - quarterShift + 4) % 4;
    const slotInFace = Math.min(7, Math.max(0, Math.floor(frac * 8)));
    padaIndex = trueFaceIdx * 8 + slotInFace;
  }

  const padaObj = ENTRANCE_32_PADAS[Math.max(0, Math.min(31, padaIndex))];
  const mainGateDirection = compassDegToDirection16(trueAzimuthDeg);

  return {
    mainGateDirection,
    mainGatePada: `${padaObj.code} - ${padaObj.name}`,
    padaCode: padaObj.code,
    openingId: bestCand.op.id,
    roomId: bestCand.room.id,
    confidenceNote: `Mapped from ${bestCand.op.code || 'Main Door'} (${bestCand.op.widthFt.toFixed(1)}' wide) on ${bestCand.room.name} ${bestCand.op.wall} wall → ${padaObj.code} (${padaObj.name})`,
  };
}

// ============================================================================
// 6. DEDICATED OPENING SWING (CLOCKWISE vs ANTI-CLOCKWISE), VENTILATION & PADA AUDIT
// ============================================================================

const WALL_BASE_AZIMUTH: Record<'N' | 'E' | 'S' | 'W', number> = {
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

const COMPASS_8_DIRS: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function wallToTrueCompass8(wall: 'N' | 'E' | 'S' | 'W', northAngleDeg: number): Direction8 {
  const trueAz = (((WALL_BASE_AZIMUTH[wall] - northAngleDeg) % 360) + 360) % 360;
  return COMPASS_8_DIRS[Math.round(trueAz / 45) % 8];
}

/**
 * Computes whether a single-leaf door or casement window rotates CLOCKWISE (Pradakshina)
 * or ANTI-CLOCKWISE (Apasavya) in plan view (+X right, +Y down) as it opens from closed to 90° open.
 */
export function computeOpeningSwingRotation(
  wall: 'N' | 'E' | 'S' | 'W',
  swingDir: RoomOpening['swingDir'] | undefined,
  hingeSide: RoomOpening['hingeSide'] | undefined,
  kind: RoomOpening['kind'],
  leafStyle?: OpeningLeafStyle
): OpeningSwingRotation {
  const effectiveStyle: OpeningLeafStyle =
    leafStyle || (kind === 'door' ? 'single' : kind === 'ventilator' ? 'louver' : 'casement');

  if (effectiveStyle === 'fixed') return 'fixed';
  if (effectiveStyle === 'sliding' || effectiveStyle === 'louver' || swingDir === 'sliding') {
    return 'sliding';
  }
  if (effectiveStyle === 'double' || effectiveStyle === 'french' || hingeSide === 'both') {
    return 'double_balanced';
  }

  // Default swing: doors open inward ('in'); casement windows open outward ('out') unless set inward
  const effectiveSwing: 'in' | 'out' =
    swingDir === 'out' ? 'out' : swingDir === 'in' ? 'in' : kind === 'door' ? 'in' : 'out';
  const effectiveHinge: 'left' | 'right' = hingeSide === 'right' ? 'right' : 'left';

  // Unit wall direction from start jamb (x1,y1) -> end jamb (x2,y2) in screen coords (+X right, +Y down)
  // Horizontal walls (N/S): start = left, end = right => (1, 0)
  // Vertical walls (W/E): start = top, end = bottom => (0, 1)
  const isHoriz = wall === 'N' || wall === 'S';
  const wallDx = isHoriz ? 1 : 0;
  const wallDy = isHoriz ? 0 : 1;

  // Inward normal unit vector (pointing into the room)
  const inNx = wall === 'W' ? 1 : wall === 'E' ? -1 : 0;
  const inNy = wall === 'N' ? 1 : wall === 'S' ? -1 : 0;

  // Closed leaf vector (from hinge -> strike jamb)
  const cSign = effectiveHinge === 'left' ? 1 : -1;
  const cx = wallDx * cSign;
  const cy = wallDy * cSign;

  // Open leaf vector (from hinge -> open tip at 90°)
  const sSign = effectiveSwing === 'out' ? -1 : 1;
  const ox = inNx * sSign;
  const oy = inNy * sSign;

  // In screen coords (+X right, +Y down), 2D cross(closed, open) > 0 is strictly CLOCKWISE
  const cross = cx * oy - cy * ox;
  return cross >= 0 ? 'clockwise' : 'anticlockwise';
}

/**
 * Returns the exact `hingeSide` ('left' | 'right') that produces a CLOCKWISE (Pradakshina)
 * 90° opening swing on `wall` for a given `swingDir` ('in' | 'out').
 */
export function getClockwiseHingeSide(
  wall: 'N' | 'E' | 'S' | 'W',
  swingDir: 'in' | 'out'
): 'left' | 'right' {
  const leftRot = computeOpeningSwingRotation(wall, swingDir, 'left', 'door', 'single');
  return leftRot === 'clockwise' ? 'left' : 'right';
}

function computePointPadaInfo(
  pt: { x: number; y: number },
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  northAngleDeg: number
): {
  padaObj: (typeof ENTRANCE_32_PADAS)[number];
  padaIndex: number;
  trueFaceIdx: number;
  planFaceIdx: number;
  slotInFace: number;
} {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;

  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const planAzimuthDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const trueAzimuthDeg = (((planAzimuthDeg - northAngleDeg) % 360) + 360) % 360;

  let padaIndex = Math.floor((((trueAzimuthDeg + 45) % 360) / 360) * 32);
  let trueFaceIdx = Math.floor(padaIndex / 8);
  let slotInFace = padaIndex % 8;

  const dN = Math.abs(pt.y - bounds.minY);
  const dE = Math.abs(pt.x - bounds.maxX);
  const dS = Math.abs(pt.y - bounds.maxY);
  const dW = Math.abs(pt.x - bounds.minX);
  const minEdge = Math.min(dN, dE, dS, dW);

  let planFaceIdx = 0;
  let frac = 0.5;
  if (minEdge === dN) {
    planFaceIdx = 0;
    frac = Math.max(0, Math.min(0.999, (pt.x - bounds.minX) / spanX));
  } else if (minEdge === dE) {
    planFaceIdx = 1;
    frac = Math.max(0, Math.min(0.999, (pt.y - bounds.minY) / spanY));
  } else if (minEdge === dS) {
    planFaceIdx = 2;
    frac = Math.max(0, Math.min(0.999, (bounds.maxX - pt.x) / spanX));
  } else {
    planFaceIdx = 3;
    frac = Math.max(0, Math.min(0.999, (bounds.maxY - pt.y) / spanY));
  }

  const normNorth = ((northAngleDeg % 360) + 360) % 360;
  if (Math.min(normNorth % 90, 90 - (normNorth % 90)) < 5) {
    const quarterShift = Math.round(normNorth / 90) % 4;
    trueFaceIdx = (planFaceIdx - quarterShift + 4) % 4;
    slotInFace = Math.min(7, Math.max(0, Math.floor(frac * 8)));
    padaIndex = trueFaceIdx * 8 + slotInFace;
  }

  const clampedIdx = Math.max(0, Math.min(31, padaIndex));
  return {
    padaObj: ENTRANCE_32_PADAS[clampedIdx],
    padaIndex: clampedIdx,
    trueFaceIdx,
    planFaceIdx,
    slotInFace,
  };
}

/**
 * Runs a comprehensive Vastu & architectural opening audit across every door, window,
 * and ventilator on the active floor:
 *  1. Clockwise (Pradakshina) vs Anti-Clockwise (Apasavya) swing rotation + inward/outward check
 *  2. Ventilation alignment conflicts (fixed glazing, harsh West/SW glare, missing cross-breeze, blocked interior window)
 *  3. Main Entrance 32-Pada alignment & auspicious Pada snap recommendations
 */
export function auditFloorOpeningsVastu(
  floor: FloorPlan,
  northAngleDeg: number,
  siteData?: SiteData
): FloorOpeningVastuAuditReport {
  const rooms = floor.rooms || [];
  if (rooms.length === 0) {
    return {
      score: 100,
      totalOpenings: 0,
      doorCount: 0,
      windowCount: 0,
      clockwiseCount: 0,
      anticlockwiseCount: 0,
      outwardDoorCount: 0,
      ventilationConflictCount: 0,
      padaConflictCount: 0,
      conflictOpeningIds: [],
      items: [],
    };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  const bounds = { minX, minY, maxX, maxY };
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const derivedMain = deriveMainEntrancePadaFromFloor(floor, northAngleDeg);
  const items: OpeningVastuAuditItem[] = [];

  let clockwiseCount = 0;
  let anticlockwiseCount = 0;
  let outwardDoorCount = 0;
  let ventilationConflictCount = 0;
  let padaConflictCount = 0;
  let doorCount = 0;
  let windowCount = 0;
  let mainEntrancePadaSummary: FloorOpeningVastuAuditReport['mainEntrancePadaSummary'];

  for (const room of rooms) {
    const roomOps = room.openings || [];
    const roomWinOps = roomOps.filter((o) => o.kind === 'window' || o.kind === 'ventilator');
    const roomDoorOps = roomOps.filter((o) => o.kind === 'door');
    const winWalls = new Set(roomWinOps.map((o) => o.wall));
    const doorWalls = new Set(roomDoorOps.map((o) => o.wall));

    const hasEastOrNorthWindow = roomWinOps.some((o) => {
      const d = wallToTrueCompass8(o.wall, northAngleDeg);
      return d === 'E' || d === 'N' || d === 'NE';
    });

    const operableWinArea = roomWinOps.reduce((sum, o) => {
      const f =
        o.leafStyle === 'fixed'
          ? 0
          : o.leafStyle === 'sliding'
          ? 0.5
          : o.leafStyle === 'louver'
          ? 0.75
          : 1;
      return sum + (o.widthFt || 4) * (o.heightFt || (o.kind === 'ventilator' ? 1.5 : 4)) * f;
    }, 0);

    const hasCrossBreeze =
      (winWalls.size >= 2 && operableWinArea >= 6) ||
      (winWalls.size >= 1 &&
        operableWinArea >= 4 &&
        Array.from(doorWalls).some((dw) => !winWalls.has(dw)));

    for (const op of roomOps) {
      const isDoor = op.kind === 'door';
      if (isDoor) doorCount++;
      else windowCount++;

      const leafStyle: OpeningLeafStyle =
        op.leafStyle || (isDoor ? 'single' : op.kind === 'ventilator' ? 'louver' : 'casement');
      const swingDir: NonNullable<RoomOpening['swingDir']> =
        op.swingDir || (leafStyle === 'sliding' ? 'sliding' : isDoor ? 'in' : leafStyle === 'casement' ? 'out' : 'none');
      const hingeSide: NonNullable<RoomOpening['hingeSide']> =
        op.hingeSide || (leafStyle === 'double' || leafStyle === 'french' ? 'both' : 'left');

      const pt = computeOpeningWorldCoords(room, op);
      const isExterior =
        !op.pairedRoomId &&
        (Math.abs(pt.y - minY) <= 1.8 ||
          Math.abs(pt.y - maxY) <= 1.8 ||
          Math.abs(pt.x - minX) <= 1.8 ||
          Math.abs(pt.x - maxX) <= 1.8);

      const isMainEntrance =
        Boolean(op.isMainEntrance) ||
        (derivedMain?.openingId === op.id && derivedMain?.roomId === room.id);

      const trueCompassDir = wallToTrueCompass8(op.wall, northAngleDeg);
      const swingRotation = computeOpeningSwingRotation(
        op.wall,
        swingDir,
        hingeSide,
        op.kind,
        leafStyle
      );

      if (swingRotation === 'clockwise' || swingRotation === 'double_balanced') clockwiseCount++;
      if (swingRotation === 'anticlockwise') anticlockwiseCount++;

      const conflicts: OpeningConflictKind[] = [];
      let swingStatus: 'optimal' | 'warning' | 'critical' = 'optimal';
      let swingNote = '';
      let quickFix: OpeningVastuAuditItem['quickFix'];

      // 1. SWING DIRECTION VASTU AUDIT (Clockwise Pradakshina vs Anti-Clockwise Apasavya)
      if (isDoor) {
        const isOutward = swingDir === 'out';
        if (isOutward) {
          outwardDoorCount++;
          conflicts.push('outward_door_swing');
        }
        if (swingRotation === 'anticlockwise') {
          conflicts.push('anticlockwise_swing');
        }

        if (isOutward && swingRotation === 'anticlockwise') {
          swingStatus = isMainEntrance || room.roomType === 'pooja_room' ? 'critical' : 'warning';
          swingNote = isMainEntrance
            ? 'Main door opens outward & anti-clockwise — pushes Prana out (Vastu requires inward clockwise).'
            : 'Opens outward & anti-clockwise — flip to inward clockwise (Pradakshina).';
          quickFix = {
            label: 'Fix Inward Clockwise',
            patch: {
              swingDir: 'in',
              hingeSide: getClockwiseHingeSide(op.wall, 'in'),
            },
          };
        } else if (isOutward) {
          swingStatus = isMainEntrance ? 'critical' : 'warning';
          swingNote = isMainEntrance
            ? 'Main Entrance opens outward — classical Vastu prescribes inward opening to welcome positive flow.'
            : 'Door opens outward into corridor/exterior; prefer inward clockwise leaf.';
          quickFix = {
            label: 'Flip Swing Inward (CW)',
            patch: {
              swingDir: 'in',
              hingeSide:
                leafStyle === 'double' || leafStyle === 'french'
                  ? 'both'
                  : getClockwiseHingeSide(op.wall, 'in'),
            },
          };
        } else if (swingRotation === 'anticlockwise') {
          swingStatus = isMainEntrance || room.roomType === 'pooja_room' ? 'critical' : 'warning';
          swingNote = `Anti-clockwise (Apasavya) inward leaf — flip hinge to ${getClockwiseHingeSide(op.wall, 'in')} jamb for Clockwise (Pradakshina) swing.`;
          quickFix = {
            label: 'Flip Hinge to Clockwise',
            patch: {
              hingeSide: getClockwiseHingeSide(op.wall, 'in'),
            },
          };
        } else if (swingRotation === 'double_balanced') {
          swingNote = 'Balanced inward double-leaf swing (Pradakshina compliant).';
        } else if (swingRotation === 'sliding') {
          swingNote = 'Linear sliding door track (smooth non-obstructive travel).';
        } else {
          swingNote = 'Inward Clockwise (Pradakshina) swing — Vastu optimal.';
        }
      } else {
        // Window / Ventilator swing audit
        if (leafStyle === 'casement') {
          const targetWinSwing: 'in' | 'out' = swingDir === 'in' ? 'in' : 'out';
          if (swingRotation === 'anticlockwise') {
            conflicts.push('anticlockwise_swing');
            swingStatus = 'warning';
            swingNote = `Casement sash swings anti-clockwise — hinge on ${getClockwiseHingeSide(op.wall, targetWinSwing)} jamb for Clockwise opening.`;
            quickFix = {
              label: 'Flip Sash to Clockwise',
              patch: {
                hingeSide: getClockwiseHingeSide(op.wall, targetWinSwing),
              },
            };
          } else {
            swingNote = `Clockwise casement sash (${targetWinSwing === 'out' ? 'outward' : 'inward'}) — smooth Pradakshina airflow.`;
          }
        } else if (leafStyle === 'fixed') {
          swingNote = 'Fixed non-opening glass panel (0% operable sash).';
        } else if (leafStyle === 'sliding') {
          swingNote = 'Horizontal sliding sash (50% max clear airflow aperture).';
        } else {
          swingNote = 'Louvered ventilator blades (75% continuous exhaust).';
        }
      }

      // 2. VENTILATION ALIGNMENT AUDIT
      let ventilationStatus: 'optimal' | 'warning' | 'critical' = 'optimal';
      let ventilationNote = isDoor
        ? op.pairedRoomId
          ? 'Interior circulation link supporting room-to-room cross-flow.'
          : `Exterior ${trueCompassDir} threshold air exchange.`
        : `${trueCompassDir} ${leafStyle} daylight & airflow (${((op.widthFt || 4) * (op.heightFt || 4)).toFixed(0)} ft²).`;

      if (!isDoor) {
        if (!isExterior && op.kind === 'window') {
          conflicts.push('ventilation_interior_blocked');
          ventilationStatus = 'critical';
          ventilationNote = 'Window sits on an interior partition wall rather than an exterior facade — no fresh outdoor intake.';
          ventilationConflictCount++;
        } else if (leafStyle === 'fixed' && operableWinArea < 4) {
          conflicts.push('ventilation_fixed_glazing');
          ventilationStatus = 'critical';
          ventilationNote = 'Fixed non-operable glazing in a low-airflow room — convert to casement for fresh air exchange.';
          ventilationConflictCount++;
          if (!quickFix) {
            quickFix = {
              label: 'Convert to Casement (CW)',
              patch: {
                leafStyle: 'casement',
                swingDir: 'out',
                hingeSide: getClockwiseHingeSide(op.wall, 'out'),
              },
            };
          }
        } else if (
          (trueCompassDir === 'W' || trueCompassDir === 'SW' || trueCompassDir === 'S') &&
          !hasEastOrNorthWindow &&
          (op.widthFt || 4) >= 3.5
        ) {
          conflicts.push('ventilation_harsh_west');
          ventilationStatus = 'warning';
          ventilationNote = `Unbalanced ${trueCompassDir} solar heat aperture without morning East/North glazing — add shading chajja or opposing N/E vent.`;
          ventilationConflictCount++;
        } else if (!hasCrossBreeze && room.roomType !== 'bathroom' && room.roomType !== 'store') {
          conflicts.push('ventilation_no_cross');
          ventilationStatus = 'warning';
          ventilationNote = `Single-sided ${trueCompassDir} airflow — pair with an opposing window or transom for cross-ventilation.`;
          ventilationConflictCount++;
        } else if (trueCompassDir === 'E' || trueCompassDir === 'NE' || trueCompassDir === 'N') {
          ventilationNote = `Auspicious morning/cool ${trueCompassDir} aperture with active cross-breeze.`;
        }
      }

      // 3. MAIN ENTRANCE 32-PADA ALIGNMENT AUDIT
      let padaCode: string | undefined;
      let padaName: string | undefined;
      let padaRating: 'auspicious' | 'neutral' | 'caution' | 'avoid' | undefined;
      let padaNote: string | undefined;
      let recommendedPadaCode: string | undefined;
      let recommendedPadaName: string | undefined;
      let recommendedOffsetFt: number | undefined;

      if (isDoor && (isMainEntrance || isExterior)) {
        const pInfo = computePointPadaInfo(pt, bounds, northAngleDeg);
        padaCode = pInfo.padaObj.code;
        padaName = pInfo.padaObj.name;
        padaRating = pInfo.padaObj.rating;
        padaNote = `${padaCode} (${padaName}) — ${pInfo.padaObj.note}`;

        // Check site config sync mismatch for the primary Main Entrance
        const sitePadaCode = (siteData?.mainGatePada || '').split(/\s+/)[0]?.toUpperCase();
        const matchesSiteConfig = !sitePadaCode || sitePadaCode === padaCode;

        if (isMainEntrance) {
          mainEntrancePadaSummary = {
            padaCode,
            padaName,
            rating: padaRating,
            openingId: op.id,
            roomId: room.id,
            roomName: room.name,
            openingCode: op.code || 'MD',
            note: pInfo.padaObj.note,
            matchesSiteConfig,
          };

          if (padaRating === 'avoid') {
            conflicts.push('pada_avoid');
            padaConflictCount++;
          } else if (padaRating === 'caution') {
            conflicts.push('pada_caution');
            padaConflictCount++;
          }
          if (!matchesSiteConfig) {
            conflicts.push('pada_site_mismatch');
          }

          // Compute nearest auspicious Pada on the same building face & check if door can snap there inside this room
          if (padaRating === 'avoid' || padaRating === 'caution') {
            const facePadas = ENTRANCE_32_PADAS.slice(
              pInfo.trueFaceIdx * 8,
              pInfo.trueFaceIdx * 8 + 8
            );
            let bestSlot = -1;
            let bestDist = Infinity;
            facePadas.forEach((fp, sIdx) => {
              if (fp.rating === 'auspicious') {
                const d = Math.abs(sIdx - pInfo.slotInFace);
                if (d < bestDist) {
                  bestDist = d;
                  bestSlot = sIdx;
                }
              }
            });
            if (bestSlot >= 0) {
              const targetPada = facePadas[bestSlot];
              recommendedPadaCode = targetPada.code;
              recommendedPadaName = targetPada.name;
              const targetFrac = (bestSlot + 0.5) / 8;
              let targetWorldCoord = 0;
              if (pInfo.planFaceIdx === 0) targetWorldCoord = minX + targetFrac * spanX;
              else if (pInfo.planFaceIdx === 1) targetWorldCoord = minY + targetFrac * spanY;
              else if (pInfo.planFaceIdx === 2) targetWorldCoord = maxX - targetFrac * spanX;
              else targetWorldCoord = maxY - targetFrac * spanY;

              const isHorizWall = op.wall === 'N' || op.wall === 'S';
              const roomStart = isHorizWall ? room.x : room.y;
              const roomSpan = isHorizWall ? room.width : room.height;
              const localOff = targetWorldCoord - roomStart;
              const minSafe = (op.widthFt || 3.5) / 2 + 0.3;
              if (localOff >= minSafe && localOff <= roomSpan - minSafe) {
                recommendedOffsetFt = Number(localOff.toFixed(2));
                // Prioritize Pada snap fix on Main Entrance when Pada is 'avoid'
                if (padaRating === 'avoid' || !quickFix) {
                  quickFix = {
                    label: `Snap to ${targetPada.code} (${targetPada.name})`,
                    patch: {
                      offsetFt: recommendedOffsetFt,
                      swingDir: 'in',
                      hingeSide:
                        leafStyle === 'double' || leafStyle === 'french'
                          ? 'both'
                          : getClockwiseHingeSide(op.wall, 'in'),
                    },
                  };
                }
              }
            }
          }
        } else if (padaRating === 'avoid') {
          // Non-main exterior door on an 'avoid' corner Pada gets a gentle caution note
          padaNote = `Secondary exterior door at ${padaCode} (${padaName}) — keep threshold secondary & well-lit.`;
        }
      }

      const overallStatus: 'optimal' | 'warning' | 'critical' =
        swingStatus === 'critical' ||
        ventilationStatus === 'critical' ||
        conflicts.includes('pada_avoid')
          ? 'critical'
          : conflicts.length > 0
          ? 'warning'
          : 'optimal';

      items.push({
        openingId: op.id,
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        code: op.code || (isDoor ? 'D' : op.kind === 'ventilator' ? 'V' : 'W'),
        kind: op.kind,
        leafStyle,
        wall: op.wall,
        trueCompassDir,
        widthFt: op.widthFt || (isDoor ? 3 : 4),
        heightFt: op.heightFt || (isDoor ? 7 : op.kind === 'ventilator' ? 1.5 : 4),
        offsetFt: op.offsetFt,
        isMainEntrance,
        isExterior,
        pairedRoomId: op.pairedRoomId,
        swingDir,
        hingeSide,
        swingRotation,
        swingStatus,
        swingNote,
        padaCode,
        padaName,
        padaRating,
        padaNote,
        recommendedPadaCode,
        recommendedPadaName,
        recommendedOffsetFt,
        ventilationStatus,
        ventilationNote,
        conflicts,
        overallStatus,
        quickFix,
      });
    }
  }

  const conflictItems = items.filter((i) => i.conflicts.length > 0);
  const criticalCount = items.filter((i) => i.overallStatus === 'critical').length;
  const warningCount = items.filter((i) => i.overallStatus === 'warning').length;
  const rawScore =
    items.length === 0
      ? 100
      : Math.round(100 - criticalCount * 14 - warningCount * 6);
  const score = Math.max(20, Math.min(100, rawScore));

  return {
    score,
    totalOpenings: items.length,
    doorCount,
    windowCount,
    clockwiseCount,
    anticlockwiseCount,
    outwardDoorCount,
    ventilationConflictCount,
    padaConflictCount,
    conflictOpeningIds: conflictItems.map((i) => i.openingId),
    mainEntrancePadaSummary,
    items,
  };
}

/**
 * One-click batch correction: flips every anti-clockwise door & casement window
 * (and any outward-opening door) into Clockwise (Pradakshina) alignment while keeping
 * shared interior partition links cleanly synchronized.
 */
export function fixAllFloorOpeningSwingsToClockwise(
  rooms: RoomEntity[]
): { rooms: RoomEntity[]; fixedCount: number } {
  let workingRooms = rooms;
  let fixedCount = 0;
  const handledLinks = new Set<string>();

  for (const r of rooms) {
    for (const op of r.openings || []) {
      if (op.linkedOpeningId && handledLinks.has(op.linkedOpeningId)) continue;
      const isDoor = op.kind === 'door';
      const leafStyle: OpeningLeafStyle =
        op.leafStyle || (isDoor ? 'single' : op.kind === 'ventilator' ? 'louver' : 'casement');

      if (isDoor) {
        const swing = op.swingDir || 'in';
        const rot = computeOpeningSwingRotation(op.wall, swing, op.hingeSide, op.kind, leafStyle);
        if (swing === 'out' || rot === 'anticlockwise') {
          const targetHinge =
            leafStyle === 'double' || leafStyle === 'french'
              ? 'both'
              : getClockwiseHingeSide(op.wall, 'in');
          workingRooms = applyOpeningMutationToRooms(workingRooms, r.id, op.id, {
            swingDir: 'in',
            hingeSide: targetHinge,
          });
          if (op.linkedOpeningId) handledLinks.add(op.linkedOpeningId);
          fixedCount++;
        }
      } else if (leafStyle === 'casement') {
        const swing: 'in' | 'out' = op.swingDir === 'in' ? 'in' : 'out';
        const rot = computeOpeningSwingRotation(op.wall, swing, op.hingeSide, op.kind, leafStyle);
        if (rot === 'anticlockwise') {
          workingRooms = applyOpeningMutationToRooms(workingRooms, r.id, op.id, {
            swingDir: swing,
            hingeSide: getClockwiseHingeSide(op.wall, swing),
          });
          if (op.linkedOpeningId) handledLinks.add(op.linkedOpeningId);
          fixedCount++;
        }
      }
    }
  }

  return { rooms: workingRooms, fixedCount };
}
