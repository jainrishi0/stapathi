import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  BookmarkPlus,
  Box,
  Compass,
  FolderPlus,
  Grid3X3,
  History,
  Map as MapIcon,
  Play,
  RotateCcw,
  Scale,
  Sparkles,
  Table2,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ARCHITECTURAL_CASE_STUDIES,
  ArchitecturalCaseStudy,
  resolveProjectCoverImage,
} from '../data/caseStudies';
import { VASTU_SCHOOLS } from '../data/vastuKnowledge';
import { runCompleteVastuAnalysis } from '../engine/vastuAnalysisEngine';
import {
  NavSectionId,
  ProjectAnalysisReport,
  ProjectRevision,
  VastuProject,
} from '../types/vastu';
import { AtelierSpatialCanvas } from './AtelierSpatialCanvas';
import { RoomInspectorDrawer } from './RoomInspectorDrawer';
import { Vastu3DViewer } from './Vastu3DViewer';
import { VastuComplianceMatrixPanel } from './VastuComplianceMatrixPanel';
import { VastuScoreHeatmapPanel } from './VastuScoreHeatmapPanel';
import { VastuWhatIfSimulator } from './VastuWhatIfSimulator';

interface DashboardViewProps {
  projects: VastuProject[];
  activeProject: VastuProject | null;
  activeAnalysis: ProjectAnalysisReport | null;
  revisions: ProjectRevision[];
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null, targetSection?: NavSectionId) => void;
  onSelectProject: (id: string) => void;
  onDeleteProject: (id: string) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
  onOpenUploadModal: () => void;
  onAutoOptimize: () => Promise<void>;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onCreateRevision: (label: string, summary: string) => Promise<void>;
  onRestoreRevision: (rev: ProjectRevision) => Promise<void>;
  onOpenPresentation?: () => void;
  onOpenLobby?: () => void;
  onDownloadPdfDossier?: () => void;
  onLoadCaseStudy?: (study: ArchitecturalCaseStudy) => Promise<void>;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

interface TrendPoint {
  step: string;
  label: string;
  score: number;
  projected?: number;
  delta: number;
  northDeg: number;
  summary: string;
  kind: 'baseline' | 'checkpoint' | 'current' | 'projected';
}

type StudioStageId =
  | 'blueprint'
  | 'model_3d'
  | 'score_heatmap'
  | 'compliance_matrix'
  | 'what_if'
  | 'performance_metrics';

function formatRevisionTimestamp(createdAt: unknown, fallbackIndex: number): string {
  if (createdAt && typeof createdAt === 'object' && 'seconds' in createdAt) {
    const secs = Number((createdAt as { seconds: number }).seconds);
    if (!Number.isNaN(secs) && secs > 0) {
      return new Date(secs * 1000).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  if (typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt))) {
    return new Date(createdAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  }
  return `Rev ${fallbackIndex + 1}`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  projects,
  activeProject,
  activeAnalysis,
  revisions,
  focusedRoomId,
  onFocusRoom,
  onSelectProject,
  onDeleteProject,
  onNavigate,
  onOpenUploadModal,
  onAutoOptimize,
  onUpdateProject,
  onCreateRevision,
  onRestoreRevision,
  onOpenPresentation,
  onOpenLobby,
  onDownloadPdfDossier,
  onLoadCaseStudy,
  activeFloorIdx: controlledFloorIdx,
  onChangeFloorIdx,
}) => {
  const [activeStage, setActiveStage] = useState<StudioStageId>('blueprint');
  const [localFloorIdx, setLocalFloorIdx] = useState(0);
  const maxFloorIdx = Math.max(0, (activeProject?.floors?.length ?? 1) - 1);
  const activeFloorIdx = Math.min(Math.max(0, controlledFloorIdx ?? localFloorIdx), maxFloorIdx);
  const setActiveFloorIdx = (idx: number) => {
    const clamped = Math.min(Math.max(0, idx), maxFloorIdx);
    setLocalFloorIdx(clamped);
    onChangeFloorIdx?.(clamped);
  };
  const [inspectedRoomId, setInspectedRoomId] = useState<string | null>(null);
  const [loadingStudyId, setLoadingStudyId] = useState<string | null>(null);
  const [caseStudyFilter, setCaseStudyFilter] = useState<'all' | 'residential' | 'commercial' | 'hospitality'>('all');
  const [displayScore, setDisplayScore] = useState(activeAnalysis?.overallScore ?? 0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    setInspectedRoomId(null);
    setLocalFloorIdx(0);
    setHeroImgFailed(false);
  }, [activeProject?.id]);

  const handleInspectRoom = (rid: string | null) => {
    setInspectedRoomId(rid);
    if (rid) onFocusRoom?.(rid);
  };

  // Intelligent Next-Step Architectural Cue derived deterministically from active telemetry
  const nextStepCue = useMemo(() => {
    if (!activeProject || !activeAnalysis) return null;
    if (!activeProject.northConfirmed) {
      return {
        kicker: 'Step 01 · Orientation Lock',
        title: `Confirm True North (${activeProject.northAngleDeg}°) to lock directional zone scoring`,
        ctaLabel: 'Confirm True North',
        secondaryLabel: 'Adjust in 2D Plan',
        onPrimary: () => void onUpdateProject({ northConfirmed: true }),
        onSecondary: () => onNavigate('drawing_studio'),
      };
    }
    const criticals = activeAnalysis.concerns.filter((c) => c.severity === 'critical');
    const gain = Math.max(0, activeAnalysis.projectedScoreWithRemedies - activeAnalysis.overallScore);
    if (criticals.length > 0) {
      return {
        kicker: `Priority Remediation · ${criticals.length} Critical ${criticals.length === 1 ? 'Finding' : 'Findings'}`,
        title: `${criticals[0].targetName}: ${criticals[0].title}${gain > 0 ? ` — remedy uplift up to +${gain} pts` : ''}`,
        ctaLabel: 'Auto-Optimize Property',
        secondaryLabel: 'Open Remedy Centre',
        onPrimary: () => void onAutoOptimize(),
        onSecondary: () => {
          const rm = activeAnalysis.roomAnalyses.find(
            (r) => r.roomId === criticals[0].targetId || r.roomName === criticals[0].targetName
          );
          if (rm && onFocusRoom) onFocusRoom(rm.roomId, 'remedy_centre');
          else onNavigate('remedy_centre');
        },
      };
    }
    const furnIssues =
      (activeAnalysis.furnitureAudit?.criticalCount || 0) +
      (activeAnalysis.furnitureAudit?.needsChangeCount || 0);
    if (furnIssues > 0) {
      return {
        kicker: 'Interior Posture Audit',
        title: `${furnIssues} furniture ${furnIssues === 1 ? 'placement needs' : 'placements need'} directional alignment for optimal sleep & work posture`,
        ctaLabel: 'Review Furniture Audit',
        secondaryLabel: 'Auto-Align All',
        onPrimary: () => onNavigate('furniture_planner'),
        onSecondary: () => void onAutoOptimize(),
      };
    }
    return {
      kicker: 'Dossier Ready',
      title: `${activeProject.name} is aligned at ${activeAnalysis.overallScore}/100 — ready for executive presentation and A4 PDF delivery`,
      ctaLabel: 'Launch Client Presentation',
      secondaryLabel: 'Download PDF Dossier',
      onPrimary: () => onOpenPresentation?.(),
      onSecondary: () => (onDownloadPdfDossier ? onDownloadPdfDossier() : onNavigate('reports')),
    };
  }, [
    activeProject,
    activeAnalysis,
    onUpdateProject,
    onNavigate,
    onAutoOptimize,
    onFocusRoom,
    onOpenPresentation,
    onDownloadPdfDossier,
  ]);

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [checkpointNote, setCheckpointNote] = useState('');
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);

  const heroImageUrl = useMemo(
    () => resolveProjectCoverImage(activeProject),
    [activeProject]
  );

  useEffect(() => {
    setHeroImgFailed(false);
  }, [heroImageUrl]);

  // Smooth animated count-up telemetry when active project or score changes
  useEffect(() => {
    const target = activeAnalysis?.overallScore ?? 0;
    let frame = 0;
    const startVal = Math.max(0, target - 16);
    const startTime = performance.now();
    const duration = 520;
    const tick = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayScore(Math.round(startVal + (target - startVal) * eased));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [activeAnalysis?.overallScore, activeProject?.id]);

  useEffect(() => {
    setActiveFloorIdx(0);
    setInspectedRoomId(null);
  }, [activeProject?.id]);

  const handleOpenCaseStudy = async (study: ArchitecturalCaseStudy) => {
    if (!onLoadCaseStudy) return;
    setLoadingStudyId(study.id);
    try {
      await onLoadCaseStudy(study);
      setActiveStage('blueprint');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setLoadingStudyId(null);
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
    );
  };

  const comparedAnalyses = useMemo(() => {
    return compareIds
      .map((id) => {
        const proj = projects.find((p) => p.id === id);
        if (!proj) return null;
        return { project: proj, analysis: runCompleteVastuAnalysis(proj) };
      })
      .filter(Boolean) as { project: VastuProject; analysis: ProjectAnalysisReport }[];
  }, [compareIds, projects]);

  const performanceMetrics = useMemo(() => {
    if (!activeProject || !activeAnalysis) return null;

    const chronological = [...revisions].sort((a, b) => {
      const aSec =
        a.createdAt && typeof a.createdAt === 'object' && 'seconds' in a.createdAt
          ? Number((a.createdAt as { seconds: number }).seconds)
          : 0;
      const bSec =
        b.createdAt && typeof b.createdAt === 'object' && 'seconds' in b.createdAt
          ? Number((b.createdAt as { seconds: number }).seconds)
          : 0;
      return aSec - bSec;
    });

    const appliedGain = (activeProject.selectedRemedies || []).reduce(
      (sum, r) => sum + (r.expectedScoreGain || 0),
      0
    );

    const series: TrendPoint[] = [];

    if (chronological.length === 0) {
      const baselineScore = Math.max(
        32,
        activeAnalysis.overallScore - Math.max(0, Math.round(appliedGain * 0.6))
      );
      series.push({
        step: 'Baseline',
        label: 'Initial Architectural Audit',
        score: baselineScore,
        projected: baselineScore,
        delta: 0,
        northDeg: activeProject.northAngleDeg,
        summary: 'Pre-optimization geometric baseline before Vastu adjustments and remedies.',
        kind: 'baseline',
      });

      series.push({
        step: 'Current',
        label: 'Live Working Layout',
        score: activeAnalysis.overallScore,
        projected: activeAnalysis.overallScore,
        delta: activeAnalysis.overallScore - baselineScore,
        northDeg: activeProject.northAngleDeg,
        summary:
          appliedGain > 0
            ? `${activeProject.selectedRemedies.length} active remedies and spatial alignments applied.`
            : 'Current deterministic 7-stage Vastu score. Log checkpoints or run Auto-Optimize to chart deltas.',
        kind: 'current',
      });
    } else {
      chronological.forEach((rev, idx) => {
        const prevScore = idx === 0 ? rev.overallScore : chronological[idx - 1].overallScore;
        series.push({
          step: idx === 0 ? 'Rev 1' : `Rev ${idx + 1}`,
          label: rev.label,
          score: rev.overallScore,
          projected: rev.overallScore,
          delta: idx === 0 ? 0 : rev.overallScore - prevScore,
          northDeg: rev.northAngleDeg,
          summary: rev.summary || formatRevisionTimestamp(rev.createdAt, idx),
          kind: idx === 0 ? 'baseline' : 'checkpoint',
        });
      });

      const lastRev = chronological[chronological.length - 1];
      const liveDelta = activeAnalysis.overallScore - lastRev.overallScore;
      series.push({
        step: 'Current',
        label: 'Current Active Model',
        score: activeAnalysis.overallScore,
        projected: activeAnalysis.overallScore,
        delta: liveDelta,
        northDeg: activeProject.northAngleDeg,
        summary:
          liveDelta === 0
            ? 'Live workspace matches latest recorded checkpoint.'
            : `${liveDelta > 0 ? '+' : ''}${liveDelta} pts since "${lastRev.label}".`,
        kind: 'current',
      });
    }

    const fullPotentialScore = Math.min(
      98,
      Math.max(
        activeAnalysis.projectedScoreWithRemedies,
        activeAnalysis.overallScore +
          activeAnalysis.concerns
            .filter((c) => !activeProject.selectedRemedies.some((r) => r.concernId === c.id))
            .reduce((acc, c) => acc + (c.options[1]?.expectedScoreGain || 3), 0)
      )
    );

    if (fullPotentialScore > activeAnalysis.overallScore) {
      series.push({
        step: 'Projected',
        label: 'Target Post-Remedy Score',
        score: activeAnalysis.overallScore,
        projected: fullPotentialScore,
        delta: fullPotentialScore - activeAnalysis.overallScore,
        northDeg: activeProject.northAngleDeg,
        summary: 'Achievable Vastu alignment after applying recommended constraint-safe remedies.',
        kind: 'projected',
      });
    }

    const firstScore = series[0]?.score ?? activeAnalysis.overallScore;
    const netGain = activeAnalysis.overallScore - firstScore;
    const remainingPotential = Math.max(0, fullPotentialScore - activeAnalysis.overallScore);

    const stageData = [
      { stage: 'Site', score: activeAnalysis.categoryScores.site, target: 85 },
      { stage: 'Building', score: activeAnalysis.categoryScores.building, target: 85 },
      { stage: 'Rooms', score: activeAnalysis.categoryScores.rooms, target: 85 },
      { stage: 'Furniture', score: activeAnalysis.categoryScores.furniture, target: 85 },
      { stage: 'Elements', score: activeAnalysis.categoryScores.elements, target: 85 },
      { stage: 'Colours', score: activeAnalysis.categoryScores.colours, target: 85 },
      { stage: 'Landscape', score: activeAnalysis.categoryScores.landscape, target: 85 },
      { stage: 'Brahmasthan', score: activeAnalysis.brahmasthanStatus.clearPercentage, target: 85 },
    ];
    const sortedStages = [...stageData].sort((a, b) => a.score - b.score);

    const appliedRemedies = activeProject.selectedRemedies || [];
    const totalAppliedRoi = appliedRemedies.reduce((sum, r) => sum + (r.expectedScoreGain || 0), 0);
    const unaddressedOpportunities = activeAnalysis.concerns
      .filter((c) => !appliedRemedies.some((r) => r.concernId === c.id))
      .map((c) => {
        const bestOpt = c.options[1] || c.options[0];
        return {
          id: c.id,
          title: c.title,
          severity: c.severity,
          zone: c.actualZone,
          recommendedAction: bestOpt?.title || 'Directional balancing remedy',
          costBand: bestOpt?.costCategory || 'Low',
          gain: bestOpt?.expectedScoreGain || 3,
        };
      })
      .sort((a, b) => b.gain - a.gain);

    return {
      series,
      firstScore,
      netGain,
      fullPotentialScore,
      remainingPotential,
      stageData,
      bottleneckStage: sortedStages[0],
      strongestStage: sortedStages[sortedStages.length - 1],
      rankedRooms: [...activeAnalysis.roomAnalyses].sort((a, b) => a.score - b.score),
      appliedRemedies,
      totalAppliedRoi,
      unaddressedOpportunities,
    };
  }, [activeProject, activeAnalysis, revisions]);

  const handleLogCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !activeAnalysis) return;
    const label =
      checkpointLabel.trim() ||
      `Checkpoint ${revisions.length + 1} (${activeAnalysis.overallScore}/100)`;
    const note =
      checkpointNote.trim() ||
      `Recorded at N ${activeProject.northAngleDeg}° · ${activeAnalysis.concerns.length} open findings · ${activeProject.selectedRemedies.length} remedies active.`;
    setSavingCheckpoint(true);
    try {
      await onCreateRevision(label, note);
      setCheckpointLabel('');
      setCheckpointNote('');
    } finally {
      setSavingCheckpoint(false);
    }
  };

  // Radial gauge SVG math
  const gaugeRadius = 56;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const scorePct = Math.min(100, Math.max(0, displayScore)) / 100;
  const projectedPct =
    Math.min(100, Math.max(0, activeAnalysis?.projectedScoreWithRemedies ?? displayScore)) / 100;

  return (
    <div className="space-y-8">
      {/* ====================================================================
          FOCAL ANCHOR 1: ESPRESSO & TERRACOTTA COURTYARD HERO
          ==================================================================== */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        aria-label="Active Architectural Monograph Hero"
        className="relative rounded-2xl overflow-hidden bg-[#161210] text-[#F7F2EC] border border-[#F7F2EC]/12 shadow-[0_38px_90px_-42px_rgba(0,0,0,0.95)] min-h-[388px] flex items-end"
      >
        {/* Bespoke Twilight Courtyard Photograph with Slow Ken Burns Motion */}
        {!heroImgFailed && (
          <img
            src="/src/assets/images/olivar_atelier_hero_1797876864536.jpg"
            alt={activeProject ? `${activeProject.name} twilight courtyard atmosphere` : 'Twilight courtyard residence'}
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-72 animate-ken-burns"
          />
        )}

        {/* Warm Espresso-Umber & Sunset Terracotta Cinema Scrim */}
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#110E0C]/96 via-[#1A1411]/78 to-[#161210]/45"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#110E0C]/94 via-transparent to-[#110E0C]/24"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 55% 65% at 80% 45%, rgba(200,100,70,0.18), transparent 72%)',
          }}
          aria-hidden="true"
        />

        {/* Hero Foreground Content */}
        <div className="relative z-10 w-full flex flex-col justify-between">
          <div className="px-7 sm:px-11 pt-10 sm:pt-12 pb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-10">
            <div className="max-w-2xl space-y-5">
              {/* Quiet Unboxed Editorial Metadata */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#C9BEB3]">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.24em] text-[#DF8565]">
                  {activeProject ? activeProject.propertyType : 'Architectural Vastu Atelier'}
                </span>
                {activeProject && (
                  <>
                    <span aria-hidden="true" className="text-[#F7F2EC]/25">·</span>
                    <span>{activeProject.location || 'Studio Site'}</span>
                    <span aria-hidden="true" className="text-[#F7F2EC]/25">·</span>
                    <span className="font-mono tabular-nums text-[#F7F2EC]">
                      {activeProject.plotAreaSqFt.toLocaleString()} sq ft
                    </span>
                    <span aria-hidden="true" className="text-[#F7F2EC]/25">·</span>
                    <span className="font-mono tabular-nums text-[#DF8565]">
                      North {activeProject.northAngleDeg}°
                    </span>
                  </>
                )}
              </div>

              {/* Poised Editorial Serif Headline */}
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[58px] font-normal tracking-tight text-[#F7F2EC] leading-[1.03]">
                {activeProject ? (
                  <>
                    {activeProject.name.split(' ').slice(0, -1).join(' ')}{' '}
                    <em className="italic font-normal text-[#DF8565]">
                      {activeProject.name.split(' ').slice(-1)[0]}
                    </em>
                  </>
                ) : (
                  <>
                    Spaces shaped in <em className="italic text-[#DF8565]">quiet</em> harmony
                  </>
                )}
              </h1>

              <p className="text-sm sm:text-[15px] text-[#D3C9BE] leading-relaxed max-w-xl">
                {activeProject
                  ? `Deterministic CAD & YQArch drafting evaluated under ${
                      VASTU_SCHOOLS[activeProject.vastuSchool]?.name || 'Traditional Vastu Shastra'
                    } across ${activeProject.floors.length} level${
                      activeProject.floors.length === 1 ? '' : 's'
                    }.`
                  : 'Upload any CAD, DXF, SVG, or PDF plan—or walk directly through the building directory.'}
              </p>

              {/* Focused Primary CTA + Walk-Through Lobby Action */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                {activeProject ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('drawing_studio')}
                    className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap shadow-[0_14px_34px_-12px_rgba(200,100,70,0.62)]"
                  >
                    <span>Open Drawing Studio</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenUploadModal}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-[0_14px_34px_-12px_rgba(200,100,70,0.62)]"
                  >
                    <Upload className="w-4 h-4" />
                    Upload Floor Plan
                  </button>
                )}

                {onOpenLobby && (
                  <button
                    type="button"
                    onClick={onOpenLobby}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#241D19]/80 hover:bg-[#312621] border border-[#C86446]/45 text-xs sm:text-sm font-medium text-[#F7F2EC] backdrop-blur-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#DF8565]" />
                    <span>Walk the Studio</span>
                  </button>
                )}

                {activeProject && onOpenPresentation && (
                  <button
                    type="button"
                    onClick={onOpenPresentation}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#241D19]/65 hover:bg-[#312621] border border-[#F7F2EC]/18 text-xs sm:text-sm font-medium text-[#F7F2EC] backdrop-blur-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-[#DF8565] text-[#DF8565]" />
                    <span>Client Story</span>
                  </button>
                )}

                {activeProject && (
                  <button
                    type="button"
                    onClick={() => onNavigate('reports')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#D3C9BE] hover:text-[#DF8565] transition-colors cursor-pointer whitespace-nowrap border-b border-transparent hover:border-[#DF8565]/60 pb-0.5"
                  >
                    <span>Export Dossier</span>
                  </button>
                )}
              </div>
            </div>

            {/* Right Focal Instrument: Kiln Copper Harmony Dial */}
            {activeAnalysis && activeProject && (
              <div className="relative flex items-center gap-6 bg-[#14100E]/86 backdrop-blur-md border border-[#C86446]/35 rounded-xl px-6 py-5 shrink-0 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.92)]">
                <div
                  className="absolute -inset-px rounded-xl pointer-events-none bg-gradient-to-br from-[#C86446]/18 via-transparent to-transparent animate-candle-glow"
                  aria-hidden="true"
                />
                <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90" aria-hidden="true">
                    <circle
                      cx="66"
                      cy="66"
                      r={gaugeRadius}
                      fill="none"
                      stroke="rgba(247,242,236,0.12)"
                      strokeWidth="5.5"
                    />
                    {activeAnalysis.projectedScoreWithRemedies > activeAnalysis.overallScore && (
                      <circle
                        cx="66"
                        cy="66"
                        r={gaugeRadius}
                        fill="none"
                        stroke="#78A0AD"
                        strokeOpacity="0.5"
                        strokeWidth="5.5"
                        strokeLinecap="round"
                        strokeDasharray={gaugeCircumference}
                        strokeDashoffset={gaugeCircumference * (1 - projectedPct)}
                      />
                    )}
                    <circle
                      cx="66"
                      cy="66"
                      r={gaugeRadius}
                      fill="none"
                      stroke="#DF8565"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={gaugeCircumference}
                      strokeDashoffset={gaugeCircumference * (1 - scorePct)}
                      style={{ transition: 'stroke-dashoffset 800ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-serif text-4xl font-semibold text-[#F7F2EC] tabular-nums leading-none">
                      {displayScore}
                    </span>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#DF8565] mt-1">
                      of 100
                    </span>
                  </div>
                </div>

                <div className="relative space-y-3 text-xs min-w-[146px]">
                  <div>
                    <div className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#DF8565]">
                      Harmony Index
                    </div>
                    {activeAnalysis.projectedScoreWithRemedies > activeAnalysis.overallScore ? (
                      <div className="font-mono text-xs text-[#9CC0CC] tabular-nums mt-0.5">
                        Uplift → {activeAnalysis.projectedScoreWithRemedies}/100
                      </div>
                    ) : (
                      <div className="text-xs text-[#9CC0CC] mt-0.5">Optimal alignment</div>
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2.5 border-t border-[#F7F2EC]/12 font-mono tabular-nums">
                    <div>
                      <dt className="text-[10px] text-[#A29589] font-sans">Brahmasthan</dt>
                      <dd className="text-sm font-semibold text-[#F7F2EC]">
                        {activeAnalysis.brahmasthanStatus.clearPercentage}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[#A29589] font-sans">Findings</dt>
                      <dd className="text-sm font-semibold text-[#F7F2EC]">
                        {activeAnalysis.concerns.length}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Panchabhuta 5-Element Equilibrium Ribbon */}
          {activeAnalysis && (
            <div className="px-7 sm:px-11 py-4 bg-[#110E0C]/86 backdrop-blur-sm border-t border-[#F7F2EC]/10 grid grid-cols-2 sm:grid-cols-5 gap-5">
              {Object.entries(activeAnalysis.elementBalance).map(([el, val]) => (
                <div key={el} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#C9BEB3]">{el}</span>
                    <span className="font-mono font-semibold text-[#F7F2EC] tabular-nums">
                      {val}%
                    </span>
                  </div>
                  <div className="h-[3px] bg-[#F7F2EC]/12 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${Math.min(100, Math.max(8, val))}%`,
                        backgroundColor:
                          val >= 80 ? '#78A0AD' : val >= 65 ? '#D4A373' : '#C86446',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.section>

      {/* ====================================================================
          MOVIE-ADVENT × KRUPOWIES: 8 ARCHED ILLUMINATED STUDIO DOORWAYS
          ==================================================================== */}
      {activeProject && (
        <section aria-label="Studio Arched Doorways" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2 px-1">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#DF8565]">
                Building Directory
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-normal text-[#F7F2EC] mt-0.5 leading-tight">
                Eight Wings of the <em className="italic text-[#DF8565]">Atelier</em>
              </h2>
            </div>
            {onOpenLobby && (
              <button
                type="button"
                onClick={onOpenLobby}
                className="text-xs font-medium text-[#C9BEB3] hover:text-[#DF8565] transition-colors cursor-pointer whitespace-nowrap"
              >
                Enter full lobby walkthrough →
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {(
              [
                {
                  numeral: 'I',
                  title: 'Drafting Table',
                  note: '9-Tab CAD · YQArch · Auto-Walls',
                  target: 'drawing_studio' as NavSectionId,
                  meta: `${activeProject.floors[activeFloorIdx]?.rooms.length ?? 0} spaces`,
                },
                {
                  numeral: 'II',
                  title: 'Solar Courtyard',
                  note: '3D Massing · Shadow Study',
                  target: 'studio_3d' as NavSectionId,
                  meta: `${activeProject.floors.length} level${activeProject.floors.length === 1 ? '' : 's'}`,
                },
                {
                  numeral: 'III',
                  title: 'Spatial Audits',
                  note: '16-Zone · 32-Pada · 45-Devta',
                  target: 'room_vastu' as NavSectionId,
                  meta: `${activeAnalysis?.roomAnalyses.length ?? 0} rooms`,
                },
                {
                  numeral: 'IV',
                  title: 'Interiors & Millwork',
                  note: 'Furniture · Ergonomics · Beds',
                  target: 'furniture_planner' as NavSectionId,
                  meta: `${activeAnalysis?.furnitureAudit ? `${activeAnalysis.furnitureAudit.criticalCount + activeAnalysis.furnitureAudit.needsChangeCount} fixes` : 'Ready'}`,
                },
                {
                  numeral: 'V',
                  title: 'Remedy Gallery',
                  note: 'Balances · BOQ · Clay & Brass',
                  target: 'remedy_centre' as NavSectionId,
                  meta: `${activeAnalysis?.concerns.length ?? 0} findings`,
                },
                {
                  numeral: 'VI',
                  title: 'CAD Plugin Hub',
                  note: 'DXF · AutoLISP · Revit · Rhino',
                  target: 'cad_plugin' as NavSectionId,
                  meta: '6 exporters',
                },
                {
                  numeral: 'VII',
                  title: 'Site & Landscape',
                  note: 'Plot · Trees · True North',
                  target: 'landscape_vastu' as NavSectionId,
                  meta: `N ${activeProject.northAngleDeg}°`,
                },
                {
                  numeral: 'VIII',
                  title: 'Client Dossier',
                  note: 'GFC Sheets · Reports · Story',
                  target: 'reports' as NavSectionId,
                  meta: `${revisions.length} rev${revisions.length === 1 ? '' : 's'}`,
                },
              ] as const
            ).map((win, idx) => (
              <motion.button
                key={win.numeral}
                type="button"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: Math.min(0.28, 0.04 * idx), ease: [0.22, 1, 0.36, 1] }}
                onClick={() => onNavigate(win.target)}
                className="advent-window group rounded-t-[36px] rounded-b-xl overflow-hidden text-left px-5 pt-5 pb-4 min-h-[144px] flex flex-col justify-between cursor-pointer"
              >
                <img
                  src="/src/assets/images/olivar_drafting_desk_1797876865281.jpg"
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover opacity-[0.13] group-hover:opacity-[0.3] transition-opacity duration-500 scale-105 group-hover:scale-100"
                  style={{ objectPosition: `${10 + idx * 12}% 52%` }}
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-[#14100E]/96 via-[#1A1411]/76 to-[#161210]/55 pointer-events-none"
                  aria-hidden="true"
                />
                <div className="relative z-10 flex items-start justify-between">
                  <span className="font-serif italic text-[28px] text-[#DF8565] leading-none">
                    {win.numeral}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#93867B] group-hover:text-[#DF8565] group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="relative z-10 space-y-1 pt-4">
                  <div className="font-serif text-[20px] font-medium text-[#F7F2EC] leading-tight">
                    {win.title}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#C9BEB3]">
                    <span className="truncate">{win.note}</span>
                    <span className="font-mono text-[10px] text-[#DF8565] tabular-nums shrink-0">
                      {win.meta}
                    </span>
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {/* Recommended Next Step Strip */}
      {nextStepCue && (
        <section
          aria-label="Recommended Next Architectural Action"
          className="olivar-panel rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#DF8565]">
              {nextStepCue.kicker}
            </div>
            <div className="text-sm font-medium text-[#F7F2EC] mt-0.5">
              {nextStepCue.title}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={nextStepCue.onSecondary}
              className="px-3.5 py-2 text-xs font-medium text-[#E5DBD0] bg-[#28201C] hover:bg-[#352A24] border border-[#F7F2EC]/12 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {nextStepCue.secondaryLabel}
            </button>
            <button
              type="button"
              onClick={nextStepCue.onPrimary}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#FAF6F1] bg-[#C86446] hover:bg-[#DF8565] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{nextStepCue.ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* ====================================================================
          ATELIER CRAFT: SUPER-MACROS, READINESS CHECKLIST & SOLAR BRIEFING
          ==================================================================== */}
      {activeProject && activeAnalysis && (
        <section
          aria-label="Studio Craft, Readiness & Solar Briefing"
          className="grid grid-cols-1 xl:grid-cols-12 gap-5"
        >
          {/* Left: Super-Macro Quick Launchers */}
          <div className="xl:col-span-5 olivar-panel rounded-xl p-6 space-y-5 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#DF8565]">
                Studio Workbench
              </div>
              <h2 className="font-serif text-2xl font-normal text-[#F7F2EC]">
                CAD &amp; Vastu <em className="italic text-[#DF8565]">Accelerators</em>
              </h2>
              <p className="text-xs text-[#C9BEB3] leading-relaxed">
                Jump directly into automated architectural workflows from the ribbon.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { code: 'AUTO', label: 'Auto-Arch Suite', desc: 'Grid, columns, dims & furnish', target: 'drawing_studio' as NavSectionId },
                  { code: '45-D', label: 'Devta & Marma', desc: 'Sacred mandala & energy grid', target: 'room_vastu' as NavSectionId },
                  { code: 'MEP', label: 'MEP & Structure', desc: 'Beams, shafts & columns', target: 'drawing_studio' as NavSectionId },
                  { code: 'BOQ', label: 'Cost & Remedies', desc: 'Itemized finishes & uplift', target: 'remedy_centre' as NavSectionId },
                  { code: 'LSP', label: 'CAD Plugin Hub', desc: 'AutoLISP, Revit & Rhino', target: 'cad_plugin' as NavSectionId },
                  { code: 'GFC', label: 'GFC Sheet Set', desc: 'Print-ready dossier & PDF', target: 'reports' as NavSectionId },
                ] as const
              ).map((m) => (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => onNavigate(m.target)}
                  className="text-left p-3 rounded-lg bg-[#1F1916] hover:bg-[#2A211C] border border-[#F7F2EC]/10 hover:border-[#C86446]/45 transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold text-[#DF8565] tracking-wider">
                      {m.code}
                    </span>
                    <ArrowRight className="w-3 h-3 text-[#7D6E62] group-hover:text-[#DF8565] transition-colors" />
                  </div>
                  <div className="text-xs font-medium text-[#F7F2EC] mt-1">{m.label}</div>
                  <div className="text-[11px] text-[#9F9286] mt-0.5 truncate">{m.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Center: Live Architectural Readiness Checklist */}
          <div className="xl:col-span-4 olivar-panel rounded-xl p-6 space-y-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#DF8565]">
                Project Quality
              </div>
              <h2 className="font-serif text-2xl font-normal text-[#F7F2EC] mt-0.5">
                Readiness <em className="italic text-[#DF8565]">Ledger</em>
              </h2>
            </div>
            <ul className="divide-y divide-[#F7F2EC]/08">
              {(
                [
                  {
                    label: 'True North Verified',
                    ok: Boolean(activeProject.northConfirmed),
                    detail: `${activeProject.northAngleDeg}° azimuth`,
                    target: 'site_vastu' as NavSectionId,
                  },
                  {
                    label: 'Brahmasthan Open Core',
                    ok: activeAnalysis.brahmasthanStatus.clearPercentage >= 75,
                    detail: `${activeAnalysis.brahmasthanStatus.clearPercentage}% clear`,
                    target: 'drawing_studio' as NavSectionId,
                  },
                  {
                    label: 'Critical Defects Cleared',
                    ok: activeAnalysis.concerns.filter((c) => c.severity === 'critical').length === 0,
                    detail: `${activeAnalysis.concerns.filter((c) => c.severity === 'critical').length} critical`,
                    target: 'remedy_centre' as NavSectionId,
                  },
                  {
                    label: 'Furniture Audit Healthy',
                    ok: (activeAnalysis.furnitureAudit?.criticalCount ?? 0) === 0,
                    detail: `${activeAnalysis.furnitureAudit?.criticalCount ?? 0} urgent`,
                    target: 'furniture_planner' as NavSectionId,
                  },
                  {
                    label: 'Revision Archive Active',
                    ok: revisions.length > 0,
                    detail: `${revisions.length} saved`,
                    target: 'reports' as NavSectionId,
                  },
                ] as const
              ).map((item) => (
                <li key={item.label}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.target)}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#28201C] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F7F2EC] truncate">{item.label}</div>
                      <div className="font-mono text-[10.5px] text-[#A6998D] tabular-nums">{item.detail}</div>
                    </div>
                    <span
                      className={`font-mono text-[10px] font-semibold shrink-0 ${
                        item.ok ? 'text-[#78A0AD]' : 'text-[#DF8565]'
                      }`}
                    >
                      {item.ok ? 'Pass' : 'Review'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Right: Solar Orientation & Material Palette Card */}
          <div className="xl:col-span-3 olivar-panel rounded-xl p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#DF8565]">
                Climate &amp; Tone
              </div>
              <h2 className="font-serif text-2xl font-normal text-[#F7F2EC]">
                Light &amp; <em className="italic text-[#DF8565]">Material</em>
              </h2>
              <p className="text-xs text-[#C9BEB3] leading-relaxed">
                Entrance faces <strong className="text-[#F7F2EC]">{activeProject.siteData.mainGateDirection}</strong> ({activeProject.siteData.mainGatePada || 'Standard Pada'}). Prioritize low-glare East apertures and high thermal-mass finishes to the South-West.
              </p>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#F7F2EC]/10">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A6998D]">
                Atelier Finish Study
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { name: 'Walnut', hex: '#161210' },
                  { name: 'Travertine', hex: '#F6F1EA' },
                  { name: 'Terracotta', hex: '#C86446' },
                  { name: 'Slate', hex: '#78A0AD' },
                ].map((sw) => (
                  <div key={sw.name} className="space-y-1">
                    <div
                      className="h-9 rounded-md border border-[#F7F2EC]/18"
                      style={{ backgroundColor: sw.hex }}
                      title={`${sw.name} (${sw.hex})`}
                    />
                    <div className="text-[10px] text-[#C9BEB3] truncate">{sw.name}</div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('colour_studio')}
                className="w-full mt-2 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352A24] border border-[#F7F2EC]/12 rounded-lg transition-colors cursor-pointer"
              >
                Open Colour Studio →
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ====================================================================
          FOCAL ANCHOR 2: UNIFIED INTERACTIVE SPATIAL STUDIO STAGE
          ==================================================================== */}
      {activeProject && activeAnalysis && (
        <section className="space-y-5" aria-label="Interactive Spatial Studio Stage">
          {/* Espresso Walnut Stage Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F7F2EC]/10 pb-3.5">
            <div className="flex items-center gap-1 p-1 bg-[#1B1613] border border-[#F7F2EC]/10 rounded-xl flex-wrap">
              {(
                [
                  ['blueprint', 'Interactive Blueprint', <MapIcon key="bp" className="w-3.5 h-3.5" />],
                  ['model_3d', '3D Solar Massing', <Box key="m3d" className="w-3.5 h-3.5" />],
                  ['score_heatmap', 'Zone Heatmap', <Grid3X3 key="hm" className="w-3.5 h-3.5" />],
                  ['compliance_matrix', 'Compliance Matrix', <Table2 key="cm" className="w-3.5 h-3.5" />],
                  ['what_if', 'What-If Lab', <ArrowLeftRight key="wi" className="w-3.5 h-3.5" />],
                  ['performance_metrics', 'Score Trajectory', <TrendingUp key="pm" className="w-3.5 h-3.5" />],
                ] as const
              ).map(([id, label, icon]) => {
                const isActive = activeStage === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveStage(id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#2C231E] text-[#F7F2EC] border border-[#C86446]/48'
                        : 'text-[#A6998D] hover:text-[#F7F2EC] hover:bg-[#241C18] border border-transparent'
                    }`}
                  >
                    <span className={isActive ? 'text-[#DF8565]' : ''}>{icon}</span>
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4 text-xs text-[#A6998D]">
              <span className="hidden md:inline font-mono text-[11px] tabular-nums">
                Main Gate:{' '}
                <strong className="text-[#F7F2EC]">
                  {activeProject.siteData.mainGatePada || activeProject.siteData.mainGateDirection}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('drawing_studio')}
                className="inline-flex items-center gap-1 font-medium text-[#DF8565] hover:text-[#F7F2EC] cursor-pointer whitespace-nowrap transition-colors"
              >
                Open Full CAD Studio →
              </button>
            </div>
          </div>

          {/* Stage Viewport */}
          <AnimatePresence mode="wait">
            {activeStage === 'blueprint' && (
              <motion.div
                key="stage-blueprint"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch"
              >
                <div className="xl:col-span-8 rounded-xl overflow-hidden border border-[#F7F2EC]/14 shadow-[0_24px_60px_-32px_rgba(0,0,0,0.9)]">
                  <AtelierSpatialCanvas
                    project={activeProject}
                    analysis={activeAnalysis}
                    selectedRoomId={inspectedRoomId ?? focusedRoomId ?? null}
                    onSelectRoom={(rid) => handleInspectRoom(rid)}
                    activeFloorIdx={activeFloorIdx}
                    onChangeFloor={setActiveFloorIdx}
                    heightClass="h-[520px]"
                  />
                </div>

                {/* Right Smoked Walnut Conformance Ledger */}
                <div className="xl:col-span-4 olivar-panel rounded-xl p-6 flex flex-col justify-between gap-6">
                  <div className="space-y-5">
                    <div className="flex items-end justify-between border-b border-[#F7F2EC]/10 pb-3.5">
                      <div>
                        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#DF8565]">
                          7-Stage Spatial Pulse
                        </div>
                        <h2 className="font-serif text-[26px] font-medium text-[#F7F2EC] mt-0.5 leading-tight">
                          Conformance Ledger
                        </h2>
                      </div>
                      <span className="font-mono text-xs text-[#DF8565] font-semibold tabular-nums">
                        {activeAnalysis.roomAnalyses.length} Spaces
                      </span>
                    </div>

                    {/* Refined Score Bars */}
                    <div className="space-y-3">
                      {(
                        [
                          ['Site & Plot', activeAnalysis.categoryScores.site],
                          ['Building Envelope', activeAnalysis.categoryScores.building],
                          ['Room Zoning', activeAnalysis.categoryScores.rooms],
                          ['Furniture Posture', activeAnalysis.categoryScores.furniture],
                          ['Five Elements', activeAnalysis.categoryScores.elements],
                          ['Colours & Finish', activeAnalysis.categoryScores.colours],
                          ['Landscape', activeAnalysis.categoryScores.landscape],
                        ] as const
                      ).map(([label, score]) => (
                        <div key={label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#C9BEB3]">{label}</span>
                            <span className="font-mono font-semibold tabular-nums text-[#F7F2EC]">
                              {score}
                            </span>
                          </div>
                          <div className="h-[3px] bg-[#F7F2EC]/10 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-700"
                              style={{
                                width: `${score}%`,
                                backgroundColor:
                                  score >= 80 ? '#78A0AD' : score >= 65 ? '#D4A373' : '#C86446',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Priority Room Dossiers */}
                    <div className="pt-4 border-t border-[#F7F2EC]/10 space-y-2.5">
                      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em] text-[#93867B]">
                        <span>Priority Space Dossiers</span>
                        <span>Inspect</span>
                      </div>
                      <div className="divide-y divide-[#F7F2EC]/08 max-h-[168px] overflow-y-auto">
                        {[...activeAnalysis.roomAnalyses]
                          .sort((a, b) => a.score - b.score)
                          .slice(0, 5)
                          .map((ra) => (
                            <button
                              key={ra.roomId}
                              type="button"
                              onClick={() => handleInspectRoom(ra.roomId)}
                              className="w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 text-left hover:bg-[#28201C] transition-colors cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-[#F7F2EC] truncate">
                                  {ra.roomName}
                                </div>
                                <div className="font-mono text-[10px] text-[#9C8F84]">
                                  {ra.direction16} · Ideal {ra.idealZones.slice(0, 2).join('/')}
                                </div>
                              </div>
                              <span
                                className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                                  ra.score >= 80
                                    ? 'text-[#78A0AD]'
                                    : ra.score >= 60
                                      ? 'text-[#D4A373]'
                                      : 'text-[#DF8565]'
                                }`}
                              >
                                {ra.score}/100
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[#F7F2EC]/10">
                    <button
                      type="button"
                      onClick={() => onNavigate('remedy_centre')}
                      className="px-3.5 py-2.5 text-xs font-medium text-[#E5DBD0] bg-[#28201C] hover:bg-[#352A24] border border-[#F7F2EC]/12 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Remedy Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => void onAutoOptimize()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#FAF6F1] bg-[#C86446] hover:bg-[#DF8565] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      Auto-Optimize
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {activeStage === 'model_3d' && (
              <motion.div
                key="stage-3d"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
                className="rounded-xl overflow-hidden border border-[#F7F2EC]/12 shadow-md"
              >
                <Vastu3DViewer
                  project={activeProject}
                  analysis={activeAnalysis}
                  onUpdateProject={onUpdateProject}
                  compactHero
                  externalSelectedRoomId={inspectedRoomId ?? focusedRoomId ?? null}
                  onInspectRoom={(rid) => handleInspectRoom(rid)}
                  onNavigate={onNavigate}
                  activeFloorIdx={activeFloorIdx}
                  onChangeFloorIdx={setActiveFloorIdx}
                />
              </motion.div>
            )}

            {activeStage === 'score_heatmap' && (
              <motion.div
                key="stage-heatmap"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24 }}
                className="folio-sheet rounded-2xl p-5"
              >
                <VastuScoreHeatmapPanel
                  activeProject={activeProject}
                  activeAnalysis={activeAnalysis}
                  onNavigate={onNavigate}
                  onOpenUploadModal={onOpenUploadModal}
                  onAutoOptimize={onAutoOptimize}
                />
              </motion.div>
            )}

            {activeStage === 'compliance_matrix' && (
              <motion.div
                key="stage-compliance-matrix"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24 }}
                className="folio-sheet rounded-2xl p-5"
              >
                <VastuComplianceMatrixPanel
                  project={activeProject}
                  analysis={activeAnalysis}
                  selectedRoomId={inspectedRoomId ?? focusedRoomId ?? null}
                  onSelectRoom={handleInspectRoom}
                  onNavigate={onNavigate}
                  compactHeader={true}
                />
              </motion.div>
            )}

            {activeStage === 'what_if' && (
              <motion.div
                key="stage-whatif"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24 }}
                className="folio-sheet rounded-2xl p-5"
              >
                <VastuWhatIfSimulator
                  project={activeProject}
                  analysis={activeAnalysis}
                  onUpdateProject={onUpdateProject}
                  onNavigate={onNavigate}
                />
              </motion.div>
            )}

            {activeStage === 'performance_metrics' && performanceMetrics && (
              <motion.div
                key="stage-metrics"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24 }}
                className="folio-sheet rounded-2xl p-5 space-y-6"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="atelier-card rounded-xl p-5">
                    <div className="flex items-center justify-between text-xs text-[#5A625E]">
                      <span>Net Score Improvement</span>
                      <TrendingUp className="w-3.5 h-3.5 text-[#A64E35]" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1.5 font-mono tabular-nums">
                      <span
                        className={`text-2xl font-semibold ${
                          performanceMetrics.netGain >= 0 ? 'text-[#A64E35]' : 'text-[#B42318]'
                        }`}
                      >
                        {performanceMetrics.netGain >= 0 ? '+' : ''}
                        {performanceMetrics.netGain} pts
                      </span>
                      <span className="text-xs text-[#5A625E]">
                        ({performanceMetrics.firstScore} → {activeAnalysis.overallScore})
                      </span>
                    </div>
                    <div className="text-xs text-[#5A625E] mt-1">
                      Across {revisions.length || 1} tracked iteration{revisions.length === 1 ? '' : 's'}
                    </div>
                  </div>

                  <div className="atelier-card rounded-xl p-5">
                    <div className="flex items-center justify-between text-xs text-[#5A625E]">
                      <span>Remaining Uplift Potential</span>
                      <Target className="w-3.5 h-3.5 text-[#B8954F]" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-1.5 font-mono tabular-nums">
                      <span className="text-2xl font-semibold text-[#9E533B]">
                        +{performanceMetrics.remainingPotential} pts
                      </span>
                      <span className="text-xs text-[#5A625E]">
                        Target {performanceMetrics.fullPotentialScore}/100
                      </span>
                    </div>
                    <div className="text-xs text-[#5A625E] mt-1">
                      {performanceMetrics.unaddressedOpportunities.length} unaddressed remedy opportunities
                    </div>
                  </div>

                  <div className="atelier-card rounded-xl p-5">
                    <div className="flex items-center justify-between text-xs text-[#5A625E]">
                      <span>Primary Leverage Stage</span>
                      <Activity className="w-3.5 h-3.5 text-[#A64E35]" />
                    </div>
                    <div className="font-display text-lg font-semibold text-[#1F1916] mt-1.5 truncate">
                      {performanceMetrics.bottleneckStage.stage}{' '}
                      <span className="font-mono text-sm text-[#B4690E] tabular-nums">
                        {performanceMetrics.bottleneckStage.score}/100
                      </span>
                    </div>
                    <div className="text-xs text-[#5A625E] mt-1">
                      Strongest: <strong className="text-[#A64E35]">{performanceMetrics.strongestStage.stage}</strong> ({performanceMetrics.strongestStage.score}/100)
                    </div>
                  </div>

                  <div className="atelier-card rounded-xl p-5">
                    <div className="flex items-center justify-between text-xs text-[#5A625E]">
                      <span>Applied Remedy ROI</span>
                      <History className="w-3.5 h-3.5 text-[#B8954F]" />
                    </div>
                    <div className="font-mono text-2xl font-semibold text-[#1F1916] tabular-nums mt-1.5">
                      +{performanceMetrics.totalAppliedRoi} pts
                    </div>
                    <div className="text-xs text-[#5A625E] mt-1">
                      {performanceMetrics.appliedRemedies.length} active remedies logged
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <div className="xl:col-span-8 atelier-card rounded-xl p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3.5">
                      <div>
                        <h2 className="font-editorial text-2xl font-semibold text-[#1F1916]">
                          Vastu Alignment Improvement Trajectory
                        </h2>
                        <p className="text-xs text-[#5A625E] mt-0.5">
                          Tracks north calibrations, spatial adjustments, and remedies toward the 85-pt excellence benchmark.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onAutoOptimize()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Wand2 className="w-3.5 h-3.5 text-[#DF8565]" />
                        Auto-Optimize &amp; Plot Delta
                      </button>
                    </div>

                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={performanceMetrics.series}
                          margin={{ top: 14, right: 20, left: -8, bottom: 4 }}
                        >
                          <defs>
                            <linearGradient id="vastuScoreFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#A64E35" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#A64E35" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D5" vertical={false} />
                          <XAxis
                            dataKey="step"
                            tick={{ fill: '#5A625E', fontSize: 11 }}
                            axisLine={{ stroke: '#DDD2C6' }}
                            tickLine={false}
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fill: '#5A625E', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <ReferenceLine
                            y={85}
                            stroke="#B8954F"
                            strokeDasharray="4 4"
                            label={{
                              value: '85 pt Excellence',
                              position: 'insideTopRight',
                              fill: '#9E533B',
                              fontSize: 10,
                            }}
                          />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="score"
                            name="Verified Vastu Score"
                            stroke="#A64E35"
                            strokeWidth={2.5}
                            fill="url(#vastuScoreFill)"
                            dot={{ r: 4.5, fill: '#A64E35', stroke: '#FFFFFF', strokeWidth: 2 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="projected"
                            name="Projected Trajectory"
                            stroke="#B8954F"
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            dot={{ r: 4, fill: '#B8954F', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>

                    <form
                      onSubmit={(e) => void handleLogCheckpoint(e)}
                      className="pt-3 border-t border-[#EAE0D5] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <input
                        type="text"
                        placeholder="Checkpoint label (e.g., Realigned Master Bed Head South)..."
                        value={checkpointLabel}
                        onChange={(e) => setCheckpointLabel(e.target.value)}
                        className="sm:col-span-5 px-3 py-2 text-xs bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                      />
                      <input
                        type="text"
                        placeholder="Architectural change note (optional)..."
                        value={checkpointNote}
                        onChange={(e) => setCheckpointNote(e.target.value)}
                        className="sm:col-span-4 px-3 py-2 text-xs bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                      />
                      <button
                        type="submit"
                        disabled={savingCheckpoint}
                        className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        {savingCheckpoint ? 'Saving...' : 'Log Checkpoint'}
                      </button>
                    </form>
                  </div>

                  <div className="xl:col-span-4 space-y-5">
                    <div className="atelier-card rounded-xl p-6 space-y-4">
                      <div className="border-b border-[#EAE0D5] pb-3">
                        <h3 className="font-editorial text-xl font-semibold text-[#1F1916]">
                          7-Stage Benchmark
                        </h3>
                        <p className="text-xs text-[#5A625E]">Sub-system alignment vs 85-pt target</p>
                      </div>

                      <div className="h-56">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={performanceMetrics.stageData}
                            layout="vertical"
                            margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D5" horizontal={false} />
                            <XAxis type="number" domain={[0, 100]} tick={{ fill: '#5A625E', fontSize: 10 }} />
                            <YAxis
                              type="category"
                              dataKey="stage"
                              width={76}
                              tick={{ fill: '#1F1916', fontSize: 11 }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <ReferenceLine x={85} stroke="#B8954F" strokeDasharray="3 3" />
                            <Tooltip />
                            <Bar dataKey="score" radius={[0, 4, 4, 0]} barSize={14}>
                              {performanceMetrics.stageData.map((entry) => (
                                <Cell
                                  key={entry.stage}
                                  fill={
                                    entry.score >= 85
                                      ? '#A64E35'
                                      : entry.score >= 68
                                        ? '#B8954F'
                                        : '#B42318'
                                  }
                                />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {revisions.length > 0 && (
                      <div className="atelier-card rounded-xl p-5 space-y-3">
                        <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#7A817C]">
                          Saved Revision Snapshots ({revisions.length})
                        </h3>
                        <div className="divide-y divide-[#EAE0D5] max-h-44 overflow-y-auto">
                          {revisions.map((rev, idx) => (
                            <div key={rev.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="font-medium text-[#1F1916] truncate">{rev.label}</div>
                                <div className="text-[11px] text-[#5A625E] truncate">
                                  {formatRevisionTimestamp(rev.createdAt, idx)} · {rev.overallScore}/100
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void onRestoreRevision(rev)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1F1916] bg-[#F1E9E0] hover:bg-[#E5DACE] rounded-md cursor-pointer shrink-0"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Restore
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      )}

      {/* ====================================================================
          WARM-PAPER ARCHIVAL FOLIO: CASE STUDIES & PROJECT LEDGER
          ==================================================================== */}
      <div className="folio-sheet rounded-2xl p-6 sm:p-8 space-y-10">
      {/* ====================================================================
          FOCAL ANCHOR 3: CURATED ARCHITECTURAL CASE STUDIES VISUAL GALLERY
          ==================================================================== */}
      {onLoadCaseStudy && (
        <section className="space-y-5" aria-label="Curated Architectural Case Studies">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#9E533B]">
                Curated Atelier Monograph Archive
              </div>
              <h2 className="font-editorial text-3xl font-semibold text-[#1F1916] mt-0.5">
                Architectural Case Studies
              </h2>
            </div>

            {/* Clean Interactive Category Filter */}
            <div className="flex items-center gap-1 p-1 bg-[#E5DACE] rounded-lg">
              {(
                [
                  ['all', 'All Studies'],
                  ['residential', 'Residential'],
                  ['commercial', 'Commercial'],
                  ['hospitality', 'Hospitality'],
                ] as const
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCaseStudyFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    caseStudyFilter === cat
                      ? 'bg-white text-[#A64E35] shadow-xs'
                      : 'text-[#6F6258] hover:text-[#1F1916]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {ARCHITECTURAL_CASE_STUDIES.filter(
              (s) => caseStudyFilter === 'all' || s.category === caseStudyFilter
            ).map((study, idx) => {
              const busy = loadingStudyId === study.id;
              const isLead = idx === 0 && caseStudyFilter === 'all';
              const isLoaded = activeProject?.name.toLowerCase().includes(study.title.toLowerCase());
              return (
                <article
                  key={study.id}
                  onClick={() => void handleOpenCaseStudy(study)}
                  className={`group atelier-card rounded-xl overflow-hidden flex flex-col cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-[#B8954F] ${
                    isLead ? 'md:col-span-2 xl:col-span-2' : ''
                  } ${isLoaded ? 'ring-1 ring-[#B8954F]' : ''}`}
                >
                  {/* Bespoke Architectural Photography Frame */}
                  <div
                    className={`relative overflow-hidden bg-[#18241E] ${
                      isLead ? 'aspect-[16/9] xl:aspect-[21/10]' : 'aspect-[4/3]'
                    }`}
                  >
                    <img
                      src={study.coverImage}
                      alt={`${study.title} — ${study.subtitle}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                    />
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-[#0D1612]/80 via-[#0D1612]/15 to-transparent"
                      aria-hidden="true"
                    />
                    <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between gap-3">
                      <div className="text-[11px] font-mono text-[#E7DFCD] tabular-nums">
                        {study.code} · {study.plotDimensionsLabel} · N {study.northAngleDeg}°
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#F7F2EC] group-hover:text-[#DF8565] transition-colors whitespace-nowrap">
                        {busy ? 'Opening...' : isLoaded ? 'Active in Studio' : 'Open Study'}
                        <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </div>

                  {/* Clean Editorial Monograph Body (Zero Pills) */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="text-xs text-[#727A74]">
                        {study.location} · {study.propertyType}
                      </div>
                      <h3 className="font-editorial text-2xl font-semibold text-[#1F1916] leading-snug group-hover:text-[#A64E35] transition-colors">
                        {study.title}
                      </h3>
                      <p className="text-xs text-[#545D57] leading-relaxed line-clamp-2">
                        {study.vastuNarrative}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#EAE0D5] flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#A64E35] font-medium truncate">
                        <Sparkles className="w-3 h-3 inline mr-1.5 text-[#B8954F]" />
                        {study.remediationOpportunity}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ====================================================================
          FOCAL ANCHOR 4: ACTIVE STUDIO PORTFOLIO LEDGER & COMPARISON
          ==================================================================== */}
      <section className="space-y-4 pt-2" aria-label="Consultancy Projects Portfolio">
        <div className="atelier-card rounded-xl overflow-hidden">
          <div className="px-6 py-5 border-b border-[#EAE0D5] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                Studio Workspace Archive
              </div>
              <h2 className="font-editorial text-2xl font-semibold text-[#1F1916] mt-0.5">
                Active Consultancy Projects ({projects.length})
              </h2>
            </div>

            <div className="flex items-center gap-2.5">
              {projects.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowCompare((s) => !s)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    showCompare
                      ? 'bg-[#A64E35] text-white border-[#A64E35]'
                      : 'bg-[#FBF7F2] text-[#1F1916] border-[#DDD2C6] hover:bg-[#EAE0D5]'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5" />
                  Compare ({compareIds.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('new_project')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Project
              </button>
            </div>
          </div>

          {projects.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Compass className="w-8 h-8 mx-auto text-[#B8954F]" />
              <h3 className="font-editorial text-xl font-semibold text-[#1F1916]">
                No Projects in Workspace Yet
              </h3>
              <p className="text-xs text-[#5A625E] max-w-sm mx-auto">
                Click any Curated Case Study above or start a new custom project to run deterministic 7-stage Vastu analysis.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE0D5]">
              {projects.map((p) => {
                const isActive = activeProject?.id === p.id;
                const isSelectedCompare = compareIds.includes(p.id);
                const schoolName = VASTU_SCHOOLS[p.vastuSchool]?.shortName || 'Traditional';
                const totalRooms = p.floors.reduce((acc, f) => acc + f.rooms.length, 0);

                return (
                  <div
                    key={p.id}
                    onClick={() => onSelectProject(p.id)}
                    className={`px-6 py-4 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                      isActive ? 'bg-[#F3F6F3]' : 'hover:bg-[#FBF7F2]'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3.5">
                      <input
                        type="checkbox"
                        checked={isSelectedCompare}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleCompare(p.id)}
                        aria-label={`Select ${p.name} for comparison`}
                        className="accent-[#A64E35] cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-semibold text-[#1F1916] truncate">
                            {p.name}
                          </span>
                          {isActive && (
                            <span className="text-xs font-medium text-[#A64E35]">· Active</span>
                          )}
                        </div>
                        <div className="text-xs text-[#5E6660] mt-0.5 truncate">
                          {p.propertyType} · {p.location || 'Studio Site'} · {totalRooms} spaces ·{' '}
                          {schoolName} · N {p.northAngleDeg}°
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-[#A64E35]">
                          {p.analysisSummary?.overallScore ?? '—'}/100
                        </div>
                        <div className="text-[10px] text-[#7A817C] font-sans">Alignment</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteProject(p.id);
                        }}
                        className="p-1.5 text-[#7A827E] hover:text-[#B42318] rounded-md transition-colors cursor-pointer"
                        title="Delete Project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Multi-Property Comparison Matrix */}
        {showCompare && (
          <div className="atelier-card rounded-xl p-6">
            <div className="border-b border-[#EAE0D5] pb-3.5 mb-4">
              <h3 className="font-editorial text-2xl font-semibold text-[#1F1916]">
                Multi-Property Vastu Comparison
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Select 2 to 3 properties using the checkboxes above to benchmark Vastu performance side by side.
              </p>
            </div>

            {comparedAnalyses.length < 2 ? (
              <p className="text-xs text-[#5A625E] py-3">
                Check at least 2 projects in the list above to render the comparison matrix.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                      <th className="py-2.5 pr-4 font-medium">Dimension</th>
                      {comparedAnalyses.map(({ project }) => (
                        <th key={project.id} className="py-2.5 px-4 font-semibold text-[#1F1916]">
                          {project.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0D5] font-mono tabular-nums">
                    {[
                      ['Overall Vastu Score', (a: ProjectAnalysisReport) => `${a.overallScore}/100`],
                      [
                        'Projected With Remedies',
                        (a: ProjectAnalysisReport) => `${a.projectedScoreWithRemedies}/100`,
                      ],
                      ['Site Score', (a: ProjectAnalysisReport) => `${a.categoryScores.site}/100`],
                      ['Building Score', (a: ProjectAnalysisReport) => `${a.categoryScores.building}/100`],
                      ['Room Alignment', (a: ProjectAnalysisReport) => `${a.categoryScores.rooms}/100`],
                      [
                        'Brahmasthan Clarity',
                        (a: ProjectAnalysisReport) => `${a.brahmasthanStatus.clearPercentage}%`,
                      ],
                      [
                        'Critical Concerns',
                        (a: ProjectAnalysisReport) =>
                          `${a.concerns.filter((c) => c.severity === 'critical').length}`,
                      ],
                    ].map(([label, getter]) => (
                      <tr key={label as string}>
                        <td className="py-2.5 pr-4 font-sans text-[#5A625E]">{label as string}</td>
                        {comparedAnalyses.map(({ project, analysis }) => (
                          <td key={project.id} className="py-2.5 px-4 text-[#1F1916] font-medium">
                            {(getter as (a: ProjectAnalysisReport) => string)(analysis)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
      </div>

      {/* Contextual Slide-Over Room Dossier Drawer */}
      {activeProject && activeAnalysis && (
        <RoomInspectorDrawer
          project={activeProject}
          analysis={activeAnalysis}
          roomId={inspectedRoomId}
          onClose={() => setInspectedRoomId(null)}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
};
