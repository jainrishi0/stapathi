import React, { useMemo, useState } from 'react';
import { Compass, Flame, Moon, Sun, Wind } from 'lucide-react';
import { resolveFloorArchitecture } from '../engine/architecturalFloorResolver';
import { getBrahmasthanBox, getFloorBounds, getRoomSpatialZone } from '../engine/geometryEngine';
import { ProjectAnalysisReport, VastuProject } from '../types/vastu';
import {
  ArchitecturalOpeningsSvg,
  ArchitecturalWallsAndStructureSvg,
} from './ArchitecturalPlanSvgLayers';

interface AtelierSpatialCanvasProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  activeFloorIdx?: number;
  onChangeFloor?: (idx: number) => void;
  heightClass?: string;
}

export const AtelierSpatialCanvas: React.FC<AtelierSpatialCanvasProps> = ({
  project,
  analysis,
  selectedRoomId,
  onSelectRoom,
  activeFloorIdx = 0,
  onChangeFloor,
  heightClass = 'h-[520px]',
}) => {
  const [plateTheme, setPlateTheme] = useState<'obsidian' | 'vellum'>('obsidian');
  const [showEnergyFlow, setShowEnergyFlow] = useState(true);
  const [showDaylight, setShowDaylight] = useState(true);
  const [showHeatmapTint, setShowHeatmapTint] = useState(true);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);

  const floor = project.floors[activeFloorIdx] || project.floors[0];
  const resolvedArch = useMemo(() => resolveFloorArchitecture(floor), [floor]);
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const brahma = useMemo(() => getBrahmasthanBox(bounds), [bounds]);

  if (!floor) return null;

  const isDark = plateTheme === 'obsidian';
  const pxPerFt = 13.5;
  const pad = 62;
  const svgW = Math.max(580, Math.round(bounds.width * pxPerFt + pad * 2));
  const svgH = Math.max(430, Math.round(bounds.height * pxPerFt + pad * 2));
  const tx = (x: number) => (x - bounds.minX) * pxPerFt + pad;
  const ty = (y: number) => (y - bounds.minY) * pxPerFt + pad;
  const cx = tx(bounds.centerX);
  const cy = ty(bounds.centerY);
  const rayR = Math.max(bounds.width, bounds.height) * pxPerFt * 0.56;

  const labels8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  const hoveredAnalysis = hoveredRoomId
    ? analysis.roomAnalyses.find((r) => r.roomId === hoveredRoomId) || null
    : null;

  return (
    <div
      className={`rounded-xl overflow-hidden flex flex-col border transition-colors ${
        isDark
          ? 'bg-[#101A16] border-[#21332B] shadow-md'
          : 'bg-[#FBF7F2] border-[#DDD2C6] shadow-xs'
      }`}
    >
      {/* Sleek Architectural Plate Controls */}
      <div
        className={`px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${
          isDark
            ? 'bg-[#13201B] border-[#22342C] text-[#EDE8DC]'
            : 'bg-white border-[#DDD2C6] text-[#1F1916]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#C86446]">
            Plate 01 · Spatial Blueprint
          </span>
          <span className={isDark ? 'text-[#2D4339]' : 'text-[#D6D2C7]'}>·</span>
          <span
            className={`font-mono text-[11px] tabular-nums truncate ${
              isDark ? 'text-[#9BA8A0]' : 'text-[#5C635E]'
            }`}
          >
            {floor.label} · {Math.round(bounds.width)}×{Math.round(bounds.height)} ft · N{' '}
            {project.northAngleDeg}°
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {project.floors.length > 1 && onChangeFloor && (
            <select
              value={activeFloorIdx}
              onChange={(e) => onChangeFloor(Number(e.target.value))}
              className={`px-2.5 py-1 text-[11px] rounded border cursor-pointer focus:outline-none ${
                isDark
                  ? 'bg-[#182822] border-[#2B4036] text-[#EDE8DC]'
                  : 'bg-[#FBF7F2] border-[#DDD2C6] text-[#1F1916]'
              }`}
            >
              {project.floors.map((f, idx) => (
                <option key={f.id} value={idx}>
                  {f.label}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowHeatmapTint((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              showHeatmapTint
                ? isDark
                  ? 'bg-[#1F3C2F] text-[#F4EFE4] border-[#386651]'
                  : 'bg-[#A64E35] text-white border-[#A64E35]'
                : isDark
                  ? 'bg-transparent text-[#8F9E95] border-[#263830] hover:text-white'
                  : 'bg-white text-[#5C635E] border-[#DDD2C6] hover:text-[#1F1916]'
            }`}
          >
            <Flame className="w-3 h-3" />
            Zones
          </button>

          <button
            type="button"
            onClick={() => setShowEnergyFlow((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              showEnergyFlow
                ? isDark
                  ? 'bg-[#1F3C2F] text-[#F4EFE4] border-[#386651]'
                  : 'bg-[#A64E35] text-white border-[#A64E35]'
                : isDark
                  ? 'bg-transparent text-[#8F9E95] border-[#263830] hover:text-white'
                  : 'bg-white text-[#5C635E] border-[#DDD2C6] hover:text-[#1F1916]'
            }`}
          >
            <Wind className="w-3 h-3" />
            Pranic Flow
          </button>

          <button
            type="button"
            onClick={() => setShowDaylight((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              showDaylight
                ? 'bg-[#B8954F] text-[#161210] border-[#C86446]'
                : isDark
                  ? 'bg-transparent text-[#8F9E95] border-[#263830] hover:text-white'
                  : 'bg-white text-[#5C635E] border-[#DDD2C6] hover:text-[#1F1916]'
            }`}
          >
            <Sun className="w-3 h-3" />
            Solar
          </button>

          <button
            type="button"
            onClick={() => setPlateTheme((t) => (t === 'obsidian' ? 'vellum' : 'obsidian'))}
            title={isDark ? 'Switch to Archival Vellum plate' : 'Switch to Obsidian Blueprint plate'}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              isDark
                ? 'bg-[#182822] text-[#DF8565] border-[#2B4036] hover:border-[#C86446]'
                : 'bg-[#FBF7F2] text-[#A64E35] border-[#D9D3C5] hover:border-[#A64E35]'
            }`}
          >
            {isDark ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
            <span>{isDark ? 'Vellum' : 'Obsidian'}</span>
          </button>
        </div>
      </div>

      {/* Main Architectural SVG Drafting Stage */}
      <div
        className={`relative w-full ${heightClass} ${
          isDark ? 'cad-plate-dark' : 'cad-grid-bg'
        } flex items-center justify-center p-4 overflow-hidden`}
      >
        <svg
          key={`${project.id}_${floor.id}_${plateTheme}`}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-full max-w-full max-h-full select-none"
          role="img"
          aria-label={`Interactive architectural floor plan for ${project.name}`}
        >
          <defs>
            <linearGradient id="atelierMorningSun" x1="1" y1="0.1" x2="0.08" y2="0.88">
              <stop offset="0%" stopColor="#E6BC5C" stopOpacity={isDark ? '0.26' : '0.32'} />
              <stop offset="58%" stopColor="#E6BC5C" stopOpacity={isDark ? '0.07' : '0.09'} />
              <stop offset="100%" stopColor="#E6BC5C" stopOpacity="0" />
            </linearGradient>
            <filter id="pranaGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <marker
              id="atelierPranaHead"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill={isDark ? '#6EE7B7' : '#9E533B'} />
            </marker>
            <marker
              id="atelierBrassHead"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#DF8565" />
            </marker>
          </defs>

          {/* Outer Mandala Calibration Ring */}
          <circle
            cx={cx}
            cy={cy}
            r={Math.min(bounds.width, bounds.height) * pxPerFt * 0.56}
            fill="none"
            stroke={isDark ? '#C86446' : '#A64E35'}
            strokeOpacity={isDark ? '0.16' : '0.12'}
            strokeWidth="0.9"
            strokeDasharray="2 5"
            pointerEvents="none"
          />

          {/* 8-Direction Cardinal Radial Guides */}
          {labels8.map((label, idx) => {
            const deg = idx * 45 - 22.5 + project.northAngleDeg;
            const rad = ((deg - 90) * Math.PI) / 180;
            const x2 = cx + rayR * Math.cos(rad);
            const y2 = cy + rayR * Math.sin(rad);

            const ldeg = idx * 45 + project.northAngleDeg;
            const lrad = ((ldeg - 90) * Math.PI) / 180;
            const labelDist = Math.min(bounds.width, bounds.height) * pxPerFt * 0.585;
            const lx = cx + labelDist * Math.cos(lrad);
            const ly = cy + labelDist * Math.sin(lrad);
            return (
              <g key={`dir_${label}`} pointerEvents="none">
                <line
                  x1={cx}
                  y1={cy}
                  x2={x2}
                  y2={y2}
                  stroke={isDark ? '#C86446' : '#A64E35'}
                  strokeOpacity={isDark ? '0.14' : '0.13'}
                  strokeWidth="0.8"
                  strokeDasharray="3 5"
                />
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="600"
                  fill={
                    label === 'N'
                      ? isDark
                        ? '#F28B82'
                        : '#B42318'
                      : isDark
                        ? '#DF8565'
                        : '#A64E35'
                  }
                  fillOpacity={isDark ? '0.88' : '0.78'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Exterior Double-Wall Architectural Envelope (Poche Frame) */}
          <rect
            x={tx(bounds.minX) - 5}
            y={ty(bounds.minY) - 5}
            width={bounds.width * pxPerFt + 10}
            height={bounds.height * pxPerFt + 10}
            fill={isDark ? '#15231D' : '#FFFFFF'}
            fillOpacity={isDark ? '0.92' : '0.94'}
            stroke={isDark ? '#C86446' : '#1F1916'}
            strokeOpacity={isDark ? '0.62' : '0.85'}
            strokeWidth="2.2"
            className="animate-blueprint-draw"
          />
          <rect
            x={tx(bounds.minX)}
            y={ty(bounds.minY)}
            width={bounds.width * pxPerFt}
            height={bounds.height * pxPerFt}
            fill="none"
            stroke={isDark ? '#C86446' : '#1F1916'}
            strokeOpacity={isDark ? '0.28' : '0.35'}
            strokeWidth="0.85"
          />

          {/* Subtle Dimension Ticks (Top & Left) */}
          <g pointerEvents="none" opacity={isDark ? '0.68' : '0.6'}>
            <line
              x1={tx(bounds.minX)}
              y1={ty(bounds.minY) - 18}
              x2={tx(bounds.maxX)}
              y2={ty(bounds.minY) - 18}
              stroke={isDark ? '#C86446' : '#5C635E'}
              strokeWidth="0.7"
            />
            <text
              x={cx}
              y={ty(bounds.minY) - 23}
              textAnchor="middle"
              fontSize="8.5"
              fill={isDark ? '#DF8565' : '#5C635E'}
              fontFamily="JetBrains Mono, monospace"
            >
              {Math.round(bounds.width)}&apos;-0&quot;
            </text>
          </g>

          {/* Rooms with Architectural Door Swings & Furniture Silhouettes */}
          {floor.rooms.map((room) => {
            const rx = tx(room.x);
            const ry = ty(room.y);
            const rw = room.width * pxPerFt;
            const rh = room.height * pxPerFt;
            const ra = analysis.roomAnalyses.find((a) => a.roomId === room.id);
            const spatial = getRoomSpatialZone(room, bounds, project.northAngleDeg);
            const isSelected = room.id === selectedRoomId;
            const isHovered = room.id === hoveredRoomId;

            const statusColor =
              ra?.status === 'critical'
                ? isDark
                  ? '#F08076'
                  : '#B42318'
                : ra?.status === 'moderate'
                  ? isDark
                    ? '#E8B866'
                    : '#B4690E'
                  : isDark
                    ? '#6FD6A8'
                    : '#9E533B';

            const baseFill = isDark
              ? showHeatmapTint
                ? ra?.status === 'critical'
                  ? 'rgba(224, 92, 78, 0.16)'
                  : ra?.status === 'moderate'
                    ? 'rgba(217, 165, 76, 0.14)'
                    : 'rgba(66, 179, 130, 0.12)'
                : 'rgba(255, 255, 255, 0.035)'
              : showHeatmapTint
                ? ra?.status === 'critical'
                  ? '#FDECEB'
                  : ra?.status === 'moderate'
                    ? '#FDF5E6'
                    : '#ECF6F0'
                : project.colourSelections?.[room.id]?.wallHex || room.wallColourHex || '#FFFFFF';

            const activeFill = isDark
              ? 'rgba(200, 168, 98, 0.22)'
              : '#DCEEE4';

            const polyCentroid =
              room.polygon && room.polygon.length >= 3
                ? {
                    x:
                      room.polygon.reduce((sum, p) => sum + tx(p.x), 0) /
                      room.polygon.length,
                    y:
                      room.polygon.reduce((sum, p) => sum + ty(p.y), 0) /
                      room.polygon.length,
                  }
                : { x: rx + rw / 2, y: ry + rh / 2 };

            return (
              <g
                key={room.id}
                onClick={() => onSelectRoom(room.id)}
                onMouseEnter={() => setHoveredRoomId(room.id)}
                onMouseLeave={() => setHoveredRoomId(null)}
                className="cursor-pointer"
              >
                {room.polygon && room.polygon.length >= 3 ? (
                  <polygon
                    points={room.polygon
                      .map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`)
                      .join(' ')}
                    fill={isSelected ? activeFill : baseFill}
                    stroke={
                      isSelected
                        ? isDark
                          ? '#DF8565'
                          : '#A64E35'
                        : isHovered
                          ? isDark
                            ? '#F1E9E0'
                            : '#1F1916'
                          : statusColor
                    }
                    strokeOpacity={isSelected || isHovered ? '1' : isDark ? '0.68' : '0.78'}
                    strokeWidth={isSelected ? '2.4' : isHovered ? '1.8' : '1.0'}
                    style={{ transition: 'fill 160ms ease, stroke-width 140ms ease' }}
                  />
                ) : (
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={isSelected ? activeFill : baseFill}
                    stroke={
                      isSelected
                        ? isDark
                          ? '#DF8565'
                          : '#A64E35'
                        : isHovered
                          ? isDark
                            ? '#F1E9E0'
                            : '#1F1916'
                          : statusColor
                    }
                    strokeOpacity={isSelected || isHovered ? '1' : isDark ? '0.68' : '0.78'}
                    strokeWidth={isSelected ? '2.4' : isHovered ? '1.8' : '1.0'}
                    style={{ transition: 'fill 160ms ease, stroke-width 140ms ease' }}
                  />
                )}

                {/* Subtle Furniture Plan Drafting Outlines */}
                {(room.furniture || []).slice(0, 6).map((f) => (
                  <rect
                    key={f.id}
                    x={tx(room.x + f.x)}
                    y={ty(room.y + f.y)}
                    width={Math.max(4, f.width * pxPerFt)}
                    height={Math.max(4, f.depth * pxPerFt)}
                    fill={isDark ? '#EDE8DC' : '#1F1916'}
                    fillOpacity={isDark ? '0.07' : '0.05'}
                    stroke={isDark ? '#EDE8DC' : '#1F1916'}
                    strokeOpacity={isDark ? '0.24' : '0.22'}
                    strokeWidth="0.7"
                    pointerEvents="none"
                  />
                ))}

                {/* Room Name */}
                <text
                  x={polyCentroid.x}
                  y={polyCentroid.y - 5}
                  textAnchor="middle"
                  fontSize={rw < 110 ? '8.5' : '10.5'}
                  fontWeight="600"
                  fill={isDark ? '#F1E9E0' : '#1F1916'}
                  fontFamily="DM Sans, sans-serif"
                  pointerEvents="none"
                >
                  {room.name.length > 20 ? `${room.name.slice(0, 19)}…` : room.name}
                </text>

                {/* Zone & Tabular Score */}
                <text
                  x={polyCentroid.x}
                  y={polyCentroid.y + 10}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="600"
                  fill={statusColor}
                  fontFamily="JetBrains Mono, monospace"
                  pointerEvents="none"
                >
                  {spatial.direction16} · {ra?.score ?? '—'}/100
                </text>
              </g>
            );
          })}

          {/* Architectural 9" Exterior, 6" Inner, 4.5" Partition Walls, Wet Shafts & Hatched RCC Columns */}
          <ArchitecturalWallsAndStructureSvg
            walls={resolvedArch.walls}
            columns={resolvedArch.columns}
            shafts={resolvedArch.shafts}
            tx={tx}
            ty={ty}
            pxPerFt={pxPerFt}
            theme={isDark ? 'obsidian' : 'vellum'}
          />

          {/* Architectural Doors (Swing Arcs + MD/D1 Tags) & Glazed Windows (W1/V1) */}
          <ArchitecturalOpeningsSvg
            rooms={resolvedArch.rooms}
            openingsByRoomId={resolvedArch.openingsByRoomId}
            tx={tx}
            ty={ty}
            pxPerFt={pxPerFt}
            theme={isDark ? 'obsidian' : 'vellum'}
          />

          {/* True-North Morning Ishanya Daylight Beam */}
          {showDaylight && (
            <g pointerEvents="none" transform={`rotate(${project.northAngleDeg} ${cx} ${cy})`}>
              <polygon
                points={`${cx + rayR * 0.92},${cy - rayR * 0.56} ${cx + rayR * 0.92},${cy + rayR * 0.22} ${cx - rayR * 0.08},${cy + rayR * 0.34} ${cx - rayR * 0.08},${cy - rayR * 0.32}`}
                fill="url(#atelierMorningSun)"
                className="animate-solar-drift"
              />
            </g>
          )}

          {/* Luminous Animated Pranic Energy Streamlines */}
          {showEnergyFlow && (
            <g
              pointerEvents="none"
              transform={`rotate(${project.northAngleDeg} ${cx} ${cy})`}
              filter={isDark ? 'url(#pranaGlow)' : undefined}
            >
              <path
                d={`M ${cx + rayR * 0.52} ${cy - rayR * 0.52} Q ${cx + 8} ${cy - 8} ${cx - rayR * 0.44} ${cy + rayR * 0.44}`}
                fill="none"
                stroke={isDark ? '#6EE7B7' : '#9E533B'}
                strokeWidth="1.9"
                strokeOpacity={isDark ? '0.78' : '0.62'}
                strokeDasharray="10 7"
                markerEnd="url(#atelierPranaHead)"
                className="animate-energy-flow"
              />
              <path
                d={`M ${cx + rayR * 0.54} ${cy - rayR * 0.14} Q ${cx + 14} ${cy + 10} ${cx - rayR * 0.42} ${cy + rayR * 0.14}`}
                fill="none"
                stroke="#DF8565"
                strokeWidth="1.35"
                strokeOpacity={isDark ? '0.7' : '0.56'}
                strokeDasharray="6 6"
                markerEnd="url(#atelierBrassHead)"
                className="animate-energy-flow-slow"
              />
            </g>
          )}

          {/* Sacred Brahmasthan Drafting Core */}
          <g pointerEvents="none">
            <rect
              x={tx(brahma.minX)}
              y={ty(brahma.minY)}
              width={brahma.width * pxPerFt}
              height={brahma.height * pxPerFt}
              fill="#C86446"
              fillOpacity={isDark ? '0.12' : '0.1'}
              stroke="#C86446"
              strokeWidth="1.25"
              strokeDasharray="5 3"
            />
            <circle
              cx={cx}
              cy={cy}
              r={Math.min(brahma.width, brahma.height) * pxPerFt * 0.36}
              fill="none"
              stroke="#C86446"
              strokeOpacity="0.52"
              strokeWidth="1"
            />
            <circle cx={cx} cy={cy} r="3" fill="#DF8565" />
            <text
              x={cx}
              y={ty(brahma.minY) + 12}
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="600"
              fill={isDark ? '#E7CA85' : '#82652E'}
              fontFamily="JetBrains Mono, monospace"
            >
              BRAHMASTHAN
            </text>
          </g>

          {/* Editorial Brass Compass Rose */}
          <g transform={`translate(${svgW - 38}, 38)`} pointerEvents="none">
            <circle
              cx="0"
              cy="0"
              r="21"
              fill={isDark ? '#14221C' : '#FFFFFF'}
              fillOpacity="0.95"
              stroke="#C86446"
              strokeWidth="1"
            />
            <circle
              cx="0"
              cy="0"
              r="16"
              fill="none"
              stroke="#C86446"
              strokeOpacity="0.32"
              strokeWidth="0.6"
            />
            <g transform={`rotate(${project.northAngleDeg})`}>
              <polygon points="0,-15 4,0 0,-3 -4,0" fill="#E06C65" />
              <polygon points="0,15 3,0 0,3 -3,0" fill="#C86446" />
              <text
                x="0"
                y="-17.5"
                textAnchor="middle"
                fontSize="7.5"
                fontWeight="700"
                fill={isDark ? '#F28B82' : '#B42318'}
                fontFamily="JetBrains Mono, monospace"
              >
                N
              </text>
            </g>
          </g>
        </svg>

        {/* Subtle Interactive Spatial Caption (Updates live on hover) */}
        <div
          className={`absolute bottom-3.5 left-3.5 px-3 py-1.5 rounded-md border text-[11px] flex items-center gap-2 pointer-events-none transition-colors ${
            isDark
              ? 'bg-[#121D18]/92 border-[#25372F] text-[#D2DDD6]'
              : 'bg-white/95 border-[#DDD2C6] text-[#4E5752]'
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-[#C86446] shrink-0" />
          {hoveredAnalysis ? (
            <span className="font-mono tabular-nums">
              <strong className={isDark ? 'text-white font-sans' : 'text-[#1F1916] font-sans'}>
                {hoveredAnalysis.roomName}
              </strong>{' '}
              · Zone {hoveredAnalysis.direction16} · Score {hoveredAnalysis.score}/100 · Click for dossier
            </span>
          ) : (
            <span>Select any room on the architectural plate to open its Vastu dossier</span>
          )}
        </div>
      </div>
    </div>
  );
};
