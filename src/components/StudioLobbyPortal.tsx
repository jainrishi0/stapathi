import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Compass, Layers, PenTool, Play, ShieldCheck, X } from 'lucide-react';
import { NavSectionId, ProjectAnalysisReport, VastuProject } from '../types/vastu';

interface StudioLobbyPortalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: NavSectionId) => void;
  onOpenPresentation?: () => void;
  activeProject: VastuProject | null;
  activeAnalysis: ProjectAnalysisReport | null;
  visitorName: string;
  onChangeVisitorName: (name: string) => void;
}

interface WingDoor {
  numeral: string;
  floor: string;
  title: string;
  subtitle: string;
  meta: string;
  section?: NavSectionId;
  action?: 'present';
  icon: React.ReactNode;
  cropX: string;
}

export const StudioLobbyPortal: React.FC<StudioLobbyPortalProps> = ({
  open,
  onClose,
  onNavigate,
  onOpenPresentation,
  activeProject,
  activeAnalysis,
  visitorName,
  onChangeVisitorName,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [draftName, setDraftName] = useState(visitorName);

  const floorCount = activeProject?.floors.length ?? 0;
  const roomCount = activeAnalysis?.roomAnalyses.length ?? 0;
  const findingsCount = activeAnalysis?.concerns.length ?? 0;

  const wings: WingDoor[] = [
    {
      numeral: '01',
      floor: 'Ground · Atrium',
      title: 'Project Monograph',
      subtitle: 'Overview, harmony dial & archive',
      meta: activeProject ? `${activeAnalysis?.overallScore ?? '—'}/100` : 'Enter',
      section: 'dashboard',
      icon: <Layers className="w-4 h-4" />,
      cropX: '15%',
    },
    {
      numeral: '02',
      floor: 'West Wing · Studio',
      title: 'CAD Drafting Room',
      subtitle: 'AutoCAD commands & YQArch suite',
      meta: `${roomCount} spaces`,
      section: 'drawing_studio',
      icon: <PenTool className="w-4 h-4" />,
      cropX: '32%',
    },
    {
      numeral: '03',
      floor: 'Upper Court · Terrace',
      title: '3D Solar Courtyard',
      subtitle: 'Massing, light & shadow study',
      meta: `${floorCount} level${floorCount === 1 ? '' : 's'}`,
      section: 'studio_3d',
      icon: <Compass className="w-4 h-4" />,
      cropX: '50%',
    },
    {
      numeral: '04',
      floor: 'North Hall · Review',
      title: 'Spatial & MEP Audits',
      subtitle: 'Site, zones & multi-floor checks',
      meta: `N ${activeProject?.northAngleDeg ?? 0}°`,
      section: 'building_vastu',
      icon: <Compass className="w-4 h-4" />,
      cropX: '64%',
    },
    {
      numeral: '05',
      floor: 'East Wing · Atelier',
      title: 'Remedy Gallery',
      subtitle: 'Balances, furniture & finishes',
      meta: `${findingsCount} notes`,
      section: 'remedy_centre',
      icon: <ShieldCheck className="w-4 h-4" />,
      cropX: '78%',
    },
    {
      numeral: '06',
      floor: 'Top Floor · Theatre',
      title: 'Client Screening',
      subtitle: 'Interactive chapter walkthrough',
      meta: 'Present',
      action: onOpenPresentation ? 'present' : undefined,
      section: onOpenPresentation ? undefined : 'reports',
      icon: <Play className="w-4 h-4" />,
      cropX: '90%',
    },
  ];

  const handleEnterWing = (wing: WingDoor) => {
    const clean = draftName.trim();
    if (clean && clean !== visitorName) {
      onChangeVisitorName(clean);
    }
    onClose();
    if (wing.action === 'present' && onOpenPresentation) {
      onOpenPresentation();
    } else if (wing.section) {
      onNavigate(wing.section);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Sthapati Architectural Building Directory"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 bg-[#110E0C] text-[#F7F2EC] overflow-y-auto flex flex-col justify-between"
        >
          {/* Full-bleed Twilight Architecture Background with Slow Drift */}
          <div className="fixed inset-0 pointer-events-none overflow-hidden">
            <img
              src="/src/assets/images/olivar_atelier_hero_1797876864536.jpg"
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover opacity-35 animate-ken-burns"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#110E0C]/92 via-[#191310]/86 to-[#110E0C]/96" />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 65% 50% at 50% 44%, rgba(200,100,70,0.16), transparent 70%)',
              }}
            />
            <div className="cinema-grain absolute inset-0" />
          </div>

          {/* Minimal Top Bar */}
          <div className="relative z-10 flex items-center justify-between px-6 sm:px-10 py-5 border-b border-[#F7F2EC]/10">
            <div className="flex items-baseline gap-3">
              <span className="font-serif italic text-2xl text-[#F7F2EC]">Sthapati</span>
              <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.26em] text-[#DF8565]">
                House Directory
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#241D19]/80 hover:bg-[#312621] border border-[#F7F2EC]/14 text-xs text-[#E8DFD5] transition-colors cursor-pointer"
            >
              <span>Return to Desk</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Engraved Entrance Plaque + 6 Arched Studio Windows */}
          <div className="relative z-10 max-w-6xl w-full mx-auto px-6 sm:px-10 py-10 space-y-10 flex-1 flex flex-col justify-center">
            <div className="text-center max-w-2xl mx-auto space-y-4">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.28em] text-[#DF8565]">
                Interactive Building Walkthrough
              </div>
              <h2 className="font-serif text-4xl sm:text-5xl lg:text-[54px] font-normal text-[#F7F2EC] leading-[1.06]">
                Step inside{' '}
                <em className="italic text-[#DF8565]">
                  {draftName.trim() ? `${draftName.trim()}’s` : 'the'}
                </em>{' '}
                studio
              </h2>
              <p className="text-sm text-[#C9BEB3] max-w-lg mx-auto">
                Enscribe your name on the doorway plaque, then choose an illuminated arched room to walk straight into that wing.
              </p>

              {/* Engraved Name Plaque (Krupowies-inspired personal entry) */}
              <div className="pt-2 flex justify-center">
                <div className="inline-flex items-center gap-2 bg-[#1D1714]/90 border border-[#C86446]/45 rounded-lg px-4 py-2 shadow-[0_12px_36px_-18px_rgba(200,100,70,0.55)]">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#DF8565] shrink-0">
                    Plaque
                  </span>
                  <span className="text-[#F7F2EC]/20" aria-hidden="true">|</span>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      onChangeVisitorName(e.target.value);
                    }}
                    placeholder="Your surname or studio name…"
                    className="bg-transparent text-sm font-serif italic text-[#F7F2EC] placeholder:text-[#93867B] focus:outline-none w-56 sm:w-64"
                    aria-label="Doorway plaque name"
                  />
                </div>
              </div>
            </div>

            {/* 6 Illuminated Arched Facade Windows (Movie-Advent × Krupowies) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {wings.map((wing, idx) => {
                const isLit = hoveredIdx === idx;
                return (
                  <motion.button
                    key={wing.numeral}
                    type="button"
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.48,
                      delay: 0.05 * idx,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => handleEnterWing(wing)}
                    className="advent-window group rounded-t-[48px] rounded-b-xl overflow-hidden text-left px-6 pt-7 pb-6 min-h-[188px] flex flex-col justify-between cursor-pointer"
                  >
                    {/* Walnut Drafting Desk Interior Peeking Through the Arch */}
                    <img
                      src="/src/assets/images/olivar_drafting_desk_1797876865281.jpg"
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-cover transition-all duration-700"
                      style={{
                        objectPosition: `${wing.cropX} 55%`,
                        opacity: isLit ? 0.34 : 0.12,
                        transform: isLit ? 'scale(1.02)' : 'scale(1.08)',
                      }}
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(22,18,16,0.58) 0%, rgba(22,18,16,0.82) 55%, rgba(17,14,12,0.95) 100%)',
                      }}
                      aria-hidden="true"
                    />

                    {/* Arch Top Transom Bar */}
                    <div className="relative z-10 flex items-center justify-between">
                      <span className="font-serif italic text-3xl text-[#DF8565] leading-none">
                        {wing.numeral}
                      </span>
                      <span className="w-8 h-8 rounded-full border border-[#F7F2EC]/18 group-hover:border-[#DF8565]/70 group-hover:bg-[#C86446]/25 flex items-center justify-center text-[#C9BEB3] group-hover:text-[#F7F2EC] transition-all">
                        {wing.icon}
                      </span>
                    </div>

                    <div className="relative z-10 space-y-1.5 pt-6">
                      <div className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#93867B] group-hover:text-[#DF8565] transition-colors">
                        {wing.floor}
                      </div>
                      <div className="font-serif text-[25px] font-medium text-[#F7F2EC] leading-tight">
                        {wing.title}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#C9BEB3] pt-1">
                        <span className="truncate">{wing.subtitle}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#DF8565] shrink-0">
                          {wing.meta}
                          <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Quiet Footer Note */}
          <div className="relative z-10 px-6 sm:px-10 py-4 border-t border-[#F7F2EC]/10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#93867B]">
            <span>{activeProject?.name || 'No active project loaded'}</span>
            <span>Click any arched room to step inside</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
