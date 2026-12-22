import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileDown, FileSpreadsheet, FileText, Loader2, Play, Printer, X } from 'lucide-react';
import { VASTU_SCHOOLS } from '../data/vastuKnowledge';
import {
  computeFloorAreaSchedule,
  computeFloorVentilationAudit,
  computeVerticalStackConflicts,
  exportAreaScheduleCsv,
  exportProjectToSketchUpCollada,
  exportProjectToSketchUpRubyScript,
} from '../engine/architecturalIntelligenceEngine';
import { computeRemedyBoqReport } from '../engine/advancedVastuStudioEngine';
import { exportFloorPlanToDxf, exportFloorPlanToSvg, getFloorBounds } from '../engine/geometryEngine';
import {
  generateArchitecturalPdfDossier,
  PdfDossierArtifact,
} from '../engine/pdfDossierExporter';
import {
  computePolygonBounds,
  detectCornerDeficits,
  resolveSitePolygonFt,
} from '../engine/siteGeometryEngine';
import { ProjectAnalysisReport, ProjectRevision, UserProfile, VastuProject } from '../types/vastu';
import { ConformanceRadarSvg } from './InteractiveAtelierDiagrams';
import { VastuComplianceMatrixPanel } from './VastuComplianceMatrixPanel';
import { WorkingDrawingsModal } from './WorkingDrawingsModal';

interface ReportsViewProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  profile: UserProfile | null;
  revisions?: ProjectRevision[];
  onOpenPresentation?: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  project,
  analysis,
  profile,
  revisions = [],
  onOpenPresentation,
}) => {
  const school = VASTU_SCHOOLS[project.vastuSchool] || VASTU_SCHOOLS.traditional_vastu_shastra;
  const firmName = profile?.firmName || 'Sthapati Architectural Vastu Studio';
  const primaryFloor = project.floors[0];
  const [pdfStatus, setPdfStatus] = useState<'idle' | 'generating' | 'downloaded' | 'error'>('idle');
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfPreview, setPdfPreview] = useState<PdfDossierArtifact | null>(null);
  const [briefCopied, setBriefCopied] = useState(false);
  const [includePlanPlate, setIncludePlanPlate] = useState(true);
  const [includeSiteOverlay, setIncludeSiteOverlay] = useState(true);
  const [includeBeforeAfter, setIncludeBeforeAfter] = useState(true);
  const [selectedBaselineRevId, setSelectedBaselineRevId] = useState<string>('auto');
  const [includeRoomScores, setIncludeRoomScores] = useState(true);
  const [includeComplianceMatrix, setIncludeComplianceMatrix] = useState(true);
  const [includeFurnitureAudit, setIncludeFurnitureAudit] = useState(true);
  const [includeRemedies, setIncludeRemedies] = useState(true);
  const [gfcModalOpen, setGfcModalOpen] = useState(false);

  const selectedBeforeSnapshot = useMemo<ProjectRevision | null>(() => {
    if (selectedBaselineRevId === 'remedy_baseline') return null;
    if (selectedBaselineRevId !== 'auto') {
      return revisions.find((r) => r.id === selectedBaselineRevId) || null;
    }
    if (revisions.length === 0) return null;
    // Earliest snapshot with a floor plan serves as the natural architectural "Before"
    return revisions[revisions.length - 1] || null;
  }, [revisions, selectedBaselineRevId]);

  const scopedAnalysis = useMemo<ProjectAnalysisReport>(
    () => ({
      ...analysis,
      roomAnalyses: includeRoomScores ? analysis.roomAnalyses : [],
      furnitureAudit: includeFurnitureAudit ? analysis.furnitureAudit : undefined,
      concerns: includeRemedies ? analysis.concerns : [],
    }),
    [analysis, includeRoomScores, includeFurnitureAudit, includeRemedies]
  );

  const scopedProject = useMemo<VastuProject>(
    () => ({
      ...project,
      floors: includePlanPlate
        ? project.floors
        : project.floors.map((f) => ({ ...f, rasterPreviewDataUrl: undefined })),
    }),
    [project, includePlanPlate]
  );

  const areaSchedule = useMemo(
    () => (primaryFloor ? computeFloorAreaSchedule(primaryFloor, project.northAngleDeg) : null),
    [primaryFloor, project.northAngleDeg]
  );
  const ventilationAudit = useMemo(
    () => (primaryFloor ? computeFloorVentilationAudit(primaryFloor, project.northAngleDeg) : null),
    [primaryFloor, project.northAngleDeg]
  );
  const verticalStackConflicts = useMemo(
    () =>
      project.floors.length >= 2
        ? computeVerticalStackConflicts(project.floors, project.northAngleDeg)
        : [],
    [project.floors, project.northAngleDeg]
  );

  // Clean up object URL on unmount or when preview changes
  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  // Close preview modal with Escape key
  useEffect(() => {
    if (!pdfPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPdfPreview(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pdfPreview]);

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGeneratePdfReport = (autoDownload = false) => {
    setPdfError(null);
    setPdfStatus('generating');
    window.setTimeout(() => {
      try {
        if (pdfPreview?.blobUrl) {
          URL.revokeObjectURL(pdfPreview.blobUrl);
        }
        const artifact = generateArchitecturalPdfDossier({
          project: scopedProject,
          analysis: scopedAnalysis,
          profile,
          includePlanPlate,
          includeComplianceMatrix,
          includeSiteOverlay,
          includeBeforeAfter,
          beforeSnapshot: selectedBeforeSnapshot,
        });
        setPdfPreview(artifact);
        if (autoDownload) {
          const a = document.createElement('a');
          a.href = artifact.blobUrl;
          a.download = artifact.fileName;
          a.click();
          setPdfStatus('downloaded');
          window.setTimeout(() => setPdfStatus('idle'), 2600);
        } else {
          setPdfStatus('idle');
        }
      } catch (err) {
        console.error('PDF report generation failed:', err);
        setPdfError(err instanceof Error ? err.message : 'Unable to generate PDF report.');
        setPdfStatus('error');
      }
    }, 35);
  };

  const handleDownloadFromPreview = () => {
    if (!pdfPreview) return;
    const a = document.createElement('a');
    a.href = pdfPreview.blobUrl;
    a.download = pdfPreview.fileName;
    a.click();
    setPdfStatus('downloaded');
    window.setTimeout(() => setPdfStatus('idle'), 2600);
  };

  const exportExcelCsv = () => {
    const q = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const selected = project.selectedRemedies || [];
    const boq = computeRemedyBoqReport(project, analysis);
    const lines = [
      'Section,Space / Item,Actual Zone,Ideal Zones,Score,Status,Selected Remedy / Notes',
      [
        q('Site'),
        q(`Main Gate (${project.siteData.mainGatePada})`),
        q(project.siteData.mainGateDirection),
        q('N/NE/E'),
        analysis.categoryScores.site,
        q('Verified'),
        q(`Slope: ${project.siteData.slopeDirection}`),
      ].join(','),
      [
        q('Building'),
        q('Staircase & Massing'),
        q(project.buildingData.staircaseDirection),
        q('S/SW/W'),
        analysis.categoryScores.building,
        q('Verified'),
        q(`Rotation: ${project.buildingData.staircaseRotation}`),
      ].join(','),
      ...analysis.roomAnalyses.map((r) => {
        const rem = selected.find((s) => s.concernId.includes(r.roomId));
        return [
          q(`Room (${r.floorLabel})`),
          q(r.roomName),
          q(r.direction16),
          q(r.idealZones.join('/')),
          r.score,
          q(r.status),
          q(rem ? `Option ${rem.optionTier}: ${rem.title}` : r.recommendedArrangement),
        ].join(',');
      }),
      '',
      'Execution Timeline & BOQ Summary,Task / Milestone,Contractor / Gate,Start -> End,Duration / Weight,Progress %,Estimated Cost',
      ...boq.items.map((it) =>
        [
          q(`Phase ${it.phase} (${it.trade})`),
          q(`${it.concernTitle} — ${it.targetName}`),
          q(it.contractor),
          q(`${it.startDateIso} -> ${it.endDateIso}`),
          q(`${it.durationDays}d${it.isCriticalPath ? ' [CRITICAL]' : ''}`),
          q(`${it.progressPct}%${it.isDelayed ? ` (DELAYED +${it.delayDays}d)` : ''}`),
          q(`${boq.currency} ${boq.currency === 'USD' ? Math.round(it.totalInr / 84) : it.totalInr}`),
        ].join(',')
      ),
      [
        q('BOQ Grand Total'),
        q(`${boq.cityPresetLabel} (Contingency ${boq.contingencyPercent}% + GST ${boq.gstPercent}%)`),
        q(`${boq.projectStartDate} -> ${boq.projectEndDate}`),
        q(`${boq.totalDurationDays}d (${boq.totalDurationWeeks}w)`),
        q(`${boq.items.length} tasks`),
        q(`${boq.completionPct}%`),
        q(`${boq.currency} ${boq.grandTotalDisplay}`),
      ].join(','),
    ];
    // Prepend UTF-8 BOM so Microsoft Excel renders ₹, °, and — cleanly
    downloadFile(
      '\uFEFF' + lines.join('\n'),
      `${project.name.replace(/\s+/g, '_')}_Vastu_Assessment.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleCopyExecutiveBrief = async () => {
    const topFindings = analysis.concerns
      .slice(0, 4)
      .map((c, idx) => `${idx + 1}. [${c.severity.toUpperCase()}] ${c.targetName} (${c.actualZone}): ${c.title}`)
      .join('\n');
    const summaryText = [
      `ARCHITECTURAL VASTU EXECUTIVE BRIEF — ${project.name}`,
      `Prepared by: ${firmName}`,
      `Property: ${project.propertyType} · ${project.location} · True North ${project.northAngleDeg}°`,
      `Framework: ${school.name}`,
      `Vastu Alignment Score: ${analysis.overallScore}/100 (Projected with Remedies: ${analysis.projectedScoreWithRemedies}/100)`,
      `Brahmasthan Clarity: ${analysis.brahmasthanStatus.clearPercentage}%`,
      '',
      'Key Findings:',
      topFindings || 'All primary zones aligned within optimal Vastu parameters.',
      '',
      `Active Remedies Selected: ${project.selectedRemedies?.length || 0}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summaryText);
      setBriefCopied(true);
      window.setTimeout(() => setBriefCopied(false), 2400);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-6">
      {/* Obsidian-Pine Executive Deliverables Console (hidden in print) */}
      <div className="no-print atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2520]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
              Client Deliverables &amp; Archival Exports
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
              Professional Vastu Consultancy Dossier
            </h2>
            <p className="text-xs text-[#A4B3AA] mt-1">
              Preview or download the formatted A4 PDF monograph with vector plan plate, score summary, room schedule, and 3-tier remedies.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPresentation && (
              <button
                type="button"
                onClick={onOpenPresentation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F7F2EC] bg-[#28201C] hover:bg-[#352923] border border-[#44342C] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
              >
                <Play className="w-3 h-3 text-[#DF8565] fill-[#DF8565]" />
                Client Presentation
              </button>
            )}
            <button
              type="button"
              onClick={() => handleGeneratePdfReport(true)}
              disabled={pdfStatus === 'generating'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] disabled:opacity-65 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              {pdfStatus === 'generating' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Generating PDF...
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5" />
                  1-Click Download PDF
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 bg-white">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleGeneratePdfReport(false)}
              disabled={pdfStatus === 'generating'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#8B3E28] disabled:opacity-65 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#DF8565]" />
              Preview A4 PDF
            </button>
            <button
              type="button"
              onClick={() => setGfcModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#161210] bg-[#EDE3CA] hover:bg-[#E2D3B1] border border-[#C86446] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <FileDown className="w-3.5 h-3.5 text-[#7C5E22]" />
              A3 GFC Set, FAR &amp; BOQ
            </button>
            <button
              type="button"
              onClick={() => void handleCopyExecutiveBrief()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              {briefCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#9E533B]" />
                  Client Brief Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#9E533B]" />
                  Copy Client Brief
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Sheet
            </button>
            <button
              type="button"
              onClick={exportExcelCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel / CSV
            </button>
            {primaryFloor && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportFloorPlanToSvg(primaryFloor, project.northAngleDeg, project.name, true),
                      `${project.name.replace(/\s+/g, '_')}_Annotated_Plan.svg`,
                      'image/svg+xml'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Annotated SVG
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportFloorPlanToDxf(primaryFloor),
                      `${project.name.replace(/\s+/g, '_')}_Plan.dxf`,
                      'application/dxf'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  CAD DXF
                </button>
                {areaSchedule && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        exportAreaScheduleCsv(areaSchedule, project.name),
                        `${project.name.replace(/\s+/g, '_')}_Area_Schedule.csv`,
                        'text/csv'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#A64E35]" />
                    Area Schedule CSV
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportProjectToSketchUpCollada(project, analysis),
                      `${project.name.replace(/\s+/g, '_')}_SketchUp.dae`,
                      'model/vnd.collada+xml'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#9E533B]" />
                  SketchUp 3D (.dae)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportProjectToSketchUpRubyScript(project, analysis),
                      `${project.name.replace(/\s+/g, '_')}_SketchUp_Builder.rb`,
                      'text/plain'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#5A625E]" />
                  SketchUp Script (.rb)
                </button>
              </>
            )}
          </div>

        {/* Report Section Scope Bar (Captured in Generated PDF & Print View) */}
        <div className="pt-2.5 border-t border-[#EAE0D5] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#5A625E] font-medium">
            Included in PDF &amp; Print Document:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'plan',
                  label: 'Drawing Plate',
                  active: includePlanPlate,
                  toggle: () => setIncludePlanPlate((v) => !v),
                },
                {
                  id: 'site_overlay',
                  label: 'Site Overlay',
                  active: includeSiteOverlay,
                  toggle: () => setIncludeSiteOverlay((v) => !v),
                },
                {
                  id: 'before_after',
                  label: 'Before vs After',
                  active: includeBeforeAfter,
                  toggle: () => setIncludeBeforeAfter((v) => !v),
                },
                {
                  id: 'rooms',
                  label: `Room Scores (${analysis.roomAnalyses.length})`,
                  active: includeRoomScores,
                  toggle: () => setIncludeRoomScores((v) => !v),
                },
                {
                  id: 'matrix',
                  label: 'Cardinal Compliance Matrix',
                  active: includeComplianceMatrix,
                  toggle: () => setIncludeComplianceMatrix((v) => !v),
                },
                {
                  id: 'furniture',
                  label: `Furniture Audit (${analysis.furnitureAudit?.totalItems || 0})`,
                  active: includeFurnitureAudit,
                  toggle: () => setIncludeFurnitureAudit((v) => !v),
                },
                {
                  id: 'remedies',
                  label: `Remedies (${analysis.concerns.length})`,
                  active: includeRemedies,
                  toggle: () => setIncludeRemedies((v) => !v),
                },
              ] as const
            ).map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={sec.toggle}
                aria-pressed={sec.active}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border rounded cursor-pointer whitespace-nowrap transition-colors ${
                  sec.active
                    ? 'bg-[#F5EBE4] border-[#A64E35] text-[#A64E35]'
                    : 'bg-[#F7F2EC] border-[#DDD2C6] text-[#7A817C] line-through'
                }`}
              >
                {sec.active && <Check className="w-3 h-3" />}
                {sec.label}
              </button>
            ))}
            {includeBeforeAfter && (
              <select
                aria-label="Before vs After comparison baseline"
                value={selectedBaselineRevId}
                onChange={(e) => setSelectedBaselineRevId(e.target.value)}
                className="px-2 py-1 text-[11px] bg-[#F7F2EC] border border-[#D8CBBF] rounded text-[#231C18] cursor-pointer"
              >
                <option value="auto">
                  {revisions.length > 0 ? 'Auto: Earliest Revision' : 'Auto: Pre-Remedy Baseline'}
                </option>
                <option value="remedy_baseline">Current vs Projected Remedies</option>
                {revisions.map((r) => (
                  <option key={r.id} value={r.id}>
                    Rev: {r.label} ({r.overallScore}/100)
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {pdfStatus === 'error' && pdfError && (
          <div className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F3D1D1] rounded-lg px-3 py-2">
            PDF export error: {pdfError}
          </div>
        )}
        </div>
      </div>

      {/* Quick Section Jump Rail (hidden in print) */}
      <div className="no-print max-w-5xl mx-auto flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="font-mono uppercase tracking-wider text-[#7A827E] mr-1">Jump to:</span>
        {(
          [
            { id: 'dossier-sec-01', label: '01 Executive & Radar' },
            { id: 'dossier-sec-02', label: '02 Rooms' },
            { id: 'dossier-sec-02b', label: '02B Furniture' },
            { id: 'dossier-sec-03', label: '03 Remedies' },
            { id: 'dossier-sec-04', label: '04 Area & Stack' },
            { id: 'dossier-sec-05', label: '05 Methodology' },
          ] as const
        ).map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => {
              document.getElementById(sec.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="px-2.5 py-1 font-mono bg-white hover:bg-[#F5EBE4] text-[#231C18] border border-[#DDD2C6] hover:border-[#A64E35] rounded cursor-pointer whitespace-nowrap transition-colors"
          >
            {sec.label}
          </button>
        ))}
      </div>

      {/* Interactive Room-by-Cardinal-Zone Vastu Compliance Matrix (with Standalone Landscape PDF Export & Preview) */}
      {includeComplianceMatrix && (
        <div className="max-w-5xl mx-auto">
          <VastuComplianceMatrixPanel
            project={project}
            analysis={analysis}
            profile={profile}
            onPreviewPdfArtifact={(artifact) => {
              if (pdfPreview?.blobUrl) {
                URL.revokeObjectURL(pdfPreview.blobUrl);
              }
              setPdfPreview(artifact);
            }}
          />
        </div>
      )}

      {/* Printable Consultancy Dossier Document */}
      <article className="bg-white border border-[#DDD2C6] rounded-xl p-8 md:p-10 space-y-8 max-w-5xl mx-auto">
        {/* Dossier Cover Header */}
        <div className="border-b-2 border-[#A64E35] pb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-start gap-4">
            {profile?.firmLogoDataUrl && (
              <img
                src={profile.firmLogoDataUrl}
                alt={`${firmName} Logo`}
                className="h-14 max-w-[150px] object-contain shrink-0"
              />
            )}
            <div>
              <div className="text-xs font-mono tracking-wide text-[#9E533B]">
                {firmName} · Architectural Vastu Consultancy Report
              </div>
              <h1 className="font-display text-2xl font-bold text-[#231C18] mt-1.5">
                {project.name}
              </h1>
              <div className="text-xs text-[#5A625E] mt-1">
                Client: {project.clientName || 'Private Client'} · {project.propertyType} · {project.location}
              </div>
              {profile?.studioContactLine && (
                <div className="text-[11px] font-mono text-[#7A817C] mt-0.5">
                  {profile.studioContactLine}
                </div>
              )}
            </div>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div className="text-xs text-[#5A625E]">Generated {new Date(analysis.generatedAt).toLocaleDateString()}</div>
            <div className="text-2xl font-bold text-[#A64E35] mt-0.5">
              {analysis.overallScore}/100
            </div>
            <div className="text-[11px] text-[#9E533B]">
              Projected with Remedies: {analysis.projectedScoreWithRemedies}/100
            </div>
          </div>
        </div>

        {/* Section 1–4: Project, Drawing & Orientation */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs print-avoid-break">
          <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
            <div className="text-[#5A625E]">Plot / Built-Up Area</div>
            <div className="font-mono font-semibold text-[#231C18] mt-1 tabular-nums">
              {project.plotAreaSqFt.toLocaleString()} / {project.builtUpAreaSqFt.toLocaleString()} sq ft
            </div>
          </div>
          <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
            <div className="text-[#5A625E]">True North Bearing</div>
            <div className="font-mono font-semibold text-[#231C18] mt-1 tabular-nums">
              {project.northAngleDeg}° ({project.northConfirmed ? 'Confirmed' : 'Pending Verification'})
            </div>
          </div>
          <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
            <div className="text-[#5A625E]">Vastu Framework</div>
            <div className="font-semibold text-[#231C18] mt-1">{school.shortName}</div>
          </div>
          <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
            <div className="text-[#5A625E]">Brahmasthan Clarity</div>
            <div className="font-mono font-semibold text-[#231C18] mt-1 tabular-nums">
              {analysis.brahmasthanStatus.clearPercentage}% ({analysis.brahmasthanStatus.status})
            </div>
          </div>
        </section>

        {/* Uploaded Architectural Plan Plate & CAD Layer Weight Summary */}
        {includePlanPlate && (primaryFloor?.rasterPreviewDataUrl || analysis.cadLayerImpact) && (
          <section className="space-y-3 print-avoid-break">
            <h2 className="font-display text-base font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-2">
              00. Uploaded Architectural Drawing &amp; CAD Layer Calibration
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {primaryFloor?.rasterPreviewDataUrl && (
                <div className="lg:col-span-7 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#5A625E]">
                    <span>
                      Source: {primaryFloor.sourceFileName || primaryFloor.label} ({(primaryFloor.drawingFormat || 'plan').toUpperCase()})
                    </span>
                    <span className="tabular-nums">
                      {Math.round(primaryFloor.widthFt)}×{Math.round(primaryFloor.heightFt)} ft · True North {project.northAngleDeg}°
                    </span>
                  </div>
                  <div className="bg-white border border-[#DDD2C6] rounded-md overflow-hidden flex items-center justify-center max-h-[320px]">
                    <img
                      src={primaryFloor.rasterPreviewDataUrl}
                      alt={primaryFloor.sourceFileName || 'Uploaded architectural floor plan'}
                      className="w-full max-h-[310px] object-contain"
                    />
                  </div>
                </div>
              )}

              {analysis.cadLayerImpact && (
                <div
                  className={`${
                    primaryFloor?.rasterPreviewDataUrl ? 'lg:col-span-5' : 'lg:col-span-12'
                  } bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg p-4 space-y-2.5 text-xs`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#231C18]">
                      CAD Layer Vastu Weighting
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        analysis.cadLayerImpact.netScoreDelta > 0
                          ? 'text-[#9E533B]'
                          : analysis.cadLayerImpact.netScoreDelta < 0
                            ? 'text-[#B42318]'
                            : 'text-[#5A625E]'
                      }`}
                    >
                      Net {analysis.cadLayerImpact.netScoreDelta > 0 ? '+' : ''}
                      {analysis.cadLayerImpact.netScoreDelta} pts
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A625E]">
                    {analysis.cadLayerImpact.activeWeightedLayers} of {analysis.cadLayerImpact.totalLayers} imported CAD layers are actively weighted in this Vastu evaluation.
                  </p>
                  <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                    {analysis.cadLayerImpact.layerContributions.slice(0, 8).map((layer) => (
                      <div
                        key={layer.layerName}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-[#EAE0D5] rounded text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-medium text-[#231C18] truncate">
                            {layer.layerName}
                          </div>
                          <div className="text-[10px] text-[#5A625E] capitalize">
                            {layer.category} · {layer.dominantZone} · Weight {Math.round(layer.vastuWeight * 100)}%
                          </div>
                        </div>
                        <span
                          className={`font-mono font-semibold tabular-nums shrink-0 ${
                            layer.scoreDelta > 0
                              ? 'text-[#9E533B]'
                              : layer.scoreDelta < 0
                                ? 'text-[#B42318]'
                                : 'text-[#5A625E]'
                          }`}
                        >
                          {layer.scoreDelta > 0 ? '+' : ''}
                          {layer.scoreDelta}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Site Boundary Overlay & Before vs After Comparison Preview Plates */}
        {(includeSiteOverlay || includeBeforeAfter) && primaryFloor && (() => {
          const fBounds = getFloorBounds(primaryFloor);
          const resolvedSite = resolveSitePolygonFt(project.siteData, fBounds.width, fBounds.height);
          const pBounds = computePolygonBounds(resolvedSite.polygonFt);
          const cornerNotes = resolvedSite.isTraced
            ? detectCornerDeficits(resolvedSite.polygonFt, project.northAngleDeg)
            : ['Standard rectangular envelope'];
          const beforeFloor = selectedBeforeSnapshot?.snapshot?.floors?.[0] || primaryFloor;
          const beforeScore = selectedBeforeSnapshot ? selectedBeforeSnapshot.overallScore : analysis.overallScore;
          const afterScore = selectedBeforeSnapshot ? analysis.overallScore : analysis.projectedScoreWithRemedies;
          const delta = Math.round(afterScore - beforeScore);

          return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print-avoid-break">
              {includeSiteOverlay && (
                <section className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E8E2D5] pb-1.5">
                    <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#231C18]">
                      Site Boundary &amp; Setback Overlay
                    </h3>
                    <span className="font-mono text-[10px] text-[#9E533B]">
                      {resolvedSite.isTraced ? `Traced ${resolvedSite.polygonFt.length}-pt` : 'Derived Rect'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <svg
                      viewBox={`-6 -6 ${Math.max(12, pBounds.width + 12)} ${Math.max(12, pBounds.height + 12)}`}
                      className="w-36 h-28 bg-white border border-[#DDD2C6] rounded p-1 shrink-0"
                    >
                      <polygon
                        points={resolvedSite.polygonFt.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="#F5EBE4"
                        stroke="#9E533B"
                        strokeWidth={Math.max(0.8, pBounds.width * 0.025)}
                      />
                      {resolvedSite.insetFt.length >= 3 && (
                        <polygon
                          points={resolvedSite.insetFt.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke="#A64E35"
                          strokeWidth={Math.max(0.45, pBounds.width * 0.015)}
                          strokeDasharray={`${Math.max(1, pBounds.width * 0.04)} ${Math.max(0.8, pBounds.width * 0.03)}`}
                        />
                      )}
                      <rect
                        x={resolvedSite.offsetXFt}
                        y={resolvedSite.offsetYFt}
                        width={fBounds.width}
                        height={fBounds.height}
                        fill="#A64E35"
                        fillOpacity="0.2"
                        stroke="#A64E35"
                        strokeWidth={Math.max(0.6, pBounds.width * 0.02)}
                      />
                    </svg>
                    <div className="text-[11px] space-y-1 text-[#3F4743] min-w-0">
                      <div className="font-mono tabular-nums">
                        <strong>Shape:</strong> {project.siteData.plotShape.replace(/_/g, ' ')}
                      </div>
                      <div className="font-mono tabular-nums">
                        <strong>Area:</strong> {project.plotAreaSqFt.toLocaleString()} sq ft
                      </div>
                      <div className="font-mono tabular-nums">
                        <strong>North:</strong> {project.northAngleDeg}° CW
                      </div>
                      <div className="text-[#5A625E] leading-snug">{cornerNotes.join(' · ')}</div>
                    </div>
                  </div>
                </section>
              )}

              {includeBeforeAfter && (
                <section className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E8E2D5] pb-1.5">
                    <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#231C18]">
                      Before vs After Comparison
                    </h3>
                    <span className={`font-mono text-[10px] font-semibold tabular-nums ${delta >= 0 ? 'text-[#9E533B]' : 'text-[#B42318]'}`}>
                      {delta >= 0 ? '+' : ''}{delta} pts
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { label: selectedBeforeSnapshot ? 'Before (Rev)' : 'Before (Base)', fl: beforeFloor, score: beforeScore, stroke: '#7A817C' },
                        { label: selectedBeforeSnapshot ? 'After (Current)' : 'After (Remedies)', fl: primaryFloor, score: afterScore, stroke: '#A64E35' },
                      ] as const
                    ).map((pane) => {
                      const fb = getFloorBounds(pane.fl);
                      return (
                        <div key={pane.label} className="bg-white border border-[#DDD2C6] rounded p-1.5 space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="text-[#5A625E] truncate">{pane.label}</span>
                            <strong className="text-[#231C18] tabular-nums">{pane.score}</strong>
                          </div>
                          <svg
                            viewBox={`-4 -4 ${Math.max(10, fb.width + 8)} ${Math.max(10, fb.height + 8)}`}
                            className="w-full h-20"
                          >
                            {pane.fl.rooms.map((rm) => (
                              <rect
                                key={rm.id}
                                x={rm.x - fb.minX}
                                y={rm.y - fb.minY}
                                width={rm.width}
                                height={rm.height}
                                fill="#F7F2EC"
                                stroke={pane.stroke}
                                strokeWidth={Math.max(0.4, fb.width * 0.015)}
                              />
                            ))}
                          </svg>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          );
        })()}

        {/* Section 5–8: Score Breakdown, 7-Stage Conformance Radar & Spatial Summary */}
        <section id="dossier-sec-01" className="space-y-4 print-avoid-break">
          <h2 className="font-display text-base font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-2">
            01. Executive Score Breakdown, 7-Stage Radar &amp; Spatial Summary
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-4 flex justify-center bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-3">
              <ConformanceRadarSvg categoryScores={analysis.categoryScores} />
            </div>
            <div className="lg:col-span-8 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center font-mono tabular-nums">
                {Object.entries(analysis.categoryScores).map(([key, val]) => (
                  <div key={key} className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[11px] font-sans capitalize text-[#5A625E]">{key}</div>
                    <div className="text-base font-semibold text-[#A64E35] mt-0.5">{val}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#231C18]">Site &amp; Building Configuration</div>
                  <p className="text-[#5A625E] mt-1 leading-relaxed">
                    Plot Geometry: {project.siteData.plotShape} · Main Gate: {project.siteData.mainGatePada} · Slope: {project.siteData.slopeDirection} · Borewell: {project.siteData.borewellZone} · Septic: {project.siteData.septicTankZone} · Overhead Tank: {project.siteData.overheadTankZone} · Staircase: {project.buildingData.staircaseDirection} ({project.buildingData.staircaseRotation}).
                  </p>
                </div>
                <div>
                  <div className="font-semibold text-[#231C18]">Brahmasthan &amp; Multi-Floor Assessment</div>
                  <p className="text-[#5A625E] mt-1 leading-relaxed">
                    {analysis.brahmasthanStatus.summary} {analysis.multiFloorInsights[0]}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 9–13: Room-by-Room Matrix */}
        {includeRoomScores && (
          <section id="dossier-sec-02" className="space-y-3">
            <h2 className="font-display text-base font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-2">
              02. Room-by-Room Directional, Furniture & Colour Schedule
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                    <th className="py-2 pr-3 font-medium">Room</th>
                    <th className="py-2 px-2 font-medium">Zone</th>
                    <th className="py-2 px-2 font-medium">Ideal</th>
                    <th className="py-2 px-2 font-medium">Area</th>
                    <th className="py-2 px-2 font-medium">Score</th>
                    <th className="py-2 px-2 font-medium">Colour & Material</th>
                    <th className="py-2 pl-2 font-medium">Arrangement Guidance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0D5]">
                  {analysis.roomAnalyses.map((r) => (
                    <tr key={r.roomId}>
                      <td className="py-2.5 pr-3 font-medium text-[#231C18]">{r.roomName}</td>
                      <td className="py-2.5 px-2 font-mono text-[#231C18]">{r.direction16}</td>
                      <td className="py-2.5 px-2 font-mono text-[#5A625E]">{r.idealZones.join('/')}</td>
                      <td className="py-2.5 px-2 font-mono tabular-nums text-[#5A625E]">{r.areaSqFt} sf</td>
                      <td className="py-2.5 px-2 font-mono font-semibold tabular-nums text-[#A64E35]">{r.score}</td>
                      <td className="py-2.5 px-2 text-[#5A625E]">
                        {r.colourRecommendation[0]?.name} ({r.colourRecommendation[0]?.hex}) · {r.materialRecommendation[0]}
                      </td>
                      <td className="py-2.5 pl-2 text-[#5A625E]">{r.recommendedArrangement}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Section 02B: Furniture Vastu Audit & What-to-Change Action Schedule */}
        {includeFurnitureAudit && analysis.furnitureAudit && analysis.furnitureAudit.items.length > 0 && (
          <section id="dossier-sec-02b" className="space-y-3 print-avoid-break">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0D5] pb-2">
              <h2 className="font-display text-base font-semibold text-[#231C18]">
                02B. Furniture Vastu Audit &amp; What-to-Change Action Schedule
              </h2>
              <div className="font-mono text-xs tabular-nums text-[#A64E35]">
                Furniture Score: <strong>{analysis.furnitureAudit.furnitureVastuScore}/100</strong>
                {analysis.furnitureAudit.projectedFixedScore >
                  analysis.furnitureAudit.furnitureVastuScore && (
                  <span className="text-[#9E533B]">
                    {' '}
                    → {analysis.furnitureAudit.projectedFixedScore}/100 after fixes
                  </span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
              <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6]">
                <span className="text-[#5A625E] font-sans block text-[11px]">Items Audited</span>
                <strong className="text-[#231C18]">{analysis.furnitureAudit.totalItems}</strong>
              </div>
              <div className="p-2.5 bg-[#FEF2F2] border border-[#F5C2C0]">
                <span className="text-[#7F1D1D] font-sans block text-[11px]">Critical Changes</span>
                <strong className="text-[#B42318]">{analysis.furnitureAudit.criticalCount}</strong>
              </div>
              <div className="p-2.5 bg-[#FFF7ED] border border-[#F5D0A9]">
                <span className="text-[#7C2D12] font-sans block text-[11px]">Recommended Shifts</span>
                <strong className="text-[#B45309]">{analysis.furnitureAudit.needsChangeCount}</strong>
              </div>
              <div className="p-2.5 bg-[#F5EBE4] border border-[#E0C9BA]">
                <span className="text-[#2B211C] font-sans block text-[11px]">Vastu Aligned</span>
                <strong className="text-[#9E533B]">{analysis.furnitureAudit.alignedCount}</strong>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DDD2C6] text-[#5A625E]">
                    <th className="py-2 pr-2 font-medium">Room</th>
                    <th className="py-2 px-2 font-medium">Furniture Item</th>
                    <th className="py-2 px-2 font-medium">Status</th>
                    <th className="py-2 px-2 font-medium">Current Condition</th>
                    <th className="py-2 pl-2 font-medium">What to Change (Before → After)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0D5]">
                  {analysis.furnitureAudit.items.map((item) => (
                    <tr key={`${item.roomId}_${item.blockId}`}>
                      <td className="py-2 pr-2 font-medium text-[#231C18]">{item.roomName}</td>
                      <td className="py-2 px-2 text-[#231C18]">
                        {item.itemName}
                        {item.isDetectedExisting && (
                          <span className="ml-1.5 font-mono text-[10px] text-[#6B511B]">
                            (Detected)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] font-semibold">
                        {item.severity === 'critical' ? (
                          <span className="text-[#B42318]">CRITICAL</span>
                        ) : item.severity === 'needs_change' ? (
                          <span className="text-[#B45309]">CHANGE</span>
                        ) : (
                          <span className="text-[#9E533B]">ALIGNED</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-[#5A625E]">{item.currentIssue}</td>
                      <td className="py-2 pl-2 text-[#2B211C]">
                        {item.severity === 'optimal' ? 'No relocation required.' : item.whatToChange}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Section 14–18: Identified Concerns & 3-Option Remedies */}
        {includeRemedies && (
          <section id="dossier-sec-03" className="space-y-3 print-break-before">
            <h2 className="font-display text-base font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-2">
              03. Identified Concerns & Three-Tier Practical Remedies
            </h2>
            {analysis.concerns.length === 0 ? (
              <p className="text-xs text-[#9E533B]">No Vastu concerns detected for the current plan.</p>
            ) : (
              <div className="space-y-4">
                {analysis.concerns.map((c, idx) => {
                  const chosen = project.selectedRemedies.find((s) => s.concernId === c.id);
                  return (
                    <div
                      key={c.id}
                      className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2 print-avoid-break"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-display text-sm font-semibold text-[#231C18]">
                          {idx + 1}. {c.title}
                        </div>
                        <span className="font-mono text-[11px] uppercase text-[#B42318]">
                          {c.severity} · {c.actualZone} → {c.idealZones.join('/')}
                        </span>
                      </div>
                      <p className="text-xs text-[#3F4743] leading-relaxed">{c.explanation}</p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 text-[11px]">
                        {c.options.map((o) => (
                          <div
                            key={o.tier}
                            className={`p-2.5 rounded border ${
                              chosen?.optionTier === o.tier
                                ? 'bg-[#F5EBE4] border-[#A64E35]'
                                : 'bg-white border-[#DDD2C6]'
                            }`}
                          >
                            <div className="font-semibold text-[#A64E35]">
                              Option {o.tier}: {o.tierLabel} {chosen?.optionTier === o.tier ? ' (Selected)' : ''}
                            </div>
                            <div className="text-[#3F4743] mt-0.5 leading-snug">{o.description}</div>
                            <div className="font-mono text-[10px] text-[#5A625E] mt-1">
                              {o.costCategory} cost · {o.classification}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Architectural Area Schedule, Daylight/Ventilation & Multi-Floor Stack Summary */}
        {(areaSchedule || ventilationAudit) && (
          <section id="dossier-sec-04" className="space-y-3 print-avoid-break">
            <h2 className="font-display text-base font-semibold text-[#231C18] border-b border-[#EAE0D5] pb-2">
              04. Architectural Area Schedule, Daylight/Ventilation &amp; Vertical Stack Summary
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              {areaSchedule && (
                <>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                      Net Carpet Area
                    </div>
                    <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                      {Math.round(areaSchedule.netCarpetSqFt).toLocaleString()} sq.ft
                    </div>
                    <div className="text-[11px] text-[#5A625E] tabular-nums">
                      {areaSchedule.netCarpetSqM.toFixed(1)} sq.m · {areaSchedule.efficiencyPct}% efficiency
                    </div>
                  </div>
                  <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                      Habitable vs Wet/Service
                    </div>
                    <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                      {Math.round(areaSchedule.habitableSqFt)} / {Math.round(areaSchedule.wetServiceSqFt)}
                    </div>
                    <div className="text-[11px] text-[#5A625E]">
                      sq.ft ({areaSchedule.items.length} spaces mapped)
                    </div>
                  </div>
                </>
              )}
              {ventilationAudit && (
                <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                    Microclimate &amp; Daylight
                  </div>
                  <div className="font-mono text-base font-semibold text-[#A64E35] tabular-nums mt-0.5">
                    {ventilationAudit.overallVentilationScore}/100
                  </div>
                  <div className="text-[11px] text-[#5A625E] tabular-nums">
                    {ventilationAudit.crossVentilatedCount} cross-vent · {ventilationAudit.morningDaylightCount} morning-lit
                  </div>
                </div>
              )}
              <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                  Multi-Floor Stack Audit
                </div>
                <div className="font-mono text-base font-semibold text-[#231C18] tabular-nums mt-0.5">
                  {project.floors.length < 2
                    ? 'Single Level'
                    : `${verticalStackConflicts.filter((c) => c.severity === 'critical').length} Critical`}
                </div>
                <div className="text-[11px] text-[#5A625E]">
                  {project.floors.length < 2
                    ? 'Add upper level for vertical clash check'
                    : `${verticalStackConflicts.length} floor-to-floor overlaps audited`}
                </div>
              </div>
            </div>
            {verticalStackConflicts.filter((c) => c.severity !== 'aligned').length > 0 && (
              <div className="space-y-1.5 text-xs">
                {verticalStackConflicts
                  .filter((c) => c.severity !== 'aligned')
                  .slice(0, 5)
                  .map((clash) => (
                    <div
                      key={clash.id}
                      className="p-2.5 rounded border border-[#E6C9C5] bg-[#FDF6F5] flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="font-medium text-[#7A271A]">
                        {clash.upperFloorLabel} ({clash.upperRoomName}) over {clash.lowerFloorLabel} (
                        {clash.lowerRoomName})
                      </span>
                      <span className="text-[11px] text-[#5A625E]">{clash.mitigation}</span>
                    </div>
                  ))}
              </div>
            )}
          </section>
        )}

        {/* Section 22–23: Sources, Methodology & Safety Limitations */}
        <section id="dossier-sec-05" className="pt-4 border-t border-[#DDD2C6] space-y-2 text-[11px] text-[#5A625E] leading-relaxed print-avoid-break">
          <div className="font-semibold text-[#231C18]">
            05. Methodology, Sources & Engineering Limitations
          </div>
          <p>
            <strong>Active Framework:</strong> {school.name} ({school.primarySources.join(', ')}).
          </p>
          <p>
            <strong>Scoring & Disclaimer:</strong> {analysis.methodologyNote}
          </p>
          {analysis.missingInformation.length > 0 && (
            <p className="text-[#8E530B]">
              <strong>Missing Information / Assumptions:</strong> {analysis.missingInformation.join(' ')}
            </p>
          )}
        </section>

        {/* Architectural Certification & Sign-Off */}
        <section className="pt-5 border-t border-[#DDD2C6] flex flex-wrap items-end justify-between gap-6 print-avoid-break">
          <div className="space-y-1 text-xs">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
              Architectural Certification &amp; Practice Sign-Off
            </div>
            <div className="font-semibold text-[#231C18]">{firmName}</div>
            {profile?.studioContactLine && (
              <div className="text-[11px] text-[#5A625E]">{profile.studioContactLine}</div>
            )}
            <div className="text-[11px] font-mono text-[#7A817C] tabular-nums">
              Issued {new Date(analysis.generatedAt).toLocaleDateString()} · {school.shortName}
            </div>
          </div>
          <div className="text-right space-y-1 min-w-[200px]">
            <div className="h-12 flex items-end justify-end">
              {profile?.architectSignatureDataUrl ? (
                <img
                  src={profile.architectSignatureDataUrl}
                  alt="Architect Signature"
                  className="max-h-11 max-w-[180px] object-contain"
                />
              ) : (
                <span className="text-[10px] font-mono text-[#9AA09C] italic">
                  Signature reserved in Studio Settings
                </span>
              )}
            </div>
            <div className="border-t border-[#231C18]/30 pt-1 text-xs font-semibold text-[#231C18]">
              {profile?.displayName || 'Principal Vastu Architect'}
            </div>
            <div className="text-[11px] text-[#5A625E]">
              {profile?.architectTitle || 'Principal Architect'}
              {profile?.councilRegNumber ? ` · Reg: ${profile.councilRegNumber}` : ''}
            </div>
          </div>
        </section>
      </article>

      {/* PDF Document Preview Modal */}
      {pdfPreview && (
        <div
          className="no-print fixed inset-0 z-50 bg-[#231C18]/65 flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-preview-modal-title"
          onClick={() => setPdfPreview(null)}
        >
          <div
            className="bg-white border border-[#DDD2C6] rounded-xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-[#DDD2C6] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3
                  id="pdf-preview-modal-title"
                  className="font-display text-sm font-semibold text-[#231C18] truncate"
                >
                  PDF Dossier Preview — {pdfPreview.fileName}
                </h3>
                <div className="text-[11px] font-mono text-[#5A625E] mt-0.5 tabular-nums">
                  A4 Architectural Dossier · {pdfPreview.pageCount}{' '}
                  {pdfPreview.pageCount === 1 ? 'page' : 'pages'} · Overall Score{' '}
                  {analysis.overallScore}/100 · {school.shortName}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadFromPreview}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  {pdfStatus === 'downloaded' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Downloaded
                    </>
                  ) : (
                    <>
                      <FileDown className="w-3.5 h-3.5" />
                      Download PDF
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  className="p-2 text-[#5A625E] hover:text-[#231C18] hover:bg-[#EAE0D5] rounded-lg cursor-pointer"
                  aria-label="Close PDF preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Embedded PDF Iframe */}
            <div className="flex-1 bg-[#525659] min-h-0 relative">
              <iframe
                src={`${pdfPreview.blobUrl}#toolbar=1&view=FitH`}
                title="Architectural Vastu PDF Dossier Preview"
                className="w-full h-full border-0"
              />
            </div>

            {/* Subtle Modal Footer */}
            <div className="px-5 py-2.5 border-t border-[#DDD2C6] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A625E] shrink-0">
              <span>
                Verify page margins, vector floor plan alignment, and remedy schedules above before sending to your client.
              </span>
              <button
                type="button"
                onClick={handleDownloadFromPreview}
                className="font-medium text-[#A64E35] hover:underline cursor-pointer"
              >
                Save {pdfPreview.fileName}
              </button>
            </div>
          </div>
        </div>
      )}

      <WorkingDrawingsModal
        open={gfcModalOpen}
        onClose={() => setGfcModalOpen(false)}
        project={project}
        profile={profile}
        activeFloorIdx={0}
      />
    </div>
  );
};
