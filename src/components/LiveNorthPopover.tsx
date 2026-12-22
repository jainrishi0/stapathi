import React, { useEffect, useRef, useState } from 'react';
import { Check, Compass, Lock, RotateCcw, RotateCw, Unlock, X } from 'lucide-react';

interface LiveNorthPopoverProps {
  open: boolean;
  northAngleDeg: number;
  northConfirmed: boolean;
  overallScore: number;
  disabled?: boolean;
  onClose: () => void;
  onChangeNorth: (angleDeg: number, confirmed?: boolean) => Promise<void>;
}

const CARDINAL_SNAPS = [
  { label: '0° N', angle: 0 },
  { label: '90° E', angle: 90 },
  { label: '180° S', angle: 180 },
  { label: '270° W', angle: 270 },
];

export const LiveNorthPopover: React.FC<LiveNorthPopoverProps> = ({
  open,
  northAngleDeg,
  northConfirmed,
  overallScore,
  disabled = false,
  onClose,
  onChangeNorth,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const draftAngleRef = useRef(northAngleDeg);
  const sliderCommitTimerRef = useRef<number | null>(null);
  const [draftAngle, setDraftAngle] = useState(northAngleDeg);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraftAngle(northAngleDeg);
      draftAngleRef.current = northAngleDeg;
    }
  }, [northAngleDeg]);

  useEffect(() => {
    return () => {
      if (sliderCommitTimerRef.current) {
        window.clearTimeout(sliderCommitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const commitAngle = (angle: number, confirmed = northConfirmed) => {
    if (disabled) return;
    if (sliderCommitTimerRef.current) {
      window.clearTimeout(sliderCommitTimerRef.current);
      sliderCommitTimerRef.current = null;
    }
    const normalized = ((Math.round(angle) % 360) + 360) % 360;
    draftAngleRef.current = normalized;
    setDraftAngle(normalized);
    if (normalized === northAngleDeg && confirmed === northConfirmed) return;
    void onChangeNorth(normalized, confirmed);
  };

  const computeAngleFromPointer = (clientX: number, clientY: number): number | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rad = Math.atan2(clientX - cx, -(clientY - cy));
    let deg = Math.round(((rad * 180) / Math.PI + 360) % 360);
    // Gentle 3° snap near cardinal axes
    if (deg % 90 <= 3 || deg % 90 >= 87) {
      deg = (Math.round(deg / 90) * 90) % 360;
    }
    return deg;
  };

  const updateDraftFromPointer = (clientX: number, clientY: number) => {
    if (disabled) return;
    const deg = computeAngleFromPointer(clientX, clientY);
    if (deg === null) return;
    draftAngleRef.current = deg;
    setDraftAngle(deg);
  };

  const finishDialDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    commitAngle(draftAngleRef.current, northConfirmed);
  };

  const nudge = (delta: number) => {
    if (disabled) return;
    const next = ((draftAngleRef.current + delta) % 360 + 360) % 360;
    commitAngle(next, northConfirmed);
  };

  const handleSliderChange = (nextVal: number) => {
    if (disabled) return;
    draftAngleRef.current = nextVal;
    setDraftAngle(nextVal);
    if (sliderCommitTimerRef.current) {
      window.clearTimeout(sliderCommitTimerRef.current);
    }
    sliderCommitTimerRef.current = window.setTimeout(() => {
      commitAngle(draftAngleRef.current, northConfirmed);
    }, 220);
  };

  return (
    <div
      ref={containerRef}
      className="absolute left-0 top-full mt-2.5 z-40 w-[308px] bg-[#161210] text-[#F1E9E0] border border-[#3B2E27] rounded-xl shadow-2xl overflow-hidden"
      role="dialog"
      aria-label="Live True North Calibration"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#2E2520] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#DF8565]" />
          <span className="text-xs font-semibold text-[#F7F2EC]">True North Calibration</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[#8D9D93] hover:text-white cursor-pointer"
          aria-label="Close North calibration"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive SVG Compass Dial */}
      <div className="p-4 space-y-3.5">
        {disabled && (
          <div className="px-2.5 py-1.5 text-[11px] bg-[#241E12] border border-[#5B4721] text-[#E6D5A9] rounded-md">
            Project is finalized. Reopen it from the banner above to adjust True North.
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <svg
            ref={svgRef}
            viewBox="0 0 132 132"
            className={`w-[116px] h-[116px] shrink-0 select-none ${
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-crosshair'
            }`}
            onPointerDown={(e) => {
              if (disabled) return;
              draggingRef.current = true;
              (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
              updateDraftFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              updateDraftFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={() => finishDialDrag()}
            onPointerCancel={() => finishDialDrag()}
          >
            <circle cx="66" cy="66" r="58" fill="#15201B" stroke="#2D4338" strokeWidth="1.25" />
            <circle cx="66" cy="66" r="44" fill="none" stroke="#24352C" strokeWidth="1" strokeDasharray="2 3" />
            {/* Tick Marks */}
            {Array.from({ length: 24 }).map((_, i) => {
              const a = (i * 15 * Math.PI) / 180;
              const isMajor = i % 6 === 0;
              const r1 = isMajor ? 50 : 54;
              const r2 = 58;
              return (
                <line
                  key={i}
                  x1={66 + Math.sin(a) * r1}
                  y1={66 - Math.cos(a) * r1}
                  x2={66 + Math.sin(a) * r2}
                  y2={66 - Math.cos(a) * r2}
                  stroke={isMajor ? '#C86446' : '#3C5247'}
                  strokeWidth={isMajor ? 1.5 : 1}
                />
              );
            })}
            {/* Rotating Needle */}
            <g transform={`rotate(${draftAngle} 66 66)`}>
              <polygon points="66,14 72,66 60,66" fill="#C86446" />
              <polygon points="66,118 71,66 61,66" fill="#2F453A" />
              <circle cx="66" cy="66" r="5" fill="#161210" stroke="#DF8565" strokeWidth="1.5" />
              <text
                x="66"
                y="34"
                textAnchor="middle"
                fill="#161210"
                fontSize="8.5"
                fontWeight="700"
                fontFamily="monospace"
              >
                N
              </text>
            </g>
          </svg>

          <div className="flex-1 space-y-2.5">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#8C9D92]">
                Active Bearing
              </div>
              <div className="font-mono text-2xl font-semibold text-[#F7F2EC] tabular-nums">
                {draftAngle}°
              </div>
              <div className="font-mono text-[11px] text-[#6FD6A8] tabular-nums mt-0.5">
                Live Score {overallScore}/100
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => nudge(-5)}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-mono bg-[#18251E] hover:bg-[#22342A] border border-[#2A3F34] rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3 h-3 text-[#DF8565]" />
                -5°
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => nudge(5)}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-mono bg-[#18251E] hover:bg-[#22342A] border border-[#2A3F34] rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                +5°
                <RotateCw className="w-3 h-3 text-[#DF8565]" />
              </button>
            </div>
          </div>
        </div>

        {/* Fine Range Slider */}
        <div>
          <input
            type="range"
            min={0}
            max={359}
            step={1}
            disabled={disabled}
            value={draftAngle}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            onPointerUp={() => commitAngle(draftAngleRef.current, northConfirmed)}
            onKeyUp={() => commitAngle(draftAngleRef.current, northConfirmed)}
            aria-label="True North angle in degrees"
            className="w-full accent-[#C86446] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          />
        </div>

        {/* Cardinal Quick Snaps */}
        <div className="grid grid-cols-4 gap-1.5">
          {CARDINAL_SNAPS.map((snap) => {
            const active = draftAngle === snap.angle;
            return (
              <button
                key={snap.label}
                type="button"
                disabled={disabled}
                onClick={() => commitAngle(snap.angle, northConfirmed)}
                className={`py-1.5 text-[11px] font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'bg-[#17231D] text-[#B7C4BC] hover:bg-[#203028] border border-[#273A30]'
                }`}
              >
                {snap.label}
              </button>
            );
          })}
        </div>

        {/* Confirm / Lock North Action */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => commitAngle(draftAngleRef.current, !northConfirmed)}
          className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            northConfirmed
              ? 'bg-[#1D3B2D] text-[#7BE2B3] border border-[#2D5944]'
              : 'bg-[#C86446] hover:bg-[#B8964E] text-[#161210] font-semibold'
          }`}
        >
          {northConfirmed ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>True North Verified</span>
              <Lock className="w-3 h-3 ml-0.5 opacity-80" />
            </>
          ) : (
            <>
              <Unlock className="w-3.5 h-3.5" />
              <span>Confirm True North ({draftAngle}°)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
