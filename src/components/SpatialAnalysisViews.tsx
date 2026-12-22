import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Compass,
  MessageSquare,
  Palette,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import { ENTRANCE_32_PADAS, ROOM_RULES } from '../data/vastuKnowledge';
import { computeOccupantVastuMatches } from '../engine/advancedVastuStudioEngine';
import {
  applyMultiFloorMepFix,
  autoSynthesizeMepForFloor,
  computeMultiFloorMepAudit,
  computeVerticalStackConflicts,
} from '../engine/architecturalIntelligenceEngine';
import { createStarterProjectTemplate } from '../engine/vastuAnalysisEngine';
import {
  Direction16,
  Direction8,
  FloorPlan,
  NavSectionId,
  OccupantProfile,
  ProjectAnalysisReport,
  RoomEntity,
  VastuProject,
} from '../types/vastu';
import { EntrancePadaAnalyzer } from './EntrancePadaAnalyzer';
import {
  CommercialHospitalityOverlayDiagram,
  InteractiveBuildingCoreWheel,
  InteractiveRoomMicroSchematic,
  InteractiveSiteUtilitiesDiagram,
  OccupantFloorMap,
} from './InteractiveAtelierDiagrams';
import { SiteMapView } from './SiteMapView';
import { VastuCompass } from './VastuCompass';
import { VastuComplianceMatrixPanel } from './VastuComplianceMatrixPanel';

interface SpatialViewsProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
  onAskAi: (prompt: string) => void;
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null, targetSection?: NavSectionId) => void;
  onSelectFloor?: (floorIdx: number, targetSection?: NavSectionId) => void;
}

const DIRS_8: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/* ==========================================================================
   1. SITE VASTU & PLOT SELECTION CONSULTANT
   ========================================================================== */
export const SiteVastuView: React.FC<SpatialViewsProps> = ({
  project,
  analysis,
  onUpdateProject,
}) => {
  const [candidatePlots, setCandidatePlots] = useState([
    { id: 'p1', name: 'Plot A — East-Facing Rectangular', shape: 'Rectangle', road: 'East', slope: 'NE', score: 92 },
    { id: 'p2', name: 'Plot B — North Corner Plot', shape: 'Square', road: 'N & E', slope: 'N', score: 95 },
    { id: 'p3', name: 'Plot C — South-West Tapered', shape: 'Trapezoid', road: 'South', slope: 'SW', score: 62 },
  ]);
  const [newPlotName, setNewPlotName] = useState('');
  const [newPlotRoad, setNewPlotRoad] = useState<Direction8>('N');
  const [newPlotSlope, setNewPlotSlope] = useState<Direction8>('NE');
  const [newPlotShape, setNewPlotShape] = useState('Rectangle');

  const updateSite = (patch: Partial<VastuProject['siteData']>) => {
    void onUpdateProject({ siteData: { ...project.siteData, ...patch } });
  };

  const addCandidatePlot = () => {
    if (!newPlotName.trim()) return;
    let sc = 88;
    if (['NE', 'N', 'E'].includes(newPlotRoad)) sc += 6;
    if (['SW', 'S'].includes(newPlotSlope)) sc -= 18;
    if (newPlotShape !== 'Rectangle' && newPlotShape !== 'Square') sc -= 14;
    setCandidatePlots((prev) => [
      ...prev,
      {
        id: `plot_${Date.now()}`,
        name: newPlotName.trim(),
        shape: newPlotShape,
        road: newPlotRoad,
        slope: newPlotSlope,
        score: Math.max(40, Math.min(98, sc)),
      },
    ]);
    setNewPlotName('');
  };

  const activePada = ENTRANCE_32_PADAS.find((p) =>
    project.siteData.mainGatePada.startsWith(p.code)
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 atelier-card rounded-xl overflow-hidden">
          <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520]">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                Stage 1 · Plot Boundary, 32-Pada Gate &amp; Utilities
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                Site Geometry, Slope &amp; Utilities Audit
              </h2>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xl font-semibold tabular-nums text-[#DF8565]">
                {analysis.categoryScores.site}/100
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#9AA9A1]">Site Score</div>
            </div>
          </div>
          <div className="p-6 space-y-5">
            <InteractiveSiteUtilitiesDiagram
              project={project}
              onUpdateSite={updateSite}
            />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">Plot Shape</label>
              <select
                value={project.siteData.plotShape}
                onChange={(e) =>
                  updateSite({ plotShape: e.target.value as VastuProject['siteData']['plotShape'] })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="rectangle">Rectangular (Orthogonal)</option>
                <option value="square">Square (Symmetric)</option>
                <option value="l_shape">L-Shaped Plot</option>
                <option value="trapezoid">Trapezoid / Gau-Mukhi / Sher-Mukhi</option>
                <option value="corner_cut_ne">Northeast Corner Cut</option>
                <option value="corner_cut_sw">Southwest Corner Cut</option>
                <option value="irregular">Irregular Polygon</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Main Gate 32-Pada Threshold
              </label>
              <select
                value={project.siteData.mainGatePada}
                onChange={(e) => {
                  const p = ENTRANCE_32_PADAS.find((x) => `${x.code} - ${x.name}` === e.target.value);
                  updateSite({
                    mainGatePada: e.target.value,
                    mainGateDirection: (p?.side || 'N') as Direction16,
                  });
                }}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {ENTRANCE_32_PADAS.map((p) => (
                  <option key={p.code} value={`${p.code} - ${p.name}`}>
                    {p.code} - {p.name} ({p.rating})
                  </option>
                ))}
              </select>
              {activePada && (
                <p className="text-[11px] text-[#5A625E] mt-1">{activePada.note}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Site Stormwater Slope Toward
              </label>
              <select
                value={project.siteData.slopeDirection}
                onChange={(e) =>
                  updateSite({ slopeDirection: e.target.value as Direction8 | 'flat' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="flat">Flat / Levelled</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    Sloping toward {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Borewell / Underground Sump
              </label>
              <select
                value={project.siteData.borewellZone}
                onChange={(e) =>
                  updateSite({ borewellZone: e.target.value as Direction8 | 'none' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="none">None / Municipal Only</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Septic Tank / STP Pit
              </label>
              <select
                value={project.siteData.septicTankZone}
                onChange={(e) =>
                  updateSite({ septicTankZone: e.target.value as Direction8 | 'none' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="none">Municipal Sewer Connection</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Overhead Water Tank
              </label>
              <select
                value={project.siteData.overheadTankZone}
                onChange={(e) =>
                  updateSite({ overheadTankZone: e.target.value as Direction8 | 'none' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="none">None</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A625E] mb-1">
              Site Surroundings & Context Notes
            </label>
            <textarea
              rows={2}
              value={project.siteData.surroundingsNote}
              onChange={(e) => updateSite({ surroundingsNote: e.target.value })}
              className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
            />
          </div>
          </div>
        </div>

        <div className="xl:col-span-5 atelier-card rounded-xl p-6">
          <h3 className="font-display text-sm font-semibold text-[#231C18] mb-1">
            Interactive Site Compass & Directional Rating
          </h3>
          <p className="text-xs text-[#5A625E] mb-4">
            Rotate True North to inspect live directional alignment across all 8 or 16 site zones.
          </p>
          <VastuCompass
            northAngleDeg={project.northAngleDeg}
            onChangeNorth={(deg) => void onUpdateProject({ northAngleDeg: deg })}
            directionScores={analysis.directionScores}
            size={300}
          />
        </div>
      </div>

      {/* Interactive 32-Pada Main Entrance Analyzer & Perimeter Plotter */}
      <EntrancePadaAnalyzer
        project={project}
        analysis={analysis}
        onUpdateProject={onUpdateProject}
      />

      {/* Interactive Real-World Site Map, Google Maps Grounding & Live Web Code Search */}
      <SiteMapView project={project} onUpdateProject={onUpdateProject} />

      {/* Plot Selection Consultant */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
        <div className="border-b border-[#EAE0D5] pb-3">
          <h3 className="font-display text-base font-semibold text-[#231C18]">
            Plot Selection Consultant — Side-by-Side Candidate Comparison
          </h3>
          <p className="text-xs text-[#5A625E] mt-0.5">
            Evaluate multiple candidate plots before acquisition by shape, road frontage, and natural stormwater slope.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            type="text"
            placeholder="Candidate plot title..."
            value={newPlotName}
            onChange={(e) => setNewPlotName(e.target.value)}
            className="sm:col-span-2 px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
          />
          <select
            value={newPlotShape}
            onChange={(e) => setNewPlotShape(e.target.value)}
            className="px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
          >
            <option value="Rectangle">Rectangle</option>
            <option value="Square">Square</option>
            <option value="Trapezoid">Trapezoid</option>
            <option value="Irregular">Irregular</option>
          </select>
          <div className="flex gap-1.5">
            <select
              value={newPlotRoad}
              onChange={(e) => setNewPlotRoad(e.target.value as Direction8)}
              className="flex-1 px-2 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              title="Road Direction"
            >
              {DIRS_8.map((d) => (
                <option key={d} value={d}>
                  Rd: {d}
                </option>
              ))}
            </select>
            <select
              value={newPlotSlope}
              onChange={(e) => setNewPlotSlope(e.target.value as Direction8)}
              className="flex-1 px-2 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              title="Slope Direction"
            >
              {DIRS_8.map((d) => (
                <option key={d} value={d}>
                  Slope: {d}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={addCandidatePlot}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Plot
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                <th className="py-2 pr-4 font-medium">Candidate Plot</th>
                <th className="py-2 px-3 font-medium">Shape</th>
                <th className="py-2 px-3 font-medium">Road Facing</th>
                <th className="py-2 px-3 font-medium">Slope</th>
                <th className="py-2 pl-3 text-right font-medium">Suitability Score</th>
                <th className="py-2 pl-2 text-right font-medium w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0D5]">
              {candidatePlots
                .slice()
                .sort((a, b) => b.score - a.score)
                .map((p, idx) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-4 font-medium text-[#231C18]">
                      {p.name} {idx === 0 && <span className="text-[#A64E35] font-normal">· Top Ranked</span>}
                    </td>
                    <td className="py-2.5 px-3 text-[#5A625E]">{p.shape}</td>
                    <td className="py-2.5 px-3 font-mono text-[#231C18]">{p.road}</td>
                    <td className="py-2.5 px-3 font-mono text-[#231C18]">{p.slope}</td>
                    <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums text-[#A64E35]">
                      {p.score}/100
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const shapeMap: Record<string, VastuProject['siteData']['plotShape']> = {
                              Rectangle: 'rectangle',
                              Square: 'square',
                              Trapezoid: 'trapezoid',
                              Irregular: 'irregular',
                            };
                            const roadList = p.road
                              .split(/&|,|\//)
                              .map((s) => s.trim().toUpperCase())
                              .map((s) =>
                                s.startsWith('NORTH')
                                  ? 'N'
                                  : s.startsWith('EAST')
                                    ? 'E'
                                    : s.startsWith('SOUTH')
                                      ? 'S'
                                      : s.startsWith('WEST')
                                        ? 'W'
                                        : s
                              )
                              .filter((d): d is Direction8 => DIRS_8.includes(d as Direction8));
                            updateSite({
                              plotShape: shapeMap[p.shape] || 'rectangle',
                              slopeDirection: (DIRS_8.includes(p.slope as Direction8)
                                ? p.slope
                                : 'NE') as Direction8,
                              roadSides: roadList.length > 0 ? roadList : ['E'],
                            });
                          }}
                          className="px-2 py-1 text-[10px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded cursor-pointer whitespace-nowrap"
                          title="Adopt this candidate plot geometry into active project"
                        >
                          Adopt
                        </button>
                        {candidatePlots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setCandidatePlots((prev) => prev.filter((item) => item.id !== p.id))}
                            className="p-1 text-[#7A827E] hover:text-[#B42318] rounded cursor-pointer"
                            title="Remove candidate plot"
                            aria-label={`Remove ${p.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   2. BUILDING & MULTI-STOREY VASTU INTELLIGENCE
   ========================================================================== */
export const BuildingVastuView: React.FC<SpatialViewsProps> = ({
  project,
  analysis,
  onUpdateProject,
  onNavigate,
  onFocusRoom,
  onSelectFloor,
}) => {
  const verticalConflicts = useMemo(
    () => computeVerticalStackConflicts(project.floors, project.northAngleDeg),
    [project.floors, project.northAngleDeg]
  );
  const multiFloorMep = useMemo(
    () => computeMultiFloorMepAudit(project.floors, project.buildingData, project.northAngleDeg),
    [project.floors, project.buildingData, project.northAngleDeg]
  );
  const updateBldg = (patch: Partial<VastuProject['buildingData']>) => {
    void onUpdateProject({ buildingData: { ...project.buildingData, ...patch } });
  };

  const addFloorLevel = async (label: string, floorIndex: number) => {
    const newFloor: FloorPlan = {
      id: `fl_${Date.now()}`,
      floorIndex,
      label,
      widthFt: project.floors[0]?.widthFt || 48,
      heightFt: project.floors[0]?.heightFt || 38,
      drawingFormat: 'template',
      staircaseZone: project.buildingData.staircaseDirection,
      rooms: [
        {
          id: `r_${Date.now()}_1`,
          name: floorIndex === 99 ? 'Open Terrace Deck' : floorIndex === -1 ? 'Basement Utility' : `${label} Lounge`,
          roomType: floorIndex === 99 ? 'balcony' : floorIndex === -1 ? 'store_utility' : 'living_room',
          x: 16,
          y: 0,
          width: 24,
          height: 16,
          doorWall: 'N',
          windowWalls: ['N', 'E'],
          furniture: [],
        },
        {
          id: `r_${Date.now()}_2`,
          name: floorIndex === 99 ? 'Overhead Tank Plinth' : `${label} Primary Suite`,
          roomType: floorIndex === 99 ? 'store_utility' : 'master_bedroom',
          x: 0,
          y: 20,
          width: 22,
          height: 18,
          doorWall: 'E',
          windowWalls: ['S', 'W'],
          furniture: [],
        },
      ],
    };
    await onUpdateProject({
      floors: [...project.floors, newFloor],
      floorCount: project.floors.length + 1,
    });
  };

  const removeFloorLevel = async (floorId: string) => {
    if (project.floors.length <= 1) return;
    const remaining = project.floors.filter((fl) => fl.id !== floorId);
    await onUpdateProject({
      floors: remaining,
      floorCount: remaining.length,
    });
  };

  const toggleBalconyDirection = (dir: Direction8) => {
    const curr = project.buildingData.balconyDirections || [];
    const next = curr.includes(dir) ? curr.filter((d) => d !== dir) : [...curr, dir];
    updateBldg({ balconyDirections: next });
  };

  // Sort floors top-to-bottom for architectural section elevation diagram
  const stackedFloors = useMemo(() => {
    return [...project.floors].sort((a, b) => b.floorIndex - a.floorIndex);
  }, [project.floors]);

  const floorScoreMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const fl of project.floors) {
      const floorRoomIds = new Set(fl.rooms.map((r) => r.id));
      const flRooms = analysis.roomAnalyses.filter((ra) => floorRoomIds.has(ra.roomId));
      map[fl.id] =
        flRooms.length > 0
          ? Math.round(flRooms.reduce((sum, r) => sum + r.score, 0) / flRooms.length)
          : analysis.overallScore;
    }
    return map;
  }, [project.floors, analysis.roomAnalyses, analysis.overallScore]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 atelier-card rounded-xl overflow-hidden">
          <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520]">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                Stage 2 · Vertical Cores, Massing &amp; Multi-Floor Continuity
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                Building Massing &amp; Envelope Audit
              </h2>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xl font-semibold tabular-nums text-[#DF8565]">
                {analysis.categoryScores.building}/100
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#9AA9A1]">Building Score</div>
            </div>
          </div>
          <div className="p-6 space-y-5">
            <InteractiveBuildingCoreWheel
              project={project}
              onUpdateBuilding={updateBldg}
            />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Primary Staircase Zone
              </label>
              <select
                value={project.buildingData.staircaseDirection}
                onChange={(e) => updateBldg({ staircaseDirection: e.target.value as Direction8 })}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {DIRS_8.concat('CENTER').map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Staircase Ascent Rotation
              </label>
              <select
                value={project.buildingData.staircaseRotation}
                onChange={(e) =>
                  updateBldg({ staircaseRotation: e.target.value as 'clockwise' | 'anticlockwise' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="clockwise">Clockwise Ascent (Recommended)</option>
                <option value="anticlockwise">Anticlockwise Ascent</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Elevator / Lift Shaft
              </label>
              <select
                value={project.buildingData.liftDirection}
                onChange={(e) => updateBldg({ liftDirection: e.target.value as Direction8 | 'none' })}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="none">No Lift</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Electrical Panel / Transformer Room
              </label>
              <select
                value={project.buildingData.electricalPanelZone}
                onChange={(e) => updateBldg({ electricalPanelZone: e.target.value as Direction8 })}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Vertical Plumbing Shaft
              </label>
              <select
                value={project.buildingData.plumbingShaftZone}
                onChange={(e) => updateBldg({ plumbingShaftZone: e.target.value as Direction8 })}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Vehicular Parking Zone
              </label>
              <select
                value={project.buildingData.parkingZone}
                onChange={(e) => updateBldg({ parkingZone: e.target.value as Direction8 })}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    {d} Sector
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Roof Stormwater Slope
              </label>
              <select
                value={project.buildingData.roofSlopeDirection}
                onChange={(e) =>
                  updateBldg({ roofSlopeDirection: e.target.value as Direction8 | 'flat' })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="flat">Flat / Internal Drains</option>
                {DIRS_8.map((d) => (
                  <option key={d} value={d}>
                    Sloping toward {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Compound Wall Height &amp; Massing
              </label>
              <select
                value={project.buildingData.compoundWallHeavierOn}
                onChange={(e) =>
                  updateBldg({
                    compoundWallHeavierOn: e.target.value as 'S_W' | 'N_E' | 'equal',
                  })
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="S_W">Heavier / Taller on South &amp; West (Ideal)</option>
                <option value="equal">Uniform Height All Around</option>
                <option value="N_E">Heavier / Taller on North &amp; East (Avoid)</option>
              </select>
            </div>
          </div>

          {/* Brahmasthan Openness & Balcony Orientation Controls */}
          <div className="pt-3 border-t border-[#EAE0D5] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#5A625E]">Central Brahmasthan Core</div>
              <button
                type="button"
                onClick={() => updateBldg({ brahmasthanOpen: !project.buildingData.brahmasthanOpen })}
                className={`w-full px-3 py-2 text-xs font-medium rounded-lg border text-left flex items-center justify-between cursor-pointer transition-colors ${
                  project.buildingData.brahmasthanOpen
                    ? 'bg-[#F5EBE4] border-[#B7DBC5] text-[#8B3E28]'
                    : 'bg-[#FCEBE9] border-[#EABAB5] text-[#8E1B12]'
                }`}
              >
                <span>
                  {project.buildingData.brahmasthanOpen
                    ? 'Open / Sky-Lit Central Core'
                    : 'Enclosed / Heavy Central Core'}
                </span>
                <span className="font-mono text-[11px]">
                  {project.buildingData.brahmasthanOpen ? 'Clear' : 'Toggle'}
                </span>
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#5A625E]">
                Balcony / Veranda Orientations
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DIRS_8.map((d) => {
                  const active = (project.buildingData.balconyDirections || []).includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleBalconyDirection(d)}
                      className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#A64E35] text-white border-[#A64E35]'
                          : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:border-[#A64E35]'
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* Multi-Floor Stack & Live Architectural Section Elevation */}
        <div className="xl:col-span-5 atelier-card rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Vertical Section &amp; Multi-Floor Stack
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                {project.floors.length} active floor plate(s) · Brahmasthan {analysis.brahmasthanStatus.clearPercentage}% clear
              </p>
            </div>
            <Building2 className="w-4 h-4 text-[#9E533B]" />
          </div>

          {/* Interactive SVG Vertical Massing Section */}
          <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-3">
            <svg
              viewBox={`0 0 380 ${Math.max(150, 56 + stackedFloors.length * 44)}`}
              className="w-full h-auto select-none"
              role="img"
              aria-label="Vertical building massing and Vastu core alignment section"
            >
              {/* Roof Tank & Slope Banner */}
              <rect x="28" y="10" width="96" height="20" rx="3" fill="#EAE0D5" stroke="#9E533B" strokeWidth="1" />
              <text x="76" y="23" textAnchor="middle" fill="#6E531F" fontSize="8.5" fontFamily="ui-monospace, monospace">
                TANK: {project.siteData.overheadTankZone.toUpperCase()}
              </text>
              <text x="256" y="23" textAnchor="middle" fill="#5A625E" fontSize="8.5" fontFamily="ui-monospace, monospace">
                ROOF SLOPE → {project.buildingData.roofSlopeDirection.toUpperCase()}
              </text>

              {/* Vertical Brahmasthan Shaft Overlay (Click to Toggle Openness Live) */}
              <g
                role="button"
                tabIndex={0}
                onClick={() => updateBldg({ brahmasthanOpen: !project.buildingData.brahmasthanOpen })}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x="166"
                  y="36"
                  width="48"
                  height={stackedFloors.length * 44}
                  fill={project.buildingData.brahmasthanOpen ? 'rgba(27, 110, 74, 0.14)' : 'rgba(180, 35, 24, 0.14)'}
                  stroke={project.buildingData.brahmasthanOpen ? '#9E533B' : '#B42318'}
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
              </g>

              {/* Floor Plates (Click to open floor in 2D Drawing Studio) */}
              {stackedFloors.map((fl, idx) => {
                const y = 38 + idx * 44;
                const sc = floorScoreMap[fl.id] ?? analysis.overallScore;
                const isBasement = fl.floorIndex < 0;
                const actualFloorIdx = project.floors.findIndex((f) => f.id === fl.id);
                return (
                  <g
                    key={fl.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (actualFloorIdx >= 0 && onSelectFloor) {
                        onSelectFloor(actualFloorIdx, 'drawing_studio');
                      } else {
                        onNavigate('drawing_studio');
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <rect
                      x="24"
                      y={y}
                      width="332"
                      height="36"
                      rx="4"
                      fill={isBasement ? '#EAE0D5' : '#FFFFFF'}
                      stroke="#C9C3B4"
                      strokeWidth="1.1"
                    />
                    <text x="34" y={y + 15} fill="#231C18" fontSize="10" fontWeight="600">
                      {fl.label.length > 22 ? `${fl.label.slice(0, 21)}…` : fl.label}
                    </text>
                    <text x="34" y={y + 28} fill="#5A625E" fontSize="8.5" fontFamily="ui-monospace, monospace">
                      {fl.rooms.length} spaces · Stair {fl.staircaseZone || project.buildingData.staircaseDirection} · Open 2D ↗
                    </text>
                    <text
                      x="190"
                      y={y + 21}
                      textAnchor="middle"
                      fill={project.buildingData.brahmasthanOpen ? '#8B3E28' : '#8E1B12'}
                      fontSize="8"
                      fontFamily="ui-monospace, monospace"
                    >
                      CORE
                    </text>
                    <text
                      x="344"
                      y={y + 22}
                      textAnchor="end"
                      fill={sc >= 80 ? '#9E533B' : sc >= 65 ? '#8A6B2F' : '#B42318'}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="ui-monospace, monospace"
                    >
                      {sc}/100
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="mt-1.5 text-[10px] font-mono text-[#5A625E] flex items-center justify-between">
              <span>Click any floor slab to open in 2D Studio</span>
              <span>Click CORE shaft to toggle Brahmasthan</span>
            </div>
          </div>

          <div className="space-y-2">
            {project.floors.map((fl) => (
              <div
                key={fl.id}
                className="px-3.5 py-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#231C18] truncate">{fl.label}</div>
                  <div className="text-[#5A625E] font-mono tabular-nums mt-0.5">
                    {fl.rooms.length} spaces · {fl.widthFt}×{fl.heightFt} ft · Score {floorScoreMap[fl.id]}/100
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-[#A64E35]">L{fl.floorIndex}</span>
                  {project.floors.length > 1 && fl.floorIndex !== 0 && (
                    <button
                      type="button"
                      onClick={() => void removeFloorLevel(fl.id)}
                      title={`Remove ${fl.label}`}
                      className="p-1 text-[#7A827E] hover:text-[#B42318] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => void addFloorLevel(`Floor ${project.floors.length}`, project.floors.length)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Upper Floor
            </button>
            <button
              type="button"
              onClick={() => void addFloorLevel('Basement Level', -1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Basement
            </button>
            <button
              type="button"
              onClick={() => void addFloorLevel('Terrace / Roof Plan', 99)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Terrace
            </button>
          </div>

          <div className="pt-3 border-t border-[#EAE0D5] space-y-2">
            <div className="text-xs font-semibold text-[#231C18]">Vertical Cross-Floor Insights</div>
            {analysis.multiFloorInsights.map((ins, i) => (
              <p key={i} className="text-xs text-[#5A625E] leading-relaxed">
                {ins}
              </p>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Floor Vertical Stack Conflict & Shaft Alignment Checker */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2520]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
              Cross-Floor XY Overlap &amp; Plumbing / Sanctity Audit
            </div>
            <h3 className="font-editorial text-lg font-semibold text-[#F7F2EC] mt-0.5">
              Multi-Floor Vertical Stack Conflict Checker
            </h3>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-[#F5B7B1]">
              {verticalConflicts.filter((c) => c.severity === 'critical').length} Critical
            </span>
            <span className="text-[#DF8565]">
              {verticalConflicts.filter((c) => c.severity === 'moderate').length} Moderate
            </span>
            <span className="text-[#A8DFC1]">
              {verticalConflicts.filter((c) => c.severity === 'aligned').length} Aligned Shafts
            </span>
          </div>
        </div>

        <div className="p-5">
          {project.floors.length < 2 ? (
            <div className="text-xs text-[#5A625E] py-4 flex flex-wrap items-center justify-between gap-3">
              <span>
                Single-floor project currently loaded. Add an Upper Floor or Basement above (or import a multi-floor DXF/SKP) to run automated XY vertical stack clash detection across levels.
              </span>
              <button
                type="button"
                onClick={() => void addFloorLevel('First Floor', 1)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Floor to Check Clashes
              </button>
            </div>
          ) : verticalConflicts.length === 0 ? (
            <div className="text-xs text-[#9E533B] bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg p-3.5">
              Zero vertical stack conflicts detected across {project.floors.length} floor levels. Wet cores, fire zones, and sanctuaries are cleanly decoupled vertically.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {verticalConflicts.map((clash) => {
                const tone =
                  clash.severity === 'critical'
                    ? 'bg-[#FDF2F1] border-[#F3C9C5] text-[#8E1C13]'
                    : clash.severity === 'moderate'
                      ? 'bg-[#FCF6EC] border-[#E7D4A7] text-[#7D4A0A]'
                      : 'bg-[#F5EBE4] border-[#E0C9BA] text-[#8B3E28]';
                return (
                  <div
                    key={clash.id}
                    className={`p-4 rounded-xl border space-y-2 ${tone}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-[10px] uppercase tracking-wider opacity-80">
                          {clash.severity} · {clash.lowerFloorLabel} ↔ {clash.upperFloorLabel} · Zone {clash.zone8}
                        </div>
                        <div className="font-display text-sm font-semibold mt-0.5">{clash.title}</div>
                      </div>
                      {clash.overlapSqFt > 0 && (
                        <span className="font-mono text-xs font-semibold tabular-nums shrink-0">
                          {clash.overlapSqFt} ft² ({clash.overlapPct}%)
                        </span>
                      )}
                    </div>
                    <p className="text-xs opacity-90 leading-relaxed">{clash.explanation}</p>
                    <div className="text-[11px] bg-white/75 border border-black/5 rounded-lg p-2.5 text-[#231C18]">
                      <span className="font-semibold">Mitigation:</span> {clash.mitigation}
                    </div>
                    {onFocusRoom && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onFocusRoom(clash.lowerRoomId, 'drawing_studio')}
                          className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-[#F7F2EC] text-[#231C18] border border-[#DDD2C6] rounded-md cursor-pointer whitespace-nowrap"
                        >
                          Inspect in 2D Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => onFocusRoom(clash.upperRoomId, 'studio_3d')}
                          className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] hover:bg-[#A64E35] text-white rounded-md cursor-pointer whitespace-nowrap"
                        >
                          View Stack in 3D
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Multi-Floor Plumbing, Electrical & Structural Beam Matrix */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2520]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
              Multi-Floor Plumbing, Electrical &amp; Structural Beam Vastu Checks
            </div>
            <h3 className="font-editorial text-lg font-semibold text-[#F7F2EC] mt-0.5">
              MEP Risers, Switchgear EMF &amp; Overhead Beam Matrix
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
              <span className="text-[#A8DFC1]">Plumbing {multiFloorMep.plumbingScore}/100</span>
              <span className="text-[#DF8565]">Electrical {multiFloorMep.electricalScore}/100</span>
              <span className="text-[#D4DCD6]">Beams {multiFloorMep.beamScore}/100</span>
            </div>
            <button
              type="button"
              onClick={() => {
                const updatedFloors = project.floors.map((fl) => ({
                  ...fl,
                  mepElements: autoSynthesizeMepForFloor(fl, project.buildingData, project.northAngleDeg),
                }));
                void onUpdateProject({ floors: updatedFloors });
              }}
              className="px-3 py-1.5 text-xs font-medium bg-[#C86446] hover:bg-[#DF8565] text-[#161210] rounded-md cursor-pointer whitespace-nowrap"
            >
              Auto-Detect MEP &amp; Beams ({project.floors.length}F)
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
              <div className="text-[#5A625E]">Mapped MEP &amp; Structural Nodes</div>
              <div className="font-mono text-lg font-semibold text-[#1F1916] tabular-nums mt-0.5">
                {multiFloorMep.totalElementsPlaced} nodes
              </div>
            </div>
            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
              <div className="text-[#5A625E]">Critical Clashes</div>
              <div className="font-mono text-lg font-semibold text-[#B42318] tabular-nums mt-0.5">
                {multiFloorMep.criticalCount}
              </div>
            </div>
            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
              <div className="text-[#5A625E]">Moderate Advisories</div>
              <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
                {multiFloorMep.moderateCount}
              </div>
            </div>
            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
              <div className="text-[#5A625E]">Aligned Services</div>
              <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
                {multiFloorMep.optimalCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {multiFloorMep.findings.slice(0, 12).map((finding) => {
              const tone =
                finding.severity === 'critical'
                  ? 'bg-[#FDF2F1] border-[#F3C9C5] text-[#8E1C13]'
                  : finding.severity === 'moderate'
                    ? 'bg-[#FCF6EC] border-[#E7D4A7] text-[#7D4A0A]'
                    : 'bg-[#F5EBE4] border-[#E0C9BA] text-[#8B3E28]';
              return (
                <div key={finding.id} className={`p-3.5 rounded-xl border space-y-2 ${tone}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider opacity-80">
                        {finding.domain.replace('_', ' ')} · {finding.floorLabel} · Zone {finding.zone16}
                      </div>
                      <div className="font-display text-sm font-semibold mt-0.5">{finding.title}</div>
                    </div>
                    <span className="font-mono text-[10px] uppercase font-semibold shrink-0">
                      {finding.severity}
                    </span>
                  </div>
                  <p className="text-xs opacity-90 leading-relaxed">{finding.detail}</p>
                  <div className="text-[11px] bg-white/80 border border-black/5 rounded-lg p-2.5 text-[#231C18]">
                    <span className="font-semibold">Engineering Remedy:</span> {finding.remedy}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {finding.fixActionKind && (
                      <button
                        type="button"
                        onClick={() => {
                          const patch = applyMultiFloorMepFix(project, finding);
                          if (Object.keys(patch).length > 0) {
                            void onUpdateProject(patch);
                          }
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] hover:bg-[#A64E35] text-white rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Apply 1-Click Fix
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const flIdx = project.floors.findIndex((f) => f.floorIndex === finding.floorIndex);
                        if (flIdx >= 0 && onSelectFloor) {
                          onSelectFloor(flIdx, 'drawing_studio');
                        } else if (finding.roomId && onFocusRoom) {
                          onFocusRoom(finding.roomId, 'drawing_studio');
                        } else {
                          onNavigate('drawing_studio');
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-[#F7F2EC] text-[#231C18] border border-[#DDD2C6] rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Inspect in 2D Plan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   3. ROOM-BY-ROOM 20-POINT VASTU INSPECTION
   ========================================================================== */
export const RoomVastuView: React.FC<SpatialViewsProps> = ({
  project,
  analysis,
  onUpdateProject,
  onNavigate,
  onAskAi,
  focusedRoomId,
  onFocusRoom,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    focusedRoomId || analysis.roomAnalyses[0]?.roomId || ''
  );
  const [roomSearch, setRoomSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'critical' | 'moderate' | 'optimal'>('all');
  const [sortLowestFirst, setSortLowestFirst] = useState(false);
  const [quickActionBanner, setQuickActionBanner] = useState<string | null>(null);

  useEffect(() => {
    setQuickActionBanner(null);
    setRoomSearch('');
    setStatusFilter('all');
  }, [project.id]);

  useEffect(() => {
    if (focusedRoomId && analysis.roomAnalyses.some((r) => r.roomId === focusedRoomId)) {
      setSelectedId(focusedRoomId);
    } else if (!analysis.roomAnalyses.some((r) => r.roomId === selectedId)) {
      setSelectedId(analysis.roomAnalyses[0]?.roomId || '');
    }
  }, [focusedRoomId, analysis.roomAnalyses, selectedId]);

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    const list = analysis.roomAnalyses.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q && !r.roomName.toLowerCase().includes(q) && !r.direction16.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return sortLowestFirst ? [...list].sort((a, b) => a.score - b.score) : list;
  }, [analysis.roomAnalyses, roomSearch, statusFilter, sortLowestFirst]);

  const activeRoomAnalysis =
    analysis.roomAnalyses.find((r) => r.roomId === selectedId) ||
    filteredRooms[0] ||
    analysis.roomAnalyses[0];

  // Locate raw RoomEntity across floors so user can directly correct bed/cooking/type/doors/windows
  let rawRoom: RoomEntity | null = null;
  let floorIdx = 0;
  project.floors.forEach((f, i) => {
    const found = f.rooms.find((r) => r.id === activeRoomAnalysis?.roomId);
    if (found) {
      rawRoom = found;
      floorIdx = i;
    }
  });

  const patchRoom = async (patch: Partial<RoomEntity>, confirmMessage?: string) => {
    if (!rawRoom) return;
    const nextFloors = project.floors.map((f, idx) =>
      idx === floorIdx
        ? {
            ...f,
            rooms: f.rooms.map((r) => (r.id === rawRoom!.id ? { ...r, ...patch } : r)),
          }
        : f
    );
    await onUpdateProject({ floors: nextFloors });
    if (confirmMessage) setQuickActionBanner(confirmMessage);
  };

  const toggleWindowWall = (wall: 'N' | 'E' | 'S' | 'W') => {
    if (!rawRoom) return;
    const curr = (rawRoom as RoomEntity).windowWalls || [];
    const next = curr.includes(wall) ? curr.filter((w) => w !== wall) : [...curr, wall];
    void patchRoom({ windowWalls: next });
  };

  const handleAutoAlignRoom = async () => {
    if (!rawRoom || !activeRoomAnalysis) return;
    await patchRoom(
      {
        bedHeadDirection: 'S',
        cookingFacingDirection: 'E',
        seatingFacingDirection: 'E',
      },
      `Aligned ${activeRoomAnalysis.roomName} orientations (Headboard S · Facing E/N).`
    );
  };

  const handleApplyRoomPalette = async () => {
    if (!activeRoomAnalysis || !activeRoomAnalysis.colourRecommendation.length) return;
    const primary = activeRoomAnalysis.colourRecommendation[0];
    const accent = activeRoomAnalysis.colourRecommendation[1] || primary;
    const mat = activeRoomAnalysis.materialRecommendation[0] || 'Natural lime plaster';
    await onUpdateProject({
      colourSelections: {
        ...(project.colourSelections || {}),
        [activeRoomAnalysis.roomId]: {
          wallHex: primary.hex,
          accentHex: accent.hex,
          material: mat,
        },
      },
    });
    setQuickActionBanner(
      `Applied ${primary.name} (${primary.hex}) & ${mat} to ${activeRoomAnalysis.roomName}.`
    );
  };

  const [newOccName, setNewOccName] = useState('');
  const [newOccRole, setNewOccRole] = useState<OccupantProfile['role']>('head');
  const [newOccBirthYear, setNewOccBirthYear] = useState<number>(1986);
  const [newOccFocus, setNewOccFocus] = useState<OccupantProfile['focus']>('leadership');
  const [newOccRoomId, setNewOccRoomId] = useState<string>('');
  const [activeOccupantId, setActiveOccupantId] = useState<string | null>(null);

  const allProjectRooms = useMemo(
    () => project.floors.flatMap((fl) => fl.rooms),
    [project.floors]
  );

  const occupantMatches = useMemo(
    () => computeOccupantVastuMatches(project, analysis),
    [project, analysis]
  );

  const saveOccupants = async (next: OccupantProfile[]) => {
    await onUpdateProject({
      buildingData: {
        ...project.buildingData,
        occupants: next,
      },
    });
  };

  const handleAddOccupant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOccName.trim()) return;
    const created: OccupantProfile = {
      id: `occ_${Date.now()}`,
      name: newOccName.trim(),
      role: newOccRole,
      birthYear: Number(newOccBirthYear) || 1986,
      focus: newOccFocus,
      assignedRoomId: newOccRoomId || undefined,
    };
    await saveOccupants([...(project.buildingData.occupants || []), created]);
    setNewOccName('');
    setNewOccRoomId('');
    setQuickActionBanner(`Mapped occupant profile for ${created.name} with personalized directional affinities.`);
  };

  const handleSeedSampleOccupants = async () => {
    const master = allProjectRooms.find((r) => r.roomType === 'master_bedroom') || allProjectRooms[0];
    const studyOrBed =
      allProjectRooms.find((r) => ['bedroom', 'kids_room', 'study_office'].includes(r.roomType)) ||
      allProjectRooms[1] ||
      allProjectRooms[0];
    const guestOrOther =
      allProjectRooms.find((r) => ['guest_bedroom', 'living_room'].includes(r.roomType)) ||
      allProjectRooms[2] ||
      allProjectRooms[0];
    const sample: OccupantProfile[] = [
      {
        id: `occ_seed_1`,
        name: project.clientName?.split(' ')[0] || 'Primary Owner',
        role: 'head',
        birthYear: 1982,
        focus: 'leadership',
        assignedRoomId: master?.id,
      },
      {
        id: `occ_seed_2`,
        name: 'Partner / Co-Head',
        role: 'spouse',
        birthYear: 1985,
        focus: 'sleep',
        assignedRoomId: master?.id,
      },
      {
        id: `occ_seed_3`,
        name: 'Student / Child',
        role: 'child',
        birthYear: 2012,
        focus: 'study',
        assignedRoomId: studyOrBed?.id,
      },
      {
        id: `occ_seed_4`,
        name: 'Senior Parent',
        role: 'elder',
        birthYear: 1954,
        focus: 'sleep',
        assignedRoomId: guestOrOther?.id,
      },
    ];
    await saveOccupants(sample);
  };

  const handleAssignOccupantRoom = async (occId: string, roomId: string) => {
    const next = (project.buildingData.occupants || []).map((o) =>
      o.id === occId ? { ...o, assignedRoomId: roomId || undefined } : o
    );
    await saveOccupants(next);
  };

  const handleDeleteOccupant = async (occId: string) => {
    const next = (project.buildingData.occupants || []).filter((o) => o.id !== occId);
    await saveOccupants(next);
  };

  return (
    <div className="space-y-6">
      <VastuComplianceMatrixPanel
        project={project}
        analysis={analysis}
        selectedRoomId={activeRoomAnalysis?.roomId ?? null}
        onSelectRoom={(rid) => {
          setSelectedId(rid);
          onFocusRoom?.(rid);
        }}
        onNavigate={onNavigate}
      />
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Room List with Search & Priority Triage */}
      <div className="xl:col-span-4 bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#EAE0D5] space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#231C18]">
                Mapped Spaces ({filteredRooms.length}/{analysis.roomAnalyses.length})
              </h2>
              <p className="text-xs text-[#5A625E]">20-point spatial Vastu audit per room</p>
            </div>
            <button
              type="button"
              onClick={() => setSortLowestFirst((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
                sortLowestFirst
                  ? 'bg-[#A64E35] text-white border-[#A64E35]'
                  : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6]'
              }`}
            >
              {sortLowestFirst ? 'Lowest First' : 'Plan Order'}
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5A625E] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter room or zone (e.g., SE, Kitchen)…"
              value={roomSearch}
              onChange={(e) => setRoomSearch(e.target.value)}
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            />
          </div>

          <div className="flex items-center gap-1">
            {(['all', 'critical', 'moderate', 'optimal'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex-1 py-1 text-[11px] font-medium rounded border capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-[#EAE0D5] max-h-[640px] overflow-y-auto">
          {filteredRooms.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5A625E]">
              No spaces match this filter.
            </div>
          ) : (
            filteredRooms.map((r) => {
              const isSel = r.roomId === activeRoomAnalysis?.roomId;
              return (
                <button
                  key={r.roomId}
                  type="button"
                  onClick={() => {
                    setSelectedId(r.roomId);
                    onFocusRoom?.(r.roomId);
                    setQuickActionBanner(null);
                  }}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSel ? 'bg-[#F5EBE4]' : 'hover:bg-[#F7F2EC]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#231C18] truncate">{r.roomName}</div>
                    <div className="text-[11px] text-[#5A625E] font-mono tabular-nums mt-0.5">
                      {r.direction16} · Ideal: {r.idealZones.join('/')} · {r.areaSqFt} sq ft
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        r.status === 'critical'
                          ? 'text-[#B42318]'
                          : r.status === 'moderate'
                            ? 'text-[#B4690E]'
                            : 'text-[#9E533B]'
                      }`}
                    >
                      {r.score}/100
                    </div>
                    <div className="text-[10px] text-[#5A625E] capitalize">{r.status}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right 20-Point Detailed Room Inspection */}
      <div className="xl:col-span-8 atelier-card rounded-xl overflow-hidden">
        {activeRoomAnalysis ? (
          <>
            <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2520]">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565] tabular-nums">
                  {activeRoomAnalysis.floorLabel} · Zone {activeRoomAnalysis.direction16} ({activeRoomAnalysis.azimuthDeg}°) · {activeRoomAnalysis.element}
                </div>
                <h3 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
                  {activeRoomAnalysis.roomName}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-semibold tabular-nums text-[#DF8565] mr-1">
                  {activeRoomAnalysis.score}/100
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onFocusRoom
                      ? onFocusRoom(activeRoomAnalysis.roomId, 'drawing_studio')
                      : onNavigate('drawing_studio')
                  }
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#E8E2D5] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                >
                  2D Plan
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onFocusRoom
                      ? onFocusRoom(activeRoomAnalysis.roomId, 'studio_3d')
                      : onNavigate('studio_3d')
                  }
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#E8E2D5] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                >
                  3D View
                </button>
                <button
                  type="button"
                  onClick={() => void handleAutoAlignRoom()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Auto-Align Orientation
                </button>
              </div>
            </div>
            <div className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-end gap-2 border-b border-[#EAE0D5] pb-3">
                <button
                  type="button"
                  onClick={() =>
                    onAskAi(
                      `Analyze ${activeRoomAnalysis.roomName} currently in ${activeRoomAnalysis.direction16}. Explain the Vastu principles, keep structural walls intact, and suggest 3 tailored improvements.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Consult AI
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('remedy_centre')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F6F2] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  3 Remedies
                </button>
              </div>

            {quickActionBanner && (
              <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3.5 py-2 text-xs text-[#8B3E28] flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{quickActionBanner}</span>
              </div>
            )}

            {/* Spatial KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Room Vastu Score</div>
                <div className="font-mono tabular-nums text-base font-semibold text-[#A64E35] mt-0.5">
                  {activeRoomAnalysis.score}/100
                </div>
              </div>
              <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Floor Area</div>
                <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                  {activeRoomAnalysis.areaSqFt} sq ft
                </div>
              </div>
              <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Brahmasthan Overlap</div>
                <div
                  className={`font-mono tabular-nums text-base font-semibold mt-0.5 ${
                    activeRoomAnalysis.brahmasthanOverlapPct >= 20
                      ? 'text-[#B42318]'
                      : 'text-[#9E533B]'
                  }`}
                >
                  {activeRoomAnalysis.brahmasthanOverlapPct}%
                </div>
              </div>
              <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3">
                <div className="text-[11px] text-[#5A625E]">Mapped Furniture</div>
                <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                  {rawRoom ? (rawRoom as RoomEntity).furniture.length : 0} items
                </div>
              </div>
            </div>

            {/* Interactive Room Micro-Orientation Schematic */}
            {rawRoom && (
              <InteractiveRoomMicroSchematic
                room={rawRoom as RoomEntity}
                northAngleDeg={project.northAngleDeg}
                zone16={activeRoomAnalysis.direction16}
                onPatchRoom={patchRoom}
              />
            )}

            {/* Inline Quick Correction Controls including Doors & Windows */}
            {rawRoom && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3.5">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                    Room Classification ({Object.keys(ROOM_RULES).length} types)
                  </label>
                  <select
                    value={(rawRoom as RoomEntity).roomType}
                    onChange={(e) => void patchRoom({ roomType: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DDD2C6] rounded-md"
                  >
                    {Object.values(ROOM_RULES).map((rr) => (
                      <option key={rr.type} value={rr.type}>
                        {rr.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                    Headboard / Seat Wall
                  </label>
                  <select
                    value={(rawRoom as RoomEntity).bedHeadDirection || 'S'}
                    onChange={(e) =>
                      void patchRoom({ bedHeadDirection: e.target.value as Direction8 })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DDD2C6] rounded-md"
                  >
                    {DIRS_8.map((d) => (
                      <option key={d} value={d}>
                        {d} Wall
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                    Primary Door Wall
                  </label>
                  <select
                    value={(rawRoom as RoomEntity).doorWall || 'N'}
                    onChange={(e) =>
                      void patchRoom({ doorWall: e.target.value as 'N' | 'E' | 'S' | 'W' })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DDD2C6] rounded-md"
                  >
                    {(['N', 'E', 'S', 'W'] as const).map((w) => (
                      <option key={w} value={w}>
                        {w} Wall
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A625E] mb-1">
                    Daylight Windows
                  </label>
                  <div className="flex items-center gap-1">
                    {(['N', 'E', 'S', 'W'] as const).map((w) => {
                      const hasWin = ((rawRoom as RoomEntity).windowWalls || []).includes(w);
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() => toggleWindowWall(w)}
                          className={`flex-1 py-1.5 text-[11px] font-mono rounded border cursor-pointer ${
                            hasWin
                              ? 'bg-[#A64E35] text-white border-[#A64E35]'
                              : 'bg-white text-[#5A625E] border-[#DDD2C6]'
                          }`}
                        >
                          {w}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 20-Point Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                ['1. Ideal Directional Placement', activeRoomAnalysis.idealZones.join(' / ')],
                ['2. Actual Directional Placement', `${activeRoomAnalysis.direction16} (${activeRoomAnalysis.azimuthDeg}° True Azimuth)`],
                ['3. Door Position Guidance', activeRoomAnalysis.doorAnalysis],
                ['4. Window & Daylight Guidance', activeRoomAnalysis.windowAnalysis],
                ['5. Furniture Arrangement', activeRoomAnalysis.furnitureAnalysis],
                ['6. Bed / Cooking / Seating Orientation', activeRoomAnalysis.orientationAnalysis],
                ['7. Appliance & Fixture Placement', activeRoomAnalysis.applianceAnalysis],
                ['8. Storage & Heavy Massing', activeRoomAnalysis.storageAnalysis],
                ['9. Lighting Specification', activeRoomAnalysis.lightingRecommendation],
                ['10. Circulation & Ergonomics', activeRoomAnalysis.circulationNote],
                ['11. Brahmasthan Relationship', activeRoomAnalysis.brahmasthanRelationship],
                ['12. Recommended Final Arrangement', activeRoomAnalysis.recommendedArrangement],
              ].map(([title, body]) => (
                <div key={title} className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
                  <div className="font-semibold text-[#231C18] mb-1">{title}</div>
                  <p className="text-[#5A625E] leading-relaxed">{body}</p>
                </div>
              ))}
            </div>

            {/* Colour & Material Row with 1-Click Apply */}
            <div className="pt-3 border-t border-[#EAE0D5] grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#231C18]">
                    Recommended Zone Colour Palette
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleApplyRoomPalette()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A64E35] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <Palette className="w-3 h-3" />
                    Apply to Room
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeRoomAnalysis.colourRecommendation.map((c) => (
                    <div
                      key={c.hex}
                      className="flex items-center gap-2 px-2.5 py-1.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                    >
                      <span
                        className="w-4 h-4 rounded border border-black/10 shrink-0"
                        style={{ backgroundColor: c.hex }}
                      />
                      <div>
                        <div className="text-[11px] font-medium text-[#231C18]">{c.name}</div>
                        <div className="text-[10px] font-mono text-[#5A625E]">{c.hex}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-[#231C18] mb-2">
                  Recommended Architectural Materials
                </div>
                <div className="text-xs text-[#5A625E] leading-relaxed">
                  {activeRoomAnalysis.materialRecommendation.join(' · ')}
                </div>
              </div>
            </div>
            </div>
          </>
        ) : (
          <p className="p-6 text-xs text-[#5A625E]">No rooms mapped yet.</p>
        )}
      </div>
    </div>

    {/* Occupant & Family Personalized Vastu Mapping Deck */}
    <div className="atelier-card rounded-xl overflow-hidden">
      <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 border-b border-[#2E2520] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            Personalized Occupant &amp; Family Vastu Compatibility
          </div>
          <h3 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
            Room Allocation, Sleeping Head Axis &amp; Study / Work Facing Matrix
          </h3>
        </div>
        {(project.buildingData.occupants || []).length === 0 && (
          <button
            type="button"
            onClick={() => void handleSeedSampleOccupants()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Load Sample Family Profiles
          </button>
        )}
      </div>

      <div className="p-5 space-y-5 bg-white">
        {/* Inline Add Occupant Bar */}
        <form
          onSubmit={(e) => void handleAddOccupant(e)}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-3.5 bg-[#FBF7F2] border border-[#D8CBBF] rounded-xl"
        >
          <input
            type="text"
            placeholder="Occupant name..."
            value={newOccName}
            onChange={(e) => setNewOccName(e.target.value)}
            required
            className="px-3 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-lg focus:outline-none focus:border-[#A64E35]"
          />
          <select
            value={newOccRole}
            onChange={(e) => setNewOccRole(e.target.value as OccupantProfile['role'])}
            className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-lg"
          >
            <option value="head">Head of House</option>
            <option value="spouse">Spouse / Partner</option>
            <option value="child">Child / Student</option>
            <option value="elder">Senior / Elder</option>
            <option value="executive">Director / Executive</option>
            <option value="guest">Guest</option>
          </select>
          <input
            type="number"
            min={1920}
            max={2026}
            value={newOccBirthYear}
            onChange={(e) => setNewOccBirthYear(Number(e.target.value))}
            placeholder="Birth year"
            aria-label="Birth year"
            className="px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-[#D8CBBF] rounded-lg"
          />
          <select
            value={newOccFocus}
            onChange={(e) => setNewOccFocus(e.target.value as OccupantProfile['focus'])}
            className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-lg"
          >
            <option value="leadership">Leadership &amp; Wealth</option>
            <option value="sleep">Restorative Sleep</option>
            <option value="study">Academics &amp; Study</option>
            <option value="work">Career &amp; Work</option>
          </select>
          <select
            value={newOccRoomId}
            onChange={(e) => setNewOccRoomId(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-lg"
          >
            <option value="">Assign room...</option>
            {allProjectRooms.map((rm) => (
              <option key={rm.id} value={rm.id}>
                {rm.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#DF8565]" />
            Add Member
          </button>
        </form>

        {occupantMatches.length === 0 ? (
          <div className="p-6 text-center bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl text-xs text-[#5A625E]">
            Add household members or workplace executives above to calculate personalized room assignments, ideal sleeping headboard axes, and study/work desk facing directions.
          </div>
        ) : (
          <div className="space-y-4">
            {project.floors[0] && (
              <OccupantFloorMap
                floor={project.floors[0]}
                highlightedRoomId={
                  (occupantMatches.find((m) => m.occupantId === activeOccupantId) || occupantMatches[0])
                    ?.assignedRoomId
                }
                suggestedRoomId={
                  (occupantMatches.find((m) => m.occupantId === activeOccupantId) || occupantMatches[0])
                    ?.suggestedRoomId
                }
                occupantLabel={
                  (occupantMatches.find((m) => m.occupantId === activeOccupantId) || occupantMatches[0])
                    ?.name
                }
                onSelectRoom={(rid) => {
                  setSelectedId(rid);
                  onFocusRoom?.(rid);
                }}
              />
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {occupantMatches.map((match) => {
                const occProfile = (project.buildingData.occupants || []).find(
                  (o) => o.id === match.occupantId
                );
                const isActiveOcc =
                  (activeOccupantId || occupantMatches[0]?.occupantId) === match.occupantId;
                return (
                <div
                  key={match.occupantId}
                  onMouseEnter={() => setActiveOccupantId(match.occupantId)}
                  onClick={() => setActiveOccupantId(match.occupantId)}
                  className={`p-4 rounded-xl border space-y-3 transition-colors cursor-pointer ${
                    isActiveOcc
                      ? 'border-[#A64E35] bg-[#F5EBE4]/55'
                      : 'border-[#D8CBBF] bg-[#F7F2EC]'
                  }`}
                >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#1F1916]">
                        {match.name}
                      </span>
                      <span className="font-mono text-[10px] uppercase text-[#5A625E]">
                        {match.role}{occProfile?.birthYear ? ` · ${occProfile.birthYear}` : ''}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#9E533B] mt-0.5">
                      Personal Power Axes: {match.favorableDirections.join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        match.compatibilityScore >= 80
                          ? 'text-[#9E533B]'
                          : match.compatibilityScore >= 62
                            ? 'text-[#9E533B]'
                            : 'text-[#B42318]'
                      }`}
                    >
                      {match.compatibilityScore}/100
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteOccupant(match.occupantId)}
                      className="p-1 text-[#7A827E] hover:text-[#B42318] cursor-pointer"
                      title="Remove occupant"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-white border border-[#E6E0D3] rounded-lg px-2.5 py-2">
                    <div className="text-[10px] font-mono uppercase text-[#5A625E]">Sleep Head Axis</div>
                    <div className="font-semibold text-[#1F1916] mt-0.5">{match.recommendedHeadDirection}</div>
                  </div>
                  <div className="bg-white border border-[#E6E0D3] rounded-lg px-2.5 py-2">
                    <div className="text-[10px] font-mono uppercase text-[#5A625E]">Work / Study Facing</div>
                    <div className="font-semibold text-[#1F1916] mt-0.5">{match.recommendedWorkFacing}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 text-[11px] text-[#5A625E]">
                    <span>Assigned Room:</span>
                    <select
                      value={match.assignedRoomId || ''}
                      onChange={(e) =>
                        void handleAssignOccupantRoom(match.occupantId, e.target.value)
                      }
                      className="px-2 py-1 text-xs bg-white border border-[#D8CBBF] rounded-md text-[#1F1916]"
                    >
                      <option value="">Unassigned</option>
                      {allProjectRooms.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {match.suggestedRoomId &&
                    match.suggestedRoomId !== match.assignedRoomId && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleAssignOccupantRoom(
                            match.occupantId,
                            match.suggestedRoomId!
                          )
                        }
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Assign Ideal: {match.suggestedRoomName}
                      </button>
                    )}
                </div>

                <p className="text-[11px] text-[#3F4743] leading-relaxed border-t border-[#E6E0D3] pt-2">
                  {match.insight}
                </p>
                </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
    </div>
  );
};

/* ==========================================================================
   4. COMMERCIAL & HOSPITALITY SPECIALIZED VASTU MODULES
   ========================================================================== */
export const CommercialHospitalityView: React.FC<
  SpatialViewsProps & { mode: 'commercial' | 'hospitality' }
> = ({ project, analysis, onUpdateProject, onNavigate, onAskAi, onFocusRoom, mode }) => {
  const isHospitality = mode === 'hospitality';
  const [addedBanner, setAddedBanner] = useState<string | null>(null);
  const [targetFloorIdx, setTargetFloorIdx] = useState(0);
  const [confirmReplace, setConfirmReplace] = useState(false);

  useEffect(() => {
    setAddedBanner(null);
    setConfirmReplace(false);
    setTargetFloorIdx(0);
  }, [project.id, mode]);

  const safeFloorIdx = Math.min(targetFloorIdx, Math.max(0, project.floors.length - 1));

  const applySpecializedTemplate = async () => {
    setConfirmReplace(false);
    const template = createStarterProjectTemplate({
      ownerId: project.ownerId,
      name: project.name,
      category: mode,
      propertyType: isHospitality ? 'Fine-Dining Restaurant & BOH Kitchen' : 'Corporate Office Floor Plate',
      location: project.location,
      clientName: project.clientName,
      plotAreaSqFt: project.plotAreaSqFt,
      builtUpAreaSqFt: project.builtUpAreaSqFt,
      floorCount: 1,
      northAngleDeg: project.northAngleDeg,
      vastuSchool: project.vastuSchool,
    });
    await onUpdateProject({
      category: mode,
      propertyType: template.propertyType,
      floors: template.floors,
    });
    onNavigate('drawing_studio');
  };

  const commercialMatrix = [
    { roomType: 'reception', space: 'Main Entrance & Reception', ideal: 'N · NE · E', idealCoords: { x: 0.55, y: 0.04 }, rule: 'Receptionist faces North or East; clear sightline welcoming visitors.' },
    { roomType: 'director_cabin', space: "Director's / MD Cabin", ideal: 'SW', idealCoords: { x: 0.04, y: 0.62 }, rule: 'Solid South/West backdrop wall; leader faces North or East during decisions.' },
    { roomType: 'cash_accounts', space: 'Accounts, Treasury & Cash', ideal: 'N · SW', idealCoords: { x: 0.36, y: 0.04 }, rule: 'Safe anchored on South wall opening North (Kubera axis).' },
    { roomType: 'workstations', space: 'Workstations & Sales Team', ideal: 'NW · N · W', idealCoords: { x: 0.04, y: 0.06 }, rule: 'North/East desk orientation; sales & support in dynamic Air (NW) quadrant.' },
    { roomType: 'conference_room', space: 'Conference & Boardroom', ideal: 'NW · W', idealCoords: { x: 0.04, y: 0.34 }, rule: 'Chairperson seated on SW/West head facing East; entry in NE corner of room.' },
    { roomType: 'server_electrical', space: 'Server, UPS & Electrical', ideal: 'SE', idealCoords: { x: 0.72, y: 0.68 }, rule: 'Fire-rated thermal/electrical hub in Agneya (SE) with precision HVAC.' },
    { roomType: 'retail_showroom', space: 'Client Display / Showroom Floor', ideal: 'N · NE · E · NW', idealCoords: { x: 0.62, y: 0.25 }, rule: 'Hero showcase in N/NE/E daylight zone; heavy reserve inventory anchored in SW.' },
  ];

  const hospitalityMatrix = [
    { roomType: 'reception', space: 'Hotel Lobby / Restaurant Host', ideal: 'N · NE · E', idealCoords: { x: 0.55, y: 0.04 }, rule: 'Bright, unobstructed arrival threshold; water feature permissible in NE.' },
    { roomType: 'commercial_kitchen', space: 'Commercial Cooking Line & Tandoor', ideal: 'SE', idealCoords: { x: 0.66, y: 0.64 }, rule: 'Primary open flame, tandoor, and fryers in Southeast under code-compliant make-up air hood.' },
    { roomType: 'restaurant_seating', space: 'Dining Seating & Private Dining', ideal: 'W · N · E · NW', idealCoords: { x: 0.22, y: 0.12 }, rule: '1100mm service corridors; warm intimate 2700K pin lighting.' },
    { roomType: 'bar_lounge', space: 'Bar Lounge & Beverage Pass', ideal: 'NW · NNW', idealCoords: { x: 0.04, y: 0.06 }, rule: 'Social circulation zone with acoustic buffer from quiet dining/lobby.' },
    { roomType: 'banquet_hall', space: 'Banquet / Event Hall', ideal: 'N · E · NW · W', idealCoords: { x: 0.58, y: 0.26 }, rule: 'Stage placed on West or South side with direct service connection to SE kitchen.' },
    { roomType: 'hotel_suite', space: 'Guest Suite / Signature Keys', ideal: 'SW · S · W · NW', idealCoords: { x: 0.05, y: 0.62 }, rule: 'Bed headboard anchored to South/West solid wall; recessed foyer blocking corridor sightline.' },
    { roomType: 'spa_treatment', space: 'Spa / Ayurveda Wellness Room', ideal: 'NE · N · E · NW', idealCoords: { x: 0.7, y: 0.06 }, rule: 'Calm luminous Water/Air sector with acoustic vestibule and diffused natural light.' },
    { roomType: 'cash_accounts', space: 'Billing & Cash Counter', ideal: 'N · E', idealCoords: { x: 0.4, y: 0.04 }, rule: 'Cashier faces North/East with unobstructed visual oversight of dining floor.' },
  ];

  const rows = isHospitality ? hospitalityMatrix : commercialMatrix;

  const handleAddMissingSpace = async (row: (typeof rows)[number]) => {
    const targetFloor = project.floors[safeFloorIdx] || project.floors[0];
    if (!targetFloor) return;
    const fw = Math.max(24, targetFloor.widthFt || 48);
    const fh = Math.max(24, targetFloor.heightFt || 38);
    const rw = Math.round(Math.min(16, Math.max(10, fw * 0.24)));
    const rh = Math.round(Math.min(14, Math.max(9, fh * 0.24)));
    const x = Math.min(fw - rw, Math.max(0, Math.round(row.idealCoords.x * fw)));
    const y = Math.min(fh - rh, Math.max(0, Math.round(row.idealCoords.y * fh)));

    const newRoom: RoomEntity = {
      id: `rm_${row.roomType}_${Date.now()}`,
      name: row.space.split(' & ')[0],
      roomType: row.roomType,
      x,
      y,
      width: rw,
      height: rh,
      doorWall: 'N',
      windowWalls: ['N', 'E'],
      furniture: [],
    };
    const nextFloors = project.floors.map((fl, idx) =>
      idx === safeFloorIdx ? { ...fl, rooms: [...fl.rooms, newRoom] } : fl
    );
    await onUpdateProject({ floors: nextFloors });
    setAddedBanner(`Added "${newRoom.name}" to ${targetFloor.label} in its ideal directional sector.`);
  };

  return (
    <div className="space-y-6">
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
              {isHospitality
                ? 'Hotels · Resorts · Fine-Dining · Cafes · Banquets · Commercial Kitchens'
                : 'Corporate Offices · IT Campuses · Retail · Banks · Clinics · Factories'}
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-1">
              {isHospitality
                ? 'Hospitality & Commercial Kitchen Vastu Architecture'
                : 'Commercial, Workplace & Industrial Vastu Architecture'}
            </h2>
            <p className="text-xs text-[#A4B3AA] max-w-2xl mt-1 leading-relaxed">
              {isHospitality
                ? 'Integrates classical Agneya (SE) thermal kitchen planning with modern HACCP/FSSAI back-of-house flow, service pass ergonomics, bar acoustics, and guest circulation.'
                : 'Aligns leadership stability (SW), financial clarity (N), thermal/server safety (SE), and ergonomic daylight workstations with municipal fire & workplace standards.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {project.floors.length > 1 && (
              <select
                aria-label="Target floor for added spaces"
                value={safeFloorIdx}
                onChange={(e) => setTargetFloorIdx(Number(e.target.value))}
                className="px-2.5 py-2 text-xs font-mono text-[#F7F2EC] bg-[#28201C] border border-[#44342C] rounded-lg cursor-pointer"
              >
                {project.floors.map((fl, idx) => (
                  <option key={fl.id} value={idx}>
                    Target: {fl.label}
                  </option>
                ))}
              </select>
            )}
            {confirmReplace ? (
              <div className="inline-flex items-center gap-1.5 bg-[#2A1D12] border border-[#DF8565] px-2.5 py-1.5 rounded-lg text-xs">
                <span className="text-[#F7ECE4]">Replace current floor plan?</span>
                <button
                  type="button"
                  onClick={() => void applySpecializedTemplate()}
                  className="px-2 py-0.5 bg-[#C86446] text-[#161210] font-semibold rounded cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReplace(false)}
                  className="px-2 py-0.5 text-[#C6D1CA] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReplace(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
              >
                <Compass className="w-3.5 h-3.5" />
                Load {isHospitality ? 'Restaurant & BOH' : 'Corporate Office'} CAD Plan
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  isHospitality
                    ? 'Audit our hospitality layout for commercial kitchen BOH workflow (tandoor, cold store, dry store, dishwash), bar zone, cash counter, and dining circulation.'
                    : 'Optimise our commercial workplace layout for Director cabin, workstations, server room, accounts, and reception without structural demolition.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#DF8565]" />
              Run AI {isHospitality ? 'Hospitality' : 'Commercial'} Audit
            </button>
          </div>
        </div>
      </div>

      {addedBanner && (
        <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-xl px-4 py-3 text-xs text-[#8B3E28] flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {addedBanner}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('drawing_studio')}
            className="text-xs font-semibold text-[#A64E35] underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            Open in CAD Studio
          </button>
        </div>
      )}

      {/* Interactive Live Floor Zoning Overlay for Commercial & Hospitality */}
      {project.floors[safeFloorIdx] && (
        <CommercialHospitalityOverlayDiagram
          mode={mode}
          floor={project.floors[safeFloorIdx]}
          analysis={analysis}
          northAngleDeg={project.northAngleDeg}
          onAddSpace={(roomType) => {
            const matchRow = rows.find((r) => r.roomType === roomType);
            if (matchRow) void handleAddMissingSpace(matchRow);
          }}
          onInspectRoom={(roomId) => {
            if (onFocusRoom) {
              onFocusRoom(roomId, 'drawing_studio');
            } else {
              onNavigate('drawing_studio');
            }
          }}
        />
      )}

      {/* Live Project Conformance + Specialized Zoning Matrix */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EAE0D5] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18]">
              {isHospitality
                ? 'Live Hospitality Conformance & FOH/BOH Zoning Matrix'
                : 'Live Commercial Conformance & Enterprise Zoning Matrix'}
            </h3>
            <p className="text-xs text-[#5A625E] mt-0.5">
              Cross-checks your active project ({project.name}) against critical {mode} Vastu requirements.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#A64E35]">
            {
              rows.filter((r) =>
                analysis.roomAnalyses.some((ra) => ra.roomType === r.roomType)
              ).length
            }
            /{rows.length} Core Spaces Mapped
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DDD2C6] bg-[#F7F2EC] text-[#5A625E]">
                <th className="py-3 px-6 font-medium">Functional Space</th>
                <th className="py-3 px-4 font-medium">Ideal Zone</th>
                <th className="py-3 px-4 font-medium">Active Project Status</th>
                <th className="py-3 px-6 font-medium">Architectural &amp; Operational Guidance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0D5]">
              {rows.map((row) => {
                const matched = analysis.roomAnalyses.find((ra) => ra.roomType === row.roomType);
                return (
                  <tr key={row.space} className="hover:bg-[#F7F2EC]">
                    <td className="py-3.5 px-6 font-medium text-[#231C18]">{row.space}</td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-[#A64E35] whitespace-nowrap">
                      {row.ideal}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {matched ? (
                        <div className="font-mono tabular-nums text-[11px]">
                          <span
                            className={
                              matched.status === 'optimal'
                                ? 'text-[#9E533B] font-semibold'
                                : matched.status === 'critical'
                                  ? 'text-[#B42318] font-semibold'
                                  : 'text-[#8A4710] font-semibold'
                            }
                          >
                            {matched.direction16} · {matched.score}/100
                          </span>
                          <div className="text-[10px] text-[#5A625E] font-sans">
                            {matched.roomName}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleAddMissingSpace(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3 h-3" />
                          Add to Plan
                        </button>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-[#5A625E] leading-relaxed">{row.rule}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Hospitality BOH Micro-Zone Diagram when in Hospitality Mode */}
      {isHospitality && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Commercial Kitchen 9-Zone BOH Flow Diagram (HACCP + Vastu)
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Interactive directional sequence: NE Potable Prep → E Chopping → SE Flame/Tandoor → N Plating Pass → West/North Dining.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
              Click any zone to add/inspect BOH space
            </span>
          </div>

          {/* Directional HACCP Flow Strip */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono bg-[#FBF7F2] border border-[#D8CBBF] rounded-lg px-3.5 py-2 text-[#A64E35]">
            <span>1. NE Clean Water</span>
            <span className="text-[#9E533B]">→</span>
            <span>2. E Veg Prep</span>
            <span className="text-[#9E533B]">→</span>
            <span className="font-semibold text-[#C2410C]">3. SE Flame &amp; Tandoor</span>
            <span className="text-[#9E533B]">→</span>
            <span>4. N Expo Pass</span>
            <span className="text-[#9E533B]">→</span>
            <span>5. NW Dishwash Return</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-3xl">
            {[
              { z: 'NW', title: 'Cold Store & Dishwash', sub: 'Chillers · Pot Wash · Grease Trap', bg: '#EFF4F6', roomType: 'bar_lounge' },
              { z: 'N', title: 'Service Pass & Plating', sub: 'Expo Counter · Waiter Pick-Up', bg: '#F5EBE4', roomType: 'cash_accounts' },
              { z: 'NE', title: 'Potable Water & Veg Wash', sub: 'Filtered Water · Clean Prep Sink', bg: '#EDF5F3', roomType: 'reception' },
              { z: 'W', title: 'Bakery & Beverage Prep', sub: 'Pastry Table · Coffee/Bar Prep', bg: '#F5F4EF', roomType: 'restaurant_seating' },
              { z: 'CENTER', title: 'Open Chef Circulation', sub: 'Clear 1.5m Work Aisle (Brahmasthan)', bg: '#F7EFE8', roomType: null },
              { z: 'E', title: 'Fresh Chopping & Mise en Place', sub: 'Morning-lit Veg Prep Counters', bg: '#F3F6EF', roomType: 'banquet_hall' },
              { z: 'SW', title: 'Dry Bulk & Equipment Store', sub: 'Heavy Grain Sacks · Gas Manifold Exterior', bg: '#F4EFE6', roomType: 'hotel_suite' },
              { z: 'S', title: 'Heavy Equipment & Ovens', sub: 'Combi Ovens · Salamanders', bg: '#F7EFEA', roomType: 'commercial_kitchen' },
              { z: 'SE', title: 'Primary Cooking Line & Tandoor', sub: 'Burners · Fryers · Make-Up Air Hood', bg: '#FBEFE8', roomType: 'commercial_kitchen' },
            ].map((cell) => {
              const matched = cell.roomType
                ? analysis.roomAnalyses.find((ra) => ra.roomType === cell.roomType)
                : undefined;
              return (
                <button
                  key={cell.z}
                  type="button"
                  onClick={() => {
                    if (matched && onFocusRoom) {
                      onFocusRoom(matched.roomId, 'drawing_studio');
                    } else if (cell.roomType) {
                      const targetRow = rows.find((r) => r.roomType === cell.roomType);
                      if (targetRow) void handleAddMissingSpace(targetRow);
                    }
                  }}
                  style={{ backgroundColor: cell.bg }}
                  className="p-3.5 rounded-lg border border-[#DDD2C6] hover:border-[#A64E35] text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-[#A64E35]">
                    <span>{cell.z}</span>
                    {matched ? (
                      <span className="text-[10px] text-[#9E533B]">{matched.score}/100</span>
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-[#9E533B]" />
                    )}
                  </div>
                  <div className="text-xs font-semibold text-[#231C18] mt-1">{cell.title}</div>
                  <div className="text-[11px] text-[#5A625E] mt-0.5 leading-snug">{cell.sub}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
