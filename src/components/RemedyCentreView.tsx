import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  CheckSquare,
  Layers,
  Lock,
  Receipt,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Unlock,
  Wand2,
  Wrench,
} from 'lucide-react';
import {
  ALL_REMEDY_SET_IDS,
  BatchRemedyExecutionResult,
  BatchRemedySelectionItem,
  buildBatchRemedyPatch,
  getAffectedLayerSpecsForRemedy,
  previewBatchRemedySet,
  REMEDY_SETS,
  RemedySetId,
} from '../engine/batchRemedyEngine';
import { applyLiveRemedyToProject } from '../engine/architecturalIntelligenceEngine';
import {
  applyNonStructuralFixToFloor,
  buildNonStructuralRemedyPlan,
} from '../engine/furnitureIntelligenceEngine';
import {
  NavSectionId,
  NonStructuralFixOption,
  ProjectAnalysisReport,
  RemedyOption,
  SelectedRemedyRecord,
  VastuConcern,
  VastuProject,
} from '../types/vastu';
import { ExecutionTimelineView } from './ExecutionTimelineView';
import { RemedyBoqEstimatorPanel } from './RemedyBoqEstimatorPanel';
import { RemedyVisualDiffPanel } from './RemedyVisualDiffPanel';

interface RemedyCentreViewProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onNavigate?: (section: NavSectionId) => void;
  focusedRoomId?: string | null;
  onFocusRoom?: (roomId: string | null, targetSection?: NavSectionId) => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

interface OptimizerResult {
  recommendedStrategyName: string;
  strategies: {
    name: string;
    estimatedVastuScore: number;
    costBand: string;
    timeline: string;
    keyChanges: string[];
    tradeOffs: string;
    daylightAndVentilationImpact?: string;
  }[];
}

type BatchPresetKey = 'selected' | 'minimal' | 'practical' | 'comprehensive';

const PRESET_DEFAULT_SETS: Record<BatchPresetKey, RemedySetId[]> = {
  practical: ['furniture_orientation', 'colour_surface', 'mep_agni_water'],
  minimal: ['furniture_orientation', 'colour_surface'],
  comprehensive: [...ALL_REMEDY_SET_IDS],
  selected: ['furniture_orientation', 'colour_surface', 'mep_agni_water'],
};

export const RemedyCentreView: React.FC<RemedyCentreViewProps> = ({
  project,
  analysis,
  onUpdateProject,
  onNavigate,
  focusedRoomId,
  onFocusRoom,
  activeFloorIdx,
  onChangeFloorIdx,
}) => {
  const [activeTab, setActiveTab] = useState<'remedies' | 'optimiser' | 'boq' | 'timeline'>('remedies');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [filterByFocusedRoom, setFilterByFocusedRoom] = useState<boolean>(Boolean(focusedRoomId));

  const handleSelectRemedyTierFromBoq = async (concern: VastuConcern, tier: 1 | 2 | 3) => {
    const opt = concern.options.find((o) => o.tier === tier) || concern.options[0];
    const existing = project.selectedRemedies || [];
    const next: SelectedRemedyRecord[] = [
      ...existing.filter((r) => r.concernId !== concern.id),
      {
        concernId: concern.id,
        optionTier: tier,
        title: opt.title,
        appliedAt: new Date().toISOString(),
        expectedScoreGain: opt.expectedScoreGain,
      },
    ];
    await onUpdateProject({ selectedRemedies: next });
  };

  useEffect(() => {
    setFilterByFocusedRoom(Boolean(focusedRoomId));
  }, [focusedRoomId]);
  const [aiRefinedMap, setAiRefinedMap] = useState<
    Record<string, { explanation: string; options: RemedyOption[] }>
  >({});
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Batch Multi-Room Remedy Application state
  const allRooms = useMemo(
    () =>
      project.floors.flatMap((fl) =>
        fl.rooms.map((rm) => ({
          room: rm,
          floorId: fl.id,
          floorLabel: fl.label,
          analysis: analysis.roomAnalyses.find((ra) => ra.roomId === rm.id),
          concernCount: analysis.concerns.filter(
            (c) =>
              (c.scope === 'room' || c.scope === 'furniture') &&
              (c.targetId === rm.id || c.targetId.startsWith(`${rm.id}_`) || c.targetName === rm.name)
          ).length,
        }))
      ),
    [project.floors, analysis.roomAnalyses, analysis.concerns]
  );

  const [selectedBatchRoomIds, setSelectedBatchRoomIds] = useState<string[]>(() => {
    const nonOptimal = analysis.roomAnalyses
      .filter((r) => r.status !== 'optimal')
      .map((r) => r.roomId);
    return nonOptimal.length > 0 ? nonOptimal : allRooms.map((r) => r.room.id);
  });
  const [batchPreset, setBatchPreset] = useState<BatchPresetKey>('practical');
  const [selectedRemedySets, setSelectedRemedySets] = useState<RemedySetId[]>(
    () => PRESET_DEFAULT_SETS.practical
  );
  const [excludedConcernIds, setExcludedConcernIds] = useState<Set<string>>(new Set());
  const [applyingBatch, setApplyingBatch] = useState(false);
  const [revertingBatch, setRevertingBatch] = useState(false);
  const [lastBatchReceipt, setLastBatchReceipt] = useState<
    BatchRemedyExecutionResult['summary'] | null
  >(null);
  const [preBatchSnapshot, setPreBatchSnapshot] = useState<Partial<VastuProject> | null>(null);
  const [applyingLiveKey, setApplyingLiveKey] = useState<string | null>(null);
  const [liveFixReceipt, setLiveFixReceipt] = useState<{
    concernId: string;
    summary: string;
    roomId?: string;
  } | null>(null);

  // Reset batch selection, filters, undo snapshot, and stale AI/optimiser state when switching projects
  useEffect(() => {
    const nonOptimal = analysis.roomAnalyses
      .filter((r) => r.status !== 'optimal')
      .map((r) => r.roomId);
    setSelectedBatchRoomIds(
      nonOptimal.length > 0 ? nonOptimal : allRooms.map((r) => r.room.id)
    );
    setScopeFilter('all');
    setLastBatchReceipt(null);
    setPreBatchSnapshot(null);
    setLiveFixReceipt(null);
    setAiRefinedMap({});
    setAiError(null);
    setOptimizerResult(null);
    setExcludedConcernIds(new Set());
  }, [project.id]);

  // Keep selected room IDs valid when rooms are added or deleted within the active project
  useEffect(() => {
    const validIds = new Set(allRooms.map((r) => r.room.id));
    setSelectedBatchRoomIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      const nonOptimal = analysis.roomAnalyses
        .filter((r) => r.status !== 'optimal')
        .map((r) => r.roomId);
      return nonOptimal.length > 0 ? nonOptimal : allRooms.map((r) => r.room.id);
    });
  }, [allRooms.length]);

  // Plan Optimiser Priorities
  const [priorities, setPriorities] = useState({
    vastuAlignment: 9,
    minimalConstruction: 8,
    carpetArea: 7,
    furnitureCirculation: 8,
    naturalLighting: 8,
    ventilation: 7,
    lowCost: 7,
  });
  const [optimizing, setOptimizing] = useState(false);
  const [optimizerResult, setOptimizerResult] = useState<OptimizerResult | null>(null);

  const handleSelectPreset = (preset: BatchPresetKey) => {
    setBatchPreset(preset);
    setSelectedRemedySets(PRESET_DEFAULT_SETS[preset]);
  };

  const toggleRemedySet = (setId: RemedySetId) => {
    setSelectedRemedySets((prev) =>
      prev.includes(setId) ? prev.filter((id) => id !== setId) : [...prev, setId]
    );
  };

  const selectRemedy = async (concern: VastuConcern, opt: RemedyOption) => {
    const existing = project.selectedRemedies || [];
    const alreadySame = existing.some(
      (r) => r.concernId === concern.id && r.optionTier === opt.tier
    );
    let next: SelectedRemedyRecord[];
    if (alreadySame) {
      next = existing.filter((r) => r.concernId !== concern.id);
    } else {
      next = [
        ...existing.filter((r) => r.concernId !== concern.id),
        {
          concernId: concern.id,
          optionTier: opt.tier,
          title: opt.title,
          appliedAt: new Date().toISOString(),
          expectedScoreGain: opt.expectedScoreGain,
        },
      ];
    }
    await onUpdateProject({ selectedRemedies: next });
  };

  const handleApplyLiveFix = async (concern: VastuConcern, opt: RemedyOption) => {
    const key = `${concern.id}:${opt.tier}`;
    setApplyingLiveKey(key);
    try {
      setPreBatchSnapshot({
        floors: JSON.parse(JSON.stringify(project.floors)),
        siteData: JSON.parse(JSON.stringify(project.siteData)),
        buildingData: JSON.parse(JSON.stringify(project.buildingData)),
        colourSelections: JSON.parse(JSON.stringify(project.colourSelections || {})),
        selectedRemedies: JSON.parse(JSON.stringify(project.selectedRemedies || [])),
      });
      const result = applyLiveRemedyToProject(project, concern, opt.tier);
      await onUpdateProject(result.updates);
      setLiveFixReceipt({
        concernId: concern.id,
        summary: result.summary,
        roomId: result.changedRoomId,
      });
    } finally {
      setApplyingLiveKey(null);
    }
  };

  // Resolve the active Batch Selection Items based on preset + selected rooms + included concerns
  const batchSelectionItems = useMemo<BatchRemedySelectionItem[]>(() => {
    const selectedRoomSet = new Set(selectedBatchRoomIds);
    const items: BatchRemedySelectionItem[] = [];

    for (const concern of analysis.concerns) {
      if (excludedConcernIds.has(concern.id)) continue;

      const refined = aiRefinedMap[concern.id];
      const options = refined?.options || concern.options;
      const existingRec = (project.selectedRemedies || []).find(
        (r) => r.concernId === concern.id
      );

      let chosenOption: RemedyOption | undefined;
      if (batchPreset === 'selected') {
        if (!existingRec) continue;
        chosenOption = options.find((o) => o.tier === existingRec.optionTier) || options[1];
      } else if (batchPreset === 'minimal') {
        chosenOption = options.find((o) => o.tier === 1) || options[0];
      } else if (batchPreset === 'comprehensive') {
        chosenOption = options.find((o) => o.tier === 3) || options[2];
      } else {
        // practical: honor user's explicit selection if present, otherwise pick isRecommended or Tier 2
        chosenOption = existingRec
          ? options.find((o) => o.tier === existingRec.optionTier)
          : options.find((o) => o.isRecommended) || options[1];
      }

      if (!chosenOption) continue;

      if (concern.scope === 'room' || concern.scope === 'furniture') {
        const matchedRoom = allRooms.find(
          (r) =>
            r.room.id === concern.targetId ||
            concern.targetId.startsWith(`${r.room.id}_`) ||
            r.room.name === concern.targetName
        );
        if (matchedRoom && !selectedRoomSet.has(matchedRoom.room.id)) {
          continue;
        }
        const targetIds = matchedRoom ? [matchedRoom.room.id] : [];
        items.push({
          concern,
          option: chosenOption,
          targetRoomIds: targetIds,
        });
      } else {
        // Site / Building / Landscape concerns apply across the selected rooms' CAD layers
        items.push({
          concern,
          option: chosenOption,
          targetRoomIds: Array.from(selectedRoomSet),
        });
      }
    }

    return items;
  }, [
    analysis.concerns,
    excludedConcernIds,
    aiRefinedMap,
    project.selectedRemedies,
    batchPreset,
    selectedBatchRoomIds,
    allRooms,
  ]);

  // Expand targetRoomIds on the final batch payload so EVERY checked room receives selected remedy sets & CAD layer sync
  const expandedBatchItems = useMemo<BatchRemedySelectionItem[]>(() => {
    if (batchSelectionItems.length === 0) return [];
    const coveredRooms = new Set(batchSelectionItems.flatMap((i) => i.targetRoomIds));
    const uncoveredCheckedRooms = selectedBatchRoomIds.filter((id) => !coveredRooms.has(id));
    if (uncoveredCheckedRooms.length === 0) return batchSelectionItems;
    return batchSelectionItems.map((item, idx) =>
      idx === 0
        ? {
            ...item,
            targetRoomIds: Array.from(new Set([...item.targetRoomIds, ...uncoveredCheckedRooms])),
          }
        : item
    );
  }, [batchSelectionItems, selectedBatchRoomIds]);

  const canRunBatch =
    (expandedBatchItems.length > 0 || (selectedBatchRoomIds.length > 0 && selectedRemedySets.length > 0)) &&
    selectedRemedySets.length > 0;

  const batchPreview = useMemo(
    () =>
      previewBatchRemedySet(project, analysis, expandedBatchItems, {
        activeRemedySets: selectedRemedySets,
        explicitRoomIds: selectedBatchRoomIds,
      }),
    [project, analysis, expandedBatchItems, selectedRemedySets, selectedBatchRoomIds]
  );

  const toggleBatchRoom = (roomId: string) => {
    setSelectedBatchRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  const toggleIncludeConcern = (concernId: string) => {
    setExcludedConcernIds((prev) => {
      const next = new Set(prev);
      if (next.has(concernId)) next.delete(concernId);
      else next.add(concernId);
      return next;
    });
  };

  const handleApplyBatchRemedies = async () => {
    if (!canRunBatch) return;
    setApplyingBatch(true);
    setAiError(null);
    try {
      // Save pre-batch snapshot so user can revert in one click
      const snapshot: Partial<VastuProject> = {
        floors: JSON.parse(JSON.stringify(project.floors)),
        selectedRemedies: JSON.parse(JSON.stringify(project.selectedRemedies || [])),
        colourSelections: JSON.parse(JSON.stringify(project.colourSelections || {})),
        buildingData: JSON.parse(JSON.stringify(project.buildingData)),
      };
      const result = buildBatchRemedyPatch(project, analysis, expandedBatchItems, {
        activeRemedySets: selectedRemedySets,
        explicitRoomIds: selectedBatchRoomIds,
        emitDiagnosticLog: true,
      });
      await onUpdateProject(result.updates);
      setPreBatchSnapshot(snapshot);
      setLastBatchReceipt(result.summary);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to apply batch remedies across rooms.'
      );
    } finally {
      setApplyingBatch(false);
    }
  };

  const handleRevertLastBatch = async () => {
    if (!preBatchSnapshot) return;
    setRevertingBatch(true);
    setAiError(null);
    try {
      await onUpdateProject(preBatchSnapshot);
      setPreBatchSnapshot(null);
      setLastBatchReceipt(null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to revert last batch application.');
    } finally {
      setRevertingBatch(false);
    }
  };

  const refineWithAi = async (concern: VastuConcern) => {
    setRefiningId(concern.id);
    setAiError(null);
    try {
      const resp = await fetch('/api/vastu/remedies-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concern: {
            title: concern.title,
            targetName: concern.targetName,
            actualZone: concern.actualZone,
            idealZones: concern.idealZones,
            explanation: concern.explanation,
          },
          constraints: project.constraints,
          vastuSchool: project.vastuSchool,
          roomDetails: analysis.roomAnalyses.find((r) => r.roomId === concern.targetId),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI refinement failed');
      if (Array.isArray(data.options) && data.options.length === 3) {
        setAiRefinedMap((prev) => ({
          ...prev,
          [concern.id]: {
            explanation: data.tailoredExplanation || concern.explanation,
            options: data.options,
          },
        }));
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to refine remedies with AI.');
    } finally {
      setRefiningId(null);
    }
  };

  const runPlanOptimiser = async () => {
    setOptimizing(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/vastu/optimize-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectSummary: {
            name: project.name,
            propertyType: project.propertyType,
            overallScore: analysis.overallScore,
            constraints: project.constraints,
            vastuSchool: project.vastuSchool,
          },
          concerns: analysis.concerns.map((c) => ({
            title: c.title,
            zone: c.actualZone,
            severity: c.severity,
          })),
          priorities,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Optimiser request failed');
      setOptimizerResult(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to run plan optimiser.');
    } finally {
      setOptimizing(false);
    }
  };

  const focusedRoomMeta = useMemo(
    () => (focusedRoomId ? allRooms.find((r) => r.room.id === focusedRoomId) || null : null),
    [focusedRoomId, allRooms]
  );

  const filteredConcerns = useMemo(() => {
    const base =
      scopeFilter === 'all'
        ? analysis.concerns
        : analysis.concerns.filter((c) => c.scope === scopeFilter);
    if (filterByFocusedRoom && focusedRoomMeta) {
      const roomMatches = base.filter(
        (c) =>
          c.targetId === focusedRoomMeta.room.id ||
          c.targetId.startsWith(`${focusedRoomMeta.room.id}_`) ||
          c.targetName === focusedRoomMeta.room.name
      );
      if (roomMatches.length > 0) return roomMatches;
    }
    return base;
  }, [analysis.concerns, scopeFilter, filterByFocusedRoom, focusedRoomMeta]);

  const primaryFloor = project.floors[0];
  const nonStructuralPlan = useMemo(
    () =>
      primaryFloor
        ? buildNonStructuralRemedyPlan(primaryFloor, project.northAngleDeg, analysis)
        : null,
    [primaryFloor, project.northAngleDeg, analysis]
  );
  const [applyingNonStructuralId, setApplyingNonStructuralId] = useState<string | null>(null);

  const handleApplyNonStructuralFix = async (fix: NonStructuralFixOption) => {
    if (!primaryFloor || project.status === 'finalized') return;
    setApplyingNonStructuralId(fix.id);
    setAiError(null);
    try {
      const updatedFloor = applyNonStructuralFixToFloor(primaryFloor, fix, project.northAngleDeg);
      const nextFloors = project.floors.map((f, idx) => (idx === 0 ? updatedFloor : f));
      const nextColours =
        fix.roomId && fix.proposedWallHex
          ? {
              ...(project.colourSelections || {}),
              [fix.roomId]: {
                wallHex: fix.proposedWallHex,
                accentHex: '#9E533B',
                material: 'Zero-Demolition Vastu Matte Finish',
              },
            }
          : project.colourSelections;
      await onUpdateProject({
        floors: nextFloors,
        colourSelections: nextColours,
      });
      setLiveFixReceipt({
        concernId: fix.id,
        summary: `Applied Zero-Demolition Fix: ${fix.actionTitle}. Updated live 2D CAD & 3D Interior plan without structural changes.`,
        roomId: fix.roomId,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to apply zero-demolition interior fix.');
    } finally {
      setApplyingNonStructuralId(null);
    }
  };

  return (
    <div className="space-y-6">
      {project.status === 'finalized' && activeTab !== 'boq' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#FFF8E6] border border-[#E5CFA0] rounded-lg text-xs text-[#6B4E16] no-print">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-[#9E533B]" />
            <span>
              <strong>Project is Finalized (Read-Only):</strong> Reopen the project to select remedies, apply live fixes, or update BOQ estimates.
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

      {/* Obsidian-Pine Top Remedy & Score Projection Console */}
      <div className="atelier-card rounded-xl overflow-hidden no-print">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 flex flex-wrap items-center justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
              Non-Structural &amp; Architectural Remediation
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC]">
                Three-Option Vastu Remedy Centre
              </h2>
              <div className="inline-flex items-center p-0.5 bg-[#192620] border border-[#3B2E27] rounded-md">
                <button
                  type="button"
                  onClick={() => setActiveTab('remedies')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'remedies'
                      ? 'bg-[#C86446] text-[#161210] font-semibold'
                      : 'text-[#A9B7AE] hover:text-white'
                  }`}
                >
                  Concern Remedies ({analysis.concerns.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('optimiser')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'optimiser'
                      ? 'bg-[#C86446] text-[#161210] font-semibold'
                      : 'text-[#A9B7AE] hover:text-white'
                  }`}
                >
                  AI Plan Optimiser
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('boq')}
                  className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'boq'
                      ? 'bg-[#C86446] text-[#161210] font-semibold'
                      : 'text-[#A9B7AE] hover:text-white'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Cost BOQ
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('timeline')}
                  className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'timeline'
                      ? 'bg-[#C86446] text-[#161210] font-semibold'
                      : 'text-[#A9B7AE] hover:text-white'
                  }`}
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  Execution Timeline
                </button>
              </div>
            </div>
            <p className="text-xs text-[#A9B7AE] max-w-2xl">
              Compare Minimal, Moderate, and Comprehensive remedies or apply coordinated sets across rooms to synchronize furniture, colours, and CAD layers in one click.
            </p>
          </div>

          <div className="flex items-center gap-6 font-mono tabular-nums shrink-0">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-sans text-[#8E9E94]">Baseline</div>
              <div className="text-xl font-semibold text-[#F7F2EC]">{analysis.overallScore}/100</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-sans text-[#8E9E94]">Projected</div>
              <div className="text-xl font-semibold text-[#6FD6A8]">
                {analysis.projectedScoreWithRemedies}/100
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-sans text-[#8E9E94]">Active</div>
              <div className="text-xl font-semibold text-[#DF8565]">
                {project.selectedRemedies?.length || 0}
              </div>
            </div>
          </div>
        </div>

        {/* Focused Room Filter Strip when a room is spotlighted */}
        {focusedRoomMeta && (
          <div className="px-6 py-2.5 bg-[#FBF7F2] border-t border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#4B534E]">
              Focused Space:{' '}
              <strong className="text-[#1F1916]">{focusedRoomMeta.room.name}</strong>{' '}
              <span className="font-mono text-[#9E533B]">
                ({focusedRoomMeta.concernCount} {focusedRoomMeta.concernCount === 1 ? 'finding' : 'findings'})
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFilterByFocusedRoom((v) => !v)}
                className={`px-3 py-1 text-[11px] font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  filterByFocusedRoom
                    ? 'bg-[#A64E35] text-white'
                    : 'bg-white text-[#1F1916] border border-[#D8CBBF]'
                }`}
              >
                {filterByFocusedRoom ? 'Showing Focused Room Only' : 'Filter to Focused Room'}
              </button>
              {onFocusRoom && (
                <button
                  type="button"
                  onClick={() => onFocusRoom(focusedRoomMeta.room.id, 'studio_3d')}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#A64E35] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Inspect in 3D →
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {aiError && (
        <div className="px-4 py-3 text-xs rounded-xl bg-[#FDF1F0] border border-[#F3C9C5] text-[#8E1C13]">
          {aiError}
        </div>
      )}

      {/* Structural-Lock & Zero-Demolition Interior Remedy Workbench */}
      {activeTab === 'remedies' && nonStructuralPlan && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl overflow-hidden no-print">
          <div className="px-5 py-3.5 bg-[#F7F2EC] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-[#334155]" />
                <h3 className="text-sm font-semibold text-[#231C18]">
                  Structural-Lock &amp; Zero-Demolition Interior Remedy Workbench
                </h3>
              </div>
              <p className="text-[11px] text-[#5A625E] mt-0.5 font-mono tabular-nums">
                Locked Immutable Core: {nonStructuralPlan.lockedColumnsCount} RCC columns · {nonStructuralPlan.lockedWallsCount} load-bearing walls · {nonStructuralPlan.lockedShaftsCount} wet/stair shafts — fix inner layout without civil demolition.
              </p>
            </div>
            {onNavigate && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('drawing_studio')}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#E0C9BA] rounded-md cursor-pointer whitespace-nowrap"
                >
                  Inspect Locks in 2D CAD
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('studio_3d')}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-md cursor-pointer whitespace-nowrap"
                >
                  Preview Partitions in 3D →
                </button>
              </div>
            )}
          </div>

          {/* Side-by-Side Comparison: Zero-Demolition Interior vs. Structural Renovation */}
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#DDD2C6] border-b border-[#DDD2C6]">
            <div className="p-4 bg-[#F6FAF7]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#A64E35]">
                  Recommended: Zero-Demolition Interior Remedy Plan
                </span>
                <span className="font-mono text-sm font-bold text-[#A64E35] tabular-nums">
                  {nonStructuralPlan.zeroDemoScore}/100
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-[#3F4743]">
                <div>
                  <div className="text-[10px] font-sans text-[#5A625E]">Est. Budget</div>
                  <div className="font-semibold text-[#231C18]">{nonStructuralPlan.zeroDemoCostInr}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#5A625E]">Timeline</div>
                  <div className="font-semibold text-[#231C18]">{nonStructuralPlan.zeroDemoDays}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#5A625E]">Civil Breaking</div>
                  <div className="font-semibold text-[#9E533B]">0% Structural</div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-white">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5A625E]">
                  Alternative: Structural Wall / Wet-Shaft Renovation
                </span>
                <span className="font-mono text-sm font-semibold text-[#5A625E] tabular-nums">
                  {nonStructuralPlan.structuralScore}/100
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-[#5A625E]">
                <div>
                  <div className="text-[10px] font-sans text-[#787F7A]">Est. Budget</div>
                  <div className="font-semibold text-[#231C18]">{nonStructuralPlan.structuralCostInr}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#787F7A]">Timeline</div>
                  <div className="font-semibold text-[#231C18]">{nonStructuralPlan.structuralDays}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#787F7A]">Civil Breaking</div>
                  <div className="font-semibold text-[#B45309]">Masonry + Plumbing</div>
                </div>
              </div>
            </div>
          </div>

          {/* Actionable Zero-Demolition Interior Fix Cards */}
          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
            {nonStructuralPlan.options.map((opt) => {
              const isApplied = (primaryFloor?.appliedNonStructuralFixIds || []).includes(opt.id);
              const isApplying = applyingNonStructuralId === opt.id;
              return (
                <div
                  key={opt.id}
                  className={`p-3.5 border rounded-lg flex flex-col justify-between gap-3 ${
                    isApplied ? 'border-[#A64E35] bg-[#F6FAF7]' : 'border-[#DDD2C6] bg-white'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-[#231C18]">{opt.actionTitle}</div>
                      <span className="font-mono text-[11px] font-semibold text-[#9E533B] shrink-0">
                        +{opt.vastuGainPts} pts
                      </span>
                    </div>
                    <p className="text-[11px] text-[#4B534E] leading-relaxed">{opt.actionDetail}</p>
                    <div className="text-[10px] font-mono text-[#5A625E]">
                      {opt.structuralBlocker}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EAE0D5]">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#6B726E]">
                      {opt.strategy.replace(/_/g, ' ')} · ~₹{Math.round(opt.estimatedCostInr / 1000)}k · {opt.durationDays}d
                    </span>
                    <button
                      type="button"
                      disabled={project.status === 'finalized' || isApplying}
                      onClick={() => void handleApplyNonStructuralFix(opt)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap disabled:opacity-55 ${
                        isApplied
                          ? 'bg-[#F5EBE4] text-[#A64E35] border border-[#E0C9BA]'
                          : 'bg-[#A64E35] hover:bg-[#143326] text-white'
                      }`}
                    >
                      {isApplied ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Applied to Plan (Re-apply)
                        </>
                      ) : (
                        <>
                          <Wand2 className="w-3.5 h-3.5" />
                          {isApplying ? 'Applying...' : 'Apply Zero-Demo Fix'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'remedies' ? (
        <div className="space-y-5">
          {/* Interactive Spatial Before-and-After Visual Diff Comparator */}
          <RemedyVisualDiffPanel
            project={project}
            analysis={analysis}
            selectedRoomIds={selectedBatchRoomIds}
            projectedScoreOverride={batchPreview.projectedScore}
            affectedCadLayerNames={Array.from(
              new Set(
                REMEDY_SETS.filter((s) => selectedRemedySets.includes(s.id)).flatMap(
                  (s) => s.cadLayers
                )
              )
            )}
            onSelectRoom={(rid) => toggleBatchRoom(rid)}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={onChangeFloorIdx}
          />

          {/* Batch Multi-Room Remedy Set Application Workbench */}
          {(analysis.concerns.length > 0 || allRooms.length > 0) && (
            <section
              aria-label="Batch Multi-Room Remedy Set Application"
              className="bg-white border border-[#A64E35]/30 p-5 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#A64E35]" />
                    <h3 className="font-display text-sm font-semibold text-[#231C18]">
                      Batch Multi-Room Remedy Sets &amp; CAD Layer Sync
                    </h3>
                  </div>
                  <p className="text-xs text-[#5A625E]">
                    Select the remedy sets and target rooms below, review exact CAD layer &amp; vector updates, and execute across every checked room in a single click.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {preBatchSnapshot && (
                    <button
                      type="button"
                      disabled={revertingBatch || applyingBatch}
                      onClick={() => void handleRevertLastBatch()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#5A625E]" />
                      {revertingBatch ? 'Reverting...' : 'Undo Last Batch'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={applyingBatch || !canRunBatch}
                    onClick={() => void handleApplyBatchRemedies()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-45 cursor-pointer disabled:cursor-default whitespace-nowrap transition-colors"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#E6D5A9]" />
                    {applyingBatch
                      ? 'Applying Sets & Syncing CAD...'
                      : `Apply ${selectedRemedySets.length} Remedy Set${selectedRemedySets.length === 1 ? '' : 's'} to ${batchPreview.targetRoomCount} Room${batchPreview.targetRoomCount === 1 ? '' : 's'}`}
                  </button>
                </div>
              </div>

              {/* Step 1: Selectable Multi-Set Checkcards */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#231C18]">
                    1. Select Remedy Sets to Apply ({selectedRemedySets.length} of {REMEDY_SETS.length} active)
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-[#5A625E]">Quick Tier Preset:</span>
                    {(
                      [
                        ['practical', 'Balanced'],
                        ['minimal', 'Minimal (T1)'],
                        ['comprehensive', 'Comprehensive (T3)'],
                        ['selected', `Manual Picks (${project.selectedRemedies?.length || 0})`],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectPreset(id)}
                        className={`px-2 py-0.5 border cursor-pointer whitespace-nowrap transition-colors ${
                          batchPreset === id
                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-[#F7F2EC] text-[#3F4743] border-[#DDD2C6] hover:border-[#A64E35]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                  {REMEDY_SETS.map((rSet) => {
                    const checked = selectedRemedySets.includes(rSet.id);
                    return (
                      <button
                        key={rSet.id}
                        type="button"
                        onClick={() => toggleRemedySet(rSet.id)}
                        className={`text-left p-3.5 border transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                          checked
                            ? 'bg-[#F5EBE4] border-[#A64E35]'
                            : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#A64E35]'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {checked ? (
                                <CheckSquare className="w-3.5 h-3.5 text-[#A64E35] shrink-0" />
                              ) : (
                                <Square className="w-3.5 h-3.5 text-[#7A817C] shrink-0" />
                              )}
                              <span className="text-xs font-semibold text-[#231C18] truncate">
                                {rSet.name}
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-[#5A625E] leading-snug">
                            {rSet.description}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[#DDD2C6]/80 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono text-[#3F4743]">
                          <span className="truncate">{rSet.cadLayers.join(' · ')}</span>
                          <span
                            className={
                              rSet.demolitionFree ? 'text-[#9E533B] font-medium' : 'text-[#82652E]'
                            }
                          >
                            {rSet.demolitionFree ? 'Zero-Demolition' : 'MEP / Arch'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Multi-Room Target Selector */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#231C18]">
                    2. Target Rooms ({selectedBatchRoomIds.length} of {allRooms.length} selected)
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedBatchRoomIds(allRooms.map((r) => r.room.id))}
                      className="px-2 py-0.5 border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] text-[#231C18] cursor-pointer whitespace-nowrap"
                    >
                      Select All Rooms
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedBatchRoomIds(
                          allRooms
                            .filter((r) => r.analysis?.status !== 'optimal' || r.concernCount > 0)
                            .map((r) => r.room.id)
                        )
                      }
                      className="px-2 py-0.5 border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] text-[#231C18] cursor-pointer whitespace-nowrap"
                    >
                      Needs Fix Only
                    </button>
                    {project.floors.length > 1 &&
                      project.floors.map((fl) => (
                        <button
                          key={fl.id}
                          type="button"
                          onClick={() => setSelectedBatchRoomIds(fl.rooms.map((r) => r.id))}
                          className="px-2 py-0.5 border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] text-[#3F4743] cursor-pointer whitespace-nowrap"
                        >
                          {fl.label}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => setSelectedBatchRoomIds([])}
                      className="px-2 py-0.5 border border-[#DDD2C6] bg-[#F7F2EC] hover:bg-[#EAE0D5] text-[#5A625E] cursor-pointer whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                  {allRooms.map(({ room, floorLabel, analysis: ra, concernCount }) => {
                    const checked = selectedBatchRoomIds.includes(room.id);
                    const statusText =
                      ra?.status === 'critical'
                        ? 'CRITICAL'
                        : ra?.status === 'moderate'
                          ? 'MODERATE'
                          : ra?.status === 'minor'
                            ? 'MINOR'
                            : 'ALIGNED';
                    const statusColor =
                      ra?.status === 'critical'
                        ? 'text-[#B42318]'
                        : ra?.status === 'moderate'
                          ? 'text-[#B45309]'
                          : ra?.status === 'minor'
                            ? 'text-[#8E530B]'
                            : 'text-[#9E533B]';

                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => toggleBatchRoom(room.id)}
                        className={`text-left p-2.5 border transition-colors cursor-pointer flex items-start gap-2 ${
                          checked
                            ? 'bg-[#F5EBE4] border-[#A64E35]'
                            : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#B8B4A7]'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[#A64E35] shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-[#7A817C] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#231C18] truncate">
                            {room.name}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-[#5A625E] mt-0.5">
                            {ra?.direction8 || '—'} ·{' '}
                            <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                            {concernCount > 0 ? ` · ${concernCount}` : ''}
                            {project.floors.length > 1 ? ` · ${floorLabel}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Live Affected CAD Layers & Vector Sync Preview */}
              <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#231C18]">
                    3. Affected CAD Layers Preview ({batchPreview.affectedCadLayers.length} layer
                    {batchPreview.affectedCadLayers.length === 1 ? '' : 's'} will sync)
                  </span>
                  <div className="font-mono tabular-nums text-[11px] flex flex-wrap items-center gap-3 text-[#3F4743]">
                    <span>
                      Furniture fixes:{' '}
                      <strong className="text-[#231C18]">{batchPreview.furnitureFixesCount}</strong>
                    </span>
                    <span>
                      Colours:{' '}
                      <strong className="text-[#231C18]">{batchPreview.colourUpdatesCount}</strong>
                    </span>
                    <span>
                      CAD vectors:{' '}
                      <strong className="text-[#231C18]">{batchPreview.totalPrimitivesSynced}</strong>
                    </span>
                    <span className="text-[#A64E35] font-semibold">
                      Score {batchPreview.baselineScore} → {batchPreview.projectedScore}/100
                      {batchPreview.scoreDelta > 0 ? ` (+${batchPreview.scoreDelta})` : ''}
                    </span>
                  </div>
                </div>

                {batchPreview.affectedCadLayers.length === 0 ? (
                  <div className="text-[11px] text-[#5A625E]">
                    Select at least one Remedy Set and one Target Room above to preview the CAD layers that will be updated.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                    {batchPreview.affectedCadLayers.map((lyr) => (
                      <div
                        key={lyr.layerName}
                        className="p-2.5 bg-white border border-[#DDD2C6] text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#231C18] min-w-0 truncate">
                            <span
                              className="w-2.5 h-2.5 shrink-0 inline-block"
                              style={{ backgroundColor: lyr.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{lyr.layerName}</span>
                          </span>
                          <span className="text-[10px] text-[#A64E35] tabular-nums shrink-0">
                            {lyr.zoneBefore && lyr.zoneBefore !== lyr.zoneAfter
                              ? `${lyr.zoneBefore} → ${lyr.zoneAfter}`
                              : `Zone ${lyr.zoneAfter}`}{' '}
                            · {Math.round(lyr.weightAfter * 100)}%
                          </span>
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#5A625E]">
                          Entities: {lyr.entityCountBefore} → {lyr.entityCountAfter}
                          {lyr.primitivesAdded > 0
                            ? ` · ${lyr.primitivesAdded} vector primitives synced`
                            : ''}
                        </div>
                        <div className="text-[#5A625E] leading-snug">{lyr.action}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Batch Applied Confirmation Receipt */}
              {lastBatchReceipt && (
                <div className="p-4 bg-[#F5EBE4] border border-[#A64E35] flex flex-wrap items-center justify-between gap-3 text-xs text-[#2B211C]">
                  <div className="space-y-1">
                    <div className="font-semibold text-[#A64E35] flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Applied {lastBatchReceipt.appliedSets.length} Remedy Set
                      {lastBatchReceipt.appliedSets.length === 1 ? '' : 's'} Across{' '}
                      {lastBatchReceipt.updatedRoomsCount} Room
                      {lastBatchReceipt.updatedRoomsCount === 1 ? '' : 's'} &amp;{' '}
                      {lastBatchReceipt.updatedCadLayers.length} CAD Layers
                    </div>
                    <div className="font-mono text-[11px] text-[#3B403D] tabular-nums">
                      Synced layers: {lastBatchReceipt.updatedCadLayers.join(', ')} ·{' '}
                      {lastBatchReceipt.totalPrimitivesSynced} vector primitives ·{' '}
                      {lastBatchReceipt.furnitureFixesCount} furniture fixes ·{' '}
                      {lastBatchReceipt.colourUpdatesCount} colour syncs · Score{' '}
                      {lastBatchReceipt.previousScore} → {lastBatchReceipt.newScore}/100 (Projected{' '}
                      {lastBatchReceipt.projectedScore}/100)
                    </div>
                  </div>
                  {onNavigate && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onNavigate('drawing_studio')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] cursor-pointer whitespace-nowrap"
                      >
                        Inspect CAD Layers
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('furniture_planner')}
                        className="px-3 py-1.5 text-xs font-medium bg-white text-[#231C18] border border-[#E0C9BA] hover:bg-[#F7F2EC] cursor-pointer whitespace-nowrap"
                      >
                        View Furniture
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Scope Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            {['all', 'room', 'furniture', 'site', 'building', 'landscape'].map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setScopeFilter(sc)}
                className={`px-3 py-1.5 text-xs capitalize border cursor-pointer whitespace-nowrap ${
                  scopeFilter === sc
                    ? 'bg-[#A64E35] text-white border-[#A64E35]'
                    : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:text-[#231C18]'
                }`}
              >
                {sc === 'all' ? `All Concerns (${analysis.concerns.length})` : sc}
              </button>
            ))}
          </div>

          {filteredConcerns.length === 0 ? (
            <div className="bg-white border border-[#DDD2C6] p-10 text-center">
              <CheckCircle2 className="w-7 h-7 mx-auto text-[#9E533B] mb-2" />
              <div className="font-display text-sm font-semibold text-[#231C18]">
                No Concerns in This Category
              </div>
              <p className="text-xs text-[#5A625E] mt-1">
                All mapped elements in this scope align well with the active Vastu framework.
              </p>
            </div>
          ) : (
            filteredConcerns.map((concern) => {
              const refined = aiRefinedMap[concern.id];
              const options = refined?.options || concern.options;
              const selectedRec = (project.selectedRemedies || []).find(
                (r) => r.concernId === concern.id
              );
              const includedInBatch = !excludedConcernIds.has(concern.id);
              const previewTier = (selectedRec?.optionTier ||
                (batchPreset === 'minimal' ? 1 : batchPreset === 'comprehensive' ? 3 : 2)) as
                | 1
                | 2
                | 3;
              const impactedLayers = getAffectedLayerSpecsForRemedy(concern, previewTier);

              return (
                <div
                  key={concern.id}
                  className="bg-white border border-[#DDD2C6] p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE0D5] pb-4">
                    <div className="max-w-3xl">
                      <div className="text-xs text-[#5A625E] font-mono tabular-nums">
                        <span
                          className={`font-semibold uppercase ${
                            concern.severity === 'critical'
                              ? 'text-[#B42318]'
                              : concern.severity === 'moderate'
                                ? 'text-[#B4690E]'
                                : 'text-[#5A625E]'
                          }`}
                        >
                          {concern.severity}
                        </span>
                        <span className="mx-2 text-[#9E9B90]">·</span>
                        <span>Actual: {concern.actualZone}</span>
                        <span className="mx-2 text-[#9E9B90]">·</span>
                        <span>Ideal: {concern.idealZones.join('/')}</span>
                        <span className="mx-2 text-[#9E9B90]">·</span>
                        <span>{concern.consensusLevel}</span>
                        <span className="mx-2 text-[#9E9B90]">·</span>
                        <span>Confidence {concern.confidencePercent}%</span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#231C18] mt-1">
                        {concern.title}
                      </h3>
                      <p className="text-xs text-[#3F4743] mt-1.5 leading-relaxed">
                        {refined?.explanation || concern.explanation}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5A625E] mt-2">
                        <span>Source: {concern.schoolSource}</span>
                        <span className="text-[#9E9B90]">·</span>
                        <span className="font-mono text-[#A64E35]">
                          CAD Layers: {impactedLayers.map((l) => l.layerName).join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleIncludeConcern(concern.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap ${
                          includedInBatch
                            ? 'bg-[#F5EBE4] text-[#A64E35] border-[#E0C9BA]'
                            : 'bg-[#F7F2EC] text-[#7A817C] border-[#DDD2C6]'
                        }`}
                      >
                        {includedInBatch ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        {includedInBatch ? 'In Batch' : 'Excluded'}
                      </button>
                      <button
                        type="button"
                        disabled={refiningId === concern.id}
                        onClick={() => void refineWithAi(concern)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {refiningId === concern.id
                          ? 'Tailoring with AI...'
                          : 'Tailor 3 Options via AI'}
                      </button>
                    </div>
                  </div>

                  {/* Three Mandatory Remedy Tiers */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {options.map((opt) => {
                      const isChosen = selectedRec?.optionTier === opt.tier;
                      return (
                        <div
                          key={opt.tier}
                          className={`p-4 border flex flex-col justify-between space-y-3.5 transition-colors ${
                            isChosen
                              ? 'bg-[#F5EBE4] border-[#A64E35]'
                              : 'bg-[#F7F2EC] border-[#DDD2C6]'
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono font-semibold text-[#A64E35]">
                                Option {opt.tier} · {opt.tierLabel}
                              </span>
                              {opt.isRecommended && (
                                <span className="font-medium text-[#82652E]">Most Practical</span>
                              )}
                            </div>

                            <h4 className="font-display text-sm font-semibold text-[#231C18] leading-snug">
                              {opt.title}
                            </h4>
                            <p className="text-xs text-[#3F4743] leading-relaxed">
                              {opt.description}
                            </p>

                            <div className="text-[11px] text-[#5A625E] font-mono tabular-nums pt-1 border-t border-[#DDD2C6]">
                              Cost: {opt.costCategory} · Difficulty: {opt.difficulty} · Est. Gain: +
                              {opt.expectedScoreGain} pts
                            </div>
                            <div className="text-[11px] text-[#5A625E]">
                              Classification: <span className="text-[#231C18]">{opt.classification}</span>
                            </div>

                            <div>
                              <div className="text-[11px] font-semibold text-[#231C18] mb-1">
                                Implementation Steps
                              </div>
                              <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#5A625E] leading-snug">
                                {(opt.steps || []).map((st, i) => (
                                  <li key={i}>{st}</li>
                                ))}
                              </ol>
                            </div>

                            <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                              <div className="text-[#9E533B]">
                                Pros: {(opt.advantages || []).join(' · ')}
                              </div>
                              <div className="text-[#7A827E]">
                                Limitations: {(opt.limitations || []).join(' · ')}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <button
                              type="button"
                              disabled={applyingLiveKey === `${concern.id}:${opt.tier}`}
                              onClick={() => void handleApplyLiveFix(concern, opt)}
                              className="w-full py-2 px-3 text-xs font-medium bg-[#A64E35] hover:bg-[#A64E35] text-white border border-[#A64E35] rounded-lg transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                            >
                              <Wand2 className="w-3.5 h-3.5 text-[#DF8565]" />
                              {applyingLiveKey === `${concern.id}:${opt.tier}`
                                ? 'Updating Live Plan...'
                                : `Apply Option ${opt.tier} to Live Plan`}
                            </button>
                            <button
                              type="button"
                              onClick={() => void selectRemedy(concern, opt)}
                              className={`w-full py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer ${
                                isChosen
                                  ? 'bg-[#F5EBE4] text-[#A64E35] border-[#A64E35]'
                                  : 'bg-white text-[#231C18] border-[#DDD2C6] hover:border-[#A64E35]'
                              }`}
                            >
                              {isChosen
                                ? 'In Action Plan (Click to Remove)'
                                : `Bookmark Option ${opt.tier} Only`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {liveFixReceipt?.concernId === concern.id && (
                    <div className="p-3.5 rounded-lg bg-[#F5EBE4] border border-[#B9DBC5] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-[#9E533B] shrink-0 mt-0.5" />
                        <div className="text-[#A64E35] leading-snug">
                          <span className="font-semibold">Live Plan Updated: </span>
                          {liveFixReceipt.summary}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {liveFixReceipt.roomId && onFocusRoom && (
                          <>
                            <button
                              type="button"
                              onClick={() => onFocusRoom(liveFixReceipt.roomId!, 'drawing_studio')}
                              className="px-2.5 py-1 text-[11px] font-medium bg-white text-[#A64E35] border border-[#B9DBC5] hover:border-[#A64E35] rounded-md cursor-pointer whitespace-nowrap"
                            >
                              Inspect in 2D
                            </button>
                            <button
                              type="button"
                              onClick={() => onFocusRoom(liveFixReceipt.roomId!, 'studio_3d')}
                              className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] text-white rounded-md hover:bg-[#A64E35] cursor-pointer whitespace-nowrap"
                            >
                              View in 3D
                            </button>
                          </>
                        )}
                        {preBatchSnapshot && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onUpdateProject(preBatchSnapshot);
                              setPreBatchSnapshot(null);
                              setLiveFixReceipt(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#5A625E] hover:text-[#231C18] border border-[#D8D3C6] bg-white rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Undo
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : activeTab === 'optimiser' ? (
        /* AI VASTU PLAN OPTIMISER */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#DDD2C6] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Optimization Priority Weights
                </h3>
                <p className="text-xs text-[#5A625E]">
                  Tune trade-off priorities (1–10) to generate ranked architectural strategies.
                </p>
              </div>
              <SlidersHorizontal className="w-4 h-4 text-[#9E533B]" />
            </div>

            {(
              [
                ['vastuAlignment', 'Maximum Vastu Alignment'],
                ['minimalConstruction', 'Minimal Construction / Demolition'],
                ['carpetArea', 'Maximum Usable Carpet Area'],
                ['furnitureCirculation', 'Ergonomic Furniture Circulation'],
                ['naturalLighting', 'Natural Daylight Quality'],
                ['ventilation', 'Cross-Ventilation Airflow'],
                ['lowCost', 'Lower Modification Budget'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#231C18]">{label}</span>
                  <span className="font-mono tabular-nums font-semibold text-[#A64E35]">
                    {priorities[key]}/10
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={priorities[key]}
                  onChange={(e) =>
                    setPriorities((p) => ({ ...p, [key]: Number(e.target.value) }))
                  }
                  className="w-full accent-[#A64E35] cursor-pointer"
                />
              </div>
            ))}

            <button
              type="button"
              disabled={optimizing}
              onClick={() => void runPlanOptimiser()}
              className="w-full py-2.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer disabled:opacity-50"
            >
              {optimizing ? 'Synthesizing Trade-Off Strategies...' : 'Run AI Vastu Plan Optimiser'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#DDD2C6] p-6 space-y-4">
            <div className="border-b border-[#EAE0D5] pb-3">
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Ranked Optimization Alternatives &amp; Trade-Off Matrix
              </h3>
            </div>

            {optimizerResult ? (
              <div className="space-y-4">
                <div className="text-xs text-[#A64E35] font-medium">
                  Recommended Strategy: {optimizerResult.recommendedStrategyName}
                </div>
                {optimizerResult.strategies.map((st, idx) => (
                  <div
                    key={idx}
                    className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-display text-sm font-semibold text-[#231C18]">
                        0{idx + 1}. {st.name}
                      </h4>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#A64E35]">
                        Est. Score {st.estimatedVastuScore}/100 · {st.costBand} · {st.timeline}
                      </span>
                    </div>
                    <ul className="list-disc list-inside text-xs text-[#3F4743] space-y-1">
                      {st.keyChanges.map((kc, j) => (
                        <li key={j}>{kc}</li>
                      ))}
                    </ul>
                    <p className="text-xs text-[#5A625E] pt-1 border-t border-[#DDD2C6]">
                      <strong>Trade-Offs:</strong> {st.tradeOffs}
                    </p>
                    {st.daylightAndVentilationImpact && (
                      <p className="text-xs text-[#5A625E]">
                        <strong>Daylight &amp; Ventilation:</strong> {st.daylightAndVentilationImpact}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-[#5A625E]">
                <Wrench className="w-6 h-6 mx-auto mb-2 text-[#9E9B90]" />
                Adjust your architectural priorities on the left and click Run AI Vastu Plan Optimiser to generate three custom strategy alternatives.
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'boq' ? (
        /* PRO REMEDY COST BOQ ESTIMATOR */
        <RemedyBoqEstimatorPanel
          project={project}
          analysis={analysis}
          onUpdateProject={onUpdateProject}
          onSelectRemedyTier={handleSelectRemedyTierFromBoq}
        />
      ) : (
        /* DEDICATED EXECUTION TIMELINE GANTT & DEPENDENCY WORKSTATION */
        <ExecutionTimelineView
          project={project}
          analysis={analysis}
          onUpdateProject={onUpdateProject}
          onJumpToBoq={() => setActiveTab('boq')}
        />
      )}
    </div>
  );
};
