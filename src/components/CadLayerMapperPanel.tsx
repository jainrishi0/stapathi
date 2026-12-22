import React, { useMemo, useState } from 'react';
import {
  Check,
  DoorOpen,
  Eye,
  EyeOff,
  Layers,
  LayoutGrid,
  RotateCcw,
  Ruler,
  Search,
  Sofa,
  Sparkles,
} from 'lucide-react';
import { FURNITURE_LIBRARY } from '../data/vastuKnowledge';
import {
  CadDetectedColumnOverlay,
  CadDetectedFurnitureOverlay,
  CadDetectedOpeningOverlay,
  CadDetectedWallOverlay,
  CadLayerConfig,
  CadLayerRole,
  CadOpeningTagOverride,
  CadSheetRegion,
  CadWallClass,
  CadWallThicknessPreset,
  FurnitureBlock,
} from '../types/vastu';

interface CadLayerMapperPanelProps {
  cadLayers: CadLayerConfig[];
  sheetRegions: CadSheetRegion[];
  detectedWalls: CadDetectedWallOverlay[];
  detectedColumns?: CadDetectedColumnOverlay[];
  detectedOpenings: CadDetectedOpeningOverlay[];
  detectedFurniture: CadDetectedFurnitureOverlay[];
  layerRoleOverrides: Record<string, CadLayerRole>;
  onChangeLayerRole: (layerName: string, role: CadLayerRole) => void;
  onResetLayerRoles: () => void;
  onToggleSheetRegion: (regionId: string) => void;
  onToggleOpeningKind: (openingId: string, nextKind: 'door' | 'window' | 'ventilator') => void;
  onUpdateOpeningTag?: (openingId: string, override: CadOpeningTagOverride) => void;
  onToggleIgnoreOpening: (openingId: string) => void;
  onToggleIgnoreColumn?: (colId: string) => void;
  onReclassifyFurniture: (
    furnId: string,
    catalogId: string,
    name: string,
    category: FurnitureBlock['category']
  ) => void;
  onToggleIgnoreFurniture: (furnId: string) => void;
  wallClassOverrides?: Record<string, CadWallClass | 'ignore'>;
  wallLayerClassOverrides?: Record<string, CadWallClass>;
  onOverrideWallClass?: (wallId: string, nextClass: CadWallClass | 'ignore') => void;
  onOverrideWallLayerClass?: (layerName: string, nextClass: CadWallClass) => void;
  onResetWallOverrides?: () => void;
  wallThicknessSummary?: {
    exteriorIn?: number;
    interiorIn?: number;
    partitionIn?: number;
    exteriorCount?: number;
    interiorCount?: number;
    interior6Count?: number;
    partitionCount?: number;
    preset?: CadWallThicknessPreset;
    sampleCount: number;
    summary: string;
  };
  onRunVisionCrossCheck?: () => void;
  extractingAi?: boolean;
  canRunVision?: boolean;
}

const ROLE_LABELS: Record<CadLayerRole, string> = {
  auto: 'Auto (Geometry-First)',
  wall: 'Wall / Structure',
  column: 'RCC Column / Pillar',
  door: 'Door',
  window: 'Window / Glazing',
  furniture: 'Furniture / Fixture',
  text: 'Room Text / Label',
  dimension: 'Dimension',
  ignore: 'Ignore / Hatch / Border',
};

const SOURCE_LABELS: Record<CadDetectedOpeningOverlay['source'], string> = {
  arc_leaf: 'Swing Arc + Leaf',
  block: 'CAD / BIM Block',
  glazing_lines: 'Glazing Lines',
  schedule_tag: 'Tag / Schedule',
  inferred: 'Perimeter Inferred',
  manual: 'Manual Override',
};

const TAG_ORIGIN_LABELS: Record<NonNullable<CadDetectedOpeningOverlay['tagOrigin']>, string> = {
  block_attrib: 'Block ATTRIB',
  leader_callout: 'Leader Callout',
  callout_bubble: 'Callout Circle',
  floating_text: 'Floating Text',
  schedule_table: 'Schedule Table',
  geometry: 'Geometry',
  manual_override: 'Manual Edit',
};

const COLUMN_SOURCE_LABELS: Record<NonNullable<CadDetectedColumnOverlay['sourceKind']>, string> = {
  hatch: 'Solid RCC Hatch',
  block: 'CAD / XREF Block',
  cross_hatch: 'Cross-Hatched RCC',
  polyline: 'Closed Polyline',
  circle: 'Circular Pillar',
};

export const CadLayerMapperPanel: React.FC<CadLayerMapperPanelProps> = ({
  cadLayers,
  sheetRegions,
  detectedWalls,
  detectedColumns = [],
  detectedOpenings,
  detectedFurniture,
  layerRoleOverrides,
  onChangeLayerRole,
  onResetLayerRoles,
  onToggleSheetRegion,
  onToggleOpeningKind,
  onUpdateOpeningTag,
  onToggleIgnoreOpening,
  onToggleIgnoreColumn,
  onReclassifyFurniture,
  onToggleIgnoreFurniture,
  wallClassOverrides = {},
  wallLayerClassOverrides = {},
  onOverrideWallClass,
  onOverrideWallLayerClass,
  onResetWallOverrides,
  wallThicknessSummary,
  onRunVisionCrossCheck,
  extractingAi,
  canRunVision,
}) => {
  const [subTab, setSubTab] = useState<'layers' | 'walls' | 'columns' | 'openings' | 'furniture'>('layers');
  const [wallFilter, setWallFilter] = useState<'all' | CadWallClass>('all');
  const [layerQuery, setLayerQuery] = useState('');

  const filteredLayers = useMemo(() => {
    const q = layerQuery.trim().toLowerCase();
    if (!q) return cadLayers;
    return cadLayers.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        (l.inferredRole || 'auto').toLowerCase().includes(q) ||
        (l.assignedRole || 'auto').toLowerCase().includes(q)
    );
  }, [cadLayers, layerQuery]);

  const resolveWallClass = (w: CadDetectedWallOverlay): CadWallClass => {
    if (w.wallClass) return w.wallClass;
    if (w.kind === 'exterior' || w.thicknessIn >= 7.5) return 'exterior_9in';
    if (w.thicknessIn <= 5.15) return 'partition_4_5in';
    return 'interior_6in';
  };

  const wallStats = useMemo(() => {
    let extCount = 0, extFt = 0;
    let int6Count = 0, int6Ft = 0;
    let part45Count = 0, part45Ft = 0;
    for (const w of detectedWalls) {
      if (w.ignored) continue;
      const len = Math.hypot(w.x2Ft - w.x1Ft, w.y2Ft - w.y1Ft);
      const cls = resolveWallClass(w);
      if (cls === 'exterior_9in') {
        extCount++;
        extFt += len;
      } else if (cls === 'partition_4_5in') {
        part45Count++;
        part45Ft += len;
      } else {
        int6Count++;
        int6Ft += len;
      }
    }
    return {
      extCount,
      extFt: Math.round(extFt),
      int6Count,
      int6Ft: Math.round(int6Ft),
      part45Count,
      part45Ft: Math.round(part45Ft),
      activeTotal: extCount + int6Count + part45Count,
    };
  }, [detectedWalls]);

  const filteredWalls = useMemo(() => {
    if (wallFilter === 'all') return detectedWalls;
    return detectedWalls.filter((w) => !w.ignored && resolveWallClass(w) === wallFilter);
  }, [detectedWalls, wallFilter]);

  const activeDoors = detectedOpenings.filter((o) => !o.ignored && o.kind === 'door').length;
  const activeWins = detectedOpenings.filter((o) => !o.ignored && o.kind !== 'door').length;
  const activeCols = detectedColumns.filter((c) => !c.ignored).length;
  const activeFurn = detectedFurniture.filter((f) => !f.ignored).length;
  const hasOverrides = Object.keys(layerRoleOverrides).length > 0;
  const hasWallOverrides =
    Object.keys(wallClassOverrides).length > 0 || Object.keys(wallLayerClassOverrides).length > 0;

  return (
    <div className="bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 bg-[#F7F2EC] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-[#231C18]">
            Interactive CAD Layer, Structure &amp; Element Mapper
          </div>
          <div className="text-[11px] text-[#5A625E] font-mono tabular-nums mt-0.5">
            {wallStats.extCount} ext (9&quot;) · {wallStats.int6Count} inner (6&quot;) · {wallStats.part45Count} part (4.5&quot;) · {activeCols} RCC cols · {activeDoors} doors · {activeWins} windows · {activeFurn} furniture
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-white border border-[#DDD2C6] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('layers')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === 'layers' ? 'bg-[#A64E35] text-white' : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <Layers className="w-3 h-3" />
              Layers ({cadLayers.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('walls')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === 'walls' ? 'bg-[#A64E35] text-white' : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <Ruler className="w-3 h-3" />
              Walls ({detectedWalls.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('columns')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === 'columns' ? 'bg-[#A64E35] text-white' : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              Columns ({activeCols})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('openings')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === 'openings' ? 'bg-[#A64E35] text-white' : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <DoorOpen className="w-3 h-3" />
              Openings ({activeDoors + activeWins})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('furniture')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === 'furniture' ? 'bg-[#A64E35] text-white' : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              <Sofa className="w-3 h-3" />
              Furniture ({activeFurn})
            </button>
          </div>

          {canRunVision && onRunVisionCrossCheck && (
            <button
              type="button"
              onClick={onRunVisionCrossCheck}
              disabled={extractingAi}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-white bg-[#9E533B] hover:bg-[#82652E] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-3 h-3" />
              {extractingAi ? 'Cross-Checking...' : 'AI Vision Cross-Check'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-Tab 1: Sheet Regions + Layer Role Mapping Table */}
      {subTab === 'layers' && (
        <div className="divide-y divide-[#DDD2C6]">
          {sheetRegions.length >= 2 && (
            <div className="px-4 py-3 bg-[#F7F2EC]/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-[#231C18] flex items-center gap-1.5">
                  <LayoutGrid className="w-3.5 h-3.5 text-[#A64E35]" />
                  Multi-Sheet Region Filter ({sheetRegions.filter((r) => r.selected).length} of {sheetRegions.length} selected)
                </div>
                <div className="text-[11px] text-[#5A625E]">
                  Sections, elevations &amp; title blocks are auto-excluded. Toggle any view to recompute live.
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {sheetRegions.map((reg) => (
                  <label
                    key={reg.id}
                    className={`flex items-start gap-2 px-3 py-2 border rounded-lg cursor-pointer text-xs transition-colors ${
                      reg.selected
                        ? 'bg-white border-[#A64E35] text-[#231C18]'
                        : 'bg-[#F7F5F0] border-[#DDD2C6] text-[#6B726E]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={reg.selected}
                      onChange={() => onToggleSheetRegion(reg.id)}
                      className="mt-0.5 accent-[#A64E35] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{reg.label}</div>
                      <div className="text-[10px] font-mono tabular-nums text-[#5A625E] truncate">
                        {reg.kind.replace('_', ' ')} · {reg.entityCount} lines · {reg.roomHintCount} room cues
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Layer Search & Reset */}
          <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#787F7A] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={layerQuery}
                onChange={(e) => setLayerQuery(e.target.value)}
                placeholder="Filter CAD layers (e.g. 0, WALL, A-GLAZ)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18] focus:outline-none focus:border-[#A64E35]"
              />
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[#5A625E]">
              <span>Reassigning any layer recomputes walls, rooms, openings &amp; furniture live.</span>
              {hasOverrides && (
                <button
                  type="button"
                  onClick={onResetLayerRoles}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#E1EFE6] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Roles
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[320px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
                <tr>
                  <th className="py-2 px-4">CAD Layer</th>
                  <th className="py-2 px-3 text-right">Entities</th>
                  <th className="py-2 px-3">Auto-Inferred</th>
                  <th className="py-2 px-4">Assigned Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE0D5]">
                {filteredLayers.map((lyr) => {
                  const inferred = lyr.inferredRole || 'auto';
                  const assigned = layerRoleOverrides[lyr.name] || lyr.assignedRole || inferred;
                  const isOverridden = Boolean(layerRoleOverrides[lyr.name]);
                  return (
                    <tr key={lyr.name} className="hover:bg-[#F7F2EC]/70">
                      <td className="py-2 px-4 font-mono text-[11px] text-[#231C18]">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm border border-black/15 shrink-0"
                            style={{ backgroundColor: lyr.color || '#1F2933' }}
                          />
                          <span className="truncate max-w-[220px] font-medium">{lyr.name}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#5A625E]">
                        {lyr.entityCount.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#5A625E]">
                        {ROLE_LABELS[inferred]}
                      </td>
                      <td className="py-2 px-4">
                        <div className="flex items-center gap-2">
                          <select
                            value={assigned}
                            onChange={(e) => onChangeLayerRole(lyr.name, e.target.value as CadLayerRole)}
                            className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                              isOverridden
                                ? 'bg-[#F5EBE4] border-[#A64E35] text-[#A64E35] font-medium'
                                : 'bg-white border-[#DDD2C6] text-[#231C18]'
                            }`}
                          >
                            {(Object.keys(ROLE_LABELS) as CadLayerRole[]).map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                          {isOverridden && <Check className="w-3.5 h-3.5 text-[#A64E35]" />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLayers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-xs text-[#5A625E]">
                      No CAD layers match &ldquo;{layerQuery}&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Automatic 9" Exterior / 6" Interior / 4.5" Partition Wall Mapper */}
      {subTab === 'walls' && (
        <div className="divide-y divide-[#DDD2C6]">
          {/* 3-Tier Masonry Summary & Interactive Filter Bar */}
          <div className="px-4 py-3 bg-[#F7F2EC]/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#A64E35] shrink-0" />
                <span className="font-semibold text-[#231C18]">9&quot; Exterior:</span>
                <span className="text-[#3F4743]">{wallStats.extCount} runs · {wallStats.extFt} ft</span>
              </div>
              <span className="text-[#D2CEC3]">·</span>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#334155] shrink-0" />
                <span className="font-semibold text-[#231C18]">6&quot; Interior:</span>
                <span className="text-[#3F4743]">{wallStats.int6Count} runs · {wallStats.int6Ft} ft</span>
              </div>
              <span className="text-[#D2CEC3]">·</span>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#8C5A3C] shrink-0" />
                <span className="font-semibold text-[#231C18]">4.5&quot; Partition:</span>
                <span className="text-[#3F4743]">{wallStats.part45Count} runs · {wallStats.part45Ft} ft</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center bg-white border border-[#DDD2C6] rounded-md p-0.5 text-[11px]">
                {(
                  [
                    ['all', `All (${detectedWalls.length})`],
                    ['exterior_9in', `9" Ext (${wallStats.extCount})`],
                    ['interior_6in', `6" Int (${wallStats.int6Count})`],
                    ['partition_4_5in', `4.5" Part (${wallStats.part45Count})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWallFilter(key)}
                    className={`px-2 py-0.5 rounded font-medium cursor-pointer whitespace-nowrap ${
                      wallFilter === key
                        ? 'bg-[#A64E35] text-white'
                        : 'text-[#5A625E] hover:text-[#231C18]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {hasWallOverrides && onResetWallOverrides && (
                <button
                  type="button"
                  onClick={onResetWallOverrides}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#E1EFE6] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Walls
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
                <tr>
                  <th className="py-2 px-4">Wall Class &amp; Thickness</th>
                  <th className="py-2 px-3">Auto-Detection Evidence</th>
                  <th className="py-2 px-3 text-right">CAD Measured</th>
                  <th className="py-2 px-3 text-right">Span &amp; Angle</th>
                  <th className="py-2 px-4">Layer &amp; Bulk Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE0D5]">
                {filteredWalls.map((w, idx) => {
                  const lenFt = Math.hypot(w.x2Ft - w.x1Ft, w.y2Ft - w.y1Ft);
                  const angle = w.angleDeg ?? Math.round((Math.atan2(w.y2Ft - w.y1Ft, w.x2Ft - w.x1Ft) * 180) / Math.PI);
                  const normAngle = ((angle % 180) + 180) % 180;
                  const isAngled = normAngle > 3 && Math.abs(normAngle - 90) > 3 && normAngle < 177;
                  const wallClass = resolveWallClass(w);
                  const isOverridden = Boolean(wallClassOverrides[w.id] || wallLayerClassOverrides[w.layer]);
                  const swatchColor = w.ignored
                    ? '#CBD5E1'
                    : wallClass === 'exterior_9in'
                    ? '#A64E35'
                    : wallClass === 'partition_4_5in'
                    ? '#8C5A3C'
                    : '#334155';
                  return (
                    <tr
                      key={w.id}
                      className={w.ignored ? 'opacity-45 bg-[#F7F2EC]' : 'hover:bg-[#F7F2EC]/70'}
                    >
                      <td className="py-2 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: swatchColor }}
                          />
                          {onOverrideWallClass ? (
                            <select
                              value={w.ignored ? 'ignore' : wallClass}
                              onChange={(e) =>
                                onOverrideWallClass(w.id, e.target.value as CadWallClass | 'ignore')
                              }
                              aria-label={`Wall classification for wall ${idx + 1}`}
                              className={`px-2 py-1 text-[11px] rounded border cursor-pointer font-medium ${
                                isOverridden
                                  ? 'bg-[#F5EBE4] border-[#A64E35] text-[#A64E35]'
                                  : 'bg-white border-[#DDD2C6] text-[#231C18]'
                              }`}
                            >
                              <option value="exterior_9in">9&quot; Exterior (Load-Bearing)</option>
                              <option value="interior_6in">6&quot; Interior Structural</option>
                              <option value="partition_4_5in">4.5&quot; Thin Partition</option>
                              <option value="ignore">Exclude Wall</option>
                            </select>
                          ) : (
                            <span className="font-medium text-[#231C18]">
                              {wallClass === 'exterior_9in'
                                ? '9" Exterior'
                                : wallClass === 'partition_4_5in'
                                ? '4.5" Partition'
                                : '6" Interior'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#5A625E]">
                        {w.classificationReason ||
                          (wallClass === 'exterior_9in'
                            ? 'Outer perimeter wall'
                            : wallClass === 'partition_4_5in'
                            ? 'Thin interior partition'
                            : 'Interior masonry wall')}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#231C18]">
                        {w.measuredThicknessIn ? `${w.measuredThicknessIn.toFixed(1)}"` : `${w.thicknessIn}"`}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#5A625E]">
                        {lenFt.toFixed(1)} ft · {normAngle}°{isAngled ? ' angled' : ''}
                      </td>
                      <td className="py-2 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[#5A625E] truncate max-w-[140px]">
                            {w.layer}
                          </span>
                          {onOverrideWallLayerClass && !w.ignored && (
                            <button
                              type="button"
                              onClick={() => onOverrideWallLayerClass(w.layer, wallClass)}
                              title={`Assign all walls on layer ${w.layer} as ${
                                wallClass === 'exterior_9in'
                                  ? '9" Exterior'
                                  : wallClass === 'partition_4_5in'
                                  ? '4.5" Partition'
                                  : '6" Interior'
                              }`}
                              className="px-1.5 py-0.5 text-[10px] font-medium text-[#A64E35] hover:bg-[#F5EBE4] border border-[#DDD2C6] rounded cursor-pointer whitespace-nowrap shrink-0"
                            >
                              All on Layer
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredWalls.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#5A625E]">
                      {detectedWalls.length === 0
                        ? 'No double-line wall pairs detected yet. Assign your wall layer to "Wall / Structure" in the Layers tab or widen the gap-snap tolerance slider.'
                        : 'No walls in this thickness category. Switch filter to All or reclassify any wall above.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Structural RCC Columns Inspector */}
      {subTab === 'columns' && (
        <div className="max-h-[360px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
              <tr>
                <th className="py-2 px-4">Column ID</th>
                <th className="py-2 px-3">Detection Source</th>
                <th className="py-2 px-3 text-right">Size (ft)</th>
                <th className="py-2 px-3 text-right">Location (ft)</th>
                <th className="py-2 px-3">Layer</th>
                <th className="py-2 px-4 text-right">Structural Lock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0D5]">
              {detectedColumns.map((col) => (
                <tr key={col.id} className={col.ignored ? 'opacity-45 bg-[#F7F2EC]' : 'hover:bg-[#F7F2EC]/70'}>
                  <td className="py-2 px-4 font-mono text-[11px] font-semibold text-[#231C18]">
                    {col.code}
                  </td>
                  <td className="py-2 px-3 text-[11px] text-[#5A625E]">
                    {col.sourceKind
                      ? COLUMN_SOURCE_LABELS[col.sourceKind]
                      : col.shape === 'circle'
                      ? 'Circular RCC'
                      : 'Rectangular RCC'}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#231C18]">
                    {col.widthFt.toFixed(2)}×{col.depthFt.toFixed(2)} ft
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#5A625E]">
                    ({col.xFt.toFixed(1)}, {col.yFt.toFixed(1)})
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-[#5A625E]">{col.layer}</td>
                  <td className="py-2 px-4 text-right">
                    {onToggleIgnoreColumn ? (
                      <button
                        type="button"
                        onClick={() => onToggleIgnoreColumn(col.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded cursor-pointer text-[#231C18]"
                      >
                        {col.ignored ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3 text-[#334155]" />}
                        {col.ignored ? 'Excluded' : 'Locked RCC'}
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] text-[#334155]">Locked RCC</span>
                    )}
                  </td>
                </tr>
              ))}
              {detectedColumns.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#5A625E]">
                    No structural columns detected on dedicated layers, solid RCC hatches, or cross-hatched pillar blocks. Reassign your column layer to &ldquo;RCC Column / Pillar&rdquo; in the Layers tab.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab 4: Doors & Windows Inspector with Inline Tag & Dimension Overrides */}
      {subTab === 'openings' && (
        <div className="max-h-[360px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
              <tr>
                <th className="py-2 px-4">Tag Code</th>
                <th className="py-2 px-3">Type &amp; Leaf</th>
                <th className="py-2 px-3 text-right">W × H (ft)</th>
                <th className="py-2 px-3">Tag &amp; Detection Origin</th>
                <th className="py-2 px-3">Layer</th>
                <th className="py-2 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0D5]">
              {detectedOpenings.map((op) => {
                const defaultH = op.kind === 'door' ? 7 : op.kind === 'ventilator' ? 2 : 4;
                const originLabel = op.tagOrigin ? TAG_ORIGIN_LABELS[op.tagOrigin] : null;
                return (
                  <tr key={op.id} className={op.ignored ? 'opacity-45 bg-[#F7F2EC]' : 'hover:bg-[#F7F2EC]/70'}>
                    <td className="py-2 px-4">
                      <div className="flex items-center gap-1.5">
                        {onUpdateOpeningTag ? (
                          <input
                            type="text"
                            value={op.code || ''}
                            disabled={op.ignored}
                            placeholder={op.kind === 'door' ? 'D1' : op.kind === 'ventilator' ? 'V1' : 'W1'}
                            onChange={(e) =>
                              onUpdateOpeningTag(op.id, { code: e.target.value.toUpperCase().slice(0, 8) })
                            }
                            aria-label={`Opening tag code for ${op.id}`}
                            className="w-16 px-1.5 py-1 font-mono text-[11px] font-semibold uppercase bg-white border border-[#DDD2C6] focus:border-[#A64E35] focus:outline-none rounded text-[#231C18]"
                          />
                        ) : (
                          <span className="font-mono text-[11px] font-semibold text-[#231C18]">
                            {op.code || (op.kind === 'door' ? 'DR' : op.kind === 'ventilator' ? 'V' : 'WIN')}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-[#787F7A] tabular-nums">
                          ({op.xFt.toFixed(0)},{op.yFt.toFixed(0)})
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={op.kind}
                          disabled={op.ignored}
                          onChange={(e) =>
                            onToggleOpeningKind(op.id, e.target.value as 'door' | 'window' | 'ventilator')
                          }
                          className="px-2 py-1 text-[11px] bg-white border border-[#DDD2C6] rounded cursor-pointer font-medium"
                          style={{
                            color:
                              op.kind === 'door'
                                ? '#B45309'
                                : op.kind === 'ventilator'
                                ? '#475569'
                                : '#0F766E',
                          }}
                        >
                          <option value="door">Door</option>
                          <option value="window">Window</option>
                          <option value="ventilator">Ventilator</option>
                        </select>
                        {op.leafStyle && (
                          <span className="text-[10px] text-[#6B726E] font-mono">
                            {op.leafStyle.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">
                      {onUpdateOpeningTag ? (
                        <div className="inline-flex items-center justify-end gap-1 font-mono tabular-nums text-[11px]">
                          <input
                            type="number"
                            step="0.5"
                            min="1"
                            max="24"
                            disabled={op.ignored}
                            value={Number(op.widthFt.toFixed(1))}
                            onChange={(e) => {
                              const nextW = parseFloat(e.target.value);
                              if (Number.isFinite(nextW) && nextW >= 0.8 && nextW <= 30) {
                                onUpdateOpeningTag(op.id, { widthFt: nextW });
                              }
                            }}
                            aria-label={`Opening width in feet for ${op.id}`}
                            className="w-12 px-1 py-0.5 text-right bg-white border border-[#DDD2C6] focus:border-[#A64E35] focus:outline-none rounded text-[#231C18]"
                          />
                          <span className="text-[#787F7A]">×</span>
                          <input
                            type="number"
                            step="0.5"
                            min="1"
                            max="14"
                            disabled={op.ignored}
                            value={Number((op.heightFt || defaultH).toFixed(1))}
                            onChange={(e) => {
                              const nextH = parseFloat(e.target.value);
                              if (Number.isFinite(nextH) && nextH >= 0.8 && nextH <= 18) {
                                onUpdateOpeningTag(op.id, { heightFt: nextH });
                              }
                            }}
                            aria-label={`Opening height in feet for ${op.id}`}
                            className="w-12 px-1 py-0.5 text-right bg-white border border-[#DDD2C6] focus:border-[#A64E35] focus:outline-none rounded text-[#231C18]"
                          />
                        </div>
                      ) : (
                        <span className="font-mono tabular-nums text-[11px] text-[#231C18]">
                          {op.widthFt.toFixed(1)}×{(op.heightFt || defaultH).toFixed(1)} ft
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[#5A625E]">
                      {originLabel && originLabel !== SOURCE_LABELS[op.source]
                        ? `${originLabel} · ${SOURCE_LABELS[op.source] || op.source}`
                        : SOURCE_LABELS[op.source] || op.source}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#5A625E]">{op.layer}</td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleIgnoreOpening(op.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded cursor-pointer text-[#231C18]"
                      >
                        {op.ignored ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3 text-[#A64E35]" />}
                        {op.ignored ? 'Excluded' : 'Included'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {detectedOpenings.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#5A625E]">
                    No door arcs, glazing bundles, or D1/W1 schedule tags were matched yet. Try assigning your door/window layers in the Layers tab or click AI Vision Cross-Check.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab 4: Detected Furniture & Unnamed Block Inspector */}
      {subTab === 'furniture' && (
        <div className="max-h-[360px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
              <tr>
                <th className="py-2 px-4">Classified Item</th>
                <th className="py-2 px-3 text-right">Footprint &amp; Area</th>
                <th className="py-2 px-3">CAD Origin</th>
                <th className="py-2 px-3">Layer</th>
                <th className="py-2 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0D5]">
              {detectedFurniture.map((f) => {
                const area = f.areaSqFt ?? Number((f.widthFt * f.depthFt).toFixed(1));
                return (
                  <tr key={f.id} className={f.ignored ? 'opacity-45 bg-[#F7F2EC]' : 'hover:bg-[#F7F2EC]/70'}>
                    <td className="py-2 px-4">
                      <select
                        value={f.catalogId}
                        disabled={f.ignored}
                        onChange={(e) => {
                          const match = FURNITURE_LIBRARY.find((item) => item.id === e.target.value);
                          if (match) {
                            onReclassifyFurniture(f.id, match.id, match.name, match.category);
                          }
                        }}
                        className="px-2 py-1 text-[11px] bg-white border border-[#DDD2C6] rounded cursor-pointer text-[#231C18] font-medium"
                      >
                        {!FURNITURE_LIBRARY.some((item) => item.id === f.catalogId) && (
                          <option value={f.catalogId}>{f.name}</option>
                        )}
                        {FURNITURE_LIBRARY.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({item.category})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[11px] text-[#231C18]">
                      {f.widthFt.toFixed(1)}×{f.depthFt.toFixed(1)} ft · {area} sq ft
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[#5A625E]">{f.sourceLabel}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#5A625E]">{f.layer}</td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleIgnoreFurniture(f.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded cursor-pointer text-[#231C18]"
                      >
                        {f.ignored ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3 text-[#A64E35]" />}
                        {f.ignored ? 'Excluded' : 'Included'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {detectedFurniture.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[#5A625E]">
                    No furniture blocks or exploded clusters matched yet. Assign your furniture layer in the Layers tab or click AI Vision Cross-Check to extract drawn furniture.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
