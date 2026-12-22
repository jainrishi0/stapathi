import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Compass,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Search,
} from 'lucide-react';
import {
  buildRoomComplianceMatrix,
  ComplianceMatrixRow,
  exportComplianceMatrixToCsv,
  MatrixCellScore,
  MatrixCellTier,
  MatrixGranularity,
  MatrixZoneColumn,
} from '../engine/vastuComplianceMatrixEngine';
import {
  exportComplianceMatrixPdf,
  generateComplianceMatrixPdf,
  PdfDossierArtifact,
} from '../engine/pdfDossierExporter';
import {
  NavSectionId,
  ProjectAnalysisReport,
  UserProfile,
  VastuProject,
} from '../types/vastu';

export interface VastuComplianceMatrixPanelProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  profile?: UserProfile | null;
  selectedRoomId?: string | null;
  onSelectRoom?: (roomId: string) => void;
  onNavigate?: (section: NavSectionId) => void;
  /** Optional callback when Reports wants to open the generated PDF inside its preview modal */
  onPreviewPdfArtifact?: (artifact: PdfDossierArtifact) => void;
  compactHeader?: boolean;
}

type StatusFilter = 'all' | 'issues' | 'critical' | 'optimal';
type SortKey = 'plan' | 'score_asc' | 'gap_desc' | 'name';

function cellToneClasses(tier: MatrixCellTier): string {
  switch (tier) {
    case 'ideal':
      return 'bg-[#E9F5EE] text-[#9E533B] hover:bg-[#DCF0E4]';
    case 'acceptable':
      return 'bg-[#FCF9EC] text-[#8E530B] hover:bg-[#F7F1D8]';
    case 'suboptimal':
      return 'bg-[#FEF3E6] text-[#B45309] hover:bg-[#FDE7CE]';
    default:
      return 'bg-[#FDECEB] text-[#B42318] hover:bg-[#FBDCD9]';
  }
}

function tierLabel(tier: MatrixCellTier): string {
  switch (tier) {
    case 'ideal':
      return 'Optimal / Ideal';
    case 'acceptable':
      return 'Acceptable';
    case 'suboptimal':
      return 'Suboptimal';
    default:
      return 'Avoid / Critical';
  }
}

export const VastuComplianceMatrixPanel: React.FC<VastuComplianceMatrixPanelProps> = ({
  project,
  analysis,
  profile = null,
  selectedRoomId = null,
  onSelectRoom,
  onNavigate,
  onPreviewPdfArtifact,
  compactHeader = false,
}) => {
  const [granularity, setGranularity] = useState<MatrixGranularity>('9_zone');
  const [floorFilter, setFloorFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('plan');
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectedCell, setInspectedCell] = useState<{
    roomId: string;
    zoneCode: string;
  } | null>(null);
  const [exportState, setExportState] = useState<'idle' | 'generating' | 'done' | 'error'>('idle');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const matrix = useMemo(
    () => buildRoomComplianceMatrix(project, analysis, granularity),
    [project, analysis, granularity]
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = matrix.rows.filter((row) => {
      if (floorFilter !== 'all' && row.floorId !== floorFilter) return false;
      if (statusFilter === 'issues' && row.currentScore >= 80) return false;
      if (statusFilter === 'critical' && row.currentStatus !== 'critical' && row.currentScore >= 58) {
        return false;
      }
      if (statusFilter === 'optimal' && row.currentScore < 80) return false;
      if (q) {
        const hay = `${row.roomName} ${row.roomTypeLabel} ${row.currentZone8} ${row.currentZone16} ${row.floorLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'score_asc') {
      return [...filtered].sort((a, b) => a.currentScore - b.currentScore);
    }
    if (sortBy === 'gap_desc') {
      return [...filtered].sort((a, b) => b.potentialGain - a.potentialGain);
    }
    if (sortBy === 'name') {
      return [...filtered].sort((a, b) => a.roomName.localeCompare(b.roomName));
    }
    return filtered;
  }, [matrix.rows, floorFilter, statusFilter, searchQuery, sortBy]);

  // Resolve inspected cell (defaults to selected room's current zone or lowest-scoring room's current zone)
  const activeInspection = useMemo<{
    row: ComplianceMatrixRow;
    col: MatrixZoneColumn;
    cell: MatrixCellScore;
  } | null>(() => {
    if (visibleRows.length === 0) return null;
    if (inspectedCell) {
      const r = visibleRows.find((row) => row.roomId === inspectedCell.roomId);
      const c = matrix.columns.find((col) => col.code === inspectedCell.zoneCode);
      if (r && c && r.cells[c.code]) {
        return { row: r, col: c, cell: r.cells[c.code] };
      }
    }
    const fallbackRow =
      (selectedRoomId && visibleRows.find((r) => r.roomId === selectedRoomId)) ||
      [...visibleRows].sort((a, b) => a.currentScore - b.currentScore)[0];
    const fallbackCol =
      matrix.columns.find((c) => c.code === fallbackRow.currentZoneCode) || matrix.columns[0];
    const fallbackCell = fallbackRow.cells[fallbackCol.code];
    return fallbackCell ? { row: fallbackRow, col: fallbackCol, cell: fallbackCell } : null;
  }, [inspectedCell, visibleRows, matrix.columns, selectedRoomId]);

  const visibleZoneAverages = useMemo(() => {
    const out: Record<string, { count: number; avg: number | null }> = {};
    for (const col of matrix.columns) {
      const occ = visibleRows.filter((r) => r.currentZoneCode === col.code);
      out[col.code] = {
        count: occ.length,
        avg:
          occ.length > 0
            ? Math.round(occ.reduce((sum, r) => sum + r.currentScore, 0) / occ.length)
            : null,
      };
    }
    return out;
  }, [matrix.columns, visibleRows]);

  const handleExportPdf = (previewOnly = false) => {
    setExportState('generating');
    setExportNotice(null);
    window.setTimeout(() => {
      try {
        if (previewOnly && onPreviewPdfArtifact) {
          const artifact = generateComplianceMatrixPdf({
            project,
            analysis,
            profile,
            granularity,
            floorFilterId: floorFilter,
          });
          onPreviewPdfArtifact(artifact);
          setExportState('done');
          setExportNotice(
            `Prepared ${granularity === '16_zone' ? '16-Zone' : '9-Zone'} Matrix PDF (${artifact.pageCount} ${artifact.pageCount === 1 ? 'page' : 'pages'}).`
          );
        } else {
          const artifact = exportComplianceMatrixPdf({
            project,
            analysis,
            profile,
            granularity,
            floorFilterId: floorFilter,
          });
          setExportState('done');
          setExportNotice(`Downloaded ${artifact.fileName} (${artifact.pageCount}p).`);
        }
        window.setTimeout(() => setExportState('idle'), 3200);
      } catch (err) {
        setExportState('error');
        setExportNotice(err instanceof Error ? err.message : 'PDF export failed.');
      }
    }, 30);
  };

  const handleExportCsv = () => {
    const csv = exportComplianceMatrixToCsv(matrix);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = project.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Vastu_Project';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}_Vastu_Compliance_Matrix_${granularity === '16_zone' ? '16Zone' : '9Zone'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice('Exported compliance matrix spreadsheet (.csv).');
  };

  const is16 = granularity === '16_zone';

  return (
    <section className="atelier-card rounded-xl overflow-hidden bg-white border border-[#DDD2C6]">
      {/* Obsidian-Pine Editorial Masthead */}
      <div
        className={`bg-[#161210] text-[#F7F2EC] border-b border-[#2E2520] flex flex-wrap items-center justify-between gap-4 ${
          compactHeader ? 'px-5 py-3.5' : 'px-6 py-4'
        }`}
      >
        <div className="min-w-0">
          <div className="font-mono text-[10px] tracking-[0.14em] text-[#DF8565]">
            Directional Compliance Schedule · {is16 ? '16-Zone MahaVastu + Center' : '9-Zone Cardinal + Center'}
          </div>
          <h3 className="font-editorial text-xl sm:text-2xl font-semibold text-[#F7F2EC] mt-0.5 leading-tight">
            Room Vastu Compliance Matrix
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A3B2AA] font-mono tabular-nums">
            <span>{matrix.schoolName}</span>
            <span aria-hidden="true">·</span>
            <span>True North {project.northAngleDeg}°</span>
            <span aria-hidden="true">·</span>
            <span>{matrix.kpis.totalRooms} Spaces Scored</span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={matrix.rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E4EBE6] border border-[#44342C] bg-[#18251F] hover:bg-[#21332B] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#DF8565]" />
            Export CSV
          </button>

          {onPreviewPdfArtifact && (
            <button
              type="button"
              onClick={() => handleExportPdf(true)}
              disabled={exportState === 'generating' || matrix.rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F7F2EC] border border-[#3B5749] bg-[#1A2D24] hover:bg-[#243D31] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Preview Matrix PDF
            </button>
          )}

          <button
            type="button"
            onClick={() => handleExportPdf(false)}
            disabled={exportState === 'generating' || matrix.rows.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#DF8565] text-[#161210] hover:bg-[#E7CE90] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {exportState === 'generating' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : exportState === 'done' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            {exportState === 'generating' ? 'Exporting PDF...' : 'Export PDF'}
          </button>
        </div>
      </div>

      {/* Inline Export Feedback Notice */}
      {exportNotice && (
        <div
          className={`px-6 py-2 text-xs border-b flex items-center justify-between gap-2 ${
            exportState === 'error'
              ? 'bg-[#FDF6F5] border-[#E5B8B3] text-[#8E1C13]'
              : 'bg-[#F3F8F5] border-[#D3E5DA] text-[#A64E35]'
          }`}
        >
          <span className="font-mono">{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-[11px] underline hover:no-underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unboxed 4-Column Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DDD2C6] border-b border-[#DDD2C6] bg-[#F7F2EC]">
        <div className="px-5 py-3">
          <div className="text-[11px] text-[#5A625E]">Matrix Compliance Index</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-semibold text-[#A64E35]">
              {matrix.kpis.overallMatrixIndex}
            </span>
            <span className="text-xs text-[#5A625E]">/ 100 avg</span>
          </div>
        </div>
        <div className="px-5 py-3">
          <div className="text-[11px] text-[#5A625E]">Optimal Placements</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-semibold text-[#9E533B]">
              {matrix.kpis.optimalRooms}
            </span>
            <span className="text-xs text-[#5A625E]">
              of {matrix.kpis.totalRooms} spaces · {matrix.kpis.criticalRooms} critical
            </span>
          </div>
        </div>
        <div className="px-5 py-3">
          <div className="text-[11px] text-[#5A625E]">Zones Needing Action</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={`text-xl font-semibold ${
                matrix.kpis.zonesNeedingAction > 0 ? 'text-[#B45309]' : 'text-[#9E533B]'
              }`}
            >
              {matrix.kpis.zonesNeedingAction}
            </span>
            <span className="text-xs text-[#5A625E]">
              of {matrix.columns.length} sectors (&lt;75 avg)
            </span>
          </div>
        </div>
        <div className="px-5 py-3">
          <div className="text-[11px] text-[#5A625E]">Max Relocation Uplift</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-semibold text-[#9E533B]">
              +{matrix.kpis.maxRelocationUplift}
            </span>
            <span className="text-xs text-[#5A625E]">
              pts peak · +{matrix.kpis.averageGapToIdeal} avg gap
            </span>
          </div>
        </div>
      </div>

      {/* Filter, Granularity Toggle & Search Bar */}
      <div className="px-5 py-3 bg-white border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 9-Zone / 16-Zone Segmented Toggle */}
          <div
            className="inline-flex items-center p-0.5 bg-[#F2F0E8] border border-[#DDD2C6] rounded-lg"
            role="group"
            aria-label="Zone granularity"
          >
            <button
              type="button"
              onClick={() => setGranularity('9_zone')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                granularity === '9_zone'
                  ? 'bg-[#A64E35] text-white'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              9-Zone Cardinal
            </button>
            <button
              type="button"
              onClick={() => setGranularity('16_zone')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                granularity === '16_zone'
                  ? 'bg-[#A64E35] text-white'
                  : 'text-[#5A625E] hover:text-[#231C18]'
              }`}
            >
              16-Zone MahaVastu
            </button>
          </div>

          {/* Compliance Status Filter */}
          <div
            className="inline-flex items-center p-0.5 bg-[#F2F0E8] border border-[#DDD2C6] rounded-lg"
            role="group"
            aria-label="Filter rooms by compliance status"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'issues', label: 'Needs Action' },
                { id: 'critical', label: 'Critical' },
                { id: 'optimal', label: 'Optimal' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === opt.id
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E] hover:text-[#231C18]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {project.floors.length > 1 && (
            <select
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value)}
              aria-label="Filter by floor"
              className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18] focus:outline-none focus:border-[#A64E35]"
            >
              <option value="all">All Floors ({project.floors.length})</option>
              {project.floors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7A817C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search room or zone..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18] placeholder:text-[#8A918C] w-44 focus:outline-none focus:border-[#A64E35]"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort matrix rows"
            className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18] focus:outline-none focus:border-[#A64E35]"
          >
            <option value="plan">Sort: Plan Order</option>
            <option value="score_asc">Sort: Lowest Score First</option>
            <option value="gap_desc">Sort: Highest Uplift Gap</option>
            <option value="name">Sort: Room Name</option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {matrix.rows.length === 0 ? (
        <div className="px-6 py-12 text-center bg-[#F7F2EC]">
          <Compass className="w-7 h-7 text-[#9E533B] mx-auto mb-2.5" />
          <div className="text-sm font-semibold text-[#231C18]">
            No rooms available to score yet
          </div>
          <p className="text-xs text-[#5A625E] mt-1 max-w-md mx-auto">
            Add rooms or import a CAD floor plan in Drawing Studio to generate the directional compliance matrix.
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('drawing_studio')}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] rounded-lg transition-colors cursor-pointer"
            >
              Open Drawing Studio
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="px-6 py-10 text-center bg-[#F7F2EC] text-xs text-[#5A625E]">
          No rooms match the current search or status filter.{' '}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
              setFloorFilter('all');
            }}
            className="text-[#A64E35] font-semibold underline hover:no-underline cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          {/* High-Density Directional Matrix Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#F7F2EC] border-b border-[#DDD2C6] text-[#5A625E]">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 bg-[#F7F2EC] text-left px-4 py-2.5 font-semibold text-[#231C18] border-r border-[#DDD2C6] min-w-[185px]"
                  >
                    Room &amp; Placement
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-2.5 text-center font-semibold border-r border-[#DDD2C6] whitespace-nowrap"
                    title="Current directional zone and live analyzed score"
                  >
                    Live
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-2.5 text-center font-semibold border-r border-[#DDD2C6] whitespace-nowrap"
                    title="Best directional zone and potential score uplift"
                  >
                    Ideal Gap
                  </th>
                  {matrix.columns.map((col) => (
                    <th
                      key={col.code}
                      scope="col"
                      title={`${col.fullName} · ${col.azimuthLabel} · ${col.element} · ${col.dikpala}`}
                      className={`px-1.5 py-2 text-center border-r border-[#DDD2C6] last:border-r-0 ${
                        is16 ? 'min-w-[46px]' : 'min-w-[62px]'
                      }`}
                    >
                      <div className="font-mono font-bold text-[#231C18] text-[11px]">
                        {col.shortLabel}
                      </div>
                      <div className="text-[9.5px] font-normal text-[#7A817C] leading-tight">
                        {col.element}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD2C6]">
                {visibleRows.map((row) => {
                  const isRowSelected =
                    selectedRoomId === row.roomId || activeInspection?.row.roomId === row.roomId;
                  return (
                    <tr
                      key={row.roomId}
                      className={`transition-colors ${
                        isRowSelected ? 'bg-[#F5FAF7]' : 'bg-white hover:bg-[#F7F2EC]'
                      }`}
                    >
                      {/* Sticky Room Identity Cell */}
                      <td
                        onClick={() => {
                          setInspectedCell({ roomId: row.roomId, zoneCode: row.currentZoneCode });
                          onSelectRoom?.(row.roomId);
                        }}
                        className={`sticky left-0 z-10 px-4 py-2 border-r border-[#DDD2C6] cursor-pointer ${
                          isRowSelected ? 'bg-[#F5FAF7]' : 'bg-white'
                        }`}
                      >
                        <div className="font-semibold text-[#231C18] truncate max-w-[195px]">
                          {row.roomName}
                        </div>
                        <div className="text-[10.5px] text-[#5A625E] font-mono tabular-nums truncate max-w-[195px]">
                          {row.currentZoneCode === 'CENTER' ? 'CTR' : row.currentZoneCode} · {row.areaSqFt} sf
                          {project.floors.length > 1 ? ` · ${row.floorLabel}` : ''}
                        </div>
                      </td>

                      {/* Live Current Score */}
                      <td className="px-2.5 py-2 text-center border-r border-[#DDD2C6] font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-bold text-xs ${
                            row.currentScore >= 80
                              ? 'text-[#9E533B]'
                              : row.currentScore >= 65
                                ? 'text-[#8E530B]'
                                : row.currentScore >= 50
                                  ? 'text-[#B45309]'
                                  : 'text-[#B42318]'
                          }`}
                        >
                          {row.currentScore}
                        </div>
                        <div className="text-[9.5px] text-[#7A817C]">
                          {row.currentZoneCode === 'CENTER' ? 'CTR' : row.currentZoneCode}
                        </div>
                      </td>

                      {/* Best Ideal Zone & Potential Gap */}
                      <td className="px-2.5 py-2 text-center border-r border-[#DDD2C6] font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-semibold text-[11px] ${
                            row.potentialGain >= 15
                              ? 'text-[#9E533B]'
                              : row.potentialGain > 0
                                ? 'text-[#5A625E]'
                                : 'text-[#9E533B]'
                          }`}
                        >
                          {row.potentialGain > 0 ? `+${row.potentialGain}` : '0'}
                        </div>
                        <div className="text-[9.5px] text-[#7A817C]">
                          → {row.bestZoneCode === 'CENTER' ? 'CTR' : row.bestZoneCode}
                        </div>
                      </td>

                      {/* Cardinal / 16-Zone Score Cells */}
                      {matrix.columns.map((col) => {
                        const cell = row.cells[col.code];
                        if (!cell) return <td key={col.code} className="border-r border-[#DDD2C6]" />;
                        const isCellInspected =
                          activeInspection?.row.roomId === row.roomId &&
                          activeInspection?.col.code === col.code;

                        return (
                          <td
                            key={col.code}
                            className="p-0 border-r border-[#DDD2C6] last:border-r-0"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedCell({ roomId: row.roomId, zoneCode: col.code });
                                onSelectRoom?.(row.roomId);
                              }}
                              onMouseEnter={() =>
                                setInspectedCell({ roomId: row.roomId, zoneCode: col.code })
                              }
                              aria-label={`${row.roomName} in ${col.fullName}: score ${cell.score} out of 100${cell.isCurrent ? ' (current placement)' : ''}`}
                              className={`w-full h-[40px] px-1 flex flex-col items-center justify-center font-mono tabular-nums transition-colors cursor-pointer relative focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A64E35] ${cellToneClasses(
                                cell.tier
                              )} ${
                                cell.isCurrent
                                  ? 'ring-2 ring-inset ring-[#A64E35] font-bold'
                                  : isCellInspected
                                    ? 'ring-1 ring-inset ring-[#9E533B]'
                                    : ''
                              }`}
                            >
                              <span className="text-[11.5px] leading-none">
                                {cell.score}
                              </span>
                              <span className="text-[8.5px] leading-none mt-0.5 tracking-tight opacity-85">
                                {cell.isCurrent
                                  ? '■ CUR'
                                  : cell.isBest
                                    ? '★ IDEAL'
                                    : cell.tier === 'avoid'
                                      ? '× AVOID'
                                      : ''}
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#F5EBE4] border-t-2 border-[#C8DDD0] font-mono tabular-nums">
                  <td className="sticky left-0 z-10 bg-[#F5EBE4] px-4 py-2.5 text-left font-semibold text-[#A64E35] border-r border-[#D3E5DA]">
                    <div>Zone Occupied Average</div>
                    <div className="text-[10px] font-sans font-normal text-[#4D6659]">
                      Mean live score of rooms in each sector
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-center font-bold text-[#A64E35] border-r border-[#D3E5DA]">
                    {visibleRows.length > 0
                      ? Math.round(
                          visibleRows.reduce((s, r) => s + r.currentScore, 0) / visibleRows.length
                        )
                      : '—'}
                  </td>
                  <td className="px-2.5 py-2.5 text-center text-[#5A625E] border-r border-[#D3E5DA]">
                    +{matrix.kpis.averageGapToIdeal}
                  </td>
                  {matrix.columns.map((col) => {
                    const summary = visibleZoneAverages[col.code];
                    const avg = summary?.avg ?? null;
                    return (
                      <td
                        key={`avg_${col.code}`}
                        className="px-1 py-2 text-center border-r border-[#D3E5DA] last:border-r-0"
                      >
                        {avg !== null ? (
                          <>
                            <div
                              className={`text-[11.5px] font-bold ${
                                avg >= 80
                                  ? 'text-[#9E533B]'
                                  : avg >= 62
                                    ? 'text-[#B45309]'
                                    : 'text-[#B42318]'
                              }`}
                            >
                              {avg}
                            </div>
                            <div className="text-[9px] text-[#5A625E]">
                              {summary.count} {summary.count === 1 ? 'rm' : 'rms'}
                            </div>
                          </>
                        ) : (
                          <span className="text-[#9AA6A0]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Interactive Architectural Cell Rationale Strip + Legend */}
          <div className="px-5 py-3.5 bg-[#F7F2EC] border-t border-[#DDD2C6] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {activeInspection ? (
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-semibold text-[#231C18]">
                    {activeInspection.row.roomName}
                  </span>
                  <span className="text-[#9E533B]" aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-[#A64E35]">
                    {activeInspection.col.fullName} ({activeInspection.col.azimuthLabel})
                  </span>
                  <span className="text-[#C8C3B6]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums font-semibold text-[#231C18]">
                    {activeInspection.cell.score}/100 ({tierLabel(activeInspection.cell.tier)})
                  </span>
                  {!activeInspection.cell.isCurrent && (
                    <>
                      <span className="text-[#C8C3B6]" aria-hidden="true">·</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          activeInspection.cell.deltaFromCurrent > 0
                            ? 'text-[#9E533B]'
                            : activeInspection.cell.deltaFromCurrent < 0
                              ? 'text-[#B42318]'
                              : 'text-[#5A625E]'
                        }`}
                      >
                        {activeInspection.cell.deltaFromCurrent > 0
                          ? `+${activeInspection.cell.deltaFromCurrent} pts vs current`
                          : `${activeInspection.cell.deltaFromCurrent} pts vs current`}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs text-[#4F5753] leading-relaxed">
                  {activeInspection.cell.rationale} Element: {activeInspection.col.element} · Dikpala:{' '}
                  {activeInspection.col.dikpala}.
                </p>
              </div>
            ) : null}

            {/* Clean Non-Pill Legend Key */}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] font-mono text-[#5A625E] shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#E9F5EE] border border-[#9E533B]/40 inline-block" />
                80+ Optimal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#FCF9EC] border border-[#8E530B]/40 inline-block" />
                65–79 Acceptable
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#FEF3E6] border border-[#B45309]/40 inline-block" />
                50–64 Suboptimal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#FDECEB] border border-[#B42318]/40 inline-block" />
                &lt;50 Avoid
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#A64E35] font-semibold">
                <span className="w-3 h-3 bg-white ring-2 ring-inset ring-[#A64E35] inline-block" />
                ■ Current · ★ Ideal
              </span>
              {activeInspection && activeInspection.row.currentScore < 60 && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('remedy_centre')}
                  className="inline-flex items-center gap-1 text-[#B42318] font-sans font-semibold hover:underline cursor-pointer"
                >
                  <AlertTriangle className="w-3 h-3" />
                  View Remedies
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};
