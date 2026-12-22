import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Columns2,
  Layers,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { resolveFloorArchitecture } from '../engine/architecturalFloorResolver';
import { getBrahmasthanBox, getFloorBounds } from '../engine/geometryEngine';
import {
  ProjectAnalysisReport,
  RoomAnalysisResult,
  VastuProject,
} from '../types/vastu';
import {
  ArchitecturalOpeningsSvg,
  ArchitecturalWallsAndStructureSvg,
} from './ArchitecturalPlanSvgLayers';

export interface RemedyVisualDiffPanelProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  selectedRoomIds?: string[];
  projectedScoreOverride?: number;
  affectedCadLayerNames?: string[];
  compact?: boolean;
  onSelectRoom?: (roomId: string) => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

interface RoomDiffEntry {
  roomId: string;
  roomName: string;
  direction16: string;
  beforeScore: number;
  afterScore: number;
  delta: number;
  beforeStatus: RoomAnalysisResult['status'];
  afterStatus: RoomAnalysisResult['status'];
  remedyTag: string | null;
  cadLayerTag: string | null;
}

export const RemedyVisualDiffPanel: React.FC<RemedyVisualDiffPanelProps> = ({
  project,
  analysis,
  selectedRoomIds,
  projectedScoreOverride,
  affectedCadLayerNames = ['V-REMEDY-ANNO', 'V-REMEDY-MEP', 'V-REMEDY-ARCH'],
  compact = false,
  onSelectRoom,
  activeFloorIdx: controlledFloorIdx,
  onChangeFloorIdx,
}) => {
  const [viewMode, setViewMode] = useState<'curtain' | 'side_by_side'>('curtain');
  const [splitPct, setSplitPct] = useState(52);
  const [draggingCurtain, setDraggingCurtain] = useState(false);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [localFloorIdx, setLocalFloorIdx] = useState(0);
  const curtainBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalFloorIdx(0);
    setHoveredRoomId(null);
    setSplitPct(52);
  }, [project.id]);

  const updateCurtainFromClientX = (clientX: number) => {
    const el = curtainBoxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(6, Math.min(94, Math.round(pct * 10) / 10)));
  };

  const safeFloorIdx = Math.min(
    Math.max(0, controlledFloorIdx ?? localFloorIdx),
    Math.max(0, project.floors.length - 1)
  );
  const handleSelectFloor = (idx: number) => {
    const clamped = Math.min(Math.max(0, idx), Math.max(0, project.floors.length - 1));
    setLocalFloorIdx(clamped);
    onChangeFloorIdx?.(clamped);
  };

  const floor = project.floors[safeFloorIdx] || project.floors[0];
  const resolvedArch = useMemo(() => resolveFloorArchitecture(floor), [floor]);
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const brahma = useMemo(() => getBrahmasthanBox(bounds), [bounds]);

  const activeRoomIdSet = useMemo(() => {
    if (selectedRoomIds && selectedRoomIds.length > 0) return new Set(selectedRoomIds);
    return new Set(floor?.rooms.map((r) => r.id) || []);
  }, [selectedRoomIds, floor]);

  // Compute deterministic per-room Before vs. After diff metrics
  const roomDiffs = useMemo<RoomDiffEntry[]>(() => {
    if (!floor) return [];
    return floor.rooms.map((room) => {
      const ra = analysis.roomAnalyses.find((r) => r.roomId === room.id);
      const beforeScore = ra?.score ?? 78;
      const beforeStatus = ra?.status ?? 'optimal';

      const roomConcerns = analysis.concerns.filter(
        (c) =>
          (c.scope === 'room' || c.scope === 'furniture') &&
          (c.targetId === room.id || c.targetId.startsWith(`${room.id}_`) || c.targetName === room.name)
      );

      const isTargeted = activeRoomIdSet.has(room.id);
      let gain = 0;
      let remedyTag: string | null = null;
      let cadLayerTag: string | null = null;

      if (isTargeted && (beforeStatus !== 'optimal' || roomConcerns.length > 0)) {
        const rawGain =
          roomConcerns.length > 0
            ? roomConcerns.reduce((acc, c) => acc + (c.options[1]?.expectedScoreGain || 8), 0)
            : beforeStatus === 'critical'
              ? 18
              : 10;
        gain = Math.min(96 - beforeScore, Math.max(6, Math.round(rawGain * 0.95)));

        if (room.roomType === 'kitchen' || room.roomType === 'commercial_kitchen') {
          remedyTag = 'Agni-Copper Strip & East Burner Align';
          cadLayerTag = 'V-REMEDY-MEP';
        } else if (room.roomType === 'bathroom' || room.roomType === 'toilet') {
          remedyTag = 'Sea-Salt / Brass Cutoff & Exhaust Seal';
          cadLayerTag = 'V-REMEDY-MEP';
        } else if (room.roomType === 'main_entrance' || room.roomType === 'reception') {
          remedyTag = 'Threshold Brass Helix & Warm Entry Light';
          cadLayerTag = 'V-REMEDY-ARCH';
        } else if (room.roomType.includes('bedroom')) {
          remedyTag = 'South Headboard Align & Earth Palette';
          cadLayerTag = 'V-REMEDY-ANNO';
        } else {
          remedyTag = 'Elemental Finish & Furniture Rebalance';
          cadLayerTag = 'V-REMEDY-ANNO';
        }
      }

      const afterScore = Math.min(97, beforeScore + gain);
      const afterStatus: RoomAnalysisResult['status'] =
        afterScore >= 80 ? 'optimal' : afterScore >= 62 ? 'moderate' : 'critical';

      return {
        roomId: room.id,
        roomName: room.name,
        direction16: ra?.direction16 || 'N',
        beforeScore,
        afterScore,
        delta: afterScore - beforeScore,
        beforeStatus,
        afterStatus,
        remedyTag,
        cadLayerTag,
      };
    });
  }, [floor, analysis, activeRoomIdSet]);

  const diffByRoomId = useMemo(() => {
    const map = new Map<string, RoomDiffEntry>();
    for (const d of roomDiffs) map.set(d.roomId, d);
    return map;
  }, [roomDiffs]);

  const baselineScore = analysis.overallScore;
  const computedProjected = useMemo(() => {
    if (projectedScoreOverride !== undefined && projectedScoreOverride >= baselineScore) {
      return projectedScoreOverride;
    }
    const avgRoomDelta =
      roomDiffs.length > 0
        ? roomDiffs.reduce((s, d) => s + d.delta, 0) / roomDiffs.length
        : 0;
    return Math.min(
      97,
      Math.max(
        analysis.projectedScoreWithRemedies,
        Math.round(baselineScore + avgRoomDelta * 0.72)
      )
    );
  }, [projectedScoreOverride, baselineScore, roomDiffs, analysis.projectedScoreWithRemedies]);

  const totalDelta = Math.max(0, computedProjected - baselineScore);
  const improvedRooms = roomDiffs.filter((d) => d.delta > 0);
  const remediatedRoomIdSet = useMemo(
    () => new Set(improvedRooms.map((d) => d.roomId)),
    [improvedRooms]
  );
  const beforeWalls = useMemo(
    () => resolvedArch.walls.filter((w) => w.wallKind !== 'lightweight_gypsum'),
    [resolvedArch.walls]
  );
  const afterWalls = resolvedArch.walls;
  const resolvedCriticals = roomDiffs.filter(
    (d) => d.beforeStatus === 'critical' && d.afterStatus !== 'critical'
  ).length;

  if (!floor) return null;

  const pxPerFt = 12;
  const pad = 34;
  const svgW = Math.max(460, Math.round(bounds.width * pxPerFt + pad * 2));
  const svgH = Math.max(320, Math.round(bounds.height * pxPerFt + pad * 2));
  const tx = (x: number) => (x - bounds.minX) * pxPerFt + pad;
  const ty = (y: number) => (y - bounds.minY) * pxPerFt + pad;

  const renderBlueprintLayer = (mode: 'before' | 'after') => (
    <svg
      viewBox={`0 0 ${svgW} ${svgH}`}
      className="w-full h-full block select-none"
      role="img"
      aria-label={mode === 'before' ? 'Baseline Vastu floor plan' : 'Post-remedy Vastu floor plan'}
    >
      <rect x={0} y={0} width={svgW} height={svgH} fill={mode === 'after' ? '#F8FAF8' : '#F7F2EC'} />
      {/* Floor footprint outline */}
      <rect
        x={tx(bounds.minX)}
        y={ty(bounds.minY)}
        width={bounds.width * pxPerFt}
        height={bounds.height * pxPerFt}
        fill="#FFFFFF"
        stroke={mode === 'after' ? '#A64E35' : '#7A817C'}
        strokeWidth="1.6"
      />

      {/* Rooms (Polygonal or Rectangular) */}
      {floor.rooms.map((room) => {
        const diff = diffByRoomId.get(room.id);
        const rx = tx(room.x);
        const ry = ty(room.y);
        const rw = room.width * pxPerFt;
        const rh = room.height * pxPerFt;
        const polyCentroid =
          room.polygon && room.polygon.length >= 3
            ? {
                x:
                  room.polygon.reduce((sum, p) => sum + tx(p.x), 0) /
                  room.polygon.length,
                y:
                  room.polygon.reduce((sum, p) => sum + ty(p.y), 0) /
                  room.polygon.length,
              }
            : { x: rx + rw / 2, y: ry + rh / 2 };
        const status = mode === 'before' ? diff?.beforeStatus : diff?.afterStatus;
        const score = mode === 'before' ? diff?.beforeScore ?? 78 : diff?.afterScore ?? 85;
        const hasRemedy = mode === 'after' && (diff?.delta ?? 0) > 0;
        const isHover = hoveredRoomId === room.id;

        const fillColor =
          status === 'critical'
            ? '#FCECEB'
            : status === 'moderate'
              ? '#FCF5E8'
              : hasRemedy
                ? '#E3F3EA'
                : '#F3F7F4';

        const strokeColor =
          isHover
            ? '#231C18'
            : status === 'critical'
              ? '#B42318'
              : status === 'moderate'
                ? '#B4690E'
                : '#9E533B';

        return (
          <g
            key={`${mode}_${room.id}`}
            onMouseEnter={() => setHoveredRoomId(room.id)}
            onMouseLeave={() => setHoveredRoomId(null)}
            onClick={() => onSelectRoom?.(room.id)}
            className="cursor-pointer"
          >
            {room.polygon && room.polygon.length >= 3 ? (
              <polygon
                points={room.polygon
                  .map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`)
                  .join(' ')}
                fill={fillColor}
                stroke={strokeColor}
                strokeWidth={isHover ? '2.2' : hasRemedy ? '1.6' : '1.0'}
              />
            ) : (
              <rect
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill={fillColor}
                stroke={strokeColor}
                strokeWidth={isHover ? '2.2' : hasRemedy ? '1.6' : '1.0'}
              />
            )}

            {/* Virtual CAD Remedy Overlay Geometry on Remediated Rooms */}
            {hasRemedy && (
              <g pointerEvents="none">
                {/* Brass/Copper Perimeter Balancing Strip */}
                <rect
                  x={rx + 4}
                  y={ry + 4}
                  width={Math.max(4, rw - 8)}
                  height={Math.max(4, rh - 8)}
                  fill="none"
                  stroke="#9E533B"
                  strokeWidth="1.3"
                  strokeDasharray="5 3"
                  className="animate-energy-flow-slow"
                />
                {/* CAD Intervention Anchor Dot */}
                <circle cx={rx + 10} cy={ry + 10} r="3.2" fill="#A64E35" />
                <circle cx={rx + 10} cy={ry + 10} r="6" fill="none" stroke="#9E533B" strokeWidth="1" />
              </g>
            )}

            {/* Room Title */}
            <text
              x={polyCentroid.x}
              y={polyCentroid.y - 4}
              textAnchor="middle"
              fontSize={rw < 105 ? '8.5' : '10'}
              fontWeight="600"
              fill="#231C18"
              fontFamily="DM Sans, sans-serif"
            >
              {room.name.length > 18 ? `${room.name.slice(0, 17)}…` : room.name}
            </text>

            {/* Zone & Score Line */}
            <text
              x={polyCentroid.x}
              y={polyCentroid.y + 10}
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fill={strokeColor}
              fontFamily="JetBrains Mono, monospace"
            >
              {diff?.direction16} · {score}
              {hasRemedy ? ` (+${diff?.delta})` : ''}
            </text>

            {/* CAD Layer Micro Tag in After View */}
            {hasRemedy && rh > 64 && diff?.cadLayerTag && (
              <text
                x={polyCentroid.x}
                y={ry + rh - 8}
                textAnchor="middle"
                fontSize="7"
                fontWeight="600"
                fill="#7D6128"
                fontFamily="JetBrains Mono, monospace"
              >
                {diff.cadLayerTag}
              </text>
            )}
          </g>
        );
      })}

      {/* True 9" Exterior, 6" Inner, 4.5" Partition Walls, Lightweight Gypsum Partitions, Shafts & Hatched RCC Columns */}
      <ArchitecturalWallsAndStructureSvg
        walls={mode === 'after' ? afterWalls : beforeWalls}
        columns={resolvedArch.columns}
        shafts={resolvedArch.shafts}
        tx={tx}
        ty={ty}
        pxPerFt={pxPerFt}
        highlightLightweightPartitions={mode === 'after'}
      />

      {/* Architectural Doors (Swing Arcs + MD/D1 Tags), Glazed Windows (W1/V1) & Remedy Threshold Overlays */}
      <ArchitecturalOpeningsSvg
        rooms={resolvedArch.rooms}
        openingsByRoomId={resolvedArch.openingsByRoomId}
        tx={tx}
        ty={ty}
        pxPerFt={pxPerFt}
        remedyMode={mode}
        remediatedRoomIds={remediatedRoomIdSet}
      />

      {/* Brahmasthan Sacred Center */}
      <rect
        x={tx(brahma.minX)}
        y={ty(brahma.minY)}
        width={brahma.width * pxPerFt}
        height={brahma.height * pxPerFt}
        fill="#9E533B"
        fillOpacity={mode === 'after' ? '0.14' : '0.08'}
        stroke="#9E533B"
        strokeWidth="1.2"
        strokeDasharray="4 3"
        pointerEvents="none"
      />
      <text
        x={tx(brahma.centerX)}
        y={ty(brahma.centerY) + 3}
        textAnchor="middle"
        fontSize="7"
        fontWeight="700"
        fill="#82652E"
        fontFamily="JetBrains Mono, monospace"
        pointerEvents="none"
      >
        BRAHMASTHAN
      </text>
    </svg>
  );

  return (
    <div className="atelier-card rounded-xl overflow-hidden">
      {/* Obsidian-Pine Header Bar */}
      <div className="px-6 py-4 bg-[#161210] text-[#F7F2EC] border-b border-[#2E2520] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
            Interactive Spatial Before-and-After Comparator
          </div>
          <h3 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
            Remedy Visual Diff &amp; CAD Layer Preview
          </h3>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-md border border-[#2A3D34] bg-[#17241E] overflow-hidden divide-x divide-[#2A3D34]">
            <button
              type="button"
              onClick={() => setViewMode('curtain')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                viewMode === 'curtain'
                  ? 'bg-[#C86446] text-[#161210] font-semibold'
                  : 'text-[#A8B4AC] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              Split Curtain
            </button>
            <button
              type="button"
              onClick={() => setViewMode('side_by_side')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'side_by_side'
                  ? 'bg-[#C86446] text-[#161210] font-semibold'
                  : 'text-[#A8B4AC] hover:text-white'
              }`}
            >
              <Columns2 className="w-3 h-3" />
              Side by Side
            </button>
          </div>
          {project.floors.length > 1 && (
            <select
              value={safeFloorIdx}
              onChange={(e) => handleSelectFloor(Number(e.target.value))}
              aria-label="Select floor for visual diff"
              className="px-2.5 py-1.5 text-[11px] font-mono bg-[#1A2620] text-[#EAE0D5] border border-white/15 focus:outline-none focus:border-[#C86446] whitespace-nowrap shrink-0"
            >
              {project.floors.map((fl, idx) => (
                <option key={fl.id} value={idx}>
                  {fl.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Animated Score Trajectory Strip */}
      <div className="px-6 py-4 border-b border-[#EAE0D5] grid grid-cols-1 md:grid-cols-12 gap-5 items-center bg-[#FBF7F2]">
        <div className="md:col-span-5 space-y-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
              Projected Vastu Trajectory
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#A64E35]">
              {baselineScore} <ArrowRight className="w-3 h-3 inline mx-0.5 text-[#B8954F]" />{' '}
              {computedProjected} / 100
              {totalDelta > 0 && (
                <span className="ml-1.5 text-[#9E533B]">(+{totalDelta} pts)</span>
              )}
            </span>
          </div>
          <div className="h-2.5 bg-[#E5DACE] rounded-full relative overflow-hidden">
            {/* Baseline bar */}
            <motion.div
              className="absolute inset-y-0 left-0 bg-[#B8954F] rounded-l-full"
              initial={{ width: 0 }}
              animate={{ width: `${baselineScore}%` }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            />
            {/* Post-remedy uplift extension */}
            {totalDelta > 0 && (
              <motion.div
                className="absolute inset-y-0 bg-[#9E533B] rounded-r-full"
                initial={{ left: `${baselineScore}%`, width: 0 }}
                animate={{ left: `${baselineScore}%`, width: `${totalDelta}%` }}
                transition={{ duration: 0.75, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              />
            )}
          </div>
        </div>

        <div className="md:col-span-7 grid grid-cols-3 divide-x divide-[#DDD2C6] text-center">
          <div className="px-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
              Rooms Upgraded
            </div>
            <div className="font-mono text-lg font-semibold text-[#A64E35] tabular-nums mt-0.5">
              {improvedRooms.length} / {roomDiffs.length}
            </div>
          </div>
          <div className="px-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
              Critical Resolved
            </div>
            <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
              {resolvedCriticals}
            </div>
          </div>
          <div className="px-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
              CAD Layers Synced
            </div>
            <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
              {affectedCadLayerNames.length}
            </div>
          </div>
        </div>
      </div>

      {/* Main Spatial Comparator Canvas */}
      <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-12' : 'xl:grid-cols-12'} divide-y lg:divide-y-0 lg:divide-x divide-[#DDD2C6]`}>
        <div className={compact ? 'lg:col-span-8 p-4' : 'xl:col-span-8 p-4'}>
          {viewMode === 'curtain' ? (
            <div className="space-y-3">
              <div
                ref={curtainBoxRef}
                className={`relative w-full aspect-[16/10] bg-[#F7F2EC] border border-[#DDD2C6] overflow-hidden select-none ${
                  draggingCurtain ? 'cursor-ew-resize' : ''
                }`}
                onPointerMove={(e) => {
                  if (!draggingCurtain) return;
                  updateCurtainFromClientX(e.clientX);
                }}
                onPointerUp={() => setDraggingCurtain(false)}
                onPointerCancel={() => setDraggingCurtain(false)}
              >
                {/* Base Layer: Post-Remedy After Plan (visible on right side) */}
                <div className="absolute inset-0">{renderBlueprintLayer('after')}</div>

                {/* Clipped Top Layer: Baseline Before Plan (visible on left side up to splitPct) */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                >
                  {renderBlueprintLayer('before')}
                </div>

                {/* Directly Pointer-Draggable Vertical Brass Split Divider Handle */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Drag brass split curtain between baseline and post-remedy plan"
                  aria-valuemin={6}
                  aria-valuemax={94}
                  aria-valuenow={Math.round(splitPct)}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setDraggingCurtain(true);
                    updateCurtainFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!draggingCurtain) return;
                    e.stopPropagation();
                    updateCurtainFromClientX(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    setDraggingCurtain(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSplitPct((v) => Math.max(6, v - 4));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSplitPct((v) => Math.min(94, v + 4));
                    }
                  }}
                  className="absolute inset-y-0 -ml-3 w-6 flex justify-center cursor-ew-resize z-20 touch-none focus:outline-none group"
                  style={{ left: `${splitPct}%` }}
                >
                  <div className="w-0.5 h-full bg-[#9E533B] group-hover:bg-[#A64E35] transition-colors" />
                  <div
                    className={`absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 flex items-center justify-center text-[11px] font-mono shadow-md transition-transform ${
                      draggingCurtain
                        ? 'bg-[#C86446] text-[#161210] border-[#161210] scale-110'
                        : 'bg-[#A64E35] text-[#E6D5A9] border-[#9E533B] group-hover:scale-105'
                    }`}
                  >
                    ⇔
                  </div>
                </div>

                {/* Corner Labels */}
                <div className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-white/95 border border-[#DDD2C6] font-mono text-[10px] uppercase tracking-wider text-[#8E1C13] pointer-events-none z-10">
                  Baseline · {baselineScore}
                </div>
                <div className="absolute top-2.5 right-2.5 px-2 py-0.5 bg-[#A64E35] text-[#F5EFE0] font-mono text-[10px] uppercase tracking-wider pointer-events-none z-10">
                  Post-Remedy · {computedProjected}
                </div>
              </div>

              {/* Curtain Scrub Slider */}
              <div className="flex items-center gap-3 px-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#8E1C13] shrink-0">
                  Before
                </span>
                <input
                  type="range"
                  min={8}
                  max={92}
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                  className="flex-1 accent-[#A64E35] cursor-pointer"
                  aria-label="Before and after floor plan comparison curtain"
                />
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B] shrink-0">
                  After ({affectedCadLayerNames.join(' · ')})
                </span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider">
                  <span className="text-[#8E1C13]">Before — Baseline State</span>
                  <span className="tabular-nums text-[#5C635E]">{baselineScore}/100</span>
                </div>
                <div className="aspect-[4/3] border border-[#DDD2C6] overflow-hidden">
                  {renderBlueprintLayer('before')}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider">
                  <span className="text-[#9E533B]">After — Remediated CAD State</span>
                  <span className="tabular-nums text-[#A64E35] font-semibold">
                    {computedProjected}/100 (+{totalDelta})
                  </span>
                </div>
                <div className="aspect-[4/3] border border-[#A64E35] overflow-hidden">
                  {renderBlueprintLayer('after')}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Room-by-Room Uplift Delta Ledger */}
        <div className={`${compact ? 'lg:col-span-4' : 'xl:col-span-4'} p-4 bg-[#F7F2EC] flex flex-col justify-between gap-3`}>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#DDD2C6] pb-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C] inline-flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-[#9E533B]" />
                Room-by-Room Score Uplift
              </span>
              <span className="font-mono text-[10px] text-[#A64E35]">
                {improvedRooms.length} Targeted
              </span>
            </div>

            {improvedRooms.length === 0 ? (
              <p className="text-xs text-[#5C635E] leading-relaxed py-3">
                All selected rooms currently meet optimal Vastu thresholds. Select additional zones or run a comprehensive suite to inspect subtle elemental refinements.
              </p>
            ) : (
              <div className="divide-y divide-[#E8E5DC] max-h-[280px] overflow-y-auto pr-1">
                {improvedRooms.map((item) => (
                  <div
                    key={item.roomId}
                    onMouseEnter={() => setHoveredRoomId(item.roomId)}
                    onMouseLeave={() => setHoveredRoomId(null)}
                    onClick={() => onSelectRoom?.(item.roomId)}
                    className={`py-2.5 transition-colors cursor-pointer ${
                      hoveredRoomId === item.roomId ? 'bg-white px-2 -mx-2' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#231C18] truncate">{item.roomName}</span>
                      <span className="font-mono text-[11px] tabular-nums shrink-0">
                        <span className="text-[#7A817C]">{item.beforeScore}</span>
                        <span className="mx-1 text-[#9E533B]">→</span>
                        <span className="font-semibold text-[#9E533B]">{item.afterScore}</span>
                      </span>
                    </div>
                    {item.remedyTag && (
                      <div className="text-[11px] text-[#5C635E] mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate">{item.remedyTag}</span>
                        <span className="font-mono text-[9px] text-[#9E533B] shrink-0">
                          {item.cadLayerTag}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2.5 border-t border-[#DDD2C6] text-[11px] text-[#5C635E] flex items-start gap-2">
            <Layers className="w-3.5 h-3.5 text-[#A64E35] shrink-0 mt-0.5" />
            <span>
              Drag the brass curtain across the plan to compare baseline defects against non-structural CAD layer interventions before batch-committing.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
