import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
  Terminal,
  X,
  Moon,
  Sun,
  Zap,
} from 'lucide-react';
import {
  CAD_COMMAND_CATALOG,
  matchCommands,
  QUICK_BAR_COMMAND_IDS,
} from '../engine/cadCommandEngine';
import { CadCommandDef, Point2D } from '../types/vastu';

export interface CadConsoleLogEntry {
  id: string;
  kind: 'cmd' | 'info' | 'ok' | 'warn';
  text: string;
}

interface CadCommandConsoleProps {
  activeCommandId: string | null;
  promptText: string;
  inputValue: string;
  onInputChange: (val: string) => void;
  onSubmitInput: (raw: string) => void;
  onDispatchCommand: (cmdId: string) => void;
  onCancelCommand: () => void;
  logs: CadConsoleLogEntry[];
  commandHistory: string[];
  cursorPt: Point2D;
  gridEnabled: boolean;
  orthoEnabled: boolean;
  polarEnabled: boolean;
  osnapEnabled: boolean;
  dynInputEnabled: boolean;
  darkSheetEnabled: boolean;
  doubleWallThicknessIn: number;
  onToggleGrid: () => void;
  onToggleOrtho: () => void;
  onTogglePolar: () => void;
  onToggleOsnap: () => void;
  onToggleDyn: () => void;
  onToggleDarkSheet: () => void;
  onCycleWallThickness: () => void;
  onOpenRadial: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

export const CadCommandConsole: React.FC<CadCommandConsoleProps> = ({
  activeCommandId,
  promptText,
  inputValue,
  onInputChange,
  onSubmitInput,
  onDispatchCommand,
  onCancelCommand,
  logs,
  commandHistory,
  cursorPt,
  gridEnabled,
  orthoEnabled,
  polarEnabled,
  osnapEnabled,
  dynInputEnabled,
  darkSheetEnabled,
  doubleWallThicknessIn,
  onToggleGrid,
  onToggleOrtho,
  onTogglePolar,
  onToggleOsnap,
  onToggleDyn,
  onToggleDarkSheet,
  onCycleWallThickness,
  onOpenRadial,
  inputRef,
}) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [selectedAcIdx, setSelectedAcIdx] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const suggestions: CadCommandDef[] = useMemo(() => {
    if (!inputValue.trim() || activeCommandId) return [];
    if (/^[@\d.,<-]/.test(inputValue.trim())) return [];
    return matchCommands(inputValue);
  }, [inputValue, activeCommandId]);

  const quickCommands = useMemo(
    () =>
      QUICK_BAR_COMMAND_IDS.map((id) => CAD_COMMAND_CATALOG.find((c) => c.id === id)).filter(
        (c): c is CadCommandDef => Boolean(c)
      ),
    []
  );

  useEffect(() => {
    setSelectedAcIdx(0);
  }, [inputValue]);

  useEffect(() => {
    if (historyOpen) logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length, historyOpen]);

  const lastLog = logs[logs.length - 1];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onInputChange('');
      setHistoryIdx(-1);
      onCancelCommand();
      return;
    }
    if (e.key === 'Tab' && suggestions.length > 0) {
      e.preventDefault();
      const pick = suggestions[selectedAcIdx] || suggestions[0];
      onInputChange('');
      onDispatchCommand(pick.id);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setSelectedAcIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (commandHistory.length > 0) {
        const nextIdx = Math.min(commandHistory.length - 1, historyIdx + 1);
        setHistoryIdx(nextIdx);
        onInputChange(commandHistory[commandHistory.length - 1 - nextIdx] || '');
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setSelectedAcIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        onInputChange(commandHistory[commandHistory.length - 1 - nextIdx] || '');
      } else {
        setHistoryIdx(-1);
        onInputChange('');
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestions.length > 0 && !activeCommandId && selectedAcIdx > 0) {
        const pick = suggestions[selectedAcIdx];
        onInputChange('');
        onDispatchCommand(pick.id);
        return;
      }
      setHistoryIdx(-1);
      onSubmitInput(inputValue);
    }
  };

  return (
    <div className="relative bg-[#161210] text-[#F7F2EC] border border-[#3A2F29] rounded-xl shadow-lg select-none z-30">
      {/* Expandable Command History Log */}
      {historyOpen && (
        <div className="absolute bottom-full left-0 right-0 mb-1.5 bg-[#161210]/98 border border-[#C86446]/45 rounded-lg shadow-2xl overflow-hidden z-40">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#3A2F29] text-[10px] font-mono uppercase tracking-[0.16em] text-[#DF8565]">
            <span>Command History</span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="text-[#A6998D] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto px-3 py-2 space-y-0.5 font-mono text-[11px]">
            {logs.length === 0 ? (
              <div className="text-[#8E8075]">
                Try AUTOARCH, XW, AD, TR, EX, O, RO, SC, AR, F, BG, ZZ, DD, JJ, CE, MA, B, I, X, QSEL, DAN, DRA, LE, DI, AA, LA...
              </div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.kind === 'cmd'
                      ? 'text-[#DF8565]'
                      : entry.kind === 'ok'
                      ? 'text-[#7DD3A8]'
                      : entry.kind === 'warn'
                      ? 'text-[#F5B971]'
                      : 'text-[#D6DBD7]'
                  }
                >
                  {entry.text}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        </div>
      )}

      {/* Alias Autocomplete Dropdown */}
      {isFocused && suggestions.length > 0 && (
        <div className="absolute bottom-full left-3 mb-1.5 w-[360px] max-w-[92vw] bg-[#1F1916] border border-[#C86446]/60 rounded-lg shadow-2xl py-1 z-50">
          {suggestions.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onInputChange('');
                onDispatchCommand(cmd.id);
              }}
              className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] cursor-pointer ${
                idx === selectedAcIdx ? 'bg-[#1F3A2E] text-white' : 'text-[#D6DBD7] hover:bg-[#1B2C24]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-semibold text-[#DF8565] w-16 shrink-0">
                  {cmd.id}
                </span>
                <span className="truncate font-medium">{cmd.label}</span>
                {cmd.badge && (
                  <span
                    className={`text-[9px] font-mono px-1 py-0.5 rounded ${
                      cmd.badge === 'PRO'
                        ? 'bg-[#C86446]/30 text-[#DF8565]'
                        : 'bg-[#C86446] text-[#9CC0CC]'
                    }`}
                  >
                    {cmd.badge}
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-[#8FA096] truncate max-w-[130px]">
                {cmd.description}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Row 1: Quick Alias Strip */}
      <div className="flex items-center gap-1 px-2.5 py-1.5 border-b border-[#25332B] overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={onOpenRadial}
          title="Open Radial Command Menu (Space or Right-Click on canvas)"
          className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded border border-[#C86446]/60 bg-[#C86446]/15 text-[#DF8565] hover:bg-[#C86446] hover:text-[#161210] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          RADIAL
        </button>
        <div className="h-3.5 w-px bg-[#3A2F29] mx-0.5 shrink-0" />
        {quickCommands.map((cmd) => {
          const isAct = activeCommandId === cmd.id;
          const isHero = cmd.id === 'AUTOARCH';
          return (
            <button
              key={cmd.id}
              type="button"
              onClick={() => onDispatchCommand(cmd.id)}
              title={`${cmd.label} (${cmd.aliases.join(' / ')}) — ${cmd.description}`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isHero
                  ? 'bg-[#C86446] text-[#161210] border-[#DF8565] font-bold hover:bg-[#DF8565]'
                  : isAct
                  ? 'bg-[#DF8565] text-[#161210] border-[#DF8565] font-bold'
                  : cmd.badge === 'YQ'
                  ? 'bg-[#193026] text-[#C9BEB3] border-[#2E5442] hover:bg-[#234536]'
                  : 'bg-[#231C18] text-[#D6DBD7] border-[#3A2F29] hover:bg-[#312621]'
              }`}
            >
              {isHero && <Zap className="w-2.5 h-2.5 fill-[#161210]" />}
              <span>{cmd.id}</span>
            </button>
          );
        })}
      </div>

      {/* Row 2: Live Command Line + Coordinates + Precision Toggles */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 flex-wrap lg:flex-nowrap">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            title="Expand command history"
            className="flex items-center gap-0.5 text-[#A6998D] hover:text-[#DF8565] cursor-pointer shrink-0"
          >
            <Terminal className="w-3.5 h-3.5" />
            {historyOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>

          <span className="font-mono text-[11px] font-semibold text-[#DF8565] whitespace-nowrap shrink-0">
            {activeCommandId ? `${activeCommandId}:` : 'CMD:'}
          </span>

          <div className="relative flex-1 min-w-[140px]">
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setTimeout(() => setIsFocused(false), 120)}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={promptText || 'Alias (AUTOARCH, XW, TR, EX, O, CE, MA, B, I, X, DAN, LE, AA) or @dist<ang...'}
              className="w-full bg-[#110E0C] text-[#F7F2EC] placeholder:text-[#8E8075] font-mono text-[11.5px] px-2 py-1 rounded border border-[#3A2F29] focus:border-[#C86446] focus:outline-none tabular-nums"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {activeCommandId && (
            <button
              type="button"
              onClick={onCancelCommand}
              className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#5A2424] text-[#FAD1D1] border border-[#8A3B3B] hover:bg-[#702E2E] cursor-pointer shrink-0"
            >
              ESC
            </button>
          )}

          {lastLog && !activeCommandId && (
            <span
              className={`hidden xl:inline-block font-mono text-[10px] truncate max-w-[230px] ${
                lastLog.kind === 'ok'
                  ? 'text-[#7DD3A8]'
                  : lastLog.kind === 'warn'
                  ? 'text-[#F5B971]'
                  : 'text-[#8FA096]'
              }`}
              title={lastLog.text}
            >
              {lastLog.text}
            </span>
          )}
        </div>

        {/* Right: Coordinates + Precision Mode Toggles */}
        <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
          <span className="px-2 py-0.5 rounded bg-[#110E0C] border border-[#3A2F29] text-[#DF8565] tabular-nums whitespace-nowrap">
            X {cursorPt.x.toFixed(1)}′ · Y {cursorPt.y.toFixed(1)}′
          </span>
          <button
            type="button"
            onClick={onCycleWallThickness}
            title="Switch YQArch double-line wall thickness (4.5 / 6 / 9 / 12 in)"
            className="px-1.5 py-0.5 rounded border border-[#364A3F] bg-[#231C18] text-[#C9BEB3] hover:bg-[#24362D] cursor-pointer tabular-nums whitespace-nowrap"
          >
            {doubleWallThicknessIn}&quot;W
          </button>
          {(
            [
              ['GRID', gridEnabled, onToggleGrid, 'Snap Grid (F7)'],
              ['ORTHO', orthoEnabled, onToggleOrtho, 'Ortho Lock 90° (F8)'],
              ['POLAR', polarEnabled, onTogglePolar, 'Polar Tracking 15° (F10)'],
              ['SNAP', osnapEnabled, onToggleOsnap, 'Object Snap (F3)'],
              ['DYN', dynInputEnabled, onToggleDyn, 'Dynamic Cursor Readout (F12)'],
            ] as const
          ).map(([label, active, onClick, title]) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              title={title}
              className={`px-1.5 py-0.5 rounded border cursor-pointer whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#C86446] text-[#DF8565] border-[#C86446]/60'
                  : 'bg-[#231C18] text-[#7D8C84] border-[#3A2F29] hover:text-[#D6DBD7]'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onToggleDarkSheet}
            title="Toggle Light Paper / Dark Blueprint CAD Sheet"
            className="p-1 rounded border border-[#3A2F29] bg-[#231C18] text-[#DF8565] hover:bg-[#312621] cursor-pointer"
          >
            {darkSheetEnabled ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
          </button>
        </div>
      </div>
    </div>
  );
};
