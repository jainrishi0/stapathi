import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Droplets,
  Flame,
  Layers,
  Plus,
  Sparkles,
  Sun,
  Wind,
  Zap,
} from 'lucide-react';
import {
  Direction8,
  FloorPlan,
  ProjectAnalysisReport,
  RoomEntity,
  VastuProject,
} from '../types/vastu';
import { getFloorBounds } from '../engine/geometryEngine';

const DIRS_8: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/* Coordinates on a 320x320 compass plot diagram for the 8 outer perimeter sectors */
const SECTOR_COORDS_320: Record<
  Direction8,
  { cx: number; cy: number; x: number; y: number; w: number; h: number; label: string }
> = {
  NW: { cx: 56, cy: 56, x: 18, y: 18, w: 76, h: 76, label: 'NW' },
  N: { cx: 160, cy: 56, x: 100, y: 18, w: 120, h: 76, label: 'N' },
  NE: { cx: 264, cy: 56, x: 226, y: 18, w: 76, h: 76, label: 'NE' },
  W: { cx: 56, cy: 160, x: 18, y: 100, w: 76, h: 120, label: 'W' },
  CENTER: { cx: 160, cy: 160, x: 100, y: 100, w: 120, h: 120, label: 'CORE' },
  E: { cx: 264, cy: 160, x: 226, y: 100, w: 76, h: 120, label: 'E' },
  SW: { cx: 56, cy: 264, x: 18, y: 226, w: 76, h: 76, label: 'SW' },
  S: { cx: 160, cy: 264, x: 100, y: 226, w: 120, h: 76, label: 'S' },
  SE: { cx: 264, cy: 264, x: 226, y: 226, w: 76, h: 76, label: 'SE' },
};

/* ============================================================================
   1. INTERACTIVE SITE PLOT & UTILITIES BLUEPRINT CANVAS (LIVE AUTO-APPLY)
   ============================================================================ */
type SiteUtilityTool = 'borewellZone' | 'septicTankZone' | 'overheadTankZone' | 'slopeDirection';

const SITE_TOOL_META: Record<
  SiteUtilityTool,
  {
    label: string;
    short: string;
    color: string;
    ideal: Direction8[];
    avoid: Direction8[];
  }
> = {
  borewellZone: {
    label: 'Borewell / Sump',
    short: 'WATER',
    color: '#0D7490',
    ideal: ['NE', 'N', 'E'],
    avoid: ['SW', 'SE', 'S'],
  },
  septicTankZone: {
    label: 'Septic / STP',
    short: 'SEPTIC',
    color: '#9A6324',
    ideal: ['NW', 'W', 'N'],
    avoid: ['NE', 'SW', 'SE'],
  },
  overheadTankZone: {
    label: 'Overhead Tank',
    short: 'TANK',
    color: '#A64E35',
    ideal: ['SW', 'W', 'S'],
    avoid: ['NE', 'N', 'E'],
  },
  slopeDirection: {
    label: 'Drainage Slope',
    short: 'SLOPE',
    color: '#9E533B',
    ideal: ['NE', 'N', 'E'],
    avoid: ['SW', 'S', 'W'],
  },
};

function getPlotBoundaryPath(shape: VastuProject['siteData']['plotShape']): string {
  switch (shape) {
    case 'square':
      return 'M 44 44 L 276 44 L 276 276 L 44 276 Z';
    case 'l_shape':
      return 'M 28 36 L 214 36 L 214 148 L 292 148 L 292 286 L 28 286 Z';
    case 'trapezoid':
      return 'M 52 36 L 268 36 L 296 286 L 24 286 Z';
    case 'corner_cut_ne':
      return 'M 28 36 L 210 36 L 292 118 L 292 286 L 28 286 Z';
    case 'corner_cut_sw':
      return 'M 28 36 L 292 36 L 292 286 L 110 286 L 28 204 Z';
    case 'irregular':
      return 'M 38 42 L 266 28 L 294 176 L 256 288 L 42 276 L 24 146 Z';
    default:
      return 'M 26 42 L 294 42 L 294 278 L 26 278 Z';
  }
}

export const InteractiveSiteUtilitiesDiagram: React.FC<{
  project: VastuProject;
  onUpdateSite: (patch: Partial<VastuProject['siteData']>) => void;
}> = ({ project, onUpdateSite }) => {
  const [activeTool, setActiveTool] = useState<SiteUtilityTool>('borewellZone');
  const [liveNote, setLiveNote] = useState<string | null>(null);

  const site = project.siteData;
  const toolMeta = SITE_TOOL_META[activeTool];

  const handleSectorClick = (dir: Direction8) => {
    const patch: Partial<VastuProject['siteData']> = {
      [activeTool]: dir,
    };
    onUpdateSite(patch);
    setLiveNote(`Live synced ${toolMeta.label} → ${dir} sector (2D & 3D updated)`);
  };

  const handleApplyOptimalUtilities = () => {
    onUpdateSite({
      borewellZone: 'NE',
      septicTankZone: 'NW',
      overheadTankZone: 'SW',
      slopeDirection: 'NE',
    });
    setLiveNote('Applied ideal utilities: Borewell NE · Septic NW · Tank SW · Slope NE');
  };

  const slopeTarget =
    site.slopeDirection !== 'flat' && SECTOR_COORDS_320[site.slopeDirection]
      ? SECTOR_COORDS_320[site.slopeDirection]
      : null;

  const pins: Array<{
    key: SiteUtilityTool;
    zone: Direction8 | 'none' | 'flat';
    badge: string;
    color: string;
    offset: { dx: number; dy: number };
  }> = [
    { key: 'borewellZone', zone: site.borewellZone, badge: 'WTR', color: '#0D7490', offset: { dx: -16, dy: -12 } },
    { key: 'septicTankZone', zone: site.septicTankZone, badge: 'STP', color: '#9A6324', offset: { dx: 16, dy: -12 } },
    { key: 'overheadTankZone', zone: site.overheadTankZone, badge: 'TNK', color: '#A64E35', offset: { dx: 0, dy: 16 } },
  ];

  return (
    <div className="bg-[#FBF7F2] border border-[#DDD2C6] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
            Interactive Plot Utilities Canvas · Live Auto-Apply
          </div>
          <div className="text-xs font-semibold text-[#231C18] mt-0.5">
            Select a utility &amp; click any compass sector to place live
          </div>
        </div>
        <button
          type="button"
          onClick={handleApplyOptimalUtilities}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3 h-3" />
          Apply Ideal Utilities
        </button>
      </div>

      {/* Placement Mode Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(SITE_TOOL_META) as SiteUtilityTool[]).map((toolKey) => {
          const meta = SITE_TOOL_META[toolKey];
          const isSel = activeTool === toolKey;
          const currentVal = site[toolKey];
          return (
            <button
              key={toolKey}
              type="button"
              onClick={() => setActiveTool(toolKey)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isSel
                  ? 'bg-[#A64E35] text-[#F7F2EC] border-[#A64E35]'
                  : 'bg-white text-[#3F4743] border-[#DDD2C6] hover:border-[#9E533B]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: isSel ? '#DF8565' : meta.color }}
              />
              <span>{meta.label}</span>
              <span className={`font-mono text-[10px] ${isSel ? 'text-[#DF8565]' : 'text-[#5A625E]'}`}>
                ({String(currentVal).toUpperCase()})
              </span>
            </button>
          );
        })}
      </div>

      {/* SVG Plot Blueprint */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-7 flex justify-center bg-white border border-[#DDD2C6] rounded-xl p-2">
          <svg
            viewBox="0 0 320 320"
            className="w-full max-w-[300px] h-auto select-none"
            role="img"
            aria-label="Interactive site plot geometry and utilities placement canvas"
          >
            <defs>
              <marker
                id="siteSlopeArrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#9E533B" />
              </marker>
            </defs>

            {/* True Plot Shape Silhouette */}
            <path
              d={getPlotBoundaryPath(site.plotShape)}
              fill="#F7F2EC"
              stroke="#8B918C"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />

            {/* Clickable 8 Compass Sectors */}
            {DIRS_8.map((dir) => {
              const s = SECTOR_COORDS_320[dir];
              const isIdeal = toolMeta.ideal.includes(dir);
              const isAvoid = toolMeta.avoid.includes(dir);
              const isActiveSector = site[activeTool] === dir;
              const fill = isActiveSector
                ? '#A64E35'
                : isIdeal
                  ? '#EBF5EF'
                  : isAvoid
                    ? '#FCEEEB'
                    : '#F7F5EE';
              const stroke = isActiveSector
                ? '#8B3E28'
                : isIdeal
                  ? '#6CA887'
                  : isAvoid
                    ? '#D98E86'
                    : '#DCD7C9';

              return (
                <g
                  key={dir}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSectorClick(dir)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSectorClick(dir);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={s.x}
                    y={s.y}
                    width={s.w}
                    height={s.h}
                    rx={6}
                    fill={fill}
                    fillOpacity={isActiveSector ? 0.92 : 0.85}
                    stroke={stroke}
                    strokeWidth={isActiveSector ? 2 : 1}
                  />
                  <text
                    x={s.x + 8}
                    y={s.y + 15}
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill={isActiveSector ? '#DF8565' : isIdeal ? '#8B3E28' : isAvoid ? '#8E1B12' : '#5A625E'}
                  >
                    {dir}
                  </text>
                  {isIdeal && !isActiveSector && (
                    <text
                      x={s.x + s.w - 7}
                      y={s.y + 14}
                      textAnchor="end"
                      fontSize="7.5"
                      fontFamily="ui-monospace, monospace"
                      fill="#9E533B"
                    >
                      IDEAL
                    </text>
                  )}
                </g>
              );
            })}

            {/* Center Building Envelope Footprint */}
            <rect
              x="104"
              y="104"
              width="112"
              height="112"
              rx="6"
              fill="#FFFFFF"
              stroke="#A64E35"
              strokeWidth="1.4"
            />
            <text
              x="160"
              y="153"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              fill="#A64E35"
            >
              BUILDING
            </text>
            <text
              x="160"
              y="167"
              textAnchor="middle"
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
              fill="#5A625E"
            >
              N {project.northAngleDeg}° · {site.plotShape.replace(/_/g, ' ')}
            </text>

            {/* Stormwater Slope Flow Arrow */}
            {slopeTarget && (
              <line
                x1="160"
                y1="160"
                x2={160 + (slopeTarget.cx - 160) * 0.72}
                y2={160 + (slopeTarget.cy - 160) * 0.72}
                stroke="#9E533B"
                strokeWidth="2.2"
                strokeDasharray="4 3"
                markerEnd="url(#siteSlopeArrow)"
                pointerEvents="none"
              />
            )}

            {/* Placed Utility Pins */}
            {pins.map((pin) => {
              if (pin.zone === 'none' || pin.zone === 'flat' || !SECTOR_COORDS_320[pin.zone]) {
                return null;
              }
              const s = SECTOR_COORDS_320[pin.zone];
              const px = s.cx + pin.offset.dx;
              const py = s.cy + pin.offset.dy;
              const isAvoid = SITE_TOOL_META[pin.key].avoid.includes(pin.zone);
              return (
                <g key={pin.key} pointerEvents="none">
                  <rect
                    x={px - 17}
                    y={py - 9}
                    width={34}
                    height={18}
                    rx={4}
                    fill={isAvoid ? '#B42318' : pin.color}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                  <text
                    x={px}
                    y={py + 3}
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#FFFFFF"
                  >
                    {pin.badge}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="md:col-span-5 space-y-2.5 text-xs">
          <div className="bg-white border border-[#DDD2C6] rounded-lg p-3 space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
              Active Tool Guidance
            </div>
            <div className="font-semibold text-[#231C18]">{toolMeta.label}</div>
            <div className="text-[11px] text-[#8B3E28]">
              Ideal sectors: <span className="font-mono font-semibold">{toolMeta.ideal.join(' · ')}</span>
            </div>
            <div className="text-[11px] text-[#8E1B12]">
              Avoid sectors: <span className="font-mono font-semibold">{toolMeta.avoid.join(' · ')}</span>
            </div>
          </div>

          <div className="bg-white border border-[#DDD2C6] rounded-lg p-3 space-y-1.5 text-[11px]">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
              Live Utility Telemetry
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A625E]">Borewell / Sump</span>
              <span className="font-mono font-semibold text-[#231C18]">{site.borewellZone.toUpperCase()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A625E]">Septic / STP</span>
              <span className="font-mono font-semibold text-[#231C18]">{site.septicTankZone.toUpperCase()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A625E]">Overhead Tank</span>
              <span className="font-mono font-semibold text-[#231C18]">{site.overheadTankZone.toUpperCase()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A625E]">Drainage Slope</span>
              <span className="font-mono font-semibold text-[#231C18]">{site.slopeDirection.toUpperCase()}</span>
            </div>
          </div>

          {liveNote && (
            <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3 py-2 text-[11px] text-[#8B3E28] flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{liveNote}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   2. INTERACTIVE BUILDING CORE PLACEMENT WHEEL (LIVE AUTO-APPLY)
   ============================================================================ */
type BuildingCoreTool =
  | 'staircaseDirection'
  | 'liftDirection'
  | 'electricalPanelZone'
  | 'plumbingShaftZone'
  | 'parkingZone';

const BUILDING_CORE_META: Record<
  BuildingCoreTool,
  { label: string; short: string; color: string; ideal: Direction8[]; avoid: Direction8[] }
> = {
  staircaseDirection: {
    label: 'Staircase',
    short: 'STAIR',
    color: '#A64E35',
    ideal: ['SW', 'S', 'W'],
    avoid: ['NE', 'CENTER'],
  },
  liftDirection: {
    label: 'Lift Shaft',
    short: 'LIFT',
    color: '#4B5563',
    ideal: ['SW', 'S', 'W', 'NW'],
    avoid: ['NE'],
  },
  electricalPanelZone: {
    label: 'Electrical / Panel',
    short: 'ELEC',
    color: '#B45309',
    ideal: ['SE', 'NW'],
    avoid: ['NE', 'SW'],
  },
  plumbingShaftZone: {
    label: 'Plumbing Shaft',
    short: 'PLMB',
    color: '#0D7490',
    ideal: ['NW', 'W', 'N'],
    avoid: ['NE', 'SW'],
  },
  parkingZone: {
    label: 'Vehicular Parking',
    short: 'PARK',
    color: '#6E531F',
    ideal: ['NW', 'SE', 'N'],
    avoid: ['SW', 'NE'],
  },
};

export const InteractiveBuildingCoreWheel: React.FC<{
  project: VastuProject;
  onUpdateBuilding: (patch: Partial<VastuProject['buildingData']>) => void;
}> = ({ project, onUpdateBuilding }) => {
  const [activeTool, setActiveTool] = useState<BuildingCoreTool>('staircaseDirection');
  const [liveNote, setLiveNote] = useState<string | null>(null);
  const bldg = project.buildingData;
  const meta = BUILDING_CORE_META[activeTool];

  const handleSectorClick = (dir: Direction8) => {
    onUpdateBuilding({ [activeTool]: dir });
    setLiveNote(`Moved ${meta.label} → ${dir} sector (live synced to 2D/3D)`);
  };

  const handleApplyIdealCores = () => {
    onUpdateBuilding({
      staircaseDirection: 'SW',
      staircaseRotation: 'clockwise',
      electricalPanelZone: 'SE',
      plumbingShaftZone: 'NW',
      parkingZone: 'NW',
      roofSlopeDirection: 'NE',
      compoundWallHeavierOn: 'S_W',
      brahmasthanOpen: true,
    });
    setLiveNote('Applied ideal vertical cores & massing across all systems.');
  };

  const markers: Array<{
    key: BuildingCoreTool;
    zone: Direction8 | 'none';
    badge: string;
    color: string;
    dx: number;
    dy: number;
  }> = [
    { key: 'staircaseDirection', zone: bldg.staircaseDirection, badge: 'STR', color: '#A64E35', dx: -16, dy: -12 },
    { key: 'liftDirection', zone: bldg.liftDirection, badge: 'LFT', color: '#4B5563', dx: 16, dy: -12 },
    { key: 'electricalPanelZone', zone: bldg.electricalPanelZone, badge: 'ELC', color: '#B45309', dx: -16, dy: 14 },
    { key: 'plumbingShaftZone', zone: bldg.plumbingShaftZone, badge: 'PLM', color: '#0D7490', dx: 16, dy: 14 },
    { key: 'parkingZone', zone: bldg.parkingZone, badge: 'PRK', color: '#6E531F', dx: 0, dy: 0 },
  ];

  return (
    <div className="bg-[#FBF7F2] border border-[#DDD2C6] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
            Interactive Core Placement Plan · Live Auto-Apply
          </div>
          <div className="text-xs font-semibold text-[#231C18] mt-0.5">
            Click any compass sector to reposition structural &amp; MEP cores
          </div>
        </div>
        <button
          type="button"
          onClick={handleApplyIdealCores}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3 h-3" />
          Apply Ideal Cores
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(BUILDING_CORE_META) as BuildingCoreTool[]).map((toolKey) => {
          const m = BUILDING_CORE_META[toolKey];
          const isSel = activeTool === toolKey;
          return (
            <button
              key={toolKey}
              type="button"
              onClick={() => setActiveTool(toolKey)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border cursor-pointer whitespace-nowrap shrink-0 ${
                isSel
                  ? 'bg-[#A64E35] text-[#F7F2EC] border-[#A64E35]'
                  : 'bg-white text-[#3F4743] border-[#DDD2C6] hover:border-[#9E533B]'
              }`}
            >
              <span>{m.label}</span>
              <span className={`font-mono text-[10px] ${isSel ? 'text-[#DF8565]' : 'text-[#5A625E]'}`}>
                ({String(bldg[toolKey]).toUpperCase()})
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-2 shrink-0">
          <svg
            viewBox="0 0 320 320"
            className="w-[240px] sm:w-[250px] h-auto select-none"
            role="img"
            aria-label="Interactive building vertical core placement wheel"
          >
            {DIRS_8.map((dir) => {
              const s = SECTOR_COORDS_320[dir];
              const isIdeal = meta.ideal.includes(dir);
              const isAvoid = meta.avoid.includes(dir);
              const isActive = bldg[activeTool] === dir;
              return (
                <g
                  key={dir}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSectorClick(dir)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSectorClick(dir);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={s.x}
                    y={s.y}
                    width={s.w}
                    height={s.h}
                    rx={6}
                    fill={
                      isActive
                        ? '#A64E35'
                        : isIdeal
                          ? '#EBF5EF'
                          : isAvoid
                            ? '#FCEEEB'
                            : '#F7F5EE'
                    }
                    stroke={
                      isActive
                        ? '#8B3E28'
                        : isIdeal
                          ? '#6CA887'
                          : isAvoid
                            ? '#D98E86'
                            : '#DCD7C9'
                    }
                    strokeWidth={isActive ? 2 : 1}
                  />
                  <text
                    x={s.x + 8}
                    y={s.y + 15}
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill={isActive ? '#DF8565' : isIdeal ? '#8B3E28' : isAvoid ? '#8E1B12' : '#5A625E'}
                  >
                    {dir}
                  </text>
                </g>
              );
            })}

            {/* Interactive Brahmasthan Center */}
            <g
              role="button"
              tabIndex={0}
              onClick={() => {
                onUpdateBuilding({ brahmasthanOpen: !bldg.brahmasthanOpen });
                setLiveNote(
                  !bldg.brahmasthanOpen
                    ? 'Opened central Brahmasthan skylight core.'
                    : 'Marked central Brahmasthan core as enclosed.'
                );
              }}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x="104"
                y="104"
                width="112"
                height="112"
                rx="8"
                fill={bldg.brahmasthanOpen ? '#F5EBE4' : '#FCEBE9'}
                stroke={bldg.brahmasthanOpen ? '#9E533B' : '#B42318'}
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <text
                x="160"
                y="153"
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
                fill={bldg.brahmasthanOpen ? '#8B3E28' : '#8E1B12'}
              >
                BRAHMASTHAN
              </text>
              <text
                x="160"
                y="168"
                textAnchor="middle"
                fontSize="8.5"
                fontFamily="ui-monospace, monospace"
                fill="#5A625E"
              >
                {bldg.brahmasthanOpen ? 'OPEN · CLICK' : 'CLOSED · CLICK'}
              </text>
            </g>

            {markers.map((m) => {
              if (m.zone === 'none' || !SECTOR_COORDS_320[m.zone]) return null;
              const s = SECTOR_COORDS_320[m.zone];
              const mx = s.cx + m.dx;
              const my = s.cy + m.dy;
              const isAvoid = BUILDING_CORE_META[m.key].avoid.includes(m.zone);
              return (
                <g key={m.key} pointerEvents="none">
                  <rect
                    x={mx - 15}
                    y={my - 8}
                    width={30}
                    height={16}
                    rx={3}
                    fill={isAvoid ? '#B42318' : m.color}
                    stroke="#FFFFFF"
                    strokeWidth="1"
                  />
                  <text
                    x={mx}
                    y={my + 2.8}
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#FFFFFF"
                  >
                    {m.badge}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex-1 space-y-2.5 text-xs w-full">
          <div className="bg-white border border-[#DDD2C6] rounded-lg p-3 space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
              {meta.label} Zoning Rule
            </div>
            <div className="text-[11px] text-[#8B3E28]">
              Recommended: <span className="font-mono font-semibold">{meta.ideal.join(' · ')}</span>
            </div>
            <div className="text-[11px] text-[#8E1B12]">
              Avoid: <span className="font-mono font-semibold">{meta.avoid.join(' · ')}</span>
            </div>
            <p className="text-[11px] text-[#5A625E] pt-1">
              Click the center box to toggle Brahmasthan sky-lit openness live.
            </p>
          </div>
          {liveNote && (
            <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg px-3 py-2 text-[11px] text-[#8B3E28] flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{liveNote}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   3. INTERACTIVE ROOM MICRO-ORIENTATION SCHEMATIC (CLICK WALLS & ROTATE AXIS)
   ============================================================================ */
export const InteractiveRoomMicroSchematic: React.FC<{
  room: RoomEntity;
  northAngleDeg: number;
  zone16: string;
  onPatchRoom: (patch: Partial<RoomEntity>, msg?: string) => Promise<void>;
}> = ({ room, northAngleDeg, zone16, onPatchRoom }) => {
  const isKitchen = ['kitchen', 'commercial_kitchen'].includes(room.roomType);
  const isBedroom = ['master_bedroom', 'bedroom', 'kids_room', 'guest_bedroom', 'hotel_suite'].includes(
    room.roomType
  );
  const currentAxis: Direction8 = isKitchen
    ? room.cookingFacingDirection || 'E'
    : isBedroom
      ? room.bedHeadDirection || 'S'
      : room.seatingFacingDirection || 'E';

  const axisLabel = isKitchen
    ? 'Cooking Face'
    : isBedroom
      ? 'Headboard Wall'
      : 'Seating Facing';

  const idealAxes: Direction8[] = isKitchen
    ? ['E', 'N']
    : isBedroom
      ? ['S', 'E', 'W']
      : ['N', 'E', 'NE'];

  const handleToggleWindow = (wall: 'N' | 'E' | 'S' | 'W') => {
    const curr = room.windowWalls || [];
    const next = curr.includes(wall) ? curr.filter((w) => w !== wall) : [...curr, wall];
    void onPatchRoom(
      { windowWalls: next },
      `${next.includes(wall) ? 'Added' : 'Removed'} ${wall}-wall daylight window on ${room.name}.`
    );
  };

  const handleSetDoor = (wall: 'N' | 'E' | 'S' | 'W') => {
    void onPatchRoom({ doorWall: wall }, `Moved primary entry door to ${wall} wall.`);
  };

  const handleSetAxis = (dir: Direction8) => {
    const patch: Partial<RoomEntity> = isKitchen
      ? { cookingFacingDirection: dir }
      : isBedroom
        ? { bedHeadDirection: dir }
        : { seatingFacingDirection: dir };
    void onPatchRoom(patch, `Updated ${axisLabel} → ${dir} (live synced to 2D & 3D).`);
  };

  const axisAngles: Record<Direction8, number> = {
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
  const deg = axisAngles[currentAxis] ?? 90;
  const isAxisIdeal = idealAxes.includes(currentAxis);

  const windows = room.windowWalls || [];
  const doorWall = room.doorWall || 'N';

  return (
    <div className="bg-[#FBF7F2] border border-[#DDD2C6] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
            Interactive Room Micro-Orientation Schematic · Live Auto-Apply
          </div>
          <div className="text-xs font-semibold text-[#231C18] mt-0.5">
            Click wall bands to toggle daylight windows · Click compass points to rotate {axisLabel.toLowerCase()}
          </div>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#A64E35]">
          {room.width}×{room.height} ft · Zone {zone16}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-6 flex justify-center bg-white border border-[#DDD2C6] rounded-xl p-3">
          <svg
            viewBox="0 0 260 220"
            className="w-full max-w-[260px] h-auto select-none"
            role="img"
            aria-label={`Interactive orientation schematic for ${room.name}`}
          >
            {/* Room Interior Envelope */}
            <rect
              x="44"
              y="34"
              width="172"
              height="152"
              rx="6"
              fill={room.wallColourHex || '#FBF7F2'}
              fillOpacity="0.45"
              stroke="#A64E35"
              strokeWidth="2"
            />

            {/* Clickable 4 Wall Window Strips (N, E, S, W) */}
            {(
              [
                { w: 'N' as const, x: 76, y: 27, width: 108, height: 14, lx: 130, ly: 19 },
                { w: 'S' as const, x: 76, y: 179, width: 108, height: 14, lx: 130, ly: 209 },
                { w: 'W' as const, x: 37, y: 62, width: 14, height: 96, lx: 22, ly: 113 },
                { w: 'E' as const, x: 209, y: 62, width: 14, height: 96, lx: 238, ly: 113 },
              ] as const
            ).map((edge) => {
              const hasWin = windows.includes(edge.w);
              const hasDoor = doorWall === edge.w;
              return (
                <g key={edge.w}>
                  <g
                    role="button"
                    tabIndex={0}
                    onClick={() => handleToggleWindow(edge.w)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleToggleWindow(edge.w);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <rect
                      x={edge.x}
                      y={edge.y}
                      width={edge.width}
                      height={edge.height}
                      rx={3}
                      fill={hasWin ? '#0D7490' : '#EAE0D5'}
                      stroke={hasWin ? '#084E61' : '#C8C1B2'}
                      strokeWidth="1.2"
                    />
                  </g>
                  <text
                    x={edge.lx}
                    y={edge.ly}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill={hasWin ? '#0D7490' : '#5A625E'}
                  >
                    {edge.w}
                    {hasDoor ? '·D' : ''}
                  </text>
                </g>
              );
            })}

            {/* Central Axis Dial & Direction Arrow */}
            <circle
              cx="130"
              cy="110"
              r="42"
              fill="#FFFFFF"
              fillOpacity="0.92"
              stroke={isAxisIdeal ? '#9E533B' : '#B4690E'}
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <g transform={`translate(130,110) rotate(${deg})`}>
              <line
                x1="0"
                y1="16"
                x2="0"
                y2="-24"
                stroke={isAxisIdeal ? '#A64E35' : '#B42318'}
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <polygon
                points="0,-32 7,-18 -7,-18"
                fill={isAxisIdeal ? '#A64E35' : '#B42318'}
              />
            </g>
            <text
              x="130"
              y="113"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              fill="#231C18"
            >
              {currentAxis}
            </text>

            {/* Mini True North Indicator */}
            <g transform={`translate(238,24) rotate(${northAngleDeg})`}>
              <circle cx="0" cy="0" r="12" fill="#161210" />
              <polygon points="0,-9 3.5,2 0,0 -3.5,2" fill="#DF8565" />
            </g>
          </svg>
        </div>

        <div className="md:col-span-6 space-y-3 text-xs">
          <div>
            <div className="text-[11px] font-medium text-[#5A625E] mb-1.5 flex items-center justify-between">
              <span>{axisLabel} Vector</span>
              <span className={`font-mono text-[10px] ${isAxisIdeal ? 'text-[#9E533B]' : 'text-[#B4690E]'}`}>
                Ideal: {idealAxes.join(' / ')}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DIRS_8.map((d) => {
                const active = currentAxis === d;
                const ideal = idealAxes.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleSetAxis(d)}
                    className={`py-1.5 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35] font-semibold'
                        : ideal
                          ? 'bg-[#F5EBE4] text-[#8B3E28] border-[#E0C9BA] hover:border-[#A64E35]'
                          : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:border-[#9E533B]'
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="text-[11px] font-medium text-[#5A625E] mb-1">Entry Door Wall</div>
              <div className="flex gap-1">
                {(['N', 'E', 'S', 'W'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleSetDoor(w)}
                    className={`flex-1 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                      doorWall === w
                        ? 'bg-[#9E533B] text-white border-[#9E533B] font-semibold'
                        : 'bg-white text-[#5A625E] border-[#DDD2C6]'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#5A625E] mb-1">Daylight Windows</div>
              <div className="flex gap-1">
                {(['N', 'E', 'S', 'W'] as const).map((w) => {
                  const has = windows.includes(w);
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => handleToggleWindow(w)}
                      className={`flex-1 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                        has
                          ? 'bg-[#0D7490] text-white border-[#0D7490] font-semibold'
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
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   4. OCCUPANT FLOOR-PLAN COMPATIBILITY MINI-MAP
   ============================================================================ */
export const OccupantFloorMap: React.FC<{
  floor: FloorPlan;
  highlightedRoomId?: string | null;
  suggestedRoomId?: string | null;
  occupantLabel?: string | null;
  onSelectRoom?: (roomId: string) => void;
}> = ({ floor, highlightedRoomId, suggestedRoomId, occupantLabel, onSelectRoom }) => {
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  if (!floor || floor.rooms.length === 0) return null;
  const pad = 2;

  return (
    <div className="bg-[#FBF7F2] border border-[#D8CBBF] rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-mono uppercase tracking-wider text-[#9E533B]">
          Occupant Room Allocation Blueprint
        </span>
        <span className="font-mono text-[#5A625E]">
          {occupantLabel ? `Viewing: ${occupantLabel}` : 'Hover or click a profile below'}
        </span>
      </div>
      <svg
        viewBox={`${bounds.minX - pad} ${bounds.minY - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`}
        className="w-full h-40 bg-white border border-[#DDD2C6] rounded-lg select-none"
        role="img"
        aria-label="Occupant room assignment floor plan"
      >
        {floor.rooms.map((rm) => {
          const isAssigned = rm.id === highlightedRoomId;
          const isSuggested = rm.id === suggestedRoomId && rm.id !== highlightedRoomId;
          return (
            <g
              key={rm.id}
              onClick={() => onSelectRoom?.(rm.id)}
              style={{ cursor: onSelectRoom ? 'pointer' : 'default' }}
            >
              <rect
                x={rm.x}
                y={rm.y}
                width={rm.width}
                height={rm.height}
                fill={
                  isAssigned
                    ? '#A64E35'
                    : isSuggested
                      ? '#DF8565'
                      : '#F7F2EC'
                }
                fillOpacity={isAssigned ? 0.9 : isSuggested ? 0.42 : 1}
                stroke={isAssigned ? '#8B3E28' : isSuggested ? '#9E533B' : '#8B918C'}
                strokeWidth={isAssigned || isSuggested ? 0.55 : 0.25}
              />
              <text
                x={rm.x + rm.width / 2}
                y={rm.y + rm.height / 2 + 0.5}
                textAnchor="middle"
                fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.14))}
                fontWeight={isAssigned || isSuggested ? '700' : '500'}
                fill={isAssigned ? '#F7F2EC' : '#231C18'}
              >
                {rm.name.length > 14 ? `${rm.name.slice(0, 13)}…` : rm.name}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex items-center gap-4 text-[10px] font-mono text-[#5A625E]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#A64E35] inline-block" />
          Assigned Room
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#DF8565] border border-[#9E533B] inline-block" />
          Recommended Ideal Room
        </span>
      </div>
    </div>
  );
};

/* ============================================================================
   5. COMMERCIAL & HOSPITALITY LIVE FLOOR ZONING OVERLAY & HACCP FLOW DIAGRAM
   ============================================================================ */
export const CommercialHospitalityOverlayDiagram: React.FC<{
  mode: 'commercial' | 'hospitality';
  floor: FloorPlan;
  analysis: ProjectAnalysisReport;
  northAngleDeg: number;
  onAddSpace: (roomType: string) => void;
  onInspectRoom?: (roomId: string) => void;
}> = ({ mode, floor, analysis, northAngleDeg, onAddSpace, onInspectRoom }) => {
  const isHospitality = mode === 'hospitality';
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const [selectedAnchor, setSelectedAnchor] = useState<string | null>(null);

  const pillars = isHospitality
    ? [
        {
          id: 'reception',
          label: 'Host / Lobby',
          zone: 'NE / N',
          fx: 0.72,
          fy: 0.16,
          color: '#0D7490',
          desc: 'Bright luminous arrival with clear guest sightline',
        },
        {
          id: 'commercial_kitchen',
          label: 'Agneya Kitchen',
          zone: 'SE',
          fx: 0.82,
          fy: 0.82,
          color: '#C2410C',
          desc: 'Primary burners, tandoor & exhaust hood in Southeast',
        },
        {
          id: 'restaurant_seating',
          label: 'Dining Hall',
          zone: 'W / N',
          fx: 0.25,
          fy: 0.42,
          color: '#9E533B',
          desc: 'Balanced guest seating with 1.1m clear service aisles',
        },
        {
          id: 'bar_lounge',
          label: 'Bar / Lounge',
          zone: 'NW',
          fx: 0.18,
          fy: 0.16,
          color: '#7C3AED',
          desc: 'Vibrant Vayu air-zone hospitality lounge & beverage pass',
        },
        {
          id: 'hotel_suite',
          label: 'Signature Suite',
          zone: 'SW',
          fx: 0.18,
          fy: 0.82,
          color: '#9E533B',
          desc: 'Quiet earth-anchored resting keys with South headboard',
        },
      ]
    : [
        {
          id: 'director_cabin',
          label: 'MD / Leadership',
          zone: 'SW',
          fx: 0.18,
          fy: 0.82,
          color: '#9E533B',
          desc: 'Grounded Earth command cabin facing North or East',
        },
        {
          id: 'cash_accounts',
          label: 'Kubera Treasury',
          zone: 'N',
          fx: 0.5,
          fy: 0.14,
          color: '#9E533B',
          desc: 'Accounts & financial vault anchored along North prosperity axis',
        },
        {
          id: 'workstations',
          label: 'Sales & Ops',
          zone: 'NW',
          fx: 0.18,
          fy: 0.18,
          color: '#0D7490',
          desc: 'High-velocity Air sector for dynamic teams & client movement',
        },
        {
          id: 'server_electrical',
          label: 'Server & UPS',
          zone: 'SE',
          fx: 0.82,
          fy: 0.82,
          color: '#C2410C',
          desc: 'Agneya thermal & electrical distribution hub',
        },
        {
          id: 'reception',
          label: 'Reception',
          zone: 'NE / E',
          fx: 0.82,
          fy: 0.2,
          color: '#A64E35',
          desc: 'Welcoming morning-lit reception facing North or East',
        },
      ];

  const pad = 3;
  const activePillar = pillars.find((p) => p.id === selectedAnchor) || pillars[0];

  return (
    <div className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
            Live Spatial Flow Blueprint · True North {northAngleDeg}°
          </div>
          <h3 className="font-display text-sm font-semibold text-[#231C18] mt-0.5">
            {isHospitality
              ? 'Hospitality FOH / BOH Directional Energy & Service Overlay'
              : 'Commercial Leadership, Cash-Flow & Thermal Core Overlay'}
          </h3>
        </div>
        <span className="text-[11px] font-mono text-[#5A625E]">
          Click any pillar pin to inspect or add directly to plan
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-7 bg-[#FBF7F2] border border-[#DDD2C6] rounded-xl p-3">
          <svg
            viewBox={`${bounds.minX - pad} ${bounds.minY - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`}
            className="w-full h-60 bg-white border border-[#DDD2C6] rounded-lg select-none"
            role="img"
            aria-label="Live commercial and hospitality Vastu zoning overlay"
          >
            {/* Existing Floor Plan Rooms */}
            {floor.rooms.map((rm) => {
              const ra = analysis.roomAnalyses.find((r) => r.roomId === rm.id);
              const score = ra?.score ?? 75;
              const isMatch = rm.roomType === activePillar.id;
              return (
                <g
                  key={rm.id}
                  onClick={() => onInspectRoom?.(rm.id)}
                  style={{ cursor: onInspectRoom ? 'pointer' : 'default' }}
                >
                  <rect
                    x={rm.x}
                    y={rm.y}
                    width={rm.width}
                    height={rm.height}
                    fill={isMatch ? '#E7F3EC' : '#F7F2EC'}
                    stroke={isMatch ? '#A64E35' : '#B8B2A4'}
                    strokeWidth={isMatch ? 0.5 : 0.25}
                  />
                  <text
                    x={rm.x + rm.width / 2}
                    y={rm.y + rm.height / 2}
                    textAnchor="middle"
                    fontSize={Math.max(1.2, Math.min(2, rm.width * 0.13))}
                    fill="#3F4743"
                  >
                    {rm.name.length > 13 ? `${rm.name.slice(0, 12)}…` : rm.name}
                  </text>
                  <text
                    x={rm.x + rm.width / 2}
                    y={rm.y + rm.height / 2 + 2.2}
                    textAnchor="middle"
                    fontSize={Math.max(1, Math.min(1.6, rm.width * 0.11))}
                    fontFamily="ui-monospace, monospace"
                    fill={score >= 80 ? '#9E533B' : score >= 65 ? '#9E533B' : '#B42318'}
                  >
                    {score}
                  </text>
                </g>
              );
            })}

            {/* Ideal Zone Pillar Pins */}
            {pillars.map((p) => {
              const px = bounds.minX + bounds.width * p.fx;
              const py = bounds.minY + bounds.height * p.fy;
              const mapped = analysis.roomAnalyses.some((ra) => ra.roomType === p.id);
              const isSel = activePillar.id === p.id;
              const r = Math.max(1.8, Math.min(3.2, bounds.width * 0.055));
              return (
                <g
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedAnchor(p.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <circle
                    cx={px}
                    cy={py}
                    r={isSel ? r * 1.25 : r}
                    fill={p.color}
                    fillOpacity={mapped ? 0.95 : 0.72}
                    stroke="#FFFFFF"
                    strokeWidth={isSel ? 0.65 : 0.35}
                  />
                  <text
                    x={px}
                    y={py + r + 2.1}
                    textAnchor="middle"
                    fontSize={Math.max(1.25, Math.min(2.1, bounds.width * 0.036))}
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#161210"
                  >
                    {p.zone}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="lg:col-span-5 space-y-2.5">
          {pillars.map((p) => {
            const matched = analysis.roomAnalyses.find((ra) => ra.roomType === p.id);
            const isSel = activePillar.id === p.id;
            return (
              <div
                key={p.id}
                onClick={() => setSelectedAnchor(p.id)}
                className={`p-3 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                  isSel
                    ? 'bg-[#F5EBE4] border-[#A64E35]'
                    : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#9E533B]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="text-xs font-semibold text-[#231C18] truncate">
                      {p.label}
                    </span>
                    <span className="font-mono text-[10px] text-[#5A625E] shrink-0">
                      {p.zone}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A625E] mt-0.5 leading-snug">{p.desc}</p>
                </div>

                {matched ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectRoom?.(matched.roomId);
                    }}
                    className="px-2 py-1 text-[10px] font-mono font-semibold text-[#8B3E28] bg-white border border-[#E0C9BA] rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {matched.direction16} · {matched.score}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddSpace(p.id);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    Add
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   6. EMBEDDED 7-STAGE VASTU CONFORMANCE RADAR (FOR REPORTS & PRINT/PDF)
   ============================================================================ */
export const ConformanceRadarSvg: React.FC<{
  categoryScores: ProjectAnalysisReport['categoryScores'];
}> = ({ categoryScores }) => {
  const axes = [
    { key: 'site', label: 'Site', val: categoryScores.site },
    { key: 'building', label: 'Building', val: categoryScores.building },
    { key: 'rooms', label: 'Rooms', val: categoryScores.rooms },
    { key: 'furniture', label: 'Furniture', val: categoryScores.furniture },
    { key: 'elements', label: 'Elements', val: categoryScores.elements },
    { key: 'colours', label: 'Colours', val: categoryScores.colours },
    { key: 'landscape', label: 'Landscape', val: categoryScores.landscape },
  ];

  const cx = 135;
  const cy = 118;
  const maxR = 76;

  const pointAt = (idx: number, ratio: number) => {
    const angle = -Math.PI / 2 + (idx / axes.length) * Math.PI * 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const dataPoly = axes
    .map((a, idx) => {
      const pt = pointAt(idx, Math.max(0.12, Math.min(1, a.val / 100)));
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox="0 0 270 236"
      className="w-full max-w-[270px] h-auto select-none"
      role="img"
      aria-label="7-Stage Vastu Conformance Radar Diagram"
    >
      {/* Concentric Reference Polygons */}
      {[0.25, 0.5, 0.75, 1].map((ring) => {
        const pts = axes
          .map((_, idx) => {
            const p = pointAt(idx, ring);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={ring}
            points={pts}
            fill={ring === 1 ? '#FBF7F2' : 'none'}
            stroke="#D8CBBF"
            strokeWidth={ring === 1 ? 1.1 : 0.75}
            strokeDasharray={ring === 1 ? undefined : '2 2'}
          />
        );
      })}

      {/* Radial Spokes & Labels */}
      {axes.map((a, idx) => {
        const outer = pointAt(idx, 1);
        const lbl = pointAt(idx, 1.24);
        return (
          <g key={a.key}>
            <line
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="#DDD2C6"
              strokeWidth="0.8"
            />
            <text
              x={lbl.x}
              y={lbl.y - 2}
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="600"
              fill="#231C18"
            >
              {a.label}
            </text>
            <text
              x={lbl.x}
              y={lbl.y + 8}
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              fill={a.val >= 80 ? '#9E533B' : a.val >= 65 ? '#9E533B' : '#B42318'}
            >
              {a.val}
            </text>
          </g>
        );
      })}

      {/* Live Conformance Area */}
      <polygon
        points={dataPoly}
        fill="#A64E35"
        fillOpacity="0.18"
        stroke="#A64E35"
        strokeWidth="2"
      />
      {axes.map((a, idx) => {
        const pt = pointAt(idx, Math.max(0.12, Math.min(1, a.val / 100)));
        return (
          <circle
            key={`dot_${a.key}`}
            cx={pt.x}
            cy={pt.y}
            r={3.2}
            fill="#C86446"
            stroke="#A64E35"
            strokeWidth="1.2"
          />
        );
      })}
    </svg>
  );
};

// Re-export icons used sparingly if needed
export { Compass, Droplets, Flame, Layers, Sun, Wind, Zap };
