import {
  DIRECTION_16_ZONES,
  ENTRANCE_32_PADAS,
  FURNITURE_LIBRARY,
  getDirection16Info,
  PLANT_DATABASE,
  ROOM_RULES,
  VASTU_SCHOOLS,
} from '../data/vastuKnowledge';
import {
  Direction8,
  ElementType,
  FloorPlan,
  FurnitureBlock,
  ProjectAnalysisReport,
  PropertyCategory,
  RemedyOption,
  RoomAnalysisResult,
  RoomEntity,
  SeverityLevel,
  VastuConcern,
  VastuProject,
} from '../types/vastu';
import { getBrahmasthanBox, getFloorBounds, getRoomSpatialZone } from './geometryEngine';
import {
  auditFloorFurniture,
  auditRoomFurniture,
  generateTrueNorthFurnitureVariants,
} from './furnitureAuditEngine';

function clamp(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Generates three mandatory, constraint-aware Vastu remedies (Minimal, Moderate, Comprehensive) for any identified concern.
 */
export function buildThreeOptionRemedies(params: {
  targetName: string;
  roomType: string;
  actualZone: string;
  idealZones: Direction8[];
  constraints: string[];
  schoolName: string;
  sourceRef: string;
}): [RemedyOption, RemedyOption, RemedyOption] {
  const { targetName, roomType, actualZone, idealZones, constraints, schoolName, sourceRef } = params;
  const idealStr = idealZones.join(' / ');
  const hasNoWallConstraint = constraints.some((c) => /wall|demoli|move|structur|rent|cannot/i.test(c));

  const isKitchen = roomType === 'kitchen' || roomType === 'commercial_kitchen';
  const isToilet = roomType === 'bathroom';
  const isMaster = roomType === 'master_bedroom' || roomType === 'director_cabin';
  const isPooja = roomType === 'pooja_room';

  const opt1: RemedyOption = {
    tier: 1,
    tierLabel: 'Minimal Intervention',
    title: isKitchen
      ? `Elemental Counter Balancing & Cooking Orientation in ${targetName}`
      : isToilet
        ? `Sanitary Elemental Containment & Ventilation Upgrade in ${targetName}`
        : `Zero-Demolition Orientation, Colour & Lighting Calibration for ${targetName}`,
    description: isKitchen
      ? `Keep the existing kitchen footprint in ${actualZone}; introduce an Earth/Fire-balancing honed yellow Jaisalmer/travertine stone slab beneath the hob, shift primary prep so the cook faces East where countertop depth permits, and recalibrate wall tones to warm ivory-ochre.`
      : isToilet
        ? `Maintain existing plumbing in ${actualZone}; install a continuous brushed-brass threshold strip, upgrade continuous silent exhaust ventilation (≥10 ACH), keep WC lid closed, and shift wall finishes to light neutral limestone tones aligned with ${actualZone}.`
        : isMaster
          ? `Reposition bed/executive desk so headboard or seating backs firmly onto the South or West solid wall, introduce warm sandstone/travertine earth finishes, and remove mirrors directly facing the sleeping/work axis.`
          : `Realign furniture axes, introduce zone-compatible mineral wall colours (${actualZone} balance), add 3000K layered lighting, and remove clutter from the ${actualZone} perimeter without altering walls.`,
    reasoning: `Balances elemental dissonance between ${targetName} and the ${actualZone} directional zone while preserving existing masonry and plumbing.`,
    directionalRelevance: `Harmonizes ${actualZone} elemental load toward ${idealStr} functional intent under ${schoolName}.`,
    steps: [
      `Confirm true north axis and mark ${actualZone} boundary inside ${targetName}.`,
      isKitchen
        ? 'Place a honed 18mm Jaisalmer or warm neutral granite pad beneath the cooktop and keep water sink visually buffered by a low stone splash divider.'
        : isToilet
          ? 'Install a flush 6mm brushed brass or copper floor divider strip across the bathroom threshold and seal floor drain traps.'
          : 'Reorient primary anchor furniture along the South/West wall so primary facing looks North or East.',
      'Apply breathable matte mineral paint matched to the zone palette and upgrade glare-free daylight/task lighting.',
    ],
    costCategory: 'Low',
    difficulty: 'Easy',
    constructionRequired: false,
    advantages: [
      'Zero structural demolition or plumbing disruption',
      'Executable within 2–5 days in occupied or rented spaces',
      'Fully compliant with structural and building safety codes',
    ],
    limitations: [
      `Does not physically move ${targetName} into its ideal ${idealStr} sector`,
      'Partial directional correction compared to spatial relocation',
    ],
    expectedScoreGain: 5,
    classification: isKitchen || isToilet ? 'Contemporary Interpretation' : 'Practical Design Recommendation',
    sourceRef: `${schoolName} · ${sourceRef}`,
    isRecommended: hasNoWallConstraint,
  };

  const opt2: RemedyOption = {
    tier: 2,
    tierLabel: 'Moderate Intervention',
    title: isKitchen
      ? `Countertop Reconfiguration & Appliance Zoning in ${targetName}`
      : isToilet
        ? `Fixture Re-Axis, Dry/Wet Partitioning & Door Shift in ${targetName}`
        : `Interior Joinery, Partition Re-Zoning & Threshold Refinement for ${targetName}`,
    description: isKitchen
      ? `Rework modular cabinetry inside ${targetName} to move the hob onto the Southeast internal quadrant of the room facing East, relocate the sink to the Northeast corner of the room (minimum 900mm separation), and shift tall refrigerator/pantry mass to the South-West wall.`
      : isToilet
        ? `Retain the main vertical soil stack while re-orienting the WC pan onto a strict North–South seating axis, separating the wet shower enclosure with clear frosted glass, and shifting the bathroom entry door away from direct kitchen/pooja sightlines.`
        : isPooja
          ? `Craft a dedicated acoustic-screened timber and honed-marble meditation niche aligned toward the East/Northeast edge of the living zone, freeing ${actualZone} for a better-matched function.`
          : `Modify non-load-bearing interior joinery, reposition the room entry door into the auspicious wall quadrant (N/E side), and add full-height acoustic/thermal wardrobe massing along the South/West wall.`,
    reasoning: `Applies the "room-within-a-room" Vastu micro-zoning method when structural walls cannot relocate, achieving strong functional and ergonomic gains.`,
    directionalRelevance: `Optimizes internal ${idealStr} micro-quadrants inside the existing ${actualZone} room envelope.`,
    steps: [
      'Verify non-load-bearing partitions and concealed electrical/plumbing routes before cabinetry work.',
      isKitchen
        ? 'Re-layout L-shaped or parallel countertop to place cooking burner on SE internal edge facing East and sink on NE edge.'
        : 'Re-position non-structural door swing, cabinetry mass, and interior partition screen.',
      'Re-finish floor and wall surfaces with zone-harmonized natural stone, timber, and indirect architectural lighting.',
    ],
    costCategory: 'Medium',
    difficulty: 'Moderate',
    constructionRequired: true,
    advantages: [
      'Substantially improves both Vastu micro-zoning and daily ergonomics',
      'Preserves primary structural columns, exterior facades, and wet risers',
      'Strong long-term resale and architectural quality uplift',
    ],
    limitations: [
      'Requires 2–4 weeks of interior carpentry/plumbing retrofit',
      'Moderate capital expenditure for millwork and stone work',
    ],
    expectedScoreGain: 9,
    classification: 'Practical Design Recommendation',
    sourceRef: `${schoolName} · Interior Architecture Standards`,
    isRecommended: !hasNoWallConstraint,
  };

  const opt3: RemedyOption = {
    tier: 3,
    tierLabel: 'Comprehensive Intervention',
    title: `Architectural Re-Planning: Relocate ${targetName} to ${idealStr}`,
    description: `Execute an architectural space swap relocating ${targetName} into its canonically ideal ${idealStr} directional sector, reassigning the current ${actualZone} footprint to a naturally compatible space (e.g., ${
      getDirection16Info(actualZone as never).idealSpaces.slice(0, 2).join(' or ')
    }). Re-route MEP services, ventilation shafts, and furniture layouts in compliance with structural and municipal building codes.`,
    reasoning: `Resolves the root directional mismatch at the architectural plan level rather than compensating via surface treatments.`,
    directionalRelevance: `Aligns macro-plan zoning directly with ${idealStr} as prescribed in ${sourceRef}.`,
    steps: [
      'Engage a licensed structural engineer to verify slab load capacity, column grids, and wet-area waterproofing before wall changes.',
      `Reassign room functions between ${actualZone} and ${idealStr} zones on architectural working drawings.`,
      'Reroute plumbing/drainage with positive slope, dedicated exhaust, and updated electrical circuit schedules.',
      'Re-run Sthapati spatial analysis and update dimensioned CAD furniture layouts.',
    ],
    costCategory: 'High',
    difficulty: 'Complex',
    constructionRequired: true,
    advantages: [
      'Achieves full canonical Vastu alignment across the primary floor plan',
      'Resolves root thermal, daylight, and circulation inefficiencies permanently',
    ],
    limitations: [
      'Highest construction cost and timeline (6–10 weeks)',
      'May be infeasible in high-rise apartments with fixed concrete plumbing shafts',
      'Requires municipal/structural approval where walls or wet zones shift',
    ],
    expectedScoreGain: 14,
    classification: 'Traditional Prescription',
    sourceRef: `${sourceRef} · Classical Spatial Canon`,
    isRecommended: false,
  };

  return [opt1, opt2, opt3];
}

/**
 * Deterministic 3-Alternative Ergonomic & Vastu Furniture Layout Generator for a Room.
 * Calibrated to True North (`northAngleDeg`), respects 3 ft door swing clearance and avoids overlaps.
 */
export function generateThreeFurnitureVariants(
  room: RoomEntity,
  northAngleDeg: number
): Record<'vastu_priority' | 'balanced' | 'max_function', FurnitureBlock[]> {
  return generateTrueNorthFurnitureVariants(room, northAngleDeg);
}

/**
 * Deterministic 7-Stage Vastu Analysis Engine.
 * Evaluates Site, Building, Multi-Floor relations, Room-by-Room 20-point analysis,
 * Furniture clearances, Element balance, Colour alignment, and Landscape botany.
 */
export function runCompleteVastuAnalysis(project: VastuProject): ProjectAnalysisReport {
  const school = VASTU_SCHOOLS[project.vastuSchool] || VASTU_SCHOOLS.traditional_vastu_shastra;
  const concerns: VastuConcern[] = [];
  const missingInformation: string[] = [];
  const multiFloorInsights: string[] = [];

  if (!project.northConfirmed) {
    missingInformation.push(
      'True North orientation has not been locked/confirmed by the user. Verify compass bearing in Drawing Studio before finalizing recommendations.'
    );
  }

  // ---- STAGE 1: SITE ANALYSIS ----
  let siteScore = 92;
  const site = project.siteData;
  if (site.plotShape === 'corner_cut_ne' || site.plotShape === 'irregular') {
    siteScore -= 18;
    concerns.push({
      id: 'site_plot_shape',
      scope: 'site',
      targetId: 'site',
      targetName: 'Site Plot Geometry',
      actualZone: site.plotShape === 'corner_cut_ne' ? 'NE' : 'CENTER',
      idealZones: ['N', 'NE', 'E'],
      severity: 'critical',
      title: site.plotShape === 'corner_cut_ne' ? 'Northeast Plot Corner Cut / Missing Sector' : 'Irregular Plot Geometry',
      explanation:
        'Classical Vastu texts (Mayamata & Manasara) favor orthogonal rectangular or square footprints; a missing Northeast corner disrupts morning solar openness and balanced spatial geometry.',
      traditionalPrinciple: 'Rectangular or square site geometry preserves orthogonal Vastu Pada symmetry.',
      architecturalNote: 'Regularize the internal habitable building envelope into a clean rectangle using setbacks and landscaped buffer zones.',
      schoolSource: `${school.name} · Mayamata Ch. 3`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 93,
      options: buildThreeOptionRemedies({
        targetName: 'Site Plot Boundary',
        roomType: 'courtyard',
        actualZone: 'NE',
        idealZones: ['N', 'NE', 'E'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Mayamata Ch. 3',
      }),
    });
  }

  const gatePadaObj = ENTRANCE_32_PADAS.find((p) => site.mainGatePada.startsWith(p.code));
  if (gatePadaObj && gatePadaObj.rating === 'avoid') {
    siteScore -= 14;
    concerns.push({
      id: 'site_main_gate',
      scope: 'site',
      targetId: 'site',
      targetName: `Main Gate (${site.mainGatePada})`,
      actualZone: site.mainGateDirection,
      idealZones: ['N', 'NE', 'E'],
      severity: 'moderate',
      title: `Main Gate Positioned in Discouraged Pada (${site.mainGatePada})`,
      explanation: gatePadaObj.note,
      traditionalPrinciple: '32-Pada perimeter threshold classification prefers N3–N5, E3–E4, S3–S4, or W3–W5.',
      architecturalNote: 'Align vehicular and pedestrian entry sightlines safely with road geometry and municipal driveway permits.',
      schoolSource: `${school.name} · Brihat Samhita Ch. 53`,
      consensusLevel: school.uses32Entrances ? 'Widely Accepted' : 'School-Specific',
      confidencePercent: 88,
      options: buildThreeOptionRemedies({
        targetName: `Main Gate (${site.mainGatePada})`,
        roomType: 'main_entrance',
        actualZone: site.mainGateDirection,
        idealZones: ['N', 'NE', 'E'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Brihat Samhita Ch. 53',
      }),
    });
  }

  if (site.slopeDirection === 'SW' || site.slopeDirection === 'S' || site.slopeDirection === 'W') {
    siteScore -= 12;
    concerns.push({
      id: 'site_slope',
      scope: 'site',
      targetId: 'site',
      targetName: 'Site Grading & Stormwater Slope',
      actualZone: site.slopeDirection,
      idealZones: ['NE', 'N', 'E'],
      severity: 'moderate',
      title: `Site Drainage Sloping Toward ${site.slopeDirection}`,
      explanation: `Terrain sloping toward ${site.slopeDirection} runs counter to the traditional Northeast/North stormwater flow and creates low massing on the Southwest edge.`,
      traditionalPrinciple: 'Plinth and stormwater runoff should descend gently from South-West toward North-East.',
      architecturalNote: 'Ensure civil stormwater drainage complies with municipal invert levels and avoids waterlogging near foundations.',
      schoolSource: `${school.name} · Mayamata Ch. 4`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 86,
      options: buildThreeOptionRemedies({
        targetName: 'Site Grading & Drainage',
        roomType: 'courtyard',
        actualZone: site.slopeDirection,
        idealZones: ['NE', 'N', 'E'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Mayamata Ch. 4',
      }),
    });
  }

  if (site.septicTankZone === 'NE' || site.septicTankZone === 'SW' || site.septicTankZone === 'SE') {
    siteScore -= 16;
    concerns.push({
      id: 'site_septic',
      scope: 'site',
      targetId: 'site',
      targetName: 'Septic / Waste Tank',
      actualZone: site.septicTankZone,
      idealZones: ['NW', 'W'],
      severity: site.septicTankZone === 'NE' ? 'critical' : 'moderate',
      title: `Septic / Waste Containment Located in ${site.septicTankZone}`,
      explanation: `Placing waste disposal in ${site.septicTankZone} conflicts with the purity/water role of NE or earth stability of SW.`,
      traditionalPrinciple: 'Sanitary septic and waste pits belong in West-Northwest (WNW) or Northwest.',
      architecturalNote: 'Maintain minimum 15m separation from potable borewells per sanitary engineering code.',
      schoolSource: `${school.name} · Modern Site Vastu`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 91,
      options: buildThreeOptionRemedies({
        targetName: 'Septic Tank',
        roomType: 'bathroom',
        actualZone: site.septicTankZone,
        idealZones: ['NW', 'W'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Modern Site Vastu',
      }),
    });
  }

  if (site.borewellZone === 'SW' || site.borewellZone === 'SE') {
    siteScore -= 14;
    concerns.push({
      id: 'site_borewell',
      scope: 'site',
      targetId: 'site',
      targetName: 'Borewell / Underground Water',
      actualZone: site.borewellZone,
      idealZones: ['NE', 'N', 'E'],
      severity: 'critical',
      title: `Subterranean Water Source in ${site.borewellZone} Zone`,
      explanation: `Excavating deep underground water in ${site.borewellZone} introduces Water element dissonance in the Earth (SW) or Fire (SE) sector.`,
      traditionalPrinciple: 'Underground water storage and borewells align with North-Northeast and East-Northeast.',
      architecturalNote: 'Balance hydrogeological yield surveys with directional siting.',
      schoolSource: `${school.name} · Vishwakarma Prakash`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 92,
      options: buildThreeOptionRemedies({
        targetName: 'Borewell / Underground Sump',
        roomType: 'courtyard',
        actualZone: site.borewellZone,
        idealZones: ['NE', 'N', 'E'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Vishwakarma Prakash',
      }),
    });
  }

  // ---- STAGE 2: BUILDING & MULTI-FLOOR ANALYSIS ----
  let buildingScore = 90;
  const bldg = project.buildingData;
  if (bldg.staircaseDirection === 'NE' || bldg.staircaseDirection === 'CENTER') {
    buildingScore -= 18;
    concerns.push({
      id: 'bldg_staircase',
      scope: 'building',
      targetId: 'building',
      targetName: 'Primary Vertical Staircase',
      actualZone: bldg.staircaseDirection,
      idealZones: ['S', 'SW', 'W'],
      severity: 'critical',
      title: `Heavy Staircase Mass in ${bldg.staircaseDirection}`,
      explanation: `A vertical stairwell core in ${bldg.staircaseDirection} loads the lightest directional sector and obstructs morning zenithal openness across stacked floors.`,
      traditionalPrinciple: 'Vertical circulation cores anchor South, Southwest, or West with clockwise ascent.',
      architecturalNote: 'Do not alter structural stair flights or fire-egress width without a licensed structural engineer.',
      schoolSource: `${school.name} · Multi-Storey Vastu`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 94,
      options: buildThreeOptionRemedies({
        targetName: 'Staircase Core',
        roomType: 'staircase',
        actualZone: bldg.staircaseDirection,
        idealZones: ['S', 'SW', 'W'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Mayamata · Multi-Storey Vastu',
      }),
    });
  }

  if (bldg.staircaseRotation === 'anticlockwise') {
    buildingScore -= 6;
  }

  if (site.overheadTankZone === 'NE' || site.overheadTankZone === 'SE') {
    buildingScore -= 12;
    concerns.push({
      id: 'bldg_overhead_tank',
      scope: 'building',
      targetId: 'building',
      targetName: 'Terrace Overhead Water Tank',
      actualZone: site.overheadTankZone,
      idealZones: ['SW', 'W'],
      severity: 'moderate',
      title: `Overhead Water Tank Loading ${site.overheadTankZone}`,
      explanation: `Elevated dead-load water mass belongs on the Southwest or West structural grid rather than ${site.overheadTankZone}.`,
      traditionalPrinciple: 'High structural massing anchors the Southwest Earth quadrant.',
      architecturalNote: 'Relocating a roof tank requires verifying supporting column/beam load capacity.',
      schoolSource: `${school.name} · Multi-Storey Vastu`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 90,
      options: buildThreeOptionRemedies({
        targetName: 'Overhead Water Tank',
        roomType: 'store_utility',
        actualZone: site.overheadTankZone,
        idealZones: ['SW', 'W'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'Multi-Storey Vastu',
      }),
    });
  }

  if (bldg.electricalPanelZone === 'NE' || bldg.electricalPanelZone === 'CENTER') {
    buildingScore -= 10;
    concerns.push({
      id: 'bldg_electrical_panel',
      scope: 'building',
      targetId: 'building',
      targetName: 'Main Electrical Panel / Transformer',
      actualZone: bldg.electricalPanelZone,
      idealZones: ['SE', 'NW'],
      severity: 'moderate',
      title: `Electrical Load Concentrated in ${bldg.electricalPanelZone}`,
      explanation: `High-voltage distribution panels and heat-generating electrical switchgear belong in Agneya (SE) rather than ${bldg.electricalPanelZone}.`,
      traditionalPrinciple: 'Thermal and electrical equipment harmonizes with the Southeast Fire element.',
      architecturalNote: 'If relocating the main meter board is restricted by utility service entry, enclose it in a fire-rated, ventilated neutral cabinet.',
      schoolSource: `${school.name} · MEP Vastu`,
      consensusLevel: 'Widely Accepted',
      confidencePercent: 89,
      options: buildThreeOptionRemedies({
        targetName: 'Electrical Distribution Panel',
        roomType: 'server_electrical',
        actualZone: bldg.electricalPanelZone,
        idealZones: ['SE', 'NW'],
        constraints: project.constraints,
        schoolName: school.name,
        sourceRef: 'MEP Vastu Standards',
      }),
    });
  }

  if (bldg.roofSlopeDirection === 'SW' || bldg.roofSlopeDirection === 'S') {
    buildingScore -= 8;
  } else if (['N', 'NE', 'E'].includes(bldg.roofSlopeDirection)) {
    buildingScore = Math.min(98, buildingScore + 2);
  }

  if (bldg.compoundWallHeavierOn === 'N_E') {
    buildingScore -= 7;
  } else if (bldg.compoundWallHeavierOn === 'S_W') {
    buildingScore = Math.min(98, buildingScore + 2);
  }

  if (!bldg.brahmasthanOpen) {
    buildingScore -= 8;
  }

  if (bldg.balconyDirections && bldg.balconyDirections.length > 0) {
    const hasAuspiciousBalcony = bldg.balconyDirections.some((d) => ['N', 'NE', 'E'].includes(d));
    const onlySwBalcony = bldg.balconyDirections.every((d) => d === 'SW');
    if (onlySwBalcony) {
      buildingScore -= 6;
    } else if (hasAuspiciousBalcony) {
      buildingScore = Math.min(98, buildingScore + 2);
    }
  }

  // ---- STAGE 3 & 4: ROOM-BY-ROOM & FURNITURE ANALYSIS ----
  const roomAnalyses: RoomAnalysisResult[] = [];
  const dirScoreBuckets: Record<Direction8, number[]> = {
    N: [], NE: [], E: [], SE: [], S: [], SW: [], W: [], NW: [], CENTER: [],
  };
  const elementTotals: Record<ElementType, number[]> = {
    Water: [], Air: [], Fire: [], Earth: [], Space: [],
  };

  let brahmaClearTotal = 100;
  const brahmaOverlappingRooms: string[] = [];
  let furnitureScoreSum = 0;
  let furnitureRoomCount = 0;
  let colourScoreSum = 0;

  for (const floor of project.floors) {
    const bounds = getFloorBounds(floor);

    for (const room of floor.rooms) {
      const spatial = getRoomSpatialZone(room, bounds, project.northAngleDeg);
      const rule = ROOM_RULES[room.roomType] || ROOM_RULES.living_room;
      const zoneInfo = getDirection16Info(spatial.direction16);

      let roomScore = 92;
      let status: SeverityLevel = 'optimal';
      const roomConcerns: VastuConcern[] = [];

      const isIdeal = rule.idealZones.includes(spatial.direction8);
      const isAcceptable = rule.acceptableZones.includes(spatial.direction8);
      const isAvoid = rule.avoidZones.includes(spatial.direction8);

      if (isAvoid) {
        const penalty =
          (room.roomType === 'kitchen' && (spatial.direction8 === 'NE' || spatial.direction8 === 'SW')) ||
          (room.roomType === 'bathroom' && (spatial.direction8 === 'NE' || spatial.direction8 === 'CENTER')) ||
          (room.roomType === 'pooja_room' && (spatial.direction8 === 'SW' || spatial.direction8 === 'SE'))
            ? 38
            : 28;
        roomScore -= penalty;
        status = penalty >= 34 ? 'critical' : 'moderate';

        const c: VastuConcern = {
          id: `room_${floor.id}_${room.id}_zone`,
          scope: 'room',
          targetId: room.id,
          targetName: `${room.name} (${floor.label})`,
          actualZone: spatial.direction16,
          idealZones: rule.idealZones,
          severity: status,
          title: `${room.name} Located in ${spatial.direction16} (${zoneInfo.name})`,
          explanation: `${rule.label} is traditionally associated with ${rule.element} energy and performs best in ${rule.idealZones.join(' / ')}. Its current placement in ${spatial.direction16} (${zoneInfo.element} sector) introduces an elemental and functional conflict.`,
          traditionalPrinciple: `${rule.label} is prescribed in ${rule.idealZones.join(', ')} (${rule.sourceRef}).`,
          architecturalNote: `${rule.idealOrientation} Preserve structural integrity and building-code ventilation when applying remedies.`,
          schoolSource: `${school.name} · ${rule.sourceRef}`,
          consensusLevel: rule.consensus,
          confidencePercent: project.northConfirmed ? 94 : 74,
          options: buildThreeOptionRemedies({
            targetName: room.name,
            roomType: room.roomType,
            actualZone: spatial.direction16,
            idealZones: rule.idealZones,
            constraints: project.constraints,
            schoolName: school.name,
            sourceRef: rule.sourceRef,
          }),
        };
        roomConcerns.push(c);
        concerns.push(c);
      } else if (!isIdeal && isAcceptable) {
        roomScore -= 10;
        status = 'minor';
        const c: VastuConcern = {
          id: `room_${floor.id}_${room.id}_suboptimal`,
          scope: 'room',
          targetId: room.id,
          targetName: `${room.name} (${floor.label})`,
          actualZone: spatial.direction16,
          idealZones: rule.idealZones,
          severity: 'minor',
          title: `${room.name} in Secondary Zone (${spatial.direction16})`,
          explanation: `${spatial.direction16} is an acceptable secondary placement for ${rule.label}, though ${rule.idealZones.join(' / ')} offers higher canonical alignment. Minor orientation and colour calibration optimizes this space.`,
          traditionalPrinciple: `Primary preference is ${rule.idealZones.join(' / ')}; ${spatial.direction8} is permitted with micro-zoning adjustments.`,
          architecturalNote: rule.idealOrientation,
          schoolSource: `${school.name} · ${rule.sourceRef}`,
          consensusLevel: 'School-Specific',
          confidencePercent: project.northConfirmed ? 86 : 70,
          options: buildThreeOptionRemedies({
            targetName: room.name,
            roomType: room.roomType,
            actualZone: spatial.direction16,
            idealZones: rule.idealZones,
            constraints: project.constraints,
            schoolName: school.name,
            sourceRef: rule.sourceRef,
          }),
        };
        roomConcerns.push(c);
        concerns.push(c);
      }

      // Brahmasthan check for heavy/prohibited rooms
      if (
        spatial.brahmasthanOverlapPct >= 22 &&
        ['bathroom', 'kitchen', 'staircase', 'store_utility', 'server_electrical'].includes(room.roomType)
      ) {
        roomScore -= 18;
        status = 'critical';
        brahmaClearTotal = Math.max(0, brahmaClearTotal - spatial.brahmasthanOverlapPct);
        brahmaOverlappingRooms.push(`${room.name} (${spatial.brahmasthanOverlapPct}%)`);
        const bc: VastuConcern = {
          id: `brahma_${floor.id}_${room.id}`,
          scope: 'building',
          targetId: room.id,
          targetName: `Brahmasthan Overlap — ${room.name}`,
          actualZone: 'CENTER',
          idealZones: rule.idealZones,
          severity: 'critical',
          title: `${room.name} Encroaches ${spatial.brahmasthanOverlapPct}% of Brahmasthan Core`,
          explanation: `The central 9-pada Brahmasthan represents Space (Akasha) and requires minimal structural weight, plumbing, or heat loads. ${room.name} intrudes substantially into this core.`,
          traditionalPrinciple: 'Mayamata Ch. 7 mandates keeping the central Brahmasthan open, sky-lit, and free of wet/fire fixtures.',
          architecturalNote: 'Even in urban apartments where walls cannot shift, keep the central ceiling height uncluttered and use high-reflectance warm ivory finishes.',
          schoolSource: `${school.name} · Mayamata Ch. 7`,
          consensusLevel: 'Widely Accepted',
          confidencePercent: 95,
          options: buildThreeOptionRemedies({
            targetName: `Brahmasthan (${room.name})`,
            roomType: room.roomType,
            actualZone: 'CENTER',
            idealZones: rule.idealZones,
            constraints: project.constraints,
            schoolName: school.name,
            sourceRef: 'Mayamata Ch. 7',
          }),
        };
        roomConcerns.push(bc);
        concerns.push(bc);
      } else if (spatial.brahmasthanOverlapPct >= 18 && room.roomType !== 'courtyard' && room.roomType !== 'living_room') {
        brahmaClearTotal = Math.max(20, brahmaClearTotal - Math.round(spatial.brahmasthanOverlapPct * 0.45));
        brahmaOverlappingRooms.push(`${room.name} (${spatial.brahmasthanOverlapPct}%)`);
      }

      // Bed / Cooking Orientation check
      let orientationAnalysis = rule.idealOrientation;
      if (room.bedHeadDirection === 'N') {
        roomScore -= 12;
        orientationAnalysis = 'Warning: Bed headboard faces North wall (discouraged across all Vastu schools). Rotate headboard to South or West wall.';
      } else if (room.cookingFacingDirection === 'S' || room.cookingFacingDirection === 'W') {
        roomScore -= 10;
        orientationAnalysis = `Cooking facing ${room.cookingFacingDirection} is suboptimal; adjust hob orientation to face East (or North in NW kitchens).`;
      }

      // Furniture Vastu audit, clearance & orientation evaluation
      let roomFurnScore = 82;
      const furnCount = room.furniture?.length || 0;
      const roomFurnAudit = furnCount > 0 ? auditRoomFurniture(room, project.northAngleDeg) : [];
      if (furnCount > 0) {
        const critFurn = roomFurnAudit.filter((a) => a.severity === 'critical').length;
        const modFurn = roomFurnAudit.filter((a) => a.severity === 'needs_change').length;
        roomFurnScore = clamp(96 - critFurn * 18 - modFurn * 8);
        furnitureScoreSum += roomFurnScore;
        furnitureRoomCount += 1;

        // Surface critical furniture violations into main concerns list so Remedies & Reports reflect them
        for (const fa of roomFurnAudit.filter((a) => a.severity === 'critical').slice(0, 2)) {
          const fc: VastuConcern = {
            id: `furn_${floor.id}_${room.id}_${fa.blockId}`,
            scope: 'furniture',
            targetId: room.id,
            targetName: `${fa.itemName} in ${room.name}`,
            actualZone: spatial.direction16,
            idealZones: [fa.recommendedDirection],
            severity: 'critical',
            title: `${fa.itemName} Alignment Issue in ${room.name}`,
            explanation: `${fa.currentIssue} ${fa.whatToChange}`,
            traditionalPrinciple: fa.ruleChecked,
            architecturalNote: 'Use the Furniture Planner 1-Click Fix button to relocate and rotate this item with verified 3 ft clearance.',
            schoolSource: `${school.name} · Interior Furniture Vastu`,
            consensusLevel: 'Widely Accepted',
            confidencePercent: project.northConfirmed ? 93 : 76,
            options: buildThreeOptionRemedies({
              targetName: `${fa.itemName} (${room.name})`,
              roomType: room.roomType,
              actualZone: fa.currentDirection,
              idealZones: [fa.recommendedDirection],
              constraints: project.constraints,
              schoolName: school.name,
              sourceRef: 'Interior Furniture Vastu',
            }),
          };
          roomConcerns.push(fc);
          concerns.push(fc);
        }
      } else {
        furnitureScoreSum += 74;
        furnitureRoomCount += 1;
      }

      // Colour alignment check
      const selectedColour = project.colourSelections?.[room.id]?.wallHex || room.wallColourHex;
      colourScoreSum += selectedColour ? 88 : 78;

      const finalRoomScore = clamp(roomScore);
      dirScoreBuckets[spatial.direction8].push(finalRoomScore);
      elementTotals[zoneInfo.element].push(finalRoomScore);

      roomAnalyses.push({
        roomId: room.id,
        roomName: room.name,
        roomType: room.roomType,
        floorLabel: floor.label,
        areaSqFt: spatial.areaSqFt,
        centroid: spatial.centroid,
        azimuthDeg: spatial.azimuthDeg,
        direction8: spatial.direction8,
        direction16: spatial.direction16,
        brahmasthanOverlapPct: spatial.brahmasthanOverlapPct,
        idealZones: rule.idealZones,
        score: finalRoomScore,
        status,
        element: zoneInfo.element,
        doorAnalysis: `Current door wall: ${room.doorWall || 'Unverified'}. ${rule.doorGuidance}`,
        windowAnalysis: `Openings on: ${(room.windowWalls && room.windowWalls.length ? room.windowWalls.join(', ') : 'Unverified')}. ${rule.windowGuidance}`,
        furnitureAnalysis:
          furnCount > 0
            ? `${furnCount} measurable furniture blocks mapped (${room.activeFurnitureVariant || 'custom'} layout). Ergonomic clearance score: ${roomFurnScore}/100.`
            : 'No furniture blocks placed yet. Open Furniture Planner to generate 3 CAD layout alternatives.',
        orientationAnalysis,
        applianceAnalysis: rule.applianceOrFixtureGuidance,
        storageAnalysis: rule.storageGuidance,
        colourRecommendation: zoneInfo.recommendedColours,
        materialRecommendation: zoneInfo.recommendedMaterials,
        lightingRecommendation: rule.lightingGuidance,
        circulationNote:
          room.width >= 10 && room.height >= 10
            ? `Clear internal envelope (${room.width}×${room.height} ft) supports 900mm–1100mm ergonomic walkways.`
            : `Compact room footprint (${room.width}×${room.height} ft); favor sliding doors and slimline joinery to preserve circulation.`,
        brahmasthanRelationship:
          spatial.brahmasthanOverlapPct > 0
            ? `Overlaps central Brahmasthan core by ${spatial.brahmasthanOverlapPct}%.`
            : 'Clear of the central Brahmasthan 9-pada core.',
        recommendedArrangement: `Anchor heavy joinery on South/West wall of ${room.name}, keep North/East perimeter unobstructed, and apply ${zoneInfo.recommendedColours[0]?.name || 'Warm Ivory'} mineral finish.`,
        concerns: roomConcerns,
      });
    }
  }

  // Multi-floor relationship check
  if (project.floors.length > 1) {
    const gf = project.floors[0];
    const uf = project.floors[1];
    const gfPooja = gf.rooms.find((r) => r.roomType === 'pooja_room');
    const ufBath = uf.rooms.find((r) => r.roomType === 'bathroom');
    if (gfPooja && ufBath) {
      const overlapX = Math.max(0, Math.min(gfPooja.x + gfPooja.width, ufBath.x + ufBath.width) - Math.max(gfPooja.x, ufBath.x));
      const overlapY = Math.max(0, Math.min(gfPooja.y + gfPooja.height, ufBath.y + ufBath.height) - Math.max(gfPooja.y, ufBath.y));
      if (overlapX > 1 && overlapY > 1) {
        buildingScore -= 15;
        multiFloorInsights.push(
          `Vertical Stack Conflict: Upper-floor bathroom (${ufBath.name}) stacks directly above Ground-floor ${gfPooja.name}. Relocate upper sanitary stack or shift pooja alcove.`
        );
      }
    }
    const stairZones = project.floors.map((f) => f.staircaseZone).filter(Boolean);
    if (stairZones.length > 1 && new Set(stairZones).size > 1) {
      multiFloorInsights.push(
        `Staircase Vertical Continuity: Stairwell position shifts across floors (${stairZones.join(' → ')}). Verify continuous structural core alignment.`
      );
    } else {
      multiFloorInsights.push(
        `Vertical Alignment Verified: ${project.floors.length} floors analysed with continuous vertical core (${bldg.staircaseDirection} stairwell, ${bldg.staircaseRotation} ascent).`
      );
    }
  } else {
    multiFloorInsights.push(
      `Single-level plan evaluated. Add upper floors, basement, or terrace in Building Vastu to unlock vertical stack & plumbing shaft cross-checks.`
    );
  }

  // ---- STAGE 6: LANDSCAPE ANALYSIS ----
  let landscapeScore = 88;
  for (const feat of project.landscapeData.features || []) {
    if ((feat.type === 'swimming_pool' || feat.type === 'pond' || feat.type === 'fountain') && ['SW', 'SE', 'S'].includes(feat.zone)) {
      landscapeScore -= 18;
      concerns.push({
        id: `land_${feat.id}`,
        scope: 'landscape',
        targetId: feat.id,
        targetName: `Landscape — ${feat.label}`,
        actualZone: feat.zone,
        idealZones: ['NE', 'N', 'E'],
        severity: 'critical',
        title: `Outdoor Water Body (${feat.label}) in ${feat.zone}`,
        explanation: `Open water bodies in ${feat.zone} oppose the Earth/Fire balance of the southern perimeter.`,
        traditionalPrinciple: 'Pools, lotus ponds, and water channels belong in Northeast, North, or East.',
        architecturalNote: 'Ensure waterproofing and proper drainage away from structural footings.',
        schoolSource: `${school.name} · Landscape Vastu`,
        consensusLevel: 'Widely Accepted',
        confidencePercent: 92,
        options: buildThreeOptionRemedies({
          targetName: feat.label,
          roomType: 'courtyard',
          actualZone: feat.zone,
          idealZones: ['NE', 'N', 'E'],
          constraints: project.constraints,
          schoolName: school.name,
          sourceRef: 'Landscape Vastu',
        }),
      });
    }
    if (feat.type === 'tall_trees' && ['NE', 'N', 'E'].includes(feat.zone)) {
      landscapeScore -= 12;
    }
  }
  // Check horticultural climate suitability of selected plants
  const unsuitablePlants = (project.landscapeData.selectedPlantIds || [])
    .map((pid) => PLANT_DATABASE.find((p) => p.id === pid))
    .filter((p) => p && !p.climates.includes(project.landscapeData.climate));
  if (unsuitablePlants.length > 0) {
    landscapeScore -= unsuitablePlants.length * 6;
  }

  // ---- STAGE 7: CAD LAYER WEIGHTED VASTU MODIFIER (DXF/DWG/MEP DISCIPLINES) ----
  const primaryFloor = project.floors[0];
  const configuredLayers = primaryFloor?.cadLayers || [];
  let layerBuildingDelta = 0;
  let layerFurnitureDelta = 0;
  let layerElementsDelta = 0;
  let layerSiteDelta = 0;
  const layerContributions: NonNullable<ProjectAnalysisReport['cadLayerImpact']>['layerContributions'] = [];

  for (const lyr of configuredLayers) {
    const effectiveWeight = lyr.visible ? Math.max(0, Math.min(2, lyr.vastuWeight)) : 0;
    const zone: Direction8 = lyr.dominantZone || 'CENTER';
    let alignment: 'auspicious' | 'neutral' | 'adverse' = 'neutral';
    let baseDelta = 0;
    let note = lyr.vastuImpactNote || 'Evaluated against directional sector.';

    if (lyr.category === 'electrical') {
      if (['SE', 'S', 'NW'].includes(zone)) {
        alignment = 'auspicious';
        baseDelta = 3;
        note = `Electrical / Agni load concentrated in ${zone} aligns with Fire-zone distribution.`;
      } else if (['NE', 'SW', 'CENTER'].includes(zone)) {
        alignment = 'adverse';
        baseDelta = -5;
        note = `High electrical load in ${zone} conflicts with Water/Earth calmness; shield or re-route DB to SE.`;
      } else {
        baseDelta = 1;
      }
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerBuildingDelta += delta * 0.7;
      layerElementsDelta += delta * 0.6;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note,
      });
    } else if (lyr.category === 'hvac') {
      if (['SE', 'NW', 'S', 'W'].includes(zone)) {
        alignment = 'auspicious';
        baseDelta = 2.5;
        note = `HVAC thermal & airflow routing in ${zone} supports balanced Vayu/Agni circulation.`;
      } else if (['NE', 'CENTER'].includes(zone)) {
        alignment = 'adverse';
        baseDelta = -4.5;
        note = `Heavy HVAC machinery/ducts over ${zone} burden the Ishanya/Brahmasthan core.`;
      } else {
        baseDelta = 0.5;
      }
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerBuildingDelta += delta * 0.65;
      layerElementsDelta += delta * 0.65;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note,
      });
    } else if (lyr.category === 'plumbing') {
      if (['NE', 'N', 'E', 'NW'].includes(zone)) {
        alignment = 'auspicious';
        baseDelta = 2.5;
        note = `Plumbing / water distribution in ${zone} harmonizes with Water/Air quadrants.`;
      } else if (['SE', 'SW', 'CENTER'].includes(zone)) {
        alignment = 'adverse';
        baseDelta = -5;
        note = `Wet plumbing stacks in ${zone} oppose Fire/Earth stability; isolate drainage risers.`;
      }
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerBuildingDelta += delta * 0.6;
      layerElementsDelta += delta * 0.6;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note,
      });
    } else if (lyr.category === 'furniture') {
      alignment = ['SW', 'S', 'W'].includes(zone) ? 'auspicious' : zone === 'CENTER' ? 'adverse' : 'neutral';
      baseDelta = alignment === 'auspicious' ? 3 : alignment === 'adverse' ? -3.5 : 1;
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerFurnitureDelta += delta;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note:
          alignment === 'auspicious'
            ? `Heavy furniture massing anchored in ${zone} strengthens Earth stability.`
            : alignment === 'adverse'
              ? `Furniture blocks cluster near central Brahmasthan; shift massing toward SW/S walls.`
              : `Furniture CAD layer weighted at ${Math.round(effectiveWeight * 100)}% for ergonomic clearance.`,
      });
    } else if (lyr.category === 'structural') {
      alignment = ['SW', 'S', 'W'].includes(zone) ? 'auspicious' : zone === 'CENTER' ? 'adverse' : 'neutral';
      baseDelta = alignment === 'auspicious' ? 2 : alignment === 'adverse' ? -4 : 0.5;
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerBuildingDelta += delta;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note:
          alignment === 'adverse'
            ? `Structural columns/beams detected near ${zone}; verify Brahmasthan openness.`
            : `Structural load distribution in ${zone} weighted at ${Math.round(effectiveWeight * 100)}%.`,
      });
    } else if (lyr.category === 'site') {
      alignment = ['NE', 'N', 'E'].includes(zone) ? 'auspicious' : 'neutral';
      baseDelta = alignment === 'auspicious' ? 2 : 0.5;
      const delta = Number((baseDelta * effectiveWeight).toFixed(1));
      layerSiteDelta += delta;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment,
        scoreDelta: delta,
        note,
      });
    } else {
      const delta = Number((lyr.category === 'architecture' ? 1.5 * effectiveWeight : 0).toFixed(1));
      layerBuildingDelta += delta * 0.4;
      layerContributions.push({
        layerName: lyr.name,
        category: lyr.category,
        vastuWeight: effectiveWeight,
        visible: lyr.visible,
        dominantZone: zone,
        alignment: delta > 0 ? 'auspicious' : 'neutral',
        scoreDelta: delta,
        note:
          effectiveWeight === 0
            ? 'Excluded from Vastu scoring (0% weight or hidden layer).'
            : note,
      });
    }
  }

  // ---- AGGREGATE SCORES ----
  const avg = (arr: number[], fallback = 82) =>
    arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : fallback;

  const adjustedSiteScore = clamp(siteScore + layerSiteDelta);
  const adjustedBuildingScore = clamp(buildingScore + layerBuildingDelta);
  const roomsScore = avg(roomAnalyses.map((r) => r.score), 80);
  const baseFurnitureScore = furnitureRoomCount > 0 ? Math.round(furnitureScoreSum / furnitureRoomCount) : 78;
  const furnitureScore = clamp(baseFurnitureScore + layerFurnitureDelta);
  const coloursScore = roomAnalyses.length > 0 ? Math.round(colourScoreSum / roomAnalyses.length) : 80;

  const directionScores = {} as Record<Direction8, number>;
  (['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'CENTER'] as Direction8[]).forEach((d) => {
    directionScores[d] = avg(dirScoreBuckets[d], 84);
  });

  const elementBalance = {} as Record<ElementType, number>;
  (['Water', 'Air', 'Fire', 'Earth', 'Space'] as ElementType[]).forEach((el) => {
    elementBalance[el] = avg(elementTotals[el], el === 'Space' ? brahmaClearTotal : 82);
  });
  const elementsScore = clamp(avg(Object.values(elementBalance), 82) + layerElementsDelta);

  const baselineOverall = clamp(
    siteScore * 0.16 +
      buildingScore * 0.16 +
      roomsScore * 0.34 +
      baseFurnitureScore * 0.1 +
      avg(Object.values(elementBalance), 82) * 0.1 +
      coloursScore * 0.06 +
      landscapeScore * 0.08
  );

  const overallScore = clamp(
    adjustedSiteScore * 0.16 +
      adjustedBuildingScore * 0.16 +
      roomsScore * 0.34 +
      furnitureScore * 0.1 +
      elementsScore * 0.1 +
      coloursScore * 0.06 +
      landscapeScore * 0.08
  );

  // Calculate projected score based on user-selected remedies
  const remedyGain = Math.min(
    100 - overallScore,
    (project.selectedRemedies || []).reduce((acc, rec) => acc + Math.round(rec.expectedScoreGain * 0.55), 0)
  );
  const projectedScoreWithRemedies = clamp(overallScore + remedyGain, overallScore, 98);

  const brahmasthanStatus: ProjectAnalysisReport['brahmasthanStatus'] = {
    status: brahmaClearTotal >= 80 ? 'optimal' : brahmaClearTotal >= 55 ? 'moderate' : 'critical',
    clearPercentage: clamp(brahmaClearTotal),
    overlappingRooms: brahmaOverlappingRooms,
    summary:
      brahmaOverlappingRooms.length === 0
        ? 'Central 9-pada Brahmasthan core is unobstructed, supporting balanced spatial circulation and zenithal openness.'
        : `Brahmasthan core has overlaps with: ${brahmaOverlappingRooms.join(', ')}. Keep central zone uncluttered and avoid heavy structural/plumbing loads.`,
  };

  return {
    generatedAt: new Date().toISOString(),
    vastuSchool: project.vastuSchool,
    northAngleDeg: project.northAngleDeg,
    northConfirmed: project.northConfirmed,
    overallScore,
    projectedScoreWithRemedies,
    categoryScores: {
      site: adjustedSiteScore,
      building: adjustedBuildingScore,
      rooms: clamp(roomsScore),
      furniture: furnitureScore,
      elements: elementsScore,
      colours: clamp(coloursScore),
      landscape: clamp(landscapeScore),
    },
    directionScores,
    elementBalance,
    brahmasthanStatus,
    roomAnalyses,
    concerns: concerns.sort((a, b) => {
      const rank = { critical: 0, moderate: 1, minor: 2, optimal: 3 };
      return rank[a.severity] - rank[b.severity];
    }),
    multiFloorInsights,
    missingInformation,
    cadLayerImpact:
      configuredLayers.length > 0
        ? {
            activeWeightedLayers: configuredLayers.filter((l) => l.visible && l.vastuWeight > 0).length,
            totalLayers: configuredLayers.length,
            netScoreDelta: overallScore - baselineOverall,
            layerContributions,
          }
        : undefined,
    furnitureAudit: primaryFloor ? auditFloorFurniture(primaryFloor, project.northAngleDeg) : undefined,
    methodologyNote:
      'Scores reflect transparent weighted conformance (Rooms 34%, Site 16%, Building 16%, Furniture 10%, Elements 10%, Landscape 8%, Colours 6%) modulated by active CAD layer Vastu weights against the selected Vastu framework. Scores represent architectural Vastu alignment, not scientifically validated measurements or guaranteed life outcomes. Building codes, fire egress, and structural safety always take precedence.',
  };
}

/**
 * Rich, realistic architectural starter templates across Residential, Multi-Storey, Commercial, and Hospitality.
 */
export function createStarterProjectTemplate(params: {
  ownerId: string;
  name: string;
  category: PropertyCategory;
  propertyType: string;
  location: string;
  clientName: string;
  plotAreaSqFt: number;
  builtUpAreaSqFt: number;
  floorCount: number;
  northAngleDeg: number;
  vastuSchool: VastuProject['vastuSchool'];
}): Omit<VastuProject, 'id'> {
  const { category } = params;

  let floors: FloorPlan[];

  if (category === 'commercial') {
    const rooms: RoomEntity[] = [
      { id: 'c_rec', name: 'Reception & Lobby', roomType: 'reception', x: 26, y: 0, width: 18, height: 12, doorWall: 'N', windowWalls: ['N', 'E'], furniture: [] },
      { id: 'c_work', name: 'Open Workstations', roomType: 'workstations', x: 0, y: 0, width: 26, height: 18, doorWall: 'E', windowWalls: ['N', 'W'], furniture: [] },
      { id: 'c_conf', name: 'Boardroom', roomType: 'conference_room', x: 0, y: 18, width: 18, height: 14, doorWall: 'E', windowWalls: ['W'], furniture: [] },
      { id: 'c_dir', name: "Director's Cabin", roomType: 'director_cabin', x: 0, y: 32, width: 18, height: 14, doorWall: 'N', windowWalls: ['S', 'W'], furniture: [] },
      { id: 'c_srv', name: 'Server & Electrical', roomType: 'server_electrical', x: 30, y: 32, width: 14, height: 14, doorWall: 'N', windowWalls: [], furniture: [] },
      { id: 'c_acc', name: 'Accounts & Cash', roomType: 'cash_accounts', x: 18, y: 32, width: 12, height: 14, doorWall: 'N', windowWalls: ['S'], furniture: [] },
      { id: 'c_pantry', name: 'Office Pantry', roomType: 'kitchen', x: 30, y: 12, width: 14, height: 10, doorWall: 'W', windowWalls: ['E'], furniture: [] },
      { id: 'c_wc', name: 'Staff Restrooms', roomType: 'bathroom', x: 30, y: 22, width: 14, height: 10, doorWall: 'W', windowWalls: ['E'], furniture: [] },
    ];
    floors = [{ id: 'f_ground', floorIndex: 0, label: 'Office Floor Plate', widthFt: 44, heightFt: 46, drawingFormat: 'template', staircaseZone: 'S', rooms }];
  } else if (category === 'hospitality') {
    const rooms: RoomEntity[] = [
      { id: 'h_rec', name: 'Host Desk & Entry', roomType: 'reception', x: 28, y: 0, width: 16, height: 10, doorWall: 'N', windowWalls: ['N', 'E'], furniture: [] },
      { id: 'h_din', name: 'Main Dining Hall', roomType: 'restaurant_seating', x: 0, y: 0, width: 28, height: 24, doorWall: 'E', windowWalls: ['N', 'W'], furniture: [] },
      { id: 'h_bar', name: 'Craft Bar Lounge', roomType: 'bar_lounge', x: 0, y: 24, width: 16, height: 16, doorWall: 'N', windowWalls: ['W'], furniture: [] },
      { id: 'h_kit', name: 'Commercial Kitchen & Tandoor', roomType: 'commercial_kitchen', x: 24, y: 24, width: 20, height: 16, doorWall: 'N', windowWalls: ['E', 'S'], furniture: [] },
      { id: 'h_cash', name: 'Billing & Cash Counter', roomType: 'cash_accounts', x: 28, y: 10, width: 16, height: 14, doorWall: 'W', windowWalls: ['E'], furniture: [] },
      { id: 'h_wc', name: 'Guest Restrooms', roomType: 'bathroom', x: 16, y: 24, width: 8, height: 16, doorWall: 'N', windowWalls: ['S'], furniture: [] },
    ];
    floors = [{ id: 'f_ground', floorIndex: 0, label: 'Restaurant Ground Level', widthFt: 44, heightFt: 40, drawingFormat: 'template', staircaseZone: 'SW', rooms }];
  } else {
    // Rich Residential / Multi-Storey plan with real teachable Vastu findings (e.g., Kitchen in SW, Bath in NE edge) so user sees full analysis & 3-option remedies immediately!
    const groundRooms: RoomEntity[] = [
      { id: 'r_foyer', name: 'Main Entrance Foyer', roomType: 'main_entrance', x: 26, y: 0, width: 12, height: 8, doorWall: 'N', windowWalls: ['N'], furniture: [] },
      { id: 'r_pooja', name: 'Pooja Alcove', roomType: 'pooja_room', x: 38, y: 0, width: 10, height: 10, doorWall: 'W', windowWalls: ['N', 'E'], furniture: [] },
      { id: 'r_living', name: 'Living Room', roomType: 'living_room', x: 14, y: 8, width: 22, height: 14, doorWall: 'N', windowWalls: ['E'], furniture: [] },
      { id: 'r_guest', name: 'Guest Bedroom', roomType: 'guest_bedroom', x: 0, y: 0, width: 14, height: 16, doorWall: 'E', windowWalls: ['N', 'W'], bedHeadDirection: 'S', furniture: [] },
      { id: 'r_dining', name: 'Dining & Courtyard Edge', roomType: 'dining_room', x: 36, y: 10, width: 12, height: 14, doorWall: 'W', windowWalls: ['E'], furniture: [] },
      { id: 'r_kitchen', name: 'Kitchen (SW Current)', roomType: 'kitchen', x: 0, y: 24, width: 14, height: 14, doorWall: 'E', windowWalls: ['S', 'W'], cookingFacingDirection: 'S', furniture: [] },
      { id: 'r_master', name: 'Master Bedroom', roomType: 'master_bedroom', x: 14, y: 24, width: 18, height: 14, doorWall: 'N', windowWalls: ['S'], bedHeadDirection: 'S', furniture: [] },
      { id: 'r_bath1', name: 'Attached Bathroom', roomType: 'bathroom', x: 0, y: 16, width: 14, height: 8, doorWall: 'E', windowWalls: ['W'], furniture: [] },
      { id: 'r_study', name: 'Study / SE Room', roomType: 'study_office', x: 32, y: 24, width: 16, height: 14, doorWall: 'N', windowWalls: ['E', 'S'], furniture: [] },
    ];

    // Pre-populate balanced furniture layouts on first 3 core rooms so Furniture Planner & CAD Viewer are immediately rich
    for (const r of groundRooms) {
      if (['living_room', 'master_bedroom', 'kitchen', 'pooja_room', 'dining_room'].includes(r.roomType)) {
        r.furniture = generateThreeFurnitureVariants(r, params.northAngleDeg).balanced;
        r.activeFurnitureVariant = 'balanced';
      }
    }

    floors = [
      {
        id: 'f_ground',
        floorIndex: 0,
        label: 'Ground Floor Plan',
        widthFt: 48,
        heightFt: 38,
        drawingFormat: 'template',
        staircaseZone: 'S',
        rooms: groundRooms,
      },
    ];

    if (params.floorCount > 1 || category === 'multi_storey') {
      const firstRooms: RoomEntity[] = [
        { id: 'f1_lounge', name: 'Family Lounge', roomType: 'living_room', x: 14, y: 0, width: 22, height: 14, doorWall: 'S', windowWalls: ['N'], furniture: [] },
        { id: 'f1_balc', name: 'Northeast Terrace Deck', roomType: 'balcony', x: 36, y: 0, width: 12, height: 12, doorWall: 'W', windowWalls: ['N', 'E'], furniture: [] },
        { id: 'f1_kids', name: "Children's Bedroom", roomType: 'children_bedroom', x: 0, y: 0, width: 14, height: 16, doorWall: 'E', windowWalls: ['N', 'W'], bedHeadDirection: 'E', furniture: [] },
        { id: 'f1_master2', name: 'Upper Master Suite', roomType: 'master_bedroom', x: 0, y: 22, width: 20, height: 16, doorWall: 'E', windowWalls: ['S', 'W'], bedHeadDirection: 'S', furniture: [] },
        { id: 'f1_bath', name: 'Upper Bath', roomType: 'bathroom', x: 0, y: 16, width: 14, height: 6, doorWall: 'E', windowWalls: ['W'], furniture: [] },
        { id: 'f1_study', name: 'Home Office', roomType: 'study_office', x: 32, y: 18, width: 16, height: 20, doorWall: 'W', windowWalls: ['E', 'S'], furniture: [] },
      ];
      floors.push({
        id: 'f_first',
        floorIndex: 1,
        label: 'First Floor Plan',
        widthFt: 48,
        heightFt: 38,
        drawingFormat: 'template',
        staircaseZone: 'S',
        rooms: firstRooms,
      });
    }
  }

  return {
    ownerId: params.ownerId,
    name: params.name,
    category: params.category,
    propertyType: params.propertyType,
    location: params.location,
    clientName: params.clientName,
    plotAreaSqFt: params.plotAreaSqFt,
    builtUpAreaSqFt: params.builtUpAreaSqFt,
    floorCount: Math.max(1, floors.length),
    northAngleDeg: params.northAngleDeg,
    northConfirmed: true,
    vastuSchool: params.vastuSchool,
    status: 'analyzed',
    siteData: {
      plotShape: 'rectangle',
      roadSides: ['N'],
      mainGateDirection: 'N',
      mainGatePada: 'N4 - Bhallata',
      slopeDirection: 'NE',
      borewellZone: 'NE',
      undergroundTankZone: 'NE',
      septicTankZone: 'NW',
      overheadTankZone: 'SW',
      openSpaceMoreOn: 'N_E',
      surroundingsNote: 'Quiet residential avenue on North side; open morning light toward East.',
    },
    buildingData: {
      staircaseDirection: 'S',
      staircaseRotation: 'clockwise',
      liftDirection: 'none',
      brahmasthanOpen: true,
      compoundWallHeavierOn: 'S_W',
      parkingZone: 'NW',
      electricalPanelZone: 'SE',
      plumbingShaftZone: 'NW',
      balconyDirections: ['N', 'NE'],
      roofSlopeDirection: 'NE',
    },
    landscapeData: {
      climate: 'subtropical',
      sunlightExposure: 'full_sun',
      features: [
        { id: 'lf_1', type: 'fountain', label: 'Basalt Reflection Pool', zone: 'NE' },
        { id: 'lf_2', type: 'tall_trees', label: 'Shade Canopy Trees', zone: 'SW' },
        { id: 'lf_3', type: 'shrubs_flowers', label: 'Aromatic Entry Border', zone: 'N' },
      ],
      selectedPlantIds: ['tulsi', 'mogra', 'neem', 'frangipani'],
    },
    floors,
    constraints: ['Preserve existing load-bearing external walls'],
    selectedRemedies: [],
    colourSelections: {},
  };
}
