import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Compass,
  DoorOpen,
  Sparkles,
} from 'lucide-react';
import { ENTRANCE_32_PADAS } from '../data/vastuKnowledge';
import { runCompleteVastuAnalysis } from '../engine/vastuAnalysisEngine';
import {
  Direction16,
  ProjectAnalysisReport,
  VastuProject,
} from '../types/vastu';

type PadaEntry = (typeof ENTRANCE_32_PADAS)[number];
type PadaRating = PadaEntry['rating'];
type CardinalSide = PadaEntry['side'];

interface EntrancePadaAnalyzerProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
}

const RATING_STYLE: Record<
  PadaRating,
  {
    fill: string;
    activeFill: string;
    stroke: string;
    text: string;
    label: string;
    badgeBg: string;
  }
> = {
  auspicious: {
    fill: '#E7F3EC',
    activeFill: '#A64E35',
    stroke: '#9E533B',
    text: '#8B3E28',
    label: 'Auspicious',
    badgeBg: 'bg-[#E7F3EC] text-[#8B3E28] border-[#B7DBC5]',
  },
  neutral: {
    fill: '#F7F1E2',
    activeFill: '#8A6B2F',
    stroke: '#9E533B',
    text: '#6E531F',
    label: 'Neutral',
    badgeBg: 'bg-[#F7F1E2] text-[#6E531F] border-[#DFCFA7]',
  },
  caution: {
    fill: '#FDF0E3',
    activeFill: '#B35D15',
    stroke: '#C26D1F',
    text: '#8A4710',
    label: 'Caution',
    badgeBg: 'bg-[#FDF0E3] text-[#8A4710] border-[#EBC6A1]',
  },
  avoid: {
    fill: '#FCEBE9',
    activeFill: '#9F1F15',
    stroke: '#B42318',
    text: '#8E1B12',
    label: 'Avoid',
    badgeBg: 'bg-[#FCEBE9] text-[#8E1B12] border-[#EABAB5]',
  },
};

const SIDE_LABELS: Record<CardinalSide, string> = {
  N: 'North Face',
  E: 'East Face',
  S: 'South Face',
  W: 'West Face',
};

const BEST_PADA_BY_SIDE: Record<CardinalSide, string> = {
  N: 'N4',
  E: 'E3',
  S: 'S4',
  W: 'W4',
};

interface PadaRectGeom {
  pada: PadaEntry;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export const EntrancePadaAnalyzer: React.FC<EntrancePadaAnalyzerProps> = ({
  project,
  analysis,
  onUpdateProject,
}) => {
  const activePada = useMemo(
    () =>
      ENTRANCE_32_PADAS.find((p) =>
        project.siteData.mainGatePada.startsWith(p.code)
      ) || ENTRANCE_32_PADAS[3], // fallback N4 - Bhallata
    [project.siteData.mainGatePada]
  );

  const [selectedCode, setSelectedCode] = useState<string>(activePada.code);
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [sideFilter, setSideFilter] = useState<'ALL' | CardinalSide>('ALL');
  const [applyingCode, setApplyingCode] = useState<string | null>(null);
  const [liveAutoApply, setLiveAutoApply] = useState<boolean>(true);
  const [appliedFeedback, setAppliedFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCode(activePada.code);
    setHoveredCode(null);
    setAppliedFeedback(null);
  }, [project.id, activePada.code]);

  const activeRoadSides = useMemo<CardinalSide[]>(() => {
    const raw = project.siteData.roadSides || [];
    const sides = new Set<CardinalSide>();
    raw.forEach((r) => {
      const u = String(r).toUpperCase();
      if (u.includes('N')) sides.add('N');
      if (u.includes('E')) sides.add('E');
      if (u.includes('S')) sides.add('S');
      if (u.includes('W')) sides.add('W');
    });
    return sides.size > 0 ? Array.from(sides) : ['E'];
  }, [project.siteData.roadSides]);

  const inspectedCode = hoveredCode || selectedCode;
  const inspectedPada = useMemo(
    () =>
      ENTRANCE_32_PADAS.find((p) => p.code === inspectedCode) || activePada,
    [inspectedCode, activePada]
  );

  // Deterministic live simulation for the inspected Pada
  const simulated = useMemo(() => {
    const targetValue = `${inspectedPada.code} - ${inspectedPada.name}`;
    if (project.siteData.mainGatePada === targetValue) {
      return {
        siteScore: analysis.categoryScores.site,
        overallScore: analysis.overallScore,
        siteDelta: 0,
        overallDelta: 0,
        gateConcern: analysis.concerns.find(
          (c) => c.scope === 'site' && c.title.toLowerCase().includes('gate')
        ),
      };
    }

    const simProject: VastuProject = {
      ...project,
      siteData: {
        ...project.siteData,
        mainGatePada: targetValue,
        mainGateDirection: inspectedPada.side as Direction16,
      },
    };
    const simReport = runCompleteVastuAnalysis(simProject);
    return {
      siteScore: simReport.categoryScores.site,
      overallScore: simReport.overallScore,
      siteDelta: simReport.categoryScores.site - analysis.categoryScores.site,
      overallDelta: simReport.overallScore - analysis.overallScore,
      gateConcern: simReport.concerns.find(
        (c) => c.scope === 'site' && c.title.toLowerCase().includes('gate')
      ),
    };
  }, [inspectedPada, project, analysis]);

  // SVG Layout geometry (540 x 540 coordinate canvas)
  // Outer ring: 32 Padas arranged clockwise around the 336x336 inner architectural envelope
  // Top (N1->N8 left-to-right), Right (E1->E8 top-to-bottom), Bottom (S1->S8 right-to-left), Left (W1->W8 bottom-to-top)
  const SVG_SIZE = 540;
  const RING_OUTER = 56;
  const RING_THICK = 46;
  const INNER_START = RING_OUTER + RING_THICK; // 102
  const INNER_SIZE = SVG_SIZE - INNER_START * 2; // 336
  const SEG_LEN = INNER_SIZE / 8; // 42

  const padaRects: PadaRectGeom[] = useMemo(() => {
    const north = ENTRANCE_32_PADAS.filter((p) => p.side === 'N');
    const east = ENTRANCE_32_PADAS.filter((p) => p.side === 'E');
    const south = ENTRANCE_32_PADAS.filter((p) => p.side === 'S');
    const west = ENTRANCE_32_PADAS.filter((p) => p.side === 'W');

    const rects: PadaRectGeom[] = [];

    // North: N1..N8 left -> right along top
    north.forEach((pada, idx) => {
      const x = INNER_START + idx * SEG_LEN;
      const y = RING_OUTER;
      rects.push({
        pada,
        x,
        y,
        w: SEG_LEN,
        h: RING_THICK,
        cx: x + SEG_LEN / 2,
        cy: y + RING_THICK / 2,
      });
    });

    // East: E1..E8 top -> bottom along right
    east.forEach((pada, idx) => {
      const x = INNER_START + INNER_SIZE;
      const y = INNER_START + idx * SEG_LEN;
      rects.push({
        pada,
        x,
        y,
        w: RING_THICK,
        h: SEG_LEN,
        cx: x + RING_THICK / 2,
        cy: y + SEG_LEN / 2,
      });
    });

    // South: S1..S8 right -> left along bottom (S1 at SE corner, S8 at SW corner)
    south.forEach((pada, idx) => {
      const x = INNER_START + (7 - idx) * SEG_LEN;
      const y = INNER_START + INNER_SIZE;
      rects.push({
        pada,
        x,
        y,
        w: SEG_LEN,
        h: RING_THICK,
        cx: x + SEG_LEN / 2,
        cy: y + RING_THICK / 2,
      });
    });

    // West: W1..W8 bottom -> top along left (W1 at SW corner, W8 at NW corner)
    west.forEach((pada, idx) => {
      const x = RING_OUTER;
      const y = INNER_START + (7 - idx) * SEG_LEN;
      rects.push({
        pada,
        x,
        y,
        w: RING_THICK,
        h: SEG_LEN,
        cx: x + RING_THICK / 2,
        cy: y + SEG_LEN / 2,
      });
    });

    return rects;
  }, [INNER_SIZE, INNER_START, RING_OUTER, RING_THICK, SEG_LEN]);

  // Ground floor footprint scaled into inner architectural box
  const groundFloor = project.floors[0];
  const floorFootprint = useMemo(() => {
    if (!groundFloor || !groundFloor.rooms.length) return null;
    const pad = 18;
    const avail = INNER_SIZE - pad * 2;
    const fw = Math.max(10, groundFloor.widthFt || 40);
    const fh = Math.max(10, groundFloor.heightFt || 40);
    const scale = Math.min(avail / fw, avail / fh);
    const drawW = fw * scale;
    const drawH = fh * scale;
    const offsetX = INNER_START + (INNER_SIZE - drawW) / 2;
    const offsetY = INNER_START + (INNER_SIZE - drawH) / 2;

    return {
      offsetX,
      offsetY,
      drawW,
      drawH,
      rooms: groundFloor.rooms.map((r) => ({
        id: r.id,
        name: r.name,
        x: offsetX + r.x * scale,
        y: offsetY + r.y * scale,
        w: Math.max(8, r.width * scale),
        h: Math.max(8, r.height * scale),
      })),
    };
  }, [groundFloor, INNER_SIZE, INNER_START]);

  const handleApplyPada = async (pada: PadaEntry) => {
    setApplyingCode(pada.code);
    try {
      await onUpdateProject({
        siteData: {
          ...project.siteData,
          mainGatePada: `${pada.code} - ${pada.name}`,
          mainGateDirection: pada.side as Direction16,
        },
      });
      setSelectedCode(pada.code);
      setAppliedFeedback(`Live synced ${pada.code} (${pada.name}) to 2D plan & 3D gate.`);
    } finally {
      setApplyingCode(null);
    }
  };

  const handleSelectPada = (pada: PadaEntry) => {
    setSelectedCode(pada.code);
    if (liveAutoApply && pada.code !== activePada.code) {
      void handleApplyPada(pada);
    }
  };

  const handlePickBestOnSide = async (side: CardinalSide) => {
    const bestCode = BEST_PADA_BY_SIDE[side];
    const best = ENTRANCE_32_PADAS.find((p) => p.code === bestCode);
    if (!best) return;
    setSelectedCode(best.code);
    await handleApplyPada(best);
  };

  const ratingCounts = useMemo(() => {
    return {
      auspicious: ENTRANCE_32_PADAS.filter((p) => p.rating === 'auspicious').length,
      neutral: ENTRANCE_32_PADAS.filter((p) => p.rating === 'neutral').length,
      caution: ENTRANCE_32_PADAS.filter((p) => p.rating === 'caution').length,
      avoid: ENTRANCE_32_PADAS.filter((p) => p.rating === 'avoid').length,
    };
  }, []);

  const isInspectedActive = inspectedPada.code === activePada.code;
  const inspectedStyle = RATING_STYLE[inspectedPada.rating];

  return (
    <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#9E533B]">
            Classical Vastu Purusha Mandala · 32 Perimeter Devata Padas
          </div>
          <h2 className="font-display text-base font-semibold text-[#231C18]">
            Interactive 32-Pada Main Entrance Analyzer
          </h2>
          <p className="text-xs text-[#5A625E] max-w-2xl">
            Click any of the 32 perimeter entrance thresholds around your ground-floor footprint to inspect classical Devata guidance. With Live Auto-Apply active, clicking any segment updates 2D &amp; 3D immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLiveAutoApply((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              liveAutoApply
                ? 'bg-[#A64E35] text-[#F7F2EC] border-[#A64E35]'
                : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${liveAutoApply ? 'bg-[#DF8565]' : 'bg-[#9CA3AF]'}`} />
            {liveAutoApply ? 'Live Auto-Apply: ON' : 'Preview Only'}
          </button>

          <button
            type="button"
            disabled={applyingCode !== null}
            onClick={() => void handlePickBestOnSide(activeRoadSides[0])}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Best on {activeRoadSides[0]} Road ({BEST_PADA_BY_SIDE[activeRoadSides[0]]})
          </button>

          <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-lg border border-[#DDD2C6]">
            {(['ALL', 'N', 'E', 'S', 'W'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setSideFilter(side)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  sideFilter === side
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E] hover:text-[#231C18]'
                }`}
              >
                {side === 'ALL' ? 'All 32' : side}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive 32-Pada Perimeter Blueprint SVG */}
        <div className="xl:col-span-7 space-y-3">
          <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-3 sm:p-4 flex flex-col items-center">
            <svg
              viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
              className="w-full max-w-[490px] h-auto select-none"
              role="img"
              aria-label="Interactive 32-Pada Vastu main entrance perimeter blueprint"
            >
              {/* Subtle outer coordinate hairline */}
              <rect
                x={RING_OUTER - 12}
                y={RING_OUTER - 12}
                width={SVG_SIZE - (RING_OUTER - 12) * 2}
                height={SVG_SIZE - (RING_OUTER - 12) * 2}
                fill="none"
                stroke="#DDD2C6"
                strokeWidth="1"
                strokeDasharray="3 3"
              />

              {/* Cardinal & Intercardinal Compass Labels */}
              <text
                x={SVG_SIZE / 2}
                y={22}
                textAnchor="middle"
                fill="#A64E35"
                fontSize="12"
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                NORTH (N1 → N8) · TRUE N {project.northAngleDeg}°
              </text>
              <text
                x={SVG_SIZE / 2}
                y={SVG_SIZE - 12}
                textAnchor="middle"
                fill="#5A625E"
                fontSize="11"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                SOUTH (S8 ← S1)
              </text>
              <text
                x={18}
                y={SVG_SIZE / 2}
                textAnchor="middle"
                fill="#5A625E"
                fontSize="11"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                transform={`rotate(-90 18 ${SVG_SIZE / 2})`}
              >
                WEST (W1 → W8)
              </text>
              <text
                x={SVG_SIZE - 18}
                y={SVG_SIZE / 2}
                textAnchor="middle"
                fill="#5A625E"
                fontSize="11"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                transform={`rotate(90 ${SVG_SIZE - 18} ${SVG_SIZE / 2})`}
              >
                EAST (E1 → E8)
              </text>

              {/* Active Road Frontage Highlight Bands */}
              {activeRoadSides.includes('N') && (
                <rect x={INNER_START} y={RING_OUTER - 12} width={INNER_SIZE} height={7} rx={2} fill="#C86446" fillOpacity="0.45" />
              )}
              {activeRoadSides.includes('S') && (
                <rect x={INNER_START} y={SVG_SIZE - RING_OUTER + 5} width={INNER_SIZE} height={7} rx={2} fill="#C86446" fillOpacity="0.45" />
              )}
              {activeRoadSides.includes('E') && (
                <rect x={SVG_SIZE - RING_OUTER + 5} y={INNER_START} width={7} height={INNER_SIZE} rx={2} fill="#C86446" fillOpacity="0.45" />
              )}
              {activeRoadSides.includes('W') && (
                <rect x={RING_OUTER - 12} y={INNER_START} width={7} height={INNER_SIZE} rx={2} fill="#C86446" fillOpacity="0.45" />
              )}

              {/* Morning Ishanya Solar Ingress Rays (NE → Center) */}
              <g pointerEvents="none" opacity="0.5">
                <line x1={SVG_SIZE - 52} y1={52} x2={INNER_START + INNER_SIZE - 34} y2={INNER_START + 34} stroke="#C86446" strokeWidth="1.5" strokeDasharray="3 3" />
                <line x1={SVG_SIZE - 36} y1={82} x2={INNER_START + INNER_SIZE - 26} y2={INNER_START + 68} stroke="#C86446" strokeWidth="1.2" strokeDasharray="3 3" />
                <circle cx={SVG_SIZE - 32} cy={36} r="7" fill="#DF8565" fillOpacity="0.65" />
              </g>

              {/* Corner Quadrant Tiles (NW, NE, SE, SW) */}
              {[
                { label: 'NW', x: RING_OUTER, y: RING_OUTER },
                { label: 'NE', x: INNER_START + INNER_SIZE, y: RING_OUTER },
                { label: 'SE', x: INNER_START + INNER_SIZE, y: INNER_START + INNER_SIZE },
                { label: 'SW', x: RING_OUTER, y: INNER_START + INNER_SIZE },
              ].map((corner) => (
                <g key={corner.label}>
                  <rect
                    x={corner.x}
                    y={corner.y}
                    width={RING_THICK}
                    height={RING_THICK}
                    fill="#EAE0D5"
                    stroke="#D6D1C4"
                    strokeWidth="1"
                  />
                  <text
                    x={corner.x + RING_THICK / 2}
                    y={corner.y + RING_THICK / 2 + 4}
                    textAnchor="middle"
                    fill="#5A625E"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                  >
                    {corner.label}
                  </text>
                </g>
              ))}

              {/* Inner Architectural Envelope & Ground Floor Footprint */}
              <rect
                x={INNER_START}
                y={INNER_START}
                width={INNER_SIZE}
                height={INNER_SIZE}
                fill="#FFFFFF"
                stroke="#C9C3B4"
                strokeWidth="1.25"
              />

              {/* 3x3 Subtle Mandala Grid */}
              {[1, 2].map((i) => (
                <g key={i}>
                  <line
                    x1={INNER_START + (INNER_SIZE / 3) * i}
                    y1={INNER_START}
                    x2={INNER_START + (INNER_SIZE / 3) * i}
                    y2={INNER_START + INNER_SIZE}
                    stroke="#EAE0D5"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <line
                    x1={INNER_START}
                    y1={INNER_START + (INNER_SIZE / 3) * i}
                    x2={INNER_START + INNER_SIZE}
                    y2={INNER_START + (INNER_SIZE / 3) * i}
                    stroke="#EAE0D5"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                </g>
              ))}

              {/* Scaled Ground Floor Rooms inside the Mandala */}
              {floorFootprint && (
                <g>
                  <rect
                    x={floorFootprint.offsetX}
                    y={floorFootprint.offsetY}
                    width={floorFootprint.drawW}
                    height={floorFootprint.drawH}
                    fill="#F7F2EC"
                    stroke="#8B918C"
                    strokeWidth="1.2"
                  />
                  {floorFootprint.rooms.map((rm) => (
                    <g key={rm.id}>
                      <rect
                        x={rm.x}
                        y={rm.y}
                        width={rm.w}
                        height={rm.h}
                        fill="#F4F1E8"
                        stroke="#B8B2A4"
                        strokeWidth="0.9"
                      />
                      {rm.w > 34 && rm.h > 18 && (
                        <text
                          x={rm.x + rm.w / 2}
                          y={rm.y + rm.h / 2 + 3}
                          textAnchor="middle"
                          fill="#474E4A"
                          fontSize="8.5"
                          fontWeight="500"
                        >
                          {rm.name.length > 12 ? `${rm.name.slice(0, 11)}…` : rm.name}
                        </text>
                      )}
                    </g>
                  ))}
                </g>
              )}

              {/* Brahmasthan Center Box */}
              <rect
                x={INNER_START + INNER_SIZE / 3}
                y={INNER_START + INNER_SIZE / 3}
                width={INNER_SIZE / 3}
                height={INNER_SIZE / 3}
                fill="rgba(154, 123, 62, 0.08)"
                stroke="#9E533B"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={SVG_SIZE / 2}
                y={SVG_SIZE / 2 + 3}
                textAnchor="middle"
                fill="#7D622A"
                fontSize="9"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                BRAHMASTHAN
              </text>

              {/* 32 Interactive Perimeter Pada Segments */}
              {padaRects.map(({ pada, x, y, w, h, cx, cy }) => {
                const style = RATING_STYLE[pada.rating];
                const isActive = pada.code === activePada.code;
                const isSelected = pada.code === inspectedPada.code;
                const isDimmed = sideFilter !== 'ALL' && pada.side !== sideFilter;

                return (
                  <g
                    key={pada.code}
                    role="button"
                    tabIndex={0}
                    aria-label={`${pada.code} ${pada.name}, ${style.label}`}
                    onClick={() => handleSelectPada(pada)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectPada(pada);
                      }
                    }}
                    onMouseEnter={() => setHoveredCode(pada.code)}
                    onMouseLeave={() => setHoveredCode(null)}
                    style={{ cursor: 'pointer', opacity: isDimmed ? 0.25 : 1 }}
                  >
                    <rect
                      x={x + 1}
                      y={y + 1}
                      width={w - 2}
                      height={h - 2}
                      rx={3}
                      fill={isActive ? style.activeFill : style.fill}
                      stroke={isSelected ? '#231C18' : style.stroke}
                      strokeWidth={isSelected ? 2.4 : isActive ? 2 : 1}
                    />
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fill={isActive ? '#FFFFFF' : style.text}
                      fontSize="10.5"
                      fontWeight={isActive || isSelected ? '700' : '600'}
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {pada.code}
                    </text>
                    {isActive && (
                      <circle
                        cx={x + w - 7}
                        cy={y + 7}
                        r={3}
                        fill="#F4E3B2"
                      />
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Explicit Legend Bar */}
            <div className="w-full pt-3 mt-2 border-t border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A625E]">
              <div className="flex flex-wrap items-center gap-3">
                {(['auspicious', 'neutral', 'caution', 'avoid'] as const).map((rating) => {
                  const st = RATING_STYLE[rating];
                  return (
                    <span key={rating} className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-3 h-3 rounded-xs border"
                        style={{ backgroundColor: st.fill, borderColor: st.stroke }}
                      />
                      <span className="font-medium text-[#231C18]">{st.label}</span>
                      <span className="font-mono tabular-nums text-[#5A625E]">
                        ({ratingCounts[rating]})
                      </span>
                    </span>
                  );
                })}
              </div>
              <span className="font-mono text-[11px] text-[#A64E35]">
                Solid fill = Active Gate ({activePada.code})
              </span>
            </div>
          </div>
        </div>

        {/* Right: Live Pada Inspector & Score Impact Simulator */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#DDD2C6] pb-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#5A625E]">
                  {SIDE_LABELS[inspectedPada.side]} · {isInspectedActive ? 'Currently Active Gate' : 'Previewing Threshold'}
                </div>
                <h3 className="font-display text-lg font-semibold text-[#231C18] mt-0.5">
                  {inspectedPada.code} — {inspectedPada.name}
                </h3>
              </div>
              <span
                className={`text-[11px] font-mono uppercase tracking-wide px-2 py-0.5 border rounded-xs whitespace-nowrap shrink-0 ${inspectedStyle.badgeBg}`}
              >
                {inspectedStyle.label}
              </span>
            </div>

            <p className="text-xs text-[#343B37] leading-relaxed">
              {inspectedPada.note}
            </p>

            {/* Live Simulated Score Impact */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Simulated Site Score</div>
                <div className="flex items-baseline gap-2 mt-1 font-mono tabular-nums">
                  <span className="text-lg font-semibold text-[#231C18]">
                    {simulated.siteScore}/100
                  </span>
                  {simulated.siteDelta !== 0 && (
                    <span
                      className={`text-xs font-semibold ${
                        simulated.siteDelta > 0 ? 'text-[#9E533B]' : 'text-[#B42318]'
                      }`}
                    >
                      {simulated.siteDelta > 0 ? `+${simulated.siteDelta}` : simulated.siteDelta}
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-white border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Overall Project Score</div>
                <div className="flex items-baseline gap-2 mt-1 font-mono tabular-nums">
                  <span className="text-lg font-semibold text-[#A64E35]">
                    {simulated.overallScore}/100
                  </span>
                  {simulated.overallDelta !== 0 && (
                    <span
                      className={`text-xs font-semibold ${
                        simulated.overallDelta > 0 ? 'text-[#9E533B]' : 'text-[#B42318]'
                      }`}
                    >
                      {simulated.overallDelta > 0
                        ? `+${simulated.overallDelta}`
                        : simulated.overallDelta}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Gate Audit Status */}
            <div className="bg-white border border-[#DDD2C6] rounded-lg p-3 text-xs text-[#474E4A]">
              {simulated.gateConcern ? (
                <div className="space-y-1">
                  <div className="font-semibold text-[#8E1B12]">
                    Gate Advisory: {simulated.gateConcern.title}
                  </div>
                  <p className="text-[11px] text-[#5A625E] leading-relaxed">
                    {simulated.gateConcern.explanation}
                  </p>
                </div>
              ) : (
                <div className="flex items-start gap-2 text-[#8B3E28]">
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Zero gate-placement defects under {inspectedPada.code} ({inspectedPada.name}). Aligns cleanly with classical circulation and solar ingress.
                  </span>
                </div>
              )}
            </div>

            {appliedFeedback && (
              <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3 py-2 text-[11px] text-[#8B3E28] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{appliedFeedback}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isInspectedActive || applyingCode !== null}
                onClick={() => void handleApplyPada(inspectedPada)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                {isInspectedActive
                  ? `${inspectedPada.code} Active`
                  : applyingCode === inspectedPada.code
                  ? 'Applying…'
                  : `Set ${inspectedPada.code} as Main Gate`}
              </button>

              <button
                type="button"
                disabled={applyingCode !== null}
                onClick={() => void handlePickBestOnSide(inspectedPada.side)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Best on {inspectedPada.side} Face ({BEST_PADA_BY_SIDE[inspectedPada.side]})
              </button>
            </div>
          </div>

          {/* Premier Auspicious Thresholds Reference Table */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#231C18]">
                <Compass className="w-3.5 h-3.5 text-[#9E533B]" />
                Premier Auspicious Padas by Road Face
              </div>
              <span className="text-[11px] font-mono text-[#5A625E]">Click to inspect</span>
            </div>

            <div className="divide-y divide-[#EAE0D5] text-xs">
              {(['N', 'E', 'S', 'W'] as const).map((side) => {
                const auspiciousOnSide = ENTRANCE_32_PADAS.filter(
                  (p) => p.side === side && p.rating === 'auspicious'
                );
                return (
                  <div
                    key={side}
                    className="py-2 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-medium text-[#231C18] w-20 shrink-0">
                      {SIDE_LABELS[side]}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 flex-1">
                      {auspiciousOnSide.map((p) => {
                        const isCur = p.code === activePada.code;
                        return (
                          <button
                            key={p.code}
                            type="button"
                            onClick={() => handleSelectPada(p)}
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded-sm border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              isCur
                                ? 'bg-[#A64E35] text-white border-[#A64E35]'
                                : p.code === inspectedPada.code
                                ? 'bg-[#EAE0D5] text-[#231C18] border-[#231C18]'
                                : 'bg-[#F7F2EC] text-[#8B3E28] border-[#E0C9BA] hover:bg-[#E7F3EC]'
                            }`}
                          >
                            {p.code} {p.name}
                          </button>
                        );
                      })}
                    </div>
                    <ArrowRight className="w-3 h-3 text-[#9E533B] hidden sm:block shrink-0" />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
