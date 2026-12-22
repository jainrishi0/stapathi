import React, { useState } from 'react';
import { DIRECTION_16_ZONES, DirectionalZoneInfo } from '../data/vastuKnowledge';
import { Direction16, Direction8 } from '../types/vastu';

interface VastuCompassProps {
  northAngleDeg: number;
  onChangeNorth?: (deg: number) => void;
  mode?: '8' | '16';
  directionScores?: Record<Direction8, number>;
  selectedZone?: Direction16;
  onSelectZone?: (zone: DirectionalZoneInfo) => void;
  size?: number;
}

export const VastuCompass: React.FC<VastuCompassProps> = ({
  northAngleDeg,
  onChangeNorth,
  mode = '16',
  directionScores,
  selectedZone,
  onSelectZone,
  size = 340,
}) => {
  const [activeMode, setActiveMode] = useState<'8' | '16'>(mode);
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const cx = 180;
  const cy = 180;
  const outerR = 148;
  const innerR = 46;

  const zones =
    activeMode === '16'
      ? DIRECTION_16_ZONES
      : DIRECTION_16_ZONES.filter((z) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].includes(z.code));

  const step = activeMode === '16' ? 22.5 : 45;

  const polarToXY = (r: number, degFromTop: number) => {
    const rad = ((degFromTop - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const describeWedge = (startDeg: number, endDeg: number, rIn: number, rOut: number) => {
    const p1 = polarToXY(rOut, startDeg);
    const p2 = polarToXY(rOut, endDeg);
    const p3 = polarToXY(rIn, endDeg);
    const p4 = polarToXY(rIn, startDeg);
    return `M ${p1.x} ${p1.y} A ${rOut} ${rOut} 0 0 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rIn} ${rIn} 0 0 0 ${p4.x} ${p4.y} Z`;
  };

  const scoreFill = (parent8: Direction8, isSelected: boolean, isHovered: boolean) => {
    if (isSelected) return '#A64E35';
    if (isHovered) return '#E6EFEA';
    if (!directionScores) return '#F7F2EC';
    const sc = directionScores[parent8] ?? 84;
    if (sc >= 82) return '#F5EBE4';
    if (sc >= 65) return '#FBF5EA';
    return '#FDF1F0';
  };

  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center justify-between w-full mb-3">
        <div className="text-xs text-[#5A625E] font-mono tabular-nums">
          True North Bearing: <span className="text-[#231C18] font-semibold">{northAngleDeg}°</span>
        </div>
        <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-md border border-[#DDD2C6]">
          <button
            type="button"
            onClick={() => setActiveMode('8')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeMode === '8' ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E] hover:text-[#231C18]'
            }`}
          >
            8 Zones
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('16')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeMode === '16' ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E] hover:text-[#231C18]'
            }`}
          >
            16 Zones
          </button>
        </div>
      </div>

      <svg
        width={size}
        height={size}
        viewBox="0 0 360 360"
        className="max-w-full h-auto select-none"
        role="img"
        aria-label="Interactive Vastu directional compass"
      >
        {/* Outer degree tick ring */}
        <circle cx={cx} cy={cy} r={outerR + 12} fill="#FFFFFF" stroke="#DDD2C6" strokeWidth="1" />
        {Array.from({ length: 36 }).map((_, idx) => {
          const deg = idx * 10;
          const p1 = polarToXY(outerR + 5, deg);
          const p2 = polarToXY(outerR + (deg % 90 === 0 ? 12 : 9), deg);
          return (
            <line
              key={deg}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={deg % 90 === 0 ? '#A64E35' : '#C9C4B8'}
              strokeWidth={deg % 90 === 0 ? 1.5 : 0.75}
            />
          );
        })}

        {/* Directional wedges rotated by northAngleDeg */}
        <g>
          {zones.map((z) => {
            const centerScreenDeg = z.centerDeg + northAngleDeg;
            const startDeg = centerScreenDeg - step / 2;
            const endDeg = centerScreenDeg + step / 2;
            const isSelected = selectedZone === z.code;
            const isHovered = hoveredCode === z.code;
            const labelPos = polarToXY((outerR + innerR) / 2 + 12, centerScreenDeg);
            const scorePos = polarToXY((outerR + innerR) / 2 - 12, centerScreenDeg);
            const sc = directionScores?.[z.parent8];

            return (
              <g
                key={z.code}
                className="cursor-pointer transition-opacity"
                onMouseEnter={() => setHoveredCode(z.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => onSelectZone?.(z)}
              >
                <path
                  d={describeWedge(startDeg, endDeg, innerR, outerR)}
                  fill={scoreFill(z.parent8, isSelected, isHovered)}
                  stroke="#D8D4C9"
                  strokeWidth="1"
                />
                <text
                  x={labelPos.x}
                  y={labelPos.y + 3}
                  textAnchor="middle"
                  fontSize={activeMode === '16' ? '9.5' : '11.5'}
                  fontWeight={z.code === 'N' || isSelected ? '700' : '600'}
                  fontFamily="JetBrains Mono, monospace"
                  fill={isSelected ? '#FFFFFF' : z.code === 'N' ? '#9E533B' : '#231C18'}
                >
                  {z.code}
                </text>
                {sc !== undefined && activeMode === '8' && (
                  <text
                    x={scorePos.x}
                    y={scorePos.y + 3}
                    textAnchor="middle"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                    fill={isSelected ? '#EBD8CC' : '#5A625E'}
                  >
                    {sc}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Central Brahmasthan core */}
        <circle cx={cx} cy={cy} r={innerR} fill="#F7F2EC" stroke="#9E533B" strokeWidth="1.5" strokeDasharray="3 2" />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#82652E" fontFamily="JetBrains Mono, monospace">
          BRAHMA
        </text>
        <text x={cx} y={cy + 9} textAnchor="middle" fontSize="8" fill="#5A625E" fontFamily="DM Sans, sans-serif">
          Center Core
        </text>

        {/* True North pointer needle */}
        <g transform={`translate(${cx}, ${cy}) rotate(${northAngleDeg})`}>
          <polygon points="0,-163 6,-149 0,-153 -6,-149" fill="#9E533B" />
        </g>
      </svg>

      {onChangeNorth && (
        <div className="w-full mt-3 px-2">
          <div className="flex items-center justify-between text-xs text-[#5A625E] mb-1.5">
            <span>Rotate True North</span>
            <span className="font-mono tabular-nums text-[#231C18]">{northAngleDeg}°</span>
          </div>
          <input
            type="range"
            min={0}
            max={355}
            step={5}
            value={northAngleDeg}
            onChange={(e) => onChangeNorth(Number(e.target.value))}
            className="w-full accent-[#A64E35] cursor-pointer"
          />
          <div className="flex items-center justify-between mt-2 gap-1.5">
            {[
              { label: 'N Up (0°)', deg: 0 },
              { label: 'N Right (90°)', deg: 90 },
              { label: 'N Down (180°)', deg: 180 },
              { label: 'N Left (270°)', deg: 270 },
            ].map((preset) => (
              <button
                key={preset.deg}
                type="button"
                onClick={() => onChangeNorth(preset.deg)}
                className={`flex-1 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer whitespace-nowrap ${
                  northAngleDeg === preset.deg
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:border-[#A64E35]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const VastuPurushaMandalaDiagram: React.FC<{ onSelectCell?: (row: number, col: number, zoneName: string) => void }> = ({
  onSelectCell,
}) => {
  const [selected, setSelected] = useState<{ r: number; c: number; label: string } | null>(null);

  const getCellMeta = (r: number, c: number) => {
    const isBrahma = r >= 3 && r <= 5 && c >= 3 && c <= 5;
    const isOuter = r === 0 || r === 8 || c === 0 || c === 8;
    const isDevika = !isBrahma && !isOuter && (r === 2 || r === 6 || c === 2 || c === 6);
    const isManusha = !isBrahma && !isOuter && !isDevika;

    if (isBrahma) return { ring: 'Brahmasthan (9 Padas)', fill: '#F3EAD8', border: '#9E533B', text: '#6F5320' };
    if (isDevika) return { ring: 'Daivika Ring (16 Padas)', fill: '#E8F0EC', border: '#79998A', text: '#A64E35' };
    if (isManusha) return { ring: 'Manusha Ring (24 Padas)', fill: '#F5F4EF', border: '#CFCAC0', text: '#3F4743' };
    return { ring: 'Paisacha Perimeter (32 Entrance Padas)', fill: '#FFFFFF', border: '#D8D4C9', text: '#5A625E' };
  };

  return (
    <div>
      <div className="grid grid-cols-9 gap-0.5 bg-[#DDD2C6] p-1 rounded-lg max-w-[380px] mx-auto aspect-square">
        {Array.from({ length: 81 }).map((_, idx) => {
          const r = Math.floor(idx / 9);
          const c = idx % 9;
          const meta = getCellMeta(r, c);
          const isSel = selected?.r === r && selected?.c === c;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setSelected({ r, c, label: meta.ring });
                onSelectCell?.(r, c, meta.ring);
              }}
              style={{
                backgroundColor: isSel ? '#A64E35' : meta.fill,
                borderColor: meta.border,
                color: isSel ? '#FFFFFF' : meta.text,
              }}
              className="border text-[9px] font-mono tabular-nums flex items-center justify-center rounded-[2px] hover:opacity-85 transition-opacity cursor-pointer"
              title={`Pada (${r + 1},${c + 1}) — ${meta.ring}`}
            >
              {r === 4 && c === 4 ? 'B' : `${r + 1}${c + 1}`}
            </button>
          );
        })}
      </div>
      <div className="mt-3 text-center text-xs text-[#5A625E]">
        {selected ? (
          <span>
            Selected Pada <strong className="font-mono text-[#231C18]">({selected.r + 1},{selected.c + 1})</strong> · {selected.label}
          </span>
        ) : (
          <span>Click any of the 81 Padas (9×9 Paramasayika Grid) to inspect concentric energy rings.</span>
        )}
      </div>
    </div>
  );
};
