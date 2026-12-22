import React, { useMemo, useState } from 'react';
import { Download, Layers, Printer, Scissors, X } from 'lucide-react';
import {
  buildElevationSvgString,
  computeElevationOrSection,
  ElevationViewId,
} from '../engine/elevationSectionEngine';
import { FloorPlan } from '../types/vastu';

interface ElevationSectionViewProps {
  floors: FloorPlan[];
  activeFloorIdx: number;
  projectName: string;
  cutXFt: number;
  cutYFt: number;
  stackAllFloors: boolean;
  onCutXChange: (x: number) => void;
  onCutYChange: (y: number) => void;
  onToggleStackAllFloors: () => void;
  onClose?: () => void;
  activeView?: ElevationViewId;
  onChangeView?: (view: ElevationViewId) => void;
}

const VIEW_TABS: Array<{ id: ElevationViewId; label: string; short: string }> = [
  { id: 'N', label: 'North Elevation', short: 'North' },
  { id: 'E', label: 'East Elevation', short: 'East' },
  { id: 'S', label: 'South Elevation', short: 'South' },
  { id: 'W', label: 'West Elevation', short: 'West' },
  { id: 'SEC_AA', label: 'Section A–A', short: 'Sec A–A' },
  { id: 'SEC_BB', label: 'Section B–B', short: 'Sec B–B' },
];

const FRAME_COLORS: Record<string, string> = {
  teak: '#7A4F2B',
  walnut: '#4B3425',
  matte_black: '#222624',
  champagne_brass: '#A98A47',
  white_upvc: '#E2E0D8',
};

export const ElevationSectionView: React.FC<ElevationSectionViewProps> = ({
  floors,
  activeFloorIdx,
  projectName,
  cutXFt,
  cutYFt,
  stackAllFloors,
  onCutXChange,
  onCutYChange,
  onToggleStackAllFloors,
  onClose,
  activeView,
  onChangeView,
}) => {
  const [internalView, setInternalView] = useState<ElevationViewId>('S');
  const viewId = activeView ?? internalView;
  const setViewId = (v: ElevationViewId) => {
    setInternalView(v);
    onChangeView?.(v);
  };

  const activeFloor = floors[activeFloorIdx] || floors[0];

  const projection = useMemo(
    () =>
      computeElevationOrSection({
        floors,
        activeFloorIdx,
        viewId,
        cutXFt,
        cutYFt,
        stackAllFloors,
      }),
    [floors, activeFloorIdx, viewId, cutXFt, cutYFt, stackAllFloors]
  );

  const px = 14;
  const padL = 96;
  const padR = 46;
  const padT = 32;
  const padB = 42;
  const svgW = Math.max(660, Math.round(projection.spanFt * px + padL + padR));
  const svgH = Math.max(320, Math.round(projection.totalHeightFt * px + padT + padB));
  const sx = (ft: number) => padL + ft * px;
  const sy = (ft: number) => svgH - padB - ft * px;

  const handleExportSvg = () => {
    const svgText = buildElevationSvgString(projection, projectName || 'Sthapati Residence');
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (projectName || 'sthapati').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${safeName}-${viewId.toLowerCase()}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintPlate = () => {
    const svgText = buildElevationSvgString(projection, projectName || 'Sthapati Residence');
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`<!doctype html><html><head><title>${projectName} — ${projection.title}</title>
      <style>
        @page { size: landscape; margin: 10mm; }
        body { margin: 0; padding: 16px; background: #FBF7F2; font-family: Georgia, serif; }
        .frame { border: 1.5px solid #A64E35; padding: 12px; background: #FBF7F2; }
        svg { width: 100%; height: auto; display: block; }
        .meta { display:flex; justify-content:space-between; margin-top:8px; font: 10px monospace; color:#5C6760; }
      </style></head><body>
      <div class="frame">${svgText}
      <div class="meta">
        <span>${projectName} · ${projection.title}</span>
        <span>Floors: ${projection.floorCount} · Span: ${projection.spanFt.toFixed(1)} ft · Height: ${projection.totalHeightFt.toFixed(1)} ft</span>
      </div></div>
      </body></html>`);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }, 150);
  };

  const roofY = projection.totalHeightFt - 3;
  const isSection = viewId === 'SEC_AA' || viewId === 'SEC_BB';

  return (
    <div className="bg-[#FBF7F2] border border-[#D4CCB8] rounded-xl overflow-hidden shadow-sm">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#161210] text-[#FBF7F2] border-b border-[#25352D]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Scissors className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-serif text-sm font-semibold tracking-tight whitespace-nowrap">
              {projection.title}
            </span>
            <span className="hidden md:inline font-mono text-[10px] text-[#B8C4BC] truncate">
              {projection.subtitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleStackAllFloors}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
              stackAllFloors
                ? 'bg-[#C86446] text-[#161210] border-[#DF8565]'
                : 'bg-[#1A2620] text-[#D8E0DA] border-[#33463C] hover:border-[#9E533B]'
            }`}
            title="Stack all project floors vertically"
          >
            <Layers className="w-3 h-3" />
            Stack Floors ({floors.length})
          </button>
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 bg-[#1A2620] text-[#FBF7F2] border border-[#33463C] hover:border-[#C86446] transition-colors"
          >
            <Download className="w-3 h-3" />
            SVG
          </button>
          <button
            type="button"
            onClick={handlePrintPlate}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 bg-[#A64E35] text-[#DF8565] border border-[#9E533B]/60 hover:bg-[#1C4735] transition-colors"
          >
            <Printer className="w-3 h-3" />
            Print Plate
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-[#B8C4BC] hover:text-[#FBF7F2] hover:bg-[#1F2E26] transition-colors"
              title="Close Elevations & Sections"
              aria-label="Close Elevations & Sections"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* View Tabs & Section Cut Sliders */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#F1EDE2] border-b border-[#DCD4C0]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {VIEW_TABS.map((tab) => {
            const active = viewId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewId(tab.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'bg-[#A64E35] text-[#FBF7F2] border-[#A64E35]'
                    : 'bg-[#FBF7F2] text-[#2A332E] border-[#D4CCB8] hover:border-[#9E533B]'
                }`}
              >
                {tab.short}
              </button>
            );
          })}
        </div>

        {isSection && activeFloor && (
          <div className="flex items-center gap-2 text-[11px] text-[#323C36]">
            {viewId === 'SEC_AA' ? (
              <label className="flex items-center gap-2 whitespace-nowrap">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7C5E22]">
                  Cut Y (A–A)
                </span>
                <input
                  type="range"
                  min={1}
                  max={Math.max(2, activeFloor.heightFt - 1)}
                  step={0.5}
                  value={cutYFt}
                  onChange={(e) => onCutYChange(Number(e.target.value))}
                  className="w-32 accent-[#9E533B]"
                />
                <span className="font-mono tabular-nums text-[11px] font-semibold w-12 text-right">
                  {cutYFt.toFixed(1)} ft
                </span>
              </label>
            ) : (
              <label className="flex items-center gap-2 whitespace-nowrap">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7C5E22]">
                  Cut X (B–B)
                </span>
                <input
                  type="range"
                  min={1}
                  max={Math.max(2, activeFloor.widthFt - 1)}
                  step={0.5}
                  value={cutXFt}
                  onChange={(e) => onCutXChange(Number(e.target.value))}
                  className="w-32 accent-[#9E533B]"
                />
                <span className="font-mono tabular-nums text-[11px] font-semibold w-12 text-right">
                  {cutXFt.toFixed(1)} ft
                </span>
              </label>
            )}
          </div>
        )}
      </div>

      {/* Orthographic Sheet Canvas */}
      <div className="p-3 bg-[#EFECE3] overflow-x-auto">
        <div className="bg-[#FBF7F2] border border-[#D4CCB8] rounded-lg shadow-inner p-2 min-w-[660px]">
          {projection.walls.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5C6760] font-mono">
              No rooms intersected at this cut plane. Drag the A–A / B–B cut line on the 2D plan or adjust the slider above.
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label={projection.title}
            >
              <defs>
                <pattern
                  id="elevCutHatch"
                  width="8"
                  height="8"
                  patternTransform="rotate(45)"
                  patternUnits="userSpaceOnUse"
                >
                  <line x1="0" y1="0" x2="0" y2="8" stroke="#161210" strokeWidth="1.6" />
                </pattern>
              </defs>

              <rect width={svgW} height={svgH} fill="#FBF7F2" />

              {/* Vertical subtle drafting guides every 10 ft */}
              {Array.from({ length: Math.floor(projection.spanFt / 10) + 1 }, (_, i) => i * 10).map((ft) => (
                <g key={`grid-${ft}`}>
                  <line
                    x1={sx(ft)}
                    y1={padT - 8}
                    x2={sx(ft)}
                    y2={sy(0)}
                    stroke="#E4DDD0"
                    strokeWidth="0.7"
                  />
                  <text
                    x={sx(ft)}
                    y={sy(0) + 16}
                    textAnchor="middle"
                    fontFamily="monospace"
                    fontSize="8.5"
                    fill="#78807A"
                  >
                    {ft}&apos;
                  </text>
                </g>
              ))}

              {/* Datum Levels */}
              {projection.datums.map((d) => {
                const yy = sy(d.yFt);
                return (
                  <g key={d.label}>
                    <line
                      x1={padL - 10}
                      y1={yy}
                      x2={svgW - padR + 10}
                      y2={yy}
                      stroke="#9E533B"
                      strokeWidth="0.7"
                      strokeDasharray="4 3"
                    />
                    <text
                      x={padL - 14}
                      y={yy + 3}
                      textAnchor="end"
                      fontFamily="monospace"
                      fontSize="8.2"
                      fill="#7C5E22"
                    >
                      {d.label}
                    </text>
                  </g>
                );
              })}

              {/* Plinth base band */}
              <rect
                x={sx(0)}
                y={sy(1.5)}
                width={projection.spanFt * px}
                height={1.5 * px}
                fill="#DDD6C7"
                stroke="#A64E35"
                strokeWidth="1.2"
              />

              {/* Ground Line */}
              <line
                x1={padL - 20}
                y1={sy(0)}
                x2={svgW - 18}
                y2={sy(0)}
                stroke="#161210"
                strokeWidth="2.4"
              />

              {/* Projected / Cut Walls */}
              {projection.walls.map((w) => {
                const fill =
                  w.kind === 'cut_poche'
                    ? 'url(#elevCutHatch)'
                    : w.kind === 'curved'
                      ? '#ECE6D8'
                      : w.kind === 'interior'
                        ? '#FFFFFF'
                        : '#F3EFE4';
                const strokeW = w.kind === 'cut_poche' ? 2 : 1.1;
                return (
                  <rect
                    key={w.id}
                    x={sx(w.xStart)}
                    y={sy(w.yTop)}
                    width={Math.max(2, (w.xEnd - w.xStart) * px)}
                    height={(w.yTop - w.yBottom) * px}
                    fill={fill}
                    stroke="#A64E35"
                    strokeWidth={strokeW}
                  />
                );
              })}

              {/* Structural Columns */}
              {projection.columns.map((c) => (
                <rect
                  key={c.id}
                  x={sx(c.xCenter - c.widthFt / 2)}
                  y={sy(c.yTop)}
                  width={Math.max(6, c.widthFt * px)}
                  height={(c.yTop - c.yBottom) * px}
                  fill="#C4CBC6"
                  fillOpacity={0.72}
                  stroke="#161210"
                  strokeWidth="1"
                />
              ))}

              {/* Staircases */}
              {projection.stairs.map((st) => {
                const steps = Math.min(20, Math.max(4, st.riserCount));
                const sw = (st.xEnd - st.xStart) * px;
                const sh = (st.yTop - st.yBottom) * px;
                const pts: string[] = [];
                for (let i = 0; i < steps; i++) {
                  const rx = sx(st.xStart) + (sw * i) / steps;
                  const ry = sy(st.yBottom) - (sh * i) / steps;
                  pts.push(`${rx.toFixed(1)},${ry.toFixed(1)}`, `${rx.toFixed(1)},${(ry - sh / steps).toFixed(1)}`);
                }
                pts.push(`${sx(st.xEnd).toFixed(1)},${sy(st.yTop).toFixed(1)}`);
                return (
                  <polyline
                    key={st.id}
                    points={pts.join(' ')}
                    fill="none"
                    stroke="#9E533B"
                    strokeWidth="2"
                  />
                );
              })}

              {/* Openings & Arches */}
              {projection.openings.map((op) => {
                const ow = op.widthFt * px;
                const oh = (op.yHead - op.ySill) * px;
                const x0 = sx(op.xCenter - op.widthFt / 2);
                const y0 = sy(op.yHead);
                const col = FRAME_COLORS[op.frameFinish] || '#7A4F2B';
                const r = Math.min(ow / 2, oh * 0.45);
                return (
                  <g key={op.id}>
                    {op.leafStyle === 'arch' ? (
                      <path
                        d={`M ${x0} ${y0 + oh} L ${x0} ${y0 + r} A ${ow / 2} ${r} 0 0 1 ${x0 + ow} ${y0 + r} L ${x0 + ow} ${y0 + oh} Z`}
                        fill="#E7EFF1"
                        stroke={col}
                        strokeWidth="2.3"
                      />
                    ) : (
                      <>
                        <rect
                          x={x0}
                          y={y0}
                          width={ow}
                          height={oh}
                          fill={op.kind === 'window' ? '#DCEBF0' : '#EFE7D8'}
                          stroke={col}
                          strokeWidth="2"
                        />
                        {op.kind === 'window' && (
                          <line
                            x1={x0 + ow / 2}
                            y1={y0}
                            x2={x0 + ow / 2}
                            y2={y0 + oh}
                            stroke={col}
                            strokeWidth="1"
                          />
                        )}
                      </>
                    )}
                    <text
                      x={sx(op.xCenter)}
                      y={y0 + oh / 2 + 3}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="7.5"
                      fill="#161210"
                    >
                      {op.code}
                    </text>
                  </g>
                );
              })}

              {/* Parapet Cap & Roof Slab */}
              <rect
                x={sx(0)}
                y={sy(projection.totalHeightFt)}
                width={projection.spanFt * px}
                height={3 * px}
                fill="#EAE5D8"
                stroke="#A64E35"
                strokeWidth="1.4"
              />
              <line
                x1={sx(-0.6)}
                y1={sy(roofY)}
                x2={sx(projection.spanFt + 0.6)}
                y2={sy(roofY)}
                stroke="#161210"
                strokeWidth="2.2"
              />

              {/* Room Labels inside Cross-Sections */}
              {projection.roomLabels.map((rl, i) => (
                <text
                  key={`${rl.text}-${i}`}
                  x={sx(rl.xFt)}
                  y={sy(rl.yFt)}
                  textAnchor="middle"
                  fontFamily="monospace"
                  fontSize="9"
                  fill="#A64E35"
                  fontWeight="600"
                >
                  {rl.text}
                </text>
              ))}
            </svg>
          )}
        </div>
      </div>

      {/* Concise Schedule Summary Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#FBF7F2] border-t border-[#DCD4C0] text-[10px] font-mono text-[#525E57] tabular-nums">
        <div className="flex items-center gap-4">
          <span>SPAN: {projection.spanFt.toFixed(1)} ft</span>
          <span>HEIGHT: {projection.totalHeightFt.toFixed(1)} ft</span>
          <span>FLOORS: {projection.floorCount}</span>
          <span>OPENINGS: {projection.openings.length}</span>
          <span>STAIRS: {projection.stairs.length}</span>
        </div>
        <span className="text-[#7C5E22]">
          {isSection ? 'Drag A–A / B–B dashed line on plan to relocate cut plane' : 'Auto-synced with live 2D/3D parametric geometry'}
        </span>
      </div>
    </div>
  );
};
