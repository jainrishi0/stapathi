import React, { useMemo, useState } from 'react';
import {
  Box,
  Columns,
  Download,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Ruler,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  computeParametricBoqSchedule,
  computeStaircaseSpec,
  createLinearArrayWalls,
  createOffsetWall,
  createPolarArrayColumns,
  DEFAULT_STUDIO_FURNITURE_TEMPLATES,
  exportParametricBoqCsv,
  ParametricBoqCategory,
} from '../engine/parametricCadEngine';
import {
  CadCalloutLeader,
  CadGroupBlock,
  CustomFurnitureShape,
  CustomFurnitureTemplate,
  FloorPlan,
  FurnitureBlock,
  OpeningFrameFinish,
  OpeningLeafStyle,
  RoomEntity,
  RoomOpening,
  StaircaseEntity,
  StaircaseKind,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
  StudioLibraryItem,
  TextToCadAction,
} from '../types/vastu';

export type CreatorTabId = 'openings' | 'furniture' | 'structure' | 'boq' | 'drafting' | 'ai_cad';

export interface AiCadPreviewState {
  summary: string;
  actions: TextToCadAction[];
  providerUsed: string;
}

interface CadParametricCreatorDrawerProps {
  open: boolean;
  onClose: () => void;
  activeTab: CreatorTabId;
  onChangeTab: (tab: CreatorTabId) => void;
  projectName: string;
  northAngleDeg: number;
  floor: FloorPlan;
  selectedRoom: RoomEntity | null;
  studioLibrary: StudioLibraryItem[];
  onSaveLibraryItem: (params: {
    id?: string;
    itemKind: 'furniture' | 'block';
    name: string;
    category: string;
    payload: StudioLibraryItem['payload'];
  }) => Promise<void>;
  onDeleteLibraryItem: (id: string) => Promise<void>;
  onCommitFloorPatch: (mutator: (draft: FloorPlan) => FloorPlan, label: string) => void;
  aiPreview: AiCadPreviewState | null;
  onSetAiPreview: (preview: AiCadPreviewState | null) => void;
  onApplyAiPreview: () => void;
  onToast?: (msg: string) => void;
}

const FRAME_FINISH_HEX: Record<OpeningFrameFinish, { label: string; hex: string }> = {
  teak: { label: 'Burma Teak', hex: '#7A4F2B' },
  walnut: { label: 'Smoked Walnut', hex: '#4B3425' },
  matte_black: { label: 'Matte Black', hex: '#222624' },
  champagne_brass: { label: 'Antique Brass', hex: '#A98A47' },
  white_upvc: { label: 'Warm White', hex: '#E8E6DF' },
};

const AI_CAD_EXAMPLES = [
  'Add an 8 ft arched opening on the living room East wall',
  'Place a circular teak dining table in NW corner',
  'Add a clockwise L-shape staircase',
  'Add a curved partition wall in the center',
  'Add a circular RCC column near center',
];

export const CadParametricCreatorDrawer: React.FC<CadParametricCreatorDrawerProps> = ({
  open,
  onClose,
  activeTab,
  onChangeTab,
  projectName,
  northAngleDeg,
  floor,
  selectedRoom,
  studioLibrary,
  onSaveLibraryItem,
  onDeleteLibraryItem,
  onCommitFloorPatch,
  aiPreview,
  onSetAiPreview,
  onApplyAiPreview,
  onToast,
}) => {
  // Opening designer state
  const [opKind, setOpKind] = useState<RoomOpening['kind']>('door');
  const [opStyle, setOpStyle] = useState<OpeningLeafStyle>('arch');
  const [opWall, setOpWall] = useState<'N' | 'E' | 'S' | 'W'>('E');
  const [opWidthFt, setOpWidthFt] = useState(4.5);
  const [opHeightFt, setOpHeightFt] = useState(7.5);
  const [opSillFt, setOpSillFt] = useState(0);
  const [opFrameIn, setOpFrameIn] = useState(3.5);
  const [opFinish, setOpFinish] = useState<OpeningFrameFinish>('teak');
  const [opSwing, setOpSwing] = useState<'in' | 'out' | 'sliding'>('in');
  const [opArchRatio, setOpArchRatio] = useState(0.5);

  // Custom furniture builder state
  const [furnName, setFurnName] = useState('Bespoke Console Credenza');
  const [furnCat, setFurnCat] = useState<FurnitureBlock['category']>('living');
  const [furnShape, setFurnShape] = useState<CustomFurnitureShape>('rounded');
  const [furnW, setFurnW] = useState(5.5);
  const [furnD, setFurnD] = useState(2.0);
  const [furnH, setFurnH] = useState(2.8);
  const [furnSeatH, setFurnSeatH] = useState(1.5);
  const [furnClearance, setFurnClearance] = useState(2.5);
  const [furnHex, setFurnHex] = useState('#7B5A3C');
  const [furnMat, setFurnMat] = useState('Teak & Brass');
  const [furnVastuNote, setFurnVastuNote] = useState('Anchor along S/W wall');
  const [savingFurn, setSavingFurn] = useState(false);

  // Structure & Staircase state
  const [stairLabel, setStairLabel] = useState('Main Stair');
  const [stairKind, setStairKind] = useState<StaircaseKind>('l_shape');
  const [stairWidthFt, setStairWidthFt] = useState(3.5);
  const [stairRiseFt, setStairRiseFt] = useState(10);
  const [stairRiserIn, setStairRiserIn] = useState(7);
  const [stairTreadIn, setStairTreadIn] = useState(10.5);
  const [stairTurnDir, setStairTurnDir] = useState<'clockwise' | 'anticlockwise'>('clockwise');
  const [stairRotDeg, setStairRotDeg] = useState(0);
  const [colShape, setColShape] = useState<'rect' | 'circle'>('rect');
  const [colW, setColW] = useState(1.0);
  const [colD, setColD] = useState(1.5);
  const [shaftKind, setShaftKind] = useState<StructuralShaftEntity['kind']>('plumbing_shaft');

  // BOQ filter
  const [boqFilter, setBoqFilter] = useState<'All' | ParametricBoqCategory>('All');

  // Drafting tools: Offset, Array, Groups, Callout
  const [offsetFt, setOffsetFt] = useState(3.0);
  const [arrayCount, setArrayCount] = useState(4);
  const [arrayDxFt, setArrayDxFt] = useState(4.0);
  const [arrayDyFt, setArrayDyFt] = useState(0);
  const [groupName, setGroupName] = useState('Living Suite Block');
  const [calloutText, setCalloutText] = useState('Confirm 9" masonry wall plumb');
  const [calloutCat, setCalloutCat] = useState<NonNullable<CadCalloutLeader['category']>>('note');

  // AI CAD command
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const boqSchedule = useMemo(() => computeParametricBoqSchedule(floor), [floor]);
  const filteredBoqRows = useMemo(
    () => (boqFilter === 'All' ? boqSchedule.rows : boqSchedule.rows.filter((r) => r.category === boqFilter)),
    [boqSchedule.rows, boqFilter]
  );

  const previewStair: StaircaseEntity = {
    id: 'preview',
    label: stairLabel,
    kind: stairKind,
    x: 0,
    y: 0,
    widthFt: stairWidthFt,
    totalRiseFt: stairRiseFt,
    treadIn: stairTreadIn,
    riserIn: stairRiserIn,
    rotationDeg: stairRotDeg,
    turnDir: stairTurnDir,
  };
  const stairSpec = useMemo(() => computeStaircaseSpec(previewStair), [
    stairKind,
    stairWidthFt,
    stairRiseFt,
    stairTreadIn,
    stairRiserIn,
    stairTurnDir,
  ]);

  const savedFurnitureTemplates = useMemo(() => {
    const cloud = studioLibrary
      .filter((i) => i.itemKind === 'furniture')
      .map((i) => ({ ...(i.payload as CustomFurnitureTemplate), id: i.id, name: i.name, isBuiltIn: false }));
    return [...cloud, ...DEFAULT_STUDIO_FURNITURE_TEMPLATES];
  }, [studioLibrary]);

  const savedBlocks = useMemo(
    () => studioLibrary.filter((i) => i.itemKind === 'block'),
    [studioLibrary]
  );

  if (!open) return null;

  const targetRoom = selectedRoom || floor.rooms[0] || null;

  const handlePlaceOpening = () => {
    if (!targetRoom) {
      onToast?.('Select or draw a room first to host an opening.');
      return;
    }
    onCommitFloorPatch((draft) => {
      const rooms = draft.rooms.map((r) => {
        if (r.id !== targetRoom.id) return r;
        const wallLen = opWall === 'N' || opWall === 'S' ? r.width : r.height;
        const w = Math.max(1.8, Math.min(wallLen - 0.5, opWidthFt));
        const newOp: RoomOpening = {
          id: `op_param_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: opKind,
          leafStyle: opStyle,
          wall: opWall,
          offsetFt: Number((wallLen / 2).toFixed(2)),
          widthFt: Number(w.toFixed(2)),
          heightFt: opHeightFt,
          sillHeightFt: opKind === 'window' ? Math.max(0.5, opSillFt) : 0,
          frameWidthIn: opFrameIn,
          frameFinish: opFinish,
          archRiseRatio: opStyle === 'arch' ? opArchRatio : undefined,
          swingDir:
            opStyle === 'arch' || opStyle === 'sliding' || opStyle === 'pocket'
              ? 'sliding'
              : opSwing,
          hingeSide: opStyle === 'double' || opStyle === 'french' ? 'both' : 'right',
          code: opStyle === 'arch' ? 'AR' : opKind === 'door' ? 'D' : opKind === 'window' ? 'W' : 'V',
          source: 'manual',
        };
        return { ...r, openings: [...(r.openings || []), newOp] };
      });
      return { ...draft, rooms };
    }, `Added ${opStyle} ${opKind} to ${targetRoom.name}`);
  };

  const placeFurnitureTemplate = (tpl: CustomFurnitureTemplate) => {
    if (!targetRoom) {
      onToast?.('Select or draw a room first to place furniture.');
      return;
    }
    onCommitFloorPatch((draft) => {
      const rooms = draft.rooms.map((r) => {
        if (r.id !== targetRoom.id) return r;
        const w = Math.min(tpl.widthFt, Math.max(1.5, r.width - 0.8));
        const d = Math.min(tpl.depthFt, Math.max(1.5, r.height - 0.8));
        const block: FurnitureBlock = {
          id: `furn_param_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          catalogId: tpl.id,
          customTemplateId: tpl.id,
          name: tpl.name,
          category: tpl.category,
          shape: tpl.shape,
          x: Number(Math.max(0.4, (r.width - w) / 2).toFixed(2)),
          y: Number(Math.max(0.4, (r.height - d) / 2).toFixed(2)),
          width: Number(w.toFixed(2)),
          depth: Number(d.toFixed(2)),
          heightFt: tpl.heightFt,
          seatHeightFt: tpl.seatHeightFt,
          clearanceFrontFt: tpl.clearanceFrontFt,
          colorHex: tpl.finishHex,
          materialLabel: tpl.materialLabel,
          vastuNote: tpl.vastuRule,
          rotationDeg: 0,
          source: 'manual',
          areaSqFt: Number((w * d).toFixed(1)),
        };
        return { ...r, furniture: [...(r.furniture || []), block] };
      });
      return { ...draft, rooms };
    }, `Placed ${tpl.name} in ${targetRoom.name}`);
  };

  const handleSaveCustomFurniture = async () => {
    setSavingFurn(true);
    try {
      const tpl: CustomFurnitureTemplate = {
        id: `tpl_${Date.now()}`,
        name: furnName.trim() || 'Custom Studio Item',
        category: furnCat,
        shape: furnShape,
        widthFt: Math.max(1, Math.min(20, furnW)),
        depthFt: Math.max(1, Math.min(20, furnD)),
        heightFt: Math.max(0.5, Math.min(12, furnH)),
        seatHeightFt: furnSeatH,
        clearanceFrontFt: Math.max(0, Math.min(8, furnClearance)),
        finishHex: furnHex,
        materialLabel: furnMat.trim() || 'Custom Finish',
        vastuRule: furnVastuNote.trim(),
      };
      await onSaveLibraryItem({
        itemKind: 'furniture',
        name: tpl.name,
        category: tpl.category,
        payload: tpl,
      });
      onToast?.(`Saved "${tpl.name}" to Studio Library.`);
    } finally {
      setSavingFurn(false);
    }
  };

  const handleRunAiCad = async (overridePrompt?: string) => {
    const q = (overridePrompt ?? aiPrompt).trim();
    if (!q) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/vastu/text-to-cad', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q,
          floorContext: {
            widthFt: floor.widthFt,
            heightFt: floor.heightFt,
            northAngleDeg,
            rooms: floor.rooms.map((r) => ({
              id: r.id,
              name: r.name,
              roomType: r.roomType,
              x: r.x,
              y: r.y,
              width: r.width,
              height: r.height,
            })),
          },
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as AiCadPreviewState;
      onSetAiPreview(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to parse CAD command.');
    } finally {
      setAiLoading(false);
    }
  };

  const TABS: Array<{ id: CreatorTabId; label: string; icon: React.ReactNode }> = [
    { id: 'openings', label: 'Openings', icon: <Columns className="w-3.5 h-3.5" /> },
    { id: 'furniture', label: 'Furniture', icon: <Box className="w-3.5 h-3.5" /> },
    { id: 'structure', label: 'Structure', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'boq', label: 'BOQ', icon: <Ruler className="w-3.5 h-3.5" /> },
    { id: 'drafting', label: 'Drafting', icon: <Plus className="w-3.5 h-3.5" /> },
    { id: 'ai_cad', label: 'AI CAD', icon: <Sparkles className="w-3.5 h-3.5" /> },
  ];

  const finishHex = FRAME_FINISH_HEX[opFinish].hex;

  return (
    <div className="bg-[#FBF7F2] border border-[#A64E35]/20 shadow-xl rounded-sm overflow-hidden flex flex-col max-h-[680px] text-[#161210]">
      {/* Header */}
      <div className="bg-[#161210] text-[#F7F2EC] px-3.5 py-2.5 flex items-center justify-between border-b border-[#9E533B]/40">
        <div className="flex items-center gap-2 min-w-0">
          <Wand2 className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
          <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#DF8565] truncate">
            Parametric BIM · CAD Creator
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-[#B5A89C] hover:text-white transition-colors p-0.5 cursor-pointer"
          aria-label="Close creator"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab strip */}
      <div className="grid grid-cols-6 bg-[#A64E35] text-[10px] font-mono uppercase tracking-wider border-b border-[#9E533B]/30">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onChangeTab(tab.id)}
              className={`py-2 px-1 flex flex-col items-center gap-0.5 transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#FBF7F2] text-[#161210] font-semibold'
                  : 'text-[#C8D4CC] hover:text-white hover:bg-white/5'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="p-3.5 overflow-y-auto flex-1 space-y-3 text-xs">
        {/* OPENINGS & ARCHES */}
        {activeTab === 'openings' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-[#5C6760] font-mono">
              <span>Host: {targetRoom ? targetRoom.name : 'No room selected'}</span>
              <span className="tabular-nums">{opWidthFt.toFixed(1)}′ × {opHeightFt.toFixed(1)}′</span>
            </div>

            {/* Live Elevation Preview SVG */}
            <div className="bg-white border border-[#A64E35]/15 rounded-sm p-2">
              <svg viewBox="0 0 220 110" className="w-full h-24">
                <rect x="0" y="0" width="220" height="110" fill="#FBF7F2" />
                <line x1="16" y1="96" x2="204" y2="96" stroke="#A64E35" strokeWidth="1" opacity="0.3" />
                {(() => {
                  const drawW = Math.min(130, Math.max(46, opWidthFt * 14));
                  const drawH = Math.min(76, Math.max(30, opHeightFt * 8.5));
                  const x = 110 - drawW / 2;
                  const yBottom = opKind === 'window' ? Math.max(58, 96 - opSillFt * 7) : 96;
                  const yTop = yBottom - drawH;
                  if (opStyle === 'arch') {
                    const r = (drawW / 2) * Math.min(1, opArchRatio * 1.15);
                    const springY = yTop + r;
                    return (
                      <g>
                        <path
                          d={`M ${x} ${yBottom} L ${x} ${springY} A ${drawW / 2} ${r} 0 0 1 ${x + drawW} ${springY} L ${x + drawW} ${yBottom} Z`}
                          fill="#FFFFFF"
                          stroke={finishHex}
                          strokeWidth="4"
                        />
                        <path
                          d={`M ${x + 5} ${yBottom} L ${x + 5} ${springY} A ${drawW / 2 - 5} ${Math.max(4, r - 5)} 0 0 1 ${x + drawW - 5} ${springY} L ${x + drawW - 5} ${yBottom}`}
                          fill="none"
                          stroke="#C86446"
                          strokeWidth="1"
                          strokeDasharray="3 2"
                        />
                      </g>
                    );
                  }
                  return (
                    <g>
                      <rect
                        x={x}
                        y={yTop}
                        width={drawW}
                        height={drawH}
                        fill={opKind === 'window' ? '#E4F0EE' : '#F4EFE4'}
                        stroke={finishHex}
                        strokeWidth={Math.max(2, opFrameIn * 0.9)}
                      />
                      {(opStyle === 'double' || opStyle === 'french' || opStyle === 'sliding' || opStyle === 'bifold') && (
                        <line x1={110} y1={yTop} x2={110} y2={yBottom} stroke={finishHex} strokeWidth="2" />
                      )}
                      {opStyle === 'pocket' && (
                        <rect x={x + drawW} y={yTop} width={drawW * 0.45} height={drawH} fill="none" stroke="#9E533B" strokeDasharray="3 2" />
                      )}
                      {opStyle === 'bifold' && (
                        <>
                          <line x1={x} y1={yTop} x2={x + drawW * 0.25} y2={yTop + drawH / 2} stroke={finishHex} strokeWidth="1" />
                          <line x1={x + drawW * 0.25} y1={yTop + drawH / 2} x2={x} y2={yBottom} stroke={finishHex} strokeWidth="1" />
                        </>
                      )}
                      {opKind === 'door' && opStyle === 'single' && (
                        <circle cx={x + drawW - 8} cy={yTop + drawH * 0.55} r="2.3" fill="#C86446" />
                      )}
                      <text x="110" y={107} textAnchor="middle" fontSize="8" fill="#5C6760" fontFamily="monospace">
                        {opStyle.toUpperCase()} · {opWidthFt.toFixed(1)}' × {opHeightFt.toFixed(1)}'
                      </text>
                    </g>
                  );
                })()}
              </svg>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Type</span>
                <select
                  value={opKind}
                  onChange={(e) => {
                    const k = e.target.value as RoomOpening['kind'];
                    setOpKind(k);
                    if (k === 'window') { setOpSillFt(3); setOpHeightFt(4.5); if (opStyle === 'arch') setOpStyle('sliding'); }
                    if (k === 'door') { setOpSillFt(0); setOpHeightFt(7); }
                  }}
                  className="w-full bg-white border border-[#A64E35]/20 px-2 py-1.5 text-xs rounded-sm"
                >
                  <option value="door">Door / Portal</option>
                  <option value="window">Window</option>
                  <option value="ventilator">Ventilator</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Style</span>
                <select
                  value={opStyle}
                  onChange={(e) => setOpStyle(e.target.value as OpeningLeafStyle)}
                  className="w-full bg-white border border-[#A64E35]/20 px-2 py-1.5 text-xs rounded-sm"
                >
                  <option value="arch">Arch Opening</option>
                  <option value="single">Single Swing</option>
                  <option value="double">Double Leaf</option>
                  <option value="sliding">Sliding</option>
                  <option value="pocket">Pocket Door</option>
                  <option value="bifold">Bi-Fold</option>
                  <option value="french">French Glazed</option>
                  <option value="casement">Casement</option>
                  <option value="louver">Louvered</option>
                  <option value="fixed">Fixed Glass</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Width ft</span>
                <input type="number" step="0.25" min="1.5" max="16" value={opWidthFt} onChange={(e) => setOpWidthFt(Number(e.target.value) || 3)} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 tabular-nums rounded-sm" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Height ft</span>
                <input type="number" step="0.25" min="1.5" max="12" value={opHeightFt} onChange={(e) => setOpHeightFt(Number(e.target.value) || 7)} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 tabular-nums rounded-sm" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Wall</span>
                <select value={opWall} onChange={(e) => setOpWall(e.target.value as 'N' | 'E' | 'S' | 'W')} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 rounded-sm">
                  <option value="N">North</option>
                  <option value="E">East</option>
                  <option value="S">South</option>
                  <option value="W">West</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">Frame Finish</span>
                <select value={opFinish} onChange={(e) => setOpFinish(e.target.value as OpeningFrameFinish)} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 rounded-sm">
                  {Object.entries(FRAME_FINISH_HEX).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#5C6760]">{opStyle === 'arch' ? 'Arch Rise' : opKind === 'window' ? 'Sill ft' : 'Swing'}</span>
                {opStyle === 'arch' ? (
                  <input type="number" step="0.1" min="0.2" max="1" value={opArchRatio} onChange={(e) => setOpArchRatio(Number(e.target.value) || 0.5)} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 tabular-nums rounded-sm" />
                ) : opKind === 'window' ? (
                  <input type="number" step="0.25" min="0" max="6" value={opSillFt} onChange={(e) => setOpSillFt(Number(e.target.value) || 3)} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 tabular-nums rounded-sm" />
                ) : (
                  <select value={opSwing} onChange={(e) => setOpSwing(e.target.value as 'in' | 'out' | 'sliding')} className="w-full bg-white border border-[#A64E35]/20 px-2 py-1 rounded-sm">
                    <option value="in">Swing In (CW)</option>
                    <option value="out">Swing Out</option>
                    <option value="sliding">Sliding</option>
                  </select>
                )}
              </label>
            </div>

            <button
              onClick={handlePlaceOpening}
              className="w-full bg-[#A64E35] hover:bg-[#1B4A37] text-[#F7F2EC] py-2 font-mono text-[11px] uppercase tracking-wider rounded-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#DF8565]" /> Place {opStyle} on {opWall} Wall
            </button>
          </div>
        )}

        {/* CUSTOM FURNITURE BUILDER & STUDIO LIBRARY */}
        {activeTab === 'furniture' && (
          <div className="space-y-3">
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold">
                  Build Custom Furniture
                </span>
                <span className="text-[10px] font-mono text-[#5C6760] tabular-nums">
                  {furnW.toFixed(1)}' × {furnD.toFixed(1)}' × {furnH.toFixed(1)}'
                </span>
              </div>

              {/* 2D Symbol Preview */}
              <svg viewBox="0 0 180 70" className="w-full h-16 bg-[#FBF7F2] border border-[#A64E35]/10 rounded-sm">
                {(() => {
                  const pw = Math.min(110, Math.max(28, furnW * 12));
                  const pd = Math.min(44, Math.max(18, furnD * 8));
                  const px = 90 - pw / 2;
                  const py = 35 - pd / 2;
                  if (furnShape === 'circle') {
                    return <ellipse cx="90" cy="35" rx={pw / 2} ry={pd / 2} fill={furnHex} fillOpacity="0.82" stroke="#A64E35" strokeWidth="1.4" />;
                  }
                  if (furnShape === 'l_shape') {
                    return (
                      <path
                        d={`M ${px} ${py} H ${px + pw} V ${py + pd * 0.48} H ${px + pw * 0.42} V ${py + pd} H ${px} Z`}
                        fill={furnHex}
                        fillOpacity="0.82"
                        stroke="#A64E35"
                        strokeWidth="1.4"
                      />
                    );
                  }
                  if (furnShape === 'polygon') {
                    return (
                      <polygon
                        points={`${px + pw * 0.16},${py} ${px + pw * 0.84},${py} ${px + pw},${py + pd * 0.5} ${px + pw * 0.84},${py + pd} ${px + pw * 0.16},${py + pd} ${px},${py + pd * 0.5}`}
                        fill={furnHex}
                        fillOpacity="0.82"
                        stroke="#A64E35"
                        strokeWidth="1.4"
                      />
                    );
                  }
                  return (
                    <rect
                      x={px}
                      y={py}
                      width={pw}
                      height={pd}
                      rx={furnShape === 'rounded' ? 8 : 1}
                      fill={furnHex}
                      fillOpacity="0.82"
                      stroke="#A64E35"
                      strokeWidth="1.4"
                    />
                  );
                })()}
              </svg>

              <input
                type="text"
                value={furnName}
                onChange={(e) => setFurnName(e.target.value)}
                placeholder="Furniture name..."
                className="w-full bg-[#FBF7F2] border border-[#A64E35]/20 px-2 py-1 text-xs rounded-sm"
              />

              <div className="grid grid-cols-2 gap-2">
                <select value={furnShape} onChange={(e) => setFurnShape(e.target.value as CustomFurnitureShape)} className="bg-white border border-[#A64E35]/20 px-2 py-1 text-xs rounded-sm">
                  <option value="rounded">Rounded Rect</option>
                  <option value="rect">Rectangle</option>
                  <option value="l_shape">L-Shape</option>
                  <option value="circle">Circle / Oval</option>
                  <option value="polygon">Chamfer Hex</option>
                </select>
                <select value={furnCat} onChange={(e) => setFurnCat(e.target.value as FurnitureBlock['category'])} className="bg-white border border-[#A64E35]/20 px-2 py-1 text-xs rounded-sm">
                  <option value="living">Living</option>
                  <option value="dining">Dining</option>
                  <option value="bedroom">Bedroom</option>
                  <option value="kitchen">Kitchen</option>
                  <option value="office">Office</option>
                  <option value="pooja">Pooja</option>
                  <option value="storage">Storage</option>
                  <option value="sanitary">Sanitary</option>
                </select>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">W ft</span><input type="number" step="0.5" min="1" max="20" value={furnW} onChange={(e) => setFurnW(Number(e.target.value) || 3)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">D ft</span><input type="number" step="0.5" min="1" max="20" value={furnD} onChange={(e) => setFurnD(Number(e.target.value) || 2)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">H ft</span><input type="number" step="0.25" min="0.5" max="12" value={furnH} onChange={(e) => setFurnH(Number(e.target.value) || 2.5)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Finish</span><input type="color" value={furnHex} onChange={(e) => setFurnHex(e.target.value)} className="w-full h-[26px] border border-[#A64E35]/20 rounded-sm cursor-pointer" /></label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <input type="text" value={furnMat} onChange={(e) => setFurnMat(e.target.value)} placeholder="Material (e.g. Teak)" className="border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm" />
                <input type="text" value={furnVastuNote} onChange={(e) => setFurnVastuNote(e.target.value)} placeholder="Vastu note..." className="border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm" />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() =>
                    placeFurnitureTemplate({
                      id: `custom_${Date.now()}`,
                      name: furnName.trim() || 'Custom Piece',
                      category: furnCat,
                      shape: furnShape,
                      widthFt: furnW,
                      depthFt: furnD,
                      heightFt: furnH,
                      seatHeightFt: furnSeatH,
                      clearanceFrontFt: furnClearance,
                      finishHex: furnHex,
                      materialLabel: furnMat,
                      vastuRule: furnVastuNote,
                    })
                  }
                  className="bg-[#A64E35] hover:bg-[#1B4A37] text-[#F7F2EC] py-1.5 font-mono text-[10px] uppercase tracking-wider rounded-sm flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-[#DF8565]" /> Place
                </button>
                <button
                  onClick={handleSaveCustomFurniture}
                  disabled={savingFurn}
                  className="border border-[#9E533B] text-[#161210] hover:bg-[#DF8565]/20 py-1.5 font-mono text-[10px] uppercase tracking-wider rounded-sm flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  {savingFurn ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3 text-[#9E533B]" />} Save Lib
                </button>
              </div>
            </div>

            {/* Studio Library list */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#5C6760]">
                Studio Library · {savedFurnitureTemplates.length} items
              </div>
              {savedFurnitureTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between gap-2 bg-white border border-[#A64E35]/12 px-2.5 py-2 rounded-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-3 h-3 rounded-sm shrink-0 border border-black/10" style={{ backgroundColor: tpl.finishHex }} />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{tpl.name}</div>
                      <div className="text-[10px] font-mono text-[#5C6760] tabular-nums">
                        {tpl.shape} · {tpl.widthFt}'×{tpl.depthFt}'×{tpl.heightFt}'
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => placeFurnitureTemplate(tpl)}
                      className="text-[10px] font-mono uppercase px-2 py-1 bg-[#A64E35] text-[#F7F2EC] rounded-sm cursor-pointer hover:bg-[#1B4A37]"
                    >
                      Add
                    </button>
                    {!tpl.isBuiltIn && (
                      <button
                        onClick={() => onDeleteLibraryItem(tpl.id)}
                        className="p-1 text-[#8E9690] hover:text-[#B42318] cursor-pointer"
                        aria-label="Delete library item"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PARAMETRIC STAIRCASE, COLUMN, BEAM & SHAFT */}
        {activeTab === 'structure' && (
          <div className="space-y-3">
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold">
                  Parametric Staircase Builder
                </span>
                <span className={`text-[10px] font-mono ${stairSpec.blondelStatus === 'optimal' ? 'text-[#9E533B]' : stairSpec.blondelStatus === 'caution' ? 'text-[#B45309]' : 'text-[#B42318]'}`}>
                  {stairSpec.riserCount}R · {stairSpec.actualRiserIn}"R
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select value={stairKind} onChange={(e) => setStairKind(e.target.value as StaircaseKind)} className="border border-[#A64E35]/20 px-2 py-1 text-xs rounded-sm">
                  <option value="straight">Straight Flight</option>
                  <option value="l_shape">L-Shape (90°)</option>
                  <option value="u_shape">U-Shape (180°)</option>
                  <option value="spiral">Spiral Helix</option>
                </select>
                <select value={stairTurnDir} onChange={(e) => setStairTurnDir(e.target.value as 'clockwise' | 'anticlockwise')} className="border border-[#A64E35]/20 px-2 py-1 text-xs rounded-sm">
                  <option value="clockwise">Clockwise (Vastu ✓)</option>
                  <option value="anticlockwise">Anticlockwise</option>
                </select>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Width ft</span><input type="number" step="0.25" min="2.75" max="7" value={stairWidthFt} onChange={(e) => setStairWidthFt(Number(e.target.value) || 3.5)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Rise ft</span><input type="number" step="0.5" min="8" max="16" value={stairRiseFt} onChange={(e) => setStairRiseFt(Number(e.target.value) || 10)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Riser "</span><input type="number" step="0.25" min="5.5" max="8.5" value={stairRiserIn} onChange={(e) => setStairRiserIn(Number(e.target.value) || 7)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Tread "</span><input type="number" step="0.5" min="9" max="13" value={stairTreadIn} onChange={(e) => setStairTreadIn(Number(e.target.value) || 10.5)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 tabular-nums text-[11px] rounded-sm" /></label>
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono text-[#5C6760] bg-[#FBF7F2] px-2 py-1 border border-[#A64E35]/10">
                <span className="tabular-nums">Footprint {stairSpec.footprintWidthFt}' × {stairSpec.footprintDepthFt}'</span>
                <span className="tabular-nums">2R+T = {stairSpec.blondelSumIn}"</span>
              </div>

              <button
                onClick={() => {
                  onCommitFloorPatch((draft) => {
                    const st: StaircaseEntity = {
                      id: `stair_${Date.now()}`,
                      label: stairLabel.trim() || 'Staircase',
                      kind: stairKind,
                      x: Number(Math.max(2, (draft.widthFt - stairSpec.footprintWidthFt) * 0.5).toFixed(2)),
                      y: Number(Math.max(2, (draft.heightFt - stairSpec.footprintDepthFt) * 0.5).toFixed(2)),
                      widthFt: stairWidthFt,
                      totalRiseFt: stairRiseFt,
                      riserIn: stairRiserIn,
                      treadIn: stairTreadIn,
                      rotationDeg: stairRotDeg,
                      turnDir: stairTurnDir,
                      handrailSide: 'both',
                    };
                    return { ...draft, staircases: [...(draft.staircases || []), st] };
                  }, `Added ${stairKind.replace('_', ' ')} staircase`);
                }}
                className="w-full bg-[#A64E35] hover:bg-[#1B4A37] text-[#F7F2EC] py-1.5 font-mono text-[10px] uppercase tracking-wider rounded-sm cursor-pointer"
              >
                + Place Staircase on Plan
              </button>
            </div>

            {/* RCC Column Builder */}
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold">
                RCC Column & Vertical Shaft
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <select value={colShape} onChange={(e) => setColShape(e.target.value as 'rect' | 'circle')} className="border border-[#A64E35]/20 px-1.5 py-1 text-xs rounded-sm">
                  <option value="rect">Rect Pier</option>
                  <option value="circle">Circular</option>
                </select>
                <input type="number" step="0.25" min="0.5" max="4" value={colW} onChange={(e) => setColW(Number(e.target.value) || 1)} className="border border-[#A64E35]/20 px-1.5 py-1 text-xs tabular-nums rounded-sm" placeholder="W ft" />
                <input type="number" step="0.25" min="0.5" max="4" value={colD} onChange={(e) => setColD(Number(e.target.value) || 1.5)} className="border border-[#A64E35]/20 px-1.5 py-1 text-xs tabular-nums rounded-sm" placeholder="D ft" />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() =>
                    onCommitFloorPatch((draft) => {
                      const nextIdx = (draft.columns || []).length + 1;
                      const col: StructuralColumnEntity = {
                        id: `col_${Date.now()}`,
                        code: `C${nextIdx}`,
                        x: Number((draft.widthFt * 0.5).toFixed(2)),
                        y: Number((draft.heightFt * 0.5).toFixed(2)),
                        widthFt: colW,
                        depthFt: colShape === 'circle' ? colW : colD,
                        shape: colShape,
                        heightFt: 10,
                        isLocked: false,
                      };
                      return { ...draft, columns: [...(draft.columns || []), col] };
                    }, 'Placed RCC column')
                  }
                  className="bg-[#A64E35] text-[#F7F2EC] py-1.5 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                >
                  + Column
                </button>
                <button
                  onClick={() =>
                    onCommitFloorPatch((draft) => {
                      const sh: StructuralShaftEntity = {
                        id: `shaft_${Date.now()}`,
                        label: shaftKind.replace('_', ' ').toUpperCase(),
                        kind: shaftKind,
                        x: Number((draft.widthFt * 0.45).toFixed(2)),
                        y: Number((draft.heightFt * 0.45).toFixed(2)),
                        widthFt: shaftKind === 'lift_core' ? 5.5 : 3.0,
                        depthFt: shaftKind === 'lift_core' ? 5.5 : 2.5,
                        heightFt: 10,
                        isLocked: true,
                      };
                      return { ...draft, shafts: [...(draft.shafts || []), sh] };
                    }, `Added ${shaftKind.replace('_', ' ')}`)
                  }
                  className="border border-[#A64E35]/30 text-[#161210] hover:bg-[#A64E35]/5 py-1.5 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                >
                  + Shaft
                </button>
              </div>
              <select value={shaftKind} onChange={(e) => setShaftKind(e.target.value as StructuralShaftEntity['kind'])} className="w-full border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm">
                <option value="plumbing_shaft">Plumbing Riser Shaft</option>
                <option value="lift_core">Lift / Elevator Core</option>
                <option value="stair_core">Stair Core Void</option>
                <option value="duct">HVAC / Exhaust Duct</option>
              </select>
            </div>

            {(floor.staircases || []).length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase text-[#5C6760]">Placed Staircases</div>
                {(floor.staircases || []).map((st) => (
                  <div key={st.id} className="flex items-center justify-between bg-white border border-[#A64E35]/12 px-2 py-1.5 rounded-sm text-[11px]">
                    <span>{st.label} · {st.kind} · {st.turnDir === 'clockwise' ? 'CW' : 'CCW'}</span>
                    <button
                      onClick={() =>
                        onCommitFloorPatch(
                          (d) => ({ ...d, staircases: (d.staircases || []).filter((x) => x.id !== st.id) }),
                          `Removed ${st.label}`
                        )
                      }
                      className="text-[#8E9690] hover:text-[#B42318] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* LIVE BOQ QUANTITY SCHEDULE */}
        {activeTab === 'boq' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
              <div className="bg-white border border-[#A64E35]/15 p-2 rounded-sm">
                <div className="text-[13px] font-semibold tabular-nums text-[#161210]">{boqSchedule.totalWallLinearFt}′</div>
                <div className="text-[9px] text-[#5C6760] uppercase">Walls LF</div>
              </div>
              <div className="bg-white border border-[#A64E35]/15 p-2 rounded-sm">
                <div className="text-[13px] font-semibold tabular-nums text-[#161210]">{boqSchedule.doorCount + boqSchedule.archCount}/{boqSchedule.windowCount}</div>
                <div className="text-[9px] text-[#5C6760] uppercase">Doors / Win</div>
              </div>
              <div className="bg-white border border-[#A64E35]/15 p-2 rounded-sm">
                <div className="text-[13px] font-semibold tabular-nums text-[#161210]">{boqSchedule.furnitureCount}</div>
                <div className="text-[9px] text-[#5C6760] uppercase">Fixtures</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <select
                value={boqFilter}
                onChange={(e) => setBoqFilter(e.target.value as 'All' | ParametricBoqCategory)}
                className="bg-white border border-[#A64E35]/20 px-2 py-1 text-[11px] font-mono rounded-sm"
              >
                <option value="All">All Trades ({boqSchedule.rows.length})</option>
                <option value="Walls">Walls & Masonry</option>
                <option value="Openings">Doors, Windows & Arches</option>
                <option value="Structure">Columns & Shafts</option>
                <option value="Staircases">Staircases</option>
                <option value="Furniture">Furniture & Fixtures</option>
              </select>
              <button
                onClick={() => exportParametricBoqCsv(boqSchedule, projectName)}
                className="bg-[#A64E35] text-[#F7F2EC] px-2.5 py-1 text-[10px] font-mono uppercase flex items-center gap-1 rounded-sm cursor-pointer"
              >
                <Download className="w-3 h-3 text-[#DF8565]" /> CSV
              </button>
            </div>

            {filteredBoqRows.length === 0 ? (
              <div className="text-center py-6 text-[11px] text-[#5C6760] bg-white border border-[#A64E35]/10 rounded-sm">
                No {boqFilter === 'All' ? 'parametric' : boqFilter.toLowerCase()} entries yet. Draft walls, openings, stairs, or furniture to populate live quantities.
              </div>
            ) : (
              <div className="bg-white border border-[#A64E35]/15 rounded-sm divide-y divide-[#A64E35]/10 max-h-[340px] overflow-y-auto">
                {filteredBoqRows.map((row) => (
                  <div key={row.id} className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{row.code} · {row.description}</div>
                      <div className="text-[10px] font-mono text-[#5C6760]">{row.spec}</div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="font-semibold">{row.quantity} {row.unit}</div>
                      <div className="text-[9px] text-[#5C6760]">{row.areaOrVol}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* DRAFTING: OFFSET, ARRAY, BLOCKS, CALLOUTS, AUTO-DIMS */}
        {activeTab === 'drafting' && (
          <div className="space-y-3">
            <label className="flex items-center justify-between bg-white border border-[#A64E35]/15 px-2.5 py-2 rounded-sm cursor-pointer">
              <span className="text-xs font-medium">Auto Dimension Chains</span>
              <input
                type="checkbox"
                checked={Boolean(floor.autoDimChains)}
                onChange={(e) =>
                  onCommitFloorPatch((d) => ({ ...d, autoDimChains: e.target.checked }), 'Toggled auto dimension chains')
                }
                className="accent-[#A64E35]"
              />
            </label>

            {/* Wall Offset & Linear Array */}
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold">
                Wall Offset & Array
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Offset ft</span><input type="number" step="0.5" value={offsetFt} onChange={(e) => setOffsetFt(Number(e.target.value) || 3)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 text-[11px] tabular-nums rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Array Count</span><input type="number" min="2" max="12" value={arrayCount} onChange={(e) => setArrayCount(Number(e.target.value) || 4)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 text-[11px] tabular-nums rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Step X ft</span><input type="number" step="0.5" value={arrayDxFt} onChange={(e) => setArrayDxFt(Number(e.target.value) || 0)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 text-[11px] tabular-nums rounded-sm" /></label>
                <label className="space-y-0.5"><span className="text-[9px] font-mono text-[#5C6760]">Step Y ft</span><input type="number" step="0.5" value={arrayDyFt} onChange={(e) => setArrayDyFt(Number(e.target.value) || 0)} className="w-full border border-[#A64E35]/20 px-1.5 py-1 text-[11px] tabular-nums rounded-sm" /></label>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  onClick={() => {
                    const walls = floor.walls || [];
                    const lastWall = walls[walls.length - 1];
                    if (!lastWall) { onToast?.('Draw at least one wall first.'); return; }
                    onCommitFloorPatch(
                      (d) => ({ ...d, walls: [...(d.walls || []), createOffsetWall(lastWall, offsetFt)] }),
                      `Offset wall ${offsetFt} ft`
                    );
                  }}
                  className="bg-[#A64E35] text-[#F7F2EC] py-1.5 font-mono text-[9px] uppercase rounded-sm cursor-pointer"
                >
                  Offset
                </button>
                <button
                  onClick={() => {
                    const walls = floor.walls || [];
                    const lastWall = walls[walls.length - 1];
                    if (!lastWall) { onToast?.('Draw at least one wall first.'); return; }
                    onCommitFloorPatch(
                      (d) => ({ ...d, walls: [...(d.walls || []), ...createLinearArrayWalls(lastWall, arrayCount, arrayDxFt, arrayDyFt)] }),
                      `Linear array ×${arrayCount}`
                    );
                  }}
                  className="border border-[#A64E35]/30 py-1.5 font-mono text-[9px] uppercase rounded-sm cursor-pointer"
                >
                  Lin Array
                </button>
                <button
                  onClick={() => {
                    const cols = floor.columns || [];
                    const lastCol = cols[cols.length - 1];
                    if (!lastCol) { onToast?.('Place at least one column first.'); return; }
                    const center = { x: floor.widthFt / 2, y: floor.heightFt / 2 };
                    onCommitFloorPatch(
                      (d) => ({ ...d, columns: [...(d.columns || []), ...createPolarArrayColumns(lastCol, center, arrayCount)] }),
                      `Polar array ×${arrayCount}`
                    );
                  }}
                  className="border border-[#A64E35]/30 py-1.5 font-mono text-[9px] uppercase rounded-sm cursor-pointer"
                >
                  Polar Col
                </button>
              </div>
            </div>

            {/* Callout Leader */}
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold flex items-center gap-1">
                <MessageSquare className="w-3 h-3" /> Callout Leader
              </div>
              <input value={calloutText} onChange={(e) => setCalloutText(e.target.value)} className="w-full border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm" />
              <div className="flex gap-1.5">
                <select value={calloutCat} onChange={(e) => setCalloutCat(e.target.value as NonNullable<CadCalloutLeader['category']>)} className="flex-1 border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm">
                  <option value="note">Site Note</option>
                  <option value="material">Material Spec</option>
                  <option value="vastu">Vastu Guidance</option>
                  <option value="dimension">Dimension Note</option>
                </select>
                <button
                  onClick={() =>
                    onCommitFloorPatch((d) => {
                      const anchor = targetRoom
                        ? { x: targetRoom.x + targetRoom.width / 2, y: targetRoom.y + targetRoom.height / 2 }
                        : { x: d.widthFt / 2, y: d.heightFt / 2 };
                      const call: CadCalloutLeader = {
                        id: `call_${Date.now()}`,
                        anchor,
                        elbow: { x: anchor.x + 3.5, y: Math.max(1.5, anchor.y - 2.8) },
                        text: calloutText.trim() || 'Note',
                        category: calloutCat,
                      };
                      return { ...d, callouts: [...(d.callouts || []), call] };
                    }, 'Pinned callout leader')
                  }
                  className="bg-[#A64E35] text-[#F7F2EC] px-3 py-1 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                >
                  Pin
                </button>
              </div>
            </div>

            {/* Named CAD Groups & Reusable Blocks */}
            <div className="bg-white border border-[#A64E35]/15 p-2.5 rounded-sm space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] font-semibold">
                Groups & Studio Blocks
              </div>
              <div className="flex gap-1.5">
                <input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Block name..." className="flex-1 border border-[#A64E35]/20 px-2 py-1 text-[11px] rounded-sm" />
                <button
                  onClick={async () => {
                    const roomFurn = (targetRoom?.furniture || []).map(({ id: _omit, ...rest }) => rest);
                    const wallSnaps = (floor.walls || []).slice(-4).map(({ id: _omit, ...rest }) => rest);
                    await onSaveLibraryItem({
                      itemKind: 'block',
                      name: groupName.trim() || 'Studio Block',
                      category: 'block',
                      payload: {
                        description: `${roomFurn.length} furniture · ${wallSnaps.length} walls`,
                        furniture: roomFurn,
                        walls: wallSnaps,
                      },
                    });
                    onCommitFloorPatch((d) => {
                      const grp: CadGroupBlock = {
                        id: `grp_${Date.now()}`,
                        name: groupName.trim() || 'Studio Block',
                        kind: 'block',
                        entityIds: (targetRoom?.furniture || []).map((f) => f.id),
                        createdAt: new Date().toISOString(),
                      };
                      return { ...d, groups: [...(d.groups || []), grp] };
                    }, `Saved block "${groupName}"`);
                  }}
                  className="bg-[#A64E35] text-[#F7F2EC] px-2.5 py-1 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                >
                  Save
                </button>
              </div>
              {savedBlocks.length > 0 && (
                <div className="space-y-1">
                  {savedBlocks.map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-[11px] bg-[#FBF7F2] px-2 py-1 border border-[#A64E35]/10">
                      <span className="truncate">{b.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => {
                            const payload = b.payload as { walls?: Array<Omit<StructuralWallEntity, 'id'>>; furniture?: Array<Omit<FurnitureBlock, 'id'>> };
                            onCommitFloorPatch((d) => {
                              const nextWalls = [
                                ...(d.walls || []),
                                ...(payload.walls || []).map((w, idx) => ({
                                  ...w,
                                  id: `wall_blk_${Date.now()}_${idx}`,
                                  x1: w.x1 + 2,
                                  y1: w.y1 + 2,
                                  x2: w.x2 + 2,
                                  y2: w.y2 + 2,
                                })),
                              ];
                              return { ...d, walls: nextWalls };
                            }, `Inserted block "${b.name}"`);
                          }}
                          className="text-[9px] font-mono uppercase bg-[#A64E35] text-white px-1.5 py-0.5 rounded-sm cursor-pointer"
                        >
                          Insert
                        </button>
                        <button onClick={() => onDeleteLibraryItem(b.id)} className="text-[#8E9690] hover:text-[#B42318] cursor-pointer">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* AI TEXT-TO-CAD */}
        {activeTab === 'ai_cad' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#5C6760] leading-relaxed">
              Describe walls, curved arcs, arched doors, bespoke furniture, stairs, columns, or callouts. Preview the generated CAD diff before applying as one undoable step.
            </p>
            <textarea
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              rows={3}
              placeholder="e.g. Add an 8 ft arched opening on the living room East wall"
              className="w-full bg-white border border-[#A64E35]/20 p-2 text-xs rounded-sm resize-none focus:outline-none focus:border-[#9E533B]"
            />
            <button
              onClick={() => handleRunAiCad()}
              disabled={aiLoading || !aiPrompt.trim()}
              className="w-full bg-[#A64E35] hover:bg-[#1B4A37] text-[#F7F2EC] py-2 font-mono text-[11px] uppercase tracking-wider rounded-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DF8565]" /> : <Sparkles className="w-3.5 h-3.5 text-[#DF8565]" />}
              Generate CAD Patch Preview
            </button>

            <div className="space-y-1">
              <div className="text-[9px] font-mono uppercase text-[#5C6760]">Quick Commands</div>
              {AI_CAD_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => { setAiPrompt(ex); handleRunAiCad(ex); }}
                  className="w-full text-left text-[11px] bg-white hover:bg-[#DF8565]/15 border border-[#A64E35]/12 px-2 py-1.5 rounded-sm transition-colors cursor-pointer"
                >
                  {ex}
                </button>
              ))}
            </div>

            {aiError && (
              <div className="text-[11px] text-[#B42318] bg-[#B42318]/10 border border-[#B42318]/25 px-2.5 py-2 rounded-sm">
                {aiError}
              </div>
            )}

            {aiPreview && (
              <div className="bg-white border border-[#9E533B] p-2.5 rounded-sm space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-[#9E533B]">
                  <span>Preview Diff ({aiPreview.actions.length} ops)</span>
                  <span>{aiPreview.providerUsed}</span>
                </div>
                <div className="text-xs text-[#161210]">{aiPreview.summary}</div>
                <ul className="space-y-1 text-[10px] font-mono text-[#5C6760]">
                  {aiPreview.actions.map((a, i) => (
                    <li key={i} className="truncate">
                      · {a.type.replace(/_/g, ' ')} {a.type === 'add_opening' ? `${a.widthFt}' ${a.leafStyle} (${a.wall})` : a.type === 'add_furniture' ? `${a.name} (${a.corner || 'CENTER'})` : a.type === 'add_staircase' ? `${a.kind} ${a.turnDir}` : ''}
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    onClick={onApplyAiPreview}
                    className="bg-[#9E533B] text-white py-1.5 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                  >
                    Apply Undoable Patch
                  </button>
                  <button
                    onClick={() => onSetAiPreview(null)}
                    className="border border-[#A64E35]/25 py-1.5 font-mono text-[10px] uppercase rounded-sm cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
