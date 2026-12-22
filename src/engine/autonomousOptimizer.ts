import {
  ProjectAnalysisReport,
  SelectedRemedyRecord,
  VastuProject,
} from '../types/vastu';
import {
  generateThreeFurnitureVariants,
  runCompleteVastuAnalysis,
} from './vastuAnalysisEngine';
import { applyAllRoomFurnitureFixes } from './furnitureAuditEngine';

export interface AutonomousOptimizationResult {
  updates: Partial<VastuProject>;
  remediesAppliedCount: number;
  roomsFurnishedCount: number;
  roomsColouredCount: number;
  previousScore: number;
  newScore: number;
  projectedScore: number;
  summary: string;
}

/**
 * Autonomously optimizes an entire Vastu project in one deterministic pass while strictly respecting
 * user constraints (e.g., preserves structural walls by preferring Tier 1 Minimal when demolition is restricted).
 */
export function buildAutonomousOptimizationPatch(
  project: VastuProject,
  analysis: ProjectAnalysisReport
): AutonomousOptimizationResult {
  const hasStructuralConstraint = (project.constraints || []).some((c) =>
    /wall|demoli|move|structur|rent|cannot|no break/i.test(c)
  );

  // 1. Auto-select optimal remedy tier for every open concern
  const existingMap = new Map(
    (project.selectedRemedies || []).map((r) => [r.concernId, r])
  );
  let remediesAppliedCount = 0;

  for (const concern of analysis.concerns) {
    if (!existingMap.has(concern.id)) {
      const preferredTier: 1 | 2 = hasStructuralConstraint ? 1 : 2;
      const chosen =
        concern.options.find((o) => o.tier === preferredTier) ||
        concern.options.find((o) => o.isRecommended) ||
        concern.options[0];
      const rec: SelectedRemedyRecord = {
        concernId: concern.id,
        optionTier: chosen.tier,
        title: chosen.title,
        appliedAt: new Date().toISOString(),
        expectedScoreGain: chosen.expectedScoreGain,
        notes: 'Applied by Sthapati Autonomous Optimizer',
      };
      existingMap.set(concern.id, rec);
      remediesAppliedCount++;
    }
  }
  const nextRemedies = Array.from(existingMap.values()).slice(0, 60);

  // 2. Auto-apply zone-harmonized wall colours & natural architectural materials
  const nextColourSelections: VastuProject['colourSelections'] = {
    ...(project.colourSelections || {}),
  };
  let roomsColouredCount = 0;

  for (const rAnalysis of analysis.roomAnalyses) {
    const primarySwatch = rAnalysis.colourRecommendation[0];
    const accentSwatch = rAnalysis.colourRecommendation[1] || primarySwatch;
    const material = rAnalysis.materialRecommendation[0] || 'Honed Natural Limestone';
    if (primarySwatch) {
      if (!nextColourSelections[rAnalysis.roomId]) {
        roomsColouredCount++;
      }
      nextColourSelections[rAnalysis.roomId] = {
        wallHex: primarySwatch.hex,
        accentHex: accentSwatch?.hex || '#9A7B3E',
        material,
      };
    }
  }

  // 3. Auto-populate empty rooms OR preserve & Vastu-fix uploaded existing furniture blocks
  let roomsFurnishedCount = 0;
  const nextFloors = project.floors.map((floor) => ({
    ...floor,
    rooms: floor.rooms.map((room) => {
      const colourPick = nextColourSelections[room.id];
      const hasExisting = (room.furniture || []).length > 0;
      const hasDetectedOrManual = (room.furniture || []).some(
        (b) => b.source === 'detected_existing' || b.source === 'manual' || b.manualLocked
      );

      if (hasDetectedOrManual) {
        // Strictly preserve user-dragged and detected furniture coordinates; only refresh colours/materials
        return {
          ...room,
          wallColourHex: colourPick?.wallHex || room.wallColourHex,
          floorMaterial: colourPick?.material || room.floorMaterial,
        };
      }

      if (hasExisting) {
        const fixedRoom = applyAllRoomFurnitureFixes(room, project.northAngleDeg);
        return {
          ...fixedRoom,
          wallColourHex: colourPick?.wallHex || room.wallColourHex,
          floorMaterial: colourPick?.material || room.floorMaterial,
        };
      }

      const furniture = generateThreeFurnitureVariants(room, project.northAngleDeg).vastu_priority;
      if (furniture.length > 0) {
        roomsFurnishedCount++;
      }
      return {
        ...room,
        wallColourHex: colourPick?.wallHex || room.wallColourHex,
        floorMaterial: colourPick?.material || room.floorMaterial,
        furniture,
        activeFurnitureVariant: 'vastu_priority' as const,
      };
    }),
  }));

  const updates: Partial<VastuProject> = {
    selectedRemedies: nextRemedies,
    colourSelections: nextColourSelections,
    floors: nextFloors,
    northConfirmed: true,
    status: project.status === 'draft' ? 'analyzed' : project.status,
  };

  const previewReport = runCompleteVastuAnalysis({ ...project, ...updates });

  return {
    updates,
    remediesAppliedCount,
    roomsFurnishedCount,
    roomsColouredCount,
    previousScore: analysis.overallScore,
    newScore: previewReport.overallScore,
    projectedScore: previewReport.projectedScoreWithRemedies,
    summary: `Autonomous optimization complete: applied ${remediesAppliedCount} constraint-safe remedies, harmonized ${roomsColouredCount} room palettes, and generated Vastu furniture for ${roomsFurnishedCount} rooms (Score ${analysis.overallScore} → ${previewReport.projectedScoreWithRemedies}/100 projected).`,
  };
}
