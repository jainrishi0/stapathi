import React from 'react';
import {
  ArchitecturalClearanceZone,
} from '../engine/architecturalFloorResolver';
import {
  RoomEntity,
  RoomOpening,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';

export interface ArchitecturalWallsAndStructureSvgProps {
  walls: StructuralWallEntity[];
  columns: StructuralColumnEntity[];
  shafts?: StructuralShaftEntity[];
  tx: (xFt: number) => number;
  ty: (yFt: number) => number;
  pxPerFt: number;
  /** 'vellum' for light studio canvases, 'obsidian' for dark spatial plates */
  theme?: 'vellum' | 'obsidian';
  showColumnLabels?: boolean;
  /** When true, highlights lightweight gypsum partitions (used in Remedy After view) */
  highlightLightweightPartitions?: boolean;
  onClickColumn?: (colId: string) => void;
}

/**
 * Renders true scaled 9" exterior walls, 6" interior walls, 4.5" thin partitions,
 * zero-demolition lightweight gypsum partitions, hatched RCC columns, and locked wet/stair shafts.
 */
export const ArchitecturalWallsAndStructureSvg: React.FC<ArchitecturalWallsAndStructureSvgProps> = ({
  walls,
  columns,
  shafts = [],
  tx,
  ty,
  pxPerFt,
  theme = 'vellum',
  showColumnLabels = true,
  highlightLightweightPartitions = false,
  onClickColumn,
}) => {
  const isDark = theme === 'obsidian';

  return (
    <g data-architectural-structure="true">
      {/* Locked Wet / Stair / Lift Shafts */}
      {shafts.length > 0 && (
        <g data-structural-shafts="true" pointerEvents="none">
          {shafts.map((sh) => {
            const sx = tx(sh.x);
            const sy = ty(sh.y);
            const sw = Math.max(8, sh.widthFt * pxPerFt);
            const shPx = Math.max(8, sh.depthFt * pxPerFt);
            return (
              <g key={sh.id}>
                <rect
                  x={sx}
                  y={sy}
                  width={sw}
                  height={shPx}
                  fill={isDark ? '#1E2E27' : '#E2E8F0'}
                  fillOpacity={isDark ? '0.32' : '0.26'}
                  stroke={isDark ? '#64748B' : '#475569'}
                  strokeWidth="1.1"
                  strokeDasharray="4 2"
                />
                <line
                  x1={sx}
                  y1={sy}
                  x2={sx + sw}
                  y2={sy + shPx}
                  stroke={isDark ? '#64748B' : '#64748B'}
                  strokeWidth="0.7"
                  strokeOpacity="0.5"
                />
                <line
                  x1={sx + sw}
                  y1={sy}
                  x2={sx}
                  y2={sy + shPx}
                  stroke={isDark ? '#64748B' : '#64748B'}
                  strokeWidth="0.7"
                  strokeOpacity="0.5"
                />
              </g>
            );
          })}
        </g>
      )}

      {/* Architectural 9" Exterior, 6" Interior, 4.5" Thin Partition & Lightweight Gypsum Walls */}
      {walls.length > 0 && (
        <g data-structural-walls="true" pointerEvents="none">
          {walls.map((w) => {
            const isLightweight = w.wallKind === 'lightweight_gypsum';
            const isExterior = w.wallKind === 'exterior_load_bearing';
            const effThicknessIn = w.thicknessIn || (isExterior ? 9 : isLightweight ? 4 : 6);
            const isThinPartition = !isExterior && !isLightweight && effThicknessIn <= 5.15;

            const strokeW = isExterior
              ? Math.max(3.2, Math.min(10.5, (effThicknessIn / 12) * pxPerFt))
              : isThinPartition
              ? Math.max(1.6, Math.min(5.2, (effThicknessIn / 12) * pxPerFt))
              : Math.max(2.3, Math.min(7.5, (effThicknessIn / 12) * pxPerFt));

            const strokeColor = isLightweight
              ? highlightLightweightPartitions
                ? '#15803D'
                : '#A64E35'
              : isExterior
              ? isDark
                ? '#E6DFD0'
                : '#1C1917'
              : isThinPartition
              ? isDark
                ? '#C89B7B'
                : '#8C5A3C'
              : isDark
              ? '#94A3B8'
              : '#334155';

            return (
              <line
                key={w.id}
                x1={tx(w.x1)}
                y1={ty(w.y1)}
                x2={tx(w.x2)}
                y2={ty(w.y2)}
                stroke={strokeColor}
                strokeWidth={isLightweight ? Math.max(2.6, strokeW) : strokeW}
                strokeDasharray={isLightweight ? '6 3' : undefined}
                strokeOpacity={isLightweight ? 0.95 : isExterior ? 0.92 : isThinPartition ? 0.78 : 0.84}
                strokeLinecap="square"
              />
            );
          })}
        </g>
      )}

      {/* Hatched Structural RCC Columns */}
      {columns.length > 0 && (
        <g data-structural-columns="true">
          {columns.map((col) => {
            const cw = Math.max(5.5, col.widthFt * pxPerFt);
            const cd = Math.max(5.5, col.depthFt * pxPerFt);
            const cx = tx(col.x);
            const cy = ty(col.y);
            return (
              <g
                key={col.id}
                onClick={
                  onClickColumn
                    ? (e) => {
                        e.stopPropagation();
                        onClickColumn(col.id);
                      }
                    : undefined
                }
                className={onClickColumn ? 'cursor-pointer' : undefined}
                pointerEvents={onClickColumn ? 'auto' : 'none'}
              >
                {col.shape === 'circle' ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={Math.max(3.5, Math.max(cw, cd) / 2)}
                    fill={isDark ? '#475569' : '#334155'}
                    stroke={isDark ? '#E2E8F0' : '#0F172A'}
                    strokeWidth="1.1"
                  />
                ) : (
                  <>
                    <rect
                      x={cx - cw / 2}
                      y={cy - cd / 2}
                      width={cw}
                      height={cd}
                      fill={isDark ? '#475569' : '#334155'}
                      stroke={isDark ? '#E2E8F0' : '#0F172A'}
                      strokeWidth="1.05"
                    />
                    <line
                      x1={cx - cw / 2}
                      y1={cy - cd / 2}
                      x2={cx + cw / 2}
                      y2={cy + cd / 2}
                      stroke="#E2E8F0"
                      strokeWidth="0.7"
                    />
                    <line
                      x1={cx + cw / 2}
                      y1={cy - cd / 2}
                      x2={cx - cw / 2}
                      y2={cy + cd / 2}
                      stroke="#E2E8F0"
                      strokeWidth="0.7"
                    />
                  </>
                )}
                {showColumnLabels && pxPerFt >= 9 && (
                  <text
                    x={cx + cw / 2 + 2.5}
                    y={cy + 2.5}
                    fontSize="6.5"
                    fontWeight="700"
                    fill={isDark ? '#CBD5E1' : '#1E293B'}
                    fontFamily="JetBrains Mono, monospace"
                    pointerEvents="none"
                  >
                    {col.code}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
};

export interface ArchitecturalOpeningsSvgProps {
  rooms: RoomEntity[];
  openingsByRoomId: Record<string, RoomOpening[]>;
  tx: (xFt: number) => number;
  ty: (yFt: number) => number;
  pxPerFt: number;
  theme?: 'vellum' | 'obsidian';
  showTags?: boolean;
  /** Optional map of roomId -> true when room is being remediated (renders brass threshold strip & clockwise arc in 'after' mode) */
  remediatedRoomIds?: Set<string>;
  remedyMode?: 'none' | 'before' | 'after';
  /** Optional room-level opening clearance zones to highlight blocked door swings / windows */
  clearanceZones?: ArchitecturalClearanceZone[];
  /** When rendering a zoomed single room, pass localCoords=true so room (0,0) maps to tx(0), ty(0) */
  localCoords?: boolean;
}

/**
 * Renders wall-cutout doors with quarter-circle swing arcs + MD/D1 tags,
 * triple-line glazed windows & ventilators + W1/V1 tags,
 * plus optional Remedy Before/After overlays and Furniture Clearance conflict sweeps.
 */
export const ArchitecturalOpeningsSvg: React.FC<ArchitecturalOpeningsSvgProps> = ({
  rooms,
  openingsByRoomId,
  tx,
  ty,
  pxPerFt,
  theme = 'vellum',
  showTags = true,
  remediatedRoomIds,
  remedyMode = 'none',
  clearanceZones = [],
  localCoords = false,
}) => {
  const isDark = theme === 'obsidian';
  const cutoutFill = isDark ? '#101A16' : '#FFFFFF';
  const doorStroke = isDark ? '#E8B86D' : '#B45309';
  const winStroke = isDark ? '#5EEAD4' : '#0F766E';
  const ventStroke = isDark ? '#94A3B8' : '#475569';

  return (
    <g data-architectural-openings="true" pointerEvents="none">
      {/* Live Furniture Clearance Conflict Overlays (Door Swing / Window Light / Column Keep-out) */}
      {clearanceZones.map((cz) => {
        if (!cz.blocked) return null;
        const room = rooms.find((r) => r.id === cz.roomId);
        if (!room) return null;
        const ox = localCoords ? 0 : room.x;
        const oy = localCoords ? 0 : room.y;
        const x = tx(ox + cz.xFt);
        const y = ty(oy + cz.yFt);
        const w = Math.max(6, cz.widthFt * pxPerFt);
        const h = Math.max(6, cz.depthFt * pxPerFt);
        const isCritical = cz.kind === 'door_swing' || cz.kind === 'column_keepout';
        const color = isCritical ? '#DC2626' : '#D97706';
        return (
          <g key={cz.id} data-clearance-conflict="true">
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              fill={color}
              fillOpacity={0.18}
              stroke={color}
              strokeWidth="1.25"
              strokeDasharray="3 2"
            />
            {w >= 38 && h >= 18 && (
              <text
                x={x + w / 2}
                y={y + h / 2 + 2.5}
                textAnchor="middle"
                fontSize={pxPerFt >= 18 ? '8' : '6.2'}
                fontWeight="700"
                fill={color}
                fontFamily="JetBrains Mono, monospace"
              >
                {cz.kind === 'door_swing' ? 'SWING BLOCKED' : cz.kind === 'column_keepout' ? 'COL CLASH' : 'WIN BLOCKED'}
              </text>
            )}
          </g>
        );
      })}

      {/* Doors, Windows & Ventilators carved directly into walls */}
      {rooms.map((room) => {
        const ops = openingsByRoomId[room.id] || room.openings || [];
        if (ops.length === 0) return null;
        const baseX = localCoords ? 0 : room.x;
        const baseY = localCoords ? 0 : room.y;
        const isRemediatedAfter = remedyMode === 'after' && Boolean(remediatedRoomIds?.has(room.id));

        return (
          <g key={`ops_${room.id}`}>
            {ops.map((op) => {
              const isHoriz = op.wall === 'N' || op.wall === 'S';
              const wLen = isHoriz ? room.width : room.height;
              const spanFt = Math.max(1.4, Math.min(wLen - 0.3, op.widthFt || (op.kind === 'door' ? 3.0 : 4.0)));
              const offFt = Math.max(spanFt / 2 + 0.15, Math.min(wLen - spanFt / 2 - 0.15, op.offsetFt));
              const spanPx = spanFt * pxPerFt;
              const wallGapPx = Math.max(4.5, Math.min(11, 0.78 * pxPerFt));

              const cx = isHoriz
                ? tx(baseX + offFt)
                : tx(baseX + (op.wall === 'W' ? 0 : room.width));
              const cy = isHoriz
                ? ty(baseY + (op.wall === 'N' ? 0 : room.height))
                : ty(baseY + offFt);

              const x1 = isHoriz ? cx - spanPx / 2 : cx;
              const y1 = isHoriz ? cy : cy - spanPx / 2;
              const x2 = isHoriz ? cx + spanPx / 2 : cx;
              const y2 = isHoriz ? cy : cy + spanPx / 2;

              if (op.kind === 'door') {
                const swingInSign = op.swingDir === 'out' ? -1 : 1;
                const nx = op.wall === 'W' ? swingInSign : op.wall === 'E' ? -swingInSign : 0;
                const ny = op.wall === 'N' ? swingInSign : op.wall === 'S' ? -swingInSign : 0;
                const isSliding = op.leafStyle === 'sliding' || op.swingDir === 'sliding';
                const isDouble = op.leafStyle === 'double' || op.leafStyle === 'french';
                const activeStroke = isRemediatedAfter ? '#9E533B' : doorStroke;

                // Hinge & arc geometry for single-leaf doors
                const hingeRight = op.hingeSide === 'right';
                const hx = hingeRight ? x2 : x1;
                const hy = hingeRight ? y2 : y1;
                const latchX = hingeRight ? x1 : x2;
                const latchY = hingeRight ? y1 : y2;
                const leafEndX = hx + nx * spanPx;
                const leafEndY = hy + ny * spanPx;

                // Compute correct SVG arc sweep flag so quarter-circle bows cleanly between leaf tip and latch
                const v1x = leafEndX - hx;
                const v1y = leafEndY - hy;
                const v2x = latchX - hx;
                const v2y = latchY - hy;
                const cross = v1x * v2y - v1y * v2x;
                const sweepFlag = cross >= 0 ? 1 : 0;

                const tagX = cx + (isHoriz ? 0 : nx * 9);
                const tagY = cy + (isHoriz ? ny * 9 + 2.5 : 2.5);

                return (
                  <g key={op.id}>
                    {/* Wall Cutout */}
                    <rect
                      x={isHoriz ? x1 : cx - wallGapPx / 2}
                      y={isHoriz ? cy - wallGapPx / 2 : y1}
                      width={isHoriz ? spanPx : wallGapPx}
                      height={isHoriz ? wallGapPx : spanPx}
                      fill={cutoutFill}
                    />
                    {/* Remedy Copper/Brass Threshold Cutoff Strip in Post-Remedy View */}
                    {isRemediatedAfter && (
                      <line
                        x1={x1}
                        y1={cy}
                        x2={x2}
                        y2={isHoriz ? cy : y2}
                        stroke="#B8954F"
                        strokeWidth="2.8"
                        strokeDasharray="3 1.5"
                      />
                    )}
                    {isSliding ? (
                      <>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={cx + (isHoriz ? spanPx * 0.1 : 0)}
                          y2={cy + (isHoriz ? 0 : spanPx * 0.1)}
                          stroke={activeStroke}
                          strokeWidth="1.8"
                        />
                        <line
                          x1={cx - (isHoriz ? spanPx * 0.1 : 0) + (isHoriz ? 0 : 2.2)}
                          y1={cy - (isHoriz ? 0 : spanPx * 0.1) + (isHoriz ? 2.2 : 0)}
                          x2={x2 + (isHoriz ? 0 : 2.2)}
                          y2={y2 + (isHoriz ? 2.2 : 0)}
                          stroke={activeStroke}
                          strokeWidth="1.8"
                        />
                      </>
                    ) : isDouble ? (
                      <>
                        <line x1={x1} y1={y1} x2={x1 + (nx * spanPx) / 2} y2={y1 + (ny * spanPx) / 2} stroke={activeStroke} strokeWidth="1.5" />
                        <line x1={x2} y1={y2} x2={x2 + (nx * spanPx) / 2} y2={y2 + (ny * spanPx) / 2} stroke={activeStroke} strokeWidth="1.5" />
                        <path
                          d={`M ${x1 + (nx * spanPx) / 2} ${y1 + (ny * spanPx) / 2} Q ${cx + (nx * spanPx) / 2} ${cy + (ny * spanPx) / 2} ${cx} ${cy}`}
                          fill="none"
                          stroke={activeStroke}
                          strokeWidth="0.9"
                          strokeDasharray="2.5 2"
                          strokeOpacity="0.72"
                        />
                        <path
                          d={`M ${x2 + (nx * spanPx) / 2} ${y2 + (ny * spanPx) / 2} Q ${cx + (nx * spanPx) / 2} ${cy + (ny * spanPx) / 2} ${cx} ${cy}`}
                          fill="none"
                          stroke={activeStroke}
                          strokeWidth="0.9"
                          strokeDasharray="2.5 2"
                          strokeOpacity="0.72"
                        />
                      </>
                    ) : (
                      <>
                        <line
                          x1={hx}
                          y1={hy}
                          x2={leafEndX}
                          y2={leafEndY}
                          stroke={activeStroke}
                          strokeWidth="1.65"
                          strokeLinecap="round"
                        />
                        <path
                          d={`M ${leafEndX} ${leafEndY} A ${spanPx} ${spanPx} 0 0 ${sweepFlag} ${latchX} ${latchY}`}
                          fill="none"
                          stroke={activeStroke}
                          strokeWidth="0.95"
                          strokeDasharray="2.8 2"
                          strokeOpacity="0.72"
                        />
                      </>
                    )}
                    {/* Opening Tag Code (MD / D1 / D2) */}
                    {showTags && op.code && pxPerFt >= 7.5 && (
                      <text
                        x={tagX}
                        y={tagY}
                        textAnchor="middle"
                        fontSize={pxPerFt >= 16 ? '7.5' : '6.2'}
                        fontWeight="700"
                        fill={activeStroke}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {op.code}
                      </text>
                    )}
                  </g>
                );
              }

              // Window or Ventilator: Wall cutout + triple glazing bars + tag
              const stroke = op.kind === 'ventilator' ? ventStroke : winStroke;
              const sillThick = Math.max(3.6, Math.min(7.5, wallGapPx * 0.72));
              const outX = op.wall === 'W' ? -1 : op.wall === 'E' ? 1 : 0;
              const outY = op.wall === 'N' ? -1 : op.wall === 'S' ? 1 : 0;
              return (
                <g key={op.id}>
                  <rect
                    x={isHoriz ? x1 : cx - sillThick / 2}
                    y={isHoriz ? cy - sillThick / 2 : y1}
                    width={isHoriz ? spanPx : sillThick}
                    height={isHoriz ? sillThick : spanPx}
                    fill={cutoutFill}
                    stroke={stroke}
                    strokeWidth="1.15"
                  />
                  {/* Center Glazing Mullion Bar */}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={stroke}
                    strokeWidth={op.kind === 'ventilator' ? '1.1' : '1.6'}
                    strokeDasharray={op.kind === 'ventilator' ? '2.5 2' : undefined}
                  />
                  {showTags && op.code && pxPerFt >= 7.5 && (
                    <text
                      x={cx + outX * 9}
                      y={cy + outY * 8 + 2.5}
                      textAnchor="middle"
                      fontSize={pxPerFt >= 16 ? '7.5' : '6.2'}
                      fontWeight="700"
                      fill={stroke}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {op.code}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
};
