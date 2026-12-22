import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Layers,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { getFloorBounds, getRoomSpatialZone } from '../engine/geometryEngine';
import { FloorPlan, RoomEntity } from '../types/vastu';

interface CadDiagnosticsDrawerProps {
  floor: FloorPlan;
  northAngleDeg: number;
  northConfirmed: boolean;
  onClose: () => void;
  onSelectRoom: (roomId: string) => void;
  onRepairCoordinates: (repairedRooms: RoomEntity[]) => Promise<void>;
}

interface RoomGeometryAudit {
  room: RoomEntity;
  areaSqFt: number;
  centroid: { x: number; y: number };
  direction16: string;
  azimuthDeg: number;
  warnings: string[];
  severity: 'ok' | 'warn' | 'error';
}

export function computeFloorGeometryDiagnostics(
  floor: FloorPlan,
  northAngleDeg: number,
  northConfirmed: boolean
) {
  const bounds = getFloorBounds(floor);
  const rooms = floor.rooms || [];
  const audits: RoomGeometryAudit[] = [];
  const globalWarnings: string[] = [];

  if (!northConfirmed) {
    globalWarnings.push(
      `True North (${northAngleDeg}°) is not yet locked — directional 16-zone sectors may be rotated.`
    );
  }

  if (rooms.length === 0) {
    globalWarnings.push(
      '0 room polygons mapped on this floor. Use "AI Trace Rooms" or "Add Room" to place Vastu zones over the uploaded CAD/PDF underlay.'
    );
  }

  if (floor.rasterPreviewDataUrl && floor.rasterPreviewDataUrl.length > 340_000) {
    globalWarnings.push(
      `CAD preview data URL is ${Math.round(floor.rasterPreviewDataUrl.length / 1024)} KB (cached locally for crisp canvas rendering; cloud sync stores compact metadata).`
    );
  }

  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    const warnings: string[] = [];
    const areaSqFt = Number((Math.max(0, r.width) * Math.max(0, r.height)).toFixed(1));
    const centroid = {
      x: Number((r.x + r.width / 2).toFixed(2)),
      y: Number((r.y + r.height / 2).toFixed(2)),
    };
    const spatial = getRoomSpatialZone(r, bounds, northAngleDeg);

    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.width) || !Number.isFinite(r.height)) {
      warnings.push('Non-finite NaN/Infinity coordinate detected');
    }
    if (r.x < -0.1 || r.y < -0.1 || r.x + r.width > floor.widthFt + 0.5 || r.y + r.height > floor.heightFt + 0.5) {
      warnings.push(
        `Exceeds floor envelope (0..${floor.widthFt} × 0..${floor.heightFt} ft)`
      );
    }
    if (r.width < 2 || r.height < 2 || areaSqFt < 12) {
      warnings.push(`Unusually small geometry (${r.width}×${r.height} ft = ${areaSqFt} sq ft)`);
    }

    // Check overlap with other rooms (> 20% of smaller room)
    for (let j = 0; j < rooms.length; j++) {
      if (i === j) continue;
      const o = rooms[j];
      const interW = Math.min(r.x + r.width, o.x + o.width) - Math.max(r.x, o.x);
      const interH = Math.min(r.y + r.height, o.y + o.height) - Math.max(r.y, o.y);
      if (interW > 0.25 && interH > 0.25) {
        const interArea = interW * interH;
        const minArea = Math.max(1, Math.min(r.width * r.height, o.width * o.height));
        const ratio = interArea / minArea;
        if (ratio > 0.2) {
          warnings.push(`Overlaps "${o.name}" by ${Math.round(ratio * 100)}%`);
        }
      }
    }

    const severity: 'ok' | 'warn' | 'error' = warnings.some((w) =>
      /NaN|Exceeds|small/i.test(w)
    )
      ? 'error'
      : warnings.length > 0
        ? 'warn'
        : 'ok';

    audits.push({
      room: r,
      areaSqFt,
      centroid,
      direction16: spatial.direction16,
      azimuthDeg: spatial.azimuthDeg,
      warnings,
      severity,
    });
  }

  const issueCount =
    globalWarnings.length + audits.filter((a) => a.warnings.length > 0).length;

  return { bounds, audits, globalWarnings, issueCount };
}

export const CadDiagnosticsDrawer: React.FC<CadDiagnosticsDrawerProps> = ({
  floor,
  northAngleDeg,
  northConfirmed,
  onClose,
  onSelectRoom,
  onRepairCoordinates,
}) => {
  const [activeTab, setActiveTab] = useState<'raw_json' | 'geometry_audit' | 'layers_text'>('raw_json');
  const [jsonScope, setJsonScope] = useState<'full_extraction' | 'rooms_only'>('full_extraction');
  const [searchFilter, setSearchFilter] = useState('');
  const [copied, setCopied] = useState(false);
  const [repairing, setRepairing] = useState(false);

  const diagnostics = useMemo(
    () => computeFloorGeometryDiagnostics(floor, northAngleDeg, northConfirmed),
    [floor, northAngleDeg, northConfirmed]
  );

  const rawJsonObject = useMemo(() => {
    const mappedRoomsPayload = diagnostics.audits.map((a) => ({
      id: a.room.id,
      name: a.room.name,
      roomType: a.room.roomType,
      coordinatesFt: {
        x: a.room.x,
        y: a.room.y,
        width: a.room.width,
        height: a.room.height,
        centroidX: a.centroid.x,
        centroidY: a.centroid.y,
      },
      areaSqFt: a.areaSqFt,
      vastuMapping: {
        direction16: a.direction16,
        azimuthDeg: a.azimuthDeg,
        doorWall: a.room.doorWall || null,
        furnitureCount: (a.room.furniture || []).length,
      },
      validationStatus: a.severity,
      validationWarnings: a.warnings,
    }));

    if (jsonScope === 'rooms_only') {
      return {
        floorId: floor.id,
        sourceFileName: floor.sourceFileName || null,
        drawingFormat: floor.drawingFormat,
        envelopeFt: { widthFt: floor.widthFt, heightFt: floor.heightFt },
        northAngleDeg,
        mappedRooms: mappedRoomsPayload,
      };
    }

    return {
      extractionMetadata: floor.cadDiagnostics || {
        fileName: floor.sourceFileName || `${floor.label} (Template / Live Floor)`,
        drawingFormat: floor.drawingFormat,
        parserSource: floor.drawingFormat === 'template' ? 'starter_template' : 'live_floor_state',
        northDetected: northConfirmed,
        detectedNorthAngleDeg: northAngleDeg,
        note: 'Upload a CAD/SVG/DXF/PDF file to capture full raw parser telemetry alongside live geometry.',
      },
      coordinateFrame: {
        floorId: floor.id,
        floorLabel: floor.label,
        envelopeFt: { widthFt: floor.widthFt, heightFt: floor.heightFt },
        computedBoundsFt: diagnostics.bounds,
        northAngleDeg,
        northConfirmed,
        northMarkerFt: floor.northMarker || null,
        hasUnderlayPreview: Boolean(floor.rasterPreviewDataUrl),
        underlayPreviewBytes: floor.rasterPreviewDataUrl?.length || 0,
      },
      cadLayers: floor.cadLayerSummary || floor.cadDiagnostics?.layerNames || [],
      extractedTextAnnotations: floor.cadDiagnostics?.rawTextAnnotations || [],
      globalValidationWarnings: diagnostics.globalWarnings,
      mappedRooms: mappedRoomsPayload,
    };
  }, [floor, northAngleDeg, northConfirmed, diagnostics, jsonScope]);

  const formattedJson = useMemo(() => {
    const raw = JSON.stringify(rawJsonObject, null, 2);
    if (!searchFilter.trim()) return raw;
    const needle = searchFilter.trim().toLowerCase();
    const lines = raw.split('\n');
    const matched = lines.filter((line) => line.toLowerCase().includes(needle));
    return matched.length > 0
      ? matched.join('\n')
      : `// No JSON lines matched filter "${searchFilter}"`;
  }, [rawJsonObject, searchFilter]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(rawJsonObject, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(rawJsonObject, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(floor.sourceFileName || floor.label || 'floor_plan').replace(/[^a-zA-Z0-9_-]/g, '_')}_cad_diagnostics.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAutoClampCoordinates = async () => {
    setRepairing(true);
    try {
      const repaired = (floor.rooms || []).map((r) => {
        const safeW = Math.max(4, Math.min(floor.widthFt, Number.isFinite(r.width) ? r.width : 12));
        const safeH = Math.max(4, Math.min(floor.heightFt, Number.isFinite(r.height) ? r.height : 10));
        const safeX = Number(
          Math.max(0, Math.min(floor.widthFt - safeW, Number.isFinite(r.x) ? r.x : 0)).toFixed(1)
        );
        const safeY = Number(
          Math.max(0, Math.min(floor.heightFt - safeH, Number.isFinite(r.y) ? r.y : 0)).toFixed(1)
        );
        return {
          ...r,
          x: safeX,
          y: safeY,
          width: Number(safeW.toFixed(1)),
          height: Number(safeH.toFixed(1)),
        };
      });
      await onRepairCoordinates(repaired);
    } finally {
      setRepairing(false);
    }
  };

  const hasOutOfBoundsOrInvalid = diagnostics.audits.some((a) => a.severity === 'error');
  const rawLayers = floor.cadLayerSummary || floor.cadDiagnostics?.layerNames || [];
  const rawTextAnnotations = floor.cadDiagnostics?.rawTextAnnotations || [];

  return (
    <div className="bg-white border border-[#A64E35]/30 rounded-xl overflow-hidden shadow-sm">
      {/* Header */}
      <div className="px-5 py-3.5 bg-[#F7F2EC] border-b border-[#DDD2C6] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Code2 className="w-4 h-4 text-[#A64E35]" />
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18]">
              CAD / SVG / DXF / PDF Extraction Diagnostic Inspector
            </h3>
            <p className="text-[11px] text-[#5A625E]">
              Inspect raw parsed JSON, room coordinates, bounds validation, CAD layers, and vector text mapping for{' '}
              <span className="font-mono text-[#231C18]">
                {floor.sourceFileName || floor.label}
              </span>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-[#EAE0D5] rounded-lg border border-[#DDD2C6]">
            <button
              type="button"
              onClick={() => setActiveTab('raw_json')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                activeTab === 'raw_json' ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E]'
              }`}
            >
              Raw Extracted JSON
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('geometry_audit')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                activeTab === 'geometry_audit' ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E]'
              }`}
            >
              Coordinate Audit ({diagnostics.audits.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('layers_text')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                activeTab === 'layers_text' ? 'bg-white text-[#231C18] shadow-xs' : 'text-[#5A625E]'
              }`}
            >
              Layers &amp; Text ({rawLayers.length + rawTextAnnotations.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#5A625E] hover:text-[#231C18] hover:bg-[#EAE0D5] rounded-lg cursor-pointer"
            aria-label="Close CAD Diagnostics"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Global Parsing Warnings Strip */}
      {diagnostics.globalWarnings.length > 0 && (
        <div className="px-5 py-2.5 bg-[#FDF8EC] border-b border-[#DFC9B8] space-y-1">
          {diagnostics.globalWarnings.map((w, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-[#7A5616]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: RAW EXTRACTED JSON */}
      {activeTab === 'raw_json' && (
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#7A827E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter JSON lines (e.g., direction16, warning, bedroom)..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
                />
              </div>
              <select
                value={jsonScope}
                onChange={(e) => setJsonScope(e.target.value as 'full_extraction' | 'rooms_only')}
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-[#231C18]"
              >
                <option value="full_extraction">Full Extraction + Geometry JSON</option>
                <option value="rooms_only">Room Coordinates Only</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyJson()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#9E533B]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied JSON' : 'Copy JSON'}
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Diagnostic .JSON
              </button>
            </div>
          </div>

          <pre className="bg-[#161917] text-[#E6E3D8] font-mono text-[11px] leading-relaxed p-4 rounded-lg overflow-auto max-h-96 border border-[#2C322E]">
            {formattedJson}
          </pre>
        </div>
      )}

      {/* TAB 2: COORDINATE & GEOMETRY AUDIT TABLE */}
      {activeTab === 'geometry_audit' && (
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-mono tabular-nums text-[#5A625E]">
              Envelope: <strong className="text-[#231C18]">{floor.widthFt} × {floor.heightFt} ft</strong> · Format:{' '}
              <strong className="text-[#231C18] uppercase">{floor.drawingFormat}</strong> · True North:{' '}
              <strong className="text-[#A64E35]">{northAngleDeg}°</strong>
            </div>
            {hasOutOfBoundsOrInvalid && (
              <button
                type="button"
                disabled={repairing}
                onClick={() => void handleAutoClampCoordinates()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Wrench className="w-3.5 h-3.5" />
                {repairing ? 'Clamping...' : 'Auto-Clamp Out-of-Bounds Coordinates'}
              </button>
            )}
          </div>

          {diagnostics.audits.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#5A625E]">
              No rooms mapped on this floor yet. Upload a drawing or click &ldquo;Add Room&rdquo; to inspect room geometry coordinates.
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#DDD2C6] rounded-lg">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#F7F2EC] border-b border-[#DDD2C6] text-[#5A625E]">
                    <th className="py-2 px-3 font-medium">Room Name</th>
                    <th className="py-2 px-3 font-medium">Type</th>
                    <th className="py-2 px-3 font-medium">Origin (X, Y ft)</th>
                    <th className="py-2 px-3 font-medium">Size (W × H ft)</th>
                    <th className="py-2 px-3 font-medium">Zone 16</th>
                    <th className="py-2 px-3 font-medium">Geometry Diagnostic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0D5]">
                  {diagnostics.audits.map((a) => (
                    <tr
                      key={a.room.id}
                      onClick={() => onSelectRoom(a.room.id)}
                      className="hover:bg-[#F7F2EC] cursor-pointer"
                    >
                      <td className="py-2 px-3 font-medium text-[#231C18]">{a.room.name}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#5A625E]">{a.room.roomType}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#231C18]">
                        ({a.room.x}, {a.room.y})
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#231C18]">
                        {a.room.width} × {a.room.height}{' '}
                        <span className="text-[#7A827E]">({a.areaSqFt} ft²)</span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#A64E35]">
                        {a.direction16} ({a.azimuthDeg}°)
                      </td>
                      <td className="py-2 px-3">
                        {a.warnings.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-[#9E533B]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Valid
                          </span>
                        ) : (
                          <div className="space-y-0.5 text-[11px] text-[#B42318]">
                            {a.warnings.map((w, wi) => (
                              <div key={wi}>{w}</div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CAD LAYERS & RAW TEXT ANNOTATIONS */}
      {activeTab === 'layers_text' && (
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#231C18] inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#A64E35]" />
                Extracted CAD Layers ({rawLayers.length})
              </span>
              {floor.cadDiagnostics?.entityCount !== undefined && (
                <span className="font-mono text-[11px] text-[#5A625E]">
                  {floor.cadDiagnostics.entityCount} entities
                </span>
              )}
            </div>
            {rawLayers.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {rawLayers.map((layer) => (
                  <span
                    key={layer}
                    className="px-2 py-0.5 font-mono text-[11px] bg-white border border-[#DDD2C6] rounded text-[#231C18]"
                  >
                    {layer}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[#5A625E]">
                No DXF/DWG layer table captured on this floor (upload an ASCII `.dxf` file to inspect CAD layers).
              </p>
            )}
          </div>

          <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-2.5">
            <div className="font-semibold text-[#231C18]">
              Raw Vector Text Annotations ({rawTextAnnotations.length})
            </div>
            {rawTextAnnotations.length > 0 ? (
              <div className="max-h-48 overflow-y-auto divide-y divide-[#EAE0D5] font-mono text-[11px]">
                {rawTextAnnotations.slice(0, 40).map((t, idx) => (
                  <div key={idx} className="py-1 flex items-center justify-between gap-2">
                    <span className="text-[#231C18] truncate">{t.text}</span>
                    {t.xNorm !== undefined && t.yNorm !== undefined && (
                      <span className="text-[#7A827E] shrink-0">
                        ({Math.round(t.xNorm * 100)}%, {Math.round(t.yNorm * 100)}%)
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#5A625E]">
                No vector text layer annotations captured yet. Upload a PDF, SVG, or DXF drawing to inspect extracted room strings and normalized coordinates.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
