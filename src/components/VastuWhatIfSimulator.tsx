import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Compass,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  generateTrueNorthFurnitureVariants,
  syncFurnitureCadLayer,
} from '../engine/furnitureAuditEngine';
import { runCompleteVastuAnalysis } from '../engine/vastuAnalysisEngine';
import {
  FloorPlan,
  NavSectionId,
  ProjectAnalysisReport,
  RoomEntity,
  VastuProject,
} from '../types/vastu';

interface VastuWhatIfSimulatorProps {
  project: VastuProject | null;
  analysis: ProjectAnalysisReport | null;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
}

interface SwapCandidate {
  roomAId: string;
  roomBId: string;
  roomAName: string;
  roomBName: string;
  overallScore: number;
  overallDelta: number;
  roomsDelta: number;
  concernsResolved: number;
}

function buildSwappedFloor(
  floor: FloorPlan,
  roomAId: string,
  roomBId: string,
  northAngleDeg: number,
  includeCadSync: boolean
): FloorPlan {
  const roomA = floor.rooms.find((r) => r.id === roomAId);
  const roomB = floor.rooms.find((r) => r.id === roomBId);
  if (!roomA || !roomB) return floor;

  const nextRooms: RoomEntity[] = floor.rooms.map((rm) => {
    if (rm.id === roomAId) {
      const updated: RoomEntity = {
        ...rm,
        name: roomB.name,
        roomType: roomB.roomType,
        bedHeadDirection: roomB.bedHeadDirection,
        cookingFacingDirection: roomB.cookingFacingDirection,
        seatingFacingDirection: roomB.seatingFacingDirection,
      };
      const variants = generateTrueNorthFurnitureVariants(updated, northAngleDeg);
      return {
        ...updated,
        furniture: variants.vastu_priority,
        activeFurnitureVariant: 'vastu_priority',
      };
    }
    if (rm.id === roomBId) {
      const updated: RoomEntity = {
        ...rm,
        name: roomA.name,
        roomType: roomA.roomType,
        bedHeadDirection: roomA.bedHeadDirection,
        cookingFacingDirection: roomA.cookingFacingDirection,
        seatingFacingDirection: roomA.seatingFacingDirection,
      };
      const variants = generateTrueNorthFurnitureVariants(updated, northAngleDeg);
      return {
        ...updated,
        furniture: variants.vastu_priority,
        activeFurnitureVariant: 'vastu_priority',
      };
    }
    return rm;
  });

  const nextFloor: FloorPlan = {
    ...floor,
    rooms: nextRooms,
  };

  return includeCadSync ? syncFurnitureCadLayer(nextFloor) : nextFloor;
}

function scoreColorTokens(score: number): { fill: string; stroke: string; text: string } {
  if (score >= 82) return { fill: '#E7F3EC', stroke: '#9E533B', text: '#8B3E28' };
  if (score >= 65) return { fill: '#F7F1E2', stroke: '#9E533B', text: '#6E531F' };
  return { fill: '#FCEBE9', stroke: '#B42318', text: '#8E1B12' };
}

export const VastuWhatIfSimulator: React.FC<VastuWhatIfSimulatorProps> = ({
  project,
  analysis,
  onUpdateProject,
  onNavigate,
}) => {
  const [floorIndex, setFloorIndex] = useState(0);
  const [roomAId, setRoomAId] = useState<string>('');
  const [roomBId, setRoomBId] = useState<string>('');
  const [applyingSwap, setApplyingSwap] = useState(false);
  const [swapBanner, setSwapBanner] = useState<string | null>(null);

  const [simNorthDeg, setSimNorthDeg] = useState<number>(project?.northAngleDeg ?? 0);
  const [applyingNorth, setApplyingNorth] = useState(false);
  const [northBanner, setNorthBanner] = useState<string | null>(null);
  const [previewSwapped, setPreviewSwapped] = useState<boolean>(false);
  const [liveSyncNorth, setLiveSyncNorth] = useState<boolean>(false);

  // Sync slider when switching active project
  const projectId = project?.id ?? '';
  const projectNorth = project?.northAngleDeg ?? 0;
  const [trackedProjectKey, setTrackedProjectKey] = useState(`${projectId}:${projectNorth}`);
  const currentProjectKey = `${projectId}:${projectNorth}`;
  if (trackedProjectKey !== currentProjectKey) {
    setTrackedProjectKey(currentProjectKey);
    setSimNorthDeg(projectNorth);
    setFloorIndex(0);
    setRoomAId('');
    setRoomBId('');
    setSwapBanner(null);
    setNorthBanner(null);
  }

  const activeFloor: FloorPlan | null =
    project && project.floors.length > 0
      ? project.floors[Math.min(floorIndex, project.floors.length - 1)]
      : null;

  // Room score lookup map from current analysis
  const currentRoomScoreMap = useMemo(() => {
    const map: Record<string, { score: number; direction8: string }> = {};
    if (!analysis) return map;
    analysis.roomAnalyses.forEach((ra) => {
      map[ra.roomId] = { score: ra.score, direction8: ra.direction8 };
    });
    return map;
  }, [analysis]);

  // Auto-scan top 3 highest-uplift room swaps on the active floor
  const topSwapRecommendations: SwapCandidate[] = useMemo(() => {
    if (!project || !analysis || !activeFloor || activeFloor.rooms.length < 2) {
      return [];
    }

    const rooms = activeFloor.rooms.slice(0, 18); // fast deterministic scan
    const candidates: SwapCandidate[] = [];

    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i];
        const b = rooms[j];
        if (a.roomType === b.roomType) continue;

        const simFloor = buildSwappedFloor(
          activeFloor,
          a.id,
          b.id,
          project.northAngleDeg,
          false
        );
        const simProject: VastuProject = {
          ...project,
          floors: project.floors.map((fl) => (fl.id === activeFloor.id ? simFloor : fl)),
        };
        const simReport = runCompleteVastuAnalysis(simProject);
        const overallDelta = simReport.overallScore - analysis.overallScore;
        const roomsDelta = simReport.categoryScores.rooms - analysis.categoryScores.rooms;
        const concernsResolved = analysis.concerns.length - simReport.concerns.length;

        if (overallDelta > 0 || roomsDelta >= 2) {
          candidates.push({
            roomAId: a.id,
            roomBId: b.id,
            roomAName: a.name,
            roomBName: b.name,
            overallScore: simReport.overallScore,
            overallDelta,
            roomsDelta,
            concernsResolved,
          });
        }
      }
    }

    return candidates
      .sort((x, y) => {
        if (y.overallDelta !== x.overallDelta) return y.overallDelta - x.overallDelta;
        return y.roomsDelta - x.roomsDelta;
      })
      .slice(0, 3);
  }, [project, analysis, activeFloor]);

  // Detailed simulation for the currently selected Room A <-> Room B pair
  const swapSimulation = useMemo(() => {
    if (!project || !analysis || !activeFloor || !roomAId || !roomBId || roomAId === roomBId) {
      return null;
    }

    const roomA = activeFloor.rooms.find((r) => r.id === roomAId);
    const roomB = activeFloor.rooms.find((r) => r.id === roomBId);
    if (!roomA || !roomB) return null;

    const simFloor = buildSwappedFloor(
      activeFloor,
      roomAId,
      roomBId,
      project.northAngleDeg,
      false
    );
    const simProject: VastuProject = {
      ...project,
      floors: project.floors.map((fl) => (fl.id === activeFloor.id ? simFloor : fl)),
    };
    const simReport = runCompleteVastuAnalysis(simProject);

    const curConcernIds = new Set(analysis.concerns.map((c) => c.title));
    const simConcernIds = new Set(simReport.concerns.map((c) => c.title));

    const resolvedConcerns = analysis.concerns.filter((c) => !simConcernIds.has(c.title));
    const introducedConcerns = simReport.concerns.filter((c) => !curConcernIds.has(c.title));

    const roomABefore = analysis.roomAnalyses.find((r) => r.roomId === roomAId);
    const roomBBefore = analysis.roomAnalyses.find((r) => r.roomId === roomBId);
    const roomAAfter = simReport.roomAnalyses.find((r) => r.roomId === roomAId);
    const roomBAfter = simReport.roomAnalyses.find((r) => r.roomId === roomBId);

    return {
      roomA,
      roomB,
      simReport,
      overallDelta: simReport.overallScore - analysis.overallScore,
      roomsDelta: simReport.categoryScores.rooms - analysis.categoryScores.rooms,
      furnitureDelta: simReport.categoryScores.furniture - analysis.categoryScores.furniture,
      resolvedConcerns,
      introducedConcerns,
      roomABefore,
      roomBBefore,
      roomAAfter,
      roomBAfter,
    };
  }, [project, analysis, activeFloor, roomAId, roomBId]);

  // 360° True North Orientation Sensitivity Sweep (24 evenly spaced 15° intervals)
  const orientationSweep = useMemo(() => {
    if (!project || !analysis) return null;

    const points: Array<{
      angle: number;
      label: string;
      overallScore: number;
      roomsScore: number;
      elementsScore: number;
    }> = [];

    for (let deg = 0; deg < 360; deg += 15) {
      const rep =
        deg === project.northAngleDeg
          ? analysis
          : runCompleteVastuAnalysis({
              ...project,
              northAngleDeg: deg,
            });
      points.push({
        angle: deg,
        label: `${deg}°`,
        overallScore: rep.overallScore,
        roomsScore: rep.categoryScores.rooms,
        elementsScore: rep.categoryScores.elements,
      });
    }

    let peak = points[0];
    for (const pt of points) {
      if (pt.overallScore > peak.overallScore) {
        peak = pt;
      }
    }

    return { points, peak };
  }, [project, analysis]);

  // Live deterministic simulation at the exact slider degree
  const simulatedNorthReport = useMemo(() => {
    if (!project || !analysis) return null;
    if (simNorthDeg === project.northAngleDeg) return analysis;
    return runCompleteVastuAnalysis({
      ...project,
      northAngleDeg: simNorthDeg,
    });
  }, [project, analysis, simNorthDeg]);

  // Scaled SVG layout for the active floor plan
  const floorSvgGeom = useMemo(() => {
    if (!activeFloor || activeFloor.rooms.length === 0) return null;
    const W = 560;
    const H = 340;
    const pad = 28;
    const fw = Math.max(10, activeFloor.widthFt || 40);
    const fh = Math.max(10, activeFloor.heightFt || 35);
    const scale = Math.min((W - pad * 2) / fw, (H - pad * 2) / fh);
    const drawW = fw * scale;
    const drawH = fh * scale;
    const offsetX = (W - drawW) / 2;
    const offsetY = (H - drawH) / 2;

    const rooms = activeFloor.rooms.map((rm) => {
      const x = offsetX + rm.x * scale;
      const y = offsetY + rm.y * scale;
      const w = Math.max(16, rm.width * scale);
      const h = Math.max(16, rm.height * scale);
      return {
        room: rm,
        x,
        y,
        w,
        h,
        cx: x + w / 2,
        cy: y + h / 2,
      };
    });

    return { W, H, offsetX, offsetY, drawW, drawH, rooms };
  }, [activeFloor]);

  if (!project || !analysis || !activeFloor) {
    return (
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-10 text-center text-xs text-[#5A625E]">
        Create or select an active architectural project to run What-If room swap simulations and 360° True North sensitivity sweeps.
      </div>
    );
  }

  const handleRoomClick = (clickedId: string) => {
    setSwapBanner(null);
    if (roomAId === clickedId) {
      setRoomAId(roomBId);
      setRoomBId('');
      return;
    }
    if (roomBId === clickedId) {
      setRoomBId('');
      return;
    }
    if (!roomAId) {
      setRoomAId(clickedId);
    } else if (!roomBId) {
      setRoomBId(clickedId);
    } else {
      setRoomBId(clickedId);
    }
  };

  const handleApplySwap = async () => {
    if (!swapSimulation) return;
    setApplyingSwap(true);
    setSwapBanner(null);
    try {
      const swappedFloor = buildSwappedFloor(
        activeFloor,
        roomAId,
        roomBId,
        project.northAngleDeg,
        true
      );
      const updatedFloors = project.floors.map((fl) =>
        fl.id === activeFloor.id ? swappedFloor : fl
      );
      await onUpdateProject({ floors: updatedFloors });
      setSwapBanner(
        `Swapped ${swapSimulation.roomA.name} and ${swapSimulation.roomB.name}, regenerated True-North Vastu furniture, and synced CAD layer I-FURN-VASTU.`
      );
      setRoomAId('');
      setRoomBId('');
    } finally {
      setApplyingSwap(false);
    }
  };

  const handleApplyNorth = async () => {
    if (simNorthDeg === project.northAngleDeg) return;
    setApplyingNorth(true);
    setNorthBanner(null);
    try {
      await onUpdateProject({
        northAngleDeg: simNorthDeg,
        northConfirmed: true,
      });
      setNorthBanner(
        `Updated project True North to ${simNorthDeg}° and confirmed compass alignment across all 7 Vastu stages.`
      );
    } finally {
      setApplyingNorth(false);
    }
  };

  const selectedRoomAGeom = floorSvgGeom?.rooms.find((r) => r.room.id === roomAId);
  const selectedRoomBGeom = floorSvgGeom?.rooms.find((r) => r.room.id === roomBId);
  const northOverallDelta = simulatedNorthReport
    ? simulatedNorthReport.overallScore - analysis.overallScore
    : 0;
  const northRoomsDelta = simulatedNorthReport
    ? simulatedNorthReport.categoryScores.rooms - analysis.categoryScores.rooms
    : 0;

  return (
    <div className="space-y-6">
      {/* ====================================================================
          SECTION A: INTERACTIVE ARCHITECTURAL ROOM FUNCTION SWAP SIMULATOR
          ==================================================================== */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#9E533B]">
              Non-Destructive Architectural What-If Sandbox
            </div>
            <h2 className="font-display text-base font-semibold text-[#231C18]">
              Room Function Swap Simulator &amp; Uplift Finder
            </h2>
            <p className="text-xs text-[#5A625E] max-w-2xl">
              Click any two rooms on the floor plan to test swapping their architectural functions while keeping walls intact. Preview the exact Vastu score impact before applying and re-furnishing the CAD model.
            </p>
          </div>

          {project.floors.length > 1 && (
            <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-lg border border-[#DDD2C6]">
              {project.floors.map((fl, idx) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => {
                    setFloorIndex(idx);
                    setRoomAId('');
                    setRoomBId('');
                    setSwapBanner(null);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    idx === floorIndex
                      ? 'bg-white text-[#231C18] shadow-xs'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  {fl.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Auto-Discovered Top Recommended Room Swaps */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#231C18]">
              <Sparkles className="w-3.5 h-3.5 text-[#9E533B]" />
              Deterministic High-Uplift Swap Opportunities ({activeFloor.label})
            </div>
            <span className="text-[11px] font-mono text-[#5A625E]">
              Scanned {activeFloor.rooms.length} spaces
            </span>
          </div>

          {topSwapRecommendations.length === 0 ? (
            <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg px-4 py-3 text-xs text-[#5A625E]">
              No single two-room swap increases the overall score on {activeFloor.label}. Your current space allocation is already locally optimal—use the manual picker below to explore design alternatives.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {topSwapRecommendations.map((cand, idx) => {
                const isSelected =
                  (roomAId === cand.roomAId && roomBId === cand.roomBId) ||
                  (roomAId === cand.roomBId && roomBId === cand.roomAId);
                return (
                  <button
                    key={`${cand.roomAId}_${cand.roomBId}`}
                    type="button"
                    onClick={() => {
                      setRoomAId(cand.roomAId);
                      setRoomBId(cand.roomBId);
                      setSwapBanner(null);
                    }}
                    className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-[#F5EBE4] border-[#A64E35]'
                        : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#9E533B]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="text-[#5A625E]">Option {idx + 1}</span>
                      <span className="font-semibold text-[#9E533B] tabular-nums">
                        {cand.overallDelta > 0
                          ? `+${cand.overallDelta} Overall`
                          : `+${cand.roomsDelta} Room Score`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#231C18]">
                      <span className="truncate">{cand.roomAName}</span>
                      <ArrowLeftRight className="w-3.5 h-3.5 text-[#9E533B] shrink-0" />
                      <span className="truncate">{cand.roomBName}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#5A625E] font-mono tabular-nums">
                      <span>Projected: {cand.overallScore}/100</span>
                      <span>
                        {cand.concernsResolved > 0
                          ? `Resolves ${cand.concernsResolved}`
                          : 'Balanced gain'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive Floor Plan + Live Diff Inspector */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Interactive Floor Canvas */}
          <div className="xl:col-span-7 space-y-3">
            <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-3 space-y-2.5">
              {swapSimulation && (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#DDD2C6]">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                    {previewSwapped ? 'Showing Simulated Post-Swap Plan' : 'Showing Current Plan'}
                  </span>
                  <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-md border border-[#DDD2C6]">
                    <button
                      type="button"
                      onClick={() => setPreviewSwapped(false)}
                      className={`px-2.5 py-0.5 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                        !previewSwapped ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E]'
                      }`}
                    >
                      Before
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewSwapped(true)}
                      className={`px-2.5 py-0.5 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                        previewSwapped ? 'bg-[#A64E35] text-[#DF8565]' : 'text-[#5A625E]'
                      }`}
                    >
                      After Swap Preview
                    </button>
                  </div>
                </div>
              )}
              {floorSvgGeom ? (
                <svg
                  viewBox={`0 0 ${floorSvgGeom.W} ${floorSvgGeom.H}`}
                  className="w-full h-auto select-none"
                  role="img"
                  aria-label="Interactive floor plan for What-If room function swap"
                >
                  {/* Floor Boundary */}
                  <rect
                    x={floorSvgGeom.offsetX}
                    y={floorSvgGeom.offsetY}
                    width={floorSvgGeom.drawW}
                    height={floorSvgGeom.drawH}
                    fill="#FFFFFF"
                    stroke="#8B918C"
                    strokeWidth="1.5"
                  />

                  {/* Room Rectangles */}
                  {floorSvgGeom.rooms.map(({ room, x, y, w, h, cx, cy }) => {
                    const info = currentRoomScoreMap[room.id];
                    const isA = room.id === roomAId;
                    const isB = room.id === roomBId;
                    const showSim = Boolean(previewSwapped && swapSimulation);
                    const displayName = showSim
                      ? isA
                        ? swapSimulation!.roomB.name
                        : isB
                          ? swapSimulation!.roomA.name
                          : room.name
                      : room.name;
                    const simRoomScore = showSim
                      ? swapSimulation!.simReport.roomAnalyses.find((r) => r.roomId === room.id)?.score
                      : undefined;
                    const score = simRoomScore ?? info?.score ?? 75;
                    const tokens = scoreColorTokens(score);

                    return (
                      <g
                        key={room.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleRoomClick(room.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleRoomClick(room.id);
                          }
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <rect
                          x={x + 1}
                          y={y + 1}
                          width={w - 2}
                          height={h - 2}
                          fill={
                            showSim
                              ? tokens.fill
                              : isA
                                ? '#A64E35'
                                : isB
                                  ? '#9E533B'
                                  : tokens.fill
                          }
                          stroke={isA ? '#0F2A1E' : isB ? '#6E531F' : tokens.stroke}
                          strokeWidth={isA || isB ? 2.4 : 1.1}
                        />
                        <text
                          x={cx}
                          y={cy - 3}
                          textAnchor="middle"
                          fill={!showSim && (isA || isB) ? '#FFFFFF' : '#231C18'}
                          fontSize="10.5"
                          fontWeight="600"
                        >
                          {displayName.length > 15 ? `${displayName.slice(0, 14)}…` : displayName}
                        </text>
                        <text
                          x={cx}
                          y={cy + 11}
                          textAnchor="middle"
                          fill={!showSim && (isA || isB) ? '#EAE0D5' : tokens.text}
                          fontSize="9.5"
                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                        >
                          {showSim && (isA || isB)
                            ? `${score}/100 · SWAPPED`
                            : isA
                              ? `SLOT A · ${info?.direction8 ?? ''}`
                              : isB
                                ? `SLOT B · ${info?.direction8 ?? ''}`
                                : `${score}/100 · ${info?.direction8 ?? ''}`}
                        </text>
                      </g>
                    );
                  })}

                  {/* Curved Swap Connector Arrow */}
                  {selectedRoomAGeom && selectedRoomBGeom && (
                    <g pointerEvents="none">
                      <line
                        x1={selectedRoomAGeom.cx}
                        y1={selectedRoomAGeom.cy}
                        x2={selectedRoomBGeom.cx}
                        y2={selectedRoomBGeom.cy}
                        stroke="#231C18"
                        strokeWidth="2"
                        strokeDasharray="5 4"
                      />
                      <circle
                        cx={(selectedRoomAGeom.cx + selectedRoomBGeom.cx) / 2}
                        cy={(selectedRoomAGeom.cy + selectedRoomBGeom.cy) / 2}
                        r={12}
                        fill="#FFFFFF"
                        stroke="#231C18"
                        strokeWidth="1.5"
                      />
                      <text
                        x={(selectedRoomAGeom.cx + selectedRoomBGeom.cx) / 2}
                        y={(selectedRoomAGeom.cy + selectedRoomBGeom.cy) / 2 + 3.5}
                        textAnchor="middle"
                        fill="#231C18"
                        fontSize="10"
                        fontWeight="700"
                      >
                        ⇄
                      </text>
                    </g>
                  )}
                </svg>
              ) : (
                <div className="py-16 text-center text-xs text-[#5A625E]">
                  No rooms defined on this floor yet.
                </div>
              )}

              <div className="pt-2.5 mt-2 border-t border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A625E]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 bg-[#A64E35] inline-block rounded-xs" />
                    <span className="text-[#231C18] font-medium">Room A</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 bg-[#9E533B] inline-block rounded-xs" />
                    <span className="text-[#231C18] font-medium">Room B</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 bg-[#E7F3EC] border border-[#9E533B] inline-block rounded-xs" />
                    <span>Aligned (&ge;82)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 bg-[#FCEBE9] border border-[#B42318] inline-block rounded-xs" />
                    <span>Needs Review (&lt;65)</span>
                  </span>
                </div>
                <span className="font-mono">True North {project.northAngleDeg}°</span>
              </div>
            </div>
          </div>

          {/* Right: Pair Selector & Live Simulation Diff */}
          <div className="xl:col-span-5 space-y-4">
            <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wide text-[#A64E35] mb-1">
                    Room A
                  </label>
                  <select
                    value={roomAId}
                    onChange={(e) => {
                      setRoomAId(e.target.value);
                      setSwapBanner(null);
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
                  >
                    <option value="">Select first room…</option>
                    {activeFloor.rooms.map((rm) => (
                      <option key={rm.id} value={rm.id} disabled={rm.id === roomBId}>
                        {rm.name} ({currentRoomScoreMap[rm.id]?.direction8 || 'Zone'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wide text-[#9E533B] mb-1">
                    Room B
                  </label>
                  <select
                    value={roomBId}
                    onChange={(e) => {
                      setRoomBId(e.target.value);
                      setSwapBanner(null);
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
                  >
                    <option value="">Select second room…</option>
                    {activeFloor.rooms.map((rm) => (
                      <option key={rm.id} value={rm.id} disabled={rm.id === roomAId}>
                        {rm.name} ({currentRoomScoreMap[rm.id]?.direction8 || 'Zone'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {swapSimulation ? (
                <div className="space-y-3.5">
                  {/* Score Delta Cards */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="bg-white border border-[#DDD2C6] rounded-lg p-2.5">
                      <div className="text-[11px] text-[#5A625E]">Overall</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                        {swapSimulation.simReport.overallScore}
                        <span
                          className={`ml-1 text-xs ${
                            swapSimulation.overallDelta > 0
                              ? 'text-[#9E533B]'
                              : swapSimulation.overallDelta < 0
                              ? 'text-[#B42318]'
                              : 'text-[#5A625E]'
                          }`}
                        >
                          {swapSimulation.overallDelta > 0
                            ? `+${swapSimulation.overallDelta}`
                            : swapSimulation.overallDelta}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-[#DDD2C6] rounded-lg p-2.5">
                      <div className="text-[11px] text-[#5A625E]">Room Vastu</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                        {swapSimulation.simReport.categoryScores.rooms}
                        <span
                          className={`ml-1 text-xs ${
                            swapSimulation.roomsDelta > 0
                              ? 'text-[#9E533B]'
                              : swapSimulation.roomsDelta < 0
                              ? 'text-[#B42318]'
                              : 'text-[#5A625E]'
                          }`}
                        >
                          {swapSimulation.roomsDelta > 0
                            ? `+${swapSimulation.roomsDelta}`
                            : swapSimulation.roomsDelta}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-[#DDD2C6] rounded-lg p-2.5">
                      <div className="text-[11px] text-[#5A625E]">Furniture</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                        {swapSimulation.simReport.categoryScores.furniture}
                        <span
                          className={`ml-1 text-xs ${
                            swapSimulation.furnitureDelta > 0
                              ? 'text-[#9E533B]'
                              : swapSimulation.furnitureDelta < 0
                              ? 'text-[#B42318]'
                              : 'text-[#5A625E]'
                          }`}
                        >
                          {swapSimulation.furnitureDelta > 0
                            ? `+${swapSimulation.furnitureDelta}`
                            : swapSimulation.furnitureDelta}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Per-Slot Room Impact */}
                  <div className="bg-white border border-[#DDD2C6] rounded-lg divide-y divide-[#EAE0D5] text-xs">
                    <div className="px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#474E4A]">
                        Zone {swapSimulation.roomABefore?.direction8}:{' '}
                        <strong className="text-[#231C18]">{swapSimulation.roomB.name}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-[#A64E35]">
                        {swapSimulation.roomABefore?.score ?? '—'} →{' '}
                        <strong>{swapSimulation.roomAAfter?.score ?? '—'}</strong>
                      </span>
                    </div>
                    <div className="px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#474E4A]">
                        Zone {swapSimulation.roomBBefore?.direction8}:{' '}
                        <strong className="text-[#231C18]">{swapSimulation.roomA.name}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-[#A64E35]">
                        {swapSimulation.roomBBefore?.score ?? '—'} →{' '}
                        <strong>{swapSimulation.roomBAfter?.score ?? '—'}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Resolved vs Introduced Findings */}
                  <div className="space-y-2 text-xs">
                    {swapSimulation.resolvedConcerns.length > 0 && (
                      <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg p-3 space-y-1">
                        <div className="font-semibold text-[#8B3E28]">
                          Resolved Findings ({swapSimulation.resolvedConcerns.length})
                        </div>
                        {swapSimulation.resolvedConcerns.slice(0, 3).map((c) => (
                          <div key={c.id} className="text-[11px] text-[#A64E35]">
                            · {c.title}
                          </div>
                        ))}
                      </div>
                    )}
                    {swapSimulation.introducedConcerns.length > 0 && (
                      <div className="bg-[#FCEBE9] border border-[#EABAB5] rounded-lg p-3 space-y-1">
                        <div className="font-semibold text-[#8E1B12]">
                          Trade-Off Alerts ({swapSimulation.introducedConcerns.length})
                        </div>
                        {swapSimulation.introducedConcerns.slice(0, 3).map((c) => (
                          <div key={c.id} className="text-[11px] text-[#8E1B12]">
                            · {c.title}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={applyingSwap}
                      onClick={() => void handleApplySwap()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      {applyingSwap ? 'Applying Swap…' : 'Apply Swap & Re-Furnish CAD'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRoomAId('');
                        setRoomBId('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5A625E] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-[#DDD2C6] rounded-lg p-4 text-xs text-[#5A625E] leading-relaxed">
                  Select two different rooms on the plan (or pick a high-uplift swap above) to simulate the architectural before/after Vastu score and resolved defects.
                </div>
              )}

              {swapBanner && (
                <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg p-3 space-y-2 text-xs text-[#8B3E28]">
                  <div className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{swapBanner}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-6">
                    <button
                      type="button"
                      onClick={() => onNavigate('furniture_planner')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A64E35] underline underline-offset-2 cursor-pointer"
                    >
                      Inspect in Furniture Planner
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('drawing_studio')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A64E35] underline underline-offset-2 cursor-pointer"
                    >
                      Open CAD Studio
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          SECTION B: 360° TRUE NORTH ORIENTATION SENSITIVITY SWEEP
          ==================================================================== */}
      {orientationSweep && simulatedNorthReport && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#9E533B]">
                Compass Bearing Sensitivity Analysis · 0°–359°
              </div>
              <h2 className="font-display text-base font-semibold text-[#231C18]">
                360° True North Orientation Curve
              </h2>
              <p className="text-xs text-[#5A625E] max-w-2xl">
                Sweep how rotating the building or plot orientation alters overall Vastu compliance across all rooms and Pancha Mahabhuta elements. Ideal for schematic site orientation studies and compass calibration checks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSimNorthDeg(orientationSweep.peak.angle);
                  setNorthBanner(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <TrendingUp className="w-3.5 h-3.5" />
                Jump to Peak ({orientationSweep.peak.angle}° · {orientationSweep.peak.overallScore}/100)
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimNorthDeg(project.northAngleDeg);
                  setNorthBanner(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5A625E] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset ({project.northAngleDeg}°)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
            {/* Recharts 360° Sensitivity Area Chart (Click any bearing to jump) */}
            <div className="xl:col-span-8 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#5A625E]">
                <span>Click any bearing on the curve to jump simulated True North</span>
                <span className="text-[#A64E35]">Simulated: {simNorthDeg}°</span>
              </div>
              <div className="h-[235px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={orientationSweep.points}
                    margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                    onClick={(state) => {
                      const clickedAngle = Number(state?.activeLabel);
                      if (!Number.isNaN(clickedAngle)) {
                        setSimNorthDeg(clickedAngle);
                        setNorthBanner(null);
                        if (liveSyncNorth) {
                          void onUpdateProject({ northAngleDeg: clickedAngle, northConfirmed: true });
                        }
                      }
                    }}
                  >
                    <defs>
                      <linearGradient id="vastuOrientationFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#A64E35" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#A64E35" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DDD2C6" />
                    <XAxis
                      dataKey="angle"
                      tickFormatter={(v) => `${v}°`}
                      tick={{ fontSize: 11, fill: '#5A625E' }}
                      stroke="#D6D1C4"
                    />
                    <YAxis
                      domain={[40, 100]}
                      tick={{ fontSize: 11, fill: '#5A625E' }}
                      stroke="#D6D1C4"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#DDD2C6',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown, name: unknown) => [
                        `${val}/100`,
                        name === 'overallScore' ? 'Overall Vastu Score' : 'Room Score',
                      ]}
                      labelFormatter={(lbl) => `True North Bearing: ${lbl}°`}
                    />
                    <ReferenceLine
                      x={Math.round(project.northAngleDeg / 15) * 15 % 360}
                      stroke="#5A625E"
                      strokeDasharray="4 4"
                      label={{
                        value: `Current ${project.northAngleDeg}°`,
                        position: 'insideTopLeft',
                        fill: '#5A625E',
                        fontSize: 10,
                      }}
                    />
                    <ReferenceLine
                      x={orientationSweep.peak.angle}
                      stroke="#9E533B"
                      strokeWidth={1.8}
                      label={{
                        value: `Peak ${orientationSweep.peak.angle}°`,
                        position: 'insideTopRight',
                        fill: '#7D622A',
                        fontSize: 10,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="overallScore"
                      stroke="#A64E35"
                      strokeWidth={2}
                      fill="url(#vastuOrientationFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Interactive Slider, Rotating Compass Dial & Apply Controls */}
            <div className="xl:col-span-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {/* Live Rotating True-North Brass Dial */}
                  <svg viewBox="0 0 44 44" className="w-10 h-10 shrink-0" aria-hidden="true">
                    <circle cx="22" cy="22" r="20" fill="#161210" stroke="#C86446" strokeWidth="1.2" />
                    <g transform={`translate(22,22) rotate(${simNorthDeg})`}>
                      <polygon points="0,-15 4,1 0,-2 -4,1" fill="#DF8565" />
                      <polygon points="0,15 3,-1 0,2 -3,-1" fill="#6F8277" />
                    </g>
                  </svg>
                  <div>
                    <div className="text-xs font-semibold text-[#231C18]">Simulated True North</div>
                    <button
                      type="button"
                      onClick={() => setLiveSyncNorth((v) => !v)}
                      className={`text-[10px] font-mono cursor-pointer ${
                        liveSyncNorth ? 'text-[#9E533B] font-semibold' : 'text-[#5A625E] hover:text-[#A64E35]'
                      }`}
                    >
                      {liveSyncNorth ? '● Live Sync 2D/3D: ON' : '○ Live Sync 2D/3D: OFF'}
                    </button>
                  </div>
                </div>
                <span className="font-mono tabular-nums text-lg font-semibold text-[#A64E35]">
                  {simNorthDeg}°
                </span>
              </div>

              <div className="space-y-2">
                <input
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={simNorthDeg}
                  onChange={(e) => {
                    const nextDeg = Number(e.target.value);
                    setSimNorthDeg(nextDeg);
                    setNorthBanner(null);
                    if (liveSyncNorth) {
                      void onUpdateProject({ northAngleDeg: nextDeg, northConfirmed: true });
                    }
                  }}
                  aria-label="Simulated True North bearing in degrees"
                  className="w-full accent-[#A64E35] cursor-pointer"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSimNorthDeg((d) => (d + 345) % 360)}
                    className="px-2.5 py-1 text-[11px] font-mono bg-white border border-[#DDD2C6] hover:bg-[#EAE0D5] rounded-md cursor-pointer"
                  >
                    -15°
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimNorthDeg((d) => (d + 355) % 360)}
                    className="px-2.5 py-1 text-[11px] font-mono bg-white border border-[#DDD2C6] hover:bg-[#EAE0D5] rounded-md cursor-pointer"
                  >
                    -5°
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimNorthDeg((d) => (d + 5) % 360)}
                    className="px-2.5 py-1 text-[11px] font-mono bg-white border border-[#DDD2C6] hover:bg-[#EAE0D5] rounded-md cursor-pointer"
                  >
                    +5°
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimNorthDeg((d) => (d + 15) % 360)}
                    className="px-2.5 py-1 text-[11px] font-mono bg-white border border-[#DDD2C6] hover:bg-[#EAE0D5] rounded-md cursor-pointer"
                  >
                    +15°
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-white border border-[#DDD2C6] rounded-lg p-3">
                  <div className="text-[11px] text-[#5A625E]">Overall Score</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                    {simulatedNorthReport.overallScore}/100
                    {northOverallDelta !== 0 && (
                      <span
                        className={`ml-1 text-xs ${
                          northOverallDelta > 0 ? 'text-[#9E533B]' : 'text-[#B42318]'
                        }`}
                      >
                        {northOverallDelta > 0 ? `+${northOverallDelta}` : northOverallDelta}
                      </span>
                    )}
                  </div>
                </div>
                <div className="bg-white border border-[#DDD2C6] rounded-lg p-3">
                  <div className="text-[11px] text-[#5A625E]">Room Score</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                    {simulatedNorthReport.categoryScores.rooms}/100
                    {northRoomsDelta !== 0 && (
                      <span
                        className={`ml-1 text-xs ${
                          northRoomsDelta > 0 ? 'text-[#9E533B]' : 'text-[#B42318]'
                        }`}
                      >
                        {northRoomsDelta > 0 ? `+${northRoomsDelta}` : northRoomsDelta}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={simNorthDeg === project.northAngleDeg || applyingNorth}
                onClick={() => void handleApplyNorth()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                {simNorthDeg === project.northAngleDeg
                  ? `Currently Active (${simNorthDeg}°)`
                  : applyingNorth
                  ? 'Updating True North…'
                  : `Apply ${simNorthDeg}° as True North`}
              </button>

              {northBanner && (
                <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg p-2.5 text-[11px] text-[#8B3E28] flex items-start gap-1.5">
                  <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{northBanner}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
