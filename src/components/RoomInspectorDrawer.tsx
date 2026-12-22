import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Armchair,
  ArrowRight,
  CheckCircle2,
  Compass,
  Layers,
  Wrench,
  X,
} from 'lucide-react';
import {
  NavSectionId,
  ProjectAnalysisReport,
  VastuProject,
} from '../types/vastu';

interface RoomInspectorDrawerProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  roomId: string | null;
  onClose: () => void;
  onNavigate: (section: NavSectionId) => void;
}

export const RoomInspectorDrawer: React.FC<RoomInspectorDrawerProps> = ({
  project,
  analysis,
  roomId,
  onClose,
  onNavigate,
}) => {
  const room = project.floors.flatMap((f) => f.rooms).find((r) => r.id === roomId) || null;
  const roomAnalysis = analysis.roomAnalyses.find((ra) => ra.roomId === roomId) || null;
  const roomConcerns = analysis.concerns.filter(
    (c) =>
      room &&
      (c.targetId === room.id || c.targetId.startsWith(`${room.id}_`) || c.targetName === room.name)
  );
  const furnitureItems =
    analysis.furnitureAudit?.items.filter((i) => i.roomId === roomId) || [];

  const ringR = 24;
  const ringC = 2 * Math.PI * ringR;
  const ringPct = roomAnalysis ? Math.min(100, Math.max(0, roomAnalysis.score)) / 100 : 0;
  const ringColor =
    !roomAnalysis || roomAnalysis.score >= 80
      ? '#6FD6A8'
      : roomAnalysis.score >= 60
        ? '#E8B866'
        : '#F08076';

  return (
    <AnimatePresence>
      {room && roomAnalysis && (
        <>
          {/* Subtle click-away scrim */}
          <motion.div
            key="drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#161210]/48 z-40"
          />

          {/* Slide-over Architectural Dossier Drawer */}
          <motion.aside
            key="drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            aria-label={`Room Vastu dossier for ${room.name}`}
            className="fixed top-0 right-0 bottom-0 w-full max-w-md bg-[#F4F1EA] border-l border-[#24342C] shadow-2xl z-50 flex flex-col"
          >
            {/* Obsidian-Pine Dossier Header with Radial Alignment Ring */}
            <div className="px-6 py-5 bg-[#161210] text-[#F7F2EC] border-b border-[#2E2520] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 60 60" className="w-full h-full -rotate-90" aria-hidden="true">
                    <circle
                      cx="30"
                      cy="30"
                      r={ringR}
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="4"
                    />
                    <circle
                      cx="30"
                      cy="30"
                      r={ringR}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={ringC}
                      strokeDashoffset={ringC * (1 - ringPct)}
                    />
                  </svg>
                  <span className="absolute font-mono text-sm font-bold text-[#F7F2EC] tabular-nums">
                    {roomAnalysis.score}
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
                    Spatial Dossier · Zone {roomAnalysis.direction16}
                  </div>
                  <h3 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5 truncate leading-tight">
                    {room.name}
                  </h3>
                  <div className="text-[11px] text-[#B5A89C] font-mono tabular-nums mt-0.5">
                    {room.width}×{room.height} ft ({Math.round(room.width * room.height)} sq ft) ·
                    Door {room.doorWall || '—'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close room dossier"
                className="p-2 rounded-md text-[#B5A89C] hover:text-white hover:bg-[#1D2B24] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Directional Alignment Summary Card */}
              <div className="atelier-card rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                      Current Sector
                    </div>
                    <div className="font-semibold text-[#1F1916] mt-0.5">
                      {roomAnalysis.direction16} ({roomAnalysis.direction8})
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                      Classical Ideal
                    </div>
                    <div className="font-semibold text-[#A64E35] mt-0.5">
                      {roomAnalysis.idealZones.join(' · ')}
                    </div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#EAE0D5] rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${roomAnalysis.score}%` }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full rounded-full ${
                      roomAnalysis.score >= 80
                        ? 'bg-[#9E533B]'
                        : roomAnalysis.score >= 60
                          ? 'bg-[#C98A2E]'
                          : 'bg-[#B42318]'
                    }`}
                  />
                </div>
              </div>

              {/* Classical Architectural Commentary */}
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A817C] flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-[#B8954F]" />
                  Architectural Vastu Commentary
                </div>
                <div className="atelier-card rounded-xl p-4 text-xs text-[#2B312E] leading-relaxed space-y-2">
                  <p>{roomAnalysis.orientationAnalysis}</p>
                  <p className="text-[#5C635E] border-t border-[#F0EDE5] pt-2">
                    {roomAnalysis.recommendedArrangement}
                  </p>
                </div>
              </div>

              {/* Active Concerns & Non-Structural Remedies */}
              <div className="space-y-2.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A817C] flex items-center justify-between">
                  <span>Diagnostic Findings ({roomConcerns.length})</span>
                  {roomConcerns.length === 0 && (
                    <span className="text-[#9E533B] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Conforming
                    </span>
                  )}
                </div>

                {roomConcerns.length === 0 ? (
                  <div className="rounded-xl bg-[#EDF6F1] border border-[#C6E2D2] p-4 text-xs text-[#A64E35] leading-relaxed">
                    This space aligns comfortably with the selected Vastu framework. Preserve natural daylight, clear circulation, and balanced elemental finishes.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {roomConcerns.map((concern) => {
                      const recOpt =
                        concern.options.find((o) => o.isRecommended) ||
                        concern.options[1] ||
                        concern.options[0];
                      return (
                        <div
                          key={concern.id}
                          className="atelier-card rounded-xl p-4 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1F1916]">
                              <AlertTriangle
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  concern.severity === 'critical'
                                    ? 'text-[#B42318]'
                                    : 'text-[#B4690E]'
                                }`}
                              />
                              <span>{concern.title}</span>
                            </div>
                            <span className="font-mono text-[10px] uppercase text-[#7A817C] shrink-0">
                              {concern.severity}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#5C635E] leading-relaxed">
                            {concern.explanation}
                          </p>
                          {recOpt && (
                            <div className="pt-2.5 border-t border-[#EAE0D5] text-[11px]">
                              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#9E533B]">
                                Recommended Remedy (+{recOpt.expectedScoreGain} pts)
                              </div>
                              <div className="font-medium text-[#1F1916] mt-0.5">{recOpt.title}</div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Furniture Orientation Snapshot */}
              {furnitureItems.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A817C]">
                    Interior Furniture Posture ({furnitureItems.length} blocks)
                  </div>
                  <div className="atelier-card rounded-xl divide-y divide-[#EAE0D5] overflow-hidden">
                    {furnitureItems.slice(0, 5).map((fi) => (
                      <div
                        key={fi.blockId}
                        className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[#1F1916] truncate">{fi.itemName}</span>
                        <span
                          className={`font-mono text-[10px] uppercase shrink-0 ${
                            fi.severity === 'optimal'
                              ? 'text-[#9E533B]'
                              : fi.severity === 'critical'
                                ? 'text-[#B42318]'
                                : 'text-[#B4690E]'
                          }`}
                        >
                          {fi.severity === 'optimal'
                            ? 'Aligned'
                            : fi.severity === 'critical'
                              ? 'Critical'
                              : 'Adjust'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Action Strip */}
            <div className="p-4 bg-white border-t border-[#DDD2C6] grid grid-cols-3 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('drawing_studio');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-[11px] font-medium bg-[#F4F1EA] hover:bg-[#E5DACE] text-[#1F1916] cursor-pointer transition-colors whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-[#A64E35]" />
                CAD Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('furniture_planner');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-[11px] font-medium bg-[#F4F1EA] hover:bg-[#E5DACE] text-[#1F1916] cursor-pointer transition-colors whitespace-nowrap"
              >
                <Armchair className="w-3.5 h-3.5 text-[#B8954F]" />
                Furniture
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('remedy_centre');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-[11px] font-medium bg-[#A64E35] hover:bg-[#8B3E28] text-[#F7F2EC] cursor-pointer transition-colors whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5 text-[#DF8565]" />
                Remedies
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
