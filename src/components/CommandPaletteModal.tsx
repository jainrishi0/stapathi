import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Armchair,
  ArrowRight,
  BookOpen,
  Box,
  Building2,
  Compass,
  Download,
  FileText,
  FolderPlus,
  History,
  Hotel,
  Layers,
  LayoutDashboard,
  MapPin,
  Palette,
  PenTool,
  Play,
  Plug,
  Redo2,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareStack,
  Store,
  Trees,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { ARCHITECTURAL_CASE_STUDIES, ArchitecturalCaseStudy } from '../data/caseStudies';
import { NavSectionId, ProjectAnalysisReport, VastuProject } from '../types/vastu';

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  projects: VastuProject[];
  activeProject: VastuProject | null;
  activeAnalysis: ProjectAnalysisReport | null;
  canUndo: boolean;
  canRedo: boolean;
  onNavigate: (section: NavSectionId) => void;
  onFocusRoom: (roomId: string, targetSection?: NavSectionId) => void;
  onSelectProject: (projectId: string) => void;
  onLoadCaseStudy: (study: ArchitecturalCaseStudy) => Promise<void>;
  onAutoOptimize: () => Promise<void>;
  onOpenPresentation: (chapterIdx?: number) => void;
  onDownloadPdfDossier: () => void;
  onOpenUploadModal: () => void;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onRotateNorthBy: (deltaDeg: number) => Promise<void>;
  onSetNorthAngle?: (deg: number) => Promise<void>;
  onOpenRevisions?: () => void;
  onAutoHarmonizeColours?: () => Promise<void>;
}

interface CommandItem {
  id: string;
  group: 'Quick Actions' | 'Project Rooms' | 'Active Concerns' | 'Studio Modules' | 'Case Studies & Projects';
  title: string;
  subtitle: string;
  meta?: string;
  metaTone?: 'good' | 'warn' | 'crit' | 'neutral';
  icon: React.ReactNode;
  keywords: string;
  run: () => void;
  roomId?: string;
}

const STUDIO_MODULES: { id: NavSectionId; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', desc: 'Executive overview, blueprint plate & live metrics', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'drawing_studio', label: 'Drawing Studio', desc: 'Interactive 2D floorplan with live drag-and-score', icon: <PenTool className="w-4 h-4" /> },
  { id: 'studio_3d', label: '3D Vastu Model', desc: 'Interactive Three.js solar massing & camera presets', icon: <Box className="w-4 h-4" /> },
  { id: 'furniture_planner', label: 'Furniture Planner', desc: 'Bed head, stove & seating directional audit', icon: <Armchair className="w-4 h-4" /> },
  { id: 'remedy_centre', label: 'Remedy Centre', desc: 'Non-structural 3-tier remedies & visual diff comparator', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'ai_consultant', label: 'AI Vastu Consultant', desc: 'Interactive advisory chat, visual audit & voice guide', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'reports', label: 'Reports & Dossier', desc: 'A4 PDF monograph, print plate, DXF, SVG & CSV', icon: <FileText className="w-4 h-4" /> },
  { id: 'client_review', label: 'Client Review Links & Pins', desc: 'Publish cloud review links & manage pinned spatial client comments', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'site_vastu', label: 'Site Vastu', desc: 'Plot geometry, roads, slope & 32-pada gate analysis', icon: <MapPin className="w-4 h-4" /> },
  { id: 'building_vastu', label: 'Building Vastu', desc: 'Massing, staircase rotation, water tanks & setbacks', icon: <Building2 className="w-4 h-4" /> },
  { id: 'room_vastu', label: 'Room Vastu Matrix', desc: 'Room-by-room directional conformance schedule', icon: <SquareStack className="w-4 h-4" /> },
  { id: 'landscape_vastu', label: 'Landscape Vastu', desc: 'Outdoor water features, flora & perimeter massing', icon: <Trees className="w-4 h-4" /> },
  { id: 'colour_studio', label: 'Colour Studio', desc: 'Directional palettes & natural material swatches', icon: <Palette className="w-4 h-4" /> },
  { id: 'commercial_vastu', label: 'Commercial Vastu', desc: 'Offices, retail, cash zones & leadership desks', icon: <Store className="w-4 h-4" /> },
  { id: 'hospitality_vastu', label: 'Hospitality Vastu', desc: 'Hotels, dining, kitchens & wellness suites', icon: <Hotel className="w-4 h-4" /> },
  { id: 'cad_plugin', label: 'CAD Plugin Suite', desc: 'AutoLISP, Revit Python, Rhino & WebView bridge', icon: <Plug className="w-4 h-4" /> },
  { id: 'knowledge_library', label: 'Knowledge Library', desc: '16 zones, 32 padas, Ayadi calculator & glossary', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'new_project', label: 'New Vastu Project', desc: 'Create a custom floorplan or start from a template', icon: <FolderPlus className="w-4 h-4" /> },
  { id: 'settings', label: 'Studio Settings', desc: 'Firm branding, default Vastu school & revisions', icon: <Settings className="w-4 h-4" /> },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  projects,
  activeProject,
  activeAnalysis,
  canUndo,
  canRedo,
  onNavigate,
  onFocusRoom,
  onSelectProject,
  onLoadCaseStudy,
  onAutoOptimize,
  onOpenPresentation,
  onDownloadPdfDossier,
  onOpenUploadModal,
  onUndo,
  onRedo,
  onRotateNorthBy,
  onSetNorthAngle,
  onOpenRevisions,
  onAutoHarmonizeColours,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 25);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    if (activeProject) {
      list.push(
        {
          id: 'act_present',
          group: 'Quick Actions',
          title: 'Launch Client Presentation Mode',
          subtitle: 'Fullscreen 5-chapter architectural walkthrough',
          meta: 'Shift+P',
          icon: <Play className="w-4 h-4 text-[#DF8565]" />,
          keywords: 'present story walkthrough slides client fullscreen',
          run: () => {
            onClose();
            onOpenPresentation();
          },
        },
        {
          id: 'act_pdf',
          group: 'Quick Actions',
          title: 'Download Architectural PDF Dossier',
          subtitle: `Generate A4 monograph for ${activeProject.name}`,
          meta: '1-Click PDF',
          icon: <Download className="w-4 h-4 text-[#6FD6A8]" />,
          keywords: 'pdf export report download dossier print client brief',
          run: () => {
            onClose();
            onDownloadPdfDossier();
          },
        },
        {
          id: 'act_optimize',
          group: 'Quick Actions',
          title: 'Run Autonomous Vastu Optimization',
          subtitle: 'Apply constraint-safe remedies, colours & furniture alignment',
          meta: activeAnalysis
            ? `${activeAnalysis.overallScore} → ${activeAnalysis.projectedScoreWithRemedies}`
            : undefined,
          metaTone: 'good',
          icon: <Wand2 className="w-4 h-4 text-[#DF8565]" />,
          keywords: 'auto optimize fix all remedy harmonize score boost',
          run: () => {
            onClose();
            void onAutoOptimize();
          },
        },
        {
          id: 'act_upload',
          group: 'Quick Actions',
          title: 'Upload CAD / PDF / Image Floor Plan',
          subtitle: 'Import DXF, SVG, PDF, or raster plan with North calibration',
          icon: <Upload className="w-4 h-4 text-[#A9BAB0]" />,
          keywords: 'upload import cad dxf svg pdf image floorplan',
          run: () => {
            onClose();
            onOpenUploadModal();
          },
        },
        {
          id: 'act_north_15',
          group: 'Quick Actions',
          title: 'Rotate True North +15°',
          subtitle: `Current bearing N ${activeProject.northAngleDeg}° → ${(activeProject.northAngleDeg + 15) % 360}°`,
          icon: <Compass className="w-4 h-4 text-[#DF8565]" />,
          keywords: 'north compass rotate bearing orientation angle plus clockwise',
          run: () => {
            void onRotateNorthBy(15);
            onClose();
          },
        },
        {
          id: 'act_north_minus15',
          group: 'Quick Actions',
          title: 'Rotate True North -15°',
          subtitle: `Current bearing N ${activeProject.northAngleDeg}° → ${(activeProject.northAngleDeg + 345) % 360}°`,
          icon: <Compass className="w-4 h-4 text-[#A9BAB0]" />,
          keywords: 'north compass rotate bearing orientation angle minus counter',
          run: () => {
            void onRotateNorthBy(-15);
            onClose();
          },
        }
      );

      if (onSetNorthAngle && activeProject.northAngleDeg !== 0) {
        list.push({
          id: 'act_north_reset',
          group: 'Quick Actions',
          title: 'Reset True North to 0°',
          subtitle: `Re-align plan North from ${activeProject.northAngleDeg}° back to 0°`,
          icon: <Compass className="w-4 h-4 text-[#6FD6A8]" />,
          keywords: 'north reset zero compass default bearing',
          run: () => {
            void onSetNorthAngle(0);
            onClose();
          },
        });
      }

      if (onOpenRevisions) {
        list.push({
          id: 'act_revisions',
          group: 'Quick Actions',
          title: 'Open Visual Revision Timeline & Ghost Diff',
          subtitle: 'Compare saved milestones side-by-side or with ghost overlay',
          meta: 'Timeline',
          icon: <History className="w-4 h-4 text-[#DF8565]" />,
          keywords: 'revisions history timeline diff compare ghost overlay milestone snapshot',
          run: () => {
            onClose();
            onOpenRevisions();
          },
        });
      }

      if (onAutoHarmonizeColours) {
        list.push({
          id: 'act_harmonize_colours',
          group: 'Quick Actions',
          title: 'Auto-Harmonize All Room Colours (2D & 3D)',
          subtitle: 'Apply element-aligned wall paints & materials straight to 2D & 3D',
          meta: 'Live Sync',
          metaTone: 'good',
          icon: <Palette className="w-4 h-4 text-[#6FD6A8]" />,
          keywords: 'colour color paint palette harmonize material 3d studio swatch',
          run: () => {
            onClose();
            void onAutoHarmonizeColours();
          },
        });
      }

      if (canUndo) {
        list.push({
          id: 'act_undo',
          group: 'Quick Actions',
          title: 'Undo Last Architectural Change',
          subtitle: 'Revert previous spatial or remedy adjustment',
          meta: '⌘Z',
          icon: <Undo2 className="w-4 h-4 text-[#A9BAB0]" />,
          keywords: 'undo revert back history',
          run: () => {
            onClose();
            void onUndo();
          },
        });
      }
      if (canRedo) {
        list.push({
          id: 'act_redo',
          group: 'Quick Actions',
          title: 'Redo Architectural Change',
          subtitle: 'Re-apply reverted adjustment',
          meta: '⌘⇧Z',
          icon: <Redo2 className="w-4 h-4 text-[#A9BAB0]" />,
          keywords: 'redo forward history',
          run: () => {
            onClose();
            void onRedo();
          },
        });
      }
    }

    // Project Rooms
    if (activeProject && activeAnalysis) {
      for (const ra of activeAnalysis.roomAnalyses) {
        list.push({
          id: `room_${ra.roomId}`,
          group: 'Project Rooms',
          title: ra.roomName,
          subtitle: `${ra.floorLabel} · Zone ${ra.direction16} (${ra.direction8}) · ${ra.element}`,
          meta: `${ra.score}/100`,
          metaTone: ra.score >= 80 ? 'good' : ra.score >= 60 ? 'warn' : 'crit',
          icon: <Layers className="w-4 h-4 text-[#C86446]" />,
          keywords: `room space ${ra.roomName} ${ra.direction16} ${ra.direction8} ${ra.element} ${ra.status}`,
          roomId: ra.roomId,
          run: () => {
            onClose();
            onFocusRoom(ra.roomId, 'drawing_studio');
          },
        });
      }

      // Top Active Concerns
      for (const c of activeAnalysis.concerns.slice(0, 8)) {
        list.push({
          id: `concern_${c.id}`,
          group: 'Active Concerns',
          title: `${c.targetName}: ${c.title}`,
          subtitle: `${c.severity.toUpperCase()} · ${c.actualZone} · Best remedy +${c.options[1]?.expectedScoreGain || c.options[0]?.expectedScoreGain || 4} pts`,
          meta: c.severity,
          metaTone: c.severity === 'critical' ? 'crit' : c.severity === 'moderate' ? 'warn' : 'neutral',
          icon: <AlertTriangle className="w-4 h-4 text-[#E07A5F]" />,
          keywords: `concern issue defect remedy fix ${c.targetName} ${c.title} ${c.actualZone} ${c.severity}`,
          run: () => {
            onClose();
            const matchedRoom = activeAnalysis.roomAnalyses.find(
              (r) => r.roomId === c.targetId || r.roomName === c.targetName
            );
            if (matchedRoom) {
              onFocusRoom(matchedRoom.roomId, 'remedy_centre');
            } else {
              onNavigate('remedy_centre');
            }
          },
        });
      }
    }

    // All 18 Studio Modules
    for (const m of STUDIO_MODULES) {
      list.push({
        id: `mod_${m.id}`,
        group: 'Studio Modules',
        title: m.label,
        subtitle: m.desc,
        icon: m.icon,
        keywords: `module view studio ${m.label} ${m.desc} ${m.id}`,
        run: () => {
          onClose();
          onNavigate(m.id);
        },
      });
    }

    // Saved Projects
    for (const p of projects) {
      if (p.id === activeProject?.id) continue;
      list.push({
        id: `proj_${p.id}`,
        group: 'Case Studies & Projects',
        title: `Switch Project: ${p.name}`,
        subtitle: `${p.propertyType} · ${p.location}`,
        meta: p.analysisSummary ? `${p.analysisSummary.overallScore}/100` : undefined,
        icon: <Building2 className="w-4 h-4 text-[#93A69B]" />,
        keywords: `project switch open ${p.name} ${p.location} ${p.propertyType}`,
        run: () => {
          onClose();
          onSelectProject(p.id);
        },
      });
    }

    // Curated Case Studies
    for (const cs of ARCHITECTURAL_CASE_STUDIES) {
      list.push({
        id: `cs_${cs.id}`,
        group: 'Case Studies & Projects',
        title: `Load Case Study: ${cs.title}`,
        subtitle: `${cs.location} · ${cs.plotDimensionsLabel}`,
        meta: cs.code,
        icon: <Sparkles className="w-4 h-4 text-[#DF8565]" />,
        keywords: `case study template load ${cs.title} ${cs.subtitle} ${cs.location} ${cs.category}`,
        run: () => {
          onClose();
          void onLoadCaseStudy(cs);
        },
      });
    }

    return list;
  }, [
    activeProject,
    activeAnalysis,
    projects,
    canUndo,
    canRedo,
    onClose,
    onOpenPresentation,
    onDownloadPdfDossier,
    onAutoOptimize,
    onOpenUploadModal,
    onRotateNorthBy,
    onSetNorthAngle,
    onOpenRevisions,
    onAutoHarmonizeColours,
    onUndo,
    onRedo,
    onFocusRoom,
    onNavigate,
    onSelectProject,
    onLoadCaseStudy,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Curated initial view: Quick Actions + first 5 rooms + core modules
      const quick = items.filter((i) => i.group === 'Quick Actions');
      const rooms = items.filter((i) => i.group === 'Project Rooms').slice(0, 5);
      const concerns = items.filter((i) => i.group === 'Active Concerns').slice(0, 3);
      const mods = items.filter((i) => i.group === 'Studio Modules').slice(0, 7);
      return [...quick, ...rooms, ...concerns, ...mods];
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return items
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle} ${item.keywords} ${item.group}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 24);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length > 0 ? (idx + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) =>
          filtered.length > 0 ? (idx - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  const groupedEntries = useMemo(() => {
    const groups: { name: CommandItem['group']; entries: { item: CommandItem; flatIdx: number }[] }[] = [];
    filtered.forEach((item, flatIdx) => {
      let grp = groups.find((g) => g.name === item.group);
      if (!grp) {
        grp = { name: item.group, entries: [] };
        groups.push(grp);
      }
      grp.entries.push({ item, flatIdx });
    });
    return groups;
  }, [filtered]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="atelier-command-palette"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-[#0D1411]/75"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Atelier Command Palette"
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#161210] text-[#F1E9E0] border border-[#3A2D26] rounded-xl shadow-2xl overflow-hidden"
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#2E2520]">
              <Search className="w-4 h-4 text-[#C86446] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to any room, studio module, remedy, case study, or action..."
                className="flex-1 bg-transparent text-sm text-[#F7F2EC] placeholder:text-[#7B8B81] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-1 text-[#85968B] hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <span className="hidden sm:inline font-mono text-[10px] text-[#7D8E83] border border-[#3A2D26] rounded px-1.5 py-0.5">
                ESC
              </span>
            </div>

            {/* Results List */}
            <div className="max-h-[58vh] overflow-y-auto atelier-rail-scroll p-2 space-y-3">
              {groupedEntries.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8D9C92]">
                  No rooms, modules, or actions matched &ldquo;{query}&rdquo;.
                </div>
              ) : (
                groupedEntries.map((group) => (
                  <div key={group.name}>
                    <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-[0.16em] text-[#7C8D82]">
                      {group.name}
                    </div>
                    <div className="space-y-0.5 mt-0.5">
                      {group.entries.map(({ item, flatIdx }) => {
                        const isSelected = flatIdx === activeIndex;
                        return (
                          <div
                            key={item.id}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#1D3529] text-[#F7F2EC]'
                                : 'text-[#D4DCD6] hover:bg-[#18231D]'
                            }`}
                            onClick={() => item.run()}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <span
                                className={`shrink-0 ${
                                  isSelected ? 'text-[#DF8565]' : 'text-[#7A8C81]'
                                }`}
                              >
                                {item.icon}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium truncate">
                                  {item.title}
                                </div>
                                <div className="text-[11px] text-[#8E9F94] truncate">
                                  {item.subtitle}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {item.roomId && (
                                <div className="hidden sm:flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onFocusRoom(item.roomId!, 'studio_3d');
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-mono text-[#DF8565] hover:bg-[#161210] border border-[#2D4538] rounded cursor-pointer whitespace-nowrap"
                                  >
                                    3D
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onFocusRoom(item.roomId!, 'furniture_planner');
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-mono text-[#B7C7BD] hover:bg-[#161210] border border-[#2D4538] rounded cursor-pointer whitespace-nowrap"
                                  >
                                    Furn
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onFocusRoom(item.roomId!, 'colour_studio');
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-mono text-[#96D7B8] hover:bg-[#161210] border border-[#2D4538] rounded cursor-pointer whitespace-nowrap"
                                  >
                                    Colour
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onFocusRoom(item.roomId!, 'room_vastu');
                                    }}
                                    className="px-2 py-0.5 text-[10px] font-mono text-[#D5C39A] hover:bg-[#161210] border border-[#2D4538] rounded cursor-pointer whitespace-nowrap"
                                  >
                                    Audit
                                  </button>
                                </div>
                              )}

                              {item.meta && (
                                <span
                                  className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                                    item.metaTone === 'good'
                                      ? 'text-[#6FD6A8]'
                                      : item.metaTone === 'warn'
                                        ? 'text-[#DF8565]'
                                        : item.metaTone === 'crit'
                                          ? 'text-[#E07A5F]'
                                          : 'text-[#97A69C]'
                                  }`}
                                >
                                  {item.meta}
                                </span>
                              )}
                              {isSelected && <ArrowRight className="w-3.5 h-3.5 text-[#DF8565]" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Key Hints */}
            <div className="px-4 py-2.5 bg-[#0D1411] border-t border-[#1F2C25] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#7E8F84]">
              <div className="flex items-center gap-3">
                <span>↑↓ Navigate</span>
                <span aria-hidden="true">·</span>
                <span>↵ Open</span>
                <span aria-hidden="true">·</span>
                <span>⌘Z Undo</span>
                <span aria-hidden="true">·</span>
                <span>Shift+P Present</span>
              </div>
              <span>{filtered.length} results</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
