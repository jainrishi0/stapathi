import { computeStaircaseSpec, tessellateArcWall } from './parametricCadEngine';
import { FloorPlan, VastuProject } from '../types/vastu';

export type BylawPresetId = 'bbmp_blr' | 'dcpr_mum' | 'mpd_del' | 'ghmc_hyd' | 'custom';

export interface BylawPreset {
  id: BylawPresetId;
  label: string;
  city: string;
  maxFar: number;
  maxGroundCoveragePct: number;
  minFrontSetbackFt: number;
  minRearSetbackFt: number;
  minSideSetbackFt: number;
  parkingPerSqFt: number;
}

export const BYLAW_PRESETS: Record<BylawPresetId, BylawPreset> = {
  bbmp_blr: {
    id: 'bbmp_blr',
    label: 'BBMP (Bengaluru)',
    city: 'Bengaluru',
    maxFar: 2.25,
    maxGroundCoveragePct: 60,
    minFrontSetbackFt: 6.5,
    minRearSetbackFt: 5.0,
    minSideSetbackFt: 4.0,
    parkingPerSqFt: 1000,
  },
  dcpr_mum: {
    id: 'dcpr_mum',
    label: 'DCPR 2034 (Mumbai)',
    city: 'Mumbai',
    maxFar: 2.5,
    maxGroundCoveragePct: 50,
    minFrontSetbackFt: 9.8,
    minRearSetbackFt: 6.5,
    minSideSetbackFt: 5.0,
    parkingPerSqFt: 850,
  },
  mpd_del: {
    id: 'mpd_del',
    label: 'MPD 2041 (Delhi)',
    city: 'New Delhi',
    maxFar: 2.0,
    maxGroundCoveragePct: 66,
    minFrontSetbackFt: 9.8,
    minRearSetbackFt: 6.5,
    minSideSetbackFt: 5.0,
    parkingPerSqFt: 950,
  },
  ghmc_hyd: {
    id: 'ghmc_hyd',
    label: 'GHMC (Hyderabad)',
    city: 'Hyderabad',
    maxFar: 2.75,
    maxGroundCoveragePct: 58,
    minFrontSetbackFt: 6.5,
    minRearSetbackFt: 4.5,
    minSideSetbackFt: 4.0,
    parkingPerSqFt: 1000,
  },
  custom: {
    id: 'custom',
    label: 'Custom Municipal Code',
    city: 'Custom',
    maxFar: 2.0,
    maxGroundCoveragePct: 60,
    minFrontSetbackFt: 6.0,
    minRearSetbackFt: 5.0,
    minSideSetbackFt: 4.0,
    parkingPerSqFt: 1000,
  },
};

export interface ComplianceCheckItem {
  id: string;
  metric: string;
  actual: string;
  limit: string;
  status: 'pass' | 'review' | 'fail';
  note: string;
}

export interface MunicipalComplianceReport {
  preset: BylawPreset;
  plotAreaSqFt: number;
  groundFootprintSqFt: number;
  groundCoveragePct: number;
  totalBuiltUpSqFt: number;
  achievedFar: number;
  setbacksFt: { front: number; rear: number; left: number; right: number };
  requiredParkingBays: number;
  rainwaterPitLiters: number;
  checks: ComplianceCheckItem[];
  overallPass: boolean;
}

export function inferPresetFromLocation(location?: string): BylawPresetId {
  const loc = (location || '').toLowerCase();
  if (loc.includes('mumbai') || loc.includes('pune') || loc.includes('thane')) return 'dcpr_mum';
  if (loc.includes('delhi') || loc.includes('noida') || loc.includes('gurgaon')) return 'mpd_del';
  if (loc.includes('hyderabad') || loc.includes('secunderabad')) return 'ghmc_hyd';
  return 'bbmp_blr';
}

export function computeFloorRoomAreaSqFt(floor: FloorPlan): number {
  return (floor.rooms || []).reduce((sum, r) => sum + (r.areaSqFt || r.width * r.height), 0);
}

export function computeMunicipalCompliance(
  project: VastuProject,
  presetOverride?: BylawPreset
): MunicipalComplianceReport {
  const preset = presetOverride || BYLAW_PRESETS[inferPresetFromLocation(project.location)];
  const floors = project.floors || [];
  const gf = floors[0];

  const plotAreaSqFt = Math.max(
    400,
    project.plotAreaSqFt || (gf ? gf.widthFt * gf.heightFt : 1500)
  );
  const gfArea = gf ? computeFloorRoomAreaSqFt(gf) : 0;
  const groundFootprintSqFt = Math.round(gfArea > 0 ? gfArea : plotAreaSqFt * 0.55);
  const groundCoveragePct = Number(((groundFootprintSqFt / plotAreaSqFt) * 100).toFixed(1));

  const sumFloorsArea = floors.reduce((sum, f) => sum + computeFloorRoomAreaSqFt(f), 0);
  const totalBuiltUpSqFt = Math.round(
    sumFloorsArea > 0 ? sumFloorsArea : project.builtUpAreaSqFt || groundFootprintSqFt * Math.max(1, floors.length)
  );
  const achievedFar = Number((totalBuiltUpSqFt / plotAreaSqFt).toFixed(2));

  const front = Number((project.siteData?.setbackFrontFt ?? 6.5).toFixed(1));
  const rear = Number((project.siteData?.setbackRearFt ?? 5.0).toFixed(1));
  const left = Number((project.siteData?.setbackLeftFt ?? 4.0).toFixed(1));
  const right = Number((project.siteData?.setbackRightFt ?? 4.0).toFixed(1));

  const requiredParkingBays = Math.max(1, Math.ceil(totalBuiltUpSqFt / Math.max(400, preset.parkingPerSqFt)));
  // Typical rule-of-thumb: ~2.8L/sq ft catchment tank volume
  const rainwaterPitLiters = Math.round((groundFootprintSqFt * 2.8) / 100) * 100;

  const checks: ComplianceCheckItem[] = [
    {
      id: 'far',
      metric: 'Floor Area Ratio (FAR / FSI)',
      actual: achievedFar.toFixed(2),
      limit: `≤ ${preset.maxFar.toFixed(2)}`,
      status: achievedFar <= preset.maxFar ? 'pass' : achievedFar <= preset.maxFar * 1.1 ? 'review' : 'fail',
      note: achievedFar <= preset.maxFar ? 'Within permissible gross floor area' : 'Consider premium FAR or reducing upper floor footprint',
    },
    {
      id: 'gc',
      metric: 'Ground Coverage',
      actual: `${groundCoveragePct.toFixed(1)}%`,
      limit: `≤ ${preset.maxGroundCoveragePct}%`,
      status:
        groundCoveragePct <= preset.maxGroundCoveragePct
          ? 'pass'
          : groundCoveragePct <= preset.maxGroundCoveragePct + 6
          ? 'review'
          : 'fail',
      note: 'Footprint ratio of Ground Floor relative to Plot Area',
    },
    {
      id: 'sb_front',
      metric: 'Front Setback',
      actual: `${front.toFixed(1)} ft`,
      limit: `≥ ${preset.minFrontSetbackFt.toFixed(1)} ft`,
      status: front >= preset.minFrontSetbackFt ? 'pass' : 'fail',
      note: 'Street-side open margin for light, ventilation & emergency access',
    },
    {
      id: 'sb_rear',
      metric: 'Rear Setback',
      actual: `${rear.toFixed(1)} ft`,
      limit: `≥ ${preset.minRearSetbackFt.toFixed(1)} ft`,
      status: rear >= preset.minRearSetbackFt ? 'pass' : 'review',
      note: 'Backyard open ventilation & utility corridor margin',
    },
    {
      id: 'sb_side',
      metric: 'Side Setbacks (L / R)',
      actual: `${left.toFixed(1)} / ${right.toFixed(1)} ft`,
      limit: `≥ ${preset.minSideSetbackFt.toFixed(1)} ft`,
      status:
        left >= preset.minSideSetbackFt && right >= preset.minSideSetbackFt
          ? 'pass'
          : 'review',
      note: 'Lateral setbacks for cross-ventilation and neighbour daylight',
    },
    {
      id: 'parking',
      metric: 'Mandatory Car Parking',
      actual: `${requiredParkingBays} bay${requiredParkingBays > 1 ? 's' : ''}`,
      limit: `1 per ${preset.parkingPerSqFt} sf`,
      status: 'pass',
      note: 'Allocate within stilt/front setback zone',
    },
    {
      id: 'rwh',
      metric: 'Rainwater Harvesting Recharge',
      actual: `${rainwaterPitLiters.toLocaleString()} L`,
      limit: 'Mandatory',
      status: 'pass',
      note: 'Recommended NE/North percolation pit sized to roof catchment',
    },
  ];

  const overallPass = checks.every((c) => c.status !== 'fail');

  return {
    preset,
    plotAreaSqFt,
    groundFootprintSqFt,
    groundCoveragePct,
    totalBuiltUpSqFt,
    achievedFar,
    setbacksFt: { front, rear, left, right },
    requiredParkingBays,
    rainwaterPitLiters,
    checks,
    overallPass,
  };
}

// ============================================================================
// COSTED CONSTRUCTION BOQ & CONTRACTOR RFQ ESTIMATOR
// ============================================================================

export type FinishTierId = 'economy' | 'standard' | 'premium' | 'bespoke';

export interface BoqRateCard {
  tier: FinishTierId;
  masonryPerSqFt: number;
  rccStructurePerSqFt: number;
  flooringPerSqFt: number;
  paintingPerSqFt: number;
  doorUnitCost: number;
  windowSqFtCost: number;
  archUnitCost: number;
  stairFlightCost: number;
  mepAllowancePerSqFt: number;
}

export const BOQ_RATE_CARDS: Record<FinishTierId, BoqRateCard> = {
  economy: {
    tier: 'economy',
    masonryPerSqFt: 165,
    rccStructurePerSqFt: 540,
    flooringPerSqFt: 95,
    paintingPerSqFt: 32,
    doorUnitCost: 14500,
    windowSqFtCost: 480,
    archUnitCost: 18000,
    stairFlightCost: 135000,
    mepAllowancePerSqFt: 240,
  },
  standard: {
    tier: 'standard',
    masonryPerSqFt: 210,
    rccStructurePerSqFt: 650,
    flooringPerSqFt: 160,
    paintingPerSqFt: 48,
    doorUnitCost: 24000,
    windowSqFtCost: 720,
    archUnitCost: 28000,
    stairFlightCost: 195000,
    mepAllowancePerSqFt: 320,
  },
  premium: {
    tier: 'premium',
    masonryPerSqFt: 265,
    rccStructurePerSqFt: 760,
    flooringPerSqFt: 310,
    paintingPerSqFt: 78,
    doorUnitCost: 42000,
    windowSqFtCost: 1180,
    archUnitCost: 48000,
    stairFlightCost: 310000,
    mepAllowancePerSqFt: 450,
  },
  bespoke: {
    tier: 'bespoke',
    masonryPerSqFt: 340,
    rccStructurePerSqFt: 920,
    flooringPerSqFt: 560,
    paintingPerSqFt: 135,
    doorUnitCost: 78000,
    windowSqFtCost: 1750,
    archUnitCost: 85000,
    stairFlightCost: 490000,
    mepAllowancePerSqFt: 620,
  },
};

export interface CostedBoqLineItem {
  code: string;
  category: 'Structure' | 'Masonry' | 'Openings' | 'Finishes' | 'Vertical' | 'MEP';
  item: string;
  quantity: number;
  unit: string;
  unitRateInr: number;
  amountInr: number;
}

export interface CostedBoqReport {
  tier: FinishTierId;
  builtUpAreaSqFt: number;
  lines: CostedBoqLineItem[];
  subtotalInr: number;
  contingencyPct: number;
  contingencyInr: number;
  grandTotalInr: number;
  costPerSqFtInr: number;
}

export function computeCostedConstructionBoq(
  project: VastuProject,
  tier: FinishTierId = 'standard',
  customRates?: Partial<BoqRateCard>,
  contingencyPct = 8
): CostedBoqReport {
  const rates: BoqRateCard = { ...BOQ_RATE_CARDS[tier], ...(customRates || {}) };
  const floors = project.floors || [];

  const sumArea = floors.reduce((s, f) => s + computeFloorRoomAreaSqFt(f), 0);
  const builtUpAreaSqFt = Math.max(
    400,
    Math.round(sumArea > 0 ? sumArea : project.builtUpAreaSqFt || 1800)
  );

  // Measure real wall length (straight + curved)
  let totalWallLenFt = 0;
  let doorCount = 0;
  let windowAreaSqFt = 0;
  let archCount = 0;
  let stairCount = 0;
  let columnCount = 0;

  for (const fl of floors) {
    for (const r of fl.rooms || []) {
      totalWallLenFt += 2 * (r.width + r.height) * 0.65; // shared wall factor
      for (const op of r.openings || []) {
        if (op.leafStyle === 'arch') {
          archCount += 1;
        } else if (op.kind === 'door') {
          doorCount += 1;
        } else {
          windowAreaSqFt += (op.widthFt || 4) * (op.heightFt || 4.5);
        }
      }
    }
    for (const w of fl.walls || []) {
      if (w.arcMid) {
        totalWallLenFt += tessellateArcWall(w, 12).lengthFt;
      } else {
        totalWallLenFt += Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      }
    }
    columnCount += (fl.columns || []).length;
    stairCount += (fl.staircases || []).length || (fl.rooms || []).filter((r) => r.roomType === 'staircase').length;
    for (const st of fl.staircases || []) {
      // ensure stair spec computes cleanly
      computeStaircaseSpec(st);
    }
  }

  const wallElevSqFt = Math.round(totalWallLenFt * 10); // 10 ft storey height
  const paintAreaSqFt = Math.round(wallElevSqFt * 1.9 + builtUpAreaSqFt * 0.9); // walls both sides + ceiling
  const effectiveDoors = Math.max(4, doorCount);
  const effectiveWinSqFt = Math.round(Math.max(builtUpAreaSqFt * 0.12, windowAreaSqFt));
  const effectiveStairs = Math.max(floors.length > 1 ? floors.length - 1 : 0, stairCount);

  const lines: CostedBoqLineItem[] = [
    {
      code: 'STR-01',
      category: 'Structure',
      item: `RCC Substructure, Slabs & ${columnCount || Math.ceil(builtUpAreaSqFt / 180)} Columns`,
      quantity: builtUpAreaSqFt,
      unit: 'sq ft',
      unitRateInr: rates.rccStructurePerSqFt,
      amountInr: Math.round(builtUpAreaSqFt * rates.rccStructurePerSqFt),
    },
    {
      code: 'MAS-01',
      category: 'Masonry',
      item: 'AAC Block / Brick Masonry & Internal Plastering',
      quantity: wallElevSqFt,
      unit: 'sq ft',
      unitRateInr: rates.masonryPerSqFt,
      amountInr: Math.round(wallElevSqFt * rates.masonryPerSqFt),
    },
    {
      code: 'OPN-01',
      category: 'Openings',
      item: 'Flush / Teak Frame Doors & Hardware',
      quantity: effectiveDoors,
      unit: 'nos',
      unitRateInr: rates.doorUnitCost,
      amountInr: Math.round(effectiveDoors * rates.doorUnitCost),
    },
    {
      code: 'OPN-02',
      category: 'Openings',
      item: 'UPVC / Aluminium Glazed Windows & Grills',
      quantity: effectiveWinSqFt,
      unit: 'sq ft',
      unitRateInr: rates.windowSqFtCost,
      amountInr: Math.round(effectiveWinSqFt * rates.windowSqFtCost),
    },
  ];

  if (archCount > 0) {
    lines.push({
      code: 'OPN-03',
      category: 'Openings',
      item: 'Feature Arch Openings & Trim Detailing',
      quantity: archCount,
      unit: 'nos',
      unitRateInr: rates.archUnitCost,
      amountInr: Math.round(archCount * rates.archUnitCost),
    });
  }

  lines.push(
    {
      code: 'FIN-01',
      category: 'Finishes',
      item: 'Flooring, Skirting & Wet-Area Dado Tiling',
      quantity: builtUpAreaSqFt,
      unit: 'sq ft',
      unitRateInr: rates.flooringPerSqFt,
      amountInr: Math.round(builtUpAreaSqFt * rates.flooringPerSqFt),
    },
    {
      code: 'FIN-02',
      category: 'Finishes',
      item: 'Internal & Exterior Acrylic Emulsion Painting',
      quantity: paintAreaSqFt,
      unit: 'sq ft',
      unitRateInr: rates.paintingPerSqFt,
      amountInr: Math.round(paintAreaSqFt * rates.paintingPerSqFt),
    }
  );

  if (effectiveStairs > 0) {
    lines.push({
      code: 'VRT-01',
      category: 'Vertical',
      item: 'RCC Staircase Flight, Stone Treads & Handrail',
      quantity: effectiveStairs,
      unit: 'flight',
      unitRateInr: rates.stairFlightCost,
      amountInr: Math.round(effectiveStairs * rates.stairFlightCost),
    });
  }

  lines.push({
    code: 'MEP-01',
    category: 'MEP',
    item: 'Concealed Electrical, Plumbing, Sanitary & HVAC Rough-in',
    quantity: builtUpAreaSqFt,
    unit: 'sq ft',
    unitRateInr: rates.mepAllowancePerSqFt,
    amountInr: Math.round(builtUpAreaSqFt * rates.mepAllowancePerSqFt),
  });

  // Live sync from YQArch Smart Symbol Blocks (sanitary, kitchen, electrical) & Hatch flooring regions
  let sanitarySymCount = 0;
  let electricalSymCount = 0;
  let hatchFloorSqFt = 0;
  for (const fl of floors) {
    for (const s of fl.symbolBlocks || []) {
      if (s.category === 'sanitary' || s.category === 'kitchen') sanitarySymCount += 1;
      if (s.category === 'electrical') electricalSymCount += 1;
    }
    for (const h of fl.hatches || []) {
      if (['tile_grid', 'wood_plank', 'stone', 'grass'].includes(h.pattern) && h.polygon.length >= 3) {
        let sum = 0;
        for (let i = 0; i < h.polygon.length; i++) {
          const a = h.polygon[i], b = h.polygon[(i + 1) % h.polygon.length];
          sum += a.x * b.y - b.x * a.y;
        }
        hatchFloorSqFt += Math.abs(sum) / 2;
      }
    }
  }
  if (sanitarySymCount > 0) {
    lines.push({
      code: 'YQ-PLM',
      category: 'MEP',
      item: 'YQArch Sanitary & Kitchen Fixture Supply/Install (WC, Basin, Shower, Sink)',
      quantity: sanitarySymCount,
      unit: 'nos',
      unitRateInr: Math.round(rates.doorUnitCost * 0.48),
      amountInr: Math.round(sanitarySymCount * rates.doorUnitCost * 0.48),
    });
  }
  if (electricalSymCount > 0) {
    lines.push({
      code: 'YQ-ELC',
      category: 'MEP',
      item: 'YQArch Electrical Points, Fixtures, Fans & AC Outlets',
      quantity: electricalSymCount,
      unit: 'pts',
      unitRateInr: 1850,
      amountInr: Math.round(electricalSymCount * 1850),
    });
  }
  if (hatchFloorSqFt > 10) {
    const qtyWastage = Math.round(hatchFloorSqFt * 1.08);
    lines.push({
      code: 'YQ-FIN',
      category: 'Finishes',
      item: 'Hatched Finish Allowance (incl. +8% Tile/Wood/Stone Wastage)',
      quantity: qtyWastage,
      unit: 'sq ft',
      unitRateInr: Math.round(rates.flooringPerSqFt * 0.25),
      amountInr: Math.round(qtyWastage * rates.flooringPerSqFt * 0.25),
    });
  }

  const subtotalInr = lines.reduce((s, l) => s + l.amountInr, 0);
  const contingencyInr = Math.round(subtotalInr * (contingencyPct / 100));
  const grandTotalInr = subtotalInr + contingencyInr;

  return {
    tier,
    builtUpAreaSqFt,
    lines,
    subtotalInr,
    contingencyPct,
    contingencyInr,
    grandTotalInr,
    costPerSqFtInr: Math.round(grandTotalInr / builtUpAreaSqFt),
  };
}

export function formatInrCompact(amount: number): string {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function exportCostedBoqCsv(projectName: string, boq: CostedBoqReport): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows: string[] = [
    ['STHAPATI CONTRACTOR RFQ & COSTED BOQ', projectName, `Tier: ${boq.tier.toUpperCase()}`].map(esc).join(','),
    ['Code', 'Category', 'Description', 'Quantity', 'Unit', 'Unit Rate (INR)', 'Amount (INR)', 'Contractor Quote (INR)'].map(esc).join(','),
  ];
  for (const l of boq.lines) {
    rows.push([l.code, l.category, l.item, l.quantity, l.unit, l.unitRateInr, l.amountInr, ''].map(esc).join(','));
  }
  rows.push(['', '', 'Subtotal', '', '', '', boq.subtotalInr, ''].map(esc).join(','));
  rows.push(['', '', `Contingency (${boq.contingencyPct}%)`, '', '', '', boq.contingencyInr, ''].map(esc).join(','));
  rows.push(['', '', 'GRAND TOTAL ESTIMATE', '', '', '', boq.grandTotalInr, ''].map(esc).join(','));
  rows.push(['', '', 'Cost per sq ft', boq.builtUpAreaSqFt, 'sq ft', boq.costPerSqFtInr, '', ''].map(esc).join(','));
  return rows.join('\n');
}
