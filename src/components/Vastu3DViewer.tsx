import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Eye,
  Footprints,
  Layers,
  Loader2,
  Palette,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  Sun,
  Sunrise,
  Sunset,
  X,
} from 'lucide-react';
import {
  computeVerticalStackConflicts,
  exportProjectToSketchUpCollada,
  exportProjectToSketchUpRubyScript,
} from '../engine/architecturalIntelligenceEngine';
import { resolveFloorArchitecture } from '../engine/architecturalFloorResolver';
import { getBrahmasthanBox, getFloorBounds } from '../engine/geometryEngine';
import { resolveSitePolygonFt } from '../engine/siteGeometryEngine';
import { computeStaircaseSpec, tessellateArcWall } from '../engine/parametricCadEngine';
import { auditFloorOpeningsVastu } from '../engine/openingParsingEngine';
import { getTaskProviderPreference } from '../lib/aiRouting';
import { NavSectionId, ProjectAnalysisReport, RoomEntity, VastuProject } from '../types/vastu';

type InteriorStylePreset =
  | 'indian_timber'
  | 'limestone_minimal'
  | 'heritage_courtyard'
  | 'contemporary_brass';

const STYLE_PRESET_PALETTES: Record<
  InteriorStylePreset,
  {
    label: string;
    wall: string;
    wallTop: string;
    fabric: string;
    linen: string;
    brass: string;
    stone: string;
    ground: string;
    woodTint: string;
  }
> = {
  indian_timber: {
    label: 'Warm Indian Timber',
    wall: '#FBF9F4',
    wallTop: '#D8D2C5',
    fabric: '#4B6B5A',
    linen: '#F6F3EB',
    brass: '#B08D44',
    stone: '#DAD4C6',
    ground: '#E2DDD0',
    woodTint: '#FFFFFF',
  },
  limestone_minimal: {
    label: 'Minimalist Limestone',
    wall: '#F6F5F1',
    wallTop: '#DDDCD6',
    fabric: '#6D7670',
    linen: '#FFFFFF',
    brass: '#9F9785',
    stone: '#E5E2DA',
    ground: '#E7E4DC',
    woodTint: '#E2D4C0',
  },
  heritage_courtyard: {
    label: 'Heritage Courtyard',
    wall: '#F5ECDD',
    wallTop: '#D4BE9B',
    fabric: '#8A4E3A',
    linen: '#FBF5E9',
    brass: '#C4953F',
    stone: '#D2C2A8',
    ground: '#DCCCB5',
    woodTint: '#C89662',
  },
  contemporary_brass: {
    label: 'Contemporary Brass',
    wall: '#F2F3F0',
    wallTop: '#C9CFC8',
    fabric: '#234236',
    linen: '#F5F4EE',
    brass: '#D0AE5E',
    stone: '#CECEC8',
    ground: '#DADBD4',
    woodTint: '#A98A68',
  },
};

interface InteriorBriefPayload {
  headline: string;
  lightingStrategy: string;
  materialSpecs: { surface: string; material: string; vastuRationale: string }[];
  vastuStylingNotes: string;
  renderedImageDataUrl?: string | null;
  providerLabel?: string;
}

async function buildAtelierCompositeRenderPlate(params: {
  snapshotDataUrl: string | null;
  roomName: string;
  direction16: string;
  styleLabel: string;
  wallHex: string;
  accentHex: string;
  solarLabel: string;
  projectName: string;
}): Promise<string | null> {
  if (!params.snapshotDataUrl) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Snapshot load failed'));
      img.src = params.snapshotDataUrl!;
    });

    const W = 1600;
    const H = 960;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return params.snapshotDataUrl;

    // 1. Base WebGL eye-level frame scaled cleanly
    ctx.drawImage(img, 0, 0, W, H - 110);

    // 2. Warm architectural sunlight shafts from Top-East / Golden-hour angle
    const sunGrad = ctx.createLinearGradient(W * 0.85, 0, W * 0.18, H * 0.78);
    sunGrad.addColorStop(0, 'rgba(255, 224, 168, 0.34)');
    sunGrad.addColorStop(0.45, 'rgba(250, 232, 194, 0.14)');
    sunGrad.addColorStop(1, 'rgba(17, 25, 21, 0.18)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, W, H - 110);

    // 3. Soft directional volumetric beams
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 3; i++) {
      const rayGrad = ctx.createLinearGradient(W * (0.65 + i * 0.11), 0, W * (0.2 + i * 0.16), H * 0.75);
      rayGrad.addColorStop(0, 'rgba(255, 236, 196, 0.18)');
      rayGrad.addColorStop(1, 'rgba(255, 236, 196, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(W * (0.6 + i * 0.12), 0);
      ctx.lineTo(W * (0.72 + i * 0.12), 0);
      ctx.lineTo(W * (0.35 + i * 0.18), H - 110);
      ctx.lineTo(W * (0.14 + i * 0.16), H - 110);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 4. Tactile architectural vignette
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.42, W * 0.22, W * 0.5, H * 0.44, W * 0.68);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(17, 25, 21, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H - 110);

    // 5. Obsidian-Pine Atelier Title Block & Material Swatches Strip
    ctx.fillStyle = '#161210';
    ctx.fillRect(0, H - 110, W, 110);
    ctx.strokeStyle = '#9E533B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, H - 110);
    ctx.lineTo(W, H - 110);
    ctx.stroke();

    ctx.fillStyle = '#DF8565';
    ctx.font = '600 18px monospace';
    ctx.fillText(`STHAPATI ARCHITECTURAL VISUALIZATION · ZONE ${params.direction16}`, 42, H - 70);

    ctx.fillStyle = '#F7F2EC';
    ctx.font = '600 30px Georgia, serif';
    ctx.fillText(`${params.roomName} — ${params.styleLabel}`, 42, H - 30);

    ctx.fillStyle = '#B5A89C';
    ctx.font = '18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${params.projectName} · ${params.solarLabel}`, W - 180, H - 46);

    // Material chips on right
    ctx.fillStyle = params.wallHex;
    ctx.fillRect(W - 140, H - 78, 44, 44);
    ctx.strokeStyle = '#F7F2EC';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(W - 140, H - 78, 44, 44);

    ctx.fillStyle = params.accentHex;
    ctx.fillRect(W - 84, H - 78, 44, 44);
    ctx.strokeRect(W - 84, H - 78, 44, 44);
    ctx.textAlign = 'left';

    return canvas.toDataURL('image/png');
  } catch {
    return params.snapshotDataUrl;
  }
}

export interface Vastu3DViewerProps {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  compactHero?: boolean;
  onInspectRoom?: (roomId: string) => void;
  externalSelectedRoomId?: string | null;
  initialSolarHour?: number;
  onNavigate?: (section: NavSectionId) => void;
  activeFloorIdx?: number;
  onChangeFloorIdx?: (idx: number) => void;
}

type CameraPreset =
  | 'isometric'
  | 'top_plan'
  | 'north_axis'
  | 'courtyard'
  | 'entrance'
  | 'south_elevation'
  | 'east_elevation';

interface SolarRigState {
  position: THREE.Vector3;
  sunColor: string;
  sunIntensity: number;
  skyColor: string;
  groundColor: string;
  hemiIntensity: number;
  bgColor: string;
  phaseLabel: string;
}

export type SolarSeasonId = 'summer' | 'equinox' | 'winter';

export const PBR_PAINT_SWATCHES: Array<{ id: string; label: string; wallHex: string; accentHex: string; material: string }> = [
  { id: 'lime', label: 'Lime Plaster', wallHex: '#F4EFE4', accentHex: '#9E533B', material: 'lime_plaster' },
  { id: 'brick', label: 'Exposed Brick', wallHex: '#B66A50', accentHex: '#593428', material: 'exposed_brick' },
  { id: 'teak', label: 'Teak Panel', wallHex: '#9B6B43', accentHex: '#4E331D', material: 'teak_panel' },
  { id: 'kota', label: 'Kota Stone', wallHex: '#7A867C', accentHex: '#3D4840', material: 'kota_stone' },
  { id: 'marble', label: 'Italian Marble', wallHex: '#EAE8E2', accentHex: '#A6A299', material: 'italian_marble' },
  { id: 'terra', label: 'Terracotta', wallHex: '#C97B55', accentHex: '#6F3C27', material: 'terracotta' },
  { id: 'micro', label: 'Microcement', wallHex: '#C6C5BF', accentHex: '#575A56', material: 'microcement' },
  { id: 'sage', label: 'Sage Lime', wallHex: '#C9D3C7', accentHex: '#2C4A3B', material: 'sage_lime' },
];

function inferLatitudeFromLocation(loc?: string): number {
  const s = (loc || '').toLowerCase();
  if (s.includes('delhi') || s.includes('noida') || s.includes('jaipur')) return 28.6;
  if (s.includes('mumbai') || s.includes('pune')) return 19.1;
  if (s.includes('kolkata')) return 22.6;
  if (s.includes('hyderabad')) return 17.4;
  if (s.includes('chennai')) return 13.1;
  if (s.includes('nyc') || s.includes('new york')) return 40.7;
  if (s.includes('london')) return 51.5;
  return 12.9; // Bengaluru default
}

/**
 * Computes True-North-aligned solar position with real latitude & seasonal declination physics (06:00–18:30).
 */
function computeSolarRig(
  solarHour: number,
  northAngleDeg: number,
  radius: number,
  latitudeDeg = 12.9,
  season: SolarSeasonId = 'equinox'
): SolarRigState {
  const clamped = Math.max(6, Math.min(18.5, solarHour));
  const declDeg = season === 'summer' ? 23.44 : season === 'winter' ? -23.44 : 0;
  const latRad = (Math.max(-65, Math.min(65, latitudeDeg)) * Math.PI) / 180;
  const declRad = (declDeg * Math.PI) / 180;
  const hourAngleRad = ((clamped - 12) * 15 * Math.PI) / 180;

  // True solar altitude sine
  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const altRad = Math.asin(Math.max(0.08, Math.min(0.99, sinAlt)));
  const cosAlt = Math.cos(altRad);

  // Local solar coords (East = +X, South = +Z, Up = +Y)
  const localX = -Math.sin(hourAngleRad) * cosAlt * radius;
  const localY = Math.max(radius * 0.12, Math.sin(altRad) * radius * 1.05);
  const southBias =
    (Math.sin(latRad) * Math.sin(altRad) - Math.sin(declRad)) /
    Math.max(0.15, Math.cos(latRad) * cosAlt);
  const localZ = Math.max(-0.85, Math.min(0.85, southBias)) * cosAlt * radius;

  // Rotate around Y to align with project.northAngleDeg
  const northRad = -(northAngleDeg * Math.PI) / 180;
  const cosN = Math.cos(northRad);
  const sinN = Math.sin(northRad);
  const wx = localX * cosN + localZ * sinN;
  const wz = -localX * sinN + localZ * cosN;

  // Color temperature & atmosphere by hour
  if (clamped < 7.5) {
    return {
      position: new THREE.Vector3(wx, localY, wz),
      sunColor: '#F7C99B',
      sunIntensity: 1.45,
      skyColor: '#E5DFD8',
      groundColor: '#7A6855',
      hemiIntensity: 0.72,
      bgColor: '#E8E2D7',
      phaseLabel: 'Dawn',
    };
  }
  if (clamped < 10.5) {
    return {
      position: new THREE.Vector3(wx, localY, wz),
      sunColor: '#FFF0D6',
      sunIntensity: 1.88,
      skyColor: '#DCE9F5',
      groundColor: '#7E7260',
      hemiIntensity: 0.88,
      bgColor: '#ECE9E1',
      phaseLabel: 'Ishanya Morning',
    };
  }
  if (clamped < 14.5) {
    return {
      position: new THREE.Vector3(wx, localY, wz),
      sunColor: '#FFFDF7',
      sunIntensity: 2.05,
      skyColor: '#D8EAF6',
      groundColor: '#8B806E',
      hemiIntensity: 0.94,
      bgColor: '#EFECE5',
      phaseLabel: 'Solar Noon',
    };
  }
  if (clamped < 17.0) {
    return {
      position: new THREE.Vector3(wx, localY, wz),
      sunColor: '#FFE0B5',
      sunIntensity: 1.78,
      skyColor: '#E8E3D9',
      groundColor: '#7B6955',
      hemiIntensity: 0.82,
      bgColor: '#EAE4D9',
      phaseLabel: 'Warm Afternoon',
    };
  }
  return {
    position: new THREE.Vector3(wx, localY, wz),
    sunColor: '#F3B47A',
    sunIntensity: 1.35,
    skyColor: '#D6CFCB',
    groundColor: '#5D5246',
    hemiIntensity: 0.65,
    bgColor: '#DFD8CC',
    phaseLabel: 'Golden Dusk',
  };
}

function formatSolarClock(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  const hh = String(h).padStart(2, '0');
  const mm = String(m === 60 ? 0 : m).padStart(2, '0');
  return `${hh}:${mm}`;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = (probe.getContext('webgl2') || probe.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSw = /SwiftShader|llvmpipe|Software|Mesa/i.test(rendererName);
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return isSw;
  } catch {
    return true;
  }
}

function createProceduralStoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#EAE0D5';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle architectural limestone/terrazzo fleck & tile joint grid
  ctx.strokeStyle = 'rgba(130, 122, 108, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 420; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.8 + rand() * 1.4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(154,123,62,0.12)' : 'rgba(90,98,94,0.1)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createProceduralTimberTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#A88254';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    const shade = Math.sin(y * 0.14) * 10;
    ctx.fillStyle = `rgb(${Math.round(156 + shade)}, ${Math.round(118 + shade * 0.7)}, ${Math.round(76 + shade * 0.5)})`;
    ctx.fillRect(0, y, 256, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCompassDialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F7F2EC';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#A64E35';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#9E533B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.strokeStyle = i % 4 === 0 ? '#A64E35' : '#9E533B';
    ctx.lineWidth = i % 4 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92);
    ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
    ctx.stroke();
  }

  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#B42318';
  ctx.fillText('N', 128, 42);
  ctx.fillStyle = '#231C18';
  ctx.fillText('S', 128, 214);
  ctx.fillText('E', 214, 128);
  ctx.fillText('W', 42, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds composite 3–10 part procedural architectural furniture assemblies (never bare boxes).
 */
function buildFurnitureAssembly(
  block: RoomEntity['furniture'][number],
  woodMat: THREE.Material,
  fabricMat: THREE.Material,
  linenMat: THREE.Material,
  brassMat: THREE.Material,
  stoneMat: THREE.Material,
  darkMetalMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const normalizedRot = ((Math.round(block.rotationDeg || 0) % 360) + 360) % 360;
  const isQuarterTurn = normalizedRot === 90 || normalizedRot === 270;
  // In 2D plan coordinates, width/depth already store the rotated AABB footprint;
  // un-swap local (w, d) before applying rotation.y so 3D matches 2D bounds identically.
  const w = Math.max(1.2, isQuarterTurn ? block.depth : block.width);
  const d = Math.max(1.2, isQuarterTurn ? block.width : block.depth);
  const cat = block.category;

  if (cat === 'bedroom') {
    // Timber bed plinth + legs + recessed mattress + headboard + twin pillows
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), woodMat);
    frame.position.y = 0.45;
    g.add(frame);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.52, d * 0.92), linenMat);
    mattress.position.y = 0.92;
    g.add(mattress);

    const duvet = new THREE.Mesh(new THREE.BoxGeometry(w * 0.95, 0.18, d * 0.58), fabricMat);
    duvet.position.set(0, 1.18, d * 0.16);
    g.add(duvet);

    const headboard = new THREE.Mesh(new THREE.BoxGeometry(w, 1.8, 0.28), woodMat);
    headboard.position.set(0, 1.15, -d * 0.46);
    g.add(headboard);

    for (const px of [-w * 0.24, w * 0.24]) {
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.24, d * 0.16), linenMat);
      pillow.position.set(px, 1.28, -d * 0.28);
      g.add(pillow);
    }
  } else if (cat === 'living') {
    // Sofa assembly: timber plinth + seat cushions + curved back + twin armrests
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d), woodMat);
    base.position.y = 0.3;
    g.add(base);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.48, d * 0.82), fabricMat);
    seat.position.set(0, 0.72, d * 0.05);
    g.add(seat);

    const back = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 1.1, d * 0.24), fabricMat);
    back.position.set(0, 1.15, -d * 0.36);
    g.add(back);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(w * 0.1, 0.88, d * 0.94), fabricMat);
      arm.position.set(side * (w * 0.46), 0.78, 0);
      g.add(arm);
    }
  } else if (cat === 'kitchen') {
    // Granite countertop + cabinet base + dual cooktop burners + recessed steel sink
    const cab = new THREE.Mesh(new THREE.BoxGeometry(w, 2.5, d), woodMat);
    cab.position.y = 1.25;
    g.add(cab);

    const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, 0.18, d * 1.04), stoneMat);
    counter.position.y = 2.56;
    g.add(counter);

    const hob = new THREE.Mesh(new THREE.BoxGeometry(w * 0.36, 0.08, d * 0.62), darkMetalMat);
    hob.position.set(-w * 0.22, 2.68, 0);
    g.add(hob);

    const burner1 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12), brassMat);
    burner1.position.set(-w * 0.3, 2.74, -0.15);
    g.add(burner1);
    const burner2 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12), brassMat);
    burner2.position.set(-w * 0.14, 2.74, 0.15);
    g.add(burner2);

    const sink = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.08, d * 0.56), darkMetalMat);
    sink.position.set(w * 0.25, 2.66, 0);
    g.add(sink);
  } else if (cat === 'pooja') {
    // Stepped sacred mandir plinth + 4 slender brass pillars + stepped shikhara roof
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), stoneMat);
    plinth.position.y = 0.35;
    g.add(plinth);

    const altar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.9, d * 0.82), woodMat);
    altar.position.y = 1.15;
    g.add(altar);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.1, 8), brassMat);
        col.position.set(sx * w * 0.36, 2.6, sz * d * 0.34);
        g.add(col);
      }
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.62, 1.3, 4), brassMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 4.25;
    g.add(roof);
  } else if (cat === 'dining' || cat === 'office') {
    // Tabletop + 4 tapered legs + brass trim + flanking chair frames
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), woodMat);
    top.position.y = 2.35;
    g.add(top);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 2.3, 8), darkMetalMat);
        leg.position.set(sx * (w * 0.42), 1.15, sz * (d * 0.42));
        g.add(leg);
      }
    }
    const chair = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.6, w * 0.45), 1.4, 1.2), fabricMat);
    chair.position.set(0, 0.7, d * 0.56);
    g.add(chair);
  } else {
    // Architectural joinery / storage / sanitary assembly with plinth & top reveal
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.25, d * 0.96), darkMetalMat);
    plinth.position.y = 0.125;
    g.add(plinth);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), cat === 'sanitary' ? stoneMat : woodMat);
    body.position.y = 1.35;
    g.add(body);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.12, d * 1.02), brassMat);
    crown.position.y = 2.52;
    g.add(crown);
  }

  g.rotation.y = -(block.rotationDeg * Math.PI) / 180;
  return g;
}

/**
 * Builds a composite architectural courtyard tree (tapered trunk + 3 layered foliage clusters).
 */
function buildLandscapeTree(scale = 1): THREE.Group {
  const tree = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6E553D', roughness: 0.88 });
  const leafDark = new THREE.MeshStandardMaterial({ color: '#274E3B', roughness: 0.78 });
  const leafMid = new THREE.MeshStandardMaterial({ color: '#396B50', roughness: 0.75 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.46 * scale, 4.2 * scale, 8), trunkMat);
  trunk.position.y = 2.1 * scale;
  tree.add(trunk);

  const canopy1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1 * scale, 1), leafDark);
  canopy1.position.set(0, 5.1 * scale, 0);
  tree.add(canopy1);

  const canopy2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55 * scale, 1), leafMid);
  canopy2.position.set(1.1 * scale, 4.5 * scale, 0.7 * scale);
  tree.add(canopy2);

  const canopy3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4 * scale, 1), leafMid);
  canopy3.position.set(-1.0 * scale, 4.7 * scale, -0.6 * scale);
  tree.add(canopy3);

  return tree;
}

export const Vastu3DViewer: React.FC<Vastu3DViewerProps> = ({
  project,
  analysis,
  onUpdateProject,
  compactHero = false,
  onInspectRoom,
  externalSelectedRoomId,
  initialSolarHour = 8.5,
  onNavigate,
  activeFloorIdx: controlledFloorIdx,
  onChangeFloorIdx,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [localFloorIdx, setLocalFloorIdx] = useState(0);
  const rawFloorIdx = controlledFloorIdx ?? localFloorIdx;
  const activeFloorIdx = Math.min(Math.max(0, rawFloorIdx), Math.max(0, project.floors.length - 1));
  const setActiveFloorIdx = (idx: number) => {
    const clamped = Math.min(Math.max(0, idx), Math.max(0, project.floors.length - 1));
    setLocalFloorIdx(clamped);
    onChangeFloorIdx?.(clamped);
  };
  const [wallHeight, setWallHeight] = useState(8.5);
  const [heatmapMode, setHeatmapMode] = useState(false);
  const [showBrahmasthan, setShowBrahmasthan] = useState(true);
  const [showFurniture, setShowFurniture] = useState(true);
  const [showOpeningAudit, setShowOpeningAudit] = useState(true);
  const [showMep, setShowMep] = useState(true);
  const [showSunPath, setShowSunPath] = useState(true);
  const [showAllFloors, setShowAllFloors] = useState(false);
  const [explodedGapFt, setExplodedGapFt] = useState(3.5);
  const [guidedTourActive, setGuidedTourActive] = useState(false);
  const [solarHour, setSolarHour] = useState(initialSolarHour);
  const [solarSeason, setSolarSeason] = useState<SolarSeasonId>('equinox');
  const [siteLatitudeDeg, setSiteLatitudeDeg] = useState<number>(() => inferLatitudeFromLocation(project.location));
  const [paintMode, setPaintMode] = useState(false);
  const [activePaintSwatch, setActivePaintSwatch] = useState(PBR_PAINT_SWATCHES[0]);
  const paintStateRef = useRef<{ active: boolean; swatch: typeof PBR_PAINT_SWATCHES[number] }>({
    active: false,
    swatch: PBR_PAINT_SWATCHES[0],
  });
  paintStateRef.current = { active: paintMode, swatch: activePaintSwatch };
  const [dockExpanded, setDockExpanded] = useState(!compactHero);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(externalSelectedRoomId ?? null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [contextLost, setContextLost] = useState(false);
  const [viewMode, setViewMode] = useState<'orbit' | 'walkthrough'>('orbit');
  const [stylePreset, setStylePreset] = useState<InteriorStylePreset>('indian_timber');
  const [renderModalOpen, setRenderModalOpen] = useState(false);
  const [renderSnapshotUrl, setRenderSnapshotUrl] = useState<string | null>(null);
  const [renderCompositedUrl, setRenderCompositedUrl] = useState<string | null>(null);
  const [renderBrief, setRenderBrief] = useState<InteriorBriefPayload | null>(null);
  const [renderLoading, setRenderLoading] = useState(false);
  const [renderRoomName, setRenderRoomName] = useState('');
  const [isolateSelectedRoom, setIsolateSelectedRoom] = useState(false);
  const [walkEyeHeightFt, setWalkEyeHeightFt] = useState<number>(5.5);
  const [walkSpeedFt, setWalkSpeedFt] = useState<number>(3.2);

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const viewModeRef = useRef<'orbit' | 'walkthrough'>('orbit');
  const walkStateRef = useRef<{
    yaw: number;
    pitch: number;
    keys: Set<string>;
    dragging: boolean;
    lastX: number;
    lastY: number;
  }>({
    yaw: 0,
    pitch: -0.04,
    keys: new Set<string>(),
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    viewModeRef.current = viewMode;
    if (controlsRef.current) {
      controlsRef.current.enabled = viewMode === 'orbit';
    }
    requestRenderRef.current();
  }, [viewMode]);

  const solarRefs = useRef<{
    scene: THREE.Scene | null;
    sunLight: THREE.DirectionalLight | null;
    hemiLight: THREE.HemisphereLight | null;
    sunOrb: THREE.Mesh | null;
    sunRay: THREE.Line | null;
    sunArcGroup: THREE.Group | null;
    interiorLamps: THREE.PointLight[];
    arcRadius: number;
  }>({
    scene: null,
    sunLight: null,
    hemiLight: null,
    sunOrb: null,
    sunRay: null,
    sunArcGroup: null,
    interiorLamps: [],
    arcRadius: 48,
  });

  const cameraLerpRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
  }>({
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
  });

  const savedCameraRef = useRef<{
    floorId: string;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  } | null>(null);

  const selectedRoomIdRef = useRef<string | null>(selectedRoomId);
  const cutawayPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, -1, 0), 8.5 + 0.22));
  const brahmaGroupRef = useRef<THREE.Group | null>(null);
  const furnitureGroupRef = useRef<THREE.Group | null>(null);
  const openingAuditGroupRef = useRef<THREE.Group | null>(null);
  const mepGroupRef = useRef<THREE.Group | null>(null);
  const stackedFloorGroupsRef = useRef<Array<{ group: THREE.Group; deltaIdx: number }>>([]);
  const styleMaterialsRef = useRef<{
    groundMat: THREE.MeshStandardMaterial;
    wallMat: THREE.MeshStandardMaterial;
    wallTopMat: THREE.MeshStandardMaterial;
    woodMat: THREE.MeshStandardMaterial;
    archWoodMat: THREE.MeshStandardMaterial;
    fabricMat: THREE.MeshStandardMaterial;
    linenMat: THREE.MeshStandardMaterial;
    brassMat: THREE.MeshStandardMaterial;
    archBrassMat: THREE.MeshStandardMaterial;
    stoneMat: THREE.MeshStandardMaterial;
  } | null>(null);

  const roomHighlightMapRef = useRef<
    Map<
      string,
      {
        slabMat: THREE.MeshStandardMaterial;
        baseColor: string;
        heatmapColor: string;
        wallMeshes: THREE.Mesh[];
        wallMat: THREE.MeshStandardMaterial;
        wallTopMat: THREE.MeshStandardMaterial;
      }
    >
  >(new Map());

  // Instant 0ms room highlight, room isolation ghosting & heatmap update without tearing down WebGL
  useEffect(() => {
    selectedRoomIdRef.current = selectedRoomId;
    const isolating = isolateSelectedRoom && Boolean(selectedRoomId);
    roomHighlightMapRef.current.forEach((entry, rId) => {
      const active = rId === selectedRoomId;
      const targetColor = active
        ? '#DCEEE4'
        : isolating
          ? '#ECEAE2'
          : heatmapMode
            ? entry.heatmapColor
            : entry.baseColor;
      entry.slabMat.color.set(targetColor);
      entry.slabMat.transparent = isolating && !active;
      entry.slabMat.opacity = isolating && !active ? 0.35 : 1;
      entry.slabMat.needsUpdate = true;
      entry.wallMeshes.forEach((m) => {
        m.material = active ? entry.wallTopMat : entry.wallMat;
        m.visible = !isolating || active;
      });
    });
    requestRenderRef.current();
  }, [selectedRoomId, heatmapMode, isolateSelectedRoom]);

  // Instant 0ms GPU cutaway plane height update (zero WebGL rebuild or camera reset)
  useEffect(() => {
    cutawayPlaneRef.current.constant = wallHeight + 0.22;
    requestRenderRef.current();
  }, [wallHeight]);

  // Instant 0ms layer visibility toggles (zero WebGL teardown or camera reset)
  useEffect(() => {
    if (brahmaGroupRef.current) {
      brahmaGroupRef.current.visible = showBrahmasthan;
    }
    if (furnitureGroupRef.current) {
      furnitureGroupRef.current.visible = showFurniture;
    }
    if (openingAuditGroupRef.current) {
      openingAuditGroupRef.current.visible = showOpeningAudit;
    }
    if (mepGroupRef.current) {
      mepGroupRef.current.visible = showMep;
    }
    requestRenderRef.current();
  }, [showBrahmasthan, showFurniture, showOpeningAudit, showMep]);

  // Instant 0ms multi-storey stacked & exploded floor positioning
  useEffect(() => {
    for (const item of stackedFloorGroupsRef.current) {
      item.group.visible = showAllFloors;
      item.group.position.y = item.deltaIdx * (11.2 + explodedGapFt);
    }
    requestRenderRef.current();
  }, [showAllFloors, explodedGapFt]);

  // Zen mode keyboard shortcut (H toggles controls dock)
  useEffect(() => {
    const onZenKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setDockExpanded((v) => !v);
      }
    };
    window.addEventListener('keydown', onZenKey);
    return () => window.removeEventListener('keydown', onZenKey);
  }, []);

  // Instant 0ms interior style preset palette update (zero WebGL teardown)
  useEffect(() => {
    const mats = styleMaterialsRef.current;
    if (!mats) return;
    const palette = STYLE_PRESET_PALETTES[stylePreset];
    mats.groundMat.color.set(palette.ground);
    mats.wallMat.color.set(palette.wall);
    mats.wallTopMat.color.set(palette.wallTop);
    mats.woodMat.color.set(palette.woodTint);
    mats.archWoodMat.color.set(palette.woodTint);
    mats.fabricMat.color.set(palette.fabric);
    mats.linenMat.color.set(palette.linen);
    mats.brassMat.color.set(palette.brass);
    mats.archBrassMat.color.set(palette.brass);
    mats.stoneMat.color.set(palette.stone);
    requestRenderRef.current();
    if (pendingStyleCaptureRef.current === stylePreset) {
      const targetStyle = pendingStyleCaptureRef.current;
      pendingStyleCaptureRef.current = null;
      window.setTimeout(() => {
        void captureInteriorRenderRef.current(targetStyle);
      }, 30);
    }
  }, [stylePreset]);

  // Keep floor index & camera cache valid when switching projects
  useEffect(() => {
    setLocalFloorIdx(0);
    setSelectedRoomId(null);
    setGuidedTourActive(false);
    setShowAllFloors(false);
    savedCameraRef.current = null;
  }, [project.id]);

  const floor = project.floors[activeFloorIdx] || project.floors[0];
  const bounds = useMemo(() => getFloorBounds(floor), [floor]);
  const brahma = useMemo(() => getBrahmasthanBox(bounds), [bounds]);
  const verticalConflicts = useMemo(
    () =>
      project.floors.length >= 2
        ? computeVerticalStackConflicts(project.floors, project.northAngleDeg)
        : [],
    [project.floors, project.northAngleDeg]
  );
  const criticalStackCount = useMemo(
    () => verticalConflicts.filter((c) => c.severity === 'critical').length,
    [verticalConflicts]
  );
  const openingAudit = useMemo(
    () => (floor ? auditFloorOpeningsVastu(floor, project.northAngleDeg, project.siteData) : null),
    [floor, project.northAngleDeg, project.siteData]
  );
  const openingAuditByKey = useMemo(() => {
    const map = new Map<string, NonNullable<typeof openingAudit>['items'][number]>();
    if (openingAudit) {
      for (const item of openingAudit.items) {
        map.set(`${item.roomId}::${item.openingId}`, item);
      }
    }
    return map;
  }, [openingAudit]);

  const download3dAsset = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const frameRoomInCamera = (roomId: string) => {
    const targetRoom = floor?.rooms.find((r) => r.id === roomId);
    if (!targetRoom) return;
    const rx = targetRoom.x + targetRoom.width / 2 - bounds.centerX;
    const rz = targetRoom.y + targetRoom.height / 2 - bounds.centerY;
    const roomSpan = Math.max(targetRoom.width, targetRoom.height, 12);
    const offset = Math.max(16, roomSpan * 1.45);
    const lerp = cameraLerpRef.current;
    lerp.targetLook.set(rx, 2.2, rz);
    lerp.targetPos.set(rx + offset * 0.78, Math.max(13, roomSpan * 1.05), rz + offset * 0.85);
    lerp.active = true;
    requestRenderRef.current();
  };

  // Sync externally selected room & smoothly glide camera to frame it
  useEffect(() => {
    if (externalSelectedRoomId !== undefined) {
      setSelectedRoomId(externalSelectedRoomId);
      if (externalSelectedRoomId) {
        const flIdx = project.floors.findIndex((fl) =>
          fl.rooms.some((r) => r.id === externalSelectedRoomId)
        );
        if (flIdx >= 0 && flIdx !== activeFloorIdx) {
          setActiveFloorIdx(flIdx);
        }
        window.setTimeout(() => frameRoomInCamera(externalSelectedRoomId), 90);
      }
    }
  }, [externalSelectedRoomId]);

  const selectedRoomAnalysis = useMemo(
    () => analysis.roomAnalyses.find((r) => r.roomId === selectedRoomId) || null,
    [analysis.roomAnalyses, selectedRoomId]
  );

  // Refs for stable scene rebuilds & synchronized Interior Render style-switch capture
  const pendingStyleCaptureRef = useRef<InteriorStylePreset | null>(null);
  const captureInteriorRenderRef = useRef<(overrideStyle?: InteriorStylePreset) => Promise<void>>(
    async () => {}
  );

  // Stable primitive signature of visual 3D state so unrelated edits (BOQ/remedies/chat) never tear down WebGL
  const sceneSignature = useMemo(() => {
    if (!floor) return 'empty';
    const roomSig = floor.rooms
      .map((r) => {
        const ra = analysis.roomAnalyses.find((x) => x.roomId === r.id);
        const col = project.colourSelections?.[r.id]?.wallHex || r.wallColourHex || '';
        const furnSig = (r.furniture || [])
          .map((f) => `${f.catalogId}:${f.x},${f.y},${f.width},${f.depth},${f.rotationDeg}`)
          .join('|');
        const opSig = (r.openings || [])
          .map(
            (o) =>
              `${o.kind[0]}${o.wall}${o.offsetFt}x${o.widthFt}x${o.heightFt ?? ''}:${o.sillHeightFt ?? ''}:${o.leafStyle ?? ''}:${o.swingDir ?? ''}:${o.hingeSide ?? ''}:${o.isMainEntrance ? 'M' : ''}`
          )
          .join(',');
        const polySig = r.polygon ? `P${r.polygon.length}` : '';
        return `${r.id}:${r.roomType}:${r.x},${r.y},${r.width},${r.height}:${polySig}:${r.doorWall}:${(r.windowWalls || []).join('')}:${opSig}:${col}:${ra?.status || ''}:${ra?.score ?? ''}:${furnSig}`;
      })
      .join(';');
    const colSig = (floor.columns || []).map((c) => `${c.id}:${c.x},${c.y},${c.widthFt},${c.depthFt}`).join(',');
    const partSig = (floor.walls || [])
      .filter((w) => w.wallKind === 'lightweight_gypsum')
      .map((w) => `${w.id}:${w.x1},${w.y1}-${w.x2},${w.y2}`)
      .join(',');
    const mepSig = (floor.mepElements || []).map((m) => `${m.id}:${m.kind}:${m.x},${m.y},${m.width},${m.height}`).join(',');
    const stackSig = verticalConflicts
      .filter((c) => c.severity !== 'aligned')
      .map((c) => `${c.upperFloorIndex}-${c.lowerFloorIndex}-${c.upperRoomId}-${c.lowerRoomId}-${c.severity}`)
      .join(';');
    return `${floor.id}|F:${project.floors.length}|${floor.widthFt}x${floor.heightFt}|N:${project.northAngleDeg}|P:${project.siteData?.mainGatePada || ''}|B:${analysis.brahmasthanStatus.status}|R:${roomSig}|C:${colSig}|W:${partSig}|M:${mepSig}|S:${stackSig}`;
  }, [floor, project.floors.length, project.northAngleDeg, project.siteData?.mainGatePada, project.colourSelections, analysis.roomAnalyses, analysis.brahmasthanStatus.status, verticalConflicts]);

  // Instant 60fps real-time solar lighting update without rebuilding the WebGL scene
  useEffect(() => {
    const refs = solarRefs.current;
    if (!refs.scene || !refs.sunLight || !refs.hemiLight) return;

    const rig = computeSolarRig(solarHour, project.northAngleDeg, refs.arcRadius, siteLatitudeDeg, solarSeason);
    refs.sunLight.position.copy(rig.position);
    refs.sunLight.color.set(rig.sunColor);
    refs.sunLight.intensity = rig.sunIntensity;

    refs.hemiLight.color.set(rig.skyColor);
    refs.hemiLight.groundColor.set(rig.groundColor);
    refs.hemiLight.intensity = rig.hemiIntensity;

    refs.scene.background = new THREE.Color(rig.bgColor);
    if (refs.scene.fog instanceof THREE.Fog) {
      refs.scene.fog.color.set(rig.bgColor);
    }

    if (refs.sunOrb) {
      refs.sunOrb.position.copy(rig.position);
      refs.sunOrb.visible = showSunPath;
    }
    if (refs.sunRay) {
      const posAttr = refs.sunRay.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, rig.position.x, rig.position.y, rig.position.z);
      posAttr.setXYZ(1, 0, 1.5, 0);
      posAttr.needsUpdate = true;
      refs.sunRay.visible = showSunPath;
    }
    if (refs.sunArcGroup) {
      refs.sunArcGroup.visible = showSunPath;
    }
    if (refs.interiorLamps.length > 0) {
      const duskFactor =
        solarHour >= 16.75
          ? Math.min(1, (solarHour - 16.5) / 1.5)
          : solarHour <= 7.25
            ? Math.min(1, (7.5 - solarHour) / 1.5)
            : 0;
      for (const lamp of refs.interiorLamps) {
        lamp.intensity = duskFactor * 18;
      }
    }

    requestRenderRef.current();
  }, [solarHour, showSunPath, project.northAngleDeg, siteLatitudeDeg, solarSeason]);

  // Build & manage Three.js architectural scene cleanly
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount || !floor) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, mount.clientWidth);
    const height = Math.max(340, mount.clientHeight);
    const span = Math.max(bounds.width, bounds.height, 36);
    const arcRadius = span * 0.95;

    const initialRig = computeSolarRig(solarHour, project.northAngleDeg, arcRadius, siteLatitudeDeg, solarSeason);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialRig.bgColor);
    scene.fog = new THREE.Fog(initialRig.bgColor, 90, 240);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 420);
    const savedCam = savedCameraRef.current;
    if (savedCam && savedCam.floorId === floor.id) {
      camera.position.copy(savedCam.pos);
    } else {
      camera.position.set(span * 0.9, span * 0.76, span * 0.94);
    }
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    rendererRef.current = renderer;
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRenderRef.current();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    // PBR Environment Lighting via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Dynamic Solar Key Light + Hemisphere Sky/Ground Bounce + Architectural Fill Rim
    const hemi = new THREE.HemisphereLight(
      initialRig.skyColor,
      initialRig.groundColor,
      initialRig.hemiIntensity
    );
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(initialRig.sunColor, initialRig.sunIntensity);
    sun.position.copy(initialRig.position);
    if (!isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.radius = 3;
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = span * 4.2;
      const d = span * 1.05;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.025;
    }
    scene.add(sun);

    const fillRim = new THREE.DirectionalLight('#D3E2EB', 0.42);
    fillRim.position.set(-span * 0.85, span * 0.55, -span * 0.85);
    scene.add(fillRim);

    // Warm Architectural Interior Lamps (auto-illuminate interiors during Dawn/Dusk solar hours)
    const interiorLamps: THREE.PointLight[] = [];
    const duskInit =
      solarHour >= 16.75
        ? Math.min(1, (solarHour - 16.5) / 1.5)
        : solarHour <= 7.25
          ? Math.min(1, (7.5 - solarHour) / 1.5)
          : 0;
    const lampRooms = (floor.rooms || []).slice(0, 3);
    for (const lr of lampRooms) {
      const lx = lr.x + lr.width / 2 - bounds.centerX;
      const lz = lr.y + lr.height / 2 - bounds.centerY;
      const lamp = new THREE.PointLight('#FFD79A', duskInit * 18, Math.max(22, span * 0.65), 1.6);
      lamp.position.set(lx, 7.2, lz);
      scene.add(lamp);
      interiorLamps.push(lamp);
    }

    // True-North-Aligned 3D Solar Sun-Path Arc & Glowing Solar Orb
    const sunArcGroup = new THREE.Group();
    const arcPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const h = 6 + (12 * i) / 48;
      arcPts.push(computeSolarRig(h, project.northAngleDeg, arcRadius).position);
    }
    const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
    const arcLine = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({ color: '#9E533B', transparent: true, opacity: 0.58 })
    );
    sunArcGroup.add(arcLine);

    // Subtle brass hour tick markers along the solar arc (Dawn, 09:00, Noon, 15:00, Dusk)
    const tickMat = new THREE.MeshStandardMaterial({
      color: '#9E533B',
      metalness: 0.65,
      roughness: 0.32,
    });
    for (const h of [6.5, 9, 12, 15, 17.5]) {
      const p = computeSolarRig(h, project.northAngleDeg, arcRadius).position;
      const tick = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), tickMat);
      tick.position.copy(p);
      sunArcGroup.add(tick);
    }

    // Horizon base azimuth ring beneath the sun-path
    const horizonRing = new THREE.Mesh(
      new THREE.RingGeometry(arcRadius - 0.14, arcRadius + 0.14, 72),
      new THREE.MeshBasicMaterial({
        color: '#9E533B',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.24,
      })
    );
    horizonRing.rotation.x = -Math.PI / 2;
    horizonRing.position.y = -0.58;
    sunArcGroup.add(horizonRing);
    sunArcGroup.visible = showSunPath;
    scene.add(sunArcGroup);

    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(1.75, 20, 20),
      new THREE.MeshStandardMaterial({
        color: '#F5C469',
        emissive: '#E59F36',
        emissiveIntensity: 0.85,
        roughness: 0.22,
      })
    );
    sunOrb.position.copy(initialRig.position);
    sunOrb.visible = showSunPath;
    scene.add(sunOrb);

    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      initialRig.position.clone(),
      new THREE.Vector3(0, 1.5, 0),
    ]);
    const sunRay = new THREE.Line(
      rayGeo,
      new THREE.LineBasicMaterial({ color: '#D2A149', transparent: true, opacity: 0.35 })
    );
    sunRay.visible = showSunPath;
    scene.add(sunRay);

    solarRefs.current = {
      scene,
      sunLight: sun,
      hemiLight: hemi,
      sunOrb,
      sunRay,
      sunArcGroup,
      interiorLamps,
      arcRadius,
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 12;
    controls.maxDistance = span * 3.1;
    if (savedCam && savedCam.floorId === floor.id) {
      controls.target.copy(savedCam.target);
    } else {
      controls.target.set(0, 2, 0);
    }
    controls.enabled = viewModeRef.current === 'orbit';
    controls.update();
    controlsRef.current = controls;
    roomHighlightMapRef.current.clear();

    // Shared procedural textures & materials
    const stoneTex = createProceduralStoneTexture();
    const timberTex = createProceduralTimberTexture();
    const compassTex = createCompassDialTexture();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    stoneTex.anisotropy = Math.min(8, maxAniso);
    timberTex.anisotropy = Math.min(8, maxAniso);
    compassTex.anisotropy = Math.min(8, maxAniso);

    const cutawayPlane = cutawayPlaneRef.current;
    cutawayPlane.constant = wallHeight + 0.22;
    const FULL_WALL_H = 10.5;

    const palette = STYLE_PRESET_PALETTES[stylePreset];
    const groundMat = new THREE.MeshStandardMaterial({ color: palette.ground, roughness: 0.92 });
    const plinthMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.78 });
    const wallMat = new THREE.MeshStandardMaterial({
      color: palette.wall,
      roughness: 0.82,
      clippingPlanes: [cutawayPlane],
    });
    const wallTopMat = new THREE.MeshStandardMaterial({
      color: palette.wallTop,
      roughness: 0.7,
      clippingPlanes: [cutawayPlane],
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#C7DFEA',
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.1,
    });
    const archGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#C7DFEA',
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.1,
      clippingPlanes: [cutawayPlane],
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: timberTex,
      color: palette.woodTint,
      roughness: 0.68,
    });
    const archWoodMat = new THREE.MeshStandardMaterial({
      map: timberTex,
      color: palette.woodTint,
      roughness: 0.68,
      clippingPlanes: [cutawayPlane],
    });
    const fabricMat = new THREE.MeshStandardMaterial({ color: palette.fabric, roughness: 0.86 });
    const linenMat = new THREE.MeshStandardMaterial({ color: palette.linen, roughness: 0.9 });
    const brassMat = new THREE.MeshStandardMaterial({ color: palette.brass, metalness: 0.68, roughness: 0.3 });
    const archBrassMat = new THREE.MeshStandardMaterial({
      color: palette.brass,
      metalness: 0.68,
      roughness: 0.3,
      clippingPlanes: [cutawayPlane],
    });
    const stoneMat = new THREE.MeshStandardMaterial({ color: palette.stone, roughness: 0.62 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#2B302D', metalness: 0.55, roughness: 0.42 });
    const archDarkMetalMat = new THREE.MeshStandardMaterial({
      color: '#2B302D',
      metalness: 0.55,
      roughness: 0.42,
      clippingPlanes: [cutawayPlane],
    });
    styleMaterialsRef.current = {
      groundMat,
      wallMat,
      wallTopMat,
      woodMat,
      archWoodMat,
      fabricMat,
      linenMat,
      brassMat,
      archBrassMat,
      stoneMat,
    };
    const furnitureGroup = new THREE.Group();
    furnitureGroup.visible = showFurniture;
    scene.add(furnitureGroup);
    furnitureGroupRef.current = furnitureGroup;

    const openingAuditGroup = new THREE.Group();
    openingAuditGroup.visible = showOpeningAudit;
    scene.add(openingAuditGroup);
    openingAuditGroupRef.current = openingAuditGroup;

    const mepGroup = new THREE.Group();
    mepGroup.visible = showMep;
    scene.add(mepGroup);
    mepGroupRef.current = mepGroup;

    const conflictCriticalMat = new THREE.MeshStandardMaterial({
      color: '#DC2626',
      emissive: '#7F1D1D',
      emissiveIntensity: 0.45,
      roughness: 0.35,
      clippingPlanes: [cutawayPlane],
    });
    const conflictWarningMat = new THREE.MeshStandardMaterial({
      color: '#D97706',
      emissive: '#78350F',
      emissiveIntensity: 0.4,
      roughness: 0.35,
      clippingPlanes: [cutawayPlane],
    });
    const alignedMainMat = new THREE.MeshStandardMaterial({
      color: '#0F766E',
      emissive: '#064E3B',
      emissiveIntensity: 0.3,
      roughness: 0.32,
      clippingPlanes: [cutawayPlane],
    });

    // Ground landscape plane
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.65;
    ground.receiveShadow = !isSoftwareGl;
    scene.add(ground);

    // Stepped architectural site plinth (2-tier composite)
    const plinthW = bounds.width + 6;
    const plinthD = bounds.height + 6;
    const lowerPlinth = new THREE.Mesh(new THREE.BoxGeometry(plinthW + 3, 0.35, plinthD + 3), stoneMat);
    lowerPlinth.position.y = -0.45;
    lowerPlinth.receiveShadow = !isSoftwareGl;
    scene.add(lowerPlinth);

    const mainPlinth = new THREE.Mesh(new THREE.BoxGeometry(plinthW, 0.35, plinthD), plinthMat);
    mainPlinth.position.y = -0.12;
    mainPlinth.receiveShadow = !isSoftwareGl;
    scene.add(mainPlinth);

    // Subtle brass architectural border inlay around plinth
    const borderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(plinthW, 0.36, plinthD));
    const borderLines = new THREE.LineSegments(
      borderGeo,
      new THREE.LineBasicMaterial({ color: '#9E533B', transparent: true, opacity: 0.55 })
    );
    borderLines.position.y = -0.12;
    scene.add(borderLines);

    // Helper: floorPlan (x,y) -> 3D world (wx, wz) centered at origin
    const toWorldX = (x: number) => x - bounds.centerX;
    const toWorldZ = (y: number) => y - bounds.centerY;

    // Real-world irregular site parcel boundary & setback outline on ground plane
    if (project.siteData.plotBoundaryFt && project.siteData.plotBoundaryFt.length >= 3) {
      const resolvedSite = resolveSitePolygonFt(project.siteData, bounds.width, bounds.height);
      const shiftX = bounds.minX - resolvedSite.offsetXFt;
      const shiftY = bounds.minY - resolvedSite.offsetYFt;

      // Extruded translucent survey turf / site parcel pad
      const siteShape = new THREE.Shape();
      resolvedSite.polygonFt.forEach((p, idx) => {
        const wx = toWorldX(p.x + shiftX);
        const wz = -toWorldZ(p.y + shiftY);
        if (idx === 0) siteShape.moveTo(wx, wz);
        else siteShape.lineTo(wx, wz);
      });
      siteShape.closePath();

      const sitePadGeo = new THREE.ShapeGeometry(siteShape);
      const sitePad = new THREE.Mesh(
        sitePadGeo,
        new THREE.MeshStandardMaterial({
          color: '#1E3A2D',
          transparent: true,
          opacity: 0.16,
          roughness: 0.92,
          side: THREE.DoubleSide,
        })
      );
      sitePad.rotation.x = -Math.PI / 2;
      sitePad.position.y = -0.58;
      scene.add(sitePad);

      // Outer site property line in antique brass
      const outerPts3 = resolvedSite.polygonFt.map(
        (p) => new THREE.Vector3(toWorldX(p.x + shiftX), -0.52, toWorldZ(p.y + shiftY))
      );
      outerPts3.push(outerPts3[0].clone());
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(outerPts3),
          new THREE.LineBasicMaterial({ color: '#C86446' })
        )
      );

      // Inward setback envelope line
      if (resolvedSite.insetFt.length >= 3) {
        const insetPts3 = resolvedSite.insetFt.map(
          (p) => new THREE.Vector3(toWorldX(p.x + shiftX), -0.5, toWorldZ(p.y + shiftY))
        );
        insetPts3.push(insetPts3[0].clone());
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(insetPts3),
            new THREE.LineBasicMaterial({ color: '#F7F2EC', transparent: true, opacity: 0.65 })
          )
        );
      }
    }

    // Pickable room floor meshes for raycasting
    const resolvedArch = resolveFloorArchitecture(floor);
    const pickableRoomMeshes: THREE.Mesh[] = [];
    const extWallT = Math.max(0.45, Math.min(1.5, (floor.wallThicknessSummary?.exteriorIn ?? resolvedArch.wallThicknessSummary.exteriorIn ?? 9) / 12));
    const intWallT = Math.max(0.32, Math.min(1.2, (floor.wallThicknessSummary?.interiorIn ?? resolvedArch.wallThicknessSummary.interiorIn ?? 6) / 12));
    const cadWalls = resolvedArch.walls;
    const renderedLinkedOpeningIds = new Set<string>();

    for (const room of floor.rooms) {
      const rAnalysis = analysis.roomAnalyses.find((ra) => ra.roomId === room.id);
      const cx = toWorldX(room.x + room.width / 2);
      const cz = toWorldZ(room.y + room.height / 2);
      const isSelected = selectedRoomIdRef.current === room.id;

      // Floor slab color: Architectural finish + cached Vastu heatmap tone for instant 0ms toggle
      const baseFloorColor = project.colourSelections?.[room.id]?.wallHex || room.wallColourHex || '#F5F2EA';
      const heatmapFloorColor = rAnalysis
        ? rAnalysis.status === 'critical'
          ? '#D96B5C'
          : rAnalysis.status === 'moderate'
            ? '#D99E4E'
            : '#4C9173'
        : baseFloorColor;
      const floorColor = heatmapMode ? heatmapFloorColor : baseFloorColor;

      const slabMat = new THREE.MeshStandardMaterial({
        color: isSelected ? '#DCEEE4' : floorColor,
        roughness: 0.72,
      });

      let slab: THREE.Mesh;
      if (room.polygon && room.polygon.length >= 3) {
        const shape = new THREE.Shape();
        room.polygon.forEach((pt, idx) => {
          const sx = toWorldX(pt.x);
          const sy = -toWorldZ(pt.y);
          if (idx === 0) shape.moveTo(sx, sy);
          else shape.lineTo(sx, sy);
        });
        shape.closePath();
        const polyGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
        polyGeo.rotateX(-Math.PI / 2);
        slab = new THREE.Mesh(polyGeo, slabMat);
        slab.position.set(0, 0.05, 0);
      } else {
        slab = new THREE.Mesh(new THREE.BoxGeometry(room.width - 0.1, 0.14, room.height - 0.1), slabMat);
        slab.position.set(cx, 0.12, cz);
      }
      slab.receiveShadow = !isSoftwareGl;
      slab.userData = { roomId: room.id };
      scene.add(slab);
      pickableRoomMeshes.push(slab);

      // Composite room walls with exact multi-opening cutouts, hinged/double/sliding doors & mullioned windows
      const wallGroup = new THREE.Group();
      const wh = FULL_WALL_H;
      const roomWallMeshes: THREE.Mesh[] = [];
      const activeWallMat = isSelected ? wallTopMat : wallMat;

      const addWallBox = (bx: number, by: number, bz: number, bw: number, bh: number, bd: number) => {
        if (bw < 0.08 || bh < 0.08 || bd < 0.08) return;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), activeWallMat);
        seg.position.set(bx, by, bz);
        seg.castShadow = !isSoftwareGl;
        seg.receiveShadow = !isSoftwareGl;
        wallGroup.add(seg);
        roomWallMeshes.push(seg);
      };

      const addArchitecturalWallWithOpenings = (
        wallSide: 'N' | 'S' | 'E' | 'W',
        wallOps: NonNullable<RoomEntity['openings']>
      ) => {
        const isHoriz = wallSide === 'N' || wallSide === 'S';
        const totalLen = isHoriz ? room.width : room.height;
        const startWorld = isHoriz ? toWorldX(room.x) : toWorldZ(room.y);
        const fixedCoord =
          wallSide === 'N'
            ? toWorldZ(room.y)
            : wallSide === 'S'
            ? toWorldZ(room.y + room.height)
            : wallSide === 'W'
            ? toWorldX(room.x)
            : toWorldX(room.x + room.width);
        // Resolve exact architectural wall thickness: matched CAD wall -> 9" exterior perimeter -> 6" inner wall
        const edgePlanFixed =
          wallSide === 'N'
            ? room.y
            : wallSide === 'S'
            ? room.y + room.height
            : wallSide === 'W'
            ? room.x
            : room.x + room.width;
        const edgePlanStart = isHoriz ? room.x : room.y;
        const edgePlanEnd = edgePlanStart + totalLen;
        let matchedThicknessFt: number | null = null;
        for (const cw of cadWalls) {
          if (cw.wallKind === 'lightweight_gypsum') continue;
          const cwHoriz = Math.abs(cw.y2 - cw.y1) <= 0.35;
          const cwVert = Math.abs(cw.x2 - cw.x1) <= 0.35;
          if (isHoriz && cwHoriz) {
            const cwY = (cw.y1 + cw.y2) / 2;
            if (Math.abs(cwY - edgePlanFixed) <= 1.0) {
              const ov = Math.min(edgePlanEnd, Math.max(cw.x1, cw.x2)) - Math.max(edgePlanStart, Math.min(cw.x1, cw.x2));
              if (ov >= Math.min(2.0, totalLen * 0.25)) {
                matchedThicknessFt = Math.max(0.32, Math.min(1.5, (cw.thicknessIn || (cw.wallKind === 'exterior_load_bearing' ? 9 : 6)) / 12));
                break;
              }
            }
          } else if (!isHoriz && cwVert) {
            const cwX = (cw.x1 + cw.x2) / 2;
            if (Math.abs(cwX - edgePlanFixed) <= 1.0) {
              const ov = Math.min(edgePlanEnd, Math.max(cw.y1, cw.y2)) - Math.max(edgePlanStart, Math.min(cw.y1, cw.y2));
              if (ov >= Math.min(2.0, totalLen * 0.25)) {
                matchedThicknessFt = Math.max(0.32, Math.min(1.5, (cw.thicknessIn || (cw.wallKind === 'exterior_load_bearing' ? 9 : 6)) / 12));
                break;
              }
            }
          }
        }
        const isOuterEnvelopeSide =
          (wallSide === 'N' && Math.abs(room.y - bounds.minY) <= 1.25) ||
          (wallSide === 'S' && Math.abs(room.y + room.height - bounds.maxY) <= 1.25) ||
          (wallSide === 'W' && Math.abs(room.x - bounds.minX) <= 1.25) ||
          (wallSide === 'E' && Math.abs(room.x + room.width - bounds.maxX) <= 1.25);
        const sideWallT = matchedThicknessFt ?? (isOuterEnvelopeSide ? extWallT : intWallT);
        // Inward normal into the room (world X/Z)
        const inX = wallSide === 'W' ? 1 : wallSide === 'E' ? -1 : 0;
        const inZ = wallSide === 'N' ? 1 : wallSide === 'S' ? -1 : 0;

        // Sort & sanitize openings into non-overlapping [s0, s1] intervals along [0, totalLen]
        const sorted = wallOps
          .map((op) => {
            const w = Math.max(1.4, Math.min(totalLen - 0.6, op.widthFt || (op.kind === 'door' ? 3.0 : 4.0)));
            const center = Math.max(w / 2 + 0.25, Math.min(totalLen - w / 2 - 0.25, op.offsetFt));
            return { op, s0: center - w / 2, s1: center + w / 2, w };
          })
          .sort((a, b) => a.s0 - b.s0);

        const cleanOps: typeof sorted = [];
        let lastEnd = 0;
        for (const item of sorted) {
          if (item.s0 >= lastEnd + 0.1) {
            cleanOps.push(item);
            lastEnd = item.s1;
          }
        }

        if (cleanOps.length === 0) {
          const mid = startWorld + totalLen / 2;
          addWallBox(
            isHoriz ? mid : fixedCoord,
            wh / 2 + 0.18,
            isHoriz ? fixedCoord : mid,
            isHoriz ? totalLen : sideWallT,
            wh,
            isHoriz ? sideWallT : totalLen
          );
          return;
        }

        let cursor = 0;
        for (const { op, s0, s1, w } of cleanOps) {
          // 1. Solid pier before this opening
          const pierLen = s0 - cursor;
          if (pierLen >= 0.12) {
            const pMid = startWorld + cursor + pierLen / 2;
            addWallBox(
              isHoriz ? pMid : fixedCoord,
              wh / 2 + 0.18,
              isHoriz ? fixedCoord : pMid,
              isHoriz ? pierLen : sideWallT,
              wh,
              isHoriz ? sideWallT : pierLen
            );
          }

          const oMid = startWorld + (s0 + s1) / 2;
          const ox = isHoriz ? oMid : fixedCoord;
          const oz = isHoriz ? fixedCoord : oMid;

          const isDoor = op.kind === 'door';
          const isVent = op.kind === 'ventilator';
          const leafStyle = op.leafStyle || (isDoor ? 'single' : isVent ? 'louver' : 'casement');
          const sillH = isDoor ? 0 : Math.max(0.5, Math.min(wh - 1.4, op.sillHeightFt ?? (isVent ? 6.5 : 3.0)));
          const opH = Math.max(
            1.2,
            Math.min(wh - sillH - 0.25, op.heightFt || (isDoor ? 7.0 : isVent ? 1.5 : 4.0))
          );
          const headY = sillH + opH;
          const auditItem = openingAuditByKey.get(`${room.id}::${op.id}`);
          const auditStatus = auditItem?.overallStatus;
          const hasAuditConflict = auditStatus === 'critical' || auditStatus === 'warning';
          const auditAccentMat =
            auditStatus === 'critical'
              ? conflictCriticalMat
              : auditStatus === 'warning'
              ? conflictWarningMat
              : op.isMainEntrance
              ? alignedMainMat
              : null;

          // 2. Sill wall below window / ventilator
          if (!isDoor && sillH > 0.15) {
            addWallBox(
              ox,
              sillH / 2 + 0.18,
              oz,
              isHoriz ? w : sideWallT,
              sillH,
              isHoriz ? sideWallT : w
            );
          }

          // 3. Header / lintel wall above opening
          const lintelH = wh - headY;
          if (lintelH > 0.15) {
            addWallBox(
              ox,
              headY + lintelH / 2 + 0.18,
              oz,
              isHoriz ? w : sideWallT,
              lintelH,
              isHoriz ? sideWallT : w
            );
          }

          // 4. Deduplicate shared interior partition leaves/frames so paired doors don't z-fight
          const alreadyRenderedPeer = Boolean(op.linkedOpeningId && renderedLinkedOpeningIds.has(op.linkedOpeningId));
          if (op.linkedOpeningId) renderedLinkedOpeningIds.add(op.linkedOpeningId);

          if (!alreadyRenderedPeer) {
            // Architectural frame header & jambs (clipped smoothly by cutawayPlane)
            const frameTop = new THREE.Mesh(
              new THREE.BoxGeometry(isHoriz ? w + 0.2 : sideWallT + 0.16, 0.2, isHoriz ? sideWallT + 0.16 : w + 0.2),
              isDoor ? archWoodMat : archDarkMetalMat
            );
            frameTop.position.set(ox, headY + 0.18, oz);
            wallGroup.add(frameTop);

            for (const endSign of [-1, 1]) {
              const jCoord = oMid + endSign * (w / 2);
              const jamb = new THREE.Mesh(
                new THREE.BoxGeometry(isHoriz ? 0.14 : sideWallT + 0.1, opH, isHoriz ? sideWallT + 0.1 : 0.14),
                isDoor ? archWoodMat : archDarkMetalMat
              );
              jamb.position.set(isHoriz ? jCoord : fixedCoord, sillH + opH / 2 + 0.18, isHoriz ? fixedCoord : jCoord);
              wallGroup.add(jamb);
            }

            // Semantic 3D floor threshold / sill & header alert strips inside toggleable openingAuditGroup (0ms toggle)
            if (auditAccentMat) {
              const stripY = isDoor ? 0.24 : sillH + 0.22;
              const stripDepth = isDoor ? sideWallT + 0.72 : sideWallT + 0.36;
              const alertStrip = new THREE.Mesh(
                new THREE.BoxGeometry(isHoriz ? w + 0.24 : stripDepth, 0.1, isHoriz ? stripDepth : w + 0.24),
                auditAccentMat
              );
              alertStrip.position.set(ox, stripY, oz);
              openingAuditGroup.add(alertStrip);

              if (hasAuditConflict) {
                const headerAlert = new THREE.Mesh(
                  new THREE.BoxGeometry(isHoriz ? w + 0.28 : sideWallT + 0.26, 0.24, isHoriz ? sideWallT + 0.26 : w + 0.28),
                  auditAccentMat
                );
                headerAlert.position.set(ox, headY + 0.22, oz);
                openingAuditGroup.add(headerAlert);
              }
            }

            if (isDoor) {
              const swingSign = op.swingDir === 'out' ? -1 : 1;
              if (leafStyle === 'sliding' || op.swingDir === 'sliding') {
                // Dual offset glazed sliding panels
                const panelW = w * 0.54;
                for (const pSign of [-1, 1]) {
                  const pMid = oMid + pSign * (w * 0.23);
                  const offsetN = pSign * 0.1;
                  const panel = new THREE.Mesh(
                    new THREE.BoxGeometry(isHoriz ? panelW : 0.1, opH - 0.15, isHoriz ? 0.1 : panelW),
                    archGlassMat
                  );
                  panel.position.set(
                    (isHoriz ? pMid : fixedCoord) + inX * offsetN,
                    opH / 2 + 0.18,
                    (isHoriz ? fixedCoord : pMid) + inZ * offsetN
                  );
                  wallGroup.add(panel);
                }
              } else if (leafStyle === 'double' || leafStyle === 'french') {
                // Symmetrical dual leaves rotated ajar ~32°
                const halfLeafW = w / 2 - 0.08;
                const leafMat = leafStyle === 'french' ? archGlassMat : archWoodMat;
                for (const sideSign of [-1, 1]) {
                  const pivot = new THREE.Group();
                  const jCoord = oMid + sideSign * (w / 2 - 0.06);
                  pivot.position.set(isHoriz ? jCoord : fixedCoord, 0.18, isHoriz ? fixedCoord : jCoord);
                  const leaf = new THREE.Mesh(
                    new THREE.BoxGeometry(isHoriz ? halfLeafW : 0.12, opH - 0.1, isHoriz ? 0.12 : halfLeafW),
                    leafMat
                  );
                  leaf.position.set(isHoriz ? -sideSign * (halfLeafW / 2) : 0, opH / 2, isHoriz ? 0 : -sideSign * (halfLeafW / 2));
                  pivot.add(leaf);
                  const rotDir = (isHoriz ? (inZ > 0 ? 1 : -1) : (inX > 0 ? -1 : 1)) * swingSign * sideSign;
                  pivot.rotation.y = rotDir * 0.55;
                  wallGroup.add(pivot);
                }
              } else {
                // Single-leaf hinged door rotated ajar ~36° with brass handle
                const pivot = new THREE.Group();
                const hingeEndSign = op.hingeSide === 'right' ? 1 : -1;
                const jCoord = oMid + hingeEndSign * (w / 2 - 0.06);
                pivot.position.set(isHoriz ? jCoord : fixedCoord, 0.18, isHoriz ? fixedCoord : jCoord);
                const leafW = Math.max(1.2, w - 0.14);
                const leaf = new THREE.Mesh(
                  new THREE.BoxGeometry(isHoriz ? leafW : 0.14, opH - 0.1, isHoriz ? 0.14 : leafW),
                  archWoodMat
                );
                leaf.position.set(
                  isHoriz ? -hingeEndSign * (leafW / 2) : 0,
                  opH / 2,
                  isHoriz ? 0 : -hingeEndSign * (leafW / 2)
                );
                pivot.add(leaf);
                const handle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), archBrassMat);
                handle.position.set(
                  isHoriz ? -hingeEndSign * (leafW * 0.85) : 0.1,
                  Math.min(3.3, opH * 0.48),
                  isHoriz ? 0.1 : -hingeEndSign * (leafW * 0.85)
                );
                pivot.add(handle);
                const rotDir = (isHoriz ? (inZ > 0 ? 1 : -1) : (inX > 0 ? -1 : 1)) * swingSign * hingeEndSign;
                pivot.rotation.y = rotDir * 0.62;
                wallGroup.add(pivot);
              }
            } else {
              // Window or Ventilator glazing + sill + central mullion (+ ajar sash for casement windows)
              const glass = new THREE.Mesh(
                new THREE.BoxGeometry(isHoriz ? w - 0.12 : 0.1, opH - 0.12, isHoriz ? 0.1 : w - 0.12),
                archGlassMat
              );
              glass.position.set(ox, sillH + opH / 2 + 0.18, oz);
              wallGroup.add(glass);

              if (!isVent && leafStyle === 'casement' && op.swingDir !== 'none' && op.swingDir !== 'sliding') {
                const winSwingSign = op.swingDir === 'in' ? 1 : -1;
                const hingeEndSign = op.hingeSide === 'right' ? 1 : -1;
                const sashPivot = new THREE.Group();
                const jCoord = oMid + hingeEndSign * (w / 2 - 0.06);
                sashPivot.position.set(isHoriz ? jCoord : fixedCoord, sillH + 0.18, isHoriz ? fixedCoord : jCoord);
                const sashW = Math.min(w - 0.14, Math.max(1.2, w * 0.5));
                const sashFrame = new THREE.Mesh(
                  new THREE.BoxGeometry(isHoriz ? sashW : 0.09, opH - 0.14, isHoriz ? 0.09 : sashW),
                  archDarkMetalMat
                );
                sashFrame.position.set(
                  isHoriz ? -hingeEndSign * (sashW / 2) : 0,
                  opH / 2,
                  isHoriz ? 0 : -hingeEndSign * (sashW / 2)
                );
                sashPivot.add(sashFrame);
                const rotDir = (isHoriz ? (inZ > 0 ? 1 : -1) : (inX > 0 ? -1 : 1)) * winSwingSign * hingeEndSign;
                sashPivot.rotation.y = rotDir * 0.5;
                wallGroup.add(sashPivot);
              }

              const sill = new THREE.Mesh(
                new THREE.BoxGeometry(isHoriz ? w + 0.28 : sideWallT + 0.24, 0.18, isHoriz ? sideWallT + 0.24 : w + 0.28),
                archBrassMat
              );
              sill.position.set(ox, sillH + 0.12, oz);
              wallGroup.add(sill);

              if (!isVent && w >= 3.2) {
                const mullion = new THREE.Mesh(
                  new THREE.BoxGeometry(isHoriz ? 0.1 : sideWallT + 0.08, opH - 0.1, isHoriz ? sideWallT + 0.08 : 0.1),
                  archDarkMetalMat
                );
                mullion.position.set(ox, sillH + opH / 2 + 0.18, oz);
                wallGroup.add(mullion);
              }
            }
          }

          cursor = s1;
        }

        // 5. Trailing solid pier after last opening
        const tailLen = totalLen - cursor;
        if (tailLen >= 0.12) {
          const tMid = startWorld + cursor + tailLen / 2;
          addWallBox(
            isHoriz ? tMid : fixedCoord,
            wh / 2 + 0.18,
            isHoriz ? fixedCoord : tMid,
            isHoriz ? tailLen : sideWallT,
            wh,
            isHoriz ? sideWallT : tailLen
          );
        }
      };

      const winWalls = room.windowWalls || [];
      const explicitOps =
        room.openings && room.openings.length > 0
          ? room.openings
          : resolvedArch.openingsByRoomId[room.id] || [];
      const opsForWall = (w: 'N' | 'S' | 'E' | 'W'): NonNullable<RoomEntity['openings']> => {
        const matched = explicitOps.filter((o) => o.wall === w);
        if (matched.length > 0) return matched;
        // Fallback synthesis when room has only legacy doorWall / windowWalls
        const wallLen = w === 'N' || w === 'S' ? room.width : room.height;
        const synth: NonNullable<RoomEntity['openings']> = [];
        if (room.doorWall === w && wallLen > 4.5) {
          synth.push({
            id: `${room.id}_legacy_d_${w}`,
            kind: 'door',
            leafStyle: 'single',
            wall: w,
            offsetFt: Number((wallLen * 0.5).toFixed(2)),
            widthFt: 3.2,
            heightFt: 7.0,
            sillHeightFt: 0,
            swingDir: 'in',
            hingeSide: 'left',
            source: 'inferred',
          });
        } else if (winWalls.includes(w) && wallLen > 5.0) {
          synth.push({
            id: `${room.id}_legacy_w_${w}`,
            kind: 'window',
            leafStyle: 'casement',
            wall: w,
            offsetFt: Number((wallLen * 0.5).toFixed(2)),
            widthFt: Number(Math.min(5.2, wallLen * 0.42).toFixed(2)),
            heightFt: 3.5,
            sillHeightFt: 3.0,
            source: 'inferred',
          });
        }
        return synth;
      };

      addArchitecturalWallWithOpenings('N', opsForWall('N'));
      addArchitecturalWallWithOpenings('S', opsForWall('S'));
      addArchitecturalWallWithOpenings('E', opsForWall('E'));
      addArchitecturalWallWithOpenings('W', opsForWall('W'));

      scene.add(wallGroup);
      roomHighlightMapRef.current.set(room.id, {
        slabMat,
        baseColor: baseFloorColor,
        heatmapColor: heatmapFloorColor,
        wallMeshes: roomWallMeshes,
        wallMat,
        wallTopMat,
      });

      // Composite 3D furniture inside room (parented to toggleable furnitureGroup for 0ms visibility toggle)
      if (room.furniture?.length) {
        for (const f of room.furniture) {
          const furn = buildFurnitureAssembly(
            f,
            woodMat,
            fabricMat,
            linenMat,
            brassMat,
            stoneMat,
            darkMetalMat
          );
          furn.position.set(
            toWorldX(room.x + f.x + f.width / 2),
            0.19,
            toWorldZ(room.y + f.y + f.depth / 2)
          );
          furnitureGroup.add(furn);
        }
      }
    }

    // Structural RCC Concrete Columns (explicit or auto-synthesized structural grid)
    const activeColumns = resolvedArch.columns;
    if (activeColumns.length > 0) {
      const rccMat = new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.78,
        metalness: 0.12,
        clippingPlanes: [cutawayPlane],
      });
      const colH = FULL_WALL_H + 0.35;
      for (const col of activeColumns) {
        const colGeo =
          col.shape === 'circle'
            ? new THREE.CylinderGeometry(
                Math.max(0.45, col.widthFt / 2),
                Math.max(0.45, col.widthFt / 2),
                colH,
                16
              )
            : new THREE.BoxGeometry(
                Math.max(0.75, col.widthFt),
                colH,
                Math.max(0.75, col.depthFt)
              );
        const colMesh = new THREE.Mesh(colGeo, rccMat);
        colMesh.position.set(toWorldX(col.x), colH / 2 + 0.18, toWorldZ(col.y));
        colMesh.castShadow = !isSoftwareGl;
        colMesh.receiveShadow = !isSoftwareGl;
        scene.add(colMesh);
      }
    }

    // Zero-Demolition Lightweight Gypsum / Glass Partitions & Angled CAD Structural Walls (floor.walls[])
    const lightweightPartitions = cadWalls.filter((w) => w.wallKind === 'lightweight_gypsum');
    if (lightweightPartitions.length > 0) {
      const gypsumMat = new THREE.MeshStandardMaterial({
        color: '#DCE7DF',
        roughness: 0.55,
        transparent: true,
        opacity: 0.88,
        clippingPlanes: [cutawayPlane],
      });
      const partH = FULL_WALL_H - 0.6;
      for (const pw of lightweightPartitions) {
        const x1 = toWorldX(pw.x1);
        const z1 = toWorldZ(pw.y1);
        const x2 = toWorldX(pw.x2);
        const z2 = toWorldZ(pw.y2);
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 0.5) continue;
        const partMesh = new THREE.Mesh(
          new THREE.BoxGeometry(len, partH, Math.max(0.25, (pw.thicknessIn || 4) / 12)),
          gypsumMat
        );
        partMesh.position.set((x1 + x2) / 2, partH / 2 + 0.18, (z1 + z2) / 2);
        partMesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
        partMesh.castShadow = !isSoftwareGl;
        scene.add(partMesh);
      }
    }

    const angledCadWalls = cadWalls.filter((w) => {
      if (w.wallKind === 'lightweight_gypsum') return false;
      const dx = Math.abs(w.x2 - w.x1);
      const dy = Math.abs(w.y2 - w.y1);
      return dx > 0.5 && dy > 0.5;
    });
    if (angledCadWalls.length > 0) {
      const whAngled = FULL_WALL_H;
      for (const aw of angledCadWalls) {
        const x1 = toWorldX(aw.x1);
        const z1 = toWorldZ(aw.y1);
        const x2 = toWorldX(aw.x2);
        const z2 = toWorldZ(aw.y2);
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 0.6) continue;
        const thickFt = Math.max(
          0.32,
          Math.min(1.5, (aw.thicknessIn || (aw.wallKind === 'exterior_load_bearing' ? 9 : 6)) / 12)
        );
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, whAngled, thickFt), wallMat);
        mesh.position.set((x1 + x2) / 2, whAngled / 2 + 0.18, (z1 + z2) / 2);
        mesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        scene.add(mesh);
      }
    }

    // Curved 3-point Arc Walls (floor.walls[] with arcMid)
    const curvedCadWalls = cadWalls.filter((w) => Boolean(w.arcMid));
    if (curvedCadWalls.length > 0) {
      for (const cw of curvedCadWalls) {
        const { points } = tessellateArcWall(cw, 22);
        const thickFt = Math.max(0.28, Math.min(1.5, (cw.thicknessIn || 6) / 12));
        const whCurved = Math.min(FULL_WALL_H + 1, cw.heightFt || FULL_WALL_H);
        for (let i = 0; i < points.length - 1; i++) {
          const pA = points[i];
          const pB = points[i + 1];
          const x1 = toWorldX(pA.x);
          const z1 = toWorldZ(pA.y);
          const x2 = toWorldX(pB.x);
          const z2 = toWorldZ(pB.y);
          const segLen = Math.hypot(x2 - x1, z2 - z1);
          if (segLen < 0.08) continue;
          const segMesh = new THREE.Mesh(
            new THREE.BoxGeometry(segLen + thickFt * 0.25, whCurved, thickFt),
            wallMat
          );
          segMesh.position.set((x1 + x2) / 2, whCurved / 2 + 0.18, (z1 + z2) / 2);
          segMesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
          segMesh.castShadow = !isSoftwareGl;
          segMesh.receiveShadow = !isSoftwareGl;
          scene.add(segMesh);
        }
      }
    }

    // Parametric Staircases (straight, L-shape, U-shape, spiral)
    if (floor.staircases && floor.staircases.length > 0) {
      const stairStepMat = new THREE.MeshStandardMaterial({
        color: '#D6CBB8',
        roughness: 0.72,
        clippingPlanes: [cutawayPlane],
      });
      const stairRailMat = new THREE.MeshStandardMaterial({
        color: '#B08D44',
        metalness: 0.65,
        roughness: 0.3,
        clippingPlanes: [cutawayPlane],
      });
      for (const st of floor.staircases) {
        const spec = computeStaircaseSpec(st);
        const stGroup = new THREE.Group();
        const riserFt = spec.actualRiserIn / 12;
        const treadFt = (st.treadIn || 10.5) / 12;
        const w = Math.max(2.75, st.widthFt || 3.5);
        const steps = Math.min(28, spec.treadCount);
        if (st.kind === 'spiral') {
          const rad = Math.max(2.5, spec.footprintWidthFt / 2);
          for (let i = 0; i < steps; i++) {
            const sign = st.turnDir === 'clockwise' ? -1 : 1;
            const ang = sign * (i / steps) * Math.PI * 1.85;
            const step = new THREE.Mesh(new THREE.BoxGeometry(rad * 0.84, riserFt, 0.9), stairStepMat);
            step.position.set(Math.cos(ang) * rad * 0.45, (i + 0.5) * riserFt, Math.sin(ang) * rad * 0.45);
            step.rotation.y = -ang;
            stGroup.add(step);
          }
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, st.totalRiseFt || 10, 14), stairRailMat);
          pole.position.set(0, (st.totalRiseFt || 10) / 2, 0);
          stGroup.add(pole);
        } else {
          const half = Math.ceil(steps / 2);
          for (let i = 0; i < steps; i++) {
            const step = new THREE.Mesh(new THREE.BoxGeometry(treadFt * 1.02, riserFt, w), stairStepMat);
            if (st.kind === 'straight') {
              step.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
            } else if (st.kind === 'l_shape') {
              if (i < half) {
                step.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
              } else {
                const j = i - half;
                step.rotation.y = Math.PI / 2;
                const dir = st.turnDir === 'clockwise' ? 1 : -1;
                step.position.set(half * treadFt, (i + 0.5) * riserFt, dir * (w / 2 + j * treadFt));
              }
            } else {
              if (i < half) {
                step.position.set(i * treadFt, (i + 0.5) * riserFt, 0);
              } else {
                const j = i - half;
                const dir = st.turnDir === 'clockwise' ? 1 : -1;
                step.position.set((half - 1 - j) * treadFt, (i + 0.5) * riserFt, dir * (w + 0.4));
              }
            }
            step.castShadow = !isSoftwareGl;
            step.receiveShadow = !isSoftwareGl;
            stGroup.add(step);
          }
        }
        stGroup.position.set(
          toWorldX(st.x + spec.footprintWidthFt / 2),
          0.18,
          toWorldZ(st.y + spec.footprintDepthFt / 2)
        );
        stGroup.rotation.y = -((st.rotationDeg || 0) * Math.PI) / 180;
        scene.add(stGroup);
      }
    }

    // Brahmasthan Sacred Central Courtyard Pavilion & Skylight Frame (toggleable in 0ms without scene rebuild)
    const bGroup = new THREE.Group();
    const bx = toWorldX(brahma.centerX);
    const bz = toWorldZ(brahma.centerY);

    const brahmaTone =
      analysis.brahmasthanStatus.status === 'optimal'
        ? '#9E533B'
        : analysis.brahmasthanStatus.status === 'moderate'
          ? '#C98A2E'
          : '#B42318';

    const brahmaMat = new THREE.MeshPhysicalMaterial({
      color: brahmaTone,
      transparent: true,
      opacity: 0.16,
      roughness: 0.2,
      depthWrite: false,
    });
    const coreVol = new THREE.Mesh(
      new THREE.BoxGeometry(brahma.width, FULL_WALL_H + 1.2, brahma.height),
      brahmaMat
    );
    coreVol.position.set(bx, (FULL_WALL_H + 1.2) / 2 + 0.18, bz);
    bGroup.add(coreVol);

    // 4 slender brass corner columns + skylight frame ring
    const frameH = FULL_WALL_H + 1.4;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, frameH, 8), brassMat);
        post.position.set(bx + sx * (brahma.width / 2), frameH / 2 + 0.18, bz + sz * (brahma.height / 2));
        bGroup.add(post);
      }
    }
    const skylightEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(brahma.width, 0.35, brahma.height)),
      new THREE.LineBasicMaterial({ color: '#9E533B' })
    );
    skylightEdges.position.set(bx, frameH + 0.2, bz);
    bGroup.add(skylightEdges);

    bGroup.visible = showBrahmasthan;
    brahmaGroupRef.current = bGroup;
    scene.add(bGroup);

    // Placed MEP Nodes & Overhead Structural Beams (toggleable via MEP & Beams)
    if (floor && (floor.mepElements || []).length > 0) {
      const pipeMat = new THREE.MeshStandardMaterial({ color: '#0284C7', metalness: 0.45, roughness: 0.35, clippingPlanes: [cutawayPlane] });
      const beamMat = new THREE.MeshStandardMaterial({ color: '#78716C', roughness: 0.72, transparent: true, opacity: 0.85, clippingPlanes: [cutawayPlane] });
      const dbMat = new THREE.MeshStandardMaterial({ color: '#D97706', metalness: 0.5, roughness: 0.38, clippingPlanes: [cutawayPlane] });
      const tankMat = new THREE.MeshStandardMaterial({ color: '#0F766E', roughness: 0.4, transparent: true, opacity: 0.75 });

      for (const el of floor.mepElements || []) {
        const mx = toWorldX(el.x + el.width / 2);
        const mz = toWorldZ(el.y + el.height / 2);
        if (el.kind === 'overhead_beam') {
          const beam = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(1, el.width), 1.0, Math.max(0.7, el.height)),
            beamMat
          );
          beam.position.set(mx, Math.min(FULL_WALL_H - 0.6, Math.max(6.2, wallHeight - 0.4)), mz);
          mepGroup.add(beam);
        } else if (el.kind === 'plumbing_riser' || el.kind === 'drainage_line') {
          const isLine = el.kind === 'drainage_line';
          const mesh = new THREE.Mesh(
            isLine
              ? new THREE.BoxGeometry(Math.max(0.6, el.width), 0.4, Math.max(0.5, el.height))
              : new THREE.CylinderGeometry(0.45, 0.45, FULL_WALL_H + 0.6, 12),
            pipeMat
          );
          mesh.position.set(mx, isLine ? 0.35 : (FULL_WALL_H + 0.6) / 2 + 0.1, mz);
          mepGroup.add(mesh);
        } else if (el.kind === 'electrical_panel' || el.kind === 'inverter_solar' || el.kind === 'hvac_outdoor') {
          const db = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(1.0, el.width), 3.6, Math.max(0.6, el.height)),
            dbMat
          );
          db.position.set(mx, 3.8, mz);
          mepGroup.add(db);
        } else if (el.kind === 'water_sump' || el.kind === 'overhead_tank') {
          const isOht = el.kind === 'overhead_tank';
          const tank = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(1.5, el.width), isOht ? 2.8 : 0.6, Math.max(1.5, el.height)),
            tankMat
          );
          tank.position.set(mx, isOht ? FULL_WALL_H + 1.5 : 0.25, mz);
          mepGroup.add(tank);
        }
      }
    }

    // Multi-Floor Vertical Stack Clash Columns (highlight critical wet/heavy clashes over sanctuary/beds)
    if (verticalConflicts.length > 0 && floor) {
      const activeConflicts = verticalConflicts.filter(
        (c) =>
          c.severity !== 'aligned' &&
          (c.upperFloorIndex === floor.floorIndex || c.lowerFloorIndex === floor.floorIndex)
      );
      for (const clash of activeConflicts) {
        const roomRef =
          floor.rooms.find((r) => r.id === clash.upperRoomId || r.id === clash.lowerRoomId);
        if (!roomRef) continue;
        const rx = toWorldX(roomRef.x + roomRef.width / 2);
        const rz = toWorldZ(roomRef.y + roomRef.height / 2);
        const colW = Math.max(2.2, Math.min(roomRef.width * 0.65, 8));
        const colD = Math.max(2.2, Math.min(roomRef.height * 0.65, 8));
        const colH = FULL_WALL_H + 2.2;
        const isCrit = clash.severity === 'critical';
        const shaftMat = new THREE.MeshStandardMaterial({
          color: isCrit ? '#C94A38' : '#C98A2E',
          transparent: true,
          opacity: isCrit ? 0.28 : 0.18,
          roughness: 0.35,
          depthWrite: false,
        });
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(colW, colH, colD), shaftMat);
        shaft.position.set(rx, colH / 2 + 0.2, rz);
        scene.add(shaft);

        const shaftWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(colW, colH, colD)),
          new THREE.LineBasicMaterial({ color: isCrit ? '#E05A47' : '#DF8565' })
        );
        shaftWire.position.copy(shaft.position);
        scene.add(shaftWire);
      }
    }

    // Multi-Storey Stacked & Exploded Sibling Floor Shells (0ms toggle & vertical explosion slider)
    stackedFloorGroupsRef.current = [];
    if (project.floors.length > 1) {
      const ghostSlabMat = new THREE.MeshStandardMaterial({
        color: '#E7E2D6',
        transparent: true,
        opacity: 0.52,
        roughness: 0.8,
      });
      const ghostWallMat = new THREE.MeshStandardMaterial({
        color: '#CFC8B8',
        transparent: true,
        opacity: 0.38,
        roughness: 0.78,
      });
      const ghostEdgeMat = new THREE.LineBasicMaterial({
        color: '#9E533B',
        transparent: true,
        opacity: 0.55,
      });

      project.floors.forEach((sibFloor, sibIdx) => {
        if (sibIdx === activeFloorIdx) return;
        const deltaIdx = sibIdx - activeFloorIdx;
        const sibGroup = new THREE.Group();
        const sibH = 7.6;

        const baseDeck = new THREE.Mesh(
          new THREE.BoxGeometry(bounds.width + 2, 0.26, bounds.height + 2),
          ghostSlabMat
        );
        baseDeck.position.y = -0.05;
        sibGroup.add(baseDeck);

        for (const r of sibFloor.rooms) {
          const rcx = toWorldX(r.x + r.width / 2);
          const rcz = toWorldZ(r.y + r.height / 2);
          const vol = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(1, r.width - 0.25), sibH, Math.max(1, r.height - 0.25)),
            ghostWallMat
          );
          vol.position.set(rcx, sibH / 2 + 0.12, rcz);
          sibGroup.add(vol);

          const wire = new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.BoxGeometry(Math.max(1, r.width - 0.2), sibH, Math.max(1, r.height - 0.2))),
            ghostEdgeMat
          );
          wire.position.copy(vol.position);
          sibGroup.add(wire);
        }

        sibGroup.position.y = deltaIdx * (11.2 + explodedGapFt);
        sibGroup.visible = showAllFloors;
        scene.add(sibGroup);
        stackedFloorGroupsRef.current.push({ group: sibGroup, deltaIdx });
      });
    }

    // Multi-part Rotating Brass & Obsidian True North Compass Plinth
    const compassGroup = new THREE.Group();
    const compassR = 4.2;
    const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(compassR + 0.4, compassR + 0.7, 0.45, 32), darkMetalMat);
    baseDisc.position.y = 0.1;
    compassGroup.add(baseDisc);

    const dialDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(compassR, compassR, 0.14, 32),
      new THREE.MeshStandardMaterial({ map: compassTex, roughness: 0.45 })
    );
    dialDisc.position.y = 0.36;
    compassGroup.add(dialDisc);

    const brassRing = new THREE.Mesh(new THREE.TorusGeometry(compassR + 0.1, 0.14, 12, 48), brassMat);
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.y = 0.42;
    compassGroup.add(brassRing);

    // 3D sculpted red-brass North pointer needle
    const northNeedle = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 2.8, 4),
      new THREE.MeshStandardMaterial({ color: '#B42318', metalness: 0.35, roughness: 0.35 })
    );
    northNeedle.rotation.x = -Math.PI / 2;
    northNeedle.position.set(0, 0.65, -1.65);
    compassGroup.add(northNeedle);

    const southNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 4), brassMat);
    southNeedle.rotation.x = Math.PI / 2;
    southNeedle.position.set(0, 0.65, 1.35);
    compassGroup.add(southNeedle);

    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 16), brassMat);
    hub.position.y = 0.68;
    compassGroup.add(hub);

    // Rotate compass clockwise matching project.northAngleDeg
    compassGroup.rotation.y = -(project.northAngleDeg * Math.PI) / 180;
    compassGroup.position.set(bounds.width / 2 + 8.5, -0.1, -bounds.height / 2 + 4);
    scene.add(compassGroup);

    // Architectural perimeter trees anchored in South & West grounding sectors
    const treeOffsets = [
      [-bounds.width / 2 - 6.5, bounds.height / 2 + 4.5, 1.15],
      [-bounds.width / 2 - 7.5, bounds.height * 0.1, 0.95],
      [-bounds.width * 0.15, bounds.height / 2 + 6.5, 1.05],
      [bounds.width * 0.35, bounds.height / 2 + 6.2, 0.85],
    ];
    for (const [tx, tz, sc] of treeOffsets) {
      const t = buildLandscapeTree(sc);
      t.position.set(tx, -0.62, tz);
      scene.add(t);
    }

    // On-demand coalesced rendering loop with zero-GC walkthrough vectors & non-blocking software-WebGL fenceSync pacing
    let rafId = 0;
    let syncTimerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();
    const _walkForward = new THREE.Vector3();
    const _walkRight = new THREE.Vector3();
    const _walkLookAt = new THREE.Vector3();

    const afterDrawSoftwareGl = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        syncTimerId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          syncTimerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          syncTimerId = window.setTimeout(cb, 80);
        }
      };
      syncTimerId = window.setTimeout(poll, 5);
    };

    const renderOnce = (now: number) => {
      if (disposed) return;
      rafId = 0;
      renderDirty = false;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let needsNext = false;
      if (viewModeRef.current === 'walkthrough') {
        const ws = walkStateRef.current;
        const speed = 13 * dt;
        const turnSpeed = 1.65 * dt;
        if (ws.keys.has('q')) ws.yaw += turnSpeed;
        if (ws.keys.has('e')) ws.yaw -= turnSpeed;
        _walkForward.set(-Math.sin(ws.yaw), 0, -Math.cos(ws.yaw));
        _walkRight.set(Math.cos(ws.yaw), 0, -Math.sin(ws.yaw));
        let moved = false;
        if (ws.keys.has('w') || ws.keys.has('arrowup')) {
          camera.position.addScaledVector(_walkForward, speed);
          moved = true;
        }
        if (ws.keys.has('s') || ws.keys.has('arrowdown')) {
          camera.position.addScaledVector(_walkForward, -speed);
          moved = true;
        }
        if (ws.keys.has('a') || ws.keys.has('arrowleft')) {
          camera.position.addScaledVector(_walkRight, -speed);
          moved = true;
        }
        if (ws.keys.has('d') || ws.keys.has('arrowright')) {
          camera.position.addScaledVector(_walkRight, speed);
          moved = true;
        }
        const limX = bounds.width / 2 + 8;
        const limZ = bounds.height / 2 + 8;
        camera.position.x = Math.max(-limX, Math.min(limX, camera.position.x));
        camera.position.z = Math.max(-limZ, Math.min(limZ, camera.position.z));
        camera.position.y = 5.5;
        const lookDist = 10;
        _walkLookAt.set(
          camera.position.x - Math.sin(ws.yaw) * Math.cos(ws.pitch) * lookDist,
          camera.position.y + Math.sin(ws.pitch) * lookDist,
          camera.position.z - Math.cos(ws.yaw) * Math.cos(ws.pitch) * lookDist
        );
        camera.lookAt(_walkLookAt);
        if (moved || ws.keys.size > 0) {
          needsNext = true;
        }
      } else {
        if (cameraLerpRef.current.active) {
          const lambda = 7.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraLerpRef.current.targetPos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraLerpRef.current.targetPos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraLerpRef.current.targetPos.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraLerpRef.current.targetLook.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraLerpRef.current.targetLook.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraLerpRef.current.targetLook.z, lambda, dt);

          if (
            camera.position.distanceTo(cameraLerpRef.current.targetPos) < 0.16 &&
            controls.target.distanceTo(cameraLerpRef.current.targetLook) < 0.1
          ) {
            camera.position.copy(cameraLerpRef.current.targetPos);
            controls.target.copy(cameraLerpRef.current.targetLook);
            cameraLerpRef.current.active = false;
          } else {
            needsNext = true;
          }
        }

        if (controls.update()) {
          needsNext = true;
        }
      }

      renderer.render(scene, camera);

      const finishFrame = () => {
        renderBusy = false;
        if (!disposed && (needsNext || renderDirty)) {
          requestRender();
        }
      };

      if (isSoftwareGl) {
        afterDrawSoftwareGl(finishFrame);
      } else {
        finishFrame();
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(renderOnce);
    };
    requestRenderRef.current = requestRender;

    const onControlStart = () => {
      cameraLerpRef.current.active = false;
      setGuidedTourActive(false);
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', requestRender);

    // Raycaster room selection on click + First-Person Walkthrough drag-to-look & WASD
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      cameraLerpRef.current.active = false;
      setGuidedTourActive(false);
      if (viewModeRef.current === 'walkthrough') {
        walkStateRef.current.dragging = true;
        walkStateRef.current.lastX = e.clientX;
        walkStateRef.current.lastY = e.clientY;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (viewModeRef.current !== 'walkthrough' || !walkStateRef.current.dragging) return;
      const dx = e.clientX - walkStateRef.current.lastX;
      const dy = e.clientY - walkStateRef.current.lastY;
      walkStateRef.current.lastX = e.clientX;
      walkStateRef.current.lastY = e.clientY;
      walkStateRef.current.yaw -= dx * 0.0055;
      walkStateRef.current.pitch = Math.max(
        -0.55,
        Math.min(0.45, walkStateRef.current.pitch - dy * 0.004)
      );
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      walkStateRef.current.dragging = false;
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickableRoomMeshes, false);
      if (hits.length > 0) {
        const rid = hits[0].object.userData?.roomId as string | undefined;
        if (rid) {
          setSelectedRoomId(rid);
          onInspectRoom?.(rid);
          if (paintStateRef.current.active && onUpdateProject) {
            const sw = paintStateRef.current.swatch;
            void onUpdateProject({
              colourSelections: {
                ...(project.colourSelections || {}),
                [rid]: {
                  wallHex: sw.wallHex,
                  accentHex: sw.accentHex,
                  material: sw.material,
                },
              },
            });
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (viewModeRef.current !== 'walkthrough') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        e.preventDefault();
        setGuidedTourActive(false);
        walkStateRef.current.keys.add(key);
        requestRender();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      walkStateRef.current.keys.delete(key);
    };

    const onWindowPointerEnd = () => {
      walkStateRef.current.dragging = false;
    };

    const onWindowBlur = () => {
      walkStateRef.current.dragging = false;
      walkStateRef.current.keys.clear();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // ResizeObserver for crisp viewport sizing
    const ro = new ResizeObserver(() => {
      if (disposed || !mount) return;
      const nw = Math.max(320, mount.clientWidth);
      const nh = Math.max(340, mount.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    });
    ro.observe(mount);

    renderer.render(scene, camera);
    requestRender();

    if (pendingStyleCaptureRef.current === stylePreset) {
      const targetStyle = pendingStyleCaptureRef.current;
      pendingStyleCaptureRef.current = null;
      window.setTimeout(() => {
        if (!disposed) {
          void captureInteriorRenderRef.current(targetStyle);
        }
      }, 30);
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (syncTimerId) window.clearTimeout(syncTimerId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      solarRefs.current = {
        scene: null,
        sunLight: null,
        hemiLight: null,
        sunOrb: null,
        sunRay: null,
        sunArcGroup: null,
        interiorLamps: [],
        arcRadius: 48,
      };
      brahmaGroupRef.current = null;
      furnitureGroupRef.current = null;
      openingAuditGroupRef.current = null;
      stackedFloorGroupsRef.current = [];
      styleMaterialsRef.current = null;
      savedCameraRef.current = {
        floorId: floor.id,
        pos: camera.position.clone(),
        target: controls.target.clone(),
      };
      roomHighlightMapRef.current.clear();
      rendererRef.current = null;
      sceneRef.current = null;
      controls.dispose();
      envTarget.dispose();
      stoneTex.dispose();
      timberTex.dispose();
      compassTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, [sceneSignature]);

  // Guided Room Tour: smoothly glides from room to room in Orbit or Walkthrough mode
  useEffect(() => {
    if (!guidedTourActive || !floor || floor.rooms.length === 0) return;
    const rooms = floor.rooms;
    let idx = Math.max(0, rooms.findIndex((r) => r.id === selectedRoomIdRef.current));
    const visitRoom = (roomIdx: number) => {
      const rm = rooms[roomIdx % rooms.length];
      if (!rm) return;
      setSelectedRoomId(rm.id);
      if (viewModeRef.current === 'walkthrough') {
        teleportWalkthroughToRoom(rm);
      } else {
        frameRoomInCamera(rm.id);
      }
    };
    visitRoom(idx);
    const timer = window.setInterval(() => {
      idx = (idx + 1) % rooms.length;
      visitRoom(idx);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [guidedTourActive, floor?.id]);

  const applyCameraPreset = (preset: CameraPreset) => {
    setGuidedTourActive(false);
    setCameraPreset(preset);
    if (viewModeRef.current !== 'orbit') {
      setViewMode('orbit');
      viewModeRef.current = 'orbit';
      walkStateRef.current.dragging = false;
      walkStateRef.current.keys.clear();
      if (controlsRef.current) {
        controlsRef.current.enabled = true;
      }
    }
    const span = Math.max(bounds.width, bounds.height, 36);
    const lerp = cameraLerpRef.current;
    if (preset === 'isometric') {
      lerp.targetPos.set(span * 0.9, span * 0.76, span * 0.94);
      lerp.targetLook.set(0, 2, 0);
    } else if (preset === 'top_plan') {
      lerp.targetPos.set(0, span * 1.48, 0.01);
      lerp.targetLook.set(0, 0, 0);
    } else if (preset === 'north_axis') {
      const rad = (project.northAngleDeg * Math.PI) / 180;
      lerp.targetPos.set(Math.sin(rad) * span * 1.15, span * 0.55, -Math.cos(rad) * span * 1.15);
      lerp.targetLook.set(0, 2.5, 0);
    } else if (preset === 'entrance') {
      const entryRoom =
        floor?.rooms.find((r) => r.roomType === 'main_entrance' || r.roomType === 'reception') ||
        floor?.rooms[0];
      if (entryRoom) {
        const ex = entryRoom.x + entryRoom.width / 2 - bounds.centerX;
        const ez = entryRoom.y + entryRoom.height / 2 - bounds.centerY;
        const dist = Math.max(18, span * 0.58);
        const dirX = ex === 0 && ez === 0 ? 0.7 : ex / Math.hypot(ex, ez);
        const dirZ = ex === 0 && ez === 0 ? -0.7 : ez / Math.hypot(ex, ez);
        lerp.targetPos.set(ex + dirX * dist, 13.5, ez + dirZ * dist);
        lerp.targetLook.set(ex * 0.55, 2.8, ez * 0.55);
      } else {
        lerp.targetPos.set(span * 0.72, 13.5, -span * 0.72);
        lerp.targetLook.set(0, 2.8, 0);
      }
    } else if (preset === 'south_elevation') {
      lerp.targetPos.set(0, span * 0.24, span * 1.32);
      lerp.targetLook.set(0, 4.2, 0);
    } else if (preset === 'east_elevation') {
      lerp.targetPos.set(span * 1.32, span * 0.24, 0);
      lerp.targetLook.set(0, 4.2, 0);
    } else {
      lerp.targetPos.set(span * 0.4, span * 0.34, span * 0.4);
      lerp.targetLook.set(0, 3.2, 0);
    }
    lerp.active = true;
    requestRenderRef.current();
  };

  const handleDownload3dPng = () => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;
    // Render synchronously right before toDataURL so the drawing buffer is guaranteed populated
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${project.name.replace(/\s+/g, '_')}_3D_${formatSolarClock(solarHour).replace(':', '')}.png`;
    a.click();
  };

  const teleportWalkthroughToRoom = (room: RoomEntity) => {
    cameraLerpRef.current.active = false;
    setSelectedRoomId(room.id);
    setViewMode('walkthrough');
    viewModeRef.current = 'walkthrough';
    if (controlsRef.current) {
      controlsRef.current.enabled = false;
    }
    if (cameraRef.current) {
      const rx = room.x + room.width * 0.28 - bounds.centerX;
      const rz = room.y + room.height * 0.28 - bounds.centerY;
      const centerX = room.x + room.width / 2 - bounds.centerX;
      const centerZ = room.y + room.height / 2 - bounds.centerY;
      cameraRef.current.position.set(rx, walkEyeHeightFt, rz);
      const yaw = Math.atan2(-(centerX - rx), -(centerZ - rz));
      walkStateRef.current.yaw = yaw;
      walkStateRef.current.pitch = -0.06;
      if (floor) {
        savedCameraRef.current = {
          floorId: floor.id,
          pos: cameraRef.current.position.clone(),
          target: new THREE.Vector3(centerX, Math.max(3.5, walkEyeHeightFt - 1), centerZ),
        };
      }
      requestRenderRef.current();
    }
  };

  const nudgeWalkthrough = (dir: 'fwd' | 'back' | 'left' | 'right' | 'turnL' | 'turnR') => {
    if (!cameraRef.current) return;
    if (viewModeRef.current !== 'walkthrough') {
      const target = floor?.rooms.find((r) => r.id === selectedRoomId) || floor?.rooms[0];
      if (target) teleportWalkthroughToRoom(target);
      return;
    }
    const ws = walkStateRef.current;
    const step = walkSpeedFt;
    if (dir === 'turnL') ws.yaw += 0.35;
    else if (dir === 'turnR') ws.yaw -= 0.35;
    else {
      const fwd = new THREE.Vector3(-Math.sin(ws.yaw), 0, -Math.cos(ws.yaw));
      const right = new THREE.Vector3(Math.cos(ws.yaw), 0, -Math.sin(ws.yaw));
      if (dir === 'fwd') cameraRef.current.position.addScaledVector(fwd, step);
      if (dir === 'back') cameraRef.current.position.addScaledVector(fwd, -step);
      if (dir === 'left') cameraRef.current.position.addScaledVector(right, -step);
      if (dir === 'right') cameraRef.current.position.addScaledVector(right, step);
    }
    cameraRef.current.position.y = walkEyeHeightFt;
    requestRenderRef.current();
  };

  const handleCaptureInteriorRender = async (overrideStyle?: InteriorStylePreset) => {
    const activeStyle = overrideStyle || stylePreset;
    const targetRoom =
      floor?.rooms.find((r) => r.id === selectedRoomId) || floor?.rooms[0];
    if (!targetRoom) return;
    const targetAnalysis = analysis.roomAnalyses.find((ra) => ra.roomId === targetRoom.id);

    setRenderRoomName(targetRoom.name);
    setRenderModalOpen(true);
    setRenderLoading(true);
    setRenderBrief(null);
    setRenderCompositedUrl(null);

    // Frame crisp architectural interior eye-level perspective and capture fresh WebGL buffer
    let rawSnap: string | null = null;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (renderer && scene && camera) {
      const savedPos = camera.position.clone();
      const savedQuat = camera.quaternion.clone();
      const savedFov = camera.fov;

      const camX = targetRoom.x + targetRoom.width * 0.16 - bounds.centerX;
      const camZ = targetRoom.y + targetRoom.height * 0.18 - bounds.centerY;
      const lookX = targetRoom.x + targetRoom.width * 0.72 - bounds.centerX;
      const lookZ = targetRoom.y + targetRoom.height * 0.72 - bounds.centerY;
      camera.fov = 52;
      camera.updateProjectionMatrix();
      camera.position.set(camX, 5.4, camZ);
      camera.lookAt(lookX, 3.1, lookZ);
      renderer.render(scene, camera);
      try {
        rawSnap = renderer.domElement.toDataURL('image/png');
        setRenderSnapshotUrl(rawSnap);
      } catch {
        setRenderSnapshotUrl(null);
      }

      // Restore previous camera view smoothly
      camera.fov = savedFov;
      camera.updateProjectionMatrix();
      camera.position.copy(savedPos);
      camera.quaternion.copy(savedQuat);
      renderer.render(scene, camera);
    }

    const wallHex =
      project.colourSelections?.[targetRoom.id]?.wallHex ||
      targetRoom.wallColourHex ||
      STYLE_PRESET_PALETTES[activeStyle].wall;
    const accentHex =
      project.colourSelections?.[targetRoom.id]?.accentHex ||
      STYLE_PRESET_PALETTES[activeStyle].brass;
    const preferredProvider = getTaskProviderPreference('interiorRender');

    // Always generate the crisp 1600x960 Atelier atmospheric composite plate immediately
    const compositeUrl = await buildAtelierCompositeRenderPlate({
      snapshotDataUrl: rawSnap,
      roomName: targetRoom.name,
      direction16: targetAnalysis?.direction16 || 'NE',
      styleLabel: STYLE_PRESET_PALETTES[activeStyle].label,
      wallHex,
      accentHex,
      solarLabel: `${formatSolarClock(solarHour)} ${solarMeta.phaseLabel}`,
      projectName: project.name,
    });
    setRenderCompositedUrl(compositeUrl);

    try {
      const res = await fetch('/api/vastu/interior-render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomName: targetRoom.name,
          roomType: targetRoom.roomType,
          direction16: targetAnalysis?.direction16 || 'NE',
          stylePreset: STYLE_PRESET_PALETTES[activeStyle].label,
          wallColourHex: wallHex,
          accentHex,
          material:
            project.colourSelections?.[targetRoom.id]?.material ||
            targetAnalysis?.materialRecommendation?.[0] ||
            'Honed Limestone & Burma Teak',
          lightingMood: `${formatSolarClock(solarHour)} ${solarMeta.phaseLabel}`,
          idealZones: targetAnalysis?.idealZones || [],
          defects: (targetAnalysis?.concerns || []).map((c) => c.title),
          imageBase64: rawSnap ? rawSnap.replace(/^data:image\/\w+;base64,/, '') : undefined,
          preferredProvider,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as InteriorBriefPayload;
        if (data.renderedImageDataUrl) {
          setRenderCompositedUrl(data.renderedImageDataUrl);
        }
        setRenderBrief(data);
      }
    } catch {
      setRenderBrief({
        headline: `${targetRoom.name} · ${STYLE_PRESET_PALETTES[activeStyle].label}`,
        lightingStrategy: `Calibrated for ${formatSolarClock(solarHour)} ${solarMeta.phaseLabel} daylight along True North ${project.northAngleDeg}°.`,
        materialSpecs: [
          {
            surface: 'Walls',
            material: 'Mineral limewash in Vastu-harmonized matte tone',
            vastuRationale: 'Balances directional element without visual glare.',
          },
          {
            surface: 'Flooring',
            material: 'Honed Kota limestone & warm teak border inlay',
            vastuRationale: 'Grounds Prithvi stability and tactile warmth.',
          },
        ],
        vastuStylingNotes:
          targetAnalysis?.recommendedArrangement ||
          'Keep the north-east corner uncluttered and anchor primary furniture along south-west walls.',
        providerLabel: 'Atelier Daylight Perspective Engine',
      });
    } finally {
      setRenderLoading(false);
    }
  };
  captureInteriorRenderRef.current = handleCaptureInteriorRender;

  const solarMeta = useMemo(
    () =>
      computeSolarRig(
        solarHour,
        project.northAngleDeg,
        Math.max(bounds.width, bounds.height, 36),
        siteLatitudeDeg,
        solarSeason
      ),
    [solarHour, project.northAngleDeg, bounds.width, bounds.height, siteLatitudeDeg, solarSeason]
  );

  return (
    <div className={compactHero ? '' : 'space-y-4'}>
      {/* Obsidian-Framed 3D Architectural Gallery Viewport */}
      <div
        className={`relative bg-[#ECE9E1] rounded-xl border border-[#2E2520] shadow-md overflow-hidden flex flex-col ${
          compactHero ? 'h-[550px]' : 'h-[700px]'
        }`}
      >
        {/* Top Obsidian-Pine Architectural Header Strip (Solid surface, zero backdrop-filter over WebGL) */}
        <div className="bg-[#161210] text-[#F7F2EC] border-b border-[#2E2520] px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <Box className="w-4 h-4 text-[#DF8565] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h2 className="font-editorial text-xl font-semibold text-[#F7F2EC] leading-none truncate">
                  {project.name}
                </h2>
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#DF8565] hidden sm:inline">
                  3D Solar Massing
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#B5A89C] tabular-nums mt-0.5 truncate">
                {floor?.label} · {Math.round(bounds.width)}×{Math.round(bounds.height)} ft · True North{' '}
                {project.northAngleDeg}° · {formatSolarClock(solarHour)} {solarMeta.phaseLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {project.floors.length > 1 && (
              <select
                value={activeFloorIdx}
                onChange={(e) => setActiveFloorIdx(Number(e.target.value))}
                className="px-2.5 py-1 text-xs rounded-md bg-[#1F1916] text-[#F7F2EC] border border-[#3B2E27] cursor-pointer focus:outline-none"
              >
                {project.floors.map((f, idx) => (
                  <option key={f.id} value={idx}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
            {/* Orbit vs First-Person Walkthrough Switcher */}
            <div className="flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              <button
                type="button"
                onClick={() => {
                  setViewMode('orbit');
                  applyCameraPreset('isometric');
                }}
                className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap ${
                  viewMode === 'orbit'
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'text-[#A6B3AA] hover:bg-[#1E2E26] hover:text-white'
                }`}
              >
                Orbit 3D
              </button>
              <button
                type="button"
                onClick={() => {
                  const target =
                    floor?.rooms.find((r) => r.id === selectedRoomId) || floor?.rooms[0];
                  if (target) teleportWalkthroughToRoom(target);
                  else setViewMode('walkthrough');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap ${
                  viewMode === 'walkthrough'
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'text-[#A6B3AA] hover:bg-[#1E2E26] hover:text-white'
                }`}
              >
                <Footprints className="w-3 h-3" />
                Walkthrough
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleCaptureInteriorRender()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#1F4A37] hover:bg-[#275C44] text-[#F7F2EC] border border-[#38755A] rounded-md cursor-pointer transition-colors whitespace-nowrap"
              title="Capture eye-level PBR perspective render & AI interior material brief"
            >
              <Camera className="w-3.5 h-3.5 text-[#DF8565]" />
              Interior Render
            </button>
            {/* Quick Solar Presets */}
            <div className="hidden xl:flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              {[
                { h: 7.0, label: 'Dawn' },
                { h: 8.5, label: 'Ishanya' },
                { h: 12.5, label: 'Noon' },
                { h: 17.5, label: 'Dusk' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setSolarHour(preset.h)}
                  className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors ${
                    Math.abs(solarHour - preset.h) < 0.7
                      ? 'bg-[#C86446] text-[#161210] font-semibold'
                      : 'text-[#A6B3AA] hover:bg-[#1E2E26] hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              <button
                type="button"
                onClick={() =>
                  void onUpdateProject({
                    northAngleDeg: (project.northAngleDeg + 345) % 360,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-[#D2DDD6] hover:bg-[#1E2E26] hover:text-white cursor-pointer transition-colors"
                title="Rotate True North -15°"
              >
                <RotateCcw className="w-3 h-3" />
                -15°
              </button>
              <button
                type="button"
                onClick={() =>
                  void onUpdateProject({
                    northAngleDeg: (project.northAngleDeg + 15) % 360,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-[#D2DDD6] hover:bg-[#1E2E26] hover:text-white cursor-pointer transition-colors"
                title="Rotate True North +15°"
              >
                <RotateCw className="w-3 h-3" />
                +15°
              </button>
            </div>
            {project.floors.length >= 2 && (
              <span
                className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider rounded-md border whitespace-nowrap ${
                  criticalStackCount > 0
                    ? 'bg-[#3C1B17] text-[#F5B5AC] border-[#7A352C]'
                    : 'bg-[#173024] text-[#9ED9B6] border-[#29513D]'
                }`}
                title="Multi-floor vertical plumbing and structural stack audit"
              >
                {criticalStackCount > 0
                  ? `${criticalStackCount} Stack Clash${criticalStackCount > 1 ? 'es' : ''}`
                  : 'Stacks Aligned'}
              </span>
            )}
            <div className="hidden lg:flex items-center rounded-md border border-[#3A2D26] bg-[#16221C] overflow-hidden divide-x divide-[#3A2D26]">
              <button
                type="button"
                onClick={handleDownload3dPng}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono text-[#6FD6A8] hover:bg-[#1E2E26] hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                title="Save high-res PNG render of current 3D viewport"
              >
                <Download className="w-3 h-3" />
                PNG
              </button>
              <button
                type="button"
                onClick={() =>
                  download3dAsset(
                    exportProjectToSketchUpCollada(project, analysis),
                    `${project.name.replace(/\s+/g, '_')}_3D_Model.dae`,
                    'model/vnd.collada+xml'
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono text-[#DF8565] hover:bg-[#1E2E26] hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                title="Export 3D Architectural Massing for SketchUp (.dae COLLADA)"
              >
                <Download className="w-3 h-3" />
                .DAE
              </button>
              <button
                type="button"
                onClick={() =>
                  download3dAsset(
                    exportProjectToSketchUpRubyScript(project, analysis),
                    `${project.name.replace(/\s+/g, '_')}_SketchUp_Builder.rb`,
                    'text/plain'
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono text-[#D2DDD6] hover:bg-[#1E2E26] hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                title="Export Parametric SketchUp Ruby Generator Script (.rb)"
              >
                <Download className="w-3 h-3" />
                .RB
              </button>
            </div>
          </div>
        </div>

        {/* Isolated Three.js WebGL Mount */}
        <div className="flex-1 w-full min-h-[340px] relative">
          <div ref={canvasMountRef} className="w-full h-full" />
          {contextLost && (
            <div className="absolute inset-0 bg-[#ECE9E1] flex items-center justify-center p-6 text-center z-20">
              <div className="atelier-card rounded-xl p-5 max-w-sm space-y-2">
                <div className="font-editorial text-xl font-semibold text-[#1F1916]">
                  3D Graphics Context Suspended
                </div>
                <p className="text-xs text-[#5C635E]">
                  WebGL paused while switching views. Toggle back to refresh the architectural massing canvas.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Single Collapsible Obsidian-Pine Bottom Console (Solid surface, no backdrop-filter over WebGL) */}
        <div className="bg-[#161210] text-[#EDE8DC] border-t border-[#2E2520] shrink-0 z-10">
          <div className="px-5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs min-w-0">
              {selectedRoomAnalysis ? (
                <div className="flex items-center gap-2.5 truncate">
                  <span className="font-semibold text-[#F7F2EC]">{selectedRoomAnalysis.roomName}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums font-semibold ${
                      selectedRoomAnalysis.score >= 80
                        ? 'text-[#6FD6A8]'
                        : selectedRoomAnalysis.score >= 60
                          ? 'text-[#DF8565]'
                          : 'text-[#F08076]'
                    }`}
                  >
                    {selectedRoomAnalysis.direction16} · {selectedRoomAnalysis.score}/100
                  </span>
                  <span className="text-[11px] text-[#B5A89C] truncate hidden md:inline">
                    · Ideal {selectedRoomAnalysis.idealZones.join(' / ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => frameRoomInCamera(selectedRoomAnalysis.roomId)}
                    className="px-2 py-0.5 text-[11px] font-medium text-[#161210] bg-[#C86446] hover:bg-[#DF8565] rounded cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Focus Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsolateSelectedRoom((v) => !v)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer shrink-0 whitespace-nowrap transition-colors ${
                      isolateSelectedRoom
                        ? 'bg-[#2B6B50] text-white border-[#4AA37B]'
                        : 'bg-[#192822] text-[#D2DDD6] border-[#2E463B] hover:text-white'
                    }`}
                    title="Ghost surrounding rooms to inspect this space cleanly"
                  >
                    {isolateSelectedRoom ? 'Show All Rooms' : 'Isolate Room'}
                  </button>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('drawing_studio')}
                      className="text-[11px] font-medium text-[#A9BAB0] hover:text-white underline underline-offset-2 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      Edit in 2D
                    </button>
                  )}
                  {onInspectRoom && compactHero && (
                    <button
                      type="button"
                      onClick={() => onInspectRoom(selectedRoomAnalysis.roomId)}
                      className="text-[11px] font-medium text-[#DF8565] underline underline-offset-2 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      Open Dossier
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[#B5A89C] text-[11px] truncate">
                  Drag to orbit · Scroll to zoom · Click any room slab to inspect
                  {openingAudit && openingAudit.conflictOpeningIds.length > 0 ? (
                    <span className="text-[#F08076] font-mono tabular-nums ml-2">
                      · {openingAudit.conflictOpeningIds.length} Opening Conflict
                      {openingAudit.conflictOpeningIds.length > 1 ? 's' : ''} highlighted
                    </span>
                  ) : openingAudit && openingAudit.totalOpenings > 0 ? (
                    <span className="text-[#6FD6A8] font-mono tabular-nums ml-2">
                      · {openingAudit.totalOpenings} Openings Aligned
                    </span>
                  ) : null}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DF8565] hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
              title="Toggle Controls Dock (Shortcut: H)"
            >
              {dockExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              {dockExpanded ? 'Hide Controls (H)' : 'Solar & Camera Dock (H)'}
            </button>
          </div>

          {dockExpanded && (
            <div className="px-5 pb-3.5 pt-3 border-t border-[#1E2C25] space-y-3 text-xs bg-[#15201B]">
              {/* Row 1: True-North Solar Time-of-Day Scrubber + Zero-Rebuild Cutaway + Multi-Storey Explode */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
                  <Sunrise className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
                  <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#B5A89C] shrink-0">
                    Solar Path
                  </span>
                  <input
                    type="range"
                    min={6}
                    max={18.5}
                    step={0.25}
                    value={solarHour}
                    onChange={(e) => setSolarHour(Number(e.target.value))}
                    className="flex-1 accent-[#C86446] cursor-pointer"
                    aria-label="Solar time of day"
                  />
                  <Sunset className="w-3.5 h-3.5 text-[#E07A5F] shrink-0" />
                  <span className="font-mono text-[11px] font-semibold text-[#F7F2EC] tabular-nums w-32 text-right shrink-0">
                    {formatSolarClock(solarHour)} · {solarMeta.phaseLabel}
                  </span>
                </div>

                <div className="flex items-center gap-3 flex-wrap shrink-0">
                  {/* Zero-Rebuild Cutaway Wall Height Slider */}
                  <label className="flex items-center gap-2 text-[11px] text-[#B5A89C] shrink-0">
                    <Layers className="w-3.5 h-3.5 text-[#6FD6A8]" />
                    <span>Cutaway</span>
                    <input
                      type="range"
                      min={1.5}
                      max={11}
                      step={0.25}
                      value={wallHeight}
                      onChange={(e) => setWallHeight(Number(e.target.value))}
                      className="w-20 accent-[#6FD6A8] cursor-pointer"
                    />
                    <span className="font-mono tabular-nums text-[#F7F2EC] w-9">{wallHeight.toFixed(1)}ft</span>
                  </label>

                  {/* Multi-Storey Stacked / Exploded Floors Control */}
                  {project.floors.length > 1 && (
                    <div className="flex items-center gap-2 pl-2 border-l border-[#26382F]">
                      <button
                        type="button"
                        onClick={() => setShowAllFloors((v) => !v)}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          showAllFloors
                            ? 'bg-[#C86446] text-[#161210] border-[#C86446] font-semibold'
                            : 'bg-[#192822] text-[#C8D4CC] border-[#293D33] hover:text-white'
                        }`}
                      >
                        All Floors ({project.floors.length})
                      </button>
                      {showAllFloors && (
                        <label className="flex items-center gap-1.5 text-[11px] text-[#B5A89C]">
                          <span>Gap</span>
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={0.5}
                            value={explodedGapFt}
                            onChange={(e) => setExplodedGapFt(Number(e.target.value))}
                            className="w-16 accent-[#C86446] cursor-pointer"
                          />
                          <span className="font-mono tabular-nums text-[#F7F2EC] w-7">{explodedGapFt}ft</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Row 1.5: Latitude / Season Solar Study + Click-to-Paint PBR Material Brush */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#203028]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#B5A89C] mr-1">
                    Season
                  </span>
                  {(
                    [
                      ['summer', 'Jun 21'],
                      ['equinox', 'Equinox'],
                      ['winter', 'Dec 21'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSolarSeason(id)}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded border cursor-pointer whitespace-nowrap ${
                        solarSeason === id
                          ? 'bg-[#C86446] text-[#161210] border-[#DF8565] font-semibold'
                          : 'bg-[#192822] text-[#C8D4CC] border-[#293D33] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <label className="inline-flex items-center gap-1 ml-2 text-[10px] font-mono text-[#B5A89C]">
                    <span>Lat</span>
                    <input
                      type="number"
                      min={-60}
                      max={60}
                      step={0.5}
                      value={siteLatitudeDeg}
                      onChange={(e) => setSiteLatitudeDeg(Math.max(-60, Math.min(60, Number(e.target.value) || 12.9)))}
                      className="w-12 px-1 py-0.5 rounded bg-[#192822] border border-[#293D33] text-[#F7F2EC] text-[10px] tabular-nums"
                    />
                    <span>°N</span>
                  </label>
                </div>

                {/* PBR Click-to-Paint Material Swatch Brush */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPaintMode((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded border cursor-pointer whitespace-nowrap ${
                      paintMode
                        ? 'bg-[#C86446] text-[#161210] border-[#DF8565] font-semibold'
                        : 'bg-[#192822] text-[#DF8565] border-[#32473B] hover:border-[#9E533B]'
                    }`}
                    title="Enable Click-to-Paint mode, then click any room in 3D to apply material"
                  >
                    <Palette className="w-3 h-3" />
                    {paintMode ? `Painting: ${activePaintSwatch.label}` : 'Paint Finish'}
                  </button>
                  {paintMode && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {PBR_PAINT_SWATCHES.map((sw) => (
                        <button
                          key={sw.id}
                          type="button"
                          onClick={() => setActivePaintSwatch(sw)}
                          title={`${sw.label} (click any 3D room to apply)`}
                          className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                            activePaintSwatch.id === sw.id
                              ? 'scale-110 border-[#DF8565] ring-2 ring-[#DF8565]/60'
                              : 'border-[#F7F2EC]/40 hover:scale-105'
                          }`}
                          style={{ backgroundColor: sw.wallHex }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Row 2: Damped Camera Presets + Guided Tour + Architectural Overlays */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#203028]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#819187] mr-1 flex items-center gap-1">
                    <Eye className="w-3 h-3" /> Camera
                  </span>
                  {(
                    [
                      ['isometric', 'Isometric'],
                      ['entrance', 'Entrance'],
                      ['top_plan', 'Top Plan'],
                      ['south_elevation', 'South Elev'],
                      ['east_elevation', 'East Elev'],
                      ['north_axis', 'North Axis'],
                      ['courtyard', 'Courtyard'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applyCameraPreset(id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        cameraPreset === id && !guidedTourActive
                          ? 'bg-[#C86446] text-[#161210] border-[#C86446] font-semibold'
                          : 'bg-[#192822] text-[#C8D4CC] border-[#293D33] hover:text-white hover:border-[#3A5648]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setGuidedTourActive((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      guidedTourActive
                        ? 'bg-[#2B6B50] text-white border-[#4AA37B] font-semibold'
                        : 'bg-[#192822] text-[#DF8565] border-[#293D33] hover:text-white hover:border-[#3A5648]'
                    }`}
                    title="Auto-glide smoothly from room to room"
                  >
                    {guidedTourActive ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {guidedTourActive ? 'Stop Tour' : 'Guided Tour'}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#B5A89C] bg-[#192822] border border-[#293D33] rounded px-2 py-0.5">
                    <Palette className="w-3 h-3 text-[#DF8565]" />
                    <select
                      value={stylePreset}
                      onChange={(e) => setStylePreset(e.target.value as InteriorStylePreset)}
                      className="bg-transparent text-[11px] text-[#F7F2EC] focus:outline-none cursor-pointer"
                    >
                      {Object.entries(STYLE_PRESET_PALETTES).map(([k, v]) => (
                        <option key={k} value={k} className="bg-[#161210] text-[#F7F2EC]">
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowSunPath((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      showSunPath
                        ? 'bg-[#C86446] text-[#161210] border-[#C86446]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    Sun Arc
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeatmapMode((v) => !v)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      heatmapMode
                        ? 'bg-[#1F4A37] text-[#F7F2EC] border-[#38755A]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                  >
                    Heatmap
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBrahmasthan((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      showBrahmasthan
                        ? 'bg-[#1F4A37] text-[#F7F2EC] border-[#38755A]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    Brahmasthan
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFurniture((v) => !v)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      showFurniture
                        ? 'bg-[#1F4A37] text-[#F7F2EC] border-[#38755A]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                  >
                    Furniture
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMep((v) => !v)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      showMep
                        ? 'bg-[#1F4A37] text-[#F7F2EC] border-[#38755A]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                  >
                    MEP &amp; Beams
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOpeningAudit((v) => !v)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      showOpeningAudit
                        ? openingAudit && openingAudit.conflictOpeningIds.length > 0
                          ? 'bg-[#4C1D1B] text-[#FECACA] border-[#991B1B]'
                          : 'bg-[#1F4A37] text-[#F7F2EC] border-[#38755A]'
                        : 'bg-[#192822] text-[#B5A89C] border-[#293D33] hover:text-white'
                    }`}
                    title="Highlight doors and windows with anti-clockwise swing, ventilation, or Main Entrance Pada conflicts"
                  >
                    Swing &amp; Pada
                    {openingAudit && openingAudit.conflictOpeningIds.length > 0
                      ? ` (${openingAudit.conflictOpeningIds.length})`
                      : ''}
                  </button>
                </div>
              </div>

              {/* Row 3: First-Person Walkthrough Controls & Room Teleport Bar */}
              {viewMode === 'walkthrough' && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#203028]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#DF8565] mr-1">
                      5.5ft Eye-Level Teleport
                    </span>
                    {(floor?.rooms || []).slice(0, 7).map((rm) => (
                      <button
                        key={rm.id}
                        type="button"
                        onClick={() => teleportWalkthroughToRoom(rm)}
                        className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          selectedRoomId === rm.id
                            ? 'bg-[#C86446] text-[#161210] border-[#C86446] font-semibold'
                            : 'bg-[#192822] text-[#C8D4CC] border-[#293D33] hover:text-white'
                        }`}
                      >
                        {rm.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-1 text-[10px] font-mono text-[#B5A89C]">
                      Eye
                      <select
                        value={walkEyeHeightFt}
                        onChange={(e) => {
                          const h = Number(e.target.value);
                          setWalkEyeHeightFt(h);
                          if (cameraRef.current && viewModeRef.current === 'walkthrough') {
                            cameraRef.current.position.y = h;
                            requestRenderRef.current();
                          }
                        }}
                        className="bg-[#192822] text-[#F7F2EC] border border-[#293D33] rounded px-1.5 py-0.5 text-[10px] cursor-pointer"
                      >
                        <option value={4.5}>4.5ft</option>
                        <option value={5.5}>5.5ft</option>
                        <option value={6.5}>6.5ft</option>
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[10px] font-mono text-[#B5A89C]">
                      Step
                      <select
                        value={walkSpeedFt}
                        onChange={(e) => setWalkSpeedFt(Number(e.target.value))}
                        className="bg-[#192822] text-[#F7F2EC] border border-[#293D33] rounded px-1.5 py-0.5 text-[10px] cursor-pointer"
                      >
                        <option value={2}>Slow</option>
                        <option value={3.2}>Normal</option>
                        <option value={5.2}>Fast</option>
                      </select>
                    </label>
                    <span className="text-[10px] font-mono text-[#819187] hidden sm:inline">
                      WASD / Drag
                    </span>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('turnL')}
                      className="p-1 bg-[#192822] border border-[#293D33] rounded text-[#D2DDD6] hover:text-white cursor-pointer"
                      title="Turn Left (Q)"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('left')}
                      className="p-1 bg-[#192822] border border-[#293D33] rounded text-[#D2DDD6] hover:text-white cursor-pointer"
                      title="Strafe Left (A)"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('fwd')}
                      className="p-1 bg-[#1F4A37] border border-[#38755A] rounded text-white hover:bg-[#275C44] cursor-pointer"
                      title="Walk Forward (W)"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('back')}
                      className="p-1 bg-[#192822] border border-[#293D33] rounded text-[#D2DDD6] hover:text-white cursor-pointer"
                      title="Walk Back (S)"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('right')}
                      className="p-1 bg-[#192822] border border-[#293D33] rounded text-[#D2DDD6] hover:text-white cursor-pointer"
                      title="Strafe Right (D)"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeWalkthrough('turnR')}
                      className="p-1 bg-[#192822] border border-[#293D33] rounded text-[#D2DDD6] hover:text-white cursor-pointer"
                      title="Turn Right (E)"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Studio Interior Perspective Render & AI Material Brief Modal */}
      {renderModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B110E]/80 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#FBF7F2] border border-[#D8CBBF] rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-auto">
            <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 border-b border-[#2E2520] flex items-center justify-between gap-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Eye-Level PBR Perspective Render &amp; Architectural Material Brief
                </div>
                <h3 className="font-editorial text-xl font-semibold text-[#F7F2EC] mt-0.5">
                  {renderRoomName} — {STYLE_PRESET_PALETTES[stylePreset].label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRenderModalOpen(false)}
                className="p-2 rounded-lg bg-[#1A2821] text-[#B8C5BD] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-3">
                <div className="border border-[#D8CBBF] rounded-xl overflow-hidden bg-[#ECE9E1] aspect-[16/10] flex items-center justify-center relative">
                  {(renderCompositedUrl || renderSnapshotUrl) ? (
                    <img
                      src={renderCompositedUrl || renderSnapshotUrl || ''}
                      alt={`${renderRoomName} interior architectural visualization`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-xs text-[#5A625E]">Rendering eye-level architectural perspective...</div>
                  )}
                  {renderBrief?.providerLabel && (
                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-[#161210]/90 text-[#DF8565] font-mono text-[10px] tracking-wider">
                      {renderBrief.providerLabel}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(Object.keys(STYLE_PRESET_PALETTES) as InteriorStylePreset[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === stylePreset) {
                            void handleCaptureInteriorRender(key);
                          } else {
                            setRenderLoading(true);
                            pendingStyleCaptureRef.current = key;
                            setStylePreset(key);
                          }
                        }}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                          stylePreset === key
                            ? 'bg-[#A64E35] text-white border-[#A64E35]'
                            : 'bg-white text-[#3F4743] border-[#D8CBBF] hover:bg-[#EAE0D5]'
                        }`}
                      >
                        {STYLE_PRESET_PALETTES[key].label}
                      </button>
                    ))}
                  </div>
                  {(renderCompositedUrl || renderSnapshotUrl) && (
                    <a
                      href={renderCompositedUrl || renderSnapshotUrl || ''}
                      download={`${project.name.replace(/\s+/g, '_')}_${renderRoomName.replace(/\s+/g, '_')}_Render.png`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#161210] rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Render PNG
                    </a>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-3">
                {renderLoading ? (
                  <div className="py-12 text-center space-y-2">
                    <Loader2 className="w-6 h-6 text-[#A64E35] animate-spin mx-auto" />
                    <div className="text-xs text-[#5A625E]">
                      Synthesizing Vastu lighting &amp; material specifications...
                    </div>
                  </div>
                ) : renderBrief ? (
                  <div className="space-y-3">
                    <div className="bg-white border border-[#D8CBBF] rounded-xl p-3.5">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                        Daylight &amp; Atmosphere Strategy
                      </div>
                      <div className="font-semibold text-xs text-[#1F1916] mt-1">
                        {renderBrief.headline}
                      </div>
                      <p className="text-xs text-[#3F4743] mt-1 leading-relaxed">
                        {renderBrief.lightingStrategy}
                      </p>
                    </div>

                    <div className="bg-white border border-[#D8CBBF] rounded-xl p-3.5 space-y-2">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                        Specified Architectural Finishes
                      </div>
                      {renderBrief.materialSpecs.map((spec, idx) => (
                        <div key={idx} className="border-t border-[#EAE0D5] pt-2 first:border-t-0 first:pt-0">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#1F1916]">{spec.surface}</span>
                            <span className="text-[#A64E35] font-medium text-right">{spec.material}</span>
                          </div>
                          <div className="text-[11px] text-[#5A625E] mt-0.5">{spec.vastuRationale}</div>
                        </div>
                      ))}
                    </div>

                    <div className="bg-[#F5EBE4] border border-[#E0C9BA] rounded-xl p-3.5">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#A64E35]">
                        Vastu Styling &amp; Placement Note
                      </div>
                      <p className="text-xs text-[#1D3B2D] mt-1 leading-relaxed">
                        {renderBrief.vastuStylingNotes}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
