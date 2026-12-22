import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  FileText,
  Moon,
  Pause,
  Play,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { resolveProjectCoverImage } from '../data/caseStudies';
import { VASTU_SCHOOLS } from '../data/vastuKnowledge';
import { computeRemedyBoqReport } from '../engine/advancedVastuStudioEngine';
import {
  NavSectionId,
  ProjectAnalysisReport,
  VastuProject,
} from '../types/vastu';
import { AtelierSpatialCanvas } from './AtelierSpatialCanvas';
import { RemedyVisualDiffPanel } from './RemedyVisualDiffPanel';
import { Vastu3DViewer } from './Vastu3DViewer';

interface ClientPresentationModeProps {
  open: boolean;
  initialChapter?: number;
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onClose: () => void;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
  onDownloadPdfDossier?: () => void;
}

const CHAPTERS = [
  { numeral: 'I', short: 'Brief & Orientation', title: 'Architectural Brief & Site Orientation' },
  { numeral: 'II', short: '3D Solar Massing', title: 'Spatial Massing & Solar Journey' },
  { numeral: 'III', short: 'Room Diagnostics', title: 'Room-by-Room Vastu Diagnostic Tour' },
  { numeral: 'IV', short: 'Remedy Blueprint', title: 'Non-Structural Remedial Blueprint' },
  { numeral: 'V', short: 'Executive Sign-Off', title: 'Projected Harmony & Executive Sign-Off' },
] as const;

export const ClientPresentationMode: React.FC<ClientPresentationModeProps> = ({
  open,
  initialChapter = 0,
  project,
  analysis,
  onClose,
  onUpdateProject,
  onNavigate,
  onDownloadPdfDossier,
}) => {
  const [chapterIdx, setChapterIdx] = useState(initialChapter);
  const [activeFloorIdx, setActiveFloorIdx] = useState(0);
  const [spotlightRoomIdx, setSpotlightRoomIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [boardroomDark, setBoardroomDark] = useState(false);

  const safeFloorIdx = Math.min(activeFloorIdx, Math.max(0, project.floors.length - 1));
  const primaryRooms = project.floors[safeFloorIdx]?.rooms || [];
  const spotlightRoom = primaryRooms[spotlightRoomIdx] || primaryRooms[0] || null;
  const spotlightAnalysis = useMemo(
    () =>
      spotlightRoom
        ? analysis.roomAnalyses.find((r) => r.roomId === spotlightRoom.id) || null
        : null,
    [analysis.roomAnalyses, spotlightRoom]
  );

  const boqSummary = useMemo(
    () => computeRemedyBoqReport(project, analysis),
    [project, analysis]
  );

  // Sync requested chapter & spotlight on open or project change
  useEffect(() => {
    if (open) {
      setChapterIdx(Math.max(0, Math.min(CHAPTERS.length - 1, initialChapter)));
      setActiveFloorIdx(0);
      setSpotlightRoomIdx(0);
      setAutoPlay(false);
    }
  }, [open, project.id, initialChapter]);

  // Auto-play chapter advancement timer
  useEffect(() => {
    if (!open || !autoPlay) return;
    const t = window.setInterval(() => {
      setChapterIdx((i) => (i >= CHAPTERS.length - 1 ? 0 : i + 1));
    }, 9000);
    return () => window.clearInterval(t);
  }, [open, autoPlay]);

  // Keyboard navigation (Left/Right arrows, Space auto-play, N presenter notes, Escape)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setAutoPlay(false);
        setChapterIdx((i) => Math.min(CHAPTERS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setAutoPlay(false);
        setChapterIdx((i) => Math.max(0, i - 1));
      } else if (e.key.toLowerCase() === 'n') {
        setShowNotes((v) => !v);
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoPlay((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const schoolMeta = VASTU_SCHOOLS[project.vastuSchool];
  const criticalCount = analysis.concerns.filter((c) => c.severity === 'critical').length;
  const fullProjected = Math.min(
    97,
    Math.max(
      analysis.projectedScoreWithRemedies,
      analysis.overallScore +
        Math.min(
          22,
          analysis.concerns.reduce((acc, c) => acc + (c.options[1]?.expectedScoreGain || 4), 0)
        )
    )
  );
  const scoreUplift = Math.max(0, fullProjected - analysis.overallScore);

  const handleSelectBlueprintRoom = (roomId: string) => {
    const idx = primaryRooms.findIndex((r) => r.id === roomId);
    if (idx >= 0) setSpotlightRoomIdx(idx);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="client-presentation-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className={`fixed inset-0 z-50 flex flex-col overflow-hidden transition-colors duration-200 ${
            boardroomDark ? 'bg-[#0E1512] text-[#F2EEE4]' : 'bg-[#F7F6F2] text-[#231C18]'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={`Client Presentation Mode for ${project.name}`}
        >
          {/* Thin Reading Progress Bar */}
          <div className="h-1 bg-[#1D2B24] w-full shrink-0">
            <motion.div
              className="h-full bg-[#C86446]"
              animate={{ width: `${((chapterIdx + 1) / CHAPTERS.length) * 100}%` }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          {/* Obsidian-Pine Editorial Presentation Top Rail */}
          <header className="h-16 px-6 bg-[#161210] text-[#F1E9E0] border-b border-[#2E2520] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565] shrink-0">
                Client Monograph
              </span>
              <span className="text-[#3C4E44]">/</span>
              <span className="font-editorial text-xl font-semibold text-[#F7F2EC] truncate">
                {project.name}
              </span>
            </div>

            {/* Chapter Timeline Rail */}
            <nav className="hidden lg:flex items-center gap-1" aria-label="Presentation Chapters">
              {CHAPTERS.map((ch, idx) => {
                const active = idx === chapterIdx;
                return (
                  <button
                    key={ch.numeral}
                    type="button"
                    onClick={() => {
                      setAutoPlay(false);
                      setChapterIdx(idx);
                    }}
                    className={`px-3.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#C86446] text-[#161210] font-semibold'
                        : 'bg-transparent text-[#A8B4AC] hover:bg-[#1B2821] hover:text-white'
                    }`}
                  >
                    <span className="font-mono text-[10px] mr-1.5 opacity-80">{ch.numeral}.</span>
                    {ch.short}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAutoPlay((v) => !v)}
                title="Toggle Auto-Play Walkthrough (Space)"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                  autoPlay
                    ? 'bg-[#C86446] text-[#161210] border-[#C86446]'
                    : 'bg-[#1C2A23] text-[#DCE5DF] border-[#2F453A] hover:bg-[#26382F]'
                }`}
              >
                {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span className="hidden xl:inline">{autoPlay ? 'Pause' : 'Auto'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNotes((v) => !v)}
                title="Toggle Presenter Script & Talking Points (N)"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors whitespace-nowrap ${
                  showNotes
                    ? 'bg-[#C86446] text-[#161210] border-[#C86446]'
                    : 'bg-[#1C2A23] text-[#DCE5DF] border-[#2F453A] hover:bg-[#26382F]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setBoardroomDark((v) => !v)}
                title="Switch Monograph Light / Boardroom Dark Projection Mode"
                className="p-1.5 text-[#DCE5DF] bg-[#1C2A23] hover:bg-[#26382F] border border-[#2F453A] rounded-md cursor-pointer transition-colors"
                aria-label="Toggle Boardroom Dark Theme"
              >
                {boardroomDark ? <Sun className="w-3.5 h-3.5 text-[#DF8565]" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
              {onDownloadPdfDossier && (
                <button
                  type="button"
                  onClick={onDownloadPdfDossier}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F1E9E0] bg-[#1C2A23] hover:bg-[#26382F] border border-[#2F453A] rounded-md cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Exit
              </button>
            </div>
          </header>

          {/* Collapsible Live Presenter Talking Points Drawer */}
          {showNotes && (
            <div className="bg-[#18241E] text-[#EDE9DF] border-b border-[#293B32] px-6 py-3 shrink-0">
              <div className="max-w-6xl mx-auto flex flex-wrap items-start justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-4xl">
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                    Presenter Talking Points · Chapter {CHAPTERS[chapterIdx].numeral}
                  </div>
                  <p className="leading-relaxed text-[#DCE6DF]">
                    {chapterIdx === 0
                      ? `Open by grounding ${project.clientName || 'the client'} in True North (${project.northAngleDeg}°) and the ${project.siteData.mainGatePada} main entrance. Baseline Vastu alignment is ${analysis.overallScore}/100 with ${analysis.brahmasthanStatus.clearPercentage}% central Brahmasthan clarity.`
                      : chapterIdx === 1
                        ? `Scrub the 3D solar arc from 07:30 Ishanya morning light to dusk to illustrate daylight penetration across N/E openings and thermal shading along South/West walls.`
                        : chapterIdx === 2
                          ? `Walk room-by-room starting with ${spotlightRoom?.name || 'the primary suite'} (${spotlightAnalysis?.score ?? analysis.overallScore}/100 in ${spotlightAnalysis?.direction16 || 'active zone'}). Click any floor room directly to answer client questions live.`
                          : chapterIdx === 3
                            ? `Slide the brass split curtain to demonstrate how ${analysis.concerns.length} findings resolve without demolition—lifting overall conformance from ${analysis.overallScore} to ${fullProjected}/100 (+${scoreUplift} pts).`
                            : `Close with the 7-stage conformance summary${boqSummary.items.length > 0 ? ` and ${boqSummary.totalDurationDays}-day execution schedule` : ''}, then export the print-ready A4 PDF monograph.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNotes(false)}
                  className="text-[11px] font-mono text-[#A6B6AC] hover:text-white cursor-pointer"
                >
                  Hide (N)
                </button>
              </div>
            </div>
          )}

          {/* Animated Chapter Stage */}
          <main className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
            <div className="max-w-6xl mx-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`chapter_${chapterIdx}`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6"
                >
                  {/* Chapter Kicker & Headline */}
                  <div
                    className={`flex flex-wrap items-end justify-between gap-4 border-b pb-4 ${
                      boardroomDark ? 'border-[#25362D]' : 'border-[#DDD2C6]'
                    }`}
                  >
                    <div>
                      <div
                        className={`font-mono text-[10px] uppercase tracking-[0.18em] ${
                          boardroomDark ? 'text-[#DF8565]' : 'text-[#9E533B]'
                        }`}
                      >
                        Chapter {CHAPTERS[chapterIdx].numeral} · {project.location}
                      </div>
                      <h2
                        className={`font-editorial text-3xl sm:text-4xl font-semibold mt-1 leading-tight ${
                          boardroomDark ? 'text-[#F7F2EC]' : 'text-[#231C18]'
                        }`}
                      >
                        {CHAPTERS[chapterIdx].title}
                      </h2>
                    </div>
                    <div
                      className={`font-mono text-xs tabular-nums ${
                        boardroomDark ? 'text-[#A8B6AE]' : 'text-[#5C635E]'
                      }`}
                    >
                      True North {project.northAngleDeg}° · {schoolMeta.name}
                    </div>
                  </div>

                  {/* CHAPTER I: Architectural Brief & Site Orientation */}
                  {chapterIdx === 0 && (
                    <div className="space-y-6">
                      {/* Full-Width Monograph Architectural Cover Photograph */}
                      <div className="relative h-64 sm:h-72 rounded-xl overflow-hidden bg-[#161210] border border-[#24342C]">
                        <img
                          src={resolveProjectCoverImage(project)}
                          alt={`${project.name} architectural view`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0D1612]/90 via-[#0D1612]/30 to-transparent" />
                        <div className="absolute bottom-5 left-6 right-6 flex flex-wrap items-end justify-between gap-4 text-[#F7F2EC]">
                          <div>
                            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
                              Commissioned Monograph · {project.clientName}
                            </div>
                            <div className="font-editorial text-3xl sm:text-4xl font-semibold mt-0.5">
                              {project.name}
                            </div>
                          </div>
                          <div className="font-mono text-xs text-[#DFD8C8] tabular-nums">
                            {project.location} · {project.plotAreaSqFt.toLocaleString()} sq ft · True North {project.northAngleDeg}°
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                        <div className="lg:col-span-7 atelier-card rounded-xl p-7 flex flex-col justify-between gap-6">
                          <div className="space-y-4">
                            <p className="font-editorial italic text-2xl text-[#242B27] leading-snug">
                              “Spatial harmony begins with True North calibration, unburdened zenithal openness at the Brahmasthan, and purposeful alignment of water, fire, and quiet earth anchors.”
                            </p>
                            <p className="text-sm text-[#4A514D] leading-relaxed">
                              Prepared for <strong className="text-[#1F1916]">{project.clientName}</strong>, this architectural Vastu audit evaluates{' '}
                              <strong className="text-[#1F1916]">{project.name}</strong> ({project.propertyType}) across 7 deterministic spatial disciplines—site topography, 32-Pada entrance orientation, structural envelope, 16-zone room placement, interior furniture posture, Pancha Mahabhuta balance, and botanical landscape zoning.
                            </p>
                          </div>

                          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-4 pt-5 border-t border-[#DDD2C6] text-xs">
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Site Envelope
                              </dt>
                              <dd className="font-mono font-semibold text-[#1F1916] mt-1 tabular-nums">
                                {project.plotAreaSqFt.toLocaleString()} sq ft Plot
                              </dd>
                            </div>
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Built-Up Program
                              </dt>
                              <dd className="font-mono font-semibold text-[#1F1916] mt-1 tabular-nums">
                                {project.builtUpAreaSqFt.toLocaleString()} sq ft · {project.floors.length} Level(s)
                              </dd>
                            </div>
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Main Gate Pada
                              </dt>
                              <dd className="font-medium text-[#A64E35] mt-1">
                                {project.siteData.mainGatePada || project.siteData.mainGateDirection}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Plot Drainage Slope
                              </dt>
                              <dd className="font-medium text-[#1F1916] mt-1">
                                Toward {project.siteData.slopeDirection}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Brahmasthan Core
                              </dt>
                              <dd className="font-mono font-semibold text-[#9E533B] mt-1 tabular-nums">
                                {analysis.brahmasthanStatus.clearPercentage}% Clear
                              </dd>
                            </div>
                            <div>
                              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                Priority Findings
                              </dt>
                              <dd className="font-mono font-semibold text-[#1F1916] mt-1 tabular-nums">
                                {criticalCount} Critical · {analysis.concerns.length} Total
                              </dd>
                            </div>
                          </dl>
                        </div>

                        {/* Right Plate: Animated Score Index & Brass True North Compass */}
                        <div className="lg:col-span-5 rounded-xl bg-[#161210] text-[#F7F2EC] p-7 flex flex-col justify-between gap-6 border border-[#2E2520]">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#E6D5A9]">
                              Baseline Vastu Index
                            </div>
                            <div className="font-mono text-6xl font-bold tabular-nums mt-2 tracking-tight">
                              {analysis.overallScore}
                              <span className="text-xl font-normal text-white/60">/100</span>
                            </div>
                            <div className="text-xs text-[#EBD8CC] mt-2">
                              Projected after zero-demolition remedies:{' '}
                              <span className="font-mono font-semibold text-[#E6D5A9] tabular-nums">
                                {fullProjected}/100 (+{scoreUplift} pts)
                              </span>
                            </div>
                          </div>

                          {/* Brass SVG True North Dial */}
                          <svg viewBox="0 0 96 96" className="w-24 h-24 shrink-0">
                            <circle
                              cx="48"
                              cy="48"
                              r="42"
                              fill="none"
                              stroke="#E6D5A9"
                              strokeOpacity="0.35"
                              strokeWidth="1.2"
                            />
                            <circle
                              cx="48"
                              cy="48"
                              r="32"
                              fill="none"
                              stroke="#E6D5A9"
                              strokeOpacity="0.2"
                              strokeDasharray="3 3"
                            />
                            <g transform={`translate(48,48) rotate(${project.northAngleDeg})`}>
                              <polygon points="0,-30 6,0 0,-5 -6,0" fill="#E6D5A9" />
                              <polygon points="0,30 5,0 0,5 -5,0" fill="#FFFFFF" fillOpacity="0.4" />
                              <text
                                x="0"
                                y="-34"
                                textAnchor="middle"
                                fontSize="9"
                                fontWeight="700"
                                fill="#E6D5A9"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                N
                              </text>
                            </g>
                          </svg>
                        </div>

                        <div className="space-y-2.5 pt-4 border-t border-white/15">
                          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E6D5A9]">
                            Site &amp; Brahmasthan Summary
                          </div>
                          <p className="text-xs text-[#EBD8CC] leading-relaxed">
                            {analysis.brahmasthanStatus.summary}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] font-mono text-[#E6D5A9] pt-1">
                            <Compass className="w-3.5 h-3.5" />
                            <span>
                              True North locked at {project.northAngleDeg}° · Road on{' '}
                              {project.siteData.roadSides.join(', ')}
                            </span>
                          </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* CHAPTER II: Live 3D Solar Massing & Shadow Journey */}
                  {chapterIdx === 1 && (
                    <div className="space-y-4">
                      <p className="text-sm text-[#4A514D] max-w-3xl leading-relaxed">
                        Explore the architectural volume interactively below. Scrub the True-North solar arc from early{' '}
                        <strong className="text-[#231C18]">Ishanya Morning</strong> sunlight through{' '}
                        <strong className="text-[#231C18]">Solar Noon</strong> and{' '}
                        <strong className="text-[#231C18]">Golden Dusk</strong>, or switch camera viewpoints to evaluate the entrance approach and central courtyard.
                      </p>
                      <Vastu3DViewer
                        project={project}
                        analysis={analysis}
                        onUpdateProject={onUpdateProject}
                        compactHero
                        initialSolarHour={8.5}
                      />
                    </div>
                  )}

                  {/* CHAPTER III: Interactive Room-by-Room Diagnostic Tour */}
                  {chapterIdx === 2 && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-7">
                        <AtelierSpatialCanvas
                          project={project}
                          analysis={analysis}
                          selectedRoomId={spotlightRoom?.id || null}
                          onSelectRoom={handleSelectBlueprintRoom}
                          heightClass="h-[460px]"
                        />
                      </div>

                      <div className="lg:col-span-5 bg-white border border-[#DDD2C6] p-6 space-y-5">
                        <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
                          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                            Space Spotlight {spotlightRoomIdx + 1} of {primaryRooms.length}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setSpotlightRoomIdx((i) =>
                                  i <= 0 ? Math.max(0, primaryRooms.length - 1) : i - 1
                                )
                              }
                              aria-label="Previous room"
                              className="p-1.5 border border-[#DDD2C6] hover:bg-[#F7F2EC] cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSpotlightRoomIdx((i) =>
                                  i >= primaryRooms.length - 1 ? 0 : i + 1
                                )
                              }
                              aria-label="Next room"
                              className="p-1.5 border border-[#DDD2C6] hover:bg-[#F7F2EC] cursor-pointer"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {spotlightRoom && spotlightAnalysis ? (
                          <div className="space-y-4">
                            <div>
                              <h3 className="font-editorial text-2xl font-semibold text-[#231C18]">
                                {spotlightRoom.name}
                              </h3>
                              <div className="font-mono text-xs text-[#5C635E] tabular-nums mt-0.5">
                                Zone {spotlightAnalysis.direction16} ({spotlightAnalysis.direction8}) ·{' '}
                                {spotlightRoom.width}×{spotlightRoom.height} ft
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-baseline justify-between text-xs">
                                <span className="font-mono text-[10px] uppercase text-[#7A817C]">
                                  Space Alignment Score
                                </span>
                                <span
                                  className={`font-mono text-lg font-bold tabular-nums ${
                                    spotlightAnalysis.score >= 80
                                      ? 'text-[#9E533B]'
                                      : spotlightAnalysis.score >= 60
                                        ? 'text-[#B4690E]'
                                        : 'text-[#B42318]'
                                  }`}
                                >
                                  {spotlightAnalysis.score}/100
                                </span>
                              </div>
                              <div className="h-2 bg-[#EAE0D5] overflow-hidden">
                                <motion.div
                                  key={spotlightRoom.id}
                                  initial={{ width: 0 }}
                                  animate={{ width: `${spotlightAnalysis.score}%` }}
                                  transition={{ duration: 0.45 }}
                                  className={`h-full ${
                                    spotlightAnalysis.score >= 80
                                      ? 'bg-[#9E533B]'
                                      : spotlightAnalysis.score >= 60
                                        ? 'bg-[#C98A2E]'
                                        : 'bg-[#B42318]'
                                  }`}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#EAE0D5]">
                              <div>
                                <div className="font-mono text-[10px] uppercase text-[#7A817C]">
                                  Classical Ideal Zones
                                </div>
                                <div className="font-medium text-[#A64E35] mt-0.5">
                                  {spotlightAnalysis.idealZones.join(' · ')}
                                </div>
                              </div>
                              <div>
                                <div className="font-mono text-[10px] uppercase text-[#7A817C]">
                                  Status Verdict
                                </div>
                                <div className="font-medium uppercase text-[#231C18] mt-0.5">
                                  {spotlightAnalysis.status}
                                </div>
                              </div>
                            </div>

                            <div className="text-xs text-[#3B403D] leading-relaxed bg-[#F7F2EC] border border-[#DDD2C6] p-3.5 space-y-1.5">
                              <p>{spotlightAnalysis.orientationAnalysis}</p>
                              <p className="text-[#5C635E]">{spotlightAnalysis.recommendedArrangement}</p>
                            </div>

                            {/* Quick room index selector (with multi-floor switcher when applicable) */}
                            <div className="pt-2 border-t border-[#EAE0D5]">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                                  Jump to Any Room
                                </div>
                                {project.floors.length > 1 && (
                                  <div className="flex items-center gap-1">
                                    {project.floors.map((fl, fIdx) => (
                                      <button
                                        key={fl.id}
                                        type="button"
                                        onClick={() => {
                                          setActiveFloorIdx(fIdx);
                                          setSpotlightRoomIdx(0);
                                        }}
                                        className={`px-2 py-0.5 text-[10px] font-mono border cursor-pointer ${
                                          fIdx === safeFloorIdx
                                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                                            : 'bg-white text-[#5C635E] border-[#DDD2C6] hover:border-[#A64E35]'
                                        }`}
                                      >
                                        F{fIdx + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
                                {primaryRooms.map((rm, idx) => {
                                  const ra = analysis.roomAnalyses.find((a) => a.roomId === rm.id);
                                  const isCur = idx === spotlightRoomIdx;
                                  return (
                                    <button
                                      key={rm.id}
                                      type="button"
                                      onClick={() => setSpotlightRoomIdx(idx)}
                                      className={`px-2.5 py-1.5 text-left text-[11px] border flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                                        isCur
                                          ? 'bg-[#A64E35] text-white border-[#A64E35]'
                                          : 'bg-[#F7F2EC] text-[#231C18] border-[#DDD2C6] hover:border-[#A64E35]'
                                      }`}
                                    >
                                      <span className="truncate">{rm.name}</span>
                                      <span className="font-mono text-[10px] tabular-nums shrink-0 opacity-85">
                                        {ra?.score ?? '—'}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}

                  {/* CHAPTER IV: Non-Structural Remedial Blueprint */}
                  {chapterIdx === 3 && (
                    <div className="space-y-4">
                      <p className="text-sm text-[#4A514D] max-w-3xl leading-relaxed">
                        Drag the brass curtain across the floor plan below to demonstrate how targeted non-structural remedies—furniture orientation, elemental finish tuning, and brass/copper CAD layer interventions—resolve spatial conflicts without structural demolition.
                      </p>
                      <RemedyVisualDiffPanel
                        project={project}
                        analysis={analysis}
                        projectedScoreOverride={fullProjected}
                        compact
                      />
                    </div>
                  )}

                  {/* CHAPTER V: Projected Harmony & Executive Sign-Off */}
                  {chapterIdx === 4 && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-7 bg-white border border-[#DDD2C6] p-6 space-y-5">
                        <div className="border-b border-[#EAE0D5] pb-4 flex flex-wrap items-end justify-between gap-4">
                          <div>
                            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                              7-Stage Conformance Summary
                            </div>
                            <h3 className="font-editorial text-2xl font-semibold text-[#231C18] mt-0.5">
                              Holistic Architectural Alignment
                            </h3>
                          </div>
                          <div className="font-mono text-2xl font-bold tabular-nums text-[#A64E35]">
                            {analysis.overallScore} → {fullProjected}
                            <span className="text-xs font-normal text-[#9E533B] ml-1.5">
                              (+{scoreUplift} pts)
                            </span>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {(
                            [
                              ['Site & Plot Geometry', analysis.categoryScores.site],
                              ['Building Envelope & Structure', analysis.categoryScores.building],
                              ['Room Zoning (16 Directions)', analysis.categoryScores.rooms],
                              ['Interior Furniture Posture', analysis.categoryScores.furniture],
                              ['Pancha Mahabhuta Elements', analysis.categoryScores.elements],
                              ['Colour & Material Palette', analysis.categoryScores.colours],
                              ['Botanical Landscape', analysis.categoryScores.landscape],
                            ] as const
                          ).map(([label, val]) => (
                            <div key={label} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-[#2E3330] font-medium">{label}</span>
                                <span className="font-mono font-semibold tabular-nums text-[#231C18]">
                                  {val}/100
                                </span>
                              </div>
                              <div className="h-1.5 bg-[#EAE0D5] overflow-hidden">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${val}%` }}
                                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                                  className={`h-full ${
                                    val >= 80
                                      ? 'bg-[#9E533B]'
                                      : val >= 65
                                        ? 'bg-[#9E533B]'
                                        : 'bg-[#B42318]'
                                  }`}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="lg:col-span-5 space-y-4">
                        <div className="bg-white border border-[#DDD2C6] p-6 space-y-4">
                          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                            Pancha Mahabhuta Equilibrium
                          </div>
                          <div className="grid grid-cols-5 gap-2 text-center">
                            {Object.entries(analysis.elementBalance).map(([el, val]) => (
                              <div key={el} className="bg-[#F7F2EC] border border-[#DDD2C6] py-3 px-1">
                                <div className="font-mono text-base font-bold text-[#A64E35] tabular-nums">
                                  {val}
                                </div>
                                <div className="text-[10px] text-[#5C635E] mt-0.5">{el}</div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {boqSummary.items.length > 0 && (
                          <div className="bg-white border border-[#DDD2C6] p-5 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                                Live Remedy BOQ &amp; Execution Schedule
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-[#A64E35] tabular-nums">
                                {boqSummary.completionPct}% Complete
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-3 text-xs">
                              <div className="bg-[#F7F2EC] border border-[#DDD2C6] p-2.5">
                                <div className="font-mono text-[10px] text-[#7A817C] uppercase">
                                  Estimated Budget
                                </div>
                                <div className="font-mono text-sm font-bold text-[#231C18] tabular-nums mt-0.5">
                                  {boqSummary.currency === 'INR'
                                    ? `₹${Math.round(boqSummary.grandTotalDisplay).toLocaleString('en-IN')}`
                                    : `$${Math.round(boqSummary.grandTotalDisplay).toLocaleString('en-US')}`}
                                </div>
                              </div>
                              <div className="bg-[#F7F2EC] border border-[#DDD2C6] p-2.5">
                                <div className="font-mono text-[10px] text-[#7A817C] uppercase">
                                  Timeline Window
                                </div>
                                <div className="font-mono text-sm font-bold text-[#231C18] tabular-nums mt-0.5">
                                  {boqSummary.totalDurationDays}d ({boqSummary.totalDurationWeeks}w)
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="bg-[#A64E35] text-[#F7F2EC] p-6 space-y-4 border border-[#143326]">
                          <div className="flex items-center gap-2 text-[#E6D5A9] font-mono text-[10px] uppercase tracking-[0.16em]">
                            <Sparkles className="w-3.5 h-3.5" />
                            Client Deliverable Ready
                          </div>
                          <h4 className="font-editorial text-2xl font-semibold leading-snug">
                            Export Print-Ready Architectural Vastu Dossier
                          </h4>
                          <p className="text-xs text-[#EBD8CC] leading-relaxed">
                            Capture all room scores, 32-Pada entrance verdicts, and selected non-structural remedy prescriptions into a formatted consultancy PDF report.
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onNavigate('reports');
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#E6D5A9] hover:bg-[#DEC88F] text-[#231C18] transition-colors cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Open PDF Report Studio
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onNavigate('remedy_centre');
                              }}
                              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-white border border-white/25 hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              Apply Batch Remedies
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>

          {/* Editorial Bottom Chapter Navigation Bar */}
          <footer className="h-14 px-5 bg-white border-t border-[#DDD2C6] flex items-center justify-between gap-4 shrink-0">
            <button
              type="button"
              disabled={chapterIdx === 0}
              onClick={() => setChapterIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {chapterIdx > 0 ? CHAPTERS[chapterIdx - 1].short : 'Beginning'}
            </button>

            <div className="text-[11px] font-mono text-[#7A817C] hidden md:block">
              ← / → Chapters · Space Auto-Play · N Presenter Notes · Esc Exit
            </div>

            {chapterIdx < CHAPTERS.length - 1 ? (
              <button
                type="button"
                onClick={() => setChapterIdx((i) => Math.min(CHAPTERS.length - 1, i + 1))}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer transition-colors"
              >
                Next: {CHAPTERS[chapterIdx + 1].short}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer transition-colors"
              >
                Finish Walkthrough
              </button>
            )}
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
