import React, { useState } from 'react';
import { X } from 'lucide-react';

interface RadialSector {
  id: string;
  label: string;
  subLabel: string;
  items: Array<{ cmdId: string; label: string; hint: string }>;
}

const RADIAL_SECTORS: RadialSector[] = [
  {
    id: 'yqarch',
    label: 'YQArch',
    subLabel: 'Macros',
    items: [
      { cmdId: 'AUTOARCH', label: 'Auto-Arch!', hint: 'PRO' },
      { cmdId: 'XW', label: '2-Line Wall', hint: 'XW' },
      { cmdId: 'AD', label: 'Auto Door', hint: 'AD' },
      { cmdId: 'BG', label: 'Axis Grid', hint: 'BG' },
      { cmdId: 'ZZ', label: 'Auto Cols', hint: 'ZZ' },
      { cmdId: 'DD', label: 'Auto Dims', hint: 'DD' },
      { cmdId: 'JJ', label: 'Furnish', hint: 'JJ' },
      { cmdId: 'CE', label: 'False Ceil', hint: 'CE' },
    ],
  },
  {
    id: 'modify',
    label: 'Modify',
    subLabel: 'Precision',
    items: [
      { cmdId: 'TR', label: 'Trim', hint: 'TR' },
      { cmdId: 'EX', label: 'Extend', hint: 'EX' },
      { cmdId: 'O', label: 'Offset', hint: 'O' },
      { cmdId: 'RO', label: 'Rotate', hint: 'RO' },
      { cmdId: 'SC', label: 'Scale', hint: 'SC' },
      { cmdId: 'AR', label: 'Array', hint: 'AR' },
      { cmdId: 'F', label: 'Fillet', hint: 'F' },
      { cmdId: 'MA', label: 'Match Prop', hint: 'MA' },
      { cmdId: 'X', label: 'Explode', hint: 'X' },
      { cmdId: 'J', label: 'Join', hint: 'J' },
    ],
  },
  {
    id: 'draw',
    label: 'Draw',
    subLabel: 'Primitives',
    items: [
      { cmdId: 'L', label: 'Line', hint: 'L' },
      { cmdId: 'PL', label: 'Polyline', hint: 'PL' },
      { cmdId: 'REC', label: 'Rectangle', hint: 'REC' },
      { cmdId: 'C', label: 'Circle', hint: 'C' },
      { cmdId: 'A', label: '3-Pt Arc', hint: 'A' },
      { cmdId: 'POL', label: 'Polygon', hint: 'POL' },
      { cmdId: 'XL', label: 'XLine Guide', hint: 'XL' },
      { cmdId: 'REVCLOUD', label: 'Rev Cloud', hint: 'RC' },
    ],
  },
  {
    id: 'library',
    label: 'Library',
    subLabel: 'Hatch/Blk',
    items: [
      { cmdId: 'TC', label: 'Hatches', hint: 'TC' },
      { cmdId: 'YQ', label: 'Symbols', hint: 'YQ' },
      { cmdId: 'B', label: 'Make Block', hint: 'B' },
      { cmdId: 'I', label: 'Insert Blk', hint: 'I' },
      { cmdId: 'ZX', label: 'Fixtures', hint: 'ZX' },
      { cmdId: 'ST', label: 'Staircase', hint: 'ST' },
    ],
  },
  {
    id: 'annotate',
    label: 'Annotate',
    subLabel: 'Dim & Tag',
    items: [
      { cmdId: 'DLI', label: 'Linear Dim', hint: 'DLI' },
      { cmdId: 'DAL', label: 'Aligned Dim', hint: 'DAL' },
      { cmdId: 'DAN', label: 'Angle Dim', hint: 'DAN' },
      { cmdId: 'DRA', label: 'Radius Dim', hint: 'DRA' },
      { cmdId: 'T', label: 'Text Note', hint: 'T' },
      { cmdId: 'LE', label: 'Leader', hint: 'LE' },
      { cmdId: 'ELV', label: 'Level Datum', hint: 'ELV' },
    ],
  },
  {
    id: 'inquiry',
    label: 'Tools',
    subLabel: 'Layer/View',
    items: [
      { cmdId: 'DI', label: 'Distance', hint: 'DI' },
      { cmdId: 'AA', label: 'Area Poly', hint: 'AA' },
      { cmdId: 'LIST', label: 'List Info', hint: 'LI' },
      { cmdId: 'LA', label: 'Layers', hint: 'LA' },
      { cmdId: 'QSEL', label: 'Quick Sel', hint: 'QSEL' },
      { cmdId: 'ZE', label: 'Zoom Fit', hint: 'ZE' },
      { cmdId: 'UNDO', label: 'Undo', hint: 'U' },
      { cmdId: 'ELEV', label: 'Elevations', hint: 'ELEV' },
    ],
  },
];

interface CadRadialMenuProps {
  open: boolean;
  screenX: number;
  screenY: number;
  onClose: () => void;
  onSelectCommand: (cmdId: string) => void;
}

export const CadRadialMenu: React.FC<CadRadialMenuProps> = ({
  open,
  screenX,
  screenY,
  onClose,
  onSelectCommand,
}) => {
  const [activeSectorId, setActiveSectorId] = useState<string>('yqarch');

  if (!open) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cx = Math.max(185, Math.min(vw - 185, screenX));
  const cy = Math.max(185, Math.min(vh - 185, screenY));
  const innerRadius = 78;
  const outerRadius = 152;
  const activeSector = RADIAL_SECTORS.find((s) => s.id === activeSectorId) || RADIAL_SECTORS[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/25"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="fixed pointer-events-none"
        style={{ left: cx, top: cy, width: 0, height: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle backing ring */}
        <div
          className="absolute rounded-full bg-[#161210]/88 backdrop-blur-md border border-[#C86446]/45 shadow-2xl pointer-events-auto"
          style={{
            width: 364,
            height: 364,
            left: -182,
            top: -182,
          }}
        />

        {/* Center close hub */}
        <button
          type="button"
          onClick={onClose}
          title="Close radial menu (Esc)"
          className="absolute -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-[#2B211C] border border-[#DF8565] text-[#DF8565] hover:bg-[#DF8565] hover:text-[#161210] flex items-center justify-center shadow-lg cursor-pointer pointer-events-auto transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Inner Ring: 6 Primary Sectors */}
        {RADIAL_SECTORS.map((sec, idx) => {
          const ang = ((idx * 60 - 90) * Math.PI) / 180;
          const x = Math.cos(ang) * innerRadius;
          const y = Math.sin(ang) * innerRadius;
          const isAct = sec.id === activeSector.id;
          return (
            <button
              key={sec.id}
              type="button"
              onMouseEnter={() => setActiveSectorId(sec.id)}
              onClick={() => setActiveSectorId(sec.id)}
              style={{ left: x, top: y }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-[58px] h-[58px] rounded-full border flex flex-col items-center justify-center cursor-pointer pointer-events-auto transition-all ${
                isAct
                  ? 'bg-[#C86446] text-[#161210] border-[#F7F2EC] shadow-lg scale-105'
                  : 'bg-[#231C18] text-[#F7F2EC] border-[#42352E] hover:border-[#C86446]'
              }`}
            >
              <span className="text-[10px] font-semibold leading-tight">{sec.label}</span>
              <span className={`text-[8.5px] font-mono leading-tight ${isAct ? 'text-[#161210]/80' : 'text-[#A6998D]'}`}>
                {sec.subLabel}
              </span>
            </button>
          );
        })}

        {/* Outer Ring: Sub-Commands */}
        {activeSector.items.map((item, idx) => {
          const total = activeSector.items.length;
          const ang = ((idx * (360 / total) - 90) * Math.PI) / 180;
          const x = Math.cos(ang) * outerRadius;
          const y = Math.sin(ang) * outerRadius;
          const isHero = item.cmdId === 'AUTOARCH';
          return (
            <button
              key={item.cmdId}
              type="button"
              onClick={() => {
                onSelectCommand(item.cmdId);
                onClose();
              }}
              style={{ left: x, top: y }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md shadow-md flex flex-col items-center cursor-pointer pointer-events-auto whitespace-nowrap transition-colors border ${
                isHero
                  ? 'bg-[#C86446] text-[#161210] border-[#F7F2EC] font-bold hover:bg-[#DF8565]'
                  : 'bg-[#C86446] hover:bg-[#DF8565] text-[#F7F2EC] hover:text-[#161210] border-[#C86446]/60'
              }`}
            >
              <span className="text-[10px] font-semibold leading-tight">{item.label}</span>
              <span className="text-[8.5px] font-mono opacity-80 leading-tight">{item.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
