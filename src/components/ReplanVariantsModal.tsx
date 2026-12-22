import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  Lock,
  RefreshCw,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import {
  computeFloorAreaSchedule,
  computeFloorVentilationAudit,
} from '../engine/architecturalIntelligenceEngine';
import { generateDeterministicReplanVariants } from '../engine/advancedVastuStudioEngine';
import {
  azimuthToDirection16,
  computeTrueAzimuth,
  getBrahmasthanBox,
  getFloorBounds,
} from '../engine/geometryEngine';
import {
  generateThreeFurnitureVariants,
  runCompleteVastuAnalysis,
} from '../engine/vastuAnalysisEngine';
import { getTaskProviderPreference } from '../lib/aiRouting';
import {
  Direction16,
  ProjectAnalysisReport,
  ReplanVariant,
  RoomEntity,
  VastuProject,
} from '../types/vastu';

interface ReplanVariantsModalProps {
  open: boolean;
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  activeFloorIdx: number;
  onClose: () => void;
  onApplyVariant: (variant: ReplanVariant) => Promise<void>;
}

const VALID_WALLS = new Set(['N', 'E', 'S', 'W']);

export const ReplanVariantsModal: React.FC<ReplanVariantsModalProps> = ({
  open,
  project,
  analysis,
  activeFloorIdx,
  onClose,
  onApplyVariant,
}) => {
  const [variants, setVariants] = useState<ReplanVariant[]>([]);
  const [loading, setLoading] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [sourceNote, setSourceNote] = useState<string>('');
  const [showGhostOverlay, setShowGhostOverlay] = useState<boolean>(true);
  const [lockedRoomIds, setLockedRoomIds] = useState<string[]>([]);

  const floor = project.floors[activeFloorIdx] || project.floors[0];
  const bounds = floor
    ? getFloorBounds(floor)
    : { minX: 0, minY: 0, maxX: 40, maxY: 36, width: 40, height: 36, centerX: 20, centerY: 18 };

  useEffect(() => {
    if (floor) {
      setLockedRoomIds(floor.rooms.filter((r) => r.isLockedByUser).map((r) => r.id));
    }
  }, [floor?.id, project.id]);

  const computeZoneShiftsForRooms = (
    origRooms: RoomEntity[],
    nextRooms: RoomEntity[],
    lockedSet: Set<string>
  ): NonNullable<ReplanVariant['roomShifts']> => {
    const centerPt = { x: bounds.centerX, y: bounds.centerY };
    const origZones = new Map<string, Direction16>();
    for (const r of origRooms) {
      const az = computeTrueAzimuth(
        { x: r.x + r.width / 2, y: r.y + r.height / 2 },
        centerPt,
        project.northAngleDeg
      );
      origZones.set(r.id, azimuthToDirection16(az));
    }
    return nextRooms.map((nr) => {
      const az = computeTrueAzimuth(
        { x: nr.x + nr.width / 2, y: nr.y + nr.height / 2 },
        centerPt,
        project.northAngleDeg
      );
      return {
        roomId: nr.id,
        roomName: nr.name,
        fromZone: origZones.get(nr.id) || 'CENTER',
        toZone: azimuthToDirection16(az),
        locked: lockedSet.has(nr.id),
      };
    });
  };

  const synthesizeVariants = async (overrideLocked?: string[]) => {
    if (!floor) return;
    const activeLocks = overrideLocked ?? lockedRoomIds;
    const lockedSet = new Set(activeLocks);
    setLoading(true);
    const deterministic = generateDeterministicReplanVariants(
      project,
      activeFloorIdx,
      analysis.overallScore,
      activeLocks
    );
    try {
      const preferredProvider = getTaskProviderPreference('replan');
      const resp = await fetch('/api/vastu/generate-replan-variants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          floorLabel: floor.label,
          widthFt: Math.round(bounds.width),
          heightFt: Math.round(bounds.height),
          northAngleDeg: project.northAngleDeg,
          vastuSchool: project.vastuSchool,
          preferredProvider,
          constraints: [
            ...(project.constraints || []),
            ...floor.rooms
              .filter((r) => lockedSet.has(r.id))
              .map((r) => `LOCKED FIXED ROOM (do not move/resize): ${r.name}`),
          ],
          rooms: floor.rooms.map((r) => ({
            id: r.id,
            name: r.name,
            roomType: r.roomType,
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            locked: lockedSet.has(r.id),
          })),
        }),
      });
      const data = await resp.json();
      if (resp.ok && Array.isArray(data.variants) && data.variants.length >= 2) {
        const roomMap = new Map(floor.rooms.map((r) => [r.id, r]));
        const enriched: ReplanVariant[] = data.variants.slice(0, 3).map(
          (v: Record<string, unknown>, idx: number) => {
            const fallbackVar = deterministic[idx] || deterministic[0];
            const aiRoomList = Array.isArray(v.rooms) ? (v.rooms as Array<Record<string, unknown>>) : [];
            const mappedRooms: RoomEntity[] = floor.rooms.map((orig) => {
              if (lockedSet.has(orig.id)) {
                return { ...orig };
              }
              const found = aiRoomList.find((ar) => String(ar.id) === orig.id);
              if (!found) return { ...orig };
              const nx = Math.max(bounds.minX, Math.min(bounds.maxX - 5, Number(found.x) || orig.x));
              const ny = Math.max(bounds.minY, Math.min(bounds.maxY - 5, Number(found.y) || orig.y));
              const nw = Math.max(5, Math.min(bounds.maxX - nx, Number(found.width) || orig.width));
              const nh = Math.max(5, Math.min(bounds.maxY - ny, Number(found.height) || orig.height));
              const doorWall = VALID_WALLS.has(String(found.doorWall))
                ? (String(found.doorWall) as 'N' | 'E' | 'S' | 'W')
                : orig.doorWall;
              const winWalls = Array.isArray(found.windowWalls)
                ? (found.windowWalls.filter((w) => VALID_WALLS.has(String(w))) as ('N' | 'E' | 'S' | 'W')[])
                : orig.windowWalls;
              const updated: RoomEntity = {
                ...orig,
                x: Number(nx.toFixed(1)),
                y: Number(ny.toFixed(1)),
                width: Number(nw.toFixed(1)),
                height: Number(nh.toFixed(1)),
                doorWall,
                windowWalls: winWalls && winWalls.length > 0 ? winWalls : orig.windowWalls,
                activeFurnitureVariant: 'vastu_priority',
              };
              updated.furniture = generateThreeFurnitureVariants(updated, project.northAngleDeg).vastu_priority;
              return updated;
            });

            const simFloors = project.floors.map((fl, fIdx) =>
              fIdx === activeFloorIdx ? { ...fl, rooms: mappedRooms } : fl
            );
            const simAnalysis = runCompleteVastuAnalysis({ ...project, floors: simFloors });
            const useFallbackGeom =
              fallbackVar &&
              (roomMap.size === 0 || simAnalysis.overallScore < fallbackVar.estimatedScore - 2);
            const finalRooms = useFallbackGeom ? fallbackVar.rooms : mappedRooms;
            const finalScore = useFallbackGeom ? fallbackVar.estimatedScore : simAnalysis.overallScore;
            const finalFloor = { ...floor, rooms: finalRooms };
            const area = computeFloorAreaSchedule(finalFloor, project.northAngleDeg);
            const vent = computeFloorVentilationAudit(finalFloor, project.northAngleDeg);

            return {
              id: `ai_var_${idx}_${Date.now()}`,
              tier:
                idx === 0
                  ? 'zero_demolition'
                  : idx === 1
                  ? 'balanced_rezoning'
                  : 'paramasayika_ideal',
              name: String(v.name || fallbackVar?.name || `Variant ${idx + 1}`),
              tagline: String(v.tagline || fallbackVar?.tagline || 'Vastu-optimized spatial layout'),
              rationale: String(v.rationale || fallbackVar?.rationale || ''),
              keyChanges:
                Array.isArray(v.keyChanges) && v.keyChanges.length > 0
                  ? v.keyChanges.map(String).slice(0, 4)
                  : fallbackVar?.keyChanges || [],
              rooms: finalRooms,
              estimatedScore: finalScore,
              scoreDelta: finalScore - analysis.overallScore,
              areaEfficiencyPct: area.efficiencyPct,
              ventilationScore: vent.overallVentilationScore,
              lockedCount: lockedSet.size,
              roomShifts: computeZoneShiftsForRooms(floor.rooms, finalRooms, lockedSet),
            };
          }
        );
        setVariants(enriched);
        setSourceNote('AI-synthesized & verified against lock-aware 16-zone Vastu solver');
      } else {
        setVariants(deterministic);
        setSourceNote('Computed via lock-aware deterministic Vastu & Paramasayika solver');
      }
    } catch {
      setVariants(deterministic);
      setSourceNote('Computed via lock-aware deterministic Vastu & Paramasayika solver');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && floor) {
      const initLocks = floor.rooms.filter((r) => r.isLockedByUser).map((r) => r.id);
      setLockedRoomIds(initLocks);
      void synthesizeVariants(initLocks);
    }
  }, [open, activeFloorIdx, project.id]);

  const toggleLockRoom = (roomId: string) => {
    const next = lockedRoomIds.includes(roomId)
      ? lockedRoomIds.filter((id) => id !== roomId)
      : [...lockedRoomIds, roomId];
    setLockedRoomIds(next);
    // Instantly recompute deterministic solver so feedback is immediate; user can also hit Regenerate for AI pass
    const det = generateDeterministicReplanVariants(
      project,
      activeFloorIdx,
      analysis.overallScore,
      next
    );
    setVariants(det);
    setSourceNote(
      next.length > 0
        ? `Updated live solver with ${next.length} locked room(s) held fixed`
        : 'Updated live solver with all rooms unlocked'
    );
  };

  if (!open || !floor) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#161210]/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="bg-[#FBF7F2] border border-[#D8CBBF] rounded-xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520] shrink-0">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
              Smart Whole-Floorplan Auto-Replan Solver · {floor.label}
            </div>
            <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
              Compare 3 Lock-Aware Vastu Floorplan Variants
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGhostOverlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
                showGhostOverlay
                  ? 'bg-[#21362D] text-[#DF8565] border-[#9E533B]'
                  : 'bg-[#1F1916] text-[#D7E0DA] border-[#2C4237]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {showGhostOverlay ? 'Before/After Ghost: On' : 'Before/After Ghost: Off'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void synthesizeVariants()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1F1916] hover:bg-[#22362D] text-[#F7F2EC] border border-[#2C4237] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#DF8565] ${loading ? 'animate-spin' : ''}`} />
              Regenerate
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#A6B3AA] hover:text-white rounded-md cursor-pointer"
              aria-label="Close Replan Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Baseline Metrics & Lock Room Bar */}
        <div className="px-6 py-3 bg-white border-b border-[#E4DFD4] space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A625E]">
            <div>
              Baseline Score: <strong className="font-mono text-[#1F1916] tabular-nums">{analysis.overallScore}/100</strong>
              <span className="mx-2 text-[#CFC9BC]">·</span>
              Envelope: <span className="font-mono tabular-nums">{Math.round(bounds.width)}×{Math.round(bounds.height)} ft</span>
              <span className="mx-2 text-[#CFC9BC]">·</span>
              True North <span className="font-mono tabular-nums">{project.northAngleDeg}°</span>
            </div>
            <div className="text-[11px] text-[#A64E35]">{sourceNote}</div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F2EFE8]">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#6D756F] mr-1">
              Pin Structural Rooms ({lockedRoomIds.length}):
            </span>
            {floor.rooms.map((rm) => {
              const locked = lockedRoomIds.includes(rm.id);
              return (
                <button
                  key={rm.id}
                  type="button"
                  onClick={() => toggleLockRoom(rm.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] border transition-colors cursor-pointer ${
                    locked
                      ? 'bg-[#A64E35] text-[#F7F2EC] border-[#A64E35]'
                      : 'bg-[#FBF7F2] text-[#454D49] border-[#DCD6C8] hover:border-[#9E533B]'
                  }`}
                >
                  {locked ? (
                    <Lock className="w-3 h-3 text-[#DF8565]" />
                  ) : (
                    <Unlock className="w-3 h-3 text-[#8E9690]" />
                  )}
                  <span>{rm.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#A64E35]" />
              <div className="font-editorial text-lg font-semibold text-[#1F1916]">
                Synthesizing 3 Lock-Aware Floorplan Variants...
              </div>
              <p className="text-xs text-[#5A625E] max-w-md">
                Solving zero-demolition openings, constraint-locked bay swaps, and non-overlapping Paramasayika courtyard zoning.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
              {variants.map((variant) => {
                const vBounds = getFloorBounds({ ...floor, rooms: variant.rooms });
                const vBrahma = getBrahmasthanBox(vBounds);
                const pad = 2.5;
                const vb = `${vBounds.minX - pad} ${vBounds.minY - pad} ${vBounds.width + pad * 2} ${vBounds.height + pad * 2}`;
                const shiftedRows = (variant.roomShifts || []).filter(
                  (s) => s.fromZone !== s.toZone || s.locked
                );

                return (
                  <div
                    key={variant.id}
                    className="bg-white border border-[#D8CBBF] rounded-xl flex flex-col justify-between overflow-hidden"
                  >
                    <div>
                      <div className="px-4 py-3.5 border-b border-[#EAE0D5] bg-[#F7F2EC]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                            {variant.tier === 'zero_demolition'
                              ? 'Option A · Minimal'
                              : variant.tier === 'balanced_rezoning'
                              ? 'Option B · Balanced'
                              : 'Option C · Ideal'}
                          </span>
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              variant.scoreDelta >= 0 ? 'text-[#9E533B]' : 'text-[#B45309]'
                            }`}
                          >
                            {variant.estimatedScore}/100 ({variant.scoreDelta >= 0 ? `+${variant.scoreDelta}` : variant.scoreDelta} pts)
                          </span>
                        </div>
                        <h3 className="font-display text-sm font-semibold text-[#1F1916] mt-1">
                          {variant.name}
                        </h3>
                        <p className="text-[11px] text-[#5A625E] mt-0.5">{variant.tagline}</p>
                      </div>

                      {/* Miniature Vector Blueprint Preview with Optional Ghost Overlay */}
                      <div className="p-3 bg-[#F6F3EC] border-b border-[#EAE0D5]">
                        <svg
                          viewBox={vb}
                          className="w-full h-48 bg-white border border-[#DDD2C6] rounded-md"
                        >
                          <rect
                            x={vBrahma.minX}
                            y={vBrahma.minY}
                            width={vBrahma.width}
                            height={vBrahma.height}
                            fill="#C86446"
                            fillOpacity="0.16"
                            stroke="#C86446"
                            strokeWidth="0.25"
                            strokeDasharray="0.7 0.5"
                          />
                          {showGhostOverlay &&
                            floor.rooms.map((orig) => (
                              <rect
                                key={`ghost_${orig.id}`}
                                x={orig.x}
                                y={orig.y}
                                width={orig.width}
                                height={orig.height}
                                fill="none"
                                stroke="#9E533B"
                                strokeOpacity="0.45"
                                strokeWidth="0.22"
                                strokeDasharray="0.6 0.4"
                              />
                            ))}
                          {variant.rooms.map((rm) => {
                            const isLocked = lockedRoomIds.includes(rm.id);
                            return (
                              <g key={rm.id}>
                                <rect
                                  x={rm.x}
                                  y={rm.y}
                                  width={rm.width}
                                  height={rm.height}
                                  fill={isLocked ? '#EFE9D9' : '#FBF7F2'}
                                  fillOpacity="0.92"
                                  stroke={isLocked ? '#9E533B' : '#A64E35'}
                                  strokeWidth={isLocked ? '0.42' : '0.3'}
                                />
                                <text
                                  x={rm.x + rm.width / 2}
                                  y={rm.y + rm.height / 2 + 0.4}
                                  textAnchor="middle"
                                  fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.135))}
                                  fill="#1F1916"
                                  fontFamily="Plus Jakarta Sans, sans-serif"
                                  fontWeight="600"
                                >
                                  {rm.name.length > 13 ? `${rm.name.slice(0, 12)}…` : rm.name}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                        <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#5A625E]">
                          <span>Efficiency {variant.areaEfficiencyPct}%</span>
                          <span>Airflow {variant.ventilationScore}/100</span>
                          <span>{variant.rooms.length} Rooms</span>
                        </div>
                      </div>

                      <div className="p-4 space-y-3 text-xs">
                        <p className="text-[#3F4743] leading-relaxed">{variant.rationale}</p>
                        <ul className="space-y-1 text-[11px] text-[#5A625E]">
                          {variant.keyChanges.map((ch, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#9E533B] shrink-0 mt-0.5" />
                              <span>{ch}</span>
                            </li>
                          ))}
                        </ul>

                        {shiftedRows.length > 0 && (
                          <div className="pt-2 border-t border-[#F0ECE2]">
                            <div className="font-mono text-[9px] uppercase tracking-wider text-[#8C7036] mb-1.5">
                              Directional Sector Shifts
                            </div>
                            <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
                              {shiftedRows.slice(0, 6).map((sh) => (
                                <div
                                  key={sh.roomId}
                                  className="flex items-center justify-between text-[11px] text-[#3E4541]"
                                >
                                  <span className="truncate max-w-[140px]">
                                    {sh.locked ? 'Pinned · ' : ''}
                                    {sh.roomName}
                                  </span>
                                  <span className="font-mono tabular-nums text-[#A64E35]">
                                    {sh.locked
                                      ? `${sh.fromZone} (Fixed)`
                                      : `${sh.fromZone} → ${sh.toZone}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-4 pt-0">
                      <button
                        type="button"
                        disabled={applyingId === variant.id}
                        onClick={async () => {
                          setApplyingId(variant.id);
                          try {
                            await onApplyVariant(variant);
                            onClose();
                          } finally {
                            setApplyingId(null);
                          }
                        }}
                        className="w-full py-2 px-4 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-lg transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                      >
                        {applyingId === variant.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5 text-[#DF8565]" />
                        )}
                        Apply Variant to Live Plan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
