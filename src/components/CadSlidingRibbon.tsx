import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlignLeft,
  ArrowUpDown,
  Box,
  ChevronDown,
  ChevronUp,
  Circle,
  Cloud,
  Code2,
  Columns,
  Combine,
  Compass,
  Copy,
  Crosshair,
  DoorOpen,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FlipHorizontal2,
  Grid3X3,
  Hexagon,
  Keyboard,
  Layers,
  LayoutGrid,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  Move,
  Palette,
  PanelRight,
  PenTool,
  Plus,
  Plug,
  Redo2,
  RotateCw,
  Ruler,
  Scan,
  Scissors,
  Search,
  Shapes,
  Sparkles,
  Spline,
  Square,
  Star,
  Sun,
  Tag,
  Trash2,
  Trees,
  Type,
  Undo2,
  Upload,
  Wand2,
  Wind,
  Wrench,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { NavSectionId } from '../types/vastu';

export type CadRibbonTabId =
  | 'home'
  | 'draw'
  | 'modify'
  | 'yqarch'
  | 'annotate'
  | 'vastu'
  | 'mep'
  | 'plugins'
  | 'views';

export interface CadOverlayState {
  grid: boolean;
  siteBoundary: boolean;
  zones8: boolean;
  zones16: boolean;
  mandala: boolean;
  devta45: boolean;
  mepLayer: boolean;
  brahmasthan: boolean;
  energyFlow: boolean;
  daylightRays: boolean;
  ventilationFlow: boolean;
  defects: boolean;
  openingAudit: boolean;
  furniture: boolean;
  dimensions: boolean;
  rasterUnderlay: boolean;
}

interface RibbonItem {
  id: string;
  label: string;
  alias?: string;
  icon: React.ComponentType<{ className?: string }>;
  highlight?: boolean;
  active?: boolean;
  onClick: () => void;
  title?: string;
}

interface RibbonGroup {
  label: string;
  items: RibbonItem[];
}

interface CadSlidingRibbonProps {
  draftTool: string;
  activeCadCmdId: string | null;
  onSelectDraftTool: (tool: string) => void;
  onDispatchCommand: (cmdId: string) => void;
  onQuickAddRoom: () => void;
  creatorOpen: boolean;
  onToggleCreator: () => void;
  elevationsOpen: boolean;
  onToggleElevations: () => void;
  split3DOpen: boolean;
  onToggleSplit3D: () => void;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
  moreToolsOpen: boolean;
  onToggleMoreTools: () => void;
  overlaysOpen?: boolean;
  onToggleOverlays?: () => void;
  diagnosticsOpen?: boolean;
  onToggleDiagnostics?: () => void;
  shortcutsOpen?: boolean;
  onToggleShortcuts?: () => void;
  clashCount: number;
  darkSheetEnabled: boolean;
  onToggleDarkSheet: () => void;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  osnapEnabled: boolean;
  onToggleOsnap: () => void;
  orthoEnabled: boolean;
  onToggleOrtho: () => void;
  polarEnabled?: boolean;
  onTogglePolar?: () => void;
  dynInputEnabled?: boolean;
  onToggleDynInput?: () => void;
  snapToGrid: boolean;
  snapStepFt: number;
  onToggleSnapGrid: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  layers?: CadOverlayState;
  onToggleOverlay?: (key: keyof CadOverlayState) => void;
  onOpenImportModal?: () => void;
  onOpenReplanModal?: () => void;
  onExportFormat?: (format: 'svg' | 'dxf' | 'autolisp' | 'scr' | 'revit' | 'rhino' | 'dae' | 'rb' | 'sdk') => void;
  onOpenWorkbench?: (tab: 'schedules' | 'auto_mep' | 'ayadi' | 'gfc_pins') => void;
  workbenchOpen?: boolean;
  onNavigate?: (section: NavSectionId) => void;
}

const RIBBON_TABS: { id: CadRibbonTabId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'draw', label: 'Draw' },
  { id: 'modify', label: 'Modify' },
  { id: 'yqarch', label: 'YQArch' },
  { id: 'annotate', label: 'Annotate' },
  { id: 'vastu', label: 'Vastu' },
  { id: 'mep', label: 'MEP & BOQ' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'views', label: 'Views' },
];

export const CadSlidingRibbon: React.FC<CadSlidingRibbonProps> = ({
  draftTool,
  activeCadCmdId,
  onSelectDraftTool,
  onDispatchCommand,
  onQuickAddRoom,
  creatorOpen,
  onToggleCreator,
  elevationsOpen,
  onToggleElevations,
  split3DOpen,
  onToggleSplit3D,
  inspectorOpen,
  onToggleInspector,
  moreToolsOpen,
  onToggleMoreTools,
  overlaysOpen,
  onToggleOverlays,
  diagnosticsOpen,
  onToggleDiagnostics,
  shortcutsOpen,
  onToggleShortcuts,
  clashCount,
  darkSheetEnabled,
  onToggleDarkSheet,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  osnapEnabled,
  onToggleOsnap,
  orthoEnabled,
  onToggleOrtho,
  polarEnabled,
  onTogglePolar,
  dynInputEnabled,
  onToggleDynInput,
  snapToGrid,
  snapStepFt,
  onToggleSnapGrid,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  isMaximized,
  onToggleMaximize,
  layers,
  onToggleOverlay,
  onOpenImportModal,
  onOpenReplanModal,
  onExportFormat,
  onOpenWorkbench,
  workbenchOpen,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<CadRibbonTabId>('home');
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('sthapati_pinned_cad_cmds_v1');
      return raw ? (JSON.parse(raw) as string[]) : ['AUTOARCH', 'XW', 'TR', 'DD'];
    } catch {
      return ['AUTOARCH', 'XW', 'TR', 'DD'];
    }
  });

  const togglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-8);
      try {
        localStorage.setItem('sthapati_pinned_cad_cmds_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const isCmd = (id: string) => activeCadCmdId === id;
  const ov = (key: keyof CadOverlayState) => Boolean(layers?.[key]);
  const tog = (key: keyof CadOverlayState) => () => onToggleOverlay?.(key);

  const groupsByTab: Record<CadRibbonTabId, RibbonGroup[]> = {
    home: [
      {
        label: 'Select',
        items: [
          {
            id: 'select',
            label: 'Select',
            icon: MousePointer2,
            active: draftTool === 'select' && !activeCadCmdId,
            onClick: () => onSelectDraftTool('select'),
            title: 'Select / Move Rooms & Entities (Esc)',
          },
          {
            id: 'qsel',
            label: 'QSelect',
            alias: 'QSEL',
            icon: Layers,
            onClick: () => onDispatchCommand('QSEL'),
            title: 'Quick Select by Layer or Entity Type',
          },
        ],
      },
      {
        label: 'Draw',
        items: [
          { id: 'room', label: 'Room', icon: Square, active: draftTool === 'draw_room', onClick: () => onSelectDraftTool('draw_room') },
          { id: 'wall', label: 'Wall', alias: 'XW', icon: Columns, active: draftTool === 'draw_wall' || isCmd('XW'), onClick: () => onDispatchCommand('XW') },
          { id: 'L', label: 'Line', alias: 'L', icon: Minus, active: isCmd('L'), onClick: () => onDispatchCommand('L') },
          { id: 'PL', label: 'Polyline', alias: 'PL', icon: Spline, active: isCmd('PL'), onClick: () => onDispatchCommand('PL') },
          { id: 'C', label: 'Circle', alias: 'C', icon: Circle, active: isCmd('C'), onClick: () => onDispatchCommand('C') },
          { id: 'opening', label: 'Opening', alias: 'AD', icon: DoorOpen, active: draftTool === 'cut_opening', onClick: () => onDispatchCommand('AD') },
        ],
      },
      {
        label: 'Modify',
        items: [
          { id: 'TR', label: 'Trim', alias: 'TR', icon: Scissors, active: isCmd('TR'), onClick: () => onDispatchCommand('TR') },
          { id: 'EX', label: 'Extend', alias: 'EX', icon: Maximize2, active: isCmd('EX'), onClick: () => onDispatchCommand('EX') },
          { id: 'O', label: 'Offset', alias: 'O', icon: Copy, active: isCmd('O'), onClick: () => onDispatchCommand('O') },
          { id: 'RO', label: 'Rotate', alias: 'RO', icon: RotateCw, active: isCmd('RO'), onClick: () => onDispatchCommand('RO') },
          { id: 'MI', label: 'Mirror', alias: 'MI', icon: FlipHorizontal2, active: isCmd('MI'), onClick: () => onDispatchCommand('MI') },
        ],
      },
      {
        label: 'Automation & Layers',
        items: [
          {
            id: 'AUTOARCH',
            label: 'Auto-Arch',
            alias: 'AUTO',
            icon: Sparkles,
            highlight: true,
            onClick: () => onDispatchCommand('AUTOARCH'),
            title: 'One-click Heal Walls + Axis Grid + RCC Columns + Dims + Furnish + Smart Hatches',
          },
          { id: 'DD', label: 'Auto-Dim', alias: 'DD', icon: Ruler, onClick: () => onDispatchCommand('DD') },
          { id: 'LA', label: 'Layers', alias: 'LA', icon: Layers, onClick: () => onDispatchCommand('LA') },
          { id: 'CLASH', label: clashCount > 0 ? `Audit (${clashCount})` : 'Audit', alias: 'CHK', icon: Scan, onClick: () => onDispatchCommand('CLASH') },
        ],
      },
    ],

    draw: [
      {
        label: 'Rooms & Walls',
        items: [
          { id: 'draw_room', label: 'Rect Room', alias: 'RM', icon: Square, active: draftTool === 'draw_room', onClick: () => onSelectDraftTool('draw_room') },
          { id: 'draw_poly_room', label: 'Poly Room', alias: 'PRM', icon: Hexagon, active: draftTool === 'draw_poly_room', onClick: () => onSelectDraftTool('draw_poly_room') },
          { id: 'XW', label: 'Dbl Wall', alias: 'XW', icon: Columns, active: draftTool === 'draw_wall', onClick: () => onDispatchCommand('XW') },
          { id: 'AWALL', label: 'Arc Wall', alias: 'AW', icon: Spline, active: draftTool === 'draw_arc_wall', onClick: () => onDispatchCommand('AWALL') },
          { id: 'AD', label: 'Door/Win', alias: 'AD', icon: DoorOpen, active: draftTool === 'cut_opening', onClick: () => onDispatchCommand('AD') },
          { id: 'add_room', label: 'Add Block', icon: Plus, onClick: onQuickAddRoom },
        ],
      },
      {
        label: '2D CAD Primitives',
        items: [
          { id: 'L', label: 'Line', alias: 'L', icon: Minus, active: isCmd('L'), onClick: () => onDispatchCommand('L') },
          { id: 'PL', label: 'Polyline', alias: 'PL', icon: Spline, active: isCmd('PL'), onClick: () => onDispatchCommand('PL') },
          { id: 'REC', label: 'Rectangle', alias: 'REC', icon: Square, active: isCmd('REC'), onClick: () => onDispatchCommand('REC') },
          { id: 'C', label: 'Circle', alias: 'C', icon: Circle, active: isCmd('C'), onClick: () => onDispatchCommand('C') },
          { id: 'A', label: 'Arc 3-Pt', alias: 'A', icon: Compass, active: isCmd('A'), onClick: () => onDispatchCommand('A') },
          { id: 'EL', label: 'Ellipse', alias: 'EL', icon: Circle, active: isCmd('EL'), onClick: () => onDispatchCommand('EL') },
          { id: 'POL', label: 'Polygon', alias: 'POL', icon: Hexagon, active: isCmd('POL'), onClick: () => onDispatchCommand('POL') },
          { id: 'SPL', label: 'Spline', alias: 'SPL', icon: Spline, active: isCmd('SPL'), onClick: () => onDispatchCommand('SPL') },
        ],
      },
      {
        label: 'Guides & Spatial',
        items: [
          { id: 'XL', label: 'XLine', alias: 'XL', icon: Minus, active: isCmd('XL'), onClick: () => onDispatchCommand('XL') },
          { id: 'REVCLOUD', label: 'Rev Cloud', alias: 'RC', icon: Cloud, active: isCmd('REVCLOUD'), onClick: () => onDispatchCommand('REVCLOUD') },
          { id: 'PO', label: 'Point', alias: 'PO', icon: Crosshair, active: isCmd('PO'), onClick: () => onDispatchCommand('PO') },
          { id: 'WIPE', label: 'Wipeout', alias: 'WIPE', icon: Square, active: isCmd('WIPE'), onClick: () => onDispatchCommand('WIPE') },
          { id: 'split_room', label: 'Split', icon: Scissors, active: draftTool === 'split_room', onClick: () => onSelectDraftTool('split_room') },
          { id: 'merge_room', label: 'Merge', icon: Combine, active: draftTool === 'merge_room', onClick: () => onSelectDraftTool('merge_room') },
        ],
      },
    ],

    modify: [
      {
        label: 'Transform',
        items: [
          { id: 'M', label: 'Move', alias: 'M', icon: Move, active: isCmd('M'), onClick: () => onDispatchCommand('M') },
          { id: 'CO', label: 'Copy', alias: 'CO', icon: Copy, active: isCmd('CO'), onClick: () => onDispatchCommand('CO') },
          { id: 'RO', label: 'Rotate', alias: 'RO', icon: RotateCw, active: isCmd('RO'), onClick: () => onDispatchCommand('RO') },
          { id: 'MI', label: 'Mirror', alias: 'MI', icon: FlipHorizontal2, active: isCmd('MI'), onClick: () => onDispatchCommand('MI') },
          { id: 'SC', label: 'Scale', alias: 'SC', icon: Maximize2, active: isCmd('SC'), onClick: () => onDispatchCommand('SC') },
          { id: 'AR', label: 'Array', alias: 'AR', icon: LayoutGrid, active: isCmd('AR'), onClick: () => onDispatchCommand('AR') },
        ],
      },
      {
        label: 'Geometry',
        items: [
          { id: 'TR', label: 'Trim', alias: 'TR', icon: Scissors, active: isCmd('TR'), onClick: () => onDispatchCommand('TR') },
          { id: 'EX', label: 'Extend', alias: 'EX', icon: Maximize2, active: isCmd('EX'), onClick: () => onDispatchCommand('EX') },
          { id: 'O', label: 'Offset', alias: 'O', icon: Copy, active: isCmd('O'), onClick: () => onDispatchCommand('O') },
          { id: 'F', label: 'Fillet', alias: 'F', icon: Compass, active: isCmd('F'), onClick: () => onDispatchCommand('F') },
          { id: 'CHA', label: 'Chamfer', alias: 'CHA', icon: PenTool, active: isCmd('CHA'), onClick: () => onDispatchCommand('CHA') },
          { id: 'S', label: 'Stretch', alias: 'S', icon: Move, active: isCmd('S'), onClick: () => onDispatchCommand('S') },
          { id: 'BR', label: 'Break', alias: 'BR', icon: Scissors, active: isCmd('BR'), onClick: () => onDispatchCommand('BR') },
          { id: 'J', label: 'Join', alias: 'J', icon: Combine, active: isCmd('J'), onClick: () => onDispatchCommand('J') },
        ],
      },
      {
        label: 'Order & Cleanup',
        items: [
          { id: 'MA', label: 'Match', alias: 'MA', icon: Palette, active: isCmd('MA'), onClick: () => onDispatchCommand('MA') },
          { id: 'AL', label: 'Align', alias: 'AL', icon: AlignLeft, active: isCmd('AL'), onClick: () => onDispatchCommand('AL') },
          { id: 'DRAWORDER', label: 'Order', alias: 'DR', icon: ArrowUpDown, active: isCmd('DRAWORDER'), onClick: () => onDispatchCommand('DRAWORDER') },
          { id: 'X', label: 'Explode', alias: 'X', icon: Shapes, active: isCmd('X'), onClick: () => onDispatchCommand('X') },
          { id: 'E', label: 'Erase', alias: 'E', icon: Trash2, active: isCmd('E'), onClick: () => onDispatchCommand('E') },
        ],
      },
    ],

    yqarch: [
      {
        label: 'Super Macros',
        items: [
          { id: 'AUTOARCH', label: 'Auto-Arch', alias: 'AUTO', icon: Sparkles, highlight: true, onClick: () => onDispatchCommand('AUTOARCH') },
          { id: 'CE', label: 'Ceiling', alias: 'CE', icon: Grid3X3, onClick: () => onDispatchCommand('CE') },
          { id: 'DD', label: 'Auto-Dim', alias: 'DD', icon: Ruler, onClick: () => onDispatchCommand('DD') },
          { id: 'ST', label: 'Staircase', alias: 'ST', icon: Layers, onClick: () => onDispatchCommand('ST') },
        ],
      },
      {
        label: 'Walls & Structure',
        items: [
          { id: 'XW', label: 'Dbl Wall', alias: 'XW', icon: Columns, active: isCmd('XW'), onClick: () => onDispatchCommand('XW') },
          { id: 'AWALL', label: 'Arc Wall', alias: 'AW', icon: Spline, active: isCmd('AWALL'), onClick: () => onDispatchCommand('AWALL') },
          { id: 'WT', label: 'Wall Thk', alias: 'WT', icon: Minus, onClick: () => onDispatchCommand('WT') },
          { id: 'AD', label: 'Auto Door', alias: 'AD', icon: DoorOpen, onClick: () => onDispatchCommand('AD') },
          { id: 'BG', label: 'Axis Grid', alias: 'BG', icon: Grid3X3, onClick: () => onDispatchCommand('BG') },
          { id: 'ZZ', label: 'Columns', alias: 'ZZ', icon: Square, onClick: () => onDispatchCommand('ZZ') },
        ],
      },
      {
        label: 'Interiors & Libraries',
        items: [
          { id: 'JJ', label: 'Furnish', alias: 'JJ', icon: LayoutGrid, onClick: () => onDispatchCommand('JJ') },
          { id: 'ZX', label: 'Fixtures', alias: 'ZX', icon: Wrench, onClick: () => onDispatchCommand('ZX') },
          { id: 'TC', label: 'Hatch', alias: 'TC', icon: Palette, onClick: () => onDispatchCommand('TC') },
          { id: 'YQ', label: 'Symbols', alias: 'YQ', icon: Shapes, onClick: () => onDispatchCommand('YQ') },
          { id: 'B', label: 'New Block', alias: 'B', icon: Box, onClick: () => onDispatchCommand('B') },
          { id: 'I', label: 'Insert Blk', alias: 'I', icon: Plus, onClick: () => onDispatchCommand('I') },
        ],
      },
    ],

    annotate: [
      {
        label: 'Dimensions',
        items: [
          { id: 'DLI', label: 'Linear', alias: 'DLI', icon: Ruler, active: isCmd('DLI'), onClick: () => onDispatchCommand('DLI') },
          { id: 'DAL', label: 'Aligned', alias: 'DAL', icon: Ruler, active: isCmd('DAL'), onClick: () => onDispatchCommand('DAL') },
          { id: 'DAN', label: 'Angular', alias: 'DAN', icon: Compass, active: isCmd('DAN'), onClick: () => onDispatchCommand('DAN') },
          { id: 'DRA', label: 'Radius', alias: 'DRA', icon: Circle, active: isCmd('DRA'), onClick: () => onDispatchCommand('DRA') },
        ],
      },
      {
        label: 'Text & Callouts',
        items: [
          { id: 'T', label: 'MText', alias: 'T', icon: Type, active: isCmd('T'), onClick: () => onDispatchCommand('T') },
          { id: 'LE', label: 'Leader', alias: 'LE', icon: Tag, active: isCmd('LE'), onClick: () => onDispatchCommand('LE') },
          { id: 'ELV', label: 'Datum', alias: 'ELV', icon: Minus, active: isCmd('ELV'), onClick: () => onDispatchCommand('ELV') },
          { id: 'ROOMTAG', label: 'Room Tag', alias: 'RTAG', icon: Square, active: isCmd('ROOMTAG'), onClick: () => onDispatchCommand('ROOMTAG') },
        ],
      },
      {
        label: 'Inquiry & Audit',
        items: [
          { id: 'DI', label: 'Distance', alias: 'DI', icon: Ruler, active: isCmd('DI'), onClick: () => onDispatchCommand('DI') },
          { id: 'AA', label: 'Area', alias: 'AA', icon: Square, active: isCmd('AA'), onClick: () => onDispatchCommand('AA') },
          { id: 'ID', label: 'ID Point', alias: 'ID', icon: Crosshair, active: isCmd('ID'), onClick: () => onDispatchCommand('ID') },
          { id: 'LIST', label: 'List Info', alias: 'LI', icon: FileText, active: isCmd('LIST'), onClick: () => onDispatchCommand('LIST') },
          { id: 'CLASH', label: clashCount > 0 ? `Clashes (${clashCount})` : 'Clashes', alias: 'CHK', icon: Scan, onClick: () => onDispatchCommand('CLASH') },
          { id: 'QSEL', label: 'QSelect', alias: 'QS', icon: Layers, onClick: () => onDispatchCommand('QSEL') },
        ],
      },
    ],

    vastu: [
      {
        label: 'Sacred Grids',
        items: [
          { id: 'v_z8', label: '8 Zones', icon: Compass, active: ov('zones8'), onClick: tog('zones8') },
          { id: 'v_z16', label: '16 Zones', icon: Compass, active: ov('zones16'), onClick: tog('zones16') },
          { id: 'v_pada', label: '81-Pada', icon: Grid3X3, active: ov('mandala'), onClick: tog('mandala') },
          { id: 'v_devta', label: '45-Devta', icon: Sparkles, active: ov('devta45'), onClick: tog('devta45'), title: 'Toggle 45-Devta & Marma Energy Grid' },
          { id: 'v_brahma', label: 'Brahma', icon: Square, active: ov('brahmasthan'), onClick: tog('brahmasthan') },
        ],
      },
      {
        label: 'Energy & Climate',
        items: [
          { id: 'v_energy', label: 'Prana Flow', icon: Activity, active: ov('energyFlow'), onClick: tog('energyFlow') },
          { id: 'v_sun', label: 'Daylight', icon: Sun, active: ov('daylightRays'), onClick: tog('daylightRays') },
          { id: 'v_air', label: 'Airflow', icon: Wind, active: ov('ventilationFlow'), onClick: tog('ventilationFlow') },
          { id: 'v_defect', label: 'Heat Map', icon: Eye, active: ov('defects'), onClick: tog('defects') },
          { id: 'v_swing', label: 'Swing Audit', icon: DoorOpen, active: ov('openingAudit'), onClick: tog('openingAudit') },
        ],
      },
      {
        label: 'Vastu Actions',
        items: [
          ...(onOpenReplanModal
            ? [{ id: 'v_replan', label: 'Auto-Replan', icon: Wand2, highlight: true, onClick: onOpenReplanModal }]
            : []),
          ...(onOpenWorkbench
            ? [{ id: 'wb_ayadi', label: 'Ayadi & Pada', icon: Compass, highlight: true, active: !!workbenchOpen, onClick: () => onOpenWorkbench('ayadi') }]
            : []),
          ...(onNavigate
            ? [
                { id: 'v_remedy', label: 'Remedies', icon: Sparkles, onClick: () => onNavigate('remedy_centre') },
                { id: 'v_site', label: 'Site Vastu', icon: Compass, onClick: () => onNavigate('site_vastu') },
                { id: 'v_rooms', label: 'Room Audit', icon: LayoutGrid, onClick: () => onNavigate('room_vastu') },
                { id: 'v_report', label: 'Report', icon: FileText, onClick: () => onNavigate('reports') },
              ]
            : []),
        ],
      },
    ],

    mep: [
      {
        label: 'MEP & Structure',
        items: [
          { id: 'm_mep', label: 'MEP Layer', icon: Wrench, active: ov('mepLayer'), onClick: tog('mepLayer') },
          { id: 'place_mep', label: 'Stamp MEP', icon: Plus, active: draftTool === 'place_mep', onClick: () => onSelectDraftTool('place_mep') },
          { id: 'm_bg', label: 'Axis Grid', alias: 'BG', icon: Grid3X3, onClick: () => onDispatchCommand('BG') },
          { id: 'm_zz', label: 'Columns', alias: 'ZZ', icon: Square, onClick: () => onDispatchCommand('ZZ') },
          { id: 'm_st', label: 'Staircase', alias: 'ST', icon: Layers, onClick: () => onDispatchCommand('ST') },
          { id: 'm_furn', label: 'Furniture', icon: LayoutGrid, active: ov('furniture'), onClick: tog('furniture') },
        ],
      },
      {
        label: 'Quality & Bylaws',
        items: [
          { id: 'm_clash', label: clashCount > 0 ? `Clashes (${clashCount})` : 'Clash Audit', icon: Scan, onClick: () => onDispatchCommand('CLASH') },
          ...(onToggleDiagnostics
            ? [{ id: 'm_diag', label: 'Diagnostics', icon: Code2, active: !!diagnosticsOpen, onClick: onToggleDiagnostics }]
            : []),
          { id: 'm_dim', label: 'Dim Chains', icon: Ruler, active: ov('dimensions'), onClick: tog('dimensions') },
          { id: 'm_site', label: 'Plot Lines', icon: Square, active: ov('siteBoundary'), onClick: tog('siteBoundary') },
        ],
      },
      {
        label: 'BOQ, Schedules & Auto-MEP',
        items: [
          ...(onOpenWorkbench
            ? [
                { id: 'wb_sched', label: 'Schedules', alias: 'CSV', icon: FileSpreadsheet, highlight: true, onClick: () => onOpenWorkbench('schedules') },
                { id: 'wb_mep', label: 'Auto-MEP', alias: 'ELEC', icon: Zap, highlight: true, onClick: () => onOpenWorkbench('auto_mep') },
                { id: 'wb_gfc', label: 'GFC & Pins', alias: 'PLOT', icon: FileText, onClick: () => onOpenWorkbench('gfc_pins') },
              ]
            : []),
          ...(onNavigate
            ? [
                { id: 'm_boq', label: 'Cost & BOQ', icon: FileSpreadsheet, onClick: () => onNavigate('remedy_centre') },
                { id: 'm_gfc', label: 'Reports', icon: FileText, onClick: () => onNavigate('reports') },
                { id: 'm_furn_plan', label: 'Interiors', icon: LayoutGrid, onClick: () => onNavigate('furniture_planner') },
                { id: 'm_colour', label: 'Colours', icon: Palette, onClick: () => onNavigate('colour_studio') },
                { id: 'm_land', label: 'Landscape', icon: Trees, onClick: () => onNavigate('landscape_vastu') },
              ]
            : []),
        ],
      },
    ],

    plugins: [
      {
        label: 'AutoCAD & BIM Exporters',
        items: [
          ...(onExportFormat
            ? [
                { id: 'ex_dxf', label: 'DXF Plan', alias: 'DXF', icon: Download, highlight: true, onClick: () => onExportFormat('dxf') },
                { id: 'ex_lsp', label: 'AutoLISP', alias: '.LSP', icon: FileCode2, onClick: () => onExportFormat('autolisp') },
                { id: 'ex_scr', label: 'ACAD Script', alias: '.SCR', icon: FileCode2, onClick: () => onExportFormat('scr') },
                { id: 'ex_rev', label: 'Revit Py', alias: '.PY', icon: Code2, onClick: () => onExportFormat('revit') },
                { id: 'ex_rhi', label: 'Rhino Py', alias: '.PY', icon: Code2, onClick: () => onExportFormat('rhino') },
                { id: 'ex_dae', label: 'SketchUp', alias: '.DAE', icon: Box, onClick: () => onExportFormat('dae') },
                { id: 'ex_rb', label: 'SU Ruby', alias: '.RB', icon: FileCode2, onClick: () => onExportFormat('rb') },
                { id: 'ex_svg', label: 'Print SVG', alias: '.SVG', icon: Download, onClick: () => onExportFormat('svg') },
              ]
            : []),
        ],
      },
      {
        label: 'Bridge & Blocks',
        items: [
          ...(onExportFormat
            ? [{ id: 'ex_sdk', label: 'Bridge SDK', alias: 'API', icon: Plug, onClick: () => onExportFormat('sdk') }]
            : []),
          ...(onOpenImportModal
            ? [{ id: 'p_imp', label: 'Import CAD', icon: Upload, onClick: onOpenImportModal }]
            : []),
          { id: 'p_b', label: 'New Block', alias: 'B', icon: Box, onClick: () => onDispatchCommand('B') },
          { id: 'p_i', label: 'Insert Blk', alias: 'I', icon: Plus, onClick: () => onDispatchCommand('I') },
          ...(onNavigate
            ? [{ id: 'p_suite', label: 'Plugin Hub', icon: Plug, onClick: () => onNavigate('cad_plugin') }]
            : []),
        ],
      },
    ],

    views: [
      {
        label: 'Screen Sizing',
        items: [
          ...(onToggleMaximize
            ? [
                {
                  id: 'maximize',
                  label: isMaximized ? 'Restore' : 'Maximize',
                  icon: isMaximized ? Minimize2 : Maximize2,
                  highlight: true,
                  active: !!isMaximized,
                  onClick: onToggleMaximize,
                  title: isMaximized ? 'Exit full-viewport CAD mode' : 'Expand CAD workspace to fill viewport',
                },
              ]
            : []),
          {
            id: 'min_ribbon',
            label: collapsed ? 'Show Ribbon' : 'Min Ribbon',
            icon: collapsed ? ChevronDown : ChevronUp,
            onClick: () => setCollapsed((v) => !v),
          },
          { id: 'ZE', label: 'Zoom Fit', alias: 'ZE', icon: Scan, onClick: () => onDispatchCommand('ZE') },
        ],
      },
      {
        label: 'Studio Panels',
        items: [
          { id: 'creator', label: 'Creator', icon: Wand2, active: creatorOpen, onClick: onToggleCreator },
          ...(onToggleInspector
            ? [{ id: 'inspector', label: 'Inspector', icon: PanelRight, active: !!inspectorOpen, onClick: onToggleInspector }]
            : []),
          { id: 'LA', label: 'Layers', alias: 'LA', icon: Layers, onClick: () => onDispatchCommand('LA') },
          { id: 'elevations', label: 'Elevations', icon: Columns, active: elevationsOpen, onClick: onToggleElevations },
          { id: 'split3d', label: '3D Split', icon: Box, active: split3DOpen, onClick: onToggleSplit3D },
          ...(onNavigate
            ? [{ id: 'view3d', label: 'Full 3D', icon: Box, onClick: () => onNavigate('studio_3d') }]
            : []),
        ],
      },
      {
        label: 'Drafting Aids',
        items: [
          {
            id: 'sheetTheme',
            label: darkSheetEnabled ? 'Light Paper' : 'Dark Plate',
            icon: darkSheetEnabled ? Sun : Moon,
            onClick: onToggleDarkSheet,
          },
          { id: 'v_grid', label: 'Grid F7', icon: Grid3X3, active: snapToGrid, onClick: onToggleSnapGrid },
          { id: 'v_ortho', label: 'Ortho F8', icon: Crosshair, active: orthoEnabled, onClick: onToggleOrtho },
          ...(onTogglePolar
            ? [{ id: 'v_polar', label: 'Polar F10', icon: Compass, active: !!polarEnabled, onClick: onTogglePolar }]
            : []),
          ...(onToggleDynInput
            ? [{ id: 'v_dyn', label: 'HUD F12', icon: Type, active: !!dynInputEnabled, onClick: onToggleDynInput }]
            : []),
          ...(onToggleOverlays
            ? [{ id: 'overlays', label: 'Overlays', icon: Eye, active: !!overlaysOpen, onClick: onToggleOverlays }]
            : []),
          { id: 'more', label: 'Tools', icon: Wrench, active: moreToolsOpen, onClick: onToggleMoreTools },
          ...(onToggleShortcuts
            ? [{ id: 'keys', label: 'Keys', icon: Keyboard, active: !!shortcutsOpen, onClick: onToggleShortcuts }]
            : []),
        ],
      },
    ],
  };

  // Flatten all commands across all 9 tabs for instant search & pinned favorites
  const allFlatItems = (() => {
    const seen = new Set<string>();
    const out: Array<RibbonItem & { tabLabel: string; groupLabel: string }> = [];
    for (const t of RIBBON_TABS) {
      for (const g of groupsByTab[t.id]) {
        for (const item of g.items) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          out.push({ ...item, tabLabel: t.label, groupLabel: g.label });
        }
      }
    }
    return out;
  })();

  const pinnedItems = pinnedIds
    .map((id) => allFlatItems.find((x) => x.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const searchResults = trimmedQuery
    ? allFlatItems
        .filter((item) =>
          `${item.label} ${item.alias || ''} ${item.id} ${item.tabLabel} ${item.groupLabel}`
            .toLowerCase()
            .includes(trimmedQuery)
        )
        .slice(0, 10)
    : [];

  return (
    <div className="bg-[#161210] text-[#F7F2EC] border-b border-[#F7F2EC]/12 select-none relative z-10">
      {/* Row 1: AutoCAD-Style Sliding Tab Strip + Command Search + Quick Precision Controls */}
      <div className="px-2.5 h-9 flex items-center justify-between gap-2 border-b border-[#F7F2EC]/08 bg-[#120E0C]">
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar min-w-0">
          {RIBBON_TABS.map((tab) => {
            const isActive = activeTab === tab.id && !collapsed;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (activeTab === tab.id && !collapsed) {
                    setCollapsed(true);
                  } else {
                    setActiveTab(tab.id);
                    setCollapsed(false);
                  }
                }}
                className={`relative px-2.5 h-9 text-[11px] font-medium tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-[#F7F2EC]'
                    : 'text-[#9F9286] hover:text-[#E7DDD2]'
                }`}
              >
                {tab.label}
                {isActive && (
                  <motion.span
                    layoutId="cadRibbonActiveUnderline"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    className="absolute bottom-0 left-1.5 right-1.5 h-[2px] rounded-full bg-[#DF8565]"
                  />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? 'Expand CAD Ribbon' : 'Minimize Ribbon for Full Canvas'}
            className="ml-0.5 p-1.5 text-[#9F9286] hover:text-[#DF8565] transition-colors cursor-pointer shrink-0"
            aria-label={collapsed ? 'Expand CAD Ribbon' : 'Minimize CAD Ribbon'}
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Right Integrated Precision Quick-Bar */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center rounded border border-[#F7F2EC]/12 bg-[#1D1714] overflow-hidden">
            <button
              type="button"
              onClick={onUndo}
              disabled={undoCount === 0}
              title="Undo (Ctrl+Z)"
              className="p-1 text-[#D3C9BE] hover:bg-[#2C231E] disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={redoCount === 0}
              title="Redo (Ctrl+Shift+Z)"
              className="p-1 border-l border-[#F7F2EC]/10 text-[#D3C9BE] hover:bg-[#2C231E] disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="w-3 h-3" />
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleOsnap}
            title="Toggle OSNAP (F3)"
            className={`hidden sm:inline-flex px-1.5 py-0.5 text-[9.5px] font-mono rounded border cursor-pointer transition-colors whitespace-nowrap ${
              osnapEnabled
                ? 'bg-[#C86446]/24 text-[#DF8565] border-[#C86446]/60'
                : 'bg-[#1D1714] text-[#93867B] border-[#F7F2EC]/10'
            }`}
          >
            OSNAP
          </button>
          <button
            type="button"
            onClick={onToggleOrtho}
            title="Toggle Ortho 90° lock (F8)"
            className={`hidden sm:inline-flex px-1.5 py-0.5 text-[9.5px] font-mono rounded border cursor-pointer transition-colors whitespace-nowrap ${
              orthoEnabled
                ? 'bg-[#D4A373]/24 text-[#E7C29B] border-[#D4A373]/55'
                : 'bg-[#1D1714] text-[#93867B] border-[#F7F2EC]/10'
            }`}
          >
            ORTHO
          </button>
          <button
            type="button"
            onClick={onToggleSnapGrid}
            title="Toggle grid snapping (F7)"
            className={`hidden xl:inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-mono rounded border cursor-pointer transition-colors whitespace-nowrap ${
              snapToGrid
                ? 'bg-[#78A0AD]/22 text-[#A6C9D4] border-[#78A0AD]/50'
                : 'bg-[#1D1714] text-[#93867B] border-[#F7F2EC]/10'
            }`}
          >
            <Magnet className="w-2.5 h-2.5" />
            {snapToGrid ? `${snapStepFt}ft` : 'Free'}
          </button>
          <div className="inline-flex items-center rounded border border-[#F7F2EC]/12 bg-[#1D1714] overflow-hidden">
            <button
              type="button"
              onClick={onZoomOut}
              className="p-1 text-[#C9BEB3] hover:bg-[#2C231E] cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              className="px-1.5 py-0.5 text-[9.5px] font-mono tabular-nums text-[#F7F2EC] hover:bg-[#2C231E] cursor-pointer border-x border-[#F7F2EC]/10"
              title="Reset Zoom / Fit"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              className="p-1 text-[#C9BEB3] hover:bg-[#2C231E] cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              title={isMaximized ? 'Restore full app shell' : 'Maximize CAD screen to full viewport'}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[9.5px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                isMaximized
                  ? 'bg-[#C86446] text-[#FAF6F1] border-[#DF8565]'
                  : 'bg-[#241C18] text-[#E5DBD0] border-[#C86446]/40 hover:bg-[#C86446] hover:text-[#FAF6F1]'
              }`}
            >
              {isMaximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              <span className="hidden md:inline">{isMaximized ? 'Restore' : 'Max'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Live Command Search & Pinned Favorites Strip */}
      <div className="px-2.5 py-1.5 bg-[#15110E] border-b border-[#F7F2EC]/08 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex items-center min-w-[210px] max-w-[300px] flex-1">
          <Search className="w-3 h-3 text-[#9F9286] absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchResults[0]) {
                searchResults[0].onClick();
                setSearchQuery('');
              } else if (e.key === 'Escape') {
                setSearchQuery('');
              }
            }}
            placeholder="Find any CAD / YQArch / Vastu cmd…"
            className="w-full pl-7 pr-6 py-1 text-[11px] bg-[#1F1916] border border-[#F7F2EC]/12 focus:border-[#DF8565] rounded-md text-[#F7F2EC] placeholder:text-[#84766B] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 p-0.5 text-[#93867B] hover:text-[#F7F2EC] cursor-pointer"
              aria-label="Clear command search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          {trimmedQuery && (
            <div className="absolute left-0 top-full mt-1 w-[320px] max-w-[85vw] bg-[#1B1512] border border-[#C86446]/45 rounded-lg shadow-2xl py-1 z-50">
              {searchResults.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-[#93867B]">No matching command for “{searchQuery}”.</div>
              ) : (
                searchResults.map((res) => {
                  const Icon = res.icon;
                  const isPinned = pinnedIds.includes(res.id);
                  return (
                    <div key={res.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-[#2A211C] text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          res.onClick();
                          setSearchQuery('');
                        }}
                        className="flex-1 flex items-center gap-2 text-left min-w-0 cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
                        <span className="text-[#F7F2EC] font-medium truncate">{res.label}</span>
                        {res.alias && <span className="font-mono text-[9.5px] text-[#A6998D]">{res.alias}</span>}
                        <span className="ml-auto font-mono text-[9px] text-[#84766B] shrink-0">{res.tabLabel}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePin(res.id)}
                        title={isPinned ? 'Unpin favorite' : 'Pin to favorites'}
                        className={`p-1 cursor-pointer shrink-0 ${isPinned ? 'text-[#DF8565]' : 'text-[#7D6E62] hover:text-[#DF8565]'}`}
                      >
                        <Star className={`w-3 h-3 ${isPinned ? 'fill-[#DF8565]' : ''}`} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Persistent Pinned Favorites Quick-Strip */}
        {pinnedItems.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#84766B] mr-1 shrink-0">
              Pinned
            </span>
            {pinnedItems.map((p) => {
              const Icon = p.icon;
              return (
                <button
                  key={`pin_${p.id}`}
                  type="button"
                  onClick={p.onClick}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    togglePin(p.id);
                  }}
                  title={`${p.label} (right-click to unpin)`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    p.active
                      ? 'bg-[#C86446] text-[#FAF6F1] border-[#DF8565]'
                      : 'bg-[#221B17] text-[#E5DBD0] border-[#F7F2EC]/10 hover:border-[#C86446]/45 hover:text-[#DF8565]'
                  }`}
                >
                  <Icon className="w-2.5 h-2.5" />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Row 2: Smooth Sliding Ribbon Tool Deck (strict in-flow — zero canvas overlap) */}
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            key="ribbon-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="px-2.5 py-2 flex items-stretch gap-2 overflow-x-auto no-scrollbar bg-[#1B1512]"
              >
                {groupsByTab[activeTab].map((group, gIdx) => (
                  <div
                    key={group.label}
                    className={`flex flex-col justify-between shrink-0 ${
                      gIdx > 0 ? 'pl-2.5 border-l border-[#F7F2EC]/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={item.onClick}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              togglePin(item.id);
                            }}
                            title={`${item.title || (item.alias ? `${item.label} (${item.alias})` : item.label)} · Right-click to ${pinnedIds.includes(item.id) ? 'unpin' : 'pin'}`}
                            className={`relative group flex flex-col items-center justify-center min-w-[52px] px-2 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer shrink-0 ${
                              item.active
                                ? 'bg-[#C86446] text-[#FAF6F1] border-[#DF8565] shadow-[0_6px_16px_-8px_rgba(200,100,70,0.8)]'
                                : item.highlight
                                  ? 'bg-[#2E211B] text-[#DF8565] border-[#C86446]/55 hover:bg-[#C86446] hover:text-[#FAF6F1]'
                                  : 'bg-[#221B17] text-[#E5DBD0] border-transparent hover:border-[#F7F2EC]/14 hover:bg-[#2C231E]'
                            }`}
                          >
                            {pinnedIds.includes(item.id) && (
                              <Star className="w-2 h-2 fill-[#DF8565] text-[#DF8565] absolute top-1 right-1" />
                            )}
                            <Icon
                              className={`w-3.5 h-3.5 mb-1 transition-transform group-hover:scale-105 ${
                                item.active
                                  ? 'text-[#FAF6F1]'
                                  : item.highlight
                                    ? 'text-[#DF8565] group-hover:text-[#FAF6F1]'
                                    : 'text-[#C9BEB3] group-hover:text-[#DF8565]'
                              }`}
                            />
                            <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                              {item.label}
                            </span>
                            {item.alias && (
                              <span
                                className={`font-mono text-[8px] mt-0.5 leading-none ${
                                  item.active ? 'text-[#FAF6F1]/80' : 'text-[#93867B]'
                                }`}
                              >
                                {item.alias}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-center font-mono text-[8px] uppercase tracking-[0.18em] text-[#84766B] mt-1 leading-none whitespace-nowrap">
                      {group.label}
                    </div>
                  </div>
                ))}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
