import React from 'react';
import {
  CadAxisGrid,
  CadDraftEntity,
  CadHatchEntity,
  CadLineType,
  CadStudioLayer,
  CadSymbolBlockEntity,
  FloorPlan,
  Point2D,
} from '../types/vastu';
import {
  ExtendPreview,
  isLayerVisible,
  OffsetGhostPreview,
  PolarSnapResult,
  TrimPreview,
} from '../engine/cadCommandEngine';
import { computePolygonAreaSqFt, computePolygonPerimeterFt } from '../engine/yqArchEngine';

function dashForLineType(lt?: CadLineType): string | undefined {
  switch (lt) {
    case 'dashed': return '6 4';
    case 'dashdot': return '10 3 2 3';
    case 'center': return '14 3 3 3';
    case 'hidden': return '4 3';
    case 'dotted': return '2 3';
    default: return undefined;
  }
}

export const CadHatchSvgDefs: React.FC = () => (
  <defs>
    <pattern id="st-hatch-brick" width="24" height="12" patternUnits="userSpaceOnUse">
      <rect width="24" height="12" fill="#F6EFEA" fillOpacity="0.45" />
      <path d="M0 0 H24 M0 6 H24 M0 0 V6 M12 0 V6 M6 6 V12 M18 6 V12" stroke="#8B4A38" strokeWidth="0.7" fill="none" />
    </pattern>
    <pattern id="st-hatch-concrete" width="20" height="20" patternUnits="userSpaceOnUse">
      <rect width="20" height="20" fill="#E7EAE8" fillOpacity="0.42" />
      <polygon points="3,4 6,2 7,6" fill="#46504B" opacity="0.65" />
      <polygon points="14,15 17,12 18,17" fill="#46504B" opacity="0.65" />
      <circle cx="14" cy="5" r="0.8" fill="#46504B" />
      <circle cx="6" cy="14" r="0.7" fill="#46504B" />
      <circle cx="10" cy="10" r="0.6" fill="#46504B" />
    </pattern>
    <pattern id="st-hatch-tile_grid" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#38BDF8" fillOpacity="0.06" />
      <path d="M16 0 L0 0 0 16" fill="none" stroke="#64748B" strokeWidth="0.65" />
    </pattern>
    <pattern id="st-hatch-wood_plank" width="28" height="12" patternUnits="userSpaceOnUse">
      <rect width="28" height="12" fill="#B4824E" fillOpacity="0.16" />
      <path d="M0 4 H28 M0 8 H28 M0 12 H28 M9 0 V4 M21 4 V8 M13 8 V12" stroke="#A67642" strokeWidth="0.65" fill="none" />
    </pattern>
    <pattern id="st-hatch-stone" width="26" height="20" patternUnits="userSpaceOnUse">
      <rect width="26" height="20" fill="#94A3B8" fillOpacity="0.1" />
      <path d="M0 0 H26 M0 10 H26 M12 0 V10 M22 0 V10 M5 10 V20 M17 10 V20" stroke="#758496" strokeWidth="0.7" strokeDasharray="6 1.5" fill="none" />
    </pattern>
    <pattern id="st-hatch-grass" width="18" height="18" patternUnits="userSpaceOnUse">
      <rect width="18" height="18" fill="#34D399" fillOpacity="0.14" />
      <path d="M4 12 L5 8 M6 12 L7 9 M12 6 L13 3 M14 6 L15 4 M10 15 L11 12" stroke="#10B981" strokeWidth="0.85" strokeLinecap="round" />
    </pattern>
    <pattern id="st-hatch-water" width="24" height="12" patternUnits="userSpaceOnUse">
      <rect width="24" height="12" fill="#38BDF8" fillOpacity="0.18" />
      <path d="M0 4 Q6 1 12 4 T24 4 M0 10 Q6 7 12 10 T24 10" stroke="#0EA5E9" strokeWidth="0.75" fill="none" />
    </pattern>
    <pattern id="st-hatch-cross_hatch" width="10" height="10" patternUnits="userSpaceOnUse">
      <path d="M0 10 L10 0 M0 0 L10 10" stroke="#64748B" strokeWidth="0.6" opacity="0.6" />
    </pattern>
    <pattern id="st-hatch-glass" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#38BDF8" fillOpacity="0.12" />
      <path d="M-2 14 L14 -2 M4 18 L18 4" stroke="#38BDF8" strokeWidth="0.8" opacity="0.7" />
    </pattern>
    <pattern id="st-hatch-insulation" width="16" height="12" patternUnits="userSpaceOnUse">
      <rect width="16" height="12" fill="#FBBF24" fillOpacity="0.1" />
      <path d="M0 6 C4 0 8 12 12 6 S16 0 16 6" stroke="#D97706" strokeWidth="0.8" fill="none" />
    </pattern>
    <pattern id="st-hatch-solid_poche" width="8" height="8" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill="#1E293B" fillOpacity="0.78" />
    </pattern>
  </defs>
);

function buildRevCloudPath(x1: number, y1: number, x2: number, y2: number): string {
  const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
  const seg = 16;
  const pts: Point2D[] = [];
  for (let x = minX; x < maxX; x += seg) pts.push({ x, y: minY });
  pts.push({ x: maxX, y: minY });
  for (let y = minY; y < maxY; y += seg) pts.push({ x: maxX, y });
  pts.push({ x: maxX, y: maxY });
  for (let x = maxX; x > minX; x -= seg) pts.push({ x, y: maxY });
  pts.push({ x: minX, y: maxY });
  for (let y = maxY; y > minY; y -= seg) pts.push({ x: minX, y });
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i <= pts.length; i++) {
    const p = pts[i % pts.length];
    d += ` A 10 10 0 0 1 ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }
  return d + ' Z';
}

const SymbolGraphic: React.FC<{
  sym: CadSymbolBlockEntity;
  scalePx: number;
  isSelected: boolean;
  darkSheet?: boolean;
}> = ({ sym, scalePx, isSelected, darkSheet }) => {
  const w = sym.widthFt * sym.scale * scalePx;
  const d = sym.depthFt * sym.scale * scalePx;
  const stroke = sym.color || (isSelected ? '#38BDF8' : darkSheet ? '#CBD5E1' : '#241D19');
  const k = sym.kind;

  return (
    <g transform={`translate(${sym.x * scalePx}, ${sym.y * scalePx}) rotate(${sym.rotationDeg || 0})`}>
      <g transform={`scale(${w / 100}, ${d / 100})`}>
        {(k === 'car_sedan' || k === 'car_suv') && (
          <>
            <rect x="-42" y="-46" width="84" height="92" rx="14" fill={darkSheet ? 'rgba(56,189,248,0.1)' : '#FBF7F2'} stroke={stroke} strokeWidth="3.5" />
            <rect x="-32" y={k === 'car_suv' ? -18 : -10} width="64" height={k === 'car_suv' ? 48 : 32} rx="8" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#E3EBE5'} stroke={stroke} strokeWidth="2.5" />
            <line x1="-30" y1={k === 'car_suv' ? -18 : -10} x2="-38" y2="-32" stroke={stroke} strokeWidth="2" />
            <line x1="30" y1={k === 'car_suv' ? -18 : -10} x2="38" y2="-32" stroke={stroke} strokeWidth="2" />
          </>
        )}
        {k === 'bike_two_wheeler' && (
          <>
            <rect x="-18" y="-46" width="36" height="92" rx="16" fill={darkSheet ? 'rgba(56,189,248,0.1)' : '#FBF7F2'} stroke={stroke} strokeWidth="4" />
            <line x1="-34" y1="-22" x2="34" y2="-22" stroke={stroke} strokeWidth="5" strokeLinecap="round" />
          </>
        )}
        {(k === 'tree_canopy' || k === 'tree_palm' || k === 'shrub_cluster') && (
          <>
            <circle cx="0" cy="0" r="44" fill={darkSheet ? 'rgba(52,211,153,0.16)' : '#E2F1E4'} stroke="#34D399" strokeWidth="3" />
            {k === 'tree_palm' ? (
              <path d="M0 -40 L0 40 M-40 0 L40 0 M-28 -28 L28 28 M28 -28 L-28 28" stroke="#34D399" strokeWidth="2.5" />
            ) : (
              <circle cx="0" cy="0" r="30" fill="none" stroke="#34D399" strokeWidth="1.8" strokeDasharray="6 4" />
            )}
            <circle cx="0" cy="0" r="6" fill="#34D399" />
          </>
        )}
        {k === 'north_arrow_classic' && (
          <>
            <circle cx="0" cy="0" r="38" fill="none" stroke={stroke} strokeWidth="3" />
            <polygon points="0,-46 14,16 0,6 -14,16" fill={stroke} />
            <polygon points="0,-46 0,6 14,16" fill="#38BDF8" />
            <text x="0" y="34" textAnchor="middle" fontSize="22" fontWeight="700" fill={stroke} fontFamily="JetBrains Mono, monospace">N</text>
          </>
        )}
        {(k === 'section_tag' || k === 'elevation_pointer') && (
          <>
            <circle cx="0" cy="4" r="30" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke={stroke} strokeWidth="3.5" />
            <polygon points="0,-44 18,-22 -18,-22" fill="#38BDF8" />
            <line x1="-30" y1="4" x2="30" y2="4" stroke={stroke} strokeWidth="2.5" />
            <text x="0" y="0" textAnchor="middle" fontSize="18" fontWeight="700" fill={stroke} fontFamily="JetBrains Mono, monospace">{sym.label || 'A'}</text>
            <text x="0" y="23" textAnchor="middle" fontSize="14" fill={stroke} fontFamily="JetBrains Mono, monospace">A-104</text>
          </>
        )}
        {k === 'level_datum' && (
          <>
            <circle cx="-22" cy="0" r="14" fill="none" stroke={stroke} strokeWidth="3" />
            <path d="M-22 -14 L-22 14 M-36 0 L44 0" stroke={stroke} strokeWidth="3" />
            <path d="M-22 0 A14 14 0 0 1 -8 0 L-22 0 Z" fill={stroke} />
            <text x="16" y="-8" textAnchor="middle" fontSize="16" fontWeight="700" fill={stroke} fontFamily="JetBrains Mono, monospace">{sym.label || "±0'-0\""}</text>
          </>
        )}
        {k === 'slope_arrow' && (
          <>
            <line x1="-44" y1="0" x2="40" y2="0" stroke={stroke} strokeWidth="4" />
            <polyline points="22,-18 42,0 22,18" fill="none" stroke={stroke} strokeWidth="4" />
          </>
        )}
        {k === 'ceiling_height_tag' && (
          <>
            <rect x="-46" y="-26" width="92" height="52" rx="6" fill={darkSheet ? '#0F172A' : '#FBF7F2'} stroke="#818CF8" strokeWidth="3" />
            <text x="0" y="8" textAnchor="middle" fontSize="20" fontWeight="700" fill={darkSheet ? '#C7D2FE' : stroke} fontFamily="JetBrains Mono, monospace">{sym.label || "CH 10'"}</text>
          </>
        )}
        {k === 'sanitary_wc' && (
          <>
            <rect x="-34" y="-44" width="68" height="26" rx="4" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3.5" />
            <ellipse cx="0" cy="12" rx="28" ry="34" fill={darkSheet ? 'rgba(56,189,248,0.16)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="3.5" />
          </>
        )}
        {k === 'sanitary_urinal' && (
          <path d="M-32 -36 H32 V6 Q32 38 0 38 Q-32 38 -32 6 Z" fill={darkSheet ? 'rgba(56,189,248,0.16)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="3.5" />
        )}
        {(k === 'sanitary_basin' || k === 'sanitary_double_basin') && (
          <>
            <rect x="-44" y="-34" width="88" height="68" rx="8" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3.5" />
            {k === 'sanitary_double_basin' ? (
              <>
                <ellipse cx="-20" cy="4" rx="16" ry="18" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
                <ellipse cx="20" cy="4" rx="16" ry="18" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
              </>
            ) : (
              <ellipse cx="0" cy="4" rx="26" ry="20" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
            )}
          </>
        )}
        {k === 'sanitary_bathtub' && (
          <>
            <rect x="-38" y="-46" width="76" height="92" rx="10" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3.5" />
            <rect x="-26" y="-34" width="52" height="68" rx="16" fill={darkSheet ? 'rgba(56,189,248,0.18)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
          </>
        )}
        {k === 'sanitary_shower' && (
          <>
            <rect x="-42" y="-42" width="84" height="84" fill={darkSheet ? 'rgba(56,189,248,0.12)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="3.5" />
            <line x1="-42" y1="-42" x2="42" y2="42" stroke="#38BDF8" strokeWidth="2.2" />
            <line x1="42" y1="-42" x2="-42" y2="42" stroke="#38BDF8" strokeWidth="2.2" />
            <circle cx="0" cy="0" r="8" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3" />
          </>
        )}
        {k === 'sanitary_floor_trap' && (
          <>
            <rect x="-30" y="-30" width="60" height="60" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3.5" />
            <circle cx="0" cy="0" r="18" fill="none" stroke="#38BDF8" strokeWidth="2.5" />
          </>
        )}
        {k === 'kitchen_sink' && (
          <>
            <rect x="-44" y="-34" width="88" height="68" rx="6" fill={darkSheet ? '#0F172A' : '#FFFFFF'} stroke="#38BDF8" strokeWidth="3.5" />
            <rect x="-36" y="-22" width="32" height="44" rx="5" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
            <rect x="4" y="-22" width="32" height="44" rx="5" fill={darkSheet ? 'rgba(56,189,248,0.2)' : '#EEF6F8'} stroke="#38BDF8" strokeWidth="2.5" />
          </>
        )}
        {k === 'kitchen_hob_4' && (
          <>
            <rect x="-44" y="-34" width="88" height="68" rx="4" fill={darkSheet ? '#141B29' : '#FBF7F2'} stroke={stroke} strokeWidth="3.5" />
            <circle cx="-20" cy="-14" r="11" fill="none" stroke="#FB7185" strokeWidth="3" />
            <circle cx="20" cy="-14" r="9" fill="none" stroke="#FB7185" strokeWidth="3" />
            <circle cx="-20" cy="14" r="9" fill="none" stroke="#FB7185" strokeWidth="3" />
            <circle cx="20" cy="14" r="11" fill="none" stroke="#FB7185" strokeWidth="3" />
          </>
        )}
        {(k === 'kitchen_fridge' || k === 'kitchen_washer') && (
          <>
            <rect x="-40" y="-40" width="80" height="80" rx="6" fill={darkSheet ? '#141B29' : '#F2F4F3'} stroke={stroke} strokeWidth="3.5" />
            <text x="0" y="9" textAnchor="middle" fontSize="26" fontWeight="700" fill={stroke} fontFamily="JetBrains Mono, monospace">
              {k === 'kitchen_fridge' ? 'FR' : 'WM'}
            </text>
          </>
        )}
        {k === 'elec_fan' && (
          <>
            <circle cx="0" cy="0" r="9" fill="#FBBF24" />
            <path d="M-4 -9 L-10 -44 L10 -44 L4 -9 Z" fill="rgba(251,191,36,0.2)" stroke="#FBBF24" strokeWidth="2.8" />
            <path d="M8 5 L42 18 L32 34 L3 12 Z" fill="rgba(251,191,36,0.2)" stroke="#FBBF24" strokeWidth="2.8" />
            <path d="M-8 5 L-32 34 L-42 18 L-3 12 Z" fill="rgba(251,191,36,0.2)" stroke="#FBBF24" strokeWidth="2.8" />
          </>
        )}
        {k !== 'elec_fan' && k.startsWith('elec_') && (
          <>
            <circle cx="0" cy="0" r="28" fill={darkSheet ? 'rgba(251,191,36,0.16)' : '#FEF3C7'} stroke={k === 'elec_ac_split' || k === 'elec_wifi' ? '#38BDF8' : '#FBBF24'} strokeWidth="4" />
            <line x1="-18" y1="-18" x2="18" y2="18" stroke={k === 'elec_ac_split' || k === 'elec_wifi' ? '#38BDF8' : '#FBBF24'} strokeWidth="3" />
            <line x1="18" y1="-18" x2="-18" y2="18" stroke={k === 'elec_ac_split' || k === 'elec_wifi' ? '#38BDF8' : '#FBBF24'} strokeWidth="3" />
          </>
        )}
        {(k === 'person_standing' || k === 'person_seated') && (
          <>
            <ellipse cx="0" cy="0" rx="40" ry="18" fill={darkSheet ? 'rgba(129,140,248,0.14)' : '#FBF7F2'} stroke={stroke} strokeWidth="3.5" />
            <circle cx="0" cy="0" r="15" fill={darkSheet ? 'rgba(129,140,248,0.28)' : '#E3EBE5'} stroke={stroke} strokeWidth="3" />
          </>
        )}
      </g>
      {isSelected && (
        <rect
          x={-w / 2 - 4}
          y={-d / 2 - 4}
          width={w + 8}
          height={d + 8}
          fill="rgba(56,189,248,0.08)"
          stroke="#38BDF8"
          strokeWidth="1.6"
          strokeDasharray="4 2"
        />
      )}
    </g>
  );
};

interface CadDraftingSvgLayerProps {
  floor: FloorPlan;
  scalePx: number;
  layers: CadStudioLayer[];
  selectedDraftIds: string[];
  selectedSymbolIds: string[];
  onClickDraftEntity?: (d: CadDraftEntity, e: React.MouseEvent) => void;
  onClickSymbolEntity?: (s: CadSymbolBlockEntity, e: React.MouseEvent) => void;
  trimPreview?: TrimPreview | null;
  extendPreview?: ExtendPreview | null;
  offsetPreview?: OffsetGhostPreview | null;
  polarRay?: PolarSnapResult | null;
  polarOrigin?: Point2D | null;
  aaPolyPts?: Point2D[];
  healedJunctionPts?: Point2D[];
  draftPreviewPts?: Point2D[];
  activeCommandId?: string | null;
  cursorPt?: Point2D | null;
  dynInputEnabled?: boolean;
  darkSheet?: boolean;
}

export const CadDraftingSvgLayer: React.FC<CadDraftingSvgLayerProps> = ({
  floor,
  scalePx,
  layers,
  selectedDraftIds,
  selectedSymbolIds,
  onClickDraftEntity,
  onClickSymbolEntity,
  trimPreview,
  extendPreview,
  offsetPreview,
  polarRay,
  polarOrigin,
  aaPolyPts = [],
  healedJunctionPts = [],
  draftPreviewPts = [],
  activeCommandId,
  cursorPt,
  dynInputEnabled,
  darkSheet,
}) => {
  const axisGrid: CadAxisGrid | undefined = floor.axisGrid;
  const hatches: CadHatchEntity[] = floor.hatches || [];
  const drafts: CadDraftEntity[] = floor.draftEntities || [];
  const symbols: CadSymbolBlockEntity[] = floor.symbolBlocks || [];

  const gridStroke = darkSheet ? '#F472B6' : '#B4534B';
  const defaultDraftStroke = darkSheet ? '#E2E8F0' : '#0F172A';
  const dimAccent = darkSheet ? '#7DD3FC' : '#8A4A35';

  const liveAaPts = aaPolyPts.length > 0 && cursorPt ? [...aaPolyPts, cursorPt] : aaPolyPts;
  const liveAaArea = liveAaPts.length >= 3 ? computePolygonAreaSqFt(liveAaPts) : 0;
  const liveAaPerim = liveAaPts.length >= 2 ? computePolygonPerimeterFt(liveAaPts) : 0;

  return (
    <g className="cad-yqarch-svg-layer">
      {/* 1. Hatches (under walls & furniture) */}
      {isLayerVisible(layers, 'A-HATCH') &&
        hatches.map((h) => {
          if (!isLayerVisible(layers, h.layerId) || h.polygon.length < 3) return null;
          const ptsStr = h.polygon.map((p) => `${(p.x * scalePx).toFixed(1)},${(p.y * scalePx).toFixed(1)}`).join(' ');
          return (
            <polygon
              key={h.id}
              points={ptsStr}
              fill={`url(#st-hatch-${h.pattern})`}
              fillOpacity={h.opacity ?? 0.85}
              stroke={h.color || '#64748B'}
              strokeWidth="0.6"
              pointerEvents="none"
            />
          );
        })}

      {/* 2. YQArch Structural Axis Grid Bubbles & Centerlines */}
      {axisGrid?.enabled && isLayerVisible(layers, 'A-GRID') && (
        <g pointerEvents="none">
          {axisGrid.xAxes.map((ax) => {
            const x = ax.coordFt * scalePx;
            const yTop = -(axisGrid.extensionFt || 4) * scalePx;
            const yBot = (floor.heightFt + (axisGrid.extensionFt || 4)) * scalePx;
            const r = (axisGrid.bubbleRadiusFt || 1.3) * scalePx;
            return (
              <g key={ax.id}>
                <line x1={x} y1={yTop + r} x2={x} y2={yBot - r} stroke={gridStroke} strokeWidth="0.9" strokeOpacity="0.65" strokeDasharray="10 3 2 3" />
                <circle cx={x} cy={yTop} r={r} fill={darkSheet ? '#0B1018' : '#FFFFFF'} stroke={gridStroke} strokeWidth="1.2" />
                <text x={x} y={yTop + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={gridStroke} fontFamily="JetBrains Mono, monospace">
                  {ax.label}
                </text>
              </g>
            );
          })}
          {axisGrid.yAxes.map((ay) => {
            const y = ay.coordFt * scalePx;
            const xL = -(axisGrid.extensionFt || 4) * scalePx;
            const xR = (floor.widthFt + (axisGrid.extensionFt || 4)) * scalePx;
            const r = (axisGrid.bubbleRadiusFt || 1.3) * scalePx;
            return (
              <g key={ay.id}>
                <line x1={xL + r} y1={y} x2={xR - r} y2={y} stroke={gridStroke} strokeWidth="0.9" strokeOpacity="0.65" strokeDasharray="10 3 2 3" />
                <circle cx={xL} cy={y} r={r} fill={darkSheet ? '#0B1018' : '#FFFFFF'} stroke={gridStroke} strokeWidth="1.2" />
                <text x={xL} y={y + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={gridStroke} fontFamily="JetBrains Mono, monospace">
                  {ay.label}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* 3. Freeform AutoCAD Draft Entities */}
      {drafts.map((d) => {
        if (!isLayerVisible(layers, d.layerId)) return null;
        const isSel = selectedDraftIds.includes(d.id);
        const layerObj = layers.find((l) => l.id === d.layerId);
        const stroke = isSel ? '#38BDF8' : d.color || (darkSheet ? '#CBD5E1' : layerObj?.color || defaultDraftStroke);
        const sw = isSel ? 2.5 : Math.max(0.85, (d.lineweightMm || layerObj?.lineweightMm || 0.18) * 6.5);
        const dash = dashForLineType(d.lineType || layerObj?.lineType);
        const onClick = (e: React.MouseEvent) => onClickDraftEntity?.(d, e);

        if (d.kind === 'line' && d.points.length >= 2) {
          return (
            <line
              key={d.id}
              x1={d.points[0].x * scalePx}
              y1={d.points[0].y * scalePx}
              x2={d.points[1].x * scalePx}
              y2={d.points[1].y * scalePx}
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={dash}
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if ((d.kind === 'polyline' || d.kind === 'spline') && d.points.length >= 2) {
          const ptsStr = d.points.map((p) => `${(p.x * scalePx).toFixed(1)},${(p.y * scalePx).toFixed(1)}`).join(' ');
          return d.closed ? (
            <polygon key={d.id} points={ptsStr} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} className="cursor-pointer" onClick={onClick} />
          ) : (
            <polyline key={d.id} points={ptsStr} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray={dash} className="cursor-pointer" onClick={onClick} />
          );
        }
        if (d.kind === 'rect' && d.points.length >= 2) {
          const [a, b] = d.points;
          return (
            <rect
              key={d.id}
              x={Math.min(a.x, b.x) * scalePx}
              y={Math.min(a.y, b.y) * scalePx}
              width={Math.abs(b.x - a.x) * scalePx}
              height={Math.abs(b.y - a.y) * scalePx}
              fill="none"
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={dash}
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'wipeout' && d.points.length >= 2) {
          const [a, b] = d.points;
          return (
            <rect
              key={d.id}
              x={Math.min(a.x, b.x) * scalePx}
              y={Math.min(a.y, b.y) * scalePx}
              width={Math.abs(b.x - a.x) * scalePx}
              height={Math.abs(b.y - a.y) * scalePx}
              fill={darkSheet ? '#080C13' : '#FFFFFF'}
              stroke={isSel ? '#38BDF8' : 'none'}
              strokeDasharray="3 2"
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'revcloud' && d.points.length >= 2) {
          return (
            <path
              key={d.id}
              d={buildRevCloudPath(d.points[0].x * scalePx, d.points[0].y * scalePx, d.points[1].x * scalePx, d.points[1].y * scalePx)}
              fill="rgba(244,63,94,0.08)"
              stroke="#FB7185"
              strokeWidth="1.4"
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'circle' && d.points[0] && d.radiusFt) {
          return (
            <circle
              key={d.id}
              cx={d.points[0].x * scalePx}
              cy={d.points[0].y * scalePx}
              r={d.radiusFt * scalePx}
              fill="none"
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={dash}
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'ellipse' && d.points[0] && d.radiusFt && d.radiusYFt) {
          return (
            <ellipse
              key={d.id}
              cx={d.points[0].x * scalePx}
              cy={d.points[0].y * scalePx}
              rx={d.radiusFt * scalePx}
              ry={d.radiusYFt * scalePx}
              fill="none"
              stroke={stroke}
              strokeWidth={sw}
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'xline' && d.points.length >= 2) {
          const [a, b] = d.points;
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len, uy = dy / len;
          return (
            <line
              key={d.id}
              x1={(a.x - ux * 120) * scalePx}
              y1={(a.y - uy * 120) * scalePx}
              x2={(a.x + ux * 120) * scalePx}
              y2={(a.y + uy * 120) * scalePx}
              stroke="#818CF8"
              strokeWidth="0.9"
              strokeOpacity="0.65"
              strokeDasharray="6 4"
              className="cursor-pointer"
              onClick={onClick}
            />
          );
        }
        if (d.kind === 'point' && d.points[0]) {
          const x = d.points[0].x * scalePx, y = d.points[0].y * scalePx;
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <line x1={x - 5} y1={y} x2={x + 5} y2={y} stroke={stroke} strokeWidth="1.2" />
              <line x1={x} y1={y - 5} x2={x} y2={y + 5} stroke={stroke} strokeWidth="1.2" />
              <circle cx={x} cy={y} r="2.2" fill="#38BDF8" />
            </g>
          );
        }
        if (d.kind === 'leader' && d.points.length >= 2) {
          const [a, b] = d.points;
          const ax = a.x * scalePx, ay = a.y * scalePx, bx = b.x * scalePx, by = b.y * scalePx;
          const dir = bx >= ax ? 1 : -1;
          const shelfX = bx + dir * 24;
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <polyline points={`${ax},${ay} ${bx},${by} ${shelfX},${by}`} fill="none" stroke={isSel ? '#38BDF8' : dimAccent} strokeWidth="1.3" />
              <circle cx={ax} cy={ay} r="2.6" fill={dimAccent} />
              <text
                x={shelfX + dir * 5}
                y={by + 3}
                textAnchor={dir > 0 ? 'start' : 'end'}
                fontSize="8.5"
                fontWeight="600"
                fill={darkSheet ? '#E0F2FE' : '#0F172A'}
                fontFamily="JetBrains Mono, monospace"
              >
                {d.text || 'CALLOUT'}
              </text>
            </g>
          );
        }
        if (d.kind === 'dim_radius' && d.points.length >= 2) {
          const [c, p] = d.points;
          const cx = c.x * scalePx, cy = c.y * scalePx, px = p.x * scalePx, py = p.y * scalePx;
          const rVal = d.radiusFt || Math.hypot(p.x - c.x, p.y - c.y);
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <line x1={cx} y1={cy} x2={px} y2={py} stroke={dimAccent} strokeWidth="1.1" />
              <circle cx={cx} cy={cy} r="2" fill={dimAccent} />
              <text x={(cx + px) / 2} y={(cy + py) / 2 - 4} textAnchor="middle" fontSize="8" fontWeight="700" fill={dimAccent} fontFamily="JetBrains Mono, monospace">
                {d.dimValueText || `R${rVal.toFixed(1)}'`}
              </text>
            </g>
          );
        }
        if (d.kind === 'dim_angular' && d.points.length >= 3) {
          const [v, p1, p2] = d.points;
          const vx = v.x * scalePx, vy = v.y * scalePx;
          const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
          const a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
          let deg = ((a2 - a1) * 180) / Math.PI;
          deg = ((deg + 540) % 360) - 180;
          const rArc = 26;
          const sx = vx + Math.cos(a1) * rArc, sy = vy + Math.sin(a1) * rArc;
          const ex = vx + Math.cos(a2) * rArc, ey = vy + Math.sin(a2) * rArc;
          const sweep = deg >= 0 ? 1 : 0;
          const midA = a1 + ((deg * Math.PI) / 180) * 0.5;
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <line x1={vx} y1={vy} x2={p1.x * scalePx} y2={p1.y * scalePx} stroke={dimAccent} strokeWidth="0.9" strokeDasharray="3 2" />
              <line x1={vx} y1={vy} x2={p2.x * scalePx} y2={p2.y * scalePx} stroke={dimAccent} strokeWidth="0.9" strokeDasharray="3 2" />
              <path d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${rArc} ${rArc} 0 0 ${sweep} ${ex.toFixed(1)} ${ey.toFixed(1)}`} fill="none" stroke={dimAccent} strokeWidth="1.2" />
              <text x={vx + Math.cos(midA) * (rArc + 12)} y={vy + Math.sin(midA) * (rArc + 12)} textAnchor="middle" fontSize="8" fontWeight="700" fill={dimAccent} fontFamily="JetBrains Mono, monospace">
                {Math.abs(deg).toFixed(1)}°
              </text>
            </g>
          );
        }
        if ((d.kind === 'dim_linear' || d.kind === 'dim_aligned') && d.points.length >= 2) {
          const [a, b] = d.points;
          const ax = a.x * scalePx, ay = a.y * scalePx, bx = b.x * scalePx, by = b.y * scalePx;
          const mx = (ax + bx) / 2, my = (ay + by) / 2;
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <line x1={ax} y1={ay} x2={bx} y2={by} stroke={dimAccent} strokeWidth="1.05" />
              <line x1={ax - 3} y1={ay + 3} x2={ax + 3} y2={ay - 3} stroke={dimAccent} strokeWidth="1.3" />
              <line x1={bx - 3} y1={by + 3} x2={bx + 3} y2={by - 3} stroke={dimAccent} strokeWidth="1.3" />
              <rect x={mx - 19} y={my - 7} width={38} height={11.5} rx={2.5} fill={darkSheet ? '#080C13' : '#FFFFFF'} fillOpacity="0.9" />
              <text x={mx} y={my + 1.5} textAnchor="middle" fontSize="8" fontWeight="600" fill={dimAccent} fontFamily="JetBrains Mono, monospace">
                {d.dimValueText || `${dist.toFixed(1)}'`}
              </text>
            </g>
          );
        }
        if (d.kind === 'text' && d.points[0] && d.text) {
          return (
            <text
              key={d.id}
              x={d.points[0].x * scalePx}
              y={d.points[0].y * scalePx}
              textAnchor="middle"
              fontSize={(d.textHeightFt || 0.78) * scalePx * 0.9}
              fontWeight="600"
              fill={isSel ? '#38BDF8' : d.color || (darkSheet ? '#7DD3FC' : '#1E293B')}
              fontFamily="JetBrains Mono, monospace"
              className="cursor-pointer"
              onClick={onClick}
            >
              {d.text}
            </text>
          );
        }
        if (d.kind === 'datum' && d.points[0]) {
          const x = d.points[0].x * scalePx, y = d.points[0].y * scalePx;
          return (
            <g key={d.id} className="cursor-pointer" onClick={onClick}>
              <circle cx={x} cy={y} r="6" fill="none" stroke="#34D399" strokeWidth="1.3" />
              <line x1={x - 9} y1={y} x2={x + 30} y2={y} stroke="#34D399" strokeWidth="1.2" />
              <text x={x + 12} y={y - 3} fontSize="8.5" fontWeight="700" fill="#34D399" fontFamily="JetBrains Mono, monospace">
                {d.text || "±0'-0\""}
              </text>
            </g>
          );
        }
        return null;
      })}

      {/* 4. Smart Symbol Blocks (YQ) */}
      {symbols.map((s) => {
        if (!isLayerVisible(layers, s.layerId)) return null;
        return (
          <g
            key={s.id}
            className="cursor-pointer"
            onClick={(e) => onClickSymbolEntity?.(s, e)}
          >
            <SymbolGraphic
              sym={s}
              scalePx={scalePx}
              isSelected={selectedSymbolIds.includes(s.id)}
              darkSheet={darkSheet}
            />
          </g>
        );
      })}

      {/* 5. Healed L/T/X Wall Junction Nodes */}
      {healedJunctionPts.map((pt, idx) => (
        <g key={`junc_${idx}`} pointerEvents="none" transform={`translate(${pt.x * scalePx}, ${pt.y * scalePx})`}>
          <rect x="-3.2" y="-3.2" width="6.4" height="6.4" transform="rotate(45)" fill="#34D399" fillOpacity="0.88" stroke="#061018" strokeWidth="0.9" />
        </g>
      ))}

      {/* 6. Live Polar Tracking Ray (F10) */}
      {polarRay && polarOrigin && (
        <g pointerEvents="none">
          <line
            x1={polarOrigin.x * scalePx}
            y1={polarOrigin.y * scalePx}
            x2={polarRay.rayEnd.x * scalePx}
            y2={polarRay.rayEnd.y * scalePx}
            stroke="#34D399"
            strokeWidth="1.1"
            strokeDasharray="6 4"
            strokeOpacity="0.85"
          />
          <text
            x={polarRay.snapped.x * scalePx + 10}
            y={polarRay.snapped.y * scalePx + 14}
            fontSize="8.5"
            fontWeight="700"
            fill="#34D399"
            fontFamily="JetBrains Mono, monospace"
          >
            ∠{polarRay.angleDeg}° · {polarRay.distFt}′
          </text>
        </g>
      )}

      {/* 7. Live Offset Ghost Preview (O) */}
      {offsetPreview && offsetPreview.kind === 'line' && offsetPreview.p1 && offsetPreview.p2 && (
        <line
          x1={offsetPreview.p1.x * scalePx}
          y1={offsetPreview.p1.y * scalePx}
          x2={offsetPreview.p2.x * scalePx}
          y2={offsetPreview.p2.y * scalePx}
          stroke="#38BDF8"
          strokeWidth="2.6"
          strokeDasharray="6 3"
          pointerEvents="none"
        />
      )}
      {offsetPreview && offsetPreview.kind === 'circle' && offsetPreview.center && offsetPreview.radiusFt && (
        <circle
          cx={offsetPreview.center.x * scalePx}
          cy={offsetPreview.center.y * scalePx}
          r={offsetPreview.radiusFt * scalePx}
          fill="none"
          stroke="#38BDF8"
          strokeWidth="2.2"
          strokeDasharray="6 3"
          pointerEvents="none"
        />
      )}
      {offsetPreview && offsetPreview.kind === 'rect' && offsetPreview.p1 && offsetPreview.p2 && (
        <rect
          x={Math.min(offsetPreview.p1.x, offsetPreview.p2.x) * scalePx}
          y={Math.min(offsetPreview.p1.y, offsetPreview.p2.y) * scalePx}
          width={Math.abs(offsetPreview.p2.x - offsetPreview.p1.x) * scalePx}
          height={Math.abs(offsetPreview.p2.y - offsetPreview.p1.y) * scalePx}
          fill="rgba(56,189,248,0.08)"
          stroke="#38BDF8"
          strokeWidth="2.2"
          strokeDasharray="6 3"
          pointerEvents="none"
        />
      )}

      {/* 8. Live Trim / Extend Previews */}
      {trimPreview && (
        <line
          x1={trimPreview.removeStart.x * scalePx}
          y1={trimPreview.removeStart.y * scalePx}
          x2={trimPreview.removeEnd.x * scalePx}
          y2={trimPreview.removeEnd.y * scalePx}
          stroke="#FB7185"
          strokeWidth="4.2"
          strokeDasharray="6 3"
          pointerEvents="none"
        />
      )}
      {extendPreview && (
        <line
          x1={extendPreview.fromPt.x * scalePx}
          y1={extendPreview.fromPt.y * scalePx}
          x2={extendPreview.toPt.x * scalePx}
          y2={extendPreview.toPt.y * scalePx}
          stroke="#34D399"
          strokeWidth="3.2"
          strokeDasharray="6 3"
          pointerEvents="none"
        />
      )}

      {/* 9. Live Multi-Point AA Polygon Area Overlay */}
      {liveAaPts.length >= 2 && (
        <g pointerEvents="none">
          <polygon
            points={liveAaPts.map((p) => `${(p.x * scalePx).toFixed(1)},${(p.y * scalePx).toFixed(1)}`).join(' ')}
            fill="rgba(52,211,153,0.16)"
            stroke="#34D399"
            strokeWidth="1.6"
            strokeDasharray="5 3"
          />
          {aaPolyPts.map((p, i) => (
            <circle key={i} cx={p.x * scalePx} cy={p.y * scalePx} r="3" fill="#34D399" />
          ))}
          {liveAaArea > 0 && (
            <g transform={`translate(${(liveAaPts.reduce((s, p) => s + p.x, 0) / liveAaPts.length) * scalePx}, ${(liveAaPts.reduce((s, p) => s + p.y, 0) / liveAaPts.length) * scalePx})`}>
              <rect x="-56" y="-14" width="112" height="24" rx="4" fill="#070B12" fillOpacity="0.92" stroke="#34D399" strokeWidth="1" />
              <text x="0" y="2" textAnchor="middle" fontSize="9" fontWeight="700" fill="#6EE7B7" fontFamily="JetBrains Mono, monospace">
                {liveAaArea} sf · P {liveAaPerim}′
              </text>
            </g>
          )}
        </g>
      )}

      {/* 10. Active Draw Rubber-Band Previews with Live Dimension Readouts */}
      {draftPreviewPts.length >= 2 &&
        (activeCommandId === 'L' ||
          activeCommandId === 'PL' ||
          activeCommandId === 'DLI' ||
          activeCommandId === 'DAL' ||
          activeCommandId === 'LE' ||
          activeCommandId === 'XL' ||
          activeCommandId === 'DI') && (
          <g pointerEvents="none">
            <polyline
              points={draftPreviewPts.map((p) => `${(p.x * scalePx).toFixed(1)},${(p.y * scalePx).toFixed(1)}`).join(' ')}
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.8"
              strokeDasharray="5 3"
            />
            {(() => {
              const a = draftPreviewPts[draftPreviewPts.length - 2];
              const b = draftPreviewPts[draftPreviewPts.length - 1];
              const dist = Math.hypot(b.x - a.x, b.y - a.y);
              if (dist < 0.2) return null;
              return (
                <text
                  x={((a.x + b.x) / 2) * scalePx}
                  y={((a.y + b.y) / 2) * scalePx - 6}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="700"
                  fill="#7DD3FC"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {dist.toFixed(1)}′
                </text>
              );
            })()}
          </g>
        )}
      {draftPreviewPts.length >= 2 && (activeCommandId === 'REC' || activeCommandId === 'WIPE' || activeCommandId === 'REVCLOUD') && (
        <g pointerEvents="none">
          <rect
            x={Math.min(draftPreviewPts[0].x, draftPreviewPts[1].x) * scalePx}
            y={Math.min(draftPreviewPts[0].y, draftPreviewPts[1].y) * scalePx}
            width={Math.abs(draftPreviewPts[1].x - draftPreviewPts[0].x) * scalePx}
            height={Math.abs(draftPreviewPts[1].y - draftPreviewPts[0].y) * scalePx}
            fill="#38BDF8"
            fillOpacity="0.1"
            stroke="#38BDF8"
            strokeWidth="1.6"
            strokeDasharray="5 3"
          />
          <text
            x={((draftPreviewPts[0].x + draftPreviewPts[1].x) / 2) * scalePx}
            y={((draftPreviewPts[0].y + draftPreviewPts[1].y) / 2) * scalePx + 3}
            textAnchor="middle"
            fontSize="9"
            fontWeight="700"
            fill="#7DD3FC"
            fontFamily="JetBrains Mono, monospace"
          >
            {Math.abs(draftPreviewPts[1].x - draftPreviewPts[0].x).toFixed(1)}′ × {Math.abs(draftPreviewPts[1].y - draftPreviewPts[0].y).toFixed(1)}′
          </text>
        </g>
      )}
      {draftPreviewPts.length >= 2 && (activeCommandId === 'C' || activeCommandId === 'POL') && (
        <g pointerEvents="none">
          <circle
            cx={draftPreviewPts[0].x * scalePx}
            cy={draftPreviewPts[0].y * scalePx}
            r={Math.hypot(draftPreviewPts[1].x - draftPreviewPts[0].x, draftPreviewPts[1].y - draftPreviewPts[0].y) * scalePx}
            fill="#38BDF8"
            fillOpacity="0.08"
            stroke="#38BDF8"
            strokeWidth="1.6"
            strokeDasharray="5 3"
          />
          <text
            x={draftPreviewPts[0].x * scalePx}
            y={draftPreviewPts[0].y * scalePx - 6}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill="#7DD3FC"
            fontFamily="JetBrains Mono, monospace"
          >
            R {Math.hypot(draftPreviewPts[1].x - draftPreviewPts[0].x, draftPreviewPts[1].y - draftPreviewPts[0].y).toFixed(1)}′
          </text>
        </g>
      )}

      {/* 11. Dynamic Cursor Readout (DYN) */}
      {dynInputEnabled && activeCommandId && cursorPt && (
        <g pointerEvents="none" transform={`translate(${cursorPt.x * scalePx + 14}, ${cursorPt.y * scalePx - 12})`}>
          <rect x="0" y="-12" width="128" height="18" rx="4" fill="#070B12" fillOpacity="0.94" stroke="#38BDF8" strokeWidth="0.95" />
          <text x="6" y="0.5" fontSize="8.8" fontWeight="600" fill="#7DD3FC" fontFamily="JetBrains Mono, monospace">
            {activeCommandId} · {cursorPt.x.toFixed(1)}, {cursorPt.y.toFixed(1)}′
          </text>
        </g>
      )}
    </g>
  );
};
