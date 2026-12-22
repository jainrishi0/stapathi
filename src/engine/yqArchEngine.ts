import {
  CadAxisGrid,
  CadDraftEntity,
  CadHatchEntity,
  CadHatchPatternId,
  CadSymbolBlockEntity,
  CadSymbolBlockKind,
  CadSymbolCategory,
  Direction8,
  FloorPlan,
  FurnitureBlock,
  Point2D,
  RoomEntity,
} from '../types/vastu';
import { healDoubleLineWallJunctions } from './cadCommandEngine';

/* ============================================================================
 * 1. Architectural Hatch Patterns Catalog & SVG <defs> Renderer (TC / MH)
 * ========================================================================== */

export interface HatchPatternMeta {
  id: CadHatchPatternId;
  label: string;
  defaultColor: string;
  defaultBg: string;
  boqCategory?: 'flooring_tile' | 'flooring_wood' | 'flooring_stone' | 'landscape' | 'masonry' | 'concrete';
  wastagePct: number;
}

export const HATCH_PATTERN_CATALOG: HatchPatternMeta[] = [
  { id: 'brick', label: 'Brick Masonry', defaultColor: '#8B4A38', defaultBg: '#F6EFEA', boqCategory: 'masonry', wastagePct: 5 },
  { id: 'concrete', label: 'RCC Concrete', defaultColor: '#3C4641', defaultBg: '#E7EAE8', boqCategory: 'concrete', wastagePct: 3 },
  { id: 'tile_grid', label: 'Ceramic Tile 2×2', defaultColor: '#697870', defaultBg: '#F7F8F7', boqCategory: 'flooring_tile', wastagePct: 8 },
  { id: 'wood_plank', label: 'Wood Flooring', defaultColor: '#8C6239', defaultBg: '#F5ECDF', boqCategory: 'flooring_wood', wastagePct: 10 },
  { id: 'stone', label: 'Marble / Stone', defaultColor: '#6E6D68', defaultBg: '#F4F3EF', boqCategory: 'flooring_stone', wastagePct: 8 },
  { id: 'grass', label: 'Landscape / Turf', defaultColor: '#3B7A4A', defaultBg: '#EBF5EC', boqCategory: 'landscape', wastagePct: 5 },
  { id: 'water', label: 'Pool / Water', defaultColor: '#2B7A9B', defaultBg: '#E5F3F8', wastagePct: 0 },
  { id: 'cross_hatch', label: 'Cross-Hatch 45°', defaultColor: '#4E5852', defaultBg: '#F4F2EC', wastagePct: 0 },
  { id: 'glass', label: 'Glazing / Skylight', defaultColor: '#3B82A0', defaultBg: '#EEF7FA', wastagePct: 5 },
  { id: 'insulation', label: 'Insulation Batting', defaultColor: '#9A7B3E', defaultBg: '#FAF6EB', wastagePct: 5 },
  { id: 'solid_poche', label: 'Solid Poché Fill', defaultColor: '#1E2A24', defaultBg: '#1E2A24', wastagePct: 0 },
];

export function renderHatchPatternSvgDefsMarkup(): string {
  return `
    <pattern id="st-hatch-brick" width="24" height="12" patternUnits="userSpaceOnUse">
      <rect width="24" height="12" fill="#F6EFEA" fill-opacity="0.55"/>
      <path d="M0 0 H24 M0 6 H24 M0 0 V6 M12 0 V6 M6 6 V12 M18 6 V12" stroke="#8B4A38" stroke-width="0.7" fill="none"/>
    </pattern>
    <pattern id="st-hatch-concrete" width="20" height="20" patternUnits="userSpaceOnUse">
      <rect width="20" height="20" fill="#E7EAE8" fill-opacity="0.55"/>
      <polygon points="3,4 6,2 7,6" fill="#46504B" opacity="0.65"/>
      <polygon points="14,15 17,12 18,17" fill="#46504B" opacity="0.65"/>
      <circle cx="14" cy="5" r="0.8" fill="#46504B"/>
      <circle cx="6" cy="14" r="0.7" fill="#46504B"/>
      <circle cx="10" cy="10" r="0.6" fill="#46504B"/>
    </pattern>
    <pattern id="st-hatch-tile_grid" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#F8F9F8" fill-opacity="0.5"/>
      <path d="M16 0 L0 0 0 16" fill="none" stroke="#697870" stroke-width="0.65"/>
    </pattern>
    <pattern id="st-hatch-wood_plank" width="28" height="12" patternUnits="userSpaceOnUse">
      <rect width="28" height="12" fill="#F5ECDF" fill-opacity="0.6"/>
      <path d="M0 4 H28 M0 8 H28 M0 12 H28 M9 0 V4 M21 4 V8 M13 8 V12" stroke="#8C6239" stroke-width="0.65" fill="none"/>
    </pattern>
    <pattern id="st-hatch-stone" width="26" height="20" patternUnits="userSpaceOnUse">
      <rect width="26" height="20" fill="#F4F3EF" fill-opacity="0.6"/>
      <path d="M0 0 H26 M0 10 H26 M12 0 V10 M22 0 V10 M5 10 V20 M17 10 V20" stroke="#75736C" stroke-width="0.7" stroke-dasharray="6 1.5" fill="none"/>
    </pattern>
    <pattern id="st-hatch-grass" width="18" height="18" patternUnits="userSpaceOnUse">
      <rect width="18" height="18" fill="#EBF5EC" fill-opacity="0.65"/>
      <path d="M4 12 L5 8 M6 12 L7 9 M12 6 L13 3 M14 6 L15 4 M10 15 L11 12" stroke="#3B7A4A" stroke-width="0.85" stroke-linecap="round"/>
    </pattern>
    <pattern id="st-hatch-water" width="24" height="12" patternUnits="userSpaceOnUse">
      <rect width="24" height="12" fill="#E5F3F8" fill-opacity="0.7"/>
      <path d="M0 4 Q6 1 12 4 T24 4 M0 10 Q6 7 12 10 T24 10" stroke="#2B7A9B" stroke-width="0.75" fill="none"/>
    </pattern>
    <pattern id="st-hatch-cross_hatch" width="10" height="10" patternUnits="userSpaceOnUse">
      <path d="M0 10 L10 0 M0 0 L10 10" stroke="#4E5852" stroke-width="0.6" opacity="0.65"/>
    </pattern>
    <pattern id="st-hatch-glass" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#EEF7FA" fill-opacity="0.6"/>
      <path d="M-2 14 L14 -2 M4 18 L18 4" stroke="#3B82A0" stroke-width="0.8" opacity="0.7"/>
    </pattern>
    <pattern id="st-hatch-insulation" width="16" height="12" patternUnits="userSpaceOnUse">
      <rect width="16" height="12" fill="#FAF6EB" fill-opacity="0.55"/>
      <path d="M0 6 C4 0 8 12 12 6 S16 0 16 6" stroke="#9A7B3E" stroke-width="0.8" fill="none"/>
    </pattern>
    <pattern id="st-hatch-solid_poche" width="8" height="8" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill="#1E2A24" fill-opacity="0.78"/>
    </pattern>
  `;
}

export function createRoomHatch(room: RoomEntity, pattern: CadHatchPatternId, scale = 1, angleDeg = 0): CadHatchEntity {
  const polygon = room.polygon && room.polygon.length >= 3
    ? room.polygon.map((p) => ({ ...p }))
    : [
        { x: room.x, y: room.y },
        { x: room.x + room.width, y: room.y },
        { x: room.x + room.width, y: room.y + room.height },
        { x: room.x, y: room.y + room.height },
      ];
  const meta = HATCH_PATTERN_CATALOG.find((h) => h.id === pattern);
  return {
    id: `hatch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    pattern,
    polygon,
    layerId: 'A-HATCH',
    scale,
    angleDeg,
    color: meta?.defaultColor,
    bgColor: meta?.defaultBg,
    opacity: pattern === 'solid_poche' ? 0.72 : 0.85,
    roomId: room.id,
    label: `${room.name} · ${meta?.label || pattern}`,
  };
}

/* ============================================================================
 * 2. Smart Symbol Blocks Library (YQ — 34 Parametric Vector Blocks)
 * ========================================================================== */

export interface SmartSymbolDef {
  kind: CadSymbolBlockKind;
  label: string;
  category: CadSymbolCategory;
  widthFt: number;
  depthFt: number;
  layerId: string;
  boqTag?: 'sanitary' | 'electrical' | 'kitchen' | 'landscape';
}

export const SMART_SYMBOL_CATALOG: SmartSymbolDef[] = [
  // Vehicles
  { kind: 'car_sedan', label: 'Sedan Car', category: 'vehicles', widthFt: 6, depthFt: 15, layerId: 'A-SITE' },
  { kind: 'car_suv', label: 'SUV / 4×4', category: 'vehicles', widthFt: 6.5, depthFt: 16.5, layerId: 'A-SITE' },
  { kind: 'bike_two_wheeler', label: 'Scooter / Bike', category: 'vehicles', widthFt: 2.5, depthFt: 6.2, layerId: 'A-SITE' },
  // Landscape
  { kind: 'tree_canopy', label: 'Shade Tree', category: 'landscape', widthFt: 8, depthFt: 8, layerId: 'A-SITE', boqTag: 'landscape' },
  { kind: 'tree_palm', label: 'Palm Tree', category: 'landscape', widthFt: 6.5, depthFt: 6.5, layerId: 'A-SITE', boqTag: 'landscape' },
  { kind: 'shrub_cluster', label: 'Shrub Cluster', category: 'landscape', widthFt: 4.5, depthFt: 3, layerId: 'A-SITE', boqTag: 'landscape' },
  // Architectural Markers
  { kind: 'north_arrow_classic', label: 'North Compass', category: 'markers', widthFt: 4, depthFt: 4, layerId: 'A-SYMB' },
  { kind: 'section_tag', label: 'Section Cut Tag', category: 'markers', widthFt: 3, depthFt: 3, layerId: 'A-DIM' },
  { kind: 'elevation_pointer', label: 'Elev. Pointer', category: 'markers', widthFt: 2.8, depthFt: 2.8, layerId: 'A-DIM' },
  { kind: 'level_datum', label: 'Level Datum', category: 'markers', widthFt: 4, depthFt: 2, layerId: 'A-DIM' },
  { kind: 'slope_arrow', label: 'Slope / Fall', category: 'markers', widthFt: 4.5, depthFt: 1.5, layerId: 'A-DIM' },
  { kind: 'ceiling_height_tag', label: 'CH Height Tag', category: 'markers', widthFt: 3.5, depthFt: 1.6, layerId: 'A-TEXT' },
  // Sanitary
  { kind: 'sanitary_wc', label: 'Western WC', category: 'sanitary', widthFt: 1.6, depthFt: 2.3, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_urinal', label: 'Wall Urinal', category: 'sanitary', widthFt: 1.3, depthFt: 1.3, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_basin', label: 'Wash Basin', category: 'sanitary', widthFt: 1.8, depthFt: 1.5, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_double_basin', label: 'Double Vanity', category: 'sanitary', widthFt: 4, depthFt: 1.8, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_bathtub', label: 'Bathtub', category: 'sanitary', widthFt: 2.8, depthFt: 5.5, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_shower', label: 'Shower Tray', category: 'sanitary', widthFt: 3, depthFt: 3, layerId: 'A-PLMB', boqTag: 'sanitary' },
  { kind: 'sanitary_floor_trap', label: 'Floor Trap', category: 'sanitary', widthFt: 0.9, depthFt: 0.9, layerId: 'A-PLMB', boqTag: 'sanitary' },
  // Kitchen
  { kind: 'kitchen_sink', label: 'Kitchen Sink', category: 'kitchen', widthFt: 2.8, depthFt: 1.8, layerId: 'A-PLMB', boqTag: 'kitchen' },
  { kind: 'kitchen_hob_4', label: '4-Burner Hob', category: 'kitchen', widthFt: 2.6, depthFt: 1.8, layerId: 'A-FURN', boqTag: 'kitchen' },
  { kind: 'kitchen_fridge', label: 'Refrigerator', category: 'kitchen', widthFt: 2.6, depthFt: 2.6, layerId: 'A-FURN', boqTag: 'kitchen' },
  { kind: 'kitchen_washer', label: 'Washing Machine', category: 'kitchen', widthFt: 2.1, depthFt: 2.1, layerId: 'A-PLMB', boqTag: 'kitchen' },
  // Electrical
  { kind: 'elec_switch', label: 'Switch Board', category: 'electrical', widthFt: 1.2, depthFt: 1.0, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_socket_5a', label: '5A Socket', category: 'electrical', widthFt: 1.0, depthFt: 1.0, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_socket_15a', label: '15A Power Pt', category: 'electrical', widthFt: 1.1, depthFt: 1.1, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_downlight', label: 'LED Downlight', category: 'electrical', widthFt: 1.1, depthFt: 1.1, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_pendant', label: 'Pendant Light', category: 'electrical', widthFt: 1.4, depthFt: 1.4, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_fan', label: 'Ceiling Fan', category: 'electrical', widthFt: 4.0, depthFt: 4.0, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_ac_split', label: 'Split AC Unit', category: 'electrical', widthFt: 3.0, depthFt: 1.0, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_db_board', label: 'DB Panel', category: 'electrical', widthFt: 2.0, depthFt: 0.9, layerId: 'A-ELEC', boqTag: 'electrical' },
  { kind: 'elec_wifi', label: 'Wi-Fi AP', category: 'electrical', widthFt: 1.2, depthFt: 1.2, layerId: 'A-ELEC', boqTag: 'electrical' },
  // People / Scale
  { kind: 'person_standing', label: 'Person (Plan)', category: 'people', widthFt: 1.8, depthFt: 1.1, layerId: 'A-SYMB' },
  { kind: 'person_seated', label: 'Seated Figure', category: 'people', widthFt: 1.8, depthFt: 1.8, layerId: 'A-SYMB' },
];

/** Returns crisp normalized vector SVG inner markup inside viewBox [-50,-50,100,100] */
export function getSymbolSvgMarkup(kind: CadSymbolBlockKind, stroke = '#1C2B24', label?: string): string {
  switch (kind) {
    case 'car_sedan':
    case 'car_suv': {
      const roofY = kind === 'car_suv' ? '-18' : '-10';
      const roofH = kind === 'car_suv' ? '48' : '32';
      return `<rect x="-42" y="-46" width="84" height="92" rx="14" fill="#FAF8F3" stroke="${stroke}" stroke-width="4"/>
        <rect x="-32" y="${roofY}" width="64" height="${roofH}" rx="8" fill="#E8EFEA" stroke="${stroke}" stroke-width="3"/>
        <line x1="-30" y1="${roofY}" x2="-38" y2="-32" stroke="${stroke}" stroke-width="2.5"/>
        <line x1="30" y1="${roofY}" x2="38" y2="-32" stroke="${stroke}" stroke-width="2.5"/>
        <rect x="-46" y="-28" width="6" height="16" rx="2" fill="${stroke}"/>
        <rect x="40" y="-28" width="6" height="16" rx="2" fill="${stroke}"/>
        <rect x="-46" y="14" width="6" height="16" rx="2" fill="${stroke}"/>
        <rect x="40" y="14" width="6" height="16" rx="2" fill="${stroke}"/>`;
    }
    case 'bike_two_wheeler':
      return `<rect x="-18" y="-46" width="36" height="92" rx="16" fill="#FAF8F3" stroke="${stroke}" stroke-width="4"/>
        <line x1="-34" y1="-22" x2="34" y2="-22" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>
        <rect x="-13" y="-6" width="26" height="36" rx="6" fill="#E8EFEA" stroke="${stroke}" stroke-width="2.5"/>`;
    case 'tree_canopy':
      return `<circle cx="0" cy="0" r="44" fill="#E4F1E5" stroke="#2D6A4F" stroke-width="3"/>
        <circle cx="0" cy="0" r="32" fill="none" stroke="#2D6A4F" stroke-width="1.8" stroke-dasharray="6 4"/>
        <path d="M-32 -12 L0 0 L30 -18 M-20 26 L0 0 L24 22 M0 -36 L0 0" stroke="#2D6A4F" stroke-width="2"/>
        <circle cx="0" cy="0" r="6" fill="#2D6A4F"/>`;
    case 'tree_palm':
      return Array.from({ length: 8 })
        .map((_, i) => {
          const a = (i * 45 * Math.PI) / 180;
          const x = Math.cos(a) * 44;
          const y = Math.sin(a) * 44;
          return `<path d="M0 0 Q${(x * 0.5 - y * 0.2).toFixed(1)} ${(y * 0.5 + x * 0.2).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}" fill="#DCEFE0" stroke="#2D6A4F" stroke-width="2.5"/>`;
        })
        .join('') + `<circle cx="0" cy="0" r="7" fill="#5D4930"/>`;
    case 'shrub_cluster':
      return `<circle cx="-24" cy="6" r="22" fill="#E4F1E5" stroke="#2D6A4F" stroke-width="2.5"/>
        <circle cx="0" cy="-6" r="26" fill="#D8ECDA" stroke="#2D6A4F" stroke-width="2.5"/>
        <circle cx="24" cy="6" r="22" fill="#E4F1E5" stroke="#2D6A4F" stroke-width="2.5"/>`;
    case 'north_arrow_classic':
      return `<circle cx="0" cy="0" r="38" fill="none" stroke="${stroke}" stroke-width="3"/>
        <polygon points="0,-46 14,16 0,6 -14,16" fill="${stroke}"/>
        <polygon points="0,-46 0,6 14,16" fill="#C8A862"/>
        <text x="0" y="34" text-anchor="middle" font-size="22" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">N</text>`;
    case 'section_tag':
      return `<circle cx="0" cy="0" r="32" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <polygon points="0,-46 20,-24 -20,-24" fill="${stroke}"/>
        <line x1="-32" y1="0" x2="32" y2="0" stroke="${stroke}" stroke-width="2.5"/>
        <text x="0" y="-8" text-anchor="middle" font-size="18" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">${label || 'A'}</text>
        <text x="0" y="20" text-anchor="middle" font-size="15" font-weight="600" fill="${stroke}" font-family="JetBrains Mono, monospace">A-104</text>`;
    case 'elevation_pointer':
      return `<circle cx="0" cy="0" r="26" fill="#FFFFFF" stroke="${stroke}" stroke-width="3"/>
        <polygon points="0,-44 18,-22 -18,-22" fill="#9A7B3E"/>
        <text x="0" y="7" text-anchor="middle" font-size="18" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">${label || 'E'}</text>`;
    case 'level_datum':
      return `<circle cx="-22" cy="0" r="14" fill="none" stroke="${stroke}" stroke-width="3"/>
        <path d="M-22 -14 L-22 14 M-36 0 L44 0" stroke="${stroke}" stroke-width="3"/>
        <path d="M-22 0 A14 14 0 0 1 -8 0 L-22 0 Z" fill="${stroke}"/>
        <text x="14" y="-8" text-anchor="middle" font-size="17" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">${label || '±0\'-0"'}</text>`;
    case 'slope_arrow':
      return `<line x1="-44" y1="0" x2="40" y2="0" stroke="${stroke}" stroke-width="4"/>
        <polyline points="22,-18 42,0 22,18" fill="none" stroke="${stroke}" stroke-width="4"/>
        <text x="-4" y="-12" text-anchor="middle" font-size="18" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">${label || '1:50'}</text>`;
    case 'ceiling_height_tag':
      return `<rect x="-46" y="-26" width="92" height="52" rx="6" fill="#FAF8F3" stroke="${stroke}" stroke-width="3"/>
        <text x="0" y="8" text-anchor="middle" font-size="22" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">${label || 'CH 10\''}</text>`;
    case 'sanitary_wc':
      return `<rect x="-34" y="-44" width="68" height="26" rx="4" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <ellipse cx="0" cy="12" rx="28" ry="34" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <ellipse cx="0" cy="14" rx="18" ry="22" fill="#EEF6F8" stroke="${stroke}" stroke-width="2"/>`;
    case 'sanitary_urinal':
      return `<path d="M-32 -36 H32 V6 Q32 38 0 38 Q-32 38 -32 6 Z" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="0" cy="12" r="7" fill="none" stroke="${stroke}" stroke-width="2.5"/>`;
    case 'sanitary_basin':
      return `<rect x="-40" y="-36" width="80" height="72" rx="10" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <ellipse cx="0" cy="4" rx="28" ry="22" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <circle cx="0" cy="4" r="5" fill="${stroke}"/>
        <circle cx="0" cy="-24" r="4" fill="${stroke}"/>`;
    case 'sanitary_double_basin':
      return `<rect x="-46" y="-32" width="92" height="64" rx="6" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <ellipse cx="-22" cy="4" rx="18" ry="20" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <ellipse cx="22" cy="4" rx="18" ry="20" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <circle cx="-22" cy="4" r="3.5" fill="${stroke}"/><circle cx="22" cy="4" r="3.5" fill="${stroke}"/>`;
    case 'sanitary_bathtub':
      return `<rect x="-38" y="-46" width="76" height="92" rx="10" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <rect x="-26" y="-34" width="52" height="68" rx="16" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <circle cx="0" cy="-22" r="4.5" fill="${stroke}"/>`;
    case 'sanitary_shower':
      return `<rect x="-42" y="-42" width="84" height="84" fill="#EEF6F8" stroke="${stroke}" stroke-width="3.5"/>
        <line x1="-42" y1="-42" x2="42" y2="42" stroke="${stroke}" stroke-width="2"/>
        <line x1="42" y1="-42" x2="-42" y2="42" stroke="${stroke}" stroke-width="2"/>
        <circle cx="0" cy="0" r="8" fill="#FFFFFF" stroke="${stroke}" stroke-width="3"/>`;
    case 'sanitary_floor_trap':
      return `<rect x="-30" y="-30" width="60" height="60" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="0" cy="0" r="18" fill="none" stroke="${stroke}" stroke-width="2.5"/>
        <line x1="-18" y1="0" x2="18" y2="0" stroke="${stroke}" stroke-width="2.5"/>`;
    case 'kitchen_sink':
      return `<rect x="-44" y="-34" width="88" height="68" rx="6" fill="#FFFFFF" stroke="${stroke}" stroke-width="3.5"/>
        <rect x="-36" y="-22" width="32" height="44" rx="5" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <rect x="4" y="-22" width="32" height="44" rx="5" fill="#EEF6F8" stroke="${stroke}" stroke-width="2.5"/>
        <circle cx="-20" cy="0" r="4" fill="${stroke}"/><circle cx="20" cy="0" r="4" fill="${stroke}"/>`;
    case 'kitchen_hob_4':
      return `<rect x="-44" y="-34" width="88" height="68" rx="4" fill="#FAF8F3" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="-20" cy="-14" r="12" fill="none" stroke="#9A3412" stroke-width="3"/>
        <circle cx="20" cy="-14" r="10" fill="none" stroke="#9A3412" stroke-width="3"/>
        <circle cx="-20" cy="14" r="10" fill="none" stroke="#9A3412" stroke-width="3"/>
        <circle cx="20" cy="14" r="12" fill="none" stroke="#9A3412" stroke-width="3"/>`;
    case 'kitchen_fridge':
      return `<rect x="-40" y="-40" width="80" height="80" fill="#F2F4F3" stroke="${stroke}" stroke-width="3.5"/>
        <line x1="-40" y1="18" x2="40" y2="18" stroke="${stroke}" stroke-width="2.5"/>
        <text x="0" y="-6" text-anchor="middle" font-size="22" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">FR</text>`;
    case 'kitchen_washer':
      return `<rect x="-40" y="-40" width="80" height="80" rx="6" fill="#F2F4F3" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="0" cy="4" r="22" fill="#EEF6F8" stroke="${stroke}" stroke-width="3"/>
        <text x="0" y="10" text-anchor="middle" font-size="16" font-weight="700" fill="${stroke}" font-family="JetBrains Mono, monospace">WM</text>`;
    case 'elec_switch':
      return `<circle cx="0" cy="0" r="22" fill="#FFFBEB" stroke="#B45309" stroke-width="4"/>
        <line x1="15" y1="-15" x2="36" y2="-36" stroke="#B45309" stroke-width="4"/>
        <line x1="36" y1="-36" x2="22" y2="-36" stroke="#B45309" stroke-width="4"/>`;
    case 'elec_socket_5a':
    case 'elec_socket_15a': {
      const col = kind === 'elec_socket_15a' ? '#B91C1C' : '#B45309';
      return `<path d="M-28 24 A28 28 0 0 1 28 24 Z" fill="#FFFBEB" stroke="${col}" stroke-width="4"/>
        <line x1="0" y1="-4" x2="0" y2="-32" stroke="${col}" stroke-width="4"/>
        ${kind === 'elec_socket_15a' ? `<line x1="-18" y1="-20" x2="18" y2="-20" stroke="${col}" stroke-width="3.5"/>` : ''}`;
    }
    case 'elec_downlight':
      return `<circle cx="0" cy="0" r="28" fill="#FEF3C7" stroke="#B45309" stroke-width="3.5"/>
        <line x1="-20" y1="-20" x2="20" y2="20" stroke="#B45309" stroke-width="3"/>
        <line x1="20" y1="-20" x2="-20" y2="20" stroke="#B45309" stroke-width="3"/>`;
    case 'elec_pendant':
      return `<circle cx="0" cy="0" r="32" fill="#FEF3C7" stroke="#B45309" stroke-width="3.5" stroke-dasharray="8 4"/>
        <circle cx="0" cy="0" r="14" fill="#FDE68A" stroke="#B45309" stroke-width="3"/>`;
    case 'elec_fan':
      return `<circle cx="0" cy="0" r="10" fill="#B45309"/>
        <path d="M-4 -10 L-10 -44 L10 -44 L4 -10 Z" fill="#FFFBEB" stroke="#B45309" stroke-width="2.5"/>
        <path d="M8 5 L42 18 L32 34 L3 12 Z" fill="#FFFBEB" stroke="#B45309" stroke-width="2.5"/>
        <path d="M-8 5 L-32 34 L-42 18 L-3 12 Z" fill="#FFFBEB" stroke="#B45309" stroke-width="2.5"/>`;
    case 'elec_ac_split':
      return `<rect x="-44" y="-22" width="88" height="44" rx="5" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="3.5"/>
        <text x="0" y="9" text-anchor="middle" font-size="22" font-weight="700" fill="#1D4ED8" font-family="JetBrains Mono, monospace">AC</text>`;
    case 'elec_db_board':
      return `<rect x="-44" y="-24" width="88" height="48" fill="#1C2621" stroke="${stroke}" stroke-width="3"/>
        <polygon points="-44,24 44,-24 44,24" fill="#B45309" opacity="0.85"/>`;
    case 'elec_wifi':
      return `<circle cx="0" cy="20" r="7" fill="#1D4ED8"/>
        <path d="M-16 4 A22 22 0 0 1 16 4 M-30 -12 A42 42 0 0 1 30 -12" fill="none" stroke="#1D4ED8" stroke-width="4" stroke-linecap="round"/>`;
    case 'person_standing':
      return `<ellipse cx="0" cy="0" rx="40" ry="18" fill="#FAF8F3" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="0" cy="0" r="16" fill="#E8EFEA" stroke="${stroke}" stroke-width="3"/>`;
    case 'person_seated':
      return `<path d="M-32 -28 Q0 -38 32 -28 L34 26 H-34 Z" fill="#FAF8F3" stroke="${stroke}" stroke-width="3.5"/>
        <circle cx="0" cy="-6" r="15" fill="#E8EFEA" stroke="${stroke}" stroke-width="3"/>`;
  }
}

export function createSymbolBlock(
  def: SmartSymbolDef,
  x: number,
  y: number,
  rotationDeg = 0,
  label?: string
): CadSymbolBlockEntity {
  return {
    id: `sym_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: def.kind,
    category: def.category,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    widthFt: def.widthFt,
    depthFt: def.depthFt,
    rotationDeg,
    scale: 1,
    layerId: def.layerId,
    label,
  };
}

/* ============================================================================
 * 3. YQArch One-Click Structural Axis Grid (BG / AX) & Auto Columns (ZZ)
 * ========================================================================== */

function numToAlpha(idx: number): string {
  let n = idx;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function generateAxisGridFromFloor(
  floor: FloorPlan,
  mode: 'auto_detect' | 'uniform' = 'auto_detect',
  baySpacingXFt = 12,
  baySpacingYFt = 12
): CadAxisGrid {
  const xCoords: number[] = [];
  const yCoords: number[] = [];

  if (mode === 'auto_detect' && (floor.rooms.length > 0 || (floor.walls || []).length > 0)) {
    const rawX: number[] = [];
    const rawY: number[] = [];
    for (const r of floor.rooms) {
      rawX.push(r.x, r.x + r.width);
      rawY.push(r.y, r.y + r.height);
    }
    for (const w of floor.walls || []) {
      rawX.push(w.x1, w.x2);
      rawY.push(w.y1, w.y2);
    }
    const cluster = (vals: number[], tol = 1.6): number[] => {
      const sorted = [...vals].sort((a, b) => a - b);
      const out: number[] = [];
      for (const v of sorted) {
        if (out.length === 0 || Math.abs(v - out[out.length - 1]) > tol) {
          out.push(Number(v.toFixed(2)));
        } else {
          out[out.length - 1] = Number(((out[out.length - 1] + v) / 2).toFixed(2));
        }
      }
      return out;
    };
    xCoords.push(...cluster(rawX));
    yCoords.push(...cluster(rawY));
  } else {
    const stepX = Math.max(6, baySpacingXFt);
    const stepY = Math.max(6, baySpacingYFt);
    for (let x = 0; x <= floor.widthFt + 0.1; x += stepX) xCoords.push(Number(x.toFixed(2)));
    for (let y = 0; y <= floor.heightFt + 0.1; y += stepY) yCoords.push(Number(y.toFixed(2)));
    if (xCoords[xCoords.length - 1] < floor.widthFt - 2) xCoords.push(floor.widthFt);
    if (yCoords[yCoords.length - 1] < floor.heightFt - 2) yCoords.push(floor.heightFt);
  }

  return {
    enabled: true,
    xAxes: xCoords.map((c, i) => ({ id: `ax_x_${i}`, label: numToAlpha(i), coordFt: c })),
    yAxes: yCoords.map((c, i) => ({ id: `ax_y_${i}`, label: String(i + 1), coordFt: c })),
    bubbleRadiusFt: 1.4,
    extensionFt: 4.5,
    showDims: true,
    layerId: 'A-GRID',
  };
}

export function placeColumnsOnAxisGrid(
  floor: FloorPlan,
  size: { widthIn: number; depthIn: number; shape: 'rect' | 'circle' } = { widthIn: 9, depthIn: 15, shape: 'rect' }
): { floor: FloorPlan; placedCount: number } {
  const grid = floor.axisGrid && floor.axisGrid.enabled ? floor.axisGrid : generateAxisGridFromFloor(floor, 'auto_detect');
  const existing = [...(floor.columns || [])];
  const widthFt = Number((size.widthIn / 12).toFixed(2));
  const depthFt = Number((size.depthIn / 12).toFixed(2));
  let placedCount = 0;
  const stamp = Date.now();

  for (const ax of grid.xAxes) {
    for (const ay of grid.yAxes) {
      const dup = existing.some((c) => Math.hypot(c.x - ax.coordFt, c.y - ay.coordFt) < 1.1);
      if (dup) continue;
      placedCount += 1;
      existing.push({
        id: `col_zz_${stamp}_${ax.label}${ay.label}`,
        code: `C-${ax.label}${ay.label}`,
        x: ax.coordFt,
        y: ay.coordFt,
        widthFt,
        depthFt,
        shape: size.shape,
        rotationDeg: 0,
        heightFt: 10,
        isLocked: false,
        layer: 'A-COLS',
      });
    }
  }

  return {
    floor: { ...floor, axisGrid: grid, columns: existing },
    placedCount,
  };
}

/* ============================================================================
 * 4. YQArch One-Click Auto Dimensioning & Room Stamps (DD / ROOMTAG)
 * ========================================================================== */

export function generateAutoRoomDimensionsAndStamps(floor: FloorPlan): {
  floor: FloorPlan;
  addedCount: number;
} {
  const kept = (floor.draftEntities || []).filter((d) => !d.id.startsWith('auto_dd_'));
  const added: CadDraftEntity[] = [];
  const stamp = Date.now();

  for (const rm of floor.rooms) {
    const area = rm.areaSqFt || rm.width * rm.height;
    added.push({
      id: `auto_dd_tag_${stamp}_${rm.id}`,
      kind: 'text',
      layerId: 'A-TEXT',
      points: [{ x: rm.x + rm.width / 2, y: rm.y + rm.height / 2 + 1.1 }],
      text: `${rm.width.toFixed(1)}' × ${rm.height.toFixed(1)}' (${Math.round(area)} sf)`,
      textHeightFt: 0.72,
      color: '#5A4A27',
    });
    // Interior room width dim line near top edge
    if (rm.width >= 5) {
      added.push({
        id: `auto_dd_w_${stamp}_${rm.id}`,
        kind: 'dim_linear',
        layerId: 'A-DIM',
        points: [
          { x: rm.x, y: rm.y + 0.9 },
          { x: rm.x + rm.width, y: rm.y + 0.9 },
        ],
        dimOffsetFt: 0,
        dimValueText: `${rm.width.toFixed(1)}'`,
        color: '#7A5F2C',
      });
    }
  }

  return {
    floor: { ...floor, autoDimChains: true, draftEntities: [...kept, ...added] },
    addedCount: added.length,
  };
}

/* ============================================================================
 * 5. YQArch Quick-Furnish Room Macros (JJ) & Wall-Hugging Fixtures (ZX)
 * ========================================================================== */

function mkFurn(
  idSuffix: string,
  name: string,
  category: FurnitureBlock['category'],
  x: number,
  y: number,
  width: number,
  depth: number,
  rotationDeg = 0,
  colorHex = '#C6B392',
  facingDirection?: Direction8,
  heightFt = 2.4
): FurnitureBlock {
  return {
    id: `jj_${Date.now()}_${idSuffix}_${Math.random().toString(36).slice(2, 5)}`,
    catalogId: `yq_${idSuffix}`,
    name,
    category,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    depth: Number(depth.toFixed(2)),
    areaSqFt: Number((width * depth).toFixed(1)),
    rotationDeg,
    colorHex,
    heightFt,
    facingDirection,
    source: 'auto_generated',
    clearanceOk: true,
  };
}

export type QuickFurnishPresetId =
  | 'auto'
  | 'master_bedroom'
  | 'bedroom'
  | 'living'
  | 'dining'
  | 'kitchen'
  | 'bathroom'
  | 'office'
  | 'pooja'
  | 'foyer';

export function quickFurnishRoomMacro(
  floor: FloorPlan,
  roomId: string,
  preset: QuickFurnishPresetId = 'auto'
): { floor: FloorPlan; itemsAdded: number; symbolsAdded: number } {
  const room = floor.rooms.find((r) => r.id === roomId);
  if (!room) return { floor, itemsAdded: 0, symbolsAdded: 0 };

  const rw = room.width;
  const rh = room.height;
  const resolved: Exclude<QuickFurnishPresetId, 'auto'> =
    preset !== 'auto'
      ? preset
      : room.roomType.includes('master')
      ? 'master_bedroom'
      : room.roomType.includes('bed')
      ? 'bedroom'
      : room.roomType.includes('living') || room.roomType.includes('hall') || room.roomType.includes('lounge')
      ? 'living'
      : room.roomType.includes('din')
      ? 'dining'
      : room.roomType.includes('kitchen')
      ? 'kitchen'
      : room.roomType.includes('bath') || room.roomType.includes('toilet') || room.roomType.includes('wc')
      ? 'bathroom'
      : room.roomType.includes('office') || room.roomType.includes('study')
      ? 'office'
      : room.roomType.includes('pooja') || room.roomType.includes('mandir')
      ? 'pooja'
      : 'foyer';

  const furn: FurnitureBlock[] = [];
  const syms: CadSymbolBlockEntity[] = [];

  if (resolved === 'master_bedroom' || resolved === 'bedroom') {
    const bw = resolved === 'master_bedroom' ? Math.min(6, rw * 0.5) : Math.min(5, rw * 0.45);
    const bd = Math.min(6.5, rh * 0.52);
    const bx = (rw - bw) / 2;
    const by = Math.max(0.4, rh - bd - 0.5); // Head toward South (Vastu)
    furn.push(mkFurn('bed', resolved === 'master_bedroom' ? 'King Bed' : 'Queen Bed', 'bedroom', bx, by, bw, bd, 0, '#D9CEB8', 'N', 1.8));
    if (bx >= 1.8) furn.push(mkFurn('ns_l', 'Nightstand L', 'bedroom', bx - 1.6, rh - 1.9, 1.4, 1.4, 0, '#B59B72', 'N', 1.7));
    if (rw - (bx + bw) >= 1.8) furn.push(mkFurn('ns_r', 'Nightstand R', 'bedroom', bx + bw + 0.2, rh - 1.9, 1.4, 1.4, 0, '#B59B72', 'N', 1.7));
    if (rh >= 10) {
      furn.push(mkFurn('wardrobe', 'Sliding Wardrobe', 'storage', 0.4, 0.3, Math.min(7, rw * 0.55), 1.9, 0, '#8E7351', 'S', 7.0));
    }
    if (rw >= 11 && rh >= 11) {
      furn.push(mkFurn('dresser', 'Study / Dresser', 'office', rw - 3.6, 0.5, 3.2, 1.6, 0, '#B89E75', 'S', 2.5));
    }
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_fan')!, room.x + rw / 2, room.y + rh / 2));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_ac_split')!, room.x + rw / 2, room.y + 0.6));
  } else if (resolved === 'living') {
    const sw = Math.min(8, rw * 0.55);
    furn.push(mkFurn('sofa_3', '3-Seater Sofa', 'living', 0.6, rh - 3.4, sw, 2.8, 0, '#C7BDA8', 'N', 2.6));
    furn.push(mkFurn('coffee_tbl', 'Center Table', 'living', 1.4, rh - 6.6, Math.min(4.2, sw * 0.65), 2.2, 0, '#9A7B3E', 'N', 1.4));
    if (rw >= 11) furn.push(mkFurn('armchair', 'Lounge Chair', 'living', rw - 3.4, rh - 6.2, 2.6, 2.6, 270, '#D4C8B4', 'W', 2.5));
    furn.push(mkFurn('tv_unit', 'TV Console', 'living', 1.2, 0.4, Math.min(6.5, rw * 0.5), 1.4, 0, '#705A40', 'S', 1.8));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_fan')!, room.x + rw / 2, room.y + rh / 2));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_downlight')!, room.x + rw * 0.25, room.y + rh * 0.25));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_downlight')!, room.x + rw * 0.75, room.y + rh * 0.25));
  } else if (resolved === 'dining') {
    const tw = Math.min(6.5, rw * 0.55);
    const td = Math.min(3.5, rh * 0.38);
    furn.push(mkFurn('dining_tbl', '6-Seat Dining Table', 'dining', (rw - tw) / 2, (rh - td) / 2, tw, td, 0, '#A68356', 'E', 2.5));
    if (rh >= 9) furn.push(mkFurn('crockery', 'Crockery Credenza', 'storage', (rw - 4.5) / 2, 0.4, Math.min(4.5, rw * 0.5), 1.5, 0, '#8C6C46', 'S', 3.0));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_pendant')!, room.x + rw / 2, room.y + rh / 2));
  } else if (resolved === 'kitchen') {
    furn.push(mkFurn('k_ctr_s', 'L-Counter Main (Hob)', 'kitchen', 0.2, rh - 2.2, rw - 0.4, 2.0, 0, '#DED8CA', 'E', 2.8));
    furn.push(mkFurn('k_ctr_e', 'L-Counter Wet Wing', 'kitchen', rw - 2.2, 0.4, 2.0, Math.max(3, rh - 2.8), 90, '#D4CEBE', 'W', 2.8));
    furn.push(mkFurn('fridge', 'Refrigerator', 'kitchen', 0.4, 0.4, 2.4, 2.4, 0, '#C8CFD0', 'S', 5.8));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'kitchen_hob_4')!, room.x + rw * 0.5, room.y + rh - 1.2));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'kitchen_sink')!, room.x + rw - 1.2, room.y + rh * 0.35, 90));
  } else if (resolved === 'bathroom') {
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_wc')!, room.x + Math.min(1.5, rw * 0.25), room.y + 1.4));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_basin')!, room.x + rw - 1.3, room.y + 1.1));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_shower')!, room.x + rw - 1.8, room.y + rh - 1.8));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_floor_trap')!, room.x + rw * 0.45, room.y + rh * 0.65));
  } else if (resolved === 'office') {
    furn.push(mkFurn('desk', 'Executive Desk', 'office', (rw - 5) / 2, 0.8, Math.min(5.2, rw * 0.6), 2.4, 0, '#9E7D52', 'N', 2.5));
    furn.push(mkFurn('chair', 'Task Chair', 'office', (rw - 2) / 2, 3.6, 2, 2, 0, '#2C3D35', 'N', 3.4));
    if (rh >= 8) furn.push(mkFurn('bookshelf', 'Bookshelf', 'storage', 0.3, rh - 1.6, Math.min(5, rw * 0.55), 1.3, 0, '#785F3F', 'N', 6.5));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_downlight')!, room.x + rw / 2, room.y + rh / 2));
  } else if (resolved === 'pooja') {
    furn.push(mkFurn('mandir', 'Mandir Altar', 'pooja', (rw - Math.min(4, rw * 0.6)) / 2, 0.5, Math.min(4, rw * 0.6), 1.8, 0, '#DFC078', 'W', 4.5));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_pendant')!, room.x + rw / 2, room.y + rh / 2));
  } else {
    furn.push(mkFurn('console', 'Foyer Console', 'storage', 0.5, 0.4, Math.min(4, rw * 0.55), 1.4, 0, '#9A7B3E', 'S', 2.8));
    syms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_pendant')!, room.x + rw / 2, room.y + rh / 2));
  }

  return {
    itemsAdded: furn.length,
    symbolsAdded: syms.length,
    floor: {
      ...floor,
      rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, furniture: furn } : r)),
      symbolBlocks: [...(floor.symbolBlocks || []), ...syms],
    },
  };
}

export type SmartFixturePreset = 'wardrobe' | 'kitchen_l' | 'kitchen_u' | 'kitchen_parallel' | 'bath_wet_zone';

export function placeWallHuggingFixture(
  floor: FloorPlan,
  roomId: string,
  preset: SmartFixturePreset
): { floor: FloorPlan; label: string } {
  const room = floor.rooms.find((r) => r.id === roomId);
  if (!room) return { floor, label: 'No room selected' };
  const rw = room.width;
  const rh = room.height;
  const extraFurn: FurnitureBlock[] = [];
  const extraSyms: CadSymbolBlockEntity[] = [];

  if (preset === 'wardrobe') {
    extraFurn.push(mkFurn('zx_ward', 'Wall-Fit Wardrobe', 'storage', 0.3, 0.25, Math.max(3, rw - 0.6), 2.0, 0, '#8E7351', 'S', 7.2));
  } else if (preset === 'kitchen_l') {
    extraFurn.push(mkFurn('zx_kl1', 'Kitchen Run S', 'kitchen', 0.2, rh - 2.2, rw - 0.4, 2.0, 0, '#DED8CA', 'N', 2.8));
    extraFurn.push(mkFurn('zx_kl2', 'Kitchen Run E', 'kitchen', rw - 2.2, 0.2, 2.0, Math.max(2, rh - 2.4), 90, '#D4CEBE', 'W', 2.8));
    extraSyms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'kitchen_hob_4')!, room.x + rw * 0.45, room.y + rh - 1.2));
    extraSyms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'kitchen_sink')!, room.x + rw - 1.2, room.y + rh * 0.35, 90));
  } else if (preset === 'kitchen_u') {
    extraFurn.push(mkFurn('zx_ku1', 'U-Kitchen Back', 'kitchen', 0.2, 0.2, rw - 0.4, 2.0, 0, '#DED8CA', 'S', 2.8));
    extraFurn.push(mkFurn('zx_ku2', 'U-Kitchen Left', 'kitchen', 0.2, 2.2, 2.0, Math.max(2, rh - 3.2), 90, '#D4CEBE', 'E', 2.8));
    extraFurn.push(mkFurn('zx_ku3', 'U-Kitchen Right', 'kitchen', rw - 2.2, 2.2, 2.0, Math.max(2, rh - 3.2), 90, '#D4CEBE', 'W', 2.8));
  } else if (preset === 'kitchen_parallel') {
    extraFurn.push(mkFurn('zx_kp1', 'Parallel Run 1', 'kitchen', 0.2, 0.2, rw - 0.4, 2.0, 0, '#DED8CA', 'S', 2.8));
    extraFurn.push(mkFurn('zx_kp2', 'Parallel Run 2', 'kitchen', 0.2, rh - 2.2, rw - 0.4, 2.0, 0, '#D4CEBE', 'N', 2.8));
  } else {
    extraSyms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_wc')!, room.x + 1.5, room.y + 1.5));
    extraSyms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_basin')!, room.x + rw / 2, room.y + 1.2));
    extraSyms.push(createSymbolBlock(SMART_SYMBOL_CATALOG.find((s) => s.kind === 'sanitary_shower')!, room.x + rw - 1.8, room.y + 1.8));
  }

  return {
    label: preset.replace(/_/g, ' '),
    floor: {
      ...floor,
      rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, furniture: [...r.furniture, ...extraFurn] } : r)),
      symbolBlocks: [...(floor.symbolBlocks || []), ...extraSyms],
    },
  };
}

/** Layer-aware DXF entity snippet for Axis Grid, Draft Entities, Hatches & Symbol Blocks */
export function buildCadExtrasDxfSnippet(floor: FloorPlan): string {
  const out: string[] = [];
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number, color = 7) => {
    out.push('0\nLINE\n8\n' + layer + '\n62\n' + color + `\n10\n${x1.toFixed(3)}\n20\n${(-y1).toFixed(3)}\n30\n0\n11\n${x2.toFixed(3)}\n21\n${(-y2).toFixed(3)}\n31\n0`);
  };
  const text = (layer: string, x: number, y: number, h: number, str: string, color = 7) => {
    out.push('0\nTEXT\n8\n' + layer + '\n62\n' + color + `\n10\n${x.toFixed(3)}\n20\n${(-y).toFixed(3)}\n30\n0\n40\n${h.toFixed(2)}\n1\n${str}`);
  };
  const circle = (layer: string, cx: number, cy: number, r: number, color = 7) => {
    out.push('0\nCIRCLE\n8\n' + layer + '\n62\n' + color + `\n10\n${cx.toFixed(3)}\n20\n${(-cy).toFixed(3)}\n30\n0\n40\n${r.toFixed(3)}`);
  };

  if (floor.axisGrid?.enabled) {
    const ext = floor.axisGrid.extensionFt || 4;
    const br = floor.axisGrid.bubbleRadiusFt || 1.3;
    for (const ax of floor.axisGrid.xAxes) {
      line('A-GRID', ax.coordFt, -ext, ax.coordFt, floor.heightFt + ext, 1);
      circle('A-GRID', ax.coordFt, -ext - br, br, 1);
      text('A-GRID', ax.coordFt - br * 0.35, -ext - br * 0.65, br * 0.85, ax.label, 1);
    }
    for (const ay of floor.axisGrid.yAxes) {
      line('A-GRID', -ext, ay.coordFt, floor.widthFt + ext, ay.coordFt, 1);
      circle('A-GRID', -ext - br, ay.coordFt, br, 1);
      text('A-GRID', -ext - br * 1.3, ay.coordFt + br * 0.3, br * 0.85, ay.label, 1);
    }
  }

  for (const d of floor.draftEntities || []) {
    if (d.kind === 'line' && d.points.length >= 2) {
      line(d.layerId, d.points[0].x, d.points[0].y, d.points[1].x, d.points[1].y, 7);
    } else if (d.kind === 'polyline' && d.points.length >= 2) {
      for (let i = 0; i < d.points.length - 1; i++) line(d.layerId, d.points[i].x, d.points[i].y, d.points[i + 1].x, d.points[i + 1].y, 7);
      if (d.closed && d.points.length >= 3) line(d.layerId, d.points[d.points.length - 1].x, d.points[d.points.length - 1].y, d.points[0].x, d.points[0].y, 7);
    } else if (d.kind === 'rect' && d.points.length >= 2) {
      const [a, b] = d.points;
      line(d.layerId, a.x, a.y, b.x, a.y); line(d.layerId, b.x, a.y, b.x, b.y);
      line(d.layerId, b.x, b.y, a.x, b.y); line(d.layerId, a.x, b.y, a.x, a.y);
    } else if (d.kind === 'circle' && d.points[0] && d.radiusFt) {
      circle(d.layerId, d.points[0].x, d.points[0].y, d.radiusFt);
    } else if ((d.kind === 'text' || d.kind === 'datum') && d.points[0] && d.text) {
      text(d.layerId, d.points[0].x, d.points[0].y, d.textHeightFt || 0.8, d.text);
    } else if ((d.kind === 'dim_linear' || d.kind === 'dim_aligned') && d.points.length >= 2) {
      const [a, b] = d.points;
      line('A-DIM', a.x, a.y, b.x, b.y, 2);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      text('A-DIM', (a.x + b.x) / 2, (a.y + b.y) / 2 - 0.5, 0.7, d.dimValueText || `${len.toFixed(1)}'`, 2);
    }
  }

  for (const h of floor.hatches || []) {
    if (h.polygon.length >= 3) {
      for (let i = 0; i < h.polygon.length; i++) {
        const a = h.polygon[i], b = h.polygon[(i + 1) % h.polygon.length];
        line('A-HATCH', a.x, a.y, b.x, b.y, 8);
      }
      text('A-HATCH', h.polygon[0].x + 0.5, h.polygon[0].y + 1.0, 0.55, `HATCH:${h.pattern.toUpperCase()}`, 8);
    }
  }

  for (const s of floor.symbolBlocks || []) {
    circle(s.layerId, s.x, s.y, Math.max(0.4, Math.min(s.widthFt, s.depthFt) * 0.45), 3);
    text(s.layerId, s.x - 0.5, s.y, 0.5, s.label || s.kind.replace(/_/g, ' ').toUpperCase(), 3);
  }

  return out.length > 0 ? out.join('\n') + '\n' : '';
}

/* ============================================================================
 * 6. Next-Level YQArch Super-Macros: AUTOARCH Pipeline, False Ceiling (CE),
 *    and Interactive Multi-Point Polygon Area & Perimeter Math (AA)
 * ========================================================================== */

export function computePolygonAreaSqFt(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Number((Math.abs(sum) * 0.5).toFixed(1));
}

export function computePolygonPerimeterFt(pts: Point2D[]): number {
  if (pts.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    perim += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return Number(perim.toFixed(1));
}

export function generateFalseCeilingLayout(
  floor: FloorPlan,
  roomId: string,
  ceilingHeightLabel = "CH 9'-6\""
): { floor: FloorPlan; lightsPlaced: number } {
  const room = floor.rooms.find((r) => r.id === roomId);
  if (!room) return { floor, lightsPlaced: 0 };

  const stamp = Date.now();
  const inset = Math.min(1.15, room.width * 0.14, room.height * 0.14);
  const coveDraft: CadDraftEntity = {
    id: `ce_cove_${stamp}_${room.id}`,
    kind: 'rect',
    layerId: 'A-DIM',
    lineType: 'dashed',
    color: '#38BDF8',
    lineweightMm: 0.18,
    points: [
      { x: Number((room.x + inset).toFixed(2)), y: Number((room.y + inset).toFixed(2)) },
      { x: Number((room.x + room.width - inset).toFixed(2)), y: Number((room.y + room.height - inset).toFixed(2)) },
    ],
  };

  const downDef = SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_downlight')!;
  const fanDef = SMART_SYMBOL_CATALOG.find((s) => s.kind === 'elec_fan')!;
  const chDef = SMART_SYMBOL_CATALOG.find((s) => s.kind === 'ceiling_height_tag')!;

  const syms: CadSymbolBlockEntity[] = [];
  const cols = room.width >= 14 ? 3 : 2;
  const rows = room.height >= 14 ? 3 : 2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lx = room.x + inset + ((room.width - 2 * inset) * (c + 0.5)) / cols;
      const ly = room.y + inset + ((room.height - 2 * inset) * (r + 0.5)) / rows;
      syms.push(createSymbolBlock(downDef, lx, ly, 0, 'LED'));
    }
  }
  const cx = room.x + room.width / 2;
  const cy = room.y + room.height / 2;
  syms.push(createSymbolBlock(fanDef, cx, cy));
  syms.push(createSymbolBlock(chDef, cx, room.y + inset + 0.9, 0, ceilingHeightLabel));

  const keptDrafts = (floor.draftEntities || []).filter((d) => !d.id.includes(`ce_cove_`) || !d.id.endsWith(`_${room.id}`));
  return {
    lightsPlaced: cols * rows,
    floor: {
      ...floor,
      draftEntities: [...keptDrafts, coveDraft],
      symbolBlocks: [...(floor.symbolBlocks || []), ...syms],
    },
  };
}

export interface AutoArchSummary {
  junctionsHealed: number;
  xAxes: number;
  yAxes: number;
  columnsPlaced: number;
  dimsAdded: number;
  roomsFurnished: number;
  hatchesAdded: number;
}

/** 1-Click Architectural Super-Pipeline: Heal Walls → Axis Grid (BG) → Columns (ZZ) → Auto-Dims (DD) → Furnish Empty Rooms (JJ) → Room-Smart Hatches (TC) */
export function runAutoArchFullPipeline(floor: FloorPlan): {
  floor: FloorPlan;
  summary: AutoArchSummary;
} {
  // 1) Auto-heal double-line walls
  const healed = healDoubleLineWallJunctions(floor.walls || []);
  let working: FloorPlan = { ...floor, walls: healed.walls };

  // 2) Generate Axis Grid (BG)
  const axisGrid = generateAxisGridFromFloor(working, 'auto_detect');
  working = { ...working, axisGrid };

  // 3) Place RCC Columns on intersections (ZZ)
  const colRes = placeColumnsOnAxisGrid(working, { widthIn: 9, depthIn: 15, shape: 'rect' });
  working = colRes.floor;

  // 4) Auto-Dimensions & Room Stamps (DD)
  const dimRes = generateAutoRoomDimensionsAndStamps(working);
  working = dimRes.floor;

  // 5) Quick-Furnish every empty room (JJ)
  let roomsFurnished = 0;
  for (const rm of working.rooms) {
    if (rm.furniture.length === 0) {
      const fRes = quickFurnishRoomMacro(working, rm.id, 'auto');
      working = fRes.floor;
      roomsFurnished += 1;
    }
  }

  // 6) Smart room-appropriate flooring hatches (TC) if none exist for that room yet
  const existingHatches = [...(working.hatches || [])];
  const hatchedRoomIds = new Set(existingHatches.map((h) => h.roomId).filter(Boolean));
  let hatchesAdded = 0;
  for (const rm of working.rooms) {
    if (hatchedRoomIds.has(rm.id)) continue;
    const rt = rm.roomType.toLowerCase();
    const pattern: CadHatchPatternId =
      rt.includes('bath') || rt.includes('toilet') || rt.includes('wc') || rt.includes('kitchen')
        ? 'tile_grid'
        : rt.includes('bed') || rt.includes('study') || rt.includes('office')
          ? 'wood_plank'
          : rt.includes('balcon') || rt.includes('garden') || rt.includes('lawn') || rt.includes('sit')
            ? 'grass'
            : 'stone';
    existingHatches.push(createRoomHatch(rm, pattern, 1, 0));
    hatchesAdded += 1;
  }
  working = { ...working, hatches: existingHatches };

  return {
    floor: working,
    summary: {
      junctionsHealed: healed.junctionsHealed,
      xAxes: axisGrid.xAxes.length,
      yAxes: axisGrid.yAxes.length,
      columnsPlaced: colRes.placedCount,
      dimsAdded: dimRes.addedCount,
      roomsFurnished,
      hatchesAdded,
    },
  };
}
