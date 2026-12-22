import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Filter,
  GitBranch,
  Link2,
  Lock,
  RotateCcw,
  Search,
  Sliders,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  addDaysIso,
  computeRemedyBoqReport,
  DEFAULT_BOQ_MILESTONES,
  formatShortCalendarDate,
  generateExecutionTimelineIcs,
  wouldIntroduceDependencyCycle,
} from '../engine/advancedVastuStudioEngine';
import {
  BoqEstimatorConfig,
  BoqLineItem,
  BoqMilestoneConfig,
  BoqMilestoneStatus,
  BoqScopeMode,
  BoqTaskState,
  ProjectAnalysisReport,
  TimelineZoomScale,
  VastuProject,
} from '../types/vastu';

interface ExecutionTimelineViewProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onJumpToBoq?: () => void;
}

type StatusFilterKey =
  | 'all'
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'delayed'
  | 'critical';

const PHASE_ACCENTS: Record<1 | 2 | 3 | 4, { bar: string; track: string; text: string; short: string }> = {
  1: { bar: '#A64E35', track: '#EBD8CC', text: '#A64E35', short: 'Phase 1 · Civil & Prep' },
  2: { bar: '#8A5A19', track: '#F4E8D2', text: '#6E4612', short: 'Phase 2 · MEP Routing' },
  3: { bar: '#2A5A46', track: '#E0EFE8', text: '#A64E35', short: 'Phase 3 · Finishes' },
  4: { bar: '#6F5824', track: '#F3ECD8', text: '#6B511B', short: 'Phase 4 · Handover' },
};

const CONTRACTOR_SUGGESTIONS = [
  'Civil & Masonry Lead',
  'MEP Services Contractor',
  'Master Carpenter & Joinery',
  'Architectural Finishes Crew',
  'Interior Styling & Vastu Team',
  'Lighting & Electrical Specialist',
  'Turnkey Site Supervisor',
];

const ZOOM_DAY_PX: Record<TimelineZoomScale, number> = {
  day: 36,
  week: 18,
  month: 8,
};

const ROW_H_PHASE = 36;
const ROW_H_TASK = 50;

function formatCurrencyCompact(amount: number, currency: 'INR' | 'USD'): string {
  return currency === 'INR'
    ? `₹${Math.round(amount).toLocaleString('en-IN')}`
    : `$${Math.round(amount).toLocaleString('en-US')}`;
}

/** Compact SVG radial progress ring for phase & overall completion */
const ProgressRing: React.FC<{
  percent: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
}> = ({ percent, size = 44, stroke = 4, color = '#A64E35', track = '#E6E1D5' }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x="50%"
        y="50%"
        dy="0.35em"
        textAnchor="middle"
        fontSize={size >= 50 ? '11' : '9.5'}
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
        fill="#1F1916"
      >
        {clamped}%
      </text>
    </svg>
  );
};

export const ExecutionTimelineView: React.FC<ExecutionTimelineViewProps> = ({
  project,
  analysis,
  onUpdateProject,
  onJumpToBoq,
}) => {
  const cfg: BoqEstimatorConfig = project.buildingData.boqConfig || {};
  const isFinalized = project.status === 'finalized';

  const boq = useMemo(() => computeRemedyBoqReport(project, analysis), [project, analysis]);

  const [zoom, setZoom] = useState<TimelineZoomScale>(cfg.timelineZoom || 'week');
  const [showCriticalPath, setShowCriticalPath] = useState(true);
  const [showDepArrows, setShowDepArrows] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');
  const [phaseFilter, setPhaseFilter] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedPhases, setCollapsedPhases] = useState<Record<number, boolean>>({});
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    () => boq.items[0]?.concernId ?? null
  );
  const [savingMsg, setSavingMsg] = useState<string | null>(null);

  // Interactive bar drag / right-edge resize state
  const [barDrag, setBarDrag] = useState<{
    taskId: string;
    mode: 'move' | 'resize';
    startClientX: number;
    origStartOffset: number;
    origDuration: number;
    previewStartOffset: number;
    previewDuration: number;
  } | null>(null);
  const barDragRef = useRef(barDrag);
  barDragRef.current = barDrag;

  // Keep zoom synced if project switches
  useEffect(() => {
    setZoom(project.buildingData.boqConfig?.timelineZoom || 'week');
  }, [project.id, project.buildingData.boqConfig?.timelineZoom]);

  // Ensure selected task exists in active list
  useEffect(() => {
    if (boq.items.length === 0) {
      setSelectedTaskId(null);
      return;
    }
    if (!selectedTaskId || !boq.items.some((i) => i.concernId === selectedTaskId)) {
      setSelectedTaskId(boq.items[0].concernId);
    }
  }, [boq.items, selectedTaskId]);

  const flashNotice = (msg: string) => {
    setSavingMsg(msg);
    window.setTimeout(() => {
      setSavingMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const projectRef = useRef(project);
  projectRef.current = project;

  const patchBoqConfig = async (
    configPatch: Partial<BoqEstimatorConfig>,
    notice?: string
  ) => {
    const latestProject = projectRef.current;
    if (latestProject.status === 'finalized') {
      flashNotice('Project is Finalized. Click "Reopen for Editing" above to modify the timeline.');
      return;
    }
    const nextConfig: BoqEstimatorConfig = {
      ...(latestProject.buildingData.boqConfig || {}),
      ...configPatch,
    };
    await onUpdateProject({
      buildingData: {
        ...latestProject.buildingData,
        boqConfig: nextConfig,
      },
    });
    if (notice) flashNotice(notice);
  };

  const patchTaskState = async (
    concernId: string,
    patch: Partial<BoqTaskState>,
    notice?: string
  ) => {
    const existingAll = projectRef.current.buildingData.boqConfig?.taskStates || {};
    const prev: BoqTaskState = existingAll[concernId] || { completed: false };
    const nextState: BoqTaskState = { ...prev, ...patch };
    await patchBoqConfig(
      {
        taskStates: {
          ...existingAll,
          [concernId]: nextState,
        },
      },
      notice
    );
  };

  const updateTaskDuration = async (item: BoqLineItem, nextDays: number) => {
    const clamped = Math.max(1, Math.min(90, Math.round(nextDays)));
    if (item.isCustom) {
      const nextCustom = (cfg.customItems || []).map((ci) =>
        ci.id === item.concernId ? { ...ci, durationDays: clamped } : ci
      );
      await patchBoqConfig(
        { customItems: nextCustom },
        `Updated "${item.concernTitle}" to ${clamped}d — dependent tasks auto-cascaded.`
      );
      return;
    }
    const existingOverrides = cfg.itemOverrides || {};
    const prevOv = existingOverrides[item.concernId] || {};
    await patchBoqConfig(
      {
        itemOverrides: {
          ...existingOverrides,
          [item.concernId]: { ...prevOv, durationDays: clamped },
        },
      },
      `Updated "${item.concernTitle}" to ${clamped}d — dependent tasks auto-cascaded.`
    );
  };

  const shiftTaskStart = async (item: BoqLineItem, targetStartOffset: number) => {
    const clamped = Math.max(0, Math.round(targetStartOffset));
    await patchTaskState(
      item.concernId,
      { startDayOffset: clamped },
      `Shifted "${item.concernTitle}" to ${formatShortCalendarDate(addDaysIso(boq.projectStartDate, clamped))} — successors auto-cascaded.`
    );
  };

  const updateTaskProgress = async (item: BoqLineItem, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const totalSteps = item.checklistSteps.length;
    const syncedSteps =
      clamped >= 100
        ? item.checklistSteps.map((_, i) => i)
        : clamped === 0
          ? []
          : item.checklistSteps
              .map((_, i) => i)
              .slice(0, Math.round((clamped / 100) * totalSteps));
    await patchTaskState(item.concernId, {
      progressPct: clamped,
      completed: clamped >= 100,
      checkedSteps: syncedSteps,
    });
  };

  const toggleChecklistStep = async (item: BoqLineItem, stepIdx: number) => {
    const has = item.checkedSteps.includes(stepIdx);
    const nextSteps = has
      ? item.checkedSteps.filter((i) => i !== stepIdx)
      : [...item.checkedSteps, stepIdx].sort((a, b) => a - b);
    const nextPct =
      item.checklistSteps.length > 0
        ? Math.round((nextSteps.length / item.checklistSteps.length) * 100)
        : item.progressPct;
    await patchTaskState(item.concernId, {
      checkedSteps: nextSteps,
      progressPct: nextPct,
      completed: nextPct >= 100,
    });
  };

  const toggleDependency = async (item: BoqLineItem, predId: string) => {
    const current = item.dependsOnIds;
    const next = current.includes(predId)
      ? current.filter((id) => id !== predId)
      : [...current, predId];
    await patchTaskState(
      item.concernId,
      { dependsOnIds: next },
      next.includes(predId)
        ? 'Dependency linked — schedule auto-cascaded.'
        : 'Dependency removed — schedule recalculated.'
    );
  };

  const resetAllManualOffsets = async () => {
    const existing = cfg.taskStates || {};
    const cleaned: Record<string, BoqTaskState> = {};
    for (const [key, val] of Object.entries(existing)) {
      const nextVal: BoqTaskState = { ...val };
      delete nextVal.startDayOffset;
      cleaned[key] = nextVal;
    }
    await patchBoqConfig(
      { taskStates: cleaned },
      'Auto-scheduled all tasks to earliest Finish-to-Start dependency dates.'
    );
  };

  const updateMilestone = async (
    msId: string,
    patch: Partial<BoqMilestoneConfig>
  ) => {
    const current: BoqMilestoneConfig[] =
      Array.isArray(cfg.milestones) && cfg.milestones.length > 0
        ? cfg.milestones
        : DEFAULT_BOQ_MILESTONES;
    const next = current.map((m) => (m.id === msId ? { ...m, ...patch } : m));
    await patchBoqConfig({ milestones: next });
  };

  // Filtered task list
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return boq.items.filter((item) => {
      if (phaseFilter !== 0 && item.phase !== phaseFilter) return false;
      if (statusFilter === 'pending' && item.progressPct > 0) return false;
      if (statusFilter === 'in_progress' && (item.progressPct === 0 || item.completed)) return false;
      if (statusFilter === 'completed' && !item.completed) return false;
      if (statusFilter === 'delayed' && !item.isDelayed) return false;
      if (statusFilter === 'critical' && !item.isCriticalPath) return false;
      if (
        q &&
        !item.concernTitle.toLowerCase().includes(q) &&
        !item.targetName.toLowerCase().includes(q) &&
        !item.contractor.toLowerCase().includes(q) &&
        !item.trade.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [boq.items, phaseFilter, statusFilter, searchQuery]);

  // Build flat ordered rows (Phase Header + Child Tasks) for synchronized Left Table + Right Gantt + SVG Arrows
  type GanttRow =
    | { kind: 'phase'; phase: (typeof boq.phases)[number]; yTop: number; height: number }
    | { kind: 'task'; item: BoqLineItem; yTop: number; height: number };

  const { rows, totalTrackHeight, taskRowCenterY } = useMemo(() => {
    const out: GanttRow[] = [];
    const centerMap = new Map<string, number>();
    let y = 0;

    for (const ph of boq.phases) {
      const pTasks = filteredItems.filter((i) => i.phase === ph.phase);
      if (pTasks.length === 0) continue;
      out.push({ kind: 'phase', phase: ph, yTop: y, height: ROW_H_PHASE });
      y += ROW_H_PHASE;
      if (!collapsedPhases[ph.phase]) {
        for (const t of pTasks) {
          out.push({ kind: 'task', item: t, yTop: y, height: ROW_H_TASK });
          centerMap.set(t.concernId, y + ROW_H_TASK / 2);
          y += ROW_H_TASK;
        }
      }
    }
    return { rows: out, totalTrackHeight: Math.max(120, y), taskRowCenterY: centerMap };
  }, [boq.phases, filteredItems, collapsedPhases]);

  // Calendar grid columns based on zoom scale
  const dayPx = ZOOM_DAY_PX[zoom];
  const minSpanDays = zoom === 'day' ? 28 : zoom === 'week' ? 49 : 95;
  const totalCalendarDays = Math.max(minSpanDays, boq.totalDurationDays + 10);
  const trackWidthPx = Math.max(640, totalCalendarDays * dayPx);

  const calendarColumns = useMemo(() => {
    const cols: Array<{ key: string; label: string; sub?: string; leftPx: number; widthPx: number; isWeekend?: boolean }> = [];
    if (zoom === 'day') {
      for (let d = 0; d < totalCalendarDays; d++) {
        const iso = addDaysIso(boq.projectStartDate, d);
        const [yr, mo, dy] = iso.split('-').map(Number);
        const dt = new Date(Date.UTC(yr, (mo || 1) - 1, dy || 1));
        const dow = dt.getUTCDay();
        cols.push({
          key: `d_${d}`,
          label: `${dy}`,
          sub: dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
          leftPx: d * dayPx,
          widthPx: dayPx,
          isWeekend: dow === 0 || dow === 6,
        });
      }
    } else if (zoom === 'week') {
      const weeks = Math.ceil(totalCalendarDays / 7);
      for (let w = 0; w < weeks; w++) {
        const startD = w * 7;
        const iso = addDaysIso(boq.projectStartDate, startD);
        cols.push({
          key: `w_${w}`,
          label: `Wk ${w + 1}`,
          sub: formatShortCalendarDate(iso),
          leftPx: startD * dayPx,
          widthPx: 7 * dayPx,
        });
      }
    } else {
      // Month zoom: group consecutive days belonging to same YYYY-MM
      let d = 0;
      while (d < totalCalendarDays) {
        const iso = addDaysIso(boq.projectStartDate, d);
        const ym = iso.slice(0, 7);
        const startD = d;
        while (d < totalCalendarDays && addDaysIso(boq.projectStartDate, d).slice(0, 7) === ym) {
          d++;
        }
        const [yr, mo] = ym.split('-').map(Number);
        const dt = new Date(Date.UTC(yr, (mo || 1) - 1, 1));
        cols.push({
          key: `m_${ym}_${startD}`,
          label: dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
          leftPx: startD * dayPx,
          widthPx: (d - startD) * dayPx,
        });
      }
    }
    return cols;
  }, [zoom, totalCalendarDays, boq.projectStartDate, dayPx]);

  // Global pointer handlers for live bar drag-shift & right-edge duration resize
  useEffect(() => {
    if (!barDrag) return;
    const handleMove = (e: PointerEvent) => {
      const cur = barDragRef.current;
      if (!cur) return;
      const deltaDays = Math.round((e.clientX - cur.startClientX) / dayPx);
      if (cur.mode === 'move') {
        const nextStart = Math.max(0, cur.origStartOffset + deltaDays);
        if (nextStart !== cur.previewStartOffset) {
          setBarDrag({ ...cur, previewStartOffset: nextStart });
        }
      } else {
        const nextDur = Math.max(1, Math.min(90, cur.origDuration + deltaDays));
        if (nextDur !== cur.previewDuration) {
          setBarDrag({ ...cur, previewDuration: nextDur });
        }
      }
    };
    const handleUp = () => {
      const cur = barDragRef.current;
      setBarDrag(null);
      if (!cur) return;
      const task = boq.items.find((i) => i.concernId === cur.taskId);
      if (!task) return;
      if (cur.mode === 'move' && cur.previewStartOffset !== cur.origStartOffset) {
        void shiftTaskStart(task, cur.previewStartOffset);
      } else if (cur.mode === 'resize' && cur.previewDuration !== cur.origDuration) {
        void updateTaskDuration(task, cur.previewDuration);
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [Boolean(barDrag), dayPx, boq.items]);

  // Compute SVG Finish-to-Start dependency arrow paths between visible tasks
  const dependencyPaths = useMemo(() => {
    if (!showDepArrows) return [];
    const itemById = new Map(filteredItems.map((i) => [i.concernId, i]));
    const edges: Array<{
      id: string;
      d: string;
      isCritical: boolean;
      isSelectedEdge: boolean;
    }> = [];

    for (const succ of filteredItems) {
      const sy = taskRowCenterY.get(succ.concernId);
      if (sy === undefined) continue;
      const succStart =
        barDrag && barDrag.taskId === succ.concernId
          ? barDrag.previewStartOffset
          : succ.startDayOffset;
      const sx = succStart * dayPx;

      for (const predId of succ.dependsOnIds) {
        const pred = itemById.get(predId);
        const py = taskRowCenterY.get(predId);
        if (!pred || py === undefined) continue;
        const predStart =
          barDrag && barDrag.taskId === pred.concernId
            ? barDrag.previewStartOffset
            : pred.startDayOffset;
        const predDur =
          barDrag && barDrag.taskId === pred.concernId
            ? barDrag.previewDuration
            : pred.durationDays;
        const px = (predStart + predDur) * dayPx;

        // Clean orthogonal elbow connector (FS: right edge of predecessor -> left edge of successor)
        let d: string;
        const gap = sx - px;
        const outStub = 10;
        if (gap >= 16) {
          const midX = px + Math.min(gap / 2, 18);
          d = `M ${px} ${py} L ${midX} ${py} L ${midX} ${sy} L ${sx - 4} ${sy}`;
        } else {
          // Route neatly around when successor starts immediately or slightly overlaps
          const midY = py < sy ? py + ROW_H_TASK * 0.45 : py - ROW_H_TASK * 0.45;
          const entryX = Math.max(4, sx - 12);
          d = `M ${px} ${py} L ${px + outStub} ${py} L ${px + outStub} ${midY} L ${entryX} ${midY} L ${entryX} ${sy} L ${sx - 4} ${sy}`;
        }

        const isCritical = pred.isCriticalPath && succ.isCriticalPath;
        const isSelectedEdge =
          selectedTaskId === pred.concernId || selectedTaskId === succ.concernId;

        edges.push({
          id: `${predId}__${succ.concernId}`,
          d,
          isCritical,
          isSelectedEdge,
        });
      }
    }
    return edges;
  }, [showDepArrows, filteredItems, taskRowCenterY, dayPx, barDrag, selectedTaskId]);

  const depMapForCycleCheck = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const item of boq.items) {
      m.set(item.concernId, item.dependsOnIds);
    }
    return m;
  }, [boq.items]);

  const selectedTask = useMemo(
    () => boq.items.find((i) => i.concernId === selectedTaskId) || null,
    [boq.items, selectedTaskId]
  );

  // Download RFC 5545 .ics calendar file
  const handleDownloadIcs = () => {
    const ics = generateExecutionTimelineIcs(project, boq);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^a-z0-9]+/gi, '_')}_Execution_Timeline.ics`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    flashNotice('Exported .ICS calendar file — import into Google Calendar, Apple Calendar, or Outlook.');
  };

  // Generate crisp Landscape Vector PDF Execution Schedule via jsPDF
  const handleDownloadTimelinePdf = () => {
    const asciiPdf = (val: unknown): string =>
      String(val ?? '')
        .replace(/₹/g, 'INR ')
        .replace(/→/g, ' -> ')
        .replace(/[—–]/g, '-')
        .replace(/·/g, '|')
        .replace(/×/g, 'x')
        .replace(/[^\x20-\x7E\n]/g, '');

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 12;

    // Header band
    doc.setFillColor(17, 25, 21);
    doc.rect(0, 0, pageW, 24, 'F');
    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(223, 192, 120);
    doc.text('STHAPATI ARCHITECTURAL VASTU STUDIO  |  PROJECT EXECUTION TIMELINE & GANTT SCHEDULE', margin, 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(250, 247, 240);
    doc.text(asciiPdf(`${project.name} - Execution Schedule`), margin, 16);
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(200, 212, 204);
    doc.text(
      asciiPdf(
        `Start: ${boq.projectStartDate}  |  End: ${boq.projectEndDate}  |  Duration: ${boq.totalDurationDays}d (${boq.totalDurationWeeks}w)  |  Progress: ${boq.completionPct}%`
      ),
      margin,
      21.5
    );

    // Visual Gantt summary vector bar strip
    let y = 30;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(20, 54, 40);
    doc.text('1. Phase Schedule & Progress Overview', margin, y);
    y += 3;

    const totalD = Math.max(1, boq.totalDurationDays);
    const ganttX = margin + 78;
    const ganttW = pageW - margin - ganttX - 24;

    boq.phases
      .filter((p) => p.itemCount > 0)
      .forEach((ph) => {
        y += 7;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(28, 31, 29);
        doc.text(asciiPdf(`P${ph.phase}: ${ph.label.slice(0, 34)}`), margin, y + 3);
        doc.setFillColor(240, 238, 232);
        doc.rect(ganttX, y, ganttW, 4.5, 'F');
        const bx = ganttX + (ph.startDayOffset / totalD) * ganttW;
        const bw = Math.max(3, (ph.durationDays / totalD) * ganttW);
        doc.setFillColor(20, 54, 40);
        doc.rect(bx, y, bw, 4.5, 'F');
        if (ph.progressPct > 0) {
          doc.setFillColor(200, 168, 98);
          doc.rect(bx, y + 3.2, (bw * ph.progressPct) / 100, 1.3, 'F');
        }
        doc.setFont('courier', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(20, 54, 40);
        doc.text(asciiPdf(`${ph.progressPct}% (${ph.durationDays}d)`), pageW - margin, y + 3.2, { align: 'right' });
      });

    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(20, 54, 40);
    doc.text('2. Detailed Task Schedule, Dependencies & Contractors', margin, y);

    const taskRows = boq.items.map((it) => [
      `P${it.phase}`,
      asciiPdf(`${it.concernTitle}\n(${it.targetName})`),
      asciiPdf(it.contractor),
      it.startDateIso,
      it.endDateIso,
      `${it.durationDays}d`,
      it.dependsOnIds.length > 0 ? `${it.dependsOnIds.length} link(s)` : 'Independent',
      it.isCriticalPath ? 'CRITICAL' : `${it.slackDays}d slack`,
      it.isDelayed ? `DELAYED +${it.delayDays}d` : `${it.progressPct}%`,
    ]);

    autoTable(doc, {
      startY: y + 2.5,
      margin: { left: margin, right: margin },
      head: [['Ph', 'Task & Space', 'Contractor Lead', 'Start', 'End', 'Dur', 'Deps', 'CPM', 'Progress']],
      body: taskRows,
      theme: 'grid',
      headStyles: { fillColor: [20, 54, 40], textColor: [255, 255, 255], fontSize: 7.5 },
      styles: { fontSize: 7, cellPadding: 2, textColor: [28, 31, 29] },
      alternateRowStyles: { fillColor: [250, 249, 246] },
    });

    const afterTasksY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 40) + 8;

    const msRows = boq.milestones.map((m) => [
      asciiPdf(m.label),
      asciiPdf(m.triggerLabel),
      m.dueDateIso,
      `${m.progressPct}%`,
      `${m.percent}%`,
      asciiPdf(formatCurrencyCompact(m.amountDisplay, boq.currency)),
      m.status.toUpperCase(),
    ]);

    autoTable(doc, {
      startY: afterTasksY,
      margin: { left: margin, right: margin },
      head: [['Milestone', 'Trigger / Phase Gate', 'Target Date', 'Completion', 'Weight', 'Amount', 'Status']],
      body: msRows,
      theme: 'grid',
      headStyles: { fillColor: [154, 123, 62], textColor: [255, 255, 255], fontSize: 7.5 },
      styles: { fontSize: 7.2, cellPadding: 2.2, textColor: [28, 31, 29] },
    });

    const fname = `${project.name.replace(/[^a-z0-9]+/gi, '_')}_Execution_Timeline.pdf`;
    doc.save(fname);
    flashNotice(`Downloaded ${fname}.`);
  };

  return (
    <div className="space-y-5">
      {/* Finalized Project Lock Banner */}
      {isFinalized && (
        <div className="bg-[#F7ECE4] border border-[#DF8565] rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#6B511B]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              <strong>Project Finalized:</strong> Timeline editing is locked. Reopen to shift dates, edit dependencies, or log milestone progress.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onUpdateProject({ status: 'in_review' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Unlock className="w-3.5 h-3.5" />
            Reopen for Editing
          </button>
        </div>
      )}

      {/* Executive Schedule Summary + Phase Progress Rings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Overall Project Progress Card */}
        <div className="xl:col-span-4 bg-white border border-[#D8CBBF] rounded-xl p-5 flex items-center gap-4">
          <ProgressRing
            percent={boq.completionPct}
            size={62}
            stroke={5.5}
            color={boq.delayedTaskCount > 0 ? '#B42318' : '#A64E35'}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9E533B]">
              Project Execution Health
            </div>
            <div className="font-editorial text-lg font-semibold text-[#1F1916] leading-tight">
              {formatShortCalendarDate(boq.projectStartDate)} → {formatShortCalendarDate(boq.projectEndDate)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[#5A625E] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{boq.totalDurationDays}d ({boq.totalDurationWeeks}w)</span>
              <span>·</span>
              <span>{boq.completedTaskCount}/{boq.items.length} done</span>
              <span>·</span>
              <span className={boq.delayedTaskCount > 0 ? 'text-[#B42318] font-semibold' : 'text-[#9E533B]'}>
                {boq.delayedTaskCount > 0 ? `${boq.delayedTaskCount} delayed` : 'On schedule'}
              </span>
            </div>
          </div>
        </div>

        {/* 4 Phase Radial Progress Cards */}
        <div className="xl:col-span-8 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {boq.phases.map((ph) => {
            const accent = PHASE_ACCENTS[ph.phase];
            const isActiveFilter = phaseFilter === ph.phase;
            return (
              <button
                key={ph.phase}
                type="button"
                onClick={() => setPhaseFilter(isActiveFilter ? 0 : ph.phase)}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-3 ${
                  isActiveFilter
                    ? 'bg-[#F5EBE4] border-[#A64E35]'
                    : 'bg-white border-[#D8CBBF] hover:border-[#9E533B]'
                }`}
              >
                <ProgressRing
                  percent={ph.progressPct}
                  size={44}
                  stroke={4}
                  color={ph.delayedCount > 0 ? '#B42318' : accent.bar}
                  track={accent.track}
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#7A827E]">
                    Phase {ph.phase}
                  </div>
                  <div className="text-xs font-semibold text-[#1F1916] truncate">
                    {ph.label.split(',')[0]}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-[#5A625E] mt-0.5">
                    {ph.itemCount > 0
                      ? `${ph.durationDays}d · ${ph.itemCount} task${ph.itemCount === 1 ? '' : 's'}`
                      : 'No tasks'}
                  </div>
                  {ph.delayedCount > 0 && (
                    <div className="text-[10px] font-mono font-semibold text-[#B42318]">
                      {ph.delayedCount} overdue
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Control Toolbar: Scope, Start Date, Zoom, Critical Path, Filters & Exports */}
      <div className="bg-white border border-[#D8CBBF] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Scope switcher */}
            <div className="inline-flex border border-[#D8CBBF] rounded-md overflow-hidden bg-[#F7F2EC]">
              {(
                [
                  ['selected_only', `Selected (${boq.selectedRemedyCount})`],
                  ['full_recommended', `Full Plan (${boq.totalAvailableConcernCount})`],
                ] as Array<[BoqScopeMode, string]>
              ).map(([modeId, label]) => (
                <button
                  key={modeId}
                  type="button"
                  onClick={() => void patchBoqConfig({ scopeMode: modeId })}
                  className={`px-2.5 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    boq.scopeMode === modeId
                      ? 'bg-[#A64E35] text-white'
                      : 'text-[#5A625E] hover:text-[#1F1916]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Project Kickoff Date */}
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5A625E] bg-[#F7F2EC] border border-[#D8CBBF] rounded-md px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-[#9E533B]" />
              <span>Start:</span>
              <input
                type="date"
                value={boq.projectStartDate}
                disabled={isFinalized}
                onChange={(e) => {
                  if (e.target.value) {
                    void patchBoqConfig(
                      { projectStartDate: e.target.value },
                      `Project kickoff set to ${formatShortCalendarDate(e.target.value)}.`
                    );
                  }
                }}
                className="font-mono text-[11px] text-[#1F1916] bg-transparent focus:outline-none cursor-pointer"
              />
            </label>

            {/* Day / Week / Month Zoom Switcher */}
            <div className="inline-flex border border-[#D8CBBF] rounded-md overflow-hidden bg-[#F7F2EC]">
              {(['day', 'week', 'month'] as TimelineZoomScale[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => {
                    setZoom(z);
                    if (!isFinalized) void patchBoqConfig({ timelineZoom: z });
                  }}
                  className={`px-2.5 py-1.5 text-[11px] font-mono uppercase cursor-pointer ${
                    zoom === z
                      ? 'bg-[#A64E35] text-white font-semibold'
                      : 'text-[#5A625E] hover:text-[#1F1916]'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>

            {/* Critical Path & Dependency Arrow Toggles */}
            <button
              type="button"
              onClick={() => setShowCriticalPath((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                showCriticalPath
                  ? 'bg-[#FDF1F0] text-[#B42318] border-[#F0B9B5]'
                  : 'bg-[#F7F2EC] text-[#5A625E] border-[#D8CBBF]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Critical Path ({boq.criticalPathIds.length})
            </button>

            <button
              type="button"
              onClick={() => setShowDepArrows((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                showDepArrows
                  ? 'bg-[#F5EBE4] text-[#A64E35] border-[#E0C9BA]'
                  : 'bg-[#F7F2EC] text-[#5A625E] border-[#D8CBBF]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Arrows
            </button>
          </div>

          {/* Right Action & Export Cluster */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isFinalized}
              onClick={() => void resetAllManualOffsets()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#3F4743] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title="Snap all tasks back to earliest valid dependency start dates"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Auto-Cascade
            </button>
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Export .ICS
            </button>
            <button
              type="button"
              onClick={handleDownloadTimelinePdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-md cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Export Timeline PDF
            </button>
            {onJumpToBoq && (
              <button
                type="button"
                onClick={onJumpToBoq}
                className="px-2.5 py-1.5 text-[11px] font-medium text-[#6B511B] bg-[#F7ECE4] hover:bg-[#F3E8CE] border border-[#DFC9B8] rounded-md cursor-pointer whitespace-nowrap"
              >
                Open Cost BOQ →
              </button>
            )}
          </div>
        </div>

        {/* Status Filter Bar & Contractor Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#EAE0D5]">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Filter className="w-3.5 h-3.5 text-[#7A827E] mr-0.5" />
            {(
              [
                ['all', `All (${boq.items.length})`],
                ['pending', 'Pending'],
                ['in_progress', `In Progress (${boq.inProgressTaskCount})`],
                ['completed', `Completed (${boq.completedTaskCount})`],
                ['delayed', `Delayed (${boq.delayedTaskCount})`],
                ['critical', `Critical Path (${boq.criticalPathIds.length})`],
              ] as Array<[StatusFilterKey, string]>
            ).map(([fk, label]) => (
              <button
                key={fk}
                type="button"
                onClick={() => setStatusFilter(fk)}
                className={`px-2.5 py-1 rounded border cursor-pointer whitespace-nowrap ${
                  statusFilter === fk
                    ? fk === 'delayed'
                      ? 'bg-[#B42318] text-white border-[#B42318]'
                      : 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#F7F2EC] text-[#5A625E] border-[#DDD2C6] hover:text-[#1F1916]'
                }`}
              >
                {label}
              </button>
            ))}
            {phaseFilter !== 0 && (
              <button
                type="button"
                onClick={() => setPhaseFilter(0)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#A64E35] bg-[#F5EBE4] border border-[#E0C9BA] rounded cursor-pointer"
              >
                Phase {phaseFilter} Only
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#7A827E] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search task, space, or contractor..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#D8CBBF] rounded-md focus:outline-none focus:border-[#A64E35]"
            />
          </div>
        </div>

        {savingMsg && (
          <div className="px-3 py-1.5 text-xs text-[#8B3E28] bg-[#F5EBE4] border border-[#E0C9BA] rounded-md flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{savingMsg}</span>
          </div>
        )}
      </div>

      {/* Main Dynamic Gantt Chart Workstation */}
      {boq.items.length === 0 ? (
        <div className="bg-white border border-[#D8CBBF] rounded-xl p-10 text-center space-y-3">
          <Clock className="w-7 h-7 mx-auto text-[#9E533B]" />
          <div className="font-display text-sm font-semibold text-[#1F1916]">
            No Remedies Currently Scheduled in This Scope
          </div>
          <p className="text-xs text-[#5A625E] max-w-md mx-auto">
            Select remedies in the Remedies tab or switch the timeline scope to <strong>Full Plan</strong> to generate a complete phased Gantt schedule automatically.
          </p>
          <button
            type="button"
            onClick={() => void patchBoqConfig({ scopeMode: 'full_recommended' })}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#A64E35] rounded-md cursor-pointer"
          >
            Load Full Recommended Plan ({boq.totalAvailableConcernCount} Tasks)
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#D8CBBF] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F7F2EC] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A625E]">
            <span>
              Drag any bar horizontally to shift its start date, or drag its right handle to resize duration — downstream linked tasks cascade automatically.
            </span>
            <div className="flex items-center gap-3 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 inline-block bg-[#B42318]" /> Critical Path
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 inline-block bg-[#A64E35]" /> Scheduled
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 inline-block bg-[#C86446]" /> Progress Fill
              </span>
            </div>
          </div>

          <div className="flex overflow-x-auto">
            {/* Sticky Left Task & Contractor Tree */}
            <div className="w-[310px] sm:w-[340px] shrink-0 border-r border-[#D8CBBF] bg-white z-10">
              <div className="h-[44px] px-3.5 border-b border-[#D8CBBF] bg-[#F7F2EC] flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                <span>Task · Space · Contractor</span>
                <span>Progress</span>
              </div>

              {rows.length === 0 ? (
                <div className="p-6 text-xs text-[#5A625E] text-center">
                  No tasks match the active filter.
                </div>
              ) : (
                <div>
                  {rows.map((row) => {
                    if (row.kind === 'phase') {
                      const ph = row.phase;
                      const collapsed = Boolean(collapsedPhases[ph.phase]);
                      return (
                        <button
                          key={`lp_${ph.phase}`}
                          type="button"
                          onClick={() =>
                            setCollapsedPhases((prev) => ({
                              ...prev,
                              [ph.phase]: !prev[ph.phase],
                            }))
                          }
                          style={{ height: row.height }}
                          className="w-full px-3 bg-[#F6F4EE] border-b border-[#E6E1D5] flex items-center justify-between text-left hover:bg-[#EAE0D5] cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {collapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 text-[#5A625E] shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-[#5A625E] shrink-0" />
                            )}
                            <span className="text-[11px] font-semibold text-[#1F1916] truncate">
                              P{ph.phase} · {ph.label}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] tabular-nums font-semibold text-[#A64E35] shrink-0 ml-2">
                            {ph.progressPct}%
                          </span>
                        </button>
                      );
                    }

                    const it = row.item;
                    const isSelected = selectedTaskId === it.concernId;
                    return (
                      <div
                        key={`lt_${it.concernId}`}
                        onClick={() => setSelectedTaskId(it.concernId)}
                        style={{ height: row.height }}
                        className={`px-3.5 border-b border-[#EAE0D5] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#F5EBE4]' : 'hover:bg-[#F7F2EC]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-[#1F1916] truncate">
                              {it.concernTitle}
                            </span>
                            {it.isDelayed && (
                              <AlertTriangle className="w-3 h-3 text-[#B42318] shrink-0" />
                            )}
                          </div>
                          <div className="text-[10px] text-[#5A625E] truncate flex items-center gap-1.5 mt-0.5">
                            <span className="truncate">{it.targetName}</span>
                            <span>·</span>
                            <span className="font-mono text-[#6B511B] truncate">{it.contractor}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div
                            className={`text-[11px] font-semibold ${
                              it.completed
                                ? 'text-[#9E533B]'
                                : it.isDelayed
                                  ? 'text-[#B42318]'
                                  : 'text-[#1F1916]'
                            }`}
                          >
                            {it.progressPct}%
                          </div>
                          <div className="text-[9px] text-[#7A827E]">{it.durationDays}d</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Horizontally Scrollable Calendar Track + Bars + SVG Dependency Layer */}
            <div className="flex-1 overflow-x-auto bg-[#FCFBF9]">
              <div style={{ width: trackWidthPx }} className="relative">
                {/* Calendar Scale Header */}
                <div className="h-[44px] relative border-b border-[#D8CBBF] bg-[#F7F2EC]">
                  {calendarColumns.map((col) => (
                    <div
                      key={col.key}
                      style={{ left: col.leftPx, width: col.widthPx }}
                      className={`absolute top-0 bottom-0 border-r border-[#EAE6DC] px-1 flex flex-col justify-center items-center overflow-hidden ${
                        col.isWeekend ? 'bg-[#F3F0E8]' : ''
                      }`}
                    >
                      <span className="font-mono text-[10px] font-semibold text-[#1F1916] truncate">
                        {col.label}
                      </span>
                      {col.sub && (
                        <span className="font-mono text-[9px] text-[#7A827E] truncate">
                          {col.sub}
                        </span>
                      )}
                    </div>
                  ))}
                  {/* Today Marker Header Tag */}
                  {boq.todayDayOffset >= 0 && boq.todayDayOffset <= totalCalendarDays && (
                    <div
                      style={{ left: boq.todayDayOffset * dayPx }}
                      className="absolute bottom-0 -translate-x-1/2 px-1 py-0.5 bg-[#B42318] text-white font-mono text-[8px] font-bold tracking-wider z-20"
                    >
                      TODAY
                    </div>
                  )}
                </div>

                {/* Rows Grid + Bars + SVG Overlay */}
                <div className="relative" style={{ height: totalTrackHeight }}>
                  {/* Vertical Grid Lines */}
                  {calendarColumns.map((col) => (
                    <div
                      key={`bg_${col.key}`}
                      style={{ left: col.leftPx, width: col.widthPx }}
                      className={`absolute top-0 bottom-0 border-r border-[#F0EDE5] pointer-events-none ${
                        col.isWeekend ? 'bg-[#F6F4EE]/60' : ''
                      }`}
                    />
                  ))}

                  {/* Today Vertical Reference Line */}
                  {boq.todayDayOffset >= 0 && boq.todayDayOffset <= totalCalendarDays && (
                    <div
                      style={{ left: boq.todayDayOffset * dayPx }}
                      className="absolute top-0 bottom-0 border-l-2 border-dashed border-[#B42318]/75 pointer-events-none z-20"
                    />
                  )}

                  {/* SVG Finish-to-Start Dependency Arrows Layer */}
                  {showDepArrows && dependencyPaths.length > 0 && (
                    <svg
                      width={trackWidthPx}
                      height={totalTrackHeight}
                      className="absolute inset-0 pointer-events-none z-10"
                    >
                      <defs>
                        <marker
                          id="depArrowNormal"
                          viewBox="0 0 8 8"
                          refX="6"
                          refY="4"
                          markerWidth="5.5"
                          markerHeight="5.5"
                          orient="auto"
                        >
                          <path d="M 0 1 L 7 4 L 0 7 z" fill="#7D8680" />
                        </marker>
                        <marker
                          id="depArrowCritical"
                          viewBox="0 0 8 8"
                          refX="6"
                          refY="4"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto"
                        >
                          <path d="M 0 1 L 7 4 L 0 7 z" fill="#B42318" />
                        </marker>
                        <marker
                          id="depArrowSelected"
                          viewBox="0 0 8 8"
                          refX="6"
                          refY="4"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto"
                        >
                          <path d="M 0 1 L 7 4 L 0 7 z" fill="#A64E35" />
                        </marker>
                      </defs>
                      {dependencyPaths.map((edge) => {
                        const isCritActive = showCriticalPath && edge.isCritical;
                        const stroke = edge.isSelectedEdge
                          ? '#A64E35'
                          : isCritActive
                            ? '#B42318'
                            : '#8A938D';
                        const marker = edge.isSelectedEdge
                          ? 'url(#depArrowSelected)'
                          : isCritActive
                            ? 'url(#depArrowCritical)'
                            : 'url(#depArrowNormal)';
                        return (
                          <path
                            key={edge.id}
                            d={edge.d}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={isCritActive || edge.isSelectedEdge ? 1.85 : 1.15}
                            strokeOpacity={
                              showCriticalPath && !edge.isCritical && !edge.isSelectedEdge ? 0.38 : 0.9
                            }
                            markerEnd={marker}
                          />
                        );
                      })}
                    </svg>
                  )}

                  {/* Row Bars */}
                  {rows.map((row) => {
                    if (row.kind === 'phase') {
                      const ph = row.phase;
                      const accent = PHASE_ACCENTS[ph.phase];
                      const left = ph.startDayOffset * dayPx;
                      const width = Math.max(12, ph.durationDays * dayPx);
                      return (
                        <div
                          key={`rp_${ph.phase}`}
                          style={{ top: row.yTop, height: row.height }}
                          className="absolute left-0 right-0 border-b border-[#E6E1D5] bg-[#F6F4EE]/55"
                        >
                          <div
                            style={{ left, width, backgroundColor: accent.track, borderColor: accent.bar }}
                            className="absolute top-2.5 h-3.5 border-x-2 border-t-2 flex items-center overflow-hidden"
                          >
                            <div
                              style={{ width: `${ph.progressPct}%`, backgroundColor: accent.bar }}
                              className="h-full opacity-30"
                            />
                          </div>
                        </div>
                      );
                    }

                    const it = row.item;
                    const isDraggingThis = barDrag?.taskId === it.concernId;
                    const dispStart = isDraggingThis ? barDrag.previewStartOffset : it.startDayOffset;
                    const dispDur = isDraggingThis ? barDrag.previewDuration : it.durationDays;
                    const left = dispStart * dayPx;
                    const width = Math.max(22, dispDur * dayPx);
                    const isSelected = selectedTaskId === it.concernId;
                    const isCritBar = showCriticalPath && it.isCriticalPath;
                    const muted = showCriticalPath && !it.isCriticalPath && !isSelected;

                    const barBg = it.completed
                      ? '#9E533B'
                      : it.isDelayed
                        ? '#B42318'
                        : isCritBar
                          ? '#9F2B20'
                          : PHASE_ACCENTS[it.phase].bar;

                    return (
                      <div
                        key={`rt_${it.concernId}`}
                        style={{ top: row.yTop, height: row.height }}
                        className={`absolute left-0 right-0 border-b border-[#EAE0D5] ${
                          isSelected ? 'bg-[#F5EBE4]/55' : ''
                        }`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedTaskId(it.concernId)}
                          onPointerDown={(e) => {
                            if (isFinalized || e.button !== 0) return;
                            e.stopPropagation();
                            setSelectedTaskId(it.concernId);
                            setBarDrag({
                              taskId: it.concernId,
                              mode: 'move',
                              startClientX: e.clientX,
                              origStartOffset: it.startDayOffset,
                              origDuration: it.durationDays,
                              previewStartOffset: it.startDayOffset,
                              previewDuration: it.durationDays,
                            });
                          }}
                          style={{
                            left,
                            width,
                            backgroundColor: barBg,
                            opacity: muted ? 0.55 : 1,
                          }}
                          className={`absolute top-2.5 h-7 rounded-sm text-white select-none flex items-center overflow-hidden z-20 transition-shadow ${
                            isSelected ? 'ring-2 ring-[#C86446] ring-offset-1' : ''
                          } ${isFinalized ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
                          title={`${it.concernTitle} · ${formatShortCalendarDate(it.startDateIso)} → ${formatShortCalendarDate(it.endDateIso)} (${it.durationDays}d) · ${it.progressPct}%`}
                        >
                          {/* Progress Fill Overlay */}
                          <div
                            style={{ width: `${it.progressPct}%` }}
                            className="absolute inset-y-0 left-0 bg-[#C86446]/45 pointer-events-none"
                          />
                          <div className="relative z-10 px-2 flex items-center justify-between gap-1.5 w-full min-w-0 text-[10px] font-mono tabular-nums">
                            <span className="truncate font-sans font-medium">
                              {width > 95 ? it.concernTitle : `${dispDur}d`}
                            </span>
                            {width > 56 && <span className="shrink-0">{it.progressPct}%</span>}
                          </div>

                          {/* Right-Edge Duration Resize Handle */}
                          {!isFinalized && (
                            <div
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                setSelectedTaskId(it.concernId);
                                setBarDrag({
                                  taskId: it.concernId,
                                  mode: 'resize',
                                  startClientX: e.clientX,
                                  origStartOffset: it.startDayOffset,
                                  origDuration: it.durationDays,
                                  previewStartOffset: it.startDayOffset,
                                  previewDuration: it.durationDays,
                                });
                              }}
                              title="Drag edge to resize duration"
                              className="absolute right-0 top-0 bottom-0 w-2 bg-white/25 hover:bg-[#DF8565] cursor-ew-resize z-30"
                            />
                          )}
                        </div>

                        {/* Outside-Bar Status / Date Caption */}
                        <div
                          style={{ left: left + width + 8 }}
                          className="absolute top-3.5 text-[10px] font-mono tabular-nums whitespace-nowrap pointer-events-none flex items-center gap-1.5"
                        >
                          <span className="text-[#5A625E]">
                            {formatShortCalendarDate(addDaysIso(boq.projectStartDate, dispStart))} –{' '}
                            {formatShortCalendarDate(addDaysIso(boq.projectStartDate, dispStart + dispDur))}
                          </span>
                          {it.isDelayed && (
                            <span className="text-[#B42318] font-semibold">
                              DELAYED +{it.delayDays}d
                            </span>
                          )}
                          {isCritBar && !it.isDelayed && (
                            <span className="text-[#9F2B20] font-semibold">CRITICAL</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Split: Selected Task Inspector (Dependencies, Date Shift, Checklist) + Milestone Progress Sliders */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Selected Task Precision Inspector */}
        <div className="xl:col-span-7 bg-white border border-[#D8CBBF] rounded-xl p-5 space-y-4">
          {selectedTask ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAE0D5] pb-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[#9E533B]">
                    <span>Phase {selectedTask.phase}</span>
                    <span>·</span>
                    <span>{selectedTask.trade}</span>
                    <span>·</span>
                    <span
                      className={
                        selectedTask.isCriticalPath ? 'text-[#B42318] font-bold' : 'text-[#5A625E]'
                      }
                    >
                      {selectedTask.isCriticalPath
                        ? 'Critical Path (0d slack)'
                        : `Slack: ${selectedTask.slackDays}d`}
                    </span>
                    {selectedTask.isDelayed && (
                      <>
                        <span>·</span>
                        <span className="text-[#B42318] font-bold">
                          Delayed +{selectedTask.delayDays}d
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display text-sm font-semibold text-[#1F1916] mt-1">
                    {selectedTask.concernTitle}
                  </h3>
                  <div className="text-xs text-[#5A625E] mt-0.5">
                    Target Space: <strong className="text-[#1F1916]">{selectedTask.targetName}</strong> ·{' '}
                    <span className="font-mono tabular-nums">
                      {selectedTask.startDateIso} → {selectedTask.endDateIso} ({selectedTask.durationDays}d)
                    </span>
                  </div>
                </div>

                {/* Quick Shift & Duration Controls */}
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <button
                    type="button"
                    disabled={isFinalized || selectedTask.startDayOffset <= 0}
                    onClick={() =>
                      void shiftTaskStart(selectedTask, Math.max(0, selectedTask.startDayOffset - 1))
                    }
                    className="px-2 py-1 border border-[#D8CBBF] bg-[#F7F2EC] hover:bg-[#EAE0D5] rounded cursor-pointer disabled:opacity-40"
                  >
                    −1d
                  </button>
                  <button
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void shiftTaskStart(selectedTask, selectedTask.startDayOffset + 1)}
                    className="px-2 py-1 border border-[#D8CBBF] bg-[#F7F2EC] hover:bg-[#EAE0D5] rounded cursor-pointer disabled:opacity-40"
                  >
                    +1d
                  </button>
                  <button
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void shiftTaskStart(selectedTask, selectedTask.startDayOffset + 7)}
                    className="px-2 py-1 border border-[#D8CBBF] bg-[#F7F2EC] hover:bg-[#EAE0D5] rounded cursor-pointer disabled:opacity-40"
                  >
                    +1w
                  </button>
                  <label className="inline-flex items-center gap-1 px-2 py-1 border border-[#D8CBBF] bg-[#F7F2EC] rounded">
                    <span className="text-[#5A625E]">Dur:</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      disabled={isFinalized}
                      value={selectedTask.durationDays}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 1) {
                          void updateTaskDuration(selectedTask, v);
                        }
                      }}
                      className="w-11 text-right bg-transparent focus:outline-none text-[#1F1916] font-semibold"
                    />
                    <span className="text-[#5A625E]">d</span>
                  </label>
                </div>
              </div>

              {/* Completion Percentage Slider + Contractor Lead */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1F1916] inline-flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-[#A64E35]" />
                      Task Completion
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#A64E35]">
                      {selectedTask.progressPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={isFinalized}
                    value={selectedTask.progressPct}
                    onChange={(e) => void updateTaskProgress(selectedTask, Number(e.target.value))}
                    className="w-full accent-[#A64E35] cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#7A827E]">
                    <span>0% Pending</span>
                    <span>50% Active</span>
                    <span>100% Verified</span>
                  </div>
                </div>

                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2">
                  <label className="text-xs font-semibold text-[#1F1916] flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-[#9E533B]" />
                    Assigned Contractor / Trade Lead
                  </label>
                  <input
                    type="text"
                    list="contractor-presets"
                    disabled={isFinalized}
                    defaultValue={selectedTask.contractor}
                    key={`contractor_${selectedTask.concernId}_${selectedTask.contractor}`}
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (val && val !== selectedTask.contractor) {
                        void patchTaskState(
                          selectedTask.concernId,
                          { contractor: val },
                          `Assigned contractor "${val}".`
                        );
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-md focus:outline-none focus:border-[#A64E35]"
                    placeholder="Enter vendor or trade lead name..."
                  />
                  <datalist id="contractor-presets">
                    {CONTRACTOR_SUGGESTIONS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Finish-to-Start Predecessor Dependency Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1F1916] inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#A64E35]" />
                    Finish-to-Start Predecessors ({selectedTask.dependsOnIds.length})
                  </span>
                  <span className="text-[11px] text-[#5A625E]">
                    This task starts only after selected predecessors finish
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  {boq.items
                    .filter((cand) => cand.concernId !== selectedTask.concernId)
                    .map((cand) => {
                      const linked = selectedTask.dependsOnIds.includes(cand.concernId);
                      const createsCycle =
                        !linked &&
                        wouldIntroduceDependencyCycle(
                          selectedTask.concernId,
                          cand.concernId,
                          depMapForCycleCheck
                        );
                      return (
                        <button
                          key={cand.concernId}
                          type="button"
                          disabled={isFinalized || createsCycle}
                          onClick={() => void toggleDependency(selectedTask, cand.concernId)}
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                            linked
                              ? 'bg-[#A64E35] text-white border-[#A64E35]'
                              : 'bg-white text-[#3F4743] border-[#D8CBBF] hover:border-[#A64E35]'
                          }`}
                          title={
                            createsCycle
                              ? 'Cannot link — would create a circular dependency'
                              : `Phase ${cand.phase} · Ends ${cand.endDateIso}`
                          }
                        >
                          {linked && <Check className="w-3 h-3 shrink-0" />}
                          <span className="font-mono text-[10px] opacity-80">P{cand.phase}</span>
                          <span className="truncate max-w-[165px]">{cand.concernTitle}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Site Verification Checklist */}
              <div className="space-y-2 pt-2 border-t border-[#EAE0D5]">
                <div className="text-xs font-semibold text-[#1F1916]">
                  Site Execution Checklist ({selectedTask.checkedSteps.length}/{selectedTask.checklistSteps.length})
                </div>
                <div className="space-y-1.5">
                  {selectedTask.checklistSteps.map((step, idx) => {
                    const checked = selectedTask.checkedSteps.includes(idx);
                    return (
                      <label
                        key={idx}
                        className="flex items-start gap-2.5 text-xs text-[#3F4743] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={isFinalized}
                          checked={checked}
                          onChange={() => void toggleChecklistStep(selectedTask, idx)}
                          className="mt-0.5 accent-[#A64E35] cursor-pointer"
                        />
                        <span className={checked ? 'line-through text-[#7A827E]' : ''}>{step}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="py-10 text-center text-xs text-[#5A625E]">
              Click any task bar in the Gantt chart to inspect dependencies, shift dates, or assign a contractor.
            </div>
          )}
        </div>

        {/* Milestone Completion Sliders & Phase Gate Schedule */}
        <div className="xl:col-span-5 bg-white border border-[#D8CBBF] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#1F1916]">
                Milestone Completion &amp; Gate Schedule
              </h3>
              <p className="text-[11px] text-[#5A625E] mt-0.5">
                Track milestone readiness (0–100%) synced with auto-cascaded phase target dates.
              </p>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#A64E35]">
              {formatCurrencyCompact(boq.grandTotalDisplay, boq.currency)}
            </span>
          </div>

          <div className="space-y-3">
            {boq.milestones.map((ms) => (
              <div
                key={ms.id}
                className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#1F1916]">{ms.label}</div>
                    <div className="text-[11px] text-[#5A625E]">
                      {ms.triggerLabel} · Target{' '}
                      <span className="font-mono text-[#1F1916]">
                        {formatShortCalendarDate(ms.dueDateIso)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-semibold tabular-nums text-[#A64E35]">
                      {formatCurrencyCompact(ms.amountDisplay, boq.currency)}
                    </div>
                    <div className="font-mono text-[10px] text-[#7A827E]">{ms.percent}% weight</div>
                  </div>
                </div>

                {/* Milestone Completion Slider */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#5A625E]">
                      Completion{' '}
                      {ms.isAutoProgress ? (
                        <span className="font-mono text-[10px] text-[#9E533B]">(Auto · Phase {ms.phaseRef})</span>
                      ) : (
                        <button
                          type="button"
                          disabled={isFinalized}
                          onClick={() => void updateMilestone(ms.id, { progressPct: undefined })}
                          className="font-mono text-[10px] text-[#9E533B] hover:underline ml-1 cursor-pointer"
                        >
                          Reset to Auto
                        </button>
                      )}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#1F1916]">
                      {ms.progressPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={isFinalized}
                    value={ms.progressPct}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const nextStatus: BoqMilestoneStatus =
                        val >= 100 ? 'paid' : val >= 50 ? 'invoiced' : 'pending';
                      void updateMilestone(ms.id, { progressPct: val, status: nextStatus });
                    }}
                    className="w-full accent-[#A64E35] cursor-pointer"
                  />
                </div>

                {/* Payment Gate Status Selector */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1">
                    {(['pending', 'invoiced', 'paid'] as BoqMilestoneStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={isFinalized}
                        onClick={() =>
                          void updateMilestone(ms.id, {
                            status: st,
                            progressPct: st === 'paid' ? 100 : ms.isAutoProgress ? undefined : ms.progressPct,
                          })
                        }
                        className={`px-2 py-0.5 text-[10px] font-mono uppercase rounded border cursor-pointer ${
                          ms.status === st
                            ? st === 'paid'
                              ? 'bg-[#9E533B] text-white border-[#9E533B]'
                              : st === 'invoiced'
                                ? 'bg-[#B45309] text-white border-[#B45309]'
                                : 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-white text-[#5A625E] border-[#D8CBBF]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[10px] text-[#7A827E] tabular-nums">
                    Phase {ms.phaseRef} Gate
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
