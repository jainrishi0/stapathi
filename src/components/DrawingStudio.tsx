import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Code2,
  Combine,
  Compass,
  Copy,
  Crosshair,
  DoorOpen,
  Download,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  Grid3X3,
  Hexagon,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  Minimize2,
  MessageSquare,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  Wind,
  Wrench,
  ZoomIn,
  ZoomOut,
  Undo2,
  Redo2,
  Spline,
  ChevronDown,
  ClipboardPaste,
  Shapes,
} from 'lucide-react';
import { getTaskProviderPreference } from '../lib/aiRouting';
import { FURNITURE_LIBRARY, ROOM_RULES } from '../data/vastuKnowledge';
import {
  computeMepStructuralAudit,
  computePadavinyasaAndMarma,
  createDefaultMepStarterForFloor,
} from '../engine/advancedVastuStudioEngine';
import {
  computeFloorAreaSchedule,
  computeFloorVentilationAudit,
  exportAreaScheduleCsv,
  exportProjectToSketchUpCollada,
  exportProjectToSketchUpRubyScript,
} from '../engine/architecturalIntelligenceEngine';
import { resolveFloorArchitecture } from '../engine/architecturalFloorResolver';
import { buildAutonomousOptimizationPatch } from '../engine/autonomousOptimizer';
import {
  generateAutonomousAutoCadScript,
  generateAutonomousAutoLisp,
  generateAutonomousRevitPython,
  generateAutonomousRhinoPython,
  generateWebViewBridgeSdk,
} from '../engine/cadPluginEngine';
import {
  clampBlockInsideRoom,
  compassToRoomWall,
  reconcileFurnitureAfterRoomEdit,
  syncFurnitureCadLayer,
  wallToFacingRotationDeg,
} from '../engine/furnitureAuditEngine';
import {
  buildDefaultCadLayersForFloor,
  exportFloorPlanToDxf,
  exportFloorPlanToSvg,
  getBrahmasthanBox,
  getFloorBounds,
  getRoomSpatialZone,
  hasCorruptedMultiViewRooms,
  inferRoomTypeFromLabel,
  normalizeAngle,
  parseSvgFloorPlan,
  repairMultiViewCadFloor,
} from '../engine/geometryEngine';
import {
  CadRawDocument,
  parseDwgDocWithRecognition,
  parseDxfWithRecognition,
} from '../engine/cadRecognitionEngine';
import { rasterizeDataUrlToImage, renderPdfFloorPlanPage } from '../engine/pdfCanvasRenderer';
import { resolveSitePolygonFt } from '../engine/siteGeometryEngine';
import {
  generateThreeFurnitureVariants,
  runCompleteVastuAnalysis,
} from '../engine/vastuAnalysisEngine';
import {
  addOpeningToRoomWithLink,
  applyOpeningMutationToRooms,
  auditFloorOpeningsVastu,
  deriveMainEntrancePadaFromFloor,
  fixAllFloorOpeningSwingsToClockwise,
} from '../engine/openingParsingEngine';
import {
  BlueprintUnderlayConfig,
  CadExtractionDiagnostics,
  CadLayerConfig,
  Direction8,
  FloorPlan,
  FurnitureBlock,
  MepElement,
  MepElementKind,
  NavSectionId,
  OpeningLeafStyle,
  OpeningVastuAuditItem,
  Point2D,
  ProjectAnalysisReport,
  ReplanVariant,
  RoomEntity,
  RoomOpening,
  StructuralWallEntity,
  VastuProject,
} from '../types/vastu';
import { CadDiagnosticsDrawer, computeFloorGeometryDiagnostics } from './CadDiagnosticsDrawer';
import { CadLayerInspectorPanel } from './CadLayerInspectorPanel';
import { CadNorthUploadModal, CadUploadApplyPayload } from './CadNorthUploadModal';
import { ReplanVariantsModal } from './ReplanVariantsModal';
import {
  AiCadPreviewState,
  CadParametricCreatorDrawer,
  CreatorTabId,
} from './CadParametricCreatorDrawer';
import { CadInline3DPreview } from './CadInline3DPreview';
import { ElevationSectionView } from './ElevationSectionView';
import { ElevationViewId } from '../engine/elevationSectionEngine';
import {
  applyAngleSnap,
  applyPolygonChamfer,
  applyPolygonFillet,
  applyTextToCadActionsToFloor,
  buildWallSvgPath,
  CadClipboardPayload,
  CadMultiSelection,
  computeSmartDimensionChains,
  computeStaircaseSpec,
  copySelectionFromFloor,
  deleteSelectionFromFloor,
  EMPTY_SELECTION,
  findNearestOsnap,
  findNearestWallCutTarget,
  getRoomPolygonPoints,
  getSelectionCount,
  mirrorSelectionInFloor,
  OsnapResult,
  ParametricClashIssue,
  pasteClipboardIntoFloor,
  runParametricClashAudit,
  selectEntitiesInMarquee,
  syncRoomBoundsFromPolygon,
  tessellateArcWall,
  WallCutTarget,
} from '../engine/parametricCadEngine';
import {
  deleteStudioLibraryItem,
  saveStudioLibraryItem,
  subscribeStudioLibrary,
} from '../services/projectRepository';
import { StudioLibraryItem, CadCustomBlockDef, CadHatchPatternId, CadStudioLayer, CadDraftEntity } from '../types/vastu';
import { CadCommandConsole, CadConsoleLogEntry } from './CadCommandConsole';
import { CadRadialMenu } from './CadRadialMenu';
import { CadSlidingRibbon } from './CadSlidingRibbon';
import { CadEngineeringWorkbench, WorkbenchTabId } from './CadEngineeringWorkbench';
import { CadDrawerTab, CadStudioDrawers } from './CadStudioDrawers';
import { CadDraftingSvgLayer, CadHatchSvgDefs } from './CadDraftingSvgLayer';
import {
  applyExtendPreviewToFloor,
  applyTrimPreviewToFloor,
  arrayPolarEntities,
  arrayRectangularEntities,
  breakNearestEntityAtPoint,
  buildEntityListSummary,
  computeExtendPreview,
  computeOffsetPreview,
  computePolarSnap,
  computeTrimPreview,
  createCustomBlockFromFloor,
  explodeEntityToDraftLines,
  ExtendPreview,
  healDoubleLineWallJunctions,
  insertCustomBlockAtPoint,
  isLayerLocked,
  joinCollinearDraftLines,
  offsetDraftEntity,
  offsetWallEntity,
  OffsetGhostPreview,
  parseCadInput,
  PolarSnapResult,
  quickSelectEntities,
  resolveCommandAlias,
  resolveStudioLayers,
  rotateFloorEntities,
  scaleFloorEntities,
  TrimPreview,
} from '../engine/cadCommandEngine';
import {
  computePolygonAreaSqFt,
  computePolygonPerimeterFt,
  createRoomHatch,
  createSymbolBlock,
  generateAutoRoomDimensionsAndStamps,
  generateAxisGridFromFloor,
  generateFalseCeilingLayout,
  placeColumnsOnAxisGrid,
  placeWallHuggingFixture,
  quickFurnishRoomMacro,
  QuickFurnishPresetId,
  runAutoArchFullPipeline,
  SmartFixturePreset,
  SmartSymbolDef,
} from '../engine/yqArchEngine';

interface DrawingStudioProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onAskAiAboutRoom: (roomName: string, zone: string) => void;
  onNavigate?: (section: NavSectionId) => void;
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null) => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export const DrawingStudio: React.FC<DrawingStudioProps> = ({
  project,
  analysis,
  onUpdateProject,
  onAskAiAboutRoom,
  onNavigate,
  focusedRoomId,
  onFocusRoom,
  activeFloorIdx: externalFloorIdx,
  onChangeFloorIdx,
  isMaximized,
  onToggleMaximize,
}) => {
  const [internalFloorIdx, setInternalFloorIdx] = useState(externalFloorIdx ?? 0);
  const maxFloorIdx = Math.max(0, project.floors.length - 1);
  const activeFloorIdx =
    typeof externalFloorIdx === 'number'
      ? Math.min(Math.max(0, externalFloorIdx), maxFloorIdx)
      : Math.min(Math.max(0, internalFloorIdx), maxFloorIdx);
  const setActiveFloorIdx = (idx: number) => {
    const clamped = Math.min(Math.max(0, idx), maxFloorIdx);
    setInternalFloorIdx(clamped);
    onChangeFloorIdx?.(clamped);
  };

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const primarySvgRef = useRef<SVGSVGElement | null>(null);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(
    focusedRoomId ?? project.floors[0]?.rooms[0]?.id ?? null
  );
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [snapStepFt, setSnapStepFt] = useState<0.25 | 0.5 | 1>(0.5);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [cursorHud, setCursorHud] = useState<{ x: number; y: number; zone16: string } | null>(null);
  const [draggingRoom, setDraggingRoom] = useState<{
    roomId: string;
    startSvgX: number;
    startSvgY: number;
    origX: number;
    origY: number;
    curX: number;
    curY: number;
    moved: boolean;
  } | null>(null);

  const [selectedOpening, setSelectedOpening] = useState<{
    roomId: string;
    openingId: string;
  } | null>(null);

  const [draggingOpening, setDraggingOpening] = useState<{
    roomId: string;
    openingId: string;
    wall: 'N' | 'E' | 'S' | 'W';
    mode: 'move' | 'resize_start' | 'resize_end';
    startFtX: number;
    startFtY: number;
    origOffset: number;
    origWidth: number;
    curOffset: number;
    curWidth: number;
    moved: boolean;
  } | null>(null);

  // Keep local selection aligned with Studio-wide Focused Room
  useEffect(() => {
    if (focusedRoomId) {
      setSelectedRoomId(focusedRoomId);
    }
  }, [focusedRoomId]);

  const selectAndSyncRoom = (roomId: string | null) => {
    setSelectedRoomId(roomId);
    onFocusRoom?.(roomId);
  };
  const [layers, setLayers] = useState({
    grid: true,
    siteBoundary: true,
    zones8: true,
    zones16: false,
    mandala: false,
    devta45: false,
    mepLayer: true,
    brahmasthan: true,
    energyFlow: true,
    daylightRays: true,
    ventilationFlow: true,
    defects: true,
    openingAudit: true,
    furniture: true,
    dimensions: true,
    rasterUnderlay: true,
  });
  const [overlaysTrayOpen, setOverlaysTrayOpen] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTabId>('schedules');
  const [exportsMenuOpen, setExportsMenuOpen] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [drawMenuOpen, setDrawMenuOpen] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [auditTab, setAuditTab] = useState<'area' | 'openings' | 'ventilation' | 'devta45' | 'mep'>('area');
  const [openingAuditFilter, setOpeningAuditFilter] = useState<'all' | 'conflicts' | 'swing' | 'ventilation' | 'pada'>('all');
  const [draftTool, setDraftTool] = useState<
    'select' | 'draw_room' | 'draw_poly_room' | 'draw_wall' | 'draw_arc_wall' | 'cut_opening' | 'split_room' | 'merge_room' | 'place_door' | 'place_window' | 'place_mep'
  >('select');
  const [polyDraftPts, setPolyDraftPts] = useState<Point2D[]>([]);
  const [arcDraftPts, setArcDraftPts] = useState<Point2D[]>([]);
  const [osnapEnabled, setOsnapEnabled] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [activeOsnap, setActiveOsnap] = useState<OsnapResult | null>(null);
  const [dynamicInputLen, setDynamicInputLen] = useState('');
  const [dynamicInputAngle, setDynamicInputAngle] = useState('0');
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [creatorTab, setCreatorTab] = useState<CreatorTabId>('openings');
  const [split3DOpen, setSplit3DOpen] = useState(false);
  const [elevationsOpen, setElevationsOpen] = useState(false);
  const [elevationView, setElevationView] = useState<ElevationViewId>('S');
  const [cutXFt, setCutXFt] = useState(20);
  const [cutYFt, setCutYFt] = useState(18);
  const [stackAllFloors, setStackAllFloors] = useState(true);
  const [cutOpeningKind, setCutOpeningKind] = useState<'door' | 'window' | 'arch'>('door');
  const [cutOpeningWidthFt, setCutOpeningWidthFt] = useState(3.5);
  const [hoverWallCut, setHoverWallCut] = useState<WallCutTarget | null>(null);
  const [polygonEditRoomId, setPolygonEditRoomId] = useState<string | null>(null);
  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
  const [filletRadiusFt, setFilletRadiusFt] = useState(1.5);
  const [chamferDistFt, setChamferDistFt] = useState(1.5);
  const [multiSel, setMultiSel] = useState<CadMultiSelection>(EMPTY_SELECTION);
  const [cadClipboard, setCadClipboard] = useState<CadClipboardPayload | null>(null);
  const [marquee, setMarquee] = useState<{ startPt: Point2D; curPt: Point2D } | null>(null);
  const [draggingGrip, setDraggingGrip] = useState<
    | { kind: 'wall_p1' | 'wall_p2' | 'wall_mid'; wallId: string; curPt: Point2D; moved: boolean }
    | { kind: 'stair_move'; stairId: string; origX: number; origY: number; startPt: Point2D; curX: number; curY: number; moved: boolean }
    | { kind: 'stair_rotate'; stairId: string; cx: number; cy: number; curDeg: number; moved: boolean }
    | { kind: 'cut_a'; curY: number }
    | { kind: 'cut_b'; curX: number }
    | null
  >(null);
  const [clashRailOpen, setClashRailOpen] = useState(false);
  const [aiCadPreview, setAiCadPreview] = useState<AiCadPreviewState | null>(null);
  const [studioLibrary, setStudioLibrary] = useState<StudioLibraryItem[]>([]);
  const [undoStack, setUndoStack] = useState<FloorPlan[]>([]);
  const [redoStack, setRedoStack] = useState<FloorPlan[]>([]);
  const [blueprintBarOpen, setBlueprintBarOpen] = useState(false);
  const [calibrateScaleMode, setCalibrateScaleMode] = useState(false);
  const [calibratePts, setCalibratePts] = useState<Point2D[]>([]);
  const [calibrateInputVal, setCalibrateInputVal] = useState('14');
  const [calibrateInputUnit, setCalibrateInputUnit] = useState<'ft' | 'm'>('ft');
  const [calibrateRescaleRooms, setCalibrateRescaleRooms] = useState(true);
  const blueprintInputRef = useRef<HTMLInputElement | null>(null);
  const [activeWallPreset, setActiveWallPreset] = useState<
    'exterior_9' | 'interior_6' | 'partition_45' | 'gypsum_4'
  >('interior_6');
  // CAD + YQArch Studio on Steroids state
  const [activeCadCmdId, setActiveCadCmdId] = useState<string | null>(null);
  const [cadPromptText, setCadPromptText] = useState('');
  const [cadInputValue, setCadInputValue] = useState('');
  const [cadDraftPts, setCadDraftPts] = useState<Point2D[]>([]);
  const [cadLogs, setCadLogs] = useState<CadConsoleLogEntry[]>([]);
  const [cadCmdHistory, setCadCmdHistory] = useState<string[]>([]);
  const [cadLastCmdId, setCadLastCmdId] = useState<string | null>(null);
  const [cadRadialState, setCadRadialState] = useState<{ open: boolean; x: number; y: number }>({ open: false, x: 400, y: 300 });
  const [cadDrawerTab, setCadDrawerTab] = useState<CadDrawerTab>(null);
  const [activeLayerId, setActiveLayerId] = useState('A-WALL');
  const [activeHatchPattern, setActiveHatchPattern] = useState<CadHatchPatternId>('tile_grid');
  const [hatchScale, setHatchScale] = useState(1.0);
  const [activeSymbolDef, setActiveSymbolDef] = useState<SmartSymbolDef | null>(null);
  const [symbolRotationDeg, setSymbolRotationDeg] = useState(0);
  const [selectedDraftIds, setSelectedDraftIds] = useState<string[]>([]);
  const [selectedSymbolIds, setSelectedSymbolIds] = useState<string[]>([]);
  const [trimPreview, setTrimPreview] = useState<TrimPreview | null>(null);
  const [extendPreview, setExtendPreview] = useState<ExtendPreview | null>(null);
  const [offsetPreview, setOffsetPreview] = useState<OffsetGhostPreview | null>(null);
  const [polarRay, setPolarRay] = useState<PolarSnapResult | null>(null);
  const [aaPolyPts, setAaPolyPts] = useState<Point2D[]>([]);
  const [healedJunctionPts, setHealedJunctionPts] = useState<Point2D[]>([]);
  const [matchSourceStyle, setMatchSourceStyle] = useState<{
    layerId: string;
    color?: string;
    lineType?: CadDraftEntity['lineType'];
    lineweightMm?: number;
  } | null>(null);
  const [inlineTextEditor, setInlineTextEditor] = useState<{
    pt: Point2D;
    kind: 'text' | 'datum' | 'leader';
    leaderEnd?: Point2D;
    value: string;
  } | null>(null);
  const [polarEnabled, setPolarEnabled] = useState(true);
  const [dynInputEnabled, setDynInputEnabled] = useState(true);
  const [darkSheetEnabled, setDarkSheetEnabled] = useState(false);
  const [offsetDistFt, setOffsetDistFt] = useState(1.0);
  const [doubleWallThicknessIn, setDoubleWallThicknessIn] = useState(9);
  const [inquiryBanner, setInquiryBanner] = useState<string[] | null>(null);
  const [modifyMenuOpen, setModifyMenuOpen] = useState(false);
  const [yqMenuOpen, setYqMenuOpen] = useState(false);
  const cadInputRef = useRef<HTMLInputElement | null>(null);
  const [wallDraft, setWallDraft] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [resizingRoom, setResizingRoom] = useState<{
    roomId: string;
    handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    curX: number;
    curY: number;
    curW: number;
    curH: number;
    moved: boolean;
  } | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{
    roomId: string;
    vertexIdx: number;
    curX: number;
    curY: number;
    moved: boolean;
  } | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x?: number; y?: number } | null>(null);
  const [activeMepKind, setActiveMepKind] = useState<MepElementKind>('structural_column');
  const [drawDraft, setDrawDraft] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [replanModalOpen, setReplanModalOpen] = useState(false);
  const [hoveredDevta, setHoveredDevta] = useState<{
    name: string;
    sanskrit: string;
    zone: string;
    quality: string;
    status: string;
  } | null>(null);
  const [compareMode, setCompareMode] = useState<'single' | 'split'>('single');
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<{ x: number; y: number }[]>([]);
  const [northPlaceMode, setNorthPlaceMode] = useState(false);
  const [northAnchorDraft, setNorthAnchorDraft] = useState<{ x: number; y: number } | null>(null);
  const [cadModalOpen, setCadModalOpen] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [rightPanelMode, setRightPanelMode] = useState<'entity' | 'layers'>('entity');

  const [uploadStatus, setUploadStatus] = useState<{
    loading: boolean;
    message?: string;
    error?: string;
  }>({ loading: false });
  const [repairingCad, setRepairingCad] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const floor: FloorPlan = project.floors[activeFloorIdx] || project.floors[0];
  const resolvedArch = useMemo(() => resolveFloorArchitecture(floor), [floor]);
  const resolvedFloorForAudit = useMemo<FloorPlan>(
    () => ({
      ...floor,
      rooms: resolvedArch.rooms,
      walls: resolvedArch.walls,
      columns: resolvedArch.columns,
      shafts: resolvedArch.shafts,
    }),
    [floor, resolvedArch]
  );
  const needsMultiViewRepair = useMemo(() => hasCorruptedMultiViewRooms(floor), [floor]);
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const brahma = useMemo(() => getBrahmasthanBox(bounds), [bounds]);
  const openingAuditReport = useMemo(
    () => auditFloorOpeningsVastu(resolvedFloorForAudit, project.northAngleDeg, project.siteData),
    [resolvedFloorForAudit, project.northAngleDeg, project.siteData]
  );
  const openingAuditById = useMemo(() => {
    const map = new Map<string, OpeningVastuAuditItem>();
    for (const item of openingAuditReport.items) {
      map.set(`${item.roomId}::${item.openingId}`, item);
    }
    return map;
  }, [openingAuditReport]);

  const handleRepairMultiViewCad = async () => {
    if (!floor) return;
    setRepairingCad(true);
    try {
      const { repairedFloor, extractedRoomCount, summary } = repairMultiViewCadFloor(floor);
      const furnishedRooms = repairedFloor.rooms.map((r) => ({
        ...r,
        furniture: generateThreeFurnitureVariants(r, project.northAngleDeg).vastu_priority,
        activeFurnitureVariant: 'vastu_priority' as const,
      }));
      const finalFloor = syncFurnitureCadLayer({
        ...repairedFloor,
        rooms: furnishedRooms,
      });
      const nextFloors = project.floors.map((f, idx) => (idx === activeFloorIdx ? finalFloor : f));
      await onUpdateProject({ floors: nextFloors });
      setSelectedRoomId(furnishedRooms[0]?.id ?? null);
      setUploadStatus({
        loading: false,
        message: `${summary} Auto-furnished ${extractedRoomCount} rooms calibrated to N ${project.northAngleDeg}°.`,
      });
    } finally {
      setRepairingCad(false);
    }
  };

  const effectiveCadLayers = useMemo(
    () => (floor ? buildDefaultCadLayersForFloor(floor, project.northAngleDeg) : []),
    [floor, project.northAngleDeg]
  );

  const layerVisibilityByName = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const l of effectiveCadLayers) {
      map.set(l.name, l.visible);
    }
    return map;
  }, [effectiveCadLayers]);

  const isDisciplineVisible = (cat: CadLayerConfig['category']): boolean => {
    const matching = effectiveCadLayers.filter((l) => l.category === cat);
    if (matching.length === 0) return true;
    return matching.some((l) => l.visible);
  };

  const handleUpdateCadLayers = async (nextCadLayers: CadLayerConfig[]) => {
    const nextFloors = project.floors.map((f, idx) =>
      idx === activeFloorIdx
        ? {
            ...f,
            cadLayers: nextCadLayers,
            cadLayerSummary: nextCadLayers.map((l) => l.name),
          }
        : f
    );
    await onUpdateProject({ floors: nextFloors });
  };

  const handleResetCadLayers = async () => {
    const strippedFloor: FloorPlan = { ...floor, cadLayers: undefined };
    const defaults = buildDefaultCadLayersForFloor(strippedFloor, project.northAngleDeg);
    await handleUpdateCadLayers(defaults);
  };

  const selectedRoom = floor?.rooms.find((r) => r.id === selectedRoomId) || null;
  const selectedRoomAnalysis = analysis.roomAnalyses.find((r) => r.roomId === selectedRoomId) || null;

  // Subscribe to owner-isolated Studio Library (Firestore + local fallback)
  useEffect(() => {
    const unsub = subscribeStudioLibrary(project.ownerId, setStudioLibrary);
    return () => unsub();
  }, [project.ownerId]);

  // Real-time parametric clash, door swing, ADA clearance & stair audit
  const clashIssues = useMemo(
    () => (floor ? runParametricClashAudit(floor) : []),
    [floor]
  );

  // Automatic smart exterior/interior dimension chains
  const smartDimChains = useMemo(
    () => (floor && floor.autoDimChains ? computeSmartDimensionChains(floor) : []),
    [floor]
  );

  // Undoable floor patch helper
  const commitFloorPatch = (mutator: (draft: FloorPlan) => FloorPlan, label: string) => {
    if (!floor) return;
    const prevSnapshot: FloorPlan = JSON.parse(JSON.stringify(floor));
    const nextFloor = mutator(JSON.parse(JSON.stringify(floor)));
    setUndoStack((prev) => [...prev.slice(-24), prevSnapshot]);
    setRedoStack([]);
    const nextFloors = project.floors.map((fl, idx) => (idx === activeFloorIdx ? nextFloor : fl));
    void onUpdateProject({ floors: nextFloors });
    setUploadStatus({ loading: false, message: label });
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !floor) return;
    const prevFloor = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r.slice(-24), JSON.parse(JSON.stringify(floor))]);
    setUndoStack((u) => u.slice(0, -1));
    const nextFloors = project.floors.map((fl, idx) => (idx === activeFloorIdx ? prevFloor : fl));
    void onUpdateProject({ floors: nextFloors });
    setUploadStatus({ loading: false, message: 'Undid last CAD action.' });
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !floor) return;
    const nextFloor = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-24), JSON.parse(JSON.stringify(floor))]);
    setRedoStack((r) => r.slice(0, -1));
    const nextFloors = project.floors.map((fl, idx) => (idx === activeFloorIdx ? nextFloor : fl));
    void onUpdateProject({ floors: nextFloors });
    setUploadStatus({ loading: false, message: 'Redid CAD action.' });
  };

  /* ========================================================================
   * CAD + YQArch Command Console, Macros & Layer Handlers
   * ====================================================================== */
  const studioLayers = useMemo(() => resolveStudioLayers(floor), [floor]);

  const pushCadLog = (text: string, kind: CadConsoleLogEntry['kind'] = 'info') => {
    setCadLogs((prev) => [...prev.slice(-49), { id: `log_${Date.now()}_${Math.random()}`, kind, text }]);
  };

  const cancelCadCommand = () => {
    setActiveCadCmdId(null);
    setCadPromptText('');
    setCadDraftPts([]);
    setTrimPreview(null);
    setExtendPreview(null);
    setOffsetPreview(null);
    setPolarRay(null);
    setAaPolyPts([]);
    setMatchSourceStyle(null);
    setInlineTextEditor(null);
    setActiveSymbolDef(null);
    setDraftTool('select');
    setMeasureMode(false);
  };

  const handleUpdateStudioLayer = (layerId: string, patch: Partial<CadStudioLayer>) => {
    commitFloorPatch((draft) => {
      const base = resolveStudioLayers(draft);
      return { ...draft, studioLayers: base.map((l) => (l.id === layerId ? { ...l, ...patch } : l)) };
    }, `Updated layer ${layerId}`);
  };

  const handleIsolateStudioLayer = (layerId: string) => {
    commitFloorPatch((draft) => {
      const base = resolveStudioLayers(draft);
      return { ...draft, studioLayers: base.map((l) => ({ ...l, visible: l.id === layerId })) };
    }, `Isolated layer ${layerId}`);
    pushCadLog(`Isolated layer ${layerId}`, 'ok');
  };

  const handleThawAllStudioLayers = () => {
    commitFloorPatch((draft) => {
      const base = resolveStudioLayers(draft);
      return { ...draft, studioLayers: base.map((l) => ({ ...l, visible: true })) };
    }, 'Thawed all CAD layers');
    pushCadLog('All CAD layers thawed & visible', 'ok');
  };

  const handleAddCustomStudioLayer = (name: string, color: string) => {
    commitFloorPatch((draft) => {
      const base = resolveStudioLayers(draft);
      if (base.some((l) => l.id === name)) return draft;
      return {
        ...draft,
        studioLayers: [
          ...base,
          { id: name, name, description: 'Custom studio layer', color, lineweightMm: 0.2, lineType: 'continuous', visible: true, locked: false, printable: true },
        ],
      };
    }, `Created layer ${name}`);
    setActiveLayerId(name);
    pushCadLog(`Created layer ${name}`, 'ok');
  };

  const runAxisGridMacro = (mode: 'auto_detect' | 'uniform', spacingX = 12, spacingY = 12) => {
    if (!floor) return;
    commitFloorPatch((draft) => ({
      ...draft,
      axisGrid: generateAxisGridFromFloor(draft, mode, spacingX, spacingY),
    }), mode === 'auto_detect' ? 'Generated YQArch Axis Grid from rooms' : `Generated ${spacingX}×${spacingY} ft Axis Grid`);
    pushCadLog(`BG: Structural axis grid generated (${mode})`, 'ok');
  };

  const runAutoColumnsMacro = (widthIn = 9, depthIn = 15, shape: 'rect' | 'circle' = 'rect') => {
    if (!floor) return;
    let count = 0;
    commitFloorPatch((draft) => {
      const res = placeColumnsOnAxisGrid(draft, { widthIn, depthIn, shape });
      count = res.placedCount;
      return res.floor;
    }, `Placed RCC columns at axis intersections`);
    pushCadLog(`ZZ: Placed ${count} RCC columns (${widthIn}×${depthIn}") on axis grid`, 'ok');
  };

  const runAutoDimsMacro = () => {
    if (!floor) return;
    commitFloorPatch((draft) => generateAutoRoomDimensionsAndStamps(draft).floor, 'Generated auto dimension chains & room stamps');
    pushCadLog('DD: 3-tier dimensions & room stamps updated', 'ok');
  };

  const runQuickFurnishMacro = (preset: QuickFurnishPresetId = 'auto', targetRoomId?: string) => {
    if (!floor) return;
    const rid = targetRoomId || selectedRoomId;
    if (!rid) { pushCadLog('JJ: Select a room first (or click a room on sheet).', 'warn'); return; }
    commitFloorPatch((draft) => quickFurnishRoomMacro(draft, rid, preset).floor, `Quick-furnished room (${preset})`);
    pushCadLog(`JJ: Room furnished (${preset}) — synced to 3D & BOQ`, 'ok');
  };

  const runSmartFixtureMacro = (preset: SmartFixturePreset, targetRoomId?: string) => {
    if (!floor) return;
    const rid = targetRoomId || selectedRoomId;
    if (!rid) { pushCadLog('ZX: Select a room first.', 'warn'); return; }
    commitFloorPatch((draft) => placeWallHuggingFixture(draft, rid, preset).floor, `Placed wall-hugging fixture (${preset})`);
    pushCadLog(`ZX: Fitted ${preset.replace(/_/g, ' ')} along room wall`, 'ok');
  };

  const runHealWallsMacro = () => {
    if (!floor) return;
    let healed = 0;
    let pts: Point2D[] = [];
    commitFloorPatch((draft) => {
      const res = healDoubleLineWallJunctions(draft.walls || []);
      healed = res.junctionsHealed;
      pts = res.junctionPoints;
      return { ...draft, walls: res.walls };
    }, 'Healed double-line wall L/T/X junctions');
    setHealedJunctionPts(pts);
    pushCadLog(`XW HEAL: ${healed} L/T/X wall junction(s) mitered & healed`, 'ok');
  };

  const runFalseCeilingMacro = (targetRoomId?: string) => {
    if (!floor) return;
    const rid = targetRoomId || selectedRoomId;
    if (!rid) { pushCadLog('CE: Select a room first for False Ceiling + LED grid.', 'warn'); return; }
    let lights = 0;
    commitFloorPatch((draft) => {
      const res = generateFalseCeilingLayout(draft, rid);
      lights = res.lightsPlaced;
      return res.floor;
    }, 'Generated False Ceiling + Cove + LED grid');
    pushCadLog(`CE: Cove border, ${lights} LED downlights, fan & CH tag added`, 'ok');
  };

  const runAutoArchMacro = () => {
    if (!floor) return;
    let summaryText = '';
    let pts: Point2D[] = [];
    commitFloorPatch((draft) => {
      const res = runAutoArchFullPipeline(draft);
      const healed = healDoubleLineWallJunctions(res.floor.walls || []);
      pts = healed.junctionPoints;
      const s = res.summary;
      summaryText = `${s.junctionsHealed} healed · ${s.xAxes}×${s.yAxes} axes · ${s.columnsPlaced} cols · ${s.dimsAdded} dims · ${s.roomsFurnished} furnished · ${s.hatchesAdded} hatches`;
      return { ...res.floor, walls: healed.walls };
    }, 'AUTOARCH: Complete architectural plan generated');
    setHealedJunctionPts(pts);
    pushCadLog(`AUTOARCH: ${summaryText}`, 'ok');
  };

  const handleCreateCustomBlock = (name: string) => {
    if (!floor) return;
    const sel = getActiveCadSelection();
    const blk = createCustomBlockFromFloor(floor, name, sel);
    if (!blk) {
      pushCadLog('B: Select walls, draft entities, or symbols first to create a block.', 'warn');
      return;
    }
    commitFloorPatch((draft) => ({
      ...draft,
      customBlocks: [...(draft.customBlocks || []), blk],
    }), `Created custom block "${blk.name}"`);
    pushCadLog(`B: Saved reusable block "${blk.name}"`, 'ok');
  };

  const handleInsertCustomBlock = (blockDef: CadCustomBlockDef) => {
    if (!floor) return;
    const rm = selectedRoomId ? floor.rooms.find((r) => r.id === selectedRoomId) : null;
    const pt = rm
      ? { x: rm.x + rm.width / 2, y: rm.y + rm.height / 2 }
      : { x: floor.widthFt / 2, y: floor.heightFt / 2 };
    commitFloorPatch((draft) => insertCustomBlockAtPoint(draft, blockDef, pt), `Inserted block "${blockDef.name}"`);
    pushCadLog(`I: Inserted "${blockDef.name}" at (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`, 'ok');
  };

  const handleDeleteCustomBlock = (blockId: string) => {
    commitFloorPatch((draft) => ({
      ...draft,
      customBlocks: (draft.customBlocks || []).filter((b) => b.id !== blockId),
    }), 'Deleted custom block');
    pushCadLog('Deleted custom block definition', 'info');
  };

  const handleQuickSelect = (kind: 'all' | 'wall' | 'draft' | 'symbol' | 'hatch', layerId?: string) => {
    if (!floor) return;
    const res = quickSelectEntities(floor, { kind, layerId });
    setSelectedDraftIds(res.draftIds);
    setSelectedSymbolIds(res.symbolIds);
    if (res.wallIds.length > 0) setSelectedWallId(res.wallIds[0]);
    setMultiSel((prev) => ({ ...prev, wallIds: res.wallIds }));
    const total = res.wallIds.length + res.draftIds.length + res.symbolIds.length + res.hatchIds.length;
    pushCadLog(`QSEL: Selected ${total} (${kind}${layerId ? ` · ${layerId}` : ''})`, 'ok');
  };

  const handleUpdateSelectedDraft = (patch: Partial<CadDraftEntity>) => {
    if (selectedDraftIds.length === 0) return;
    commitFloorPatch((draft) => ({
      ...draft,
      draftEntities: (draft.draftEntities || []).map((d) =>
        selectedDraftIds.includes(d.id) ? { ...d, ...patch } : d
      ),
    }), 'Updated draft entity properties');
  };

  const handleCommitInlineText = () => {
    if (!inlineTextEditor) return;
    const val = inlineTextEditor.value.trim();
    if (!val) { setInlineTextEditor(null); return; }
    const { kind, pt, leaderEnd } = inlineTextEditor;
    if (kind === 'leader' && leaderEnd) {
      commitFloorPatch((draft) => ({
        ...draft,
        draftEntities: [
          ...(draft.draftEntities || []),
          { id: `le_${Date.now()}`, kind: 'leader', layerId: 'A-TEXT', points: [pt, leaderEnd], text: val, textHeightFt: 0.72 },
        ],
      }), `Added leader "${val}"`);
      pushCadLog(`LE: Placed leader callout "${val}"`, 'ok');
    } else if (kind === 'datum') {
      commitFloorPatch((draft) => ({
        ...draft,
        draftEntities: [
          ...(draft.draftEntities || []),
          { id: `elv_${Date.now()}`, kind: 'datum', layerId: 'A-DIM', points: [pt], text: val, textHeightFt: 0.72 },
        ],
      }), `Placed level datum ${val}`);
      pushCadLog(`ELV: Placed datum ${val}`, 'ok');
    } else {
      commitFloorPatch((draft) => ({
        ...draft,
        draftEntities: [
          ...(draft.draftEntities || []),
          { id: `txt_${Date.now()}`, kind: 'text', layerId: 'A-TEXT', points: [pt], text: val, textHeightFt: 0.8 },
        ],
      }), `Placed note "${val}"`);
      pushCadLog(`T: Placed note "${val}"`, 'ok');
    }
    setInlineTextEditor(null);
  };

  const runApplyHatchToRoom = (roomId: string, pattern: CadHatchPatternId) => {
    commitFloorPatch((draft) => {
      const rm = draft.rooms.find((r) => r.id === roomId);
      if (!rm) return draft;
      const kept = (draft.hatches || []).filter((h) => h.roomId !== roomId);
      return { ...draft, hatches: [...kept, createRoomHatch(rm, pattern, hatchScale, 0)] };
    }, `Applied ${pattern} hatch`);
    pushCadLog(`TC: Applied ${pattern} hatch (synced to Flooring BOQ)`, 'ok');
  };

  const getActiveCadSelection = () => ({
    wallIds: selectedWallId ? [selectedWallId, ...multiSel.wallIds] : multiSel.wallIds,
    draftIds: selectedDraftIds,
    colIds: multiSel.columnIds,
    symbolIds: selectedSymbolIds,
  });

  const runArrayRectMacro = (rows: number, cols: number, sx: number, sy: number) => {
    const sel = getActiveCadSelection();
    commitFloorPatch((draft) => arrayRectangularEntities(draft, sel, rows, cols, sx, sy), `Rectangular array ${rows}×${cols}`);
    pushCadLog(`AR: Created ${rows}×${cols} rectangular array`, 'ok');
  };

  const runArrayPolarMacro = (count: number, totalDeg: number) => {
    const sel = getActiveCadSelection();
    const center = { x: (floor?.widthFt || 40) / 2, y: (floor?.heightFt || 36) / 2 };
    commitFloorPatch((draft) => arrayPolarEntities(draft, sel, center, count, totalDeg), `Polar array ×${count}`);
    pushCadLog(`AR: Created ${count}-item polar array (${totalDeg}°)`, 'ok');
  };

  const dispatchCadCommand = (cmdId: string) => {
    const id = cmdId.toUpperCase();
    setCadLastCmdId(id);
    setCadCmdHistory((h) => [...h.slice(-30), id]);
    setDrawMenuOpen(false);
    setModifyMenuOpen(false);
    setYqMenuOpen(false);
    setMoreToolsOpen(false);
    setCadDraftPts([]);
    setTrimPreview(null);
    setExtendPreview(null);
    setOffsetPreview(null);
    setPolarRay(null);
    setAaPolyPts([]);
    setMatchSourceStyle(null);
    setInlineTextEditor(null);
    setInquiryBanner(null);

    // Instant One-Click Commands & Toggles
    if (id === 'UNDO' || id === 'U') { handleUndo(); pushCadLog('UNDO', 'ok'); return; }
    if (id === 'REDO' || id === 'Y') { handleRedo(); pushCadLog('REDO', 'ok'); return; }
    if (id === 'ZE' || id === 'FIT') { setZoom(1); setPan({ x: 0, y: 0 }); pushCadLog('ZE: Zoom extents', 'ok'); return; }
    if (id === 'ZIN') { setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2)))); return; }
    if (id === 'ZOUT') { setZoom((z) => Math.max(0.45, Number((z - 0.2).toFixed(2)))); return; }
    if (id === 'GRID') { setSnapToGrid((v) => !v); pushCadLog('Toggled Snap Grid', 'info'); return; }
    if (id === 'ORTHO') { setOrthoEnabled((v) => !v); pushCadLog('Toggled Ortho 90° lock', 'info'); return; }
    if (id === 'POLAR') { setPolarEnabled((v) => !v); pushCadLog('Toggled Polar Tracking 15°', 'info'); return; }
    if (id === 'OSNAP') { setOsnapEnabled((v) => !v); pushCadLog('Toggled OSNAP', 'info'); return; }
    if (id === 'DYN') { setDynInputEnabled((v) => !v); pushCadLog('Toggled Dynamic Input HUD', 'info'); return; }
    if (id === 'DARKCAD') { setDarkSheetEnabled((v) => !v); pushCadLog('Toggled Drafting Sheet theme', 'info'); return; }
    if (id === 'LA') { setCadDrawerTab((t) => (t === 'layers' ? null : 'layers')); pushCadLog('Opened Layer Manager (LA)', 'info'); return; }
    if (id === 'ELEV') { setElevationsOpen((v) => !v); pushCadLog('Toggled Elevations & Cross-Sections', 'info'); return; }
    if (id === '3D') { setSplit3DOpen((v) => !v); pushCadLog('Toggled live 3D Split View', 'info'); return; }
    if (id === 'CLASH') { setClashRailOpen((v) => !v); pushCadLog('Toggled live Clash & ADA Audit', 'info'); return; }
    if (id === 'ROOM') { cancelCadCommand(); setDraftTool('draw_room'); pushCadLog('ROOM: Drag rectangle on sheet', 'cmd'); return; }
    if (id === 'PROOM') { cancelCadCommand(); setDraftTool('draw_poly_room'); pushCadLog('PROOM: Click vertices, Enter to close', 'cmd'); return; }
    if (id === 'XW' || id === 'WW' || id === 'WALL') {
      cancelCadCommand();
      setActiveWallPreset(doubleWallThicknessIn >= 9 ? 'exterior_9' : doubleWallThicknessIn >= 6 ? 'interior_6' : 'partition_45');
      setDraftTool('draw_wall');
      pushCadLog(`XW: Double-line smart wall (${doubleWallThicknessIn}") — drag start to end`, 'cmd');
      return;
    }
    if (id === 'AWALL') { cancelCadCommand(); setDraftTool('draw_arc_wall'); pushCadLog('AWALL: Click P1 → Mid → P2', 'cmd'); return; }
    if (id === 'AD' || id === 'AW') { cancelCadCommand(); setDraftTool('cut_opening'); pushCadLog('AD: Hover any wall & click to cut opening', 'cmd'); return; }
    if (id === 'AUTOARCH' || id === 'BUILDALL' || id === 'SUPERARCH' || id === 'MAGIC') { runAutoArchMacro(); return; }
    if (id === 'BG' || id === 'AX') { runAxisGridMacro('auto_detect'); setCadDrawerTab('macros'); return; }
    if (id === 'ZZ') { runAutoColumnsMacro(9, 15, 'rect'); return; }
    if (id === 'DD') { runAutoDimsMacro(); return; }
    if (id === 'JJ') { if (selectedRoomId) runQuickFurnishMacro('auto'); else setCadDrawerTab('macros'); return; }
    if (id === 'ZX') { setCadDrawerTab('macros'); pushCadLog('ZX: Pick a room & choose wall-hugging fixture', 'cmd'); return; }
    if (id === 'ST') { setCreatorTab('structure'); setCreatorOpen(true); pushCadLog('ST: Opened Staircase & Structure Creator', 'info'); return; }
    if (id === 'CE') {
      if (selectedRoomId) runFalseCeilingMacro(selectedRoomId);
      else setCadDrawerTab('macros');
      return;
    }
    if (id === 'B' || id === 'I' || id === 'QSEL') {
      setCadDrawerTab('blocks');
      pushCadLog(`${id}: Opened Custom Blocks & Quick Select drawer`, 'info');
      return;
    }
    if (id === 'X') {
      if (selectedDraftIds.length > 0 && floor) {
        let count = 0;
        commitFloorPatch((draft) => {
          let cur = draft;
          for (const did of selectedDraftIds) {
            const res = explodeEntityToDraftLines(cur, { kind: 'draft', id: did });
            cur = res.floor;
            count += res.linesCreated;
          }
          return cur;
        }, `Exploded selection into ${count} lines`);
        setSelectedDraftIds([]);
        pushCadLog(`X: Exploded into ${count} individual line segment(s)`, 'ok');
        return;
      }
      if (selectedRoomId && floor) {
        let count = 0;
        commitFloorPatch((draft) => {
          const res = explodeEntityToDraftLines(draft, { kind: 'room', id: selectedRoomId });
          count = res.linesCreated;
          return res.floor;
        }, 'Exploded room perimeter to lines');
        pushCadLog(`X: Exploded room into ${count} draft lines`, 'ok');
        return;
      }
      setActiveCadCmdId('X');
      setCadPromptText('EXPLODE: Click a room or rect/polyline to break into lines:');
      return;
    }
    if (id === 'MA') {
      setActiveCadCmdId('MA');
      setCadPromptText('MATCH PROP: Click source wall or draft entity to copy its style:');
      pushCadLog('MA: Pick source entity, then click targets to paint style', 'cmd');
      return;
    }
    if (id === 'TC' || id === 'MH') { setCadDrawerTab('hatches'); setActiveCadCmdId('TC'); setCadPromptText('Click any room to apply active hatch pattern'); return; }
    if (id === 'YQ' || id === 'BLOCKS' || id === 'SYM') { setCadDrawerTab('symbols'); pushCadLog('YQ: Pick a symbol block & click sheet to stamp', 'cmd'); return; }
    if (id === 'AR') { setCadDrawerTab('array'); pushCadLog('AR: Configure Rectangular or Polar array', 'cmd'); return; }
    if (id === 'J') {
      let jc = 0;
      commitFloorPatch((draft) => {
        const res = joinCollinearDraftLines(draft);
        jc = res.joinedCount;
        return res.floor;
      }, 'Joined collinear CAD lines');
      pushCadLog(`J: Welded ${jc} collinear line segment(s)`, 'ok');
      return;
    }
    if (id === 'MI') { handleMirrorSelection('H'); pushCadLog('MI: Mirrored selection horizontally', 'ok'); return; }
    if (id === 'M' || id === 'CO' || id === 'CP') {
      if (id !== 'M' && getSelectionCount(multiSel) > 0) handleCopySelection();
      cancelCadCommand();
      setDraftTool('select');
      pushCadLog(`${id}: Drag selected elements or marquee box`, 'cmd');
      return;
    }
    if (id === 'F') {
      if (selectedRoomId) setPolygonEditRoomId(selectedRoomId);
      pushCadLog('F: Select a room corner to apply Fillet radius', 'cmd');
      return;
    }
    if (id === 'CHA') {
      if (selectedRoomId) setPolygonEditRoomId(selectedRoomId);
      pushCadLog('CHA: Select a room corner to apply Chamfer bevel', 'cmd');
      return;
    }
    if (id === 'RO') {
      const sel = getActiveCadSelection();
      if (sel.wallIds.length + sel.draftIds.length + sel.colIds.length + sel.symbolIds.length > 0) {
        const pivot = { x: (floor?.widthFt || 40) / 2, y: (floor?.heightFt || 36) / 2 };
        commitFloorPatch((draft) => rotateFloorEntities(draft, sel, pivot, 90), 'Rotated selection 90°');
        pushCadLog('RO: Rotated selection +90° (type angle in CMD for custom)', 'ok');
        setActiveCadCmdId('RO');
        setCadPromptText('Enter custom rotation angle in degrees (e.g. 45) or Esc:');
        return;
      }
      setActiveCadCmdId('RO');
      setCadPromptText('Select wall/draft/symbol first, then enter angle °');
      return;
    }
    if (id === 'SC') {
      setActiveCadCmdId('SC');
      setCadPromptText('Enter uniform scale factor (e.g. 1.25 or 0.5) & press Enter:');
      return;
    }
    if (id === 'O') {
      setActiveCadCmdId('O');
      setCadPromptText(`Offset distance [${offsetDistFt} ft] — type value or click a wall/line side:`);
      return;
    }
    if (id === 'E' || id === 'DEL') {
      if (selectedDraftIds.length > 0 || selectedSymbolIds.length > 0) {
        commitFloorPatch((draft) => ({
          ...draft,
          draftEntities: (draft.draftEntities || []).filter((d) => !selectedDraftIds.includes(d.id)),
          symbolBlocks: (draft.symbolBlocks || []).filter((s) => !selectedSymbolIds.includes(s.id)),
        }), 'Erased selected CAD entities');
        setSelectedDraftIds([]);
        setSelectedSymbolIds([]);
        pushCadLog('E: Erased selected draft/symbol entities', 'ok');
        return;
      }
      if (getSelectionCount(multiSel) > 0) { handleDeleteSelection(); return; }
      setActiveCadCmdId('E');
      setCadPromptText('Click any draft entity or symbol to erase:');
      return;
    }

    // Interactive Multi-Click Commands
    const prompts: Record<string, string> = {
      L: 'LINE: Click start point or type x,y / @dx,dy / @dist<ang:',
      PL: 'PLINE: Click points (press Enter or type C to close):',
      REC: 'RECT: Click corner 1, then corner 2 (or type W,D):',
      C: 'CIRCLE: Click center point, then radius point (or type R):',
      EL: 'ELLIPSE: Click center point, then edge:',
      POL: 'POLYGON (6 sides): Click center, then corner radius:',
      XL: 'XLINE: Click point 1, then direction point:',
      REVCLOUD: 'REVCLOUD: Click opposite corners to mark revision:',
      PO: 'POINT: Click sheet to place datum node:',
      WIPE: 'WIPEOUT: Click opposite corners to mask background:',
      TR: 'TRIM: Hover any wall/line segment (red preview) & click to trim:',
      EX: 'EXTEND: Hover near line/wall endpoint (green preview) & click to extend:',
      BR: 'BREAK: Click any wall or line to split cleanly in two:',
      WT: 'WALL THICKNESS: Click any wall to cycle 4.5" → 6" → 9" → 12":',
      DLI: 'DIM LINEAR: Click P1, then P2 to annotate distance:',
      DAL: 'DIM ALIGNED: Click P1, then P2 to annotate aligned length:',
      DAN: 'DIM ANGULAR: Click vertex, ray 1 point, then ray 2 point:',
      DRA: 'DIM RADIUS: Click center, then rim point to annotate radius:',
      LE: 'LEADER: Click arrow anchor, then elbow point for callout:',
      T: 'TEXT: Click point on sheet to place & edit architectural note:',
      ELV: 'DATUM: Click point on sheet to place & edit level tag:',
      ROOMTAG: 'ROOM STAMP: Click any room to stamp W×D & Area:',
      DI: 'DISTANCE: Click P1, then P2 to measure distance, ΔX, ΔY & angle:',
      AA: 'AREA: Click a room OR pick polygon points (Enter/double-click finishes):',
      ID: 'ID POINT: Click anywhere to display exact world coordinates:',
      LIST: 'LIST: Click any wall, room, or line to inspect geometry & volume:',
    };
    setDraftTool('select');
    setActiveCadCmdId(id);
    setCadPromptText(prompts[id] || `${id}: Click sheet or press Esc`);
    pushCadLog(`> ${id}: ${prompts[id] || 'Active'}`, 'cmd');
  };

  const handleSubmitCadInput = (raw: string) => {
    const trimmed = raw.trim();
    setCadInputValue('');
    if (!trimmed) {
      if (activeCadCmdId === 'AA' && aaPolyPts.length >= 3) {
        const area = computePolygonAreaSqFt(aaPolyPts);
        const perim = computePolygonPerimeterFt(aaPolyPts);
        setInquiryBanner([
          `POLYGON AREA (${aaPolyPts.length} pts)`,
          `${area.toFixed(1)} sq ft (${(area * 0.092903).toFixed(2)} sq m)`,
          `Perimeter: ${perim.toFixed(1)} ft`,
        ]);
        pushCadLog(`AA: Polygon = ${area.toFixed(1)} sf · Perim ${perim.toFixed(1)} ft`, 'ok');
        setAaPolyPts([]);
        return;
      }
      if (activeCadCmdId === 'PL' && cadDraftPts.length >= 2) {
        const pts = [...cadDraftPts];
        commitFloorPatch((draft) => ({
          ...draft,
          draftEntities: [...(draft.draftEntities || []), { id: `pl_${Date.now()}`, kind: 'polyline', layerId: activeLayerId, points: pts }],
        }), 'Created polyline');
        pushCadLog(`PL: Created polyline (${pts.length} pts)`, 'ok');
        setCadDraftPts([]);
        return;
      }
      if (!activeCadCmdId && cadLastCmdId) {
        dispatchCadCommand(cadLastCmdId);
      }
      return;
    }

    // If inside an active command, parse numeric/coordinate/keyword inputs
    if (activeCadCmdId) {
      const lastPt = cadDraftPts[cadDraftPts.length - 1] || null;
      const parsed = parseCadInput(trimmed, lastPt, cursorHud ? { x: cursorHud.x, y: cursorHud.y } : null);
      if (activeCadCmdId === 'O' && parsed.kind === 'number') {
        setOffsetDistFt(Math.max(0.25, parsed.value));
        pushCadLog(`O: Offset distance set to ${parsed.value} ft — click a wall/line`, 'ok');
        return;
      }
      if (activeCadCmdId === 'RO' && parsed.kind === 'number') {
        const sel = getActiveCadSelection();
        const pivot = { x: (floor?.widthFt || 40) / 2, y: (floor?.heightFt || 36) / 2 };
        commitFloorPatch((draft) => rotateFloorEntities(draft, sel, pivot, parsed.value), `Rotated ${parsed.value}°`);
        pushCadLog(`RO: Rotated selection by ${parsed.value}°`, 'ok');
        cancelCadCommand();
        return;
      }
      if (activeCadCmdId === 'SC' && parsed.kind === 'number') {
        const sel = getActiveCadSelection();
        const pivot = { x: (floor?.widthFt || 40) / 2, y: (floor?.heightFt || 36) / 2 };
        commitFloorPatch((draft) => scaleFloorEntities(draft, sel, pivot, parsed.value), `Scaled ×${parsed.value}`);
        pushCadLog(`SC: Scaled selection by ×${parsed.value}`, 'ok');
        cancelCadCommand();
        return;
      }
      if (activeCadCmdId === 'PL' && parsed.kind === 'keyword' && parsed.word === 'C' && cadDraftPts.length >= 3) {
        const pts = [...cadDraftPts];
        commitFloorPatch((draft) => ({
          ...draft,
          draftEntities: [...(draft.draftEntities || []), { id: `pl_${Date.now()}`, kind: 'polyline', layerId: activeLayerId, points: pts, closed: true }],
        }), 'Created closed polyline');
        pushCadLog(`PL: Closed polyline (${pts.length} vertices)`, 'ok');
        setCadDraftPts([]);
        return;
      }
      if (parsed.kind === 'point' && (activeCadCmdId === 'L' || activeCadCmdId === 'PL')) {
        if (cadDraftPts.length >= 1) {
          const p1 = cadDraftPts[cadDraftPts.length - 1];
          const p2 = parsed.pt;
          if (activeCadCmdId === 'L') {
            commitFloorPatch((draft) => ({
              ...draft,
              draftEntities: [...(draft.draftEntities || []), { id: `ln_${Date.now()}`, kind: 'line', layerId: activeLayerId, points: [p1, p2] }],
            }), `Line (${Math.hypot(p2.x - p1.x, p2.y - p1.y).toFixed(1)} ft)`);
          }
        }
        setCadDraftPts((prev) => [...prev, parsed.pt]);
        pushCadLog(`Point: (${parsed.pt.x.toFixed(1)}, ${parsed.pt.y.toFixed(1)})`, 'info');
        return;
      }
    }

    const resolved = resolveCommandAlias(trimmed);
    if (resolved.cmd) {
      dispatchCadCommand(resolved.cmd.id);
    } else {
      pushCadLog(`Unknown command "${trimmed}". Try: L, XW, AD, TR, EX, O, RO, SC, AR, F, BG, ZZ, DD, JJ, ZX, TC, YQ, DI, AA, LA`, 'warn');
    }
  };

  // Sync default section cut planes to active floor center when floor changes
  useEffect(() => {
    if (!floor) return;
    setCutXFt(Number((floor.widthFt * 0.5).toFixed(1)));
    setCutYFt(Number((floor.heightFt * 0.5).toFixed(1)));
    setMultiSel(EMPTY_SELECTION);
    setPolygonEditRoomId(null);
    setSelectedVertexIdx(null);
  }, [activeFloorIdx, floor?.id]);

  // Tactile Multi-Select / Copy / Paste / Mirror / Delete helpers
  const activeSelectionForOps = (): CadMultiSelection => {
    if (getSelectionCount(multiSel) > 0) return multiSel;
    if (selectedRoomId) {
      return { ...EMPTY_SELECTION, roomIds: [selectedRoomId] };
    }
    return EMPTY_SELECTION;
  };

  const handleCopySelection = () => {
    if (!floor) return;
    const sel = activeSelectionForOps();
    const count = getSelectionCount(sel);
    if (count === 0) return;
    const payload = copySelectionFromFloor(floor, sel);
    setCadClipboard(payload);
    setUploadStatus({ loading: false, message: `Copied ${count} CAD element${count > 1 ? 's' : ''} to clipboard.` });
  };

  const handlePasteSelection = () => {
    if (!floor || !cadClipboard) return;
    const prevSnapshot: FloorPlan = JSON.parse(JSON.stringify(floor));
    const { nextFloor, newSelection } = pasteClipboardIntoFloor(floor, cadClipboard, 2.5);
    setUndoStack((prev) => [...prev.slice(-24), prevSnapshot]);
    setRedoStack([]);
    setMultiSel(newSelection);
    if (newSelection.roomIds.length > 0) selectAndSyncRoom(newSelection.roomIds[0]);
    const nextFloors = project.floors.map((fl, idx) => (idx === activeFloorIdx ? nextFloor : fl));
    void onUpdateProject({ floors: nextFloors });
    setUploadStatus({
      loading: false,
      message: `Pasted ${getSelectionCount(newSelection)} CAD element(s) (+2.5 ft offset).`,
    });
  };

  const handleMirrorSelection = (axis: 'H' | 'V') => {
    if (!floor) return;
    const sel = activeSelectionForOps();
    if (getSelectionCount(sel) === 0) return;
    commitFloorPatch((draft) => mirrorSelectionInFloor(draft, sel, axis), `Mirrored selection ${axis === 'H' ? 'horizontally' : 'vertically'}.`);
  };

  const handleDeleteSelection = () => {
    if (!floor) return;
    const sel = activeSelectionForOps();
    const count = getSelectionCount(sel);
    if (count === 0) return;
    const remainingRooms = (floor.rooms || []).filter((r) => !sel.roomIds.includes(r.id));
    commitFloorPatch((draft) => deleteSelectionFromFloor(draft, sel), `Deleted ${count} selected element(s).`);
    setMultiSel(EMPTY_SELECTION);
    if (selectedRoomId && sel.roomIds.includes(selectedRoomId)) {
      selectAndSyncRoom(remainingRooms[0]?.id || null);
    }
  };

  // Align & Distribute multi-selected rooms cleanly on canvas
  const handleAlignRooms = (mode: 'left' | 'top' | 'dist_h' | 'dist_v') => {
    if (!floor || multiSel.roomIds.length < 2) return;
    commitFloorPatch((draft) => {
      const targets = draft.rooms.filter((r) => multiSel.roomIds.includes(r.id));
      if (targets.length < 2) return draft;
      const updates = new Map<string, { dx: number; dy: number }>();

      if (mode === 'left') {
        const minX = Math.min(...targets.map((r) => r.x));
        for (const r of targets) updates.set(r.id, { dx: minX - r.x, dy: 0 });
      } else if (mode === 'top') {
        const minY = Math.min(...targets.map((r) => r.y));
        for (const r of targets) updates.set(r.id, { dx: 0, dy: minY - r.y });
      } else if (mode === 'dist_h' && targets.length >= 3) {
        const sorted = [...targets].sort((a, b) => a.x - b.x);
        const startX = sorted[0].x;
        const endX = sorted[sorted.length - 1].x;
        const step = (endX - startX) / (sorted.length - 1);
        sorted.forEach((r, i) => updates.set(r.id, { dx: Number((startX + i * step - r.x).toFixed(2)), dy: 0 }));
      } else if (mode === 'dist_v' && targets.length >= 3) {
        const sorted = [...targets].sort((a, b) => a.y - b.y);
        const startY = sorted[0].y;
        const endY = sorted[sorted.length - 1].y;
        const step = (endY - startY) / (sorted.length - 1);
        sorted.forEach((r, i) => updates.set(r.id, { dx: 0, dy: Number((startY + i * step - r.y).toFixed(2)) }));
      }

      return {
        ...draft,
        rooms: draft.rooms.map((r) => {
          const d = updates.get(r.id);
          if (!d) return r;
          return {
            ...r,
            x: Number((r.x + d.dx).toFixed(2)),
            y: Number((r.y + d.dy).toFixed(2)),
            polygon: r.polygon
              ? r.polygon.map((p) => ({ x: Number((p.x + d.dx).toFixed(2)), y: Number((p.y + d.dy).toFixed(2)) }))
              : undefined,
          };
        }),
      };
    }, `Aligned ${multiSel.roomIds.length} selected rooms (${mode}).`);
  };

  // Polygon Room Shape Editor: Fillet / Chamfer / Insert & Delete Vertex
  const handleEnterPolygonEdit = (roomId: string) => {
    if (!floor) return;
    const rm = floor.rooms.find((r) => r.id === roomId);
    if (!rm) return;
    if (!rm.polygon || rm.polygon.length < 3) {
      const pts = getRoomPolygonPoints(rm);
      commitFloorPatch(
        (draft) => ({
          ...draft,
          rooms: draft.rooms.map((r) => (r.id === roomId ? syncRoomBoundsFromPolygon(r, pts) : r)),
        }),
        `Converted ${rm.name} to editable polygon.`
      );
    }
    setPolygonEditRoomId(roomId);
    setSelectedVertexIdx(0);
    setDraftTool('select');
  };

  const handleApplyVertexFillet = () => {
    if (!floor || !polygonEditRoomId || selectedVertexIdx === null) return;
    const rVal = Math.max(0.25, Math.min(8, filletRadiusFt));
    commitFloorPatch((draft) => ({
      ...draft,
      rooms: draft.rooms.map((r) => {
        if (r.id !== polygonEditRoomId) return r;
        const pts = getRoomPolygonPoints(r);
        const nextPts = applyPolygonFillet(pts, selectedVertexIdx, rVal, 5);
        return syncRoomBoundsFromPolygon(r, nextPts);
      }),
    }), `Applied ${rVal.toFixed(1)} ft corner fillet.`);
  };

  const handleApplyVertexChamfer = () => {
    if (!floor || !polygonEditRoomId || selectedVertexIdx === null) return;
    const dVal = Math.max(0.25, Math.min(8, chamferDistFt));
    commitFloorPatch((draft) => ({
      ...draft,
      rooms: draft.rooms.map((r) => {
        if (r.id !== polygonEditRoomId) return r;
        const pts = getRoomPolygonPoints(r);
        const nextPts = applyPolygonChamfer(pts, selectedVertexIdx, dVal);
        return syncRoomBoundsFromPolygon(r, nextPts);
      }),
    }), `Applied ${dVal.toFixed(1)} ft corner chamfer.`);
  };

  const handleDeleteSelectedVertex = () => {
    if (!floor || !polygonEditRoomId || selectedVertexIdx === null) return;
    const rm = floor.rooms.find((r) => r.id === polygonEditRoomId);
    if (!rm) return;
    const pts = getRoomPolygonPoints(rm);
    if (pts.length <= 3) return;
    commitFloorPatch((draft) => ({
      ...draft,
      rooms: draft.rooms.map((r) => {
        if (r.id !== polygonEditRoomId) return r;
        const nextPts = getRoomPolygonPoints(r).filter((_, i) => i !== selectedVertexIdx);
        return syncRoomBoundsFromPolygon(r, nextPts);
      }),
    }), `Removed polygon vertex #${selectedVertexIdx + 1}.`);
    setSelectedVertexIdx(Math.max(0, selectedVertexIdx - 1));
  };

  const handleInsertMidpointVertex = (roomId: string, afterIdx: number) => {
    if (!floor) return;
    commitFloorPatch((draft) => ({
      ...draft,
      rooms: draft.rooms.map((r) => {
        if (r.id !== roomId) return r;
        const pts = getRoomPolygonPoints(r);
        const a = pts[afterIdx];
        const b = pts[(afterIdx + 1) % pts.length];
        const mid = { x: Number(((a.x + b.x) / 2).toFixed(2)), y: Number(((a.y + b.y) / 2).toFixed(2)) };
        const nextPts = [...pts.slice(0, afterIdx + 1), mid, ...pts.slice(afterIdx + 1)];
        return syncRoomBoundsFromPolygon(r, nextPts);
      }),
    }), 'Inserted polygon vertex at edge midpoint.');
    setSelectedVertexIdx(afterIdx + 1);
  };

  // Live Wall-Hosted Opening Cut Commit
  const handleCommitOpeningCut = async (target: WallCutTarget) => {
    if (!floor) return;
    const kind: RoomOpening['kind'] = cutOpeningKind === 'window' ? 'window' : 'door';
    const leafStyle: OpeningLeafStyle =
      cutOpeningKind === 'arch' ? 'arch' : cutOpeningKind === 'window' ? 'sliding' : 'single';
    const existingCount = floor.rooms.reduce(
      (acc, r) => acc + (r.openings || []).filter((o) => o.kind === kind).length,
      0
    );
    const code = cutOpeningKind === 'arch' ? `AR${existingCount + 1}` : `${kind === 'door' ? 'D' : 'W'}${existingCount + 1}`;
    const prevSnapshot: FloorPlan = JSON.parse(JSON.stringify(floor));
    const { rooms: nextRooms, createdOpeningId } = addOpeningToRoomWithLink(
      floor.rooms,
      target.roomId,
      {
        kind,
        leafStyle,
        wall: target.wall,
        offsetFt: target.offsetFt,
        widthFt: cutOpeningWidthFt,
        heightFt: cutOpeningKind === 'window' ? 4.5 : 7.0,
        sillHeightFt: cutOpeningKind === 'window' ? 3.0 : 0,
        code,
        swingDir: kind === 'door' && cutOpeningKind !== 'arch' ? 'in' : 'none',
        hingeSide: kind === 'door' && cutOpeningKind !== 'arch' ? 'left' : undefined,
        frameFinish: cutOpeningKind === 'arch' ? 'champagne_brass' : 'teak',
        source: 'manual',
      }
    );
    setUndoStack((prev) => [...prev.slice(-24), prevSnapshot]);
    setRedoStack([]);
    await updateCurrentFloorRooms(nextRooms);
    setSelectedOpening({ roomId: target.roomId, openingId: createdOpeningId });
    selectAndSyncRoom(target.roomId);
    setUploadStatus({
      loading: false,
      message: `Cut ${code} (${cutOpeningWidthFt.toFixed(1)} ft) on ${target.wall} wall of ${target.roomName}.`,
    });
  };

  const handleApplyClashFix = (issue: ParametricClashIssue) => {
    if (!issue.fixType) return;
    commitFloorPatch((draft) => {
      if (issue.fixType === 'stair_cw' && issue.entityId) {
        return {
          ...draft,
          staircases: (draft.staircases || []).map((s) =>
            s.id === issue.entityId ? { ...s, turnDir: 'clockwise' } : s
          ),
        };
      }
      if (issue.fixType === 'widen_stair' && issue.entityId) {
        return {
          ...draft,
          staircases: (draft.staircases || []).map((s) =>
            s.id === issue.entityId ? { ...s, widthFt: 3.5 } : s
          ),
        };
      }
      if (issue.fixType === 'flip_door_cw' && issue.roomId && issue.entityId) {
        return {
          ...draft,
          rooms: draft.rooms.map((r) =>
            r.id === issue.roomId
              ? {
                  ...r,
                  openings: (r.openings || []).map((op) =>
                    op.id === issue.entityId ? { ...op, hingeSide: 'right', swingDir: 'in' } : op
                  ),
                }
              : r
          ),
        };
      }
      if (issue.fixType === 'nudge_furniture' && issue.roomId && issue.entityId) {
        return {
          ...draft,
          rooms: draft.rooms.map((r) =>
            r.id === issue.roomId
              ? {
                  ...r,
                  furniture: (r.furniture || []).map((f) => {
                    if (f.id !== issue.entityId) return f;
                    const nx = Math.min(Math.max(0.4, f.x + 1.5), Math.max(0.4, r.width - f.width - 0.4));
                    const ny = Math.min(Math.max(0.4, f.y + 1.0), Math.max(0.4, r.height - f.depth - 0.4));
                    return { ...f, x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) };
                  }),
                }
              : r
          ),
        };
      }
      return draft;
    }, `Fixed: ${issue.title}`);
  };

  const handleApplyAiCadPreview = () => {
    if (!aiCadPreview || aiCadPreview.actions.length === 0) return;
    commitFloorPatch((draft) => {
      const { nextFloor } = applyTextToCadActionsToFloor(draft, aiCadPreview.actions);
      return nextFloor;
    }, `Applied AI CAD patch (${aiCadPreview.actions.length} ops)`);
    setAiCadPreview(null);
  };

  const handleCommitDynamicWallInput = () => {
    const len = Number(dynamicInputLen);
    if (!Number.isFinite(len) || len < 0.5) return;
    const deg = Number(dynamicInputAngle) || 0;
    const rad = (-deg * Math.PI) / 180;
    const origin = arcDraftPts[0] || (wallDraft ? { x: wallDraft.startX, y: wallDraft.startY } : selectedRoom ? { x: selectedRoom.x, y: selectedRoom.y } : { x: 4, y: 4 });
    const x2 = Number((origin.x + Math.cos(rad) * len).toFixed(2));
    const y2 = Number((origin.y + Math.sin(rad) * len).toFixed(2));
    const thick = activeWallPreset === 'exterior_9' ? 9 : activeWallPreset === 'partition_45' ? 4.5 : activeWallPreset === 'gypsum_4' ? 4 : 6;
    commitFloorPatch((draft) => {
      const wall: StructuralWallEntity = {
        id: `wall_dyn_${Date.now()}`,
        x1: origin.x,
        y1: origin.y,
        x2,
        y2,
        thicknessIn: thick,
        wallKind: activeWallPreset === 'exterior_9' ? 'exterior_load_bearing' : activeWallPreset === 'gypsum_4' ? 'lightweight_gypsum' : 'interior_partition',
        heightFt: 10,
        isLocked: activeWallPreset === 'exterior_9',
        note: `Typed ${len} ft @ ${deg}°`,
      };
      return { ...draft, walls: [...(draft.walls || []), wall] };
    }, `Drafted ${len} ft wall @ ${deg}°`);
    setDynamicInputLen('');
    setWallDraft(null);
    setArcDraftPts([]);
  };

  const pxPerFt = 14;
  const pad = 64;
  const svgW = Math.max(580, Math.round(bounds.width * pxPerFt + pad * 2));
  const svgH = Math.max(440, Math.round(bounds.height * pxPerFt + pad * 2));

  const tx = (x: number) => (x - bounds.minX) * pxPerFt + pad;
  const ty = (y: number) => (y - bounds.minY) * pxPerFt + pad;

  const updateCurrentFloorRooms = async (nextRooms: RoomEntity[], extraFloor?: Partial<FloorPlan>) => {
    const nextFloors = project.floors.map((f, idx) =>
      idx === activeFloorIdx
        ? syncFurnitureCadLayer({ ...f, ...extraFloor, rooms: nextRooms })
        : f
    );
    const groundFloor = nextFloors.find((f) => f.floorIndex === 0) || nextFloors[0];
    const derivedEntrance = groundFloor
      ? deriveMainEntrancePadaFromFloor(groundFloor, project.northAngleDeg)
      : null;
    const sitePatch =
      derivedEntrance &&
      (derivedEntrance.mainGatePada !== project.siteData.mainGatePada ||
        derivedEntrance.mainGateDirection !== project.siteData.mainGateDirection)
        ? {
            siteData: {
              ...project.siteData,
              mainGateDirection: derivedEntrance.mainGateDirection,
              mainGatePada: derivedEntrance.mainGatePada,
            },
          }
        : {};
    await onUpdateProject({ floors: nextFloors, ...sitePatch });
  };

  const handleMutateOpening = async (
    roomId: string,
    openingId: string,
    patch: Partial<RoomOpening> | null
  ) => {
    const hydratedRooms = floor.rooms.map((r) =>
      r.openings && r.openings.length > 0
        ? r
        : { ...r, openings: resolvedArch.openingsByRoomId[r.id] || [] }
    );
    const nextRooms = applyOpeningMutationToRooms(
      hydratedRooms,
      roomId,
      openingId,
      patch === null ? 'DELETE' : patch
    );
    if (patch === null) {
      setSelectedOpening(null);
    }
    await updateCurrentFloorRooms(nextRooms);
  };

  const handleToggleColumnLock = async (colId: string) => {
    const baseCols = floor.columns && floor.columns.length > 0 ? floor.columns : resolvedArch.columns;
    const nextCols = baseCols.map((c) =>
      c.id === colId ? { ...c, isLocked: !c.isLocked } : c
    );
    await updateCurrentFloorRooms(floor.rooms, { columns: nextCols });
  };

  const handleFixAllOpeningSwings = async () => {
    const hydratedRooms = floor.rooms.map((r) =>
      r.openings && r.openings.length > 0
        ? r
        : { ...r, openings: resolvedArch.openingsByRoomId[r.id] || [] }
    );
    const { rooms: nextRooms, fixedCount } = fixAllFloorOpeningSwingsToClockwise(hydratedRooms);
    if (fixedCount === 0) {
      setUploadStatus({
        loading: false,
        message: 'All doors and casement windows already swing Clockwise (Pradakshina).',
      });
      return;
    }
    await updateCurrentFloorRooms(nextRooms);
    setUploadStatus({
      loading: false,
      message: `Corrected ${fixedCount} door/window ${fixedCount === 1 ? 'opening' : 'openings'} to Clockwise (Pradakshina) swing and synced paired walls.`,
    });
  };

  const handleRoomFieldChange = async (roomId: string, patch: Partial<RoomEntity>) => {
    const nextRooms = floor.rooms.map((r) => {
      if (r.id !== roomId) return r;
      const merged: RoomEntity = { ...r, ...patch };
      if (
        patch.width !== undefined ||
        patch.height !== undefined ||
        patch.x !== undefined ||
        patch.y !== undefined
      ) {
        return {
          ...merged,
          furniture: reconcileFurnitureAfterRoomEdit(r, merged, project.northAngleDeg),
        };
      }
      return merged;
    });
    await updateCurrentFloorRooms(nextRooms);
  };

  const handleAddRoom = async () => {
    const newRoom: RoomEntity = {
      id: `room_${Date.now()}`,
      name: `New Space ${floor.rooms.length + 1}`,
      roomType: 'study_office',
      x: Math.round(bounds.minX + 2),
      y: Math.round(bounds.minY + 2),
      width: 12,
      height: 10,
      doorWall: 'N',
      windowWalls: ['E'],
      furniture: [],
    };
    await updateCurrentFloorRooms([...floor.rooms, newRoom]);
    setSelectedRoomId(newRoom.id);
  };

  const handleDeleteRoom = async (roomId: string) => {
    const nextRooms = floor.rooms.filter((r) => r.id !== roomId);
    await updateCurrentFloorRooms(nextRooms);
    setSelectedRoomId(nextRooms[0]?.id ?? null);
  };

  const padavinyasaReport = useMemo(
    () => (floor ? computePadavinyasaAndMarma(floor, project.northAngleDeg) : null),
    [floor, project.northAngleDeg]
  );

  const mepAuditReport = useMemo(
    () => (floor ? computeMepStructuralAudit(floor, project.buildingData, project.northAngleDeg) : null),
    [floor, project.buildingData, project.northAngleDeg]
  );

  const clientToSvgCoords = (clientX: number, clientY: number, svgEl: SVGSVGElement | null) => {
    if (!svgEl) return { x: 0, y: 0 };
    const ctm = svgEl.getScreenCTM();
    if (ctm) {
      const pt = svgEl.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
    const rect = svgEl.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * svgW,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * svgH,
    };
  };

  const clientToPlanFt = (clientX: number, clientY: number, svgEl: SVGSVGElement | null) => {
    if (!svgEl) return { x: bounds.centerX, y: bounds.centerY };
    const { x: sx, y: sy } = clientToSvgCoords(clientX, clientY, svgEl);
    const gx = (sx - pan.x) / zoom;
    const gy = (sy - pan.y) / zoom;
    const rawX = (gx - pad) / pxPerFt + bounds.minX;
    const rawY = (gy - pad) / pxPerFt + bounds.minY;
    const step = snapToGrid ? 1 : 0.5;
    return {
      x: Number((Math.round(rawX / step) * step).toFixed(1)),
      y: Number((Math.round(rawY / step) * step).toFixed(1)),
    };
  };

  const handleSplitRoom = async (room: RoomEntity, orientation: 'auto' | 'vertical' | 'horizontal' = 'auto') => {
    const splitVert = orientation === 'vertical' || (orientation === 'auto' && room.width >= room.height);
    if (splitVert && room.width < 8) {
      setUploadStatus({ loading: false, error: `${room.name} is too narrow (${room.width} ft) to split vertically.` });
      return;
    }
    if (!splitVert && room.height < 8) {
      setUploadStatus({ loading: false, error: `${room.name} is too shallow (${room.height} ft) to split horizontally.` });
      return;
    }

    const halfA: RoomEntity = splitVert
      ? { ...room, width: Number((room.width / 2).toFixed(1)) }
      : { ...room, height: Number((room.height / 2).toFixed(1)) };
    const halfB: RoomEntity = splitVert
      ? {
          ...room,
          id: `room_split_${Date.now()}`,
          name: `${room.name} Wing`,
          x: Number((room.x + room.width / 2).toFixed(1)),
          width: Number((room.width - room.width / 2).toFixed(1)),
          furniture: [],
        }
      : {
          ...room,
          id: `room_split_${Date.now()}`,
          name: `${room.name} Wing`,
          y: Number((room.y + room.height / 2).toFixed(1)),
          height: Number((room.height - room.height / 2).toFixed(1)),
          furniture: [],
        };

    // Preserve existing manual/detected furniture by assigning each block to whichever split half contains its center
    const existingBlocks = room.furniture || [];
    const halfABlocks: FurnitureBlock[] = [];
    const halfBBlocks: FurnitureBlock[] = [];
    for (const blk of existingBlocks) {
      const cx = blk.x + blk.width / 2;
      const cy = blk.y + blk.depth / 2;
      const belongsToB = splitVert ? cx >= halfA.width : cy >= halfA.height;
      if (belongsToB) {
        const localX = splitVert ? blk.x - halfA.width : blk.x;
        const localY = splitVert ? blk.y : blk.y - halfA.height;
        const clamped = clampBlockInsideRoom(halfB, localX, localY, blk.width, blk.depth);
        halfBBlocks.push({ ...blk, x: clamped.x, y: clamped.y, width: clamped.width, depth: clamped.depth });
      } else {
        const clamped = clampBlockInsideRoom(halfA, blk.x, blk.y, blk.width, blk.depth);
        halfABlocks.push({ ...blk, x: clamped.x, y: clamped.y, width: clamped.width, depth: clamped.depth });
      }
    }

    halfA.furniture =
      halfABlocks.length > 0
        ? halfABlocks
        : generateThreeFurnitureVariants(halfA, project.northAngleDeg).balanced;
    halfB.furniture =
      halfBBlocks.length > 0
        ? halfBBlocks
        : generateThreeFurnitureVariants(halfB, project.northAngleDeg).balanced;

    const nextRooms = floor.rooms.flatMap((r) => (r.id === room.id ? [halfA, halfB] : [r]));
    await updateCurrentFloorRooms(nextRooms);
    selectAndSyncRoom(halfB.id);
    setDraftTool('select');
    setUploadStatus({
      loading: false,
      message: `Split ${room.name} into ${halfA.width}×${halfA.height} ft and ${halfB.width}×${halfB.height} ft bays.`,
    });
  };

  const handleMergeRooms = async (primaryId: string, secondaryId: string) => {
    if (primaryId === secondaryId) return;
    const r1 = floor.rooms.find((r) => r.id === primaryId);
    const r2 = floor.rooms.find((r) => r.id === secondaryId);
    if (!r1 || !r2) return;
    const minX = Math.min(r1.x, r2.x);
    const minY = Math.min(r1.y, r2.y);
    const maxX = Math.max(r1.x + r1.width, r2.x + r2.width);
    const maxY = Math.max(r1.y + r1.height, r2.y + r2.height);
    const merged: RoomEntity = {
      ...r1,
      name: `${r1.name} Suite`.slice(0, 42),
      x: Number(minX.toFixed(1)),
      y: Number(minY.toFixed(1)),
      width: Number((maxX - minX).toFixed(1)),
      height: Number((maxY - minY).toFixed(1)),
      windowWalls: Array.from(new Set([...(r1.windowWalls || []), ...(r2.windowWalls || [])])),
    };
    // Preserve placed/existing furniture from both rooms in their true world positions within the merged bounds
    const combinedBlocks: FurnitureBlock[] = [
      ...(r1.furniture || []).map((b) => {
        const clamped = clampBlockInsideRoom(merged, b.x + (r1.x - minX), b.y + (r1.y - minY), b.width, b.depth);
        return { ...b, x: clamped.x, y: clamped.y, width: clamped.width, depth: clamped.depth };
      }),
      ...(r2.furniture || []).map((b) => {
        const clamped = clampBlockInsideRoom(merged, b.x + (r2.x - minX), b.y + (r2.y - minY), b.width, b.depth);
        return { ...b, x: clamped.x, y: clamped.y, width: clamped.width, depth: clamped.depth };
      }),
    ];
    merged.furniture =
      combinedBlocks.length > 0
        ? combinedBlocks
        : generateThreeFurnitureVariants(merged, project.northAngleDeg).balanced;
    const nextRooms = floor.rooms
      .filter((r) => r.id !== secondaryId)
      .map((r) => (r.id === primaryId ? merged : r));
    await updateCurrentFloorRooms(nextRooms);
    selectAndSyncRoom(merged.id);
    setDraftTool('select');
    setUploadStatus({
      loading: false,
      message: `Merged ${r1.name} and ${r2.name} into a ${merged.width}×${merged.height} ft unified zone.`,
    });
  };

  const handleWallOpeningClick = async (
    room: RoomEntity,
    ftX: number,
    ftY: number,
    mode: 'place_door' | 'place_window'
  ) => {
    const dists: { wall: 'N' | 'E' | 'S' | 'W'; d: number }[] = [
      { wall: 'N', d: Math.abs(ftY - room.y) },
      { wall: 'S', d: Math.abs(ftY - (room.y + room.height)) },
      { wall: 'W', d: Math.abs(ftX - room.x) },
      { wall: 'E', d: Math.abs(ftX - (room.x + room.width)) },
    ];
    dists.sort((a, b) => a.d - b.d);
    const nearest = dists[0].wall;
    const rawOffset =
      nearest === 'N' || nearest === 'S' ? ftX - room.x : ftY - room.y;
    const kind = mode === 'place_door' ? 'door' : 'window';
    const existingCount = floor.rooms.reduce(
      (acc, r) => acc + (r.openings || []).filter((o) => o.kind === kind).length,
      0
    );
    const autoCode = `${kind === 'door' ? 'D' : 'W'}${existingCount + 1}`;
    const { rooms: nextRooms, createdOpeningId } = addOpeningToRoomWithLink(
      floor.rooms,
      room.id,
      {
        kind,
        leafStyle: kind === 'door' ? 'single' : 'casement',
        wall: nearest,
        offsetFt: Number(rawOffset.toFixed(2)),
        widthFt: kind === 'door' ? 3.0 : 4.5,
        heightFt: kind === 'door' ? 7.0 : 4.0,
        sillHeightFt: kind === 'door' ? 0 : 3.0,
        code: autoCode,
        swingDir: kind === 'door' ? 'in' : 'none',
        hingeSide: kind === 'door' ? 'left' : undefined,
        source: 'manual',
      }
    );
    await updateCurrentFloorRooms(nextRooms);
    const createdRoom = nextRooms.find((r) => r.id === room.id);
    const createdOp = createdRoom?.openings?.find((o) => o.id === createdOpeningId);
    setSelectedOpening({ roomId: room.id, openingId: createdOpeningId });
    selectAndSyncRoom(room.id);
    setUploadStatus({
      loading: false,
      message: `Placed ${createdOp?.code || autoCode} (${createdOp?.widthFt || (kind === 'door' ? 3 : 4.5)}×${createdOp?.heightFt || (kind === 'door' ? 7 : 4)} ft) on ${nearest} wall of ${room.name}${createdOp?.pairedRoomId ? ' — linked across shared wall' : ''}.`,
    });
  };

  const handlePlaceMepAt = async (ftX: number, ftY: number) => {
    const meta: Record<MepElementKind, { label: string; w: number; d: number }> = {
      structural_column: { label: 'RCC Column', w: 1.5, d: 1.5 },
      overhead_beam: { label: 'Structural Beam', w: 10, d: 1.2 },
      plumbing_riser: { label: 'Plumbing Riser Shaft', w: 2, d: 2 },
      drainage_line: { label: 'Drainage Line', w: 8, d: 1 },
      electrical_panel: { label: 'Main DB Panel', w: 2, d: 1.4 },
      inverter_solar: { label: 'Solar / Inverter Unit', w: 2.5, d: 1.5 },
      water_sump: { label: 'Underground Sump', w: 4, d: 4 },
      overhead_tank: { label: 'Overhead Water Tank', w: 4.5, d: 4.5 },
      hvac_outdoor: { label: 'HVAC ODU Condenser', w: 3, d: 1.8 },
    };
    const cfg = meta[activeMepKind];
    const el: MepElement = {
      id: `mep_${Date.now()}_${Math.floor(Math.random() * 100)}`,
      kind: activeMepKind,
      label: cfg.label,
      x: Number((ftX - cfg.w / 2).toFixed(1)),
      y: Number((ftY - cfg.d / 2).toFixed(1)),
      width: cfg.w,
      height: cfg.d,
    };
    const nextMep = [...(floor.mepElements || []), el];
    await updateCurrentFloorRooms(floor.rooms, { mepElements: nextMep });
    setLayers((prev) => ({ ...prev, mepLayer: true }));
    setUploadStatus({
      loading: false,
      message: `Placed ${cfg.label} at (${ftX} ft, ${ftY} ft). MEP & Structural Vastu audit updated.`,
    });
  };

  const handleRemoveMep = async (mepId: string) => {
    const nextMep = (floor.mepElements || []).filter((m) => m.id !== mepId);
    await updateCurrentFloorRooms(floor.rooms, { mepElements: nextMep });
  };

  const handleAutoSeedMep = async () => {
    const starter = createDefaultMepStarterForFloor(floor);
    await updateCurrentFloorRooms(floor.rooms, { mepElements: starter });
    setLayers((prev) => ({ ...prev, mepLayer: true }));
    setAuditTab('mep');
    setUploadStatus({
      loading: false,
      message: `Generated ${starter.length} structural columns, beams, plumbing risers, and electrical DB nodes from room geometry.`,
    });
  };

  const handleApplyReplanVariant = async (variant: ReplanVariant) => {
    const updatedFloor = syncFurnitureCadLayer({
      ...floor,
      rooms: variant.rooms,
    });
    const nextFloors = project.floors.map((f, idx) => (idx === activeFloorIdx ? updatedFloor : f));
    await onUpdateProject({ floors: nextFloors });
    setReplanModalOpen(false);
    selectAndSyncRoom(variant.rooms[0]?.id ?? null);
    setUploadStatus({
      loading: false,
      message: `Applied "${variant.name}" blueprint (${variant.scoreDelta >= 0 ? `+${variant.scoreDelta}` : variant.scoreDelta} Vastu score delta, projected ${variant.estimatedScore}/100).`,
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    setUploadStatus({ loading: true, message: `Inspecting ${file.name}...` });

    try {
      if (ext === 'dwg') {
        // Route DWG files straight into the interactive DWG/SVG + North Marker Calibrator modal
        setUploadStatus({ loading: false });
        setCadModalOpen(true);
        return;
      }

      if (ext === 'svg') {
        const text = await file.text();
        const parsed = parseSvgFloorPlan(text, file.name);
        let previewUrl = parsed.svgPreviewDataUrl;
        if (previewUrl && previewUrl.length > 560_000) {
          try {
            previewUrl = (await rasterizeDataUrlToImage(previewUrl, 1300)).dataUrl;
          } catch {
            // keep SVG
          }
        }
        const svgDiagnostics: CadExtractionDiagnostics = {
          fileName: file.name,
          drawingFormat: 'svg',
          parsedAt: new Date().toISOString(),
          parserSource: 'svg_dom',
          rawEnvelope: {
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            aspectRatio: Number((parsed.widthFt / Math.max(1, parsed.heightFt)).toFixed(3)),
          },
          unitSystem: parsed.unitSystem,
          unitDetectionNote: parsed.unitDetectionNote,
          entityCount: parsed.entityCount,
          layerNames: parsed.layerNames,
          doorArcsDetected: parsed.doorArcsDetected,
          windowSegmentsDetected: parsed.windowSegmentsDetected,
          detectedFurnitureCount: parsed.detectedFurnitureCount,
          wallThicknessSummary: parsed.wallThicknessSummary,
          previewByteLength: previewUrl?.length || 0,
          northDetected: parsed.northDetected,
          detectedNorthAngleDeg: parsed.detectedNorthAngle,
          northDetectionDetail: parsed.northDetectionDetail,
          summary: parsed.summary,
          parserWarnings: parsed.needsAiTrace
            ? ['Open-line SVG detected without closed room rectangles; open CAD JSON Diagnostics or run AI Trace Rooms.']
            : undefined,
        };
        const nextNorth = parsed.northDetected ? parsed.detectedNorthAngle : project.northAngleDeg;
        await onUpdateProject({
          ...(project.status === 'finalized' ? { status: 'in_review' as const } : {}),
          northAngleDeg: nextNorth,
          northConfirmed: parsed.northDetected,
          floors: project.floors.map((f, idx) => {
            if (idx !== activeFloorIdx) return f;
            const updated: FloorPlan = {
              ...f,
              widthFt: parsed.widthFt,
              heightFt: parsed.heightFt,
              unitSystem: parsed.unitSystem,
              wallThicknessSummary: parsed.wallThicknessSummary,
              drawingFormat: 'svg',
              sourceFileName: file.name,
              rasterPreviewDataUrl: previewUrl,
              cadLayerSummary: parsed.layerNames,
              cadLayers: parsed.cadLayers.length > 0 ? parsed.cadLayers : undefined,
              cadVectorPrimitives: parsed.cadVectorPrimitives,
              cadDiagnostics: svgDiagnostics,
              northMarker: parsed.northMarkerPos
                ? { x: parsed.northMarkerPos.x, y: parsed.northMarkerPos.y, source: 'detected' }
                : f.northMarker,
              rooms: parsed.rooms.length > 0 ? parsed.rooms : f.rooms,
            };
            updated.cadLayers =
              updated.cadLayers && updated.cadLayers.length > 0
                ? updated.cadLayers
                : buildDefaultCadLayersForFloor(updated, nextNorth);
            return syncFurnitureCadLayer(updated);
          }),
        });
        setSelectedRoomId(parsed.rooms[0]?.id ?? null);
        if (parsed.cadLayers.length > 0) setRightPanelMode('layers');
        setUploadStatus({
          loading: false,
          message: `${parsed.summary} ${parsed.northDetectionDetail}`,
        });
        return;
      }

      if (ext === 'dxf' || ext === 'dwg') {
        let parsed;
        let parserSource: 'dxf_parser' | 'libredwg_wasm' = 'dxf_parser';
        if (ext === 'dxf') {
          const text = await file.text();
          parsed = parseDxfWithRecognition(text);
        } else {
          setUploadStatus({ loading: true, message: `Decoding binary AutoCAD DWG (${file.name}) via LibreDWG WASM...` });
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          }
          const resp = await fetch('/api/vastu/convert-dwg', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.name, fileBase64: btoa(bin) }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || 'Binary DWG decode failed.');
          if (data.decodedViaWasm && data.cadDoc) {
            parsed = parseDwgDocWithRecognition(data.cadDoc as CadRawDocument);
            parserSource = 'libredwg_wasm';
          } else if (data.convertedToDxf && data.dxfText) {
            parsed = parseDxfWithRecognition(String(data.dxfText));
            parserSource = 'libredwg_wasm';
          } else {
            throw new Error(
              data.message ||
                'Binary DWG had no readable vector entities. Open Upload Plan & North modal for AI Vision synthesis.'
            );
          }
        }
        let previewUrl = parsed.cadPreviewDataUrl;
        if (previewUrl && previewUrl.length > 320_000) {
          try {
            previewUrl = (await rasterizeDataUrlToImage(previewUrl, 1200)).dataUrl;
          } catch {
            // keep SVG
          }
        }
        const dxfDiagnostics: CadExtractionDiagnostics = {
          fileName: file.name,
          drawingFormat: ext === 'dwg' ? 'dwg' : 'dxf',
          parsedAt: new Date().toISOString(),
          parserSource,
          rawEnvelope: {
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            aspectRatio: Number((parsed.widthFt / Math.max(1, parsed.heightFt)).toFixed(3)),
          },
          unitSystem: parsed.unitSystem,
          unitDetectionNote: parsed.unitDetectionNote,
          entityCount: parsed.entityCount,
          layerNames: parsed.layerNames,
          blockNames: parsed.blockNames,
          doorArcsDetected: parsed.doorArcsDetected,
          windowSegmentsDetected: parsed.windowSegmentsDetected,
          detectedFurnitureCount: parsed.detectedFurnitureCount,
          detectedWallPairsCount: parsed.detectedWallPairsCount,
          sheetRegionsCount: parsed.sheetRegions.length,
          wallThicknessSummary: parsed.wallThicknessSummary,
          previewByteLength: previewUrl?.length || 0,
          northDetected: parsed.northDetected,
          detectedNorthAngleDeg: parsed.northAngleDeg,
          northDetectionDetail: parsed.northDetectionDetail,
          summary: parsed.summary,
          parserWarnings: parsed.needsAiTrace
            ? ['CAD sheet had sparse enclosed rooms; open Upload Plan & North to remap custom layers live.']
            : undefined,
        };
        const nextNorth = parsed.northDetected ? parsed.northAngleDeg : project.northAngleDeg;
        await onUpdateProject({
          ...(project.status === 'finalized' ? { status: 'in_review' as const } : {}),
          northAngleDeg: nextNorth,
          northConfirmed: parsed.northDetected,
          floors: project.floors.map((f, idx) => {
            if (idx !== activeFloorIdx) return f;
            const updated: FloorPlan = {
              ...f,
              widthFt: parsed.widthFt,
              heightFt: parsed.heightFt,
              unitSystem: parsed.unitSystem,
              wallThicknessSummary: parsed.wallThicknessSummary,
              drawingFormat: ext === 'dwg' ? 'dwg' : 'dxf',
              sourceFileName: file.name,
              rasterPreviewDataUrl: previewUrl,
              cadLayerSummary: parsed.layerNames,
              cadLayers: parsed.cadLayers,
              cadVectorPrimitives: parsed.cadVectorPrimitives,
              cadDiagnostics: dxfDiagnostics,
              northMarker: parsed.northMarkerPos
                ? { x: parsed.northMarkerPos.x, y: parsed.northMarkerPos.y, source: 'detected' }
                : f.northMarker,
              rooms: parsed.rooms.length > 0 ? parsed.rooms : f.rooms,
            };
            updated.cadLayers =
              updated.cadLayers && updated.cadLayers.length > 0
                ? updated.cadLayers
                : buildDefaultCadLayersForFloor(updated, nextNorth);
            return syncFurnitureCadLayer(updated);
          }),
        });
        setSelectedRoomId(parsed.rooms[0]?.id ?? null);
        setRightPanelMode('layers');
        setUploadStatus({
          loading: false,
          message: `${parsed.summary} ${parsed.northDetectionDetail}`,
        });
        return;
      }

      if (['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(ext)) {
        setUploadStatus({
          loading: true,
          message:
            ext === 'pdf'
              ? `Rendering PDF architectural sheet & running AI Vision on ${file.name}...`
              : `Running Gemini Drawing Recognition Agent on ${file.name}...`,
        });

        let base64Payload = '';
        let mimeType = file.type || 'image/png';
        let compactPreview: string | undefined;
        let pdfFallbackRooms: RoomEntity[] = [];
        let pdfTextHints: string[] = [];
        let estPdfW = 54;
        let estPdfH = 42;

        if (ext === 'pdf') {
          const buf = await file.arrayBuffer();
          const renderedPdf = await renderPdfFloorPlanPage(buf, 1, 1450);
          base64Payload = renderedPdf.base64;
          mimeType = renderedPdf.mimeType;
          compactPreview = renderedPdf.dataUrl;
          estPdfW = 56;
          estPdfH = Math.max(
            24,
            Math.round(estPdfW / Math.max(0.45, Math.min(2.4, renderedPdf.aspectRatio)))
          );
          pdfTextHints = renderedPdf.extractedTextLabels
            .map((l) => `${l.text} @(${Math.round(l.xNorm * 100)}%,${Math.round(l.yNorm * 100)}%)`)
            .slice(0, 60);

          const roomRegex =
            /(bed\s*room|bedroom|kitchen|living|drawing|hall|dining|pooja|bath|toilet|washroom|study|office|stair|balcony|deck|chowk|foyer|lobby|reception|cabin|store|utility|laundry|lounge|wardrobe|bar|powder|courtyard|terrace)/i;
          const rawLabels = renderedPdf.extractedTextLabels.filter(
            (l) =>
              roomRegex.test(l.text) &&
              !/section|window as per|thk\.|myvan|beam|slab|sunk/i.test(l.text)
          );
          const deduped: typeof rawLabels = [];
          for (const lbl of rawLabels) {
            if (!deduped.some((d) => Math.hypot(d.xNorm - lbl.xNorm, d.yNorm - lbl.yNorm) < 0.055)) {
              deduped.push(lbl);
            }
          }
          pdfFallbackRooms = deduped.slice(0, 18).map((l, idx) => {
            const bw = Number((estPdfW * 0.16).toFixed(1));
            const bh = Number((estPdfH * 0.14).toFixed(1));
            const entity: RoomEntity = {
              id: `pdf_txt_${Date.now()}_${idx}`,
              name: l.text.slice(0, 44),
              roomType: inferRoomTypeFromLabel(l.text),
              x: Number(Math.max(0, Math.min(estPdfW - bw, l.xNorm * estPdfW - bw / 2)).toFixed(1)),
              y: Number(Math.max(0, Math.min(estPdfH - bh, l.yNorm * estPdfH - bh / 2)).toFixed(1)),
              width: bw,
              height: bh,
              doorWall: 'N',
              windowWalls: ['E'],
              furniture: [],
            };
            entity.furniture = generateThreeFurnitureVariants(entity, project.northAngleDeg).balanced;
            entity.activeFurnitureVariant = 'balanced';
            return entity;
          });
        } else {
          const base64DataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const optimized = await rasterizeDataUrlToImage(base64DataUrl, 1450);
          base64Payload = optimized.base64;
          mimeType = optimized.mimeType;
          compactPreview = optimized.dataUrl;
        }

        const resp = await fetch('/api/vastu/interpret-drawing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64Payload,
            mimeType,
            fileName: file.name,
            propertyCategory: project.category,
            preferredProvider: getTaskProviderPreference('visionCad'),
            textHints: pdfTextHints.length > 0 ? pdfTextHints : undefined,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'AI drawing recognition failed.');
        }

        const wFt = Math.max(16, Math.min(240, Number(data.widthFt) || estPdfW));
        const hFt = Math.max(16, Math.min(240, Number(data.heightFt) || estPdfH));
        const detectedNorth = data.northDetected ? Number(data.northAngleDeg) || 0 : project.northAngleDeg;
        const detectedRooms: RoomEntity[] = (Array.isArray(data.rooms) ? data.rooms : []).map(
          (r: Record<string, unknown>, idx: number) => {
            const x = Number((((Number(r.xPct) || 0) / 100) * wFt).toFixed(1));
            const y = Number((((Number(r.yPct) || 0) / 100) * hFt).toFixed(1));
            const w = Math.max(4, Number((((Number(r.wPct) || 20) / 100) * wFt).toFixed(1)));
            const h = Math.max(4, Number((((Number(r.hPct) || 20) / 100) * hFt).toFixed(1)));
            const rawWinWalls = Array.isArray(r.windowWalls)
              ? (r.windowWalls as unknown[])
                  .map((wDir) => String(wDir).toUpperCase())
                  .filter((wDir): wDir is 'N' | 'E' | 'S' | 'W' => ['N', 'E', 'S', 'W'].includes(wDir))
              : [];
            const inferredWinWalls: ('N' | 'E' | 'S' | 'W')[] = [];
            if (rawWinWalls.length === 0) {
              if (y <= 1.5) inferredWinWalls.push('N');
              if (x + w >= wFt - 1.5) inferredWinWalls.push('E');
              if (y + h >= hFt - 1.5) inferredWinWalls.push('S');
              if (x <= 1.5) inferredWinWalls.push('W');
              if (inferredWinWalls.length === 0) inferredWinWalls.push('E');
            }
            const entity: RoomEntity = {
              id: `ai_room_${Date.now()}_${idx}`,
              name: String(r.name || `Space ${idx + 1}`).slice(0, 48),
              roomType: ROOM_RULES[String(r.roomType)] ? String(r.roomType) : 'living_room',
              x,
              y,
              width: w,
              height: h,
              doorWall: (['N', 'E', 'S', 'W'].includes(String(r.doorWall)) ? String(r.doorWall) : 'N') as 'N' | 'E' | 'S' | 'W',
              windowWalls: rawWinWalls.length > 0 ? rawWinWalls : inferredWinWalls,
              furniture: [],
            };

            const rawFurn = Array.isArray(r.existingFurniture)
              ? (r.existingFurniture as Record<string, unknown>[])
              : [];
            if (rawFurn.length > 0) {
              const parsedBlocks: FurnitureBlock[] = rawFurn.slice(0, 12).map((f, fIdx) => {
                const catId = String(f.catalogId || 'sofa_3seat');
                const libItem =
                  FURNITURE_LIBRARY.find((item) => item.id === catId) || FURNITURE_LIBRARY[0];
                const rawW = Number(f.wPct) > 0 ? (Number(f.wPct) / 100) * w : libItem.widthFt;
                const rawD = Number(f.hPct) > 0 ? (Number(f.hPct) / 100) * h : libItem.depthFt;
                const rawX = (Number(f.xPct) || 10) / 100 * w;
                const rawY = (Number(f.yPct) || 10) / 100 * h;
                const clamped = clampBlockInsideRoom(entity, rawX, rawY, rawW, rawD);
                const facingRaw = String(f.facingDirection || 'N').toUpperCase();
                const facingDir = (
                  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].includes(facingRaw) ? facingRaw : 'N'
                ) as Direction8;
                const cardinalForWall = (
                  facingDir.startsWith('N')
                    ? 'S'
                    : facingDir.startsWith('S')
                      ? 'N'
                      : facingDir.startsWith('E')
                        ? 'W'
                        : 'E'
                ) as 'N' | 'E' | 'S' | 'W';
                const rotationDeg = wallToFacingRotationDeg(
                  compassToRoomWall(cardinalForWall, detectedNorth)
                );
                if (libItem.id.includes('bed')) {
                  entity.bedHeadDirection = facingDir;
                }
                if (libItem.id === 'kitchen_hob' || libItem.id === 'comm_cookline') {
                  entity.cookingFacingDirection = facingDir;
                }
                return {
                  id: `det_${Date.now()}_${idx}_${fIdx}`,
                  catalogId: libItem.id,
                  name: String(f.name || libItem.name).slice(0, 40),
                  category: libItem.category,
                  x: clamped.x,
                  y: clamped.y,
                  width: clamped.width,
                  depth: clamped.depth,
                  rotationDeg,
                  facingDirection: facingDir,
                  clearanceOk: true,
                  vastuNote: `Detected from uploaded plan (${file.name}).`,
                  source: 'detected_existing',
                  isFixed: false,
                  originalSnapshot: {
                    x: clamped.x,
                    y: clamped.y,
                    width: clamped.width,
                    depth: clamped.depth,
                    rotationDeg,
                    facingDirection: facingDir,
                  },
                };
              });
              entity.furniture = parsedBlocks;
            } else {
              entity.furniture = generateThreeFurnitureVariants(entity, detectedNorth).balanced;
              entity.activeFurnitureVariant = 'balanced';
            }
            return entity;
          }
        );

        const resolvedRooms = detectedRooms.length > 0 ? detectedRooms : pdfFallbackRooms;
        const pdfImgDiagnostics: CadExtractionDiagnostics = {
          fileName: file.name,
          drawingFormat: ext === 'pdf' ? 'pdf' : 'image',
          parsedAt: new Date().toISOString(),
          parserSource: detectedRooms.length > 0 ? 'gemini_vision' : 'pdfjs_canvas',
          rawEnvelope: {
            widthFt: wFt,
            heightFt: hFt,
            aspectRatio: Number((wFt / Math.max(1, hFt)).toFixed(3)),
          },
          previewByteLength: compactPreview?.length || 0,
          northDetected: Boolean(data.northDetected),
          detectedNorthAngleDeg: data.northDetected ? Number(data.northAngleDeg) || 0 : project.northAngleDeg,
          northDetectionDetail: data.northDetected
            ? `Detected North arrow at ${data.northAngleDeg}°.`
            : 'North arrow not confirmed automatically; calibrate manually.',
          summary: String(data.summary || `Rendered ${file.name} and mapped ${resolvedRooms.length} rooms.`),
          rawTextAnnotations: pdfTextHints.slice(0, 45).map((h) => ({ text: h })),
          parserWarnings:
            resolvedRooms.length === 0
              ? ['0 room polygons auto-detected; inspect raw JSON diagnostics or add room zones over the rendered underlay.']
              : undefined,
        };

        const resolvedNorth = data.northDetected ? Number(data.northAngleDeg) || 0 : project.northAngleDeg;
        await onUpdateProject({
          ...(project.status === 'finalized' ? { status: 'in_review' as const } : {}),
          northAngleDeg: resolvedNorth,
          northConfirmed: Boolean(data.northDetected),
          floors: project.floors.map((f, idx) => {
            if (idx !== activeFloorIdx) return f;
            const updated: FloorPlan = {
              ...f,
              widthFt: wFt,
              heightFt: hFt,
              drawingFormat: ext === 'pdf' ? 'pdf' : 'image',
              sourceFileName: file.name,
              rasterPreviewDataUrl: compactPreview,
              cadDiagnostics: pdfImgDiagnostics,
              rooms: resolvedRooms.length > 0 ? resolvedRooms : f.rooms,
            };
            updated.cadLayers = buildDefaultCadLayersForFloor(updated, resolvedNorth);
            return syncFurnitureCadLayer(updated);
          }),
        });
        setSelectedRoomId(resolvedRooms[0]?.id ?? null);
        setUploadStatus({
          loading: false,
          message: `${data.summary || `Rendered full plan and mapped ${resolvedRooms.length} rooms.`} ${
            data.northDetected
              ? `North arrow detected at ${data.northAngleDeg}°.`
              : 'North arrow could not be reliably confirmed — please verify and lock North orientation.'
          }`,
        });
        return;
      }

      setUploadStatus({
        loading: false,
        error: `Unsupported extension .${ext}. Upload SVG, DXF, DWG, PDF, PNG, or JPG.`,
      });
    } catch (err) {
      setUploadStatus({
        loading: false,
        error: err instanceof Error ? err.message : 'Failed to parse architectural drawing.',
      });
    }
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyCadUpload = async (payload: CadUploadApplyPayload) => {
    const estArea = Math.max(400, Math.round(payload.widthFt * payload.heightFt));
    const nextFloors: FloorPlan[] =
      payload.additionalFloors && payload.additionalFloors.length >= 2
        ? payload.additionalFloors.map((fl, idx) => {
            const existing = project.floors[idx];
            const updatedFloor: FloorPlan = {
              id: existing?.id || `fl_import_${Date.now()}_${idx}`,
              floorIndex: idx,
              label: fl.label || (idx === 0 ? `Ground Floor · ${payload.fileName}` : `Floor ${idx}`),
              widthFt: fl.widthFt,
              heightFt: fl.heightFt,
              unitSystem: payload.unitSystem,
              wallThicknessSummary: idx === 0 ? payload.wallThicknessSummary : undefined,
              extractedClusterLabel: fl.label,
              drawingFormat: payload.drawingFormat,
              sourceFileName: payload.fileName,
              rasterPreviewDataUrl: idx === 0 ? payload.rasterPreviewDataUrl : undefined,
              cadLayerSummary: idx === 0 ? payload.cadLayerSummary : undefined,
              cadLayers: idx === 0 ? payload.cadLayers : undefined,
              cadVectorPrimitives: idx === 0 ? payload.cadVectorPrimitives : undefined,
              cadDiagnostics: idx === 0 ? payload.cadDiagnostics : undefined,
              skpMetadata: idx === 0 ? payload.skpMetadata : undefined,
              northMarker: idx === 0 ? payload.northMarker : undefined,
              walls: idx === 0 ? payload.walls : undefined,
              columns: idx === 0 ? payload.columns : undefined,
              shafts: idx === 0 ? payload.shafts : undefined,
              rooms: fl.rooms,
            };
            updatedFloor.cadLayers =
              updatedFloor.cadLayers && updatedFloor.cadLayers.length > 0
                ? updatedFloor.cadLayers
                : buildDefaultCadLayersForFloor(updatedFloor, payload.northAngleDeg);
            return syncFurnitureCadLayer(updatedFloor);
          })
        : project.floors.map((f, idx) => {
            if (idx !== activeFloorIdx) return f;
            const updatedFloor: FloorPlan = {
              ...f,
              label: `${f.label.split('·')[0].trim()} · ${payload.fileName}`,
              widthFt: payload.widthFt,
              heightFt: payload.heightFt,
              unitSystem: payload.unitSystem,
              wallThicknessSummary: payload.wallThicknessSummary,
              drawingFormat: payload.drawingFormat,
              sourceFileName: payload.fileName,
              rasterPreviewDataUrl: payload.rasterPreviewDataUrl,
              cadLayerSummary: payload.cadLayerSummary,
              cadLayers: payload.cadLayers,
              cadVectorPrimitives: payload.cadVectorPrimitives,
              cadDiagnostics: payload.cadDiagnostics,
              skpMetadata: payload.skpMetadata,
              northMarker: payload.northMarker,
              walls: payload.walls,
              columns: payload.columns,
              shafts: payload.shafts,
              rooms: payload.rooms,
            };
            updatedFloor.cadLayers =
              payload.cadLayers && payload.cadLayers.length > 0
                ? payload.cadLayers
                : buildDefaultCadLayersForFloor(updatedFloor, payload.northAngleDeg);
            return syncFurnitureCadLayer(updatedFloor);
          });

    const groundAfter = nextFloors.find((f) => f.floorIndex === 0) || nextFloors[0];
    const derivedEntrance = groundAfter
      ? deriveMainEntrancePadaFromFloor(groundAfter, payload.northAngleDeg)
      : null;
    const nextSiteData = derivedEntrance
      ? {
          ...project.siteData,
          mainGateDirection: derivedEntrance.mainGateDirection,
          mainGatePada: derivedEntrance.mainGatePada,
        }
      : project.siteData;

    const updatedProject: VastuProject = {
      ...project,
      builtUpAreaSqFt: estArea,
      plotAreaSqFt: Math.max(estArea, Math.round(estArea * 1.15)),
      northAngleDeg: payload.northAngleDeg,
      northConfirmed: payload.northConfirmed,
      siteData: nextSiteData,
      floors: nextFloors,
    };
    const freshReport = runCompleteVastuAnalysis(updatedProject);
    const optPatch = buildAutonomousOptimizationPatch(updatedProject, freshReport);

    await onUpdateProject({
      ...(project.status === 'finalized' ? { status: 'in_review' as const } : {}),
      builtUpAreaSqFt: estArea,
      plotAreaSqFt: Math.max(estArea, Math.round(estArea * 1.15)),
      northAngleDeg: payload.northAngleDeg,
      northConfirmed: payload.northConfirmed,
      siteData: nextSiteData,
      floors: optPatch.updates.floors || nextFloors,
      colourSelections: optPatch.updates.colourSelections,
      selectedRemedies: optPatch.updates.selectedRemedies,
    });
    setSelectedRoomId(payload.rooms[0]?.id ?? null);
    if (
      payload.drawingFormat === 'dxf' ||
      payload.drawingFormat === 'dwg' ||
      (payload.cadLayers && payload.cadLayers.length > 0)
    ) {
      setRightPanelMode('layers');
    }
    setUploadStatus({
      loading: false,
      message: `${payload.summary} Score ${freshReport.overallScore}/100 (→ ${optPatch.projectedScore} projected).`,
    });
    if (payload.navigateTo && payload.navigateTo !== 'drawing_studio') {
      onNavigate?.(payload.navigateTo);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const floorDiagnosticsSummary = useMemo(
    () =>
      floor
        ? computeFloorGeometryDiagnostics(floor, project.northAngleDeg, project.northConfirmed)
        : null,
    [floor, project.northAngleDeg, project.northConfirmed]
  );

  // Lightweight O(1) Live Drag-and-Score telemetry (60fps smooth; full 7-stage analysis commits on pointerup)
  const liveDragTelemetry = useMemo(() => {
    if (!draggingRoom || !floor) return null;
    const baseRoom = floor.rooms.find((r) => r.id === draggingRoom.roomId);
    if (!baseRoom) return null;
    const dx = draggingRoom.curX - baseRoom.x;
    const dy = draggingRoom.curY - baseRoom.y;
    const movedRoom: RoomEntity = {
      ...baseRoom,
      x: draggingRoom.curX,
      y: draggingRoom.curY,
      polygon: baseRoom.polygon
        ? baseRoom.polygon.map((pt) => ({
            x: Number((pt.x + dx).toFixed(2)),
            y: Number((pt.y + dy).toFixed(2)),
          }))
        : undefined,
    };
    const spatial = getRoomSpatialZone(movedRoom, bounds, project.northAngleDeg);
    const rule = ROOM_RULES[movedRoom.roomType] || ROOM_RULES.living_room;
    const prevRoomAnalysis = analysis.roomAnalyses.find((ra) => ra.roomId === movedRoom.id);
    const prevScore = prevRoomAnalysis?.score ?? 78;

    let estScore = 92;
    if (rule.avoidZones.includes(spatial.direction8)) {
      const heavyAvoid =
        (movedRoom.roomType === 'kitchen' && (spatial.direction8 === 'NE' || spatial.direction8 === 'SW')) ||
        (movedRoom.roomType === 'bathroom' && (spatial.direction8 === 'NE' || spatial.direction8 === 'CENTER')) ||
        (movedRoom.roomType === 'pooja_room' && (spatial.direction8 === 'SW' || spatial.direction8 === 'SE'));
      estScore -= heavyAvoid ? 38 : 28;
    } else if (!rule.idealZones.includes(spatial.direction8) && rule.acceptableZones.includes(spatial.direction8)) {
      estScore -= 10;
    } else if (!rule.idealZones.includes(spatial.direction8)) {
      estScore -= 18;
    }
    if (
      spatial.brahmasthanOverlapPct >= 22 &&
      ['bathroom', 'kitchen', 'staircase', 'store_utility', 'server_electrical'].includes(movedRoom.roomType)
    ) {
      estScore -= 18;
    }
    const clampedEst = Math.max(15, Math.min(98, Math.round(estScore)));
    const roomDelta = clampedEst - prevScore;
    const roomCount = Math.max(1, analysis.roomAnalyses.length);
    const overallDelta = Math.round((roomDelta / roomCount) * 0.65);

    return {
      roomName: movedRoom.name,
      direction16: spatial.direction16,
      roomScore: clampedEst,
      roomDelta,
      overallScore: Math.max(10, Math.min(100, analysis.overallScore + overallDelta)),
      overallDelta,
      x: draggingRoom.curX,
      y: draggingRoom.curY,
    };
  }, [draggingRoom, floor, project.northAngleDeg, analysis, bounds]);

  const commitRoomDrag = () => {
    if (!draggingRoom || !floor) return;
    const finalDrag = draggingRoom;
    setDraggingRoom(null);
    if (!finalDrag.moved) return;
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx
        ? syncFurnitureCadLayer({
            ...fl,
            rooms: fl.rooms.map((r) => {
              if (r.id !== finalDrag.roomId) return r;
              const dx = finalDrag.curX - r.x;
              const dy = finalDrag.curY - r.y;
              return {
                ...r,
                x: finalDrag.curX,
                y: finalDrag.curY,
                polygon: r.polygon
                  ? r.polygon.map((pt) => ({
                      x: Number((pt.x + dx).toFixed(2)),
                      y: Number((pt.y + dy).toFixed(2)),
                    }))
                  : undefined,
              };
            }),
          })
        : fl
    );
    void onUpdateProject({ floors: nextFloors });
  };

  const commitDrawDraft = () => {
    if (!drawDraft || !floor) return;
    const d = drawDraft;
    setDrawDraft(null);
    const rx = Math.min(d.startX, d.curX);
    const ry = Math.min(d.startY, d.curY);
    const rw = Math.abs(d.curX - d.startX);
    const rh = Math.abs(d.curY - d.startY);
    if (rw >= 4 && rh >= 4) {
      const created: RoomEntity = {
        id: `room_draw_${Date.now()}`,
        name: `Draft Space ${floor.rooms.length + 1}`,
        roomType: 'study_office',
        x: Number(rx.toFixed(1)),
        y: Number(ry.toFixed(1)),
        width: Number(rw.toFixed(1)),
        height: Number(rh.toFixed(1)),
        doorWall: 'N',
        windowWalls: ['E'],
        furniture: [],
      };
      created.furniture = generateThreeFurnitureVariants(created, project.northAngleDeg).balanced;
      void updateCurrentFloorRooms([...floor.rooms, created]);
      selectAndSyncRoom(created.id);
      setDraftTool('select');
      setUploadStatus({
        loading: false,
        message: `Drafted ${created.name} (${created.width}×${created.height} ft) with auto-generated Vastu furniture.`,
      });
    }
  };

  const defaultBlueprintConfig = (): BlueprintUnderlayConfig => ({
    opacity: floor?.blueprintConfig?.opacity ?? 0.72,
    offsetXFt: floor?.blueprintConfig?.offsetXFt ?? 0,
    offsetYFt: floor?.blueprintConfig?.offsetYFt ?? 0,
    scaleMultiplier: floor?.blueprintConfig?.scaleMultiplier ?? 1,
    rotationDeg: floor?.blueprintConfig?.rotationDeg ?? 0,
    locked: floor?.blueprintConfig?.locked ?? false,
    calibratedRealDistFt: floor?.blueprintConfig?.calibratedRealDistFt,
    calibrationSummary: floor?.blueprintConfig?.calibrationSummary,
  });

  const handleUpdateBlueprintConfig = async (patch: Partial<BlueprintUnderlayConfig>) => {
    if (!floor) return;
    const nextCfg: BlueprintUnderlayConfig = { ...defaultBlueprintConfig(), ...patch };
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx ? { ...fl, blueprintConfig: nextCfg } : fl
    );
    await onUpdateProject({ floors: nextFloors });
  };

  const handleBlueprintUnderlayUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !floor) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    setUploadStatus({ loading: true, message: `Loading blueprint underlay "${file.name}"...` });
    try {
      let dataUrl = '';
      let aspect = floor.widthFt / Math.max(1, floor.heightFt);
      if (ext === 'pdf') {
        const buf = await file.arrayBuffer();
        const rendered = await renderPdfFloorPlanPage(buf, 1, 1600);
        dataUrl = rendered.dataUrl;
        aspect = rendered.aspectRatio || aspect;
      } else {
        const rawUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const opt = await rasterizeDataUrlToImage(rawUrl, 1600);
        dataUrl = opt.dataUrl;
        aspect = opt.width > 0 && opt.height > 0 ? opt.width / opt.height : aspect;
      }
      const nextWidth = floor.widthFt;
      const nextHeight = Number(Math.max(16, Math.min(240, nextWidth / Math.max(0.4, Math.min(2.6, aspect)))).toFixed(1));
      const nextCfg: BlueprintUnderlayConfig = {
        opacity: 0.72,
        offsetXFt: 0,
        offsetYFt: 0,
        scaleMultiplier: 1,
        rotationDeg: 0,
        locked: false,
        calibrationSummary: `Imported underlay (${file.name}) — click Calibrate Scale (2-Pt) to lock true feet`,
      };
      const nextFloors = project.floors.map((fl, idx) =>
        idx === activeFloorIdx
          ? {
              ...fl,
              rasterPreviewDataUrl: dataUrl,
              heightFt: fl.rooms.length <= 2 ? nextHeight : fl.heightFt,
              blueprintConfig: nextCfg,
            }
          : fl
      );
      await onUpdateProject({ floors: nextFloors });
      setLayers((prev) => ({ ...prev, rasterUnderlay: true }));
      setBlueprintBarOpen(true);
      setUploadStatus({
        loading: false,
        message: `Blueprint "${file.name}" loaded under canvas. Use Calibrate Scale (2-Pt) over any known wall dimension.`,
      });
    } catch (err) {
      setUploadStatus({
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to load blueprint underlay.',
      });
    }
  };

  const applyScaleCalibration = async () => {
    if (!floor || calibratePts.length < 2) return;
    const [p1, p2] = calibratePts;
    const measuredFt = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (measuredFt < 0.25) return;
    const rawNum = parseFloat(calibrateInputVal);
    if (!Number.isFinite(rawNum) || rawNum <= 0.5) return;
    const realFt = calibrateInputUnit === 'm' ? rawNum * 3.28084 : rawNum;
    const ratio = Math.max(0.15, Math.min(8, realFt / measuredFt));
    const bp = defaultBlueprintConfig();

    const originX = bounds.minX;
    const originY = bounds.minY;

    let nextFloor: FloorPlan;
    if (calibrateRescaleRooms) {
      const scaledRooms: RoomEntity[] = floor.rooms.map((rm) => ({
        ...rm,
        x: Number((originX + (rm.x - originX) * ratio).toFixed(2)),
        y: Number((originY + (rm.y - originY) * ratio).toFixed(2)),
        width: Number(Math.max(3, rm.width * ratio).toFixed(2)),
        height: Number(Math.max(3, rm.height * ratio).toFixed(2)),
        polygon: rm.polygon
          ? rm.polygon.map((pt) => ({
              x: Number((originX + (pt.x - originX) * ratio).toFixed(2)),
              y: Number((originY + (pt.y - originY) * ratio).toFixed(2)),
            }))
          : undefined,
        openings: (rm.openings || []).map((op) => ({
          ...op,
          offsetFt: Number((op.offsetFt * ratio).toFixed(2)),
          widthFt: Number(Math.max(1.5, Math.min(18, op.widthFt * (0.5 + ratio * 0.5))).toFixed(2)),
        })),
      }));
      const scaledWalls = (floor.walls || []).map((w) => ({
        ...w,
        x1: Number((originX + (w.x1 - originX) * ratio).toFixed(2)),
        y1: Number((originY + (w.y1 - originY) * ratio).toFixed(2)),
        x2: Number((originX + (w.x2 - originX) * ratio).toFixed(2)),
        y2: Number((originY + (w.y2 - originY) * ratio).toFixed(2)),
      }));
      const scaledMep = (floor.mepElements || []).map((m) => ({
        ...m,
        x: Number((originX + (m.x - originX) * ratio).toFixed(2)),
        y: Number((originY + (m.y - originY) * ratio).toFixed(2)),
      }));
      nextFloor = syncFurnitureCadLayer({
        ...floor,
        widthFt: Number((floor.widthFt * ratio).toFixed(2)),
        heightFt: Number((floor.heightFt * ratio).toFixed(2)),
        rooms: scaledRooms,
        walls: scaledWalls.length > 0 ? scaledWalls : floor.walls,
        mepElements: scaledMep.length > 0 ? scaledMep : floor.mepElements,
        blueprintConfig: {
          ...bp,
          offsetXFt: Number((bp.offsetXFt * ratio).toFixed(2)),
          offsetYFt: Number((bp.offsetYFt * ratio).toFixed(2)),
          calibratedRealDistFt: Number(realFt.toFixed(2)),
          calibrationSummary: `Calibrated ${measuredFt.toFixed(1)} ft → ${realFt.toFixed(1)} ft (${ratio.toFixed(3)}×)`,
        },
      });
    } else {
      const nextScale = Number(Math.max(0.2, Math.min(6, bp.scaleMultiplier * ratio)).toFixed(4));
      nextFloor = {
        ...floor,
        blueprintConfig: {
          ...bp,
          scaleMultiplier: nextScale,
          calibratedRealDistFt: Number(realFt.toFixed(2)),
          calibrationSummary: `Underlay scaled ${ratio.toFixed(3)}× (${realFt.toFixed(1)} ft reference)`,
        },
      };
    }

    const nextFloors = project.floors.map((fl, idx) => (idx === activeFloorIdx ? nextFloor : fl));
    await onUpdateProject({ floors: nextFloors });
    setCalibratePts([]);
    setCalibrateScaleMode(false);
    setUploadStatus({
      loading: false,
      message: `2-Point Scale Calibration applied: span locked to ${realFt.toFixed(1)} ft (${ratio.toFixed(3)}×).`,
    });
  };

  const commitPolyRoom = async (pts: Point2D[]) => {
    if (!floor || pts.length < 3) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const rw = Math.max(4, Number((maxX - minX).toFixed(2)));
    const rh = Math.max(4, Number((maxY - minY).toFixed(2)));
    const created: RoomEntity = {
      id: `room_poly_${Date.now()}`,
      name: `Traced Space ${floor.rooms.length + 1}`,
      roomType: 'living_room',
      x: Number(minX.toFixed(2)),
      y: Number(minY.toFixed(2)),
      width: rw,
      height: rh,
      polygon: pts.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
      doorWall: 'N',
      windowWalls: ['E'],
      furniture: [],
    };
    created.furniture = generateThreeFurnitureVariants(created, project.northAngleDeg).balanced;
    setPolyDraftPts([]);
    setDraftTool('select');
    await updateCurrentFloorRooms([...floor.rooms, created]);
    selectAndSyncRoom(created.id);
    setUploadStatus({
      loading: false,
      message: `Traced polygonal room "${created.name}" (${pts.length} corners · bounding ${rw.toFixed(1)}×${rh.toFixed(1)} ft).`,
    });
  };

  const commitWallDraft = () => {
    if (!wallDraft || !floor) return;
    const w = wallDraft;
    setWallDraft(null);
    const len = Math.hypot(w.curX - w.startX, w.curY - w.startY);
    if (len < 1.0) return;

    const presetMap: Record<
      'exterior_9' | 'interior_6' | 'partition_45' | 'gypsum_4',
      { thicknessIn: number; wallKind: StructuralWallEntity['wallKind']; isLocked: boolean; label: string }
    > = {
      exterior_9: { thicknessIn: 9, wallKind: 'exterior_load_bearing', isLocked: true, label: '9" Exterior Wall' },
      interior_6: { thicknessIn: 6, wallKind: 'interior_partition', isLocked: false, label: '6" Inner Wall' },
      partition_45: { thicknessIn: 4.5, wallKind: 'interior_partition', isLocked: false, label: '4.5" Partition Wall' },
      gypsum_4: { thicknessIn: 4, wallKind: 'lightweight_gypsum', isLocked: false, label: '4" Gypsum Partition' },
    };
    const cfg = presetMap[activeWallPreset];
    const baseWalls = floor.walls && floor.walls.length > 0 ? floor.walls : resolvedArch.walls;
    const createdWall: StructuralWallEntity = {
      id: `wall_draft_${Date.now()}`,
      x1: Number(w.startX.toFixed(2)),
      y1: Number(w.startY.toFixed(2)),
      x2: Number(w.curX.toFixed(2)),
      y2: Number(w.curY.toFixed(2)),
      thicknessIn: cfg.thicknessIn,
      wallKind: cfg.wallKind,
      isLocked: cfg.isLocked,
      layer: 'A-WALL',
      note: `Drafted ${cfg.label}`,
    };
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx ? { ...fl, walls: [...baseWalls, createdWall] } : fl
    );
    void onUpdateProject({ floors: nextFloors });
    setSelectedWallId(createdWall.id);
    setUploadStatus({
      loading: false,
      message: `Drafted ${cfg.label} (${len.toFixed(1)} ft) — reflected in 2D, 3D, Furniture & Remedy views.`,
    });
  };

  const handleUpdateWallSpec = (
    wallId: string,
    preset: 'exterior_9' | 'interior_6' | 'partition_45' | 'gypsum_4'
  ) => {
    if (!floor) return;
    const baseWalls = floor.walls && floor.walls.length > 0 ? floor.walls : resolvedArch.walls;
    const specMap = {
      exterior_9: { thicknessIn: 9, wallKind: 'exterior_load_bearing' as const, isLocked: true },
      interior_6: { thicknessIn: 6, wallKind: 'interior_partition' as const, isLocked: false },
      partition_45: { thicknessIn: 4.5, wallKind: 'interior_partition' as const, isLocked: false },
      gypsum_4: { thicknessIn: 4, wallKind: 'lightweight_gypsum' as const, isLocked: false },
    };
    const nextWalls = baseWalls.map((w) => (w.id === wallId ? { ...w, ...specMap[preset] } : w));
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx ? { ...fl, walls: nextWalls } : fl
    );
    void onUpdateProject({ floors: nextFloors });
  };

  const handleDeleteWall = (wallId: string) => {
    if (!floor) return;
    const baseWalls = floor.walls && floor.walls.length > 0 ? floor.walls : resolvedArch.walls;
    const nextWalls = baseWalls.filter((w) => w.id !== wallId);
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx ? { ...fl, walls: nextWalls } : fl
    );
    setSelectedWallId(null);
    void onUpdateProject({ floors: nextFloors });
  };

  const handleDuplicateSelectedRoom = () => {
    if (!floor || !selectedRoomId) return;
    const src = floor.rooms.find((r) => r.id === selectedRoomId);
    if (!src) return;
    const stamp = Date.now();
    const offset = 2;
    const clone: RoomEntity = {
      ...src,
      id: `room_dup_${stamp}`,
      name: `${src.name} Copy`,
      x: Number((src.x + offset).toFixed(1)),
      y: Number((src.y + offset).toFixed(1)),
      polygon: src.polygon
        ? src.polygon.map((pt) => ({
            x: Number((pt.x + offset).toFixed(2)),
            y: Number((pt.y + offset).toFixed(2)),
          }))
        : undefined,
      openings: (src.openings || []).map((o, idx) => ({
        ...o,
        id: `op_dup_${stamp}_${idx}`,
        pairedRoomId: undefined,
        pairedOpeningId: undefined,
      })),
      furniture: (src.furniture || []).map((fb, idx) => ({
        ...fb,
        id: `fb_dup_${stamp}_${idx}`,
      })),
    };
    void updateCurrentFloorRooms([...floor.rooms, clone]);
    selectAndSyncRoom(clone.id);
    setUploadStatus({
      loading: false,
      message: `Duplicated "${src.name}" (+2ft offset). Drag to position on the plan.`,
    });
  };

  const handleSnapRoomFlush = () => {
    if (!floor || !selectedRoomId || project.status === 'finalized') return;
    const src = floor.rooms.find((r) => r.id === selectedRoomId);
    if (!src) return;
    const maxPull = 4.0;
    let bestX = src.x;
    let bestY = src.y;
    let minDx = maxPull;
    let minDy = maxPull;

    const refXs: number[] = [bounds.minX, bounds.maxX];
    const refYs: number[] = [bounds.minY, bounds.maxY];
    for (const other of floor.rooms) {
      if (other.id === src.id) continue;
      refXs.push(other.x, other.x + other.width);
      refYs.push(other.y, other.y + other.height);
    }
    for (const rx of refXs) {
      const dL = Math.abs(src.x - rx);
      if (dL > 0.02 && dL < minDx) { minDx = dL; bestX = rx; }
      const dR = Math.abs(src.x + src.width - rx);
      if (dR > 0.02 && dR < minDx) { minDx = dR; bestX = rx - src.width; }
    }
    for (const ry of refYs) {
      const dT = Math.abs(src.y - ry);
      if (dT > 0.02 && dT < minDy) { minDy = dT; bestY = ry; }
      const dB = Math.abs(src.y + src.height - ry);
      if (dB > 0.02 && dB < minDy) { minDy = dB; bestY = ry - src.height; }
    }
    const dx = Number((bestX - src.x).toFixed(2));
    const dy = Number((bestY - src.y).toFixed(2));
    if (Math.abs(dx) < 0.02 && Math.abs(dy) < 0.02) {
      setUploadStatus({ loading: false, message: `"${src.name}" is already flush with adjacent boundaries.` });
      return;
    }
    const updatedRooms = floor.rooms.map((rm) =>
      rm.id !== src.id
        ? rm
        : {
            ...rm,
            x: Number(bestX.toFixed(2)),
            y: Number(bestY.toFixed(2)),
            polygon: rm.polygon
              ? rm.polygon.map((p) => ({ x: Number((p.x + dx).toFixed(2)), y: Number((p.y + dy).toFixed(2)) }))
              : undefined,
          }
    );
    void updateCurrentFloorRooms(updatedRooms);
    setUploadStatus({
      loading: false,
      message: `Snapped "${src.name}" flush (${dx >= 0 ? `+${dx}` : dx}ft X, ${dy >= 0 ? `+${dy}` : dy}ft Y).`,
    });
  };

  const handleMirrorFloor = (axis: 'H' | 'V') => {
    if (!floor || project.status === 'finalized') return;
    const flipWall = (w: 'N' | 'E' | 'S' | 'W'): 'N' | 'E' | 'S' | 'W' => {
      if (axis === 'H') return w === 'E' ? 'W' : w === 'W' ? 'E' : w;
      return w === 'N' ? 'S' : w === 'S' ? 'N' : w;
    };
    const minX = bounds.minX;
    const maxX = bounds.maxX;
    const minY = bounds.minY;
    const maxY = bounds.maxY;

    const mirroredRooms = floor.rooms.map((rm) => {
      const nextX = axis === 'H' ? Number((minX + maxX - (rm.x + rm.width)).toFixed(2)) : rm.x;
      const nextY = axis === 'V' ? Number((minY + maxY - (rm.y + rm.height)).toFixed(2)) : rm.y;
      const nextPoly = rm.polygon
        ? rm.polygon.map((p) => ({
            x: axis === 'H' ? Number((minX + maxX - p.x).toFixed(2)) : p.x,
            y: axis === 'V' ? Number((minY + maxY - p.y).toFixed(2)) : p.y,
          }))
        : undefined;
      const nextOpenings = (rm.openings || []).map((op) => {
        const nextWall = flipWall(op.wall);
        const wallLen = nextWall === 'N' || nextWall === 'S' ? rm.width : rm.height;
        const flipOffset =
          (axis === 'H' && (op.wall === 'N' || op.wall === 'S')) ||
          (axis === 'V' && (op.wall === 'E' || op.wall === 'W'));
        return {
          ...op,
          wall: nextWall,
          offsetFt: flipOffset ? Number(Math.max(0.5, wallLen - op.offsetFt).toFixed(2)) : op.offsetFt,
          hingeSide: op.hingeSide === 'left' ? ('right' as const) : op.hingeSide === 'right' ? ('left' as const) : op.hingeSide,
        };
      });
      const nextFurn = (rm.furniture || []).map((fb) => ({
        ...fb,
        x: axis === 'H' ? Number(Math.max(0, rm.width - (fb.x + fb.width)).toFixed(2)) : fb.x,
        y: axis === 'V' ? Number(Math.max(0, rm.height - (fb.y + fb.depth)).toFixed(2)) : fb.y,
      }));
      return {
        ...rm,
        x: nextX,
        y: nextY,
        polygon: nextPoly,
        doorWall: rm.doorWall ? flipWall(rm.doorWall) : undefined,
        windowWalls: (rm.windowWalls || []).map(flipWall),
        openings: nextOpenings,
        furniture: nextFurn,
      };
    });

    const mirroredWalls = (floor.walls || []).map((w) => ({
      ...w,
      x1: axis === 'H' ? Number((minX + maxX - w.x1).toFixed(2)) : w.x1,
      x2: axis === 'H' ? Number((minX + maxX - w.x2).toFixed(2)) : w.x2,
      y1: axis === 'V' ? Number((minY + maxY - w.y1).toFixed(2)) : w.y1,
      y2: axis === 'V' ? Number((minY + maxY - w.y2).toFixed(2)) : w.y2,
    }));

    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx
        ? syncFurnitureCadLayer({ ...fl, rooms: mirroredRooms, walls: mirroredWalls })
        : fl
    );
    void onUpdateProject({ floors: nextFloors });
    setUploadStatus({
      loading: false,
      message: `Mirrored ${floor.label} ${axis === 'H' ? 'horizontally (East ↔ West)' : 'vertically (North ↔ South)'} — Vastu zones updated live.`,
    });
  };

  const handleResolveOverlaps = () => {
    if (!floor || project.status === 'finalized') return;
    const rooms = floor.rooms.map((r) => ({ ...r }));
    let fixes = 0;
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < rooms.length; i++) {
        for (let j = i + 1; j < rooms.length; j++) {
          const a = rooms[i];
          const b = rooms[j];
          const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          if (ox > 0.35 && oy > 0.35) {
            const mover = b.isLockedByUser && !a.isLockedByUser ? a : b;
            const anchor = mover === a ? b : a;
            if (ox <= oy) {
              const dir = mover.x + mover.width / 2 >= anchor.x + anchor.width / 2 ? 1 : -1;
              mover.x = Number((mover.x + dir * ox).toFixed(2));
            } else {
              const dir = mover.y + mover.height / 2 >= anchor.y + anchor.height / 2 ? 1 : -1;
              mover.y = Number((mover.y + dir * oy).toFixed(2));
            }
            mover.polygon = undefined;
            fixes++;
          }
        }
      }
    }
    if (fixes === 0) {
      setUploadStatus({ loading: false, message: 'No overlapping rooms detected on this floor.' });
      return;
    }
    void updateCurrentFloorRooms(rooms);
    setUploadStatus({
      loading: false,
      message: `Auto-resolved ${fixes} room overlap${fixes > 1 ? 's' : ''} cleanly while keeping locked rooms anchored.`,
    });
  };

  const commitRoomResize = () => {
    if (!resizingRoom || !floor) return;
    const r = resizingRoom;
    setResizingRoom(null);
    setSnapGuides(null);
    if (!r.moved) return;
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx
        ? syncFurnitureCadLayer({
            ...fl,
            rooms: fl.rooms.map((rm) => {
              if (rm.id !== r.roomId) return rm;
              const resized: RoomEntity = {
                ...rm,
                x: r.curX,
                y: r.curY,
                width: r.curW,
                height: r.curH,
                polygon: undefined,
              };
              return {
                ...resized,
                furniture: reconcileFurnitureAfterRoomEdit(rm, resized, project.northAngleDeg),
              };
            }),
          })
        : fl
    );
    void onUpdateProject({ floors: nextFloors });
  };

  const commitVertexDrag = () => {
    if (!draggingVertex || !floor) return;
    const dv = draggingVertex;
    setDraggingVertex(null);
    setSnapGuides(null);
    if (!dv.moved) return;
    const nextFloors = project.floors.map((fl, idx) =>
      idx === activeFloorIdx
        ? syncFurnitureCadLayer({
            ...fl,
            rooms: fl.rooms.map((rm) => {
              if (rm.id !== dv.roomId || !rm.polygon) return rm;
              const nextPoly = rm.polygon.map((pt, i) =>
                i === dv.vertexIdx ? { x: dv.curX, y: dv.curY } : pt
              );
              const xs = nextPoly.map((p) => p.x);
              const ys = nextPoly.map((p) => p.y);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const minY = Math.min(...ys);
              const maxY = Math.max(...ys);
              return {
                ...rm,
                x: Number(minX.toFixed(2)),
                y: Number(minY.toFixed(2)),
                width: Number(Math.max(4, maxX - minX).toFixed(2)),
                height: Number(Math.max(4, maxY - minY).toFixed(2)),
                polygon: nextPoly,
              };
            }),
          })
        : fl
    );
    void onUpdateProject({ floors: nextFloors });
  };

  const computeMagneticSnap = (
    targetRoomId: string,
    candX: number,
    candY: number,
    candW: number,
    candH: number
  ): { x: number; y: number; guideX?: number; guideY?: number } => {
    if (!floor || !snapToGrid) return { x: candX, y: candY };
    const thresh = 0.65;
    let bestX = candX;
    let bestY = candY;
    let guideX: number | undefined;
    let guideY: number | undefined;
    let minDx = thresh;
    let minDy = thresh;

    const otherXs: number[] = [bounds.minX, bounds.maxX];
    const otherYs: number[] = [bounds.minY, bounds.maxY];
    for (const r of floor.rooms) {
      if (r.id === targetRoomId) continue;
      otherXs.push(r.x, r.x + r.width);
      otherYs.push(r.y, r.y + r.height);
    }

    for (const ox of otherXs) {
      const dLeft = Math.abs(candX - ox);
      if (dLeft < minDx) {
        minDx = dLeft;
        bestX = ox;
        guideX = ox;
      }
      const dRight = Math.abs(candX + candW - ox);
      if (dRight < minDx) {
        minDx = dRight;
        bestX = ox - candW;
        guideX = ox;
      }
    }
    for (const oy of otherYs) {
      const dTop = Math.abs(candY - oy);
      if (dTop < minDy) {
        minDy = dTop;
        bestY = oy;
        guideY = oy;
      }
      const dBottom = Math.abs(candY + candH - oy);
      if (dBottom < minDy) {
        minDy = dBottom;
        bestY = oy - candH;
        guideY = oy;
      }
    }
    return {
      x: Number(bestX.toFixed(1)),
      y: Number(bestY.toFixed(1)),
      guideX,
      guideY,
    };
  };

  const canvasPointerHandlersRef = useRef<{
    onMove: (e: MouseEvent) => void;
    onUp: () => void;
  }>({ onMove: () => {}, onUp: () => {} });

  canvasPointerHandlersRef.current = {
    onMove: (e: MouseEvent) => {
      const svgEl = primarySvgRef.current;
      if (draggingOpening) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        const rm = floor?.rooms.find((r) => r.id === draggingOpening.roomId);
        if (!rm) return;
        const isHoriz = draggingOpening.wall === 'N' || draggingOpening.wall === 'S';
        const wallLen = isHoriz ? rm.width : rm.height;
        const delta = isHoriz
          ? pt.x - draggingOpening.startFtX
          : pt.y - draggingOpening.startFtY;
        const step = snapToGrid ? 0.25 : 0.1;

        if (draggingOpening.mode === 'move') {
          const halfW = draggingOpening.origWidth / 2;
          const clamped = Math.max(
            halfW + 0.25,
            Math.min(wallLen - halfW - 0.25, draggingOpening.origOffset + delta)
          );
          const snapped = Number((Math.round(clamped / step) * step).toFixed(2));
          setDraggingOpening((prev) =>
            prev ? { ...prev, curOffset: snapped, moved: Math.abs(delta) > 0.12 || prev.moved } : null
          );
        } else {
          const sign = draggingOpening.mode === 'resize_end' ? 1 : -1;
          const nextW = Math.max(
            1.5,
            Math.min(wallLen - 0.5, draggingOpening.origWidth + delta * sign)
          );
          const snappedW = Number((Math.round(nextW / step) * step).toFixed(2));
          const widthDelta = snappedW - draggingOpening.origWidth;
          const nextOff = Math.max(
            snappedW / 2 + 0.25,
            Math.min(wallLen - snappedW / 2 - 0.25, draggingOpening.origOffset + (widthDelta / 2) * sign)
          );
          setDraggingOpening((prev) =>
            prev
              ? {
                  ...prev,
                  curWidth: snappedW,
                  curOffset: Number(nextOff.toFixed(2)),
                  moved: Math.abs(delta) > 0.12 || prev.moved,
                }
              : null
          );
        }
        return;
      }
      if (wallDraft) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        let cxFt = pt.x;
        let cyFt = pt.y;
        const dx = cxFt - wallDraft.startX;
        const dy = cyFt - wallDraft.startY;
        // Ortho snap when Shift held or within 6 degrees of horizontal/vertical axis
        const angle = Math.abs(Math.atan2(dy, dx) * (180 / Math.PI));
        if (e.shiftKey || angle < 6 || angle > 174) {
          if (Math.abs(dx) >= Math.abs(dy)) cyFt = wallDraft.startY;
          else cxFt = wallDraft.startX;
        } else if (Math.abs(angle - 90) < 6) {
          cxFt = wallDraft.startX;
        }
        setWallDraft((prev) => (prev ? { ...prev, curX: Number(cxFt.toFixed(1)), curY: Number(cyFt.toFixed(1)) } : null));
        return;
      }
      if (resizingRoom) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        const step = snapToGrid ? snapStepFt : 0.1;
        const snapVal = (v: number) => Number((Math.round(v / step) * step).toFixed(2));
        const px = snapVal(pt.x);
        const py = snapVal(pt.y);
        const minSize = 4;
        let nextX = resizingRoom.origX;
        let nextY = resizingRoom.origY;
        let nextW = resizingRoom.origW;
        let nextH = resizingRoom.origH;
        const origRight = resizingRoom.origX + resizingRoom.origW;
        const origBottom = resizingRoom.origY + resizingRoom.origH;
        const h = resizingRoom.handle;

        if (h.includes('e')) {
          nextW = Math.max(minSize, snapVal(px - resizingRoom.origX));
        }
        if (h.includes('s')) {
          nextH = Math.max(minSize, snapVal(py - resizingRoom.origY));
        }
        if (h.includes('w')) {
          const clampedX = Math.min(origRight - minSize, px);
          nextX = clampedX;
          nextW = Number((origRight - clampedX).toFixed(2));
        }
        if (h.includes('n')) {
          const clampedY = Math.min(origBottom - minSize, py);
          nextY = clampedY;
          nextH = Number((origBottom - clampedY).toFixed(2));
        }
        setResizingRoom((prev) =>
          prev
            ? {
                ...prev,
                curX: nextX,
                curY: nextY,
                curW: nextW,
                curH: nextH,
                moved:
                  Math.abs(nextX - prev.origX) > 0.1 ||
                  Math.abs(nextY - prev.origY) > 0.1 ||
                  Math.abs(nextW - prev.origW) > 0.1 ||
                  Math.abs(nextH - prev.origH) > 0.1 ||
                  prev.moved,
              }
            : null
        );
        return;
      }
      if (draggingGrip && floor) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        const step = snapToGrid ? snapStepFt : 0.1;
        const snapV = (v: number) => Number((Math.round(v / step) * step).toFixed(2));
        if (draggingGrip.kind === 'wall_p1' || draggingGrip.kind === 'wall_p2' || draggingGrip.kind === 'wall_mid') {
          const osnap = osnapEnabled ? findNearestOsnap(pt, floor, 1.0)?.point : null;
          const nextPt = osnap || { x: snapV(pt.x), y: snapV(pt.y) };
          setDraggingGrip({ ...draggingGrip, curPt: nextPt, moved: true });
        } else if (draggingGrip.kind === 'stair_move') {
          const nx = snapV(draggingGrip.origX + (pt.x - draggingGrip.startPt.x));
          const ny = snapV(draggingGrip.origY + (pt.y - draggingGrip.startPt.y));
          setDraggingGrip({ ...draggingGrip, curX: nx, curY: ny, moved: true });
        } else if (draggingGrip.kind === 'stair_rotate') {
          const rawDeg = (Math.atan2(pt.y - draggingGrip.cy, pt.x - draggingGrip.cx) * 180) / Math.PI;
          const snappedDeg = e.shiftKey ? Math.round(rawDeg / 15) * 15 : Math.round(rawDeg);
          setDraggingGrip({ ...draggingGrip, curDeg: normalizeAngle(snappedDeg), moved: true });
        } else if (draggingGrip.kind === 'cut_a') {
          const clampedY = Math.max(1, Math.min(Math.max(2, floor.heightFt - 1), snapV(pt.y)));
          setDraggingGrip({ kind: 'cut_a', curY: clampedY });
          setCutYFt(clampedY);
        } else if (draggingGrip.kind === 'cut_b') {
          const clampedX = Math.max(1, Math.min(Math.max(2, floor.widthFt - 1), snapV(pt.x)));
          setDraggingGrip({ kind: 'cut_b', curX: clampedX });
          setCutXFt(clampedX);
        }
        return;
      }
      if (marquee) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        setMarquee((prev) => (prev ? { ...prev, curPt: pt } : null));
        return;
      }
      if (draggingVertex) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        const step = snapToGrid ? snapStepFt : 0.1;
        const nx = Number((Math.round(pt.x / step) * step).toFixed(2));
        const ny = Number((Math.round(pt.y / step) * step).toFixed(2));
        setDraggingVertex((prev) =>
          prev ? { ...prev, curX: nx, curY: ny, moved: true } : null
        );
        return;
      }
      if (drawDraft) {
        const pt = clientToPlanFt(e.clientX, e.clientY, svgEl);
        setDrawDraft((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
        return;
      }
      if (draggingRoom) {
        const curSvg = clientToSvgCoords(e.clientX, e.clientY, svgEl);
        const dxSvg = curSvg.x - draggingRoom.startSvgX;
        const dySvg = curSvg.y - draggingRoom.startSvgY;
        const step = snapToGrid ? snapStepFt : 0.1;
        const dxFt = dxSvg / (pxPerFt * zoom);
        const dyFt = dySvg / (pxPerFt * zoom);
        const rawX = Number((Math.round((draggingRoom.origX + dxFt) / step) * step).toFixed(2));
        const rawY = Number((Math.round((draggingRoom.origY + dyFt) / step) * step).toFixed(2));
        const dragRm = floor?.rooms.find((r) => r.id === draggingRoom.roomId);
        const snapped = dragRm
          ? computeMagneticSnap(dragRm.id, rawX, rawY, dragRm.width, dragRm.height)
          : { x: rawX, y: rawY };
        setSnapGuides(
          snapped.guideX !== undefined || snapped.guideY !== undefined
            ? { x: snapped.guideX, y: snapped.guideY }
            : null
        );
        const moved = Math.abs(dxSvg) > 3 || Math.abs(dySvg) > 3 || draggingRoom.moved;
        if (snapped.x !== draggingRoom.curX || snapped.y !== draggingRoom.curY || moved !== draggingRoom.moved) {
          setDraggingRoom((prev) => (prev ? { ...prev, curX: snapped.x, curY: snapped.y, moved } : null));
        }
        return;
      }
      if (isPanning && panOriginRef.current) {
        const curSvg = clientToSvgCoords(e.clientX, e.clientY, svgEl);
        setPan({
          x: panOriginRef.current.px + (curSvg.x - panOriginRef.current.mx),
          y: panOriginRef.current.py + (curSvg.y - panOriginRef.current.my),
        });
      }
    },
    onUp: () => {
      if (draggingOpening) {
        const d = draggingOpening;
        setDraggingOpening(null);
        if (d.moved) {
          void handleMutateOpening(d.roomId, d.openingId, {
            offsetFt: d.curOffset,
            widthFt: d.curWidth,
          });
        }
      }
      if (wallDraft) {
        commitWallDraft();
      }
      if (resizingRoom) {
        commitRoomResize();
      }
      if (draggingGrip && floor) {
        const g = draggingGrip;
        setDraggingGrip(null);
        if ((g.kind === 'wall_p1' || g.kind === 'wall_p2' || g.kind === 'wall_mid') && g.moved) {
          commitFloorPatch((draft) => ({
            ...draft,
            walls: (draft.walls || []).map((w) => {
              if (w.id !== g.wallId) return w;
              if (g.kind === 'wall_p1') return { ...w, x1: g.curPt.x, y1: g.curPt.y };
              if (g.kind === 'wall_p2') return { ...w, x2: g.curPt.x, y2: g.curPt.y };
              return { ...w, arcMid: { x: g.curPt.x, y: g.curPt.y } };
            }),
          }), 'Updated curved wall geometry.');
        } else if (g.kind === 'stair_move' && g.moved) {
          commitFloorPatch((draft) => ({
            ...draft,
            staircases: (draft.staircases || []).map((s) =>
              s.id === g.stairId ? { ...s, x: g.curX, y: g.curY } : s
            ),
          }), 'Moved parametric staircase.');
        } else if (g.kind === 'stair_rotate' && g.moved) {
          commitFloorPatch((draft) => ({
            ...draft,
            staircases: (draft.staircases || []).map((s) =>
              s.id === g.stairId ? { ...s, rotationDeg: g.curDeg } : s
            ),
          }), `Rotated staircase to ${g.curDeg}°.`);
        }
      }
      if (marquee && floor) {
        const m = marquee;
        setMarquee(null);
        const dragDist = Math.hypot(m.curPt.x - m.startPt.x, m.curPt.y - m.startPt.y);
        if (dragDist > 0.6) {
          const picked = selectEntitiesInMarquee(floor, m.startPt, m.curPt);
          setMultiSel(picked);
          if (picked.roomIds.length > 0) selectAndSyncRoom(picked.roomIds[0]);
        } else {
          setMultiSel(EMPTY_SELECTION);
        }
      }
      if (draggingVertex) {
        commitVertexDrag();
      }
      if (drawDraft) {
        commitDrawDraft();
      }
      if (draggingRoom) {
        setSnapGuides(null);
        commitRoomDrag();
      }
      if (isPanning) {
        setIsPanning(false);
        panOriginRef.current = null;
      }
    },
  };

  const hasActiveCanvasInteraction = Boolean(
    draggingRoom || draggingOpening || drawDraft || wallDraft || resizingRoom || draggingVertex || draggingGrip || marquee || isPanning
  );

  // Reset transient canvas drafting states when switching project or floor
  useEffect(() => {
    setSelectedWallId(null);
    setSelectedOpening(null);
    setWallDraft(null);
    setDrawDraft(null);
    setResizingRoom(null);
    setDraggingVertex(null);
    setSnapGuides(null);
  }, [project.id, activeFloorIdx]);

  // CAD Drafting Keyboard Shortcuts (V/R/W/D/N/M/G, Ctrl+D duplicate, Arrows nudge, Delete, Esc)
  const shortcutHandlersRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutHandlersRef.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && key === 'c') {
      if (getSelectionCount(multiSel) > 0 || selectedRoomId) {
        e.preventDefault();
        handleCopySelection();
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && key === 'v') {
      if (cadClipboard) {
        e.preventDefault();
        handlePasteSelection();
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && key === 'd') {
      if (selectedRoomId) {
        e.preventDefault();
        handleDuplicateSelectedRoom();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (key === 'escape') {
      cancelCadCommand();
      setCadRadialState((r) => ({ ...r, open: false }));
      setInquiryBanner(null);
      setCalibrateScaleMode(false);
      setCalibratePts([]);
      setPolyDraftPts([]);
      setSelectedWallId(null);
      setSelectedOpening(null);
      setSelectedDraftIds([]);
      setSelectedSymbolIds([]);
      setWallDraft(null);
      setDrawDraft(null);
      setMarquee(null);
      setDraggingGrip(null);
      setHoverWallCut(null);
      setPolygonEditRoomId(null);
      setSelectedVertexIdx(null);
      setMultiSel(EMPTY_SELECTION);
      setDrawMenuOpen(false);
      setModifyMenuOpen(false);
      setYqMenuOpen(false);
      setMoreToolsOpen(false);
      setOverlaysTrayOpen(false);
      setExportsMenuOpen(false);
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      cadInputRef.current?.focus();
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      setCadRadialState({ open: true, x: window.innerWidth / 2, y: window.innerHeight / 2 });
      return;
    }
    if (e.key === 'F3') { e.preventDefault(); setOsnapEnabled((v) => !v); return; }
    if (e.key === 'F7') { e.preventDefault(); setSnapToGrid((v) => !v); return; }
    if (e.key === 'F8') { e.preventDefault(); setOrthoEnabled((v) => !v); return; }
    if (e.key === 'F10') { e.preventDefault(); setPolarEnabled((v) => !v); return; }
    if (e.key === 'F11' && onToggleMaximize) { e.preventDefault(); onToggleMaximize(); return; }
    if (e.key === 'F12') { e.preventDefault(); setDynInputEnabled((v) => !v); return; }
    if (key === 'enter' && draftTool === 'draw_poly_room' && polyDraftPts.length >= 3) {
      e.preventDefault();
      void commitPolyRoom(polyDraftPts);
      return;
    }
    if (key === 'backspace' && draftTool === 'draw_poly_room' && polyDraftPts.length > 0) {
      e.preventDefault();
      setPolyDraftPts((prev) => prev.slice(0, -1));
      return;
    }
    if (key === 'v') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('select'); return; }
    if (key === 'r') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('draw_room'); return; }
    if (key === 'p') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('draw_poly_room'); return; }
    if (key === 'c') { setMeasureMode(false); setNorthPlaceMode(false); setPolyDraftPts([]); setDraftTool('select'); setBlueprintBarOpen(true); setCalibratePts([]); setCalibrateScaleMode((v) => !v); return; }
    if (key === 'w') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('draw_wall'); return; }
    if (key === 'd') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('place_door'); return; }
    if (key === 'n') { setMeasureMode(false); setNorthPlaceMode(false); setCalibrateScaleMode(false); setPolyDraftPts([]); setDraftTool('place_window'); return; }
    if (key === 'm') { setNorthPlaceMode(false); setCalibrateScaleMode(false); setMeasureMode((v) => !v); setMeasurePts([]); return; }
    if (key === 'g') { setSnapToGrid((v) => !v); return; }
    if (key === '0') { setZoom(1); setPan({ x: 0, y: 0 }); return; }
    if (e.key === '?') { setShowShortcuts((v) => !v); return; }

    if (project.status === 'finalized') return;

    if ((key === 'delete' || key === 'backspace') && !cadModalOpen && !replanModalOpen) {
      if (getSelectionCount(multiSel) > 0) {
        e.preventDefault();
        handleDeleteSelection();
        return;
      }
      if (selectedWallId) {
        e.preventDefault();
        handleDeleteWall(selectedWallId);
        return;
      }
      if (selectedRoomId && floor && floor.rooms.length > 1) {
        e.preventDefault();
        const remaining = floor.rooms.filter((r) => r.id !== selectedRoomId);
        void updateCurrentFloorRooms(remaining);
        selectAndSyncRoom(remaining[0]?.id || null);
        return;
      }
    }

    if (
      selectedRoomId &&
      floor &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
    ) {
      e.preventDefault();
      const delta = e.shiftKey ? 2 : snapStepFt;
      const dx = e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0;
      const dy = e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0;
      const nextFloors = project.floors.map((fl, idx) =>
        idx === activeFloorIdx
          ? syncFurnitureCadLayer({
              ...fl,
              rooms: fl.rooms.map((rm) =>
                rm.id !== selectedRoomId
                  ? rm
                  : {
                      ...rm,
                      x: Number((rm.x + dx).toFixed(2)),
                      y: Number((rm.y + dy).toFixed(2)),
                      polygon: rm.polygon
                        ? rm.polygon.map((pt) => ({
                            x: Number((pt.x + dx).toFixed(2)),
                            y: Number((pt.y + dy).toFixed(2)),
                          }))
                        : undefined,
                    }
              ),
            })
          : fl
      );
      void onUpdateProject({ floors: nextFloors });
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutHandlersRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!hasActiveCanvasInteraction) return;
    const handleWinMove = (e: MouseEvent) => canvasPointerHandlersRef.current.onMove(e);
    const handleWinUp = () => canvasPointerHandlersRef.current.onUp();
    window.addEventListener('mousemove', handleWinMove);
    window.addEventListener('mouseup', handleWinUp);
    window.addEventListener('blur', handleWinUp);
    return () => {
      window.removeEventListener('mousemove', handleWinMove);
      window.removeEventListener('mouseup', handleWinUp);
      window.removeEventListener('blur', handleWinUp);
    };
  }, [hasActiveCanvasInteraction]);

  const renderPlanCanvas = (isAfterPreview = false) => {
    const cx = tx(bounds.centerX);
    const cy = ty(bounds.centerY);
    const rayR = Math.max(svgW, svgH) * 0.56;

    const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
      if (isAfterPreview) return;
      const pt = clientToPlanFt(e.clientX, e.clientY, e.currentTarget);
      const step = snapToGrid ? snapStepFt : 0.1;
      const snappedRaw = osnapEnabled ? findNearestOsnap(pt, floor, 1.15)?.point : null;
      const ftX = snappedRaw ? snappedRaw.x : Number((Math.round(pt.x / step) * step).toFixed(2));
      const ftY = snappedRaw ? snappedRaw.y : Number((Math.round(pt.y / step) * step).toFixed(2));
      const pSnap: Point2D = { x: ftX, y: ftY };

      // Smart Symbol Block Stamp (YQ)
      if (activeSymbolDef) {
        commitFloorPatch((draft) => ({
          ...draft,
          symbolBlocks: [...(draft.symbolBlocks || []), createSymbolBlock(activeSymbolDef, ftX, ftY, symbolRotationDeg)],
        }), `Stamped ${activeSymbolDef.label}`);
        pushCadLog(`YQ: Stamped ${activeSymbolDef.label} at (${ftX.toFixed(1)}, ${ftY.toFixed(1)})`, 'ok');
        return;
      }

      // Active CAD / YQArch Command Intercept
      if (activeCadCmdId) {
        const effectivePt: Point2D =
          polarEnabled && !orthoEnabled && polarRay && cadDraftPts.length > 0
            ? polarRay.snapped
            : pSnap;

        if (activeCadCmdId === 'TR') {
          const prev = trimPreview || computeTrimPreview(pt, floor);
          if (prev) {
            const targetWall = prev.targetKind === 'wall' ? (floor.walls || []).find((w) => w.id === prev.targetId) : null;
            const targetDraft = prev.targetKind === 'draft' ? (floor.draftEntities || []).find((d) => d.id === prev.targetId) : null;
            const layerId = targetWall?.layer || targetDraft?.layerId || 'A-WALL';
            if (isLayerLocked(studioLayers, layerId)) {
              pushCadLog(`Layer ${layerId} is locked — unlock in LA to trim`, 'warn');
              return;
            }
            commitFloorPatch((draft) => applyTrimPreviewToFloor(draft, prev), 'Trimmed segment (TR)');
            setTrimPreview(null);
            pushCadLog('TR: Trimmed segment at intersection', 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'EX') {
          const prev = extendPreview || computeExtendPreview(pt, floor);
          if (prev) {
            const targetWall = prev.targetKind === 'wall' ? (floor.walls || []).find((w) => w.id === prev.targetId) : null;
            const targetDraft = prev.targetKind === 'draft' ? (floor.draftEntities || []).find((d) => d.id === prev.targetId) : null;
            const layerId = targetWall?.layer || targetDraft?.layerId || 'A-WALL';
            if (isLayerLocked(studioLayers, layerId)) {
              pushCadLog(`Layer ${layerId} is locked — unlock in LA to extend`, 'warn');
              return;
            }
            commitFloorPatch((draft) => applyExtendPreviewToFloor(draft, prev), 'Extended segment (EX)');
            setExtendPreview(null);
            pushCadLog('EX: Extended to boundary intersection', 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'BR') {
          const res = breakNearestEntityAtPoint(floor, pt);
          if (res.broken) {
            commitFloorPatch(() => res.floor, 'Split segment (BR)');
            pushCadLog('BR: Split line/wall at picked point', 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'X') {
          const hitRoom = floor.rooms.find((r) => pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height);
          if (hitRoom) {
            let count = 0;
            commitFloorPatch((draft) => {
              const res = explodeEntityToDraftLines(draft, { kind: 'room', id: hitRoom.id });
              count = res.linesCreated;
              return res.floor;
            }, `Exploded ${hitRoom.name}`);
            pushCadLog(`X: Exploded ${hitRoom.name} into ${count} lines`, 'ok');
            return;
          }
          const nearDraft = (floor.draftEntities || []).find(
            (d) => (d.kind === 'rect' || d.kind === 'polyline' || d.kind === 'polygon') && d.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 4)
          );
          if (nearDraft) {
            let count = 0;
            commitFloorPatch((draft) => {
              const res = explodeEntityToDraftLines(draft, { kind: 'draft', id: nearDraft.id });
              count = res.linesCreated;
              return res.floor;
            }, 'Exploded draft entity');
            pushCadLog(`X: Exploded into ${count} lines`, 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'MA') {
          const hitDraft = (floor.draftEntities || []).find((d) =>
            d.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 2.5)
          );
          const hitWall = (floor.walls || []).find((w) => {
            const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
            const len2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((pt.x - w.x1) * dx + (pt.y - w.y1) * dy) / len2));
            return Math.hypot(pt.x - (w.x1 + t * dx), pt.y - (w.y1 + t * dy)) <= 1.8;
          });
          if (!matchSourceStyle) {
            if (hitDraft) {
              setMatchSourceStyle({ layerId: hitDraft.layerId, color: hitDraft.color, lineType: hitDraft.lineType, lineweightMm: hitDraft.lineweightMm });
              setCadPromptText(`MATCH PROP: Style copied (${hitDraft.layerId}) — click targets to apply:`);
              pushCadLog(`MA: Copied style from ${hitDraft.kind} (${hitDraft.layerId})`, 'info');
            } else if (hitWall) {
              setMatchSourceStyle({ layerId: hitWall.layer || 'A-WALL', color: undefined, lineType: 'continuous', lineweightMm: 0.35 });
              setCadPromptText(`MATCH PROP: Wall layer copied (${hitWall.layer || 'A-WALL'}) — click targets:`);
              pushCadLog(`MA: Copied wall layer ${hitWall.layer || 'A-WALL'}`, 'info');
            }
          } else {
            if (hitDraft) {
              commitFloorPatch((draft) => ({
                ...draft,
                draftEntities: (draft.draftEntities || []).map((d) =>
                  d.id === hitDraft.id
                    ? { ...d, layerId: matchSourceStyle.layerId, color: matchSourceStyle.color, lineType: matchSourceStyle.lineType, lineweightMm: matchSourceStyle.lineweightMm }
                    : d
                ),
              }), 'Matched properties');
              pushCadLog(`MA: Applied ${matchSourceStyle.layerId} style to draft entity`, 'ok');
            } else if (hitWall) {
              commitFloorPatch((draft) => ({
                ...draft,
                walls: (draft.walls || []).map((w) =>
                  w.id === hitWall.id ? { ...w, layer: matchSourceStyle.layerId } : w
                ),
              }), 'Matched wall layer');
              pushCadLog(`MA: Applied layer ${matchSourceStyle.layerId} to wall`, 'ok');
            }
          }
          return;
        }
        if (activeCadCmdId === 'O') {
          const nearWall = (floor.walls || []).find((w) => {
            const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
            const len2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((pt.x - w.x1) * dx + (pt.y - w.y1) * dy) / len2));
            return Math.hypot(pt.x - (w.x1 + t * dx), pt.y - (w.y1 + t * dy)) <= 1.8;
          });
          if (nearWall) {
            commitFloorPatch((draft) => ({ ...draft, walls: [...(draft.walls || []), offsetWallEntity(nearWall, offsetDistFt, pt)] }), `Offset wall ${offsetDistFt} ft`);
            pushCadLog(`O: Offset wall by ${offsetDistFt} ft`, 'ok');
            return;
          }
          const nearDraft = (floor.draftEntities || []).find((d) => d.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 6));
          if (nearDraft) {
            const off = offsetDraftEntity(nearDraft, offsetDistFt, pt);
            if (off) {
              commitFloorPatch((draft) => ({ ...draft, draftEntities: [...(draft.draftEntities || []), off] }), `Offset ${offsetDistFt} ft`);
              pushCadLog(`O: Offset entity by ${offsetDistFt} ft`, 'ok');
            }
          }
          return;
        }
        if (activeCadCmdId === 'WT') {
          const hitW = (floor.walls || []).find((w) => {
            const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
            const len2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((pt.x - w.x1) * dx + (pt.y - w.y1) * dy) / len2));
            return Math.hypot(pt.x - (w.x1 + t * dx), pt.y - (w.y1 + t * dy)) <= 1.6;
          });
          if (hitW) {
            const seq = [4.5, 6, 9, 12];
            const nextT = seq[(seq.indexOf(hitW.thicknessIn) + 1) % seq.length];
            commitFloorPatch((draft) => ({
              ...draft,
              walls: (draft.walls || []).map((w) => (w.id === hitW.id ? { ...w, thicknessIn: nextT } : w)),
            }), `Wall thickness → ${nextT}"`);
            pushCadLog(`WT: Wall thickness switched to ${nextT}"`, 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'TC') {
          const rm = floor.rooms.find((r) => pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height);
          if (rm) runApplyHatchToRoom(rm.id, activeHatchPattern);
          return;
        }
        if (activeCadCmdId === 'AA') {
          const rm = floor.rooms.find((r) => pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height);
          if (aaPolyPts.length === 0 && rm && e.shiftKey) {
            const area = rm.areaSqFt || rm.width * rm.height;
            const sqm = area * 0.092903;
            const perim = (rm.width + rm.height) * 2;
            setInquiryBanner([`AREA · ${rm.name}`, `${area.toFixed(1)} sq ft  (${sqm.toFixed(2)} sq m)`, `Perimeter: ${perim.toFixed(1)} ft`]);
            pushCadLog(`AA: ${rm.name} = ${area.toFixed(0)} sf (${sqm.toFixed(1)} m²)`, 'ok');
            return;
          }
          // Close polygon if clicking back near first point
          if (aaPolyPts.length >= 3 && Math.hypot(pSnap.x - aaPolyPts[0].x, pSnap.y - aaPolyPts[0].y) <= 1.2) {
            const area = computePolygonAreaSqFt(aaPolyPts);
            const perim = computePolygonPerimeterFt(aaPolyPts);
            setInquiryBanner([`POLYGON AREA (${aaPolyPts.length} pts)`, `${area.toFixed(1)} sq ft (${(area * 0.092903).toFixed(2)} sq m)`, `Perimeter: ${perim.toFixed(1)} ft`]);
            pushCadLog(`AA: Polygon = ${area.toFixed(1)} sf · Perim ${perim.toFixed(1)} ft`, 'ok');
            setAaPolyPts([]);
            return;
          }
          const nextPts = [...aaPolyPts, pSnap];
          setAaPolyPts(nextPts);
          if (nextPts.length >= 3) {
            const area = computePolygonAreaSqFt(nextPts);
            const perim = computePolygonPerimeterFt(nextPts);
            setInquiryBanner([`LIVE POLYGON (${nextPts.length} pts)`, `${area.toFixed(1)} sq ft (${(area * 0.092903).toFixed(2)} sq m)`, `Perim: ${perim.toFixed(1)} ft · Enter/click start to finish`]);
          } else if (rm && nextPts.length === 1) {
            const area = rm.areaSqFt || rm.width * rm.height;
            setInquiryBanner([`ROOM · ${rm.name}: ${area.toFixed(1)} sq ft`, `Keep picking points for custom polygon, or Shift+Click room`]);
          }
          return;
        }
        if (activeCadCmdId === 'ID') {
          setInquiryBanner([`COORDINATE ID`, `X: ${pSnap.x.toFixed(2)} ft`, `Y: ${pSnap.y.toFixed(2)} ft`]);
          pushCadLog(`ID: (${pSnap.x.toFixed(2)}, ${pSnap.y.toFixed(2)}) ft`, 'info');
          return;
        }
        if (activeCadCmdId === 'LIST') {
          const lines = buildEntityListSummary(floor, pt);
          if (lines) {
            setInquiryBanner(lines);
            pushCadLog(`LIST: ${lines[0]}`, 'info');
          }
          return;
        }
        if (activeCadCmdId === 'ROOMTAG') {
          const rm = floor.rooms.find((r) => pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height);
          if (rm) {
            const area = rm.areaSqFt || rm.width * rm.height;
            commitFloorPatch((draft) => ({
              ...draft,
              draftEntities: [...(draft.draftEntities || []), { id: `rtag_${Date.now()}`, kind: 'text', layerId: 'A-TEXT', points: [{ x: rm.x + rm.width / 2, y: rm.y + rm.height / 2 + 1.2 }], text: `${rm.width.toFixed(1)}'×${rm.height.toFixed(1)}' (${Math.round(area)} sf)`, textHeightFt: 0.72 }],
            }), `Stamped ${rm.name}`);
            pushCadLog(`ROOMTAG: Stamped ${rm.name}`, 'ok');
          }
          return;
        }
        if (activeCadCmdId === 'PO') {
          commitFloorPatch((draft) => ({ ...draft, draftEntities: [...(draft.draftEntities || []), { id: `po_${Date.now()}`, kind: 'point', layerId: activeLayerId, points: [pSnap] }] }), 'Placed point');
          return;
        }
        if (activeCadCmdId === 'ELV') {
          setInlineTextEditor({ pt: pSnap, kind: 'datum', value: `+${(floor.floorIndex * 10).toFixed(0)}'-0"` });
          return;
        }
        if (activeCadCmdId === 'T') {
          setInlineTextEditor({ pt: pSnap, kind: 'text', value: 'NOTE' });
          return;
        }
        if (activeCadCmdId === 'LE') {
          if (cadDraftPts.length === 0) {
            setCadDraftPts([pSnap]);
            return;
          }
          const anchor = cadDraftPts[0];
          setCadDraftPts([]);
          setInlineTextEditor({ pt: anchor, kind: 'leader', leaderEnd: pSnap, value: 'CALLOUT NOTE' });
          return;
        }
        if (activeCadCmdId === 'DRA') {
          if (cadDraftPts.length === 0) {
            setCadDraftPts([pSnap]);
            return;
          }
          const center = cadDraftPts[0];
          const rFt = Math.max(0.25, Math.hypot(pSnap.x - center.x, pSnap.y - center.y));
          setCadDraftPts([]);
          commitFloorPatch((draft) => ({
            ...draft,
            draftEntities: [
              ...(draft.draftEntities || []),
              { id: `dra_${Date.now()}`, kind: 'dim_radius', layerId: 'A-DIM', points: [center, pSnap], radiusFt: Number(rFt.toFixed(2)), dimValueText: `R ${rFt.toFixed(2)}'` },
            ],
          }), 'Added radius dimension');
          pushCadLog(`DRA: R = ${rFt.toFixed(2)}'`, 'ok');
          return;
        }
        if (activeCadCmdId === 'DAN') {
          if (cadDraftPts.length < 2) {
            setCadDraftPts((prev) => [...prev, pSnap]);
            return;
          }
          const [vertex, pA] = cadDraftPts;
          const pB = pSnap;
          const a1 = Math.atan2(pA.y - vertex.y, pA.x - vertex.x);
          const a2 = Math.atan2(pB.y - vertex.y, pB.x - vertex.x);
          let deg = Math.abs(((a2 - a1) * 180) / Math.PI);
          if (deg > 180) deg = 360 - deg;
          setCadDraftPts([]);
          commitFloorPatch((draft) => ({
            ...draft,
            draftEntities: [
              ...(draft.draftEntities || []),
              { id: `dan_${Date.now()}`, kind: 'dim_angular', layerId: 'A-DIM', points: [vertex, pA, pB], dimValueText: `${deg.toFixed(1)}°` },
            ],
          }), 'Added angular dimension');
          pushCadLog(`DAN: Angle = ${deg.toFixed(1)}°`, 'ok');
          return;
        }
        if (activeCadCmdId === 'L' || activeCadCmdId === 'PL') {
          if (cadDraftPts.length >= 1) {
            const p1 = cadDraftPts[cadDraftPts.length - 1];
            const p2 = orthoEnabled ? applyAngleSnap(p1, pSnap, true).point : effectivePt;
            if (activeCadCmdId === 'L') {
              commitFloorPatch((draft) => ({ ...draft, draftEntities: [...(draft.draftEntities || []), { id: `ln_${Date.now()}`, kind: 'line', layerId: activeLayerId, points: [p1, p2] }] }), 'Drafted line');
            }
            setCadDraftPts((prev) => [...prev, p2]);
          } else {
            setCadDraftPts([pSnap]);
          }
          return;
        }
        if (['REC', 'WIPE', 'REVCLOUD', 'C', 'EL', 'POL', 'XL', 'DLI', 'DAL', 'DI'].includes(activeCadCmdId)) {
          if (cadDraftPts.length === 0) {
            setCadDraftPts([pSnap]);
            return;
          }
          const p1 = cadDraftPts[0];
          const p2 = (activeCadCmdId === 'DLI' || activeCadCmdId === 'XL') ? (orthoEnabled ? applyAngleSnap(p1, pSnap, true).point : effectivePt) : pSnap;
          setCadDraftPts([]);
          if (activeCadCmdId === 'DI') {
            const dx = p2.x - p1.x, dy = p2.y - p1.y, dist = Math.hypot(dx, dy);
            const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
            setInquiryBanner([`DISTANCE (DI)`, `Length: ${dist.toFixed(2)} ft · Angle: ${ang.toFixed(1)}°`, `ΔX: ${dx.toFixed(2)} ft · ΔY: ${dy.toFixed(2)} ft`]);
            pushCadLog(`DI: ${dist.toFixed(2)} ft @ ${ang.toFixed(1)}°`, 'ok');
            return;
          }
          const kindMap: Record<string, CadDraftEntity['kind']> = {
            REC: 'rect', WIPE: 'wipeout', REVCLOUD: 'revcloud', C: 'circle', EL: 'ellipse', POL: 'polygon', XL: 'xline', DLI: 'dim_linear', DAL: 'dim_aligned',
          };
          const radiusFt = Math.max(0.25, Math.hypot(p2.x - p1.x, p2.y - p1.y));
          commitFloorPatch((draft) => ({
            ...draft,
            draftEntities: [
              ...(draft.draftEntities || []),
              {
                id: `cad_${activeCadCmdId}_${Date.now()}`,
                kind: kindMap[activeCadCmdId],
                layerId: activeCadCmdId === 'XL' ? 'G-GUIDE' : activeCadCmdId === 'DLI' || activeCadCmdId === 'DAL' ? 'A-DIM' : activeLayerId,
                points: activeCadCmdId === 'POL'
                  ? Array.from({ length: 6 }).map((_, i) => {
                      const a = (i * Math.PI) / 3;
                      return { x: p1.x + Math.cos(a) * radiusFt, y: p1.y + Math.sin(a) * radiusFt };
                    })
                  : [p1, p2],
                closed: activeCadCmdId === 'POL',
                radiusFt: activeCadCmdId === 'C' ? radiusFt : activeCadCmdId === 'EL' ? Math.max(0.3, Math.abs(p2.x - p1.x)) : undefined,
                radiusYFt: activeCadCmdId === 'EL' ? Math.max(0.3, Math.abs(p2.y - p1.y)) : undefined,
              },
            ],
          }), `Created ${activeCadCmdId}`);
          pushCadLog(`${activeCadCmdId}: Committed to ${activeLayerId}`, 'ok');
          return;
        }
      }

      if (calibrateScaleMode) {
        if (calibratePts.length >= 2) {
          setCalibratePts([{ x: pt.x, y: pt.y }]);
        } else if (calibratePts.length === 1) {
          const next = [calibratePts[0], { x: pt.x, y: pt.y }];
          setCalibratePts(next);
          const dist = Math.hypot(next[1].x - next[0].x, next[1].y - next[0].y);
          setCalibrateInputVal(
            calibrateInputUnit === 'm' ? (dist / 3.28084).toFixed(2) : dist.toFixed(1)
          );
        } else {
          setCalibratePts([{ x: pt.x, y: pt.y }]);
        }
        return;
      }

      if (draftTool === 'draw_poly_room') {
        if (polyDraftPts.length >= 3) {
          const first = polyDraftPts[0];
          if (Math.hypot(ftX - first.x, ftY - first.y) <= 1.35) {
            void commitPolyRoom(polyDraftPts);
            return;
          }
        }
        setPolyDraftPts((prev) => [...prev, { x: ftX, y: ftY }]);
        return;
      }

      if (draftTool === 'draw_arc_wall') {
        const snapPt = osnapEnabled ? findNearestOsnap({ x: pt.x, y: pt.y }, floor)?.point : null;
        let nextPt = snapPt || { x: ftX, y: ftY };
        if (orthoEnabled && arcDraftPts.length === 1 && !snapPt) {
          nextPt = applyAngleSnap(arcDraftPts[0], nextPt, true).point;
        }
        if (arcDraftPts.length < 2) {
          setArcDraftPts((prev) => [...prev, nextPt]);
        } else {
          const [p1, pMid] = arcDraftPts;
          const p3 = nextPt;
          const thick = activeWallPreset === 'exterior_9' ? 9 : activeWallPreset === 'partition_45' ? 4.5 : activeWallPreset === 'gypsum_4' ? 4 : 6;
          commitFloorPatch((draft) => ({
            ...draft,
            walls: [
              ...(draft.walls || []),
              {
                id: `arc_wall_${Date.now()}`,
                x1: Number(p1.x.toFixed(2)),
                y1: Number(p1.y.toFixed(2)),
                x2: Number(p3.x.toFixed(2)),
                y2: Number(p3.y.toFixed(2)),
                arcMid: { x: Number(pMid.x.toFixed(2)), y: Number(pMid.y.toFixed(2)) },
                thicknessIn: thick,
                wallKind: activeWallPreset === 'exterior_9' ? 'exterior_load_bearing' : activeWallPreset === 'gypsum_4' ? 'lightweight_gypsum' : 'interior_partition',
                heightFt: 10,
                isLocked: activeWallPreset === 'exterior_9',
                note: '3-pt curved arc wall',
              },
            ],
          }), 'Drafted 3-point curved arc wall');
          setArcDraftPts([]);
        }
        return;
      }

      if (draftTool === 'cut_opening') {
        const target = hoverWallCut || findNearestWallCutTarget(pt, floor, cutOpeningWidthFt, 3.0);
        if (target) {
          void handleCommitOpeningCut(target);
        }
        return;
      }

      if (draftTool === 'place_mep') {
        void handlePlaceMepAt(ftX, ftY);
        return;
      }

      if (!measureMode && !northPlaceMode) return;

      if (northPlaceMode) {
        if (!northAnchorDraft) {
          setNorthAnchorDraft({ x: ftX, y: ftY });
        } else {
          const dx = ftX - northAnchorDraft.x;
          const dy = ftY - northAnchorDraft.y;
          const deg =
            Math.hypot(dx, dy) > 0.4
              ? normalizeAngle(Math.round((Math.atan2(dx, -dy) * 180) / Math.PI))
              : project.northAngleDeg;
          const anchor = northAnchorDraft;
          setNorthAnchorDraft(null);
          setNorthPlaceMode(false);
          void onUpdateProject({
            northAngleDeg: deg,
            northConfirmed: true,
            floors: project.floors.map((f, idx) =>
              idx === activeFloorIdx
                ? {
                    ...f,
                    northMarker: { x: anchor.x, y: anchor.y, source: 'manual' },
                  }
                : f
            ),
          });
          setUploadStatus({
            loading: false,
            message: `North Direction Marker placed at (${anchor.x}ft, ${anchor.y}ft) aimed to ${deg}°. All Vastu zones recalculated.`,
          });
        }
        return;
      }

      setMeasurePts((prev) => {
        if (prev.length >= 12) return [{ x: ftX, y: ftY }];
        return [...prev, { x: ftX, y: ftY }];
      });
    };

    return (
      <div
        className={`relative overflow-hidden border rounded-lg shadow-sm ${
          darkSheetEnabled
            ? 'cad-plate-dark border-[#3A2D26]'
            : layers.grid
              ? 'cad-grid-bg border-[#D8CBBF]'
              : 'bg-white border-[#D8CBBF]'
        }`}
        style={{ height: compareMode === 'split' ? 480 : 560 }}
        onContextMenu={(e) => {
          if (isAfterPreview) return;
          e.preventDefault();
          setCadRadialState({ open: true, x: e.clientX, y: e.clientY });
        }}
        onMouseDown={(e) => {
          if (measureMode || northPlaceMode || calibrateScaleMode || activeCadCmdId || activeSymbolDef) return;
          if ((e.target as HTMLElement).closest('[data-resize-handle="true"]')) return;
          if (!isAfterPreview && draftTool === 'draw_room') {
            const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
            setDrawDraft({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
            return;
          }
          if (!isAfterPreview && draftTool === 'draw_wall') {
            const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
            setWallDraft({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
            return;
          }
          if (draftTool !== 'select') return;
          if ((e.target as HTMLElement).closest('[data-room-node="true"]')) return;
          if ((e.target as HTMLElement).closest('[data-wall-node="true"]')) return;
          if ((e.target as HTMLElement).closest('[data-cad-grip="true"]')) return;
          setSelectedWallId(null);
          if (e.altKey || e.button === 1) {
            const startSvg = clientToSvgCoords(e.clientX, e.clientY, primarySvgRef.current);
            setIsPanning(true);
            panOriginRef.current = { mx: startSvg.x, my: startSvg.y, px: pan.x, py: pan.y };
          } else if (!isAfterPreview) {
            const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
            setMarquee({ startPt: pt, curPt: pt });
          }
        }}
      >
        {/* Obsidian-Pine Top-Left Viewport Spec Ribbon */}
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2 bg-[#161210] border border-[#3A2D26] rounded-lg px-3 py-1.5 text-xs text-[#F7F2EC] shadow-md">
          <span className="font-medium">
            {isAfterPreview ? 'Proposed Remedy Plan' : floor.label}
          </span>
          <span className="text-[#455A4F]">·</span>
          <span className="font-mono tabular-nums text-[#C4B7AA]">
            {Math.round(bounds.width)}×{Math.round(bounds.height)} ft
          </span>
          <span className="text-[#455A4F]">·</span>
          <span className="font-mono tabular-nums text-[#DF8565]">
            N {project.northAngleDeg}° {project.northConfirmed ? 'Verified' : 'Draft'}
          </span>
          {!isAfterPreview && (
            <>
              <span className="hidden sm:inline text-[#455A4F]">·</span>
              <span className="hidden sm:inline text-[11px] text-[#8E9F95]">
                Drag any room to live-score
              </span>
            </>
          )}
        </div>

        {/* True North Compass Rose in Top-Right of CAD Viewport */}
        <div className="absolute top-3 right-3 z-10 bg-[#161210] border border-[#3A2D26] rounded-lg p-2 flex flex-col items-center shadow-md">
          <svg width="42" height="42" viewBox="-24 -24 48 48">
            <circle cx="0" cy="0" r="20" fill="#16221C" stroke="#44342C" strokeWidth="1" />
            <g transform={`rotate(${project.northAngleDeg})`}>
              <polygon points="0,-16 5,3 0,-1 -5,3" fill="#C86446" />
              <polygon points="0,16 4,3 0,6 -4,3" fill="#465D51" />
              <text x="0" y="-17" textAnchor="middle" fontSize="7" fontWeight="700" fill="#F7F2EC" fontFamily="JetBrains Mono, monospace">
                N
              </text>
            </g>
          </svg>
        </div>

        {/* Live Drag-and-Score Obsidian-Pine Telemetry HUD */}
        {!isAfterPreview && liveDragTelemetry && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 bg-[#161210] text-[#F7F2EC] border border-[#C86446]/70 rounded-lg px-4 py-2 shadow-xl flex flex-wrap items-center gap-3 text-xs whitespace-nowrap pointer-events-none">
            <span className="font-medium text-[#DF8565]">{liveDragTelemetry.roomName}</span>
            <span className="text-[#43584D]">·</span>
            <span className="font-mono tabular-nums">Zone {liveDragTelemetry.direction16}</span>
            <span className="text-[#43584D]">·</span>
            <span className="font-mono tabular-nums">
              Room{' '}
              <strong
                className={
                  liveDragTelemetry.roomScore >= 80
                    ? 'text-[#6FD6A8]'
                    : liveDragTelemetry.roomScore >= 60
                      ? 'text-[#DF8565]'
                      : 'text-[#E07A5F]'
                }
              >
                {liveDragTelemetry.roomScore}/100
              </strong>
              {liveDragTelemetry.roomDelta !== 0 && (
                <span className={liveDragTelemetry.roomDelta > 0 ? 'text-[#6FD6A8] ml-1' : 'text-[#E07A5F] ml-1'}>
                  ({liveDragTelemetry.roomDelta > 0 ? `+${liveDragTelemetry.roomDelta}` : liveDragTelemetry.roomDelta})
                </span>
              )}
            </span>
            <span className="text-[#43584D]">·</span>
            <span className="font-mono tabular-nums text-[#C8D4CC]">
              Property {liveDragTelemetry.overallScore}/100
              {liveDragTelemetry.overallDelta !== 0 && (
                <strong className={liveDragTelemetry.overallDelta > 0 ? 'text-[#6FD6A8] ml-1' : 'text-[#E07A5F] ml-1'}>
                  {liveDragTelemetry.overallDelta > 0
                    ? `+${liveDragTelemetry.overallDelta}`
                    : liveDragTelemetry.overallDelta}
                </strong>
              )}
            </span>
          </div>
        )}

        {/* Hovered 45-Devta Inspector HUD */}
        {!isAfterPreview && layers.devta45 && hoveredDevta && (
          <div className="absolute bottom-3 left-3 z-20 bg-[#161210] text-[#F7F2EC] border border-[#C86446]/60 rounded-lg px-3.5 py-2 shadow-lg text-xs pointer-events-none max-w-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#DF8565]">{hoveredDevta.name}</span>
              <span className="font-mono text-[10px] text-[#B5A89C]">({hoveredDevta.sanskrit})</span>
              <span className="font-mono text-[10px] uppercase text-[#6FD6A8]">{hoveredDevta.zone}</span>
            </div>
            <div className="text-[11px] text-[#C8D4CC] mt-0.5">{hoveredDevta.quality}</div>
          </div>
        )}

        {/* Live Cursor Coordinates & 16-Zone Readout HUD */}
        {!isAfterPreview && cursorHud && !liveDragTelemetry && (
          <div className="absolute bottom-3 right-3 z-20 bg-[#161210] text-[#F7F2EC] border border-[#3A2D26] rounded-lg px-3 py-1.5 text-[11px] font-mono tabular-nums flex items-center gap-2 pointer-events-none shadow-md">
            <span className="text-[#B5A89C]">X {cursorHud.x.toFixed(1)}ft</span>
            <span className="text-[#3C4F45]">·</span>
            <span className="text-[#B5A89C]">Y {cursorHud.y.toFixed(1)}ft</span>
            <span className="text-[#3C4F45]">·</span>
            <span className="text-[#DF8565] font-semibold">{cursorHud.zone16}</span>
          </div>
        )}

        {/* Active Multi-Point Measure Summary Pill */}
        {!isAfterPreview && measureMode && measurePts.length >= 1 && (() => {
          let totalLen = 0;
          for (let i = 1; i < measurePts.length; i++) {
            totalLen += Math.hypot(
              measurePts[i].x - measurePts[i - 1].x,
              measurePts[i].y - measurePts[i - 1].y
            );
          }
          let polyArea = 0;
          if (measurePts.length >= 3) {
            let sum = 0;
            for (let i = 0; i < measurePts.length; i++) {
              const j = (i + 1) % measurePts.length;
              sum += measurePts[i].x * measurePts[j].y - measurePts[j].x * measurePts[i].y;
            }
            polyArea = Math.abs(sum) / 2;
          }
          return (
            <div className="absolute bottom-3 left-3 z-20 bg-[#161210] text-[#F7F2EC] border border-[#C86446]/70 rounded-lg px-3.5 py-2 text-xs flex items-center gap-3 shadow-lg">
              <span className="font-mono text-[11px] tabular-nums text-[#DF8565]">
                {measurePts.length} pt{measurePts.length > 1 ? 's' : ''}
              </span>
              {measurePts.length >= 2 && (
                <span className="font-mono text-[11px] tabular-nums">
                  Length <strong>{totalLen.toFixed(1)} ft</strong>
                </span>
              )}
              {measurePts.length >= 3 && (
                <span className="font-mono text-[11px] tabular-nums text-[#6FD6A8]">
                  Area <strong>{Math.round(polyArea).toLocaleString()} sq ft</strong>
                </span>
              )}
              <button
                type="button"
                onClick={() => setMeasurePts([])}
                className="text-[11px] text-[#B8C4BC] hover:text-white underline cursor-pointer"
              >
                Clear
              </button>
            </div>
          );
        })()}

        <svg
          ref={isAfterPreview ? undefined : primarySvgRef}
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgW} ${svgH}`}
          onClick={handleSvgClick}
          onMouseMove={(e) => {
            if (isAfterPreview) return;
            const pt = clientToPlanFt(e.clientX, e.clientY, e.currentTarget);
            const probeRoom: RoomEntity = {
              id: '_probe',
              name: '_probe',
              roomType: 'living_room',
              x: pt.x - 0.5,
              y: pt.y - 0.5,
              width: 1,
              height: 1,
              doorWall: 'N',
              windowWalls: [],
              furniture: [],
            };
            const sp = getRoomSpatialZone(probeRoom, bounds, project.northAngleDeg);
            setCursorHud({ x: pt.x, y: pt.y, zone16: sp.direction16 });
            if (draftTool === 'cut_opening') {
              setHoverWallCut(findNearestWallCutTarget(pt, floor, cutOpeningWidthFt, 3.0));
            } else if (hoverWallCut) {
              setHoverWallCut(null);
            }
            if (activeCadCmdId === 'TR') {
              setTrimPreview(computeTrimPreview(pt, floor));
            } else if (trimPreview) {
              setTrimPreview(null);
            }
            if (activeCadCmdId === 'EX') {
              setExtendPreview(computeExtendPreview(pt, floor));
            } else if (extendPreview) {
              setExtendPreview(null);
            }
            if (activeCadCmdId === 'O') {
              setOffsetPreview(computeOffsetPreview(pt, floor, offsetDistFt));
            } else if (offsetPreview) {
              setOffsetPreview(null);
            }
            if (polarEnabled && !orthoEnabled && cadDraftPts.length > 0 && activeCadCmdId && ['L', 'PL', 'DLI', 'DAL', 'XL', 'LE'].includes(activeCadCmdId)) {
              setPolarRay(computePolarSnap(cadDraftPts[cadDraftPts.length - 1], pt));
            } else if (polarRay) {
              setPolarRay(null);
            }
            if (osnapEnabled && (draftTool === 'draw_wall' || draftTool === 'draw_arc_wall' || draftTool === 'draw_poly_room' || draftTool === 'select' || draftTool === 'cut_opening' || Boolean(activeCadCmdId))) {
              setActiveOsnap(findNearestOsnap(pt, floor, 1.15));
            } else if (activeOsnap) {
              setActiveOsnap(null);
            }
          }}
          onDoubleClick={() => {
            if (isAfterPreview) return;
            if (activeCadCmdId === 'AA' && aaPolyPts.length >= 3) {
              const area = computePolygonAreaSqFt(aaPolyPts);
              const perim = computePolygonPerimeterFt(aaPolyPts);
              setInquiryBanner([`POLYGON AREA (${aaPolyPts.length} pts)`, `${area.toFixed(1)} sq ft (${(area * 0.092903).toFixed(2)} sq m)`, `Perimeter: ${perim.toFixed(1)} ft`]);
              pushCadLog(`AA: Polygon = ${area.toFixed(1)} sf · Perim ${perim.toFixed(1)} ft`, 'ok');
              setAaPolyPts([]);
            }
          }}
          onMouseLeave={() => {
            if (!isAfterPreview) {
              setCursorHud(null);
              setActiveOsnap(null);
              setHoverWallCut(null);
              setOffsetPreview(null);
              setPolarRay(null);
            }
          }}
          className={
            measureMode || northPlaceMode || calibrateScaleMode || draftTool === 'draw_room' || draftTool === 'draw_poly_room' || draftTool === 'draw_arc_wall' || draftTool === 'cut_opening' || draftTool === 'place_mep' || draftTool === 'place_door' || draftTool === 'place_window'
              ? 'cursor-crosshair'
              : draggingRoom
                ? 'cursor-grabbing'
                : isPanning
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
          }
        >
          <CadHatchSvgDefs />
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* CAD + YQArch Layer (Axis Grid, Hatches, Draft Entities, Smart Symbols, Trim/Extend/Offset/Polar Previews) */}
            <g transform={`translate(${pad - bounds.minX * pxPerFt}, ${pad - bounds.minY * pxPerFt})`}>
              <CadDraftingSvgLayer
                floor={floor}
                scalePx={pxPerFt}
                layers={studioLayers}
                selectedDraftIds={selectedDraftIds}
                selectedSymbolIds={selectedSymbolIds}
                onClickDraftEntity={(d, e) => {
                  if (activeCadCmdId === 'E') {
                    e.stopPropagation();
                    if (isLayerLocked(studioLayers, d.layerId)) {
                      pushCadLog(`Layer ${d.layerId} is locked`, 'warn');
                      return;
                    }
                    commitFloorPatch((draft) => ({ ...draft, draftEntities: (draft.draftEntities || []).filter((x) => x.id !== d.id) }), 'Erased entity');
                    return;
                  }
                  if (!activeCadCmdId && draftTool === 'select') {
                    e.stopPropagation();
                    setSelectedDraftIds((prev) => (e.shiftKey ? [...prev, d.id] : [d.id]));
                  }
                }}
                onClickSymbolEntity={(s, e) => {
                  if (activeCadCmdId === 'E') {
                    e.stopPropagation();
                    if (isLayerLocked(studioLayers, s.layerId)) {
                      pushCadLog(`Layer ${s.layerId} is locked`, 'warn');
                      return;
                    }
                    commitFloorPatch((draft) => ({ ...draft, symbolBlocks: (draft.symbolBlocks || []).filter((x) => x.id !== s.id) }), 'Erased symbol');
                    return;
                  }
                  if (!activeCadCmdId && draftTool === 'select') {
                    e.stopPropagation();
                    setSelectedSymbolIds((prev) => (e.shiftKey ? [...prev, s.id] : [s.id]));
                  }
                }}
                trimPreview={isAfterPreview ? null : trimPreview}
                extendPreview={isAfterPreview ? null : extendPreview}
                offsetPreview={isAfterPreview ? null : offsetPreview}
                polarRay={isAfterPreview ? null : polarRay}
                polarOrigin={!isAfterPreview && cadDraftPts.length > 0 ? cadDraftPts[cadDraftPts.length - 1] : null}
                aaPolyPts={isAfterPreview ? [] : aaPolyPts}
                healedJunctionPts={isAfterPreview ? [] : healedJunctionPts}
                draftPreviewPts={
                  !isAfterPreview && cadDraftPts.length > 0 && cursorHud
                    ? [...cadDraftPts, { x: cursorHud.x, y: cursorHud.y }]
                    : []
                }
                activeCommandId={isAfterPreview ? null : activeCadCmdId}
                cursorPt={cursorHud ? { x: cursorHud.x, y: cursorHud.y } : null}
                dynInputEnabled={dynInputEnabled}
                darkSheet={darkSheetEnabled}
              />
            </g>
            {/* Real-World Site Plot Boundary & Setback Envelope Overlay */}
            {layers.siteBoundary && project.siteData.plotBoundaryFt && project.siteData.plotBoundaryFt.length >= 3 && (() => {
              const resolvedSite = resolveSitePolygonFt(project.siteData, bounds.width, bounds.height);
              const shiftX = bounds.minX - resolvedSite.offsetXFt;
              const shiftY = bounds.minY - resolvedSite.offsetYFt;
              const outerPts = resolvedSite.polygonFt
                .map((p) => `${tx(p.x + shiftX).toFixed(1)},${ty(p.y + shiftY).toFixed(1)}`)
                .join(' ');
              const insetPts = resolvedSite.insetFt
                .map((p) => `${tx(p.x + shiftX).toFixed(1)},${ty(p.y + shiftY).toFixed(1)}`)
                .join(' ');
              return (
                <g data-site-boundary="true" pointerEvents="none">
                  <polygon
                    points={outerPts}
                    fill="#A64E35"
                    fillOpacity="0.045"
                    stroke="#9E533B"
                    strokeWidth="2"
                    strokeDasharray="7 4"
                  />
                  {resolvedSite.insetFt.length >= 3 && (
                    <polygon
                      points={insetPts}
                      fill="none"
                      stroke="#A64E35"
                      strokeOpacity="0.45"
                      strokeWidth="1.1"
                      strokeDasharray="3 3"
                    />
                  )}
                  {resolvedSite.polygonFt[0] && (
                    <text
                      x={tx(resolvedSite.polygonFt[0].x + shiftX) + 6}
                      y={ty(resolvedSite.polygonFt[0].y + shiftY) - 6}
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                      fill="#7A6128"
                    >
                      SITE BOUNDARY ({project.plotAreaSqFt.toLocaleString()} sq ft)
                    </text>
                  )}
                </g>
              );
            })()}
            {/* Live Per-Layer Vector CAD Primitives (DXF/DWG) or Raster Architectural Sheet Underlay */}
            {floor.cadVectorPrimitives && floor.cadVectorPrimitives.length > 0 && effectiveCadLayers.some((l) => !l.visible) ? (
              <g data-cad-vector-layers="true">
                {(() => {
                  const isExactCadFrame =
                    floor.drawingFormat === 'dxf' ||
                    floor.drawingFormat === 'dwg' ||
                    floor.cadVectorPrimitives!.some(
                      (p) => !p.layer.startsWith('STHAPATI_') && !p.layer.startsWith('V-REMEDY-') && p.layer !== 'I-FURN-VASTU'
                    );
                  const bgX = isExactCadFrame ? tx(0) : tx(bounds.minX);
                  const bgY = isExactCadFrame ? ty(0) : ty(bounds.minY);
                  const bgW = (isExactCadFrame && floor.widthFt > 0 ? floor.widthFt : bounds.width) * pxPerFt;
                  const bgH = (isExactCadFrame && floor.heightFt > 0 ? floor.heightFt : bounds.height) * pxPerFt;
                  return <rect x={bgX} y={bgY} width={bgW} height={bgH} fill="#FFFFFF" />;
                })()}
                {floor.cadVectorPrimitives.map((prim, idx) => {
                  if (layerVisibilityByName.get(prim.layer) === false) return null;
                  if (prim.kind === 'line' && prim.pts && prim.pts.length === 2) {
                    return (
                      <line
                        key={`cv_${idx}`}
                        x1={tx(prim.pts[0].x)}
                        y1={ty(prim.pts[0].y)}
                        x2={tx(prim.pts[1].x)}
                        y2={ty(prim.pts[1].y)}
                        stroke={prim.color}
                        strokeWidth="1.15"
                        strokeLinecap="round"
                      />
                    );
                  }
                  if (prim.kind === 'polyline' && prim.pts && prim.pts.length >= 2) {
                    const pStr = prim.pts.map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`).join(' ');
                    return prim.closed ? (
                      <polygon
                        key={`cv_${idx}`}
                        points={pStr}
                        fill="none"
                        stroke={prim.color}
                        strokeWidth="1.2"
                      />
                    ) : (
                      <polyline
                        key={`cv_${idx}`}
                        points={pStr}
                        fill="none"
                        stroke={prim.color}
                        strokeWidth="1.15"
                      />
                    );
                  }
                  if (
                    prim.kind === 'arc' &&
                    prim.cx !== undefined &&
                    prim.cy !== undefined &&
                    prim.r !== undefined &&
                    prim.startAngle !== undefined &&
                    prim.endAngle !== undefined
                  ) {
                    const rPx = Math.max(0.8, prim.r * pxPerFt);
                    // Angles are in AutoCAD CCW Y-up radians; convert Y via -sin for SVG Y-down
                    const sxPt = tx(prim.cx) + rPx * Math.cos(prim.startAngle);
                    const syPt = ty(prim.cy) - rPx * Math.sin(prim.startAngle);
                    const exPt = tx(prim.cx) + rPx * Math.cos(prim.endAngle);
                    const eyPt = ty(prim.cy) - rPx * Math.sin(prim.endAngle);
                    let sweep = prim.endAngle - prim.startAngle;
                    while (sweep < 0) sweep += Math.PI * 2;
                    while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
                    const largeArc = sweep > Math.PI ? 1 : 0;
                    return (
                      <path
                        key={`cv_${idx}`}
                        d={`M ${sxPt.toFixed(1)} ${syPt.toFixed(1)} A ${rPx.toFixed(1)} ${rPx.toFixed(1)} 0 ${largeArc} 0 ${exPt.toFixed(1)} ${eyPt.toFixed(1)}`}
                        fill="none"
                        stroke={prim.color}
                        strokeWidth="1.05"
                      />
                    );
                  }
                  if (prim.kind === 'circle' && prim.cx !== undefined && prim.cy !== undefined && prim.r !== undefined) {
                    return (
                      <circle
                        key={`cv_${idx}`}
                        cx={tx(prim.cx)}
                        cy={ty(prim.cy)}
                        r={Math.max(1.2, prim.r * pxPerFt)}
                        fill="none"
                        stroke={prim.color}
                        strokeWidth="1"
                      />
                    );
                  }
                  if (prim.kind === 'text' && prim.cx !== undefined && prim.cy !== undefined && prim.text) {
                    return (
                      <text
                        key={`cv_${idx}`}
                        x={tx(prim.cx)}
                        y={ty(prim.cy)}
                        fontSize="8"
                        fill={prim.color}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {prim.text}
                      </text>
                    );
                  }
                  return null;
                })}
              </g>
            ) : (
              layers.rasterUnderlay &&
              floor.rasterPreviewDataUrl && (() => {
                const bp = floor.blueprintConfig || {
                  opacity: 0.72,
                  offsetXFt: 0,
                  offsetYFt: 0,
                  scaleMultiplier: 1,
                  rotationDeg: 0,
                };
                // Anchor CAD (DXF/DWG) underlays to the true (0,0)-(widthFt,heightFt) CAD frame so rooms never shift or stretch the drawing!
                const isExactCadFrame =
                  floor.drawingFormat === 'dxf' ||
                  floor.drawingFormat === 'dwg' ||
                  Boolean(
                    floor.cadVectorPrimitives &&
                      floor.cadVectorPrimitives.some(
                        (p) =>
                          !p.layer.startsWith('STHAPATI_') &&
                          !p.layer.startsWith('V-REMEDY-') &&
                          p.layer !== 'I-FURN-VASTU'
                      )
                  );
                const frameMinX = isExactCadFrame ? 0 : bounds.minX;
                const frameMinY = isExactCadFrame ? 0 : bounds.minY;
                const frameW = isExactCadFrame && floor.widthFt > 0 ? floor.widthFt : bounds.width;
                const frameH = isExactCadFrame && floor.heightFt > 0 ? floor.heightFt : bounds.height;
                const imgX = tx(frameMinX + (bp.offsetXFt || 0));
                const imgY = ty(frameMinY + (bp.offsetYFt || 0));
                const imgW = frameW * pxPerFt * (bp.scaleMultiplier || 1);
                const imgH = frameH * pxPerFt * (bp.scaleMultiplier || 1);
                const rot = bp.rotationDeg || 0;
                return (
                  <image
                    href={floor.rasterPreviewDataUrl}
                    x={imgX}
                    y={imgY}
                    width={imgW}
                    height={imgH}
                    opacity={isDisciplineVisible('architecture') ? bp.opacity : 0.25}
                    transform={
                      rot !== 0
                        ? `rotate(${rot} ${imgX + imgW / 2} ${imgY + imgH / 2})`
                        : undefined
                    }
                    preserveAspectRatio="xMidYMid meet"
                  />
                );
              })()
            )}

            {/* Autonomous CAD Plugin Overlay Layers (STHAPATI_*) plotted via STHAPATI_PLOT_OVERLAYS */}
            {floor.cadVectorPrimitives &&
              floor.cadVectorPrimitives.some((p) => p.layer.startsWith('STHAPATI_')) && (
                <g data-plugin-cad-layers="STHAPATI_*" pointerEvents="none">
                  {floor.cadVectorPrimitives
                    .filter(
                      (p) =>
                        p.layer.startsWith('STHAPATI_') &&
                        layerVisibilityByName.get(p.layer) !== false
                    )
                    .map((prim, idx) => {
                      if (prim.kind === 'line' && prim.pts && prim.pts.length === 2) {
                        return (
                          <line
                            key={`stp_ln_${idx}`}
                            x1={tx(prim.pts[0].x)}
                            y1={ty(prim.pts[0].y)}
                            x2={tx(prim.pts[1].x)}
                            y2={ty(prim.pts[1].y)}
                            stroke={prim.color}
                            strokeWidth={prim.layer === 'STHAPATI_81_PADA' ? '0.8' : '1.15'}
                            strokeOpacity={prim.layer === 'STHAPATI_81_PADA' ? '0.45' : '0.6'}
                            strokeDasharray={prim.layer === 'STHAPATI_16_ZONES' ? '4 3' : undefined}
                          />
                        );
                      }
                      if (prim.kind === 'polyline' && prim.pts && prim.pts.length >= 2) {
                        const pStr = prim.pts
                          .map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`)
                          .join(' ');
                        return (
                          <polygon
                            key={`stp_pl_${idx}`}
                            points={pStr}
                            fill={prim.color}
                            fillOpacity="0.08"
                            stroke={prim.color}
                            strokeWidth="1.6"
                            strokeDasharray="6 3"
                          />
                        );
                      }
                      return null;
                    })}
                </g>
              )}

            {/* Batch Remedy CAD Overlay Layers (V-REMEDY-ANNO, V-REMEDY-MEP, V-REMEDY-ARCH) — toggleable per layer from CAD Layer Inspector */}
            {floor.cadVectorPrimitives &&
              floor.cadVectorPrimitives.some((p) => p.layer.startsWith('V-REMEDY-')) && (
                <g data-remedy-cad-layer="V-REMEDY-*" pointerEvents="none">
                  {floor.cadVectorPrimitives
                    .filter(
                      (p) =>
                        p.layer.startsWith('V-REMEDY-') &&
                        layerVisibilityByName.get(p.layer) !== false
                    )
                    .map((prim, idx) => {
                      if (prim.kind === 'line' && prim.pts && prim.pts.length >= 2) {
                        return (
                          <line
                            key={`rem_ln_${idx}`}
                            x1={tx(prim.pts[0].x)}
                            y1={ty(prim.pts[0].y)}
                            x2={tx(prim.pts[1].x)}
                            y2={ty(prim.pts[1].y)}
                            stroke={prim.color}
                            strokeWidth={prim.layer === 'V-REMEDY-ARCH' ? '2.6' : '1.4'}
                            strokeLinecap="round"
                          />
                        );
                      }
                      if (prim.kind === 'polyline' && prim.pts && prim.pts.length >= 2) {
                        const pStr = prim.pts
                          .map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`)
                          .join(' ');
                        return (
                          <polygon
                            key={`rem_poly_${idx}`}
                            points={pStr}
                            fill={prim.layer === 'V-REMEDY-MEP' ? prim.color : 'none'}
                            fillOpacity={prim.layer === 'V-REMEDY-MEP' ? '0.16' : undefined}
                            stroke={prim.color}
                            strokeWidth={prim.layer === 'V-REMEDY-ARCH' ? '1.8' : '1.4'}
                            strokeDasharray={prim.layer === 'V-REMEDY-MEP' ? undefined : '5 3'}
                          />
                        );
                      }
                      if (
                        prim.kind === 'circle' &&
                        prim.cx !== undefined &&
                        prim.cy !== undefined &&
                        prim.r !== undefined
                      ) {
                        return (
                          <circle
                            key={`rem_cir_${idx}`}
                            cx={tx(prim.cx)}
                            cy={ty(prim.cy)}
                            r={Math.max(3, prim.r * pxPerFt)}
                            fill={prim.color}
                            fillOpacity="0.22"
                            stroke={prim.color}
                            strokeWidth="1.2"
                          />
                        );
                      }
                      if (
                        prim.kind === 'text' &&
                        prim.cx !== undefined &&
                        prim.cy !== undefined &&
                        prim.text
                      ) {
                        return (
                          <text
                            key={`rem_txt_${idx}`}
                            x={tx(prim.cx)}
                            y={ty(prim.cy)}
                            textAnchor="middle"
                            fontSize="7.5"
                            fontWeight="700"
                            fill={prim.color}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {prim.text}
                          </text>
                        );
                      }
                      return null;
                    })}
                </g>
              )}

            {/* 81-Pada Mandala 9x9 grid */}
            {layers.mandala &&
              Array.from({ length: 10 }).map((_, i) => (
                <g key={`m_${i}`}>
                  <line
                    x1={tx(bounds.minX + (bounds.width * i) / 9)}
                    y1={ty(bounds.minY)}
                    x2={tx(bounds.minX + (bounds.width * i) / 9)}
                    y2={ty(bounds.maxY)}
                    stroke="#9E533B"
                    strokeOpacity="0.32"
                    strokeWidth="0.75"
                  />
                  <line
                    x1={tx(bounds.minX)}
                    y1={ty(bounds.minY + (bounds.height * i) / 9)}
                    x2={tx(bounds.maxX)}
                    y2={ty(bounds.minY + (bounds.height * i) / 9)}
                    stroke="#9E533B"
                    strokeOpacity="0.32"
                    strokeWidth="0.75"
                  />
                </g>
              ))}

            {/* 8 or 16 Directional Zoning Rays anchored at Building Centroid */}
            {(layers.zones8 || layers.zones16) &&
              Array.from({ length: layers.zones16 ? 16 : 8 }).map((_, idx) => {
                const step = layers.zones16 ? 22.5 : 45;
                const deg = idx * step - step / 2 + project.northAngleDeg;
                const rad = ((deg - 90) * Math.PI) / 180;
                const x2 = cx + rayR * Math.cos(rad);
                const y2 = cy + rayR * Math.sin(rad);

                const labelDeg = idx * step + project.northAngleDeg;
                const lrad = ((labelDeg - 90) * Math.PI) / 180;
                const lx = cx + Math.min(bounds.width, bounds.height) * pxPerFt * 0.57 * Math.cos(lrad);
                const ly = cy + Math.min(bounds.width, bounds.height) * pxPerFt * 0.57 * Math.sin(lrad);
                const labels16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
                const labels8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

                return (
                  <g key={`ray_${idx}`}>
                    <line
                      x1={cx}
                      y1={cy}
                      x2={x2}
                      y2={y2}
                      stroke="#A64E35"
                      strokeOpacity="0.22"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={lx}
                      y={ly}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                      fill="#A64E35"
                      fillOpacity="0.75"
                    >
                      {layers.zones16 ? labels16[idx] : labels8[idx]}
                    </text>
                  </g>
                );
              })}

            {/* Rooms (Live Drag-and-Score + Live Resize enabled) */}
            {floor.rooms.map((room) => {
              const isBeingDragged = !isAfterPreview && draggingRoom?.roomId === room.id;
              const isBeingResized = !isAfterPreview && resizingRoom?.roomId === room.id;
              const isVertexActive = !isAfterPreview && draggingVertex?.roomId === room.id;
              const effectiveX = isBeingDragged
                ? draggingRoom.curX
                : isBeingResized
                ? resizingRoom.curX
                : room.x;
              const effectiveY = isBeingDragged
                ? draggingRoom.curY
                : isBeingResized
                ? resizingRoom.curY
                : room.y;
              const effectiveW = isBeingResized ? resizingRoom.curW : room.width;
              const effectiveH = isBeingResized ? resizingRoom.curH : room.height;
              const effectivePoly =
                room.polygon && room.polygon.length >= 3
                  ? isBeingDragged
                    ? room.polygon.map((p) => ({
                        x: p.x + (draggingRoom.curX - room.x),
                        y: p.y + (draggingRoom.curY - room.y),
                      }))
                    : isVertexActive
                    ? room.polygon.map((p, idx) =>
                        idx === draggingVertex.vertexIdx
                          ? { x: draggingVertex.curX, y: draggingVertex.curY }
                          : p
                      )
                    : room.polygon
                  : undefined;
              const effectiveRoom =
                isBeingDragged || isBeingResized || isVertexActive
                  ? { ...room, x: effectiveX, y: effectiveY, width: effectiveW, height: effectiveH, polygon: effectivePoly }
                  : room;
              const rx = tx(effectiveX);
              const ry = ty(effectiveY);
              const rw = effectiveW * pxPerFt;
              const rh = effectiveH * pxPerFt;
              const spatial = getRoomSpatialZone(effectiveRoom, bounds, project.northAngleDeg);
              const rAnalysis = analysis.roomAnalyses.find((a) => a.roomId === room.id);
              const liveScore = isBeingDragged && liveDragTelemetry ? liveDragTelemetry.roomScore : rAnalysis?.score;
              const isSelected = room.id === selectedRoomId;
              const isMultiSelected = multiSel.roomIds.includes(room.id);

              // Check if a remedy was selected for this room in After preview
              const hasAppliedRemedy =
                isAfterPreview &&
                project.selectedRemedies.some((sr) => sr.concernId.includes(room.id));

              const statusColor = hasAppliedRemedy
                ? '#9E533B'
                : (liveScore ?? 75) < 55
                  ? '#B42318'
                  : (liveScore ?? 75) < 75
                    ? '#B4690E'
                    : '#9E533B';

              const fillTint = hasAppliedRemedy
                ? '#EDF6F1'
                : layers.defects && (liveScore ?? 75) < 55
                  ? '#FDF2F1'
                  : layers.defects && (liveScore ?? 75) < 75
                    ? '#FCF6EC'
                    : project.colourSelections?.[room.id]?.wallHex || room.wallColourHex || '#FFFFFF';

              return (
                <g
                  key={room.id}
                  data-room-node="true"
                  onMouseDown={(e) => {
                    if (measureMode || northPlaceMode || isAfterPreview) return;
                    if (draftTool !== 'select') return;
                    e.stopPropagation();
                    if (e.shiftKey) {
                      setMultiSel((prev) => ({
                        ...prev,
                        roomIds: prev.roomIds.includes(room.id)
                          ? prev.roomIds.filter((id) => id !== room.id)
                          : [...prev.roomIds, room.id],
                      }));
                      selectAndSyncRoom(room.id);
                      return;
                    }
                    if (!multiSel.roomIds.includes(room.id)) {
                      setMultiSel(EMPTY_SELECTION);
                    }
                    selectAndSyncRoom(room.id);
                    const startSvg = clientToSvgCoords(e.clientX, e.clientY, primarySvgRef.current);
                    setDraggingRoom({
                      roomId: room.id,
                      startSvgX: startSvg.x,
                      startSvgY: startSvg.y,
                      origX: room.x,
                      origY: room.y,
                      curX: room.x,
                      curY: room.y,
                      moved: false,
                    });
                  }}
                  onClick={(e) => {
                    if (measureMode || northPlaceMode) return;
                    if (!isAfterPreview && draftTool === 'split_room') {
                      e.stopPropagation();
                      void handleSplitRoom(room, 'auto');
                      return;
                    }
                    if (!isAfterPreview && draftTool === 'merge_room') {
                      e.stopPropagation();
                      if (selectedRoomId && selectedRoomId !== room.id) {
                        void handleMergeRooms(selectedRoomId, room.id);
                      } else {
                        selectAndSyncRoom(room.id);
                        setUploadStatus({
                          loading: false,
                          message: `Primary room "${room.name}" selected — now click an adjacent room to merge.`,
                        });
                      }
                      return;
                    }
                    if (!isAfterPreview && (draftTool === 'place_door' || draftTool === 'place_window')) {
                      e.stopPropagation();
                      const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
                      void handleWallOpeningClick(room, pt.x, pt.y, draftTool);
                      return;
                    }
                    if (!isAfterPreview && draftTool === 'place_mep') {
                      return;
                    }
                    e.stopPropagation();
                    selectAndSyncRoom(room.id);
                  }}
                  className={
                    isAfterPreview
                      ? 'cursor-pointer'
                      : draftTool === 'select'
                        ? isBeingDragged
                          ? 'cursor-grabbing'
                          : 'cursor-move'
                        : 'cursor-crosshair'
                  }
                >
                  {effectivePoly && effectivePoly.length >= 3 && !isBeingResized ? (
                    <polygon
                      points={effectivePoly.map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`).join(' ')}
                      fill={fillTint}
                      fillOpacity={layers.rasterUnderlay && floor.rasterPreviewDataUrl ? (isSelected ? 0.3 : 0.18) : 0.86}
                      stroke={isBeingDragged || isVertexActive || isMultiSelected ? '#C86446' : isSelected ? '#A64E35' : '#1C1917'}
                      strokeDasharray={isMultiSelected ? '6 3' : undefined}
                      strokeWidth={isBeingDragged || isVertexActive || isMultiSelected ? 2.8 : isSelected ? 2.5 : 2.1}
                    />
                  ) : (
                    <rect
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      fill={fillTint}
                      fillOpacity={layers.rasterUnderlay && floor.rasterPreviewDataUrl ? (isSelected ? 0.3 : 0.18) : isBeingDragged ? 0.94 : 0.86}
                      stroke={isBeingDragged ? '#C86446' : isSelected ? '#A64E35' : layers.rasterUnderlay && floor.rasterPreviewDataUrl ? '#A64E35' : '#2C302D'}
                      strokeWidth={isBeingDragged ? 2.8 : isSelected ? 2.5 : layers.rasterUnderlay && floor.rasterPreviewDataUrl ? 1.15 : 2.0}
                      strokeDasharray={isBeingDragged ? '5 3' : layers.rasterUnderlay && floor.rasterPreviewDataUrl && !isSelected ? '5 3' : undefined}
                    />
                  )}

                  {/* Interactive Architectural CAD Door & Window Openings (True Swing Arcs, Double/Sliding/Mullioned, Drag & Resize) */}
                  {(() => {
                    const effectiveOpenings =
                      room.openings && room.openings.length > 0
                        ? room.openings
                        : resolvedArch.openingsByRoomId[room.id] || [];
                    return effectiveOpenings.length > 0;
                  })() ? (
                    (room.openings && room.openings.length > 0
                      ? room.openings
                      : resolvedArch.openingsByRoomId[room.id] || []
                    ).map((op) => {
                      const isDraggingThis =
                        !isAfterPreview &&
                        draggingOpening?.roomId === room.id &&
                        draggingOpening?.openingId === op.id;
                      const isOpSelected =
                        !isAfterPreview &&
                        selectedOpening?.roomId === room.id &&
                        selectedOpening?.openingId === op.id;
                      const activeWidthFt = isDraggingThis ? draggingOpening.curWidth : op.widthFt || 3;
                      const activeOffsetFt = isDraggingThis ? draggingOpening.curOffset : op.offsetFt || 0;

                      const pxScale = rw / Math.max(0.1, room.width);
                      const halfPx = Math.max(5, (activeWidthFt * pxScale) / 2);
                      const offPx = activeOffsetFt * pxScale;
                      const isDoor = op.kind === 'door';
                      const isVent = op.kind === 'ventilator';
                      const leafStyle = op.leafStyle || (isDoor ? 'single' : isVent ? 'louver' : 'casement');
                      const auditItem = openingAuditById.get(`${room.id}::${op.id}`);
                      const hasConflict = Boolean(
                        layers.openingAudit && auditItem && auditItem.conflicts.length > 0
                      );
                      const isCriticalConflict = Boolean(
                        hasConflict && auditItem?.overallStatus === 'critical'
                      );
                      const conflictColor = isCriticalConflict ? '#DC2626' : '#D97706';
                      const stroke = isOpSelected
                        ? '#A64E35'
                        : hasConflict
                        ? conflictColor
                        : layers.openingAudit && auditItem?.swingRotation === 'clockwise' && isDoor
                        ? '#15803D'
                        : isDoor
                        ? '#B45309'
                        : isVent
                        ? '#475569'
                        : '#0D9488';

                      let x1 = rx, y1 = ry, x2 = rx, y2 = ry, txLbl = rx, tyLbl = ry;
                      // Inward normal unit vector (pointing inside room)
                      let nx = 0, ny = 0;
                      if (op.wall === 'N' || op.wall === 'S') {
                        const wy = op.wall === 'N' ? ry : ry + rh;
                        const cxOp = Math.max(rx + halfPx, Math.min(rx + rw - halfPx, rx + offPx));
                        x1 = cxOp - halfPx; x2 = cxOp + halfPx; y1 = wy; y2 = wy;
                        ny = op.wall === 'N' ? 1 : -1;
                        txLbl = cxOp;
                        tyLbl = op.wall === 'N' ? wy - 6 : wy + 12;
                      } else {
                        const wx = op.wall === 'W' ? rx : rx + rw;
                        const cyOp = Math.max(ry + halfPx, Math.min(ry + rh - halfPx, ry + offPx));
                        x1 = wx; x2 = wx; y1 = cyOp - halfPx; y2 = cyOp + halfPx;
                        nx = op.wall === 'W' ? 1 : -1;
                        txLbl = op.wall === 'W' ? wx - 18 : wx + 18;
                        tyLbl = cyOp + 3;
                      }

                      // Doors default inward ('in'); casement windows default outward ('out')
                      const effectiveSwing =
                        op.swingDir === 'out'
                          ? 'out'
                          : op.swingDir === 'in'
                          ? 'in'
                          : isDoor
                          ? 'in'
                          : 'out';
                      const swingSign = effectiveSwing === 'out' ? -1 : 1;
                      const snx = nx * swingSign;
                      const sny = ny * swingSign;
                      const leafLen = Math.min(halfPx * 2, isDoor ? 42 : 20);
                      const hingeAtEnd = op.hingeSide === 'right';
                      const hx = hingeAtEnd ? x2 : x1;
                      const hy = hingeAtEnd ? y2 : y1;
                      const oxJ = hingeAtEnd ? x1 : x2;
                      const oyJ = hingeAtEnd ? y1 : y2;
                      const tipX = hx + snx * leafLen;
                      const tipY = hy + sny * leafLen;

                      // Sweep flag for quarter-circle SVG arc from open tip back to strike jamb
                      const cross = (tipX - hx) * (oyJ - hy) - (tipY - hy) * (oxJ - hx);
                      const sweepFlag = cross >= 0 ? 1 : 0;

                      // Casement window sash arc endpoint (short architectural casement radius)
                      const winClosedX = hx + ((oxJ - hx) / Math.max(0.01, Math.hypot(oxJ - hx, oyJ - hy))) * leafLen;
                      const winClosedY = hy + ((oyJ - hy) / Math.max(0.01, Math.hypot(oxJ - hx, oyJ - hy))) * leafLen;

                      // Double-leaf / French mid-point arcs
                      const midX = (x1 + x2) / 2;
                      const midY = (y1 + y2) / 2;
                      const halfLeaf = Math.min(halfPx, 24);
                      const tip1X = x1 + snx * halfLeaf;
                      const tip1Y = y1 + sny * halfLeaf;
                      const tip2X = x2 + snx * halfLeaf;
                      const tip2Y = y2 + sny * halfLeaf;
                      const sweep1 = (tip1X - x1) * (midY - y1) - (tip1Y - y1) * (midX - x1) >= 0 ? 1 : 0;
                      const sweep2 = (tip2X - x2) * (midY - y2) - (tip2Y - y2) * (midX - x2) >= 0 ? 1 : 0;

                      // Concise non-color-only conflict cue for WCAG AA legibility
                      const conflictTag = !hasConflict || !auditItem
                        ? ''
                        : auditItem.conflicts.includes('pada_avoid')
                        ? `${auditItem.padaCode || 'PADA'} AVOID`
                        : auditItem.conflicts.includes('pada_caution')
                        ? `${auditItem.padaCode || 'PADA'} WARN`
                        : auditItem.conflicts.includes('outward_door_swing')
                        ? 'OUT!'
                        : auditItem.conflicts.includes('anticlockwise_swing')
                        ? '↺ CCW'
                        : auditItem.conflicts.includes('ventilation_fixed_glazing')
                        ? 'FIXED'
                        : auditItem.conflicts.includes('ventilation_interior_blocked')
                        ? 'BLOCKED'
                        : auditItem.conflicts.includes('ventilation_harsh_west')
                        ? 'HEAT'
                        : 'VENT';

                      const swingGlyph =
                        layers.openingAudit && auditItem
                          ? auditItem.swingRotation === 'clockwise'
                            ? '↻'
                            : auditItem.swingRotation === 'anticlockwise'
                            ? '↺'
                            : ''
                          : '';

                      const baseLabel = op.code
                        ? `${op.code} · ${activeWidthFt.toFixed(1)}'`
                        : `${activeWidthFt.toFixed(1)}'`;
                      const labelText = conflictTag
                        ? `${op.code || (isDoor ? 'D' : 'W')} · ${conflictTag}`
                        : swingGlyph
                        ? `${swingGlyph} ${baseLabel}`
                        : baseLabel;

                      const isHorizOp = op.wall === 'N' || op.wall === 'S';
                      const haloPad = 5;

                      return (
                        <g
                          key={op.id}
                          data-opening-node="true"
                          className={isAfterPreview ? undefined : 'cursor-pointer'}
                          onMouseDown={(e) => {
                            if (isAfterPreview || draftTool !== 'select') return;
                            e.stopPropagation();
                            setSelectedOpening({ roomId: room.id, openingId: op.id });
                            selectAndSyncRoom(room.id);
                            const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
                            setDraggingOpening({
                              roomId: room.id,
                              openingId: op.id,
                              wall: op.wall,
                              mode: 'move',
                              startFtX: pt.x,
                              startFtY: pt.y,
                              origOffset: op.offsetFt,
                              origWidth: op.widthFt || 3,
                              curOffset: op.offsetFt,
                              curWidth: op.widthFt || 3,
                              moved: false,
                            });
                          }}
                          onClick={(e) => {
                            if (isAfterPreview) return;
                            e.stopPropagation();
                            setSelectedOpening({ roomId: room.id, openingId: op.id });
                            selectAndSyncRoom(room.id);
                          }}
                        >
                          <title>
                            {auditItem
                              ? `${auditItem.code} (${room.name} · ${auditItem.wall} wall / True ${auditItem.trueCompassDir}) — Swing: ${auditItem.swingNote} | Ventilation: ${auditItem.ventilationNote}${auditItem.padaNote ? ` | Pada: ${auditItem.padaNote}` : ''}`
                              : baseLabel}
                          </title>

                          {/* Conflict architectural highlight halo for swing / ventilation / Pada issues */}
                          {hasConflict && (
                            <rect
                              x={Math.min(x1, x2) - (isHorizOp ? 3 : haloPad)}
                              y={Math.min(y1, y2) - (isHorizOp ? haloPad : 3)}
                              width={Math.abs(x2 - x1) + (isHorizOp ? 6 : haloPad * 2)}
                              height={Math.abs(y2 - y1) + (isHorizOp ? haloPad * 2 : 6)}
                              rx="3"
                              fill={conflictColor}
                              fillOpacity={isCriticalConflict ? 0.18 : 0.14}
                              stroke={conflictColor}
                              strokeWidth={isCriticalConflict ? 1.4 : 1.1}
                              strokeDasharray="3 2"
                            />
                          )}

                          {/* Invisible wide click hit-area */}
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="transparent"
                            strokeWidth="12"
                          />
                          {/* Clean architectural wall-break mask */}
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="#F7F2EC"
                            strokeWidth="4.6"
                          />

                          {isDoor && (leafStyle === 'sliding' || op.swingDir === 'sliding') ? (
                            <>
                              <line
                                x1={x1}
                                y1={y1}
                                x2={midX + (x2 - x1) * 0.08}
                                y2={midY + (y2 - y1) * 0.08}
                                stroke={stroke}
                                strokeWidth="2.2"
                                transform={`translate(${nx * 1.5}, ${ny * 1.5})`}
                              />
                              <line
                                x1={midX - (x2 - x1) * 0.08}
                                y1={midY - (y2 - y1) * 0.08}
                                x2={x2}
                                y2={y2}
                                stroke={stroke}
                                strokeWidth="2.2"
                                transform={`translate(${-nx * 1.5}, ${-ny * 1.5})`}
                              />
                            </>
                          ) : isDoor && (leafStyle === 'double' || leafStyle === 'french') ? (
                            <>
                              <line x1={x1} y1={y1} x2={tip1X} y2={tip1Y} stroke={stroke} strokeWidth="2" />
                              <line x1={x2} y1={y2} x2={tip2X} y2={tip2Y} stroke={stroke} strokeWidth="2" />
                              <path
                                d={`M ${tip1X} ${tip1Y} A ${halfLeaf} ${halfLeaf} 0 0 ${sweep1} ${midX} ${midY}`}
                                fill="none"
                                stroke={stroke}
                                strokeWidth="1.05"
                                strokeDasharray="3 2"
                                strokeOpacity="0.82"
                              />
                              <path
                                d={`M ${tip2X} ${tip2Y} A ${halfLeaf} ${halfLeaf} 0 0 ${sweep2} ${midX} ${midY}`}
                                fill="none"
                                stroke={stroke}
                                strokeWidth="1.05"
                                strokeDasharray="3 2"
                                strokeOpacity="0.82"
                              />
                            </>
                          ) : isDoor ? (
                            <>
                              {/* Single-leaf architectural door leaf + 90° swing arc */}
                              <line
                                x1={hx}
                                y1={hy}
                                x2={tipX}
                                y2={tipY}
                                stroke={stroke}
                                strokeWidth={isOpSelected ? 2.6 : 2.1}
                                strokeLinecap="round"
                              />
                              <path
                                d={`M ${tipX} ${tipY} A ${leafLen} ${leafLen} 0 0 ${sweepFlag} ${oxJ} ${oyJ}`}
                                fill={isOpSelected || hasConflict ? stroke : 'none'}
                                fillOpacity={isOpSelected ? 0.1 : hasConflict ? 0.11 : 0}
                                stroke={stroke}
                                strokeWidth={hasConflict ? 1.4 : 1.1}
                                strokeDasharray="3 2"
                                strokeOpacity="0.9"
                              />
                            </>
                          ) : (
                            <>
                              {/* Window / Ventilator double-sill architectural glazing symbol */}
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={stroke}
                                strokeWidth="1.2"
                                transform={`translate(${nx * 2.2}, ${ny * 2.2})`}
                              />
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={stroke}
                                strokeWidth="1.2"
                                transform={`translate(${-nx * 2.2}, ${-ny * 2.2})`}
                              />
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={stroke}
                                strokeWidth={isOpSelected ? 2.4 : 1.7}
                                strokeDasharray={isVent ? '3 2' : undefined}
                              />
                              {/* Casement window swing leaf + directional arc when audit overlay is active */}
                              {leafStyle === 'casement' && (layers.openingAudit || isOpSelected) && (
                                <>
                                  <line
                                    x1={hx}
                                    y1={hy}
                                    x2={tipX}
                                    y2={tipY}
                                    stroke={stroke}
                                    strokeWidth="1.35"
                                    strokeOpacity="0.9"
                                  />
                                  <path
                                    d={`M ${tipX} ${tipY} A ${leafLen} ${leafLen} 0 0 ${sweepFlag} ${winClosedX} ${winClosedY}`}
                                    fill={hasConflict ? stroke : 'none'}
                                    fillOpacity={hasConflict ? 0.1 : 0}
                                    stroke={stroke}
                                    strokeWidth="1"
                                    strokeDasharray="2.5 2"
                                    strokeOpacity="0.85"
                                  />
                                </>
                              )}
                            </>
                          )}

                          {/* Jamb resize handles when selected */}
                          {isOpSelected && !isAfterPreview && (
                            <>
                              <circle
                                cx={x1}
                                cy={y1}
                                r="4.2"
                                fill="#FFFFFF"
                                stroke="#A64E35"
                                strokeWidth="1.8"
                                className="cursor-ew-resize"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
                                  setDraggingOpening({
                                    roomId: room.id,
                                    openingId: op.id,
                                    wall: op.wall,
                                    mode: 'resize_start',
                                    startFtX: pt.x,
                                    startFtY: pt.y,
                                    origOffset: op.offsetFt,
                                    origWidth: op.widthFt || 3,
                                    curOffset: op.offsetFt,
                                    curWidth: op.widthFt || 3,
                                    moved: false,
                                  });
                                }}
                              />
                              <circle
                                cx={x2}
                                cy={y2}
                                r="4.2"
                                fill="#FFFFFF"
                                stroke="#A64E35"
                                strokeWidth="1.8"
                                className="cursor-ew-resize"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
                                  setDraggingOpening({
                                    roomId: room.id,
                                    openingId: op.id,
                                    wall: op.wall,
                                    mode: 'resize_end',
                                    startFtX: pt.x,
                                    startFtY: pt.y,
                                    origOffset: op.offsetFt,
                                    origWidth: op.widthFt || 3,
                                    curOffset: op.offsetFt,
                                    curWidth: op.widthFt || 3,
                                    moved: false,
                                  });
                                }}
                              />
                            </>
                          )}

                          {(op.code || isOpSelected || op.isMainEntrance || hasConflict) && (
                            <text
                              x={txLbl}
                              y={tyLbl}
                              textAnchor="middle"
                              fontSize="7.5"
                              fontWeight="700"
                              fill={stroke}
                              fontFamily="JetBrains Mono, monospace"
                              pointerEvents="none"
                            >
                              {op.isMainEntrance ? `★ ${labelText}` : labelText}
                            </text>
                          )}
                        </g>
                      );
                    })
                  ) : (
                    <>
                      {room.doorWall === 'N' && (
                        <line x1={rx + rw * 0.4} y1={ry} x2={rx + rw * 0.6} y2={ry} stroke="#9E533B" strokeWidth="3.5" />
                      )}
                      {room.doorWall === 'S' && (
                        <line x1={rx + rw * 0.4} y1={ry + rh} x2={rx + rw * 0.6} y2={ry + rh} stroke="#9E533B" strokeWidth="3.5" />
                      )}
                      {room.doorWall === 'E' && (
                        <line x1={rx + rw} y1={ry + rh * 0.4} x2={rx + rw} y2={ry + rh * 0.6} stroke="#9E533B" strokeWidth="3.5" />
                      )}
                      {room.doorWall === 'W' && (
                        <line x1={rx} y1={ry + rh * 0.4} x2={rx} y2={ry + rh * 0.6} stroke="#9E533B" strokeWidth="3.5" />
                      )}
                    </>
                  )}

                  {/* Fallback window glazing bars only when explicit openings are not present */}
                  {(!room.openings || room.openings.filter((o) => o.kind !== 'door').length === 0) &&
                    (room.windowWalls || []).map((ww) => {
                      if (ww === 'N') {
                        return (
                          <line
                            key={`win_${ww}`}
                            x1={rx + rw * 0.22}
                            y1={ry}
                            x2={rx + rw * 0.78}
                            y2={ry}
                            stroke="#2B7A9B"
                            strokeWidth="3"
                            strokeDasharray="6 3"
                          />
                        );
                      }
                      if (ww === 'S') {
                        return (
                          <line
                            key={`win_${ww}`}
                            x1={rx + rw * 0.22}
                            y1={ry + rh}
                            x2={rx + rw * 0.78}
                            y2={ry + rh}
                            stroke="#2B7A9B"
                            strokeWidth="3"
                            strokeDasharray="6 3"
                          />
                        );
                      }
                      if (ww === 'E') {
                        return (
                          <line
                            key={`win_${ww}`}
                            x1={rx + rw}
                            y1={ry + rh * 0.22}
                            x2={rx + rw}
                            y2={ry + rh * 0.78}
                            stroke="#2B7A9B"
                            strokeWidth="3"
                            strokeDasharray="6 3"
                          />
                        );
                      }
                      return (
                        <line
                          key={`win_${ww}`}
                          x1={rx}
                          y1={ry + rh * 0.22}
                          x2={rx}
                          y2={ry + rh * 0.78}
                          stroke="#2B7A9B"
                          strokeWidth="3"
                          strokeDasharray="6 3"
                        />
                      );
                    })}

                  {/* Cross-Ventilation Airflow Vector inside room */}
                  {layers.ventilationFlow && (() => {
                    const ww = room.windowWalls || [];
                    if (ww.length === 0) return null;
                    const wallMid = (w: 'N' | 'E' | 'S' | 'W') => {
                      if (w === 'N') return { x: rx + rw * 0.5, y: ry + 4 };
                      if (w === 'S') return { x: rx + rw * 0.5, y: ry + rh - 4 };
                      if (w === 'E') return { x: rx + rw - 4, y: ry + rh * 0.5 };
                      return { x: rx + 4, y: ry + rh * 0.5 };
                    };
                    const pStart = wallMid(ww[0]);
                    const targetWall = ww.length >= 2 ? ww[1] : room.doorWall || (ww[0] === 'N' ? 'S' : ww[0] === 'S' ? 'N' : ww[0] === 'E' ? 'W' : 'E');
                    const pEnd = wallMid(targetWall);
                    const midX = (pStart.x + pEnd.x) / 2;
                    const midY = (pStart.y + pEnd.y) / 2 - 6;
                    return (
                      <path
                        d={`M ${pStart.x.toFixed(1)} ${pStart.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${pEnd.x.toFixed(1)} ${pEnd.y.toFixed(1)}`}
                        fill="none"
                        stroke="#2B7A9B"
                        strokeWidth="1.35"
                        strokeOpacity="0.6"
                        strokeDasharray="4 4"
                        pointerEvents="none"
                      />
                    );
                  })()}

                  {/* Furniture blocks (exact rotationDeg + CAD Layer Inspector Furniture visibility) */}
                  {layers.furniture &&
                    isDisciplineVisible('furniture') &&
                    (room.furniture || []).map((f) => {
                      const fx = tx(room.x + f.x);
                      const fy = ty(room.y + f.y);
                      const fw = f.width * pxPerFt;
                      const fd = f.depth * pxPerFt;
                      const fcx = fx + fw / 2;
                      const fcy = fy + fd / 2;
                      const rot = f.rotationDeg || 0;
                      return (
                        <g
                          key={f.id}
                          transform={rot !== 0 ? `rotate(${rot} ${fcx} ${fcy})` : undefined}
                        >
                          <rect
                            x={fx}
                            y={fy}
                            width={fw}
                            height={fd}
                            fill="#E9E5DB"
                            fillOpacity="0.9"
                            stroke="#7B7669"
                            strokeWidth="0.9"
                            rx="1.5"
                          />
                          {fw > 34 && (
                            <text
                              x={fcx}
                              y={fcy + 2.5}
                              textAnchor="middle"
                              fontSize="6.5"
                              fill="#4A4E4B"
                              fontFamily="DM Sans, sans-serif"
                            >
                              {f.name.split('(')[0].trim().slice(0, 14)}
                            </text>
                          )}
                        </g>
                      );
                    })}

                  {/* Room Title & Zone */}
                  <text
                    x={rx + rw / 2}
                    y={ry + 16}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#231C18"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {room.name}
                  </text>
                  {layers.dimensions && isDisciplineVisible('annotations') && (
                    <text
                      x={rx + rw / 2}
                      y={ry + 28}
                      textAnchor="middle"
                      fontSize="8"
                      fill="#5A625E"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {spatial.direction16} · {room.width}×{room.height}ft
                    </text>
                  )}

                  {/* Defect / Score corner indicator */}
                  {layers.defects && liveScore !== undefined && (
                    <g>
                      <rect
                        x={rx + rw - 28}
                        y={ry + 4}
                        width="24"
                        height="14"
                        rx="2"
                        fill={statusColor}
                      />
                      <text
                        x={rx + rw - 16}
                        y={ry + 13.5}
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="600"
                        fill="#FFFFFF"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {hasAppliedRemedy ? Math.min(96, liveScore + 12) : liveScore}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Animated Solar Daylight Rays (True-North-Aligned Morning East & Afternoon West Heat) */}
            {layers.daylightRays && (
              <g
                data-overlay="solar-daylight-rays"
                pointerEvents="none"
                transform={`rotate(${project.northAngleDeg} ${cx} ${cy})`}
              >
                <defs>
                  <linearGradient id="morningSolarGrad" x1="1" y1="0.2" x2="0.1" y2="0.8">
                    <stop offset="0%" stopColor="#E6B34B" stopOpacity="0.34" />
                    <stop offset="65%" stopColor="#E6B34B" stopOpacity="0.09" />
                    <stop offset="100%" stopColor="#E6B34B" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="afternoonHeatGrad" x1="0" y1="0.5" x2="0.7" y2="0.5">
                    <stop offset="0%" stopColor="#B85334" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#B85334" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* Morning East / Ishanya daylight penetration cone */}
                <polygon
                  points={`${cx + rayR * 0.92},${cy - rayR * 0.62} ${cx + rayR * 0.92},${cy + rayR * 0.25} ${cx - rayR * 0.08},${cy + rayR * 0.36} ${cx - rayR * 0.08},${cy - rayR * 0.34}`}
                  fill="url(#morningSolarGrad)"
                  className="animate-solar-drift"
                />
                {[-0.4, -0.18, 0.04].map((offsetFactor, i) => {
                  const sy = cy + rayR * offsetFactor;
                  return (
                    <line
                      key={`sun_ray_e_${i}`}
                      x1={cx + rayR * 0.88}
                      y1={sy - 14}
                      x2={cx + rayR * 0.05}
                      y2={sy + 20}
                      stroke="#C99635"
                      strokeOpacity="0.55"
                      strokeWidth="1.2"
                      strokeDasharray="6 6"
                      className="animate-energy-flow-slow"
                    />
                  );
                })}
                <text
                  x={cx + rayR * 0.66}
                  y={cy - rayR * 0.48}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fill="#8C6A22"
                  fontFamily="JetBrains Mono, monospace"
                >
                  AM ISHANYA SUN
                </text>

                {/* Late Afternoon West thermal load edge */}
                <polygon
                  points={`${cx - rayR * 0.92},${cy - rayR * 0.28} ${cx - rayR * 0.92},${cy + rayR * 0.56} ${cx - rayR * 0.42},${cy + rayR * 0.38} ${cx - rayR * 0.42},${cy - rayR * 0.16}`}
                  fill="url(#afternoonHeatGrad)"
                />
                <text
                  x={cx - rayR * 0.68}
                  y={cy + rayR * 0.48}
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight="600"
                  fill="#9A3B23"
                  fontFamily="JetBrains Mono, monospace"
                >
                  PM WEST HEAT
                </text>
              </g>
            )}

            {/* Animated Pancha Mahabhuta Pranic Energy Flow (NE Ishanya -> Brahmasthan -> SW Anchor) */}
            {layers.energyFlow && (
              <g
                data-overlay="pranic-energy-flow"
                pointerEvents="none"
                transform={`rotate(${project.northAngleDeg} ${cx} ${cy})`}
              >
                <defs>
                  <marker
                    id="pranaArrow"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#9E533B" />
                  </marker>
                </defs>
                {/* Primary Ishanya (NE) to Nairutya (SW) Diagonal Pranic Axis */}
                <path
                  d={`M ${cx + rayR * 0.54} ${cy - rayR * 0.54} Q ${cx + 8} ${cy - 8} ${cx - rayR * 0.48} ${cy + rayR * 0.48}`}
                  fill="none"
                  stroke="#9E533B"
                  strokeWidth="2"
                  strokeOpacity="0.65"
                  strokeDasharray="10 6"
                  markerEnd="url(#pranaArrow)"
                  className="animate-energy-flow"
                />
                {/* Northern Magnetic Flux Streamline (N -> Center -> S) */}
                <path
                  d={`M ${cx + rayR * 0.28} ${cy - rayR * 0.56} Q ${cx - 16} ${cy - 18} ${cx - rayR * 0.22} ${cy + rayR * 0.46}`}
                  fill="none"
                  stroke="#2B6B8A"
                  strokeWidth="1.5"
                  strokeOpacity="0.52"
                  strokeDasharray="7 7"
                  markerEnd="url(#pranaArrow)"
                  className="animate-energy-flow-slow"
                />
                {/* Eastern Solar Prana Streamline (E -> Center -> W) */}
                <path
                  d={`M ${cx + rayR * 0.58} ${cy - rayR * 0.2} Q ${cx + 18} ${cy + 14} ${cx - rayR * 0.46} ${cy + rayR * 0.16}`}
                  fill="none"
                  stroke="#9E533B"
                  strokeWidth="1.5"
                  strokeOpacity="0.58"
                  strokeDasharray="7 7"
                  markerEnd="url(#pranaArrow)"
                  className="animate-energy-flow"
                />
              </g>
            )}

            {/* 45-Devta Padavinyasa 9x9 Grid & 9 Marma Points Overlay */}
            {layers.devta45 && padavinyasaReport && (
              <g data-overlay="devta-45-padavinyasa">
                {padavinyasaReport.cells.map((cell) => {
                  const cellW = (bounds.width / 9) * pxPerFt;
                  const cellH = (bounds.height / 9) * pxPerFt;
                  const cellX = tx(bounds.minX + (bounds.width * cell.col) / 9);
                  const cellY = ty(bounds.minY + (bounds.height * cell.row) / 9);
                  const fill =
                    cell.status === 'strained'
                      ? '#B42318'
                      : cell.status === 'harmonious'
                        ? '#9E533B'
                        : '#9E533B';
                  return (
                    <g
                      key={`devta_${cell.row}_${cell.col}`}
                      onMouseEnter={() =>
                        setHoveredDevta({
                          name: cell.sanskritName,
                          sanskrit: cell.code,
                          zone: cell.element,
                          quality: cell.attribute,
                          status: cell.status,
                        })
                      }
                      onMouseLeave={() => setHoveredDevta(null)}
                    >
                      <rect
                        x={cellX}
                        y={cellY}
                        width={cellW}
                        height={cellH}
                        fill={fill}
                        fillOpacity={cell.ring === 'brahma' ? 0.16 : cell.status === 'strained' ? 0.15 : 0.07}
                        stroke="#9E533B"
                        strokeOpacity="0.45"
                        strokeWidth="0.7"
                      />
                      {cellW > 32 && (
                        <text
                          x={cellX + cellW / 2}
                          y={cellY + cellH / 2 + 2.5}
                          textAnchor="middle"
                          fontSize="6.2"
                          fontWeight="600"
                          fill={cell.status === 'strained' ? '#8E1C13' : '#534321'}
                          fontFamily="JetBrains Mono, monospace"
                          pointerEvents="none"
                        >
                          {cell.sanskritName.slice(0, 9)}
                        </text>
                      )}
                    </g>
                  );
                })}
                {padavinyasaReport.marmaPoints.map((mp) => {
                  const mx = tx(mp.xFt);
                  const my = ty(mp.yFt);
                  const isObs = mp.status === 'obstructed';
                  return (
                    <g key={mp.id} pointerEvents="none">
                      <circle
                        cx={mx}
                        cy={my}
                        r={isObs ? 7 : 5}
                        fill={isObs ? '#B42318' : '#C86446'}
                        fillOpacity={isObs ? 0.25 : 0.3}
                        stroke={isObs ? '#B42318' : '#7D6128'}
                        strokeWidth="1.4"
                      />
                      <circle cx={mx} cy={my} r="2.2" fill={isObs ? '#B42318' : '#7D6128'} />
                      <text
                        x={mx}
                        y={my - 8}
                        textAnchor="middle"
                        fontSize="6.5"
                        fontWeight="700"
                        fill={isObs ? '#8E1C13' : '#614A1A'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {mp.label.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Interactive MEP, Plumbing, Electrical & Structural Beam Layer */}
            {layers.mepLayer && (floor.mepElements || []).length > 0 && (
              <g data-overlay="mep-structural-layer">
                {(floor.mepElements || []).map((mep) => {
                  const mx = tx(mep.x);
                  const my = ty(mep.y);
                  const mw = Math.max(10, mep.width * pxPerFt);
                  const md = Math.max(10, mep.height * pxPerFt);
                  const palette: Record<MepElementKind, { fill: string; stroke: string; tag: string }> = {
                    structural_column: { fill: '#2B302D', stroke: '#161210', tag: 'COL' },
                    overhead_beam: { fill: '#B4690E', stroke: '#8E530B', tag: 'BEAM' },
                    plumbing_riser: { fill: '#1D6A96', stroke: '#134A6B', tag: 'PLM' },
                    drainage_line: { fill: '#3B6E8C', stroke: '#23475C', tag: 'DRN' },
                    electrical_panel: { fill: '#B42318', stroke: '#7D170F', tag: 'DB' },
                    inverter_solar: { fill: '#C86446', stroke: '#8B6D2C', tag: 'INV' },
                    water_sump: { fill: '#1B6E8A', stroke: '#10495C', tag: 'SUMP' },
                    overhead_tank: { fill: '#2563EB', stroke: '#1E40AF', tag: 'OHT' },
                    hvac_outdoor: { fill: '#9E533B', stroke: '#114A31', tag: 'HVAC' },
                  };
                  const style = palette[mep.kind];
                  return (
                    <g
                      key={mep.id}
                      onClick={(e) => {
                        if (isAfterPreview) return;
                        if (draftTool === 'place_mep') {
                          e.stopPropagation();
                          void handleRemoveMep(mep.id);
                        }
                      }}
                      className={draftTool === 'place_mep' ? 'cursor-pointer' : undefined}
                    >
                      <title>{`${mep.label} (${mep.width}×${mep.height} ft) — Click in MEP mode to remove`}</title>
                      <rect
                        x={mx}
                        y={my}
                        width={mw}
                        height={md}
                        rx="2"
                        fill={style.fill}
                        fillOpacity={mep.kind === 'overhead_beam' ? 0.28 : 0.78}
                        stroke={style.stroke}
                        strokeWidth={mep.kind === 'overhead_beam' ? 1.8 : 1.3}
                        strokeDasharray={mep.kind === 'overhead_beam' ? '6 3' : undefined}
                      />
                      {mep.kind === 'structural_column' && (
                        <>
                          <line x1={mx} y1={my} x2={mx + mw} y2={my + md} stroke="#DF8565" strokeWidth="1" />
                          <line x1={mx + mw} y1={my} x2={mx} y2={my + md} stroke="#DF8565" strokeWidth="1" />
                        </>
                      )}
                      <text
                        x={mx + mw / 2}
                        y={my + md / 2 + 2.5}
                        textAnchor="middle"
                        fontSize="6.5"
                        fontWeight="700"
                        fill={mep.kind === 'overhead_beam' ? '#6D3E07' : '#FFFFFF'}
                        fontFamily="JetBrains Mono, monospace"
                        pointerEvents="none"
                      >
                        {style.tag}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Interactive Rubber-Band New Room Drafting Preview */}
            {!isAfterPreview && drawDraft && (() => {
              const rx = Math.min(drawDraft.startX, drawDraft.curX);
              const ry = Math.min(drawDraft.startY, drawDraft.curY);
              const rw = Math.abs(drawDraft.curX - drawDraft.startX);
              const rh = Math.abs(drawDraft.curY - drawDraft.startY);
              return (
                <g pointerEvents="none">
                  <rect
                    x={tx(rx)}
                    y={ty(ry)}
                    width={rw * pxPerFt}
                    height={rh * pxPerFt}
                    fill="#C86446"
                    fillOpacity="0.18"
                    stroke="#A64E35"
                    strokeWidth="2"
                    strokeDasharray="6 3"
                  />
                  <text
                    x={tx(rx + rw / 2)}
                    y={ty(ry + rh / 2)}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#A64E35"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rw.toFixed(1)} × {rh.toFixed(1)} ft
                  </text>
                </g>
              );
            })()}

            {/* Live Polygon Room Trace Preview */}
            {!isAfterPreview && draftTool === 'draw_poly_room' && polyDraftPts.length >= 1 && (
              <g pointerEvents="none">
                {polyDraftPts.length >= 3 && (
                  <polygon
                    points={polyDraftPts.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ')}
                    fill="#C86446"
                    fillOpacity="0.16"
                    stroke="#A64E35"
                    strokeWidth="1.8"
                    strokeDasharray="5 3"
                  />
                )}
                {polyDraftPts.length >= 2 && (
                  <polyline
                    points={polyDraftPts.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ')}
                    fill="none"
                    stroke="#A64E35"
                    strokeWidth="2"
                  />
                )}
                {polyDraftPts.map((p, idx) => (
                  <circle
                    key={`poly_pt_${idx}`}
                    cx={tx(p.x)}
                    cy={ty(p.y)}
                    r={idx === 0 ? 5.5 : 3.8}
                    fill={idx === 0 ? '#C86446' : '#A64E35'}
                    stroke="#FFFFFF"
                    strokeWidth="1.3"
                  />
                ))}
              </g>
            )}

            {/* 2-Point Known-Dimension Blueprint Scale Calibration Overlay */}
            {!isAfterPreview && calibrateScaleMode && calibratePts.length >= 1 && (
              <g pointerEvents="none">
                {calibratePts.length === 2 && (() => {
                  const [a, b] = calibratePts;
                  const dist = Math.hypot(b.x - a.x, b.y - a.y);
                  return (
                    <>
                      <line
                        x1={tx(a.x)}
                        y1={ty(a.y)}
                        x2={tx(b.x)}
                        y2={ty(b.y)}
                        stroke="#B42318"
                        strokeWidth="2.4"
                        strokeDasharray="6 3"
                      />
                      <rect
                        x={(tx(a.x) + tx(b.x)) / 2 - 42}
                        y={(ty(a.y) + ty(b.y)) / 2 - 18}
                        width="84"
                        height="16"
                        rx="3"
                        fill="#161210"
                      />
                      <text
                        x={(tx(a.x) + tx(b.x)) / 2}
                        y={(ty(a.y) + ty(b.y)) / 2 - 7}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill="#DF8565"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Span {dist.toFixed(1)} ft
                      </text>
                    </>
                  );
                })()}
                {calibratePts.map((pt, idx) => (
                  <g key={`cal_pt_${idx}`}>
                    <circle
                      cx={tx(pt.x)}
                      cy={ty(pt.y)}
                      r="5.5"
                      fill="#B42318"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <text
                      x={tx(pt.x) + 8}
                      y={ty(pt.y) - 6}
                      fontSize="9"
                      fontWeight="700"
                      fill="#B42318"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {idx === 0 ? 'PT A' : 'PT B'}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* Brahmasthan 9-pada Core Overlay */}
            {layers.brahmasthan && (
              <g pointerEvents="none">
                <rect
                  x={tx(brahma.minX)}
                  y={ty(brahma.minY)}
                  width={brahma.width * pxPerFt}
                  height={brahma.height * pxPerFt}
                  fill="#9E533B"
                  fillOpacity="0.11"
                  stroke="#9E533B"
                  strokeWidth="1.5"
                  strokeDasharray="6 3"
                />
                {/* Concentric architectural lotus drafting rings */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={Math.min(brahma.width, brahma.height) * pxPerFt * 0.38}
                  fill="none"
                  stroke="#9E533B"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  className="animate-blueprint-draw"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={Math.min(brahma.width, brahma.height) * pxPerFt * 0.22}
                  fill="none"
                  stroke="#A64E35"
                  strokeOpacity="0.32"
                  strokeWidth="0.9"
                  strokeDasharray="3 3"
                />
                <circle cx={cx} cy={cy} r="3.5" fill="#9E533B" />
                <text
                  x={cx}
                  y={ty(brahma.minY) + 13}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fill="#7D6128"
                  fontFamily="JetBrains Mono, monospace"
                >
                  BRAHMASTHAN CORE
                </text>
              </g>
            )}

            {/* Interactive CAD Discipline Markers (HVAC, Electrical, Plumbing, Structural) */}
            {effectiveCadLayers
              .filter(
                (l) =>
                  l.visible &&
                  (l.category === 'hvac' || l.category === 'electrical' || l.category === 'plumbing')
              )
              .map((lyr, idx) => {
                const zoneDegMap: Record<Direction8, number> = {
                  N: 0,
                  NE: 45,
                  E: 90,
                  SE: 135,
                  S: 180,
                  SW: 225,
                  W: 270,
                  NW: 315,
                  CENTER: 0,
                };
                const zone = lyr.dominantZone || 'SE';
                const angleRad = (((zoneDegMap[zone] + project.northAngleDeg) - 90) * Math.PI) / 180;
                const distRatio = zone === 'CENTER' ? 0 : 0.36;
                const offsetSpread = (idx % 3 - 1) * 18;
                const mx = cx + bounds.width * pxPerFt * distRatio * Math.cos(angleRad) + offsetSpread;
                const my = cy + bounds.height * pxPerFt * distRatio * Math.sin(angleRad);
                const shortTag =
                  lyr.category === 'hvac' ? 'HVAC' : lyr.category === 'electrical' ? 'ELEC' : 'PLMB';
                return (
                  <g key={`cad_mep_${lyr.name}`} pointerEvents="none">
                    <rect
                      x={mx - 22}
                      y={my - 9}
                      width="44"
                      height="18"
                      rx="3"
                      fill="#FFFFFF"
                      fillOpacity="0.93"
                      stroke={lyr.color}
                      strokeWidth="1.4"
                    />
                    <text
                      x={mx}
                      y={my + 3}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="700"
                      fill={lyr.color}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {shortTag} {Math.round(lyr.vastuWeight * 100)}%
                    </text>
                  </g>
                );
              })}

            {/* Persistent or Draft On-Canvas North Direction Marker */}
            {(northAnchorDraft || floor.northMarker) && (() => {
              const pt = northAnchorDraft || floor.northMarker!;
              const nmx = tx(pt.x);
              const nmy = ty(pt.y);
              const nRad = ((project.northAngleDeg - 90) * Math.PI) / 180;
              return (
                <g pointerEvents="none">
                  <circle
                    cx={nmx}
                    cy={nmy}
                    r="18"
                    fill="#FFFFFF"
                    fillOpacity="0.94"
                    stroke={northAnchorDraft ? '#B42318' : '#A64E35'}
                    strokeWidth="1.6"
                    strokeDasharray={northAnchorDraft ? '4 2' : undefined}
                  />
                  <g transform={`translate(${nmx}, ${nmy}) rotate(${project.northAngleDeg})`}>
                    <polygon points="0,-16 5,4 0,0 -5,4" fill="#B42318" />
                    <polygon points="0,12 4,3 0,6 -4,3" fill="#9E533B" />
                  </g>
                  <text
                    x={nmx + Math.cos(nRad) * 26}
                    y={nmy + Math.sin(nRad) * 26 + 3}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="700"
                    fill="#B42318"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    N {project.northAngleDeg}°
                  </text>
                </g>
              );
            })()}

            {/* Interactive Multi-Point Polyline & Polygon Area Ruler */}
            {measurePts.length >= 1 && (
              <g pointerEvents="none">
                {measurePts.length >= 3 && (
                  <polygon
                    points={measurePts.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ')}
                    fill="rgba(27, 110, 74, 0.12)"
                    stroke="#9E533B"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                )}
                {measurePts.length >= 2 &&
                  measurePts.slice(1).map((p, i) => {
                    const prev = measurePts[i];
                    const segDist = Math.hypot(p.x - prev.x, p.y - prev.y);
                    return (
                      <g key={`mseg_${i}`}>
                        <line
                          x1={tx(prev.x)}
                          y1={ty(prev.y)}
                          x2={tx(p.x)}
                          y2={ty(p.y)}
                          stroke="#A64E35"
                          strokeWidth="2"
                        />
                        <text
                          x={(tx(prev.x) + tx(p.x)) / 2}
                          y={(ty(prev.y) + ty(p.y)) / 2 - 7}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill="#A64E35"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {segDist.toFixed(1)} ft
                        </text>
                      </g>
                    );
                  })}
                {measurePts.map((p, idx) => (
                  <circle
                    key={`mpt_${idx}`}
                    cx={tx(p.x)}
                    cy={ty(p.y)}
                    r="4"
                    fill={idx === 0 ? '#9E533B' : '#A64E35'}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                ))}
              </g>
            )}
            {/* Authentic Architectural Walls (9" Exterior Load-Bearing, 6" Inner Structural, 4.5" Thin Partitions, Zero-Demolition Lightweight Gypsum — Click to Edit Thickness/Delete) */}
            {resolvedArch.walls.length > 0 && (
              <g data-structural-walls="true">
                {resolvedArch.walls.map((w) => {
                  const isLightweight = w.wallKind === 'lightweight_gypsum';
                  const isExterior = w.wallKind === 'exterior_load_bearing';
                  const effThicknessIn = w.thicknessIn || (isExterior ? 9 : isLightweight ? 4 : 6);
                  const isThinPartition = !isExterior && !isLightweight && effThicknessIn <= 4.9;
                  const isWallSel = !isAfterPreview && selectedWallId === w.id;
                  const strokeW = isExterior
                    ? Math.max(3.0, Math.min(9.5, (effThicknessIn / 12) * pxPerFt))
                    : isThinPartition
                    ? Math.max(1.6, Math.min(4.8, (effThicknessIn / 12) * pxPerFt))
                    : Math.max(2.2, Math.min(6.6, (effThicknessIn / 12) * pxPerFt));
                  return (
                    <g
                      key={w.id}
                      data-wall-node="true"
                      className={
                        !isAfterPreview && (draftTool === 'select' || draftTool === 'draw_wall')
                          ? 'cursor-pointer'
                          : undefined
                      }
                      onClick={(e) => {
                        if (isAfterPreview || (draftTool !== 'select' && draftTool !== 'draw_wall')) return;
                        e.stopPropagation();
                        setSelectedOpening(null);
                        setSelectedWallId((prev) => (prev === w.id ? null : w.id));
                      }}
                    >
                      {/* Wide transparent hit line for effortless wall picking */}
                      {!isAfterPreview && (draftTool === 'select' || draftTool === 'draw_wall') && (
                        <line
                          x1={tx(w.x1)}
                          y1={ty(w.y1)}
                          x2={tx(w.x2)}
                          y2={ty(w.y2)}
                          stroke="transparent"
                          strokeWidth={Math.max(10, strokeW + 6)}
                        />
                      )}
                      <line
                        x1={tx(w.x1)}
                        y1={ty(w.y1)}
                        x2={tx(w.x2)}
                        y2={ty(w.y2)}
                        stroke={
                          isWallSel
                            ? '#C86446'
                            : isLightweight
                            ? '#A64E35'
                            : isExterior
                            ? '#1C1917'
                            : isThinPartition
                            ? '#8C5A3C'
                            : '#334155'
                        }
                        strokeWidth={isWallSel ? strokeW + 1.8 : isLightweight ? 3.0 : strokeW}
                        strokeDasharray={isLightweight ? '6 3' : undefined}
                        strokeOpacity={isWallSel ? 1 : isLightweight ? 0.92 : isExterior ? 0.9 : isThinPartition ? 0.72 : 0.78}
                        strokeLinecap="square"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Live Rubber-Band Wall Sketch Preview */}
            {!isAfterPreview && wallDraft && (() => {
              const len = Math.hypot(wallDraft.curX - wallDraft.startX, wallDraft.curY - wallDraft.startY);
              const mx = (tx(wallDraft.startX) + tx(wallDraft.curX)) / 2;
              const my = (ty(wallDraft.startY) + ty(wallDraft.curY)) / 2;
              const strokeW = activeWallPreset === 'exterior_9' ? 6 : activeWallPreset === 'interior_6' ? 4 : 3;
              return (
                <g pointerEvents="none">
                  <line
                    x1={tx(wallDraft.startX)}
                    y1={ty(wallDraft.startY)}
                    x2={tx(wallDraft.curX)}
                    y2={ty(wallDraft.curY)}
                    stroke="#A64E35"
                    strokeWidth={strokeW}
                    strokeDasharray={activeWallPreset === 'gypsum_4' ? '6 3' : undefined}
                    strokeLinecap="square"
                  />
                  <circle cx={tx(wallDraft.startX)} cy={ty(wallDraft.startY)} r="3.5" fill="#C86446" stroke="#A64E35" strokeWidth="1.2" />
                  <circle cx={tx(wallDraft.curX)} cy={ty(wallDraft.curY)} r="3.5" fill="#C86446" stroke="#A64E35" strokeWidth="1.2" />
                  {len > 0.3 && (
                    <g>
                      <rect x={mx - 28} y={my - 18} width="56" height="14" rx="3" fill="#161210" fillOpacity="0.92" />
                      <text
                        x={mx}
                        y={my - 8.5}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill="#DF8565"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {len.toFixed(1)} ft
                      </text>
                    </g>
                  )}
                </g>
              );
            })()}

            {/* Magnetic Wall Alignment Snap Guides */}
            {!isAfterPreview && snapGuides && (
              <g pointerEvents="none">
                {snapGuides.x !== undefined && (
                  <line
                    x1={tx(snapGuides.x)}
                    y1={ty(bounds.minY) - 24}
                    x2={tx(snapGuides.x)}
                    y2={ty(bounds.maxY) + 24}
                    stroke="#C86446"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                )}
                {snapGuides.y !== undefined && (
                  <line
                    x1={tx(bounds.minX) - 24}
                    y1={ty(snapGuides.y)}
                    x2={tx(bounds.maxX) + 24}
                    y2={ty(snapGuides.y)}
                    stroke="#C86446"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                )}
              </g>
            )}

            {/* Structural Wet / Lift / Stair Shafts (Crossed Architectural Box) */}
            {resolvedArch.shafts.length > 0 && (
              <g data-structural-shafts="true" pointerEvents="none">
                {resolvedArch.shafts.map((sh) => {
                  const sx = tx(sh.x);
                  const sy = ty(sh.y);
                  const sw = Math.max(8, sh.widthFt * pxPerFt);
                  const shPx = Math.max(8, sh.depthFt * pxPerFt);
                  return (
                    <g key={sh.id}>
                      <rect
                        x={sx}
                        y={sy}
                        width={sw}
                        height={shPx}
                        fill="#E2E8F0"
                        fillOpacity="0.28"
                        stroke="#475569"
                        strokeWidth="1.2"
                        strokeDasharray="4 2"
                      />
                      <line x1={sx} y1={sy} x2={sx + sw} y2={sy + shPx} stroke="#64748B" strokeWidth="0.7" strokeOpacity="0.55" />
                      <line x1={sx + sw} y1={sy} x2={sx} y2={sy + shPx} stroke="#64748B" strokeWidth="0.7" strokeOpacity="0.55" />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Structural RCC Columns (Hatched Slate Pillars — Click to Toggle Lock) */}
            {resolvedArch.columns.length > 0 && (
              <g data-structural-columns="true">
                {resolvedArch.columns.map((col) => {
                  const cw = Math.max(7, col.widthFt * pxPerFt);
                  const cd = Math.max(7, col.depthFt * pxPerFt);
                  const cxCol = tx(col.x);
                  const cyCol = ty(col.y);
                  return (
                    <g
                      key={col.id}
                      className={isAfterPreview ? undefined : 'cursor-pointer'}
                      onClick={(e) => {
                        if (isAfterPreview) return;
                        e.stopPropagation();
                        void handleToggleColumnLock(col.id);
                      }}
                    >
                      <title>{`${col.code} (${col.widthFt}×${col.depthFt} ft) — ${col.isLocked ? 'Locked RCC Structural Column' : 'Unlocked Column'} (Click to toggle lock)`}</title>
                      {col.shape === 'circle' ? (
                        <circle
                          cx={cxCol}
                          cy={cyCol}
                          r={Math.max(4.5, Math.max(cw, cd) / 2)}
                          fill={col.isLocked ? '#334155' : '#64748B'}
                          stroke={col.isLocked ? '#0F172A' : '#94A3B8'}
                          strokeWidth="1.3"
                        />
                      ) : (
                        <>
                          <rect
                            x={cxCol - cw / 2}
                            y={cyCol - cd / 2}
                            width={cw}
                            height={cd}
                            fill={col.isLocked ? '#334155' : '#64748B'}
                            stroke={col.isLocked ? '#0F172A' : '#94A3B8'}
                            strokeWidth="1.3"
                          />
                          <line
                            x1={cxCol - cw / 2}
                            y1={cyCol - cd / 2}
                            x2={cxCol + cw / 2}
                            y2={cyCol + cd / 2}
                            stroke="#E2E8F0"
                            strokeWidth="0.8"
                          />
                          <line
                            x1={cxCol + cw / 2}
                            y1={cyCol - cd / 2}
                            x2={cxCol - cw / 2}
                            y2={cyCol + cd / 2}
                            stroke="#E2E8F0"
                            strokeWidth="0.8"
                          />
                        </>
                      )}
                      <text
                        x={cxCol + cw / 2 + 3}
                        y={cyCol + 2.5}
                        fontSize="7"
                        fontWeight="700"
                        fill="#0F172A"
                        fontFamily="JetBrains Mono, monospace"
                        pointerEvents="none"
                      >
                        {col.code}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
            {/* Direct CAD 8-Point Room Resize Handles & Polygon Vertex Handles (Top Z-Order) */}
            {!isAfterPreview && draftTool === 'select' && selectedRoomId && !measureMode && !northPlaceMode && (() => {
              const selRm = floor.rooms.find((r) => r.id === selectedRoomId);
              if (!selRm) return null;
              const isResizing = resizingRoom?.roomId === selRm.id;
              const isDragRm = draggingRoom?.roomId === selRm.id;
              if (isDragRm) return null;

              if (polygonEditRoomId === selRm.id || (selRm.polygon && selRm.polygon.length >= 3)) {
                const polyPts = getRoomPolygonPoints(selRm);
                return (
                  <g data-resize-handle="true" data-cad-grip="true">
                    {/* Edge Midpoint '+' Insert Handles */}
                    {polygonEditRoomId === selRm.id && polyPts.map((pt, idx) => {
                      const next = polyPts[(idx + 1) % polyPts.length];
                      const mx = tx((pt.x + next.x) / 2);
                      const my = ty((pt.y + next.y) / 2);
                      return (
                        <g
                          key={`mid_${selRm.id}_${idx}`}
                          className="cursor-pointer"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            handleInsertMidpointVertex(selRm.id, idx);
                          }}
                        >
                          <circle cx={mx} cy={my} r="5.5" fill="#A64E35" fillOpacity="0.92" stroke="#DF8565" strokeWidth="1" />
                          <text x={mx} y={my + 2.8} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#FBF7F2" pointerEvents="none">+</text>
                        </g>
                      );
                    })}
                    {/* Draggable Corner Vertices */}
                    {polyPts.map((pt, idx) => {
                      const activeV = draggingVertex?.roomId === selRm.id && draggingVertex.vertexIdx === idx;
                      const isVtxSelected = polygonEditRoomId === selRm.id && selectedVertexIdx === idx;
                      const vx = tx(activeV ? draggingVertex.curX : pt.x);
                      const vy = ty(activeV ? draggingVertex.curY : pt.y);
                      return (
                        <g key={`vtx_${selRm.id}_${idx}`}>
                          <circle
                            data-resize-handle="true"
                            data-cad-grip="true"
                            cx={vx}
                            cy={vy}
                            r={isVtxSelected ? 6.5 : 5}
                            fill={isVtxSelected ? '#DF8565' : '#FFFFFF'}
                            stroke={isVtxSelected ? '#161210' : '#A64E35'}
                            strokeWidth="2"
                            className="cursor-grab"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedVertexIdx(idx);
                              setDraggingVertex({
                                roomId: selRm.id,
                                vertexIdx: idx,
                                curX: pt.x,
                                curY: pt.y,
                                moved: false,
                              });
                            }}
                          />
                          {isVtxSelected && (
                            <text x={vx + 9} y={vy - 6} fontSize="7.5" fontWeight="700" fill="#161210" fontFamily="JetBrains Mono, monospace" pointerEvents="none">
                              V{idx + 1}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              }

              const curX = isResizing ? resizingRoom.curX : selRm.x;
              const curY = isResizing ? resizingRoom.curY : selRm.y;
              const curW = isResizing ? resizingRoom.curW : selRm.width;
              const curH = isResizing ? resizingRoom.curH : selRm.height;
              const rx = tx(curX);
              const ry = ty(curY);
              const rw = curW * pxPerFt;
              const rh = curH * pxPerFt;

              const handles: Array<{
                id: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
                cx: number;
                cy: number;
                cursor: string;
              }> = [
                { id: 'nw', cx: rx, cy: ry, cursor: 'cursor-nwse-resize' },
                { id: 'n', cx: rx + rw / 2, cy: ry, cursor: 'cursor-ns-resize' },
                { id: 'ne', cx: rx + rw, cy: ry, cursor: 'cursor-nesw-resize' },
                { id: 'e', cx: rx + rw, cy: ry + rh / 2, cursor: 'cursor-ew-resize' },
                { id: 'se', cx: rx + rw, cy: ry + rh, cursor: 'cursor-nwse-resize' },
                { id: 's', cx: rx + rw / 2, cy: ry + rh, cursor: 'cursor-ns-resize' },
                { id: 'sw', cx: rx, cy: ry + rh, cursor: 'cursor-nesw-resize' },
                { id: 'w', cx: rx, cy: ry + rh / 2, cursor: 'cursor-ew-resize' },
              ];

              return (
                <g data-resize-handle="true">
                  {handles.map((h) => (
                    <rect
                      key={h.id}
                      data-resize-handle="true"
                      x={h.cx - 4.2}
                      y={h.cy - 4.2}
                      width="8.4"
                      height="8.4"
                      rx="1.5"
                      fill="#FFFFFF"
                      stroke="#A64E35"
                      strokeWidth="1.8"
                      className={h.cursor}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setResizingRoom({
                          roomId: selRm.id,
                          handle: h.id,
                          origX: selRm.x,
                          origY: selRm.y,
                          origW: selRm.width,
                          origH: selRm.height,
                          curX: selRm.x,
                          curY: selRm.y,
                          curW: selRm.width,
                          curH: selRm.height,
                          moved: false,
                        });
                      }}
                    />
                  ))}
                  {isResizing && (
                    <g pointerEvents="none">
                      <rect
                        x={rx + rw / 2 - 42}
                        y={ry - 22}
                        width="84"
                        height="16"
                        rx="3"
                        fill="#161210"
                        fillOpacity="0.94"
                      />
                      <text
                        x={rx + rw / 2}
                        y={ry - 11}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill="#DF8565"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {curW.toFixed(1)} × {curH.toFixed(1)} ft
                      </text>
                    </g>
                  )}
                </g>
              );
            })()}

            {/* PARAMETRIC CURVED ARC WALLS (3-point arc geometry with interactive P1/PM/P2 drag grips) */}
            {(floor.walls || []).filter((w) => Boolean(w.arcMid)).map((cw) => {
              const liveCw: StructuralWallEntity =
                draggingGrip &&
                (draggingGrip.kind === 'wall_p1' || draggingGrip.kind === 'wall_p2' || draggingGrip.kind === 'wall_mid') &&
                draggingGrip.wallId === cw.id
                  ? {
                      ...cw,
                      x1: draggingGrip.kind === 'wall_p1' ? draggingGrip.curPt.x : cw.x1,
                      y1: draggingGrip.kind === 'wall_p1' ? draggingGrip.curPt.y : cw.y1,
                      x2: draggingGrip.kind === 'wall_p2' ? draggingGrip.curPt.x : cw.x2,
                      y2: draggingGrip.kind === 'wall_p2' ? draggingGrip.curPt.y : cw.y2,
                      arcMid: draggingGrip.kind === 'wall_mid' ? draggingGrip.curPt : cw.arcMid,
                    }
                  : cw;
              const isWallSel = selectedWallId === cw.id || multiSel.wallIds.includes(cw.id);
              const polyD = buildWallSvgPath(liveCw, floor.walls || []);
              const { points, lengthFt } = tessellateArcWall(liveCw, 20);
              const midPt = points[Math.floor(points.length / 2)] || { x: liveCw.x1, y: liveCw.y1 };
              return (
                <g
                  key={`arc_${cw.id}`}
                  data-wall-node="true"
                  onClick={(e) => {
                    if (isAfterPreview || draftTool !== 'select') return;
                    e.stopPropagation();
                    setSelectedWallId(cw.id);
                  }}
                >
                  <path
                    d={polyD}
                    fill={isWallSel ? '#A64E35' : '#343D37'}
                    fillOpacity="0.9"
                    stroke={isWallSel ? '#C86446' : '#161210'}
                    strokeWidth={isWallSel ? '1.3' : '0.9'}
                    transform={`translate(${tx(0)}, ${ty(0)}) scale(${pxPerFt})`}
                    className={draftTool === 'select' ? 'cursor-pointer' : undefined}
                  />
                  <text
                    x={tx(midPt.x)}
                    y={ty(midPt.y) - 8}
                    textAnchor="middle"
                    fontSize="7.5"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#A64E35"
                    fontWeight="600"
                    pointerEvents="none"
                  >
                    ARC {lengthFt.toFixed(1)}′
                  </text>
                  {!isAfterPreview && draftTool === 'select' && (
                    <g data-cad-grip="true">
                      {/* Start Grip P1 */}
                      <circle
                        cx={tx(liveCw.x1)}
                        cy={ty(liveCw.y1)}
                        r="4.5"
                        fill="#FFFFFF"
                        stroke="#A64E35"
                        strokeWidth="1.8"
                        className="cursor-move"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedWallId(cw.id);
                          setDraggingGrip({ kind: 'wall_p1', wallId: cw.id, curPt: { x: cw.x1, y: cw.y1 }, moved: false });
                        }}
                      />
                      {/* End Grip P2 */}
                      <circle
                        cx={tx(liveCw.x2)}
                        cy={ty(liveCw.y2)}
                        r="4.5"
                        fill="#FFFFFF"
                        stroke="#A64E35"
                        strokeWidth="1.8"
                        className="cursor-move"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedWallId(cw.id);
                          setDraggingGrip({ kind: 'wall_p2', wallId: cw.id, curPt: { x: cw.x2, y: cw.y2 }, moved: false });
                        }}
                      />
                      {/* Arc Midpoint Brass Diamond Grip */}
                      {liveCw.arcMid && (
                        <rect
                          x={tx(liveCw.arcMid.x) - 4.5}
                          y={ty(liveCw.arcMid.y) - 4.5}
                          width="9"
                          height="9"
                          fill="#DF8565"
                          stroke="#161210"
                          strokeWidth="1.6"
                          transform={`rotate(45 ${tx(liveCw.arcMid.x)} ${ty(liveCw.arcMid.y)})`}
                          className="cursor-grab"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelectedWallId(cw.id);
                            setDraggingGrip({ kind: 'wall_mid', wallId: cw.id, curPt: liveCw.arcMid!, moved: false });
                          }}
                        />
                      )}
                    </g>
                  )}
                </g>
              );
            })}

            {/* LIVE 3-POINT ARC WALL DRAFT GHOST */}
            {!isAfterPreview && draftTool === 'draw_arc_wall' && arcDraftPts.length > 0 && (
              <g pointerEvents="none">
                {arcDraftPts.map((pt, i) => (
                  <g key={`arc_pt_${i}`}>
                    <circle cx={tx(pt.x)} cy={ty(pt.y)} r="4.5" fill="#DF8565" stroke="#161210" strokeWidth="1.2" />
                    <text x={tx(pt.x) + 7} y={ty(pt.y) - 5} fontSize="8" fill="#161210" fontFamily="monospace">
                      P{i + 1}
                    </text>
                  </g>
                ))}
                {arcDraftPts.length === 2 && cursorHud && (() => {
                  const previewD = tessellateArcWall({
                    id: 'ghost',
                    x1: arcDraftPts[0].x,
                    y1: arcDraftPts[0].y,
                    x2: cursorHud.x,
                    y2: cursorHud.y,
                    arcMid: arcDraftPts[1],
                    thicknessIn: 6,
                    wallKind: 'interior_partition',
                    isLocked: false,
                  }, 18).points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${tx(p.x)} ${ty(p.y)}`).join(' ');
                  return (
                    <path d={previewD} fill="none" stroke="#9E533B" strokeWidth="3.5" strokeDasharray="6 3" />
                  );
                })()}
              </g>
            )}

            {/* PARAMETRIC STAIRCASES (Draggable body + brass corner rotate handle) */}
            {(floor.staircases || []).map((st) => {
              const spec = computeStaircaseSpec(st);
              const isMoveSt = draggingGrip?.kind === 'stair_move' && draggingGrip.stairId === st.id;
              const isRotSt = draggingGrip?.kind === 'stair_rotate' && draggingGrip.stairId === st.id;
              const liveX = isMoveSt ? draggingGrip.curX : st.x;
              const liveY = isMoveSt ? draggingGrip.curY : st.y;
              const liveDeg = isRotSt ? draggingGrip.curDeg : st.rotationDeg || 0;
              const isStMulti = multiSel.stairIds.includes(st.id);
              const sx = tx(liveX);
              const sy = ty(liveY);
              const sw = spec.footprintWidthFt * pxPerFt;
              const sh = spec.footprintDepthFt * pxPerFt;
              const cxFt = liveX + spec.footprintWidthFt / 2;
              const cyFt = liveY + spec.footprintDepthFt / 2;
              const treadLines = Math.min(12, Math.max(4, spec.treadCount));
              return (
                <g
                  key={st.id}
                  data-cad-grip="true"
                  transform={`rotate(${liveDeg} ${sx + sw / 2} ${sy + sh / 2})`}
                  className={!isAfterPreview && draftTool === 'select' ? 'cursor-move' : undefined}
                  onMouseDown={(e) => {
                    if (isAfterPreview || draftTool !== 'select') return;
                    e.stopPropagation();
                    const pt = clientToPlanFt(e.clientX, e.clientY, primarySvgRef.current);
                    setDraggingGrip({
                      kind: 'stair_move',
                      stairId: st.id,
                      origX: st.x,
                      origY: st.y,
                      startPt: pt,
                      curX: st.x,
                      curY: st.y,
                      moved: false,
                    });
                  }}
                >
                  <rect
                    x={sx}
                    y={sy}
                    width={sw}
                    height={sh}
                    fill="#F2ECE0"
                    stroke={isStMulti ? '#C86446' : st.turnDir === 'clockwise' ? '#A64E35' : '#B45309'}
                    strokeWidth={isStMulti ? '2.4' : '1.5'}
                    strokeDasharray={isStMulti ? '5 3' : undefined}
                    rx="2"
                  />
                  {st.kind === 'spiral' ? (
                    <>
                      <circle cx={sx + sw / 2} cy={sy + sh / 2} r={Math.min(sw, sh) * 0.48} fill="#F2ECE0" stroke="#A64E35" strokeWidth="1.3" />
                      {Array.from({ length: 12 }).map((_, i) => {
                        const a = (i / 12) * Math.PI * 2;
                        return (
                          <line
                            key={i}
                            x1={sx + sw / 2}
                            y1={sy + sh / 2}
                            x2={sx + sw / 2 + Math.cos(a) * Math.min(sw, sh) * 0.46}
                            y2={sy + sh / 2 + Math.sin(a) * Math.min(sw, sh) * 0.46}
                            stroke="#5C6760"
                            strokeWidth="0.9"
                          />
                        );
                      })}
                      <circle cx={sx + sw / 2} cy={sy + sh / 2} r="4" fill="#B08D44" />
                    </>
                  ) : (
                    Array.from({ length: treadLines }).map((_, i) => (
                      <line
                        key={i}
                        x1={sx + (sw * (i + 1)) / (treadLines + 1)}
                        y1={sy + 2}
                        x2={sx + (sw * (i + 1)) / (treadLines + 1)}
                        y2={sy + sh - 2}
                        stroke="#6C756F"
                        strokeWidth="0.9"
                        pointerEvents="none"
                      />
                    ))
                  )}
                  <text
                    x={sx + sw / 2}
                    y={sy + sh / 2 + 3}
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight="700"
                    fill="#161210"
                    fontFamily="JetBrains Mono, monospace"
                    pointerEvents="none"
                  >
                    UP · {st.turnDir === 'clockwise' ? 'CW' : 'CCW'} ({spec.riserCount}R)
                  </text>
                  {!isAfterPreview && draftTool === 'select' && (
                    <g data-cad-grip="true">
                      <line x1={sx + sw / 2} y1={sy} x2={sx + sw / 2} y2={sy - 14} stroke="#9E533B" strokeWidth="1.1" />
                      <circle
                        cx={sx + sw / 2}
                        cy={sy - 14}
                        r="4.5"
                        fill="#DF8565"
                        stroke="#161210"
                        strokeWidth="1.4"
                        className="cursor-grab"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setDraggingGrip({
                            kind: 'stair_rotate',
                            stairId: st.id,
                            cx: cxFt,
                            cy: cyFt,
                            curDeg: st.rotationDeg || 0,
                            moved: false,
                          });
                        }}
                      />
                    </g>
                  )}
                </g>
              );
            })}

            {/* CUSTOM SHAPED FURNITURE OVERLAY ACCENTS (Rounded / L / Circle / Polygon) */}
            {layers.furniture &&
              floor.rooms.map((rm) =>
                (rm.furniture || [])
                  .filter((f) => f.shape && f.shape !== 'rect')
                  .map((f) => {
                    const fx = tx(rm.x + f.x);
                    const fy = ty(rm.y + f.y);
                    const fw = f.width * pxPerFt;
                    const fd = f.depth * pxPerFt;
                    const fillCol = f.colorHex || '#8E623A';
                    return (
                      <g key={`cshape_${f.id}`} pointerEvents="none" transform={`rotate(${f.rotationDeg || 0} ${fx + fw / 2} ${fy + fd / 2})`}>
                        {f.shape === 'circle' ? (
                          <ellipse cx={fx + fw / 2} cy={fy + fd / 2} rx={fw / 2} ry={fd / 2} fill={fillCol} fillOpacity="0.65" stroke="#A64E35" strokeWidth="1.2" />
                        ) : f.shape === 'l_shape' ? (
                          <path d={`M ${fx} ${fy} H ${fx + fw} V ${fy + fd * 0.45} H ${fx + fw * 0.42} V ${fy + fd} H ${fx} Z`} fill={fillCol} fillOpacity="0.65" stroke="#A64E35" strokeWidth="1.2" />
                        ) : (
                          <rect x={fx} y={fy} width={fw} height={fd} rx={Math.min(8, fw * 0.2)} fill={fillCol} fillOpacity="0.6" stroke="#A64E35" strokeWidth="1.1" />
                        )}
                      </g>
                    );
                  })
              )}

            {/* CALLOUT LEADERS */}
            {(floor.callouts || []).map((call) => {
              const ax = tx(call.anchor.x);
              const ay = ty(call.anchor.y);
              const ex = tx(call.elbow.x);
              const ey = ty(call.elbow.y);
              return (
                <g key={call.id} pointerEvents="none">
                  <circle cx={ax} cy={ay} r="3" fill="#9E533B" />
                  <polyline points={`${ax},${ay} ${ex},${ey} ${ex + 18},${ey}`} fill="none" stroke="#161210" strokeWidth="1.1" />
                  <rect x={ex + 20} y={ey - 10} width={Math.max(58, call.text.length * 4.9 + 12)} height="18" rx="2" fill="#161210" fillOpacity="0.92" />
                  <text x={ex + 26} y={ey + 2} fontSize="7.5" fill="#F7F2EC" fontFamily="JetBrains Mono, monospace">
                    {call.text.slice(0, 30)}
                  </text>
                </g>
              );
            })}

            {/* AUTO SMART DIMENSION CHAINS */}
            {smartDimChains.map((chain) =>
              chain.axis === 'H' ? (
                <g key={chain.id} pointerEvents="none">
                  <line x1={tx(chain.segments[0]?.start ?? 0)} y1={ty(chain.offsetCoord)} x2={tx(chain.segments[chain.segments.length - 1]?.end ?? floor.widthFt)} y2={ty(chain.offsetCoord)} stroke="#9E533B" strokeWidth="1" />
                  {chain.segments.map((seg, i) => (
                    <g key={i}>
                      <line x1={tx(seg.start)} y1={ty(chain.offsetCoord) - 4} x2={tx(seg.start)} y2={ty(chain.offsetCoord) + 4} stroke="#9E533B" strokeWidth="1" />
                      <text x={tx((seg.start + seg.end) / 2)} y={ty(chain.offsetCoord) - 4} textAnchor="middle" fontSize="7" fill="#7C5E22" fontFamily="JetBrains Mono, monospace">
                        {seg.label}
                      </text>
                    </g>
                  ))}
                </g>
              ) : (
                <g key={chain.id} pointerEvents="none">
                  <line x1={tx(chain.offsetCoord)} y1={ty(chain.segments[0]?.start ?? 0)} x2={tx(chain.offsetCoord)} y2={ty(chain.segments[chain.segments.length - 1]?.end ?? floor.heightFt)} stroke="#9E533B" strokeWidth="1" />
                  {chain.segments.map((seg, i) => (
                    <g key={i}>
                      <line x1={tx(chain.offsetCoord) - 4} y1={ty(seg.start)} x2={tx(chain.offsetCoord) + 4} y2={ty(seg.start)} stroke="#9E533B" strokeWidth="1" />
                      <text x={tx(chain.offsetCoord) - 6} y={ty((seg.start + seg.end) / 2) + 2} textAnchor="end" fontSize="7" fill="#7C5E22" fontFamily="JetBrains Mono, monospace">
                        {seg.label}
                      </text>
                    </g>
                  ))}
                </g>
              )
            )}

            {/* LIVE CLASH & ADA CLEARANCE MARKERS */}
            {clashRailOpen &&
              clashIssues.map((iss) => (
                <g key={`pin_${iss.id}`} pointerEvents="none">
                  <circle
                    cx={tx(iss.locationFt.x)}
                    cy={ty(iss.locationFt.y)}
                    r="8"
                    fill={iss.severity === 'critical' ? '#B42318' : iss.severity === 'warning' ? '#B45309' : '#A64E35'}
                    fillOpacity="0.22"
                    stroke={iss.severity === 'critical' ? '#B42318' : iss.severity === 'warning' ? '#B45309' : '#A64E35'}
                    strokeWidth="1.4"
                  />
                  <text
                    x={tx(iss.locationFt.x)}
                    y={ty(iss.locationFt.y) + 3}
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="700"
                    fill={iss.severity === 'critical' ? '#B42318' : '#161210'}
                  >
                    !
                  </text>
                </g>
              ))}

            {/* AI TEXT-TO-CAD GHOST PREVIEW */}
            {!isAfterPreview && aiCadPreview && (
              <g pointerEvents="none">
                {aiCadPreview.actions.map((act, i) => {
                  if (act.type === 'add_wall') {
                    return <line key={i} x1={tx(act.x1)} y1={ty(act.y1)} x2={tx(act.x2)} y2={ty(act.y2)} stroke="#C86446" strokeWidth="5" strokeDasharray="8 4" />;
                  }
                  if (act.type === 'add_curved_wall') {
                    const d = tessellateArcWall({ id: 'ai', x1: act.x1, y1: act.y1, x2: act.x2, y2: act.y2, arcMid: { x: act.arcMidX, y: act.arcMidY }, thicknessIn: 6, wallKind: 'interior_partition', isLocked: false }, 18).points.map((p, k) => `${k === 0 ? 'M' : 'L'} ${tx(p.x)} ${ty(p.y)}`).join(' ');
                    return <path key={i} d={d} fill="none" stroke="#C86446" strokeWidth="5" strokeDasharray="8 4" />;
                  }
                  if (act.type === 'add_column') {
                    return <circle key={i} cx={tx(act.x)} cy={ty(act.y)} r="8" fill="#DF8565" fillOpacity="0.45" stroke="#9E533B" strokeWidth="2" strokeDasharray="4 2" />;
                  }
                  if (act.type === 'add_staircase') {
                    return <rect key={i} x={tx(act.x)} y={ty(act.y)} width={80} height={54} fill="#DF8565" fillOpacity="0.3" stroke="#9E533B" strokeWidth="2" strokeDasharray="6 3" />;
                  }
                  return null;
                })}
              </g>
            )}

            {/* LIVE WALL-HOSTED OPENING CUT SNAP PREVIEW */}
            {!isAfterPreview && draftTool === 'cut_opening' && hoverWallCut && (() => {
              const cx = tx(hoverWallCut.worldPt.x);
              const cy = ty(hoverWallCut.worldPt.y);
              const lenPx = cutOpeningWidthFt * pxPerFt;
              const isVert = hoverWallCut.angleDeg === 90;
              return (
                <g pointerEvents="none">
                  <g transform={`translate(${cx}, ${cy}) rotate(${isVert ? 90 : 0})`}>
                    <rect
                      x={-lenPx / 2}
                      y={-5}
                      width={lenPx}
                      height={10}
                      rx="1.5"
                      fill={cutOpeningKind === 'window' ? '#38BDF8' : cutOpeningKind === 'arch' ? '#DF8565' : '#A64E35'}
                      fillOpacity="0.88"
                      stroke="#FBF7F2"
                      strokeWidth="1.5"
                    />
                    <line x1={-lenPx / 2} y1={-12} x2={-lenPx / 2} y2={12} stroke="#9E533B" strokeWidth="1.2" />
                    <line x1={lenPx / 2} y1={-12} x2={lenPx / 2} y2={12} stroke="#9E533B" strokeWidth="1.2" />
                  </g>
                  <rect x={cx - 64} y={cy - 28} width="128" height="16" rx="3" fill="#161210" fillOpacity="0.95" />
                  <text x={cx} y={cy - 17} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#DF8565" fontFamily="JetBrains Mono, monospace">
                    {hoverWallCut.startDistFt.toFixed(1)}′ | {cutOpeningKind.toUpperCase()} {cutOpeningWidthFt.toFixed(1)}′ | {hoverWallCut.endDistFt.toFixed(1)}′
                  </text>
                </g>
              );
            })()}

            {/* DRAGGABLE SECTION CUT-PLANE LINES (A–A Horizontal / B–B Vertical) */}
            {!isAfterPreview && elevationsOpen && (
              <g data-cad-grip="true">
                {/* Section A–A */}
                <g
                  className="cursor-ns-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setElevationView('SEC_AA');
                    setDraggingGrip({ kind: 'cut_a', curY: cutYFt });
                  }}
                >
                  <line
                    x1={tx(-1)}
                    y1={ty(cutYFt)}
                    x2={tx(floor.widthFt + 1)}
                    y2={ty(cutYFt)}
                    stroke="#9E533B"
                    strokeWidth="1.8"
                    strokeDasharray="8 4 2 4"
                  />
                  <rect x={tx(-2.6)} y={ty(cutYFt) - 8} width="18" height="16" rx="3" fill="#161210" stroke="#DF8565" strokeWidth="1.2" />
                  <text x={tx(-2.6) + 9} y={ty(cutYFt) + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#DF8565" fontFamily="JetBrains Mono, monospace">A</text>
                  <rect x={tx(floor.widthFt + 1.1)} y={ty(cutYFt) - 8} width="18" height="16" rx="3" fill="#161210" stroke="#DF8565" strokeWidth="1.2" />
                  <text x={tx(floor.widthFt + 1.1) + 9} y={ty(cutYFt) + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#DF8565" fontFamily="JetBrains Mono, monospace">A</text>
                </g>
                {/* Section B–B */}
                <g
                  className="cursor-ew-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setElevationView('SEC_BB');
                    setDraggingGrip({ kind: 'cut_b', curX: cutXFt });
                  }}
                >
                  <line
                    x1={tx(cutXFt)}
                    y1={ty(-1)}
                    x2={tx(cutXFt)}
                    y2={ty(floor.heightFt + 1)}
                    stroke="#A64E35"
                    strokeWidth="1.8"
                    strokeDasharray="8 4 2 4"
                  />
                  <rect x={tx(cutXFt) - 9} y={ty(-2.6)} width="18" height="16" rx="3" fill="#A64E35" stroke="#DF8565" strokeWidth="1.2" />
                  <text x={tx(cutXFt)} y={ty(-2.6) + 11} textAnchor="middle" fontSize="8" fontWeight="700" fill="#FBF7F2" fontFamily="JetBrains Mono, monospace">B</text>
                  <rect x={tx(cutXFt) - 9} y={ty(floor.heightFt + 1.1)} width="18" height="16" rx="3" fill="#A64E35" stroke="#DF8565" strokeWidth="1.2" />
                  <text x={tx(cutXFt)} y={ty(floor.heightFt + 1.1) + 11} textAnchor="middle" fontSize="8" fontWeight="700" fill="#FBF7F2" fontFamily="JetBrains Mono, monospace">B</text>
                </g>
              </g>
            )}

            {/* MULTI-SELECT MARQUEE BOX */}
            {!isAfterPreview && marquee && (() => {
              const x0 = tx(Math.min(marquee.startPt.x, marquee.curPt.x));
              const y0 = ty(Math.min(marquee.startPt.y, marquee.curPt.y));
              const w = Math.abs(marquee.curPt.x - marquee.startPt.x) * pxPerFt;
              const h = Math.abs(marquee.curPt.y - marquee.startPt.y) * pxPerFt;
              return (
                <rect
                  x={x0}
                  y={y0}
                  width={Math.max(1, w)}
                  height={Math.max(1, h)}
                  fill="#C86446"
                  fillOpacity="0.16"
                  stroke="#9E533B"
                  strokeWidth="1.4"
                  strokeDasharray="5 3"
                  pointerEvents="none"
                />
              );
            })()}

            {/* ACTIVE OSNAP MAGNETIC INDICATOR */}
            {!isAfterPreview && activeOsnap && (
              <g pointerEvents="none">
                <rect
                  x={tx(activeOsnap.point.x) - 5}
                  y={ty(activeOsnap.point.y) - 5}
                  width="10"
                  height="10"
                  fill="none"
                  stroke="#9E533B"
                  strokeWidth="1.8"
                  transform={activeOsnap.kind === 'midpoint' ? `rotate(45 ${tx(activeOsnap.point.x)} ${ty(activeOsnap.point.y)})` : undefined}
                />
                <text
                  x={tx(activeOsnap.point.x) + 8}
                  y={ty(activeOsnap.point.y) - 6}
                  fontSize="7"
                  fontWeight="700"
                  fill="#9E533B"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {activeOsnap.label}
                </text>
              </g>
            )}
          </g>
        </svg>

        {/* FLOATING INQUIRY READOUT (DI / AA / ID / LIST) */}
        {!isAfterPreview && inquiryBanner && (
          <div className="absolute bottom-3 left-3 z-30 bg-[#161210]/95 border border-[#C86446] text-[#F7F2EC] rounded-lg px-3 py-2 shadow-xl font-mono text-[10.5px] space-y-0.5 min-w-[200px]">
            {inquiryBanner.map((ln, idx) => (
              <div key={idx} className={idx === 0 ? 'text-[#DF8565] font-bold' : 'tabular-nums'}>{ln}</div>
            ))}
            <button
              type="button"
              onClick={() => setInquiryBanner(null)}
              className="mt-1 text-[9.5px] text-[#B5A89C] hover:text-white underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* DOCKED CAD & YQARCH FLOATING DRAWERS (LA / TC / YQ / BG-JJ / AR) */}
        {!isAfterPreview && (
          <CadStudioDrawers
            openTab={cadDrawerTab}
            onChangeTab={setCadDrawerTab}
            floor={floor}
            layers={studioLayers}
            activeLayerId={activeLayerId}
            onSelectActiveLayer={setActiveLayerId}
            onUpdateLayer={handleUpdateStudioLayer}
            onIsolateLayer={handleIsolateStudioLayer}
            onThawAllLayers={handleThawAllStudioLayers}
            onAddCustomLayer={handleAddCustomStudioLayer}
            selectedRoomId={selectedRoomId}
            activeHatchPattern={activeHatchPattern}
            onSelectHatchPattern={setActiveHatchPattern}
            hatchScale={hatchScale}
            onChangeHatchScale={setHatchScale}
            onApplyHatchToSelectedRoom={(p) => { if (selectedRoomId) runApplyHatchToRoom(selectedRoomId, p); }}
            onStartHatchPickMode={(p) => { setActiveHatchPattern(p); setActiveCadCmdId('TC'); setCadPromptText(`Click any room on sheet to fill with ${p} hatch:`); }}
            activeSymbolDef={activeSymbolDef}
            onSelectSymbolToStamp={(def) => { setActiveSymbolDef(def); setActiveCadCmdId('YQ'); setCadPromptText(`Click sheet to stamp ${def.label} (Esc to exit):`); }}
            symbolRotationDeg={symbolRotationDeg}
            onRotateSymbol={() => setSymbolRotationDeg((d) => (d + 90) % 360)}
            onRunAxisGrid={runAxisGridMacro}
            onClearAxisGrid={() => commitFloorPatch((d) => ({ ...d, axisGrid: undefined }), 'Cleared axis grid')}
            onRunAutoColumns={runAutoColumnsMacro}
            onRunAutoDims={runAutoDimsMacro}
            onRunQuickFurnish={(p) => runQuickFurnishMacro(p)}
            onRunSmartFixture={(p) => runSmartFixtureMacro(p)}
            onRunFalseCeiling={() => runFalseCeilingMacro()}
            onRunAutoArch={runAutoArchMacro}
            onHealWalls={runHealWallsMacro}
            onRunArrayRect={runArrayRectMacro}
            onRunArrayPolar={runArrayPolarMacro}
            onCreateCustomBlock={handleCreateCustomBlock}
            onInsertCustomBlock={handleInsertCustomBlock}
            onDeleteCustomBlock={handleDeleteCustomBlock}
            onQuickSelect={handleQuickSelect}
            selectedCount={getSelectionCount(multiSel) + (selectedWallId ? 1 : 0) + selectedDraftIds.length + selectedSymbolIds.length}
          />
        )}

        {/* INLINE TEXT / LEADER / DATUM EDITOR POPOVER */}
        {!isAfterPreview && inlineTextEditor && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute top-14 left-1/2 -translate-x-1/2 z-40 bg-[#1B1512]/96 backdrop-blur-md border border-[#C86446] rounded-lg px-3 py-2 shadow-2xl flex items-center gap-2 text-[11px] text-[#F7F2EC]"
          >
            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#C86446]/25 text-[#DF8565]">
              {inlineTextEditor.kind}
            </span>
            <input
              autoFocus
              type="text"
              value={inlineTextEditor.value}
              onChange={(e) => setInlineTextEditor((prev) => (prev ? { ...prev, value: e.target.value } : null))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitInlineText();
                if (e.key === 'Escape') setInlineTextEditor(null);
              }}
              placeholder="Enter annotation text..."
              className="w-52 px-2 py-1 rounded bg-[#271F1B] border border-[#F7F2EC]/14 text-[12px] text-[#F7F2EC] focus:outline-none focus:border-[#DF8565]"
            />
            <button
              type="button"
              onClick={handleCommitInlineText}
              className="px-2.5 py-1 rounded bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] font-semibold text-[10.5px] cursor-pointer"
            >
              Place
            </button>
            <button
              type="button"
              onClick={() => setInlineTextEditor(null)}
              className="px-2 py-1 rounded bg-[#2E2520] text-[#C9BEB3] hover:text-[#F7F2EC] text-[10.5px] cursor-pointer"
            >
              Esc
            </button>
          </div>
        )}

        {/* FLOATING DRAFT / SYMBOL PROPERTIES INSPECTOR */}
        {!isAfterPreview && !activeCadCmdId && (selectedDraftIds.length === 1 || selectedSymbolIds.length === 1) && (() => {
          const selDraft = selectedDraftIds.length === 1 ? (floor.draftEntities || []).find((d) => d.id === selectedDraftIds[0]) : null;
          const selSym = selectedSymbolIds.length === 1 ? (floor.symbolBlocks || []).find((s) => s.id === selectedSymbolIds[0]) : null;
          if (!selDraft && !selSym) return null;
          return (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute top-3 left-3 z-30 bg-[#1B1512]/96 backdrop-blur-md border border-[#C86446] rounded-lg px-3 py-2 shadow-xl flex flex-wrap items-center gap-2 text-[10.5px] text-[#F7F2EC]"
            >
              <span className="font-mono text-[9.5px] font-bold uppercase text-[#DF8565]">
                {selDraft ? selDraft.kind : selSym?.label}
              </span>
              {selDraft && (
                <>
                  <select
                    value={selDraft.layerId}
                    onChange={(e) => handleUpdateSelectedDraft({ layerId: e.target.value })}
                    className="bg-[#271F1B] border border-[#F7F2EC]/14 rounded px-1.5 py-0.5 text-[10px] font-mono text-[#F7F2EC]"
                  >
                    {studioLayers.map((l) => (
                      <option key={l.id} value={l.id} className="bg-[#1B1512]">{l.id}</option>
                    ))}
                  </select>
                  <input
                    type="color"
                    value={selDraft.color || '#C86446'}
                    onChange={(e) => handleUpdateSelectedDraft({ color: e.target.value })}
                    className="w-5 h-5 rounded border border-[#C86446]/55 bg-transparent cursor-pointer"
                    title="Entity color"
                  />
                  {(selDraft.kind === 'text' || selDraft.kind === 'datum' || selDraft.kind === 'leader') && (
                    <input
                      type="text"
                      value={selDraft.text || ''}
                      onChange={(e) => handleUpdateSelectedDraft({ text: e.target.value })}
                      className="w-36 bg-[#271F1B] border border-[#F7F2EC]/14 rounded px-1.5 py-0.5 text-[10.5px] text-[#F7F2EC]"
                    />
                  )}
                </>
              )}
              {selSym && (
                <button
                  type="button"
                  onClick={() =>
                    commitFloorPatch((draft) => ({
                      ...draft,
                      symbolBlocks: (draft.symbolBlocks || []).map((s) =>
                        s.id === selSym.id ? { ...s, rotationDeg: (s.rotationDeg + 90) % 360 } : s
                      ),
                    }), 'Rotated symbol +90°')
                  }
                  className="px-2 py-0.5 rounded bg-[#2E2520] border border-[#F7F2EC]/14 hover:bg-[#3A2F29] font-mono text-[10px] cursor-pointer"
                >
                  Rot +90°
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  commitFloorPatch((draft) => ({
                    ...draft,
                    draftEntities: selDraft ? (draft.draftEntities || []).filter((x) => x.id !== selDraft.id) : draft.draftEntities,
                    symbolBlocks: selSym ? (draft.symbolBlocks || []).filter((x) => x.id !== selSym.id) : draft.symbolBlocks,
                  }), 'Deleted selected element');
                  setSelectedDraftIds([]);
                  setSelectedSymbolIds([]);
                }}
                className="px-2 py-0.5 rounded bg-[#8C362E]/85 text-[#FDE8E8] hover:bg-[#A64037] font-mono text-[10px] cursor-pointer"
              >
                Del
              </button>
              <button
                type="button"
                onClick={() => { setSelectedDraftIds([]); setSelectedSymbolIds([]); }}
                className="px-1.5 py-0.5 text-[#C9BEB3] hover:text-[#F7F2EC] cursor-pointer"
              >
                ×
              </button>
            </div>
          );
        })()}

        {/* FLOATING POLYGON SHAPE EDITOR BAR (Fillet, Chamfer, Delete Vertex) */}
        {!isAfterPreview && polygonEditRoomId && (() => {
          const rm = floor.rooms.find((r) => r.id === polygonEditRoomId);
          if (!rm) return null;
          const pts = getRoomPolygonPoints(rm);
          return (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute bottom-3 left-3 z-20 bg-[#161210]/96 text-[#FBF7F2] border border-[#C86446] rounded-lg px-3 py-2 shadow-xl flex flex-wrap items-center gap-2 text-[11px]"
            >
              <Shapes className="w-3.5 h-3.5 text-[#DF8565]" />
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#DF8565] font-semibold">
                Shape: {rm.name} · {pts.length} pts · V{(selectedVertexIdx ?? 0) + 1}
              </span>
              <span className="text-[#455A4F]">|</span>
              <label className="inline-flex items-center gap-1">
                <span className="text-[10px] text-[#B8C4BC]">Fillet R</span>
                <input
                  type="number"
                  min={0.25}
                  max={8}
                  step={0.25}
                  value={filletRadiusFt}
                  onChange={(e) => setFilletRadiusFt(Number(e.target.value))}
                  className="w-12 px-1 py-0.5 rounded bg-[#1B2A22] border border-[#344A3E] text-[11px] font-mono tabular-nums text-[#FBF7F2]"
                />
                <button
                  type="button"
                  onClick={handleApplyVertexFillet}
                  className="px-2 py-0.5 rounded bg-[#A64E35] hover:bg-[#1C4A37] border border-[#9E533B]/70 text-[#DF8565] font-medium cursor-pointer"
                >
                  Apply
                </button>
              </label>
              <label className="inline-flex items-center gap-1">
                <span className="text-[10px] text-[#B8C4BC]">Chamfer</span>
                <input
                  type="number"
                  min={0.25}
                  max={8}
                  step={0.25}
                  value={chamferDistFt}
                  onChange={(e) => setChamferDistFt(Number(e.target.value))}
                  className="w-12 px-1 py-0.5 rounded bg-[#1B2A22] border border-[#344A3E] text-[11px] font-mono tabular-nums text-[#FBF7F2]"
                />
                <button
                  type="button"
                  onClick={handleApplyVertexChamfer}
                  className="px-2 py-0.5 rounded bg-[#A64E35] hover:bg-[#1C4A37] border border-[#9E533B]/70 text-[#DF8565] font-medium cursor-pointer"
                >
                  Cut
                </button>
              </label>
              {pts.length > 3 && (
                <button
                  type="button"
                  onClick={handleDeleteSelectedVertex}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3A1E1C] hover:bg-[#522926] border border-[#8E3C37] text-[#FCA5A5] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Vtx
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPolygonEditRoomId(null);
                  setSelectedVertexIdx(null);
                }}
                className="px-2.5 py-0.5 rounded bg-[#C86446] text-[#161210] font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          );
        })()}

        {/* FLOATING MULTI-SELECT CONTEXTUAL ACTION BAR (Copy / Paste / Mirror / Delete) */}
        {!isAfterPreview && !polygonEditRoomId && !selectedWallId && !selectedOpening && (getSelectionCount(multiSel) > 0 || cadClipboard) && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-3 left-3 z-20 bg-[#161210]/96 text-[#FBF7F2] border border-[#C86446]/80 rounded-lg px-3 py-1.5 shadow-xl flex flex-wrap items-center gap-1.5 text-[11px]"
          >
            <span className="font-mono text-[10px] text-[#DF8565] font-semibold tabular-nums mr-1">
              {getSelectionCount(multiSel) > 0 ? `${getSelectionCount(multiSel)} selected` : 'Clipboard ready'}
            </span>
            {getSelectionCount(multiSel) > 0 && (
              <>
                <button type="button" onClick={handleCopySelection} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                  <Copy className="w-3 h-3" /> Copy
                </button>
                <button type="button" onClick={() => handleMirrorSelection('H')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                  <FlipHorizontal2 className="w-3 h-3" /> Mirror H
                </button>
                <button type="button" onClick={() => handleMirrorSelection('V')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                  <FlipVertical2 className="w-3 h-3" /> Mirror V
                </button>
                {multiSel.roomIds.length >= 2 && (
                  <>
                    <button type="button" onClick={() => handleAlignRooms('left')} title="Align left edges" className="px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                      Align L
                    </button>
                    <button type="button" onClick={() => handleAlignRooms('top')} title="Align top edges" className="px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                      Align T
                    </button>
                  </>
                )}
                {multiSel.roomIds.length >= 3 && (
                  <>
                    <button type="button" onClick={() => handleAlignRooms('dist_h')} title="Distribute evenly horizontally" className="px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                      Dist H
                    </button>
                    <button type="button" onClick={() => handleAlignRooms('dist_v')} title="Distribute evenly vertically" className="px-2 py-1 rounded bg-[#1B2A22] hover:bg-[#263B30] border border-[#32473B] cursor-pointer">
                      Dist V
                    </button>
                  </>
                )}
                <button type="button" onClick={handleDeleteSelection} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#3A1E1C] hover:bg-[#522926] border border-[#8E3C37] text-[#FCA5A5] cursor-pointer">
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              </>
            )}
            {cadClipboard && (
              <button type="button" onClick={handlePasteSelection} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#C86446] text-[#161210] font-semibold cursor-pointer">
                <ClipboardPaste className="w-3 h-3" /> Paste
              </button>
            )}
            <button type="button" onClick={() => setMultiSel(EMPTY_SELECTION)} className="px-1.5 py-1 text-[#C4B7AA] hover:text-white cursor-pointer text-[10px]">
              Clear
            </button>
          </div>
        )}

        {/* COMPACT 'EDIT SHAPE' PILL FOR SINGLE SELECTED ROOM */}
        {!isAfterPreview && !polygonEditRoomId && !selectedWallId && !selectedOpening && getSelectionCount(multiSel) === 0 && !cadClipboard && selectedRoomId && draftTool === 'select' && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => handleEnterPolygonEdit(selectedRoomId)}
            className="absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161210]/92 hover:bg-[#A64E35] text-[#FBF7F2] border border-[#9E533B]/70 shadow-lg text-[11px] font-medium cursor-pointer"
          >
            <Shapes className="w-3 h-3 text-[#DF8565]" />
            Edit Shape (Fillet / Chamfer)
          </button>
        )}

        {/* Interactive Wall Thickness & Delete Inspector Strip (Appears when any Wall is selected) */}
        {!isAfterPreview && selectedWallId && !selectedOpening && (() => {
          const wall = resolvedArch.walls.find((w) => w.id === selectedWallId);
          if (!wall) return null;
          const wallLen = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
          return (
            <div
              className="absolute bottom-3 left-3 right-3 z-20 bg-[#161210]/96 text-[#F7F2EC] border border-[#44342C] rounded-lg px-3 py-2 shadow-xl flex flex-wrap items-center justify-between gap-2 text-[11px]"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#DF8565] font-semibold">
                  Selected Wall
                </span>
                <span className="text-[#455A4F]">·</span>
                <span className="font-mono tabular-nums text-[#E5E9E6]">
                  {wallLen.toFixed(1)} ft · {wall.thicknessIn}&quot; ({wall.wallKind.replace(/_/g, ' ')})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['exterior_9', '9" Ext'],
                    ['interior_6', '6" Inner'],
                    ['partition_45', '4.5" Part'],
                    ['gypsum_4', '4" Gypsum'],
                  ] as const
                ).map(([presetId, label]) => {
                  const active =
                    (presetId === 'exterior_9' && wall.wallKind === 'exterior_load_bearing') ||
                    (presetId === 'interior_6' && wall.wallKind === 'interior_partition' && wall.thicknessIn > 5) ||
                    (presetId === 'partition_45' && wall.wallKind === 'interior_partition' && wall.thicknessIn <= 5) ||
                    (presetId === 'gypsum_4' && wall.wallKind === 'lightweight_gypsum');
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => handleUpdateWallSpec(wall.id, presetId)}
                      className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#C86446] text-[#161210] border-[#C86446] font-semibold'
                          : 'bg-[#192822] text-[#C8D4CC] border-[#293D33] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleDeleteWall(wall.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[#4C1D1B] hover:bg-[#6B2623] text-[#FECACA] border border-[#7F2F2B] cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWallId(null)}
                  className="px-2 py-1 rounded text-[11px] text-[#B5A89C] hover:text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          );
        })()}

        {/* Interactive Opening Inspector Strip (Appears when any Door/Window is selected) */}
        {!isAfterPreview && selectedOpening && (() => {
          const opRoom = floor.rooms.find((r) => r.id === selectedOpening.roomId);
          const opList =
            opRoom?.openings && opRoom.openings.length > 0
              ? opRoom.openings
              : resolvedArch.openingsByRoomId[opRoom?.id || ''] || [];
          const op = opList.find((o) => o.id === selectedOpening.openingId);
          if (!opRoom || !op) return null;
          const pairedRoom = op.pairedRoomId
            ? floor.rooms.find((r) => r.id === op.pairedRoomId)
            : null;
          const opAudit = openingAuditById.get(`${opRoom.id}::${op.id}`);
          const isCasementWindow =
            op.kind === 'window' && (!op.leafStyle || op.leafStyle === 'casement');
          return (
            <div
              className="absolute bottom-3 left-3 right-3 z-20 bg-[#161210]/96 text-[#F7F2EC] border border-[#44342C] rounded-lg px-3 py-2.5 shadow-xl space-y-2 text-[11px]"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#DF8565] font-semibold">
                    {opRoom.name} · {op.wall} Wall
                    {opAudit ? ` (True ${opAudit.trueCompassDir})` : ''}
                  </span>
                  {pairedRoom && (
                    <span className="font-mono text-[10px] text-[#6FD6A8]">
                      ↔ Linked to {pairedRoom.name}
                    </span>
                  )}
                  <input
                    type="text"
                    value={op.code || ''}
                    onChange={(e) =>
                      void handleMutateOpening(opRoom.id, op.id, { code: e.target.value.toUpperCase().slice(0, 8) })
                    }
                    placeholder="Tag (D1/W1)"
                    className="w-16 px-1.5 py-0.5 bg-[#1B2A22] border border-[#324B3E] rounded font-mono text-[11px] text-[#F7F2EC]"
                  />
                  <select
                    value={op.kind}
                    onChange={(e) =>
                      void handleMutateOpening(opRoom.id, op.id, {
                        kind: e.target.value as RoomOpening['kind'],
                      })
                    }
                    className="px-1.5 py-0.5 bg-[#1B2A22] border border-[#324B3E] rounded text-[11px] text-[#F7F2EC] cursor-pointer"
                  >
                    <option value="door">Door</option>
                    <option value="window">Window</option>
                    <option value="ventilator">Ventilator</option>
                  </select>
                  <select
                    value={op.leafStyle || (op.kind === 'door' ? 'single' : 'casement')}
                    onChange={(e) =>
                      void handleMutateOpening(opRoom.id, op.id, {
                        leafStyle: e.target.value as OpeningLeafStyle,
                      })
                    }
                    className="px-1.5 py-0.5 bg-[#1B2A22] border border-[#324B3E] rounded text-[11px] text-[#F7F2EC] cursor-pointer"
                  >
                    {op.kind === 'door' ? (
                      <>
                        <option value="single">Single Swing</option>
                        <option value="double">Double Leaf</option>
                        <option value="french">French Double</option>
                        <option value="sliding">Sliding Door</option>
                      </>
                    ) : (
                      <>
                        <option value="casement">Casement</option>
                        <option value="sliding">Sliding</option>
                        <option value="fixed">Fixed Glazing</option>
                        <option value="louver">Louver Vent</option>
                      </>
                    )}
                  </select>
                  <label className="inline-flex items-center gap-1 font-mono text-[10px] text-[#C8D4CC]">
                    W
                    <input
                      type="number"
                      step="0.5"
                      min="1.5"
                      max="18"
                      value={op.widthFt}
                      onChange={(e) =>
                        void handleMutateOpening(opRoom.id, op.id, {
                          widthFt: Math.max(1.5, Math.min(18, parseFloat(e.target.value) || 3)),
                        })
                      }
                      className="w-12 px-1 py-0.5 bg-[#1B2A22] border border-[#324B3E] rounded text-[#F7F2EC] tabular-nums"
                    />
                    ft
                  </label>
                  <label className="inline-flex items-center gap-1 font-mono text-[10px] text-[#C8D4CC]">
                    H
                    <input
                      type="number"
                      step="0.5"
                      min="1.5"
                      max="10"
                      value={op.heightFt || (op.kind === 'door' ? 7 : 4)}
                      onChange={(e) =>
                        void handleMutateOpening(opRoom.id, op.id, {
                          heightFt: Math.max(1.5, Math.min(10, parseFloat(e.target.value) || 7)),
                        })
                      }
                      className="w-12 px-1 py-0.5 bg-[#1B2A22] border border-[#324B3E] rounded text-[#F7F2EC] tabular-nums"
                    />
                    ft
                  </label>
                  {(op.kind === 'door' || isCasementWindow) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const cur =
                            op.swingDir === 'out'
                              ? 'out'
                              : op.swingDir === 'in'
                              ? 'in'
                              : op.kind === 'door'
                              ? 'in'
                              : 'out';
                          void handleMutateOpening(opRoom.id, op.id, {
                            swingDir: cur === 'out' ? 'in' : 'out',
                          });
                        }}
                        className="px-2 py-0.5 bg-[#1B2A22] hover:bg-[#352923] border border-[#324B3E] rounded cursor-pointer whitespace-nowrap"
                      >
                        Swing:{' '}
                        {(op.swingDir || (op.kind === 'door' ? 'in' : 'out')) === 'out'
                          ? 'Out'
                          : 'In'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMutateOpening(opRoom.id, op.id, {
                            hingeSide: op.hingeSide === 'right' ? 'left' : 'right',
                          })
                        }
                        className="px-2 py-0.5 bg-[#1B2A22] hover:bg-[#352923] border border-[#324B3E] rounded cursor-pointer whitespace-nowrap"
                      >
                        Flip Hinge ({op.hingeSide === 'right' ? 'R' : 'L'})
                      </button>
                    </>
                  )}
                  {op.kind === 'door' && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleMutateOpening(opRoom.id, op.id, {
                          isMainEntrance: !op.isMainEntrance,
                        })
                      }
                      className={`px-2 py-0.5 border rounded cursor-pointer whitespace-nowrap ${
                        op.isMainEntrance
                          ? 'bg-[#C86446] text-[#161210] border-[#DF8565] font-semibold'
                          : 'bg-[#1B2A22] hover:bg-[#352923] border-[#324B3E] text-[#F7F2EC]'
                      }`}
                    >
                      {op.isMainEntrance ? '★ Main Entrance' : 'Set Main Entry'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleMutateOpening(opRoom.id, op.id, null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#3A1B19] hover:bg-[#522421] border border-[#7A342F] text-[#F9C6C2] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOpening(null)}
                    className="px-2 py-0.5 bg-[#1B2A22] hover:bg-[#352923] border border-[#324B3E] rounded cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>

              {/* Live Vastu Swing (CW/CCW), Ventilation & 32-Pada Alignment Diagnostic Line */}
              {opAudit && (
                <div className="pt-1.5 border-t border-[#24382E] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold ${
                        opAudit.swingStatus === 'critical'
                          ? 'text-[#FCA5A5]'
                          : opAudit.swingStatus === 'warning'
                          ? 'text-[#FCD34D]'
                          : 'text-[#86EFAC]'
                      }`}
                    >
                      {opAudit.swingRotation === 'anticlockwise' ? (
                        <RotateCcw className="w-3 h-3" />
                      ) : (
                        <RotateCw className="w-3 h-3" />
                      )}
                      {opAudit.swingRotation === 'clockwise'
                        ? 'Clockwise (Pradakshina)'
                        : opAudit.swingRotation === 'anticlockwise'
                        ? 'Anti-Clockwise Conflict'
                        : opAudit.swingRotation === 'double_balanced'
                        ? 'Double Leaf Balanced'
                        : opAudit.swingRotation === 'sliding'
                        ? 'Sliding Track'
                        : 'Fixed Glazing'}
                    </span>
                    <span className="text-[#4B6357]" aria-hidden="true">·</span>
                    <span
                      className={
                        opAudit.ventilationStatus === 'critical'
                          ? 'text-[#FCA5A5]'
                          : opAudit.ventilationStatus === 'warning'
                          ? 'text-[#FCD34D]'
                          : 'text-[#C8D4CC]'
                      }
                    >
                      {opAudit.ventilationNote}
                    </span>
                    {opAudit.padaCode && (
                      <>
                        <span className="text-[#4B6357]" aria-hidden="true">·</span>
                        <span
                          className={`font-mono ${
                            opAudit.padaRating === 'avoid'
                              ? 'text-[#FCA5A5] font-semibold'
                              : opAudit.padaRating === 'caution'
                              ? 'text-[#FCD34D]'
                              : 'text-[#DF8565]'
                          }`}
                        >
                          Pada {opAudit.padaCode} ({opAudit.padaName}) — {opAudit.padaRating}
                        </span>
                      </>
                    )}
                  </div>
                  {opAudit.quickFix && (
                    <button
                      type="button"
                      onClick={() => void handleMutateOpening(opRoom.id, op.id, opAudit.quickFix!.patch)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#C86446] hover:bg-[#DF8565] text-[#161210] font-semibold rounded cursor-pointer whitespace-nowrap"
                    >
                      <Wand2 className="w-3 h-3" />
                      {opAudit.quickFix.label}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Active 2-Point Scale Calibration Popover */}
        {!isAfterPreview && calibrateScaleMode && (
          <div
            className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-lg z-20 bg-[#161210]/96 text-[#F7F2EC] border border-[#C86446] rounded-lg px-3.5 py-2.5 shadow-xl text-xs space-y-2"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#DF8565] font-semibold">
                2-Point Blueprint Scale Calibration
              </span>
              <button
                type="button"
                onClick={() => {
                  setCalibrateScaleMode(false);
                  setCalibratePts([]);
                }}
                className="text-[11px] text-[#C4B7AA] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
            {calibratePts.length < 2 ? (
              <p className="text-[11px] text-[#D7E0DA]">
                {calibratePts.length === 0
                  ? 'Step 1: Click the start corner of any known wall or dimension line on your uploaded blueprint.'
                  : 'Step 2: Click the opposite corner of that known dimension line to measure the reference span.'}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono tabular-nums text-[11px] text-[#B5A89C]">
                  Canvas: {Math.hypot(calibratePts[1].x - calibratePts[0].x, calibratePts[1].y - calibratePts[0].y).toFixed(1)} ft → Actual:
                </span>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  value={calibrateInputVal}
                  onChange={(e) => setCalibrateInputVal(e.target.value)}
                  className="w-20 px-2 py-1 bg-[#1B2A22] border border-[#324B3E] rounded font-mono text-xs text-[#F7F2EC] tabular-nums"
                />
                <select
                  value={calibrateInputUnit}
                  onChange={(e) => setCalibrateInputUnit(e.target.value as 'ft' | 'm')}
                  className="px-2 py-1 bg-[#1B2A22] border border-[#324B3E] rounded text-xs text-[#F7F2EC]"
                >
                  <option value="ft">ft</option>
                  <option value="m">m</option>
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] text-[#C8D4CC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={calibrateRescaleRooms}
                    onChange={(e) => setCalibrateRescaleRooms(e.target.checked)}
                    className="accent-[#C86446]"
                  />
                  Rescale rooms
                </label>
                <button
                  type="button"
                  onClick={() => void applyScaleCalibration()}
                  className="px-3 py-1 bg-[#C86446] hover:bg-[#DF8565] text-[#161210] font-semibold rounded cursor-pointer whitespace-nowrap"
                >
                  Apply Scale
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Polygon Trace Controls */}
        {!isAfterPreview && draftTool === 'draw_poly_room' && (
          <div
            className="absolute bottom-3 left-3 z-20 bg-[#161210]/96 text-[#F7F2EC] border border-[#C86446]/80 rounded-lg px-3.5 py-2 shadow-xl flex flex-wrap items-center gap-2.5 text-xs"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <span className="font-mono text-[11px] tabular-nums text-[#DF8565]">
              Polygon Corners: {polyDraftPts.length}
            </span>
            <span className="text-[11px] text-[#C8D4CC]">
              Click corners on plan · Click 1st gold point or Finish to close
            </span>
            {polyDraftPts.length > 0 && (
              <button
                type="button"
                onClick={() => setPolyDraftPts((prev) => prev.slice(0, -1))}
                className="px-2 py-1 bg-[#1B2A22] hover:bg-[#352923] border border-[#324B3E] rounded text-[11px] cursor-pointer"
              >
                Undo Pt
              </button>
            )}
            {polyDraftPts.length >= 3 && (
              <button
                type="button"
                onClick={() => void commitPolyRoom(polyDraftPts)}
                className="px-2.5 py-1 bg-[#C86446] hover:bg-[#DF8565] text-[#161210] font-semibold rounded text-[11px] cursor-pointer whitespace-nowrap"
              >
                Finish Polygon Room
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPolyDraftPts([]);
                setDraftTool('select');
              }}
              className="text-[11px] text-[#C4B7AA] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Unified Compact Obsidian-Pine Studio Console */}
      <div className="atelier-card rounded-xl overflow-visible relative z-20">
        {/* Row 1: Title, Floor Switcher & Primary Actions */}
        <div className="bg-[#161210] text-[#F7F2EC] px-4 py-2.5 border-b border-[#2E2520] rounded-t-xl flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-editorial text-lg font-semibold text-[#F7F2EC] truncate">
              {project.name}
            </h2>
            {project.floors.length > 1 ? (
              <select
                value={activeFloorIdx}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setActiveFloorIdx(i);
                  selectAndSyncRoom(project.floors[i]?.rooms[0]?.id ?? null);
                }}
                aria-label="Active floor"
                className="px-2 py-1 text-[11px] font-medium bg-[#1F1916] border border-[#3B2E27] rounded text-[#F7F2EC] cursor-pointer"
              >
                {project.floors.map((f, idx) => (
                  <option key={f.id} value={idx}>
                    {f.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-mono text-[11px] text-[#B5A89C] truncate">
                {floor?.label}
              </span>
            )}
            {project.siteData.plotBoundaryFt && project.siteData.plotBoundaryFt.length >= 3 && (
              <span className="hidden md:inline-block font-mono text-[10px] text-[#DF8565] tabular-nums whitespace-nowrap">
                {project.plotAreaSqFt.toLocaleString()} sf · {project.siteData.plotBoundaryFt.length}-pt Site
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".svg,.dxf,.dwg,.pdf,.png,.jpg,.jpeg,.webp"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => setCadModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-[#28201C] hover:bg-[#352923] text-[#F7F2EC] border border-[#44342C] rounded-md cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3 h-3 text-[#DF8565]" />
              Import CAD
            </button>
            <button
              type="button"
              onClick={() => setReplanModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] rounded-md cursor-pointer whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3 h-3" />
              Auto-Replan
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportsMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-[#1F1916] hover:bg-[#312722] text-[#F7F2EC] border border-[#3B2E27] rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3 h-3 text-[#DF8565]" />
                Export
              </button>
              {exportsMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 bg-white border border-[#D8CBBF] rounded-lg shadow-xl py-1 z-40 text-xs text-[#231C18]">
                  <button
                    type="button"
                    onClick={() => {
                      setExportsMenuOpen(false);
                      downloadFile(
                        exportFloorPlanToSvg(floor, project.northAngleDeg, project.name, true),
                        `${project.name.replace(/\s+/g, '_')}_Vastu_Plan.svg`,
                        'image/svg+xml'
                      );
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#FBF7F2] cursor-pointer flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5 text-[#A64E35]" />
                    Annotated SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportsMenuOpen(false);
                      downloadFile(
                        exportFloorPlanToDxf(floor),
                        `${project.name.replace(/\s+/g, '_')}_CAD.dxf`,
                        'application/dxf'
                      );
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#FBF7F2] cursor-pointer flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5 text-[#A64E35]" />
                    CAD DXF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportsMenuOpen(false);
                      downloadFile(
                        exportProjectToSketchUpCollada(project, analysis),
                        `${project.name.replace(/\s+/g, '_')}_SketchUp.dae`,
                        'model/vnd.collada+xml'
                      );
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#FBF7F2] cursor-pointer flex items-center gap-2"
                  >
                    <Box className="w-3.5 h-3.5 text-[#9E533B]" />
                    SketchUp 3D (.DAE)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportsMenuOpen(false);
                      downloadFile(
                        exportProjectToSketchUpRubyScript(project, analysis),
                        `${project.name.replace(/\s+/g, '_')}_SketchUp_Builder.rb`,
                        'text/plain'
                      );
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#FBF7F2] cursor-pointer flex items-center gap-2"
                  >
                    <Code2 className="w-3.5 h-3.5 text-[#A64E35]" />
                    SketchUp Script (.RB)
                  </button>
                </div>
              )}
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('studio_3d')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-[#271F1B] hover:bg-[#352A24] text-[#F7F2EC] border border-[#C86446]/40 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Box className="w-3 h-3 text-[#DF8565]" />
                3D View
              </button>
            )}
            {onToggleMaximize && (
              <button
                type="button"
                onClick={onToggleMaximize}
                title={isMaximized ? 'Restore full studio shell' : 'Expand CAD screen to fill entire viewport'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap transition-colors ${
                  isMaximized
                    ? 'bg-[#C86446] text-[#FAF6F1] border-[#DF8565]'
                    : 'bg-[#1F1916] hover:bg-[#2F2520] text-[#F7F2EC] border-[#C86446]/35'
                }`}
              >
                {isMaximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3 text-[#DF8565]" />}
                {isMaximized ? 'Restore Screen' : 'Maximize CAD'}
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Clean AutoCAD-Inspired Sliding Ribbon Taskbar */}
        <CadSlidingRibbon
          draftTool={draftTool}
          activeCadCmdId={activeCadCmdId}
          onSelectDraftTool={(tool) => {
            setMeasureMode(false);
            setNorthPlaceMode(false);
            setCalibrateScaleMode(false);
            setPolyDraftPts([]);
            setArcDraftPts([]);
            setActiveCadCmdId(null);
            setDrawMenuOpen(false);
            setModifyMenuOpen(false);
            setYqMenuOpen(false);
            setDraftTool(tool as typeof draftTool);
          }}
          onDispatchCommand={(id) => dispatchCadCommand(id)}
          onQuickAddRoom={handleAddRoom}
          creatorOpen={creatorOpen}
          onToggleCreator={() => setCreatorOpen((v) => !v)}
          elevationsOpen={elevationsOpen}
          onToggleElevations={() => setElevationsOpen((v) => !v)}
          split3DOpen={split3DOpen}
          onToggleSplit3D={() => setSplit3DOpen((v) => !v)}
          inspectorOpen={!inspectorCollapsed}
          onToggleInspector={() => setInspectorCollapsed((v) => !v)}
          moreToolsOpen={moreToolsOpen}
          onToggleMoreTools={() => {
            setMoreToolsOpen((v) => !v);
            setDrawMenuOpen(false);
          }}
          overlaysOpen={overlaysTrayOpen}
          onToggleOverlays={() => setOverlaysTrayOpen((v) => !v)}
          diagnosticsOpen={showDiagnostics}
          onToggleDiagnostics={() => setShowDiagnostics((v) => !v)}
          shortcutsOpen={showShortcuts}
          onToggleShortcuts={() => setShowShortcuts((v) => !v)}
          clashCount={clashIssues.length}
          darkSheetEnabled={darkSheetEnabled}
          onToggleDarkSheet={() => setDarkSheetEnabled((v) => !v)}
          undoCount={undoStack.length}
          redoCount={redoStack.length}
          onUndo={handleUndo}
          onRedo={handleRedo}
          osnapEnabled={osnapEnabled}
          onToggleOsnap={() => setOsnapEnabled((v) => !v)}
          orthoEnabled={orthoEnabled}
          onToggleOrtho={() => setOrthoEnabled((v) => !v)}
          polarEnabled={polarEnabled}
          onTogglePolar={() => setPolarEnabled((v) => !v)}
          dynInputEnabled={dynInputEnabled}
          onToggleDynInput={() => setDynInputEnabled((v) => !v)}
          snapToGrid={snapToGrid}
          snapStepFt={snapStepFt}
          onToggleSnapGrid={() => setSnapToGrid((s) => !s)}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
          onZoomOut={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
          onZoomReset={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          isMaximized={isMaximized}
          onToggleMaximize={onToggleMaximize}
          layers={layers}
          onToggleOverlay={(key) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
          onOpenImportModal={() => setCadModalOpen(true)}
          onOpenReplanModal={() => setReplanModalOpen(true)}
          onExportFormat={(format) => {
            const slug = project.name.replace(/\s+/g, '_');
            if (format === 'svg') {
              downloadFile(exportFloorPlanToSvg(floor, project.northAngleDeg, project.name, true), `${slug}_Vastu_Plan.svg`, 'image/svg+xml');
              pushCadLog('Exported annotated SVG plan', 'ok');
            } else if (format === 'dxf') {
              downloadFile(exportFloorPlanToDxf(floor), `${slug}_CAD.dxf`, 'application/dxf');
              pushCadLog('Exported AutoCAD DXF plan', 'ok');
            } else if (format === 'autolisp') {
              downloadFile(generateAutonomousAutoLisp(project, analysis), `${slug}_Sthapati.lsp`, 'text/plain');
              pushCadLog('Exported AutoLISP (.lsp) plugin script', 'ok');
            } else if (format === 'scr') {
              downloadFile(generateAutonomousAutoCadScript(project, analysis), `${slug}_Sthapati.scr`, 'text/plain');
              pushCadLog('Exported AutoCAD Script (.scr)', 'ok');
            } else if (format === 'revit') {
              downloadFile(generateAutonomousRevitPython(project, analysis), `${slug}_Revit.py`, 'text/x-python');
              pushCadLog('Exported Revit Python generator', 'ok');
            } else if (format === 'rhino') {
              downloadFile(generateAutonomousRhinoPython(project, analysis), `${slug}_Rhino.py`, 'text/x-python');
              pushCadLog('Exported Rhino Python generator', 'ok');
            } else if (format === 'dae') {
              downloadFile(exportProjectToSketchUpCollada(project, analysis), `${slug}_SketchUp.dae`, 'model/vnd.collada+xml');
              pushCadLog('Exported SketchUp 3D (.dae)', 'ok');
            } else if (format === 'rb') {
              downloadFile(exportProjectToSketchUpRubyScript(project, analysis), `${slug}_SketchUp.rb`, 'text/plain');
              pushCadLog('Exported SketchUp Ruby (.rb)', 'ok');
            } else if (format === 'sdk') {
              downloadFile(generateWebViewBridgeSdk(project, typeof window !== 'undefined' ? window.location.origin : ''), `${slug}_CAD_Bridge_SDK.js`, 'text/javascript');
              pushCadLog('Exported CAD Bridge SDK (.js)', 'ok');
            }
          }}
          onOpenWorkbench={(tab) => {
            if (workbenchOpen && workbenchTab === tab) {
              setWorkbenchOpen(false);
            } else {
              setWorkbenchTab(tab);
              setWorkbenchOpen(true);
            }
          }}
          workbenchOpen={workbenchOpen}
          onNavigate={onNavigate}
        />

        {(draftTool === 'draw_wall' || draftTool === 'draw_arc_wall' || draftTool === 'cut_opening' || draftTool === 'place_mep') && (
          <div className="px-3.5 py-1.5 bg-[#F5F2EA] border-b border-[#DDD2C6] flex flex-wrap items-center gap-2 text-[11px]">
            {draftTool === 'cut_opening' ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B] font-semibold">
                  Wall Cut Snap:
                </span>
                {(['door', 'window', 'arch'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setCutOpeningKind(k);
                      setCutOpeningWidthFt(k === 'window' ? 4.5 : k === 'arch' ? 5.0 : 3.5);
                    }}
                    className={`px-2 py-0.5 rounded border text-[11px] capitalize cursor-pointer ${
                      cutOpeningKind === k
                        ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35] font-semibold'
                        : 'bg-white text-[#2C332F] border-[#D8CBBF]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1 ml-2">
                  <span className="text-[10px] font-mono text-[#5A625E]">Width</span>
                  <input
                    type="number"
                    min={2.0}
                    max={10.0}
                    step={0.5}
                    value={cutOpeningWidthFt}
                    onChange={(e) => setCutOpeningWidthFt(Math.max(2, Math.min(10, Number(e.target.value) || 3.5)))}
                    className="w-14 px-1.5 py-0.5 text-[11px] font-mono bg-white border border-[#D8CBBF] rounded tabular-nums"
                  />
                  <span className="text-[10px] font-mono text-[#5A625E]">ft</span>
                </label>
                <span className="text-[10px] text-[#5C6760] font-mono">
                  Hover near any room wall to preview live cut & click to place
                </span>
              </div>
            ) : draftTool === 'draw_arc_wall' ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B] font-semibold">
                  3-Point Arc Wall: click Start → Midpoint → End ({arcDraftPts.length}/3)
                </span>
                {arcDraftPts.length > 0 && (
                  <button type="button" onClick={() => setArcDraftPts([])} className="text-[10px] underline cursor-pointer">
                    Clear
                  </button>
                )}
              </div>
            ) : draftTool === 'draw_wall' ? (
              <>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">Thickness:</span>
                {(
                  [
                    ['exterior_9', '9" Ext'],
                    ['interior_6', '6" Int'],
                    ['partition_45', '4.5" Part'],
                    ['gypsum_4', '4" Gyp'],
                  ] as const
                ).map(([presetId, label]) => (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => setActiveWallPreset(presetId)}
                    className={`px-2 py-0.5 font-medium rounded border cursor-pointer ${
                      activeWallPreset === presetId
                        ? 'bg-[#C86446] text-[#161210] border-[#C86446] font-semibold'
                        : 'bg-white text-[#2C332F] border-[#D8CBBF]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <div className="ml-auto flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-[#5A625E]">Typed ft/°:</span>
                  <input
                    type="number"
                    placeholder="len ft"
                    value={dynamicInputLen}
                    onChange={(e) => setDynamicInputLen(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCommitDynamicWallInput()}
                    className="w-16 px-1.5 py-0.5 text-[11px] font-mono bg-white border border-[#D8CBBF] rounded tabular-nums"
                  />
                  <input
                    type="number"
                    placeholder="deg"
                    value={dynamicInputAngle}
                    onChange={(e) => setDynamicInputAngle(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCommitDynamicWallInput()}
                    className="w-14 px-1.5 py-0.5 text-[11px] font-mono bg-white border border-[#D8CBBF] rounded tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={handleCommitDynamicWallInput}
                    className="px-2 py-0.5 bg-[#A64E35] text-white text-[10px] font-mono uppercase rounded cursor-pointer"
                  >
                    Draw
                  </button>
                </div>
              </>
            ) : (
              <>
                <select
                  value={activeMepKind}
                  onChange={(e) => setActiveMepKind(e.target.value as MepElementKind)}
                  className="px-2 py-1 text-[11px] bg-white border border-[#D8CBBF] rounded text-[#1F1916]"
                >
                  <option value="structural_column">RCC Structural Column</option>
                  <option value="overhead_beam">Overhead RCC Beam</option>
                  <option value="plumbing_riser">Plumbing Riser Shaft</option>
                  <option value="electrical_panel">Electrical DB Panel</option>
                  <option value="water_sump">Underground Water Sump</option>
                  <option value="overhead_tank">Overhead Water Tank</option>
                  <option value="hvac_outdoor">HVAC ODU Condenser</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleAutoSeedMep()}
                  className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] text-white rounded hover:bg-[#8B3E28] cursor-pointer"
                >
                  Auto-Seed MEP Grid
                </button>
              </>
            )}
          </div>
        )}

        {moreToolsOpen && (
          <div className="px-3.5 py-2 bg-white border-b border-[#E8E2D5] flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setBlueprintBarOpen((b) => !b)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer font-medium ${
                blueprintBarOpen || calibrateScaleMode
                  ? 'bg-[#A64E35] text-white border-[#A64E35]'
                  : 'bg-[#FBF7F2] border-[#D8CBBF] hover:bg-[#EAE0D5]'
              }`}
            >
              <ImageIcon className="w-3 h-3 text-[#9E533B]" />
              Blueprint
            </button>
            <button
              type="button"
              onClick={() => setOverlaysTrayOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer font-medium ${
                overlaysTrayOpen
                  ? 'bg-[#A64E35] text-white border-[#A64E35]'
                  : 'bg-[#FBF7F2] border-[#D8CBBF] hover:bg-[#EAE0D5]'
              }`}
            >
              <Layers className="w-3 h-3 text-[#A64E35]" />
              Overlays
            </button>
            <button
              type="button"
              onClick={() => setClashRailOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer font-mono ${
                clashIssues.some((c) => c.severity === 'critical')
                  ? 'bg-[#B42318]/10 text-[#B42318] border-[#B42318]/40'
                  : clashRailOpen
                  ? 'bg-[#A64E35] text-white border-[#A64E35]'
                  : 'bg-[#FBF7F2] border-[#D8CBBF] hover:bg-[#EAE0D5]'
              }`}
            >
              <AlertTriangle className="w-3 h-3" />
              Clashes ({clashIssues.length})
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadStatus.loading}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              {uploadStatus.loading ? 'Parsing...' : 'Quick File Drop'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMeasureMode(false);
                setMeasurePts([]);
                setNorthPlaceMode((m) => !m);
                setNorthAnchorDraft(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer ${
                northPlaceMode ? 'bg-[#B42318] text-white border-[#B42318]' : 'bg-[#FBF7F2] border-[#D8CBBF]'
              }`}
            >
              <Crosshair className="w-3 h-3" />
              {northPlaceMode ? 'Placing North...' : 'Place North Marker'}
            </button>
            <button
              type="button"
              onClick={() => {
                setNorthPlaceMode(false);
                setNorthAnchorDraft(null);
                setMeasureMode((m) => !m);
                setMeasurePts([]);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer ${
                measureMode ? 'bg-[#A64E35] text-white border-[#A64E35]' : 'bg-[#FBF7F2] border-[#D8CBBF]'
              }`}
            >
              <Ruler className="w-3 h-3" />
              {measureMode ? 'Ruler Active' : 'Area Ruler'}
            </button>
            <button
              type="button"
              onClick={() => setCompareMode((c) => (c === 'single' ? 'split' : 'single'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded cursor-pointer ${
                compareMode === 'split' ? 'bg-[#A64E35] text-white border-[#A64E35]' : 'bg-[#FBF7F2] border-[#D8CBBF]'
              }`}
            >
              <SplitSquareHorizontal className="w-3 h-3" />
              Before / After Split
            </button>
            <button
              type="button"
              onClick={() => handleMirrorFloor('H')}
              className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
            >
              <FlipHorizontal2 className="w-3 h-3" />
              Flip H
            </button>
            <button
              type="button"
              onClick={() => handleMirrorFloor('V')}
              className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
            >
              <FlipVertical2 className="w-3 h-3" />
              Flip V
            </button>
            <button
              type="button"
              onClick={handleResolveOverlaps}
              className="px-2 py-1 bg-[#F5EBE4] text-[#A64E35] border border-[#E0C9BA] rounded cursor-pointer font-medium"
            >
              Fix Overlaps
            </button>
            {selectedRoomId && (
              <>
                <button
                  type="button"
                  onClick={handleDuplicateSelectedRoom}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-[#9E533B]" />
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={handleSnapRoomFlush}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
                >
                  <Magnet className="w-3 h-3 text-[#9E533B]" />
                  Snap Flush
                </button>
              </>
            )}
            <div className="inline-flex items-center rounded border border-[#D8CBBF] overflow-hidden font-mono text-[10px]">
              {([0.25, 0.5, 1] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => {
                    setSnapToGrid(true);
                    setSnapStepFt(step);
                  }}
                  className={`px-1.5 py-1 cursor-pointer tabular-nums ${
                    snapToGrid && snapStepFt === step
                      ? 'bg-[#A64E35] text-white font-semibold'
                      : 'bg-white text-[#3F4743]'
                  }`}
                >
                  {step}ft
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setInspectorCollapsed(false);
                setRightPanelMode((m) => (m === 'layers' ? 'entity' : 'layers'));
              }}
              className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
            >
              <Layers className="w-3 h-3" />
              CAD Layers ({effectiveCadLayers.filter((l) => l.visible).length}/{effectiveCadLayers.length})
            </button>
            <button
              type="button"
              onClick={() => setShowDiagnostics((d) => !d)}
              className={`inline-flex items-center gap-1 px-2 py-1 border rounded cursor-pointer ${
                showDiagnostics ? 'bg-[#A64E35] text-white border-[#A64E35]' : 'bg-[#FBF7F2] border-[#D8CBBF]'
              }`}
            >
              <Code2 className="w-3 h-3" />
              Diagnostics
              {floorDiagnosticsSummary && floorDiagnosticsSummary.issueCount > 0 && (
                <span className="font-mono text-[10px] text-[#B42318]">
                  ({floorDiagnosticsSummary.issueCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowShortcuts((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 bg-[#FBF7F2] border border-[#D8CBBF] rounded cursor-pointer"
            >
              <Keyboard className="w-3 h-3" />
              Keys
            </button>
          </div>
        )}

        {overlaysTrayOpen && (
          <div className="px-3.5 py-2 bg-white border-b border-[#E8E2D5] flex flex-wrap items-center gap-1.5">
            {(
              [
                ['siteBoundary', 'Site Boundary'],
                ['zones8', '8 Directions'],
                ['zones16', '16 Zones'],
                ['mandala', '81-Pada'],
                ['devta45', '45-Devta'],
                ['mepLayer', 'MEP & Beams'],
                ['brahmasthan', 'Brahmasthan'],
                ['energyFlow', 'Energy Flow'],
                ['daylightRays', 'Daylight Rays'],
                ['ventilationFlow', 'Airflow'],
                ['openingAudit', 'Swing Audit'],
                ['defects', 'Defect Heat'],
                ['furniture', 'Furniture'],
                ['dimensions', 'Dimensions'],
                ['grid', 'CAD Grid'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                  layers[key]
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {showShortcuts && (
          <div className="px-4 py-2 bg-[#161210] text-[#DCE6DF] border-b border-[#25362D] flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] font-mono">
            <span><strong className="text-[#DF8565]">V</strong> Select</span>
            <span><strong className="text-[#DF8565]">R</strong> Room</span>
            <span><strong className="text-[#DF8565]">P</strong> Poly</span>
            <span><strong className="text-[#DF8565]">C</strong> Calibrate</span>
            <span><strong className="text-[#DF8565]">W</strong> Wall</span>
            <span><strong className="text-[#DF8565]">D</strong> Door</span>
            <span><strong className="text-[#DF8565]">N</strong> Window</span>
            <span><strong className="text-[#DF8565]">M</strong> Ruler</span>
            <span><strong className="text-[#DF8565]">G</strong> Snap</span>
            <span><strong className="text-[#DF8565]">Ctrl+D</strong> Dup</span>
            <span><strong className="text-[#DF8565]">0</strong> Fit</span>
          </div>
        )}
        {blueprintBarOpen && (() => {
          const bp = defaultBlueprintConfig();
          return (
            <div className="px-4 py-2.5 bg-[#F5F2EA] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={blueprintInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.pdf"
                  onChange={handleBlueprintUnderlayUpload}
                  className="hidden"
                />
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#8C7036] font-semibold flex items-center gap-1">
                  <ImageIcon className="w-3.5 h-3.5" />
                  Blueprint Tracer
                </span>
                <button
                  type="button"
                  onClick={() => blueprintInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3 text-[#A64E35]" />
                  {floor?.rasterPreviewDataUrl ? 'Replace Underlay Image/PDF' : 'Load Underlay Image/PDF'}
                </button>
                <button
                  type="button"
                  disabled={!floor?.rasterPreviewDataUrl}
                  onClick={() => {
                    setMeasureMode(false);
                    setNorthPlaceMode(false);
                    setPolyDraftPts([]);
                    setDraftTool('select');
                    setCalibratePts([]);
                    setCalibrateScaleMode((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border rounded cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                    calibrateScaleMode
                      ? 'bg-[#B42318] text-white border-[#B42318]'
                      : 'bg-[#A64E35] text-white border-[#A64E35] hover:bg-[#A64E35]'
                  }`}
                >
                  <Ruler className="w-3 h-3 text-[#DF8565]" />
                  {calibrateScaleMode ? 'Calibration Active (Click 2 Pts)' : 'Calibrate Scale (2-Pt)'}
                </button>
                {bp.calibrationSummary && (
                  <span className="font-mono text-[11px] text-[#9E533B] tabular-nums">
                    {bp.calibrationSummary}
                  </span>
                )}
              </div>

              {floor?.rasterPreviewDataUrl && (
                <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 text-[#4A524D] font-mono tabular-nums">
                    Opacity {Math.round(bp.opacity * 100)}%
                    <input
                      type="range"
                      min="0.15"
                      max="1"
                      step="0.05"
                      value={bp.opacity}
                      onChange={(e) => void handleUpdateBlueprintConfig({ opacity: parseFloat(e.target.value) })}
                      className="w-20 accent-[#A64E35] cursor-pointer"
                    />
                  </label>
                  <div className="inline-flex items-center gap-0.5 bg-white border border-[#D8CBBF] rounded overflow-hidden font-mono text-[10px]">
                    <span className="px-1.5 py-0.5 bg-[#FBF7F2] text-[#5A625E] border-r border-[#D8CBBF]">Nudge</span>
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ offsetXFt: Number((bp.offsetXFt - 0.5).toFixed(2)) })}
                      className="px-1.5 py-0.5 hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge Left 0.5 ft"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ offsetXFt: Number((bp.offsetXFt + 0.5).toFixed(2)) })}
                      className="px-1.5 py-0.5 hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge Right 0.5 ft"
                    >
                      →
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ offsetYFt: Number((bp.offsetYFt - 0.5).toFixed(2)) })}
                      className="px-1.5 py-0.5 hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge Up 0.5 ft"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ offsetYFt: Number((bp.offsetYFt + 0.5).toFixed(2)) })}
                      className="px-1.5 py-0.5 hover:bg-[#EAE0D5] cursor-pointer"
                      title="Nudge Down 0.5 ft"
                    >
                      ↓
                    </button>
                  </div>
                  <div className="inline-flex items-center gap-1 bg-white border border-[#D8CBBF] rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ rotationDeg: Number(((bp.rotationDeg || 0) - 1).toFixed(1)) })}
                      className="hover:text-[#A64E35] cursor-pointer"
                      title="Rotate -1°"
                    >
                      -1°
                    </button>
                    <span className="text-[#5A625E]">{bp.rotationDeg || 0}°</span>
                    <button
                      type="button"
                      onClick={() => void handleUpdateBlueprintConfig({ rotationDeg: Number(((bp.rotationDeg || 0) + 1).toFixed(1)) })}
                      className="hover:text-[#A64E35] cursor-pointer"
                      title="Rotate +1°"
                    >
                      +1°
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateBlueprintConfig({
                        opacity: 0.72,
                        offsetXFt: 0,
                        offsetYFt: 0,
                        scaleMultiplier: 1,
                        rotationDeg: 0,
                      })
                    }
                    className="px-2 py-0.5 bg-white hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded text-[11px] cursor-pointer"
                  >
                    Reset Align
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* 1-Click Multi-View CAD Sheet Recovery Banner */}
      {needsMultiViewRepair && (
        <div className="bg-[#FFF7ED] border border-[#E5B87B] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 max-w-3xl">
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-[#7C2D12]">
                Multi-View CAD Sheet Detected
              </div>
              <p className="text-[#9A3412] leading-relaxed">
                This saved DXF sheet includes elevation sections and outer framing boxes. Click to isolate the real floor plan and extract clean rooms.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={repairingCad}
            onClick={() => void handleRepairMultiViewCad()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5 text-[#E6D5A9]" />
            {repairingCad ? 'Isolating Floor Plan...' : 'Fix Multi-View CAD Plan'}
          </button>
        </div>
      )}

      {/* Upload Feedback Banner */}
      {(uploadStatus.message || uploadStatus.error) && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs leading-relaxed ${
            uploadStatus.error
              ? 'bg-[#FDF1F0] border-[#F3C9C5] text-[#8E1C13]'
              : 'bg-[#F5EBE4] border-[#E0C9BA] text-[#2B211C]'
          }`}
        >
          {uploadStatus.error || uploadStatus.message}
        </div>
      )}

      {/* Engineering Workbench: Schedules, Auto-Framing/MEP, Ayadi & 32-Pada, GFC Plot & Review Pins */}
      {workbenchOpen && floor && (
        <CadEngineeringWorkbench
          open={workbenchOpen}
          initialTab={workbenchTab}
          project={project}
          analysis={analysis}
          floor={floor}
          activeFloorIdx={activeFloorIdx}
          onClose={() => setWorkbenchOpen(false)}
          onCommitFloorPatch={(mutator, label) => commitFloorPatch(mutator, label)}
          onSelectRoom={(rid) => {
            selectAndSyncRoom(rid);
          }}
          onNotify={(msg) => pushCadLog(msg, 'ok')}
        />
      )}

      {/* Raw CAD / SVG / DXF / PDF JSON Diagnostic Inspector */}
      {showDiagnostics && (
        <CadDiagnosticsDrawer
          floor={floor}
          northAngleDeg={project.northAngleDeg}
          northConfirmed={project.northConfirmed}
          onClose={() => setShowDiagnostics(false)}
          onSelectRoom={(rid) => setSelectedRoomId(rid)}
          onRepairCoordinates={async (repairedRooms) => {
            await updateCurrentFloorRooms(repairedRooms);
            setUploadStatus({
              loading: false,
              message: `Clamped ${repairedRooms.length} room geometries cleanly within the ${floor.widthFt}×${floor.heightFt} ft floor envelope.`,
            });
          }}
        />
      )}

      {/* Quiet Real-Time Clash / ADA Clearance Audit Rail */}
      {clashRailOpen && (
        <div className="bg-white border border-[#DDD2C6] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B] font-semibold mr-1">
            Live Audit ({clashIssues.length})
          </span>
          {clashIssues.length === 0 ? (
            <span className="text-[#9E533B] text-[11px] font-medium">
              Zero door-swing clashes, ADA clearance pinches, beam-over-bed conflicts, or steep risers detected.
            </span>
          ) : (
            clashIssues.slice(0, 6).map((iss) => (
              <div
                key={iss.id}
                className={`inline-flex items-center gap-2 px-2 py-1 rounded border text-[11px] ${
                  iss.severity === 'critical'
                    ? 'bg-[#B42318]/8 border-[#B42318]/30 text-[#B42318]'
                    : 'bg-[#B45309]/8 border-[#B45309]/30 text-[#7A3B04]'
                }`}
              >
                <span className="font-medium">{iss.title}</span>
                {iss.autoFixLabel && iss.fixType && (
                  <button
                    type="button"
                    onClick={() => handleApplyClashFix(iss)}
                    className="px-1.5 py-0.5 text-[9px] font-mono uppercase bg-[#A64E35] text-white rounded cursor-pointer"
                  >
                    {iss.autoFixLabel}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Main CAD Viewport + Optional 3D Split + Collapsible Right Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className={`${inspectorCollapsed && !creatorOpen ? 'xl:col-span-12' : 'xl:col-span-8'} space-y-3`}>
          {split3DOpen ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {renderPlanCanvas(false)}
              <CadInline3DPreview
                floor={floor}
                onClose={() => setSplit3DOpen(false)}
                onOpenFull3D={onNavigate ? () => onNavigate('studio_3d') : undefined}
              />
            </div>
          ) : compareMode === 'split' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {renderPlanCanvas(false)}
              {renderPlanCanvas(true)}
            </div>
          ) : (
            renderPlanCanvas(false)
          )}

          {/* Sleek AutoCAD-Style Bottom Command Console + Quick Aliases + Mode Toggles */}
          <CadCommandConsole
            activeCommandId={activeCadCmdId}
            promptText={cadPromptText}
            inputValue={cadInputValue}
            onInputChange={setCadInputValue}
            onSubmitInput={handleSubmitCadInput}
            onDispatchCommand={dispatchCadCommand}
            onCancelCommand={cancelCadCommand}
            logs={cadLogs}
            commandHistory={cadCmdHistory}
            cursorPt={cursorHud ? { x: cursorHud.x, y: cursorHud.y } : { x: 0, y: 0 }}
            gridEnabled={snapToGrid}
            orthoEnabled={orthoEnabled}
            polarEnabled={polarEnabled}
            osnapEnabled={osnapEnabled}
            dynInputEnabled={dynInputEnabled}
            darkSheetEnabled={darkSheetEnabled}
            doubleWallThicknessIn={doubleWallThicknessIn}
            onToggleGrid={() => setSnapToGrid((v) => !v)}
            onToggleOrtho={() => setOrthoEnabled((v) => !v)}
            onTogglePolar={() => setPolarEnabled((v) => !v)}
            onToggleOsnap={() => setOsnapEnabled((v) => !v)}
            onToggleDyn={() => setDynInputEnabled((v) => !v)}
            onToggleDarkSheet={() => setDarkSheetEnabled((v) => !v)}
            onCycleWallThickness={() => setDoubleWallThicknessIn((t) => (t === 4.5 ? 6 : t === 6 ? 9 : t === 9 ? 12 : 4.5))}
            onOpenRadial={() => setCadRadialState({ open: true, x: window.innerWidth / 2, y: window.innerHeight / 2 })}
            inputRef={cadInputRef}
          />

          {/* Auto-Generated Orthographic Elevations & Cross-Sections Sheet */}
          {elevationsOpen && (
            <ElevationSectionView
              floors={project.floors}
              activeFloorIdx={activeFloorIdx}
              projectName={project.name}
              cutXFt={cutXFt}
              cutYFt={cutYFt}
              stackAllFloors={stackAllFloors}
              onCutXChange={setCutXFt}
              onCutYChange={setCutYFt}
              onToggleStackAllFloors={() => setStackAllFloors((v) => !v)}
              activeView={elevationView}
              onChangeView={setElevationView}
              onClose={() => setElevationsOpen(false)}
            />
          )}

          {/* True North Calibration Bar */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Compass className="w-4 h-4 text-[#9E533B]" />
              <div>
                <div className="text-xs font-semibold text-[#231C18]">
                  Geographical True North Calibration
                </div>
                <div className="text-xs text-[#5A625E]">
                  All directional zones compute azimuth from this confirmed North vector, not screen-top.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={0}
                max={355}
                step={5}
                disabled={project.northConfirmed}
                value={project.northAngleDeg}
                onChange={(e) => onUpdateProject({ northAngleDeg: Number(e.target.value) })}
                className="w-36 accent-[#A64E35] cursor-pointer disabled:opacity-40"
              />
              <span className="font-mono text-xs tabular-nums w-10 text-right text-[#231C18]">
                {project.northAngleDeg}°
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateProject({ northAngleDeg: (project.northAngleDeg + 90) % 360 })
                }
                disabled={project.northConfirmed}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-[#F7F2EC] hover:bg-[#EAE0D5] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <RotateCw className="w-3 h-3" />
                +90°
              </button>
              <button
                type="button"
                onClick={() => onUpdateProject({ northConfirmed: !project.northConfirmed })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  project.northConfirmed
                    ? 'bg-[#F5EBE4] text-[#A64E35] border-[#B7D6C4]'
                    : 'bg-[#FBF5EA] text-[#8E530B] border-[#E7CFA2]'
                }`}
              >
                {project.northConfirmed ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    North Locked
                  </>
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    Confirm & Lock North
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right Inspector Column: Parametric Creator Drawer or Spatial/Layer Inspector */}
        <div className={`${inspectorCollapsed && !creatorOpen ? 'hidden' : 'xl:col-span-4'} space-y-3`}>
          {creatorOpen && (
            <CadParametricCreatorDrawer
              open={creatorOpen}
              onClose={() => setCreatorOpen(false)}
              activeTab={creatorTab}
              onChangeTab={setCreatorTab}
              projectName={project.name}
              northAngleDeg={project.northAngleDeg}
              floor={floor}
              selectedRoom={selectedRoom}
              studioLibrary={studioLibrary}
              onSaveLibraryItem={async (params) => {
                await saveStudioLibraryItem(params);
              }}
              onDeleteLibraryItem={async (id) => {
                await deleteStudioLibraryItem(id);
              }}
              onCommitFloorPatch={commitFloorPatch}
              aiPreview={aiCadPreview}
              onSetAiPreview={setAiCadPreview}
              onApplyAiPreview={handleApplyAiCadPreview}
              onToast={(msg) => setUploadStatus({ loading: false, message: msg })}
            />
          )}
          <div className={inspectorCollapsed ? 'hidden' : 'space-y-3'}>
          <div className="flex items-center gap-1 p-1 bg-[#EAE0D5] rounded-lg border border-[#DDD2C6]">
            <button
              type="button"
              onClick={() => setRightPanelMode('entity')}
              className={`flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                rightPanelMode === 'entity'
                  ? 'bg-white text-[#231C18] shadow-xs'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              Room Inspector
            </button>
            <button
              type="button"
              onClick={() => setRightPanelMode('layers')}
              className={`flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                rightPanelMode === 'layers'
                  ? 'bg-white text-[#231C18] shadow-xs'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              Layer Inspector ({effectiveCadLayers.length})
            </button>
          </div>

          {rightPanelMode === 'layers' ? (
            <CadLayerInspectorPanel
              layers={effectiveCadLayers}
              analysis={analysis}
              sourceFileName={floor.sourceFileName}
              drawingFormat={floor.drawingFormat}
              hasVectorPrimitives={Boolean(floor.cadVectorPrimitives && floor.cadVectorPrimitives.length > 0)}
              onChangeLayers={(next) => void handleUpdateCadLayers(next)}
              onResetLayers={() => void handleResetCadLayers()}
              onClose={() => setRightPanelMode('entity')}
            />
          ) : (
            <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#231C18]">
                    Spatial Entity Inspector
                  </h3>
                  <p className="text-xs text-[#5A625E] mt-0.5">
                Select any room on the drawing to inspect or correct geometry.
              </p>
            </div>
            <Eye className="w-4 h-4 text-[#5A625E]" />
          </div>

          {selectedRoom && selectedRoomAnalysis ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs text-[#5A625E] font-mono tabular-nums">
                    Zone {selectedRoomAnalysis.direction16} · {selectedRoomAnalysis.azimuthDeg}° Azimuth ·{' '}
                    {selectedRoomAnalysis.areaSqFt} sq ft
                  </div>
                  <div className="text-base font-display font-semibold text-[#231C18] mt-0.5">
                    {selectedRoom.name}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#A64E35]">
                    {selectedRoomAnalysis.score}/100
                  </div>
                  <div className="text-[11px] text-[#5A625E] capitalize">
                    {selectedRoomAnalysis.status}
                  </div>
                </div>
              </div>

              {/* Editable Properties (Correction Loop) */}
              <div className="space-y-3 pt-2 border-t border-[#EAE0D5]">
                <div>
                  <label className="block text-xs font-medium text-[#5A625E] mb-1">
                    Room Label
                  </label>
                  <input
                    type="text"
                    value={selectedRoom.name}
                    onChange={(e) => handleRoomFieldChange(selectedRoom.id, { name: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A625E] mb-1">
                    Architectural Classification
                  </label>
                  <select
                    value={selectedRoom.roomType}
                    onChange={(e) =>
                      handleRoomFieldChange(selectedRoom.id, { roomType: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                  >
                    {Object.values(ROOM_RULES).map((r) => (
                      <option key={r.type} value={r.type}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                      X Offset (ft)
                    </label>
                    <input
                      type="number"
                      step={1}
                      value={selectedRoom.x}
                      onChange={(e) =>
                        handleRoomFieldChange(selectedRoom.id, { x: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                      Y Offset (ft)
                    </label>
                    <input
                      type="number"
                      step={1}
                      value={selectedRoom.y}
                      onChange={(e) =>
                        handleRoomFieldChange(selectedRoom.id, { y: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                      Width (ft)
                    </label>
                    <input
                      type="number"
                      min={4}
                      max={100}
                      value={selectedRoom.width}
                      onChange={(e) =>
                        handleRoomFieldChange(selectedRoom.id, {
                          width: Math.max(4, Number(e.target.value)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                      Depth (ft)
                    </label>
                    <input
                      type="number"
                      min={4}
                      max={100}
                      value={selectedRoom.height}
                      onChange={(e) =>
                        handleRoomFieldChange(selectedRoom.id, {
                          height: Math.max(4, Number(e.target.value)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A625E] mb-1">
                    Primary Door Wall
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['N', 'E', 'S', 'W'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleRoomFieldChange(selectedRoom.id, { doorWall: w })}
                        className={`py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                          selectedRoom.doorWall === w
                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6]'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A625E] mb-1">
                    Window Walls (Click to Toggle Glazing)
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['N', 'E', 'S', 'W'] as const).map((w) => {
                      const active = (selectedRoom.windowWalls || []).includes(w);
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => {
                            const cur = selectedRoom.windowWalls || [];
                            const next = active ? cur.filter((x) => x !== w) : [...cur, w];
                            void handleRoomFieldChange(selectedRoom.id, { windowWalls: next });
                          }}
                          className={`py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#2B7A9B] text-white border-[#2B7A9B]'
                              : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6]'
                          }`}
                        >
                          {w}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSplitRoom(selectedRoom, 'vertical')}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Scissors className="w-3 h-3" />
                    Split Vertically
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSplitRoom(selectedRoom, 'horizontal')}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Scissors className="w-3 h-3" />
                    Split Horizontally
                  </button>
                </div>
              </div>

              {/* Instant Vastu Readout */}
              <div className="pt-3 border-t border-[#EAE0D5] space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#5A625E]">Ideal Zones</span>
                  <span className="font-mono font-medium text-[#231C18]">
                    {selectedRoomAnalysis.idealZones.join(' · ')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A625E]">Element</span>
                  <span className="font-medium text-[#231C18]">{selectedRoomAnalysis.element}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A625E]">Brahmasthan Overlap</span>
                  <span className="font-mono tabular-nums text-[#231C18]">
                    {selectedRoomAnalysis.brahmasthanOverlapPct}%
                  </span>
                </div>
                <p className="text-[#5A625E] leading-relaxed pt-1">
                  {selectedRoomAnalysis.recommendedArrangement}
                </p>
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-[#EAE0D5] flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onAskAiAboutRoom(selectedRoom.name, selectedRoomAnalysis.direction16)
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Consult AI on This Room
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRoom(selectedRoom.id)}
                  className="p-2 text-[#B42318] hover:bg-[#FDF1F0] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer"
                  title="Remove Room"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[#5A625E]">
              <Grid className="w-6 h-6 mx-auto mb-2 text-[#9E9B90]" />
              Select a room on the CAD canvas to inspect dimensions, directional zone, and Vastu conformance.
            </div>
          )}
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Smart Area Schedule & Daylight / Cross-Ventilation Audit Deck */}
      {(() => {
        const areaSchedule = computeFloorAreaSchedule(floor, project.northAngleDeg);
        const ventilationAudit = computeFloorVentilationAudit(floor, project.northAngleDeg);
        return (
          <div className="atelier-card rounded-xl overflow-hidden">
            <div className="bg-[#161210] text-[#F7F2EC] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2520]">
              <div className="flex items-center gap-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                    Automated Quantity Take-Off &amp; Passive Microclimate Audit
                  </div>
                  <h3 className="font-editorial text-lg font-semibold text-[#F7F2EC]">
                    {floor.label} — Area Schedule &amp; Ventilation Intelligence
                  </h3>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap items-center p-0.5 bg-[#1B2721] border border-[#2D4036] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAuditTab('area')}
                    className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      auditTab === 'area' ? 'bg-[#C86446] text-[#161210]' : 'text-[#C2CFC8] hover:text-white'
                    }`}
                  >
                    Area Schedule ({areaSchedule.netCarpetSqFt.toLocaleString()} ft²)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuditTab('openings');
                      setLayers((prev) => ({ ...prev, openingAudit: true }));
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      auditTab === 'openings'
                        ? 'bg-[#C86446] text-[#161210]'
                        : 'text-[#C2CFC8] hover:text-white'
                    }`}
                  >
                    <DoorOpen className="w-3.5 h-3.5" />
                    Swing &amp; Pada ({openingAuditReport.score}/100
                    {openingAuditReport.conflictOpeningIds.length > 0
                      ? ` · ${openingAuditReport.conflictOpeningIds.length} issues`
                      : ''}
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditTab('ventilation')}
                    className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      auditTab === 'ventilation'
                        ? 'bg-[#C86446] text-[#161210]'
                        : 'text-[#C2CFC8] hover:text-white'
                    }`}
                  >
                    <Wind className="w-3.5 h-3.5" />
                    Ventilation ({ventilationAudit.overallVentilationScore}/100)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuditTab('devta45');
                      setLayers((prev) => ({ ...prev, devta45: true }));
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      auditTab === 'devta45'
                        ? 'bg-[#C86446] text-[#161210]'
                        : 'text-[#C2CFC8] hover:text-white'
                    }`}
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    45-Devta &amp; Marma (
                    {padavinyasaReport
                      ? Math.round(
                          (padavinyasaReport.clearMarmaCount /
                            Math.max(1, padavinyasaReport.marmaPoints.length)) *
                            100
                        )
                      : 100}
                    %)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuditTab('mep');
                      setLayers((prev) => ({ ...prev, mepLayer: true }));
                    }}
                    className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      auditTab === 'mep'
                        ? 'bg-[#C86446] text-[#161210]'
                        : 'text-[#C2CFC8] hover:text-white'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    MEP &amp; Beams ({mepAuditReport?.score ?? 100}/100)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportAreaScheduleCsv(areaSchedule, project.name),
                      `${project.name.replace(/\s+/g, '_')}_Area_Schedule.csv`,
                      'text/csv'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F7F2EC] bg-[#1D3B2D] hover:bg-[#254A39] border border-[#345B49] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#DF8565]" />
                  Export CSV
                </button>
              </div>
            </div>

            {auditTab === 'area' ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Net Carpet</div>
                    <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                      {areaSchedule.netCarpetSqFt.toLocaleString()} ft²
                    </div>
                    <div className="text-[11px] font-mono text-[#787F7A] tabular-nums">
                      {areaSchedule.netCarpetSqM} m²
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Efficiency</div>
                    <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                      {areaSchedule.efficiencyPct}%
                    </div>
                    <div className="text-[11px] text-[#787F7A]">Carpet / Footprint</div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Habitable</div>
                    <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                      {areaSchedule.habitableSqFt.toLocaleString()} ft²
                    </div>
                    <div className="text-[11px] text-[#787F7A]">Living / Beds / Study</div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Wet &amp; Service</div>
                    <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                      {areaSchedule.wetServiceSqFt.toLocaleString()} ft²
                    </div>
                    <div className="text-[11px] font-mono text-[#787F7A] tabular-nums">
                      {areaSchedule.wetRatioPct}% of carpet
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Wall Perimeter</div>
                    <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                      {areaSchedule.totalWallPerimeterFt} rft
                    </div>
                    <div className="text-[11px] text-[#787F7A]">Linear partition run</div>
                  </div>
                </div>

                <div className="overflow-x-auto border border-[#DDD2C6] rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
                      <tr>
                        <th className="py-2 px-3">Space</th>
                        <th className="py-2 px-3">16-Zone</th>
                        <th className="py-2 px-3">Group</th>
                        <th className="py-2 px-3 text-right">Dimensions</th>
                        <th className="py-2 px-3 text-right">Area (sq.ft)</th>
                        <th className="py-2 px-3 text-right">Area (sq.m)</th>
                        <th className="py-2 px-3 text-right">Share</th>
                        <th className="py-2 px-3 text-right">Openings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE0D5]">
                      {areaSchedule.items.map((item) => (
                        <tr
                          key={item.roomId}
                          onClick={() => selectAndSyncRoom(item.roomId)}
                          className={`cursor-pointer transition-colors ${
                            selectedRoomId === item.roomId ? 'bg-[#F5EBE4]' : 'hover:bg-[#F7F2EC]'
                          }`}
                        >
                          <td className="py-2 px-3 font-medium text-[#231C18]">{item.roomName}</td>
                          <td className="py-2 px-3 font-mono text-[#A64E35]">{item.zone16}</td>
                          <td className="py-2 px-3 capitalize text-[#5A625E]">
                            {item.categoryGroup.replace('_', ' ')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#3F4743]">
                            {item.widthFt}×{item.heightFt} ft
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-[#231C18]">
                            {item.areaSqFt}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#5A625E]">
                            {item.areaSqM}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#5A625E]">
                            {item.sharePct}%
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#5A625E]">
                            D:{item.doorWall} · W:{item.windowCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : auditTab === 'ventilation' ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Microclimate Score</div>
                    <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                      {ventilationAudit.overallVentilationScore}/100
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Cross-Ventilated</div>
                    <div className="font-mono text-base font-semibold text-[#9E533B] tabular-nums mt-0.5">
                      {ventilationAudit.crossVentilatedCount} / {ventilationAudit.rooms.length}
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Morning East/North Lit</div>
                    <div className="font-mono text-base font-semibold text-[#9E533B] tabular-nums mt-0.5">
                      {ventilationAudit.morningDaylightCount} spaces
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Needs Shaft / Skylight</div>
                    <div className="font-mono text-base font-semibold text-[#B42318] tabular-nums mt-0.5">
                      {ventilationAudit.internalRoomsNeedingShaft} spaces
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ventilationAudit.rooms.map((va) => (
                    <div
                      key={va.roomId}
                      onClick={() => selectAndSyncRoom(va.roomId)}
                      className={`p-3.5 border rounded-lg cursor-pointer transition-colors ${
                        selectedRoomId === va.roomId
                          ? 'bg-[#F5EBE4] border-[#A64E35]'
                          : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#C86446]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-xs text-[#231C18]">{va.roomName}</div>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            va.score >= 78
                              ? 'text-[#9E533B]'
                              : va.score >= 60
                                ? 'text-[#9E533B]'
                                : 'text-[#B42318]'
                          }`}
                        >
                          {va.score}/100
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#5A625E] mt-1">
                        True Windows: {va.trueWindowDirections.length > 0 ? va.trueWindowDirections.join(', ') : 'None (Interior)'} ·{' '}
                        {va.hasCrossVentilation ? 'Cross-Breeze Active' : 'Single-Sided Airflow'}
                      </div>
                      <p className="text-[11px] text-[#3F4743] mt-1.5 leading-relaxed">
                        {va.recommendation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : auditTab === 'devta45' && padavinyasaReport ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Marma Integrity</div>
                    <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                      {Math.round(
                        (padavinyasaReport.clearMarmaCount /
                          Math.max(1, padavinyasaReport.marmaPoints.length)) *
                          100
                      )}
                      /100
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Brahmasthan Purity</div>
                    <div className="font-mono text-base font-semibold text-[#9E533B] tabular-nums mt-0.5">
                      {padavinyasaReport.brahmaPurityScore}%
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Harmonious Padas</div>
                    <div className="font-mono text-base font-semibold text-[#9E533B] tabular-nums mt-0.5">
                      {padavinyasaReport.harmoniousCellCount} / 81
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Strained Devtas</div>
                    <div className="font-mono text-base font-semibold text-[#B42318] tabular-nums mt-0.5">
                      {padavinyasaReport.strainedCellCount} cells
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#3F4743] bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg px-4 py-2.5 leading-relaxed">
                  9×9 Paramasayika Mandala audit: {padavinyasaReport.clearMarmaCount} of{' '}
                  {padavinyasaReport.marmaPoints.length} sensitive Marma &amp; Vansha intersections are clear, with{' '}
                  {padavinyasaReport.brahmaPurityScore}% central Brahmasthan purity and{' '}
                  {padavinyasaReport.harmoniousCellCount} harmonious Devta cells.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {padavinyasaReport.marmaPoints.map((mp) => (
                    <div
                      key={mp.id}
                      className={`p-3.5 rounded-lg border ${
                        mp.status === 'obstructed'
                          ? 'bg-[#FDF2F1] border-[#F2C6C2]'
                          : 'bg-[#F7F2EC] border-[#DDD2C6]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-[#231C18]">{mp.label}</span>
                        <span
                          className={`font-mono text-[10px] uppercase font-semibold ${
                            mp.status === 'obstructed' ? 'text-[#B42318]' : 'text-[#9E533B]'
                          }`}
                        >
                          {mp.status === 'obstructed' ? 'Obstructed' : 'Clear'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#5A625E] mt-0.5">
                        Grid ({Math.round(mp.xNorm * 9)}, {Math.round(mp.yNorm * 9)}) · {mp.xFt}ft, {mp.yFt}ft
                      </div>
                      <p className="text-[11px] text-[#3F4743] mt-1.5 leading-relaxed">
                        {mp.status === 'obstructed' && mp.obstructingEntity
                          ? `Blocked by ${mp.obstructingEntity}: ${mp.guidance}`
                          : mp.guidance}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : mepAuditReport ? (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="grid grid-cols-3 gap-3 flex-1 min-w-[260px]">
                    <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">MEP Vastu Score</div>
                      <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                        {mepAuditReport.score}/100
                      </div>
                    </div>
                    <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Placed Elements</div>
                      <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                        {mepAuditReport.totalElements} nodes
                      </div>
                    </div>
                    <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">Critical Clashes</div>
                      <div className="font-mono text-base font-semibold text-[#B42318] tabular-nums mt-0.5">
                        {mepAuditReport.criticalCount}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAutoSeedMep()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Wrench className="w-3.5 h-3.5 text-[#DF8565]" />
                      Auto-Seed MEP Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftTool('place_mep')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      + Place on Canvas
                    </button>
                  </div>
                </div>

                {mepAuditReport.findings.length === 0 ? (
                  <div className="p-6 text-center bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-xs text-[#5A625E]">
                    No MEP or structural beam markers on this floor yet. Click <strong>Auto-Seed MEP Grid</strong> or select <strong>Place MEP / Beam</strong> in the Drafting Tools bar to audit columns, overhead beams, plumbing risers, and electrical panels.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {mepAuditReport.findings.map((f) => (
                      <div
                        key={f.id}
                        className={`p-3.5 rounded-lg border ${
                          f.severity === 'critical'
                            ? 'bg-[#FDF2F1] border-[#F2C6C2]'
                            : f.severity === 'moderate'
                              ? 'bg-[#FCF6EC] border-[#EBD4A7]'
                              : 'bg-[#F5EBE4] border-[#E0C9BA]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-[#231C18]">{f.title}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] uppercase text-[#5A625E]">
                              {f.zone} · {f.severity}
                            </span>
                            {f.elementId && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveMep(f.elementId!)}
                                className="text-[10px] text-[#B42318] hover:underline cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-[#3F4743] mt-1 leading-relaxed">{f.detail}</p>
                        <p className="text-[11px] font-medium text-[#A64E35] mt-1.5">
                          Action: {f.remedy}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : auditTab === 'openings' ? (
              <div className="p-5 space-y-4">
                {/* Summary KPI Strip & One-Click Batch Fix */}
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[11px] text-[#5A625E]">Opening Vastu Score</div>
                    <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                      {openingAuditReport.score}/100
                    </div>
                    <div className="text-[11px] font-mono text-[#787F7A] tabular-nums">
                      {openingAuditReport.doorCount} doors · {openingAuditReport.windowCount} windows
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[11px] text-[#5A625E]">Swing Direction (CW / CCW)</div>
                    <div className="font-mono text-base font-semibold tabular-nums mt-0.5">
                      <span className="text-[#15803D]">↻ {openingAuditReport.clockwiseCount}</span>
                      <span className="text-[#9E9B90] mx-1.5">/</span>
                      <span className={openingAuditReport.anticlockwiseCount > 0 ? 'text-[#DC2626]' : 'text-[#5A625E]'}>
                        ↺ {openingAuditReport.anticlockwiseCount}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#787F7A]">
                      {openingAuditReport.outwardDoorCount > 0
                        ? `${openingAuditReport.outwardDoorCount} outward door${openingAuditReport.outwardDoorCount === 1 ? '' : 's'}`
                        : 'Pradakshina swing check'}
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[11px] text-[#5A625E]">Ventilation Conflicts</div>
                    <div
                      className={`font-mono text-base font-semibold tabular-nums mt-0.5 ${
                        openingAuditReport.ventilationConflictCount > 0 ? 'text-[#D97706]' : 'text-[#15803D]'
                      }`}
                    >
                      {openingAuditReport.ventilationConflictCount}
                    </div>
                    <div className="text-[11px] text-[#787F7A]">Fixed, heat, or blocked</div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[11px] text-[#5A625E]">Main Entrance Pada</div>
                    <div
                      className={`font-mono text-sm font-semibold mt-0.5 truncate ${
                        openingAuditReport.mainEntrancePadaSummary?.rating === 'avoid'
                          ? 'text-[#DC2626]'
                          : openingAuditReport.mainEntrancePadaSummary?.rating === 'caution'
                          ? 'text-[#D97706]'
                          : 'text-[#A64E35]'
                      }`}
                    >
                      {openingAuditReport.mainEntrancePadaSummary
                        ? `${openingAuditReport.mainEntrancePadaSummary.padaCode} · ${openingAuditReport.mainEntrancePadaSummary.padaName}`
                        : project.siteData.mainGatePada || 'Unassigned'}
                    </div>
                    <div className="text-[11px] text-[#787F7A] capitalize">
                      {openingAuditReport.mainEntrancePadaSummary
                        ? `${openingAuditReport.mainEntrancePadaSummary.rating} threshold`
                        : 'Select a door to mark Main Entry'}
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg flex flex-col justify-between gap-2">
                    <div className="text-[11px] text-[#5A625E]">Clockwise Correction</div>
                    <button
                      type="button"
                      onClick={() => void handleFixAllOpeningSwings()}
                      disabled={
                        openingAuditReport.anticlockwiseCount === 0 &&
                        openingAuditReport.outwardDoorCount === 0
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Fix All Swings (CW)
                    </button>
                  </div>
                </div>

                {/* Segmented Filter Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F3F1EA] border border-[#DDD2C6] rounded-lg">
                    {(
                      [
                        ['all', `All Openings (${openingAuditReport.totalOpenings})`],
                        ['conflicts', `Conflicts Only (${openingAuditReport.conflictOpeningIds.length})`],
                        ['swing', `Anti-Clockwise / Out (${openingAuditReport.anticlockwiseCount + openingAuditReport.outwardDoorCount})`],
                        ['ventilation', `Ventilation (${openingAuditReport.ventilationConflictCount})`],
                        ['pada', `Main Pada (${openingAuditReport.padaConflictCount})`],
                      ] as const
                    ).map(([fKey, fLabel]) => (
                      <button
                        key={fKey}
                        type="button"
                        onClick={() => setOpeningAuditFilter(fKey)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          openingAuditFilter === fKey
                            ? 'bg-white text-[#231C18] shadow-xs'
                            : 'text-[#5A625E] hover:text-[#231C18]'
                        }`}
                      >
                        {fLabel}
                      </button>
                    ))}
                  </div>
                  <div className="text-xs text-[#5A625E]">
                    Click any opening row to highlight it on the 2D floor plan and inspect swing arcs.
                  </div>
                </div>

                {/* Opening Swing, Ventilation & Pada Audit Table */}
                {(() => {
                  const filteredItems = openingAuditReport.items.filter((item) => {
                    if (openingAuditFilter === 'conflicts') return item.conflicts.length > 0;
                    if (openingAuditFilter === 'swing') {
                      return (
                        item.conflicts.includes('anticlockwise_swing') ||
                        item.conflicts.includes('outward_door_swing')
                      );
                    }
                    if (openingAuditFilter === 'ventilation') {
                      return item.ventilationStatus !== 'optimal';
                    }
                    if (openingAuditFilter === 'pada') {
                      return Boolean(item.padaCode);
                    }
                    return true;
                  });

                  if (openingAuditReport.totalOpenings === 0) {
                    return (
                      <div className="p-6 text-center bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2">
                        <p className="text-xs text-[#5A625E]">
                          No mapped door or window openings exist on this floor yet. Place openings using{' '}
                          <strong>Place Door</strong> or <strong>Place Window</strong> in the drafting bar, or import a CAD drawing.
                        </p>
                        <button
                          type="button"
                          onClick={() => setDraftTool('place_door')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-md cursor-pointer"
                        >
                          <DoorOpen className="w-3.5 h-3.5" />
                          Place First Door
                        </button>
                      </div>
                    );
                  }

                  if (filteredItems.length === 0) {
                    return (
                      <div className="p-5 text-center bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg text-xs text-[#A64E35]">
                        No conflicts found in this filter — all matching openings meet clockwise swing, ventilation, and Pada alignment guidelines.
                      </div>
                    );
                  }

                  return (
                    <div className="overflow-x-auto border border-[#DDD2C6] rounded-lg">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-[#F7F2EC] border-b border-[#DDD2C6] text-[11px] font-medium text-[#5A625E]">
                          <tr>
                            <th className="py-2.5 px-3">Opening &amp; Room</th>
                            <th className="py-2.5 px-3">Type · Wall</th>
                            <th className="py-2.5 px-3">Swing Direction</th>
                            <th className="py-2.5 px-3">Ventilation Alignment</th>
                            <th className="py-2.5 px-3">32-Pada Alignment</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EAE0D5]">
                          {filteredItems.map((item) => {
                            const isRowSelected =
                              selectedOpening?.roomId === item.roomId &&
                              selectedOpening?.openingId === item.openingId;
                            return (
                              <tr
                                key={`${item.roomId}_${item.openingId}`}
                                onClick={() => {
                                  setSelectedOpening({ roomId: item.roomId, openingId: item.openingId });
                                  selectAndSyncRoom(item.roomId);
                                  setLayers((prev) => ({ ...prev, openingAudit: true }));
                                }}
                                className={`cursor-pointer transition-colors ${
                                  isRowSelected
                                    ? 'bg-[#F5EBE4]'
                                    : item.overallStatus === 'critical'
                                    ? 'bg-[#FDF6F6] hover:bg-[#FCECEC]'
                                    : item.overallStatus === 'warning'
                                    ? 'bg-[#FFFBF2] hover:bg-[#FDF4E2]'
                                    : 'hover:bg-[#F7F2EC]'
                                }`}
                              >
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-mono font-semibold text-[#231C18] tabular-nums">
                                    {item.isMainEntrance ? '★ ' : ''}
                                    {item.code} · {item.widthFt.toFixed(1)}×{item.heightFt.toFixed(1)} ft
                                  </div>
                                  <div className="text-[11px] text-[#5A625E] mt-0.5">
                                    {item.roomName}
                                    {item.pairedRoomId ? ' · Shared Wall' : item.isExterior ? ' · Exterior' : ''}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top whitespace-nowrap">
                                  <div className="text-[#231C18] capitalize">
                                    {item.kind} ({item.leafStyle})
                                  </div>
                                  <div className="font-mono text-[11px] text-[#5A625E] mt-0.5">
                                    {item.wall} Wall · True {item.trueCompassDir}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top max-w-[240px]">
                                  <div
                                    className={`inline-flex items-center gap-1 font-mono font-semibold ${
                                      item.swingStatus === 'critical'
                                        ? 'text-[#DC2626]'
                                        : item.swingStatus === 'warning'
                                        ? 'text-[#B45309]'
                                        : 'text-[#15803D]'
                                    }`}
                                  >
                                    {item.swingRotation === 'anticlockwise' ? (
                                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                    ) : item.swingStatus === 'optimal' ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    {item.swingRotation === 'clockwise'
                                      ? 'Clockwise (CW)'
                                      : item.swingRotation === 'anticlockwise'
                                      ? 'Anti-Clockwise (CCW)'
                                      : item.swingRotation === 'double_balanced'
                                      ? 'Double Balanced'
                                      : item.swingRotation === 'sliding'
                                      ? 'Sliding Track'
                                      : 'Fixed Glazing'}
                                  </div>
                                  <div className="text-[11px] text-[#4B534E] mt-0.5 leading-snug">
                                    {item.swingNote}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top max-w-[230px]">
                                  <div
                                    className={`font-medium ${
                                      item.ventilationStatus === 'critical'
                                        ? 'text-[#DC2626]'
                                        : item.ventilationStatus === 'warning'
                                        ? 'text-[#B45309]'
                                        : 'text-[#15803D]'
                                    }`}
                                  >
                                    {item.ventilationStatus === 'critical'
                                      ? 'Critical Conflict'
                                      : item.ventilationStatus === 'warning'
                                      ? 'Ventilation Warning'
                                      : 'Aligned'}
                                  </div>
                                  <div className="text-[11px] text-[#4B534E] mt-0.5 leading-snug">
                                    {item.ventilationNote}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top max-w-[210px]">
                                  {item.padaCode ? (
                                    <>
                                      <div
                                        className={`font-mono font-semibold ${
                                          item.padaRating === 'avoid'
                                            ? 'text-[#DC2626]'
                                            : item.padaRating === 'caution'
                                            ? 'text-[#B45309]'
                                            : 'text-[#15803D]'
                                        }`}
                                      >
                                        {item.padaCode} · {item.padaName} ({item.padaRating})
                                      </div>
                                      <div className="text-[11px] text-[#4B534E] mt-0.5 leading-snug">
                                        {item.recommendedPadaCode
                                          ? `Recommended: ${item.recommendedPadaCode} (${item.recommendedPadaName})`
                                          : item.padaNote}
                                      </div>
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-[#9E9B90]">Interior opening</span>
                                  )}
                                </td>
                                <td
                                  className="py-2.5 px-3 align-top text-right whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedOpening({ roomId: item.roomId, openingId: item.openingId });
                                        selectAndSyncRoom(item.roomId);
                                        setLayers((prev) => ({ ...prev, openingAudit: true }));
                                        primarySvgRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                      }}
                                      className="px-2 py-1 text-[11px] text-[#231C18] bg-white hover:bg-[#F3F1EA] border border-[#D8D4C9] rounded cursor-pointer"
                                    >
                                      Locate
                                    </button>
                                    {item.quickFix && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleMutateOpening(item.roomId, item.openingId, item.quickFix!.patch)
                                        }
                                        className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded cursor-pointer"
                                      >
                                        {item.quickFix.label}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            ) : null}
          </div>
        );
      })()}

      {/* Interactive SKP / DWG / SVG / DXF / PDF + North Direction Marker Upload Modal */}
      <CadNorthUploadModal
        open={cadModalOpen}
        currentNorthAngleDeg={project.northAngleDeg}
        propertyCategory={project.category}
        existingRooms={floor.rooms}
        existingWidthFt={Math.round(bounds.width)}
        existingHeightFt={Math.round(bounds.height)}
        onClose={() => setCadModalOpen(false)}
        onApply={handleApplyCadUpload}
      />

      {/* AI Generative Floor Plan Auto-Replan Variant Studio Modal */}
      <ReplanVariantsModal
        open={replanModalOpen}
        project={project}
        analysis={analysis}
        activeFloorIdx={activeFloorIdx}
        onClose={() => setReplanModalOpen(false)}
        onApplyVariant={handleApplyReplanVariant}
      />

      {/* Pointer-Centered CAD & YQArch Radial Context Menu (Right-Click / Space) */}
      <CadRadialMenu
        open={cadRadialState.open}
        screenX={cadRadialState.x}
        screenY={cadRadialState.y}
        onClose={() => setCadRadialState((r) => ({ ...r, open: false }))}
        onSelectCommand={dispatchCadCommand}
      />
    </div>
  );
};
