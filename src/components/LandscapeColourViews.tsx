import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Leaf,
  Move,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import landscapeGardenImg from '../assets/images/landscape_courtyard_garden_1795774501506.jpg';
import {
  DIRECTION_16_ZONES,
  getDirection16Info,
  MATERIAL_DATABASE,
  MaterialRecord,
  PLANT_DATABASE,
} from '../data/vastuKnowledge';
import { getFloorBounds } from '../engine/geometryEngine';
import {
  Direction8,
  LandscapeFeature,
  ProjectAnalysisReport,
  VastuProject,
} from '../types/vastu';

interface LandscapeColourProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  focusedRoomId?: string | null;
}

const DIRS_8: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const YARD_GRID_CELLS: Array<{
  zone: Direction8;
  label: string;
  guidance: string;
}> = [
  { zone: 'NW', label: 'NW · Air', guidance: 'Pergolas, breeze trees, guest lawns' },
  { zone: 'N', label: 'N · Water', guidance: 'Low herbs, walkways, open lawn' },
  { zone: 'NE', label: 'NE · Ishan', guidance: 'Pools, ponds, Tulsi, shallow flora' },
  { zone: 'W', label: 'W · Space', guidance: 'Medium canopy, evening sit-out' },
  { zone: 'CENTER', label: 'BUILDING', guidance: 'Primary architectural envelope' },
  { zone: 'E', label: 'E · Solar', guidance: 'Morning garden, low flowering beds' },
  { zone: 'SW', label: 'SW · Earth', guidance: 'Tall shade trees, rockeries, mounds' },
  { zone: 'S', label: 'S · Earth', guidance: 'Dense screening trees, deep shade' },
  { zone: 'SE', label: 'SE · Fire', guidance: 'Outdoor BBQ, curry leaf, sun shrubs' },
];

function evaluateLandscapeFeature(f: LandscapeFeature): {
  status: 'ok' | 'caution' | 'concern';
  text: string;
} {
  const isWaterBad =
    ['swimming_pool', 'fountain', 'pond'].includes(f.type) && ['SW', 'SE', 'S'].includes(f.zone);
  const isTreeBad = f.type === 'tall_trees' && ['NE', 'N', 'E'].includes(f.zone);
  const isFireBad = f.type === 'outdoor_kitchen' && ['NE', 'N', 'SW'].includes(f.zone);
  const isRockBad = f.type === 'rock_garden' && ['NE', 'N', 'E'].includes(f.zone);

  if (isWaterBad) {
    return { status: 'concern', text: 'Concern · Relocate water toward NE / N / E' };
  }
  if (isFireBad) {
    return { status: 'concern', text: 'Concern · Site outdoor kitchen/BBQ in SE or NW' };
  }
  if (isTreeBad) {
    return { status: 'caution', text: 'Caution · Tall massing blocks N/E morning sun' };
  }
  if (isRockBad) {
    return { status: 'caution', text: 'Caution · Heavy rock massing belongs in SW / S / W' };
  }
  return { status: 'ok', text: 'Aligned with directional massing & elements' };
}

/* ==========================================================================
   1. LANDSCAPE & OUTDOOR VASTU STUDIO
   ========================================================================== */
export const LandscapeVastuView: React.FC<LandscapeColourProps> = ({
  project,
  analysis,
  onUpdateProject,
}) => {
  const [newFeatType, setNewFeatType] = useState<LandscapeFeature['type']>('swimming_pool');
  const [newFeatLabel, setNewFeatLabel] = useState('');
  const [newFeatZone, setNewFeatZone] = useState<Direction8>('NE');
  const [movingFeatureId, setMovingFeatureId] = useState<string | null>(null);
  const [dragFeatureId, setDragFeatureId] = useState<string | null>(null);
  const [clickToPlaceMode, setClickToPlaceMode] = useState<boolean>(false);
  const [liveYardToast, setLiveYardToast] = useState<string | null>(null);

  // Botanical database filters
  const [plantQuery, setPlantQuery] = useState('');
  const [plantZoneFilter, setPlantZoneFilter] = useState<'ALL' | Direction8>('ALL');
  const [onlySuitablePlants, setOnlySuitablePlants] = useState(false);

  useEffect(() => {
    setNewFeatLabel('');
    setPlantQuery('');
    setPlantZoneFilter('ALL');
    setOnlySuitablePlants(false);
    setMovingFeatureId(null);
    setDragFeatureId(null);
    setLiveYardToast(null);
  }, [project.id]);

  const updateLandscape = (patch: Partial<VastuProject['landscapeData']>) => {
    void onUpdateProject({ landscapeData: { ...project.landscapeData, ...patch } });
  };

  const addFeature = (overrideZone?: Direction8, overrideType?: LandscapeFeature['type'], overrideLabel?: string) => {
    const typeToAdd = overrideType ?? newFeatType;
    const zoneToAdd = overrideZone ?? newFeatZone;
    const label = (overrideLabel ?? newFeatLabel).trim() || typeToAdd.replace(/_/g, ' ');
    const next: LandscapeFeature[] = [
      ...(project.landscapeData.features || []),
      { id: `lf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, type: typeToAdd, label, zone: zoneToAdd },
    ];
    updateLandscape({ features: next });
    setNewFeatLabel('');
    setLiveYardToast(`Placed "${label}" in ${zoneToAdd} sector (live synced to 3D & score).`);
  };

  const removeFeature = (id: string) => {
    updateLandscape({
      features: (project.landscapeData.features || []).filter((f) => f.id !== id),
    });
    if (movingFeatureId === id) setMovingFeatureId(null);
  };

  const updateFeatureZone = (id: string, zone: Direction8) => {
    const feat = (project.landscapeData.features || []).find((f) => f.id === id);
    updateLandscape({
      features: (project.landscapeData.features || []).map((f) =>
        f.id === id ? { ...f, zone } : f
      ),
    });
    if (feat) {
      setLiveYardToast(`Moved "${feat.label}" → ${zone} sector (auto-applied to 3D).`);
    }
    setMovingFeatureId(null);
    setDragFeatureId(null);
  };

  const togglePlant = (plantId: string) => {
    const curr = project.landscapeData.selectedPlantIds || [];
    const next = curr.includes(plantId) ? curr.filter((x) => x !== plantId) : [...curr, plantId];
    updateLandscape({ selectedPlantIds: next });
  };

  const placePlantOnYard = (plant: (typeof PLANT_DATABASE)[number]) => {
    const targetZone = (plant.suitableZones[0] || 'NE') as Direction8;
    const featType: LandscapeFeature['type'] =
      plant.type === 'Tree'
        ? 'tall_trees'
        : plant.type === 'Aquatic'
          ? 'pond'
          : plant.type === 'Herb'
            ? 'kitchen_garden'
            : 'shrubs_flowers';
    const currPlants = project.landscapeData.selectedPlantIds || [];
    const nextPlants = currPlants.includes(plant.id) ? currPlants : [...currPlants, plant.id];
    const nextFeatures: LandscapeFeature[] = [
      ...(project.landscapeData.features || []),
      {
        id: `lf_pl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type: featType,
        label: plant.commonName,
        zone: targetZone,
      },
    ];
    updateLandscape({ selectedPlantIds: nextPlants, features: nextFeatures });
    setLiveYardToast(`Plotted ${plant.commonName} in ideal ${targetZone} yard sector.`);
  };

  const filteredPlants = useMemo(() => {
    const q = plantQuery.trim().toLowerCase();
    return PLANT_DATABASE.filter((plant) => {
      const climateFit = plant.climates.includes(project.landscapeData.climate);
      const sunFit =
        project.landscapeData.sunlightExposure === 'full_sun' || plant.sunlight !== 'Full Sun';
      const suitable = climateFit && sunFit;

      if (onlySuitablePlants && !suitable) return false;
      if (plantZoneFilter !== 'ALL' && !plant.suitableZones.includes(plantZoneFilter)) return false;
      if (
        q &&
        !plant.commonName.toLowerCase().includes(q) &&
        !plant.botanicalName.toLowerCase().includes(q) &&
        !plant.type.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    plantQuery,
    plantZoneFilter,
    onlySuitablePlants,
    project.landscapeData.climate,
    project.landscapeData.sunlightExposure,
  ]);

  const exportPlantingScheduleCsv = () => {
    const selectedIds = project.landscapeData.selectedPlantIds || [];
    const chosen =
      selectedIds.length > 0
        ? PLANT_DATABASE.filter((p) => selectedIds.includes(p.id))
        : filteredPlants;
    const header =
      'Common Name,Botanical Name,Type,Mature Size,Root Safety,Sunlight,Suitable Zones,Maintenance,Vastu Rationale\n';
    const rows = chosen
      .map(
        (p) =>
          `"${p.commonName}","${p.botanicalName}","${p.type}","${p.size}","${p.rootBehaviour}","${p.sunlight}","${p.suitableZones.join('/')}","${p.maintenance}","${p.vastuAssociation}"`
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_')}_Planting_Schedule.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const features = project.landscapeData.features || [];
  const selectedPlantIds = project.landscapeData.selectedPlantIds || [];

  return (
    <div className="space-y-6">
      {/* Architectural Header Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 atelier-card rounded-xl overflow-hidden flex flex-col justify-between">
          <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520]">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                Outdoor Spatial Planning &amp; Botany
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                Landscape Vastu &amp; Botanical Climate Intelligence
              </h2>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xl font-semibold tabular-nums text-[#DF8565]">
                {analysis.categoryScores.landscape}/100
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#9AA9A1]">Landscape</div>
            </div>
          </div>
          <div className="p-6 space-y-4">
            <p className="text-xs text-[#5A625E] leading-relaxed">
              Evaluates gardens, water bodies, swimming pools, pathways, pergolas, and planting zones across all 8 yard sectors. Every species cross-checks site climate, sunlight exposure, and foundation root safety.
            </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Site Climate Zone
              </label>
              <select
                value={project.landscapeData.climate}
                onChange={(e) =>
                  updateLandscape({
                    climate: e.target.value as VastuProject['landscapeData']['climate'],
                  })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="tropical">Tropical Humid</option>
                <option value="subtropical">Subtropical / Monsoon</option>
                <option value="arid">Arid / Semi-Arid</option>
                <option value="temperate">Temperate / Highland</option>
                <option value="coastal">Coastal Saline</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Garden Sunlight Profile
              </label>
              <select
                value={project.landscapeData.sunlightExposure}
                onChange={(e) =>
                  updateLandscape({
                    sunlightExposure: e.target.value as VastuProject['landscapeData']['sunlightExposure'],
                  })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="full_sun">Full Sun (6+ hrs/day)</option>
                <option value="partial_shade">Partial Shade (3–5 hrs/day)</option>
                <option value="shaded">Shaded Courtyard / Urban Setback</option>
              </select>
            </div>
          </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl overflow-hidden border border-[#DDD2C6] bg-[#EAE6DC] min-h-[210px]">
          <img
            src={landscapeGardenImg}
            alt="Architectural courtyard garden with northeast basalt reflection water channel, native jasmine, and warm sandstone path"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* Interactive 8-Zone Outdoor Site Plotter + Feature Placement Audit */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Architectural Site & Yard Plot Map (Click/Drag Live Auto-Apply) */}
        <div className="xl:col-span-5 bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0D5] pb-2.5">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Interactive Architectural Yard Plot Map
              </h3>
              <p className="text-[11px] text-[#5A625E] mt-0.5">
                {movingFeatureId
                  ? 'Click any compass sector below to relocate the selected feature live.'
                  : clickToPlaceMode
                    ? `Quick-Drop ON: click any sector to place "${newFeatType.replace(/_/g, ' ')}" live.`
                    : 'Drag features between sectors or click a sector to target placement.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setClickToPlaceMode((v) => !v);
                  setMovingFeatureId(null);
                }}
                className={`px-2 py-1 text-[10px] font-mono rounded border cursor-pointer whitespace-nowrap ${
                  clickToPlaceMode
                    ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:border-[#A64E35]'
                }`}
              >
                {clickToPlaceMode ? 'Quick-Drop: ON' : 'Quick-Drop'}
              </button>
              <span className="text-[11px] font-mono text-[#A64E35]">
                N {project.northAngleDeg}°
              </span>
            </div>
          </div>

          {liveYardToast && (
            <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3 py-1.5 text-[11px] text-[#8B3E28] flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{liveYardToast}</span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            {YARD_GRID_CELLS.map((cell) => {
              if (cell.zone === 'CENTER') {
                const fl = project.floors[0];
                const bounds = fl && fl.rooms.length > 0 ? getFloorBounds(fl) : null;
                return (
                  <div
                    key={cell.zone}
                    className="p-2 rounded-lg border border-dashed border-[#9E533B] bg-[#F7EFE8] flex flex-col items-center justify-center text-center min-h-[112px]"
                  >
                    {bounds && fl ? (
                      <svg
                        viewBox={`${bounds.minX - 1.5} ${bounds.minY - 1.5} ${bounds.width + 3} ${bounds.height + 3}`}
                        className="w-full h-16"
                        aria-label="Centered ground floor footprint"
                      >
                        {fl.rooms.map((rm) => (
                          <rect
                            key={rm.id}
                            x={rm.x}
                            y={rm.y}
                            width={rm.width}
                            height={rm.height}
                            fill="#FFFFFF"
                            stroke="#6E531F"
                            strokeWidth="0.35"
                          />
                        ))}
                      </svg>
                    ) : null}
                    <div className="text-[10px] font-mono font-semibold text-[#6E531F] mt-1">
                      BUILDING · {project.plotAreaSqFt} sf
                    </div>
                  </div>
                );
              }

              const zoneFeatures = features.filter((f) => f.zone === cell.zone);
              const hasConcern = zoneFeatures.some(
                (f) => evaluateLandscapeFeature(f).status === 'concern'
              );
              const hasCaution = zoneFeatures.some(
                (f) => evaluateLandscapeFeature(f).status === 'caution'
              );
              const isTargeted = newFeatZone === cell.zone;
              const isDropHighlight = Boolean(movingFeatureId || dragFeatureId);

              return (
                <div
                  key={cell.zone}
                  role="button"
                  tabIndex={0}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fid = e.dataTransfer.getData('text/plain') || dragFeatureId;
                    if (fid) updateFeatureZone(fid, cell.zone);
                  }}
                  onClick={() => {
                    if (movingFeatureId) {
                      updateFeatureZone(movingFeatureId, cell.zone);
                      return;
                    }
                    setNewFeatZone(cell.zone);
                    if (clickToPlaceMode) {
                      addFeature(cell.zone);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (movingFeatureId) {
                        updateFeatureZone(movingFeatureId, cell.zone);
                      } else {
                        setNewFeatZone(cell.zone);
                        if (clickToPlaceMode) addFeature(cell.zone);
                      }
                    }
                  }}
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer min-h-[112px] flex flex-col justify-between ${
                    hasConcern
                      ? 'bg-[#FCEBE9] border-[#B42318]'
                      : hasCaution
                        ? 'bg-[#FDF0E3] border-[#C26D1F]'
                        : isDropHighlight
                          ? 'bg-[#F5EBE4] border-dashed border-[#A64E35]'
                          : isTargeted
                            ? 'bg-[#F5EBE4] border-[#A64E35]'
                            : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#9E533B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-mono font-semibold text-[#231C18]">
                      {cell.label}
                    </span>
                    {zoneFeatures.length > 0 && (
                      <span className="text-[10px] font-mono font-semibold text-[#A64E35] tabular-nums">
                        {zoneFeatures.length}
                      </span>
                    )}
                  </div>
                  {zoneFeatures.length > 0 ? (
                    <div className="space-y-1 mt-1">
                      {zoneFeatures.slice(0, 3).map((zf) => {
                        const isPicking = movingFeatureId === zf.id;
                        const ev = evaluateLandscapeFeature(zf);
                        return (
                          <div
                            key={zf.id}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              e.dataTransfer.setData('text/plain', zf.id);
                              setDragFeatureId(zf.id);
                            }}
                            onDragEnd={() => setDragFeatureId(null)}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMovingFeatureId((curr) => (curr === zf.id ? null : zf.id));
                            }}
                            title="Drag or click to relocate to another compass sector"
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center justify-between gap-1 border cursor-grab active:cursor-grabbing ${
                              isPicking
                                ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35]'
                                : ev.status === 'concern'
                                  ? 'bg-white text-[#8E1B12] border-[#EABAB5]'
                                  : 'bg-white text-[#231C18] border-[#D8CBBF]'
                            }`}
                          >
                            <span className="truncate">{zf.label}</span>
                            <Move className="w-2.5 h-2.5 shrink-0 opacity-65" />
                          </div>
                        );
                      })}
                      {zoneFeatures.length > 3 && (
                        <div className="text-[10px] text-[#5A625E]">
                          +{zoneFeatures.length - 3} more
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[10px] text-[#5A625E] leading-snug mt-1">
                      {cell.guidance}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="text-[10px] font-mono text-[#5A625E] flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#EAE0D5]">
            <span>Slope → {project.siteData.slopeDirection.toUpperCase()}</span>
            <span>Drag any feature chip between zones to auto-sync 3D</span>
          </div>
        </div>

        {/* Outdoor Feature Placement Audit */}
        <div className="xl:col-span-7 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="border-b border-[#EAE0D5] pb-3 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Outdoor Elements &amp; Water Bodies Zoning
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Place pools, fountains, tall canopy trees, pergolas, outdoor kitchens, or rock gardens to validate directional conformance.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#5A625E]">
              {features.length} feature{features.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select
              value={newFeatType}
              onChange={(e) => setNewFeatType(e.target.value as LandscapeFeature['type'])}
              className="px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            >
              <option value="swimming_pool">Swimming Pool</option>
              <option value="fountain">Water Fountain / Reflection Pond</option>
              <option value="tall_trees">Tall Shade Trees (&gt;15 ft)</option>
              <option value="shrubs_flowers">Flowering Shrubs / Lawn</option>
              <option value="kitchen_garden">Kitchen / Herb Garden</option>
              <option value="pergola_gazebo">Pergola / Gazebo Seating</option>
              <option value="outdoor_kitchen">Outdoor Kitchen / BBQ</option>
              <option value="rock_garden">Rock Garden / Retaining Wall</option>
            </select>
            <input
              type="text"
              placeholder="Custom feature name..."
              value={newFeatLabel}
              onChange={(e) => setNewFeatLabel(e.target.value)}
              className="px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            />
            <select
              value={newFeatZone}
              onChange={(e) => setNewFeatZone(e.target.value as Direction8)}
              className="px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            >
              {DIRS_8.map((d) => (
                <option key={d} value={d}>
                  Zone: {d}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => addFeature()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Feature
            </button>
          </div>

          <div className="divide-y divide-[#EAE0D5]">
            {features.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#5A625E]">
                No outdoor features plotted yet. Select a sector on the Yard Map and add pools, trees, or seating zones.
              </div>
            ) : (
              features.map((f) => {
                const evaluation = evaluateLandscapeFeature(f);
                return (
                  <div key={f.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-[#231C18]">{f.label}</span>
                      <span className="text-[#9E9B90] mx-2">·</span>
                      <span
                        className={
                          evaluation.status === 'concern'
                            ? 'text-[#B42318]'
                            : evaluation.status === 'caution'
                              ? 'text-[#B4690E]'
                              : 'text-[#9E533B]'
                        }
                      >
                        {evaluation.text}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Change zone for ${f.label}`}
                        value={f.zone}
                        onChange={(e) => updateFeatureZone(f.id, e.target.value as Direction8)}
                        className="px-2 py-1 text-[11px] font-mono bg-[#F7F2EC] border border-[#DDD2C6] rounded cursor-pointer"
                      >
                        {DIRS_8.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeFeature(f.id)}
                        className="p-1 text-[#7A827E] hover:text-[#B42318] cursor-pointer"
                        title="Remove outdoor feature"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Botanical & Vastu Plant Intelligence Database */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18] flex items-center gap-1.5">
              <Leaf className="w-4 h-4 text-[#A64E35]" />
              Plant Selection Database ({filteredPlants.length}/{PLANT_DATABASE.length} Species)
            </h3>
            <p className="text-xs text-[#5A625E] mt-0.5">
              Cross-checked against {project.landscapeData.climate} climate &amp;{' '}
              {project.landscapeData.sunlightExposure.replace('_', ' ')} · {selectedPlantIds.length} selected for project schedule.
            </p>
          </div>
          <button
            type="button"
            onClick={exportPlantingScheduleCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Planting Schedule (CSV)
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#5A625E] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search species, herb, tree…"
                value={plantQuery}
                onChange={(e) => setPlantQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>

            <select
              value={plantZoneFilter}
              onChange={(e) => setPlantZoneFilter(e.target.value as 'ALL' | Direction8)}
              className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            >
              <option value="ALL">All Compass Zones</option>
              {DIRS_8.map((d) => (
                <option key={d} value={d}>
                  Zone {d}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setOnlySuitablePlants((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              onlySuitablePlants
                ? 'bg-[#A64E35] text-white border-[#A64E35]'
                : 'bg-[#F7F2EC] text-[#231C18] border-[#DDD2C6] hover:border-[#A64E35]'
            }`}
          >
            {onlySuitablePlants ? 'Showing Climate-Verified Only' : 'Filter: Climate & Sun Fit'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPlants.map((plant) => {
            const climateFit = plant.climates.includes(project.landscapeData.climate);
            const sunFit =
              project.landscapeData.sunlightExposure === 'full_sun' ||
              plant.sunlight !== 'Full Sun';
            const suitable = climateFit && sunFit;
            const selected = selectedPlantIds.includes(plant.id);

            return (
              <div
                key={plant.id}
                className={`p-4 rounded-xl border flex flex-col justify-between space-y-3 ${
                  selected ? 'bg-[#F5EBE4] border-[#A64E35]' : 'bg-[#F7F2EC] border-[#DDD2C6]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-xs font-semibold text-[#231C18]">
                        {plant.commonName}
                      </div>
                      <div className="text-[11px] italic text-[#5A625E]">{plant.botanicalName}</div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#A64E35] shrink-0">
                      {plant.suitableZones.join('/')}
                    </span>
                  </div>

                  <div className="text-[11px] text-[#5A625E]">
                    {plant.type} · {plant.size} · {plant.sunlight} · {plant.maintenance} care
                  </div>
                  <div className="text-[11px] text-[#5A625E]">
                    Roots: <span className="text-[#231C18]">{plant.rootBehaviour}</span>
                  </div>
                  <p className="text-[11px] text-[#3F4743] leading-relaxed">
                    {plant.vastuAssociation}
                  </p>
                  <p className="text-[11px] text-[#5A625E] leading-relaxed">
                    {plant.horticulturalNote}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-medium ${
                      suitable ? 'text-[#9E533B]' : 'text-[#B4690E]'
                    }`}
                  >
                    {suitable ? 'Climate & Sun Verified' : 'Check Site Conditions'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => placePlantOnYard(plant)}
                      className="px-2 py-1 text-[11px] font-medium rounded-md border border-[#E0C9BA] bg-[#F5EBE4] text-[#A64E35] hover:bg-[#EBD8CC] cursor-pointer whitespace-nowrap"
                      title={`Place ${plant.commonName} directly in ${plant.suitableZones[0] || 'NE'} yard zone`}
                    >
                      Plot in {plant.suitableZones[0] || 'NE'}
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePlant(plant.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[#A64E35] text-white border-[#A64E35]'
                          : 'bg-white text-[#231C18] border-[#DDD2C6] hover:border-[#A64E35]'
                      }`}
                    >
                      {selected ? 'Selected' : 'Include'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   2. VISUAL VASTU COLOUR & MATERIAL STUDIO
   ========================================================================== */
export const ColourStudioView: React.FC<LandscapeColourProps> = ({
  project,
  analysis,
  onUpdateProject,
  focusedRoomId,
}) => {
  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    focusedRoomId || analysis.roomAnalyses[0]?.roomId || ''
  );
  const [materialCategory, setMaterialCategory] = useState<'ALL' | MaterialRecord['category']>('ALL');
  const [harmonizingAll, setHarmonizingAll] = useState(false);
  const [harmonizeBanner, setHarmonizeBanner] = useState<string | null>(null);
  const [lightingKelvin, setLightingKelvin] = useState<number>(3200);

  useEffect(() => {
    setHarmonizeBanner(null);
    setMaterialCategory('ALL');
  }, [project.id]);

  useEffect(() => {
    if (focusedRoomId && analysis.roomAnalyses.some((r) => r.roomId === focusedRoomId)) {
      setSelectedRoomId(focusedRoomId);
    } else if (analysis.roomAnalyses.length > 0 && !analysis.roomAnalyses.some((r) => r.roomId === selectedRoomId)) {
      setSelectedRoomId(analysis.roomAnalyses[0].roomId);
    }
  }, [project.id, focusedRoomId, analysis.roomAnalyses, selectedRoomId]);

  const activeRoom =
    analysis.roomAnalyses.find((r) => r.roomId === selectedRoomId) || analysis.roomAnalyses[0];
  const zoneInfo = activeRoom
    ? getDirection16Info(activeRoom.direction16)
    : DIRECTION_16_ZONES[0];

  const savedSelection = activeRoom
    ? project.colourSelections?.[activeRoom.roomId]
    : undefined;
  const activeWallHex = savedSelection?.wallHex || zoneInfo.recommendedColours[0]?.hex || '#F4F1E8';
  const activeAccentHex =
    savedSelection?.accentHex || zoneInfo.recommendedColours[1]?.hex || '#A64E35';
  const activeMaterial =
    savedSelection?.material || zoneInfo.recommendedMaterials[0] || 'Natural lime plaster';

  const applySelection = async (patch: { wallHex?: string; accentHex?: string; material?: string }) => {
    if (!activeRoom) return;
    const nextWall = patch.wallHex ?? activeWallHex;
    const nextAccent = patch.accentHex ?? activeAccentHex;
    const nextMat = patch.material ?? activeMaterial;

    const nextMap = {
      ...(project.colourSelections || {}),
      [activeRoom.roomId]: {
        wallHex: nextWall,
        accentHex: nextAccent,
        material: nextMat,
      },
    };
    const nextFloors = project.floors.map((fl) => ({
      ...fl,
      rooms: fl.rooms.map((rm) =>
        rm.id === activeRoom.roomId
          ? { ...rm, wallColourHex: nextWall, floorMaterial: nextMat }
          : rm
      ),
    }));
    await onUpdateProject({ colourSelections: nextMap, floors: nextFloors });
  };

  const handleAutoHarmonizeAllRooms = async () => {
    setHarmonizingAll(true);
    setHarmonizeBanner(null);
    try {
      const nextMap: NonNullable<VastuProject['colourSelections']> = {
        ...(project.colourSelections || {}),
      };
      const roomPatchLookup: Record<string, { wallHex: string; material: string }> = {};

      for (const r of analysis.roomAnalyses) {
        const z = getDirection16Info(r.direction16);
        const wallHex = z.recommendedColours[0]?.hex || '#F4F1E8';
        const accentHex = z.recommendedColours[1]?.hex || '#9E533B';
        const matchedMat =
          MATERIAL_DATABASE.find((m) => m.bestZones.includes(r.direction8))?.name ||
          z.recommendedMaterials[0] ||
          'Breathable Mineral Lime Plaster';
        nextMap[r.roomId] = { wallHex, accentHex, material: matchedMat };
        roomPatchLookup[r.roomId] = { wallHex, material: matchedMat };
      }

      const nextFloors = project.floors.map((fl) => ({
        ...fl,
        rooms: fl.rooms.map((rm) =>
          roomPatchLookup[rm.id]
            ? {
                ...rm,
                wallColourHex: roomPatchLookup[rm.id].wallHex,
                floorMaterial: roomPatchLookup[rm.id].material,
              }
            : rm
        ),
      }));

      await onUpdateProject({ colourSelections: nextMap, floors: nextFloors });
      setHarmonizeBanner(
        `Harmonized wall paints, accents, and Pancha Mahabhuta materials across all ${analysis.roomAnalyses.length} rooms.`
      );
    } finally {
      setHarmonizingAll(false);
    }
  };

  const exportFinishScheduleCsv = () => {
    const header = 'Room,Zone,Element,Wall HEX,Accent HEX,Primary Material,Vastu Rationale\n';
    const rows = analysis.roomAnalyses
      .map((r) => {
        const sel = project.colourSelections?.[r.roomId];
        const z = getDirection16Info(r.direction16);
        const wall = sel?.wallHex || z.recommendedColours[0]?.hex || '#F4F1E8';
        const acc = sel?.accentHex || z.recommendedColours[1]?.hex || '#D8D4C9';
        const mat = sel?.material || z.recommendedMaterials[0] || 'Lime plaster';
        return `"${r.roomName}","${r.direction16}","${r.element}","${wall}","${acc}","${mat}","${z.energyAttribute}"`;
      })
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_')}_Finish_Schedule.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredMaterials = useMemo(() => {
    return MATERIAL_DATABASE.filter(
      (m) => materialCategory === 'ALL' || m.category === materialCategory
    );
  }, [materialCategory]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 atelier-card rounded-xl overflow-hidden">
          <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520]">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                Pancha Mahabhuta Surface Specification
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                Visual Colour &amp; Material Board Studio
              </h2>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xl font-semibold tabular-nums text-[#DF8565]">
                {analysis.categoryScores.colours}/100
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#9AA9A1]">Finish Score</div>
            </div>
          </div>
          <div className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Room-by-Room Paint &amp; Material Board
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Preview direction-harmonized mineral paints, stone, timber, and textiles room by room.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={harmonizingAll}
                onClick={() => void handleAutoHarmonizeAllRooms()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {harmonizingAll ? 'Harmonizing…' : 'Auto-Harmonize All Rooms'}
              </button>
              <button
                type="button"
                onClick={exportFinishScheduleCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {harmonizeBanner && (
            <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3.5 py-2 text-xs text-[#8B3E28] flex items-center gap-2">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{harmonizeBanner}</span>
            </div>
          )}

          {/* Room Selector */}
          <div className="flex flex-wrap gap-1.5">
            {analysis.roomAnalyses.map((r) => (
              <button
                key={r.roomId}
                type="button"
                onClick={() => setSelectedRoomId(r.roomId)}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  activeRoom?.roomId === r.roomId
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {r.roomName} ({r.direction16})
              </button>
            ))}
          </div>

          {/* Interactive Architectural Room Elevation Swatch + Kelvin Lighting Preview */}
          <div className="rounded-xl border border-[#DDD2C6] overflow-hidden">
            <div
              className="p-6 transition-colors duration-200 relative min-h-[200px] flex flex-col justify-between"
              style={{ backgroundColor: activeWallHex }}
            >
              {/* Optical Kelvin Lighting Tint Overlay */}
              <div
                className="absolute inset-0 pointer-events-none transition-colors duration-200"
                style={{
                  backgroundColor:
                    lightingKelvin <= 3000
                      ? 'rgba(255, 186, 102, 0.22)'
                      : lightingKelvin <= 3800
                        ? 'rgba(255, 224, 178, 0.10)'
                        : lightingKelvin <= 4400
                          ? 'rgba(255, 255, 255, 0.04)'
                          : 'rgba(198, 226, 255, 0.16)',
                }}
              />

              <div className="relative flex items-start justify-between gap-3">
                <div className="bg-white/92 border border-black/10 rounded-lg px-3 py-2">
                  <div className="text-xs font-semibold text-[#231C18]">
                    {activeRoom?.roomName || 'Selected Space'} · {zoneInfo.name}
                  </div>
                  <div className="text-[11px] text-[#5A625E] font-mono tabular-nums mt-0.5">
                    Element: {zoneInfo.element} · Wall {activeWallHex} · Accent {activeAccentHex}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const idealWall = zoneInfo.recommendedColours[0]?.hex || '#F4F1E8';
                      const idealAcc = zoneInfo.recommendedColours[1]?.hex || '#9E533B';
                      const idealMat = zoneInfo.recommendedMaterials[0] || 'Natural lime plaster';
                      void applySelection({ wallHex: idealWall, accentHex: idealAcc, material: idealMat });
                      setHarmonizeBanner(`Harmonized ${activeRoom?.roomName || 'room'} to ideal ${zoneInfo.name} finish (live synced to 2D/3D).`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-white/92 hover:bg-white text-[#A64E35] border border-black/10 rounded-lg cursor-pointer whitespace-nowrap"
                    title="Reset this room to ideal Vastu zone palette"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Ideal Room
                  </button>
                  <div
                    className="w-14 h-14 rounded-lg border border-black/15 shadow-xs shrink-0"
                    style={{ backgroundColor: activeAccentHex }}
                    title="Accent Finish Swatch"
                  />
                </div>
              </div>

              <div className="relative mt-6 space-y-2">
                {/* Lighting Temperature Preview Slider */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white/92 border border-black/10 rounded-lg px-3.5 py-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#231C18]">
                    <Sun className="w-3.5 h-3.5 text-[#9E533B]" />
                    Lighting Preview
                  </span>
                  <input
                    type="range"
                    min={2700}
                    max={5000}
                    step={100}
                    value={lightingKelvin}
                    onChange={(e) => setLightingKelvin(Number(e.target.value))}
                    aria-label="Lighting color temperature in Kelvin"
                    className="flex-1 min-w-[110px] accent-[#A64E35] cursor-pointer"
                  />
                  <span className="font-mono tabular-nums font-semibold text-[#A64E35] whitespace-nowrap">
                    {lightingKelvin}K ·{' '}
                    {lightingKelvin <= 3000
                      ? 'Warm Brass'
                      : lightingKelvin <= 4200
                        ? 'Neutral'
                        : 'Daylight'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 bg-white/92 border border-black/10 rounded-lg px-3.5 py-2 text-xs">
                  <span className="text-[#5A625E]">
                    Primary Material:{' '}
                    <strong className="text-[#231C18]">{activeMaterial}</strong>
                  </span>
                  <span className="text-[11px] font-mono text-[#A64E35]">
                    Live synced to 2D &amp; 3D · {zoneInfo.sourceRef}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Direction-Harmonized Swatches + Custom Wall/Accent Pickers */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#231C18]">
                Vastu-Aligned Swatches for {zoneInfo.name}
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#5A625E]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <span>Wall:</span>
                  <input
                    type="color"
                    value={activeWallHex}
                    onChange={(e) => void applySelection({ wallHex: e.target.value })}
                    className="w-6 h-6 rounded border border-[#D8CBBF] cursor-pointer bg-transparent"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <span>Accent:</span>
                  <input
                    type="color"
                    value={activeAccentHex}
                    onChange={(e) => void applySelection({ accentHex: e.target.value })}
                    className="w-6 h-6 rounded border border-[#D8CBBF] cursor-pointer bg-transparent"
                  />
                </label>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {zoneInfo.recommendedColours.map((col) => {
                const isWall = activeWallHex.toLowerCase() === col.hex.toLowerCase();
                const isAcc = activeAccentHex.toLowerCase() === col.hex.toLowerCase();
                return (
                  <div
                    key={col.hex}
                    className={`p-3 rounded-lg border space-y-2 transition-colors ${
                      isWall ? 'border-[#A64E35] bg-[#F5EBE4]' : 'border-[#DDD2C6] bg-[#F7F2EC]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-8 h-8 rounded-md border border-black/10 shrink-0"
                        style={{ backgroundColor: col.hex }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#231C18] truncate">
                          {col.name}
                        </div>
                        <div className="text-[10px] font-mono text-[#5A625E]">{col.hex}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void applySelection({ wallHex: col.hex })}
                        className={`flex-1 py-1 text-[10px] font-medium rounded border cursor-pointer ${
                          isWall
                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-white text-[#231C18] border-[#D8CBBF] hover:border-[#A64E35]'
                        }`}
                      >
                        {isWall ? 'Wall Active' : 'Set Wall'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void applySelection({ accentHex: col.hex })}
                        className={`flex-1 py-1 text-[10px] font-medium rounded border cursor-pointer ${
                          isAcc
                            ? 'bg-[#9E533B] text-white border-[#9E533B]'
                            : 'bg-white text-[#231C18] border-[#D8CBBF] hover:border-[#9E533B]'
                        }`}
                      >
                        {isAcc ? 'Accent Active' : 'Set Accent'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        </div>

        {/* Right Panel: Interactive Live Painted Architectural Floor-Plan Blueprint */}
        <div className="lg:col-span-5 atelier-card rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="border-b border-[#EAE0D5] pb-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
                Interactive Floor-Plan Colour Map
              </div>
              <h3 className="font-display text-sm font-semibold text-[#231C18] mt-0.5">
                Click any room to paint live in 2D &amp; 3D
              </h3>
            </div>
            <span className="font-mono text-[11px] text-[#A64E35]">
              N {project.northAngleDeg}°
            </span>
          </div>

          {(() => {
            const activeFloor =
              project.floors.find((fl) => fl.rooms.some((rm) => rm.id === activeRoom?.roomId)) ||
              project.floors[0];
            if (!activeFloor || activeFloor.rooms.length === 0) {
              return (
                <div className="flex-1 flex items-center justify-center text-xs text-[#5A625E] bg-[#F7F2EC] rounded-lg border border-[#DDD2C6] p-8">
                  Add rooms in Drawing Studio to paint them live.
                </div>
              );
            }
            const b = getFloorBounds(activeFloor);
            const pad = 2.5;
            return (
              <div className="bg-[#FBF7F2] border border-[#DDD2C6] rounded-xl p-3 flex-1 flex items-center justify-center">
                <svg
                  viewBox={`${b.minX - pad} ${b.minY - pad} ${b.width + pad * 2} ${b.height + pad * 2}`}
                  className="w-full max-h-[340px] h-auto select-none"
                  role="img"
                  aria-label="Interactive live painted architectural floor plan"
                >
                  {activeFloor.rooms.map((rm) => {
                    const ra = analysis.roomAnalyses.find((r) => r.roomId === rm.id);
                    const z = ra ? getDirection16Info(ra.direction16) : DIRECTION_16_ZONES[0];
                    const sel = project.colourSelections?.[rm.id];
                    const fillHex = sel?.wallHex || rm.wallColourHex || z.recommendedColours[0]?.hex || '#F4F1E8';
                    const accHex = sel?.accentHex || z.recommendedColours[1]?.hex || '#9E533B';
                    const isSelected = rm.id === activeRoom?.roomId;

                    return (
                      <g
                        key={rm.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedRoomId(rm.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRoomId(rm.id);
                          }
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <rect
                          x={rm.x}
                          y={rm.y}
                          width={rm.width}
                          height={rm.height}
                          fill={fillHex}
                          stroke={isSelected ? '#A64E35' : '#6B726D'}
                          strokeWidth={isSelected ? 0.65 : 0.25}
                        />
                        {/* Accent Border Strip along top inside edge */}
                        <rect
                          x={rm.x + 0.4}
                          y={rm.y + 0.4}
                          width={Math.max(0.5, rm.width - 0.8)}
                          height={Math.min(1.1, rm.height * 0.14)}
                          fill={accHex}
                          fillOpacity="0.85"
                        />
                        <text
                          x={rm.x + rm.width / 2}
                          y={rm.y + rm.height / 2}
                          textAnchor="middle"
                          fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.14))}
                          fontWeight={isSelected ? '700' : '600'}
                          fill="#1F1916"
                        >
                          {rm.name.length > 13 ? `${rm.name.slice(0, 12)}…` : rm.name}
                        </text>
                        <text
                          x={rm.x + rm.width / 2}
                          y={rm.y + rm.height / 2 + 2.2}
                          textAnchor="middle"
                          fontSize={Math.max(1, Math.min(1.5, rm.width * 0.11))}
                          fontFamily="ui-monospace, monospace"
                          fill="#3F4743"
                        >
                          {ra?.direction16 || ''} · {fillHex}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}

          <div className="text-[11px] text-[#5A625E] flex items-center justify-between pt-1">
            <span>Every swatch &amp; material updates 2D &amp; 3D walls instantly.</span>
            <span className="font-mono text-[#A64E35]">⌘Z to undo</span>
          </div>
        </div>
      </div>

      {/* Whole-Project Finish Schedule Overview Board */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-3">
        <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18]">
              Whole-Project Finish Palette Board ({analysis.roomAnalyses.length} Spaces)
            </h3>
            <p className="text-xs text-[#5A625E] mt-0.5">
              Side-by-side overview of wall tint, accent tone, and primary surface specified across every room.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#A64E35]">
            Colour Score: {analysis.categoryScores.colours}/100
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {analysis.roomAnalyses.map((r) => {
            const sel = project.colourSelections?.[r.roomId];
            const z = getDirection16Info(r.direction16);
            const wall = sel?.wallHex || z.recommendedColours[0]?.hex || '#F4F1E8';
            const acc = sel?.accentHex || z.recommendedColours[1]?.hex || '#9E533B';
            const mat = sel?.material || z.recommendedMaterials[0] || 'Lime plaster';
            const isSel = activeRoom?.roomId === r.roomId;

            return (
              <button
                key={r.roomId}
                type="button"
                onClick={() => setSelectedRoomId(r.roomId)}
                className={`text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                  isSel
                    ? 'bg-[#F5EBE4] border-[#A64E35]'
                    : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#9E533B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#231C18] truncate">
                    {r.roomName}
                  </span>
                  <span className="text-[10px] font-mono text-[#A64E35] shrink-0">
                    {r.direction16}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-5 flex-1 rounded-xs border border-black/10"
                    style={{ backgroundColor: wall }}
                    title={`Wall ${wall}`}
                  />
                  <span
                    className="h-5 w-8 rounded-xs border border-black/10 shrink-0"
                    style={{ backgroundColor: acc }}
                    title={`Accent ${acc}`}
                  />
                </div>
                <div className="text-[11px] text-[#5A625E] truncate">{mat}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Architectural Material Intelligence Library */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18] flex items-center gap-1.5">
              <Palette className="w-4 h-4 text-[#9E533B]" />
              Architectural Material &amp; Surface Intelligence ({filteredMaterials.length}/{MATERIAL_DATABASE.length})
            </h3>
            <p className="text-xs text-[#5A625E] mt-0.5">
              Click any material to assign it to {activeRoom?.roomName || 'the selected room'}. Highlighted materials match zone {activeRoom?.direction8 || 'N'}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                'ALL',
                'Stone',
                'Timber',
                'Ceramic & Tile',
                'Metal',
                'Plaster & Finish',
                'Glass & Textile',
              ] as const
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setMaterialCategory(cat)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
                  materialCategory === cat
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {cat === 'ALL' ? 'All Finishes' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredMaterials.map((mat) => {
            const isSelected = activeMaterial === mat.name;
            const zoneMatch = activeRoom ? mat.bestZones.includes(activeRoom.direction8) : false;
            return (
              <button
                key={mat.id}
                type="button"
                onClick={() => void applySelection({ material: mat.name, accentHex: mat.finishHex })}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                  isSelected
                    ? 'bg-[#F5EBE4] border-[#A64E35]'
                    : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#A64E35]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-6 h-6 rounded border border-black/15 shrink-0"
                      style={{ backgroundColor: mat.finishHex }}
                    />
                    <div>
                      <div className="text-xs font-semibold text-[#231C18]">{mat.name}</div>
                      <div className="text-[11px] text-[#5A625E]">
                        {mat.category} · {mat.element} · Zones {mat.bestZones.join('/')}
                      </div>
                    </div>
                  </div>
                  {isSelected ? (
                    <Check className="w-4 h-4 text-[#A64E35] shrink-0" />
                  ) : zoneMatch ? (
                    <span className="text-[10px] font-mono text-[#9E533B] shrink-0">
                      Zone Fit
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-[#5A625E] leading-relaxed">{mat.vastuRationale}</p>
                <div className="text-[11px] text-[#3F4743]">
                  Thermal: {mat.thermalBehaviour}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
