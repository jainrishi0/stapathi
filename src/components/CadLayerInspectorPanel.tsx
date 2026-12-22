import React, { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  X,
} from 'lucide-react';
import { classifyCadLayer } from '../engine/geometryEngine';
import {
  CadLayerCategory,
  CadLayerConfig,
  Direction8,
  ProjectAnalysisReport,
} from '../types/vastu';

interface CadLayerInspectorPanelProps {
  layers: CadLayerConfig[];
  analysis: ProjectAnalysisReport;
  sourceFileName?: string;
  drawingFormat: string;
  hasVectorPrimitives: boolean;
  onChangeLayers: (nextLayers: CadLayerConfig[]) => void;
  onResetLayers: () => void;
  onClose: () => void;
}

type DisciplineFilter = 'all' | 'arch' | 'mep' | 'furniture' | 'annotations';

const CATEGORY_LABEL: Record<CadLayerCategory, string> = {
  architecture: 'Architecture',
  structural: 'Structural',
  hvac: 'HVAC',
  electrical: 'Electrical',
  plumbing: 'Plumbing',
  furniture: 'Furniture',
  annotations: 'Annotations',
  site: 'Site',
  other: 'General',
};

const COMPASS_ZONES: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'CENTER'];

export const CadLayerInspectorPanel: React.FC<CadLayerInspectorPanelProps> = ({
  layers,
  analysis,
  sourceFileName,
  drawingFormat,
  hasVectorPrimitives,
  onChangeLayers,
  onResetLayers,
  onClose,
}) => {
  const [filter, setFilter] = useState<DisciplineFilter>('all');
  const [search, setSearch] = useState('');
  const [addingLayer, setAddingLayer] = useState(false);
  const [newLayerName, setNewLayerName] = useState('M-HVAC-VRF');
  const [newLayerZone, setNewLayerZone] = useState<Direction8>('SE');

  const contributionMap = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<ProjectAnalysisReport['cadLayerImpact']>['layerContributions'][number]
    >();
    for (const item of analysis.cadLayerImpact?.layerContributions || []) {
      map.set(item.layerName, item);
    }
    return map;
  }, [analysis.cadLayerImpact]);

  const filteredLayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return layers.filter((lyr) => {
      if (q && !lyr.name.toLowerCase().includes(q) && !lyr.category.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'arch') {
        return lyr.category === 'architecture' || lyr.category === 'structural' || lyr.category === 'site';
      }
      if (filter === 'mep') {
        return lyr.category === 'hvac' || lyr.category === 'electrical' || lyr.category === 'plumbing';
      }
      if (filter === 'furniture') {
        return lyr.category === 'furniture';
      }
      if (filter === 'annotations') {
        return lyr.category === 'annotations' || lyr.category === 'other';
      }
      return true;
    });
  }, [layers, filter, search]);

  const visibleCount = layers.filter((l) => l.visible).length;
  const totalEntities = layers.reduce((sum, l) => sum + (l.entityCount || 0), 0);
  const netDelta = analysis.cadLayerImpact?.netScoreDelta ?? 0;

  const updateLayer = (layerName: string, patch: Partial<CadLayerConfig>) => {
    const next = layers.map((l) => (l.name === layerName ? { ...l, ...patch } : l));
    onChangeLayers(next);
  };

  const handleShowAll = () => {
    onChangeLayers(layers.map((l) => ({ ...l, visible: true })));
  };

  const handleFocusMep = () => {
    onChangeLayers(
      layers.map((l) => ({
        ...l,
        visible:
          l.category === 'architecture' ||
          l.category === 'hvac' ||
          l.category === 'electrical' ||
          l.category === 'plumbing',
      }))
    );
  };

  const handleAddCustomLayer = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLayerName.trim().toUpperCase().replace(/\s+/g, '-').slice(0, 32);
    if (!cleaned || layers.some((l) => l.name.toLowerCase() === cleaned.toLowerCase())) {
      return;
    }
    const meta = classifyCadLayer(cleaned);
    const created: CadLayerConfig = {
      name: cleaned,
      category: meta.category,
      color: meta.color,
      entityCount: 8,
      visible: true,
      vastuWeight: meta.defaultWeight || 1.0,
      dominantZone: newLayerZone,
      vastuImpactNote: meta.impactNote,
    };
    onChangeLayers([created, ...layers]);
    setAddingLayer(false);
    setNewLayerName('');
  };

  return (
    <aside
      aria-label="CAD Layer Inspector"
      className="bg-white border border-[#DDD2C6] rounded-xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#DDD2C6] bg-[#F7F2EC] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#A64E35] shrink-0" />
            <h3 className="font-display text-sm font-semibold text-[#231C18] truncate">
              CAD Layer Inspector
            </h3>
          </div>
          <div className="text-[11px] text-[#5A625E] mt-0.5 truncate font-mono tabular-nums">
            {sourceFileName || `${drawingFormat.toUpperCase()} Sheet`} · {visibleCount}/{layers.length} visible · {totalEntities} entities
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-[#5A625E] hover:text-[#231C18] hover:bg-[#EAE0D5] rounded-md cursor-pointer shrink-0"
          aria-label="Close Layer Inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live Vastu Weight Impact Strip */}
      <div className="px-4 py-2.5 border-b border-[#EAE0D5] bg-white grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
        <div>
          <div className="text-[10px] font-sans text-[#5A625E]">Live Score</div>
          <div className="text-sm font-semibold text-[#A64E35]">{analysis.overallScore}/100</div>
        </div>
        <div className="border-x border-[#EAE0D5]">
          <div className="text-[10px] font-sans text-[#5A625E]">Layer Weight Impact</div>
          <div
            className={`text-sm font-semibold ${
              netDelta > 0 ? 'text-[#9E533B]' : netDelta < 0 ? 'text-[#B42318]' : 'text-[#5A625E]'
            }`}
          >
            {netDelta > 0 ? `+${netDelta}` : netDelta} pts
          </div>
        </div>
        <div>
          <div className="text-[10px] font-sans text-[#5A625E]">Vector Mode</div>
          <div className="text-xs font-medium text-[#231C18] mt-0.5">
            {hasVectorPrimitives ? 'Live DXF' : 'CAD Overlay'}
          </div>
        </div>
      </div>

      {/* Filter & Quick Controls */}
      <div className="p-3 border-b border-[#EAE0D5] space-y-2.5 bg-[#F7F2EC]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#7A817C] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter layers (HVAC, ELEC, FURN, WALL...)"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DDD2C6] rounded-lg text-[#231C18] focus:outline-none focus:border-[#A64E35]"
          />
        </div>

        <div className="flex items-center gap-1 p-0.5 bg-[#EAE0D5] rounded-lg">
          {(
            [
              ['all', 'All'],
              ['mep', 'MEP'],
              ['arch', 'Arch'],
              ['furniture', 'Furn'],
              ['annotations', 'Anno'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === id
                  ? 'bg-white text-[#231C18] shadow-xs'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleShowAll}
              className="px-2 py-1 bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded text-[#231C18] cursor-pointer whitespace-nowrap"
            >
              Show All
            </button>
            <button
              type="button"
              onClick={handleFocusMep}
              className="px-2 py-1 bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded text-[#231C18] cursor-pointer whitespace-nowrap"
            >
              Isolate MEP
            </button>
            <button
              type="button"
              onClick={onResetLayers}
              title="Reset layer visibility and default Vastu weights"
              className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded text-[#5A625E] hover:text-[#231C18] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>
          <button
            type="button"
            onClick={() => setAddingLayer((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 bg-[#A64E35] hover:bg-[#143326] text-white rounded cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            Layer
          </button>
        </div>

        {addingLayer && (
          <form onSubmit={handleAddCustomLayer} className="pt-2 border-t border-[#DDD2C6] space-y-2">
            <div className="grid grid-cols-3 gap-1.5">
              <input
                type="text"
                value={newLayerName}
                onChange={(e) => setNewLayerName(e.target.value)}
                placeholder="e.g. M-HVAC-VRF"
                className="col-span-2 px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded text-[#231C18]"
              />
              <select
                value={newLayerZone}
                onChange={(e) => setNewLayerZone(e.target.value as Direction8)}
                aria-label="Layer dominant zone"
                className="px-1.5 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded text-[#231C18]"
              >
                {COMPASS_ZONES.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAddingLayer(false)}
                className="px-2 py-1 text-[11px] text-[#5A625E] hover:text-[#231C18] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] text-white rounded cursor-pointer"
              >
                Add Layer
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Layer Rows */}
      <div className="divide-y divide-[#EAE0D5] overflow-y-auto max-h-[460px]">
        {filteredLayers.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#5A625E]">
            No CAD layers match the current filter.
          </div>
        ) : (
          filteredLayers.map((lyr) => {
            const contrib = contributionMap.get(lyr.name);
            const weightPct = Math.round(lyr.vastuWeight * 100);
            const scoreDelta = contrib?.scoreDelta ?? 0;

            return (
              <div
                key={lyr.name}
                className={`px-3.5 py-3 space-y-2 transition-colors ${
                  lyr.visible ? 'bg-white' : 'bg-[#F7F2EC] opacity-70'
                }`}
              >
                {/* Row 1: Visibility Eye + Color Swatch + Name + Zone Selector */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => updateLayer(lyr.name, { visible: !lyr.visible })}
                      title={lyr.visible ? `Hide ${lyr.name} on canvas` : `Show ${lyr.name} on canvas`}
                      className={`p-1 rounded border cursor-pointer shrink-0 transition-colors ${
                        lyr.visible
                          ? 'bg-[#F5EBE4] border-[#E0C9BA] text-[#A64E35]'
                          : 'bg-white border-[#DDD2C6] text-[#9E9B90]'
                      }`}
                    >
                      {lyr.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/15"
                      style={{ backgroundColor: lyr.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-[#231C18] truncate">
                        {lyr.name}
                      </div>
                      <div className="text-[10px] text-[#5A625E] font-mono tabular-nums truncate">
                        {CATEGORY_LABEL[lyr.category]} · {lyr.entityCount} ent
                        {contrib && lyr.visible && lyr.vastuWeight > 0 ? (
                          <>
                            {' · '}
                            <span
                              className={
                                scoreDelta > 0
                                  ? 'text-[#9E533B] font-semibold'
                                  : scoreDelta < 0
                                    ? 'text-[#B42318] font-semibold'
                                    : 'text-[#5A625E]'
                              }
                            >
                              {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} pts
                            </span>
                          </>
                        ) : (
                          ' · Excluded'
                        )}
                      </div>
                    </div>
                  </div>

                  <select
                    aria-label={`${lyr.name} dominant compass zone`}
                    value={lyr.dominantZone || 'CENTER'}
                    onChange={(e) =>
                      updateLayer(lyr.name, { dominantZone: e.target.value as Direction8 })
                    }
                    className="px-1.5 py-0.5 text-[11px] font-mono bg-[#F7F2EC] border border-[#DDD2C6] rounded text-[#231C18] shrink-0"
                    title="Dominant compass zone for this CAD layer"
                  >
                    {COMPASS_ZONES.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Row 2: Vastu Analysis Weight Slider & Presets */}
                <div className="pl-7 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#5A625E]">
                    <span className="inline-flex items-center gap-1">
                      <Sliders className="w-3 h-3 text-[#9E533B]" />
                      Vastu Analysis Weight
                    </span>
                    <div className="flex items-center gap-1 font-mono tabular-nums">
                      {[0, 1, 1.5].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateLayer(lyr.name, { vastuWeight: preset })}
                          className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                            Math.abs(lyr.vastuWeight - preset) < 0.05
                              ? 'bg-[#A64E35] text-white border-[#A64E35]'
                              : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                          }`}
                        >
                          {Math.round(preset * 100)}%
                        </button>
                      ))}
                      <span className="w-9 text-right font-semibold text-[#231C18]">
                        {weightPct}%
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={10}
                    value={weightPct}
                    disabled={!lyr.visible}
                    onChange={(e) =>
                      updateLayer(lyr.name, {
                        vastuWeight: Number((Number(e.target.value) / 100).toFixed(2)),
                      })
                    }
                    aria-label={`${lyr.name} Vastu analysis weight`}
                    className="w-full accent-[#A64E35] cursor-pointer disabled:opacity-40"
                  />
                  {contrib?.note && (
                    <p className="text-[10px] text-[#5A625E] leading-snug">{contrib.note}</p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
