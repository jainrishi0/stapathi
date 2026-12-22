import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  PanelRight,
  Play,
  Plug,
  Radio,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  CadPluginLayerToggles,
  DEFAULT_PLUGIN_LAYERS,
  executeAutonomousCadCommand,
  exportAutonomousVastuDxf,
  generateAutonomousAutoCadScript,
  generateAutonomousAutoLisp,
  generateAutonomousRevitPython,
  generateAutonomousRhinoPython,
  generateWebViewBridgeSdk,
} from '../engine/cadPluginEngine';
import { getBrahmasthanBox, getFloorBounds } from '../engine/geometryEngine';
import { NavSectionId, ProjectAnalysisReport, VastuProject } from '../types/vastu';

interface CadPluginSuiteViewProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onOpenUploadModal: () => void;
  onUpdateProject?: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate?: (section: NavSectionId) => void;
  onEnterPaletteMode?: () => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

type PluginPlatformTab =
  | 'autocad_lsp'
  | 'autocad_scr'
  | 'revit_py'
  | 'rhino_py'
  | 'webview_sdk';

interface ConsoleEntry {
  id: string;
  time: string;
  command: string;
  lines: string[];
  tone: 'info' | 'success' | 'accent';
}

const ZONE16_LABELS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
];

export const CadPluginSuiteView: React.FC<CadPluginSuiteViewProps> = ({
  project,
  analysis,
  onOpenUploadModal,
  onUpdateProject,
  onNavigate,
  onEnterPaletteMode,
  activeFloorIdx: controlledFloorIdx,
  onChangeFloorIdx,
}) => {
  const [activePluginTab, setActivePluginTab] = useState<PluginPlatformTab>('autocad_lsp');
  const [layerToggles, setLayerToggles] = useState<CadPluginLayerToggles>(DEFAULT_PLUGIN_LAYERS);
  const [viewportTheme, setViewportTheme] = useState<'cad_dark' | 'paper_light'>('cad_dark');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cliInput, setCliInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([
    'STHAPATI_AUTO_AUDIT',
    'STHAPATI_PLOT_OVERLAYS',
    'HELP',
  ]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [selectedCadRoomId, setSelectedCadRoomId] = useState<string | null>(null);
  const [runningCmd, setRunningCmd] = useState<string | null>(null);
  const [bridgeTesting, setBridgeTesting] = useState(false);
  const [localFloorIdx, setLocalFloorIdx] = useState(0);

  const activeFloorIdx = controlledFloorIdx ?? localFloorIdx;
  const setActiveFloorIdx = (idx: number) => {
    setLocalFloorIdx(idx);
    onChangeFloorIdx?.(idx);
  };

  const safeFloorIdx = Math.min(activeFloorIdx, Math.max(0, project.floors.length - 1));
  const floor = project.floors[safeFloorIdx] || project.floors[0];
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const brahma = useMemo(() => getBrahmasthanBox(bounds), [bounds]);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  // Project a floor-scoped view where the selected floor is floors[0] so every CAD exporter & script targets it accurately
  const floorScopedProject = useMemo<VastuProject>(() => {
    if (!floor || safeFloorIdx === 0) return project;
    return {
      ...project,
      floors: [floor, ...project.floors.filter((_, i) => i !== safeFloorIdx)],
    };
  }, [project, floor, safeFloorIdx]);

  const nowStamp = () =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>(() => [
    {
      id: 'boot_1',
      time: nowStamp(),
      command: 'STHAPATI_PLUGIN_INIT',
      tone: 'info',
      lines: [
        `Autonomous CAD Engine online · Project "${project.name}" (${floor?.label || 'Ground'} · ${Math.round(bounds.width)}×${Math.round(bounds.height)} ft · True North ${project.northAngleDeg}°).`,
        `Mapped ${floor?.rooms.length || 0} spaces | Score ${analysis.overallScore}/100 (Projected ${analysis.projectedScoreWithRemedies}/100) | Brahmasthan ${analysis.brahmasthanStatus.clearPercentage}% clear.`,
        `Click any autonomous command button above or type HELP below.`,
      ],
    },
  ]);

  // Reset active floor and log new context whenever switching projects
  useEffect(() => {
    setActiveFloorIdx(0);
    const f0 = project.floors[0];
    const b0 = getFloorBounds(f0);
    setConsoleLogs([
      {
        id: `boot_${project.id}_${Date.now()}`,
        time: nowStamp(),
        command: 'STHAPATI_CONTEXT_SYNC',
        tone: 'info',
        lines: [
          `Bound CAD Plugin Suite to "${project.name}" (${project.floors.length} floor${project.floors.length === 1 ? '' : 's'} · ${f0?.label || 'Ground'} · ${Math.round(b0.width)}×${Math.round(b0.height)} ft · True North ${project.northAngleDeg}°).`,
          `Mapped ${f0?.rooms.length || 0} spaces on active floor | Overall Score ${analysis.overallScore}/100.`,
        ],
      },
    ]);
  }, [project.id]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [consoleLogs]);

  const appOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://sthapati.studio';

  const autoLispCode = useMemo(
    () => generateAutonomousAutoLisp(floorScopedProject, analysis, layerToggles),
    [floorScopedProject, analysis, layerToggles]
  );
  const autoCadScript = useMemo(
    () => generateAutonomousAutoCadScript(floorScopedProject, analysis, layerToggles),
    [floorScopedProject, analysis, layerToggles]
  );
  const revitPythonCode = useMemo(
    () => generateAutonomousRevitPython(floorScopedProject, analysis),
    [floorScopedProject, analysis]
  );
  const rhinoPythonCode = useMemo(
    () => generateAutonomousRhinoPython(floorScopedProject, analysis),
    [floorScopedProject, analysis]
  );
  const webviewBridgeSnippet = useMemo(
    () => generateWebViewBridgeSdk(floorScopedProject, appOrigin),
    [floorScopedProject, appOrigin]
  );

  const downloadTextFile = (content: string, filename: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyCode = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const runAutonomousCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;
    setRunningCmd(trimmed.toUpperCase());
    try {
      const result = executeAutonomousCadCommand(
        trimmed,
        floorScopedProject,
        analysis,
        layerToggles
      );
      if (result.projectUpdates && onUpdateProject) {
        const mergedUpdates = { ...result.projectUpdates };
        if (result.projectUpdates.floors && safeFloorIdx > 0 && result.projectUpdates.floors[0]) {
          // Restore original floor ordering with the updated active floor merged back into its slot
          const updatedTargetFloor = result.projectUpdates.floors[0];
          mergedUpdates.floors = project.floors.map((fl, i) =>
            i === safeFloorIdx ? updatedTargetFloor : fl
          );
        }
        await onUpdateProject(mergedUpdates);
      }
      if (result.downloadPayload) {
        downloadTextFile(
          result.downloadPayload.content,
          result.downloadPayload.filename,
          result.downloadPayload.mime
        );
      }
      setConsoleLogs((prev) => [
        ...prev.slice(-24),
        {
          id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          time: nowStamp(),
          command: `${result.command} [${floor?.label || 'Floor 1'}]`,
          lines: result.logs,
          tone: result.projectUpdates || result.downloadPayload ? 'success' : 'info',
        },
      ]);
    } finally {
      setRunningCmd(null);
    }
  };

  // Live round-trip WebView postMessage bridge diagnostic test
  const handleTestLiveBridge = () => {
    if (bridgeTesting) return;
    setBridgeTesting(true);
    const dxfSample = exportAutonomousVastuDxf(floorScopedProject, analysis, layerToggles);
    let replied = false;

    const onReply = (event: MessageEvent) => {
      if (event.data?.type !== 'STHAPATI_VASTU_RESULT') return;
      replied = true;
      window.removeEventListener('message', onReply);
      setBridgeTesting(false);
      setConsoleLogs((prev) => [
        ...prev.slice(-24),
        {
          id: `bridge_${Date.now()}`,
          time: nowStamp(),
          command: 'STHAPATI_CAD_SYNC -> STHAPATI_VASTU_RESULT',
          tone: 'accent',
          lines: [
            `[LIVE BRIDGE VERIFIED] Round-trip WebView postMessage succeeded (${dxfSample.length.toLocaleString()} bytes DXF synced for ${floor?.label || 'Active Floor'}).`,
            `  • overallScore: ${event.data.overallScore}/100 | projectedScore: ${event.data.projectedScore}/100`,
            `  • roomsDetected: ${event.data.roomsDetected} | brahmasthanClearPct: ${event.data.brahmasthanClearPct}% | northAngleDeg: ${event.data.northAngleDeg}°`,
            `  • Returned autoCadScript (${(event.data.autoCadScript?.length || 0).toLocaleString()} chars) & patchDxf (${(event.data.patchDxf?.length || 0).toLocaleString()} bytes).`,
          ],
        },
      ]);
    };

    window.addEventListener('message', onReply);
    setTimeout(() => {
      window.removeEventListener('message', onReply);
      setBridgeTesting(false);
      if (!replied) {
        setConsoleLogs((prev) => [
          ...prev.slice(-24),
          {
            id: `bridge_timeout_${Date.now()}`,
            time: nowStamp(),
            command: 'STHAPATI_CAD_SYNC [DIAGNOSTIC]',
            tone: 'info',
            lines: [
              `[BRIDGE CHECK] Dispatched ${dxfSample.length.toLocaleString()} bytes DXF payload for ${floor?.label || 'Active Floor'}.`,
              `  • No external desktop CAD host intercepted the window message within 4.5s (normal in standalone browser mode).`,
              `  • Click "Dockable Palette HUD" or load the WebView Palette SDK inside AutoCAD/Revit/SketchUp to bind live.`,
            ],
          },
        ]);
      }
    }, 4500);

    window.postMessage(
      {
        type: 'STHAPATI_CAD_SYNC',
        payload: {
          fileName: `${project.name.replace(/[^a-z0-9]+/gi, '_')}_${(floor?.label || 'Floor').replace(/\s+/g, '_')}_LiveSync.dxf`,
          format: 'dxf',
          northAngleDeg: project.northAngleDeg,
          dxfText: dxfSample,
          dryRun: true,
        },
      },
      '*'
    );
  };

  const handleExportFullCadKit = () => {
    const slug = project.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 32) || 'Sthapati_Plan';
    const dxfPayload = exportAutonomousVastuDxf(floorScopedProject, analysis, layerToggles);
    downloadTextFile(dxfPayload, `SthapatiPatch_${slug}.dxf`);
    setTimeout(() => downloadTextFile(autoLispCode, `SthapatiAutonomous_${slug}.lsp`), 220);
    setTimeout(() => downloadTextFile(autoCadScript, `SthapatiDragDrop_${slug}.scr`), 440);
    setConsoleLogs((prev) => [
      ...prev.slice(-24),
      {
        id: `kit_${Date.now()}`,
        time: nowStamp(),
        command: 'STHAPATI_EXPORT_FULL_KIT',
        tone: 'success',
        lines: [
          `Bundled & downloaded Full CAD Kit for "${project.name}" (${floor?.label || 'Ground Floor'}):`,
          `  1. SthapatiPatch_${slug}.dxf (${dxfPayload.length.toLocaleString()} bytes)`,
          `  2. SthapatiAutonomous_${slug}.lsp (AutoCAD / BricsCAD AutoLISP)`,
          `  3. SthapatiDragDrop_${slug}.scr (Zero-prompt drag-and-drop script)`,
        ],
      },
    ]);
  };

  const handleInspectCadRoom = (roomId: string) => {
    setSelectedCadRoomId(roomId);
    const room = floor?.rooms.find((rm) => rm.id === roomId);
    const ra = roomScoreById.get(roomId);
    if (!room) return;
    setConsoleLogs((prev) => [
      ...prev.slice(-24),
      {
        id: `inspect_${roomId}_${Date.now()}`,
        time: nowStamp(),
        command: `LIST_ENTITY "${room.name}"`,
        tone: 'accent',
        lines: [
          `Layer: A-ROOM-VASTU · Space: ${room.name} (${room.roomType})`,
          `CAD Origin: X=${room.x.toFixed(1)} ft, Y=${room.y.toFixed(1)} ft · Footprint: ${room.width.toFixed(1)}×${room.height.toFixed(1)} ft (${Math.round(room.width * room.height)} sq ft)`,
          `Vastu Sector: ${ra ? `${ra.direction16} (${ra.direction8}) · Score ${ra.score}/100` : 'Unscored'} · Furniture Blocks: ${(room.furniture || []).length}`,
        ],
      },
    ]);
  };

  const safeSlug = project.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 32) || 'Sthapati_Plan';

  const activeSnippet =
    activePluginTab === 'autocad_lsp'
      ? autoLispCode
      : activePluginTab === 'autocad_scr'
        ? autoCadScript
        : activePluginTab === 'revit_py'
          ? revitPythonCode
          : activePluginTab === 'rhino_py'
            ? rhinoPythonCode
            : webviewBridgeSnippet;

  const activeDownloadMeta =
    activePluginTab === 'autocad_lsp'
      ? {
          filename: `SthapatiAutonomous_${safeSlug}.lsp`,
          label: 'Download AutoCAD / BricsCAD Plugin (.lsp)',
        }
      : activePluginTab === 'autocad_scr'
        ? {
            filename: `SthapatiAutonomous_${safeSlug}.scr`,
            label: 'Download Drag-Drop Script (.scr)',
          }
        : activePluginTab === 'revit_py'
          ? {
              filename: `sthapati_revit_vastu_${safeSlug}.py`,
              label: 'Download Revit pyRevit / Dynamo Script (.py)',
            }
          : activePluginTab === 'rhino_py'
            ? {
                filename: `sthapati_rhino_vastu_${safeSlug}.py`,
                label: 'Download Rhino 8 / Grasshopper Script (.py)',
              }
            : {
                filename: `sthapati_webview_bridge.js`,
                label: 'Download Live WebView Palette SDK (.js)',
              };

  // Interactive Multi-Layer CAD Patch SVG Previewer geometry
  const pvPx = 11.5;
  const pvPad = 42;
  const pvW = Math.max(540, Math.round(bounds.width * pvPx + pvPad * 2 + (layerToggles.auditTable ? 150 : 0)));
  const pvH = Math.max(360, Math.round(bounds.height * pvPx + pvPad * 2));
  const px = (x: number) => (x - bounds.minX) * pvPx + pvPad;
  const py = (y: number) => (y - bounds.minY) * pvPx + pvPad;
  const cx = px(bounds.centerX);
  const cy = py(bounds.centerY);
  const rayR = Math.max(bounds.width, bounds.height) * pvPx * 0.56;
  const isDark = viewportTheme === 'cad_dark';
  const roomScoreById = useMemo(
    () => new Map(analysis.roomAnalyses.map((ra) => [ra.roomId, ra])),
    [analysis.roomAnalyses]
  );

  const toggleLayer = (key: keyof CadPluginLayerToggles) => {
    setLayerToggles((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#DF8565] flex items-center gap-1.5">
              <Plug className="w-3.5 h-3.5" />
              Autonomous Multi-CAD &amp; BIM Vastu Plugin Suite
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC]">
              Sthapati Autonomous CAD Plugin — AutoCAD, Revit, Rhino &amp; Live Palette
            </h2>
            <p className="text-xs text-[#A4B3AA] leading-relaxed">
              Execute live CAD commands directly below to audit, plot 16-zone rays &amp; 81-Pada grids, auto-fix furniture &amp; remedies across CAD layers, or export 1:1 multi-layer Vastu Patch DXF &amp; native plugins.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  exportAutonomousVastuDxf(floorScopedProject, analysis, layerToggles),
                  `${safeSlug}_${(floor?.label || 'Floor').replace(/\s+/g, '_')}_Vastu_Patch.dxf`,
                  'application/dxf'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
            <Layers className="w-3.5 h-3.5 text-[#161210]" />
            Export 1:1 Vastu Patch DXF
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(autoLispCode, `SthapatiAutonomous_${safeSlug}.lsp`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#DF8565]" />
            AutoCAD Plugin (.lsp)
          </button>
          {onEnterPaletteMode && (
            <button
              type="button"
              onClick={onEnterPaletteMode}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <PanelRight className="w-3.5 h-3.5 text-[#DF8565]" />
              Dockable Palette HUD
            </button>
          )}
          <button
            type="button"
            onClick={onOpenUploadModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-[#DF8565]" />
            Import CAD
          </button>
        </div>
        </div>
      </div>

      {/* Autonomous CAD Command Center: 1-Click Toolbar + Live Patch Previewer + Console */}
      <div className="bg-white border border-[#DDD2C6] overflow-hidden">
        {/* Command Toolbar */}
        <div className="px-4 py-3 border-b border-[#DDD2C6] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C] mr-1">
              Autonomous Commands:
            </span>
            <button
              type="button"
              disabled={Boolean(runningCmd)}
              onClick={() => void runAutonomousCommand('STHAPATI_AUTO_AUDIT')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-semibold bg-white hover:bg-[#EAE0D5] text-[#231C18] border border-[#D8D4C9] cursor-pointer"
            >
              <Play className="w-3 h-3 text-[#A64E35]" />
              STHAPATI_AUTO_AUDIT
            </button>
            <button
              type="button"
              disabled={Boolean(runningCmd)}
              onClick={() => void runAutonomousCommand('STHAPATI_PLOT_OVERLAYS')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-semibold bg-[#F5EBE4] hover:bg-[#EBD8CC] text-[#A64E35] border border-[#E0C9BA] cursor-pointer"
            >
              <Layers className="w-3 h-3" />
              STHAPATI_PLOT_OVERLAYS
            </button>
            <button
              type="button"
              disabled={Boolean(runningCmd)}
              onClick={() => void runAutonomousCommand('STHAPATI_AUTO_FIX_ALL')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-semibold bg-[#A64E35] hover:bg-[#8B3E28] text-white cursor-pointer"
            >
              <Wrench className="w-3 h-3 text-[#E6D5A9]" />
              STHAPATI_AUTO_FIX_ALL
            </button>
            <button
              type="button"
              disabled={Boolean(runningCmd)}
              onClick={() => void runAutonomousCommand('STHAPATI_EXPORT_PATCH')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-semibold bg-white hover:bg-[#EAE0D5] text-[#231C18] border border-[#D8D4C9] cursor-pointer"
            >
              <Download className="w-3 h-3 text-[#9E533B]" />
              STHAPATI_EXPORT_PATCH
            </button>
            <button
              type="button"
              disabled={Boolean(runningCmd)}
              onClick={() => void runAutonomousCommand('STHAPATI_CLEAN')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-medium bg-white hover:bg-[#FDF1F0] text-[#5A625E] hover:text-[#B42318] border border-[#DDD2C6] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              STHAPATI_CLEAN
            </button>
          </div>

          <button
            type="button"
            disabled={bridgeTesting}
            onClick={handleTestLiveBridge}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#6B511B] bg-[#F7ECE4] hover:bg-[#F3E8CE] border border-[#DFC9B8] cursor-pointer whitespace-nowrap"
          >
            <Radio className="w-3 h-3" />
            {bridgeTesting ? 'Syncing Bridge...' : 'Test Live WebView Bridge'}
          </button>
        </div>

        {/* Split Live Previewer + Command Console */}
        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#DDD2C6]">
          {/* Left: Live Multi-Layer CAD Patch SVG Previewer */}
          <div className="xl:col-span-7 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#231C18]">
                  Live Multi-Layer CAD Patch Preview — {floor?.label || 'Ground Floor'} ({Math.round(bounds.width)}×{Math.round(bounds.height)} ft · N {project.northAngleDeg}°)
                </div>
                <div className="text-[11px] text-[#5A625E]">
                  Toggle CAD output layers or switch floor below — Live Preview and exported DXF/LISP/Script stay 1:1 synced.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {project.floors.length > 1 && (
                  <div className="inline-flex border border-[#DDD2C6] bg-[#F7F2EC]">
                    {project.floors.map((fl, idx) => (
                      <button
                        key={fl.id}
                        type="button"
                        onClick={() => setActiveFloorIdx(idx)}
                        className={`px-2 py-1 text-[10px] font-mono cursor-pointer whitespace-nowrap ${
                          safeFloorIdx === idx
                            ? 'bg-[#A64E35] text-white font-semibold'
                            : 'text-[#5A625E] hover:text-[#231C18]'
                        }`}
                      >
                        {fl.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="inline-flex border border-[#DDD2C6] bg-[#F7F2EC]">
                  <button
                    type="button"
                    onClick={() => setViewportTheme('cad_dark')}
                    className={`px-2 py-1 text-[10px] font-mono cursor-pointer ${
                      isDark ? 'bg-[#231C18] text-white' : 'text-[#5A625E]'
                    }`}
                  >
                    Model Space
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportTheme('paper_light')}
                    className={`px-2 py-1 text-[10px] font-mono cursor-pointer ${
                      !isDark ? 'bg-white text-[#231C18] font-semibold' : 'text-[#5A625E]'
                    }`}
                  >
                    Paper Sheet
                  </button>
                </div>
              </div>
            </div>

            {/* CAD Layer Checkboxes */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['zones16', 'STHAPATI_16_ZONES', '#2E9F6B'],
                  ['pada81', 'STHAPATI_81_PADA', '#8C948F'],
                  ['brahmasthan', 'STHAPATI_BRAHMASTHAN', '#D4A843'],
                  ['northArrow', 'STHAPATI_NORTH', '#E04F45'],
                  ['roomScores', 'ROOM_SCORES', '#3B82F6'],
                  ['furnitureVastu', 'I-FURN-VASTU', '#D97736'],
                  ['remedyAnno', 'V-REMEDY-ANNO', '#C048A8'],
                  ['auditTable', 'STHAPATI_AUDIT_TABLE', '#9E533B'],
                ] as const
              ).map(([key, label, swatch]) => {
                const active = layerToggles[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleLayer(key)}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#F7F2EC] border-[#A64E35] text-[#231C18] font-semibold'
                        : 'bg-white border-[#DDD2C6] text-[#8A918D] line-through'
                    }`}
                  >
                    <span
                      className="w-2 h-2 inline-block shrink-0"
                      style={{ backgroundColor: active ? swatch : '#CBD0CD' }}
                    />
                    {label}
                  </button>
                );
              })}
            </div>

            {/* CAD Viewport SVG */}
            <div
              className={`border border-[#DDD2C6] overflow-x-auto ${
                isDark ? 'bg-[#141715]' : 'bg-[#F7F2EC]'
              }`}
            >
              <svg viewBox={`0 0 ${pvW} ${pvH}`} className="w-full max-h-[380px] h-auto mx-auto">
                {/* 81-Pada Mandala 9x9 Grid */}
                {layerToggles.pada81 &&
                  Array.from({ length: 10 }).map((_, i) => (
                    <g key={`p81_${i}`} opacity={isDark ? 0.32 : 0.35}>
                      <line
                        x1={px(bounds.minX + (bounds.width / 9) * i)}
                        y1={py(bounds.minY)}
                        x2={px(bounds.minX + (bounds.width / 9) * i)}
                        y2={py(bounds.maxY)}
                        stroke={isDark ? '#6D7671' : '#8C948F'}
                        strokeWidth="0.7"
                      />
                      <line
                        x1={px(bounds.minX)}
                        y1={py(bounds.minY + (bounds.height / 9) * i)}
                        x2={px(bounds.maxX)}
                        y2={py(bounds.minY + (bounds.height / 9) * i)}
                        stroke={isDark ? '#6D7671' : '#8C948F'}
                        strokeWidth="0.7"
                      />
                    </g>
                  ))}

                {/* 16-Zone True-North Rays */}
                {layerToggles.zones16 &&
                  Array.from({ length: 16 }).map((_, i) => {
                    const edgeRad = ((project.northAngleDeg + i * 22.5 - 11.25) * Math.PI) / 180;
                    const midRad = ((project.northAngleDeg + i * 22.5) * Math.PI) / 180;
                    const ex = cx + rayR * Math.sin(edgeRad);
                    const ey = cy - rayR * Math.cos(edgeRad);
                    const lx = cx + rayR * 0.92 * Math.sin(midRad);
                    const ly = cy - rayR * 0.92 * Math.cos(midRad);
                    return (
                      <g key={`z16_${i}`}>
                        <line
                          x1={cx}
                          y1={cy}
                          x2={ex}
                          y2={ey}
                          stroke={isDark ? '#34D399' : '#A64E35'}
                          strokeOpacity={isDark ? 0.36 : 0.25}
                          strokeWidth="0.85"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={lx}
                          y={ly}
                          textAnchor="middle"
                          fontSize="7.5"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill={isDark ? '#6EE7B7' : '#A64E35'}
                        >
                          {ZONE16_LABELS[i]}
                        </text>
                      </g>
                    );
                  })}

                {/* Rooms + Furniture + Scores */}
                {floor?.rooms.map((r) => {
                  const rx = px(r.x);
                  const ry = py(r.y);
                  const rw = r.width * pvPx;
                  const rh = r.height * pvPx;
                  const ra = roomScoreById.get(r.id);
                  const scoreColor =
                    !ra || ra.score >= 80
                      ? isDark
                        ? '#34D399'
                        : '#9E533B'
                      : ra.score >= 60
                        ? '#F59E0B'
                        : '#EF4444';

                  const isSelectedRoom = selectedCadRoomId === r.id;

                  return (
                    <g
                      key={r.id}
                      onClick={() => handleInspectCadRoom(r.id)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        fill={
                          isSelectedRoom
                            ? isDark
                              ? '#2B281B'
                              : '#F7ECE4'
                            : isDark
                              ? '#1D231F'
                              : '#FFFFFF'
                        }
                        fillOpacity={isSelectedRoom ? 0.85 : isDark ? 0.52 : 0.85}
                        stroke={isSelectedRoom ? '#C86446' : isDark ? '#E5E7EB' : '#231C18'}
                        strokeWidth={isSelectedRoom ? '2.1' : '1.2'}
                      />
                      {/* I-FURN-VASTU Layer */}
                      {layerToggles.furnitureVastu &&
                        (r.furniture || []).map((f) => (
                          <rect
                            key={f.id}
                            x={px(r.x + f.x)}
                            y={py(r.y + f.y)}
                            width={Math.max(3, f.width * pvPx)}
                            height={Math.max(3, f.depth * pvPx)}
                            fill={isDark ? '#F59E0B' : '#D97736'}
                            fillOpacity={0.22}
                            stroke={isDark ? '#FBBF24' : '#B45309'}
                            strokeWidth="0.85"
                          />
                        ))}
                      {/* Room Label & Score */}
                      <text
                        x={rx + rw / 2}
                        y={ry + Math.min(13, rh * 0.45)}
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                        fill={isDark ? '#F3F4F6' : '#231C18'}
                      >
                        {r.name.slice(0, 14)}
                      </text>
                      {layerToggles.roomScores && ra && rh >= 22 && (
                        <text
                          x={rx + rw / 2}
                          y={ry + Math.min(23, rh * 0.72)}
                          textAnchor="middle"
                          fontSize="7"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill={scoreColor}
                        >
                          {ra.direction16} · {ra.score}
                        </text>
                      )}
                      {/* V-REMEDY-ANNO Marker */}
                      {layerToggles.remedyAnno &&
                        project.selectedRemedies.some((sr) => sr.concernId.includes(r.id)) && (
                          <g>
                            <circle
                              cx={rx + rw - 7}
                              cy={ry + 7}
                              r="4"
                              fill="#C048A8"
                              fillOpacity="0.3"
                              stroke="#E879F9"
                              strokeWidth="1"
                            />
                            <text
                              x={rx + rw - 7}
                              y={ry + 9}
                              textAnchor="middle"
                              fontSize="6"
                              fontWeight="700"
                              fill="#F0ABFC"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              R
                            </text>
                          </g>
                        )}
                    </g>
                  );
                })}

                {/* Brahmasthan Core */}
                {layerToggles.brahmasthan && (
                  <g>
                    <rect
                      x={px(brahma.minX)}
                      y={py(brahma.minY)}
                      width={brahma.width * pvPx}
                      height={brahma.height * pvPx}
                      fill="#EAB308"
                      fillOpacity={isDark ? 0.14 : 0.12}
                      stroke={isDark ? '#FACC15' : '#9E533B'}
                      strokeWidth="1.5"
                      strokeDasharray="5 3"
                    />
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                      fill={isDark ? '#FDE047' : '#82652E'}
                    >
                      BRAHMASTHAN ({analysis.brahmasthanStatus.clearPercentage}%)
                    </text>
                  </g>
                )}

                {/* True North Vector */}
                {layerToggles.northArrow && (() => {
                  const nRad = (project.northAngleDeg * Math.PI) / 180;
                  const nx = cx + rayR * 0.8 * Math.sin(nRad);
                  const ny = cy - rayR * 0.8 * Math.cos(nRad);
                  return (
                    <g>
                      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#EF4444" strokeWidth="1.7" />
                      <circle cx={nx} cy={ny} r="4.5" fill="#EF4444" />
                      <text
                        x={nx + 8}
                        y={ny + 3}
                        fontSize="8"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                        fill="#EF4444"
                      >
                        N {project.northAngleDeg}°
                      </text>
                    </g>
                  );
                })()}

                {/* Mini STHAPATI_AUDIT_TABLE Title Block */}
                {layerToggles.auditTable && (
                  <g transform={`translate(${pvW - 144}, ${pvPad})`}>
                    <rect
                      x="0"
                      y="0"
                      width="134"
                      height={Math.min(pvH - pvPad * 2, 195)}
                      fill={isDark ? '#1B211D' : '#FFFFFF'}
                      stroke={isDark ? '#34D399' : '#A64E35'}
                      strokeWidth="1"
                    />
                    <text x="8" y="15" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill={isDark ? '#6EE7B7' : '#A64E35'}>
                      STHAPATI AUDIT TABLE
                    </text>
                    <line x1="6" y1="20" x2="128" y2="20" stroke={isDark ? '#2D3A33' : '#DDD2C6'} strokeWidth="0.8" />
                    <text x="8" y="33" fontSize="7" fontFamily="JetBrains Mono, monospace" fill={isDark ? '#E5E7EB' : '#231C18'}>
                      Score: {analysis.overallScore}/100 → {analysis.projectedScoreWithRemedies}
                    </text>
                    <text x="8" y="45" fontSize="7" fontFamily="JetBrains Mono, monospace" fill={isDark ? '#FDE047' : '#82652E'}>
                      Core: {analysis.brahmasthanStatus.clearPercentage}% Clear
                    </text>
                    <text x="8" y="57" fontSize="7" fontFamily="JetBrains Mono, monospace" fill={isDark ? '#9CA3AF' : '#5A625E'}>
                      North: {project.northAngleDeg}° · {floor?.rooms.length || 0} rooms
                    </text>
                    <line x1="6" y1="64" x2="128" y2="64" stroke={isDark ? '#2D3A33' : '#DDD2C6'} strokeWidth="0.8" />
                    {analysis.roomAnalyses.slice(0, 8).map((ra, idx) => (
                      <text
                        key={ra.roomId}
                        x="8"
                        y={77 + idx * 13}
                        fontSize="6.5"
                        fontFamily="JetBrains Mono, monospace"
                        fill={ra.score >= 80 ? (isDark ? '#6EE7B7' : '#9E533B') : ra.score >= 60 ? '#F59E0B' : '#EF4444'}
                      >
                        {ra.roomName.slice(0, 12).padEnd(12, ' ')} {ra.direction16.padEnd(3, ' ')} {ra.score}
                      </text>
                    ))}
                  </g>
                )}
              </svg>
            </div>
          </div>

          {/* Right: Autonomous CAD Command Console */}
          <div className="xl:col-span-5 flex flex-col bg-[#141715] text-[#E6E4DC]">
            <div className="px-4 py-2.5 border-b border-[#2A302C] flex items-center justify-between text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#6EE7B7]">
                <Terminal className="w-3.5 h-3.5" />
                AUTONOMOUS CAD CONSOLE
              </span>
              {onNavigate && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('drawing_studio')}
                    className="text-[10px] text-[#E6D5A9] hover:underline cursor-pointer"
                  >
                    Drawing Studio →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('furniture_planner')}
                    className="text-[10px] text-[#E6D5A9] hover:underline cursor-pointer"
                  >
                    Furniture →
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 p-3.5 space-y-3 overflow-y-auto max-h-[360px] font-mono text-[11px] leading-relaxed">
              {consoleLogs.map((entry) => (
                <div key={entry.id} className="space-y-1 border-b border-[#222824] pb-2.5 last:border-b-0">
                  <div className="flex items-center justify-between text-[10px]">
                    <span
                      className={
                        entry.tone === 'success'
                          ? 'text-[#6EE7B7] font-semibold'
                          : entry.tone === 'accent'
                            ? 'text-[#FDE047] font-semibold'
                            : 'text-[#93C5FD] font-semibold'
                      }
                    >
                      &gt; {entry.command}
                    </span>
                    <span className="text-[#6E7772] tabular-nums">{entry.time}</span>
                  </div>
                  {entry.lines.map((line, i) => (
                    <div key={i} className="text-[#D4D8D5] whitespace-pre-wrap break-words">
                      {line}
                    </div>
                  ))}
                </div>
              ))}
              <div ref={consoleEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cmd = cliInput.trim();
                if (!cmd) return;
                setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 20));
                setHistoryIdx(-1);
                setCliInput('');
                void runAutonomousCommand(cmd);
              }}
              className="p-2.5 border-t border-[#2A302C] bg-[#101311] flex items-center gap-2"
            >
              <span className="font-mono text-xs text-[#6EE7B7] pl-1">&gt;</span>
              <input
                type="text"
                value={cliInput}
                onChange={(e) => {
                  setCliInput(e.target.value);
                  setHistoryIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
                    e.preventDefault();
                    const nextIdx = Math.min(historyIdx + 1, cmdHistory.length - 1);
                    setHistoryIdx(nextIdx);
                    setCliInput(cmdHistory[nextIdx]);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (historyIdx <= 0) {
                      setHistoryIdx(-1);
                      setCliInput('');
                    } else {
                      const nextIdx = historyIdx - 1;
                      setHistoryIdx(nextIdx);
                      setCliInput(cmdHistory[nextIdx]);
                    }
                  }
                }}
                placeholder="Type STHAPATI_AUTO_AUDIT, HELP, or press ↑/↓ for history..."
                className="flex-1 bg-transparent text-xs font-mono text-white placeholder:text-[#6E7772] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!cliInput.trim() || Boolean(runningCmd)}
                className="px-2.5 py-1 text-[11px] font-mono font-semibold bg-[#A64E35] hover:bg-[#235741] text-white disabled:opacity-40 cursor-pointer"
              >
                Run
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Native Desktop CAD & BIM Plugin Code Generator (5 Platforms) */}
      <div className="bg-white border border-[#DDD2C6] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EAE0D5] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'autocad_lsp', label: 'AutoCAD / BricsCAD (.lsp)' },
                { id: 'autocad_scr', label: 'Drag-Drop Script (.scr)' },
                { id: 'revit_py', label: 'Revit BIM pyRevit (.py)' },
                { id: 'rhino_py', label: 'Rhino 8 / Grasshopper (.py)' },
                { id: 'webview_sdk', label: 'WebView Palette SDK (.js)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActivePluginTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap ${
                  activePluginTab === tab.id
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportFullCadKit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#6B511B] bg-[#F7ECE4] hover:bg-[#F3E8CE] border border-[#DFC9B8] cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Export Full CAD Kit (.dxf + .lsp + .scr)
            </button>
            <button
              type="button"
              onClick={() => void copyCode(activePluginTab, activeSnippet)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
            >
              {copiedId === activePluginTab ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#9E533B]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Code
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(activeSnippet, activeDownloadMeta.filename)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {activeDownloadMeta.label}
            </button>
          </div>
        </div>

        <div className="p-4 bg-[#181B19] text-[#E6E4DC] overflow-x-auto max-h-[420px]">
          <pre className="text-[11px] font-mono leading-relaxed whitespace-pre">{activeSnippet}</pre>
        </div>

        <div className="px-4 py-3 border-t border-[#DDD2C6] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A625E]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#9E533B]" />
            <span>
              Zero-prompt plugin pre-bound to <strong>{project.name}</strong> · {Math.round(bounds.width)}×{Math.round(bounds.height)} ft · True North {project.northAngleDeg}° · {floor?.rooms.length || 0} rooms
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[#A64E35]">
            <Code2 className="w-3.5 h-3.5" />
            AutoCAD · BricsCAD · ZWCAD · Revit · Rhino 8 · SketchUp WebView
            <ExternalLink className="w-3 h-3 ml-0.5 opacity-60" />
          </span>
        </div>
      </div>
    </div>
  );
};
