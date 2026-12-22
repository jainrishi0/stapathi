import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  GitBranch,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Square,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  BOQ_CITY_PRESETS,
  BOQ_USD_PER_INR,
  computeRemedyBoqReport,
  DEFAULT_BOQ_MILESTONES,
  exportBoqCsv,
  formatShortCalendarDate,
} from '../engine/advancedVastuStudioEngine';
import {
  BoqCityPresetId,
  BoqCustomItem,
  BoqEstimatorConfig,
  BoqItemOverride,
  BoqLineItem,
  BoqMilestoneConfig,
  BoqMilestoneStatus,
  BoqScopeMode,
  BoqTradeCategory,
  ProjectAnalysisReport,
  SelectedRemedyRecord,
  VastuConcern,
  VastuProject,
} from '../types/vastu';

interface RemedyBoqEstimatorPanelProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onSelectRemedyTier: (concern: VastuConcern, tier: 1 | 2 | 3) => Promise<void>;
}

const TRADE_OPTIONS: BoqTradeCategory[] = [
  'Civil & Masonry',
  'Plumbing & Electrical MEP',
  'Carpentry & Joinery',
  'Mineral Finishes & Paint',
  'Soft Furnishings & Decor',
];

const UNIT_OPTIONS = ['sq.ft', 'rft', 'point', 'nos', 'set', 'lot', 'job'];

const MILESTONE_STATUS_CYCLE: Record<BoqMilestoneStatus, BoqMilestoneStatus> = {
  pending: 'invoiced',
  invoiced: 'paid',
  paid: 'pending',
};

const PHASE_ACCENTS: Record<1 | 2 | 3 | 4, string> = {
  1: '#A64E35',
  2: '#1E5B70',
  3: '#9E533B',
  4: '#2D6A4F',
};

export const RemedyBoqEstimatorPanel: React.FC<RemedyBoqEstimatorPanelProps> = ({
  project,
  analysis,
  onUpdateProject,
  onSelectRemedyTier,
}) => {
  const [subView, setSubView] = useState<'boq' | 'timeline' | 'milestones'>('boq');
  const [tradeFilter, setTradeFilter] = useState<string>('all');
  const [expandedChecklistIds, setExpandedChecklistIds] = useState<Record<string, boolean>>({});
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [showQuotationModal, setShowQuotationModal] = useState(false);

  // Custom item form state
  const [customTitle, setCustomTitle] = useState('');
  const [customTarget, setCustomTarget] = useState('General Site');
  const [customTrade, setCustomTrade] = useState<BoqTradeCategory>('Carpentry & Joinery');
  const [customPhase, setCustomPhase] = useState<1 | 2 | 3 | 4>(3);
  const [customUnit, setCustomUnit] = useState('lot');
  const [customQty, setCustomQty] = useState('1');
  const [customRate, setCustomRate] = useState('15000');
  const [customMatPct, setCustomMatPct] = useState('60');
  const [customDays, setCustomDays] = useState('3');

  const isFinalized = project.status === 'finalized';
  const boqTier = project.buildingData.boqTier || 'standard';
  const boqCurrency = project.buildingData.boqCurrency || 'INR';
  const boqConfig: BoqEstimatorConfig = project.buildingData.boqConfig || {};

  const boqReport = useMemo(
    () => computeRemedyBoqReport(project, analysis, boqTier, boqCurrency),
    [project, analysis, boqTier, boqCurrency]
  );

  const sym = boqReport.currency === 'INR' ? '₹' : '$';
  const fx = boqReport.currency === 'USD' ? BOQ_USD_PER_INR : 1;
  const fmt = (amountInDisplay: number) =>
    `${sym}${Math.round(amountInDisplay).toLocaleString()}`;
  const fmtFromInr = (amountInr: number) =>
    `${sym}${Math.round(amountInr * fx).toLocaleString()}`;

  const concernMap = useMemo(
    () => new Map(analysis.concerns.map((c) => [c.id, c])),
    [analysis.concerns]
  );

  const patchBuildingBoq = async (
    configPatch: Partial<BoqEstimatorConfig>,
    topPatch?: { boqTier?: 'standard' | 'premium' | 'luxury'; boqCurrency?: 'INR' | 'USD' }
  ) => {
    if (isFinalized) return;
    await onUpdateProject({
      buildingData: {
        ...project.buildingData,
        ...(topPatch || {}),
        boqConfig: {
          ...boqConfig,
          ...configPatch,
        },
      },
    });
  };

  const handleCityPresetChange = async (presetId: BoqCityPresetId) => {
    if (isFinalized) return;
    const preset = BOQ_CITY_PRESETS[presetId];
    await patchBuildingBoq(
      { cityPreset: presetId },
      { boqCurrency: preset.recommendedCurrency }
    );
  };

  const handleScopeModeChange = async (mode: BoqScopeMode) => {
    if (isFinalized) return;
    await patchBuildingBoq({ scopeMode: mode });
  };

  const handleAutoSelectRecommended = async () => {
    if (isFinalized) return;
    const recommendedRecords: SelectedRemedyRecord[] = analysis.concerns
      .slice(0, 20)
      .map((c) => {
        const recOpt = c.options.find((o) => o.isRecommended) || c.options[1] || c.options[0];
        return {
          concernId: c.id,
          optionTier: recOpt.tier,
          title: recOpt.title,
          appliedAt: new Date().toISOString(),
          expectedScoreGain: recOpt.expectedScoreGain,
        };
      });
    await onUpdateProject({
      selectedRemedies: recommendedRecords,
      buildingData: {
        ...project.buildingData,
        boqConfig: {
          ...boqConfig,
          scopeMode: 'selected_only',
        },
      },
    });
  };

  const handleOverrideItem = async (
    item: BoqLineItem,
    patch: Partial<BoqItemOverride>
  ) => {
    if (item.isCustom) {
      const nextCustom = (boqConfig.customItems || []).map((ci) => {
        if (ci.id !== item.id) return ci;
        return {
          ...ci,
          quantity: patch.quantity !== undefined ? Math.max(0.5, patch.quantity) : ci.quantity,
          unitRateInr:
            patch.unitRateInr !== undefined ? Math.max(0, Math.round(patch.unitRateInr)) : ci.unitRateInr,
          durationDays:
            patch.durationDays !== undefined ? Math.max(1, Math.round(patch.durationDays)) : ci.durationDays,
          materialRatio:
            patch.materialRatio !== undefined
              ? Math.max(0.1, Math.min(0.95, patch.materialRatio))
              : ci.materialRatio,
        };
      });
      await patchBuildingBoq({ customItems: nextCustom });
      return;
    }

    const prevOv = boqConfig.itemOverrides?.[item.concernId] || {};
    const nextOverrides: Record<string, BoqItemOverride> = {
      ...(boqConfig.itemOverrides || {}),
      [item.concernId]: {
        ...prevOv,
        ...patch,
      },
    };
    await patchBuildingBoq({ itemOverrides: nextOverrides });
  };

  const handleResetItemOverride = async (concernId: string) => {
    const nextOverrides = { ...(boqConfig.itemOverrides || {}) };
    delete nextOverrides[concernId];
    await patchBuildingBoq({ itemOverrides: nextOverrides });
  };

  const handleResetAllOverrides = async () => {
    await patchBuildingBoq({ itemOverrides: {} });
  };

  const handleSwitchRowTier = async (item: BoqLineItem, tier: 1 | 2 | 3) => {
    if (isFinalized) return;
    const concern = concernMap.get(item.concernId);
    if (!concern) return;
    // Clear manual override for this concern so the newly selected tier's authentic rate/qty takes effect
    if (boqConfig.itemOverrides?.[item.concernId]) {
      const nextOverrides = { ...(boqConfig.itemOverrides || {}) };
      delete nextOverrides[item.concernId];
      const existing = project.selectedRemedies || [];
      const opt = concern.options.find((o) => o.tier === tier) || concern.options[0];
      const nextRec: SelectedRemedyRecord = {
        concernId: concern.id,
        optionTier: tier,
        title: opt.title,
        appliedAt: new Date().toISOString(),
        expectedScoreGain: opt.expectedScoreGain,
      };
      const filtered = existing.filter((r) => r.concernId !== concern.id);
      await onUpdateProject({
        selectedRemedies: [...filtered, nextRec],
        buildingData: {
          ...project.buildingData,
          boqConfig: {
            ...boqConfig,
            itemOverrides: nextOverrides,
          },
        },
      });
      return;
    }
    await onSelectRemedyTier(concern, tier);
  };

  const handleAddCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isFinalized) return;
    const title = customTitle.trim();
    if (!title) return;
    const rateInDisplay = Math.max(0, Number(customRate) || 0);
    const rateInInr = boqCurrency === 'USD' ? Math.round(rateInDisplay / BOQ_USD_PER_INR) : Math.round(rateInDisplay);
    const newItem: BoqCustomItem = {
      id: `custom_boq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.slice(0, 90),
      targetName: (customTarget.trim() || 'General Site').slice(0, 48),
      trade: customTrade,
      phase: customPhase,
      unit: customUnit,
      quantity: Math.max(0.5, Number(customQty) || 1),
      unitRateInr: rateInInr,
      materialRatio: Math.max(0.1, Math.min(0.95, (Number(customMatPct) || 60) / 100)),
      durationDays: Math.max(1, Math.round(Number(customDays) || 3)),
    };
    await patchBuildingBoq({
      customItems: [...(boqConfig.customItems || []), newItem],
    });
    setCustomTitle('');
    setCustomQty('1');
    setCustomRate('15000');
    setShowAddCustom(false);
  };

  const handleDeleteCustomItem = async (id: string) => {
    const nextCustom = (boqConfig.customItems || []).filter((c) => c.id !== id);
    const nextTaskStates = { ...(boqConfig.taskStates || {}) };
    delete nextTaskStates[id];
    await patchBuildingBoq({ customItems: nextCustom, taskStates: nextTaskStates });
  };

  const handleToggleTaskComplete = async (item: BoqLineItem) => {
    const nextCompleted = !item.completed;
    const nextChecked = nextCompleted
      ? item.checklistSteps.map((_, idx) => idx)
      : [];
    await patchBuildingBoq({
      taskStates: {
        ...(boqConfig.taskStates || {}),
        [item.concernId]: {
          completed: nextCompleted,
          checkedSteps: nextChecked,
        },
      },
    });
  };

  const handleToggleChecklistStep = async (item: BoqLineItem, stepIdx: number) => {
    const currentSet = new Set(item.checkedSteps);
    if (currentSet.has(stepIdx)) {
      currentSet.delete(stepIdx);
    } else {
      currentSet.add(stepIdx);
    }
    const nextSteps = Array.from(currentSet).sort((a, b) => a - b);
    const allDone =
      item.checklistSteps.length > 0 && nextSteps.length === item.checklistSteps.length;
    await patchBuildingBoq({
      taskStates: {
        ...(boqConfig.taskStates || {}),
        [item.concernId]: {
          completed: allDone,
          checkedSteps: nextSteps,
        },
      },
    });
  };

  const handleCycleMilestoneStatus = async (msId: string) => {
    const currentList: BoqMilestoneConfig[] =
      boqConfig.milestones && boqConfig.milestones.length > 0
        ? boqConfig.milestones
        : DEFAULT_BOQ_MILESTONES;
    const nextList = currentList.map((m) =>
      m.id === msId ? { ...m, status: MILESTONE_STATUS_CYCLE[m.status] } : m
    );
    await patchBuildingBoq({ milestones: nextList });
  };

  const handleUpdateMilestonePercent = async (msId: string, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const currentList: BoqMilestoneConfig[] =
      boqConfig.milestones && boqConfig.milestones.length > 0
        ? boqConfig.milestones
        : DEFAULT_BOQ_MILESTONES;
    const nextList = currentList.map((m) => (m.id === msId ? { ...m, percent: clamped } : m));
    await patchBuildingBoq({ milestones: nextList });
  };

  const handleResetMilestones = async () => {
    await patchBuildingBoq({ milestones: DEFAULT_BOQ_MILESTONES });
  };

  const handleDownloadBoqCsv = () => {
    const csv = exportBoqCsv(boqReport, project.name);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_')}_Vastu_Remedy_BOQ.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tradeBreakdown = useMemo(() => {
    const map = new Map<string, { cost: number; count: number }>();
    boqReport.items.forEach((it) => {
      const prev = map.get(it.trade) || { cost: 0, count: 0 };
      map.set(it.trade, { cost: prev.cost + it.totalInr * fx, count: prev.count + 1 });
    });
    return Array.from(map.entries())
      .map(([trade, v]) => ({
        trade,
        cost: v.cost,
        count: v.count,
        sharePct:
          boqReport.totalDisplay > 0 ? Math.round((v.cost / boqReport.totalDisplay) * 100) : 0,
      }))
      .sort((a, b) => b.cost - a.cost);
  }, [boqReport.items, boqReport.totalDisplay, fx]);

  const filteredItems = useMemo(
    () =>
      tradeFilter === 'all'
        ? boqReport.items
        : boqReport.items.filter((it) => it.trade === tradeFilter),
    [boqReport.items, tradeFilter]
  );

  const overrideCount = Object.keys(boqConfig.itemOverrides || {}).length;
  const materialPctTotal =
    boqReport.directSubtotalInr > 0
      ? Math.round((boqReport.materialSubtotalInr / boqReport.directSubtotalInr) * 100)
      : 60;
  const laborPctTotal = 100 - materialPctTotal;

  const milestonePercentSum = boqReport.milestones.reduce((s, m) => s + m.percent, 0);
  const milestonePaidDisplay = boqReport.milestones
    .filter((m) => m.status === 'paid')
    .reduce((s, m) => s + m.amountDisplay, 0);
  const milestoneInvoicedDisplay = boqReport.milestones
    .filter((m) => m.status === 'invoiced')
    .reduce((s, m) => s + m.amountDisplay, 0);
  const milestoneBalanceDisplay = Math.max(0, boqReport.grandTotalDisplay - milestonePaidDisplay);

  const projectedLiveScore = Math.min(100, analysis.overallScore + boqReport.projectedScoreGain);

  return (
    <div className="space-y-4">
      {/* Finalized Project Lock Guard */}
      {isFinalized && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#FFF8E6] border border-[#E5CFA0] rounded-lg text-xs text-[#6B4E16] no-print">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-[#9E533B]" />
            <span>
              <strong>Project is Finalized (Read-Only):</strong> Reopen to edit BOQ quantities, switch remedy tiers, check off site tasks, or update payment milestones.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onUpdateProject({ status: 'in_review' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-md cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5 text-[#DF8565]" />
            Reopen for Editing
          </button>
        </div>
      )}

      {/* Main Estimator Card */}
      <div className="atelier-card rounded-xl p-5 bg-white space-y-5">
        {/* Header & Primary Controls */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
              Remedy Cost BOQ Estimator &amp; Automated Execution Planner
            </div>
            <h3 className="font-editorial text-xl font-semibold text-[#1F1916] mt-0.5">
              Bill of Quantities, Critical-Path Timeline &amp; Milestone Schedule
            </h3>
            <p className="text-xs text-[#5A625E] mt-1">
              Edit quantities, unit rates, GST &amp; contingency, switch Option 1/2/3 tiers live, track site completion, and issue a client quotation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => setShowQuotationModal(true)}
              disabled={boqReport.items.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-[#DF8565]" />
              Client Quotation PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadBoqCsv}
              disabled={boqReport.items.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F1916] bg-[#FBF7F2] hover:bg-[#EFEBE2] border border-[#D8CBBF] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#A64E35]" />
              Export Excel CSV
            </button>
          </div>
        </div>

        {/* Scope, City Preset, Grade, Tax & Kickoff Control Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg no-print">
          {/* Scope Switcher */}
          <div className="lg:col-span-4 space-y-1">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
              Costing Scope
            </label>
            <div className="grid grid-cols-2 rounded-md border border-[#D8CBBF] bg-white overflow-hidden divide-x divide-[#D8CBBF]">
              <button
                type="button"
                onClick={() => void handleScopeModeChange('selected_only')}
                className={`px-2.5 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                  boqReport.scopeMode === 'selected_only'
                    ? 'bg-[#A64E35] text-white font-semibold'
                    : 'text-[#5A625E] hover:text-[#1F1916]'
                }`}
              >
                Selected Only ({boqReport.selectedRemedyCount})
              </button>
              <button
                type="button"
                onClick={() => void handleScopeModeChange('full_recommended')}
                className={`px-2.5 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                  boqReport.scopeMode === 'full_recommended'
                    ? 'bg-[#A64E35] text-white font-semibold'
                    : 'text-[#5A625E] hover:text-[#1F1916]'
                }`}
              >
                Full Plan ({boqReport.totalAvailableConcernCount})
              </button>
            </div>
          </div>

          {/* City Market Rate Preset */}
          <div className="lg:col-span-3 space-y-1">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
              City Rate Index
            </label>
            <select
              disabled={isFinalized}
              value={boqReport.cityPreset}
              onChange={(e) => void handleCityPresetChange(e.target.value as BoqCityPresetId)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D8CBBF] rounded-md text-[#1F1916] focus:outline-none focus:border-[#A64E35] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {Object.values(BOQ_CITY_PRESETS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.shortLabel} · {preset.label.split(' (')[0]}
                </option>
              ))}
            </select>
          </div>

          {/* Finish Grade & Currency */}
          <div className="lg:col-span-3 space-y-1">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
              Finish Grade &amp; Currency
            </label>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex flex-1 rounded-md border border-[#D8CBBF] bg-white overflow-hidden divide-x divide-[#D8CBBF]">
                {(['standard', 'premium', 'luxury'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void patchBuildingBoq({}, { boqTier: tier })}
                    className={`flex-1 py-1.5 text-[11px] capitalize cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      boqTier === tier
                        ? 'bg-[#A64E35] text-white font-semibold'
                        : 'text-[#5A625E] hover:text-[#1F1916]'
                    }`}
                  >
                    {tier.slice(0, 4)}.
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-md border border-[#D8CBBF] bg-white overflow-hidden divide-x divide-[#D8CBBF]">
                {(['INR', 'USD'] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void patchBuildingBoq({}, { boqCurrency: cur })}
                    className={`px-2 py-1.5 text-[11px] font-mono cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      boqCurrency === cur
                        ? 'bg-[#C86446] text-[#161210] font-semibold'
                        : 'text-[#5A625E] hover:text-[#1F1916]'
                    }`}
                  >
                    {cur === 'INR' ? '₹' : '$'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Kickoff Date */}
          <div className="lg:col-span-2 space-y-1">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
              Kickoff Date
            </label>
            <input
              type="date"
              disabled={isFinalized}
              value={boqReport.projectStartDate}
              onChange={(e) => {
                if (e.target.value) {
                  void patchBuildingBoq({ projectStartDate: e.target.value });
                }
              }}
              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-[#D8CBBF] rounded-md text-[#1F1916] focus:outline-none focus:border-[#A64E35] disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>

          {/* Second row inside controls: Contingency %, GST %, Reset Overrides */}
          <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5DACE]">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 text-[#3F4743]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
                  Contingency %
                </span>
                <input
                  type="number"
                  disabled={isFinalized}
                  min={0}
                  max={25}
                  step={1}
                  value={boqReport.contingencyPercent}
                  onChange={(e) =>
                    void patchBuildingBoq({
                      contingencyPercent: Math.max(0, Math.min(25, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-16 px-2 py-1 text-right font-mono text-xs bg-white border border-[#D8CBBF] rounded tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-[#3F4743]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#5A625E]">
                  GST / Tax %
                </span>
                <input
                  type="number"
                  disabled={isFinalized}
                  min={0}
                  max={28}
                  step={1}
                  value={boqReport.gstPercent}
                  onChange={(e) =>
                    void patchBuildingBoq({
                      gstPercent: Math.max(0, Math.min(28, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-16 px-2 py-1 text-right font-mono text-xs bg-white border border-[#D8CBBF] rounded tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </label>

              <span className="text-[11px] text-[#6B736E]">
                Index: <strong className="text-[#1F1916]">{boqReport.cityPresetLabel}</strong>
              </span>
            </div>

            {overrideCount > 0 && !isFinalized && (
              <button
                type="button"
                onClick={() => void handleResetAllOverrides()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9E533B] hover:text-[#A64E35] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset {overrideCount} rate/qty override{overrideCount === 1 ? '' : 's'}
              </button>
            )}
          </div>
        </div>

        {/* Executive KPI Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3.5 bg-[#A64E35] text-white rounded-lg space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#DF8565]">
              Grand Total (Incl. Tax)
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums">
              {fmt(boqReport.grandTotalDisplay)}
            </div>
            <div className="text-[10px] font-mono text-[#C8DCD2] tabular-nums">
              Band {fmt(boqReport.lowDisplay)} – {fmt(boqReport.highDisplay)}
            </div>
          </div>

          <div className="p-3.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
              Material vs. Labor Split
            </div>
            <div className="flex items-baseline justify-between text-xs font-mono tabular-nums">
              <span className="text-[#A64E35] font-semibold">
                Mat {fmt(boqReport.materialDisplay)}
              </span>
              <span className="text-[#9E533B] font-semibold">
                Lab {fmt(boqReport.laborDisplay)}
              </span>
            </div>
            <div className="h-2 w-full bg-[#E5DACE] rounded-full overflow-hidden flex">
              <div
                className="h-full bg-[#A64E35]"
                style={{ width: `${materialPctTotal}%` }}
                title={`Materials ${materialPctTotal}%`}
              />
              <div
                className="h-full bg-[#C86446]"
                style={{ width: `${laborPctTotal}%` }}
                title={`Labor ${laborPctTotal}%`}
              />
            </div>
            <div className="text-[10px] font-mono text-[#6B736E] tabular-nums">
              {materialPctTotal}% Material · {laborPctTotal}% Labor
            </div>
          </div>

          <div className="p-3.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
              Contingency &amp; GST
            </div>
            <div className="font-mono text-sm font-semibold text-[#1F1916] tabular-nums">
              {fmt(boqReport.contingencyDisplay + boqReport.gstDisplay)}
            </div>
            <div className="text-[10px] font-mono text-[#6B736E] tabular-nums">
              Cont. ({boqReport.contingencyPercent}%): {fmt(boqReport.contingencyDisplay)}
            </div>
            <div className="text-[10px] font-mono text-[#6B736E] tabular-nums">
              GST ({boqReport.gstPercent}%): {fmt(boqReport.gstDisplay)}
            </div>
          </div>

          <div className="p-3.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
              Execution Schedule
            </div>
            <div className="font-mono text-lg font-semibold text-[#1F1916] tabular-nums">
              {boqReport.totalDurationDays}d{' '}
              <span className="text-xs font-normal text-[#5A625E]">
                ({boqReport.totalDurationWeeks} wk{boqReport.totalDurationWeeks === 1 ? '' : 's'})
              </span>
            </div>
            <div className="text-[10px] font-mono text-[#6B736E] tabular-nums">
              {formatShortCalendarDate(boqReport.projectStartDate)} →{' '}
              {formatShortCalendarDate(boqReport.projectEndDate)}
            </div>
          </div>

          <div className="p-3.5 bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg space-y-1 col-span-2 lg:col-span-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#A64E35]">
              Vastu Score &amp; Site Progress
            </div>
            <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums">
              {analysis.overallScore} → {projectedLiveScore}
              <span className="text-xs text-[#A64E35] ml-1">(+{boqReport.projectedScoreGain})</span>
            </div>
            <div className="text-[10px] font-mono text-[#1D3B2D] tabular-nums">
              Site done: {boqReport.completedTaskCount}/{boqReport.items.length} ({boqReport.completionPct}%)
            </div>
          </div>
        </div>

        {/* Sub-view Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD2C6] no-print">
          <div className="flex items-center gap-1">
            {(
              [
                {
                  id: 'boq',
                  label: `Editable BOQ Ledger (${boqReport.items.length})`,
                  icon: FileSpreadsheet,
                },
                {
                  id: 'timeline',
                  label: `Execution Gantt & Site Checklist (${boqReport.completionPct}%)`,
                  icon: Calendar,
                },
                {
                  id: 'milestones',
                  label: `Contractor Milestone Payments`,
                  icon: Wallet,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = subView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#A64E35] text-[#A64E35] font-semibold'
                      : 'border-transparent text-[#5A625E] hover:text-[#1F1916]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {subView === 'boq' && (
            <button
              type="button"
              onClick={() => setShowAddCustom((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 mb-1 text-xs font-semibold text-[#A64E35] bg-[#F5EBE4] hover:bg-[#E1EFE6] border border-[#E0C9BA] rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom BOQ Item
            </button>
          )}
        </div>

        {/* Empty Selection Guard */}
        {boqReport.items.length === 0 ? (
          <div className="py-12 px-6 text-center bg-[#F7F2EC] border border-dashed border-[#D6D0C4] rounded-lg space-y-3">
            <div className="font-display text-sm font-semibold text-[#1F1916]">
              No remedies are selected yet for the BOQ
            </div>
            <p className="text-xs text-[#5A625E] max-w-md mx-auto">
              You are viewing <strong>Selected Remedies Only</strong>. Select remedies from the Remedy Registry, auto-apply recommended tiers, or switch to Full Plan preview.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleAutoSelectRecommended()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-md cursor-pointer"
              >
                Auto-Select Recommended Remedies
              </button>
              <button
                type="button"
                onClick={() => void handleScopeModeChange('full_recommended')}
                className="px-3.5 py-2 text-xs font-medium text-[#1F1916] bg-white border border-[#D8CBBF] hover:bg-[#F1E9E0] rounded-md cursor-pointer"
              >
                Preview Full Recommended Plan ({boqReport.totalAvailableConcernCount})
              </button>
            </div>
          </div>
        ) : subView === 'boq' ? (
          /* =================================================================
           * SUB-VIEW 1: EDITABLE BOQ LEDGER
           * ================================================================= */
          <div className="space-y-4">
            {/* Add Custom BOQ Item Inline Drawer */}
            {showAddCustom && (
              <form
                onSubmit={(e) => void handleAddCustomItem(e)}
                className="p-4 bg-[#FBF7F2] border border-[#E0C9BA] rounded-lg space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-[#A64E35]">
                    New Custom Contractor / Consultancy BOQ Line Item
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddCustom(false)}
                    className="text-[#5A625E] hover:text-[#1F1916] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <input
                    type="text"
                    required
                    placeholder="Item description (e.g. Copper Energy Strip Grouting)"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="lg:col-span-2 px-2.5 py-1.5 bg-white border border-[#D8CBBF] rounded"
                  />
                  <input
                    type="text"
                    placeholder="Space / Target"
                    value={customTarget}
                    onChange={(e) => setCustomTarget(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-[#D8CBBF] rounded"
                  />
                  <select
                    value={customTrade}
                    onChange={(e) => setCustomTrade(e.target.value as BoqTradeCategory)}
                    className="px-2.5 py-1.5 bg-white border border-[#D8CBBF] rounded"
                  >
                    {TRADE_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={customPhase}
                    onChange={(e) => setCustomPhase(Number(e.target.value) as 1 | 2 | 3 | 4)}
                    className="px-2.5 py-1.5 bg-white border border-[#D8CBBF] rounded"
                  >
                    <option value={1}>Phase 1 · Civil &amp; Site</option>
                    <option value={2}>Phase 2 · MEP Routing</option>
                    <option value={3}>Phase 3 · Joinery &amp; Finishes</option>
                    <option value={4}>Phase 4 · Furniture &amp; Handover</option>
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={customQty}
                      onChange={(e) => setCustomQty(e.target.value)}
                      placeholder="Qty"
                      className="w-20 px-2 py-1.5 bg-white border border-[#D8CBBF] rounded font-mono tabular-nums"
                    />
                    <select
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value)}
                      className="flex-1 px-2 py-1.5 bg-white border border-[#D8CBBF] rounded"
                    >
                      {UNIT_OPTIONS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={customRate}
                    onChange={(e) => setCustomRate(e.target.value)}
                    placeholder={`Rate (${boqCurrency})`}
                    className="px-2.5 py-1.5 bg-white border border-[#D8CBBF] rounded font-mono tabular-nums"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={10}
                      max={95}
                      value={customMatPct}
                      onChange={(e) => setCustomMatPct(e.target.value)}
                      title="Material Share %"
                      className="w-1/2 px-2 py-1.5 bg-white border border-[#D8CBBF] rounded font-mono tabular-nums"
                      placeholder="Mat %"
                    />
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={customDays}
                      onChange={(e) => setCustomDays(e.target.value)}
                      title="Duration in Days"
                      className="w-1/2 px-2 py-1.5 bg-white border border-[#D8CBBF] rounded font-mono tabular-nums"
                      placeholder="Days"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddCustom(false)}
                    className="px-3 py-1.5 text-xs text-[#5A625E] hover:text-[#1F1916] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded cursor-pointer"
                  >
                    Add to BOQ &amp; Timeline
                  </button>
                </div>
              </form>
            )}

            {/* Trade Filter Strip */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTradeFilter('all')}
                className={`px-2.5 py-1 text-[11px] font-medium border rounded cursor-pointer ${
                  tradeFilter === 'all'
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-[#FBF7F2] text-[#3F4743] border-[#D8CBBF] hover:bg-[#F0ECE2]'
                }`}
              >
                All Trades ({boqReport.items.length})
              </button>
              {tradeBreakdown.map((tr) => (
                <button
                  key={tr.trade}
                  type="button"
                  onClick={() => setTradeFilter(tradeFilter === tr.trade ? 'all' : tr.trade)}
                  className={`px-2.5 py-1 text-[11px] border rounded cursor-pointer inline-flex items-center gap-1.5 ${
                    tradeFilter === tr.trade
                      ? 'bg-[#A64E35] text-white border-[#A64E35]'
                      : 'bg-[#FBF7F2] text-[#3F4743] border-[#D8CBBF] hover:bg-[#F0ECE2]'
                  }`}
                >
                  <span>{tr.trade}</span>
                  <span className="font-mono tabular-nums opacity-80">
                    {fmt(tr.cost)} ({tr.sharePct}%)
                  </span>
                </button>
              ))}
            </div>

            {/* Editable BOQ Table */}
            <div className="overflow-x-auto border border-[#DDD2C6] rounded-lg">
              <table className="w-full text-left border-collapse text-xs min-w-[920px]">
                <thead className="bg-[#FBF7F2] border-b border-[#DDD2C6] text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                  <tr>
                    <th className="py-2.5 px-3 w-12">Ph</th>
                    <th className="py-2.5 px-3">Remediation Item, Space &amp; Live Tier ROI</th>
                    <th className="py-2.5 px-2.5 w-28 text-right">Quantity</th>
                    <th className="py-2.5 px-2.5 w-32 text-right">Unit Rate ({sym})</th>
                    <th className="py-2.5 px-3 w-40">Material / Labor</th>
                    <th className="py-2.5 px-3 w-28 text-right">Line Total</th>
                    <th className="py-2.5 px-2.5 w-20 text-right">Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0D5]">
                  {filteredItems.map((item) => {
                    const displayRate = Math.round(item.unitRateInr * fx);
                    const matPct = Math.round(item.materialRatio * 100);
                    return (
                      <tr key={item.id} className="hover:bg-[#FCFBF8] align-top">
                        <td className="py-3 px-3">
                          <span
                            className="inline-block font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded text-white"
                            style={{ backgroundColor: PHASE_ACCENTS[item.phase] }}
                          >
                            P{item.phase}
                          </span>
                        </td>
                        <td className="py-3 px-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-semibold text-[#1F1916] leading-snug">
                                {item.concernTitle}
                              </div>
                              <div className="text-[11px] text-[#5A625E]">
                                {item.targetName} · {item.trade}
                                {item.scoreGain > 0 && (
                                  <span className="ml-1.5 font-mono text-[#9E533B] font-medium">
                                    +{item.scoreGain} pts
                                  </span>
                                )}
                                {item.roiPtsPer10kInr > 0 && (
                                  <span className="ml-1.5 font-mono text-[10px] text-[#9E533B]">
                                    (ROI {item.roiPtsPer10kInr} pts/10k)
                                  </span>
                                )}
                              </div>
                            </div>
                            {item.isCustom ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCustomItem(item.id)}
                                title="Remove custom item"
                                className="p-1 text-[#8C4A43] hover:bg-[#FDF2F1] rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : item.isOverridden ? (
                              <button
                                type="button"
                                onClick={() => void handleResetItemOverride(item.concernId)}
                                title="Reset to standard rate & quantity"
                                className="inline-flex items-center gap-1 text-[10px] font-mono text-[#9E533B] hover:text-[#A64E35] cursor-pointer shrink-0"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Reset
                              </button>
                            ) : null}
                          </div>

                          {/* Live Option 1 / 2 / 3 Tier ROI Switcher */}
                          {!item.isCustom && item.tierPreviews && (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {item.tierPreviews.map((tp) => {
                                const active = item.tier === tp.tier;
                                return (
                                  <button
                                    key={tp.tier}
                                    type="button"
                                    onClick={() => void handleSwitchRowTier(item, tp.tier)}
                                    className={`px-2 py-0.5 text-[10px] font-mono border rounded transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[#A64E35] text-white border-[#A64E35] font-semibold'
                                        : 'bg-white text-[#5A625E] border-[#D8CBBF] hover:border-[#A64E35] hover:text-[#1F1916]'
                                    }`}
                                  >
                                    Opt {tp.tier}: {fmtFromInr(tp.estTotalInr)} (+{tp.scoreGain}p)
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </td>

                        {/* Editable Quantity */}
                        <td className="py-3 px-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min={0.5}
                              step={item.unit === 'sq.ft' ? 10 : 1}
                              value={item.quantity}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v) && v > 0) {
                                  void handleOverrideItem(item, { quantity: v });
                                }
                              }}
                              className="w-16 px-1.5 py-1 text-right font-mono text-xs bg-[#F7F2EC] focus:bg-white border border-[#D8CBBF] focus:border-[#A64E35] rounded tabular-nums"
                            />
                            <span className="font-mono text-[10px] text-[#6B736E] w-8 text-left">
                              {item.unit}
                            </span>
                          </div>
                        </td>

                        {/* Editable Unit Rate */}
                        <td className="py-3 px-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            step={boqCurrency === 'USD' ? 10 : 100}
                            value={displayRate}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              const inrVal =
                                boqCurrency === 'USD' ? Math.round(val / BOQ_USD_PER_INR) : val;
                              void handleOverrideItem(item, { unitRateInr: inrVal });
                            }}
                            className="w-24 px-1.5 py-1 text-right font-mono text-xs bg-[#F7F2EC] focus:bg-white border border-[#D8CBBF] focus:border-[#A64E35] rounded tabular-nums"
                          />
                        </td>

                        {/* Material vs Labor Breakdown */}
                        <td className="py-3 px-3">
                          <div className="space-y-1">
                            <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#3F4743]">
                              <span>M: {fmtFromInr(item.materialInr)}</span>
                              <span>L: {fmtFromInr(item.laborInr)}</span>
                            </div>
                            <div className="h-1.5 w-full bg-[#E5DACE] rounded-full overflow-hidden flex">
                              <div
                                className="h-full bg-[#A64E35]"
                                style={{ width: `${matPct}%` }}
                              />
                              <div
                                className="h-full bg-[#C86446]"
                                style={{ width: `${100 - matPct}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Line Total */}
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#A64E35]">
                          {fmtFromInr(item.totalInr)}
                        </td>

                        {/* Editable Duration Days */}
                        <td className="py-3 px-2.5 text-right">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={item.durationDays}
                            onChange={(e) => {
                              const d = Math.max(1, Math.min(90, Math.round(Number(e.target.value) || 1)));
                              void handleOverrideItem(item, { durationDays: d });
                            }}
                            className="w-12 px-1 py-1 text-right font-mono text-xs bg-[#F7F2EC] focus:bg-white border border-[#D8CBBF] focus:border-[#A64E35] rounded tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Financial Rollup Footer */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end pt-1">
              <div className="md:col-span-7 text-xs text-[#5A625E] space-y-1">
                <p>
                  <strong>Pricing Basis:</strong> Market rates calibrated to{' '}
                  <span className="text-[#1F1916] font-medium">{boqReport.cityPresetLabel}</span> at{' '}
                  <span className="capitalize text-[#1F1916] font-medium">{boqReport.tier}</span>{' '}
                  specification grade.
                </p>
                <p className="text-[11px] text-[#6B736E]">
                  Tip: Click any Option 1/2/3 button inside a row to compare non-invasive vs. structural cost and Vastu score ROI in real time.
                </p>
              </div>
              <div className="md:col-span-5 p-4 bg-[#FBF7F2] border border-[#D8CBBF] rounded-lg space-y-1.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between text-[#5A625E]">
                  <span>Material Subtotal ({materialPctTotal}%)</span>
                  <span>{fmt(boqReport.materialDisplay)}</span>
                </div>
                <div className="flex justify-between text-[#5A625E]">
                  <span>Labor &amp; Installation ({laborPctTotal}%)</span>
                  <span>{fmt(boqReport.laborDisplay)}</span>
                </div>
                <div className="flex justify-between text-[#1F1916] font-medium pt-1 border-t border-[#DDD2C6]">
                  <span>Direct Works Subtotal</span>
                  <span>{fmt(boqReport.totalDisplay)}</span>
                </div>
                <div className="flex justify-between text-[#5A625E]">
                  <span>Contractor Contingency ({boqReport.contingencyPercent}%)</span>
                  <span>{fmt(boqReport.contingencyDisplay)}</span>
                </div>
                <div className="flex justify-between text-[#5A625E]">
                  <span>GST / Applicable Tax ({boqReport.gstPercent}%)</span>
                  <span>{fmt(boqReport.gstDisplay)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-[#A64E35] pt-2 border-t border-[#C8C1B2]">
                  <span>GRAND TOTAL ESTIMATE</span>
                  <span>{fmt(boqReport.grandTotalDisplay)}</span>
                </div>
              </div>
            </div>
          </div>
        ) : subView === 'timeline' ? (
          /* =================================================================
           * SUB-VIEW 2: AUTOMATED EXECUTION GANTT & LIVE SITE CHECKLIST
           * ================================================================= */
          <div className="space-y-4">
            {/* Schedule Overview Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#1F1916] flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#9E533B]" />
                  Critical-Path Phased Execution Sequence
                </div>
                <div className="text-[11px] font-mono text-[#5A625E] tabular-nums">
                  Kickoff: <strong>{formatShortCalendarDate(boqReport.projectStartDate)}</strong> · Target Handover:{' '}
                  <strong>{formatShortCalendarDate(boqReport.projectEndDate)}</strong> · Total Span:{' '}
                  <strong>{boqReport.totalDurationDays} calendar days</strong>
                </div>
              </div>
              <div className="flex items-center gap-3 min-w-[200px]">
                <div className="flex-1">
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#A64E35] mb-1">
                    <span>Site Completion</span>
                    <strong>{boqReport.completionPct}%</strong>
                  </div>
                  <div className="h-2 w-full bg-[#DDD2C6] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#9E533B] transition-all"
                      style={{ width: `${boqReport.completionPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Phase Gantt Cards + Interactive Task Rows */}
            <div className="space-y-3">
              {boqReport.phases.map((ph) => {
                const phaseItems = boqReport.items.filter((i) => i.phase === ph.phase);
                const totalSpanDays = Math.max(1, boqReport.totalDurationDays);
                const leftPct =
                  ph.durationDays > 0
                    ? Math.min(86, Math.round((ph.startDayOffset / totalSpanDays) * 100))
                    : 0;
                const widthPct =
                  ph.durationDays > 0
                    ? Math.max(10, Math.min(100 - leftPct, Math.round((ph.durationDays / totalSpanDays) * 100)))
                    : 0;
                const phasePctDone =
                  ph.itemCount > 0 ? Math.round((ph.completedCount / ph.itemCount) * 100) : 0;

                return (
                  <div
                    key={ph.phase}
                    className="border border-[#DDD2C6] rounded-lg overflow-hidden bg-white"
                  >
                    {/* Phase Header Bar */}
                    <div className="p-3.5 bg-[#F7F2EC] border-b border-[#EAE0D5] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded text-white"
                            style={{ backgroundColor: PHASE_ACCENTS[ph.phase] }}
                          >
                            PHASE {ph.phase}
                          </span>
                          <span className="text-xs font-semibold text-[#1F1916]">{ph.label}</span>
                          {ph.dependsOnPhase && ph.itemCount > 0 && (
                            <span className="font-mono text-[10px] text-[#6B736E]">
                              ↳ Follows Phase {ph.dependsOnPhase}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-[#5A625E]">
                          {ph.itemCount > 0 ? (
                            <>
                              <span>
                                {formatShortCalendarDate(ph.startDateIso)} –{' '}
                                {formatShortCalendarDate(ph.endDateIso)} ({ph.durationDays}d)
                              </span>
                              <span>
                                {ph.completedCount}/{ph.itemCount} done
                              </span>
                              <strong className="text-[#A64E35]">{fmt(ph.costDisplay)}</strong>
                            </>
                          ) : (
                            <span className="italic text-[#8C877C]">No scoped items in this phase</span>
                          )}
                        </div>
                      </div>

                      {ph.itemCount > 0 && (
                        <div className="h-3 w-full bg-[#E5DACE] rounded-full overflow-hidden relative">
                          <div
                            className="h-full rounded-full relative overflow-hidden"
                            style={{
                              marginLeft: `${leftPct}%`,
                              width: `${widthPct}%`,
                              backgroundColor: PHASE_ACCENTS[ph.phase],
                              opacity: 0.25,
                            }}
                          />
                          <div
                            className="h-full rounded-full absolute top-0 transition-all"
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(phasePctDone > 0 ? 4 : 0, (widthPct * phasePctDone) / 100)}%`,
                              backgroundColor: PHASE_ACCENTS[ph.phase],
                            }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Phase Tasks & Site Checklists */}
                    {phaseItems.length > 0 && (
                      <div className="divide-y divide-[#F0ECE2]">
                        {phaseItems.map((task) => {
                          const tLeftPct = Math.min(
                            88,
                            Math.round((task.startDayOffset / totalSpanDays) * 100)
                          );
                          const tWidthPct = Math.max(
                            8,
                            Math.min(100 - tLeftPct, Math.round((task.durationDays / totalSpanDays) * 100))
                          );
                          const isChecklistOpen = Boolean(expandedChecklistIds[task.id]);

                          return (
                            <div key={task.id} className="p-3 hover:bg-[#FCFBF8] space-y-2">
                              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                                {/* Task Checkbox & Label */}
                                <div className="lg:col-span-5 flex items-start gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleTaskComplete(task)}
                                    className="mt-0.5 text-[#A64E35] cursor-pointer shrink-0"
                                    title={task.completed ? 'Mark as pending' : 'Mark task complete'}
                                  >
                                    {task.completed ? (
                                      <CheckSquare className="w-4 h-4 text-[#9E533B]" />
                                    ) : (
                                      <Square className="w-4 h-4 text-[#9A9589]" />
                                    )}
                                  </button>
                                  <div className="min-w-0">
                                    <div
                                      className={`text-xs font-medium ${
                                        task.completed
                                          ? 'line-through text-[#7B827E]'
                                          : 'text-[#1F1916]'
                                      }`}
                                    >
                                      {task.concernTitle}
                                    </div>
                                    <div className="text-[11px] text-[#6B736E] flex flex-wrap items-center gap-2">
                                      <span>{task.targetName}</span>
                                      <span className="font-mono">
                                        {formatShortCalendarDate(task.startDateIso)} →{' '}
                                        {formatShortCalendarDate(task.endDateIso)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedChecklistIds((prev) => ({
                                            ...prev,
                                            [task.id]: !prev[task.id],
                                          }))
                                        }
                                        className="inline-flex items-center gap-0.5 text-[#A64E35] font-medium hover:underline cursor-pointer"
                                      >
                                        {isChecklistOpen ? (
                                          <ChevronDown className="w-3 h-3" />
                                        ) : (
                                          <ChevronRight className="w-3 h-3" />
                                        )}
                                        Site Checklist ({task.checkedSteps.length}/{task.checklistSteps.length})
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                {/* Task Gantt Bar */}
                                <div className="lg:col-span-5">
                                  <div className="h-2.5 w-full bg-[#EAE0D5] rounded-full overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all"
                                      style={{
                                        marginLeft: `${tLeftPct}%`,
                                        width: `${tWidthPct}%`,
                                        backgroundColor: task.completed
                                          ? '#9E533B'
                                          : PHASE_ACCENTS[task.phase],
                                      }}
                                    />
                                  </div>
                                </div>

                                {/* Cost & Duration */}
                                <div className="lg:col-span-2 text-right font-mono text-[11px] tabular-nums">
                                  <div className="font-semibold text-[#A64E35]">
                                    {fmtFromInr(task.totalInr)}
                                  </div>
                                  <div className="text-[#6B736E]">{task.durationDays} days</div>
                                </div>
                              </div>

                              {/* Site Verification Checklist Drawer */}
                              {isChecklistOpen && (
                                <div className="ml-6 p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-md space-y-1.5">
                                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                                    On-Site Quality &amp; Vastu Verification Steps
                                  </div>
                                  {task.checklistSteps.map((step, sIdx) => {
                                    const checked = task.checkedSteps.includes(sIdx);
                                    return (
                                      <label
                                        key={sIdx}
                                        className="flex items-start gap-2 text-xs text-[#3F4743] cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => void handleToggleChecklistStep(task, sIdx)}
                                          className="mt-0.5 accent-[#A64E35]"
                                        />
                                        <span className={checked ? 'line-through text-[#7B827E]' : ''}>
                                          {step}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* =================================================================
           * SUB-VIEW 3: CONTRACTOR MILESTONE PAYMENT SCHEDULE
           * ================================================================= */
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#A64E35]">
                  Paid to Contractor
                </div>
                <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
                  {fmt(milestonePaidDisplay)}
                </div>
              </div>
              <div className="p-3.5 bg-[#FFF8E6] border border-[#E5CFA0] rounded-lg">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#8A671F]">
                  Invoiced / Awaiting Release
                </div>
                <div className="font-mono text-lg font-semibold text-[#9E533B] tabular-nums mt-0.5">
                  {fmt(milestoneInvoicedDisplay)}
                </div>
              </div>
              <div className="p-3.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                  Remaining Contract Balance
                </div>
                <div className="font-mono text-lg font-semibold text-[#1F1916] tabular-nums mt-0.5">
                  {fmt(milestoneBalanceDisplay)}
                </div>
              </div>
            </div>

            {milestonePercentSum !== 100 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FFF8E6] border border-[#E5CFA0] rounded-lg text-xs text-[#6B4E16]">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#9E533B]" />
                  Milestone percentages currently total <strong>{milestonePercentSum}%</strong> (recommended 100%).
                </span>
                <button
                  type="button"
                  onClick={() => void handleResetMilestones()}
                  className="text-xs font-semibold text-[#A64E35] underline cursor-pointer"
                >
                  Reset Standard 20 / 30 / 35 / 15 Split
                </button>
              </div>
            )}

            <div className="overflow-x-auto border border-[#DDD2C6] rounded-lg">
              <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                <thead className="bg-[#FBF7F2] border-b border-[#DDD2C6] text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                  <tr>
                    <th className="py-2.5 px-3">Tranche &amp; Release Trigger</th>
                    <th className="py-2.5 px-3">Target Date</th>
                    <th className="py-2.5 px-3 text-right">Share %</th>
                    <th className="py-2.5 px-3 text-right">Milestone Amount</th>
                    <th className="py-2.5 px-3 text-right">Payment Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0D5]">
                  {boqReport.milestones.map((ms, idx) => (
                    <tr key={ms.id} className="hover:bg-[#FCFBF8]">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#1F1916]">
                          0{idx + 1}. {ms.label}
                        </div>
                        <div className="text-[11px] text-[#5A625E]">{ms.triggerLabel}</div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[#3F4743] tabular-nums">
                        {formatShortCalendarDate(ms.dueDateIso)}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={ms.percent}
                          onChange={(e) =>
                            void handleUpdateMilestonePercent(ms.id, Number(e.target.value) || 0)
                          }
                          className="w-16 px-1.5 py-1 text-right font-mono text-xs bg-[#F7F2EC] border border-[#D8CBBF] rounded tabular-nums"
                        />
                        <span className="ml-1 font-mono text-[#6B736E]">%</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#A64E35]">
                        {fmt(ms.amountDisplay)}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleCycleMilestoneStatus(ms.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono font-semibold uppercase rounded border cursor-pointer ${
                            ms.status === 'paid'
                              ? 'bg-[#F5EBE4] text-[#9E533B] border-[#B6D9C4]'
                              : ms.status === 'invoiced'
                                ? 'bg-[#FFF8E6] text-[#9E533B] border-[#E5CFA0]'
                                : 'bg-[#FBF7F2] text-[#5A625E] border-[#D8CBBF]'
                          }`}
                          title="Click to cycle status: Pending → Invoiced → Paid"
                        >
                          {ms.status === 'paid' && <CheckCircle2 className="w-3 h-3" />}
                          {ms.status}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Printable Client Quotation PDF Modal */}
      {showQuotationModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto boq-quotation-overlay">
          <div className="bg-white w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#D8CBBF] shadow-2xl boq-quotation-sheet">
            {/* Modal Toolbar (Hidden in Print) */}
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-3.5 bg-[#A64E35] text-white no-print">
              <div className="text-xs font-mono uppercase tracking-wider text-[#DF8565]">
                Client Quotation &amp; Execution Schedule Preview
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#C86446] text-[#161210] hover:bg-[#D9B972] rounded cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save as PDF
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBoqCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuotationModal(false)}
                  className="p-1.5 text-white/80 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Printable Architectural Quotation Document */}
            <div className="p-8 space-y-6 text-[#1F1916]">
              {/* Letterhead */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#A64E35] pb-4">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#9E533B]">
                    Sthapati Architectural Vastu Studio
                  </div>
                  <h2 className="font-editorial text-2xl font-semibold text-[#A64E35] mt-0.5">
                    Vastu Remediation BOQ &amp; Project Quotation
                  </h2>
                  <div className="text-xs text-[#5A625E] mt-1">
                    Project: <strong>{project.name}</strong> · Client:{' '}
                    <strong>{project.clientName || 'Property Owner'}</strong>
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-[#5A625E] space-y-0.5 tabular-nums">
                  <div>Quotation Date: {new Date().toISOString().slice(0, 10)}</div>
                  <div>Location: {project.location || 'Standard Market'}</div>
                  <div>Index: {boqReport.cityPresetLabel}</div>
                  <div>Grade: {boqReport.tier.toUpperCase()}</div>
                </div>
              </div>

              {/* Scope & Target Metrics */}
              <div className="grid grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-[#FBF7F2] border border-[#DDD2C6] rounded">
                  <div className="font-mono text-[9px] uppercase text-[#5A625E]">Grand Total</div>
                  <div className="font-mono text-base font-bold text-[#A64E35] tabular-nums">
                    {fmt(boqReport.grandTotalDisplay)}
                  </div>
                </div>
                <div className="p-3 bg-[#FBF7F2] border border-[#DDD2C6] rounded">
                  <div className="font-mono text-[9px] uppercase text-[#5A625E]">Material / Labor</div>
                  <div className="font-mono text-xs font-semibold tabular-nums mt-0.5">
                    {fmt(boqReport.materialDisplay)} / {fmt(boqReport.laborDisplay)}
                  </div>
                </div>
                <div className="p-3 bg-[#FBF7F2] border border-[#DDD2C6] rounded">
                  <div className="font-mono text-[9px] uppercase text-[#5A625E]">Timeline</div>
                  <div className="font-mono text-xs font-semibold tabular-nums mt-0.5">
                    {formatShortCalendarDate(boqReport.projectStartDate)} →{' '}
                    {formatShortCalendarDate(boqReport.projectEndDate)}
                  </div>
                </div>
                <div className="p-3 bg-[#F5EBE4] border border-[#E0C9BA] rounded">
                  <div className="font-mono text-[9px] uppercase text-[#A64E35]">Score Projection</div>
                  <div className="font-mono text-base font-bold text-[#9E533B] tabular-nums">
                    {analysis.overallScore} → {projectedLiveScore}/100
                  </div>
                </div>
              </div>

              {/* Itemized BOQ */}
              <div className="space-y-2">
                <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#A64E35]">
                  1. Itemized Bill of Quantities ({boqReport.items.length} Line Items)
                </h4>
                <table className="w-full text-left border-collapse text-[11px] border border-[#D8CBBF]">
                  <thead className="bg-[#FBF7F2] border-b border-[#D8CBBF] font-mono text-[9px] uppercase text-[#5A625E]">
                    <tr>
                      <th className="py-2 px-2">Ph</th>
                      <th className="py-2 px-2">Scope &amp; Space</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Rate</th>
                      <th className="py-2 px-2 text-right">Material</th>
                      <th className="py-2 px-2 text-right">Labor</th>
                      <th className="py-2 px-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0D5]">
                    {boqReport.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-1.5 px-2 font-mono">P{item.phase}</td>
                        <td className="py-1.5 px-2">
                          <div className="font-medium">{item.concernTitle}</div>
                          <div className="text-[10px] text-[#5A625E]">
                            {item.targetName} · {item.trade}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {fmtFromInr(item.unitRateInr)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {fmtFromInr(item.materialInr)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {fmtFromInr(item.laborInr)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-semibold tabular-nums">
                          {fmtFromInr(item.totalInr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Financial Summary + Payment Milestones Side-by-Side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 print-avoid-break">
                <div className="space-y-2">
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#A64E35]">
                    2. Contractor Milestone Schedule
                  </h4>
                  <table className="w-full text-left border-collapse text-[11px] border border-[#D8CBBF]">
                    <thead className="bg-[#FBF7F2] border-b border-[#D8CBBF] font-mono text-[9px] uppercase text-[#5A625E]">
                      <tr>
                        <th className="py-1.5 px-2">Milestone</th>
                        <th className="py-1.5 px-2">Due</th>
                        <th className="py-1.5 px-2 text-right">%</th>
                        <th className="py-1.5 px-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE0D5]">
                      {boqReport.milestones.map((ms) => (
                        <tr key={ms.id}>
                          <td className="py-1.5 px-2 font-medium">{ms.label}</td>
                          <td className="py-1.5 px-2 font-mono tabular-nums">
                            {formatShortCalendarDate(ms.dueDateIso)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {ms.percent}%
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold tabular-nums">
                            {fmt(ms.amountDisplay)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2">
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#A64E35]">
                    3. Commercial Summary
                  </h4>
                  <div className="p-3.5 bg-[#FBF7F2] border border-[#D8CBBF] rounded space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span>Direct Works Subtotal</span>
                      <span>{fmt(boqReport.totalDisplay)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Contingency ({boqReport.contingencyPercent}%)</span>
                      <span>{fmt(boqReport.contingencyDisplay)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST / Tax ({boqReport.gstPercent}%)</span>
                      <span>{fmt(boqReport.gstDisplay)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-sm text-[#A64E35] pt-2 border-t border-[#C8C1B2]">
                      <span>NET PAYABLE TOTAL</span>
                      <span>{fmt(boqReport.grandTotalDisplay)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Signature Block */}
              <div className="grid grid-cols-2 gap-8 pt-6 border-t border-[#DDD2C6] text-xs print-avoid-break">
                <div>
                  <div className="h-10 border-b border-[#B9B3A6]" />
                  <div className="mt-1.5 font-semibold text-[#1F1916]">
                    Authorized Principal Vastu Architect
                  </div>
                  <div className="text-[11px] text-[#5A625E]">Sthapati Architectural Vastu Studio</div>
                </div>
                <div>
                  <div className="h-10 border-b border-[#B9B3A6]" />
                  <div className="mt-1.5 font-semibold text-[#1F1916]">
                    Client Acceptance &amp; Kickoff Approval
                  </div>
                  <div className="text-[11px] text-[#5A625E]">
                    {project.clientName || 'Property Owner'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
