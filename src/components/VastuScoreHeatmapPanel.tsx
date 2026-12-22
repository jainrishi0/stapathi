import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  ArrowRight,
  Compass,
  Grid3X3,
  Layers,
  Map as MapIcon,
  Radar as RadarIcon,
  Upload,
  Wand2,
  Wrench,
} from 'lucide-react';
import { DIRECTION_16_ZONES } from '../data/vastuKnowledge';
import {
  getBrahmasthanBox,
  getFloorBounds,
} from '../engine/geometryEngine';
import {
  Direction16,
  Direction8,
  ElementType,
  FloorPlan,
  NavSectionId,
  ProjectAnalysisReport,
  RoomAnalysisResult,
  RoomEntity,
  VastuConcern,
  VastuProject,
} from '../types/vastu';

interface VastuScoreHeatmapPanelProps {
  activeProject: VastuProject | null;
  activeAnalysis: ProjectAnalysisReport | null;
  onNavigate: (section: NavSectionId) => void;
  onOpenUploadModal: () => void;
  onAutoOptimize: () => Promise<void>;
}

type HeatmapMode = 'plan' | 'grid_9' | 'mandala_16';
type PriorityFilter = 'all' | 'high_priority' | 'critical' | 'aligned';

interface ThermalBand {
  key: 'critical' | 'moderate' | 'minor' | 'optimal';
  label: string;
  shortLabel: string;
  fill: string;
  fillHover: string;
  stroke: string;
  textHex: string;
  surfaceBg: string;
  surfaceBorder: string;
  swatchHex: string;
}

const THERMAL_BANDS: Record<ThermalBand['key'], ThermalBand> = {
  critical: {
    key: 'critical',
    label: 'Critical Priority',
    shortLabel: 'Critical',
    fill: 'rgba(180, 35, 24, 0.28)',
    fillHover: 'rgba(180, 35, 24, 0.42)',
    stroke: '#B42318',
    textHex: '#991B1B',
    surfaceBg: '#FDF3F2',
    surfaceBorder: '#EFCAC6',
    swatchHex: '#B42318',
  },
  moderate: {
    key: 'moderate',
    label: 'Moderate Priority',
    shortLabel: 'Moderate',
    fill: 'rgba(194, 109, 31, 0.24)',
    fillHover: 'rgba(194, 109, 31, 0.38)',
    stroke: '#C26D1F',
    textHex: '#9A4E10',
    surfaceBg: '#FDF7F0',
    surfaceBorder: '#EDD4B7',
    swatchHex: '#C26D1F',
  },
  minor: {
    key: 'minor',
    label: 'Minor Refinement',
    shortLabel: 'Minor',
    fill: 'rgba(154, 123, 62, 0.20)',
    fillHover: 'rgba(154, 123, 62, 0.34)',
    stroke: '#9E533B',
    textHex: '#7A602D',
    surfaceBg: '#FAF7EE',
    surfaceBorder: '#E5DAC0',
    swatchHex: '#9E533B',
  },
  optimal: {
    key: 'optimal',
    label: 'Aligned',
    shortLabel: 'Optimal',
    fill: 'rgba(27, 110, 74, 0.22)',
    fillHover: 'rgba(27, 110, 74, 0.36)',
    stroke: '#9E533B',
    textHex: '#A64E35',
    surfaceBg: '#F1F8F4',
    surfaceBorder: '#C6E2D2',
    swatchHex: '#9E533B',
  },
};

function getThermalBand(score: number): ThermalBand {
  if (score < 55) return THERMAL_BANDS.critical;
  if (score < 70) return THERMAL_BANDS.moderate;
  if (score < 85) return THERMAL_BANDS.minor;
  return THERMAL_BANDS.optimal;
}

function matchesPriorityFilter(score: number, filter: PriorityFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'critical') return score < 55;
  if (filter === 'high_priority') return score < 70;
  return score >= 80;
}

const DIRECTION_8_META: Record<
  Direction8,
  { name: string; sanskrit: string; element: ElementType; azimuth: number | null }
> = {
  NW: { name: 'Northwest', sanskrit: 'Vayavya', element: 'Air', azimuth: 315 },
  N: { name: 'North', sanskrit: 'Uttara', element: 'Water', azimuth: 0 },
  NE: { name: 'Northeast', sanskrit: 'Eshanya', element: 'Water', azimuth: 45 },
  W: { name: 'West', sanskrit: 'Paschima', element: 'Space', azimuth: 270 },
  CENTER: { name: 'Brahmasthan', sanskrit: 'Central Core', element: 'Space', azimuth: null },
  E: { name: 'East', sanskrit: 'Purva', element: 'Air', azimuth: 90 },
  SW: { name: 'Southwest', sanskrit: 'Nairutya', element: 'Earth', azimuth: 225 },
  S: { name: 'South', sanskrit: 'Dakshina', element: 'Fire', azimuth: 180 },
  SE: { name: 'Southeast', sanskrit: 'Agneya', element: 'Fire', azimuth: 135 },
};

// Standard 3x3 Vastu Purusha Mandala compass grid order (North at top)
const MANDALA_3X3_ORDER: Direction8[] = [
  'NW', 'N', 'NE',
  'W', 'CENTER', 'E',
  'SW', 'S', 'SE',
];

interface ZoneHeatmapSummary {
  zone: Direction8;
  meta: (typeof DIRECTION_8_META)[Direction8];
  score: number;
  band: ThermalBand;
  rooms: RoomAnalysisResult[];
  concerns: VastuConcern[];
  criticalCount: number;
  moderateCount: number;
  appliedRemedyCount: number;
}

interface Sector16Summary {
  code: Direction16;
  parent8: Direction8;
  name: string;
  element: ElementType;
  dikpala: string;
  centerDeg: number;
  score: number;
  band: ThermalBand;
  rooms: RoomAnalysisResult[];
  concerns: VastuConcern[];
}

function mapDirection16ToParent8(dir: Direction16): Direction8 {
  if (dir === 'CENTER') return 'CENTER';
  const info = DIRECTION_16_ZONES.find((z) => z.code === dir);
  return info?.parent8 ?? 'N';
}

function polarPoint(cx: number, cy: number, radius: number, degFromTopClockwise: number) {
  const rad = ((degFromTopClockwise - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeAnnularSector(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarPoint(cx, cy, outerR, startDeg);
  const p2 = polarPoint(cx, cy, outerR, endDeg);
  const p3 = polarPoint(cx, cy, innerR, endDeg);
  const p4 = polarPoint(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const VastuScoreHeatmapPanel: React.FC<VastuScoreHeatmapPanelProps> = ({
  activeProject,
  activeAnalysis,
  onNavigate,
  onOpenUploadModal,
  onAutoOptimize,
}) => {
  const [mode, setMode] = useState<HeatmapMode>('plan');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [selectedFloorIdx, setSelectedFloorIdx] = useState<number>(0);
  const [showCadUnderlay, setShowCadUnderlay] = useState<boolean>(true);
  const [selectedZone, setSelectedZone] = useState<Direction8 | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<{
    title: string;
    subtitle: string;
    score: number;
    band: ThermalBand;
  } | null>(null);

  const floors = activeProject?.floors ?? [];
  const safeFloorIdx = Math.min(selectedFloorIdx, Math.max(0, floors.length - 1));
  const activeFloor: FloorPlan | null = floors[safeFloorIdx] ?? null;

  // Compute aggregated 9-zone spatial heatmap data
  const zoneSummaries = useMemo<ZoneHeatmapSummary[]>(() => {
    if (!activeAnalysis || !activeProject) return [];
    const appliedIds = new Set((activeProject.selectedRemedies || []).map((r) => r.concernId));

    return MANDALA_3X3_ORDER.map((zone) => {
      const rooms = activeAnalysis.roomAnalyses.filter((r) => r.direction8 === zone);
      const concerns = activeAnalysis.concerns.filter(
        (c) => mapDirection16ToParent8(c.actualZone) === zone
      );
      const baseScore =
        zone === 'CENTER'
          ? Math.round(
              (activeAnalysis.directionScores.CENTER +
                activeAnalysis.brahmasthanStatus.clearPercentage) /
                2
            )
          : activeAnalysis.directionScores[zone];

      // Reflect room-level critical dips clearly so hot spots are never masked by averages
      const lowestRoomScore =
        rooms.length > 0 ? Math.min(...rooms.map((r) => r.score)) : baseScore;
      const effectiveScore =
        rooms.length > 0
          ? Math.round(baseScore * 0.6 + lowestRoomScore * 0.4)
          : baseScore;

      const criticalCount = concerns.filter((c) => c.severity === 'critical').length;
      const moderateCount = concerns.filter((c) => c.severity === 'moderate').length;
      const appliedRemedyCount = concerns.filter((c) => appliedIds.has(c.id)).length;

      return {
        zone,
        meta: DIRECTION_8_META[zone],
        score: effectiveScore,
        band: getThermalBand(effectiveScore),
        rooms,
        concerns,
        criticalCount,
        moderateCount,
        appliedRemedyCount,
      };
    });
  }, [activeAnalysis, activeProject]);

  // Compute 16-zone radial mandala sector summaries
  const sector16Summaries = useMemo<Sector16Summary[]>(() => {
    if (!activeAnalysis) return [];
    return DIRECTION_16_ZONES.filter((z) => z.code !== 'CENTER').map((z) => {
      const rooms = activeAnalysis.roomAnalyses.filter((r) => r.direction16 === z.code);
      const concerns = activeAnalysis.concerns.filter((c) => c.actualZone === z.code);
      const parentScore = activeAnalysis.directionScores[z.parent8] ?? 75;
      const roomMin = rooms.length > 0 ? Math.min(...rooms.map((r) => r.score)) : null;
      const concernPenalty = concerns.reduce(
        (sum, c) => sum + (c.severity === 'critical' ? 14 : c.severity === 'moderate' ? 7 : 3),
        0
      );
      const score =
        roomMin !== null
          ? Math.max(15, Math.min(100, Math.round(roomMin * 0.75 + parentScore * 0.25)))
          : Math.max(20, Math.min(100, parentScore - Math.min(24, concernPenalty)));

      return {
        code: z.code,
        parent8: z.parent8,
        name: z.name,
        element: z.element,
        dikpala: z.dikpala,
        centerDeg: z.centerDeg,
        score,
        band: getThermalBand(score),
        rooms,
        concerns,
      };
    });
  }, [activeAnalysis]);

  // Sort zones by lowest score first (highest priority first)
  const priorityRankedZones = useMemo(() => {
    return [...zoneSummaries].sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return b.criticalCount - a.criticalCount;
    });
  }, [zoneSummaries]);

  // Map roomId -> RoomAnalysisResult for fast SVG lookups
  const roomAnalysisMap = useMemo(() => {
    const map = new Map<string, RoomAnalysisResult>();
    if (!activeAnalysis) return map;
    for (const r of activeAnalysis.roomAnalyses) {
      map.set(r.roomId, r);
    }
    return map;
  }, [activeAnalysis]);

  // Determine the currently inspected zone or room (default to highest priority zone)
  const resolvedSelectedRoom = useMemo(() => {
    if (!selectedRoomId || !activeAnalysis) return null;
    return activeAnalysis.roomAnalyses.find((r) => r.roomId === selectedRoomId) ?? null;
  }, [selectedRoomId, activeAnalysis]);

  const resolvedSelectedZone: ZoneHeatmapSummary | null = useMemo(() => {
    if (resolvedSelectedRoom) {
      return zoneSummaries.find((z) => z.zone === resolvedSelectedRoom.direction8) ?? null;
    }
    if (selectedZone) {
      return zoneSummaries.find((z) => z.zone === selectedZone) ?? null;
    }
    return priorityRankedZones[0] ?? null;
  }, [resolvedSelectedRoom, selectedZone, zoneSummaries, priorityRankedZones]);

  // KPI headline aggregates
  const kpis = useMemo(() => {
    if (!activeAnalysis || !activeProject) return null;
    const criticalZones = zoneSummaries.filter((z) => z.score < 55);
    const highPriorityZones = zoneSummaries.filter((z) => z.score < 70);
    const worstZone = priorityRankedZones[0] ?? null;
    const roomsNeedingAction = activeAnalysis.roomAnalyses.filter((r) => r.score < 75);
    const appliedIds = new Set((activeProject.selectedRemedies || []).map((r) => r.concernId));
    const openConcerns = activeAnalysis.concerns.filter((c) => !appliedIds.has(c.id));
    const upliftPts = Math.max(
      0,
      activeAnalysis.projectedScoreWithRemedies - activeAnalysis.overallScore
    );
    return {
      criticalZoneCount: criticalZones.length,
      highPriorityZoneCount: highPriorityZones.length,
      worstZone,
      roomsNeedingActionCount: roomsNeedingAction.length,
      totalRooms: activeAnalysis.roomAnalyses.length,
      openConcernCount: openConcerns.length,
      upliftPts,
    };
  }, [activeAnalysis, activeProject, zoneSummaries, priorityRankedZones]);

  // SVG plan coordinate transform for Plan Heatmap mode
  const planGeometry = useMemo(() => {
    if (!activeFloor) return null;
    const bounds = getFloorBounds(activeFloor);
    const brahmasthan = getBrahmasthanBox(bounds);
    const svgW = 680;
    const svgH = 440;
    const pad = 54;
    const scaleX = (svgW - pad * 2) / Math.max(1, bounds.width);
    const scaleY = (svgH - pad * 2) / Math.max(1, bounds.height);
    const scale = Math.min(scaleX, scaleY);
    const drawW = bounds.width * scale;
    const drawH = bounds.height * scale;
    const offX = (svgW - drawW) / 2;
    const offY = (svgH - drawH) / 2;
    const tx = (x: number) => offX + (x - bounds.minX) * scale;
    const ty = (y: number) => offY + (y - bounds.minY) * scale;

    return {
      bounds,
      brahmasthan,
      svgW,
      svgH,
      scale,
      drawW,
      drawH,
      offX,
      offY,
      tx,
      ty,
    };
  }, [activeFloor]);

  if (!activeProject || !activeAnalysis || !kpis) {
    return (
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-10 text-center space-y-3">
        <Grid3X3 className="w-8 h-8 mx-auto text-[#9E533B]" />
        <h2 className="font-display text-base font-semibold text-[#231C18]">
          No Active Spatial Plan for Heatmap
        </h2>
        <p className="text-xs text-[#5A625E] max-w-md mx-auto leading-relaxed">
          Upload a floor plan or select an existing consultancy project to inspect color-coded Vastu spatial zones, Brahmasthan thermal health, and priority defects.
        </p>
        <div className="pt-1 flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onOpenUploadModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Floor Plan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('new_project')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Create Project
          </button>
        </div>
      </div>
    );
  }

  const northAngle = activeProject.northAngleDeg ?? 0;

  return (
    <div className="space-y-6">
      {/* KPI Triage Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#5A625E]">
            <span>High-Priority Zones</span>
            <AlertTriangle className="w-3.5 h-3.5 text-[#B42318]" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span
              className={`font-display text-2xl font-semibold font-mono tabular-nums ${
                kpis.highPriorityZoneCount > 0 ? 'text-[#B42318]' : 'text-[#9E533B]'
              }`}
            >
              {kpis.highPriorityZoneCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#5A625E]">
              of 9 spatial sectors
            </span>
          </div>
          <div className="text-xs text-[#5A625E] mt-1">
            {kpis.criticalZoneCount} critical (&lt;55) · {kpis.highPriorityZoneCount - kpis.criticalZoneCount} moderate (55–69)
          </div>
        </div>

        <div className="bg-white border border-[#DDD2C6] rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#5A625E]">
            <span>Highest-Risk Sector</span>
            <Compass className="w-3.5 h-3.5 text-[#C26D1F]" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="font-display text-2xl font-semibold text-[#231C18] font-mono tabular-nums">
              {kpis.worstZone ? kpis.worstZone.zone : '—'}
            </span>
            {kpis.worstZone && (
              <span
                className="text-sm font-mono font-semibold tabular-nums"
                style={{ color: kpis.worstZone.band.textHex }}
              >
                {kpis.worstZone.score}/100 · {kpis.worstZone.band.shortLabel}
              </span>
            )}
          </div>
          <div className="text-xs text-[#5A625E] mt-1 truncate">
            {kpis.worstZone
              ? `${kpis.worstZone.meta.name} (${kpis.worstZone.meta.element}) · ${kpis.worstZone.concerns.length} finding${kpis.worstZone.concerns.length === 1 ? '' : 's'}`
              : 'All zones balanced'}
          </div>
        </div>

        <div className="bg-white border border-[#DDD2C6] rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#5A625E]">
            <span>Rooms Below Target (75)</span>
            <Layers className="w-3.5 h-3.5 text-[#9E533B]" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="font-display text-2xl font-semibold text-[#231C18] font-mono tabular-nums">
              {kpis.roomsNeedingActionCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#5A625E]">
              / {kpis.totalRooms} mapped rooms
            </span>
          </div>
          <div className="text-xs text-[#5A625E] mt-1">
            Brahmasthan clarity: <strong className="font-mono tabular-nums text-[#231C18]">{activeAnalysis.brahmasthanStatus.clearPercentage}%</strong> ({activeAnalysis.brahmasthanStatus.status})
          </div>
        </div>

        <div className="bg-white border border-[#DDD2C6] rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-[#5A625E]">
            <span>Recoverable Score Uplift</span>
            <Wand2 className="w-3.5 h-3.5 text-[#A64E35]" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="font-display text-2xl font-semibold text-[#A64E35] font-mono tabular-nums">
              +{kpis.upliftPts} pts
            </span>
            <span className="text-xs font-mono tabular-nums text-[#5A625E]">
              → {activeAnalysis.projectedScoreWithRemedies}/100
            </span>
          </div>
          <div className="text-xs text-[#5A625E] mt-1">
            {kpis.openConcernCount} open concern{kpis.openConcernCount === 1 ? '' : 's'} across all zones
          </div>
        </div>
      </div>

      {/* Main 12-Column Heatmap Workspace: Left 7-col Interactive Visualization | Right 5-col Priority Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Vastu Score Heatmap Canvas */}
        <div className="xl:col-span-7 bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
          {/* Toolbar Row */}
          <div className="px-5 py-4 border-b border-[#EAE0D5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#231C18]">
                  Vastu Score Spatial Heatmap
                </h2>
                <p className="text-xs text-[#5A625E] mt-0.5">
                  Click any spatial zone or room to inspect directional issues, elemental balance, and remedies · True North {northAngle}°
                </p>
              </div>

              {/* View Mode Segmented Switcher */}
              <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-lg border border-[#DDD2C6]">
                <button
                  type="button"
                  onClick={() => setMode('plan')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === 'plan'
                      ? 'bg-white text-[#231C18] shadow-xs'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#A64E35]" />
                  Plan Heatmap
                </button>
                <button
                  type="button"
                  onClick={() => setMode('grid_9')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === 'grid_9'
                      ? 'bg-white text-[#231C18] shadow-xs'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <Grid3X3 className="w-3.5 h-3.5 text-[#9E533B]" />
                  9-Zone Grid
                </button>
                <button
                  type="button"
                  onClick={() => setMode('mandala_16')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === 'mandala_16'
                      ? 'bg-white text-[#231C18] shadow-xs'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <RadarIcon className="w-3.5 h-3.5 text-[#A64E35]" />
                  16-Zone Mandala
                </button>
              </div>
            </div>

            {/* Secondary Controls: Priority Filter + Floor Selector + CAD Underlay Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#F4F2EC]">
              <div className="inline-flex items-center gap-1 p-0.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                {(
                  [
                    ['all', 'All Zones'],
                    ['high_priority', 'High Priority (<70)'],
                    ['critical', 'Critical (<55)'],
                    ['aligned', 'Aligned (80+)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPriorityFilter(key)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      priorityFilter === key
                        ? 'bg-[#A64E35] text-white'
                        : 'text-[#5A625E] hover:text-[#231C18]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {mode === 'plan' && floors.length > 1 && (
                  <select
                    aria-label="Select floor for heatmap"
                    value={safeFloorIdx}
                    onChange={(e) => {
                      setSelectedFloorIdx(Number(e.target.value));
                      setSelectedRoomId(null);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-[#F7F2EC] border border-[#DDD2C6] rounded-md text-[#231C18] focus:outline-none focus:border-[#A64E35]"
                  >
                    {floors.map((f, idx) => (
                      <option key={f.id} value={idx}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                )}

                {mode === 'plan' &&
                  activeFloor &&
                  ((activeFloor.cadVectorPrimitives && activeFloor.cadVectorPrimitives.length > 0) ||
                    activeFloor.rasterPreviewDataUrl) && (
                    <button
                      type="button"
                      onClick={() => setShowCadUnderlay((v) => !v)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        showCadUnderlay
                          ? 'bg-[#F5EBE4] text-[#A64E35] border-[#E0C9BA]'
                          : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                      }`}
                    >
                      CAD Underlay: {showCadUnderlay ? 'ON' : 'OFF'}
                    </button>
                  )}
              </div>
            </div>
          </div>

          {/* Heatmap Visualization Viewport */}
          <div className="p-5 bg-[#F7F2EC] relative">
            {/* Floating Hover Readout Bar (Zero-Pill Clean Inline Typography) */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs min-h-[22px]">
              {hoveredTarget ? (
                <div className="flex items-center gap-2 text-[#231C18]">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0 inline-block"
                    style={{ backgroundColor: hoveredTarget.band.swatchHex }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{hoveredTarget.title}</span>
                  <span className="text-[#7A827E]" aria-hidden="true">·</span>
                  <span className="text-[#5A625E]">{hoveredTarget.subtitle}</span>
                  <span className="text-[#7A827E]" aria-hidden="true">·</span>
                  <span
                    className="font-mono font-semibold tabular-nums"
                    style={{ color: hoveredTarget.band.textHex }}
                  >
                    {hoveredTarget.score}/100 ({hoveredTarget.band.shortLabel})
                  </span>
                </div>
              ) : (
                <div className="text-[#5A625E]">
                  {mode === 'plan' && activeFloor
                    ? `${activeFloor.label} · ${activeFloor.rooms.length} room${activeFloor.rooms.length === 1 ? '' : 's'} · Hover or click any room or Brahmasthan core`
                    : mode === 'grid_9'
                      ? '9-Zone Vastu Purusha Mandala · Oriented North-Up · Click any sector cell to inspect findings'
                      : `16-Zone MahaVastu Directional Compass · Rotated to True North (${northAngle}°)`}
                </div>
              )}

              {(selectedRoomId || selectedZone) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoomId(null);
                    setSelectedZone(null);
                  }}
                  className="text-[11px] font-medium text-[#A64E35] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Reset Selection
                </button>
              )}
            </div>

            {/* MODE 1: ARCHITECTURAL FLOOR PLAN HEATMAP */}
            {mode === 'plan' && activeFloor && planGeometry && (
              <div className="bg-white border border-[#DDD2C6] rounded-lg overflow-hidden">
                <svg
                  viewBox={`0 0 ${planGeometry.svgW} ${planGeometry.svgH}`}
                  className="w-full h-auto block select-none"
                  role="img"
                  aria-label={`Vastu Score Plan Heatmap for ${activeProject.name} ${activeFloor.label}`}
                >
                  <defs>
                    {/* Subtle architectural drafting grid */}
                    <pattern id="heatmap-draft-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#F1EFE9" strokeWidth="1" />
                    </pattern>
                    {/* Color-blind accessible diagonal hatch for Critical rooms */}
                    <pattern
                      id="heatmap-critical-hatch"
                      width="8"
                      height="8"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(180,35,24,0.22)" strokeWidth="2" />
                    </pattern>
                    <clipPath id="floor-footprint-clip">
                      <rect
                        x={planGeometry.offX}
                        y={planGeometry.offY}
                        width={planGeometry.drawW}
                        height={planGeometry.drawH}
                      />
                    </clipPath>
                  </defs>

                  <rect width={planGeometry.svgW} height={planGeometry.svgH} fill="#FCFBF8" />
                  <rect width={planGeometry.svgW} height={planGeometry.svgH} fill="url(#heatmap-draft-grid)" />

                  {/* Background 8-Sector Directional Thermal Wash clipped to Floor Footprint */}
                  <g clipPath="url(#floor-footprint-clip)">
                    {(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const).map((dir, i) => {
                      const zSummary = zoneSummaries.find((z) => z.zone === dir);
                      const score = zSummary?.score ?? activeAnalysis.directionScores[dir];
                      const band = getThermalBand(score);
                      const matches = matchesPriorityFilter(score, priorityFilter);
                      const cx = planGeometry.offX + planGeometry.drawW / 2;
                      const cy = planGeometry.offY + planGeometry.drawH / 2;
                      const maxR = Math.hypot(planGeometry.drawW, planGeometry.drawH);
                      const startDeg = northAngle + i * 45 - 22.5;
                      const endDeg = northAngle + i * 45 + 22.5;
                      const p1 = polarPoint(cx, cy, maxR, startDeg);
                      const p2 = polarPoint(cx, cy, maxR, endDeg);
                      const isSelZone = !selectedRoomId && resolvedSelectedZone?.zone === dir;

                      return (
                        <g key={dir}>
                          <path
                            d={`M ${cx} ${cy} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} Z`}
                            fill={band.swatchHex}
                            fillOpacity={matches ? (isSelZone ? 0.16 : 0.08) : 0.02}
                            stroke="#D8D4C9"
                            strokeWidth="0.75"
                            strokeDasharray="4 4"
                            className="cursor-pointer transition-opacity"
                            onClick={() => {
                              setSelectedRoomId(null);
                              setSelectedZone(dir);
                            }}
                          />
                        </g>
                      );
                    })}

                    {/* Optional Subtle CAD Underlay (Raster or Vector Primitives) */}
                    {showCadUnderlay && activeFloor.rasterPreviewDataUrl && (
                      <image
                        href={activeFloor.rasterPreviewDataUrl}
                        x={planGeometry.offX}
                        y={planGeometry.offY}
                        width={planGeometry.drawW}
                        height={planGeometry.drawH}
                        preserveAspectRatio="none"
                        opacity={0.18}
                        pointerEvents="none"
                      />
                    )}

                    {showCadUnderlay &&
                      activeFloor.cadVectorPrimitives &&
                      activeFloor.cadVectorPrimitives.length > 0 && (
                        <g opacity={0.22} pointerEvents="none">
                          {activeFloor.cadVectorPrimitives.slice(0, 1200).map((prim, idx) => {
                            if (prim.kind === 'line' && prim.pts && prim.pts.length >= 2) {
                              return (
                                <line
                                  key={idx}
                                  x1={planGeometry.tx(prim.pts[0].x)}
                                  y1={planGeometry.ty(prim.pts[0].y)}
                                  x2={planGeometry.tx(prim.pts[1].x)}
                                  y2={planGeometry.ty(prim.pts[1].y)}
                                  stroke="#3F4743"
                                  strokeWidth="0.7"
                                />
                              );
                            }
                            if (prim.kind === 'polyline' && prim.pts && prim.pts.length >= 2) {
                              const ptsAttr = prim.pts
                                .map((pt) => `${planGeometry.tx(pt.x).toFixed(1)},${planGeometry.ty(pt.y).toFixed(1)}`)
                                .join(' ');
                              return prim.closed ? (
                                <polygon
                                  key={idx}
                                  points={ptsAttr}
                                  fill="none"
                                  stroke="#3F4743"
                                  strokeWidth="0.7"
                                />
                              ) : (
                                <polyline
                                  key={idx}
                                  points={ptsAttr}
                                  fill="none"
                                  stroke="#3F4743"
                                  strokeWidth="0.7"
                                />
                              );
                            }
                            return null;
                          })}
                        </g>
                      )}
                  </g>

                  {/* Outer Building Footprint Frame */}
                  <rect
                    x={planGeometry.offX}
                    y={planGeometry.offY}
                    width={planGeometry.drawW}
                    height={planGeometry.drawH}
                    fill="none"
                    stroke="#231C18"
                    strokeWidth="1.5"
                    strokeDasharray="6 3"
                  />

                  {/* Color-Coded Room Thermal Polygons */}
                  {activeFloor.rooms.map((room: RoomEntity) => {
                    const analysis = roomAnalysisMap.get(room.id);
                    const score = analysis?.score ?? 75;
                    const band = getThermalBand(score);
                    const matches = matchesPriorityFilter(score, priorityFilter);
                    const isSelected = selectedRoomId === room.id;
                    const isZoneHighlighted =
                      !selectedRoomId &&
                      resolvedSelectedZone &&
                      analysis?.direction8 === resolvedSelectedZone.zone;

                    const rx = planGeometry.tx(room.x);
                    const ry = planGeometry.ty(room.y);
                    const rw = Math.max(8, room.width * planGeometry.scale);
                    const rh = Math.max(8, room.height * planGeometry.scale);
                    const showCompact = rw < 72 || rh < 44;

                    return (
                      <g
                        key={room.id}
                        className="cursor-pointer transition-opacity"
                        opacity={matches ? 1 : 0.22}
                        onClick={() => {
                          setSelectedRoomId(room.id);
                          if (analysis) setSelectedZone(analysis.direction8);
                        }}
                        onMouseEnter={() =>
                          setHoveredTarget({
                            title: room.name,
                            subtitle: analysis
                              ? `${analysis.direction16} (${analysis.element}) · ${analysis.areaSqFt} sq ft`
                              : `${room.width}×${room.height} ft`,
                            score,
                            band,
                          })
                        }
                        onMouseLeave={() => setHoveredTarget(null)}
                      >
                        <rect
                          x={rx}
                          y={ry}
                          width={rw}
                          height={rh}
                          rx={2}
                          fill={isSelected ? band.fillHover : band.fill}
                          stroke={isSelected || isZoneHighlighted ? '#231C18' : band.stroke}
                          strokeWidth={isSelected ? 2.5 : isZoneHighlighted ? 1.8 : 1.25}
                        />
                        {band.key === 'critical' && (
                          <rect
                            x={rx}
                            y={ry}
                            width={rw}
                            height={rh}
                            rx={2}
                            fill="url(#heatmap-critical-hatch)"
                            pointerEvents="none"
                          />
                        )}
                        {/* Room Name + Score Label */}
                        {rw >= 34 && rh >= 24 && (
                          <g pointerEvents="none">
                            <text
                              x={rx + rw / 2}
                              y={ry + rh / 2 - (showCompact ? 2 : 7)}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#231C18"
                              fontSize={showCompact ? 9 : 11}
                              fontWeight={600}
                              fontFamily="var(--font-sans, sans-serif)"
                            >
                              {room.name.length > (showCompact ? 10 : 18)
                                ? `${room.name.slice(0, showCompact ? 9 : 17)}…`
                                : room.name}
                            </text>
                            <text
                              x={rx + rw / 2}
                              y={ry + rh / 2 + (showCompact ? 9 : 9)}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill={band.textHex}
                              fontSize={showCompact ? 9 : 10.5}
                              fontWeight={700}
                              fontFamily="var(--font-mono, monospace)"
                            >
                              {score} · {showCompact ? analysis?.direction8 ?? '' : band.shortLabel}
                            </text>
                            {!showCompact && analysis && rh >= 62 && (
                              <text
                                x={rx + rw / 2}
                                y={ry + rh / 2 + 22}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                fill="#4F5854"
                                fontSize={9}
                                fontFamily="var(--font-mono, monospace)"
                              >
                                {analysis.direction16}
                                {analysis.concerns.length > 0
                                  ? ` · ${analysis.concerns.length} issue${analysis.concerns.length === 1 ? '' : 's'}`
                                  : ''}
                              </text>
                            )}
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Brahmasthan Core Overlay */}
                  {(() => {
                    const bx = planGeometry.tx(planGeometry.brahmasthan.minX);
                    const by = planGeometry.ty(planGeometry.brahmasthan.minY);
                    const bw = planGeometry.brahmasthan.width * planGeometry.scale;
                    const bh = planGeometry.brahmasthan.height * planGeometry.scale;
                    const centerSummary = zoneSummaries.find((z) => z.zone === 'CENTER');
                    const centerScore = centerSummary?.score ?? activeAnalysis.brahmasthanStatus.clearPercentage;
                    const cBand = getThermalBand(centerScore);
                    const isCenterSelected = !selectedRoomId && resolvedSelectedZone?.zone === 'CENTER';

                    return (
                      <g
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedRoomId(null);
                          setSelectedZone('CENTER');
                        }}
                        onMouseEnter={() =>
                          setHoveredTarget({
                            title: 'Brahmasthan Core',
                            subtitle: `${activeAnalysis.brahmasthanStatus.clearPercentage}% clear · ${activeAnalysis.brahmasthanStatus.status}`,
                            score: centerScore,
                            band: cBand,
                          })
                        }
                        onMouseLeave={() => setHoveredTarget(null)}
                      >
                        <rect
                          x={bx}
                          y={by}
                          width={bw}
                          height={bh}
                          fill={cBand.swatchHex}
                          fillOpacity={isCenterSelected ? 0.16 : 0.06}
                          stroke={cBand.stroke}
                          strokeWidth={isCenterSelected ? 2.2 : 1.5}
                          strokeDasharray="5 3"
                        />
                        <text
                          x={bx + bw / 2}
                          y={by + 12}
                          textAnchor="middle"
                          fill={cBand.textHex}
                          fontSize="9"
                          fontWeight={700}
                          fontFamily="var(--font-mono, monospace)"
                        >
                          BRAHMASTHAN {activeAnalysis.brahmasthanStatus.clearPercentage}%
                        </text>
                      </g>
                    );
                  })()}

                  {/* Perimeter True-North Compass Direction Labels */}
                  {(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const).map((dir, i) => {
                    const deg = northAngle + i * 45;
                    const cx = planGeometry.offX + planGeometry.drawW / 2;
                    const cy = planGeometry.offY + planGeometry.drawH / 2;
                    const rad = ((deg - 90) * Math.PI) / 180;
                    const dx = Math.cos(rad);
                    const dy = Math.sin(rad);
                    const halfW = planGeometry.drawW / 2 + 26;
                    const halfH = planGeometry.drawH / 2 + 22;
                    const tX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
                    const tY = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
                    const dist = Math.min(tX, tY);
                    const lx = cx + dx * dist;
                    const ly = cy + dy * dist;
                    const zSum = zoneSummaries.find((z) => z.zone === dir);
                    const zBand = zSum?.band ?? THERMAL_BANDS.optimal;

                    return (
                      <g
                        key={dir}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedRoomId(null);
                          setSelectedZone(dir);
                        }}
                      >
                        <text
                          x={lx}
                          y={ly}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={dir === 'N' ? '#B42318' : zBand.textHex}
                          fontSize={dir === 'N' ? 11.5 : 10}
                          fontWeight={700}
                          fontFamily="var(--font-mono, monospace)"
                        >
                          {dir === 'N' ? `▲ N (${zSum?.score ?? ''})` : `${dir} ${zSum?.score ?? ''}`}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {/* MODE 2: 9-ZONE VASTU PURUSHA MANDALA MATRIX */}
            {mode === 'grid_9' && (
              <div className="grid grid-cols-3 gap-2.5">
                {zoneSummaries.map((z) => {
                  const matches = matchesPriorityFilter(z.score, priorityFilter);
                  const isSelected = !selectedRoomId && resolvedSelectedZone?.zone === z.zone;
                  return (
                    <button
                      key={z.zone}
                      type="button"
                      onClick={() => {
                        setSelectedRoomId(null);
                        setSelectedZone(z.zone);
                      }}
                      onMouseEnter={() =>
                        setHoveredTarget({
                          title: `${z.zone} · ${z.meta.name}`,
                          subtitle: `${z.meta.element} · ${z.rooms.length} room${z.rooms.length === 1 ? '' : 's'}`,
                          score: z.score,
                          band: z.band,
                        })
                      }
                      onMouseLeave={() => setHoveredTarget(null)}
                      style={{
                        backgroundColor: z.band.surfaceBg,
                        borderColor: isSelected ? '#231C18' : z.band.surfaceBorder,
                      }}
                      className={`text-left rounded-lg border p-3.5 transition-all cursor-pointer flex flex-col justify-between min-h-[126px] ${
                        isSelected ? 'ring-1 ring-[#231C18]' : 'hover:border-[#231C18]'
                      } ${matches ? 'opacity-100' : 'opacity-25'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono text-xs font-semibold text-[#231C18]">
                            {z.zone === 'CENTER' ? 'CENTER' : z.zone}
                          </div>
                          <div className="text-[11px] text-[#5A625E] leading-tight mt-0.5">
                            {z.meta.name} · {z.meta.element}
                          </div>
                        </div>
                        <div className="text-right">
                          <div
                            className="font-mono text-lg font-semibold tabular-nums leading-none"
                            style={{ color: z.band.textHex }}
                          >
                            {z.score}
                          </div>
                          <div
                            className="text-[10px] font-medium mt-1"
                            style={{ color: z.band.textHex }}
                          >
                            {z.band.shortLabel}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-2 border-t border-black/8 space-y-1">
                        <div className="text-[11px] text-[#3F4743] truncate">
                          {z.rooms.length > 0
                            ? z.rooms.map((r) => r.roomName).join(', ')
                            : z.zone === 'CENTER'
                              ? `${activeAnalysis.brahmasthanStatus.clearPercentage}% open core`
                              : 'No room centroid mapped'}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#5A625E]">
                          {z.concerns.length > 0
                            ? `${z.concerns.length} issue${z.concerns.length === 1 ? '' : 's'}${
                                z.criticalCount > 0 ? ` · ${z.criticalCount} critical` : ''
                              }`
                            : 'No open defects'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* MODE 3: 16-ZONE RADIAL MAHAVASTU MANDALA */}
            {mode === 'mandala_16' && (
              <div className="bg-white border border-[#DDD2C6] rounded-lg p-3 flex items-center justify-center">
                <svg
                  viewBox="0 0 460 440"
                  className="w-full max-w-[460px] h-auto block select-none"
                  role="img"
                  aria-label="16-Zone Vastu Score Radial Mandala Heatmap"
                >
                  <defs>
                    <pattern
                      id="mandala-critical-hatch"
                      width="7"
                      height="7"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <line x1="0" y1="0" x2="0" y2="7" stroke="rgba(180,35,24,0.24)" strokeWidth="1.8" />
                    </pattern>
                  </defs>
                  {sector16Summaries.map((sec) => {
                    const startDeg = northAngle + sec.centerDeg - 11.25;
                    const endDeg = northAngle + sec.centerDeg + 11.25;
                    const midDeg = northAngle + sec.centerDeg;
                    const path = describeAnnularSector(230, 220, 62, 178, startDeg, endDeg);
                    const labelPos = polarPoint(230, 220, 146, midDeg);
                    const scorePos = polarPoint(230, 220, 112, midDeg);
                    const matches = matchesPriorityFilter(sec.score, priorityFilter);
                    const isZoneSelected =
                      !selectedRoomId && resolvedSelectedZone?.zone === sec.parent8;

                    return (
                      <g
                        key={sec.code}
                        className="cursor-pointer transition-opacity"
                        opacity={matches ? 1 : 0.22}
                        onClick={() => {
                          setSelectedRoomId(null);
                          setSelectedZone(sec.parent8);
                        }}
                        onMouseEnter={() =>
                          setHoveredTarget({
                            title: `${sec.code} · ${sec.name}`,
                            subtitle: `${sec.element} · ${sec.dikpala}`,
                            score: sec.score,
                            band: sec.band,
                          })
                        }
                        onMouseLeave={() => setHoveredTarget(null)}
                      >
                        <path
                          d={path}
                          fill={isZoneSelected ? sec.band.fillHover : sec.band.fill}
                          stroke={isZoneSelected ? '#231C18' : sec.band.stroke}
                          strokeWidth={isZoneSelected ? 1.8 : 1}
                        />
                        {sec.band.key === 'critical' && (
                          <path d={path} fill="url(#mandala-critical-hatch)" pointerEvents="none" />
                        )}
                        <text
                          x={labelPos.x}
                          y={labelPos.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="#231C18"
                          fontSize="9.5"
                          fontWeight={700}
                          fontFamily="var(--font-mono, monospace)"
                          pointerEvents="none"
                        >
                          {sec.code}
                        </text>
                        <text
                          x={scorePos.x}
                          y={scorePos.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={sec.band.textHex}
                          fontSize="9"
                          fontWeight={600}
                          fontFamily="var(--font-mono, monospace)"
                          pointerEvents="none"
                        >
                          {sec.score}
                        </text>
                      </g>
                    );
                  })}

                  {/* Outer True North Pointer */}
                  {(() => {
                    const tip = polarPoint(230, 220, 202, northAngle);
                    const baseL = polarPoint(230, 220, 186, northAngle - 3.5);
                    const baseR = polarPoint(230, 220, 186, northAngle + 3.5);
                    const txt = polarPoint(230, 220, 211, northAngle);
                    return (
                      <g pointerEvents="none">
                        <polygon
                          points={`${tip.x},${tip.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`}
                          fill="#B42318"
                        />
                        <text
                          x={txt.x}
                          y={txt.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="#B42318"
                          fontSize="10"
                          fontWeight={700}
                          fontFamily="var(--font-mono, monospace)"
                        >
                          N {northAngle}°
                        </text>
                      </g>
                    );
                  })()}

                  {/* Center Brahmasthan Hub */}
                  {(() => {
                    const centerSummary = zoneSummaries.find((z) => z.zone === 'CENTER');
                    const score = centerSummary?.score ?? activeAnalysis.brahmasthanStatus.clearPercentage;
                    const band = getThermalBand(score);
                    const isCenterSelected = !selectedRoomId && resolvedSelectedZone?.zone === 'CENTER';
                    return (
                      <g
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedRoomId(null);
                          setSelectedZone('CENTER');
                        }}
                        onMouseEnter={() =>
                          setHoveredTarget({
                            title: 'Brahmasthan Core',
                            subtitle: `${activeAnalysis.brahmasthanStatus.clearPercentage}% clear · Space element`,
                            score,
                            band,
                          })
                        }
                        onMouseLeave={() => setHoveredTarget(null)}
                      >
                        <circle
                          cx={230}
                          cy={220}
                          r={60}
                          fill={band.surfaceBg}
                          stroke={isCenterSelected ? '#231C18' : band.stroke}
                          strokeWidth={isCenterSelected ? 2.2 : 1.5}
                        />
                        <text
                          x={230}
                          y={207}
                          textAnchor="middle"
                          fill="#5A625E"
                          fontSize="8.5"
                          fontWeight={600}
                          fontFamily="var(--font-mono, monospace)"
                        >
                          BRAHMASTHAN
                        </text>
                        <text
                          x={230}
                          y={224}
                          textAnchor="middle"
                          fill={band.textHex}
                          fontSize="16"
                          fontWeight={700}
                          fontFamily="var(--font-mono, monospace)"
                        >
                          {score}/100
                        </text>
                        <text
                          x={230}
                          y={240}
                          textAnchor="middle"
                          fill={band.textHex}
                          fontSize="9"
                          fontWeight={600}
                        >
                          {band.shortLabel}
                        </text>
                      </g>
                    );
                  })()}
                </svg>
              </div>
            )}

            {/* Thermal Legend Bar (Explicit Text + Numeric Ranges, No Pills) */}
            <div className="mt-3.5 pt-3 border-t border-[#E6E2D8] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#5A625E]">
              <div className="flex flex-wrap items-center gap-4">
                {(
                  [
                    [THERMAL_BANDS.critical, 'Critical 0–54'],
                    [THERMAL_BANDS.moderate, 'Moderate 55–69'],
                    [THERMAL_BANDS.minor, 'Minor 70–84'],
                    [THERMAL_BANDS.optimal, 'Optimal 85–100'],
                  ] as const
                ).map(([band, rangeText]) => (
                  <span key={band.key} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <span
                      className="w-3 h-3 rounded-xs border shrink-0"
                      style={{
                        backgroundColor: band.fillHover,
                        borderColor: band.stroke,
                      }}
                      aria-hidden="true"
                    />
                    <span className="text-[#231C18] font-sans font-medium">{rangeText}</span>
                  </span>
                ))}
              </div>
              <span className="font-mono tabular-nums text-[#7A827E]">
                Hatched zones mark critical structural/directional conflicts
              </span>
            </div>
          </div>
        </div>

        {/* Right 5-Column Inspector: Focused Zone / Room Diagnostics + Ranked Triage Queue */}
        <div className="xl:col-span-5 space-y-5">
          {/* Active Selection Diagnostic Panel */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-4">
            {resolvedSelectedRoom ? (
              <>
                {(() => {
                  const r = resolvedSelectedRoom;
                  const rBand = getThermalBand(r.score);
                  return (
                    <>
                      <div className="flex items-start justify-between gap-3 border-b border-[#EAE0D5] pb-3.5">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-[#5A625E]">
                            Selected Room · {r.floorLabel} · {r.direction16} ({r.azimuthDeg}°)
                          </div>
                          <h3 className="font-display text-base font-semibold text-[#231C18] mt-0.5 truncate">
                            {r.roomName}
                          </h3>
                          <div className="text-xs text-[#5A625E] mt-0.5">
                            Element: {r.element} · Area: <span className="font-mono tabular-nums">{r.areaSqFt} sq ft</span> · Ideal: {r.idealZones.join(' / ')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className="font-mono text-2xl font-semibold tabular-nums leading-none"
                            style={{ color: rBand.textHex }}
                          >
                            {r.score}
                            <span className="text-xs text-[#7A827E] font-normal">/100</span>
                          </div>
                          <div
                            className="text-xs font-medium mt-1"
                            style={{ color: rBand.textHex }}
                          >
                            {rBand.label}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2.5 text-xs text-[#3F4743]">
                        <div>
                          <span className="font-semibold text-[#231C18]">Orientation &amp; Furniture: </span>
                          {r.orientationAnalysis}
                        </div>
                        <div>
                          <span className="font-semibold text-[#231C18]">Recommended Action: </span>
                          {r.recommendedArrangement}
                        </div>
                        {r.brahmasthanOverlapPct > 0 && (
                          <div className="text-[#991B1B]">
                            <span className="font-semibold">Brahmasthan Overlap: </span>
                            <span className="font-mono tabular-nums">{r.brahmasthanOverlapPct}%</span> — {r.brahmasthanRelationship}
                          </div>
                        )}
                      </div>

                      {/* Room-Specific Open Findings */}
                      <div className="space-y-2 pt-2 border-t border-[#EAE0D5]">
                        <div className="text-xs font-semibold text-[#231C18]">
                          Active Findings in {r.roomName} ({r.concerns.length})
                        </div>
                        {r.concerns.length === 0 ? (
                          <p className="text-xs text-[#9E533B]">
                            No directional or placement violations flagged in this room.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {r.concerns.slice(0, 3).map((c) => {
                              const bestOpt = c.options.find((o) => o.isRecommended) ?? c.options[0];
                              return (
                                <div
                                  key={c.id}
                                  className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-[#231C18] truncate">
                                      {c.title}
                                    </span>
                                    <span
                                      className={`font-mono text-[11px] font-semibold uppercase shrink-0 ${
                                        c.severity === 'critical'
                                          ? 'text-[#B42318]'
                                          : c.severity === 'moderate'
                                            ? 'text-[#C26D1F]'
                                            : 'text-[#7A602D]'
                                      }`}
                                    >
                                      {c.severity}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#5A625E] leading-snug">
                                    {bestOpt.title} · <span className="font-mono tabular-nums text-[#A64E35]">+{bestOpt.expectedScoreGain} pts</span> ({bestOpt.costCategory} cost)
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}
              </>
            ) : resolvedSelectedZone ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-[#EAE0D5] pb-3.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[#5A625E]">
                      Selected Spatial Sector · {resolvedSelectedZone.meta.sanskrit}
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#231C18] mt-0.5">
                      {resolvedSelectedZone.zone === 'CENTER'
                        ? 'Brahmasthan (Center)'
                        : `${resolvedSelectedZone.zone} · ${resolvedSelectedZone.meta.name}`}
                    </h3>
                    <div className="text-xs text-[#5A625E] mt-0.5">
                      Element: {resolvedSelectedZone.meta.element} ·{' '}
                      {resolvedSelectedZone.rooms.length} mapped room
                      {resolvedSelectedZone.rooms.length === 1 ? '' : 's'} ·{' '}
                      {resolvedSelectedZone.concerns.length} finding
                      {resolvedSelectedZone.concerns.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className="font-mono text-2xl font-semibold tabular-nums leading-none"
                      style={{ color: resolvedSelectedZone.band.textHex }}
                    >
                      {resolvedSelectedZone.score}
                      <span className="text-xs text-[#7A827E] font-normal">/100</span>
                    </div>
                    <div
                      className="text-xs font-medium mt-1"
                      style={{ color: resolvedSelectedZone.band.textHex }}
                    >
                      {resolvedSelectedZone.band.label}
                    </div>
                  </div>
                </div>

                {/* Rooms Located in This Sector */}
                {resolvedSelectedZone.rooms.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#231C18]">
                      Rooms in {resolvedSelectedZone.zone}
                    </div>
                    <div className="divide-y divide-[#EAE0D5] border border-[#DDD2C6] rounded-lg overflow-hidden">
                      {resolvedSelectedZone.rooms.map((rm) => {
                        const rmBand = getThermalBand(rm.score);
                        return (
                          <button
                            key={rm.roomId}
                            type="button"
                            onClick={() => setSelectedRoomId(rm.roomId)}
                            className="w-full px-3 py-2 bg-[#F7F2EC] hover:bg-[#F3F6F4] flex items-center justify-between gap-2 text-xs text-left transition-colors cursor-pointer"
                          >
                            <span className="font-medium text-[#231C18] truncate">
                              {rm.roomName}{' '}
                              <span className="text-[#5A625E] font-normal">
                                · Ideal {rm.idealZones.slice(0, 2).join('/')}
                              </span>
                            </span>
                            <span
                              className="font-mono font-semibold tabular-nums shrink-0"
                              style={{ color: rmBand.textHex }}
                            >
                              {rm.score}/100
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Priority Findings for This Sector */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#231C18]">
                    Priority Vastu Findings ({resolvedSelectedZone.concerns.length})
                  </div>
                  {resolvedSelectedZone.concerns.length === 0 ? (
                    <p className="text-xs text-[#9E533B]">
                      {resolvedSelectedZone.zone === 'CENTER'
                        ? activeAnalysis.brahmasthanStatus.summary
                        : `No critical or moderate defects recorded in the ${resolvedSelectedZone.meta.name} sector.`}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {resolvedSelectedZone.concerns.slice(0, 3).map((c) => {
                        const bestOpt = c.options.find((o) => o.isRecommended) ?? c.options[0];
                        return (
                          <div
                            key={c.id}
                            className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#231C18] truncate">
                                {c.title}
                              </span>
                              <span
                                className={`font-mono text-[11px] font-semibold uppercase shrink-0 ${
                                  c.severity === 'critical'
                                    ? 'text-[#B42318]'
                                    : c.severity === 'moderate'
                                      ? 'text-[#C26D1F]'
                                      : 'text-[#7A602D]'
                                }`}
                              >
                                {c.severity}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5A625E] leading-snug">
                              {bestOpt.title} · <span className="font-mono tabular-nums text-[#A64E35]">+{bestOpt.expectedScoreGain} pts</span> ({bestOpt.costCategory} cost)
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : null}

            {/* Direct Remediation Actions */}
            <div className="pt-3 border-t border-[#EAE0D5] flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('remedy_centre')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5" />
                Open Remedy Centre
              </button>
              <button
                type="button"
                onClick={() => onNavigate('furniture_planner')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Armchair className="w-3.5 h-3.5 text-[#9E533B]" />
                Furniture Planner
              </button>
              <button
                type="button"
                onClick={() => void onAutoOptimize()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Auto-Optimize
              </button>
            </div>
          </div>

          {/* Ranked Spatial Priority Triage Table */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EAE0D5] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Zone Priority Queue
                </h3>
                <p className="text-[11px] text-[#5A625E]">
                  Ordered from lowest alignment to highest for rapid triage
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('drawing_studio')}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A64E35] hover:underline cursor-pointer whitespace-nowrap"
              >
                Drawing Studio
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="divide-y divide-[#EAE0D5] max-h-[300px] overflow-y-auto">
              {priorityRankedZones.map((z) => {
                const isSelected = !selectedRoomId && resolvedSelectedZone?.zone === z.zone;
                return (
                  <button
                    key={z.zone}
                    type="button"
                    onClick={() => {
                      setSelectedRoomId(null);
                      setSelectedZone(z.zone);
                    }}
                    className={`w-full px-5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F3F6F4]' : 'hover:bg-[#F7F2EC]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: z.band.swatchHex }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#231C18] truncate">
                          <span className="font-mono font-semibold">{z.zone}</span> · {z.meta.name}
                        </div>
                        <div className="text-[11px] text-[#5A625E] truncate">
                          {z.meta.element} · {z.rooms.length} room{z.rooms.length === 1 ? '' : 's'} ·{' '}
                          {z.concerns.length > 0
                            ? `${z.concerns.length} finding${z.concerns.length === 1 ? '' : 's'}`
                            : 'Aligned'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className="font-mono text-xs font-semibold tabular-nums"
                        style={{ color: z.band.textHex }}
                      >
                        {z.score}/100
                      </div>
                      <div
                        className="text-[10px] font-medium"
                        style={{ color: z.band.textHex }}
                      >
                        {z.band.shortLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
