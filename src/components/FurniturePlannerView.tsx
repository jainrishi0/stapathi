import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  Eye,
  FileText,
  GitCompareArrows,
  GripVertical,
  Layers,
  LayoutGrid,
  Lock,
  Magnet,
  Maximize2,
  Move,
  Package,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Wand2,
  Wrench,
} from 'lucide-react';
import {
  FURNITURE_LIBRARY,
  FurnitureCatalogItem,
  VASTU_FURNITURE_SUITES,
  VastuFurnitureSuite,
} from '../data/vastuKnowledge';
import {
  applyAllFloorFurnitureFixes,
  applyAllRoomFurnitureFixes,
  applySingleFurnitureFix,
  auditFloorFurniture,
  auditRoomFurniture,
  clampBlockInsideRoom,
  clearSpatialDiagnosticEvents,
  computeFloorCadSpatialSyncReport,
  DroppedPlacementResolution,
  getDoorSwingBox,
  getLiveBlockDirections,
  getRoomWallCompassLabels,
  getSpatialDiagnosticEvents,
  resolveDroppedBlockPlacement,
  resolveDroppedSuitePlacement,
  revertRoomFurnitureToOriginal,
  SpatialDiagnosticEvent,
  SpatialDiagnosticSource,
  subscribeSpatialDiagnosticEvents,
  syncFurnitureCadLayer,
} from '../engine/furnitureAuditEngine';
import {
  exportFloorPlanToDxf,
  exportFloorPlanToSvg,
  getBrahmasthanBox,
  getFloorBounds,
  hasCorruptedMultiViewRooms,
  repairMultiViewCadFloor,
} from '../engine/geometryEngine';
import { generateThreeFurnitureVariants } from '../engine/vastuAnalysisEngine';
import {
  computeFloorFurnitureMetrics,
  solveNonStructuralFurnitureLayout,
} from '../engine/furnitureIntelligenceEngine';
import {
  ArchitecturalClearanceZone,
  computeFurnitureOpeningClearances,
  resolveFloorArchitecture,
} from '../engine/architecturalFloorResolver';
import {
  CadVectorPrimitive,
  FurnitureAuditItem,
  FurnitureAuditSeverity,
  FurnitureBlock,
  NavSectionId,
  RoomEntity,
  VastuProject,
} from '../types/vastu';
import {
  ArchitecturalOpeningsSvg,
  ArchitecturalWallsAndStructureSvg,
} from './ArchitecturalPlanSvgLayers';

interface FurniturePlannerViewProps {
  project: VastuProject;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate?: (section: NavSectionId) => void;
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null) => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

type VariantKey = 'vastu_priority' | 'balanced' | 'max_function';
type CanvasDisplayMode = 'current' | 'diff' | 'fixed_preview';

interface ActiveLibraryDrag {
  kind: 'block' | 'suite';
  item?: FurnitureCatalogItem;
  suite?: VastuFurnitureSuite;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  active: boolean;
  manualRotationDeg: number;
  hoveredCanvas: 'whole_floor' | 'single_room' | null;
  hoveredRoomId: string | null;
  dropXFt?: number;
  dropYFt?: number;
  resolution: DroppedPlacementResolution | null;
}

function severityColors(severity?: FurnitureAuditSeverity, isSelected?: boolean) {
  if (severity === 'critical') {
    return {
      fill: '#FEF2F2',
      stroke: isSelected ? '#991B1B' : '#B42318',
      accent: '#B42318',
      text: '#7F1D1D',
    };
  }
  if (severity === 'needs_change') {
    return {
      fill: '#FFF7ED',
      stroke: isSelected ? '#9A3412' : '#B45309',
      accent: '#B45309',
      text: '#7C2D12',
    };
  }
  return {
    fill: isSelected ? '#EBD8CC' : '#F3F1EB',
    stroke: isSelected ? '#A64E35' : '#4E5752',
    accent: '#A64E35',
    text: '#231C18',
  };
}

function diagnosticCadLayerColor(layer: string): { stroke: string; dash?: string; width: number } {
  const upper = (layer || '').toUpperCase();
  if (upper === 'I-FURN-VASTU') {
    return { stroke: '#7C3AED', dash: '3 2', width: 1.35 };
  }
  if (upper.startsWith('STHAPATI_') || upper === 'V-REMEDY-ANNO') {
    return { stroke: '#9E533B', dash: '4 2', width: 1.25 };
  }
  if (/^(P-|M-|E-|HVAC|PLUMB|ELEC|SAN)/i.test(upper)) {
    return { stroke: '#0891B2', width: 1.1 };
  }
  return { stroke: '#2563EB', width: 1.05 };
}

function renderDiagnosticCadPrimitives(
  primitives: CadVectorPrimitive[],
  tx: (x: number) => number,
  ty: (y: number) => number,
  scalePx: number,
  keyPrefix: string
) {
  return primitives.map((prim, idx) => {
    const style = diagnosticCadLayerColor(prim.layer);
    if (prim.kind === 'line' && prim.pts && prim.pts.length >= 2) {
      return (
        <line
          key={`${keyPrefix}_${idx}`}
          x1={tx(prim.pts[0].x)}
          y1={ty(prim.pts[0].y)}
          x2={tx(prim.pts[1].x)}
          y2={ty(prim.pts[1].y)}
          stroke={style.stroke}
          strokeWidth={style.width}
          strokeDasharray={style.dash}
          strokeOpacity={0.78}
        />
      );
    }
    if (prim.kind === 'polyline' && prim.pts && prim.pts.length >= 2) {
      const pStr = prim.pts.map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`).join(' ');
      return prim.closed ? (
        <polygon
          key={`${keyPrefix}_${idx}`}
          points={pStr}
          fill={prim.layer === 'I-FURN-VASTU' ? '#7C3AED' : 'none'}
          fillOpacity={prim.layer === 'I-FURN-VASTU' ? 0.08 : 0}
          stroke={style.stroke}
          strokeWidth={style.width}
          strokeDasharray={style.dash}
          strokeOpacity={0.82}
        />
      ) : (
        <polyline
          key={`${keyPrefix}_${idx}`}
          points={pStr}
          fill="none"
          stroke={style.stroke}
          strokeWidth={style.width}
          strokeDasharray={style.dash}
          strokeOpacity={0.78}
        />
      );
    }
    if (prim.kind === 'circle' && prim.cx !== undefined && prim.cy !== undefined && prim.r !== undefined) {
      return (
        <circle
          key={`${keyPrefix}_${idx}`}
          cx={tx(prim.cx)}
          cy={ty(prim.cy)}
          r={Math.max(1.5, prim.r * scalePx)}
          fill="none"
          stroke={style.stroke}
          strokeWidth={style.width}
          strokeOpacity={0.78}
        />
      );
    }
    return null;
  });
}

function diagnosticSeverityStyle(severity?: FurnitureAuditSeverity, isOutOfBounds?: boolean) {
  if (isOutOfBounds || severity === 'critical') {
    return {
      stroke: '#B42318',
      fill: '#B42318',
      label: isOutOfBounds ? 'OOB' : 'ERR',
    };
  }
  if (severity === 'needs_change') {
    return {
      stroke: '#B45309',
      fill: '#B45309',
      label: 'FIX',
    };
  }
  return {
    stroke: '#9E533B',
    fill: '#9E533B',
    label: 'OK',
  };
}

/**
 * Renders an authentic 2D architectural CAD symbol for any furniture block,
 * oriented precisely to `block.rotationDeg` (0° = back at bottom facing top,
 * 90° = back at left facing right, 180° = back at top facing bottom, 270° = back at right facing left).
 */
function renderCadFurnitureSymbol(params: {
  block: FurnitureBlock;
  bx: number;
  by: number;
  bw: number;
  bh: number;
  isSelected?: boolean;
  severity?: FurnitureAuditSeverity;
  compact?: boolean;
  ghost?: boolean;
  afterHighlight?: boolean;
}) {
  const {
    block,
    bx,
    by,
    bw,
    bh,
    isSelected = false,
    severity,
    compact = false,
    ghost = false,
    afterHighlight = false,
  } = params;

  const baseColors = afterHighlight
    ? { fill: '#F5EBE4', stroke: '#A64E35', accent: '#A64E35', text: '#8B3E28' }
    : ghost
      ? { fill: '#FEF2F2', stroke: '#B42318', accent: '#B42318', text: '#991B1B' }
      : severityColors(severity, isSelected);

  const rot = ((Math.round((block.rotationDeg || 0) / 90) * 90) % 360 + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  // Canonical dimensions where back/headboard is at +ch/2 (bottom) and front faces -ch/2 (top)
  const cw = Math.max(8, swapped ? bh : bw);
  const ch = Math.max(8, swapped ? bw : bh);
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const cid = (block.catalogId || '').toLowerCase();
  const sw = isSelected ? 2 : compact ? 0.95 : 1.25;
  const strokeDash = ghost ? '4 2.5' : undefined;

  const drawDetails = () => {
    const x0 = -cw / 2;
    const y0 = -ch / 2;

    // 1. BEDS: thick headboard at bottom (+ch/2), twin pillows, duvet fold line
    if (cid.includes('bed')) {
      const hbH = Math.max(3, ch * 0.11);
      const pilH = Math.max(3.5, ch * 0.17);
      const pilW = Math.max(4, cw * 0.36);
      const pilY = ch / 2 - hbH - pilH - Math.max(1.5, ch * 0.04);
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={2}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          {/* Solid Headboard bar along back edge */}
          <rect
            x={x0 + 1}
            y={ch / 2 - hbH}
            width={cw - 2}
            height={hbH}
            fill={baseColors.stroke}
            opacity={ghost ? 0.45 : 0.85}
          />
          {/* Pillows */}
          {cw >= 16 && (
            <>
              <rect
                x={x0 + cw * 0.09}
                y={pilY}
                width={pilW}
                height={pilH}
                rx={1.5}
                fill="#FFFFFF"
                stroke={baseColors.stroke}
                strokeWidth={0.85}
              />
              <rect
                x={cw / 2 - cw * 0.09 - pilW}
                y={pilY}
                width={pilW}
                height={pilH}
                rx={1.5}
                fill="#FFFFFF"
                stroke={baseColors.stroke}
                strokeWidth={0.85}
              />
            </>
          )}
          {/* Duvet fold line */}
          <line
            x1={x0 + 1.5}
            y1={y0 + ch * 0.44}
            x2={x0 + cw - 1.5}
            y2={y0 + ch * 0.44}
            stroke={baseColors.stroke}
            strokeWidth={0.8}
            strokeDasharray="3 2"
          />
          {/* Subtle foot direction chevron pointing toward top */}
          {!compact && ch >= 26 && (
            <path
              d={`M -4 ${y0 + ch * 0.24} L 0 ${y0 + ch * 0.14} L 4 ${y0 + ch * 0.24}`}
              fill="none"
              stroke={baseColors.accent}
              strokeWidth={1.1}
            />
          )}
        </>
      );
    }

    // 1b. BUNK BED: headboard + twin pillows + side ladder rungs
    if (cid === 'bunk_bed') {
      const hbH = Math.max(3, ch * 0.12);
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={2} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <rect x={x0 + 1} y={ch / 2 - hbH} width={cw - 2} height={hbH} fill={baseColors.stroke} opacity={0.85} />
          <rect x={x0 + cw * 0.14} y={ch / 2 - hbH - ch * 0.22} width={cw * 0.72} height={ch * 0.18} rx={1.5} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.85} />
          <line x1={x0 + cw * 0.88} y1={y0 + ch * 0.18} x2={x0 + cw * 0.88} y2={y0 + ch * 0.56} stroke={baseColors.accent} strokeWidth={1.3} />
          <line x1={x0 + cw * 0.82} y1={y0 + ch * 0.28} x2={x0 + cw * 0.94} y2={y0 + ch * 0.28} stroke={baseColors.accent} strokeWidth={1} />
          <line x1={x0 + cw * 0.82} y1={y0 + ch * 0.44} x2={x0 + cw * 0.94} y2={y0 + ch * 0.44} stroke={baseColors.accent} strokeWidth={1} />
        </>
      );
    }

    // 2a. L-SHAPED KITCHEN COUNTER (Agni Hob on right leg + Jal Sink on left leg)
    if (cid === 'l_kitchen_counter') {
      const legD = Math.max(4, ch * 0.34);
      const legW = Math.max(4, cw * 0.34);
      const r = Math.max(1.8, Math.min(legD, legW) * 0.2);
      const pathD = `M ${x0} ${y0} L ${x0 + legW} ${y0} L ${x0 + legW} ${ch / 2 - legD} L ${cw / 2} ${ch / 2 - legD} L ${cw / 2} ${ch / 2} L ${x0} ${ch / 2} Z`;
      return (
        <>
          <path d={pathD} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          {/* Sink basin on vertical leg */}
          <rect x={x0 + legW * 0.18} y={y0 + ch * 0.14} width={legW * 0.64} height={ch * 0.28} rx={1.5} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.8} />
          {/* Twin hob burners on horizontal leg */}
          <circle cx={cw * 0.16} cy={ch / 2 - legD * 0.5} r={r} fill="none" stroke={baseColors.accent} strokeWidth={0.95} />
          <circle cx={cw * 0.36} cy={ch / 2 - legD * 0.5} r={r} fill="none" stroke={baseColors.accent} strokeWidth={0.95} />
        </>
      );
    }

    // 2. KITCHEN HOB / COOKLINE: 4 burner rings + directional flame/cook arrow
    if (cid === 'kitchen_hob' || cid === 'comm_cookline') {
      const r = Math.max(2, Math.min(cw, ch) * 0.15);
      const bx1 = -cw * 0.23;
      const bx2 = cw * 0.23;
      const by1 = -ch * 0.18;
      const by2 = ch * 0.18;
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={1.5}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          {[
            [bx1, by1],
            [bx2, by1],
            [bx1, by2],
            [bx2, by2],
          ].map(([px, py], i) => (
            <g key={i}>
              <circle cx={px} cy={py} r={r} fill="none" stroke={baseColors.stroke} strokeWidth={0.95} />
              <circle cx={px} cy={py} r={r * 0.35} fill={baseColors.accent} />
            </g>
          ))}
          <line
            x1={x0 + 2}
            y1={ch / 2 - 2}
            x2={x0 + cw - 2}
            y2={ch / 2 - 2}
            stroke={baseColors.accent}
            strokeWidth={1.6}
          />
        </>
      );
    }

    // 3a. WATER PURIFIER (RO Unit): twin cartridge cylinders + front tap
    if (cid === 'water_purifier') {
      const cr = Math.max(2, Math.min(cw, ch) * 0.2);
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={2} fill="#EFF6FF" stroke="#1D4ED8" strokeWidth={sw} strokeDasharray={strokeDash} />
          <circle cx={-cw * 0.2} cy={0} r={cr} fill="#FFFFFF" stroke="#1D4ED8" strokeWidth={0.85} />
          <circle cx={cw * 0.2} cy={0} r={cr} fill="#FFFFFF" stroke="#1D4ED8" strokeWidth={0.85} />
          <line x1={0} y1={y0 + 1} x2={0} y2={y0 - 2.5} stroke="#1D4ED8" strokeWidth={1.3} />
        </>
      );
    }

    // 3b. WASHING MACHINE: square chassis + central front-load drum circle + console strip
    if (cid === 'washing_machine') {
      const dr = Math.max(3, Math.min(cw, ch) * 0.3);
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={1.5} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <rect x={x0 + 1} y={ch / 2 - Math.max(3, ch * 0.18)} width={cw - 2} height={Math.max(2.5, ch * 0.16)} fill={baseColors.stroke} opacity={0.22} />
          <circle cx={0} cy={-ch * 0.05} r={dr} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={1} />
          <circle cx={0} cy={-ch * 0.05} r={dr * 0.55} fill="none" stroke={baseColors.accent} strokeWidth={0.8} strokeDasharray="2 1.5" />
        </>
      );
    }

    // 3c. BATHTUB / JACUZZI: contoured rounded inner basin + drain + faucet
    if (cid === 'bathtub_jacuzzi') {
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={2} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <rect x={x0 + cw * 0.1} y={y0 + ch * 0.14} width={cw * 0.8} height={ch * 0.72} rx={Math.min(cw, ch) * 0.28} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.95} />
          <circle cx={-cw * 0.24} cy={0} r={Math.max(1.8, Math.min(cw, ch) * 0.06)} fill={baseColors.accent} />
          <line x1={-cw * 0.42} y1={0} x2={-cw * 0.32} y2={0} stroke={baseColors.accent} strokeWidth={1.4} />
        </>
      );
    }

    // 3. KITCHEN SINK / VANITY: basin + drain + faucet spout
    if (cid === 'kitchen_sink' || cid === 'vanity_counter') {
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={1.5}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <rect
            x={x0 + cw * 0.14}
            y={y0 + ch * 0.18}
            width={cw * 0.72}
            height={ch * 0.56}
            rx={3}
            fill="#FFFFFF"
            stroke={baseColors.stroke}
            strokeWidth={0.9}
          />
          <circle cx={0} cy={-ch * 0.02} r={Math.max(1.5, Math.min(cw, ch) * 0.07)} fill={baseColors.stroke} />
          <line x1={0} y1={ch / 2 - 2} x2={0} y2={ch * 0.12} stroke={baseColors.accent} strokeWidth={1.4} />
        </>
      );
    }

    // 4. WC FIXTURE: cistern tank at back + elliptical bowl
    if (cid === 'wc_fixture' || cid === 'wc_toilet') {
      const tankH = Math.max(3.5, ch * 0.28);
      return (
        <>
          <rect
            x={x0 + cw * 0.12}
            y={ch / 2 - tankH}
            width={cw * 0.76}
            height={tankH}
            rx={1.5}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <ellipse
            cx={0}
            cy={y0 + (ch - tankH) * 0.52}
            rx={cw * 0.36}
            ry={Math.max(3, (ch - tankH) * 0.45)}
            fill="#FFFFFF"
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <ellipse
            cx={0}
            cy={y0 + (ch - tankH) * 0.52}
            rx={cw * 0.2}
            ry={Math.max(2, (ch - tankH) * 0.27)}
            fill="none"
            stroke={baseColors.stroke}
            strokeWidth={0.75}
          />
        </>
      );
    }

    // 5a. L-SHAPED SECTIONAL SOFA
    if (cid === 'l_shaped_sofa') {
      const backH = Math.max(4, ch * 0.38);
      const chaiseW = Math.max(5, cw * 0.36);
      const pathD = `M ${x0} ${y0} L ${x0 + chaiseW} ${y0} L ${x0 + chaiseW} ${ch / 2 - backH} L ${cw / 2} ${ch / 2 - backH} L ${cw / 2} ${ch / 2} L ${x0} ${ch / 2} Z`;
      return (
        <>
          <path d={pathD} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <rect x={x0 + 1} y={ch / 2 - Math.max(3, backH * 0.32)} width={cw - 2} height={Math.max(2.5, backH * 0.3)} fill={baseColors.stroke} opacity={0.25} />
          <rect x={x0 + 1} y={y0 + 1} width={Math.max(2.5, chaiseW * 0.28)} height={ch - 2} fill={baseColors.stroke} opacity={0.22} />
          <line x1={0} y1={ch / 2 - backH} x2={0} y2={ch / 2} stroke={baseColors.stroke} strokeWidth={0.75} />
        </>
      );
    }

    // 5b. JHULA SWING: wooden plank + brass suspension chains
    if (cid === 'jhula_swing') {
      return (
        <>
          <rect x={x0} y={y0 + ch * 0.14} width={cw} height={ch * 0.72} rx={2} fill="#F7ECE4" stroke="#9E533B" strokeWidth={sw} strokeDasharray={strokeDash} />
          <line x1={x0 + 2} y1={ch * 0.2} x2={x0 + cw - 2} y2={ch * 0.2} stroke="#9E533B" strokeWidth={0.9} />
          <circle cx={x0 + cw * 0.12} cy={0} r={Math.max(2, Math.min(cw, ch) * 0.08)} fill="#9E533B" />
          <circle cx={cw / 2 - cw * 0.12} cy={0} r={Math.max(2, Math.min(cw, ch) * 0.08)} fill="#9E533B" />
        </>
      );
    }

    // 5c. WAITING BENCH: slatted architectural bench
    if (cid === 'waiting_bench') {
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={2} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <line x1={x0 + 2} y1={-ch * 0.18} x2={x0 + cw - 2} y2={-ch * 0.18} stroke={baseColors.stroke} strokeWidth={0.7} />
          <line x1={x0 + 2} y1={ch * 0.18} x2={x0 + cw - 2} y2={ch * 0.18} stroke={baseColors.stroke} strokeWidth={0.7} />
          <line x1={0} y1={y0 + 1} x2={0} y2={y0 + ch - 1} stroke={baseColors.stroke} strokeWidth={0.85} />
        </>
      );
    }

    // 5. SOFAS & LOUNGE SEATING: backrest bar + arms + cushion dividers
    if (cid.includes('sofa') || cid.includes('chair') || cid === 'rest_booth') {
      const backH = Math.max(3.5, ch * 0.24);
      const armW = Math.max(2.5, cw * 0.11);
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={2.5}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <rect
            x={x0 + 1}
            y={ch / 2 - backH}
            width={cw - 2}
            height={backH - 1}
            rx={1}
            fill={baseColors.stroke}
            opacity={0.22}
            stroke={baseColors.stroke}
            strokeWidth={0.85}
          />
          <rect x={x0 + 1} y={y0 + 1} width={armW} height={ch - backH - 1} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={0.75} />
          <rect x={cw / 2 - armW - 1} y={y0 + 1} width={armW} height={ch - backH - 1} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={0.75} />
          {cw >= 28 && (
            <>
              <line x1={-cw * 0.14} y1={y0 + 1} x2={-cw * 0.14} y2={ch / 2 - backH} stroke={baseColors.stroke} strokeWidth={0.7} />
              <line x1={cw * 0.14} y1={y0 + 1} x2={cw * 0.14} y2={ch / 2 - backH} stroke={baseColors.stroke} strokeWidth={0.7} />
            </>
          )}
        </>
      );
    }

    // 6a. 4-SEAT WORKSTATION POD: cross-partitioned quad desk + 4 chairs
    if (cid === 'workstation_pod_4') {
      const cr = Math.max(2.2, Math.min(cw, ch) * 0.11);
      return (
        <>
          <rect x={x0 + cr} y={y0 + cr} width={cw - cr * 2} height={ch - cr * 2} rx={1.5} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <line x1={x0 + cr} y1={0} x2={cw / 2 - cr} y2={0} stroke={baseColors.accent} strokeWidth={1.2} />
          <line x1={0} y1={y0 + cr} x2={0} y2={ch / 2 - cr} stroke={baseColors.accent} strokeWidth={1.2} />
          {[
            [-cw * 0.24, y0 + cr * 0.5],
            [cw * 0.24, y0 + cr * 0.5],
            [-cw * 0.24, ch / 2 - cr * 0.5],
            [cw * 0.24, ch / 2 - cr * 0.5],
          ].map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r={cr * 0.72} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.85} />
          ))}
        </>
      );
    }

    // 6b. MANAGER L-DESK & CASH COUNTER
    if (cid === 'manager_l_desk' || cid === 'cash_counter') {
      const legD = Math.max(4, ch * 0.36);
      const legW = Math.max(4, cw * 0.32);
      const pathD = `M ${x0} ${y0} L ${cw / 2} ${y0} L ${cw / 2} ${ch / 2} L ${cw / 2 - legW} ${ch / 2} L ${cw / 2 - legW} ${y0 + legD} L ${x0} ${y0 + legD} Z`;
      const chairR = Math.max(2.8, Math.min(cw, ch) * 0.16);
      return (
        <>
          <path d={pathD} fill={baseColors.fill} stroke={baseColors.stroke} strokeWidth={sw} strokeDasharray={strokeDash} />
          <circle cx={-cw * 0.12} cy={ch * 0.2} r={chairR} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.95} />
          {cid === 'cash_counter' && (
            <rect x={-cw * 0.28} y={y0 + 2} width={cw * 0.36} height={Math.max(3, legD * 0.5)} fill="#F7ECE4" stroke="#9E533B" strokeWidth={0.85} />
          )}
        </>
      );
    }

    // 6. DESKS & COUNTERS: desk rectangle + occupant chair on back side facing top
    if (cid.includes('desk') || cid === 'kitchen_island' || cid === 'workstation') {
      const chairR = Math.max(3, Math.min(cw * 0.18, ch * 0.26));
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch * 0.72}
            rx={1.5}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <circle
            cx={0}
            cy={ch / 2 - chairR - 1}
            r={chairR}
            fill="#FFFFFF"
            stroke={baseColors.stroke}
            strokeWidth={0.95}
          />
          {!compact && (
            <path
              d={`M -3.5 ${y0 + ch * 0.42} L 0 ${y0 + ch * 0.24} L 3.5 ${y0 + ch * 0.42}`}
              fill="none"
              stroke={baseColors.accent}
              strokeWidth={1.1}
            />
          )}
        </>
      );
    }

    // 7a. SAFE / TIJORI VAULT: heavy steel double-wall + locking dial wheel
    if (cid === 'safe_locker') {
      const dr = Math.max(2.5, Math.min(cw, ch) * 0.22);
      return (
        <>
          <rect x={x0} y={y0} width={cw} height={ch} rx={1} fill="#F7ECE4" stroke="#82652E" strokeWidth={sw + 0.5} strokeDasharray={strokeDash} />
          <rect x={x0 + 2.5} y={y0 + 2.5} width={Math.max(4, cw - 5)} height={Math.max(4, ch - 5)} fill="none" stroke="#82652E" strokeWidth={0.8} />
          <circle cx={0} cy={0} r={dr} fill="#FFFFFF" stroke="#82652E" strokeWidth={1} />
          <line x1={-dr} y1={0} x2={dr} y2={0} stroke="#82652E" strokeWidth={0.8} />
          <line x1={0} y1={-dr} x2={0} y2={dr} stroke="#82652E" strokeWidth={0.8} />
        </>
      );
    }

    // 7. WARDROBES, STORAGE, FRIDGE, TV UNIT, BOOKSHELF, CREDENZA
    if (
      cid === 'wardrobe' ||
      cid === 'crockery_unit' ||
      cid === 'tv_unit' ||
      cid === 'refrigerator' ||
      cid === 'bookshelf' ||
      cid === 'study_credenza'
    ) {
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={1}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <line x1={x0 + 2} y1={y0 + 2} x2={x0 + cw - 2} y2={y0 + ch - 2} stroke={baseColors.stroke} strokeWidth={0.65} opacity={0.45} />
          <line x1={x0 + cw - 2} y1={y0 + 2} x2={x0 + 2} y2={y0 + ch - 2} stroke={baseColors.stroke} strokeWidth={0.65} opacity={0.45} />
          <line x1={x0 + cw * 0.2} y1={y0 + 2.5} x2={x0 + cw * 0.8} y2={y0 + 2.5} stroke={baseColors.accent} strokeWidth={1.3} />
        </>
      );
    }

    // 8. POOJA MANDIR & MEDITATION PLATFORM: stepped altar + sacred center diamond
    if (cid.includes('pooja') || cid === 'meditation_platform') {
      const dm = Math.max(3, Math.min(cw, ch) * 0.24);
      return (
        <>
          <rect
            x={x0}
            y={y0}
            width={cw}
            height={ch}
            rx={1.5}
            fill="#F7ECE4"
            stroke="#9E533B"
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          <rect
            x={x0 + 3}
            y={y0 + 3}
            width={Math.max(4, cw - 6)}
            height={Math.max(4, ch - 6)}
            fill="none"
            stroke="#9E533B"
            strokeWidth={0.75}
          />
          <polygon
            points={`0,${-dm} ${dm},0 0,${dm} ${-dm},0`}
            fill="#9E533B"
            opacity={0.75}
          />
        </>
      );
    }

    // 9. DINING / CONFERENCE / COFFEE TABLES: table + chair markers around perimeter
    if (cid.includes('dining') || cid.includes('table')) {
      const chairS = Math.max(3, Math.min(cw, ch) * 0.16);
      const padT = cid === 'coffee_table' ? 0 : chairS * 0.65;
      return (
        <>
          <rect
            x={x0 + padT}
            y={y0 + padT}
            width={Math.max(6, cw - padT * 2)}
            height={Math.max(6, ch - padT * 2)}
            rx={2}
            fill={baseColors.fill}
            stroke={baseColors.stroke}
            strokeWidth={sw}
            strokeDasharray={strokeDash}
          />
          {cid !== 'coffee_table' && cw >= 20 && (
            <>
              <rect x={-cw * 0.28} y={y0} width={chairS} height={chairS * 0.55} rx={1} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.8} />
              <rect x={cw * 0.28 - chairS} y={y0} width={chairS} height={chairS * 0.55} rx={1} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.8} />
              <rect x={-cw * 0.28} y={ch / 2 - chairS * 0.55} width={chairS} height={chairS * 0.55} rx={1} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.8} />
              <rect x={cw * 0.28 - chairS} y={ch / 2 - chairS * 0.55} width={chairS} height={chairS * 0.55} rx={1} fill="#FFFFFF" stroke={baseColors.stroke} strokeWidth={0.8} />
            </>
          )}
        </>
      );
    }

    // 10. DRESSING MIRROR & DEFAULT
    return (
      <>
        <rect
          x={x0}
          y={y0}
          width={cw}
          height={ch}
          rx={2}
          fill={baseColors.fill}
          stroke={baseColors.stroke}
          strokeWidth={sw}
          strokeDasharray={strokeDash}
        />
        {cid === 'dressing_table' && (
          <line
            x1={x0 + cw * 0.18}
            y1={ch / 2 - 2.5}
            x2={x0 + cw * 0.82}
            y2={ch / 2 - 2.5}
            stroke="#A64E35"
            strokeWidth={2}
          />
        )}
      </>
    );
  };

  return (
    <g>
      <g transform={`translate(${cx}, ${cy}) rotate(${rot})`}>{drawDetails()}</g>
      {/* Crisp upright label (never upside-down!) */}
      {!compact && bw >= 34 && bh >= 22 && (
        <g pointerEvents="none">
          <rect
            x={cx - Math.min(bw * 0.44, 44)}
            y={cy - 7}
            width={Math.min(bw * 0.88, 88)}
            height={14}
            rx={2}
            fill="#FFFFFF"
            fillOpacity={0.86}
          />
          <text
            x={cx}
            y={cy + 2.5}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="600"
            fill={baseColors.text}
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {block.name.split('(')[0].trim().slice(0, 16)}
          </text>
        </g>
      )}
      {compact && bw >= 26 && bh >= 14 && (
        <text
          x={cx}
          y={cy + 2.2}
          textAnchor="middle"
          fontSize="6"
          fontWeight="600"
          fill={baseColors.text}
          fontFamily="Plus Jakarta Sans, sans-serif"
          pointerEvents="none"
        >
          {block.name.split('(')[0].trim().slice(0, 11)}
        </text>
      )}
      {/* Explicit violation marker for color-independent accessibility */}
      {!ghost && !afterHighlight && (severity === 'critical' || severity === 'needs_change') && (
        <g pointerEvents="none">
          <circle
            cx={bx + bw - 5}
            cy={by + 5}
            r={compact ? 4.5 : 6.5}
            fill={severity === 'critical' ? '#B42318' : '#B45309'}
          />
          <text
            x={bx + bw - 5}
            y={by + (compact ? 6.8 : 7.5)}
            textAnchor="middle"
            fontSize={compact ? '6' : '8.5'}
            fontWeight="700"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            !
          </text>
        </g>
      )}
    </g>
  );
}

/** Miniature 2D architectural CAD symbol thumbnail for the Block Library palette */
const CadBlockThumbnail: React.FC<{ item: FurnitureCatalogItem }> = ({ item }) => {
  const maxDim = Math.max(item.widthFt, item.depthFt, 2.5);
  const scale = 30 / maxDim;
  const bw = Math.max(12, Math.min(36, item.widthFt * scale));
  const bh = Math.max(10, Math.min(28, item.depthFt * scale));
  const bx = (44 - bw) / 2;
  const by = (34 - bh) / 2;

  return (
    <svg
      width="44"
      height="34"
      viewBox="0 0 44 34"
      className="bg-white border border-[#DDD2C6] shrink-0"
    >
      {renderCadFurnitureSymbol({
        block: {
          id: `thumb_${item.id}`,
          catalogId: item.id,
          name: item.name,
          category: item.category,
          x: 0,
          y: 0,
          width: item.widthFt,
          depth: item.depthFt,
          rotationDeg: 0,
        },
        bx,
        by,
        bw,
        bh,
        compact: true,
      })}
    </svg>
  );
};

export const FurniturePlannerView: React.FC<FurniturePlannerViewProps> = ({
  project,
  onUpdateProject,
  onNavigate,
  focusedRoomId,
  onFocusRoom,
  activeFloorIdx: controlledFloorIdx,
  onChangeFloorIdx,
}) => {
  const [localFloorIdx, setLocalFloorIdx] = useState(0);
  const rawFloorIdx = controlledFloorIdx ?? localFloorIdx;
  const floorIdx = Math.min(Math.max(0, rawFloorIdx), Math.max(0, project.floors.length - 1));
  const setFloorIdx = useCallback(
    (idx: number) => {
      const clamped = Math.min(Math.max(0, idx), Math.max(0, project.floors.length - 1));
      setLocalFloorIdx(clamped);
      onChangeFloorIdx?.(clamped);
    },
    [project.floors.length, onChangeFloorIdx]
  );
  const floor = project.floors[floorIdx] || project.floors[0];
  const [viewMode, setViewMode] = useState<'whole_floor' | 'single_room'>('whole_floor');
  const [canvasMode, setCanvasMode] = useState<CanvasDisplayMode>('current');
  const [snapMode, setSnapMode] = useState<'vastu_wall' | 'free'>('vastu_wall');
  const [selectedRoomId, setSelectedRoomId] = useState<string>(focusedRoomId || floor?.rooms[0]?.id || '');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'audit' | 'library'>('audit');
  const [librarySubTab, setLibrarySubTab] = useState<'blocks' | 'suites'>('blocks');
  const [librarySearch, setLibrarySearch] = useState('');
  const [recommendedOnly, setRecommendedOnly] = useState(false);
  const [auditFilter, setAuditFilter] = useState<'all' | 'issues' | 'optimal'>('all');
  const [libraryFilter, setLibraryFilter] = useState<string>('all');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [repairingCad, setRepairingCad] = useState(false);
  const [diagnosticOverlay, setDiagnosticOverlay] = useState(false);
  const [diagLogFilter, setDiagLogFilter] = useState<'all' | SpatialDiagnosticSource>('all');
  const [diagEvents, setDiagEvents] = useState<SpatialDiagnosticEvent[]>(() =>
    getSpatialDiagnosticEvents()
  );

  // Always keep fresh refs so pointerup commits & rapid North rotations never read stale closures
  const projectRef = useRef(project);
  projectRef.current = project;
  const floorIdxRef = useRef(floorIdx);
  floorIdxRef.current = floorIdx;

  useEffect(() => {
    return subscribeSpatialDiagnosticEvents((events) => {
      setDiagEvents(events);
    });
  }, []);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const wholeFloorSvgRef = useRef<SVGSVGElement | null>(null);
  const [dragState, setDragState] = useState<{
    mode: 'single_room' | 'whole_floor';
    roomId: string;
    blockId: string;
    pointerId: number;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    moved: boolean;
  } | null>(null);
  const dragStateRef = useRef<typeof dragState>(null);
  dragStateRef.current = dragState;

  const [libraryDrag, setLibraryDrag] = useState<ActiveLibraryDrag | null>(null);
  const libraryDragRef = useRef<ActiveLibraryDrag | null>(null);
  libraryDragRef.current = libraryDrag;

  const room = floor?.rooms.find((r) => r.id === selectedRoomId) || floor?.rooms[0];
  const needsMultiViewRepair = useMemo(() => hasCorruptedMultiViewRooms(floor), [floor]);

  useEffect(() => {
    if (!focusedRoomId) return;
    const ownerIdx = project.floors.findIndex((fl) => fl.rooms.some((r) => r.id === focusedRoomId));
    if (ownerIdx >= 0) {
      if (ownerIdx !== floorIdx) setFloorIdx(ownerIdx);
      if (selectedRoomId !== focusedRoomId) {
        setSelectedRoomId(focusedRoomId);
        setSelectedBlockId(null);
      }
    }
  }, [focusedRoomId, project.floors, floorIdx, selectedRoomId]);

  useEffect(() => {
    setSelectedBlockId(null);
    setDragState(null);
    setLibraryDrag(null);
    setStatusNotice(null);
  }, [project.id]);

  useEffect(() => {
    if (!floor || floor.rooms.length === 0) return;
    if (!floor.rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(floor.rooms[0].id);
      setSelectedBlockId(null);
    }
  }, [floor, selectedRoomId]);

  const resolvedArch = useMemo(() => resolveFloorArchitecture(floor), [floor]);
  const floorBounds = useMemo(() => (floor ? getFloorBounds(floor) : null), [floor]);
  const floorBrahma = useMemo(
    () => (floorBounds ? getBrahmasthanBox(floorBounds) : null),
    [floorBounds]
  );

  const floorAudit = useMemo(
    () => (floor ? auditFloorFurniture(floor, project.northAngleDeg) : null),
    [floor, project.northAngleDeg]
  );

  const spatialSyncReport = useMemo(
    () => (floor ? computeFloorCadSpatialSyncReport(floor, project.northAngleDeg) : null),
    [floor, project.northAngleDeg]
  );

  const roomAuditItems = useMemo(
    () => (room ? auditRoomFurniture(room, project.northAngleDeg) : []),
    [room, project.northAngleDeg]
  );

  const auditByBlockId = useMemo(() => {
    const map = new Map<string, FurnitureAuditItem>();
    for (const item of floorAudit?.items || []) {
      map.set(item.blockId, item);
    }
    return map;
  }, [floorAudit]);

  const roomLocalCadPrimitives = useMemo(() => {
    if (!floor?.cadVectorPrimitives || !room) return [];
    const margin = 1.5;
    const minX = room.x - margin;
    const maxX = room.x + room.width + margin;
    const minY = room.y - margin;
    const maxY = room.y + room.height + margin;
    return floor.cadVectorPrimitives.filter((p) => {
      if (p.pts && p.pts.length > 0) {
        return p.pts.some(
          (pt) => pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY
        );
      }
      if (typeof p.cx === 'number' && typeof p.cy === 'number') {
        return p.cx >= minX && p.cx <= maxX && p.cy >= minY && p.cy <= maxY;
      }
      return false;
    });
  }, [floor?.cadVectorPrimitives, room]);

  const filteredDiagEvents = useMemo(() => {
    if (diagLogFilter === 'all') return diagEvents;
    return diagEvents.filter((e) => e.source === diagLogFilter);
  }, [diagEvents, diagLogFilter]);

  const wallCompassLabels = useMemo(
    () => getRoomWallCompassLabels(project.northAngleDeg),
    [project.northAngleDeg]
  );

  const variants = useMemo(() => {
    if (!room) return null;
    return generateThreeFurnitureVariants(room, project.northAngleDeg);
  }, [room, project.northAngleDeg]);

  const totalPlacedBlocks = useMemo(
    () => (floor?.rooms || []).reduce((sum, r) => sum + (r.furniture?.length || 0), 0),
    [floor]
  );

  const emptyRoomCount = useMemo(
    () => (floor?.rooms || []).filter((r) => !r.furniture || r.furniture.length === 0).length,
    [floor]
  );

  const hasRevertableSnapshots = useMemo(
    () =>
      (floor?.rooms || []).some((r) =>
        (r.furniture || []).some((b) => Boolean(b.originalSnapshot) && b.isFixed)
      ),
    [floor]
  );

  const resolvedFloorForMetrics = useMemo(
    () =>
      floor
        ? {
            ...floor,
            rooms: resolvedArch.rooms,
            walls: resolvedArch.walls,
            columns: resolvedArch.columns,
            shafts: resolvedArch.shafts,
          }
        : null,
    [floor, resolvedArch]
  );

  const furnitureMetrics = useMemo(
    () =>
      resolvedFloorForMetrics
        ? computeFloorFurnitureMetrics(resolvedFloorForMetrics, project.northAngleDeg)
        : null,
    [resolvedFloorForMetrics, project.northAngleDeg]
  );

  const wholeFloorClearance = useMemo(() => {
    const zones: ArchitecturalClearanceZone[] = [];
    let doorConflicts = 0;
    let windowConflicts = 0;
    let columnConflicts = 0;
    const blockedFurnitureIds = new Set<string>();

    for (const r of resolvedArch.rooms) {
      const openings = resolvedArch.openingsByRoomId[r.id] || [];
      const liveBlocks = (r.furniture || []).map((b) =>
        dragState && dragState.roomId === r.id && dragState.blockId === b.id
          ? { ...b, x: dragState.currentX, y: dragState.currentY }
          : b
      );
      const summary = computeFurnitureOpeningClearances(r, openings, resolvedArch.columns, liveBlocks);
      zones.push(...summary.zones);
      doorConflicts += summary.doorConflicts;
      windowConflicts += summary.windowConflicts;
      columnConflicts += summary.columnConflicts;
      summary.blockedFurnitureIds.forEach((id) => blockedFurnitureIds.add(id));
    }

    return {
      zones,
      blockedCount: doorConflicts + windowConflicts + columnConflicts,
      doorConflicts,
      windowConflicts,
      columnConflicts,
      blockedFurnitureIds,
    };
  }, [resolvedArch, dragState]);

  const activeRoomOpenings = useMemo(
    () => (room ? resolvedArch.openingsByRoomId[room.id] || [] : []),
    [room, resolvedArch]
  );

  const activeRoomClearance = useMemo(() => {
    if (!room) {
      return {
        zones: [] as ArchitecturalClearanceZone[],
        blockedCount: 0,
        doorConflicts: 0,
        windowConflicts: 0,
        columnConflicts: 0,
        blockedFurnitureIds: new Set<string>(),
      };
    }
    const liveBlocks = (room.furniture || []).map((b) =>
      dragState && dragState.roomId === room.id && dragState.blockId === b.id
        ? { ...b, x: dragState.currentX, y: dragState.currentY }
        : b
    );
    return computeFurnitureOpeningClearances(room, activeRoomOpenings, resolvedArch.columns, liveBlocks);
  }, [room, activeRoomOpenings, resolvedArch.columns, dragState]);

  const activeRoomLocalStructure = useMemo(() => {
    if (!room) return { walls: [], columns: [], shafts: [] };
    const margin = 0.85;
    const minX = room.x - margin;
    const maxX = room.x + room.width + margin;
    const minY = room.y - margin;
    const maxY = room.y + room.height + margin;

    const walls = resolvedArch.walls
      .filter((w) => {
        const wMinX = Math.min(w.x1, w.x2);
        const wMaxX = Math.max(w.x1, w.x2);
        const wMinY = Math.min(w.y1, w.y2);
        const wMaxY = Math.max(w.y1, w.y2);
        return wMaxX >= minX && wMinX <= maxX && wMaxY >= minY && wMinY <= maxY;
      })
      .map((w) => ({
        ...w,
        x1: Math.max(-0.4, Math.min(room.width + 0.4, w.x1 - room.x)),
        y1: Math.max(-0.4, Math.min(room.height + 0.4, w.y1 - room.y)),
        x2: Math.max(-0.4, Math.min(room.width + 0.4, w.x2 - room.x)),
        y2: Math.max(-0.4, Math.min(room.height + 0.4, w.y2 - room.y)),
      }))
      .filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 0.3);

    const columns = resolvedArch.columns
      .filter(
        (c) =>
          c.x + c.widthFt / 2 >= minX &&
          c.x - c.widthFt / 2 <= maxX &&
          c.y + c.depthFt / 2 >= minY &&
          c.y - c.depthFt / 2 <= maxY
      )
      .map((c) => ({
        ...c,
        x: c.x - room.x,
        y: c.y - room.y,
      }));

    const shafts = resolvedArch.shafts
      .filter(
        (sh) =>
          sh.x + sh.widthFt >= minX &&
          sh.x <= maxX &&
          sh.y + sh.depthFt >= minY &&
          sh.y <= maxY
      )
      .map((sh) => ({
        ...sh,
        x: sh.x - room.x,
        y: sh.y - room.y,
      }));

    return { walls, columns, shafts };
  }, [room, resolvedArch]);

  const handleRunNonStructuralSolver = async () => {
    if (!floor) return;
    const solved = solveNonStructuralFurnitureLayout(floor, project.northAngleDeg);
    const updatedFloor = syncFurnitureCadLayer({ ...floor, rooms: solved.rooms });
    const nextFloors = project.floors.map((f, idx) => (idx === floorIdx ? updatedFloor : f));
    await onUpdateProject({ floors: nextFloors });
    setStatusNotice(solved.summary);
  };

  const updateRoom = useCallback(
    async (targetRoomId: string, updater: (r: RoomEntity) => RoomEntity) => {
      const latestProject = projectRef.current;
      const activeIdx = floorIdxRef.current;
      const nextFloors = latestProject.floors.map((f, idx) =>
        idx === activeIdx
          ? syncFurnitureCadLayer({
              ...f,
              rooms: f.rooms.map((r) => (r.id === targetRoomId ? updater(r) : r)),
            })
          : f
      );
      await onUpdateProject({ floors: nextFloors });
    },
    [onUpdateProject]
  );

  const updateRoomFurniture = useCallback(
    async (
      nextFurniture: FurnitureBlock[],
      variant?: VariantKey,
      targetRoomId?: string
    ) => {
      const resolvedId = targetRoomId || room?.id;
      if (!resolvedId) return;
      await updateRoom(resolvedId, (r) => ({
        ...r,
        furniture: nextFurniture,
        activeFurnitureVariant: variant ?? r.activeFurnitureVariant,
      }));
    },
    [room?.id, updateRoom]
  );

  const handleRepairMultiViewCad = async () => {
    if (!floor) return;
    setRepairingCad(true);
    try {
      const { repairedFloor, extractedRoomCount, summary } = repairMultiViewCadFloor(floor);
      const furnishedRooms = repairedFloor.rooms.map((r) => ({
        ...r,
        furniture: generateThreeFurnitureVariants(r, project.northAngleDeg).vastu_priority,
        activeFurnitureVariant: 'vastu_priority' as const,
      }));
      const finalFloor = syncFurnitureCadLayer({
        ...repairedFloor,
        rooms: furnishedRooms,
      });
      const nextFloors = project.floors.map((f, idx) => (idx === floorIdx ? finalFloor : f));
      await onUpdateProject({ floors: nextFloors });
      setSelectedRoomId(furnishedRooms[0]?.id || '');
      setSelectedBlockId(null);
      setStatusNotice(
        `${summary} Auto-furnished all ${extractedRoomCount} rooms calibrated to True North ${project.northAngleDeg}°. I-FURN-VASTU CAD layer synced.`
      );
    } finally {
      setRepairingCad(false);
    }
  };

  const handleFixSingleItem = async (item: FurnitureAuditItem) => {
    await updateRoom(item.roomId, (r) =>
      applySingleFurnitureFix(r, item.blockId, project.northAngleDeg)
    );
    setSelectedRoomId(item.roomId);
    setSelectedBlockId(item.blockId);
    setStatusNotice(
      `Fixed ${item.itemName} in ${item.roomName}: ${item.whatToChange}`
    );
  };

  const handleAutoFixAll = async (scope: 'floor' | 'room') => {
    if (!floor) return;
    if (scope === 'room' && room) {
      const beforeIssues = roomAuditItems.filter((i) => i.severity !== 'optimal').length;
      if (beforeIssues === 0) {
        setStatusNotice(`All furniture in ${room.name} is already Vastu-aligned.`);
        return;
      }
      await updateRoom(room.id, (r) => applyAllRoomFurnitureFixes(r, project.northAngleDeg));
      setStatusNotice(
        `Applied nearest Vastu rotation & position fixes to ${beforeIssues} item${beforeIssues === 1 ? '' : 's'} in ${room.name}. Use Before → After Diff or Revert to compare.`
      );
      return;
    }

    const totalIssues =
      (floorAudit?.criticalCount || 0) + (floorAudit?.needsChangeCount || 0);
    if (totalIssues === 0) {
      setStatusNotice('All placed furniture across this floor plan is already Vastu-compliant.');
      return;
    }

    const fixResult = applyAllFloorFurnitureFixes(floor, project.northAngleDeg);
    const nextFloors = project.floors.map((f, idx) =>
      idx === floorIdx ? fixResult.floor : f
    );
    await onUpdateProject({ floors: nextFloors });
    setStatusNotice(
      `Fixed ${fixResult.fixedCount} non-compliant item${fixResult.fixedCount === 1 ? '' : 's'} across ${fixResult.roomsTouched} room${fixResult.roomsTouched === 1 ? '' : 's'} using nearest Vastu rotation & position adjustments (Score ${fixResult.beforeScore} → ${fixResult.afterScore}/100 · I-FURN-VASTU synced).`
    );
  };

  const handleSyncFurnCadLayer = async () => {
    if (!floor) return;
    const synced = syncFurnitureCadLayer(floor);
    const nextFloors = project.floors.map((f, idx) => (idx === floorIdx ? synced : f));
    await onUpdateProject({ floors: nextFloors });
    setStatusNotice(
      `Synchronized I-FURN-VASTU CAD vector layer with ${totalPlacedBlocks} furniture block${totalPlacedBlocks === 1 ? '' : 's'} in floor feet coordinates.`
    );
  };

  const handleRevertToOriginal = async () => {
    if (!floor) return;
    const nextFloors = project.floors.map((f, idx) =>
      idx === floorIdx
        ? syncFurnitureCadLayer({
            ...f,
            rooms: f.rooms.map((r) => revertRoomFurnitureToOriginal(r)),
          })
        : f
    );
    await onUpdateProject({ floors: nextFloors });
    setStatusNotice('Reverted fixed furniture items back to their original uploaded positions.');
  };

  const applyVariant = async (variantKey: VariantKey) => {
    if (!variants || !room) return;
    await updateRoomFurniture(variants[variantKey], variantKey);
    setSelectedBlockId(variants[variantKey][0]?.id ?? null);
    setStatusNotice(
      `Applied True-North ${variantKey.replace('_', ' ')} layout to ${room.name} (${variants[variantKey].length} blocks calibrated to N ${project.northAngleDeg}°).`
    );
  };

  const autoFurnishRooms = async (variantKey: VariantKey, emptyOnly: boolean) => {
    if (!floor) return;
    let placedCount = 0;
    let touchedRooms = 0;
    const nextFloors = project.floors.map((f, idx) =>
      idx === floorIdx
        ? syncFurnitureCadLayer({
            ...f,
            rooms: f.rooms.map((r) => {
              if (emptyOnly && (r.furniture?.length || 0) > 0) {
                return r;
              }
              const generated = generateThreeFurnitureVariants(r, project.northAngleDeg)[variantKey];
              placedCount += generated.length;
              touchedRooms += 1;
              return {
                ...r,
                furniture: generated,
                activeFurnitureVariant: variantKey,
              };
            }),
          })
        : f
    );
    await onUpdateProject({ floors: nextFloors });
    setStatusNotice(
      emptyOnly
        ? `Furnished ${touchedRooms} empty room${touchedRooms === 1 ? '' : 's'} with ${placedCount} True-North blocks while preserving existing detected furniture.`
        : `Generated ${placedCount} True-North Vastu furniture blocks across all ${floor.rooms.length} rooms (${variantKey.replace('_', ' ')}).`
    );
  };

  const addCatalogBlock = async (catalogId: string, targetRoom: RoomEntity | undefined = room) => {
    if (!targetRoom) return;
    const item = FURNITURE_LIBRARY.find((f) => f.id === catalogId);
    if (!item) return;
    const res = resolveDroppedBlockPlacement({
      room: targetRoom,
      catalogItem: item,
      northAngleDeg: project.northAngleDeg,
      snapToVastuWall: snapMode === 'vastu_wall',
      existingBlocks: targetRoom.furniture || [],
    });
    const placed = res.blocks[0];
    if (!placed) return;
    await updateRoom(targetRoom.id, (r) => ({
      ...r,
      furniture: [...(r.furniture || []), placed],
    }));
    setSelectedRoomId(targetRoom.id);
    setSelectedBlockId(placed.id);
    setStatusNotice(`Placed ${item.name} in ${targetRoom.name} (${res.snappedWallLabel}) · I-FURN-VASTU synced.`);
  };

  const addSuiteToRoom = async (suite: VastuFurnitureSuite, targetRoom: RoomEntity | undefined = room) => {
    if (!targetRoom) return;
    const res = resolveDroppedSuitePlacement({
      room: targetRoom,
      suite,
      northAngleDeg: project.northAngleDeg,
      existingBlocks: targetRoom.furniture || [],
    });
    if (res.blocks.length === 0) return;
    await updateRoom(targetRoom.id, (r) => ({
      ...r,
      furniture: [...(r.furniture || []), ...res.blocks],
    }));
    setSelectedRoomId(targetRoom.id);
    setSelectedBlockId(res.blocks[0].id);
    setStatusNotice(
      `Placed ${suite.name} (${res.blocks.length} True-North Vastu blocks) into ${targetRoom.name} · I-FURN-VASTU synced.`
    );
  };

  const nudgeBlock = useCallback(
    async (
      blockId: string,
      dx: number,
      dy: number,
      rotate90 = false,
      targetRoomId?: string
    ) => {
      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom =
        activeFloor?.rooms.find((r) => r.id === (targetRoomId || room?.id)) ||
        activeFloor?.rooms.find((r) => (r.furniture || []).some((b) => b.id === blockId));
      if (!targetRoom) return;

      const next = (targetRoom.furniture || []).map((b) => {
        if (b.id !== blockId) return b;
        const targetW = rotate90 ? b.depth : b.width;
        const targetD = rotate90 ? b.width : b.depth;
        const clamped = clampBlockInsideRoom(targetRoom, b.x + dx, b.y + dy, targetW, targetD);
        const nextRot = rotate90 ? (b.rotationDeg + 90) % 360 : b.rotationDeg;
        const draft: FurnitureBlock = {
          ...b,
          x: Number(clamped.x.toFixed(2)),
          y: Number(clamped.y.toFixed(2)),
          width: Number(clamped.width.toFixed(2)),
          depth: Number(clamped.depth.toFixed(2)),
          rotationDeg: nextRot,
          source: 'manual',
          manualLocked: true,
          isFixed: false,
        };
        const live = getLiveBlockDirections(targetRoom, draft, latestProject.northAngleDeg);
        return {
          ...draft,
          facingDirection: draft.catalogId.includes('bed')
            ? live.backedCompass
            : live.facingCompass,
        };
      });
      await updateRoomFurniture(next, undefined, targetRoom.id);
    },
    [room?.id, updateRoomFurniture]
  );

  const deleteBlock = useCallback(
    async (blockId: string, targetRoomId?: string) => {
      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom =
        activeFloor?.rooms.find((r) => r.id === (targetRoomId || room?.id)) ||
        activeFloor?.rooms.find((r) => (r.furniture || []).some((b) => b.id === blockId));
      if (!targetRoom) return;
      await updateRoomFurniture(
        (targetRoom.furniture || []).filter((b) => b.id !== blockId),
        undefined,
        targetRoom.id
      );
      setSelectedBlockId(null);
    },
    [room?.id, updateRoomFurniture]
  );

  const rotateBlockBy = useCallback(
    async (blockId: string, deltaDeg: number, targetRoomId?: string) => {
      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom =
        activeFloor?.rooms.find((r) => r.id === (targetRoomId || room?.id)) ||
        activeFloor?.rooms.find((r) => (r.furniture || []).some((b) => b.id === blockId));
      if (!targetRoom) return;

      const swapsDims = Math.abs(deltaDeg) % 180 === 90;
      const next = (targetRoom.furniture || []).map((b) => {
        if (b.id !== blockId) return b;
        const targetW = swapsDims ? b.depth : b.width;
        const targetD = swapsDims ? b.width : b.depth;
        const clamped = clampBlockInsideRoom(targetRoom, b.x, b.y, targetW, targetD);
        const nextRot = ((b.rotationDeg + deltaDeg) % 360 + 360) % 360;
        const draft: FurnitureBlock = {
          ...b,
          x: Number(clamped.x.toFixed(2)),
          y: Number(clamped.y.toFixed(2)),
          width: Number(clamped.width.toFixed(2)),
          depth: Number(clamped.depth.toFixed(2)),
          rotationDeg: nextRot,
          source: 'manual',
          manualLocked: true,
          isFixed: false,
        };
        const live = getLiveBlockDirections(targetRoom, draft, latestProject.northAngleDeg);
        return {
          ...draft,
          facingDirection: draft.catalogId.includes('bed')
            ? live.backedCompass
            : live.facingCompass,
        };
      });
      await updateRoomFurniture(next, undefined, targetRoom.id);
    },
    [room?.id, updateRoomFurniture]
  );

  const duplicateBlock = useCallback(
    async (blockId: string, targetRoomId?: string) => {
      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom =
        activeFloor?.rooms.find((r) => r.id === (targetRoomId || room?.id)) ||
        activeFloor?.rooms.find((r) => (r.furniture || []).some((b) => b.id === blockId));
      if (!targetRoom) return;
      const source = (targetRoom.furniture || []).find((b) => b.id === blockId);
      if (!source) return;
      const clamped = clampBlockInsideRoom(
        targetRoom,
        source.x + 1.2,
        source.y + 1.2,
        source.width,
        source.depth
      );
      const clone: FurnitureBlock = {
        ...source,
        id: `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        x: Number(clamped.x.toFixed(2)),
        y: Number(clamped.y.toFixed(2)),
        width: Number(clamped.width.toFixed(2)),
        depth: Number(clamped.depth.toFixed(2)),
        source: 'manual',
        manualLocked: false,
        isFixed: false,
        originalSnapshot: undefined,
      };
      await updateRoomFurniture([...(targetRoom.furniture || []), clone], undefined, targetRoom.id);
      setSelectedBlockId(clone.id);
      setStatusNotice(`Duplicated ${source.name.split('(')[0].trim()} in ${targetRoom.name}.`);
    },
    [room?.id, updateRoomFurniture]
  );

  const toggleBlockLock = useCallback(
    async (blockId: string, targetRoomId?: string) => {
      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom =
        activeFloor?.rooms.find((r) => r.id === (targetRoomId || room?.id)) ||
        activeFloor?.rooms.find((r) => (r.furniture || []).some((b) => b.id === blockId));
      if (!targetRoom) return;
      let nextLocked = false;
      const next = (targetRoom.furniture || []).map((b) => {
        if (b.id !== blockId) return b;
        nextLocked = !b.manualLocked;
        return { ...b, manualLocked: nextLocked };
      });
      await updateRoomFurniture(next, undefined, targetRoom.id);
      setStatusNotice(
        nextLocked
          ? 'Locked furniture piece against automatic layout changes.'
          : 'Unlocked furniture piece for auto-rearrangement.'
      );
    },
    [room?.id, updateRoomFurniture]
  );

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pxPerFt = 26;
  const pad = 54;
  const svgW = Math.round((room?.width || 12) * pxPerFt + pad * 2);
  const svgH = Math.round((room?.height || 12) * pxPerFt + pad * 2);
  const wfPx = 14;
  const wfPad = 48;
  const wfSvgW = floorBounds ? Math.max(660, Math.round(floorBounds.width * wfPx + wfPad * 2)) : 660;
  const wfSvgH = floorBounds ? Math.max(480, Math.round(floorBounds.height * wfPx + wfPad * 2)) : 480;

  const clientToSvgPoint = useCallback(
    (svgEl: SVGSVGElement, clientX: number, clientY: number, vbW: number, vbH: number) => {
      const ctm = svgEl.getScreenCTM();
      if (ctm) {
        const pt = svgEl.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const local = pt.matrixTransform(ctm.inverse());
        return { sx: local.x, sy: local.y };
      }
      const rect = svgEl.getBoundingClientRect();
      return {
        sx: ((clientX - rect.left) / Math.max(1, rect.width)) * vbW,
        sy: ((clientY - rect.top) / Math.max(1, rect.height)) * vbH,
      };
    },
    []
  );

  const evaluateLibraryDropAtPointer = useCallback(
    (
      clientX: number,
      clientY: number,
      draft: ActiveLibraryDrag
    ): Pick<
      ActiveLibraryDrag,
      'hoveredCanvas' | 'hoveredRoomId' | 'dropXFt' | 'dropYFt' | 'resolution'
    > => {
      if (!floor) {
        return { hoveredCanvas: null, hoveredRoomId: null, resolution: null };
      }

      // 1. Check Single-Room SVG canvas (using exact CTM inverse to eliminate letterboxing drift)
      const srEl = svgRef.current;
      if (viewMode === 'single_room' && srEl && room) {
        const rect = srEl.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const { sx, sy } = clientToSvgPoint(srEl, clientX, clientY, svgW, svgH);
          const dropXFt = Math.max(0, Math.min(room.width, (sx - pad) / pxPerFt));
          const dropYFt = Math.max(0, Math.min(room.height, (sy - pad) / pxPerFt));
          const resolution =
            draft.kind === 'suite' && draft.suite
              ? resolveDroppedSuitePlacement({
                  room,
                  suite: draft.suite,
                  northAngleDeg: project.northAngleDeg,
                  existingBlocks: room.furniture || [],
                })
              : draft.item
                ? resolveDroppedBlockPlacement({
                    room,
                    catalogItem: draft.item,
                    dropXFt,
                    dropYFt,
                    northAngleDeg: project.northAngleDeg,
                    snapToVastuWall: snapMode === 'vastu_wall',
                    manualRotationOffset: draft.manualRotationDeg,
                    existingBlocks: room.furniture || [],
                  })
                : null;
          return {
            hoveredCanvas: 'single_room',
            hoveredRoomId: room.id,
            dropXFt,
            dropYFt,
            resolution,
          };
        }
      }

      // 2. Check Whole-Floor Master Plan SVG canvas (exact CTM inverse)
      const wfEl = wholeFloorSvgRef.current;
      if (viewMode === 'whole_floor' && wfEl && floorBounds) {
        const rect = wfEl.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const { sx, sy } = clientToSvgPoint(wfEl, clientX, clientY, wfSvgW, wfSvgH);
          const floorX = (sx - wfPad) / wfPx + floorBounds.minX;
          const floorY = (sy - wfPad) / wfPx + floorBounds.minY;

          // Find smallest containing room (in case of tight adjacencies)
          const hitRooms = floor.rooms
            .filter(
              (r) =>
                floorX >= r.x &&
                floorX <= r.x + r.width &&
                floorY >= r.y &&
                floorY <= r.y + r.height
            )
            .sort((a, b) => a.width * a.height - b.width * b.height);

          const targetRoom = hitRooms[0];
          if (targetRoom) {
            const dropXFt = Math.max(0, Math.min(targetRoom.width, floorX - targetRoom.x));
            const dropYFt = Math.max(0, Math.min(targetRoom.height, floorY - targetRoom.y));
            const resolution =
              draft.kind === 'suite' && draft.suite
                ? resolveDroppedSuitePlacement({
                    room: targetRoom,
                    suite: draft.suite,
                    northAngleDeg: project.northAngleDeg,
                    existingBlocks: targetRoom.furniture || [],
                  })
                : draft.item
                  ? resolveDroppedBlockPlacement({
                      room: targetRoom,
                      catalogItem: draft.item,
                      dropXFt,
                      dropYFt,
                      northAngleDeg: project.northAngleDeg,
                      snapToVastuWall: snapMode === 'vastu_wall',
                      manualRotationOffset: draft.manualRotationDeg,
                      existingBlocks: targetRoom.furniture || [],
                    })
                  : null;
            return {
              hoveredCanvas: 'whole_floor',
              hoveredRoomId: targetRoom.id,
              dropXFt,
              dropYFt,
              resolution,
            };
          }
        }
      }

      return { hoveredCanvas: null, hoveredRoomId: null, resolution: null };
    },
    [floor, floorBounds, viewMode, room, svgW, svgH, wfSvgW, wfSvgH, project.northAngleDeg, snapMode]
  );

  // Unified global pointer & keyboard (R to rotate, Esc to cancel) handlers for drag-and-drop from CAD Library
  useEffect(() => {
    if (!libraryDrag) return;

    const handleMove = (e: PointerEvent) => {
      const cur = libraryDragRef.current;
      if (!cur) return;
      const moved = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const isNowActive = cur.active || moved > 4;
      if (!isNowActive) return;

      const evalRes = evaluateLibraryDropAtPointer(e.clientX, e.clientY, cur);
      setLibraryDrag({
        ...cur,
        active: true,
        clientX: e.clientX,
        clientY: e.clientY,
        ...evalRes,
      });
    };

    const handleUp = () => {
      const cur = libraryDragRef.current;
      setLibraryDrag(null);
      if (!cur || !cur.active || !cur.hoveredRoomId || !cur.resolution || cur.resolution.blocks.length === 0) {
        return;
      }
      const targetRoom = floor?.rooms.find((r) => r.id === cur.hoveredRoomId);
      if (!targetRoom) return;
      const newBlocks = cur.resolution.blocks;
      void updateRoom(targetRoom.id, (r) => ({
        ...r,
        furniture: [...(r.furniture || []), ...newBlocks],
      }));
      setSelectedRoomId(targetRoom.id);
      setSelectedBlockId(newBlocks[0]?.id ?? null);
      const label = cur.kind === 'suite' ? cur.suite?.name : cur.item?.name;
      setStatusNotice(
        `Dropped ${label || 'Vastu CAD block'} into ${targetRoom.name} (${cur.resolution.snappedWallLabel}) · I-FURN-VASTU synced.`
      );
    };

    const handleKey = (e: KeyboardEvent) => {
      const cur = libraryDragRef.current;
      if (!cur || !cur.active) return;
      if (e.key === 'Escape') {
        setLibraryDrag(null);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        const nextRot = (cur.manualRotationDeg + 90) % 360;
        const updatedDraft = { ...cur, manualRotationDeg: nextRot };
        const evalRes = evaluateLibraryDropAtPointer(cur.clientX, cur.clientY, updatedDraft);
        setLibraryDrag({ ...updatedDraft, ...evalRes });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('keydown', handleKey);
    };
  }, [Boolean(libraryDrag), evaluateLibraryDropAtPointer, floor, updateRoom]);

  const startBlockDragFromLibrary = (
    e: React.PointerEvent,
    item: FurnitureCatalogItem
  ) => {
    if (e.button !== 0) return;
    setLibraryDrag({
      kind: 'block',
      item,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      active: false,
      manualRotationDeg: 0,
      hoveredCanvas: null,
      hoveredRoomId: null,
      resolution: null,
    });
  };

  const startSuiteDragFromLibrary = (
    e: React.PointerEvent,
    suite: VastuFurnitureSuite
  ) => {
    if (e.button !== 0) return;
    setLibraryDrag({
      kind: 'suite',
      suite,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      active: false,
      manualRotationDeg: 0,
      hoveredCanvas: null,
      hoveredRoomId: null,
      resolution: null,
    });
  };

  const clientToRoomFeet = useCallback(
    (
      clientX: number,
      clientY: number,
      mode: 'single_room' | 'whole_floor',
      targetRoom: RoomEntity
    ) => {
      if (mode === 'whole_floor') {
        const wfEl = wholeFloorSvgRef.current;
        if (!wfEl || !floorBounds) return { x: 0, y: 0 };
        const { sx, sy } = clientToSvgPoint(wfEl, clientX, clientY, wfSvgW, wfSvgH);
        const floorX = (sx - wfPad) / wfPx + floorBounds.minX;
        const floorY = (sy - wfPad) / wfPx + floorBounds.minY;
        return {
          x: floorX - targetRoom.x,
          y: floorY - targetRoom.y,
        };
      }
      const svgEl = svgRef.current;
      if (!svgEl) return { x: 0, y: 0 };
      const { sx, sy } = clientToSvgPoint(svgEl, clientX, clientY, svgW, svgH);
      return {
        x: (sx - pad) / pxPerFt,
        y: (sy - pad) / pxPerFt,
      };
    },
    [clientToSvgPoint, floorBounds, wfSvgW, wfSvgH, wfPad, wfPx, svgW, svgH, pad, pxPerFt]
  );

  // Global window pointer listeners for rock-solid block dragging across Single-Room & Whole-Floor
  useEffect(() => {
    if (!dragState) return;

    const handleMove = (ev: PointerEvent) => {
      const cur = dragStateRef.current;
      if (!cur) return;
      const activeFloor = projectRef.current.floors[floorIdxRef.current] || projectRef.current.floors[0];
      const targetRoom = activeFloor?.rooms.find((r) => r.id === cur.roomId);
      const block = targetRoom?.furniture?.find((b) => b.id === cur.blockId);
      if (!targetRoom || !block) return;

      const pt = clientToRoomFeet(ev.clientX, ev.clientY, cur.mode, targetRoom);
      const snappedX = Math.round((pt.x - cur.offsetX) * 4) / 4;
      const snappedY = Math.round((pt.y - cur.offsetY) * 4) / 4;
      const clamped = clampBlockInsideRoom(targetRoom, snappedX, snappedY, block.width, block.depth);
      const moved =
        cur.moved ||
        Math.hypot(clamped.x - cur.startX, clamped.y - cur.startY) > 0.05;
      const updated = {
        ...cur,
        currentX: clamped.x,
        currentY: clamped.y,
        moved,
      };
      dragStateRef.current = updated;
      setDragState(updated);
    };

    const commitDrag = () => {
      const finalDrag = dragStateRef.current;
      dragStateRef.current = null;
      setDragState(null);
      if (!finalDrag || !finalDrag.moved) return;

      const latestProject = projectRef.current;
      const activeFloor = latestProject.floors[floorIdxRef.current] || latestProject.floors[0];
      const targetRoom = activeFloor?.rooms.find((r) => r.id === finalDrag.roomId);
      if (!targetRoom) return;

      const next = (targetRoom.furniture || []).map((b) => {
        if (b.id !== finalDrag.blockId) return b;
        const draft: FurnitureBlock = {
          ...b,
          x: Number(finalDrag.currentX.toFixed(2)),
          y: Number(finalDrag.currentY.toFixed(2)),
          source: 'manual',
          manualLocked: true,
          isFixed: false,
        };
        const live = getLiveBlockDirections(targetRoom, draft, latestProject.northAngleDeg);
        return {
          ...draft,
          facingDirection: draft.catalogId.includes('bed')
            ? live.backedCompass
            : live.facingCompass,
        };
      });
      void updateRoomFurniture(next, undefined, targetRoom.id);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', commitDrag);
    window.addEventListener('pointercancel', commitDrag);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', commitDrag);
      window.removeEventListener('pointercancel', commitDrag);
    };
  }, [Boolean(dragState), clientToRoomFeet, updateRoomFurniture]);

  // Keyboard shortcuts for selected furniture block (arrows to nudge, R/Shift+R rotate, Ctrl+D duplicate, L lock, Esc deselect, Delete remove)
  useEffect(() => {
    if (!selectedBlockId || canvasMode === 'fixed_preview') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const step = e.shiftKey ? 1.5 : 0.5;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void nudgeBlock(selectedBlockId, -step, 0, false, selectedRoomId);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void nudgeBlock(selectedBlockId, step, 0, false, selectedRoomId);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        void nudgeBlock(selectedBlockId, 0, -step, false, selectedRoomId);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        void nudgeBlock(selectedBlockId, 0, step, false, selectedRoomId);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        void duplicateBlock(selectedBlockId, selectedRoomId);
      } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void rotateBlockBy(selectedBlockId, e.shiftKey ? -90 : 90, selectedRoomId);
      } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void toggleBlockLock(selectedBlockId, selectedRoomId);
      } else if (e.key === 'Escape') {
        setSelectedBlockId(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        void deleteBlock(selectedBlockId, selectedRoomId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBlockId, selectedRoomId, canvasMode, nudgeBlock, rotateBlockBy, duplicateBlock, toggleBlockLock, deleteBlock]);

  if (!floor || !room || !floorAudit) {
    return (
      <div className="bg-white border border-[#DDD2C6] p-8 text-xs text-[#5A625E]">
        Upload a floor plan or add rooms in Drawing Studio first to audit existing furniture and generate True-North Vastu layouts.
      </div>
    );
  }

  const selectedBlock = (room.furniture || []).find((b) => b.id === selectedBlockId) || null;
  const selectedAudit = selectedBlock ? auditByBlockId.get(selectedBlock.id) : null;
  const doorBox = getDoorSwingBox(room);

  const handleBlockPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    b: FurnitureBlock,
    mode: 'single_room' | 'whole_floor' = 'single_room',
    ownerRoom: RoomEntity = room
  ) => {
    if (canvasMode === 'fixed_preview' || e.button !== 0) return;
    e.stopPropagation();
    if (ownerRoom.id !== selectedRoomId) {
      setSelectedRoomId(ownerRoom.id);
    }
    setSelectedBlockId(b.id);
    const pt = clientToRoomFeet(e.clientX, e.clientY, mode, ownerRoom);
    const nextDrag = {
      mode,
      roomId: ownerRoom.id,
      blockId: b.id,
      pointerId: e.pointerId,
      offsetX: pt.x - b.x,
      offsetY: pt.y - b.y,
      startX: b.x,
      startY: b.y,
      currentX: b.x,
      currentY: b.y,
      moved: false,
    };
    dragStateRef.current = nextDrag;
    setDragState(nextDrag);
  };

  const filteredLibrary = FURNITURE_LIBRARY.filter((f) => {
    if (libraryFilter !== 'all' && f.category !== libraryFilter) return false;
    if (recommendedOnly && f.idealRoomTypes && !f.idealRoomTypes.includes(room.roomType)) {
      return false;
    }
    if (librarySearch.trim()) {
      const q = librarySearch.trim().toLowerCase();
      return (
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.vastuRule.toLowerCase().includes(q) ||
        (f.badgeLabel || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredSuites = VASTU_FURNITURE_SUITES.filter((s) => {
    if (recommendedOnly && !s.targetRoomTypes.includes(room.roomType)) return false;
    if (librarySearch.trim()) {
      const q = librarySearch.trim().toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.vastuSummary.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const visibleAuditItems = useMemo(() => {
    const base = viewMode === 'whole_floor' ? floorAudit.items : roomAuditItems;
    if (auditFilter === 'issues') return base.filter((i) => i.severity !== 'optimal');
    if (auditFilter === 'optimal') return base.filter((i) => i.severity === 'optimal');
    return base;
  }, [viewMode, floorAudit.items, roomAuditItems, auditFilter]);

  const totalActionableIssues = floorAudit.criticalCount + floorAudit.needsChangeCount;
  const roomActionableIssues = roomAuditItems.filter((i) => i.severity !== 'optimal').length;

  const renderDoorSwingArc = () => {
    const rw = room.width * pxPerFt;
    const rh = room.height * pxPerFt;
    const swing = Math.min(3 * pxPerFt, Math.min(rw, rh) * 0.34);
    const wall = room.doorWall || 'N';

    const doorClearanceShade = (
      <rect
        x={pad + doorBox.x * pxPerFt}
        y={pad + doorBox.y * pxPerFt}
        width={doorBox.w * pxPerFt}
        height={doorBox.h * pxPerFt}
        fill="#9E533B"
        fillOpacity="0.08"
        stroke="#9E533B"
        strokeWidth="0.8"
        strokeDasharray="3 3"
        pointerEvents="none"
      />
    );

    if (wall === 'N') {
      const startX = pad + rw * 0.38;
      return (
        <g pointerEvents="none">
          {doorClearanceShade}
          <line x1={startX} y1={pad} x2={startX + swing} y2={pad} stroke="#FFFFFF" strokeWidth="4.5" />
          <line x1={startX} y1={pad} x2={startX} y2={pad + swing} stroke="#9E533B" strokeWidth="1.6" />
          <path
            d={`M ${startX + swing} ${pad} A ${swing} ${swing} 0 0 1 ${startX} ${pad + swing}`}
            fill="none"
            stroke="#9E533B"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />
        </g>
      );
    }
    if (wall === 'S') {
      const startX = pad + rw * 0.38;
      return (
        <g pointerEvents="none">
          {doorClearanceShade}
          <line x1={startX} y1={pad + rh} x2={startX + swing} y2={pad + rh} stroke="#FFFFFF" strokeWidth="4.5" />
          <line x1={startX} y1={pad + rh} x2={startX} y2={pad + rh - swing} stroke="#9E533B" strokeWidth="1.6" />
          <path
            d={`M ${startX + swing} ${pad + rh} A ${swing} ${swing} 0 0 0 ${startX} ${pad + rh - swing}`}
            fill="none"
            stroke="#9E533B"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />
        </g>
      );
    }
    if (wall === 'E') {
      const startY = pad + rh * 0.38;
      return (
        <g pointerEvents="none">
          {doorClearanceShade}
          <line x1={pad + rw} y1={startY} x2={pad + rw} y2={startY + swing} stroke="#FFFFFF" strokeWidth="4.5" />
          <line x1={pad + rw} y1={startY} x2={pad + rw - swing} y2={startY} stroke="#9E533B" strokeWidth="1.6" />
          <path
            d={`M ${pad + rw} ${startY + swing} A ${swing} ${swing} 0 0 1 ${pad + rw - swing} ${startY}`}
            fill="none"
            stroke="#9E533B"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />
        </g>
      );
    }
    const startY = pad + rh * 0.38;
    return (
      <g pointerEvents="none">
        {doorClearanceShade}
        <line x1={pad} y1={startY} x2={pad} y2={startY + swing} stroke="#FFFFFF" strokeWidth="4.5" />
        <line x1={pad} y1={startY} x2={pad + swing} y2={startY} stroke="#9E533B" strokeWidth="1.6" />
        <path
          d={`M ${pad} ${startY + swing} A ${swing} ${swing} 0 0 0 ${pad + swing} ${startY}`}
          fill="none"
          stroke="#9E533B"
          strokeDasharray="4 3"
          strokeWidth="1.2"
        />
      </g>
    );
  };

  // Whole-floor coordinate transforms (wfPx, wfPad, wfSvgW, wfSvgH defined above for drag hit-testing)
  const wfx = (x: number) => (floorBounds ? (x - floorBounds.minX) * wfPx + wfPad : wfPad);
  const wfy = (y: number) => (floorBounds ? (y - floorBounds.minY) * wfPx + wfPad : wfPad);

  const renderAuditSidebar = () => (
    <div className="xl:col-span-4 bg-white border border-[#DDD2C6] flex flex-col">
      {/* Tab Header */}
      <div className="grid grid-cols-2 border-b border-[#DDD2C6] bg-[#F7F2EC]">
        <button
          type="button"
          onClick={() => setRightTab('audit')}
          className={`px-3 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            rightTab === 'audit'
              ? 'border-[#A64E35] text-[#A64E35] bg-white'
              : 'border-transparent text-[#5A625E] hover:text-[#231C18]'
          }`}
        >
          Vastu Audit &amp; Fixes ({viewMode === 'whole_floor' ? totalActionableIssues : roomActionableIssues})
        </button>
        <button
          type="button"
          onClick={() => setRightTab('library')}
          className={`px-3 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            rightTab === 'library'
              ? 'border-[#A64E35] text-[#A64E35] bg-white'
              : 'border-transparent text-[#5A625E] hover:text-[#231C18]'
          }`}
        >
          CAD Block Library
        </button>
      </div>

      {rightTab === 'audit' ? (
        <div className="p-4 space-y-3.5">
          {/* Compact Score + Filter Header */}
          <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#231C18]">
                {viewMode === 'whole_floor' ? 'Floor Furniture Vastu Score' : `${room.name} Audit`}
              </span>
              <span className="font-mono font-semibold tabular-nums text-[#A64E35]">
                {floorAudit.furnitureVastuScore}/100
                {floorAudit.projectedFixedScore > floorAudit.furnitureVastuScore && (
                  <span className="text-[#9E533B]"> → {floorAudit.projectedFixedScore}</span>
                )}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[11px] tabular-nums">
              <div className="py-1 bg-[#FEF2F2] border border-[#F5C2C0] text-[#B42318]">
                {floorAudit.criticalCount} Critical
              </div>
              <div className="py-1 bg-[#FFF7ED] border border-[#F5D0A9] text-[#B45309]">
                {floorAudit.needsChangeCount} Change
              </div>
              <div className="py-1 bg-[#F5EBE4] border border-[#E0C9BA] text-[#9E533B]">
                {floorAudit.alignedCount} Aligned
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex border border-[#DDD2C6] bg-[#F7F2EC]">
              {(['all', 'issues', 'optimal'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAuditFilter(f)}
                  className={`px-2.5 py-1 text-[11px] capitalize cursor-pointer ${
                    auditFilter === f
                      ? 'bg-[#A64E35] text-white font-medium'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  {f === 'issues' ? 'Needs Fix' : f === 'optimal' ? 'Aligned' : 'All'}
                </button>
              ))}
            </div>
            {((viewMode === 'whole_floor' && totalActionableIssues > 0) ||
              (viewMode === 'single_room' && roomActionableIssues > 0)) && (
              <button
                type="button"
                onClick={() => void handleAutoFixAll(viewMode === 'whole_floor' ? 'floor' : 'room')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] cursor-pointer"
              >
                <Wrench className="w-3 h-3" />
                Fix All
              </button>
            )}
          </div>

          {/* Audit Cards */}
          <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
            {visibleAuditItems.length === 0 ? (
              <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] text-xs text-[#5A625E] text-center">
                {auditFilter === 'issues'
                  ? 'No furniture Vastu violations in this scope.'
                  : 'No furniture items placed yet. Use Auto-Furnish or add blocks from the CAD Library.'}
              </div>
            ) : (
              visibleAuditItems.map((item) => {
                const isSelected = item.blockId === selectedBlockId && item.roomId === room.id;
                const sevLabel =
                  item.severity === 'critical'
                    ? 'CRITICAL'
                    : item.severity === 'needs_change'
                      ? 'NEEDS CHANGE'
                      : 'ALIGNED';
                const sevClass =
                  item.severity === 'critical'
                    ? 'text-[#B42318] bg-[#FEF2F2] border-[#F5C2C0]'
                    : item.severity === 'needs_change'
                      ? 'text-[#B45309] bg-[#FFF7ED] border-[#F5D0A9]'
                      : 'text-[#9E533B] bg-[#F5EBE4] border-[#E0C9BA]';

                return (
                  <div
                    key={`${item.roomId}_${item.blockId}`}
                    className={`p-3 border transition-colors space-y-2 ${
                      isSelected
                        ? 'border-[#A64E35] bg-[#F6FAF7]'
                        : 'border-[#DDD2C6] bg-white hover:border-[#B8B4A7]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold border ${sevClass}`}>
                            {sevLabel}
                          </span>
                          {item.isDetectedExisting && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono text-[#6B511B] bg-[#F7ECE4] border border-[#DFC9B8]">
                              DETECTED
                            </span>
                          )}
                          {item.scoreGain > 0 && (
                            <span className="font-mono text-[10px] font-semibold text-[#9E533B] tabular-nums">
                              +{item.scoreGain} pts
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-[#231C18] mt-1">
                          {item.itemName}
                          {viewMode === 'whole_floor' && (
                            <span className="font-normal text-[#5A625E]"> · {item.roomName}</span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-[#7A817C]">{item.ruleChecked}</div>
                      </div>
                    </div>

                    <div className="text-[11px] text-[#3F4743] leading-relaxed">
                      <span className="font-semibold text-[#231C18]">Current: </span>
                      {item.currentIssue}
                    </div>

                    {item.severity !== 'optimal' && (
                      <div className="p-2 bg-[#F7F2EC] border-l-2 border-[#A64E35] text-[11px] text-[#2B211C] leading-relaxed">
                        <span className="font-semibold">What to Change: </span>
                        {item.whatToChange}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRoomId(item.roomId);
                          setSelectedBlockId(item.blockId);
                          setViewMode('single_room');
                        }}
                        className="text-[11px] font-medium text-[#5A625E] hover:text-[#A64E35] cursor-pointer"
                      >
                        Inspect in Room →
                      </button>
                      {item.severity !== 'optimal' && (
                        <button
                          type="button"
                          onClick={() => void handleFixSingleItem(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] hover:bg-[#8B3E28] text-white cursor-pointer"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          Fix This Item
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* Tab 2: Drag-and-Drop Vastu Architectural Block & Suite Library */
        <div className="p-4 space-y-3">
          {/* Sub-tabs: Individual Blocks vs Pre-Aligned Suites */}
          <div className="grid grid-cols-2 border border-[#DDD2C6] bg-[#F7F2EC]">
            <button
              type="button"
              onClick={() => setLibrarySubTab('blocks')}
              className={`px-2.5 py-2 text-[11px] font-semibold cursor-pointer ${
                librarySubTab === 'blocks'
                  ? 'bg-[#A64E35] text-white'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              CAD Blocks ({FURNITURE_LIBRARY.length})
            </button>
            <button
              type="button"
              onClick={() => setLibrarySubTab('suites')}
              className={`px-2.5 py-2 text-[11px] font-semibold cursor-pointer inline-flex items-center justify-center gap-1 ${
                librarySubTab === 'suites'
                  ? 'bg-[#A64E35] text-white'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <Package className="w-3 h-3" />
              Vastu Suites ({VASTU_FURNITURE_SUITES.length})
            </button>
          </div>

          <div className="text-[11px] text-[#5A625E] leading-snug bg-[#F7F2EC] border border-[#DDD2C6] px-2.5 py-2">
            <strong className="text-[#A64E35]">Drag onto any room</strong> on the Whole-Floor or Single-Room CAD canvas (press <kbd className="font-mono px-1 bg-white border border-[#D8D4C9]">R</kbd> while dragging to rotate 90°), or click <strong>+ Add</strong>.
          </div>

          {/* Search & Room Recommendation Filter */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#7A817C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={librarySearch}
                onChange={(e) => setLibrarySearch(e.target.value)}
                placeholder={librarySubTab === 'blocks' ? 'Search beds, L-sofa, safe, RO...' : 'Search room suites...'}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-[#DDD2C6] focus:outline-none focus:border-[#A64E35]"
              />
            </div>
            <button
              type="button"
              onClick={() => setRecommendedOnly((v) => !v)}
              title={`Filter to items ideal for ${room.name}`}
              className={`px-2 py-1.5 text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                recommendedOnly
                  ? 'bg-[#F5EBE4] border-[#A64E35] text-[#A64E35]'
                  : 'bg-[#F7F2EC] border-[#DDD2C6] text-[#5A625E]'
              }`}
            >
              For {room.name.slice(0, 10)}
            </button>
          </div>

          {librarySubTab === 'blocks' ? (
            <>
              <div className="flex flex-wrap gap-1">
                {[
                  'all',
                  'bedroom',
                  'living',
                  'kitchen',
                  'dining',
                  'office',
                  'sanitary',
                  'storage',
                  'hospitality',
                  'pooja',
                ].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setLibraryFilter(cat)}
                    className={`px-2 py-0.5 text-[10px] font-mono uppercase border cursor-pointer ${
                      libraryFilter === cat
                        ? 'bg-[#A64E35] text-white border-[#A64E35]'
                        : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:border-[#A64E35]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                {filteredLibrary.length === 0 ? (
                  <div className="p-4 text-center text-xs text-[#5A625E] bg-[#F7F2EC] border border-[#DDD2C6]">
                    No CAD blocks match this filter. Clear search or disable room filter.
                  </div>
                ) : (
                  filteredLibrary.map((item) => (
                    <div
                      key={item.id}
                      onPointerDown={(e) => startBlockDragFromLibrary(e, item)}
                      className="p-2.5 bg-[#F7F2EC] hover:bg-[#F2F6F3] border border-[#DDD2C6] hover:border-[#A64E35] flex items-start gap-2.5 cursor-grab active:cursor-grabbing select-none transition-colors"
                    >
                      <div className="flex flex-col items-center gap-1 pt-0.5">
                        <CadBlockThumbnail item={item} />
                        <span className="font-mono text-[9px] text-[#7A817C] tabular-nums">
                          {item.widthFt}×{item.depthFt}ft
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-[#231C18] truncate">
                            {item.name}
                          </span>
                          <GripVertical className="w-3.5 h-3.5 text-[#9E9B90] shrink-0" />
                        </div>
                        {item.badgeLabel && (
                          <div className="text-[10px] font-mono text-[#A64E35] mt-0.5">
                            {item.badgeLabel}
                          </div>
                        )}
                        <div className="text-[11px] text-[#5A625E] mt-0.5 leading-snug line-clamp-2">
                          {item.vastuRule}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-[9px] uppercase text-[#7A817C]">
                            Drag or click
                          </span>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => void addCatalogBlock(item.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            /* Pre-Aligned Multi-Piece Vastu Room Suites */
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {filteredSuites.map((suite) => (
                <div
                  key={suite.id}
                  onPointerDown={(e) => startSuiteDragFromLibrary(e, suite)}
                  className="p-3 bg-[#F7F2EC] hover:bg-[#F2F6F3] border border-[#DDD2C6] hover:border-[#A64E35] space-y-2 cursor-grab active:cursor-grabbing select-none transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#231C18]">{suite.name}</div>
                      <div className="text-[10px] font-mono text-[#9E533B] mt-0.5">
                        {suite.items.length} Pre-Aligned Blocks · {suite.vastuSummary}
                      </div>
                    </div>
                    <GripVertical className="w-3.5 h-3.5 text-[#9E9B90] shrink-0 mt-0.5" />
                  </div>
                  <p className="text-[11px] text-[#5A625E] leading-snug">{suite.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {suite.items.map((spec, idx) => {
                      const lib = FURNITURE_LIBRARY.find((f) => f.id === spec.catalogId);
                      return (
                        <span
                          key={`${suite.id}_${idx}`}
                          className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-[#DDD2C6] text-[#3B403D]"
                        >
                          {lib ? lib.name.split('(')[0].trim() : spec.catalogId}
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] font-mono text-[#7A817C]">
                      Drag onto any room
                    </span>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => void addSuiteToRoom(suite)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Place Suite
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* 1-Click Multi-View CAD Recovery Banner for already-saved DXF sheets with ODU/Section frames */}
      {needsMultiViewRepair && (
        <div className="bg-[#FFF7ED] border border-[#E5B87B] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 max-w-3xl">
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-[#7C2D12]">
                Multi-View CAD Sheet Detected (SECTION / WINDOW / ODU Outer Frames Found)
              </div>
              <p className="text-[#9A3412] leading-relaxed">
                This saved DXF sheet currently has outer framing polylines mapped instead of the individual floor-plan rooms embedded inside the CAD vectors. Click to isolate the active floor plan, strip section/elevation strips, extract real dimensioned rooms, and re-align all furniture cleanly inside room walls.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={repairingCad}
            onClick={() => void handleRepairMultiViewCad()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5 text-[#E6D5A9]" />
            {repairingCad ? 'Isolating Real Floor Plan...' : 'Fix Multi-View CAD Plan (Extract Real Rooms)'}
          </button>
        </div>
      )}

      {/* Finalized Project Read-Only Guard */}
      {project.status === 'finalized' && (
        <div className="bg-[#F7ECE4] border border-[#DF8565] rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#6B511B]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              <strong>Project Finalized:</strong> Reopen this project to drag, rotate, or auto-fix furniture blocks.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onUpdateProject({ status: 'in_review' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Unlock className="w-3.5 h-3.5" />
            Reopen for Editing
          </button>
        </div>
      )}

      {/* Top Control Bar & KPI Audit Strip */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2520]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
              Interior Posture &amp; Ergonomic CAD Studio · True North {project.northAngleDeg}°
            </div>
            <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
              Furniture Placement &amp; Vastu Diff Studio
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#9AA9A1]">Posture</span>
              <span className="text-lg font-semibold text-[#DF8565]">{floorAudit.furnitureVastuScore}/100</span>
              {floorAudit.projectedFixedScore > floorAudit.furnitureVastuScore && (
                <span className="text-[11px] text-[#7AD5A7]">→ {floorAudit.projectedFixedScore}</span>
              )}
            </div>
            {onNavigate && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate('drawing_studio')}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#E8E2D5] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                >
                  2D Plan
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('studio_3d')}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#E8E2D5] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                >
                  3D Massing
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="p-5 space-y-4 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Whole Floor vs Single Room */}
            <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('whole_floor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewMode === 'whole_floor'
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Entire Floor Plan
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single_room')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewMode === 'single_room'
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Single Room Editor
              </button>
            </div>

            {/* Current / Diff / Fixed Preview Mode */}
            <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] border border-[#DDD2C6]">
              <button
                type="button"
                onClick={() => setCanvasMode('current')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  canvasMode === 'current'
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Current
              </button>
              <button
                type="button"
                onClick={() => setCanvasMode('diff')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  canvasMode === 'diff'
                    ? 'bg-white text-[#A64E35] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                <GitCompareArrows className="w-3.5 h-3.5" />
                Before → After Diff
              </button>
              <button
                type="button"
                onClick={() => setCanvasMode('fixed_preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  canvasMode === 'fixed_preview'
                    ? 'bg-white text-[#A64E35] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Fixed Preview
              </button>
            </div>

            {/* Magnetic True-North Vastu Wall Snap Toggle */}
            <button
              type="button"
              onClick={() => setSnapMode((m) => (m === 'vastu_wall' ? 'free' : 'vastu_wall'))}
              title="Toggle magnetic True-North Vastu wall snapping during drag-and-drop"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap ${
                snapMode === 'vastu_wall'
                  ? 'bg-[#F5EBE4] border-[#A64E35] text-[#A64E35]'
                  : 'bg-[#F7F2EC] border-[#DDD2C6] text-[#5A625E]'
              }`}
            >
              {snapMode === 'vastu_wall' ? (
                <>
                  <Magnet className="w-3.5 h-3.5" />
                  Vastu Snap: ON
                </>
              ) : (
                <>
                  <Move className="w-3.5 h-3.5" />
                  Free Place
                </>
              )}
            </button>

            {/* Visual Diagnostic Overlay Toggle (CAD Primitives + Color-Coded Compliance Borders) */}
            <button
              type="button"
              onClick={() => setDiagnosticOverlay((v) => !v)}
              aria-pressed={diagnosticOverlay}
              title="Highlight CAD primitives and furniture objects with color-coded borders (green compliant, amber change, red non-compliant) to inspect spatial sync"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap transition-colors ${
                diagnosticOverlay
                  ? 'bg-[#231C18] border-[#231C18] text-white'
                  : 'bg-[#F7F2EC] border-[#DDD2C6] text-[#231C18] hover:border-[#A64E35]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Visual Diagnostic Overlay: {diagnosticOverlay ? 'ON' : 'OFF'}
            </button>

            {project.floors.length > 1 && (
              <select
                value={floorIdx}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setFloorIdx(i);
                  setSelectedRoomId(project.floors[i]?.rooms[0]?.id || '');
                }}
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6]"
              >
                {project.floors.map((f, idx) => (
                  <option key={f.id} value={idx}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}

            <select
              value={room.id}
              onChange={(e) => {
                setSelectedRoomId(e.target.value);
                setSelectedBlockId(null);
                onFocusRoom?.(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs font-medium bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18]"
            >
              {floor.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.width}×{r.height} ft · {r.furniture?.length || 0} pcs)
                </option>
              ))}
            </select>
          </div>

          {/* Export & Report Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  exportFloorPlanToSvg(
                    floor,
                    project.northAngleDeg,
                    `${project.name} Furniture Plan`,
                    true
                  ),
                  `${project.name.replace(/\s+/g, '_')}_Furniture_Plan.svg`,
                  'image/svg+xml'
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#231C18] bg-white hover:bg-[#F7F6F2] border border-[#DDD2C6] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  exportFloorPlanToDxf(floor),
                  `${project.name.replace(/\s+/g, '_')}_Furniture.dxf`,
                  'application/dxf'
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#231C18] bg-white hover:bg-[#F7F6F2] border border-[#DDD2C6] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              DXF
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Report &amp; PDF
              </button>
            )}
          </div>
        </div>

        {/* 1-Click Furniture Audit & Fix Action Bar */}
        <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-[#231C18] inline-flex items-center gap-2 flex-wrap">
              <Compass className="w-3.5 h-3.5 text-[#A64E35]" />
              <span>
                True-North Furniture Audit (N {project.northAngleDeg}° · {totalPlacedBlocks} items across {floor.rooms.length} rooms)
              </span>
              {floorAudit.detectedExistingCount > 0 && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 bg-[#F7ECE4] border border-[#DFC9B8] text-[#6B511B]">
                  {floorAudit.detectedExistingCount} detected from uploaded plan
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#5A625E]">
              {totalActionableIssues > 0
                ? `${floorAudit.criticalCount} critical & ${floorAudit.needsChangeCount} adjustment${floorAudit.needsChangeCount === 1 ? '' : 's'} detected. Click Auto-Fix All Violations or fix items individually with live Before → After arrows.`
                : 'Every placed piece of furniture passes True-North Vastu, door-swing clearance, and overlap checks.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunNonStructuralSolver()}
              disabled={totalPlacedBlocks === 0}
              title="Constraint-aware Vastu solver that optimizes bed, stove, desk, and sofa placements while respecting locked RCC columns, 90° door swings, and 2.5 ft walkways"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] disabled:opacity-45 cursor-pointer disabled:cursor-default whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Zero-Demo Auto-Solver
            </button>

            <button
              type="button"
              onClick={() => void handleAutoFixAll('floor')}
              disabled={totalActionableIssues === 0}
              title="Resolve all non-compliant furniture issues across the entire floor plan using nearest Vastu-compliant rotation & position adjustments"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-45 cursor-pointer disabled:cursor-default whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              {totalActionableIssues > 0
                ? `Fix All (${totalActionableIssues} Floor Issues)`
                : 'Fix All (All Compliant)'}
            </button>

            {viewMode === 'single_room' && roomActionableIssues > 0 && (
              <button
                type="button"
                onClick={() => void handleAutoFixAll('room')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Fix {room.name} ({roomActionableIssues})
              </button>
            )}

            {emptyRoomCount > 0 && (
              <button
                type="button"
                onClick={() => void autoFurnishRooms('vastu_priority', true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Furnish {emptyRoomCount} Empty Room{emptyRoomCount === 1 ? '' : 's'}
              </button>
            )}

            <button
              type="button"
              onClick={() => void autoFurnishRooms('vastu_priority', false)}
              className="px-3 py-1.5 text-xs font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
            >
              Regenerate Vastu-Priority Plan
            </button>

            {hasRevertableSnapshots && (
              <button
                type="button"
                onClick={() => void handleRevertToOriginal()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#6B511B] bg-[#F7ECE4] hover:bg-[#F3E8CE] border border-[#DFC9B8] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert to Original
              </button>
            )}
          </div>
        </div>

        {statusNotice && (
          <div className="px-3.5 py-2.5 text-xs bg-[#F5EBE4] border border-[#E0C9BA] text-[#2B211C] flex items-center justify-between gap-2">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[11px] font-mono underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Three True-North Furniture Layout Alternatives for Selected Room */}
        {viewMode === 'single_room' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  key: 'vastu_priority' as const,
                  title: 'Option 1 · Vastu-Priority Layout',
                  desc: `Anchors headboards, heavy storage, & cooking hobs strictly to True-North calibrated cardinal walls (N ${project.northAngleDeg}°).`,
                },
                {
                  key: 'balanced' as const,
                  title: 'Option 2 · Balanced Vastu & Ergonomics',
                  desc: 'Optimizes 36"+ walkways, door-swing clearance, and classical directional alignment without collisions.',
                },
                {
                  key: 'max_function' as const,
                  title: 'Option 3 · Maximum Functionality',
                  desc: 'Maximizes storage & seating capacity while avoiding cardinal Vastu faults.',
                },
              ] as const
            ).map((v) => {
              const active = room.activeFurnitureVariant === v.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => void applyVariant(v.key)}
                  className={`text-left p-3.5 border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F5EBE4] border-[#A64E35]'
                      : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#A64E35]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-semibold text-[#231C18]">
                      {v.title}
                    </span>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#A64E35]" />}
                  </div>
                  <p className="text-[11px] text-[#5A625E] mt-1 leading-relaxed">{v.desc}</p>
                </button>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {/* Main Split Workspace: Canvas (8 cols) + Audit / Library (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {viewMode === 'whole_floor' && floorBounds && floorBrahma ? (
          <div className="xl:col-span-8 bg-white border border-[#DDD2C6] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Whole-Floor Furniture Master Plan — {floor.label}
                </h3>
                <p className="text-xs text-[#5A625E] font-mono tabular-nums">
                  {Math.round(floorBounds.width)}×{Math.round(floorBounds.height)} ft · True North {project.northAngleDeg}° ·{' '}
                  {canvasMode === 'diff'
                    ? 'Dashed red = Current fault · Solid green = Recommended fix'
                    : canvasMode === 'fixed_preview'
                      ? 'Previewing all rooms with Vastu fixes applied'
                      : 'Drag blocks directly · Press R to rotate · Double-click room to zoom'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedBlock && (
                  <>
                    <span className="text-[11px] font-mono text-[#A64E35] bg-[#F5EBE4] border border-[#E0C9BA] px-2 py-1">
                      {selectedBlock.name.split('(')[0].trim()} · ({selectedBlock.x.toFixed(1)}, {selectedBlock.y.toFixed(1)} ft) · {selectedBlock.rotationDeg}°
                    </span>
                    <button
                      type="button"
                      onClick={() => void nudgeBlock(selectedBlock.id, -0.5, 0, false, room.id)}
                      className="px-1.5 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge left 0.5 ft"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => void nudgeBlock(selectedBlock.id, 0.5, 0, false, room.id)}
                      className="px-1.5 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge right 0.5 ft"
                    >
                      →
                    </button>
                    <button
                      type="button"
                      onClick={() => void nudgeBlock(selectedBlock.id, 0, -0.5, false, room.id)}
                      className="px-1.5 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge up 0.5 ft"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => void nudgeBlock(selectedBlock.id, 0, 0.5, false, room.id)}
                      className="px-1.5 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge down 0.5 ft"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => void nudgeBlock(selectedBlock.id, 0, 0, true, room.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                      title="Rotate 90° clockwise (R)"
                    >
                      <RotateCw className="w-3 h-3" />
                      90°
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteBlock(selectedBlock.id, room.id)}
                      className="p-1 text-[#B42318] border border-[#DDD2C6] hover:bg-[#FDF1F0] cursor-pointer"
                      title="Delete selected furniture block"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setViewMode('single_room')}
                  className="px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer"
                >
                  Open Room Editor ({room.name})
                </button>
              </div>
            </div>

            <div className="cad-grid-bg border border-[#DDD2C6] p-4 relative overflow-x-auto">
              {/* True North Compass Rose */}
              <div className="absolute top-3 right-3 bg-white/95 border border-[#DDD2C6] p-1.5 flex flex-col items-center z-10">
                <svg width="38" height="38" viewBox="-22 -22 44 44">
                  <circle cx="0" cy="0" r="18" fill="#F7F2EC" stroke="#D8D4C9" strokeWidth="1" />
                  <g transform={`rotate(${project.northAngleDeg})`}>
                    <polygon points="0,-14 4.5,3 0,-1 -4.5,3" fill="#B42318" />
                    <polygon points="0,14 3.5,3 0,6 -3.5,3" fill="#9E533B" />
                    <text
                      x="0"
                      y="-15"
                      textAnchor="middle"
                      fontSize="6.5"
                      fontWeight="700"
                      fill="#A64E35"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      N
                    </text>
                  </g>
                </svg>
              </div>

              <svg
                ref={wholeFloorSvgRef}
                viewBox={`0 0 ${wfSvgW} ${wfSvgH}`}
                className={`w-full max-h-[560px] h-auto mx-auto ${
                  libraryDrag?.active ? 'cursor-copy' : ''
                }`}
              >
                <defs>
                  <marker
                    id="wf-fix-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="5"
                    markerHeight="5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#A64E35" />
                  </marker>
                </defs>

                {floor.rasterPreviewDataUrl && (
                  <image
                    href={floor.rasterPreviewDataUrl}
                    x={wfx(floorBounds.minX)}
                    y={wfy(floorBounds.minY)}
                    width={floorBounds.width * wfPx}
                    height={floorBounds.height * wfPx}
                    preserveAspectRatio={
                      floor.cadVectorPrimitives && floor.cadVectorPrimitives.length > 0
                        ? 'none'
                        : 'xMidYMid meet'
                    }
                    opacity={diagnosticOverlay ? 0.25 : 0.78}
                  />
                )}

                {/* Visual Diagnostic Overlay: CAD Vector Primitives + Bounds Alignment Frame */}
                {diagnosticOverlay && (
                  <g data-diagnostic-cad-primitives="true" pointerEvents="none">
                    {floor.cadVectorPrimitives &&
                      floor.cadVectorPrimitives.length > 0 &&
                      renderDiagnosticCadPrimitives(
                        floor.cadVectorPrimitives,
                        wfx,
                        wfy,
                        wfPx,
                        'wf_diag_cad'
                      )}
                    {/* Dashed blue bounding box for CAD primitives vs dark floor envelope */}
                    {spatialSyncReport?.cadBoundsFt && (
                      <g>
                        <rect
                          x={wfx(spatialSyncReport.cadBoundsFt.minX)}
                          y={wfy(spatialSyncReport.cadBoundsFt.minY)}
                          width={spatialSyncReport.cadBoundsFt.width * wfPx}
                          height={spatialSyncReport.cadBoundsFt.height * wfPx}
                          fill="none"
                          stroke="#2563EB"
                          strokeWidth="1.8"
                          strokeDasharray="6 3"
                        />
                        <text
                          x={wfx(spatialSyncReport.cadBoundsFt.minX) + 4}
                          y={wfy(spatialSyncReport.cadBoundsFt.minY) - 4}
                          fontSize="7.5"
                          fontWeight="700"
                          fill="#2563EB"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          CAD EXTENT {spatialSyncReport.cadBoundsFt.width}×{spatialSyncReport.cadBoundsFt.height} ft (Drift {spatialSyncReport.cadDriftFt} ft)
                        </text>
                      </g>
                    )}
                    <rect
                      x={wfx(floorBounds.minX)}
                      y={wfy(floorBounds.minY)}
                      width={floorBounds.width * wfPx}
                      height={floorBounds.height * wfPx}
                      fill="none"
                      stroke="#231C18"
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                    />
                  </g>
                )}

                {floor.rooms.map((r) => {
                  const rx = wfx(r.x);
                  const ry = wfy(r.y);
                  const rw = r.width * wfPx;
                  const rh = r.height * wfPx;
                  const isSel = r.id === room.id;
                  const isDropHovered =
                    Boolean(libraryDrag?.active) &&
                    libraryDrag?.hoveredCanvas === 'whole_floor' &&
                    libraryDrag?.hoveredRoomId === r.id;
                  const clipId = `room-clip-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
                  const roomAudits = floorAudit.items.filter((i) => i.roomId === r.id);
                  const roomHasCrit = roomAudits.some((i) => i.severity === 'critical');
                  const roomHasChg = roomAudits.some((i) => i.severity === 'needs_change');
                  const diagRoomStroke = roomHasCrit
                    ? '#B42318'
                    : roomHasChg
                      ? '#B45309'
                      : (r.furniture?.length || 0) > 0
                        ? '#9E533B'
                        : '#2563EB';

                  return (
                    <g
                      key={r.id}
                      onClick={() => {
                        if (libraryDrag?.active || dragState?.moved) return;
                        setSelectedRoomId(r.id);
                      }}
                      onDoubleClick={() => {
                        if (libraryDrag?.active) return;
                        setSelectedRoomId(r.id);
                        setViewMode('single_room');
                      }}
                      className="cursor-pointer"
                    >
                      <defs>
                        <clipPath id={clipId}>
                          {r.polygon && r.polygon.length >= 3 ? (
                            <polygon
                              points={r.polygon
                                .map((p) => `${wfx(p.x).toFixed(1)},${wfy(p.y).toFixed(1)}`)
                                .join(' ')}
                            />
                          ) : (
                            <rect x={rx} y={ry} width={rw} height={rh} />
                          )}
                        </clipPath>
                      </defs>

                      {r.polygon && r.polygon.length >= 3 ? (
                        <polygon
                          points={r.polygon
                            .map((p) => `${wfx(p.x).toFixed(1)},${wfy(p.y).toFixed(1)}`)
                            .join(' ')}
                          fill={isDropHovered ? '#EBD8CC' : isSel ? '#F6FAF7' : '#FFFFFF'}
                          fillOpacity={
                            diagnosticOverlay
                              ? 0.22
                              : isDropHovered
                                ? 0.55
                                : floor.rasterPreviewDataUrl
                                  ? 0.34
                                  : 0.96
                          }
                          stroke={
                            diagnosticOverlay
                              ? diagRoomStroke
                              : isDropHovered || isSel
                                ? '#A64E35'
                                : '#2C302D'
                          }
                          strokeWidth={diagnosticOverlay ? 2.2 : isDropHovered ? 2.8 : isSel ? 2.2 : 1.2}
                        />
                      ) : (
                        <rect
                          x={rx}
                          y={ry}
                          width={rw}
                          height={rh}
                          fill={isDropHovered ? '#EBD8CC' : isSel ? '#F6FAF7' : '#FFFFFF'}
                          fillOpacity={
                            diagnosticOverlay
                              ? 0.22
                              : isDropHovered
                                ? 0.55
                                : floor.rasterPreviewDataUrl
                                  ? 0.34
                                  : 0.96
                          }
                          stroke={
                            diagnosticOverlay
                              ? diagRoomStroke
                              : isDropHovered || isSel
                                ? '#A64E35'
                                : '#2C302D'
                          }
                          strokeWidth={diagnosticOverlay ? 2.2 : isDropHovered ? 2.8 : isSel ? 2.2 : 1.2}
                        />
                      )}

                      {/* Clipped CAD Furniture Symbols + Direct Whole-Floor Drag + Diff Arrows */}
                      <g clipPath={diagnosticOverlay ? undefined : `url(#${clipId})`}>
                        {(r.furniture || []).map((b) => {
                          const isWfDragging =
                            dragState?.mode === 'whole_floor' &&
                            dragState.roomId === r.id &&
                            dragState.blockId === b.id;
                          const curBxFt = isWfDragging ? dragState.currentX : b.x;
                          const curByFt = isWfDragging ? dragState.currentY : b.y;
                          const isBlockSel = b.id === selectedBlockId;
                          const auditItem = auditByBlockId.get(b.id);
                          const hasViolation = auditItem && auditItem.severity !== 'optimal';
                          const isOob =
                            curBxFt < -0.15 ||
                            curByFt < -0.15 ||
                            curBxFt + b.width > r.width + 0.15 ||
                            curByFt + b.depth > r.height + 0.15;
                          const diagStyle = diagnosticSeverityStyle(auditItem?.severity, isOob);
                          const bxPx = wfx(r.x + curBxFt);
                          const byPx = wfy(r.y + curByFt);
                          const bwPx = b.width * wfPx;
                          const bhPx = b.depth * wfPx;

                          const diagFrame = diagnosticOverlay ? (
                            <g pointerEvents="none">
                              <rect
                                x={bxPx - 1.5}
                                y={byPx - 1.5}
                                width={bwPx + 3}
                                height={bhPx + 3}
                                fill={diagStyle.fill}
                                fillOpacity={0.14}
                                stroke={diagStyle.stroke}
                                strokeWidth="2.2"
                                strokeDasharray={isOob ? '3 2' : undefined}
                              />
                              <rect
                                x={bxPx - 1.5}
                                y={byPx - 10.5}
                                width={20}
                                height={9}
                                fill={diagStyle.fill}
                              />
                              <text
                                x={bxPx + 8.5}
                                y={byPx - 3.8}
                                textAnchor="middle"
                                fontSize="6"
                                fontWeight="700"
                                fill="#FFFFFF"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {diagStyle.label}
                              </text>
                            </g>
                          ) : null;

                          if (canvasMode === 'fixed_preview' && hasViolation && auditItem) {
                            const fb = auditItem.fixedBlock;
                            return (
                              <g key={b.id}>
                                {renderCadFurnitureSymbol({
                                  block: fb,
                                  bx: wfx(r.x + fb.x),
                                  by: wfy(r.y + fb.y),
                                  bw: fb.width * wfPx,
                                  bh: fb.depth * wfPx,
                                  compact: true,
                                  isSelected: isBlockSel,
                                  afterHighlight: true,
                                })}
                                {diagFrame}
                              </g>
                            );
                          }

                          if (canvasMode === 'diff' && hasViolation && auditItem && !isWfDragging) {
                            const fb = auditItem.fixedBlock;
                            const oldCx = wfx(r.x + curBxFt + b.width / 2);
                            const oldCy = wfy(r.y + curByFt + b.depth / 2);
                            const newCx = wfx(r.x + fb.x + fb.width / 2);
                            const newCy = wfy(r.y + fb.y + fb.depth / 2);
                            return (
                              <g
                                key={b.id}
                                onPointerDown={(e) => handleBlockPointerDown(e, b, 'whole_floor', r)}
                                onClick={(e) => e.stopPropagation()}
                                className={isWfDragging ? 'cursor-grabbing' : 'cursor-grab'}
                              >
                                {renderCadFurnitureSymbol({
                                  block: b,
                                  bx: bxPx,
                                  by: byPx,
                                  bw: bwPx,
                                  bh: bhPx,
                                  compact: true,
                                  isSelected: isBlockSel,
                                  ghost: true,
                                })}
                                <g pointerEvents="none">
                                  {renderCadFurnitureSymbol({
                                    block: fb,
                                    bx: wfx(r.x + fb.x),
                                    by: wfy(r.y + fb.y),
                                    bw: fb.width * wfPx,
                                    bh: fb.depth * wfPx,
                                    compact: true,
                                    afterHighlight: true,
                                  })}
                                  {Math.hypot(newCx - oldCx, newCy - oldCy) > 6 && (
                                    <line
                                      x1={oldCx}
                                      y1={oldCy}
                                      x2={newCx}
                                      y2={newCy}
                                      stroke="#A64E35"
                                      strokeWidth="1.4"
                                      markerEnd="url(#wf-fix-arrow)"
                                    />
                                  )}
                                </g>
                                {diagFrame}
                              </g>
                            );
                          }

                          return (
                            <g
                              key={b.id}
                              data-furniture-block-id={b.id}
                              onPointerDown={(e) => handleBlockPointerDown(e, b, 'whole_floor', r)}
                              onClick={(e) => e.stopPropagation()}
                              className={isWfDragging ? 'cursor-grabbing' : 'cursor-grab'}
                            >
                              {renderCadFurnitureSymbol({
                                block: b,
                                bx: bxPx,
                                by: byPx,
                                bw: bwPx,
                                bh: bhPx,
                                compact: true,
                                isSelected: isBlockSel,
                                severity: auditItem?.severity,
                              })}
                              {b.manualLocked && (
                                <circle
                                  cx={bxPx + 4.5}
                                  cy={byPx + 4.5}
                                  r={2.8}
                                  fill="#A64E35"
                                  stroke="#FFFFFF"
                                  strokeWidth="0.9"
                                  pointerEvents="none"
                                />
                              )}
                              {diagFrame}
                            </g>
                          );
                        })}
                        {/* Live Drag-and-Drop Ghost Preview inside hovered Whole-Floor Room */}
                        {isDropHovered && libraryDrag?.resolution && (
                          <g pointerEvents="none" opacity={0.92}>
                            {libraryDrag.resolution.blocks.map((gb) => (
                              <g key={gb.id}>
                                {renderCadFurnitureSymbol({
                                  block: gb,
                                  bx: wfx(r.x + gb.x),
                                  by: wfy(r.y + gb.y),
                                  bw: gb.width * wfPx,
                                  bh: gb.depth * wfPx,
                                  compact: true,
                                  afterHighlight: !libraryDrag.resolution?.hasConflict,
                                  ghost: Boolean(libraryDrag.resolution?.hasConflict),
                                })}
                              </g>
                            ))}
                          </g>
                        )}
                      </g>

                      <text
                        x={rx + rw / 2}
                        y={ry + 12}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill={diagnosticOverlay ? diagRoomStroke : '#A64E35'}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {r.name}
                      </text>
                      {diagnosticOverlay && (
                        <text
                          x={rx + 4}
                          y={ry + rh - 4}
                          fontSize="6.5"
                          fontWeight="600"
                          fill="#231C18"
                          fontFamily="JetBrains Mono, monospace"
                          pointerEvents="none"
                        >
                          ({r.x.toFixed(1)},{r.y.toFixed(1)}) {r.width}×{r.height}ft
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Unified Architectural Walls (9" Exterior, 6" Inner, 4.5" Partition), Wet Shafts & Hatched RCC Columns */}
                <ArchitecturalWallsAndStructureSvg
                  walls={resolvedArch.walls}
                  columns={resolvedArch.columns}
                  shafts={resolvedArch.shafts}
                  tx={wfx}
                  ty={wfy}
                  pxPerFt={wfPx}
                />

                {/* Architectural Doors (Swing Arcs + MD/D1 Tags), Glazed Windows (W1/V1) & Live Clearance Conflict Sweeps */}
                <ArchitecturalOpeningsSvg
                  rooms={resolvedArch.rooms}
                  openingsByRoomId={resolvedArch.openingsByRoomId}
                  tx={wfx}
                  ty={wfy}
                  pxPerFt={wfPx}
                  clearanceZones={wholeFloorClearance.zones}
                />

                {/* Brahmasthan dashed indicator */}
                <rect
                  x={wfx(floorBrahma.minX)}
                  y={wfy(floorBrahma.minY)}
                  width={floorBrahma.width * wfPx}
                  height={floorBrahma.height * wfPx}
                  fill="#9E533B"
                  fillOpacity="0.08"
                  stroke="#9E533B"
                  strokeDasharray="6 3"
                  strokeWidth="1.2"
                  pointerEvents="none"
                />
              </svg>

              {/* On-Canvas Floating Quick-Action Bar for Selected Piece (Whole-Floor View) */}
              {selectedBlock && canvasMode !== 'fixed_preview' && (
                <div className="sticky left-1/2 bottom-2 mt-2 mx-auto w-fit max-w-full bg-[#161210] text-[#F5F2EA] border border-[#2A3D33] rounded-lg px-3 py-1.5 shadow-lg flex flex-wrap items-center gap-2 text-[11px] z-20">
                  <span className="font-medium text-[#DF8565] truncate max-w-[140px]">
                    {selectedBlock.name.split('(')[0].trim()}
                  </span>
                  <span className="font-mono tabular-nums text-[#B5A89C]">
                    {selectedBlock.rotationDeg}°
                  </span>
                  {wholeFloorClearance.blockedFurnitureIds.has(selectedBlock.id) ? (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#4C1D1B] text-[#FECACA] border border-[#991B1B]">
                      Clearance Clash
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#193528] text-[#6FD6A8] border border-[#2B5D46]">
                      Clearance OK
                    </span>
                  )}
                  <div className="h-3.5 w-px bg-[#2A3D33]" />
                  <button
                    type="button"
                    onClick={() => void rotateBlockBy(selectedBlock.id, -90, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Rotate 90° counter-clockwise (Shift+R)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    -90°
                  </button>
                  <button
                    type="button"
                    onClick={() => void rotateBlockBy(selectedBlock.id, 90, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Rotate 90° clockwise (R)"
                  >
                    <RotateCw className="w-3 h-3" />
                    +90°
                  </button>
                  <button
                    type="button"
                    onClick={() => void duplicateBlock(selectedBlock.id, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Duplicate piece (Ctrl/Cmd+D)"
                  >
                    <Copy className="w-3 h-3" />
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleBlockLock(selectedBlock.id, room.id)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                      selectedBlock.manualLocked
                        ? 'bg-[#C86446] text-[#161210] font-semibold'
                        : 'bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC]'
                    }`}
                    title="Toggle lock against auto-arrange (L)"
                  >
                    {selectedBlock.manualLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {selectedBlock.manualLocked ? 'Locked' : 'Lock'}
                  </button>
                  {selectedAudit && selectedAudit.severity !== 'optimal' && (
                    <button
                      type="button"
                      onClick={() => void handleFixSingleItem(selectedAudit)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2B6B50] hover:bg-[#358261] text-white font-medium cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Auto-Fix
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteBlock(selectedBlock.id, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#4C1D1B] hover:bg-[#6A2724] text-[#FECACA] cursor-pointer whitespace-nowrap"
                    title="Delete piece (Del)"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Furniture Area, Room Coverage & Clearance Analytics HUD */}
            {furnitureMetrics && (
              <div className="border border-[#DDD2C6] bg-[#F7F2EC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 flex-1 font-mono tabular-nums">
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-wider text-[#5A625E]">Gross Carpet</div>
                      <div className="text-sm font-semibold text-[#231C18]">{furnitureMetrics.grossCarpetSqFt} sq ft</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-wider text-[#5A625E]">Furniture Footprint</div>
                      <div className="text-sm font-semibold text-[#A64E35]">{furnitureMetrics.totalFurnitureSqFt} sq ft</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-wider text-[#5A625E]">Room Coverage</div>
                      <div className={`text-sm font-semibold ${furnitureMetrics.coveragePct > 60 ? 'text-[#B42318]' : 'text-[#231C18]'}`}>
                        {furnitureMetrics.coveragePct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-wider text-[#5A625E]">Net Walkway</div>
                      <div className="text-sm font-semibold text-[#9E533B]">{furnitureMetrics.netWalkwaySqFt} sq ft</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans uppercase tracking-wider text-[#5A625E]">Live Clearance Clashes</div>
                      <div
                        className={`text-sm font-semibold ${
                          wholeFloorClearance.blockedCount > 0 || furnitureMetrics.conflictCount > 0
                            ? 'text-[#B42318]'
                            : 'text-[#9E533B]'
                        }`}
                      >
                        {wholeFloorClearance.blockedCount === 0 && furnitureMetrics.conflictCount === 0
                          ? '0 Clear'
                          : `${Math.max(wholeFloorClearance.blockedCount, furnitureMetrics.conflictCount)} (${wholeFloorClearance.doorConflicts} door · ${wholeFloorClearance.windowConflicts} win · ${wholeFloorClearance.columnConflicts} col)`}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#5A625E] shrink-0">
                    {resolvedArch.wallThicknessSummary.summary} · True-N Facing {furnitureMetrics.facingAlignedCount}/{furnitureMetrics.facingTotalCount} · Ergonomic {furnitureMetrics.overallScore}%
                  </div>
                </div>
                {furnitureMetrics.conflicts.length > 0 && (
                  <div className="pt-2 border-t border-[#DDD2C6] flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8E1C13]">
                    {furnitureMetrics.conflicts.slice(0, 4).map((c, ci) => (
                      <span key={`${c.furnitureId}_${c.kind}_${ci}`} className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0 text-[#B42318]" />
                        {c.detail}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Whole-Floor What-to-Change Summary Table */}
            <div>
              <div className="text-xs font-semibold text-[#231C18] mb-2">
                Whole-Floor Furniture Schedule ({totalPlacedBlocks} Items Across {floor.rooms.length} Spaces)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                      <th className="py-2 pr-3 font-medium">Room</th>
                      <th className="py-2 px-2 font-medium">Size</th>
                      <th className="py-2 px-2 font-medium">Status</th>
                      <th className="py-2 px-2 font-medium">Furniture Items</th>
                      <th className="py-2 pl-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0D5]">
                    {floor.rooms.map((r) => {
                      const rItems = floorAudit.items.filter((i) => i.roomId === r.id);
                      const rCrit = rItems.filter((i) => i.severity === 'critical').length;
                      const rChg = rItems.filter((i) => i.severity === 'needs_change').length;
                      return (
                        <tr key={r.id} className="hover:bg-[#F7F2EC]">
                          <td className="py-2.5 pr-3 font-medium text-[#231C18]">{r.name}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-[#5A625E]">
                            {r.width}×{r.height} ft
                          </td>
                          <td className="py-2.5 px-2 font-mono text-[11px]">
                            {rCrit > 0 ? (
                              <span className="text-[#B42318] font-semibold">
                                {rCrit} Critical{rChg > 0 ? `, ${rChg} Change` : ''}
                              </span>
                            ) : rChg > 0 ? (
                              <span className="text-[#B45309] font-semibold">{rChg} Needs Change</span>
                            ) : (r.furniture?.length || 0) > 0 ? (
                              <span className="text-[#9E533B] font-semibold">Aligned</span>
                            ) : (
                              <span className="text-[#7A817C]">Empty</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-[#3F4743]">
                            {(r.furniture || []).length > 0
                              ? (r.furniture || [])
                                  .map((b) => b.name.split('(')[0].trim())
                                  .join(' · ')
                              : 'No blocks placed yet'}
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRoomId(r.id);
                                setSelectedBlockId(null);
                                setViewMode('single_room');
                              }}
                              className="text-xs font-medium text-[#A64E35] hover:underline cursor-pointer"
                            >
                              Edit Room
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          /* Single Room Interactive Drag-and-Drop CAD Canvas */
          <div className="xl:col-span-8 bg-white border border-[#DDD2C6] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  2D Dimensioned Furniture Plan — {room.name}
                </h3>
                <p className="text-xs text-[#5A625E] font-mono tabular-nums">
                  Envelope: {room.width}×{room.height} ft ({Math.round(room.width * room.height)} sq ft) · True North {project.northAngleDeg}° · Drag blocks directly or click Fix
                </p>
              </div>
              {selectedBlock && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void nudgeBlock(selectedBlock.id, -0.5, 0)}
                    className="px-2 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                    title="Move left 0.5 ft"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => void nudgeBlock(selectedBlock.id, 0.5, 0)}
                    className="px-2 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                    title="Move right 0.5 ft"
                  >
                    →
                  </button>
                  <button
                    type="button"
                    onClick={() => void nudgeBlock(selectedBlock.id, 0, -0.5)}
                    className="px-2 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                    title="Move up 0.5 ft"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => void nudgeBlock(selectedBlock.id, 0, 0.5)}
                    className="px-2 py-1 text-xs font-mono border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                    title="Move down 0.5 ft"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => void nudgeBlock(selectedBlock.id, 0, 0, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    90°
                  </button>
                  {selectedAudit && selectedAudit.severity !== 'optimal' && (
                    <button
                      type="button"
                      onClick={() => void handleFixSingleItem(selectedAudit)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] cursor-pointer"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Fix Selected
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteBlock(selectedBlock.id)}
                    className="p-1 text-[#B42318] border border-[#DDD2C6] hover:bg-[#FDF1F0] cursor-pointer"
                    title="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Selected Item Inline What-to-Change Callout */}
            {selectedAudit && selectedAudit.severity !== 'optimal' && (
              <div className="p-3 bg-[#FFF7ED] border border-[#F5D0A9] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[#231C18]">
                      {selectedAudit.itemName}: {selectedAudit.currentIssue}
                    </div>
                    <div className="text-[#2B211C] flex items-center gap-1">
                      <ArrowRight className="w-3 h-3 shrink-0" />
                      <span>
                        <strong>Recommended Change:</strong> {selectedAudit.whatToChange}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleFixSingleItem(selectedAudit)}
                  className="px-3 py-1.5 text-xs font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] shrink-0 cursor-pointer"
                >
                  Apply Fix (+{selectedAudit.scoreGain} pts)
                </button>
              </div>
            )}

            {activeRoomClearance.blockedCount > 0 && (
              <div className="border border-[#E5B8B3] bg-[#FDF6F5] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E1C13]">
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#B42318]" />
                  <span className="font-mono tabular-nums">
                    {activeRoomClearance.blockedCount} Live Opening / Column Clearance{' '}
                    {activeRoomClearance.blockedCount === 1 ? 'Conflict' : 'Conflicts'}:
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                  {activeRoomClearance.zones
                    .filter((z) => z.blocked)
                    .slice(0, 4)
                    .map((z) => (
                      <span key={z.id}>
                        {z.blockingFurnitureNames.join(', ')} → {z.label}
                      </span>
                    ))}
                </div>
              </div>
            )}

            <div className="cad-grid-bg border border-[#DDD2C6] p-4 relative flex items-center justify-center overflow-x-auto">
              {/* True North Compass Rose */}
              <div className="absolute top-3 right-3 bg-white/95 border border-[#DDD2C6] p-1.5 flex flex-col items-center z-10">
                <svg width="36" height="36" viewBox="-20 -20 40 40">
                  <circle cx="0" cy="0" r="17" fill="#F7F2EC" stroke="#D8D4C9" strokeWidth="1" />
                  <g transform={`rotate(${project.northAngleDeg})`}>
                    <polygon points="0,-13 4,3 0,-1 -4,3" fill="#B42318" />
                    <polygon points="0,13 3,3 0,5 -3,3" fill="#9E533B" />
                    <text
                      x="0"
                      y="-14"
                      textAnchor="middle"
                      fontSize="6"
                      fontWeight="700"
                      fill="#A64E35"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      N
                    </text>
                  </g>
                </svg>
              </div>

              <svg
                ref={svgRef}
                width={Math.min(720, svgW)}
                height={Math.min(520, svgH)}
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="max-w-full h-auto select-none touch-none"
              >
                <defs>
                  <marker
                    id="sr-fix-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#A64E35" />
                  </marker>
                </defs>

                {/* True-North Calibrated Compass Wall Labels on all 4 walls */}
                <text
                  x={pad + (room.width * pxPerFt) / 2}
                  y={16}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={wallCompassLabels.top === 'N' ? '#B42318' : '#A64E35'}
                >
                  {wallCompassLabels.top} WALL · {room.width.toFixed(1)} ft
                </text>
                <text
                  x={pad + (room.width * pxPerFt) / 2}
                  y={svgH - 12}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={wallCompassLabels.bottom === 'N' ? '#B42318' : '#A64E35'}
                >
                  {wallCompassLabels.bottom} WALL
                </text>
                <text
                  x={16}
                  y={pad + (room.height * pxPerFt) / 2}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={wallCompassLabels.left === 'N' ? '#B42318' : '#A64E35'}
                  transform={`rotate(-90 16 ${pad + (room.height * pxPerFt) / 2})`}
                >
                  {wallCompassLabels.left} WALL · {room.height.toFixed(1)} ft
                </text>
                <text
                  x={svgW - 14}
                  y={pad + (room.height * pxPerFt) / 2}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={wallCompassLabels.right === 'N' ? '#B42318' : '#A64E35'}
                  transform={`rotate(90 ${svgW - 14} ${pad + (room.height * pxPerFt) / 2})`}
                >
                  {wallCompassLabels.right} WALL
                </text>

                {/* Dimension guide lines */}
                <line x1={pad} y1={28} x2={pad + room.width * pxPerFt} y2={28} stroke="#B8B4A7" strokeWidth="1" />
                <line x1={30} y1={pad} x2={30} y2={pad + room.height * pxPerFt} stroke="#B8B4A7" strokeWidth="1" />

                {/* Room Envelope Floor Surface (Polygonal or Rectangular) */}
                {room.polygon && room.polygon.length >= 3 ? (
                  <polygon
                    points={room.polygon
                      .map(
                        (p) =>
                          `${(pad + (p.x - room.x) * pxPerFt).toFixed(1)},${(
                            pad +
                            (p.y - room.y) * pxPerFt
                          ).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="#FFFFFF"
                    stroke={diagnosticOverlay ? '#2563EB' : '#231C18'}
                    strokeWidth="2.5"
                  />
                ) : (
                  <rect
                    x={pad}
                    y={pad}
                    width={room.width * pxPerFt}
                    height={room.height * pxPerFt}
                    fill="#FFFFFF"
                    stroke={diagnosticOverlay ? '#2563EB' : '#231C18'}
                    strokeWidth="2.5"
                  />
                )}

                {/* Scaled Local Architectural Walls (9" Ext / 6" Int / 4.5" Part), Wet Shafts & RCC Columns */}
                <ArchitecturalWallsAndStructureSvg
                  walls={activeRoomLocalStructure.walls}
                  columns={activeRoomLocalStructure.columns}
                  shafts={activeRoomLocalStructure.shafts}
                  tx={(lx) => pad + lx * pxPerFt}
                  ty={(ly) => pad + ly * pxPerFt}
                  pxPerFt={pxPerFt}
                />

                {/* Visual Diagnostic Overlay: Projected Room-Local CAD Vector Primitives */}
                {diagnosticOverlay && roomLocalCadPrimitives.length > 0 && (
                  <g data-diagnostic-room-cad="true" pointerEvents="none">
                    {renderDiagnosticCadPrimitives(
                      roomLocalCadPrimitives,
                      (fx) => pad + (fx - room.x) * pxPerFt,
                      (fy) => pad + (fy - room.y) * pxPerFt,
                      pxPerFt,
                      'sr_diag_cad'
                    )}
                  </g>
                )}

                {/* Architectural Doors (Swing Arcs + Tags), Glazed Windows & Live Clearance Conflict Sweeps */}
                {activeRoomOpenings.length > 0 ? (
                  <ArchitecturalOpeningsSvg
                    rooms={[room]}
                    openingsByRoomId={{ [room.id]: activeRoomOpenings }}
                    tx={(lx) => pad + lx * pxPerFt}
                    ty={(ly) => pad + ly * pxPerFt}
                    pxPerFt={pxPerFt}
                    localCoords={true}
                    clearanceZones={activeRoomClearance.zones}
                  />
                ) : (
                  renderDoorSwingArc()
                )}

                {/* Furniture Blocks with Architectural CAD Symbols & Before → After Diff Overlay */}
                {(room.furniture || []).map((b) => {
                  const isDragging = dragState?.blockId === b.id;
                  const bxFt = isDragging ? dragState.currentX : b.x;
                  const byFt = isDragging ? dragState.currentY : b.y;
                  const bx = pad + bxFt * pxPerFt;
                  const by = pad + byFt * pxPerFt;
                  const bw = b.width * pxPerFt;
                  const bh = b.depth * pxPerFt;
                  const isSel = b.id === selectedBlockId;
                  const auditItem = auditByBlockId.get(b.id);
                  const hasViolation = auditItem && auditItem.severity !== 'optimal';
                  const isOob =
                    bxFt < -0.15 ||
                    byFt < -0.15 ||
                    bxFt + b.width > room.width + 0.15 ||
                    byFt + b.depth > room.height + 0.15;
                  const diagStyle = diagnosticSeverityStyle(auditItem?.severity, isOob);
                  const liveDirs = getLiveBlockDirections(room, b, project.northAngleDeg);

                  const srDiagOverlay = diagnosticOverlay ? (
                    <g pointerEvents="none">
                      <rect
                        x={bx - 2.5}
                        y={by - 2.5}
                        width={bw + 5}
                        height={bh + 5}
                        fill={diagStyle.fill}
                        fillOpacity={0.12}
                        stroke={diagStyle.stroke}
                        strokeWidth="2.5"
                        strokeDasharray={isOob || auditItem?.hasCollision ? '5 2.5' : undefined}
                      />
                      <rect
                        x={bx - 2.5}
                        y={by - 15}
                        width={Math.max(46, Math.min(118, bw + 5))}
                        height={12.5}
                        fill={diagStyle.fill}
                      />
                      <text
                        x={bx + 2}
                        y={by - 6.2}
                        fontSize="7.2"
                        fontWeight="700"
                        fill="#FFFFFF"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {diagStyle.label} · {liveDirs.facingCompass} · {b.rotationDeg}°
                      </text>
                      <text
                        x={bx + 2}
                        y={by + bh + 10.5}
                        fontSize="6.8"
                        fontWeight="600"
                        fill={diagStyle.stroke}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ({bxFt.toFixed(1)},{byFt.toFixed(1)})
                        {auditItem?.blocksDoorSwing ? ' · DOOR' : ''}
                        {auditItem?.hasCollision ? ' · OVERLAP' : ''}
                      </text>
                    </g>
                  ) : null;

                  // Fixed Preview mode
                  if (canvasMode === 'fixed_preview' && hasViolation && auditItem) {
                    const fb = auditItem.fixedBlock;
                    return (
                      <g
                        key={b.id}
                        onClick={() => setSelectedBlockId(b.id)}
                        className="cursor-pointer"
                      >
                        {renderCadFurnitureSymbol({
                          block: fb,
                          bx: pad + fb.x * pxPerFt,
                          by: pad + fb.y * pxPerFt,
                          bw: fb.width * pxPerFt,
                          bh: fb.depth * pxPerFt,
                          isSelected: isSel,
                          afterHighlight: true,
                        })}
                        {srDiagOverlay}
                      </g>
                    );
                  }

                  // Before -> After Diff mode for violating OR already-fixed items
                  const showProposedDiff = canvasMode === 'diff' && hasViolation && auditItem && !isDragging;
                  const showHistoricalDiff =
                    canvasMode === 'diff' && !hasViolation && b.isFixed && b.originalSnapshot && !isDragging;

                  return (
                    <g key={b.id}>
                      {/* If already fixed, show ghost of original uploaded position */}
                      {showHistoricalDiff && b.originalSnapshot && (
                        <g opacity={0.65} pointerEvents="none">
                          {renderCadFurnitureSymbol({
                            block: {
                              ...b,
                              x: b.originalSnapshot.x,
                              y: b.originalSnapshot.y,
                              width: b.originalSnapshot.width,
                              depth: b.originalSnapshot.depth,
                              rotationDeg: b.originalSnapshot.rotationDeg,
                            },
                            bx: pad + b.originalSnapshot.x * pxPerFt,
                            by: pad + b.originalSnapshot.y * pxPerFt,
                            bw: b.originalSnapshot.width * pxPerFt,
                            bh: b.originalSnapshot.depth * pxPerFt,
                            ghost: true,
                          })}
                          <line
                            x1={pad + (b.originalSnapshot.x + b.originalSnapshot.width / 2) * pxPerFt}
                            y1={pad + (b.originalSnapshot.y + b.originalSnapshot.depth / 2) * pxPerFt}
                            x2={bx + bw / 2}
                            y2={by + bh / 2}
                            stroke="#A64E35"
                            strokeWidth="1.5"
                            strokeDasharray="4 2"
                            markerEnd="url(#sr-fix-arrow)"
                          />
                        </g>
                      )}

                      {/* Active draggable block */}
                      <g
                        data-furniture-block-id={b.id}
                        onPointerDown={(e) => handleBlockPointerDown(e, b, 'single_room', room)}
                        className={isDragging ? 'cursor-grabbing' : 'cursor-grab'}
                      >
                        {renderCadFurnitureSymbol({
                          block: b,
                          bx,
                          by,
                          bw,
                          bh,
                          isSelected: isSel,
                          severity: auditItem?.severity,
                          ghost: Boolean(showProposedDiff),
                        })}
                        {b.manualLocked && (
                          <g pointerEvents="none">
                            <circle
                              cx={bx + 7}
                              cy={by + 7}
                              r={4.2}
                              fill="#A64E35"
                              stroke="#FFFFFF"
                              strokeWidth="1.1"
                            />
                            <text
                              x={bx + 7}
                              y={by + 9.4}
                              textAnchor="middle"
                              fontSize="5.5"
                              fontWeight="700"
                              fill="#FFFFFF"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              P
                            </text>
                          </g>
                        )}
                      </g>
                      {srDiagOverlay}

                      {/* Proposed fixed position + directional arrow */}
                      {showProposedDiff && auditItem && (
                        <g pointerEvents="none">
                          {renderCadFurnitureSymbol({
                            block: auditItem.fixedBlock,
                            bx: pad + auditItem.fixedBlock.x * pxPerFt,
                            by: pad + auditItem.fixedBlock.y * pxPerFt,
                            bw: auditItem.fixedBlock.width * pxPerFt,
                            bh: auditItem.fixedBlock.depth * pxPerFt,
                            afterHighlight: true,
                          })}
                          <text
                            x={pad + (auditItem.fixedBlock.x + auditItem.fixedBlock.width / 2) * pxPerFt}
                            y={pad + auditItem.fixedBlock.y * pxPerFt - 3}
                            textAnchor="middle"
                            fontSize="7.5"
                            fontWeight="700"
                            fill="#A64E35"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            FIX →
                          </text>
                          {Math.hypot(
                            pad + (auditItem.fixedBlock.x + auditItem.fixedBlock.width / 2) * pxPerFt - (bx + bw / 2),
                            pad + (auditItem.fixedBlock.y + auditItem.fixedBlock.depth / 2) * pxPerFt - (by + bh / 2)
                          ) > 10 && (
                            <line
                              x1={bx + bw / 2}
                              y1={by + bh / 2}
                              x2={pad + (auditItem.fixedBlock.x + auditItem.fixedBlock.width / 2) * pxPerFt}
                              y2={pad + (auditItem.fixedBlock.y + auditItem.fixedBlock.depth / 2) * pxPerFt}
                              stroke="#A64E35"
                              strokeWidth="1.8"
                              markerEnd="url(#sr-fix-arrow)"
                            />
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Live Drag-and-Drop Ghost Preview + Magnetic Vastu Wall Snap Highlight inside Single-Room Canvas */}
                {libraryDrag?.active &&
                  libraryDrag.hoveredCanvas === 'single_room' &&
                  libraryDrag.resolution && (
                    <g pointerEvents="none">
                      {/* Highlight snapped Vastu wall */}
                      {libraryDrag.resolution.snappedWall === 'top' && (
                        <line x1={pad} y1={pad} x2={pad + room.width * pxPerFt} y2={pad} stroke="#A64E35" strokeWidth="5" />
                      )}
                      {libraryDrag.resolution.snappedWall === 'bottom' && (
                        <line x1={pad} y1={pad + room.height * pxPerFt} x2={pad + room.width * pxPerFt} y2={pad + room.height * pxPerFt} stroke="#A64E35" strokeWidth="5" />
                      )}
                      {libraryDrag.resolution.snappedWall === 'left' && (
                        <line x1={pad} y1={pad} x2={pad} y2={pad + room.height * pxPerFt} stroke="#A64E35" strokeWidth="5" />
                      )}
                      {libraryDrag.resolution.snappedWall === 'right' && (
                        <line x1={pad + room.width * pxPerFt} y1={pad} x2={pad + room.width * pxPerFt} y2={pad + room.height * pxPerFt} stroke="#A64E35" strokeWidth="5" />
                      )}

                      {libraryDrag.resolution.blocks.map((gb) => (
                        <g key={gb.id} opacity={0.9}>
                          {renderCadFurnitureSymbol({
                            block: gb,
                            bx: pad + gb.x * pxPerFt,
                            by: pad + gb.y * pxPerFt,
                            bw: gb.width * pxPerFt,
                            bh: gb.depth * pxPerFt,
                            afterHighlight: !libraryDrag.resolution?.hasConflict,
                            ghost: Boolean(libraryDrag.resolution?.hasConflict),
                          })}
                        </g>
                      ))}
                    </g>
                  )}
              </svg>

              {/* On-Canvas Floating Quick-Action Bar for Selected Piece (Single-Room View) */}
              {selectedBlock && canvasMode !== 'fixed_preview' && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[96%] bg-[#161210] text-[#F5F2EA] border border-[#2A3D33] rounded-lg px-3 py-1.5 shadow-lg flex flex-wrap items-center gap-2 text-[11px] z-20">
                  <span className="font-medium text-[#DF8565] truncate max-w-[140px]">
                    {selectedBlock.name.split('(')[0].trim()}
                  </span>
                  <span className="font-mono tabular-nums text-[#B5A89C]">
                    ({selectedBlock.x.toFixed(1)}, {selectedBlock.y.toFixed(1)} ft) · {selectedBlock.rotationDeg}°
                  </span>
                  {activeRoomClearance.blockedFurnitureIds.has(selectedBlock.id) ? (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#4C1D1B] text-[#FECACA] border border-[#991B1B]">
                      Door/Window Clash
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#193528] text-[#6FD6A8] border border-[#2B5D46]">
                      Clearance OK
                    </span>
                  )}
                  <div className="h-3.5 w-px bg-[#2A3D33]" />
                  <button
                    type="button"
                    onClick={() => void rotateBlockBy(selectedBlock.id, -90, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Rotate 90° counter-clockwise (Shift+R)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    -90°
                  </button>
                  <button
                    type="button"
                    onClick={() => void rotateBlockBy(selectedBlock.id, 90, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Rotate 90° clockwise (R)"
                  >
                    <RotateCw className="w-3 h-3" />
                    +90°
                  </button>
                  <button
                    type="button"
                    onClick={() => void duplicateBlock(selectedBlock.id, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC] cursor-pointer whitespace-nowrap"
                    title="Duplicate piece (Ctrl/Cmd+D)"
                  >
                    <Copy className="w-3 h-3" />
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleBlockLock(selectedBlock.id, room.id)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                      selectedBlock.manualLocked
                        ? 'bg-[#C86446] text-[#161210] font-semibold'
                        : 'bg-[#1B2B23] hover:bg-[#352923] text-[#D8E2DC]'
                    }`}
                    title="Toggle lock against auto-arrange (L)"
                  >
                    {selectedBlock.manualLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {selectedBlock.manualLocked ? 'Locked' : 'Lock'}
                  </button>
                  {selectedAudit && selectedAudit.severity !== 'optimal' && (
                    <button
                      type="button"
                      onClick={() => void handleFixSingleItem(selectedAudit)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2B6B50] hover:bg-[#358261] text-white font-medium cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Auto-Fix
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteBlock(selectedBlock.id, room.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#4C1D1B] hover:bg-[#6A2724] text-[#FECACA] cursor-pointer whitespace-nowrap"
                    title="Delete piece (Del)"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Room Furniture Schedule & What-to-Change Table */}
            <div>
              <div className="text-xs font-semibold text-[#231C18] mb-2">
                {room.name} Furniture Schedule &amp; Live Audit
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                      <th className="py-2 pr-2 font-medium">Item</th>
                      <th className="py-2 px-2 font-medium">Size</th>
                      <th className="py-2 px-2 font-medium">Status</th>
                      <th className="py-2 px-2 font-medium">What to Change / Rationale</th>
                      <th className="py-2 pl-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0D5]">
                    {(room.furniture || []).map((b) => {
                      const a = auditByBlockId.get(b.id);
                      return (
                        <tr
                          key={b.id}
                          onClick={() => setSelectedBlockId(b.id)}
                          className={`cursor-pointer ${
                            b.id === selectedBlockId ? 'bg-[#F5EBE4]' : 'hover:bg-[#F7F2EC]'
                          }`}
                        >
                          <td className="py-2 pr-2 font-medium text-[#231C18]">{b.name}</td>
                          <td className="py-2 px-2 font-mono tabular-nums text-[#5A625E]">
                            {b.width}×{b.depth} ft
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px]">
                            {a?.severity === 'critical' ? (
                              <span className="text-[#B42318] font-semibold">CRITICAL</span>
                            ) : a?.severity === 'needs_change' ? (
                              <span className="text-[#B45309] font-semibold">CHANGE</span>
                            ) : (
                              <span className="text-[#9E533B] font-semibold">ALIGNED</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-[#5A625E]">
                            {a && a.severity !== 'optimal' ? a.whatToChange : b.vastuNote}
                          </td>
                          <td className="py-2 pl-2 text-right whitespace-nowrap">
                            {a && a.severity !== 'optimal' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleFixSingleItem(a);
                                }}
                                className="px-2 py-0.5 text-[11px] font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] cursor-pointer"
                              >
                                Fix
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#9E533B]">Verified</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Right Sidebar: Vastu Audit ("What to Change") & CAD Library */}
        {renderAuditSidebar()}
      </div>

      {/* Visual Diagnostic Overlay Spatial Sync Inspector & Live Event Trace Drawer */}
      {diagnosticOverlay && spatialSyncReport && (
        <div className="bg-white border border-[#231C18] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD2C6] pb-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-sm font-display font-semibold text-[#231C18]">
                <Activity className="w-4 h-4 text-[#A64E35]" />
                <span>Visual Diagnostic Overlay &amp; Spatial Sync Inspector</span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    spatialSyncReport.isSynced ? 'text-[#9E533B]' : 'text-[#B42318]'
                  }`}
                >
                  · {spatialSyncReport.isSynced ? 'SPATIAL SYNC VERIFIED' : `${spatialSyncReport.issues.length} SYNC ISSUE(S)`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5A625E] font-mono">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 border-2 border-[#9E533B] bg-[#F5EBE4]" />
                  Green (OK): Compliant
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 border-2 border-[#B45309] bg-[#FFF7ED]" />
                  Amber (FIX): Adjustment Needed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 border-2 border-[#B42318] bg-[#FEF2F2]" />
                  Red (ERR / OOB): Non-Compliant
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 border-2 border-[#2563EB]" />
                  Blue: CAD Primitives
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 border-2 border-[#7C3AED] border-dashed" />
                  Purple: I-FURN-VASTU
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSyncFurnCadLayer()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                Sync I-FURN-VASTU Layer
              </button>
              <button
                type="button"
                onClick={() => {
                  const payload = JSON.stringify(
                    {
                      spatialSyncReport,
                      furnitureAuditSummary: {
                        score: floorAudit.furnitureVastuScore,
                        projected: floorAudit.projectedFixedScore,
                        critical: floorAudit.criticalCount,
                        needsChange: floorAudit.needsChangeCount,
                        aligned: floorAudit.alignedCount,
                      },
                      events: diagEvents.slice(0, 50),
                    },
                    null,
                    2
                  );
                  void navigator.clipboard?.writeText(payload);
                  setStatusNotice('Copied spatial diagnostic trace JSON to clipboard.');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Trace JSON
              </button>
              <button
                type="button"
                onClick={() => clearSpatialDiagnosticEvents()}
                className="px-2.5 py-1.5 text-xs font-medium text-[#5A625E] hover:text-[#231C18] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
              >
                Clear Log
              </button>
            </div>
          </div>

          {/* Spatial Sync Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs tabular-nums">
            <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6]">
              <div className="text-[10px] font-sans text-[#5A625E]">CAD Primitives</div>
              <div className="font-semibold text-[#2563EB] mt-0.5">{spatialSyncReport.cadPrimitiveCount}</div>
            </div>
            <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6]">
              <div className="text-[10px] font-sans text-[#5A625E]">I-FURN-VASTU Synced</div>
              <div className="font-semibold text-[#7C3AED] mt-0.5">
                {spatialSyncReport.furnLayerPrimitiveCount}/{spatialSyncReport.furnitureBlockCount}
              </div>
            </div>
            <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6]">
              <div className="text-[10px] font-sans text-[#5A625E]">CAD Bounds Drift</div>
              <div
                className={`font-semibold mt-0.5 ${
                  spatialSyncReport.cadDriftFt > 2.5 ? 'text-[#B42318]' : 'text-[#9E533B]'
                }`}
              >
                {spatialSyncReport.cadDriftFt.toFixed(2)} ft
              </div>
            </div>
            <div className="p-2.5 bg-[#F5EBE4] border border-[#E0C9BA]">
              <div className="text-[10px] font-sans text-[#2B211C]">Compliant (Green)</div>
              <div className="font-semibold text-[#9E533B] mt-0.5">{floorAudit.alignedCount}</div>
            </div>
            <div className="p-2.5 bg-[#FFF7ED] border border-[#F5D0A9]">
              <div className="text-[10px] font-sans text-[#7C2D12]">Adjustment (Amber)</div>
              <div className="font-semibold text-[#B45309] mt-0.5">{floorAudit.needsChangeCount}</div>
            </div>
            <div className="p-2.5 bg-[#FEF2F2] border border-[#F5C2C0]">
              <div className="text-[10px] font-sans text-[#7F1D1D]">Non-Compliant (Red)</div>
              <div className="font-semibold text-[#B42318] mt-0.5">
                {floorAudit.criticalCount}
                {spatialSyncReport.outOfBoundsBlockIds.length > 0
                  ? ` (${spatialSyncReport.outOfBoundsBlockIds.length} OOB)`
                  : ''}
              </div>
            </div>
          </div>

          {spatialSyncReport.issues.length > 0 && (
            <div className="p-3 bg-[#FEF2F2] border border-[#F5C2C0] text-xs text-[#7F1D1D] space-y-1">
              <div className="font-semibold">Detected Spatial Sync Warnings</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {spatialSyncReport.issues.map((iss, i) => (
                  <li key={i}>{iss}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Filterable Live CAD Sync & Furniture Audit Event Log */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#231C18]">
                Live CAD Sync &amp; Furniture Audit Event Trace ({filteredDiagEvents.length})
              </div>
              <div className="inline-flex border border-[#DDD2C6] bg-[#F7F2EC]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'STHAPATI_CAD_SYNC', label: 'CAD Sync' },
                    { id: 'FURNITURE_AUDIT', label: 'Furniture Audit' },
                    { id: 'FURNITURE_FIX', label: 'Fixes' },
                    { id: 'CAD_SPATIAL_SYNC', label: 'Spatial Drift' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDiagLogFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] cursor-pointer whitespace-nowrap ${
                      diagLogFilter === tab.id
                        ? 'bg-[#231C18] text-white font-medium'
                        : 'text-[#5A625E] hover:text-[#231C18]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto border border-[#DDD2C6] bg-[#F7F2EC] divide-y divide-[#EAE0D5] font-mono text-[11px]">
              {filteredDiagEvents.length === 0 ? (
                <div className="p-4 text-center text-[#5A625E] font-sans">
                  No diagnostic events recorded for this filter yet. Trigger a CAD sync, drag/rotate a furniture block, or run Fix All to observe trace events.
                </div>
              ) : (
                filteredDiagEvents.slice(0, 40).map((evt) => {
                  const lvlColor =
                    evt.level === 'error'
                      ? 'text-[#B42318]'
                      : evt.level === 'warn'
                        ? 'text-[#B45309]'
                        : evt.level === 'ok'
                          ? 'text-[#9E533B]'
                          : 'text-[#2563EB]';
                  return (
                    <div key={evt.id} className="px-3 py-2 flex items-start gap-2.5 hover:bg-white">
                      <span className="text-[#7A817C] shrink-0 tabular-nums">
                        {new Date(evt.timestamp).toLocaleTimeString()}
                      </span>
                      <span className={`font-semibold shrink-0 ${lvlColor}`}>
                        [{evt.source}:{evt.stage}]
                      </span>
                      <span className="text-[#231C18] font-sans leading-snug break-words">
                        {evt.message}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Cursor Drop HUD while dragging CAD Block or Suite */}
      {libraryDrag?.active && (
        <div
          className="fixed z-50 pointer-events-none bg-[#231C18] text-white px-3 py-2 border border-[#343A36] shadow-lg text-[11px] space-y-0.5 max-w-xs"
          style={{
            left: Math.min(window.innerWidth - 280, libraryDrag.clientX + 16),
            top: Math.min(window.innerHeight - 90, libraryDrag.clientY + 16),
          }}
        >
          <div className="font-semibold flex items-center justify-between gap-2">
            <span>
              {libraryDrag.kind === 'suite' ? libraryDrag.suite?.name : libraryDrag.item?.name}
            </span>
            {libraryDrag.resolution && (
              <span
                className={`font-mono text-[10px] px-1.5 py-0.2 ${
                  libraryDrag.resolution.hasConflict
                    ? 'bg-[#B42318] text-white'
                    : 'bg-[#9E533B] text-white'
                }`}
              >
                {libraryDrag.resolution.hasConflict ? 'CONFLICT' : 'ALIGNED'}
              </span>
            )}
          </div>
          {libraryDrag.hoveredRoomId && libraryDrag.resolution ? (
            <div className="text-[#D4D8D5] font-mono text-[10px]">
              Drop into {floor.rooms.find((r) => r.id === libraryDrag.hoveredRoomId)?.name} ·{' '}
              {libraryDrag.resolution.snappedWallLabel}
            </div>
          ) : (
            <div className="text-[#A9B0AC] font-mono text-[10px]">
              Hover over any room on the CAD canvas to preview placement
            </div>
          )}
          <div className="text-[10px] text-[#E6D5A9] font-mono">
            Press R to rotate 90° · Esc to cancel
          </div>
        </div>
      )}
    </div>
  );
};
