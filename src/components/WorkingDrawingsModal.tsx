import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BYLAW_PRESETS,
  BylawPresetId,
  computeCostedConstructionBoq,
  computeMunicipalCompliance,
  exportCostedBoqCsv,
  FinishTierId,
  formatInrCompact,
  inferPresetFromLocation,
} from '../engine/complianceBoqEngine';
import {
  buildGfcSheetSvg,
  GFC_SHEET_CATALOG,
  GfcSheetId,
} from '../engine/gfcSheetEngine';
import { UserProfile, VastuProject } from '../types/vastu';

interface WorkingDrawingsModalProps {
  open: boolean;
  onClose: () => void;
  project: VastuProject;
  profile: UserProfile | null;
  activeFloorIdx: number;
  onChangeFloorIdx?: (idx: number) => void;
}

export const WorkingDrawingsModal: React.FC<WorkingDrawingsModalProps> = ({
  open,
  onClose,
  project,
  profile,
  activeFloorIdx,
  onChangeFloorIdx,
}) => {
  const [sheetId, setSheetId] = useState<GfcSheetId>('A-102');
  const [revisionLabel, setRevisionLabel] = useState('R0');
  const [presetId, setPresetId] = useState<BylawPresetId>(() => inferPresetFromLocation(project.location));
  const [tier, setTier] = useState<FinishTierId>('standard');
  const [contingencyPct, setContingencyPct] = useState(8);
  const [localFloorIdx, setLocalFloorIdx] = useState(activeFloorIdx);

  const floorIdx = Math.min(Math.max(0, localFloorIdx), Math.max(0, project.floors.length - 1));

  const compliance = useMemo(
    () => computeMunicipalCompliance(project, BYLAW_PRESETS[presetId]),
    [project, presetId]
  );

  const boq = useMemo(
    () => computeCostedConstructionBoq(project, tier, undefined, contingencyPct),
    [project, tier, contingencyPct]
  );

  const activeSvg = useMemo(() => {
    if (!open) return '';
    return buildGfcSheetSvg({
      sheetId,
      project,
      profile,
      activeFloorIdx: floorIdx,
      compliance,
      boq,
      revisionLabel,
    });
  }, [open, sheetId, project, profile, floorIdx, compliance, boq, revisionLabel]);

  if (!open) return null;

  const handleDownloadCurrentSvg = () => {
    const blob = new Blob([activeSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (project.name || 'sthapati').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${safeName}-${sheetId}-${revisionLabel}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportRfqCsv = () => {
    const csv = exportCostedBoqCsv(project.name || 'Sthapati Project', boq);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (project.name || 'sthapati').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${safeName}-contractor-rfq-${tier}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintSheets = (allSheets: boolean) => {
    const targets = allSheets ? GFC_SHEET_CATALOG.map((s) => s.id) : [sheetId];
    const pages = targets
      .map((id) => {
        const svg = buildGfcSheetSvg({
          sheetId: id,
          project,
          profile,
          activeFloorIdx: floorIdx,
          compliance,
          boq,
          revisionLabel,
        });
        return `<div class="page">${svg}</div>`;
      })
      .join('\n');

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
    doc.write(`<!doctype html><html><head><title>${project.name} — GFC Working Drawings (${revisionLabel})</title>
      <style>
        @page { size: A3 landscape; margin: 0; }
        body { margin: 0; padding: 0; background: #EFECE3; }
        .page { page-break-after: always; width: 100%; height: 100vh; display: flex; align-items: center; justify-content: center; }
        .page:last-child { page-break-after: auto; }
        svg { width: 100%; height: 100%; display: block; }
      </style></head><body>${pages}</body></html>`);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }, 180);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0C120F]/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[1440px] max-h-[94vh] bg-[#FBF7F2] border border-[#9E533B]/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Obsidian-Pine Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#161210] text-[#FBF7F2] border-b border-[#26362E]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#DF8565] shrink-0" />
            <div className="min-w-0">
              <div className="font-serif text-sm sm:text-base font-semibold leading-tight truncate">
                Permit-Ready Working Drawings (A3 GFC Set)
              </div>
              <div className="font-mono text-[10px] text-[#9FB0A5] truncate">
                {project.name} · {GFC_SHEET_CATALOG.length} Coordinated Sheets · Statutory FAR &amp; Costed Contractor RFQ
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {project.floors.length > 1 && (
              <select
                value={floorIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setLocalFloorIdx(idx);
                  onChangeFloorIdx?.(idx);
                }}
                className="px-2 py-1 text-[11px] bg-[#1A2620] text-[#FBF7F2] border border-[#344A3E] rounded cursor-pointer"
              >
                {project.floors.map((f, i) => (
                  <option key={f.id} value={i}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
            <select
              value={revisionLabel}
              onChange={(e) => setRevisionLabel(e.target.value)}
              className="px-2 py-1 text-[11px] font-mono bg-[#1A2620] text-[#DF8565] border border-[#344A3E] rounded cursor-pointer"
              title="Drawing Revision Stamp"
            >
              {['R0', 'R1', 'R2', 'R3', 'GFC-1'].map((rev) => (
                <option key={rev} value={rev}>
                  REV {rev}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportRfqCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-[#1A2620] hover:bg-[#24352D] text-[#FBF7F2] border border-[#344A3E] rounded cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#DF8565]" />
              RFQ CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadCurrentSvg}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-[#1A2620] hover:bg-[#24352D] text-[#FBF7F2] border border-[#344A3E] rounded cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Sheet SVG
            </button>
            <button
              type="button"
              onClick={() => handlePrintSheets(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#161210] rounded cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print All 6 A3 Sheets
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded text-[#A8B6AD] hover:text-white hover:bg-[#202F27] cursor-pointer"
              aria-label="Close Working Drawings Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sheet Tabs + Live Statutory / Budget KPI Strip */}
        <div className="px-4 py-2 bg-[#F1EDE2] border-b border-[#D8D0BE] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {GFC_SHEET_CATALOG.map((sh) => {
              const active = sheetId === sh.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => setSheetId(sh.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#A64E35] text-[#FBF7F2] border-[#A64E35]'
                      : 'bg-white text-[#2B332E] border-[#D4CCB8] hover:border-[#9E533B]'
                  }`}
                >
                  <span className="font-mono text-[10px] mr-1 opacity-80">{sh.id}</span>
                  {sh.shortTitle}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
            <span className={`inline-flex items-center gap-1 font-semibold ${compliance.overallPass ? 'text-[#14532D]' : 'text-[#991B1B]'}`}>
              {compliance.overallPass ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
              FAR {compliance.achievedFar.toFixed(2)} / {compliance.preset.maxFar.toFixed(2)}
            </span>
            <span className="text-[#5C6760]">GC {compliance.groundCoveragePct.toFixed(0)}%</span>
            <span className="text-[#7C5E22] font-semibold">Est. {formatInrCompact(boq.grandTotalInr)}</span>
          </div>
        </div>

        {/* Main Workspace: Live A3 Vector Plate + Compact Controls Sidebar */}
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 overflow-hidden">
          <div className="xl:col-span-9 bg-[#E6E2D7] p-3 overflow-auto flex items-start justify-center">
            <div
              className="w-full max-w-[1060px] shadow-xl rounded border border-[#C9C1B0] bg-white overflow-hidden"
              // Built deterministically from sanitized XML-escaped project fields in gfcSheetEngine.ts
              dangerouslySetInnerHTML={{ __html: activeSvg }}
            />
          </div>

          <div className="xl:col-span-3 border-l border-[#D8D0BE] bg-[#FBF7F2] p-3.5 overflow-y-auto space-y-4 text-xs">
            {/* Municipal Code Control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7C5E22] font-semibold">
                  Municipal Bylaw Check
                </span>
                <span className={`text-[10px] font-mono font-bold ${compliance.overallPass ? 'text-[#14532D]' : 'text-[#991B1B]'}`}>
                  {compliance.overallPass ? 'COMPLIANT' : 'REVIEW'}
                </span>
              </div>
              <select
                value={presetId}
                onChange={(e) => setPresetId(e.target.value as BylawPresetId)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#D4CCB8] rounded text-xs cursor-pointer"
              >
                {Object.values(BYLAW_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} (FAR {p.maxFar})
                  </option>
                ))}
              </select>
              <div className="space-y-1.5">
                {compliance.checks.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 bg-white border border-[#E6E0D2] rounded"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#1C2420] truncate">{c.metric}</div>
                      <div className="font-mono text-[10px] text-[#66726A] tabular-nums">
                        {c.actual} · limit {c.limit}
                      </div>
                    </div>
                    {c.status === 'pass' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
                    ) : (
                      <span
                        className={`font-mono text-[9px] font-bold uppercase shrink-0 ${
                          c.status === 'fail' ? 'text-[#991B1B]' : 'text-[#92400E]'
                        }`}
                      >
                        {c.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Costed BOQ Tier Controls */}
            <div className="pt-3 border-t border-[#E0D9CA] space-y-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#7C5E22] font-semibold block">
                BOQ Specification Tier
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(['economy', 'standard', 'premium', 'bespoke'] as FinishTierId[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTier(t)}
                    className={`px-2 py-1.5 rounded border text-[11px] font-medium capitalize cursor-pointer ${
                      tier === t
                        ? 'bg-[#A64E35] text-[#DF8565] border-[#A64E35]'
                        : 'bg-white text-[#2B332E] border-[#D4CCB8] hover:border-[#9E533B]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between text-[11px] text-[#3F4A44] pt-1">
                <span>Contingency Reserve</span>
                <span className="font-mono tabular-nums font-semibold">{contingencyPct}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={contingencyPct}
                onChange={(e) => setContingencyPct(Number(e.target.value))}
                className="w-full accent-[#9E533B]"
              />
              <div className="p-2.5 bg-[#161210] text-[#FBF7F2] rounded-lg space-y-1">
                <div className="font-mono text-[10px] text-[#DF8565]">
                  EST. TENDER BUDGET ({boq.builtUpAreaSqFt.toLocaleString()} sf)
                </div>
                <div className="font-serif text-lg font-semibold tabular-nums">
                  {formatInrCompact(boq.grandTotalInr)}
                </div>
                <div className="font-mono text-[10px] text-[#A9B6AE] tabular-nums">
                  ₹{boq.costPerSqFtInr.toLocaleString('en-IN')} / sq ft · incl. {boq.contingencyPct}% reserve
                </div>
              </div>
              <button
                type="button"
                onClick={() => handlePrintSheets(false)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F2EDE1] border border-[#D4CCB8] rounded text-[11px] font-medium text-[#1C2420] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#9E533B]" />
                Print Current Sheet ({sheetId})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
