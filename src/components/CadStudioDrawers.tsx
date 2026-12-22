import React, { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  Grid3X3,
  Layers,
  Stamp,
  RotateCw,
  Boxes,
  Zap,
  Filter,
} from 'lucide-react';
import {
  CadCustomBlockDef,
  CadHatchPatternId,
  CadStudioLayer,
  CadSymbolBlockKind,
  CadSymbolCategory,
  FloorPlan,
} from '../types/vastu';
import {
  HATCH_PATTERN_CATALOG,
  QuickFurnishPresetId,
  SMART_SYMBOL_CATALOG,
  SmartFixturePreset,
  SmartSymbolDef,
} from '../engine/yqArchEngine';

export type CadDrawerTab = 'layers' | 'hatches' | 'symbols' | 'macros' | 'array' | 'blocks' | null;

/* Safe pure-JSX compact preview icons for symbol cards (zero raw HTML injection) */
export const CadSymbolMiniPreview: React.FC<{ kind: CadSymbolBlockKind; stroke?: string }> = ({
  kind,
  stroke = '#7DD3FC',
}) => {
  const isCar = kind === 'car_sedan' || kind === 'car_suv';
  const isTree = kind === 'tree_canopy' || kind === 'tree_palm' || kind === 'shrub_cluster';
  const isElec = kind.startsWith('elec_');
  const isSan = kind.startsWith('sanitary_');
  return (
    <svg viewBox="-50 -50 100 100" className="w-8 h-8">
      {isCar && (
        <>
          <rect x="-38" y="-44" width="76" height="88" rx="14" fill="rgba(56,189,248,0.08)" stroke={stroke} strokeWidth="4.5" />
          <rect x="-28" y="-16" width="56" height="36" rx="7" fill="rgba(56,189,248,0.18)" stroke={stroke} strokeWidth="3" />
          <line x1="-26" y1="-16" x2="-34" y2="-32" stroke={stroke} strokeWidth="3" />
          <line x1="26" y1="-16" x2="34" y2="-32" stroke={stroke} strokeWidth="3" />
        </>
      )}
      {kind === 'bike_two_wheeler' && (
        <>
          <rect x="-18" y="-44" width="36" height="88" rx="16" fill="rgba(56,189,248,0.1)" stroke={stroke} strokeWidth="4.5" />
          <line x1="-34" y1="-20" x2="34" y2="-20" stroke={stroke} strokeWidth="5.5" strokeLinecap="round" />
        </>
      )}
      {isTree && (
        <>
          <circle cx="0" cy="0" r="40" fill="rgba(52,211,153,0.15)" stroke="#34D399" strokeWidth="4" />
          {kind === 'tree_palm' ? (
            <path d="M0 -36 L0 36 M-36 0 L36 0 M-25 -25 L25 25 M25 -25 L-25 25" stroke="#34D399" strokeWidth="4" />
          ) : (
            <circle cx="0" cy="0" r="24" fill="none" stroke="#34D399" strokeWidth="3" strokeDasharray="7 5" />
          )}
          <circle cx="0" cy="0" r="6" fill="#34D399" />
        </>
      )}
      {kind === 'north_arrow_classic' && (
        <>
          <circle cx="0" cy="0" r="38" fill="none" stroke={stroke} strokeWidth="4" />
          <polygon points="0,-44 16,18 0,6 -16,18" fill={stroke} />
          <polygon points="0,-44 0,6 16,18" fill="#34D399" />
        </>
      )}
      {(kind === 'section_tag' || kind === 'elevation_pointer') && (
        <>
          <circle cx="0" cy="4" r="28" fill="rgba(15,23,42,0.8)" stroke={stroke} strokeWidth="4" />
          <polygon points="0,-44 18,-22 -18,-22" fill="#34D399" />
          <line x1="-28" y1="4" x2="28" y2="4" stroke={stroke} strokeWidth="3" />
        </>
      )}
      {(kind === 'level_datum' || kind === 'slope_arrow' || kind === 'ceiling_height_tag') && (
        <>
          <line x1="-42" y1="0" x2="42" y2="0" stroke={stroke} strokeWidth="4.5" />
          <circle cx="-18" cy="0" r="14" fill="none" stroke={stroke} strokeWidth="4" />
          <polyline points="20,-16 40,0 20,16" fill="none" stroke="#34D399" strokeWidth="4.5" />
        </>
      )}
      {isSan && (
        <>
          <rect x="-36" y="-40" width="72" height="80" rx={kind.includes('wc') ? '22' : '8'} fill="rgba(56,189,248,0.12)" stroke="#38BDF8" strokeWidth="4.5" />
          {kind.includes('shower') && <path d="M-36 -40 L36 40 M36 -40 L-36 40" stroke="#38BDF8" strokeWidth="3" />}
          {kind.includes('basin') && <ellipse cx="0" cy="4" rx="22" ry="18" fill="rgba(15,23,42,0.7)" stroke="#7DD3FC" strokeWidth="3.5" />}
          {kind.includes('wc') && <rect x="-32" y="-40" width="64" height="22" fill="rgba(15,23,42,0.7)" stroke="#38BDF8" strokeWidth="4" />}
        </>
      )}
      {kind.startsWith('kitchen_') && (
        <>
          <rect x="-42" y="-34" width="84" height="68" rx="6" fill="rgba(129,140,248,0.1)" stroke={stroke} strokeWidth="4.5" />
          {kind === 'kitchen_hob_4' ? (
            <>
              <circle cx="-18" cy="-12" r="10" fill="none" stroke="#FB7185" strokeWidth="4" />
              <circle cx="18" cy="-12" r="9" fill="none" stroke="#FB7185" strokeWidth="4" />
              <circle cx="-18" cy="12" r="9" fill="none" stroke="#FB7185" strokeWidth="4" />
              <circle cx="18" cy="12" r="10" fill="none" stroke="#FB7185" strokeWidth="4" />
            </>
          ) : kind === 'kitchen_sink' ? (
            <>
              <rect x="-32" y="-20" width="28" height="40" rx="4" fill="rgba(56,189,248,0.18)" stroke="#38BDF8" strokeWidth="3.5" />
              <rect x="4" y="-20" width="28" height="40" rx="4" fill="rgba(56,189,248,0.18)" stroke="#38BDF8" strokeWidth="3.5" />
            </>
          ) : (
            <circle cx="0" cy="4" r="20" fill="rgba(56,189,248,0.18)" stroke={stroke} strokeWidth="4" />
          )}
        </>
      )}
      {isElec && (
        <>
          {kind === 'elec_fan' ? (
            <>
              <circle cx="0" cy="0" r="10" fill="#FBBF24" />
              <path d="M0 -10 L-8 -42 L8 -42 Z M8 5 L40 16 L32 30 Z M-8 5 L-32 30 L-40 16 Z" fill="rgba(251,191,36,0.22)" stroke="#FBBF24" strokeWidth="3.5" />
            </>
          ) : (
            <>
              <circle cx="0" cy="0" r="30" fill="rgba(251,191,36,0.15)" stroke="#FBBF24" strokeWidth="4" />
              <path d="M-16 -16 L16 16 M16 -16 L-16 16" stroke="#FBBF24" strokeWidth="3.5" />
            </>
          )}
        </>
      )}
      {kind.startsWith('person_') && (
        <>
          <ellipse cx="0" cy="0" rx="38" ry="18" fill="rgba(129,140,248,0.12)" stroke="#A5B4FC" strokeWidth="4" />
          <circle cx="0" cy="0" r="15" fill="rgba(129,140,248,0.28)" stroke="#A5B4FC" strokeWidth="3.5" />
        </>
      )}
    </svg>
  );
};

interface CadStudioDrawersProps {
  openTab: CadDrawerTab;
  onChangeTab: (tab: CadDrawerTab) => void;
  floor: FloorPlan;
  layers: CadStudioLayer[];
  activeLayerId: string;
  onSelectActiveLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<CadStudioLayer>) => void;
  onIsolateLayer: (id: string) => void;
  onThawAllLayers: () => void;
  onAddCustomLayer: (name: string, color: string) => void;
  selectedRoomId: string | null;
  activeHatchPattern: CadHatchPatternId;
  onSelectHatchPattern: (p: CadHatchPatternId) => void;
  hatchScale: number;
  onChangeHatchScale: (v: number) => void;
  onApplyHatchToSelectedRoom: (pattern: CadHatchPatternId) => void;
  onStartHatchPickMode: (pattern: CadHatchPatternId) => void;
  activeSymbolDef: SmartSymbolDef | null;
  onSelectSymbolToStamp: (def: SmartSymbolDef) => void;
  symbolRotationDeg: number;
  onRotateSymbol: () => void;
  onRunAxisGrid: (mode: 'auto_detect' | 'uniform', spacingX: number, spacingY: number) => void;
  onClearAxisGrid: () => void;
  onRunAutoColumns: (widthIn: number, depthIn: number, shape: 'rect' | 'circle') => void;
  onRunAutoDims: () => void;
  onRunQuickFurnish: (preset: QuickFurnishPresetId) => void;
  onRunSmartFixture: (preset: SmartFixturePreset) => void;
  onRunFalseCeiling?: () => void;
  onRunAutoArch?: () => void;
  onHealWalls: () => void;
  onRunArrayRect: (rows: number, cols: number, sx: number, sy: number) => void;
  onRunArrayPolar: (count: number, totalDeg: number) => void;
  onCreateCustomBlock?: (name: string) => void;
  onInsertCustomBlock?: (block: CadCustomBlockDef) => void;
  onDeleteCustomBlock?: (blockId: string) => void;
  onQuickSelect?: (kind: 'all' | 'wall' | 'draft' | 'symbol' | 'hatch', layerId?: string) => void;
  selectedCount: number;
}

const SYMBOL_CATS: Array<{ id: CadSymbolCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'vehicles', label: 'Cars' },
  { id: 'landscape', label: 'Trees' },
  { id: 'markers', label: 'Tags' },
  { id: 'sanitary', label: 'Bath' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'electrical', label: 'Elec' },
  { id: 'people', label: 'Scale' },
];

export const CadStudioDrawers: React.FC<CadStudioDrawersProps> = ({
  openTab,
  onChangeTab,
  floor,
  layers,
  activeLayerId,
  onSelectActiveLayer,
  onUpdateLayer,
  onIsolateLayer,
  onThawAllLayers,
  onAddCustomLayer,
  selectedRoomId,
  activeHatchPattern,
  onSelectHatchPattern,
  hatchScale,
  onChangeHatchScale,
  onApplyHatchToSelectedRoom,
  onStartHatchPickMode,
  activeSymbolDef,
  onSelectSymbolToStamp,
  symbolRotationDeg,
  onRotateSymbol,
  onRunAxisGrid,
  onClearAxisGrid,
  onRunAutoColumns,
  onRunAutoDims,
  onRunQuickFurnish,
  onRunSmartFixture,
  onRunFalseCeiling,
  onRunAutoArch,
  onHealWalls,
  onRunArrayRect,
  onRunArrayPolar,
  onCreateCustomBlock,
  onInsertCustomBlock,
  onDeleteCustomBlock,
  onQuickSelect,
  selectedCount,
}) => {
  const [symQuery, setSymQuery] = useState('');
  const [symCat, setSymCat] = useState<CadSymbolCategory | 'all'>('all');
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerColor, setNewLayerColor] = useState('#38BDF8');
  const [bayX, setBayX] = useState(12);
  const [bayY, setBayY] = useState(12);
  const [colSize, setColSize] = useState<'9x15' | '9x18' | '12x12' | '12x18' | 'c12'>('9x15');
  const [arrMode, setArrMode] = useState<'rect' | 'polar'>('rect');
  const [arrRows, setArrRows] = useState(2);
  const [arrCols, setArrCols] = useState(3);
  const [arrSx, setArrSx] = useState(6);
  const [arrSy, setArrSy] = useState(6);
  const [arrCount, setArrCount] = useState(6);
  const [arrDeg, setArrDeg] = useState(360);
  const [newBlockName, setNewBlockName] = useState('');
  const [qselKind, setQselKind] = useState<'all' | 'wall' | 'draft' | 'symbol' | 'hatch'>('all');
  const [qselLayer, setQselLayer] = useState('');

  const filteredSymbols = useMemo(() => {
    const q = symQuery.trim().toLowerCase();
    return SMART_SYMBOL_CATALOG.filter((s) => {
      if (symCat !== 'all' && s.category !== symCat) return false;
      if (q && !s.label.toLowerCase().includes(q) && !s.category.includes(q)) return false;
      return true;
    });
  }, [symQuery, symCat]);

  const selectedRoom = floor.rooms.find((r) => r.id === selectedRoomId);
  const customBlocks = floor.customBlocks || [];

  if (!openTab) return null;

  return (
    <div className="absolute top-3 right-3 bottom-3 w-[312px] max-w-[92vw] bg-white border border-[#D8CBBF] rounded-xl shadow-2xl flex flex-col z-40 overflow-hidden text-[#231C18]">
      {/* Drawer Header */}
      <div className="bg-[#161210] text-[#FBF7F2] px-3.5 py-2.5 flex items-center justify-between border-b border-[#3A2D26]">
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          {openTab === 'layers' && <Layers className="w-3.5 h-3.5 text-[#DF8565]" />}
          {openTab === 'hatches' && <Grid3X3 className="w-3.5 h-3.5 text-[#DF8565]" />}
          {openTab === 'symbols' && <Stamp className="w-3.5 h-3.5 text-[#DF8565]" />}
          {openTab === 'blocks' && <Boxes className="w-3.5 h-3.5 text-[#DF8565]" />}
          {(openTab === 'macros' || openTab === 'array') && <Sparkles className="w-3.5 h-3.5 text-[#DF8565]" />}
          <span>
            {openTab === 'layers'
              ? 'CAD Layers (LA)'
              : openTab === 'hatches'
              ? 'Hatch & Poché (TC)'
              : openTab === 'symbols'
              ? 'Symbol Blocks (YQ)'
              : openTab === 'array'
              ? 'Array Generator (AR)'
              : openTab === 'blocks'
              ? 'Blocks & QSEL (B/I)'
              : 'YQArch Super-Macros'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onChangeTab(null)}
          className="text-[#9AA8A0] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Strip */}
      <div className="flex border-b border-[#DDD2C6] bg-[#FBF7F2] text-[10px] font-mono">
        {(
          [
            ['layers', 'LA'],
            ['hatches', 'TC'],
            ['symbols', 'YQ'],
            ['macros', 'BG/JJ'],
            ['array', 'AR'],
            ['blocks', 'BLK'],
          ] as const
        ).map(([id, lbl]) => {
          const isAct = openTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`flex-1 py-2 cursor-pointer border-b-2 transition-colors ${
                isAct
                  ? 'border-[#A64E35] text-[#A64E35] font-bold bg-white'
                  : 'border-transparent text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs bg-white">
        {openTab === 'layers' && (
          <>
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={onThawAllLayers}
                className="flex-1 py-1.5 text-[10px] font-medium bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer text-[#231C18]"
              >
                Thaw All
              </button>
              <button
                type="button"
                onClick={() => onIsolateLayer(activeLayerId)}
                className="flex-1 py-1.5 text-[10px] font-semibold bg-[#A64E35] text-[#DF8565] border border-[#A64E35] hover:bg-[#A64E35] rounded cursor-pointer"
              >
                Isolate {activeLayerId}
              </button>
            </div>
            <div className="space-y-1">
              {layers.map((l) => {
                const isAct = l.id === activeLayerId;
                return (
                  <div
                    key={l.id}
                    onClick={() => onSelectActiveLayer(l.id)}
                    className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                      isAct
                        ? 'bg-[#F7ECE4] border-[#C86446]'
                        : 'bg-[#FCFBF7] border-[#DDD2C6] hover:bg-[#FBF7F2]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="color"
                        value={l.color}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onUpdateLayer(l.id, { color: e.target.value })}
                        className="w-3.5 h-3.5 p-0 border-0 rounded cursor-pointer shrink-0 bg-transparent"
                      />
                      <div className="min-w-0">
                        <div className="font-mono text-[10.5px] font-semibold truncate text-[#231C18]">{l.name}</div>
                        <div className="text-[9.5px] text-[#5A625E] truncate">{l.description}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[9px] text-[#7D847F] tabular-nums">{l.lineweightMm.toFixed(2)}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateLayer(l.id, { visible: !l.visible });
                        }}
                        className="p-1 rounded hover:bg-[#EAE0D5] cursor-pointer"
                        title={l.visible ? 'Hide layer' : 'Show layer'}
                      >
                        {l.visible ? <Eye className="w-3 h-3 text-[#A64E35]" /> : <EyeOff className="w-3 h-3 text-[#9AA09D]" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateLayer(l.id, { locked: !l.locked });
                        }}
                        className="p-1 rounded hover:bg-[#EAE0D5] cursor-pointer"
                        title={l.locked ? 'Unlock layer' : 'Lock layer'}
                      >
                        {l.locked ? <Lock className="w-3 h-3 text-[#9E533B]" /> : <Unlock className="w-3 h-3 text-[#7D847F]" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pt-2 border-t border-[#DDD2C6] flex items-center gap-1.5">
              <input
                type="color"
                value={newLayerColor}
                onChange={(e) => setNewLayerColor(e.target.value)}
                className="w-6 h-7 border border-[#D8CBBF] rounded bg-white cursor-pointer"
              />
              <input
                type="text"
                value={newLayerName}
                onChange={(e) => setNewLayerName(e.target.value)}
                placeholder="New layer (e.g. A-CLG)"
                className="flex-1 px-2 py-1 text-[11px] font-mono border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newLayerName.trim()) return;
                  onAddCustomLayer(newLayerName.trim().toUpperCase(), newLayerColor);
                  setNewLayerName('');
                }}
                className="p-1.5 bg-[#A64E35] text-[#DF8565] rounded hover:bg-[#A64E35] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}

        {openTab === 'hatches' && (
          <>
            <p className="text-[10.5px] text-[#5A625E]">
              Fill rooms with architectural hatches synced live to Flooring BOQ & A3 GFC working sheets.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {HATCH_PATTERN_CATALOG.map((h) => {
                const isAct = activeHatchPattern === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onSelectHatchPattern(h.id)}
                    className={`p-2 rounded-lg border text-left cursor-pointer transition-colors ${
                      isAct
                        ? 'border-[#9E533B] bg-[#F7ECE4]'
                        : 'border-[#D8CBBF] bg-[#FCFBF7] hover:bg-[#FBF7F2]'
                    }`}
                  >
                    <svg className="w-full h-8 rounded border border-[#D8CBBF] mb-1 bg-white">
                      <rect width="100%" height="100%" fill={`url(#st-hatch-${h.id})`} />
                    </svg>
                    <div className="text-[10px] font-semibold truncate text-[#231C18]">{h.label}</div>
                    {h.wastagePct > 0 && (
                      <div className="text-[9px] font-mono text-[#7D847F]">+{h.wastagePct}% BOQ wastage</div>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="space-y-2 pt-2 border-t border-[#DDD2C6]">
              <label className="flex items-center justify-between text-[10.5px] font-mono text-[#3B403D]">
                <span>Pattern Scale</span>
                <span className="tabular-nums text-[#A64E35] font-semibold">{hatchScale.toFixed(1)}×</span>
              </label>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.1}
                value={hatchScale}
                onChange={(e) => onChangeHatchScale(Number(e.target.value))}
                className="w-full accent-[#A64E35]"
              />
              <button
                type="button"
                disabled={!selectedRoom}
                onClick={() => onApplyHatchToSelectedRoom(activeHatchPattern)}
                className="w-full py-1.5 bg-[#A64E35] text-[#FBF7F2] rounded-lg text-[11px] font-semibold hover:bg-[#A64E35] disabled:opacity-40 cursor-pointer"
              >
                {selectedRoom ? `Fill "${selectedRoom.name}"` : 'Select a Room to Fill'}
              </button>
              <button
                type="button"
                onClick={() => onStartHatchPickMode(activeHatchPattern)}
                className="w-full py-1.5 bg-[#F7ECE4] text-[#A64E35] border border-[#C86446] rounded-lg text-[11px] font-medium hover:bg-[#F3E7C7] cursor-pointer"
              >
                Click Any Room on Sheet (TC)
              </button>
            </div>
          </>
        )}

        {openTab === 'symbols' && (
          <>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-[#7D847F] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={symQuery}
                  onChange={(e) => setSymQuery(e.target.value)}
                  placeholder="Search 34+ blocks..."
                  className="w-full pl-6 pr-2 py-1.5 text-[11px] border border-[#D8CBBF] rounded-lg bg-[#FBF7F2] text-[#231C18]"
                />
              </div>
              <button
                type="button"
                onClick={onRotateSymbol}
                title="Rotate stamp angle +90°"
                className="px-2 py-1.5 text-[10px] font-mono bg-[#FBF7F2] border border-[#D8CBBF] rounded-lg flex items-center gap-1 cursor-pointer tabular-nums text-[#A64E35]"
              >
                <RotateCw className="w-3 h-3" />
                {symbolRotationDeg}°
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {SYMBOL_CATS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSymCat(c.id)}
                  className={`px-1.5 py-0.5 text-[9.5px] font-mono rounded border cursor-pointer transition-colors ${
                    symCat === c.id
                      ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35] font-bold'
                      : 'bg-[#FBF7F2] text-[#5A625E] border-[#D8CBBF] hover:text-[#231C18]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {filteredSymbols.map((sym) => {
                const isAct = activeSymbolDef?.kind === sym.kind;
                return (
                  <button
                    key={sym.kind}
                    type="button"
                    onClick={() => onSelectSymbolToStamp(sym)}
                    className={`p-1.5 rounded-lg border flex flex-col items-center text-center cursor-pointer transition-colors ${
                      isAct
                        ? 'border-[#9E533B] bg-[#F7ECE4]'
                        : 'border-[#DDD2C6] bg-[#FCFBF7] hover:bg-[#FBF7F2]'
                    }`}
                  >
                    <CadSymbolMiniPreview kind={sym.kind} />
                    <span className="text-[9px] font-medium leading-tight mt-0.5 truncate w-full text-[#231C18]">{sym.label}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {openTab === 'macros' && (
          <div className="space-y-3">
            {/* 1-CLICK AUTOARCH SUPER-SUITE */}
            {onRunAutoArch && (
              <button
                type="button"
                onClick={onRunAutoArch}
                className="w-full py-2.5 px-3 rounded-lg bg-[#A64E35] hover:bg-[#A64E35] text-[#DF8565] border border-[#C86446] font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Zap className="w-3.5 h-3.5 fill-[#DF8565]" />
                <span>AUTOARCH · Build Complete Plan</span>
              </button>
            )}

            {/* Axis Grid (BG) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold text-[#A64E35]">BG · AXIS GRID</span>
                {floor.axisGrid?.enabled && (
                  <button
                    type="button"
                    onClick={onClearAxisGrid}
                    className="text-[10px] text-[#B42318] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[#5A625E]">Bay X (ft)</span>
                  <input type="number" min={6} max={30} value={bayX} onChange={(e) => setBayX(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-white text-[#231C18] font-mono tabular-nums" />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[#5A625E]">Bay Y (ft)</span>
                  <input type="number" min={6} max={30} value={bayY} onChange={(e) => setBayY(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-white text-[#231C18] font-mono tabular-nums" />
                </label>
              </div>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => onRunAxisGrid('auto_detect', bayX, bayY)} className="flex-1 py-1.5 bg-[#A64E35] text-[#FBF7F2] rounded text-[10px] font-semibold cursor-pointer">
                  Auto-Detect
                </button>
                <button type="button" onClick={() => onRunAxisGrid('uniform', bayX, bayY)} className="flex-1 py-1.5 bg-white border border-[#C86446] text-[#A64E35] rounded text-[10px] font-semibold cursor-pointer">
                  Uniform Grid
                </button>
              </div>
            </div>

            {/* Auto Columns (ZZ) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-2">
              <span className="font-mono text-[10px] font-bold text-[#A64E35]">ZZ · AUTO COLUMNS</span>
              <select
                value={colSize}
                onChange={(e) => setColSize(e.target.value as typeof colSize)}
                className="w-full px-2 py-1 text-[10.5px] font-mono border border-[#D8CBBF] rounded bg-white text-[#231C18]"
              >
                <option value="9x15">9&quot; × 15&quot; RCC Rect</option>
                <option value="9x18">9&quot; × 18&quot; RCC Rect</option>
                <option value="12x12">12&quot; × 12&quot; RCC Square</option>
                <option value="12x18">12&quot; × 18&quot; RCC Heavy</option>
                <option value="c12">12&quot; Ø Circular Pier</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const map = {
                    '9x15': { w: 9, d: 15, s: 'rect' as const },
                    '9x18': { w: 9, d: 18, s: 'rect' as const },
                    '12x12': { w: 12, d: 12, s: 'rect' as const },
                    '12x18': { w: 12, d: 18, s: 'rect' as const },
                    c12: { w: 12, d: 12, s: 'circle' as const },
                  }[colSize];
                  onRunAutoColumns(map.w, map.d, map.s);
                }}
                className="w-full py-1.5 bg-[#F7ECE4] border border-[#C86446] text-[#A64E35] hover:bg-[#F3E7C7] rounded text-[10.5px] font-semibold cursor-pointer"
              >
                Place Columns at Grid Intersections
              </button>
            </div>

            {/* Auto Dim (DD), Wall Heal & False Ceiling (CE) */}
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={onRunAutoDims} className="py-1.5 bg-[#A64E35] text-[#FBF7F2] rounded text-[10px] font-bold cursor-pointer">
                DD · Auto Dims
              </button>
              <button type="button" onClick={onHealWalls} className="py-1.5 bg-white border border-[#D8CBBF] text-[#231C18] rounded text-[10px] font-semibold cursor-pointer hover:bg-[#FBF7F2]">
                Heal L/T/X Walls
              </button>
            </div>
            {onRunFalseCeiling && (
              <button
                type="button"
                disabled={!selectedRoom}
                onClick={onRunFalseCeiling}
                className="w-full py-1.5 bg-[#F7ECE4] border border-[#C86446] text-[#A64E35] hover:bg-[#F3E7C7] rounded text-[10.5px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                {selectedRoom ? `CE · False Ceiling + LEDs (${selectedRoom.name})` : 'CE · Select Room for False Ceiling'}
              </button>
            )}

            {/* Quick Furnish (JJ) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-1.5">
              <div className="font-mono text-[10px] font-bold text-[#A64E35]">
                JJ · QUICK FURNISH {selectedRoom ? `(${selectedRoom.name})` : '(pick room)'}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['auto', 'Auto'],
                    ['master_bedroom', 'Master'],
                    ['bedroom', 'Bed'],
                    ['living', 'Living'],
                    ['dining', 'Dining'],
                    ['kitchen', 'Kitchen'],
                    ['bathroom', 'Bath'],
                    ['office', 'Office'],
                    ['pooja', 'Pooja'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={!selectedRoom}
                    onClick={() => onRunQuickFurnish(id)}
                    className="py-1 text-[9.5px] font-medium bg-white border border-[#D8CBBF] rounded hover:bg-[#F7ECE4] hover:border-[#C86446] disabled:opacity-35 cursor-pointer text-[#231C18]"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* Smart Fixtures (ZX) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-1.5">
              <div className="font-mono text-[10px] font-bold text-[#A64E35]">ZX · WALL-HUG FIXTURES</div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ['wardrobe', 'Full Wardrobe'],
                    ['kitchen_l', 'L-Kitchen'],
                    ['kitchen_u', 'U-Kitchen'],
                    ['kitchen_parallel', 'Parallel Kit.'],
                    ['bath_wet_zone', 'Bath Wet Zone'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={!selectedRoom}
                    onClick={() => onRunSmartFixture(id)}
                    className="py-1 text-[9.5px] font-medium bg-white border border-[#D8CBBF] rounded hover:bg-[#F7ECE4] hover:border-[#C86446] disabled:opacity-35 cursor-pointer text-[#231C18]"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {openTab === 'array' && (
          <div className="space-y-3">
            <p className="text-[10.5px] text-[#5A625E]">
              {selectedCount > 0
                ? `${selectedCount} selected element(s) ready to array.`
                : 'Select walls, columns, symbols, or draft lines first.'}
            </p>
            <div className="flex border border-[#D8CBBF] rounded-lg overflow-hidden text-[10.5px] font-semibold">
              <button
                type="button"
                onClick={() => setArrMode('rect')}
                className={`flex-1 py-1.5 cursor-pointer ${arrMode === 'rect' ? 'bg-[#A64E35] text-[#DF8565]' : 'bg-[#FBF7F2] text-[#5A625E]'}`}
              >
                Rectangular Grid
              </button>
              <button
                type="button"
                onClick={() => setArrMode('polar')}
                className={`flex-1 py-1.5 cursor-pointer ${arrMode === 'polar' ? 'bg-[#A64E35] text-[#DF8565]' : 'bg-[#FBF7F2] text-[#5A625E]'}`}
              >
                Polar Radial
              </button>
            </div>
            {arrMode === 'rect' ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Rows</span>
                    <input type="number" min={1} max={15} value={arrRows} onChange={(e) => setArrRows(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Columns</span>
                    <input type="number" min={1} max={15} value={arrCols} onChange={(e) => setArrCols(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Spacing X (ft)</span>
                    <input type="number" step={0.5} value={arrSx} onChange={(e) => setArrSx(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Spacing Y (ft)</span>
                    <input type="number" step={0.5} value={arrSy} onChange={(e) => setArrSy(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => onRunArrayRect(arrRows, arrCols, arrSx, arrSy)}
                  className="w-full py-1.5 bg-[#A64E35] text-[#FBF7F2] rounded-lg text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Apply Rectangular Array ({arrRows * arrCols - 1} copies)
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Item Count</span>
                    <input type="number" min={2} max={36} value={arrCount} onChange={(e) => setArrCount(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[#5A625E]">Sweep Angle (°)</span>
                    <input type="number" min={30} max={360} value={arrDeg} onChange={(e) => setArrDeg(Number(e.target.value))} className="px-2 py-1 border border-[#D8CBBF] rounded bg-[#FBF7F2] text-[#231C18] font-mono tabular-nums" />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => onRunArrayPolar(arrCount, arrDeg)}
                  className="w-full py-1.5 bg-[#A64E35] text-[#FBF7F2] rounded-lg text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Apply Polar Array Around Center
                </button>
              </div>
            )}
          </div>
        )}

        {openTab === 'blocks' && (
          <div className="space-y-3">
            {/* Create Custom Reusable Block (B) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-2">
              <div className="font-mono text-[10px] font-bold text-[#A64E35]">
                B · SAVE SELECTION AS BLOCK
              </div>
              <p className="text-[10px] text-[#5A625E]">
                {selectedCount > 0
                  ? `${selectedCount} selected object(s) ready to pack into a reusable studio block.`
                  : 'Select draft lines, symbols, or walls first to save them as a block.'}
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newBlockName}
                  onChange={(e) => setNewBlockName(e.target.value)}
                  placeholder="Block name (e.g. BATH_UNIT)"
                  className="flex-1 px-2 py-1 text-[11px] font-mono border border-[#D8CBBF] rounded bg-white text-[#231C18]"
                />
                <button
                  type="button"
                  disabled={selectedCount === 0 || !onCreateCustomBlock}
                  onClick={() => {
                    if (!onCreateCustomBlock) return;
                    onCreateCustomBlock(newBlockName);
                    setNewBlockName('');
                  }}
                  className="px-2.5 py-1 bg-[#A64E35] text-[#DF8565] rounded text-[10.5px] font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>

            {/* Insert Saved Custom Blocks (I) */}
            <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-2">
              <div className="font-mono text-[10px] font-bold text-[#A64E35]">
                I · SAVED BLOCKS ({customBlocks.length})
              </div>
              {customBlocks.length === 0 ? (
                <div className="text-[10px] text-[#7D847F]">No custom blocks saved on this floor yet.</div>
              ) : (
                <div className="space-y-1.5">
                  {customBlocks.map((blk) => (
                    <div
                      key={blk.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-white border border-[#D8CBBF]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[10.5px] font-semibold text-[#231C18] truncate">{blk.name}</div>
                        <div className="text-[9px] text-[#7D847F]">
                          {(blk.draftEntities?.length || 0) + (blk.symbolBlocks?.length || 0) + (blk.walls?.length || 0)} entities
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onInsertCustomBlock?.(blk)}
                          className="px-2 py-1 bg-[#F7ECE4] border border-[#C86446] text-[#A64E35] rounded text-[9.5px] font-semibold cursor-pointer"
                        >
                          Insert
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomBlock?.(blk.id)}
                          className="p-1 text-[#7D847F] hover:text-[#B42318] cursor-pointer"
                          title="Delete block"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Select (QSEL) */}
            {onQuickSelect && (
              <div className="p-2.5 rounded-lg border border-[#DDD2C6] bg-[#FBF7F2] space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-[#9E533B]">
                  <Filter className="w-3 h-3" />
                  <span>QSEL · QUICK SELECT</span>
                </div>
                <select
                  value={qselKind}
                  onChange={(e) => setQselKind(e.target.value as typeof qselKind)}
                  className="w-full px-2 py-1 text-[10.5px] font-mono border border-[#D8CBBF] rounded bg-white text-[#231C18]"
                >
                  <option value="all">All CAD Entities</option>
                  <option value="wall">Walls Only</option>
                  <option value="draft">Draft Lines / Dims / Text</option>
                  <option value="symbol">Symbol Blocks</option>
                  <option value="hatch">Hatches</option>
                </select>
                <select
                  value={qselLayer}
                  onChange={(e) => setQselLayer(e.target.value)}
                  className="w-full px-2 py-1 text-[10.5px] font-mono border border-[#D8CBBF] rounded bg-white text-[#231C18]"
                >
                  <option value="">Any Layer</option>
                  {layers.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onQuickSelect(qselKind, qselLayer || undefined)}
                  className="w-full py-1.5 bg-[#A64E35] text-[#FBF7F2] hover:bg-[#A64E35] rounded text-[10.5px] font-semibold cursor-pointer"
                >
                  Select Matching Entities
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
