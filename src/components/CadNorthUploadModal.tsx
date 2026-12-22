import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { FURNITURE_LIBRARY, ROOM_RULES } from '../data/vastuKnowledge';
import { deriveAutoHydrationFromPlan } from '../engine/architecturalIntelligenceEngine';
import {
  inferRoomTypeFromLabel,
  normalizeAngle,
  parseSvgFloorPlan,
  SAMPLE_ARCHITECTURAL_SVG,
} from '../engine/geometryEngine';
import {
  CadPreparedAst,
  CadRawDocument,
  CadRecognitionResult,
  CadSolveOptions,
  parseDwgDocWithRecognition,
  parseDxfWithRecognition,
  solveCadAst,
} from '../engine/cadRecognitionEngine';
import { buildSampleArchitecturalBinaryDwg } from '../engine/sampleBinaryDwg';
import {
  hydrateSkpStructuralAndFurniture,
  parse3dModelToFloorPlan,
  parseIfcFloorPlan,
} from '../engine/bim3dPlanParser';
import { CadLayerMapperPanel } from './CadLayerMapperPanel';
import { getTaskProviderPreference } from '../lib/aiRouting';
import {
  rasterizeDataUrlToImage,
  renderPdfFloorPlanPage,
} from '../engine/pdfCanvasRenderer';
import { generateThreeFurnitureVariants } from '../engine/vastuAnalysisEngine';
import { auditRoomFurniture, clampBlockInsideRoom } from '../engine/furnitureAuditEngine';
import {
  CadDetectedColumnOverlay,
  CadDetectedFurnitureOverlay,
  CadDetectedOpeningOverlay,
  CadDetectedWallOverlay,
  CadExtractionDiagnostics,
  CadLayerConfig,
  CadLayerRole,
  CadOpeningTagOverride,
  CadSheetRegion,
  CadUnitSystem,
  CadVectorPrimitive,
  CadWallClass,
  CadWallThicknessPreset,
  Direction8,
  FloorPlan,
  FurnitureBlock,
  InferredPlanHydration,
  Point2D,
  PropertyCategory,
  RoomEntity,
  SkpModelMetadata,
  StructuralColumnEntity,
  StructuralShaftEntity,
  StructuralWallEntity,
} from '../types/vastu';

export interface StagedFloorCluster {
  label: string;
  floorIndex: number;
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
  selected: boolean;
}

export interface CadUploadApplyPayload {
  fileName: string;
  drawingFormat: FloorPlan['drawingFormat'];
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
  additionalFloors?: Array<{
    label: string;
    floorIndex: number;
    widthFt: number;
    heightFt: number;
    rooms: RoomEntity[];
  }>;
  unitSystem?: CadUnitSystem;
  skpMetadata?: SkpModelMetadata;
  hydration?: InferredPlanHydration;
  hydrateOptions?: {
    site: boolean;
    building: boolean;
    colours: boolean;
    landscape: boolean;
  };
  northAngleDeg: number;
  northConfirmed: boolean;
  northMarker: { x: number; y: number; source: 'detected' | 'manual' };
  rasterPreviewDataUrl?: string;
  cadLayerSummary?: string[];
  cadLayers?: CadLayerConfig[];
  cadVectorPrimitives?: CadVectorPrimitive[];
  cadDiagnostics?: CadExtractionDiagnostics;
  wallThicknessSummary?: {
    exteriorIn?: number;
    interiorIn?: number;
    sampleCount: number;
    summary: string;
  };
  summary: string;
  navigateTo?: 'drawing_studio' | 'reports' | 'furniture_planner';
  applyMode?: 'update_current' | 'create_new';
  detectedFurnitureCount?: number;
  walls?: StructuralWallEntity[];
  columns?: StructuralColumnEntity[];
  shafts?: StructuralShaftEntity[];
}

interface CadNorthUploadModalProps {
  open: boolean;
  currentNorthAngleDeg: number;
  propertyCategory: PropertyCategory;
  existingRooms: RoomEntity[];
  existingWidthFt: number;
  existingHeightFt: number;
  onClose: () => void;
  onApply: (payload: CadUploadApplyPayload) => Promise<void>;
}

interface StagedDrawing {
  fileName: string;
  drawingFormat: FloorPlan['drawingFormat'];
  widthFt: number;
  heightFt: number;
  rooms: RoomEntity[];
  extractedFloors?: StagedFloorCluster[];
  unitSystem?: CadUnitSystem;
  unitDetectionNote?: string;
  blockNames?: string[];
  doorArcsDetected?: number;
  windowSegmentsDetected?: number;
  detectedFurnitureCount?: number;
  wallThicknessSummary?: {
    exteriorIn?: number;
    interiorIn?: number;
    partitionIn?: number;
    exteriorCount?: number;
    interiorCount?: number;
    interior6Count?: number;
    partitionCount?: number;
    preset?: CadWallThicknessPreset;
    sampleCount: number;
    summary: string;
  };
  visionCrossChecked?: boolean;
  skpMetadata?: SkpModelMetadata;
  hydration?: InferredPlanHydration;
  extractedTextHints?: string[];
  previewDataUrl?: string;
  previewBase64?: string;
  previewMimeType?: string;
  detectedVersion?: string;
  layerNames?: string[];
  cadLayers?: CadLayerConfig[];
  cadVectorPrimitives?: CadVectorPrimitive[];
  entityCount?: number;
  pdfPageCount?: number;
  pdfPageNumber?: number;
  rawPdfBuffer?: ArrayBuffer;
  rawTextAnnotations?: Array<{ text: string; xNorm?: number; yNorm?: number }>;
  parserSource?: CadExtractionDiagnostics['parserSource'];
  needsAiTrace?: boolean;
  northDetected: boolean;
  northDetectionDetail: string;
  summary: string;
  cadAst?: CadPreparedAst;
  sheetRegions?: CadSheetRegion[];
  detectedWalls?: CadDetectedWallOverlay[];
  detectedColumns?: CadDetectedColumnOverlay[];
  detectedOpenings?: CadDetectedOpeningOverlay[];
  detectedFurniture?: CadDetectedFurnitureOverlay[];
  structuralWalls?: StructuralWallEntity[];
  structuralColumns?: StructuralColumnEntity[];
  structuralShafts?: StructuralShaftEntity[];
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export const CadNorthUploadModal: React.FC<CadNorthUploadModalProps> = ({
  open,
  currentNorthAngleDeg,
  propertyCategory,
  existingRooms,
  existingWidthFt,
  existingHeightFt,
  onClose,
  onApply,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('Parsing drawing...');
  const [extractingAi, setExtractingAi] = useState(false);
  const [applying, setApplying] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showRoomOverlays, setShowRoomOverlays] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staged, setStaged] = useState<StagedDrawing | null>(null);

  const [northAngleDeg, setNorthAngleDeg] = useState<number>(currentNorthAngleDeg);
  const [markerPos, setMarkerPos] = useState<Point2D>({ x: 40, y: 8 });
  const [markerSource, setMarkerSource] = useState<'detected' | 'manual'>('manual');
  const [aimStep, setAimStep] = useState<'idle' | 'placing_anchor' | 'aiming_tip'>('placing_anchor');
  const [applyMode, setApplyMode] = useState<'update_current' | 'create_new'>('update_current');
  const [workbenchTab, setWorkbenchTab] = useState<'canvas' | 'mapper' | 'rooms' | 'hydrate'>('canvas');
  const [cadSolveOptions, setCadSolveOptions] = useState<CadSolveOptions>({});
  const [overlayToggles, setOverlayToggles] = useState({
    walls: true,
    columns: true,
    doors: true,
    windows: true,
    furniture: true,
  });
  const [hydrateOptions, setHydrateOptions] = useState({
    site: true,
    building: true,
    colours: true,
    landscape: true,
  });

  // Reset modal staging cleanly whenever the modal closes so every upload starts fresh
  useEffect(() => {
    if (!open) {
      setStaged(null);
      setError(null);
      setLoading(false);
      setExtractingAi(false);
      setApplying(false);
      setAimStep('placing_anchor');
      setWorkbenchTab('canvas');
      setCadSolveOptions({});
    } else {
      setNorthAngleDeg(currentNorthAngleDeg);
    }
  }, [open, currentNorthAngleDeg]);

  const stagedFurnitureStats = useMemo(() => {
    if (!staged) return { detected: 0, total: 0, fixesNeeded: 0 };
    let detected = 0;
    let total = 0;
    let fixesNeeded = 0;
    for (const r of staged.rooms) {
      total += r.furniture?.length || 0;
      detected += (r.furniture || []).filter((b) => b.source === 'detected_existing').length;
      const audits = auditRoomFurniture(r, northAngleDeg);
      fixesNeeded += audits.filter((a) => a.severity !== 'optimal').length;
    }
    return { detected, total, fixesNeeded };
  }, [staged, northAngleDeg]);

  const hydrationPreview = useMemo(() => {
    if (!staged) return null;
    const tempFloors: FloorPlan[] = [
      {
        id: 'preview_fl_0',
        floorIndex: 0,
        label: 'Ground Floor',
        widthFt: staged.widthFt,
        heightFt: staged.heightFt,
        drawingFormat: staged.drawingFormat,
        rooms: staged.rooms,
      },
      ...(staged.extractedFloors || [])
        .filter((f) => f.selected && f.floorIndex > 0)
        .map((f, idx) => ({
          id: `preview_fl_${idx + 1}`,
          floorIndex: idx + 1,
          label: f.label,
          widthFt: f.widthFt,
          heightFt: f.heightFt,
          drawingFormat: staged.drawingFormat,
          rooms: f.rooms,
        })),
    ];
    return deriveAutoHydrationFromPlan(tempFloors, northAngleDeg, staged.hydration);
  }, [staged, northAngleDeg]);

  if (!open) return null;

  const enrichRoomsWithFurniture = (rooms: RoomEntity[], angle: number): RoomEntity[] =>
    rooms.map((r) => {
      // NEVER overwrite detected existing furniture extracted from an uploaded furnished plan!
      if ((r.furniture || []).some((b) => b.source === 'detected_existing')) {
        return r;
      }
      if ((r.furniture || []).length > 0) {
        return r;
      }
      return {
        ...r,
        furniture: generateThreeFurnitureVariants(r, angle).balanced,
        activeFurnitureVariant: 'balanced' as const,
      };
    });

  const parseAiRoomsList = (
    rawList: unknown,
    wFt: number,
    hFt: number,
    angle: number,
    idPrefix: string
  ): { rooms: RoomEntity[]; detectedFurnCount: number } => {
    const VALID_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
    let totalDetectedExistingFurniture = 0;
    const rooms: RoomEntity[] = (Array.isArray(rawList) ? rawList : []).map(
      (r: Record<string, unknown>, idx: number) => {
        const rawWinWalls = Array.isArray(r.windowWalls)
          ? (r.windowWalls as unknown[])
              .map((w) => String(w).toUpperCase())
              .filter((w): w is 'N' | 'E' | 'S' | 'W' => ['N', 'E', 'S', 'W'].includes(w))
          : [];
        const rawX = Math.max(0, Math.min(Math.max(0, wFt - 4), ((Number(r.xPct) || 0) / 100) * wFt));
        const rawY = Math.max(0, Math.min(Math.max(0, hFt - 4), ((Number(r.yPct) || 0) / 100) * hFt));
        const maxAvailW = Math.max(4, wFt - rawX);
        const maxAvailH = Math.max(4, hFt - rawY);
        const clampedW = Math.max(4, Math.min(maxAvailW, ((Number(r.wPct) || 20) / 100) * wFt));
        const clampedH = Math.max(4, Math.min(maxAvailH, ((Number(r.hPct) || 20) / 100) * hFt));
        const inferredPerimeterWindows: ('N' | 'E' | 'S' | 'W')[] = [];
        if (rawY <= 1.5) inferredPerimeterWindows.push('N');
        if (rawX + clampedW >= wFt - 1.5) inferredPerimeterWindows.push('E');
        if (rawY + clampedH >= hFt - 1.5) inferredPerimeterWindows.push('S');
        if (rawX <= 1.5) inferredPerimeterWindows.push('W');

        const entity: RoomEntity = {
          id: `${idPrefix}_${Date.now()}_${idx}`,
          name: String(r.name || `Space ${idx + 1}`).slice(0, 48),
          roomType: ROOM_RULES[String(r.roomType)] ? String(r.roomType) : inferRoomTypeFromLabel(String(r.name || '')),
          x: Number(rawX.toFixed(1)),
          y: Number(rawY.toFixed(1)),
          width: Number(clampedW.toFixed(1)),
          height: Number(clampedH.toFixed(1)),
          doorWall: (['N', 'E', 'S', 'W'].includes(String(r.doorWall))
            ? String(r.doorWall)
            : 'N') as 'N' | 'E' | 'S' | 'W',
          windowWalls: rawWinWalls.length > 0 ? rawWinWalls : inferredPerimeterWindows,
          confidencePct: typeof r.confidencePct === 'number' ? Math.max(40, Math.min(99, Math.round(r.confidencePct))) : 88,
          detectionEvidence: r.detectionEvidence ? String(r.detectionEvidence).slice(0, 90) : 'AI Floorplan Intelligence',
          furniture: [],
        };

        const rawFurn = Array.isArray(r.existingFurniture)
          ? (r.existingFurniture as Record<string, unknown>[])
          : [];

        if (rawFurn.length > 0) {
          const parsedFurniture: FurnitureBlock[] = rawFurn.slice(0, 16).map((f, fIdx) => {
            const catId = String(f.catalogId || 'sofa_3seat');
            const libMatch =
              FURNITURE_LIBRARY.find((item) => item.id === catId) ||
              FURNITURE_LIBRARY.find((item) =>
                String(f.name || '')
                  .toLowerCase()
                  .includes(item.category)
              ) ||
              FURNITURE_LIBRARY[0];

            const hasWPct = Number(f.wPct) > 0;
            const hasHPct = Number(f.hPct) > 0;
            const rawW = hasWPct
              ? Math.max(0.5, Number(((Number(f.wPct) / 100) * entity.width).toFixed(2)))
              : libMatch.widthFt;
            const rawD = hasHPct
              ? Math.max(0.5, Number(((Number(f.hPct) / 100) * entity.height).toFixed(2)))
              : libMatch.depthFt;
            const rawX = Number((((Number(f.xPct) || 10) / 100) * entity.width).toFixed(2));
            const rawY = Number((((Number(f.yPct) || 10) / 100) * entity.height).toFixed(2));
            const clamped = clampBlockInsideRoom(entity, rawX, rawY, rawW, rawD);

            const dirStr = String(f.facingDirection || '').toUpperCase();
            const facingDirection = VALID_DIRS.includes(dirStr as (typeof VALID_DIRS)[number])
              ? (dirStr as Direction8)
              : undefined;

            const rotationDeg =
              facingDirection === 'E'
                ? 90
                : facingDirection === 'S'
                  ? 180
                  : facingDirection === 'W'
                    ? 270
                    : 0;

            if (libMatch.id.includes('bed') && facingDirection) {
              entity.bedHeadDirection = facingDirection;
            }
            if ((libMatch.id === 'kitchen_hob' || libMatch.id === 'comm_cookline') && facingDirection) {
              entity.cookingFacingDirection = facingDirection;
            }

            return {
              id: `det_furn_${Date.now()}_${idx}_${fIdx}`,
              catalogId: libMatch.id,
              name: String(f.name || libMatch.name).slice(0, 44),
              category: libMatch.category,
              x: clamped.x,
              y: clamped.y,
              width: clamped.width,
              depth: clamped.depth,
              rotationDeg,
              facingDirection,
              clearanceOk: true,
              vastuNote: `Detected directly from uploaded drawing${
                facingDirection ? ` (facing/head ${facingDirection})` : ''
              }.`,
              source: 'detected_existing',
              originalSnapshot: {
                x: clamped.x,
                y: clamped.y,
                width: clamped.width,
                depth: clamped.depth,
                rotationDeg,
                facingDirection,
              },
            };
          });
          totalDetectedExistingFurniture += parsedFurniture.length;
          entity.furniture = parsedFurniture;
        } else {
          entity.furniture = generateThreeFurnitureVariants(entity, angle).balanced;
          entity.activeFurnitureVariant = 'balanced';
        }
        return entity;
      }
    );
    return { rooms, detectedFurnCount: totalDetectedExistingFurniture };
  };

  const extractHydrationFromAiPayload = (data: Record<string, unknown>): InferredPlanHydration => {
    const validCats: PropertyCategory[] = ['residential', 'multi_storey', 'commercial', 'hospitality', 'institutional'];
    const detCat = validCats.includes(String(data.detectedCategory) as PropertyCategory)
      ? (String(data.detectedCategory) as PropertyCategory)
      : undefined;
    const validUnits: CadUnitSystem[] = ['ft', 'in', 'm', 'cm', 'mm'];
    const detUnit = validUnits.includes(String(data.detectedUnitSystem) as CadUnitSystem)
      ? (String(data.detectedUnitSystem) as CadUnitSystem)
      : undefined;

    return {
      detectedCategory: detCat,
      detectedPropertyType: data.detectedPropertyType ? String(data.detectedPropertyType) : undefined,
      detectedUnitSystem: detUnit,
      inferredSiteData:
        data.inferredSiteData && typeof data.inferredSiteData === 'object'
          ? (data.inferredSiteData as InferredPlanHydration['inferredSiteData'])
          : undefined,
      inferredBuildingData:
        data.inferredBuildingData && typeof data.inferredBuildingData === 'object'
          ? (data.inferredBuildingData as InferredPlanHydration['inferredBuildingData'])
          : undefined,
      inferredLandscapeFeatures: Array.isArray(data.inferredLandscapeFeatures)
        ? (data.inferredLandscapeFeatures as InferredPlanHydration['inferredLandscapeFeatures'])
        : undefined,
    };
  };

  const runAiRoomExtraction = async (params: {
    base64Payload?: string;
    mimeType?: string;
    fileName: string;
    drawingFormat: FloorPlan['drawingFormat'];
    previewDataUrl?: string;
    detectedVersion?: string;
    layerNames?: string[];
    blockNames?: string[];
    unitSystem?: CadUnitSystem;
    unitDetectionNote?: string;
    doorArcsDetected?: number;
    windowSegmentsDetected?: number;
    detectedFurnitureCount?: number;
    wallThicknessSummary?: StagedDrawing['wallThicknessSummary'];
    extractedFloors?: StagedFloorCluster[];
    skpMetadata?: SkpModelMetadata;
    cadLayers?: CadLayerConfig[];
    cadVectorPrimitives?: CadVectorPrimitive[];
    entityCount?: number;
    pdfPageCount?: number;
    pdfPageNumber?: number;
    rawPdfBuffer?: ArrayBuffer;
    fallbackWidthFt?: number;
    fallbackHeightFt?: number;
    fallbackRooms?: RoomEntity[];
    existingParsedRooms?: RoomEntity[];
    mergeMode?: 'replace' | 'cross_check';
    textHints?: string[];
    rawTextAnnotations?: Array<{ text: string; xNorm?: number; yNorm?: number }>;
    cadAst?: CadPreparedAst;
    sheetRegions?: CadSheetRegion[];
    detectedWalls?: CadDetectedWallOverlay[];
    detectedOpenings?: CadDetectedOpeningOverlay[];
    detectedFurniture?: CadDetectedFurnitureOverlay[];
  }) => {
    const resp = await fetch('/api/vastu/interpret-drawing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: params.base64Payload,
        mimeType: params.mimeType,
        fileName: params.fileName,
        propertyCategory,
        textHints: params.textHints,
        layerHints: params.layerNames,
        drawingFormat: params.drawingFormat,
        preferredProvider: getTaskProviderPreference('visionCad'),
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || 'Drawing recognition failed.');
    }

    const isCrossCheck =
      params.mergeMode === 'cross_check' &&
      Array.isArray(params.existingParsedRooms) &&
      params.existingParsedRooms.length > 0;

    // In CAD cross-check mode, trust calibrated CAD envelope dimensions over rough visual estimates
    const wFt = isCrossCheck && params.fallbackWidthFt
      ? params.fallbackWidthFt
      : Math.max(
          16,
          Math.min(240, Number(data.widthFt) || params.fallbackWidthFt || existingWidthFt || 48)
        );
    const hFt = isCrossCheck && params.fallbackHeightFt
      ? params.fallbackHeightFt
      : Math.max(
          16,
          Math.min(240, Number(data.heightFt) || params.fallbackHeightFt || existingHeightFt || 38)
        );
    const detectedNorth = Boolean(data.northDetected);
    const angle = detectedNorth
      ? normalizeAngle(Math.round(Number(data.northAngleDeg) || 0))
      : currentNorthAngleDeg;

    const primaryParsed = parseAiRoomsList(data.rooms, wFt, hFt, angle, 'ai_room');
    const extractedFloors: StagedFloorCluster[] = params.extractedFloors ? [...params.extractedFloors] : [];
    if (extractedFloors.length < 2 && Array.isArray(data.floors) && data.floors.length >= 2) {
      data.floors.forEach((fl: Record<string, unknown>, fIdx: number) => {
        const fw = Math.max(16, Math.min(240, Number(fl.widthFt) || wFt));
        const fh = Math.max(16, Math.min(240, Number(fl.heightFt) || hFt));
        const flRooms = parseAiRoomsList(fl.rooms, fw, fh, angle, `ai_fl${fIdx}`).rooms;
        if (flRooms.length > 0) {
          extractedFloors.push({
            label: String(fl.label || (fIdx === 0 ? 'Ground Floor' : `Floor ${fIdx}`)),
            floorIndex: typeof fl.floorIndex === 'number' ? fl.floorIndex : fIdx,
            widthFt: fw,
            heightFt: fh,
            rooms: flRooms,
            selected: true,
          });
        }
      });
    }

    const hydration = extractHydrationFromAiPayload(data);

    let finalRooms: RoomEntity[];
    let crossCheckNote = '';

    if (isCrossCheck && params.existingParsedRooms) {
      // Non-destructively cross-check CAD vector rooms with AI Vision recognition:
      // 1. Keep exact CAD polygons & detected_existing furniture.
      // 2. Upgrade generic "Zone N" labels and roomTypes where an AI room overlaps.
      // 3. Append non-overlapping rooms that AI Vision spotted (e.g. open-plan living/dining without closed wall loops).
      const usedAiIds = new Set<string>();
      let relabeledCount = 0;

      const mergedCadRooms = params.existingParsedRooms.map((cadRoom) => {
        const cadCx = cadRoom.x + cadRoom.width / 2;
        const cadCy = cadRoom.y + cadRoom.height / 2;
        const cadArea = Math.max(1, cadRoom.width * cadRoom.height);

        let bestMatch: RoomEntity | null = null;
        let bestOverlap = 0;
        for (const aiRoom of primaryParsed.rooms) {
          if (usedAiIds.has(aiRoom.id)) continue;
          const ix1 = Math.max(cadRoom.x, aiRoom.x);
          const iy1 = Math.max(cadRoom.y, aiRoom.y);
          const ix2 = Math.min(cadRoom.x + cadRoom.width, aiRoom.x + aiRoom.width);
          const iy2 = Math.min(cadRoom.y + cadRoom.height, aiRoom.y + aiRoom.height);
          const inter = ix2 > ix1 && iy2 > iy1 ? (ix2 - ix1) * (iy2 - iy1) : 0;
          const aiArea = Math.max(1, aiRoom.width * aiRoom.height);
          const iou = inter / Math.max(1, Math.min(cadArea, aiArea));
          const aiCx = aiRoom.x + aiRoom.width / 2;
          const aiCy = aiRoom.y + aiRoom.height / 2;
          const dist = Math.hypot(cadCx - aiCx, cadCy - aiCy);
          const score = iou > 0.2 ? iou : dist < Math.min(cadRoom.width, cadRoom.height) * 0.5 ? 0.25 : 0;
          if (score > bestOverlap) {
            bestOverlap = score;
            bestMatch = aiRoom;
          }
        }

        if (!bestMatch) return cadRoom;
        usedAiIds.add(bestMatch.id);

        const isGenericCadName = /^(zone|room|space)\s*\d*$/i.test(cadRoom.name.trim());
        const nextName = isGenericCadName ? bestMatch.name : cadRoom.name;
        const nextType = isGenericCadName ? bestMatch.roomType : cadRoom.roomType;
        if (isGenericCadName && nextName !== cadRoom.name) {
          relabeledCount++;
        }

        const hasExistingFurn = (cadRoom.furniture || []).some((b) => b.source === 'detected_existing');
        const nextFurn = hasExistingFurn
          ? cadRoom.furniture
          : (bestMatch.furniture || []).some((b) => b.source === 'detected_existing')
            ? bestMatch.furniture.map((b) => {
                const clamped = clampBlockInsideRoom(cadRoom, b.x, b.y, b.width, b.depth);
                return { ...b, x: clamped.x, y: clamped.y, width: clamped.width, depth: clamped.depth };
              })
            : cadRoom.furniture;

        return {
          ...cadRoom,
          name: nextName,
          roomType: nextType,
          confidencePct: Math.min(98, Math.max(cadRoom.confidencePct ?? 88, 92)),
          detectionEvidence: `${cadRoom.detectionEvidence ? `${cadRoom.detectionEvidence} · ` : ''}AI Vision verified (${bestMatch.name})`,
          furniture: nextFurn,
        };
      });

      const supplementalAiRooms = primaryParsed.rooms.filter((aiRoom) => {
        if (usedAiIds.has(aiRoom.id)) return false;
        const aiArea = Math.max(1, aiRoom.width * aiRoom.height);
        const overlapsExisting = mergedCadRooms.some((cadRoom) => {
          const ix1 = Math.max(cadRoom.x, aiRoom.x);
          const iy1 = Math.max(cadRoom.y, aiRoom.y);
          const ix2 = Math.min(cadRoom.x + cadRoom.width, aiRoom.x + aiRoom.width);
          const iy2 = Math.min(cadRoom.y + cadRoom.height, aiRoom.y + aiRoom.height);
          const inter = ix2 > ix1 && iy2 > iy1 ? (ix2 - ix1) * (iy2 - iy1) : 0;
          return inter / aiArea > 0.42;
        });
        return !overlapsExisting;
      });

      finalRooms = [...mergedCadRooms, ...supplementalAiRooms];
      crossCheckNote = ` AI Vision Cross-Check verified ${mergedCadRooms.length} CAD polygons (${relabeledCount} relabeled, +${supplementalAiRooms.length} open-plan zone(s) added).`;
    } else {
      finalRooms =
        primaryParsed.rooms.length > 0
          ? primaryParsed.rooms
          : extractedFloors[0]?.rooms.length
            ? extractedFloors[0].rooms
            : params.fallbackRooms && params.fallbackRooms.length > 0
              ? params.fallbackRooms
              : [];
    }

    const totalDetFurn = finalRooms.reduce(
      (sum, r) => sum + (r.furniture || []).filter((b) => b.source === 'detected_existing').length,
      0
    );

    const furnitureDetailNote =
      totalDetFurn > 0
        ? ` Detected ${totalDetFurn} existing furniture items directly from your plan.`
        : ' Auto-generated True-North Vastu furniture layouts for all mapped spaces.';

    setStaged({
      fileName: params.fileName,
      drawingFormat: params.drawingFormat,
      widthFt: wFt,
      heightFt: hFt,
      rooms: finalRooms,
      extractedFloors: extractedFloors.length >= 2 ? extractedFloors : undefined,
      unitSystem: hydration.detectedUnitSystem || params.unitSystem || 'ft',
      unitDetectionNote: params.unitDetectionNote,
      blockNames: params.blockNames,
      doorArcsDetected: params.doorArcsDetected,
      windowSegmentsDetected: params.windowSegmentsDetected,
      detectedFurnitureCount: totalDetFurn || params.detectedFurnitureCount,
      wallThicknessSummary: params.wallThicknessSummary,
      visionCrossChecked: true,
      skpMetadata: params.skpMetadata,
      hydration,
      extractedTextHints: params.textHints,
      previewDataUrl: params.previewDataUrl,
      previewBase64: params.base64Payload,
      previewMimeType: params.mimeType,
      detectedVersion: params.detectedVersion,
      layerNames: params.layerNames,
      cadLayers: params.cadLayers,
      cadVectorPrimitives: params.cadVectorPrimitives,
      entityCount: params.entityCount,
      pdfPageCount: params.pdfPageCount,
      pdfPageNumber: params.pdfPageNumber,
      rawPdfBuffer: params.rawPdfBuffer,
      rawTextAnnotations: params.rawTextAnnotations,
      parserSource: isCrossCheck
        ? params.drawingFormat === 'dwg'
          ? 'libredwg_wasm'
          : params.drawingFormat === 'dxf'
            ? 'dxf_parser'
            : 'svg_dom'
        : primaryParsed.rooms.length > 0
          ? 'ai_floorplan_intelligence'
          : params.drawingFormat === 'pdf'
            ? 'pdfjs_canvas'
            : params.drawingFormat === 'dxf'
              ? 'dxf_parser'
              : params.drawingFormat === 'dwg'
                ? 'libredwg_wasm'
                : params.drawingFormat === 'skp'
                  ? 'skp_inspector'
                  : 'svg_dom',
      cadAst: params.cadAst,
      sheetRegions: params.sheetRegions,
      detectedWalls: params.detectedWalls,
      detectedOpenings: params.detectedOpenings,
      detectedFurniture: params.detectedFurniture,
      needsAiTrace: primaryParsed.rooms.length === 0 && finalRooms.length === 0,
      northDetected: detectedNorth,
      northDetectionDetail: detectedNorth
        ? `Detected North arrow at ${angle}° in ${params.fileName}. Click the plan to fine-tune.`
        : 'Click Step 1 (anchor) and Step 2 (North tip) directly on your plan to lock True North.',
      summary: `${
        isCrossCheck
          ? `CAD vector geometry (${finalRooms.length} rooms)${crossCheckNote}`
          : data.summary || `Analyzed ${params.fileName} and mapped ${finalRooms.length} architectural spaces.`
      }${furnitureDetailNote}`,
    });
    setNorthAngleDeg(angle);
    setMarkerPos({ x: Math.max(4, wFt - 6), y: 6 });
    setMarkerSource(detectedNorth ? 'detected' : 'manual');
    setAimStep('placing_anchor');
  };

  const processSvgText = async (svgText: string, fileName: string) => {
    const parsed = parseSvgFloorPlan(svgText, fileName);
    const angle = parsed.northDetected ? parsed.detectedNorthAngle : currentNorthAngleDeg;
    const enrichedRooms = enrichRoomsWithFurniture(parsed.rooms, angle);

    let rasterPreview = parsed.svgPreviewDataUrl;
    let rasterBase64: string | undefined;
    let rasterMime: string | undefined;

    if (parsed.svgPreviewDataUrl) {
      try {
        const rast = await rasterizeDataUrlToImage(parsed.svgPreviewDataUrl, 1400);
        rasterBase64 = rast.base64;
        rasterMime = rast.mimeType;
        // If raw SVG is very large, keep crisp PNG/JPEG raster for reliable storage
        if (parsed.svgPreviewDataUrl.length > 520_000) {
          rasterPreview = rast.dataUrl;
        }
      } catch {
        // Keep original sanitized SVG data URL
      }
    }

    const extractedFloorClusters: StagedFloorCluster[] | undefined =
      parsed.extractedFloors.length >= 2
        ? parsed.extractedFloors.map((fl) => ({
            ...fl,
            rooms: enrichRoomsWithFurniture(fl.rooms, angle),
            selected: true,
          }))
        : undefined;

    // If open-line SVG had zero detected rooms, automatically trace rooms via Gemini Vision over the real SVG image
    if (enrichedRooms.length === 0 && rasterBase64 && rasterMime) {
      setLoadingLabel(`Tracing rooms directly over your vector SVG (${fileName})...`);
      await runAiRoomExtraction({
        base64Payload: rasterBase64,
        mimeType: rasterMime,
        fileName,
        drawingFormat: 'svg',
        previewDataUrl: rasterPreview,
        layerNames: parsed.layerNames,
        cadLayers: parsed.cadLayers,
        cadVectorPrimitives: parsed.cadVectorPrimitives,
        entityCount: parsed.entityCount,
        unitSystem: parsed.unitSystem,
        unitDetectionNote: parsed.unitDetectionNote,
        doorArcsDetected: parsed.doorArcsDetected,
        windowSegmentsDetected: parsed.windowSegmentsDetected,
        detectedFurnitureCount: parsed.detectedFurnitureCount,
        wallThicknessSummary: parsed.wallThicknessSummary,
        fallbackWidthFt: parsed.widthFt,
        fallbackHeightFt: parsed.heightFt,
      });
      return;
    }

    setStaged({
      fileName,
      drawingFormat: 'svg',
      widthFt: parsed.widthFt,
      heightFt: parsed.heightFt,
      rooms: enrichedRooms,
      extractedFloors: extractedFloorClusters,
      unitSystem: parsed.unitSystem,
      unitDetectionNote: parsed.unitDetectionNote,
      layerNames: parsed.layerNames,
      cadLayers: parsed.cadLayers,
      cadVectorPrimitives: parsed.cadVectorPrimitives,
      entityCount: parsed.entityCount,
      doorArcsDetected: parsed.doorArcsDetected,
      windowSegmentsDetected: parsed.windowSegmentsDetected,
      detectedFurnitureCount: parsed.detectedFurnitureCount,
      wallThicknessSummary: parsed.wallThicknessSummary,
      parserSource: 'svg_dom',
      previewDataUrl: rasterPreview,
      previewBase64: rasterBase64,
      previewMimeType: rasterMime,
      needsAiTrace: parsed.needsAiTrace,
      northDetected: parsed.northDetected,
      northDetectionDetail: parsed.northDetectionDetail,
      structuralWalls: parsed.structuralWalls,
      structuralColumns: parsed.structuralColumns,
      structuralShafts: parsed.structuralShafts,
      detectedColumns: (parsed.structuralColumns || []).map((c) => ({
        id: c.id,
        code: c.code,
        xFt: c.x,
        yFt: c.y,
        widthFt: c.widthFt,
        depthFt: c.depthFt,
        shape: c.shape,
        layer: c.layer || 'SVG-COLUMN',
      })),
      summary: `${parsed.summary}${
        parsed.detectedFurnitureCount > 0
          ? ''
          : enrichedRooms.length > 0
            ? ` Auto-generated Vastu furniture for all ${enrichedRooms.length} rooms.`
            : ''
      }`,
    });
    setNorthAngleDeg(angle);
    setMarkerPos(parsed.northMarkerPos || { x: Math.max(4, parsed.widthFt - 6), y: 6 });
    setMarkerSource(parsed.northDetected ? 'detected' : 'manual');
    setAimStep('placing_anchor');
  };

  const applyCadRecognitionResult = async (
    parsed: CadRecognitionResult,
    fileName: string,
    drawingFormat: 'dxf' | 'dwg',
    parserSource: 'dxf_parser' | 'libredwg_wasm',
    detectedVersion?: string,
    fallbackPreviewDataUrl?: string
  ) => {
    const angle = parsed.northDetected ? parsed.northAngleDeg : currentNorthAngleDeg;
    const enrichedRooms = enrichRoomsWithFurniture(parsed.rooms, angle);

    let cadPreview = parsed.cadPreviewDataUrl || fallbackPreviewDataUrl;
    let rasterBase64: string | undefined;
    let rasterMime: string | undefined;

    if (cadPreview) {
      try {
        const rast = await rasterizeDataUrlToImage(cadPreview, 1450);
        rasterBase64 = rast.base64;
        rasterMime = rast.mimeType;
        if (cadPreview.length > 520_000) {
          cadPreview = rast.dataUrl;
        }
      } catch {
        // Keep SVG vector preview
      }
    }

    if (enrichedRooms.length === 0 && rasterBase64 && rasterMime) {
      setLoadingLabel(`Rendered ${parsed.entityCount} CAD entities — analyzing rooms & typology with AI Intelligence...`);
      await runAiRoomExtraction({
        base64Payload: rasterBase64,
        mimeType: rasterMime,
        fileName,
        drawingFormat,
        previewDataUrl: cadPreview,
        detectedVersion,
        layerNames: parsed.layerNames,
        blockNames: parsed.blockNames,
        unitSystem: parsed.unitSystem,
        unitDetectionNote: parsed.unitDetectionNote,
        doorArcsDetected: parsed.doorArcsDetected,
        windowSegmentsDetected: parsed.windowSegmentsDetected,
        detectedFurnitureCount: parsed.detectedFurnitureCount,
        wallThicknessSummary: parsed.wallThicknessSummary,
        cadLayers: parsed.cadLayers,
        cadVectorPrimitives: parsed.cadVectorPrimitives,
        entityCount: parsed.entityCount,
        fallbackWidthFt: parsed.widthFt,
        fallbackHeightFt: parsed.heightFt,
      });
      return;
    }

    const extractedFloorClusters: StagedFloorCluster[] | undefined =
      parsed.extractedFloors.length >= 2
        ? parsed.extractedFloors.map((fl) => ({
            label: fl.label,
            floorIndex: fl.floorIndex,
            widthFt: fl.widthFt,
            heightFt: fl.heightFt,
            rooms: enrichRoomsWithFurniture(fl.rooms, angle),
            selected: true,
          }))
        : undefined;

    setCadSolveOptions({});
    setStaged({
      fileName,
      drawingFormat,
      widthFt: parsed.widthFt,
      heightFt: parsed.heightFt,
      rooms: enrichedRooms,
      extractedFloors: extractedFloorClusters,
      unitSystem: parsed.unitSystem,
      unitDetectionNote: parsed.unitDetectionNote,
      blockNames: parsed.blockNames,
      doorArcsDetected: parsed.doorArcsDetected,
      windowSegmentsDetected: parsed.windowSegmentsDetected,
      detectedFurnitureCount: parsed.detectedFurnitureCount,
      wallThicknessSummary: parsed.wallThicknessSummary,
      previewDataUrl: cadPreview,
      previewBase64: rasterBase64,
      previewMimeType: rasterMime,
      detectedVersion,
      layerNames: parsed.layerNames,
      cadLayers: parsed.cadLayers,
      cadVectorPrimitives: parsed.cadVectorPrimitives,
      entityCount: parsed.entityCount,
      rawTextAnnotations: parsed.rawTextAnnotations,
      parserSource,
      needsAiTrace: parsed.needsAiTrace,
      northDetected: parsed.northDetected,
      northDetectionDetail: parsed.northDetectionDetail,
      summary: parsed.summary,
      cadAst: parsed.ast,
      sheetRegions: parsed.sheetRegions,
      detectedWalls: parsed.detectedWalls,
      detectedColumns: parsed.detectedColumns,
      detectedOpenings: parsed.detectedOpenings,
      detectedFurniture: parsed.detectedFurniture,
      structuralWalls: parsed.structuralWalls,
      structuralColumns: parsed.structuralColumns,
      structuralShafts: parsed.structuralShafts,
    });
    setNorthAngleDeg(angle);
    setMarkerPos(parsed.northMarkerPos || { x: Math.max(4, parsed.widthFt - 6), y: 6 });
    setMarkerSource(parsed.northDetected ? 'detected' : 'manual');
    setAimStep('placing_anchor');
  };

  const recomputeCadLive = (nextOpts: CadSolveOptions) => {
    setCadSolveOptions(nextOpts);
    setStaged((prev) => {
      if (!prev?.cadAst) return prev;
      const reSolved = solveCadAst(prev.cadAst, nextOpts);
      const enrichedRooms = enrichRoomsWithFurniture(reSolved.rooms, northAngleDeg);
      const extractedFloorClusters: StagedFloorCluster[] | undefined =
        reSolved.extractedFloors.length >= 2
          ? reSolved.extractedFloors.map((fl) => ({
              label: fl.label,
              floorIndex: fl.floorIndex,
              widthFt: fl.widthFt,
              heightFt: fl.heightFt,
              rooms: enrichRoomsWithFurniture(fl.rooms, northAngleDeg),
              selected: true,
            }))
          : undefined;
      return {
        ...prev,
        widthFt: reSolved.widthFt,
        heightFt: reSolved.heightFt,
        rooms: enrichedRooms,
        extractedFloors: extractedFloorClusters,
        unitSystem: reSolved.unitSystem,
        unitDetectionNote: reSolved.unitDetectionNote,
        doorArcsDetected: reSolved.doorArcsDetected,
        windowSegmentsDetected: reSolved.windowSegmentsDetected,
        detectedFurnitureCount: reSolved.detectedFurnitureCount,
        wallThicknessSummary: reSolved.wallThicknessSummary,
        previewDataUrl: reSolved.cadPreviewDataUrl || prev.previewDataUrl,
        layerNames: reSolved.layerNames,
        cadLayers: reSolved.cadLayers,
        cadVectorPrimitives: reSolved.cadVectorPrimitives,
        sheetRegions: reSolved.sheetRegions,
        detectedWalls: reSolved.detectedWalls,
        detectedColumns: reSolved.detectedColumns,
        detectedOpenings: reSolved.detectedOpenings,
        detectedFurniture: reSolved.detectedFurniture,
        structuralWalls: reSolved.structuralWalls,
        structuralColumns: reSolved.structuralColumns,
        structuralShafts: reSolved.structuralShafts,
        summary: reSolved.summary,
      };
    });
  };

  const processDxfText = async (dxfText: string, fileName: string) => {
    const parsed = parseDxfWithRecognition(dxfText);
    await applyCadRecognitionResult(parsed, fileName, 'dxf', 'dxf_parser');
  };

  const processPdfBuffer = async (buf: ArrayBuffer, fileName: string, pageNum = 1) => {
    setLoadingLabel(`Rendering PDF architectural sheet (Page ${pageNum}) of ${fileName}...`);

    try {
      const rendered = await renderPdfFloorPlanPage(buf.slice(0), pageNum, 1500);
      const estWidthFt = 56;
      const estHeightFt = Math.max(
        24,
        Math.round(estWidthFt / Math.max(0.45, Math.min(2.4, rendered.aspectRatio)))
      );

      // Build authentic fallback rooms from real PDF vector text annotations (deduplicating nearby labels)
      const roomRegex =
        /(bed\s*room|bedroom|kitchen|living|drawing|hall|dining|pooja|bath|toilet|washroom|study|office|stair|balcony|deck|chowk|foyer|lobby|reception|cabin|store|utility|laundry|lounge|wardrobe|bar|powder|courtyard|terrace)/i;

      const rawRoomLabels = rendered.extractedTextLabels.filter(
        (l) =>
          roomRegex.test(l.text) &&
          !/section|window as per|thk\.|myvan|beam|slab|sunk/i.test(l.text)
      );

      const dedupedLabels: typeof rawRoomLabels = [];
      for (const lbl of rawRoomLabels) {
        const tooClose = dedupedLabels.some(
          (d) => Math.hypot(d.xNorm - lbl.xNorm, d.yNorm - lbl.yNorm) < 0.055
        );
        if (!tooClose) dedupedLabels.push(lbl);
      }

      const textRooms: RoomEntity[] = dedupedLabels.slice(0, 18).map((l, idx) => {
        const bw = Number((estWidthFt * 0.16).toFixed(1));
        const bh = Number((estHeightFt * 0.14).toFixed(1));
        const entity: RoomEntity = {
          id: `pdf_txt_${Date.now()}_${idx}`,
          name: l.text.slice(0, 44),
          roomType: inferRoomTypeFromLabel(l.text),
          x: Number(Math.max(0, Math.min(estWidthFt - bw, l.xNorm * estWidthFt - bw / 2)).toFixed(1)),
          y: Number(Math.max(0, Math.min(estHeightFt - bh, l.yNorm * estHeightFt - bh / 2)).toFixed(1)),
          width: bw,
          height: bh,
          doorWall: 'N',
          windowWalls: ['E'],
          furniture: [],
        };
        entity.furniture = generateThreeFurnitureVariants(entity, currentNorthAngleDeg).balanced;
        entity.activeFurnitureVariant = 'balanced';
        return entity;
      });

      const textHints = rendered.extractedTextLabels
        .map((l) => `${l.text} @(${Math.round(l.xNorm * 100)}%,${Math.round(l.yNorm * 100)}%)`)
        .slice(0, 60);

      setLoadingLabel(
        `Rendered Page ${rendered.pageNumber}/${rendered.pageCount} (${rendered.widthPx}×${rendered.heightPx}px) — tracing rooms & North arrow...`
      );

      try {
        await runAiRoomExtraction({
          base64Payload: rendered.base64,
          mimeType: rendered.mimeType,
          fileName,
          drawingFormat: 'pdf',
          previewDataUrl: rendered.dataUrl,
          pdfPageCount: rendered.pageCount,
          pdfPageNumber: rendered.pageNumber,
          rawPdfBuffer: buf,
          fallbackWidthFt: estWidthFt,
          fallbackHeightFt: estHeightFt,
          fallbackRooms: textRooms,
          textHints,
          rawTextAnnotations: rendered.extractedTextLabels.slice(0, 60),
        });
      } catch {
        // Never lose the rendered PDF sheet even if network/AI extraction hiccups
        setStaged({
          fileName,
          drawingFormat: 'pdf',
          widthFt: estWidthFt,
          heightFt: estHeightFt,
          rooms: textRooms,
          previewDataUrl: rendered.dataUrl,
          previewBase64: rendered.base64,
          previewMimeType: rendered.mimeType,
          pdfPageCount: rendered.pageCount,
          pdfPageNumber: rendered.pageNumber,
          rawPdfBuffer: buf,
          rawTextAnnotations: rendered.extractedTextLabels.slice(0, 60),
          parserSource: 'pdfjs_canvas',
          needsAiTrace: textRooms.length === 0,
          northDetected: false,
          northDetectionDetail:
            'Click Step 1 (anchor) and Step 2 (North tip) directly on your rendered PDF sheet to lock True North.',
          summary: `Rendered full PDF page ${rendered.pageNumber}/${rendered.pageCount} (${rendered.widthPx}×${rendered.heightPx}px)${
            textRooms.length > 0
              ? ` and detected ${textRooms.length} labeled spaces from PDF text annotations.`
              : '. Click AI Trace Rooms over Plan or switch pages if this page is a text brief.'
          }`,
        });
        setNorthAngleDeg(currentNorthAngleDeg);
        setMarkerPos({ x: Math.max(4, estWidthFt - 6), y: 6 });
        setMarkerSource('manual');
        setAimStep('placing_anchor');
      }
    } catch (canvasErr) {
      // Ultimate bulletproof fallback: send raw application/pdf straight to Gemini multimodal endpoint
      console.warn('[CadNorthUploadModal] PDF canvas fallback to direct PDF analysis:', canvasErr);
      setLoadingLabel(`Reading PDF directly via multimodal architectural parser (${fileName})...`);
      const pdfBase64 = arrayBufferToBase64(buf);
      await runAiRoomExtraction({
        base64Payload: pdfBase64,
        mimeType: 'application/pdf',
        fileName,
        drawingFormat: 'pdf',
        rawPdfBuffer: buf,
        fallbackWidthFt: 54,
        fallbackHeightFt: 42,
      });
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    setLoading(true);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';

    try {
      if (file.size > 20 * 1024 * 1024) {
        throw new Error('File exceeds 20 MB limit. Please compress or export a lighter CAD sheet.');
      }

      if (ext === 'svg') {
        setLoadingLabel(`Rendering full vector SVG & North markers in ${file.name}...`);
        const text = await file.text();
        await processSvgText(text, file.name);
        return;
      }

      if (ext === 'dxf') {
        setLoadingLabel(`Rendering full AutoCAD DXF entities, blocks & layers in ${file.name}...`);
        const text = await file.text();
        await processDxfText(text, file.name);
        return;
      }

      if (ext === 'pdf') {
        const buf = await file.arrayBuffer();
        await processPdfBuffer(buf, file.name, 1);
        return;
      }

      if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
        setLoadingLabel(`Loading & analyzing floor plan image (${file.name})...`);
        const buf = await file.arrayBuffer();
        const rawBase64 = arrayBufferToBase64(buf);
        const rawMime =
          file.type || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
        const rawDataUrl = `data:${rawMime};base64,${rawBase64}`;
        const optimized = await rasterizeDataUrlToImage(rawDataUrl, 1500);
        const aspect = optimized.width / Math.max(1, optimized.height);
        const estW = 52;
        const estH = Math.max(20, Math.round(estW / Math.max(0.45, Math.min(2.4, aspect))));

        await runAiRoomExtraction({
          base64Payload: optimized.base64,
          mimeType: optimized.mimeType,
          fileName: file.name,
          drawingFormat: 'image',
          previewDataUrl: optimized.dataUrl,
          fallbackWidthFt: estW,
          fallbackHeightFt: estH,
        });
        return;
      }

      if (ext === 'skp') {
        setLoadingLabel(`Deep-reading SketchUp (.skp) model, components, tags & scenes (${file.name})...`);
        const buf = await file.arrayBuffer();
        const fileBase64 = arrayBufferToBase64(buf);
        const resp = await fetch('/api/vastu/parse-skp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: file.name, fileBase64, propertyCategory }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'SketchUp (.skp) inspection failed.');
        }

        const skpMeta = data.skpMetadata as SkpModelMetadata | undefined;
        const intel = data.intelligence as Record<string, unknown> | undefined;
        const wFt = Math.max(18, Math.min(240, Number(intel?.widthFt) || existingWidthFt || 48));
        const hFt = Math.max(18, Math.min(240, Number(intel?.heightFt) || existingHeightFt || 38));
        const detectedNorth = Boolean(intel?.northDetected);
        const angle = detectedNorth
          ? normalizeAngle(Math.round(Number(intel?.northAngleDeg) || 0))
          : currentNorthAngleDeg;

        const parsedPrimary = intel
          ? parseAiRoomsList(intel.rooms, wFt, hFt, angle, 'skp_room')
          : { rooms: [], detectedFurnCount: 0 };

        const skpFloors: StagedFloorCluster[] = [];
        if (intel && Array.isArray(intel.floors) && intel.floors.length >= 2) {
          intel.floors.forEach((fl: Record<string, unknown>, fIdx: number) => {
            const fw = Math.max(16, Math.min(240, Number(fl.widthFt) || wFt));
            const fh = Math.max(16, Math.min(240, Number(fl.heightFt) || hFt));
            const flRooms = parseAiRoomsList(fl.rooms, fw, fh, angle, `skp_fl${fIdx}`).rooms;
            if (flRooms.length > 0) {
              skpFloors.push({
                label: String(fl.label || (fIdx === 0 ? 'Ground Floor' : `Floor ${fIdx}`)),
                floorIndex: typeof fl.floorIndex === 'number' ? fl.floorIndex : fIdx,
                widthFt: fw,
                heightFt: fh,
                rooms: flRooms,
                selected: true,
              });
            }
          });
        }

        const baseSkpRooms = parsedPrimary.rooms.length > 0 ? parsedPrimary.rooms : skpFloors[0]?.rooms || [];
        const skpStructural = skpMeta
          ? hydrateSkpStructuralAndFurniture(skpMeta, baseSkpRooms, wFt, hFt)
          : { rooms: baseSkpRooms, columns: [], walls: [] };
        const hydration = intel ? extractHydrationFromAiPayload(intel) : undefined;
        setStaged({
          fileName: file.name,
          drawingFormat: 'skp',
          widthFt: wFt,
          heightFt: hFt,
          rooms: skpStructural.rooms,
          extractedFloors: skpFloors.length >= 2 ? skpFloors : undefined,
          unitSystem: hydration?.detectedUnitSystem || (data.detectedUnitHint as CadUnitSystem) || 'ft',
          unitDetectionNote: `SketchUp ${skpMeta?.sketchupVersion || '3D Model'} · ${skpMeta?.componentNames?.length || 0} components · ${skpStructural.columns.length} RCC cols · ${skpMeta?.tagNames?.length || 0} tags`,
          skpMetadata: skpMeta,
          hydration,
          layerNames: skpMeta?.tagNames || [],
          blockNames: skpMeta?.componentNames || [],
          extractedTextHints: data.extractedTextHints || data.extractedHints,
          previewDataUrl: data.previewDataUrl,
          previewBase64: data.previewBase64,
          previewMimeType: data.previewMimeType,
          detectedVersion: skpMeta?.sketchupVersion,
          parserSource: intel ? 'ai_floorplan_intelligence' : 'skp_inspector',
          needsAiTrace: skpStructural.rooms.length === 0,
          northDetected: detectedNorth,
          northDetectionDetail: detectedNorth
            ? `Inferred True North at ${angle}° from SketchUp model preview & scenes.`
            : 'Verify True North bearing on your SketchUp model preview before applying.',
          structuralWalls: skpStructural.walls,
          structuralColumns: skpStructural.columns,
          detectedColumns: skpStructural.columns.map((c) => ({
            id: c.id,
            code: c.code,
            xFt: c.x,
            yFt: c.y,
            widthFt: c.widthFt,
            depthFt: c.depthFt,
            shape: c.shape,
            layer: c.layer || 'SKP-STRUCT',
          })),
          summary:
            (intel?.summary ? String(intel.summary) : data.message) ||
            `Parsed SketchUp ${skpMeta?.sketchupVersion || 'SKP'} with ${skpStructural.rooms.length} spaces · ${skpStructural.columns.length} RCC cols · ${skpStructural.walls.length} walls.`,
        });
        setNorthAngleDeg(angle);
        setMarkerPos({ x: Math.max(4, wFt - 6), y: 6 });
        setMarkerSource(detectedNorth ? 'detected' : 'manual');
        setAimStep('placing_anchor');
        return;
      }

      if (ext === 'ifc') {
        setLoadingLabel(`Parsing IFC BIM entities (walls, RCC columns, doors, windows, spaces & furniture) from ${file.name}...`);
        const ifcText = await file.text();
        const parsedIfc = parseIfcFloorPlan(ifcText);
        const angle = currentNorthAngleDeg;
        const enrichedRooms = enrichRoomsWithFurniture(parsedIfc.rooms, angle);
        setStaged({
          fileName: file.name,
          drawingFormat: 'ifc',
          widthFt: parsedIfc.widthFt,
          heightFt: parsedIfc.heightFt,
          rooms: enrichedRooms,
          unitSystem: 'ft',
          unitDetectionNote: `BIM IFC STEP parser · ${parsedIfc.structuralColumns.length} RCC columns · ${parsedIfc.structuralWalls.length} walls`,
          doorArcsDetected: parsedIfc.detectedOpenings.filter((o) => o.kind === 'door').length,
          windowSegmentsDetected: parsedIfc.detectedOpenings.filter((o) => o.kind !== 'door').length,
          detectedFurnitureCount: parsedIfc.detectedFurniture.length,
          previewDataUrl: parsedIfc.cadPreviewDataUrl,
          entityCount: parsedIfc.entityCount,
          parserSource: 'ifc_bim_parser',
          needsAiTrace: enrichedRooms.length === 0,
          northDetected: false,
          northDetectionDetail: 'Verify True North bearing on your IFC BIM plan before applying.',
          detectedWalls: parsedIfc.detectedWalls,
          detectedColumns: parsedIfc.detectedColumns,
          detectedOpenings: parsedIfc.detectedOpenings,
          detectedFurniture: parsedIfc.detectedFurniture,
          structuralWalls: parsedIfc.structuralWalls,
          structuralColumns: parsedIfc.structuralColumns,
          structuralShafts: parsedIfc.structuralShafts,
          summary: parsedIfc.summary,
        });
        setNorthAngleDeg(angle);
        setMarkerPos({ x: Math.max(4, parsedIfc.widthFt - 6), y: 6 });
        setMarkerSource('manual');
        setAimStep('placing_anchor');
        return;
      }

      if (['obj', 'gltf', 'glb'].includes(ext)) {
        setLoadingLabel(`Slicing 3D ${ext.toUpperCase()} model into architectural walls, RCC columns, openings & furniture (${file.name})...`);
        const buf = await file.arrayBuffer();
        const parsed3d = await parse3dModelToFloorPlan(buf, file.name);
        const angle = currentNorthAngleDeg;
        const enrichedRooms = enrichRoomsWithFurniture(parsed3d.rooms, angle);
        setStaged({
          fileName: file.name,
          drawingFormat: ext === 'obj' ? 'obj' : 'gltf',
          widthFt: parsed3d.widthFt,
          heightFt: parsed3d.heightFt,
          rooms: enrichedRooms,
          unitSystem: 'ft',
          unitDetectionNote: `3D Mesh Plan Slicer (${ext.toUpperCase()}) · ${parsed3d.structuralColumns.length} RCC cols · ${parsed3d.structuralWalls.length} walls`,
          doorArcsDetected: parsed3d.detectedOpenings.filter((o) => o.kind === 'door').length,
          windowSegmentsDetected: parsed3d.detectedOpenings.filter((o) => o.kind !== 'door').length,
          detectedFurnitureCount: parsed3d.detectedFurniture.length,
          previewDataUrl: parsed3d.cadPreviewDataUrl,
          entityCount: parsed3d.entityCount,
          parserSource: 'threejs_mesh_slicer',
          needsAiTrace: enrichedRooms.length === 0,
          northDetected: false,
          northDetectionDetail: 'Verify True North bearing on your sliced 3D floor plan before applying.',
          detectedWalls: parsed3d.detectedWalls,
          detectedColumns: parsed3d.detectedColumns,
          detectedOpenings: parsed3d.detectedOpenings,
          detectedFurniture: parsed3d.detectedFurniture,
          structuralWalls: parsed3d.structuralWalls,
          structuralColumns: parsed3d.structuralColumns,
          structuralShafts: parsed3d.structuralShafts,
          summary: parsed3d.summary,
        });
        setNorthAngleDeg(angle);
        setMarkerPos({ x: Math.max(4, parsed3d.widthFt - 6), y: 6 });
        setMarkerSource('manual');
        setAimStep('placing_anchor');
        return;
      }

      if (ext === 'dwg') {
        setLoadingLabel(`Deep-reading AutoCAD DWG binary (${file.name})...`);
        const buf = await file.arrayBuffer();
        const fileBase64 = arrayBufferToBase64(buf);

        const resp = await fetch('/api/vastu/convert-dwg', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: file.name, fileBase64 }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'DWG inspection failed.');
        }

        if (data.decodedViaWasm && data.cadDoc) {
          setLoadingLabel(
            `Decoded ${data.detectedVersion} natively (${Number(data.entityCount || 0).toLocaleString()} entities) — solving walls, doors, windows & furniture...`
          );
          const parsedDwg = parseDwgDocWithRecognition(data.cadDoc as CadRawDocument);
          await applyCadRecognitionResult(
            parsedDwg,
            file.name,
            'dwg',
            'libredwg_wasm',
            data.detectedVersion,
            data.previewDataUrl
          );
          return;
        }

        if (data.convertedToDxf && data.dxfText) {
          setLoadingLabel(
            `Decoded ${data.detectedVersion} natively (${Number(data.entityCount || 0).toLocaleString()} entities · ${Number(data.layerCount || 0)} layers) — solving walls, doors, windows & furniture...`
          );
          const parsedDwgDxf = parseDxfWithRecognition(String(data.dxfText));
          await applyCadRecognitionResult(
            parsedDwgDxf,
            file.name,
            'dwg',
            'libredwg_wasm',
            data.detectedVersion,
            data.previewDataUrl
          );
          return;
        }

        const minedHints: string[] = [
          ...(Array.isArray(data.extractedRoomHints) ? data.extractedRoomHints : []),
          ...(Array.isArray(data.extractedFloorHints) ? data.extractedFloorHints : []),
          ...(Array.isArray(data.extractedDimensionHints) ? data.extractedDimensionHints : []),
          ...(Array.isArray(data.extractedFurnitureHints) ? data.extractedFurnitureHints : []),
          ...(Array.isArray(data.extractedTextHints) ? data.extractedTextHints : []),
        ].slice(0, 70);
        const minedLayers: string[] = Array.isArray(data.extractedLayerHints)
          ? data.extractedLayerHints
          : [];

        if (data.previewBase64 && data.previewMimeType) {
          setLoadingLabel(
            `Extracted AutoCAD ${data.detectedVersion} preview + ${minedHints.length} CAD strings — reconstructing rooms...`
          );
          await runAiRoomExtraction({
            base64Payload: data.previewBase64,
            mimeType: data.previewMimeType,
            fileName: file.name,
            drawingFormat: 'dwg',
            previewDataUrl: data.previewDataUrl,
            detectedVersion: data.detectedVersion,
            layerNames: minedLayers,
            unitSystem: data.detectedUnitHint,
            textHints: minedHints,
          });
          return;
        }

        if (minedHints.length >= 2 || minedLayers.length >= 2) {
          setLoadingLabel(
            `Mined ${minedHints.length} architectural strings & ${minedLayers.length} layers from ${data.detectedVersion} DWG — reconstructing spatial plan...`
          );
          try {
            await runAiRoomExtraction({
              fileName: file.name,
              drawingFormat: 'dwg',
              detectedVersion: data.detectedVersion,
              layerNames: minedLayers,
              unitSystem: data.detectedUnitHint,
              textHints: minedHints,
            });
            return;
          } catch {
            // fall through to manual fallback below
          }
        }

        const wFt = existingWidthFt || 48;
        const hFt = existingHeightFt || 38;
        setStaged({
          fileName: file.name,
          drawingFormat: 'dwg',
          widthFt: wFt,
          heightFt: hFt,
          rooms: enrichRoomsWithFurniture(existingRooms, currentNorthAngleDeg),
          previewDataUrl: data.previewDataUrl,
          previewBase64: data.previewBase64,
          previewMimeType: data.previewMimeType,
          detectedVersion: data.detectedVersion,
          layerNames: minedLayers,
          extractedTextHints: minedHints,
          unitSystem: data.detectedUnitHint || 'ft',
          northDetected: false,
          northDetectionDetail:
            'Binary DWG had no embedded thumbnail. For 100% vector linework, save as ASCII DXF (.dxf) or run STHAPATI_EXPORT.',
          summary: data.message,
        });
        setNorthAngleDeg(currentNorthAngleDeg);
        setMarkerPos({ x: Math.max(4, wFt - 6), y: 6 });
        setMarkerSource('manual');
        setAimStep('placing_anchor');
        return;
      }

      throw new Error(
        `Unsupported file .${ext || 'unknown'}. Upload DWG, DXF, SKP, IFC, OBJ, GLTF, GLB, SVG, PDF, PNG, JPG, or WEBP.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process architectural drawing.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchPdfPage = async (pageNum: number) => {
    if (!staged?.rawPdfBuffer) return;
    setLoading(true);
    setError(null);
    try {
      await processPdfBuffer(staged.rawPdfBuffer, staged.fileName, pageNum);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch PDF page.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunAiTraceOverCad = async () => {
    if (!staged?.previewBase64 || !staged?.previewMimeType) return;
    setExtractingAi(true);
    setError(null);
    try {
      const useCrossCheck =
        staged.rooms.length > 0 &&
        (staged.drawingFormat === 'svg' || staged.drawingFormat === 'dxf' || staged.drawingFormat === 'dwg');
      await runAiRoomExtraction({
        base64Payload: staged.previewBase64,
        mimeType: staged.previewMimeType,
        fileName: staged.fileName,
        drawingFormat: staged.drawingFormat,
        previewDataUrl: staged.previewDataUrl,
        detectedVersion: staged.detectedVersion,
        layerNames: staged.layerNames,
        blockNames: staged.blockNames,
        unitSystem: staged.unitSystem,
        unitDetectionNote: staged.unitDetectionNote,
        doorArcsDetected: staged.doorArcsDetected,
        windowSegmentsDetected: staged.windowSegmentsDetected,
        detectedFurnitureCount: staged.detectedFurnitureCount,
        wallThicknessSummary: staged.wallThicknessSummary,
        extractedFloors: staged.extractedFloors,
        cadLayers: staged.cadLayers,
        cadVectorPrimitives: staged.cadVectorPrimitives,
        entityCount: staged.entityCount,
        pdfPageCount: staged.pdfPageCount,
        pdfPageNumber: staged.pdfPageNumber,
        rawPdfBuffer: staged.rawPdfBuffer,
        fallbackWidthFt: staged.widthFt,
        fallbackHeightFt: staged.heightFt,
        existingParsedRooms: useCrossCheck ? staged.rooms : undefined,
        mergeMode: useCrossCheck ? 'cross_check' : 'replace',
        cadAst: staged.cadAst,
        sheetRegions: staged.sheetRegions,
        detectedWalls: staged.detectedWalls,
        detectedOpenings: staged.detectedOpenings,
        detectedFurniture: staged.detectedFurniture,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to trace rooms over CAD drawing.');
    } finally {
      setExtractingAi(false);
    }
  };

  const handleLoadSampleSvg = () => {
    setError(null);
    setLoading(true);
    void processSvgText(SAMPLE_ARCHITECTURAL_SVG, 'Courtyard_Villa_North35.svg').finally(() =>
      setLoading(false)
    );
  };

  const handleLoadSampleBinaryDwg = () => {
    setError(null);
    const bytes = buildSampleArchitecturalBinaryDwg();
    const dwgFile = new File(
      [bytes.buffer as ArrayBuffer],
      'Residence_OpenWalls_CustomLayers.dwg',
      { type: 'application/acad' }
    );
    void handleFileSelected(dwgFile);
  };

  // Interactive 2-click North Marker Placement & Aiming
  const viewW = 640;
  const viewH = 440;
  const pad = 22;
  const planW = staged?.widthFt || 48;
  const planH = staged?.heightFt || 38;
  const scale = Math.min((viewW - pad * 2) / Math.max(1, planW), (viewH - pad * 2) / Math.max(1, planH));
  const renderedW = planW * scale;
  const renderedH = planH * scale;
  const ox = (viewW - renderedW) / 2;
  const oy = (viewH - renderedH) / 2;

  const toCanvasX = (ftX: number) => ox + ftX * scale;
  const toCanvasY = (ftY: number) => oy + ftY * scale;

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svgEl = e.currentTarget;
    let sx: number;
    let sy: number;
    const ctm = svgEl.getScreenCTM();
    if (ctm) {
      const pt = svgEl.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      sx = svgPt.x;
      sy = svgPt.y;
    } else {
      const rect = svgEl.getBoundingClientRect();
      sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * viewW;
      sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * viewH;
    }
    const ftX = Number(Math.max(0, Math.min(planW, (sx - ox) / scale)).toFixed(1));
    const ftY = Number(Math.max(0, Math.min(planH, (sy - oy) / scale)).toFixed(1));

    if (aimStep === 'aiming_tip') {
      const dx = ftX - markerPos.x;
      const dy = ftY - markerPos.y;
      if (Math.hypot(dx, dy) > 0.5) {
        const deg = normalizeAngle(Math.round((Math.atan2(dx, -dy) * 180) / Math.PI));
        setNorthAngleDeg(deg);
        setMarkerSource('manual');
      }
      setAimStep('placing_anchor');
    } else {
      setMarkerPos({ x: ftX, y: ftY });
      setMarkerSource('manual');
      setAimStep('aiming_tip');
    }
  };

  const handleConfirmApply = async (navigateTo: 'drawing_studio' | 'reports' | 'furniture_planner') => {
    if (!staged) return;
    setApplying(true);
    setError(null);
    try {
      // Compress large previews cleanly so they stay sharp on canvas AND fit comfortably in Firestore (<320KB)
      let finalPreviewUrl = staged.previewDataUrl;
      if (finalPreviewUrl && finalPreviewUrl.length > 300_000) {
        try {
          const compact = await rasterizeDataUrlToImage(finalPreviewUrl, 1100);
          finalPreviewUrl = compact.dataUrl;
        } catch {
          // keep original if browser cannot re-encode
        }
      }

      // If the uploaded sheet had 0 auto-detected rooms (e.g. scanned/brief PDF or pure open-line CAD),
      // derive clean proportional architectural zones over the real uploaded widthFt x heightFt envelope
      // so Furniture Plan, CAD Studio, and Vastu Report ALWAYS deliver complete, immediate output!
      let roomsToApply = staged.rooms;
      let autoZonedEnvelope = false;
      if (roomsToApply.length === 0) {
        autoZonedEnvelope = true;
        const w = Math.max(20, staged.widthFt || 48);
        const h = Math.max(20, staged.heightFt || 38);
        const mk = (
          idx: number,
          name: string,
          roomType: string,
          xPct: number,
          yPct: number,
          wPct: number,
          hPct: number,
          doorWall: 'N' | 'E' | 'S' | 'W'
        ): RoomEntity => ({
          id: `env_zone_${Date.now()}_${idx}`,
          name,
          roomType,
          x: Number(((xPct / 100) * w).toFixed(1)),
          y: Number(((yPct / 100) * h).toFixed(1)),
          width: Math.max(5, Number(((wPct / 100) * w).toFixed(1))),
          height: Math.max(5, Number(((hPct / 100) * h).toFixed(1))),
          doorWall,
          windowWalls: ['E'],
          userVerifiedNote: 'Auto-zoned over uploaded sheet envelope — refine boundaries in CAD Studio.',
          furniture: [],
        });

        if (propertyCategory === 'commercial') {
          roomsToApply = [
            mk(0, 'Reception & Foyer (Auto-Zone)', 'reception', 58, 4, 38, 28, 'N'),
            mk(1, 'Open Workstations (Auto-Zone)', 'workstations', 4, 4, 52, 44, 'E'),
            mk(2, 'Conference Room (Auto-Zone)', 'conference_room', 4, 50, 40, 44, 'E'),
            mk(3, 'Director Cabin (Auto-Zone)', 'director_cabin', 46, 56, 30, 38, 'N'),
            mk(4, 'Electrical & Server (Auto-Zone)', 'server_electrical', 78, 56, 18, 38, 'W'),
            mk(5, 'Accounts & Pantry (Auto-Zone)', 'cash_accounts', 58, 34, 38, 20, 'W'),
          ];
        } else if (propertyCategory === 'hospitality') {
          roomsToApply = [
            mk(0, 'Guest Reception (Auto-Zone)', 'reception', 58, 4, 38, 28, 'N'),
            mk(1, 'Main Dining Hall (Auto-Zone)', 'restaurant_seating', 4, 4, 52, 48, 'E'),
            mk(2, 'Commercial Kitchen (Auto-Zone)', 'commercial_kitchen', 58, 54, 38, 40, 'W'),
            mk(3, 'Lounge & Bar (Auto-Zone)', 'bar_lounge', 4, 54, 48, 40, 'N'),
            mk(4, 'Cash & Back Office (Auto-Zone)', 'cash_accounts', 58, 34, 38, 18, 'W'),
          ];
        } else {
          roomsToApply = [
            mk(0, 'Living & Entry (Auto-Zone)', 'living_room', 32, 4, 38, 32, 'N'),
            mk(1, 'Pooja / NE Zone (Auto-Zone)', 'pooja_room', 72, 4, 24, 26, 'W'),
            mk(2, 'Guest Bedroom (Auto-Zone)', 'guest_bedroom', 4, 4, 26, 36, 'E'),
            mk(3, 'Dining Area (Auto-Zone)', 'dining_room', 32, 38, 38, 24, 'N'),
            mk(4, 'Kitchen (Auto-Zone)', 'kitchen', 72, 54, 24, 40, 'W'),
            mk(5, 'Master Bedroom (Auto-Zone)', 'master_bedroom', 4, 54, 34, 40, 'N'),
            mk(6, 'Study / Utility (Auto-Zone)', 'study_office', 40, 64, 30, 30, 'N'),
            mk(7, 'Washroom (Auto-Zone)', 'bathroom', 4, 41, 22, 12, 'E'),
          ];
        }
      }

      const finalRooms = enrichRoomsWithFurniture(roomsToApply, northAngleDeg);
      const selectedExtraFloors = (staged.extractedFloors || [])
        .filter((f) => f.selected)
        .map((f, idx) => ({
          label: f.label,
          floorIndex: idx,
          widthFt: f.widthFt,
          heightFt: f.heightFt,
          rooms: enrichRoomsWithFurniture(f.rooms, northAngleDeg),
        }));

      const detectedFurnCount = finalRooms.reduce(
        (sum, r) => sum + (r.furniture || []).filter((b) => b.source === 'detected_existing').length,
        0
      );

      const diagnostics: CadExtractionDiagnostics = {
        fileName: staged.fileName,
        drawingFormat: staged.drawingFormat,
        parsedAt: new Date().toISOString(),
        parserSource:
          staged.parserSource ||
          (staged.drawingFormat === 'dxf'
            ? 'dxf_parser'
            : staged.drawingFormat === 'svg'
              ? 'svg_dom'
              : staged.drawingFormat === 'pdf'
                ? 'pdfjs_canvas'
                : staged.drawingFormat === 'dwg'
                  ? 'dwg_inspector'
                  : staged.drawingFormat === 'skp'
                    ? 'skp_inspector'
                    : 'gemini_vision'),
        rawEnvelope: {
          widthFt: staged.widthFt,
          heightFt: staged.heightFt,
          aspectRatio: Number((staged.widthFt / Math.max(1, staged.heightFt)).toFixed(3)),
        },
        unitSystem: staged.unitSystem,
        unitDetectionNote: staged.unitDetectionNote,
        entityCount: staged.entityCount,
        layerNames: staged.layerNames,
        blockNames: staged.blockNames,
        doorArcsDetected: staged.doorArcsDetected,
        windowSegmentsDetected: staged.windowSegmentsDetected,
        detectedFurnitureCount: detectedFurnCount || staged.detectedFurnitureCount,
        detectedColumnsCount: staged.structuralColumns?.length || staged.detectedColumns?.filter((c) => !c.ignored).length || 0,
        wallThicknessSummary: staged.wallThicknessSummary,
        visionCrossChecked: staged.visionCrossChecked,
        skpMetadata: staged.skpMetadata,
        pdfPageCount: staged.pdfPageCount,
        pdfPageNumber: staged.pdfPageNumber,
        previewByteLength: finalPreviewUrl?.length || 0,
        northDetected: staged.northDetected,
        detectedNorthAngleDeg: northAngleDeg,
        northDetectionDetail: staged.northDetectionDetail,
        summary: staged.summary,
        rawTextAnnotations: staged.rawTextAnnotations?.slice(0, 45),
        parserWarnings: autoZonedEnvelope
          ? [
              'Uploaded sheet had no closed room polygons detected automatically; generated proportional Auto-Zones over your full drawing underlay so Furniture Plan and Vastu Report render immediately. Refine room boxes anytime in CAD Studio.',
            ]
          : undefined,
      };

      const activeColumns = (staged.structuralColumns || []).filter((col) => {
        const ov = staged.detectedColumns?.find((d) => d.id === col.id);
        return !ov?.ignored;
      });

      await onApply({
        fileName: staged.fileName,
        drawingFormat: staged.drawingFormat,
        widthFt: staged.widthFt,
        heightFt: staged.heightFt,
        rooms: finalRooms,
        additionalFloors: selectedExtraFloors.length >= 2 ? selectedExtraFloors : undefined,
        unitSystem: staged.unitSystem,
        skpMetadata: staged.skpMetadata,
        hydration: staged.hydration,
        hydrateOptions,
        northAngleDeg,
        northConfirmed: true,
        northMarker: { x: markerPos.x, y: markerPos.y, source: markerSource },
        rasterPreviewDataUrl: finalPreviewUrl,
        cadLayerSummary: staged.layerNames,
        cadLayers: staged.cadLayers,
        cadVectorPrimitives: staged.cadVectorPrimitives,
        cadDiagnostics: diagnostics,
        wallThicknessSummary: staged.wallThicknessSummary,
        walls: staged.structuralWalls,
        columns: activeColumns,
        shafts: staged.structuralShafts,
        summary: `${staged.summary} True North locked at ${northAngleDeg}° (${
          markerSource === 'detected' ? 'auto-detected' : 'manual marker'
        }).`,
        navigateTo,
        applyMode,
        detectedFurnitureCount: detectedFurnCount,
      });
      onClose();
    } catch (err) {
      console.error('[CadNorthUploadModal] Apply failed:', err);
      setError(
        err instanceof Error
          ? `Unable to apply drawing: ${err.message}`
          : 'Unable to apply drawing to workspace. Please try again.'
      );
    } finally {
      setApplying(false);
    }
  };

  const mx = toCanvasX(markerPos.x);
  const my = toCanvasY(markerPos.y);
  const arrowLen = 46;
  const rad = ((northAngleDeg - 90) * Math.PI) / 180;
  const tipX = mx + Math.cos(rad) * arrowLen;
  const tipY = my + Math.sin(rad) * arrowLen;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#231C18]/65 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cad-north-upload-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#DDD2C6] rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#DDD2C6] bg-[#F7F2EC] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3
              id="cad-north-upload-title"
              className="font-display text-sm font-semibold text-[#231C18]"
            >
              Intelligent Architectural &amp; BIM Importer (DWG / DXF / SKP / IFC / OBJ / GLTF / SVG / PDF)
            </h3>
            <p className="text-[11px] text-[#5A625E] mt-0.5">
              Reads AutoCAD DWG/DXF, SketchUp SKP, BIM IFC, 3D OBJ/GLTF, SVG &amp; blueprints — extracting true walls, RCC columns, openings, schedules &amp; furniture areas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#5A625E] hover:text-[#231C18] hover:bg-[#EAE0D5] rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".skp,.ifc,.obj,.gltf,.glb,.pdf,.dwg,.svg,.dxf,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleFileSelected(f);
            }}
          />

          {/* Drag-and-Drop Universal File Selection Bar */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFileSelected(f);
            }}
            className={`border-2 border-dashed rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
              isDraggingFile ? 'bg-[#F5EBE4] border-[#A64E35]' : 'bg-[#F7F2EC] border-[#C8C3B6]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#F5EBE4] border border-[#E0C9BA] flex items-center justify-center text-[#A64E35] shrink-0">
                <FileCode2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#231C18] truncate">
                  {loading
                    ? loadingLabel
                    : staged
                      ? `Loaded Architectural Plan: ${staged.fileName}`
                      : 'Drag & drop or choose SKP, DWG, DXF, PDF, SVG, PNG, or JPG floor plan'}
                </div>
                <div className="text-[11px] text-[#5A625E] tabular-nums">
                  {staged
                    ? `${staged.drawingFormat.toUpperCase()} · ${staged.widthFt}×${staged.heightFt} ft (${(staged.unitSystem || 'ft').toUpperCase()}) · ${staged.rooms.length} spaces${
                        staged.extractedFloors && staged.extractedFloors.length >= 2
                          ? ` · ${staged.extractedFloors.filter((f) => f.selected).length}/${staged.extractedFloors.length} floors`
                          : ''
                      }${staged.entityCount ? ` · ${staged.entityCount} entities` : ''}${
                        staged.doorArcsDetected ? ` · ${staged.doorArcsDetected} door arcs` : ''
                      }`
                    : 'SketchUp (.skp) deep inspector · AutoCAD DWG/DXF block & unit engine · Multi-floor splitter · AI Floorplan Intelligence'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {staged ? 'Upload Different Plan' : 'Choose SKP / DWG / DXF / PDF'}
              </button>
              <button
                type="button"
                onClick={handleLoadSampleBinaryDwg}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#E1EFE6] border border-[#E0C9BA] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Layers className="w-3.5 h-3.5 text-[#A64E35]" />
                Sample Binary DWG
              </button>
              <button
                type="button"
                onClick={handleLoadSampleSvg}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5 text-[#9E533B]" />
                Sample SVG (35° N)
              </button>
            </div>
          </div>

          {error && (
            <div className="text-xs text-[#8E1C13] bg-[#FDF1F0] border border-[#F3C9C5] rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          {/* Pre-Import Verification Workbench Tab Strip */}
          {staged && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD2C6] pb-2">
              <div className="inline-flex items-center gap-1 p-1 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('canvas')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    workbenchTab === 'canvas'
                      ? 'bg-[#A64E35] text-white'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" />
                  1. Plan &amp; True North
                </button>
                {(staged.cadAst || (staged.cadLayers && staged.cadLayers.length > 0)) && (
                  <button
                    type="button"
                    onClick={() => setWorkbenchTab('mapper')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      workbenchTab === 'mapper'
                        ? 'bg-[#A64E35] text-white'
                        : 'text-[#5A625E] hover:text-[#231C18]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    2. Layer &amp; Element Mapper ({staged.cadLayers?.length || 0})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('rooms')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    workbenchTab === 'rooms'
                      ? 'bg-[#A64E35] text-white'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {staged.cadAst ? '3.' : '2.'} Verify Rooms ({staged.rooms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('hydrate')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    workbenchTab === 'hydrate'
                      ? 'bg-[#A64E35] text-white'
                      : 'text-[#5A625E] hover:text-[#231C18]'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  {staged.cadAst ? '4.' : '3.'} Auto-Populate Modules
                </button>
              </div>
              {staged.skpMetadata && (
                <div className="inline-flex items-center gap-2 text-[11px] font-mono text-[#A64E35]">
                  <Box className="w-3.5 h-3.5 text-[#9E533B]" />
                  <span>
                    {staged.skpMetadata.sketchupVersion} · {staged.skpMetadata.componentNames.length} components · {staged.skpMetadata.tagNames.length} tags
                  </span>
                </div>
              )}
            </div>
          )}

          {staged && staged.cadAst && (
            <div className="px-3.5 py-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-[#231C18]">
                  <span className="text-[11px] font-medium text-[#5A625E] whitespace-nowrap">
                    Gap-Snap Tolerance
                  </span>
                  <input
                    type="range"
                    min={0.15}
                    max={1.25}
                    step={0.05}
                    value={cadSolveOptions.gapSnapToleranceFt ?? 0.4}
                    onChange={(e) =>
                      recomputeCadLive({
                        ...cadSolveOptions,
                        gapSnapToleranceFt: parseFloat(e.target.value),
                      })
                    }
                    className="w-28 accent-[#A64E35] cursor-pointer"
                  />
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-[#A64E35] w-11">
                    {(cadSolveOptions.gapSnapToleranceFt ?? 0.4).toFixed(2)} ft
                  </span>
                </label>

                <label className="inline-flex items-center gap-2 text-[#231C18]">
                  <span className="text-[11px] font-medium text-[#5A625E] whitespace-nowrap">
                    Wall Standard
                  </span>
                  <select
                    value={cadSolveOptions.wallThicknessPreset || 'standard_9_6'}
                    onChange={(e) =>
                      recomputeCadLive({
                        ...cadSolveOptions,
                        wallThicknessPreset: e.target.value as CadWallThicknessPreset,
                      })
                    }
                    className="px-2 py-1 text-[11px] font-medium bg-white border border-[#DDD2C6] rounded-md text-[#231C18] cursor-pointer focus:outline-none focus:border-[#A64E35]"
                  >
                    <option value="standard_9_6">9&quot; Exterior · 6&quot; Inner (Standard)</option>
                    <option value="standard_9_45">9&quot; Exterior · 4.5&quot; Inner</option>
                    <option value="measured">Exact CAD Measured Inches</option>
                  </select>
                </label>
              </div>

              {staged.wallThicknessSummary && (
                <div className="text-[11px] font-mono tabular-nums text-[#3F4743]">
                  {staged.wallThicknessSummary.summary}
                </div>
              )}
            </div>
          )}

          {staged && workbenchTab === 'mapper' && (
            <CadLayerMapperPanel
              cadLayers={staged.cadLayers || []}
              sheetRegions={staged.sheetRegions || []}
              detectedWalls={staged.detectedWalls || []}
              detectedColumns={staged.detectedColumns || []}
              detectedOpenings={staged.detectedOpenings || []}
              detectedFurniture={staged.detectedFurniture || []}
              layerRoleOverrides={cadSolveOptions.layerRoleOverrides || {}}
              wallClassOverrides={cadSolveOptions.wallClassOverrides || {}}
              wallLayerClassOverrides={cadSolveOptions.wallLayerClassOverrides || {}}
              wallThicknessSummary={staged.wallThicknessSummary}
              onOverrideWallClass={(wallId, nextClass) => {
                const nextWalls = {
                  ...(cadSolveOptions.wallClassOverrides || {}),
                  [wallId]: nextClass,
                };
                recomputeCadLive({ ...cadSolveOptions, wallClassOverrides: nextWalls });
              }}
              onOverrideWallLayerClass={(layerName, nextClass) => {
                const nextLayerWalls = {
                  ...(cadSolveOptions.wallLayerClassOverrides || {}),
                  [layerName]: nextClass,
                };
                recomputeCadLive({ ...cadSolveOptions, wallLayerClassOverrides: nextLayerWalls });
              }}
              onResetWallOverrides={() => {
                recomputeCadLive({
                  ...cadSolveOptions,
                  wallClassOverrides: {},
                  wallLayerClassOverrides: {},
                });
              }}
              onChangeLayerRole={(layerName, role) => {
                const nextRoles = { ...(cadSolveOptions.layerRoleOverrides || {}), [layerName]: role };
                recomputeCadLive({ ...cadSolveOptions, layerRoleOverrides: nextRoles });
              }}
              onResetLayerRoles={() => {
                recomputeCadLive({ ...cadSolveOptions, layerRoleOverrides: {} });
              }}
              onToggleSheetRegion={(regionId) => {
                const currentRegions = staged.sheetRegions || [];
                const nextSelected = currentRegions
                  .map((r) => (r.id === regionId ? { ...r, selected: !r.selected } : r))
                  .filter((r) => r.selected)
                  .map((r) => r.id);
                if (nextSelected.length === 0) return; // Always keep at least 1 region active
                recomputeCadLive({ ...cadSolveOptions, selectedRegionIds: nextSelected });
              }}
              onToggleOpeningKind={(openingId, nextKind) => {
                const nextKinds = { ...(cadSolveOptions.openingKindOverrides || {}), [openingId]: nextKind };
                recomputeCadLive({ ...cadSolveOptions, openingKindOverrides: nextKinds });
              }}
              onUpdateOpeningTag={(openingId, patch) => {
                const prevTag = cadSolveOptions.openingTagOverrides?.[openingId] || {};
                const nextTagOverrides: Record<string, CadOpeningTagOverride> = {
                  ...(cadSolveOptions.openingTagOverrides || {}),
                  [openingId]: { ...prevTag, ...patch },
                };
                recomputeCadLive({ ...cadSolveOptions, openingTagOverrides: nextTagOverrides });
              }}
              onToggleIgnoreOpening={(openingId) => {
                const curr = new Set(cadSolveOptions.ignoredOpeningIds || []);
                if (curr.has(openingId)) curr.delete(openingId);
                else curr.add(openingId);
                recomputeCadLive({ ...cadSolveOptions, ignoredOpeningIds: Array.from(curr) });
              }}
              onToggleIgnoreColumn={(colId) => {
                if (staged.cadAst) {
                  const curr = new Set(cadSolveOptions.ignoredColumnIds || []);
                  if (curr.has(colId)) curr.delete(colId);
                  else curr.add(colId);
                  recomputeCadLive({ ...cadSolveOptions, ignoredColumnIds: Array.from(curr) });
                } else {
                  setStaged((prev) => {
                    if (!prev) return prev;
                    return {
                      ...prev,
                      detectedColumns: (prev.detectedColumns || []).map((c) =>
                        c.id === colId ? { ...c, ignored: !c.ignored } : c
                      ),
                    };
                  });
                }
              }}
              onReclassifyFurniture={(furnId, catalogId, name, category) => {
                const nextMap = {
                  ...(cadSolveOptions.furnitureCatalogOverrides || {}),
                  [furnId]: { catalogId, name, category },
                };
                recomputeCadLive({ ...cadSolveOptions, furnitureCatalogOverrides: nextMap });
              }}
              onToggleIgnoreFurniture={(furnId) => {
                const curr = new Set(cadSolveOptions.ignoredFurnitureIds || []);
                if (curr.has(furnId)) curr.delete(furnId);
                else curr.add(furnId);
                recomputeCadLive({ ...cadSolveOptions, ignoredFurnitureIds: Array.from(curr) });
              }}
              onRunVisionCrossCheck={() => void handleRunAiTraceOverCad()}
              extractingAi={extractingAi}
              canRunVision={Boolean(staged.previewBase64 && staged.previewMimeType)}
            />
          )}

          {staged && workbenchTab === 'rooms' && (
            <div className="bg-white border border-[#DDD2C6] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F7F2EC] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#231C18]">
                  Interactive Room &amp; Opening Verification Table
                </div>
                <div className="text-[11px] text-[#5A625E]">
                  Edit names, classifications, door walls, or window edges before importing into the studio.
                </div>
              </div>
              <div className="max-h-[380px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F7F2EC] border-b border-[#DDD2C6] text-[10px] uppercase tracking-wider text-[#5A625E]">
                    <tr>
                      <th className="py-2 px-3">Room Label</th>
                      <th className="py-2 px-3">Classification</th>
                      <th className="py-2 px-3 text-right">Size (ft)</th>
                      <th className="py-2 px-3">Door</th>
                      <th className="py-2 px-3">Windows</th>
                      <th className="py-2 px-3 text-right">Confidence</th>
                      <th className="py-2 px-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0D5]">
                    {staged.rooms.map((rm) => (
                      <tr key={rm.id} className="hover:bg-[#F7F2EC]/60">
                        <td className="py-1.5 px-3">
                          <input
                            type="text"
                            value={rm.name}
                            onChange={(e) =>
                              setStaged((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      rooms: prev.rooms.map((r) =>
                                        r.id === rm.id ? { ...r, name: e.target.value } : r
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full px-2 py-1 text-xs bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                          />
                          {rm.detectionEvidence && (
                            <div className="text-[10px] text-[#787F7A] mt-0.5 truncate max-w-[200px]">
                              {rm.detectionEvidence}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            value={rm.roomType}
                            onChange={(e) =>
                              setStaged((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      rooms: prev.rooms.map((r) =>
                                        r.id === rm.id ? { ...r, roomType: e.target.value } : r
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="px-2 py-1 text-xs bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                          >
                            {Object.entries(ROOM_RULES).map(([k, rule]) => (
                              <option key={k} value={k}>
                                {rule.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[#3F4743] whitespace-nowrap">
                          {rm.width.toFixed(1)}×{rm.height.toFixed(1)}
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            value={rm.doorWall || 'N'}
                            onChange={(e) =>
                              setStaged((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      rooms: prev.rooms.map((r) =>
                                        r.id === rm.id
                                          ? { ...r, doorWall: e.target.value as 'N' | 'E' | 'S' | 'W' }
                                          : r
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="px-1.5 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded"
                          >
                            {(['N', 'E', 'S', 'W'] as const).map((d) => (
                              <option key={d} value={d}>{d}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center gap-1">
                            {(['N', 'E', 'S', 'W'] as const).map((w) => {
                              const active = (rm.windowWalls || []).includes(w);
                              return (
                                <button
                                  key={w}
                                  type="button"
                                  onClick={() =>
                                    setStaged((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            rooms: prev.rooms.map((r) => {
                                              if (r.id !== rm.id) return r;
                                              const cur = r.windowWalls || [];
                                              const next = cur.includes(w)
                                                ? cur.filter((x) => x !== w)
                                                : [...cur, w];
                                              return { ...r, windowWalls: next };
                                            }),
                                          }
                                        : prev
                                    )
                                  }
                                  className={`w-5 h-5 text-[10px] font-mono rounded border cursor-pointer ${
                                    active
                                      ? 'bg-[#A64E35] text-white border-[#A64E35]'
                                      : 'bg-white text-[#787F7A] border-[#DDD2C6]'
                                  }`}
                                >
                                  {w}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[11px] text-[#A64E35]">
                          {rm.confidencePct ?? 85}%
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setStaged((prev) =>
                                prev
                                  ? { ...prev, rooms: prev.rooms.filter((r) => r.id !== rm.id) }
                                  : prev
                              )
                            }
                            className="p-1 text-[#787F7A] hover:text-[#B42318] rounded cursor-pointer"
                            title="Remove false-positive room"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {staged && workbenchTab === 'hydrate' && hydrationPreview && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-[#231C18]">
                  Modules to Auto-Populate from This Plan
                </div>
                {(
                  [
                    {
                      key: 'site' as const,
                      label: 'Site & 32-Pada Entrance',
                      desc: hydrationPreview.siteDataPatch.mainGatePada
                        ? `Main Gate ${hydrationPreview.siteDataPatch.mainGateDirection} (${hydrationPreview.siteDataPatch.mainGatePada})`
                        : 'Infer road side, entrance sector & utility zones',
                    },
                    {
                      key: 'building' as const,
                      label: 'Building Cores & Brahmasthan',
                      desc: `Staircase: ${hydrationPreview.buildingDataPatch.staircaseDirection || 'Auto'} · Brahmasthan ${hydrationPreview.buildingDataPatch.brahmasthanOpen === false ? 'Obstructed' : 'Clear'}`,
                    },
                    {
                      key: 'colours' as const,
                      label: 'Zone-Calibrated Colours & Finishes',
                      desc: `${Object.keys(hydrationPreview.colourSelections).length} rooms matched to 16-Zone elemental palettes`,
                    },
                    {
                      key: 'landscape' as const,
                      label: 'Outdoor & Landscape Zones',
                      desc: `${hydrationPreview.landscapeFeatures.length} balcony / courtyard / garden zone(s) extracted`,
                    },
                  ]
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-start gap-2.5 p-2.5 bg-white border border-[#DDD2C6] rounded-lg cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={hydrateOptions[opt.key]}
                      onChange={(e) =>
                        setHydrateOptions((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                      }
                      className="mt-0.5 accent-[#A64E35]"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#231C18]">{opt.label}</div>
                      <div className="text-[11px] text-[#5A625E]">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
              <div className="bg-white border border-[#DDD2C6] rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-[#231C18]">
                  Synthesized Architectural Program
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] uppercase tracking-wider text-[#5A625E]">Typology</div>
                    <div className="font-semibold text-[#231C18] mt-0.5">
                      {hydrationPreview.propertyType || 'Independent Residence'}
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                    <div className="text-[10px] uppercase tracking-wider text-[#5A625E]">Est. Built-Up</div>
                    <div className="font-mono font-semibold text-[#A64E35] mt-0.5 tabular-nums">
                      {hydrationPreview.estimatedBuiltUpSqFt.toLocaleString()} sq.ft
                    </div>
                  </div>
                </div>
                {staged.extractedFloors && staged.extractedFloors.length >= 2 && (
                  <div className="space-y-1.5 pt-2 border-t border-[#EAE0D5]">
                    <div className="text-[11px] font-semibold text-[#231C18]">
                      Multi-Floor Clusters Detected ({staged.extractedFloors.length})
                    </div>
                    {staged.extractedFloors.map((fl, fIdx) => (
                      <label
                        key={`${fl.label}_${fIdx}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded text-xs cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={fl.selected}
                            onChange={(e) =>
                              setStaged((prev) =>
                                prev && prev.extractedFloors
                                  ? {
                                      ...prev,
                                      extractedFloors: prev.extractedFloors.map((item, i) =>
                                        i === fIdx ? { ...item, selected: e.target.checked } : item
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="accent-[#A64E35]"
                          />
                          <span className="font-medium text-[#231C18]">{fl.label}</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#5A625E] tabular-nums">
                          {fl.rooms.length} rooms · {fl.widthFt}×{fl.heightFt} ft
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {staged.skpMetadata && (
                  <div className="space-y-1.5 pt-2 border-t border-[#EAE0D5] text-[11px]">
                    <div className="font-semibold text-[#231C18]">SketchUp Model Inventory</div>
                    {staged.skpMetadata.componentNames.length > 0 && (
                      <div className="text-[#5A625E]">
                        <span className="font-medium text-[#231C18]">Components:</span>{' '}
                        {staged.skpMetadata.componentNames.slice(0, 8).join(', ')}
                      </div>
                    )}
                    {staged.skpMetadata.materialNames.length > 0 && (
                      <div className="text-[#5A625E]">
                        <span className="font-medium text-[#231C18]">Materials:</span>{' '}
                        {staged.skpMetadata.materialNames.slice(0, 8).join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {staged && workbenchTab === 'canvas' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Interactive Full CAD Sheet + North Marker Calibration Canvas */}
              <div className="lg:col-span-8 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#A64E35]">
                    <Crosshair className="w-3.5 h-3.5" />
                    {aimStep === 'aiming_tip'
                      ? 'Step 2: Click where True North points to aim the red arrow'
                      : 'Step 1: Click on your CAD plan to anchor the North Marker'}
                  </span>
                  <div className="flex items-center gap-2">
                    {staged.pdfPageCount && staged.pdfPageCount > 1 && (
                      <div className="inline-flex items-center gap-1 text-[11px] font-mono bg-[#F7F2EC] border border-[#DDD2C6] px-2 py-0.5 rounded">
                        <span>PDF Page:</span>
                        {Array.from({ length: Math.min(staged.pdfPageCount, 8) }).map((_, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => void handleSwitchPdfPage(i + 1)}
                            className={`px-1.5 py-0.5 rounded cursor-pointer ${
                              staged.pdfPageNumber === i + 1
                                ? 'bg-[#A64E35] text-white'
                                : 'hover:bg-[#EAE0D5] text-[#231C18]'
                            }`}
                          >
                            {i + 1}
                          </button>
                        ))}
                      </div>
                    )}
                    {(staged.cadAst || (staged.detectedColumns && staged.detectedColumns.length > 0)) && (
                      <div className="inline-flex items-center gap-1 text-[10px] font-mono">
                        {(
                          [
                            ['walls', 'Walls', '#1F362C'],
                            ['columns', 'RCC Cols', '#334155'],
                            ['doors', 'Doors', '#D97706'],
                            ['windows', 'Windows', '#0D9488'],
                            ['furniture', 'Furniture', '#B48A3E'],
                          ] as const
                        ).map(([key, label, swatch]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() =>
                              setOverlayToggles((prev) => ({ ...prev, [key]: !prev[key] }))
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 border rounded cursor-pointer whitespace-nowrap ${
                              overlayToggles[key]
                                ? 'bg-white border-[#A64E35] text-[#231C18]'
                                : 'bg-[#F7F2EC] border-[#DDD2C6] text-[#787F7A]'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: overlayToggles[key] ? swatch : '#CBD5E1' }}
                            />
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRoomOverlays((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded cursor-pointer text-[#231C18] whitespace-nowrap"
                    >
                      {showRoomOverlays ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      {showRoomOverlays ? 'Zones: On' : 'Raw CAD'}
                    </button>
                  </div>
                </div>

                <div className="border border-[#DDD2C6] rounded-xl overflow-hidden bg-white">
                  <svg
                    viewBox={`0 0 ${viewW} ${viewH}`}
                    className="w-full h-[380px] cursor-crosshair select-none"
                    onClick={handleCanvasClick}
                  >
                    <rect width={viewW} height={viewH} fill="#FFFFFF" />

                    {/* FULL AUTHENTIC UPLOADED CAD / PDF / SVG / IMAGE DRAWING */}
                    {staged.previewDataUrl && (
                      <image
                        href={staged.previewDataUrl}
                        x={ox}
                        y={oy}
                        width={renderedW}
                        height={renderedH}
                        opacity={0.98}
                        preserveAspectRatio="xMidYMid meet"
                      />
                    )}

                    {/* Color-Coded Detected Double-Line Walls Overlay (9" Exterior vs 6" Inner vs 4.5" Partition) */}
                    {overlayToggles.walls &&
                      (staged.detectedWalls || [])
                        .filter((w) => !w.ignored)
                        .map((w) => {
                          const wallClass =
                            w.wallClass ||
                            (w.kind === 'exterior' || w.thicknessIn >= 7.5
                              ? 'exterior_9in'
                              : w.thicknessIn <= 5.15
                              ? 'partition_4_5in'
                              : 'interior_6in');
                          const scaledW = (w.thicknessIn / 12) * scale;
                          const strokeW =
                            wallClass === 'exterior_9in'
                              ? Math.max(2.8, Math.min(6.4, scaledW))
                              : wallClass === 'partition_4_5in'
                              ? Math.max(1.3, Math.min(3.2, scaledW))
                              : Math.max(2.0, Math.min(4.4, scaledW));
                          const strokeColor =
                            wallClass === 'exterior_9in'
                              ? '#A64E35'
                              : wallClass === 'partition_4_5in'
                              ? '#8C5A3C'
                              : '#334155';
                          return (
                            <line
                              key={w.id}
                              x1={toCanvasX(w.x1Ft)}
                              y1={toCanvasY(w.y1Ft)}
                              x2={toCanvasX(w.x2Ft)}
                              y2={toCanvasY(w.y2Ft)}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                              strokeOpacity={wallClass === 'exterior_9in' ? 0.88 : 0.78}
                              strokeLinecap="round"
                              pointerEvents="none"
                            />
                          );
                        })}

                    {/* Detected Structural RCC Columns Overlay (Slate Hatched Squares) */}
                    {overlayToggles.columns &&
                      (staged.detectedColumns || [])
                        .filter((c) => !c.ignored)
                        .map((c) => {
                          const cw = Math.max(5.5, c.widthFt * scale);
                          const cd = Math.max(5.5, c.depthFt * scale);
                          const cx = toCanvasX(c.xFt);
                          const cy = toCanvasY(c.yFt);
                          return (
                            <g key={c.id} pointerEvents="none">
                              {c.shape === 'circle' ? (
                                <circle
                                  cx={cx}
                                  cy={cy}
                                  r={Math.max(3.5, Math.max(cw, cd) / 2)}
                                  fill="#334155"
                                  fillOpacity={0.85}
                                  stroke="#0F172A"
                                  strokeWidth={1.1}
                                />
                              ) : (
                                <>
                                  <rect
                                    x={cx - cw / 2}
                                    y={cy - cd / 2}
                                    width={cw}
                                    height={cd}
                                    fill="#334155"
                                    fillOpacity={0.82}
                                    stroke="#0F172A"
                                    strokeWidth={1.1}
                                  />
                                  <line
                                    x1={cx - cw / 2}
                                    y1={cy - cd / 2}
                                    x2={cx + cw / 2}
                                    y2={cy + cd / 2}
                                    stroke="#E2E8F0"
                                    strokeWidth={0.7}
                                  />
                                  <line
                                    x1={cx + cw / 2}
                                    y1={cy - cd / 2}
                                    x2={cx - cw / 2}
                                    y2={cy + cd / 2}
                                    stroke="#E2E8F0"
                                    strokeWidth={0.7}
                                  />
                                </>
                              )}
                              <text
                                x={cx + cw / 2 + 2.5}
                                y={cy + 2.5}
                                fontSize="6.5"
                                fontWeight="700"
                                fill="#0F172A"
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {c.code}
                              </text>
                            </g>
                          );
                        })}

                    {/* Translucent Interactive Closed Room Loop Overlays (True Polygons for L-Shaped/Angled Rooms) */}
                    {showRoomOverlays &&
                      staged.rooms.map((r) => {
                        const hasPoly = Boolean(r.polygon && r.polygon.length >= 3);
                        const labelXFt = hasPoly
                          ? r.polygon!.reduce((s, p) => s + p.x, 0) / r.polygon!.length
                          : r.x + r.width / 2;
                        const labelYFt = hasPoly
                          ? r.polygon!.reduce((s, p) => s + p.y, 0) / r.polygon!.length
                          : r.y + r.height / 2;
                        return (
                          <g key={r.id} pointerEvents="none">
                            {hasPoly ? (
                              <polygon
                                points={r.polygon!
                                  .map((p) => `${toCanvasX(p.x).toFixed(1)},${toCanvasY(p.y).toFixed(1)}`)
                                  .join(' ')}
                                fill={staged.previewDataUrl ? '#A64E35' : '#F7F2EC'}
                                fillOpacity={staged.previewDataUrl ? 0.09 : 0.85}
                                stroke="#A64E35"
                                strokeWidth={staged.previewDataUrl ? 1.15 : 1.35}
                                strokeDasharray={staged.previewDataUrl ? '4 2' : undefined}
                              />
                            ) : (
                              <rect
                                x={toCanvasX(r.x)}
                                y={toCanvasY(r.y)}
                                width={r.width * scale}
                                height={r.height * scale}
                                fill={staged.previewDataUrl ? '#A64E35' : '#F7F2EC'}
                                fillOpacity={staged.previewDataUrl ? 0.08 : 0.85}
                                stroke="#A64E35"
                                strokeWidth={staged.previewDataUrl ? 1.1 : 1.35}
                                strokeDasharray={staged.previewDataUrl ? '4 2' : undefined}
                              />
                            )}
                            {r.width * scale > 44 && r.height * scale > 22 && (
                              <g>
                                <rect
                                  x={toCanvasX(labelXFt) - 36}
                                  y={toCanvasY(labelYFt) - 7}
                                  width="72"
                                  height="14"
                                  rx="2"
                                  fill="#FFFFFF"
                                  fillOpacity="0.88"
                                />
                                <text
                                  x={toCanvasX(labelXFt)}
                                  y={toCanvasY(labelYFt) + 3}
                                  textAnchor="middle"
                                  fontSize="8"
                                  fontWeight="600"
                                  fill="#A64E35"
                                  fontFamily="Plus Jakarta Sans, sans-serif"
                                >
                                  {r.name.slice(0, 16)}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}

                    {/* Detected Furniture Footprints (Exact CAD Dimensions & Rotation) */}
                    {overlayToggles.furniture &&
                      (staged.detectedFurniture || [])
                        .filter((f) => !f.ignored)
                        .map((f) => {
                          const fw = Math.max(2, f.widthFt * scale);
                          const fd = Math.max(2, f.depthFt * scale);
                          const cx = toCanvasX(f.xFt);
                          const cy = toCanvasY(f.yFt);
                          const fx = cx - fw / 2;
                          const fy = cy - fd / 2;
                          const rot = f.rotationDeg || 0;
                          return (
                            <g
                              key={f.id}
                              pointerEvents="none"
                              transform={rot !== 0 ? `rotate(${rot} ${cx} ${cy})` : undefined}
                            >
                              <rect
                                x={fx}
                                y={fy}
                                width={fw}
                                height={fd}
                                fill="#B48A3E"
                                fillOpacity={0.22}
                                stroke="#9E533B"
                                strokeWidth={1.1}
                              />
                              {fw > 24 && (
                                <text
                                  x={cx}
                                  y={cy + 2.5}
                                  textAnchor="middle"
                                  fontSize="6.5"
                                  fontWeight="600"
                                  fill="#6E521C"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {f.name.slice(0, 10)}
                                </text>
                              )}
                            </g>
                          );
                        })}

                    {/* Detected Doors (Amber) & Windows (Teal) with Leader Callout Vectors & Schedule Codes */}
                    {(staged.detectedOpenings || [])
                      .filter((o) => !o.ignored)
                      .filter((o) => (o.kind === 'door' ? overlayToggles.doors : overlayToggles.windows))
                      .map((o) => {
                        const cx = toCanvasX(o.xFt);
                        const cy = toCanvasY(o.yFt);
                        const halfPx = Math.max(5, (o.widthFt * scale) / 2);
                        const stroke = o.kind === 'door' ? '#D97706' : '#0D9488';
                        const hasLeader = Boolean(o.leaderFromFt);
                        const lx = hasLeader ? toCanvasX(o.leaderFromFt!.x) : cx;
                        const ly = hasLeader ? toCanvasY(o.leaderFromFt!.y) : cy;
                        return (
                          <g key={o.id} pointerEvents="none">
                            {hasLeader && (
                              <>
                                <line
                                  x1={lx}
                                  y1={ly}
                                  x2={cx}
                                  y2={cy}
                                  stroke={stroke}
                                  strokeWidth={1.0}
                                  strokeDasharray="2.5 2"
                                  strokeOpacity={0.8}
                                />
                                <circle
                                  cx={lx}
                                  cy={ly}
                                  r={7}
                                  fill="#FFFFFF"
                                  fillOpacity={0.92}
                                  stroke={stroke}
                                  strokeWidth={1.1}
                                />
                              </>
                            )}
                            {o.orientation === 'H' ? (
                              <line
                                x1={cx - halfPx}
                                y1={cy}
                                x2={cx + halfPx}
                                y2={cy}
                                stroke={stroke}
                                strokeWidth={o.kind === 'door' ? 3.0 : 3.4}
                                strokeLinecap="round"
                              />
                            ) : (
                              <line
                                x1={cx}
                                y1={cy - halfPx}
                                x2={cx}
                                y2={cy + halfPx}
                                stroke={stroke}
                                strokeWidth={o.kind === 'door' ? 3.0 : 3.4}
                                strokeLinecap="round"
                              />
                            )}
                            <circle cx={cx} cy={cy} r={o.kind === 'door' ? 3.5 : 2.6} fill="#FFFFFF" stroke={stroke} strokeWidth={1.5} />
                            {o.code && (
                              <text
                                x={hasLeader ? lx : cx + 5}
                                y={hasLeader ? ly + 2.5 : cy - 4}
                                textAnchor={hasLeader ? 'middle' : 'start'}
                                fontSize={hasLeader ? '6.8' : '7.5'}
                                fontWeight="700"
                                fill={stroke}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {o.code}
                              </text>
                            )}
                          </g>
                        );
                      })}

                    <rect
                      x={ox}
                      y={oy}
                      width={renderedW}
                      height={renderedH}
                      fill="none"
                      stroke="#A64E35"
                      strokeWidth="1.4"
                      strokeOpacity="0.55"
                      pointerEvents="none"
                    />

                    {/* Interactive North Direction Marker & Aim Vector */}
                    <g pointerEvents="none">
                      <circle
                        cx={mx}
                        cy={my}
                        r="22"
                        fill="#FFFFFF"
                        fillOpacity="0.94"
                        stroke={aimStep === 'aiming_tip' ? '#B42318' : '#A64E35'}
                        strokeWidth="1.75"
                        strokeDasharray={aimStep === 'aiming_tip' ? '4 2' : undefined}
                      />
                      <line
                        x1={mx}
                        y1={my}
                        x2={tipX}
                        y2={tipY}
                        stroke="#B42318"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                      />
                      <g transform={`translate(${mx}, ${my}) rotate(${northAngleDeg})`}>
                        <polygon points="0,-24 6,-10 0,-13 -6,-10" fill="#B42318" />
                        <polygon points="0,16 4,4 0,7 -4,4" fill="#9E533B" />
                      </g>
                      <circle cx={mx} cy={my} r="3.5" fill="#A64E35" />
                      <text
                        x={mx + Math.cos(rad) * (arrowLen + 11)}
                        y={my + Math.sin(rad) * (arrowLen + 11) + 3.5}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill="#B42318"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        N ({northAngleDeg}°)
                      </text>
                    </g>
                  </svg>
                </div>

                {/* Status / CAD Telemetry / Layers / AI Vision Cross-Check Bar */}
                <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[11px] text-[#3F4743] leading-relaxed space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#A64E35] shrink-0 mt-0.5" />
                      <span>{staged.summary}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {staged.cadAst && (
                        <button
                          type="button"
                          onClick={() => setWorkbenchTab('mapper')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Remap Layers
                        </button>
                      )}
                      {staged.previewBase64 && staged.previewMimeType && (
                        <button
                          type="button"
                          onClick={() => void handleRunAiTraceOverCad()}
                          disabled={extractingAi}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-white bg-[#9E533B] hover:bg-[#82652E] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {extractingAi ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {extractingAi
                            ? 'Cross-Checking...'
                            : staged.rooms.length > 0 &&
                                (staged.drawingFormat === 'svg' ||
                                  staged.drawingFormat === 'dxf' ||
                                  staged.drawingFormat === 'dwg')
                              ? 'AI Vision Cross-Check'
                              : 'AI Trace Rooms over Plan'}
                        </button>
                      )}
                    </div>
                  </div>
                  {(staged.unitSystem ||
                    staged.wallThicknessSummary ||
                    (staged.doorArcsDetected ?? 0) > 0 ||
                    stagedFurnitureStats.detected > 0 ||
                    staged.visionCrossChecked) && (
                    <div className="pt-1.5 border-t border-[#DDD2C6] text-[11px] font-mono tabular-nums text-[#3F4743] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {staged.unitSystem && (
                        <span>
                          <strong className="text-[#231C18]">Scale:</strong> {staged.unitSystem.toUpperCase()} ({staged.widthFt}×{staged.heightFt} ft)
                        </span>
                      )}
                      {staged.wallThicknessSummary && (
                        <span>· {staged.wallThicknessSummary.summary}</span>
                      )}
                      {(staged.doorArcsDetected ?? 0) > 0 && (
                        <span className="text-[#B45309]">· {staged.doorArcsDetected} doors</span>
                      )}
                      {(staged.windowSegmentsDetected ?? 0) > 0 && (
                        <span className="text-[#0F766E]">· {staged.windowSegmentsDetected} windows</span>
                      )}
                      {stagedFurnitureStats.detected > 0 && (
                        <span className="text-[#A64E35] font-semibold">
                          · {stagedFurnitureStats.detected} CAD furniture items
                        </span>
                      )}
                      {staged.extractedFloors && staged.extractedFloors.length >= 2 && (
                        <span className="text-[#A64E35] font-semibold">
                          · {staged.extractedFloors.length} floor sheets
                        </span>
                      )}
                      {staged.visionCrossChecked && (
                        <span className="text-[#82652E] font-semibold">· AI Cross-Checked</span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Precision North Calibration Controls */}
              <div className="lg:col-span-4 space-y-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4">
                <div>
                  <div className="text-xs font-semibold text-[#231C18] flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-[#A64E35]" />
                    North Direction Calibration
                  </div>
                  <p className="text-[11px] text-[#5A625E] mt-1 leading-relaxed">
                    {staged.northDetectionDetail}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5A625E]">True North Bearing</span>
                    <span className="font-mono font-semibold text-[#A64E35] tabular-nums">
                      {northAngleDeg}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={northAngleDeg}
                    onChange={(e) => {
                      setNorthAngleDeg(Number(e.target.value));
                      setMarkerSource('manual');
                    }}
                    className="w-full accent-[#A64E35]"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={359}
                      value={northAngleDeg}
                      onChange={(e) => {
                        setNorthAngleDeg(normalizeAngle(Number(e.target.value) || 0));
                        setMarkerSource('manual');
                      }}
                      className="w-20 px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setNorthAngleDeg((a) => normalizeAngle(a - 15));
                        setMarkerSource('manual');
                      }}
                      className="px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded hover:bg-[#EAE0D5] cursor-pointer"
                    >
                      -15°
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNorthAngleDeg((a) => normalizeAngle(a + 15));
                        setMarkerSource('manual');
                      }}
                      className="px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded hover:bg-[#EAE0D5] cursor-pointer"
                    >
                      +15°
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'N Top', deg: 0 },
                    { label: 'N Right', deg: 90 },
                    { label: 'N Down', deg: 180 },
                    { label: 'N Left', deg: 270 },
                  ].map((snap) => (
                    <button
                      key={snap.deg}
                      type="button"
                      onClick={() => {
                        setNorthAngleDeg(snap.deg);
                        setMarkerSource('manual');
                      }}
                      className={`py-1.5 text-[11px] font-mono rounded border cursor-pointer ${
                        northAngleDeg === snap.deg
                          ? 'bg-[#A64E35] text-white border-[#A64E35]'
                          : 'bg-white text-[#231C18] border-[#DDD2C6] hover:bg-[#EAE0D5]'
                      }`}
                    >
                      {snap.label}
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#DDD2C6] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#231C18]">Drawing Envelope (ft)</span>
                    <div className="inline-flex items-center gap-1">
                      {(['ft', 'in', 'm', 'cm', 'mm'] as CadUnitSystem[]).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => {
                            if (staged.cadAst) {
                              recomputeCadLive({ ...cadSolveOptions, unitOverride: u });
                            } else {
                              setStaged((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      unitSystem: u,
                                      unitDetectionNote: `User verified source drawing units as ${u.toUpperCase()}.`,
                                    }
                                  : prev
                              );
                            }
                          }}
                          className={`px-1.5 py-0.5 text-[10px] font-mono rounded border cursor-pointer ${
                            (staged.unitSystem || 'ft') === u
                              ? 'bg-[#A64E35] text-white border-[#A64E35]'
                              : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:bg-[#EAE0D5]'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  {staged.unitDetectionNote && (
                    <div className="text-[10px] text-[#5A625E] leading-snug">
                      {staged.unitDetectionNote}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-[#5A625E]">
                      Width (ft)
                      <input
                        type="number"
                        min={12}
                        max={300}
                        value={staged.widthFt}
                        onChange={(e) => {
                          const nextW = Math.max(12, Number(e.target.value) || 48);
                          setStaged((prev) => {
                            if (!prev) return prev;
                            const rx = nextW / Math.max(1, prev.widthFt);
                            return {
                              ...prev,
                              widthFt: nextW,
                              rooms: prev.rooms.map((r) => ({
                                ...r,
                                x: Number((r.x * rx).toFixed(1)),
                                width: Number(Math.max(3, r.width * rx).toFixed(1)),
                              })),
                            };
                          });
                        }}
                        className="mt-1 w-full px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                      />
                    </label>
                    <label className="text-[11px] text-[#5A625E]">
                      Depth (ft)
                      <input
                        type="number"
                        min={12}
                        max={300}
                        value={staged.heightFt}
                        onChange={(e) => {
                          const nextH = Math.max(12, Number(e.target.value) || 38);
                          setStaged((prev) => {
                            if (!prev) return prev;
                            const ry = nextH / Math.max(1, prev.heightFt);
                            return {
                              ...prev,
                              heightFt: nextH,
                              rooms: prev.rooms.map((r) => ({
                                ...r,
                                y: Number((r.y * ry).toFixed(1)),
                                height: Number(Math.max(3, r.height * ry).toFixed(1)),
                              })),
                            };
                          });
                        }}
                        className="mt-1 w-full px-2 py-1 text-xs font-mono bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                      />
                    </label>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAimStep('placing_anchor');
                    setNorthAngleDeg(0);
                    setMarkerPos({ x: Math.max(4, staged.widthFt - 6), y: 6 });
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs text-[#5A625E] hover:text-[#231C18] bg-white border border-[#DDD2C6] rounded-lg cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Reset North Marker
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#DDD2C6] bg-[#F7F2EC] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5A625E]">
            <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg">
              <button
                type="button"
                onClick={() => setApplyMode('update_current')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  applyMode === 'update_current'
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                Update Active Project
              </button>
              <button
                type="button"
                onClick={() => setApplyMode('create_new')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  applyMode === 'create_new'
                    ? 'bg-white text-[#231C18] shadow-xs'
                    : 'text-[#5A625E]'
                }`}
              >
                Save as New Project
              </button>
            </div>
            {staged && (
              <span className="font-mono tabular-nums">
                N {northAngleDeg}° · {staged.rooms.length} zones
                {stagedFurnitureStats.detected > 0
                  ? ` · ${stagedFurnitureStats.detected} existing furniture audited (${stagedFurnitureStats.fixesNeeded} fixes)`
                  : ` · ${stagedFurnitureStats.total} furniture blocks`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 text-xs font-medium text-[#5A625E] hover:text-[#231C18] bg-white border border-[#DDD2C6] rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!staged || applying}
              onClick={() => void handleConfirmApply('furniture_planner')}
              className="px-3 py-2 text-xs font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Apply &amp; Furniture Audit
            </button>
            <button
              type="button"
              disabled={!staged || applying}
              onClick={() => void handleConfirmApply('drawing_studio')}
              className="px-3 py-2 text-xs font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#A64E35] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Apply to CAD Studio
            </button>
            <button
              type="button"
              disabled={!staged || applying}
              onClick={() => void handleConfirmApply('reports')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              Apply &amp; Vastu Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
