import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  Compass,
  Crosshair,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  PenTool,
  RotateCcw,
  RotateCw,
  Satellite,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  computeInsetPolygon,
  computePolygonBounds,
  feetToMeters,
  GeoPoint,
  getBearingDirection8,
  projectGeoPolygonToFeet,
} from '../engine/siteGeometryEngine';
import { VastuProject } from '../types/vastu';

interface SiteMapViewProps {
  project: VastuProject;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
}

interface CityPreset {
  label: string;
  lat: number;
  lng: number;
}

const SITE_PRESETS: CityPreset[] = [
  { label: 'Bengaluru (Indiranagar)', lat: 12.9784, lng: 77.6408 },
  { label: 'Mumbai (Bandra)', lat: 19.0596, lng: 72.8295 },
  { label: 'New Delhi (Vasant Vihar)', lat: 28.5603, lng: 77.1617 },
  { label: 'Pune (Koregaon Park)', lat: 18.5362, lng: 73.8939 },
  { label: 'Hyderabad (Jubilee Hills)', lat: 17.4319, lng: 78.4071 },
  { label: 'Jaipur (Civil Lines)', lat: 26.9068, lng: 75.7834 },
  { label: 'San Francisco', lat: 37.7749, lng: -122.4194 },
];

function resolveInitialSiteCoords(location: string): GeoPoint {
  const loc = (location || '').toLowerCase();
  if (loc.includes('mumbai')) return { lat: 19.0596, lng: 72.8295 };
  if (loc.includes('delhi')) return { lat: 28.5603, lng: 77.1617 };
  if (loc.includes('pune')) return { lat: 18.5362, lng: 73.8939 };
  if (loc.includes('hyderabad')) return { lat: 17.4319, lng: 78.4071 };
  if (loc.includes('jaipur')) return { lat: 26.9068, lng: 75.7834 };
  if (loc.includes('chennai')) return { lat: 13.0827, lng: 80.2707 };
  if (loc.includes('san francisco')) return { lat: 37.7749, lng: -122.4194 };
  return { lat: 12.9784, lng: 77.6408 };
}

function buildOffsetGeoPolygon(
  center: GeoPoint,
  offsetsFt: Array<{ dx: number; dy: number }>,
  rotationDeg = 0
): GeoPoint[] {
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ftPerDegLat = (Math.PI / 180) * 20902231;
  const ftPerDegLng = ftPerDegLat * Math.cos((center.lat * Math.PI) / 180);
  return offsetsFt.map(({ dx, dy }) => {
    const rx = dx * c - dy * s;
    const ry = dx * s + dy * c;
    return {
      lat: center.lat - ry / ftPerDegLat,
      lng: center.lng + rx / ftPerDegLng,
    };
  });
}

function formatPlotShapeLabel(shape: string): string {
  switch (shape) {
    case 'square':
      return 'Square';
    case 'rectangle':
      return 'Rectangle';
    case 'trapezoid':
      return 'Trapezoid';
    case 'l_shape':
      return 'L-Shape';
    case 'corner_cut_ne':
      return 'NE Corner Cut';
    case 'corner_cut_sw':
      return 'SW Corner Cut';
    default:
      return 'Irregular';
  }
}

const MapPanController: React.FC<{ target: { lat: number; lng: number; seq: number } | null }> = ({
  target,
}) => {
  const map = useMap();
  useEffect(() => {
    if (map && target) {
      map.panTo({ lat: target.lat, lng: target.lng });
    }
  }, [map, target]);
  return null;
};

interface MapOverlayInstance {
  setMap: (map: unknown | null) => void;
}

interface GoogleMapsOverlayCtor {
  new (options: Record<string, unknown>): MapOverlayInstance;
}

interface GoogleMapsRuntime {
  maps?: {
    Polygon?: GoogleMapsOverlayCtor;
    Polyline?: GoogleMapsOverlayCtor;
  };
}

/**
 * Renders the traced satellite parcel polygon, active edge highlight, and setback envelope
 * using native google.maps.Polygon / Polyline stored in refs (zero legacy Drawing Library).
 */
const SatellitePolygonOverlay: React.FC<{
  vertices: GeoPoint[];
  setbackAvgFt: number;
  highlightEdgeIdx: number | null;
}> = ({ vertices, setbackAvgFt, highlightEdgeIdx }) => {
  const map = useMap();
  const polygonRef = useRef<MapOverlayInstance | null>(null);
  const polylineRef = useRef<MapOverlayInstance | null>(null);
  const setbackPolyRef = useRef<MapOverlayInstance | null>(null);
  const edgeLineRef = useRef<MapOverlayInstance | null>(null);

  const vertexKey = useMemo(
    () => vertices.map((v) => `${v.lat.toFixed(7)},${v.lng.toFixed(7)}`).join('|'),
    [vertices]
  );

  useEffect(() => {
    const gMaps = (window as unknown as { google?: GoogleMapsRuntime }).google?.maps;
    if (!map || !gMaps?.Polygon || !gMaps?.Polyline) return;

    // Clean up previous overlays cleanly
    if (polygonRef.current) {
      polygonRef.current.setMap(null);
      polygonRef.current = null;
    }
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (setbackPolyRef.current) {
      setbackPolyRef.current.setMap(null);
      setbackPolyRef.current = null;
    }
    if (edgeLineRef.current) {
      edgeLineRef.current.setMap(null);
      edgeLineRef.current = null;
    }

    if (vertices.length === 2) {
      polylineRef.current = new gMaps.Polyline({
        path: vertices,
        strokeColor: '#DF8565',
        strokeOpacity: 0.95,
        strokeWeight: 2.5,
        clickable: false,
        map,
      });
    } else if (vertices.length >= 3) {
      polygonRef.current = new gMaps.Polygon({
        paths: vertices,
        strokeColor: '#DF8565',
        strokeOpacity: 0.96,
        strokeWeight: 2.5,
        fillColor: '#A64E35',
        fillOpacity: 0.3,
        clickable: false,
        map,
      });

      // Compute inward setback ring projected back to WGS84 for live visual preview
      const proj = projectGeoPolygonToFeet(vertices, 0);
      if (proj && setbackAvgFt > 0.5) {
        const insetRaw = computeInsetPolygon(proj.rawCenteredFt, setbackAvgFt);
        if (insetRaw.length >= 3) {
          const ftPerDegLat = (Math.PI / 180) * 20902231;
          const ftPerDegLng = ftPerDegLat * Math.cos((proj.centroidGeo.lat * Math.PI) / 180);
          const insetGeo = insetRaw.map((p) => ({
            lat: proj.centroidGeo.lat - p.y / ftPerDegLat,
            lng: proj.centroidGeo.lng + p.x / ftPerDegLng,
          }));
          setbackPolyRef.current = new gMaps.Polygon({
            paths: insetGeo,
            strokeColor: '#F7F2EC',
            strokeOpacity: 0.8,
            strokeWeight: 1.5,
            fillOpacity: 0,
            clickable: false,
            map,
          });
        }
      }

      if (highlightEdgeIdx !== null && highlightEdgeIdx >= 0 && highlightEdgeIdx < vertices.length) {
        const a = vertices[highlightEdgeIdx];
        const b = vertices[(highlightEdgeIdx + 1) % vertices.length];
        edgeLineRef.current = new gMaps.Polyline({
          path: [a, b],
          strokeColor: '#E05A47',
          strokeOpacity: 1,
          strokeWeight: 4,
          clickable: false,
          zIndex: 10,
          map,
        });
      }
    }

    return () => {
      if (polygonRef.current) polygonRef.current.setMap(null);
      if (polylineRef.current) polylineRef.current.setMap(null);
      if (setbackPolyRef.current) setbackPolyRef.current.setMap(null);
      if (edgeLineRef.current) edgeLineRef.current.setMap(null);
    };
  }, [map, vertexKey, setbackAvgFt, highlightEdgeIdx]);

  return null;
};

/** Interactive SVG fallback tracer when VITE_GOOGLE_MAPS_API_KEY is not active */
const FallbackSvgParcelTracer: React.FC<{
  sitePos: GeoPoint;
  vertices: GeoPoint[];
  traceMode: boolean;
  draftBearing: number;
  setbackAvgFt: number;
  highlightEdgeIdx: number | null;
  onAddVertex: (pt: GeoPoint) => void;
}> = ({ sitePos, vertices, traceMode, draftBearing, setbackAvgFt, highlightEdgeIdx, onAddVertex }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scaleSpanFt = 180; // 180ft x 180ft drafting box
  const ftPerDegLat = (Math.PI / 180) * 20902231;
  const ftPerDegLng = ftPerDegLat * Math.cos((sitePos.lat * Math.PI) / 180);

  const localPts = useMemo(
    () =>
      vertices.map((v) => ({
        x: (v.lng - sitePos.lng) * ftPerDegLng,
        y: -(v.lat - sitePos.lat) * ftPerDegLat,
      })),
    [vertices, sitePos.lat, sitePos.lng, ftPerDegLat, ftPerDegLng]
  );

  const insetLocal = useMemo(() => {
    if (localPts.length < 3) return [];
    return computeInsetPolygon(localPts, setbackAvgFt);
  }, [localPts, setbackAvgFt]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!traceMode || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const dxFt = (nx - 0.5) * scaleSpanFt;
    const dyFt = (ny - 0.5) * scaleSpanFt;
    onAddVertex({
      lat: sitePos.lat - dyFt / ftPerDegLat,
      lng: sitePos.lng + dxFt / ftPerDegLng,
    });
  };

  return (
    <div className="relative h-full w-full bg-[#1B2621] flex flex-col items-center justify-center overflow-hidden">
      <svg
        ref={svgRef}
        viewBox="-90 -90 180 180"
        onClick={handleSvgClick}
        className={`w-full h-full ${traceMode ? 'cursor-crosshair' : 'cursor-default'}`}
      >
        {/* Fine survey grid */}
        <defs>
          <pattern id="surveyGridMinor" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#283A32" strokeWidth="0.35" />
          </pattern>
          <pattern id="surveyGridMajor" width="50" height="50" patternUnits="userSpaceOnUse">
            <rect width="50" height="50" fill="url(#surveyGridMinor)" />
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#365044" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect x="-90" y="-90" width="180" height="180" fill="url(#surveyGridMajor)" />

        {/* Scale bar indicator */}
        <g transform="translate(-80, 78)">
          <line x1="0" y1="0" x2="20" y2="0" stroke="#B5A89C" strokeWidth="1" />
          <line x1="0" y1="-2.5" x2="0" y2="2.5" stroke="#B5A89C" strokeWidth="0.8" />
          <line x1="20" y1="-2.5" x2="20" y2="2.5" stroke="#B5A89C" strokeWidth="0.8" />
          <text x="10" y="-4" textAnchor="middle" fontSize="4" fill="#B5A89C" fontFamily="JetBrains Mono, monospace">
            20 ft
          </text>
        </g>

        {/* Subtle north indicator */}
        <g transform={`translate(-76, -72) rotate(${draftBearing})`}>
          <circle cx="0" cy="0" r="8" fill="#161210" stroke="#DF8565" strokeWidth="0.6" />
          <polygon points="0,-6 2.5,2 0,0.5 -2.5,2" fill="#E05A47" />
        </g>

        {/* Polygon fill & edges */}
        {localPts.length >= 3 && (
          <polygon
            points={localPts.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="#1E4D38"
            fillOpacity="0.45"
            stroke="#DF8565"
            strokeWidth="1.2"
          />
        )}
        {insetLocal.length >= 3 && (
          <polygon
            points={insetLocal.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="#F7F2EC"
            strokeOpacity="0.65"
            strokeWidth="0.7"
            strokeDasharray="2 1.5"
          />
        )}
        {localPts.length === 2 && (
          <line
            x1={localPts[0].x}
            y1={localPts[0].y}
            x2={localPts[1].x}
            y2={localPts[1].y}
            stroke="#DF8565"
            strokeWidth="1.1"
          />
        )}
        {highlightEdgeIdx !== null && localPts.length >= 3 && localPts[highlightEdgeIdx] && (
          <line
            x1={localPts[highlightEdgeIdx].x}
            y1={localPts[highlightEdgeIdx].y}
            x2={localPts[(highlightEdgeIdx + 1) % localPts.length].x}
            y2={localPts[(highlightEdgeIdx + 1) % localPts.length].y}
            stroke="#E05A47"
            strokeWidth="2"
          />
        )}
        {localPts.map((p, idx) => (
          <g key={idx}>
            <circle cx={p.x} cy={p.y} r="2.6" fill="#DF8565" stroke="#161210" strokeWidth="0.8" />
            <text
              x={p.x}
              y={p.y - 4.2}
              textAnchor="middle"
              fontSize="4.2"
              fontWeight="700"
              fill="#F7F2EC"
              fontFamily="JetBrains Mono, monospace"
            >
              P{idx + 1}
            </text>
          </g>
        ))}
      </svg>

      <div className="absolute bottom-3 left-3 bg-[#161210]/92 border border-[#3B2E27] rounded-md px-3 py-1.5 text-[11px] text-[#B8C5BD] pointer-events-none">
        {traceMode
          ? 'Click corners on the survey grid to trace an irregular plot boundary (satellite key optional).'
          : 'Enable Trace Plot mode or load a preset shape to outline your parcel.'}
      </div>
    </div>
  );
};

export const SiteMapView: React.FC<SiteMapViewProps> = ({
  project,
  onUpdateProject,
}) => {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const initialCoords = useMemo(
    () => project.siteData.geoCoordinates || resolveInitialSiteCoords(project.location),
    [project.siteData.geoCoordinates, project.location]
  );

  const [sitePos, setSitePos] = useState<GeoPoint>(initialCoords);
  const [panTarget, setPanTarget] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'satellite' | 'roadmap'>('hybrid');
  const [showPlotOverlay, setShowPlotOverlay] = useState(true);
  const [interactionMode, setInteractionMode] = useState<'pin' | 'trace'>('trace');
  const [boundaryVertices, setBoundaryVertices] = useState<GeoPoint[]>(
    project.siteData.plotBoundaryGeo || []
  );
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(
    project.siteData.plotReferenceEdgeIdx ?? null
  );
  const [draftBearing, setDraftBearing] = useState<number>(
    project.siteData.satelliteBearingDeg ?? project.northAngleDeg
  );
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  // Google Maps Grounding state (gemini-4-hydrogen + googleMaps tool)
  const [mapsQuery, setMapsQuery] = useState(
    'Analyze nearby arterial roads, parks, lakes or water bodies, temples, and neighborhood orientation around this plot for Site Vastu.'
  );
  const [mapsLoading, setMapsLoading] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [mapsResult, setMapsResult] = useState<{
    answer: string;
    places: Array<{ title: string; uri: string; snippets: string[] }>;
  } | null>(null);

  // Google Search Grounding state (gemini-4-hydrogen + googleSearch tool)
  const [searchQuery, setSearchQuery] = useState(
    `Local residential building setbacks, FAR, solar orientation & prevailing wind climate for ${
      project.location || 'Bengaluru, Karnataka'
    }`
  );
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<{
    answer: string;
    sources: Array<{ title: string; uri: string }>;
    searchQueries: string[];
  } | null>(null);

  // Keep state synced when switching projects
  useEffect(() => {
    const resolved = project.siteData.geoCoordinates || resolveInitialSiteCoords(project.location);
    setSitePos(resolved);
    setPanTarget({ ...resolved, seq: Date.now() });
    setDraftBearing(project.siteData.satelliteBearingDeg ?? project.northAngleDeg);
    setBoundaryVertices(project.siteData.plotBoundaryGeo || []);
    setSelectedEdgeIdx(project.siteData.plotReferenceEdgeIdx ?? null);
    setSearchQuery(
      `Local residential building setbacks, FAR, solar orientation & prevailing wind climate for ${
        project.location || 'Bengaluru, Karnataka'
      }`
    );
    setSyncMessage(null);
    setMapsError(null);
    setSearchError(null);
    setMapsResult(null);
    setSearchResult(null);
  }, [project.id]);

  useEffect(() => {
    setDraftBearing(project.siteData.satelliteBearingDeg ?? project.northAngleDeg);
  }, [project.northAngleDeg, project.siteData.satelliteBearingDeg]);

  const isFinalized = project.status === 'finalized';

  const setbackAvgFt = useMemo(() => {
    const f = project.siteData.setbackFrontFt ?? 8;
    const r = project.siteData.setbackRearFt ?? 6;
    const l = project.siteData.setbackLeftFt ?? 5;
    const ri = project.siteData.setbackRightFt ?? 7;
    return Math.max(0, (f + r + l + ri) / 4);
  }, [
    project.siteData.setbackFrontFt,
    project.siteData.setbackRearFt,
    project.siteData.setbackLeftFt,
    project.siteData.setbackRightFt,
  ]);

  const projectedPlot = useMemo(
    () => projectGeoPolygonToFeet(boundaryVertices, draftBearing),
    [boundaryVertices, draftBearing]
  );

  const persistCoords = (next: GeoPoint, extraLocation?: string) => {
    setSitePos(next);
    if (isFinalized) return;
    void onUpdateProject({
      ...(extraLocation ? { location: extraLocation } : {}),
      siteData: {
        ...project.siteData,
        geoCoordinates: next,
      },
    });
  };

  const handleMapClick = (ll: GeoPoint) => {
    if (interactionMode === 'trace') {
      setBoundaryVertices((prev) => [...prev, ll]);
      setSyncMessage(null);
    } else {
      persistCoords(ll);
    }
  };

  const handleMoveVertex = (idx: number, next: GeoPoint) => {
    setBoundaryVertices((prev) => prev.map((v, i) => (i === idx ? next : v)));
    setSyncMessage(null);
  };

  const handleApplyEdgeBearing = (edgeIdx: number) => {
    if (!projectedPlot) return;
    const rawBearing = projectedPlot.edgeBearingsDeg[edgeIdx];
    if (typeof rawBearing !== 'number') return;
    // Align selected edge as horizontal/front axis relative to True North
    const snapped = ((Math.round(rawBearing) % 360) + 360) % 360;
    // Convert edge direction to building-north rotation (perpendicular clockwise if front edge)
    const northOffset = ((snapped - 90) % 360 + 360) % 360;
    setSelectedEdgeIdx(edgeIdx);
    setDraftBearing(northOffset);
    setSyncMessage(
      `Aligned Edge E${edgeIdx + 1} (${Math.round(rawBearing)}° ${getBearingDirection8(rawBearing)}) as front frontage → Draft North ${northOffset}°. Click Sync to save.`
    );
  };

  const handleLoadPlotPreset = (preset: 'rect' | 'l_shape' | 'ne_cut') => {
    const base = sitePos;
    let pts: Array<{ dx: number; dy: number }> = [];
    if (preset === 'rect') {
      pts = [
        { dx: -25, dy: -32 },
        { dx: 25, dy: -32 },
        { dx: 25, dy: 32 },
        { dx: -25, dy: 32 },
      ];
    } else if (preset === 'l_shape') {
      pts = [
        { dx: -28, dy: -32 },
        { dx: 28, dy: -32 },
        { dx: 28, dy: 2 },
        { dx: 4, dy: 2 },
        { dx: 4, dy: 34 },
        { dx: -28, dy: 34 },
      ];
    } else {
      pts = [
        { dx: -26, dy: -30 },
        { dx: 10, dy: -30 },
        { dx: 28, dy: -12 },
        { dx: 28, dy: 32 },
        { dx: -26, dy: 32 },
      ];
    }
    const geoPts = buildOffsetGeoPolygon(base, pts, draftBearing);
    setBoundaryVertices(geoPts);
    setSelectedEdgeIdx(0);
    setInteractionMode('trace');
    setSyncMessage(null);
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setMapsError('Browser geolocation is unavailable.');
      return;
    }
    setLocatingGps(true);
    setMapsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setPanTarget({ ...next, seq: Date.now() });
        persistCoords(next);
        setLocatingGps(false);
      },
      (err) => {
        setMapsError(`Location access declined or unavailable: ${err.message}`);
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSyncPlotAndNorth = async () => {
    if (isFinalized) {
      setSyncMessage('Project is Finalized (Read-Only). Reopen the project to save site changes.');
      return;
    }
    const normalized = ((Math.round(draftBearing) % 360) + 360) % 360;
    const proj = projectGeoPolygonToFeet(boundaryVertices, normalized);

    if (proj && boundaryVertices.length >= 3) {
      await onUpdateProject({
        northAngleDeg: normalized,
        northConfirmed: true,
        plotAreaSqFt: proj.areaSqFt,
        siteData: {
          ...project.siteData,
          geoCoordinates: proj.centroidGeo,
          satelliteBearingDeg: normalized,
          plotShape: proj.detectedShape,
          plotBoundaryGeo: boundaryVertices,
          plotBoundaryFt: proj.pointsFt,
          plotEdgeLengthsFt: proj.edgeLengthsFt,
          plotEdgeBearingsDeg: proj.edgeBearingsDeg,
          plotPerimeterFt: proj.perimeterFt,
          plotReferenceEdgeIdx: selectedEdgeIdx ?? undefined,
        },
      });
      setSitePos(proj.centroidGeo);
      setSyncMessage(
        `Synced ${formatPlotShapeLabel(proj.detectedShape)} parcel (${proj.areaSqFt.toLocaleString()} sq ft · ${proj.pointsFt.length} corners) & True North ${normalized}° to 2D Studio, 3D View, and PDF Dossiers.`
      );
    } else {
      await onUpdateProject({
        northAngleDeg: normalized,
        northConfirmed: true,
        siteData: {
          ...project.siteData,
          geoCoordinates: sitePos,
          satelliteBearingDeg: normalized,
        },
      });
      setSyncMessage(
        `Locked True North to ${normalized}° (${sitePos.lat.toFixed(5)}, ${sitePos.lng.toFixed(5)}). Add 3+ parcel vertices to sync an irregular plot polygon.`
      );
    }
  };

  const handleClearBoundary = () => {
    setBoundaryVertices([]);
    setSelectedEdgeIdx(null);
    setSyncMessage(null);
    if (!isFinalized && project.siteData.plotBoundaryFt) {
      void onUpdateProject({
        siteData: {
          ...project.siteData,
          plotBoundaryGeo: undefined,
          plotBoundaryFt: undefined,
          plotEdgeLengthsFt: undefined,
          plotEdgeBearingsDeg: undefined,
          plotPerimeterFt: undefined,
          plotReferenceEdgeIdx: undefined,
        },
      });
    }
  };

  const updateSetback = (
    field: 'setbackFrontFt' | 'setbackRearFt' | 'setbackLeftFt' | 'setbackRightFt',
    val: number
  ) => {
    if (isFinalized) return;
    void onUpdateProject({
      siteData: {
        ...project.siteData,
        [field]: Math.max(0, Number(val) || 0),
      },
    });
  };

  const runMapsGroundingAudit = async () => {
    setMapsLoading(true);
    setMapsError(null);
    try {
      const resp = await fetch('/api/vastu/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: mapsQuery,
          location: project.location,
          latitude: sitePos.lat,
          longitude: sitePos.lng,
          northAngleDeg: project.northAngleDeg,
        }),
      });
      if (resp.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      const data = await resp.json();
      if (!resp.ok) {
        if (data?.error?.status === 'RESOURCE_EXHAUSTED') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        throw new Error(data.error || 'Google Maps grounding audit failed.');
      }
      setMapsResult({
        answer: String(data.answer || ''),
        places: Array.isArray(data.places) ? data.places : [],
      });
    } catch (err) {
      setMapsError(err instanceof Error ? err.message : 'Unable to reach Google Maps grounding service.');
    } finally {
      setMapsLoading(false);
    }
  };

  const runSearchGroundingResearch = async () => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const resp = await fetch('/api/vastu/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQuery,
          location: project.location,
          projectType: project.propertyType,
          vastuSchool: project.vastuSchool,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Google Search grounding request failed.');
      }
      setSearchResult({
        answer: String(data.answer || ''),
        sources: Array.isArray(data.sources) ? data.sources : [],
        searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
      });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to reach Google Search grounding service.');
    } finally {
      setSearchLoading(false);
    }
  };

  // Compute small SVG preview bounds for traced polygon thumbnail inside inspector
  const plotBoundsFt = useMemo(
    () => (projectedPlot ? computePolygonBounds(projectedPlot.pointsFt) : null),
    [projectedPlot]
  );

  return (
    <div className="space-y-5">
      {/* Interactive Satellite Site Boundary Tracer & True North Calibrator */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-5 py-3.5 border-b border-[#2E2520] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565] flex items-center gap-1.5">
              <Satellite className="w-3.5 h-3.5" />
              Satellite Plot Boundary Trace &amp; True North Calibration
            </div>
            <p className="text-[11px] text-[#B5A89C] mt-0.5 font-mono tabular-nums">
              {sitePos.lat.toFixed(5)}, {sitePos.lng.toFixed(5)} · North {project.northAngleDeg}° ({project.northConfirmed ? 'Verified' : 'Draft'})
              {projectedPlot && ` · ${projectedPlot.areaSqFt.toLocaleString()} sq ft (${formatPlotShapeLabel(projectedPlot.detectedShape)})`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Interaction Mode Switcher */}
            <div className="inline-flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              <button
                type="button"
                onClick={() => setInteractionMode('trace')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  interactionMode === 'trace'
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'text-[#B8C5BD] hover:text-white'
                }`}
              >
                <PenTool className="w-3 h-3" />
                Trace Plot
              </button>
              <button
                type="button"
                onClick={() => setInteractionMode('pin')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  interactionMode === 'pin'
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'text-[#B8C5BD] hover:text-white'
                }`}
              >
                <Crosshair className="w-3 h-3" />
                Move Pin
              </button>
            </div>

            {/* Map Mode Switcher */}
            <div className="inline-flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              {(
                [
                  ['hybrid', 'Hybrid'],
                  ['satellite', 'Sat'],
                  ['roadmap', 'Map'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setMapTypeId(mode)}
                  className={`px-2 py-1.5 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    mapTypeId === mode
                      ? 'bg-[#1F4A37] text-white font-semibold'
                      : 'text-[#B8C5BD] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowPlotOverlay((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                showPlotOverlay
                  ? 'bg-[#1F4A37] text-white border-[#38755A]'
                  : 'bg-[#1F1916] text-[#B8C5BD] border-[#3B2E27]'
              }`}
              title="Toggle compass rose overlay"
            >
              <Layers className="w-3 h-3 text-[#DF8565]" />
              Compass
            </button>

            <select
              aria-label="Jump to city preset"
              value=""
              onChange={(e) => {
                const hit = SITE_PRESETS.find((c) => c.label === e.target.value);
                if (hit) {
                  setPanTarget({ lat: hit.lat, lng: hit.lng, seq: Date.now() });
                  persistCoords({ lat: hit.lat, lng: hit.lng }, hit.label);
                }
              }}
              className="px-2 py-1.5 text-[11px] bg-[#1F1916] text-[#F7F2EC] border border-[#3B2E27] rounded-md cursor-pointer"
            >
              <option value="" disabled>
                City...
              </option>
              {SITE_PRESETS.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locatingGps}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded-md cursor-pointer whitespace-nowrap"
            >
              {locatingGps ? <Loader2 className="w-3 h-3 animate-spin" /> : <LocateFixed className="w-3 h-3" />}
              GPS
            </button>
          </div>
        </div>

        {/* Main Split: Interactive Map/Tracer + Compact Parcel Edge & Metrics Rail */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 relative h-[460px] w-full bg-[#ECE9E1]">
            {mapsApiKey ? (
              <APIProvider apiKey={mapsApiKey} language="en" region="IN">
                <GoogleMap
                  style={{ width: '100%', height: '100%' }}
                  defaultCenter={initialCoords}
                  defaultZoom={19}
                  mapTypeId={mapTypeId}
                  mapId="DEMO_MAP_ID"
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  onClick={(ev) => {
                    const ll = ev.detail?.latLng;
                    if (ll && typeof ll.lat === 'number' && typeof ll.lng === 'number') {
                      handleMapClick({ lat: ll.lat, lng: ll.lng });
                    }
                  }}
                >
                  <MapPanController target={panTarget} />
                  <SatellitePolygonOverlay
                    vertices={boundaryVertices}
                    setbackAvgFt={setbackAvgFt}
                    highlightEdgeIdx={selectedEdgeIdx}
                  />
                  {/* Main parcel anchor pin */}
                  <AdvancedMarker
                    position={sitePos}
                    title={project.name}
                    draggable={interactionMode === 'pin'}
                    onDragEnd={(ev) => {
                      const ll = ev.latLng;
                      if (ll) persistCoords({ lat: ll.lat(), lng: ll.lng() });
                    }}
                  >
                    <Pin background="#A64E35" borderColor="#FFFFFF" glyphColor="#DF8565" />
                  </AdvancedMarker>

                  {/* Draggable vertex handles for traced irregular plot */}
                  {boundaryVertices.map((pt, idx) => (
                    <AdvancedMarker
                      key={`vtx-${idx}`}
                      position={pt}
                      draggable
                      title={`Corner P${idx + 1} (drag to refine)`}
                      onDragEnd={(ev) => {
                        const ll = ev.latLng;
                        if (ll) handleMoveVertex(idx, { lat: ll.lat(), lng: ll.lng() });
                      }}
                    >
                      <div className="w-5 h-5 rounded-full bg-[#DF8565] border-2 border-[#161210] text-[#161210] font-mono text-[9px] font-bold flex items-center justify-center shadow-md cursor-grab">
                        {idx + 1}
                      </div>
                    </AdvancedMarker>
                  ))}
                </GoogleMap>
              </APIProvider>
            ) : (
              <FallbackSvgParcelTracer
                sitePos={sitePos}
                vertices={boundaryVertices}
                traceMode={interactionMode === 'trace'}
                draftBearing={draftBearing}
                setbackAvgFt={setbackAvgFt}
                highlightEdgeIdx={selectedEdgeIdx}
                onAddVertex={handleMapClick}
              />
            )}

            {/* Centered Translucent Compass Rose (only when enabled) */}
            {showPlotOverlay && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <svg width="240" height="240" viewBox="-120 -120 240 240" className="drop-shadow">
                  <circle
                    cx="0"
                    cy="0"
                    r="104"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity="0.45"
                    strokeWidth="0.9"
                    strokeDasharray="4 4"
                  />
                  <text
                    x="0"
                    y="-108"
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="#FFFFFF"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    TRUE N (0°)
                  </text>
                  <g transform={`rotate(${draftBearing})`}>
                    {Array.from({ length: 8 }).map((_, idx) => {
                      const rad = ((idx * 45 - 90) * Math.PI) / 180;
                      const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
                      return (
                        <g key={idx}>
                          <line
                            x1="0"
                            y1="0"
                            x2={Math.cos(rad) * 94}
                            y2={Math.sin(rad) * 94}
                            stroke="#DF8565"
                            strokeOpacity={boundaryVertices.length >= 3 ? '0.45' : '0.82'}
                            strokeWidth="1"
                          />
                          <text
                            x={Math.cos(rad) * 84}
                            y={Math.sin(rad) * 84 + 3}
                            textAnchor="middle"
                            fontSize="8"
                            fontWeight="700"
                            fill="#F7F2EC"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {labels[idx]}
                          </text>
                        </g>
                      );
                    })}
                    {boundaryVertices.length < 3 && (
                      <rect
                        x="-42"
                        y="-32"
                        width="84"
                        height="64"
                        fill="#A64E35"
                        fillOpacity="0.24"
                        stroke="#DF8565"
                        strokeWidth="1.8"
                      />
                    )}
                    <polygon points="0,-52 5.5,-36 0,-40 -5.5,-36" fill="#E05A47" />
                  </g>
                </svg>
              </div>
            )}

            {/* Top-left quick trace action bar */}
            <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
              <div className="bg-[#161210]/92 border border-[#3B2E27] rounded-md px-2.5 py-1 text-[11px] font-mono text-[#F7F2EC]">
                {interactionMode === 'trace'
                  ? `Tracing · ${boundaryVertices.length} pt${boundaryVertices.length === 1 ? '' : 's'}`
                  : 'Pin Mode'}
              </div>
              {boundaryVertices.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setBoundaryVertices((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#161210]/92 hover:bg-[#1E2E26] text-[#F7F2EC] border border-[#3B2E27] rounded-md cursor-pointer"
                  >
                    <Undo2 className="w-3 h-3" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleClearBoundary}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#161210]/92 hover:bg-[#4A1C1A] text-[#F5C2C0] border border-[#3B2E27] rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                </>
              )}
            </div>

            {/* Top-Right Bearing Readout */}
            <div className="absolute top-3 right-3 bg-[#161210]/92 border border-[#3B2E27] rounded-md px-2.5 py-1.5 text-right pointer-events-none">
              <div className="font-mono text-[9px] uppercase tracking-wider text-[#B5A89C]">
                Draft North
              </div>
              <div className="font-mono text-xs font-semibold text-[#DF8565] tabular-nums">
                {draftBearing}° CW
              </div>
            </div>
          </div>

          {/* Right Rail: Parcel Metrics, Quick Shapes & Edge Bearings */}
          <div className="lg:col-span-4 bg-[#FBF7F2] border-t lg:border-t-0 lg:border-l border-[#D8CBBF] p-4 flex flex-col gap-3 max-h-[460px] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-[#1F1916]">
                Parcel Boundary Summary
              </h4>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleLoadPlotPreset('rect')}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-white hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer text-[#3F4743]"
                  title="Drop 50x64ft sample rectangle"
                >
                  Rect
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadPlotPreset('l_shape')}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-white hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer text-[#3F4743]"
                  title="Drop sample L-shape plot"
                >
                  L-Plot
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadPlotPreset('ne_cut')}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-white hover:bg-[#EAE0D5] border border-[#D8CBBF] rounded cursor-pointer text-[#3F4743]"
                  title="Drop sample NE corner-cut plot"
                >
                  NE Cut
                </button>
              </div>
            </div>

            {projectedPlot && plotBoundsFt ? (
              <>
                {/* Crisp geometry stats */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white border border-[#DDD2C6] rounded-lg px-2.5 py-2">
                    <div className="text-[10px] text-[#5A625E]">Site Area</div>
                    <div className="font-mono font-semibold text-[#A64E35] tabular-nums">
                      {projectedPlot.areaSqFt.toLocaleString()} sf
                    </div>
                    <div className="font-mono text-[10px] text-[#7A817C] tabular-nums">
                      {projectedPlot.areaSqM.toLocaleString()} sq m
                    </div>
                  </div>
                  <div className="bg-white border border-[#DDD2C6] rounded-lg px-2.5 py-2">
                    <div className="text-[10px] text-[#5A625E]">Detected Shape</div>
                    <div className="font-semibold text-[#231C18]">
                      {formatPlotShapeLabel(projectedPlot.detectedShape)}
                    </div>
                    <div className="font-mono text-[10px] text-[#7A817C] tabular-nums">
                      P = {projectedPlot.perimeterFt.toFixed(1)} ft
                    </div>
                  </div>
                </div>

                {/* Mini silhouette preview */}
                <div className="bg-white border border-[#DDD2C6] rounded-lg p-2 flex items-center gap-3">
                  <svg
                    viewBox={`-6 -6 ${Math.max(10, plotBoundsFt.width + 12)} ${Math.max(10, plotBoundsFt.height + 12)}`}
                    className="w-20 h-20 shrink-0"
                  >
                    <polygon
                      points={projectedPlot.pointsFt.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="#F5EBE4"
                      stroke="#A64E35"
                      strokeWidth={Math.max(0.8, plotBoundsFt.width * 0.025)}
                    />
                    {setbackAvgFt > 0.5 && (
                      <polygon
                        points={computeInsetPolygon(projectedPlot.pointsFt, setbackAvgFt)
                          .map((p) => `${p.x},${p.y}`)
                          .join(' ')}
                        fill="none"
                        stroke="#9E533B"
                        strokeWidth={Math.max(0.5, plotBoundsFt.width * 0.015)}
                        strokeDasharray={`${Math.max(1, plotBoundsFt.width * 0.05)} ${Math.max(0.8, plotBoundsFt.width * 0.035)}`}
                      />
                    )}
                  </svg>
                  <div className="min-w-0 text-[11px] space-y-1">
                    <div className="font-mono tabular-nums text-[#3F4743]">
                      Envelope: {projectedPlot.widthFt.toFixed(0)} × {projectedPlot.heightFt.toFixed(0)} ft
                    </div>
                    <div className="text-[#5A625E] leading-snug">
                      {projectedPlot.cornerNotes.join(' · ')}
                    </div>
                  </div>
                </div>

                {/* Edge table for exact edge-to-road True North alignment */}
                <div className="space-y-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                    Boundary Edges — Click Align for True North
                  </div>
                  <div className="divide-y divide-[#E6E0D3] bg-white border border-[#DDD2C6] rounded-lg overflow-hidden">
                    {projectedPlot.edgeLengthsFt.map((lenFt, idx) => {
                      const brg = projectedPlot.edgeBearingsDeg[idx] ?? 0;
                      const active = selectedEdgeIdx === idx;
                      return (
                        <div
                          key={idx}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
                            active ? 'bg-[#F5EBE4]' : 'hover:bg-[#F7F2EC]'
                          }`}
                        >
                          <div className="font-mono tabular-nums text-[#231C18]">
                            <strong>E{idx + 1}</strong>{' '}
                            <span className="text-[#5A625E]">
                              {lenFt.toFixed(1)} ft ({feetToMeters(lenFt).toFixed(1)} m)
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono tabular-nums text-[#7A817C]">
                              {Math.round(brg)}° {getBearingDirection8(brg)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApplyEdgeBearing(idx)}
                              className={`px-1.5 py-0.5 text-[10px] font-medium rounded border cursor-pointer ${
                                active
                                  ? 'bg-[#A64E35] text-white border-[#A64E35]'
                                  : 'bg-[#FBF7F2] text-[#A64E35] border-[#D8CBBF] hover:border-[#A64E35]'
                              }`}
                            >
                              Align
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white border border-dashed border-[#D3CCBC] rounded-lg p-4 text-xs text-[#5A625E] space-y-2 leading-relaxed">
                <p className="font-medium text-[#231C18]">No irregular parcel traced yet</p>
                <p>
                  Click 3 or more plot corners on the satellite map (or load a preset above) to compute true edge lengths, shoelace area, Vastu corner cuts, and edge-bearing True North calibration.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Calibrator & Setbacks Strip */}
        <div className="bg-[#FBF7F2] border-t border-[#D8CBBF] px-5 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <Compass className="w-4 h-4 text-[#9E533B] shrink-0" />
              <span className="text-xs font-semibold text-[#1F1916] whitespace-nowrap">
                True North Bearing
              </span>
              <input
                type="range"
                min={0}
                max={359}
                step={1}
                value={draftBearing}
                onChange={(e) => setDraftBearing(Number(e.target.value))}
                className="flex-1 min-w-[120px] accent-[#A64E35] cursor-pointer"
                aria-label="Satellite plot bearing angle"
              />
              <span className="font-mono text-xs font-semibold text-[#A64E35] tabular-nums w-10 text-right">
                {draftBearing}°
              </span>
              <div className="inline-flex items-center rounded-md border border-[#D8CBBF] bg-white overflow-hidden divide-x divide-[#D8CBBF]">
                <button
                  type="button"
                  onClick={() => setDraftBearing((b) => (b + 345) % 360)}
                  className="px-2 py-1 text-[10px] font-mono text-[#3F4743] hover:bg-[#EAE0D5] cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5 inline mr-0.5" />
                  -15°
                </button>
                <button
                  type="button"
                  onClick={() => setDraftBearing((b) => (b + 359) % 360)}
                  className="px-1.5 py-1 text-[10px] font-mono text-[#3F4743] hover:bg-[#EAE0D5] cursor-pointer"
                >
                  -1°
                </button>
                <button
                  type="button"
                  onClick={() => setDraftBearing((b) => (b + 1) % 360)}
                  className="px-1.5 py-1 text-[10px] font-mono text-[#3F4743] hover:bg-[#EAE0D5] cursor-pointer"
                >
                  +1°
                </button>
                <button
                  type="button"
                  onClick={() => setDraftBearing((b) => (b + 15) % 360)}
                  className="px-2 py-1 text-[10px] font-mono text-[#3F4743] hover:bg-[#EAE0D5] cursor-pointer"
                >
                  +15°
                  <RotateCw className="w-2.5 h-2.5 inline ml-0.5" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSyncPlotAndNorth()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#A64E35] hover:bg-[#8B3E28] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#DF8565]" />
              {projectedPlot ? 'Sync Plot & True North' : 'Sync True North'}
            </button>
          </div>

          {syncMessage && (
            <div className="px-3 py-1.5 rounded-md bg-[#F5EBE4] border border-[#E0C9BA] text-[11px] text-[#A64E35]">
              {syncMessage}
            </div>
          )}

          {/* Municipal Setbacks */}
          <div className="pt-2 border-t border-[#E6E0D3] flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11px] text-[#5A625E]">
              <strong className="text-[#1F1916]">Setback Margins (ft):</strong> Projected live onto traced boundary, 2D canvas, 3D site &amp; PDF overlays.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['setbackFrontFt', 'Front', 10],
                  ['setbackRearFt', 'Rear', 6],
                  ['setbackLeftFt', 'Left', 5],
                  ['setbackRightFt', 'Right', 8],
                ] as const
              ).map(([field, label, fallback]) => (
                <label
                  key={field}
                  className="inline-flex items-center gap-1 bg-white border border-[#D8CBBF] rounded px-2 py-0.5 text-[11px] text-[#5A625E]"
                >
                  <span>{label}</span>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={project.siteData[field] ?? fallback}
                    onChange={(e) => updateSetback(field, Number(e.target.value))}
                    className="w-10 text-right font-mono font-semibold text-[#1F1916] focus:outline-none tabular-nums"
                  />
                  <span className="font-mono text-[10px]">ft</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Dual Grounded Intelligence Row: Google Maps Grounding + Google Search Grounding */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-4 space-y-3">
          <div className="border-b border-[#EAE0D5] pb-2.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              Google Maps Grounding (Site Surroundings)
            </div>
            <h4 className="font-display text-sm font-semibold text-[#231C18] mt-0.5">
              Nearby Roads, Parks, Water Bodies &amp; Landmarks
            </h4>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={mapsQuery}
              onChange={(e) => setMapsQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !mapsLoading && mapsQuery.trim()) {
                  e.preventDefault();
                  void runMapsGroundingAudit();
                }
              }}
              className="flex-1 px-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
            />
            <button
              type="button"
              onClick={() => void runMapsGroundingAudit()}
              disabled={mapsLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {mapsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
              Scan Site Context
            </button>
          </div>

          {mapsError && (
            <div className="text-xs text-[#8E1C13] bg-[#FDF1F0] border border-[#F3C9C5] rounded-lg px-3 py-2">
              {mapsError}
            </div>
          )}

          {mapsResult ? (
            <div className="space-y-2.5">
              <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-xs text-[#2E3431] leading-relaxed whitespace-pre-wrap max-h-64 overflow-y-auto">
                {mapsResult.answer}
              </div>
              {mapsResult.places.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {mapsResult.places.map((pl, idx) => (
                    <a
                      key={`${pl.uri}_${idx}`}
                      href={pl.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-md transition-colors"
                    >
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[180px]">{pl.title}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#5A625E] leading-relaxed">
              Pin your plot above and click <strong>Scan Site Context</strong> to inspect authentic surrounding roads, lakes, temples, and parks directly from Google Maps data.
            </p>
          )}
        </div>

        <div className="bg-white border border-[#DDD2C6] rounded-xl p-4 space-y-3">
          <div className="border-b border-[#EAE0D5] pb-2.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#9E533B] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              Google Search Grounding (Codes &amp; Climate)
            </div>
            <h4 className="font-display text-sm font-semibold text-[#231C18] mt-0.5">
              Building Setbacks, Solar Path &amp; Regional Standards
            </h4>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !searchLoading && searchQuery.trim()) {
                  e.preventDefault();
                  void runSearchGroundingResearch();
                }
              }}
              className="flex-1 px-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
            />
            <button
              type="button"
              onClick={() => void runSearchGroundingResearch()}
              disabled={searchLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {searchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Research Live
            </button>
          </div>

          {searchError && (
            <div className="text-xs text-[#8E1C13] bg-[#FDF1F0] border border-[#F3C9C5] rounded-lg px-3 py-2">
              {searchError}
            </div>
          )}

          {searchResult ? (
            <div className="space-y-2.5">
              <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-xs text-[#2E3431] leading-relaxed whitespace-pre-wrap max-h-64 overflow-y-auto">
                {searchResult.answer}
              </div>
              {searchResult.sources.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {searchResult.sources.map((src, idx) => (
                    <a
                      key={`${src.uri}_${idx}`}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-md transition-colors"
                    >
                      <Globe className="w-3 h-3 shrink-0 text-[#9E533B]" />
                      <span className="truncate max-w-[180px]">{src.title}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-65" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#5A625E] leading-relaxed">
              Query real-time municipal setback rules, prevailing monsoon wind directions, sun-path angles, or regional material standards backed by Google Search citations.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
