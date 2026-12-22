import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeftRight,
  CheckCircle2,
  GitCompare,
  History,
  Layers,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  buildLiveRevisionSnapshot,
  computeRevisionDiff,
} from '../engine/advancedVastuStudioEngine';
import { getFloorBounds } from '../engine/geometryEngine';
import {
  FloorPlan,
  ProjectAnalysisReport,
  ProjectRevision,
  VastuProject,
} from '../types/vastu';

interface RevisionTimelineModalProps {
  open: boolean;
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  revisions: ProjectRevision[];
  onClose: () => void;
  onSaveSnapshot: (label: string, summary: string) => Promise<void>;
  onRestoreRevision: (rev: ProjectRevision) => Promise<void>;
}

const MiniBlueprintPlate: React.FC<{
  floor?: FloorPlan;
  highlightNames?: Set<string>;
  accentHex?: string;
}> = ({ floor, highlightNames, accentHex = '#9E533B' }) => {
  if (!floor || floor.rooms.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-[#7A827E] bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
        No floor rooms recorded
      </div>
    );
  }
  const b = getFloorBounds(floor);
  const pad = 2.5;
  return (
    <svg
      viewBox={`${b.minX - pad} ${b.minY - pad} ${b.width + pad * 2} ${b.height + pad * 2}`}
      className="w-full h-44 bg-white border border-[#DDD2C6] rounded-lg"
    >
      {floor.rooms.map((rm) => {
        const isChanged = highlightNames?.has(rm.name);
        return (
          <g key={rm.id}>
            <rect
              x={rm.x}
              y={rm.y}
              width={rm.width}
              height={rm.height}
              fill={isChanged ? accentHex : '#FBF7F2'}
              fillOpacity={isChanged ? 0.16 : 1}
              stroke={isChanged ? accentHex : '#3B423E'}
              strokeWidth={isChanged ? 0.45 : 0.25}
            />
            <text
              x={rm.x + rm.width / 2}
              y={rm.y + rm.height / 2 + 0.4}
              textAnchor="middle"
              fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.14))}
              fill="#1F1916"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight={isChanged ? '700' : '500'}
            >
              {rm.name.length > 13 ? `${rm.name.slice(0, 12)}…` : rm.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const GhostOverlayBlueprint: React.FC<{
  fromFloor?: FloorPlan;
  toFloor?: FloorPlan;
}> = ({ fromFloor, toFloor }) => {
  const refFloor = toFloor && toFloor.rooms.length > 0 ? toFloor : fromFloor;
  if (!refFloor || refFloor.rooms.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-[#7A827E] bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
        No floor rooms recorded for overlay comparison
      </div>
    );
  }
  const b1 = fromFloor && fromFloor.rooms.length > 0 ? getFloorBounds(fromFloor) : getFloorBounds(refFloor);
  const b2 = toFloor && toFloor.rooms.length > 0 ? getFloorBounds(toFloor) : b1;
  const minX = Math.min(b1.minX, b2.minX);
  const minY = Math.min(b1.minY, b2.minY);
  const maxX = Math.max(b1.minX + b1.width, b2.minX + b2.width);
  const maxY = Math.max(b1.minY + b1.height, b2.minY + b2.height);
  const pad = 2.5;

  return (
    <div className="space-y-2">
      <svg
        viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`}
        className="w-full h-56 bg-white border border-[#DDD2C6] rounded-lg select-none"
        role="img"
        aria-label="Superimposed ghost overlay blueprint comparing baseline and target revisions"
      >
        {/* Baseline Revision (Amber Dashed Wireframe) */}
        {(fromFloor?.rooms || []).map((rm) => (
          <rect
            key={`from_${rm.id}`}
            x={rm.x}
            y={rm.y}
            width={rm.width}
            height={rm.height}
            fill="#D97706"
            fillOpacity="0.09"
            stroke="#B45309"
            strokeWidth="0.4"
            strokeDasharray="1.1 0.8"
          />
        ))}
        {/* Target Revision (Emerald Solid Footprint) */}
        {(toFloor?.rooms || []).map((rm) => (
          <g key={`to_${rm.id}`}>
            <rect
              x={rm.x}
              y={rm.y}
              width={rm.width}
              height={rm.height}
              fill="#9E533B"
              fillOpacity="0.11"
              stroke="#A64E35"
              strokeWidth="0.38"
            />
            <text
              x={rm.x + rm.width / 2}
              y={rm.y + rm.height / 2 + 0.4}
              textAnchor="middle"
              fontSize={Math.max(1.2, Math.min(2.1, rm.width * 0.14))}
              fill="#A64E35"
              fontWeight="600"
            >
              {rm.name.length > 14 ? `${rm.name.slice(0, 13)}…` : rm.name}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-[#5A625E]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-xs border border-dashed border-[#B45309] bg-[#D97706]/15 inline-block" />
          Baseline (From) Geometry
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-xs border border-[#A64E35] bg-[#9E533B]/15 inline-block" />
          Target (To) Geometry
        </span>
      </div>
    </div>
  );
};

export const RevisionTimelineModal: React.FC<RevisionTimelineModalProps> = ({
  open,
  project,
  analysis,
  revisions,
  onClose,
  onSaveSnapshot,
  onRestoreRevision,
}) => {
  const liveRev = useMemo(
    () => buildLiveRevisionSnapshot(project, analysis),
    [project, analysis]
  );

  // Ordered oldest -> newest for chart, plus live workspace at the tip
  const allPoints = useMemo(() => {
    const savedChrono = [...revisions].reverse();
    return [...savedChrono, liveRev];
  }, [revisions, liveRev]);

  const [fromId, setFromId] = useState<string>(() =>
    revisions.length > 0 ? revisions[revisions.length - 1].id : liveRev.id
  );
  const [toId, setToId] = useState<string>(liveRev.id);
  const [compareFloorIdx, setCompareFloorIdx] = useState<number>(0);
  const [diffViewMode, setDiffViewMode] = useState<'side_by_side' | 'ghost_overlay'>('side_by_side');
  const [newLabel, setNewLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Auto-sync From/To selectors when switching projects or saving the first new milestone
  useEffect(() => {
    setCompareFloorIdx(0);
    setToId(liveRev.id);
    if (revisions.length > 0) {
      setFromId((prev) => {
        const stillValid = revisions.some((r) => r.id === prev);
        return stillValid ? prev : revisions[revisions.length - 1].id;
      });
    } else {
      setFromId(liveRev.id);
    }
  }, [project.id, revisions, liveRev.id]);

  const fromRev = allPoints.find((r) => r.id === fromId) || allPoints[0];
  const toRev = allPoints.find((r) => r.id === toId) || liveRev;

  const diff = useMemo(() => {
    if (!fromRev || !toRev) return null;
    return computeRevisionDiff(project, fromRev, toRev);
  }, [project, fromRev, toRev]);

  const chartData = useMemo(
    () =>
      allPoints.map((r, idx) => ({
        step: idx === allPoints.length - 1 ? 'Live' : `R${idx + 1}`,
        label: r.label,
        score: r.overallScore,
      })),
    [allPoints]
  );

  if (!open) return null;

  const movedSet = new Set([
    ...(diff?.movedRooms.map((m) => m.name) || []),
    ...(diff?.addedRooms || []),
  ]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#161210]/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="bg-[#FBF7F2] border border-[#D8CBBF] rounded-xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#2E2520] shrink-0">
          <div className="flex items-center gap-3">
            <History className="w-5 h-5 text-[#DF8565]" />
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565]">
                Client Consultancy &amp; Version Control · {project.name}
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                Visual Revision Timeline &amp; Side-by-Side Comparison
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#A6B3AA] hover:text-white rounded-md cursor-pointer"
            aria-label="Close Revision Timeline"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Top Row: Save New Milestone + Score Trajectory Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 bg-white border border-[#D8CBBF] rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#1F1916]">
                  Capture New Design Milestone
                </h3>
                <p className="text-xs text-[#5A625E] mt-1">
                  Snapshot current floor geometry, True North ({project.northAngleDeg}°), score ({analysis.overallScore}/100), and remedies for client comparison.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter' && !saving) {
                      e.preventDefault();
                      setSaving(true);
                      try {
                        const label =
                          newLabel.trim() ||
                          `Milestone ${revisions.length + 1} (${analysis.overallScore}/100)`;
                        await onSaveSnapshot(
                          label,
                          `Score ${analysis.overallScore}/100 · True North ${project.northAngleDeg}° · ${project.selectedRemedies.length} remedies`
                        );
                        setNewLabel('');
                      } finally {
                        setSaving(false);
                      }
                    }
                  }}
                  placeholder="e.g. Client Meeting 2 — Kitchen Swapped to SE (Enter to save)"
                  className="flex-1 px-3 py-2 text-xs bg-[#F7F2EC] border border-[#D8CBBF] rounded-lg focus:outline-none focus:border-[#A64E35]"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const label =
                        newLabel.trim() ||
                        `Milestone ${revisions.length + 1} (${analysis.overallScore}/100)`;
                      await onSaveSnapshot(
                        label,
                        `Score ${analysis.overallScore}/100 · True North ${project.northAngleDeg}° · ${project.selectedRemedies.length} remedies`
                      );
                      setNewLabel('');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Milestone'}
                </button>
              </div>
              <div className="text-[11px] text-[#5A625E] font-mono tabular-nums border-t border-[#EAE0D5] pt-2.5">
                {revisions.length} saved revision{revisions.length === 1 ? '' : 's'} + Current Live Workspace
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#D8CBBF] rounded-xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-sm font-semibold text-[#1F1916]">
                  Vastu Score Progression Across Milestones
                </h3>
                <span className="font-mono text-xs text-[#9E533B] tabular-nums">
                  Current: {analysis.overallScore}/100
                </span>
              </div>
              <div className="h-32 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 6, right: 12, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D5" />
                    <XAxis dataKey="step" tick={{ fontSize: 10, fill: '#5A625E' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#5A625E' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161210',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#F7F2EC',
                        fontSize: '11px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="#A64E35"
                      strokeWidth={2}
                      fill="#C86446"
                      fillOpacity={0.22}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Side-by-Side Comparison Deck */}
          <div className="bg-white border border-[#D8CBBF] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#F7F2EC] border-b border-[#EAE0D5] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1F1916]">
                <GitCompare className="w-4 h-4 text-[#9E533B]" />
                Side-by-Side Blueprint &amp; Category Score Diff
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-md border border-[#D8CBBF]">
                  <button
                    type="button"
                    onClick={() => setDiffViewMode('side_by_side')}
                    className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                      diffViewMode === 'side_by_side'
                        ? 'bg-white text-[#1F1916] shadow-xs'
                        : 'text-[#5A625E]'
                    }`}
                  >
                    Side-by-Side
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffViewMode('ghost_overlay')}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                      diffViewMode === 'ghost_overlay'
                        ? 'bg-[#A64E35] text-[#DF8565]'
                        : 'text-[#5A625E]'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    Ghost Overlay
                  </button>
                </div>

                <select
                  aria-label="Compare From Revision"
                  value={fromRev?.id || ''}
                  onChange={(e) => setFromId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-md"
                >
                  {allPoints.map((r) => (
                    <option key={r.id} value={r.id}>
                      From: {r.label} ({r.overallScore}/100)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const prevFrom = fromId;
                    setFromId(toId);
                    setToId(prevFrom);
                  }}
                  title="Swap From & To revisions"
                  className="p-1 text-[#9E533B] hover:bg-[#EAE0D5] rounded cursor-pointer"
                  aria-label="Swap compared revisions"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
                <select
                  aria-label="Compare To Revision"
                  value={toRev?.id || ''}
                  onChange={(e) => setToId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-md"
                >
                  {allPoints.map((r) => (
                    <option key={r.id} value={r.id}>
                      To: {r.label} ({r.overallScore}/100)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {diff && (
              <div className="p-5 space-y-5">
                {Math.max(fromRev.snapshot.floors.length, toRev.snapshot.floors.length) > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#5A625E] mr-1">
                      Floor Plate:
                    </span>
                    {Array.from({
                      length: Math.max(
                        fromRev.snapshot.floors.length,
                        toRev.snapshot.floors.length
                      ),
                    }).map((_, idx) => {
                      const label =
                        toRev.snapshot.floors[idx]?.label ||
                        fromRev.snapshot.floors[idx]?.label ||
                        `Floor ${idx + 1}`;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setCompareFloorIdx(idx)}
                          className={`px-2.5 py-1 text-[11px] rounded border cursor-pointer ${
                            compareFloorIdx === idx
                              ? 'bg-[#A64E35] text-white border-[#A64E35]'
                              : 'bg-[#F7F2EC] text-[#5A625E] border-[#D8CBBF]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}
                {/* Blueprint Diff View: Side-by-Side or Superimposed Ghost Overlay */}
                {diffViewMode === 'ghost_overlay' ? (
                  <GhostOverlayBlueprint
                    fromFloor={fromRev.snapshot.floors[compareFloorIdx] || fromRev.snapshot.floors[0]}
                    toFloor={toRev.snapshot.floors[compareFloorIdx] || toRev.snapshot.floors[0]}
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#1F1916]">{fromRev.label}</span>
                        <span className="font-mono tabular-nums text-[#5A625E]">
                          {diff.fromScore}/100 · N {fromRev.snapshot.northAngleDeg}°
                        </span>
                      </div>
                      <MiniBlueprintPlate
                        floor={fromRev.snapshot.floors[compareFloorIdx] || fromRev.snapshot.floors[0]}
                        highlightNames={movedSet}
                        accentHex="#B45309"
                      />
                      {fromRev.id !== liveRev.id && (
                        <button
                          type="button"
                          disabled={restoringId === fromRev.id}
                          onClick={async () => {
                            setRestoringId(fromRev.id);
                            try {
                              await onRestoreRevision(fromRev);
                              onClose();
                            } finally {
                              setRestoringId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore “{fromRev.label}”
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#1F1916]">{toRev.label}</span>
                        <span className="font-mono tabular-nums font-semibold text-[#9E533B]">
                          {diff.toScore}/100 ({diff.scoreDelta >= 0 ? `+${diff.scoreDelta}` : diff.scoreDelta} pts) · N{' '}
                          {toRev.snapshot.northAngleDeg}°
                        </span>
                      </div>
                      <MiniBlueprintPlate
                        floor={toRev.snapshot.floors[compareFloorIdx] || toRev.snapshot.floors[0]}
                        highlightNames={movedSet}
                        accentHex="#9E533B"
                      />
                    </div>
                  </div>
                )}

                {/* Category Score Delta Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {diff.categoryDeltas.map((cd) => (
                    <div
                      key={cd.category}
                      className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-center"
                    >
                      <div className="text-[10px] font-mono uppercase text-[#5A625E] truncate">
                        {cd.category}
                      </div>
                      <div className="font-mono text-sm font-semibold text-[#1F1916] tabular-nums mt-0.5">
                        {cd.from} → {cd.to}
                      </div>
                      <div
                        className={`font-mono text-[11px] tabular-nums font-semibold ${
                          cd.delta > 0
                            ? 'text-[#9E533B]'
                            : cd.delta < 0
                            ? 'text-[#B42318]'
                            : 'text-[#7A827E]'
                        }`}
                      >
                        {cd.delta > 0 ? `+${cd.delta}` : cd.delta === 0 ? '0' : cd.delta} pts
                      </div>
                    </div>
                  ))}
                </div>

                {/* Room & Concern Changes */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
                    <div className="font-semibold text-[#1F1916]">Spatial &amp; Room Shifts</div>
                    {diff.movedRooms.length === 0 && diff.addedRooms.length === 0 && diff.removedRooms.length === 0 ? (
                      <p className="text-[#5A625E]">Room footprints are identical between these milestones.</p>
                    ) : (
                      <ul className="space-y-1 text-[#3F4743]">
                        {diff.addedRooms.map((n) => (
                          <li key={`add_${n}`} className="text-[#9E533B]">
                            + Added room: <strong>{n}</strong>
                          </li>
                        ))}
                        {diff.removedRooms.map((n) => (
                          <li key={`rem_${n}`} className="text-[#B42318]">
                            − Removed room: <strong>{n}</strong>
                          </li>
                        ))}
                        {diff.movedRooms.map((m) => (
                          <li key={`mv_${m.name}`}>
                            • <strong>{m.name}</strong>: {m.fromZone} → {m.toZone}
                            {m.areaDeltaSqFt !== 0 ? ` (${m.areaDeltaSqFt > 0 ? '+' : ''}${m.areaDeltaSqFt} sq.ft)` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
                    <div className="font-semibold text-[#1F1916]">Resolved vs. New Concerns</div>
                    {diff.resolvedConcerns.length === 0 && diff.newConcerns.length === 0 ? (
                      <p className="text-[#5A625E]">Concern register unchanged between selected milestones.</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.resolvedConcerns.slice(0, 5).map((rc) => (
                          <li key={`res_${rc}`} className="flex items-start gap-1.5 text-[#9E533B]">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>Resolved: {rc}</span>
                          </li>
                        ))}
                        {diff.newConcerns.slice(0, 4).map((nc) => (
                          <li key={`new_${nc}`} className="text-[#B45309]">
                            • New: {nc}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
