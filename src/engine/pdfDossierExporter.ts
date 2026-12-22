import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { VASTU_SCHOOLS } from '../data/vastuKnowledge';
import {
  Direction8,
  ElementType,
  FloorPlan,
  ProjectAnalysisReport,
  ProjectRevision,
  SeverityLevel,
  UserProfile,
  VastuProject,
} from '../types/vastu';
import { computeRemedyBoqReport } from './advancedVastuStudioEngine';
import { getBrahmasthanBox, getFloorBounds } from './geometryEngine';
import {
  computePolygonBounds,
  detectCornerDeficits,
  resolveSitePolygonFt,
} from './siteGeometryEngine';
import {
  buildRoomComplianceMatrix,
  MatrixCellTier,
  MatrixGranularity,
  RoomComplianceMatrixReport,
} from './vastuComplianceMatrixEngine';

export interface PdfDossierInput {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  profile: UserProfile | null;
  includePlanPlate?: boolean;
  includeComplianceMatrix?: boolean;
  includeSiteOverlay?: boolean;
  includeBeforeAfter?: boolean;
  beforeSnapshot?: ProjectRevision | null;
}

export interface ComplianceMatrixPdfInput {
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  profile?: UserProfile | null;
  granularity?: MatrixGranularity;
  floorFilterId?: string;
}

export interface PdfDossierArtifact {
  blob: Blob;
  blobUrl: string;
  fileName: string;
  pageCount: number;
}

type Rgb = [number, number, number];

const PALETTE: Record<string, Rgb> = {
  forest: [27, 67, 50],       // #1B4332
  forestLight: [239, 246, 241], // #EFF6F1
  brass: [154, 123, 62],      // #9A7B3E
  brassSoft: [250, 245, 232], // #FAF5E8
  charcoal: [28, 31, 29],     // #1C1F1D
  muted: [90, 98, 94],        // #5A625E
  hairline: [226, 223, 214],  // #E2DFD6
  ivory: [250, 249, 246],     // #FAF9F6
  white: [255, 255, 255],
  optimal: [27, 110, 74],     // #1B6E4A
  minor: [142, 83, 11],       // #8E530B
  moderate: [180, 83, 9],     // #B45309
  critical: [180, 35, 24],    // #B42318
  criticalTint: [254, 242, 242],
  moderateTint: [255, 247, 237],
  minorTint: [254, 252, 232],
};

function sanitizePdfText(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return '';
  return String(raw)
    .replace(/→/g, ' -> ')
    .replace(/←/g, ' <- ')
    .replace(/·/g, ' | ')
    .replace(/×/g, 'x')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\xB0]/g, '')
    .trim();
}

function severityColor(severity: SeverityLevel): Rgb {
  switch (severity) {
    case 'critical':
      return PALETTE.critical;
    case 'moderate':
      return PALETTE.moderate;
    case 'minor':
      return PALETTE.minor;
    default:
      return PALETTE.optimal;
  }
}

function matrixTierStyle(tier: MatrixCellTier): { fill: Rgb; text: Rgb } {
  switch (tier) {
    case 'ideal':
      return { fill: [233, 245, 238], text: PALETTE.optimal };
    case 'acceptable':
      return { fill: [252, 249, 236], text: PALETTE.minor };
    case 'suboptimal':
      return { fill: [254, 243, 230], text: PALETTE.moderate };
    default:
      return { fill: [253, 236, 235], text: PALETTE.critical };
  }
}

function severityFillTint(severity: SeverityLevel): Rgb {
  switch (severity) {
    case 'critical':
      return PALETTE.criticalTint;
    case 'moderate':
      return PALETTE.moderateTint;
    case 'minor':
      return PALETTE.minorTint;
    default:
      return PALETTE.forestLight;
  }
}

function drawSthapatiVectorMark(doc: jsPDF, x: number, y: number, size: number) {
  const step = size / 3;
  doc.setDrawColor(...PALETTE.forest);
  doc.setLineWidth(0.55);
  doc.rect(x, y, size, size);

  // 3x3 internal mandala lines
  doc.setLineWidth(0.2);
  doc.setDrawColor(160, 172, 165);
  doc.line(x + step, y, x + step, y + size);
  doc.line(x + step * 2, y, x + step * 2, y + size);
  doc.line(x, y + step, x + size, y + step);
  doc.line(x, y + step * 2, x + size, y + step * 2);

  // Central Brahmasthan highlight
  doc.setFillColor(...PALETTE.brassSoft);
  doc.setDrawColor(...PALETTE.brass);
  doc.setLineWidth(0.35);
  doc.rect(x + step, y + step, step, step, 'FD');

  // North indicator triangle at top center
  doc.setFillColor(...PALETTE.forest);
  doc.triangle(
    x + size / 2,
    y + 0.9,
    x + size / 2 - 1.1,
    y + 2.8,
    x + size / 2 + 1.1,
    y + 2.8,
    'F'
  );
}

function drawBrandingLogoOrMark(
  doc: jsPDF,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  profile?: UserProfile | null
): number {
  const logoUrl = profile?.firmLogoDataUrl;
  if (logoUrl && logoUrl.startsWith('data:image/')) {
    try {
      const props = doc.getImageProperties(logoUrl);
      const natW = Math.max(1, props.width || maxW);
      const natH = Math.max(1, props.height || maxH);
      const scale = Math.min(maxW / natW, maxH / natH);
      const drawW = Math.max(6, natW * scale);
      const drawH = Math.max(5, natH * scale);
      const drawY = y + (maxH - drawH) / 2;
      doc.addImage(logoUrl, 'PNG', x, drawY, drawW, drawH, undefined, 'FAST');
      return drawW + 3.5;
    } catch {
      // fall through to vector mark if image decode fails
    }
  }
  drawSthapatiVectorMark(doc, x, y, Math.min(maxW, maxH));
  return Math.min(maxW, maxH) + 3.5;
}

function drawVectorFloorPlanPlate(
  doc: jsPDF,
  floor: FloorPlan,
  analysis: ProjectAnalysisReport,
  northAngleDeg: number,
  x: number,
  y: number,
  boxW: number,
  boxH: number
) {
  // Frame
  doc.setFillColor(...PALETTE.ivory);
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.35);
  doc.rect(x, y, boxW, boxH, 'FD');

  const bounds = getFloorBounds(floor);
  const brahma = getBrahmasthanBox(bounds);

  // Reserve right strip for compass + legend
  const legendW = 42;
  const pad = 8;
  const drawAreaX = x + pad;
  const drawAreaY = y + pad + 4;
  const drawAreaW = boxW - legendW - pad * 2;
  const drawAreaH = boxH - pad * 2 - 4;

  const scale = Math.min(drawAreaW / Math.max(1, bounds.width), drawAreaH / Math.max(1, bounds.height));
  const renderedW = bounds.width * scale;
  const renderedH = bounds.height * scale;
  const originX = drawAreaX + (drawAreaW - renderedW) / 2;
  const originY = drawAreaY + (drawAreaH - renderedH) / 2;

  const mapX = (px: number) => originX + (px - bounds.minX) * scale;
  const mapY = (py: number) => originY + (py - bounds.minY) * scale;

  // Title strip inside plate
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...PALETTE.charcoal);
  const wallSuffix = floor.wallThicknessSummary?.summary
    ? ` | WALLS: ${floor.wallThicknessSummary.summary.toUpperCase()}`
    : '';
  doc.text(
    sanitizePdfText(
      `ARCHITECTURAL SCHEMATIC: ${floor.label.toUpperCase()} (${Math.round(bounds.width)} FT x ${Math.round(bounds.height)} FT)${wallSuffix}`
    ),
    x + 4,
    y + 5.5
  );

  // Rooms & Placed Furniture Footprints
  const roomStatusById = new Map(analysis.roomAnalyses.map((r) => [r.roomId, r]));

  for (const room of floor.rooms) {
    const rx = mapX(room.x);
    const ry = mapY(room.y);
    const rw = room.width * scale;
    const rh = room.height * scale;
    const rAnalysis = roomStatusById.get(room.id);
    const sev: SeverityLevel = rAnalysis?.status || 'optimal';

    doc.setFillColor(...severityFillTint(sev));
    doc.setDrawColor(...PALETTE.charcoal);
    doc.setLineWidth(0.3);
    doc.rect(rx, ry, rw, rh, 'FD');

    // Subtle miniature furniture blocks matching user's exact placed positions
    if (room.furniture && room.furniture.length > 0) {
      doc.setFillColor(225, 222, 212);
      doc.setDrawColor(140, 146, 142);
      doc.setLineWidth(0.15);
      for (const blk of room.furniture) {
        const fx = mapX(room.x + blk.x);
        const fy = mapY(room.y + blk.y);
        const fw = Math.max(0.9, blk.width * scale);
        const fh = Math.max(0.9, blk.depth * scale);
        doc.rect(fx, fy, fw, fh, 'FD');
      }
    }

    // Room label & directional zone
    if (rw >= 11 && rh >= 6.5) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6);
      doc.setTextColor(...PALETTE.charcoal);
      const label = sanitizePdfText(room.name);
      const truncated = label.length > Math.floor(rw / 1.55)
        ? `${label.slice(0, Math.max(4, Math.floor(rw / 1.55) - 2))}..`
        : label;
      doc.text(truncated, rx + rw / 2, ry + rh / 2 - 0.5, { align: 'center' });

      if (rAnalysis && rh >= 9.5) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(5.5);
        doc.setTextColor(...severityColor(sev));
        doc.text(
          sanitizePdfText(`${rAnalysis.direction16} | ${rAnalysis.score}`),
          rx + rw / 2,
          ry + rh / 2 + 2.8,
          { align: 'center' }
        );
      }
    }
  }

  // Outer building perimeter
  doc.setDrawColor(...PALETTE.forest);
  doc.setLineWidth(0.6);
  doc.rect(originX, originY, renderedW, renderedH, 'S');

  // Brahmasthan dashed golden core overlay
  const bx = mapX(brahma.minX);
  const by = mapY(brahma.minY);
  const bw = brahma.width * scale;
  const bh = brahma.height * scale;
  doc.setDrawColor(...PALETTE.brass);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([1.6, 1.2], 0);
  doc.rect(bx, by, bw, bh, 'S');
  doc.setLineDashPattern([], 0);

  doc.setFont('courier', 'bold');
  doc.setFontSize(5.5);
  doc.setTextColor(...PALETTE.brass);
  doc.text('BRAHMASTHAN', bx + bw / 2, by + bh / 2 + 1, { align: 'center' });

  // Right-side Compass & Status Legend
  const panelX = x + boxW - legendW;
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.25);
  doc.line(panelX, y + 8, panelX, y + boxH - 4);

  const cx = panelX + legendW / 2;
  const cy = y + 23;
  const radius = 10;

  doc.setDrawColor(...PALETTE.forest);
  doc.setLineWidth(0.35);
  doc.circle(cx, cy, radius, 'S');
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.2);
  doc.line(cx - radius, cy, cx + radius, cy);
  doc.line(cx, cy - radius, cx, cy + radius);

  // Calibrated True North needle (0 deg = up, clockwise)
  const rad = ((northAngleDeg - 90) * Math.PI) / 180;
  const tipX = cx + Math.cos(rad) * (radius - 1.2);
  const tipY = cy + Math.sin(rad) * (radius - 1.2);
  const tailX = cx - Math.cos(rad) * (radius * 0.55);
  const tailY = cy - Math.sin(rad) * (radius * 0.55);

  doc.setDrawColor(...PALETTE.critical);
  doc.setLineWidth(0.7);
  doc.line(cx, cy, tipX, tipY);
  doc.setDrawColor(...PALETTE.muted);
  doc.setLineWidth(0.4);
  doc.line(cx, cy, tailX, tailY);
  doc.setFillColor(...PALETTE.forest);
  doc.circle(cx, cy, 1.0, 'F');

  doc.setFont('courier', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...PALETTE.critical);
  doc.text('N', cx + Math.cos(rad) * (radius + 2.8), cy + Math.sin(rad) * (radius + 2.8) + 1.2, {
    align: 'center',
  });

  doc.setFont('courier', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(...PALETTE.muted);
  doc.text(`NORTH ${northAngleDeg}\u00B0`, cx, cy + radius + 6, { align: 'center' });

  // Legend Swatches
  const legendStartY = cy + radius + 11;
  const legendItems: { label: string; fill: Rgb; stroke: Rgb }[] = [
    { label: 'Optimal', fill: PALETTE.forestLight, stroke: PALETTE.optimal },
    { label: 'Minor', fill: PALETTE.minorTint, stroke: PALETTE.minor },
    { label: 'Moderate', fill: PALETTE.moderateTint, stroke: PALETTE.moderate },
    { label: 'Critical', fill: PALETTE.criticalTint, stroke: PALETTE.critical },
  ];

  legendItems.forEach((item, idx) => {
    const ly = legendStartY + idx * 5.2;
    doc.setFillColor(...item.fill);
    doc.setDrawColor(...item.stroke);
    doc.setLineWidth(0.3);
    doc.rect(panelX + 5, ly - 2.6, 3.2, 3.2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(item.label, panelX + 10, ly);
  });
}

export function generateArchitecturalPdfDossier({
  project,
  analysis,
  profile,
  includePlanPlate = true,
  includeComplianceMatrix = true,
  includeSiteOverlay = true,
  includeBeforeAfter = true,
  beforeSnapshot = null,
}: PdfDossierInput): PdfDossierArtifact {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297
  const margin = 15;
  const contentW = pageW - margin * 2; // 180
  const footerLimitY = pageH - 18;

  const school = VASTU_SCHOOLS[project.vastuSchool] || VASTU_SCHOOLS.traditional_vastu_shastra;
  const firmName = sanitizePdfText(profile?.firmName || 'Sthapati Architectural Vastu Studio');
  const consultantName = sanitizePdfText(profile?.displayName || 'Principal Vastu Architect');
  const architectTitle = sanitizePdfText(profile?.architectTitle || 'Principal Architect');
  const councilReg = sanitizePdfText(profile?.councilRegNumber || '');
  const studioContact = sanitizePdfText(profile?.studioContactLine || '');
  const isWhiteLabel = Boolean(profile?.whiteLabelPdf && profile?.firmLogoDataUrl);
  const generatedDate = new Date(analysis.generatedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const idTail = (project.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || '001';
  const docRef = isWhiteLabel
    ? `${firmName.replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || 'ARC'}-${idTail}`
    : `STH-${idTail}`;

  let cursorY = margin;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > footerLimitY) {
      doc.addPage();
      cursorY = 22;
    }
  };

  const drawSectionHeading = (num: string, title: string) => {
    ensureSpace(14);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...PALETTE.brass);
    doc.text(num, margin, cursorY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(sanitizePdfText(title), margin + 8, cursorY);

    cursorY += 2.2;
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.35);
    doc.line(margin, cursorY, pageW - margin, cursorY);
    cursorY += 5.2;
  };

  /* ============================================================================
     COVER HEADER (TOP OF PAGE 1)
     ============================================================================ */
  // Subtle top forest rule
  doc.setFillColor(...PALETTE.forest);
  doc.rect(0, 0, pageW, 2.2, 'F');

  const logoOffsetX = drawBrandingLogoOrMark(doc, margin, cursorY, 26, 13, profile);
  const titleX = margin + logoOffsetX;

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...PALETTE.brass);
  doc.text(
    sanitizePdfText(`${firmName.toUpperCase()}  |  ARCHITECTURAL VASTU CONSULTANCY DOSSIER`),
    titleX,
    cursorY + 3.5
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...PALETTE.charcoal);
  const projectTitleLines = doc.splitTextToSize(sanitizePdfText(project.name), contentW - logoOffsetX - 42);
  doc.text(projectTitleLines, titleX, cursorY + 10.5);

  const metaLineY = cursorY + 10.5 + (projectTitleLines.length - 1) * 6.5 + 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...PALETTE.muted);
  doc.text(
    sanitizePdfText(
      `Client: ${project.clientName || 'Private Client'}  |  ${project.propertyType}  |  ${project.location || 'Site Location Unspecified'}`
    ),
    titleX,
    metaLineY
  );

  let headerBottomY = metaLineY;
  if (studioContact) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...PALETTE.muted);
    doc.text(studioContact.slice(0, 96), titleX, metaLineY + 4.1);
    headerBottomY = metaLineY + 4.5;
  }

  // Right-side Reference & Date stamp
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...PALETTE.muted);
  doc.text(`REF: ${docRef}`, pageW - margin, cursorY + 3.5, { align: 'right' });
  doc.text(`DATE: ${generatedDate}`, pageW - margin, cursorY + 7.8, { align: 'right' });
  doc.text(`ARCHITECT: ${consultantName.slice(0, 24)}`, pageW - margin, cursorY + 12.1, {
    align: 'right',
  });
  if (councilReg) {
    doc.text(`REG: ${councilReg.slice(0, 22)}`, pageW - margin, cursorY + 16.4, {
      align: 'right',
    });
  }

  cursorY = Math.max(headerBottomY + 5, cursorY + 21);
  doc.setDrawColor(...PALETTE.forest);
  doc.setLineWidth(0.7);
  doc.line(margin, cursorY, pageW - margin, cursorY);
  cursorY += 6;

  /* ============================================================================
     EXECUTIVE VASTU SCORE SUMMARY BAND
     ============================================================================ */
  const scoreBoxH = 26;
  doc.setFillColor(...PALETTE.forest);
  doc.rect(margin, cursorY, 54, scoreBoxH, 'F');

  doc.setFont('courier', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(218, 229, 221);
  doc.text('OVERALL VASTU SCORE', margin + 4.5, cursorY + 5.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(...PALETTE.white);
  doc.text(`${analysis.overallScore}`, margin + 4.5, cursorY + 15.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(218, 229, 221);
  doc.text('/ 100', margin + 19.5, cursorY + 15.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(230, 213, 169);
  doc.text(
    `Projected w/ Remedies: ${analysis.projectedScoreWithRemedies}/100`,
    margin + 4.5,
    cursorY + 22.2
  );

  // Right summary metrics box
  const summaryX = margin + 56;
  const summaryW = contentW - 56;
  doc.setFillColor(...PALETTE.ivory);
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.35);
  doc.rect(summaryX, cursorY, summaryW, scoreBoxH, 'FD');

  const critCount = analysis.concerns.filter((c) => c.severity === 'critical').length;
  const modCount = analysis.concerns.filter((c) => c.severity === 'moderate').length;
  const minCount = analysis.concerns.filter((c) => c.severity === 'minor').length;

  const colW = summaryW / 4;
  const kpis: { label: string; value: string; sub: string; color: Rgb }[] = [
    {
      label: 'BRAHMASTHAN',
      value: `${analysis.brahmasthanStatus.clearPercentage}%`,
      sub: analysis.brahmasthanStatus.status.toUpperCase(),
      color: severityColor(analysis.brahmasthanStatus.status),
    },
    {
      label: 'TRUE NORTH',
      value: `${project.northAngleDeg}\u00B0`,
      sub: project.northConfirmed ? 'CONFIRMED' : 'UNVERIFIED',
      color: project.northConfirmed ? PALETTE.optimal : PALETTE.minor,
    },
    {
      label: 'CRITICAL / MOD',
      value: `${critCount} / ${modCount}`,
      sub: `${minCount} MINOR`,
      color: critCount > 0 ? PALETTE.critical : PALETTE.optimal,
    },
    {
      label: 'ROOMS ANALYZED',
      value: `${analysis.roomAnalyses.length}`,
      sub: `${project.floors.length} FLOOR${project.floors.length > 1 ? 'S' : ''}`,
      color: PALETTE.forest,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const kx = summaryX + idx * colW;
    if (idx > 0) {
      doc.setDrawColor(...PALETTE.hairline);
      doc.setLineWidth(0.25);
      doc.line(kx, cursorY + 4, kx, cursorY + scoreBoxH - 4);
    }
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...PALETTE.muted);
    doc.text(kpi.label, kx + 4, cursorY + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...kpi.color);
    doc.text(kpi.value, kx + 4, cursorY + 15);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...PALETTE.muted);
    doc.text(kpi.sub, kx + 4, cursorY + 21.5);
  });

  cursorY += scoreBoxH + 5;

  // Compact Project Specs Strip
  const specH = 12.5;
  doc.setFillColor(...PALETTE.white);
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.3);
  doc.rect(margin, cursorY, contentW, specH, 'FD');

  const specs = [
    { k: 'PLOT / BUILT-UP', v: `${project.plotAreaSqFt.toLocaleString()} / ${project.builtUpAreaSqFt.toLocaleString()} sq ft` },
    { k: 'VASTU FRAMEWORK', v: sanitizePdfText(school.shortName) },
    { k: 'CATEGORY', v: sanitizePdfText(project.category.replace('_', ' ').toUpperCase()) },
    { k: 'APPLIED REMEDIES', v: `${project.selectedRemedies.length} SELECTED` },
  ];
  const specColW = contentW / specs.length;
  specs.forEach((s, i) => {
    const sx = margin + i * specColW;
    if (i > 0) {
      doc.line(sx, cursorY + 2.5, sx, cursorY + specH - 2.5);
    }
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...PALETTE.muted);
    doc.text(s.k, sx + 3.5, cursorY + 4.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(s.v, sx + 3.5, cursorY + 9.6);
  });

  cursorY += specH + 8;

  /* ============================================================================
     SECTION 01: SCORE BREAKDOWN & PANCHABHUTA BALANCE
     ============================================================================ */
  drawSectionHeading('01', 'Executive Score Breakdown & Elemental Balance');

  const leftColW = 104;
  const rightColX = margin + leftColW + 6;
  const rightColW = contentW - leftColW - 6;
  const chartStartY = cursorY;

  // Left: 7-Category horizontal bar chart
  doc.setFont('courier', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...PALETTE.muted);
  doc.text('7-STAGE ARCHITECTURAL SCORE BREAKDOWN', margin, chartStartY);

  const categories: { key: keyof ProjectAnalysisReport['categoryScores']; label: string }[] = [
    { key: 'site', label: 'Site & Plot Geometry' },
    { key: 'building', label: 'Building Massing' },
    { key: 'rooms', label: 'Room Placement' },
    { key: 'furniture', label: 'Furniture Ergonomics' },
    { key: 'elements', label: 'Panchabhuta Balance' },
    { key: 'colours', label: 'Colour & Material' },
    { key: 'landscape', label: 'Landscape & Botany' },
  ];

  categories.forEach((cat, idx) => {
    const rowY = chartStartY + 5.5 + idx * 6.2;
    const score = analysis.categoryScores[cat.key];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(cat.label, margin, rowY);

    const barX = margin + 38;
    const barW = 54;
    const barH = 3.2;

    doc.setFillColor(238, 236, 229);
    doc.rect(barX, rowY - 2.6, barW, barH, 'F');

    const fillColor: Rgb =
      score >= 80 ? PALETTE.forest : score >= 65 ? PALETTE.brass : PALETTE.critical;
    doc.setFillColor(...fillColor);
    doc.rect(barX, rowY - 2.6, (barW * Math.max(0, Math.min(100, score))) / 100, barH, 'F');

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(`${score}`, barX + barW + 9, rowY, { align: 'right' });
  });

  // Right: Panchabhuta 5 Elements + 8-Direction Strip
  doc.setFont('courier', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...PALETTE.muted);
  doc.text('PANCHABHUTA ELEMENT EQUILIBRIUM', rightColX, chartStartY);

  const elements: ElementType[] = ['Water', 'Air', 'Fire', 'Earth', 'Space'];
  elements.forEach((el, idx) => {
    const rowY = chartStartY + 5.5 + idx * 5.8;
    const score = analysis.elementBalance[el];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(el, rightColX, rowY);

    const barX = rightColX + 16;
    const barW = rightColW - 26;
    doc.setFillColor(238, 236, 229);
    doc.rect(barX, rowY - 2.6, barW, 3.0, 'F');
    doc.setFillColor(...PALETTE.brass);
    doc.rect(barX, rowY - 2.6, (barW * Math.max(0, Math.min(100, score))) / 100, 3.0, 'F');

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(`${score}`, rightColX + rightColW, rowY, { align: 'right' });
  });

  // 8-Direction Mini Matrix beneath Panchabhuta
  const dirY = chartStartY + 36.5;
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...PALETTE.muted);
  doc.text('8-ZONE DIRECTIONAL SCORES', rightColX, dirY);

  const dirs: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const cellW = rightColW / 4;
  dirs.forEach((d, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const dx = rightColX + col * cellW;
    const dy = dirY + 2 + row * 5.6;
    const val = analysis.directionScores[d];

    doc.setFillColor(...PALETTE.ivory);
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.2);
    doc.rect(dx, dy, cellW - 1, 4.8, 'FD');

    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(`${d}:${val}`, dx + (cellW - 1) / 2, dy + 3.4, { align: 'center' });
  });

  cursorY = chartStartY + 52;

  /* ============================================================================
     SECTION 02: SITE, BUILDING & BRAHMASTHAN PROFILE
     ============================================================================ */
  drawSectionHeading('02', 'Site, Building Massing & Brahmasthan Assessment');

  const siteRows = [
    [
      'Plot Shape & Roads',
      sanitizePdfText(`${project.siteData.plotShape.replace(/_/g, ' ')} | Roads: ${project.siteData.roadSides.join(', ') || 'Unspecified'}`),
      'Main Gate / Pada',
      sanitizePdfText(`${project.siteData.mainGateDirection} (${project.siteData.mainGatePada})`),
    ],
    [
      'Site Slope & Openness',
      sanitizePdfText(`Slope: ${project.siteData.slopeDirection} | Open Space: ${project.siteData.openSpaceMoreOn.replace(/_/g, '/')}`),
      'Water & Sanitation',
      sanitizePdfText(`Borewell: ${project.siteData.borewellZone} | Septic: ${project.siteData.septicTankZone} | OHT: ${project.siteData.overheadTankZone}`),
    ],
    [
      'Vertical Circulation',
      sanitizePdfText(`Stair: ${project.buildingData.staircaseDirection} (${project.buildingData.staircaseRotation}) | Lift: ${project.buildingData.liftDirection}`),
      'Services & Parking',
      sanitizePdfText(`Parking: ${project.buildingData.parkingZone} | Elec: ${project.buildingData.electricalPanelZone} | Plumbing: ${project.buildingData.plumbingShaftZone}`),
    ],
  ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    body: siteRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: PALETTE.charcoal,
      lineColor: PALETTE.hairline,
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: PALETTE.ivory, cellWidth: 32, textColor: PALETTE.muted },
      1: { cellWidth: 58 },
      2: { fontStyle: 'bold', fillColor: PALETTE.ivory, cellWidth: 30, textColor: PALETTE.muted },
      3: { cellWidth: 60 },
    },
  });

  const afterSiteTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 24;
  cursorY = afterSiteTableY + 4;

  // Brahmasthan & Multi-Floor Note
  const brahmaSummary = sanitizePdfText(
    `Brahmasthan (${analysis.brahmasthanStatus.clearPercentage}% clear): ${analysis.brahmasthanStatus.summary}` +
      (analysis.multiFloorInsights[0] ? ` ${analysis.multiFloorInsights[0]}` : '')
  );
  const brahmaLines = doc.splitTextToSize(brahmaSummary, contentW - 8);
  const noteH = brahmaLines.length * 3.8 + 5;
  ensureSpace(noteH + 4);
  doc.setFillColor(...PALETTE.brassSoft);
  doc.setDrawColor(...PALETTE.brass);
  doc.setLineWidth(0.3);
  doc.rect(margin, cursorY, contentW, noteH, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...PALETTE.charcoal);
  doc.text(brahmaLines, margin + 4, cursorY + 4.5);
  cursorY += noteH + 6;

  /* ============================================================================
     SECTION 03: VECTOR FLOOR PLAN PLATES (ALL FLOORS)
     ============================================================================ */
  const populatedFloors = includePlanPlate
    ? project.floors.filter((fl) => fl.rooms.length > 0)
    : [];
  if (populatedFloors.length > 0) {
    populatedFloors.forEach((fl, flIdx) => {
      const plateH = 68;
      ensureSpace(plateH + 14);
      drawSectionHeading(
        populatedFloors.length > 1 ? `03.${flIdx + 1}` : '03',
        `Annotated Architectural Plan Plate - ${fl.label}`
      );
      drawVectorFloorPlanPlate(
        doc,
        fl,
        analysis,
        project.northAngleDeg,
        margin,
        cursorY,
        contentW,
        plateH
      );
      cursorY += plateH + 8;
    });
  }

  /* ============================================================================
     SECTION 04: ROOM-BY-ROOM DIRECTIONAL, COLOUR & ERGONOMIC SCHEDULE
     ============================================================================ */
  drawSectionHeading('04', 'Room-by-Room Directional, Material & Ergonomic Schedule');

  const roomRows = analysis.roomAnalyses.map((r) => [
    sanitizePdfText(project.floors.length > 1 ? `${r.roomName} (${r.floorLabel})` : r.roomName),
    sanitizePdfText(r.direction16),
    sanitizePdfText(r.idealZones.join('/')),
    `${r.areaSqFt}`,
    `${r.score}`,
    sanitizePdfText(r.status.toUpperCase()),
    sanitizePdfText(
      `${r.colourRecommendation[0]?.name || 'Neutral'} (${r.colourRecommendation[0]?.hex || ''}) | ${r.materialRecommendation[0] || ''}`
    ),
    sanitizePdfText(r.recommendedArrangement),
  ]);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin, bottom: 20 },
    head: [['Room', 'Zone', 'Ideal', 'SqFt', 'Score', 'Status', 'Colour & Material', 'Arrangement Guidance']],
    body: roomRows,
    theme: 'grid',
    headStyles: {
      fillColor: PALETTE.forest,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: 7,
      cellPadding: 2.2,
    },
    styles: {
      font: 'helvetica',
      fontSize: 6.8,
      cellPadding: 2,
      textColor: PALETTE.charcoal,
      lineColor: PALETTE.hairline,
      lineWidth: 0.22,
      valign: 'top',
    },
    alternateRowStyles: {
      fillColor: PALETTE.ivory,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 27 },
      1: { font: 'courier', cellWidth: 11, halign: 'center' },
      2: { font: 'courier', cellWidth: 16, halign: 'center' },
      3: { font: 'courier', cellWidth: 11, halign: 'right' },
      4: { font: 'courier', fontStyle: 'bold', cellWidth: 11, halign: 'right', textColor: PALETTE.forest },
      5: { font: 'courier', cellWidth: 15, halign: 'center' },
      6: { cellWidth: 36 },
      7: { cellWidth: 53 },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 5) {
        const raw = String(data.cell.raw || '').toLowerCase() as SeverityLevel;
        data.cell.styles.textColor = severityColor(raw);
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) + 8;

  /* ============================================================================
     SECTION 03B: SITE BOUNDARY, SETBACK ENVELOPE & TRUE NORTH OVERLAY
     ============================================================================ */
  const primaryFloorForOverlay = project.floors[0];
  if (includeSiteOverlay && primaryFloorForOverlay) {
    const plateH = 72;
    if (cursorY > footerLimitY - plateH - 16) {
      doc.addPage();
      cursorY = 22;
    }
    drawSectionHeading(
      '03B',
      project.siteData.plotBoundaryFt && project.siteData.plotBoundaryFt.length >= 3
        ? 'Traced Satellite Site Boundary & Setback Envelope'
        : 'Site Plot Envelope, Setbacks & True North Overlay'
    );

    const fBounds = getFloorBounds(primaryFloorForOverlay);
    const resolved = resolveSitePolygonFt(project.siteData, fBounds.width, fBounds.height);
    const pBounds = computePolygonBounds(resolved.polygonFt);

    // Outer card frame
    doc.setFillColor(...PALETTE.ivory);
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.35);
    doc.rect(margin, cursorY, contentW, plateH, 'FD');

    const mapBoxW = 104;
    const mapPad = 7;
    const scale = Math.min(
      (mapBoxW - mapPad * 2) / Math.max(1, pBounds.width),
      (plateH - mapPad * 2) / Math.max(1, pBounds.height)
    );
    const ox = margin + (mapBoxW - pBounds.width * scale) / 2;
    const oy = cursorY + (plateH - pBounds.height * scale) / 2;
    const mx = (px: number) => ox + (px - pBounds.minX) * scale;
    const my = (py: number) => oy + (py - pBounds.minY) * scale;

    // Draw outer parcel polygon segments
    if (resolved.polygonFt.length >= 3) {
      doc.setDrawColor(...PALETTE.brass);
      doc.setLineWidth(0.8);
      for (let i = 0; i < resolved.polygonFt.length; i++) {
        const a = resolved.polygonFt[i];
        const b = resolved.polygonFt[(i + 1) % resolved.polygonFt.length];
        doc.line(mx(a.x), my(a.y), mx(b.x), my(b.y));
        const edgeLen = project.siteData.plotEdgeLengthsFt?.[i];
        if (edgeLen) {
          doc.setFont('courier', 'normal');
          doc.setFontSize(5.5);
          doc.setTextColor(...PALETTE.muted);
          doc.text(`${edgeLen.toFixed(0)}'`, (mx(a.x) + mx(b.x)) / 2, (my(a.y) + my(b.y)) / 2 - 1, {
            align: 'center',
          });
        }
      }
    }

    // Draw inward setback polygon dashed
    if (resolved.insetFt.length >= 3) {
      doc.setDrawColor(...PALETTE.forest);
      doc.setLineWidth(0.35);
      doc.setLineDashPattern([1.5, 1.2], 0);
      for (let i = 0; i < resolved.insetFt.length; i++) {
        const a = resolved.insetFt[i];
        const b = resolved.insetFt[(i + 1) % resolved.insetFt.length];
        doc.line(mx(a.x), my(a.y), mx(b.x), my(b.y));
      }
      doc.setLineDashPattern([], 0);
    }

    // Draw building footprint box seated inside parcel
    doc.setFillColor(...PALETTE.forestLight);
    doc.setDrawColor(...PALETTE.forest);
    doc.setLineWidth(0.5);
    doc.rect(
      mx(resolved.offsetXFt),
      my(resolved.offsetYFt),
      fBounds.width * scale,
      fBounds.height * scale,
      'FD'
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(...PALETTE.forest);
    doc.text(
      'BLDG',
      mx(resolved.offsetXFt) + (fBounds.width * scale) / 2,
      my(resolved.offsetYFt) + (fBounds.height * scale) / 2 + 1.2,
      { align: 'center' }
    );

    // Compact True North Compass Rose in top-right of map area
    const cx = margin + mapBoxW - 9;
    const cy = cursorY + 10;
    const nRad = ((project.northAngleDeg - 90) * Math.PI) / 180;
    doc.setDrawColor(...PALETTE.charcoal);
    doc.setLineWidth(0.3);
    doc.circle(cx, cy, 5, 'S');
    doc.setDrawColor(...PALETTE.critical);
    doc.setLineWidth(0.65);
    doc.line(cx, cy, cx + Math.cos(nRad) * 4.5, cy + Math.sin(nRad) * 4.5);
    doc.setFont('courier', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(...PALETTE.critical);
    doc.text('N', cx + Math.cos(nRad) * 6.5, cy + Math.sin(nRad) * 6.5 + 1.2, { align: 'center' });

    // Right column: Site metadata & corner cut check
    const infoX = margin + mapBoxW + 4;
    let infoY = cursorY + 9;
    const cornerNotes = resolved.isTraced
      ? detectCornerDeficits(resolved.polygonFt, project.northAngleDeg)
      : ['Standard rectangular plot envelope'];

    const lines: Array<[string, string]> = [
      ['Source', resolved.isTraced ? `Traced Satellite Polygon (${resolved.polygonFt.length} pts)` : 'Derived Rectangular Envelope'],
      ['Plot Shape', sanitizePdfText(project.siteData.plotShape.replace(/_/g, ' ').toUpperCase())],
      ['Plot Area', `${project.plotAreaSqFt.toLocaleString()} sq ft (${project.builtUpAreaSqFt.toLocaleString()} sq ft built-up)`],
      ['True North', `${project.northAngleDeg}° CW (${project.northConfirmed ? 'Confirmed' : 'Pending'})`],
      ['Setbacks (ft)', `F ${project.siteData.setbackFrontFt ?? 8}' | R ${project.siteData.setbackRearFt ?? 6}' | L ${project.siteData.setbackLeftFt ?? 5}' | Rgt ${project.siteData.setbackRightFt ?? 7}'`],
      ['Road Sides', sanitizePdfText(project.siteData.roadSides.join(', ') || 'Not specified')],
      ['Geo Anchor', project.siteData.geoCoordinates ? `${project.siteData.geoCoordinates.lat.toFixed(5)}, ${project.siteData.geoCoordinates.lng.toFixed(5)}` : 'Unpinned'],
      ['Corner Check', sanitizePdfText(cornerNotes.join(' | '))],
    ];

    lines.forEach(([k, v]) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...PALETTE.muted);
      doc.text(k, infoX, infoY);
      doc.setFont('courier', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(...PALETTE.charcoal);
      doc.text(v, infoX + 24, infoY, { maxWidth: contentW - mapBoxW - 30 });
      infoY += 7.2;
    });

    cursorY += plateH + 8;
  }

  /* ============================================================================
     SECTION 03C: BEFORE VS AFTER LAYOUT & SCORE COMPARISON PLATE
     ============================================================================ */
  if (includeBeforeAfter && primaryFloorForOverlay) {
    const compH = 68;
    if (cursorY > footerLimitY - compH - 18) {
      doc.addPage();
      cursorY = 22;
    }
    const beforeFloor = beforeSnapshot?.snapshot?.floors?.[0] || primaryFloorForOverlay;
    const beforeScore = beforeSnapshot ? beforeSnapshot.overallScore : analysis.overallScore;
    const afterScore = beforeSnapshot ? analysis.overallScore : analysis.projectedScoreWithRemedies;
    const delta = Math.round(afterScore - beforeScore);
    const beforeLabel = beforeSnapshot
      ? `BEFORE: ${sanitizePdfText(beforeSnapshot.label)}`
      : 'BEFORE: CURRENT BASELINE';
    const afterLabel = beforeSnapshot
      ? 'AFTER: CURRENT REVISION'
      : 'AFTER: WITH SELECTED REMEDIES';

    drawSectionHeading(
      '03C',
      `Before vs After Comparison (${delta >= 0 ? '+' : ''}${delta} pts Impact)`
    );

    const drawMiniSchematic = (
      fl: FloorPlan,
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      title: string,
      scoreVal: number,
      accent: Rgb
    ) => {
      doc.setFillColor(...PALETTE.ivory);
      doc.setDrawColor(...PALETTE.hairline);
      doc.setLineWidth(0.35);
      doc.rect(rx, ry, rw, rh, 'FD');

      doc.setFillColor(...accent);
      doc.rect(rx, ry, rw, 6.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(...PALETTE.white);
      doc.text(title, rx + 3, ry + 4.5, { maxWidth: rw - 24 });
      doc.setFont('courier', 'bold');
      doc.text(`${scoreVal}/100`, rx + rw - 3, ry + 4.5, { align: 'right' });

      const fb = getFloorBounds(fl);
      const pad = 5.5;
      const sc = Math.min(
        (rw - pad * 2) / Math.max(1, fb.width),
        (rh - 11 - pad) / Math.max(1, fb.height)
      );
      const ox = rx + (rw - fb.width * sc) / 2;
      const oy = ry + 9.5 + (rh - 12 - fb.height * sc) / 2;
      fl.rooms.forEach((rm) => {
        doc.setFillColor(...PALETTE.white);
        doc.setDrawColor(...PALETTE.forest);
        doc.setLineWidth(0.28);
        doc.rect(ox + (rm.x - fb.minX) * sc, oy + (rm.y - fb.minY) * sc, rm.width * sc, rm.height * sc, 'FD');
        if (rm.width * sc > 8 && rm.height * sc > 5) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(4.5);
          doc.setTextColor(...PALETTE.charcoal);
          doc.text(
            sanitizePdfText(rm.name.slice(0, 10)),
            ox + (rm.x - fb.minX + rm.width / 2) * sc,
            oy + (rm.y - fb.minY + rm.height / 2) * sc + 0.8,
            { align: 'center' }
          );
        }
      });
    };

    const gap = 8;
    const halfW = (contentW - gap) / 2;
    drawMiniSchematic(beforeFloor, margin, cursorY, halfW, compH - 12, beforeLabel, beforeScore, PALETTE.muted);
    drawMiniSchematic(
      primaryFloorForOverlay,
      margin + halfW + gap,
      cursorY,
      halfW,
      compH - 12,
      afterLabel,
      afterScore,
      PALETTE.forest
    );

    // Compact delta caption strip
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...PALETTE.forest);
    const remediesNote = beforeSnapshot
      ? `Rooms: ${beforeFloor.rooms.length} -> ${primaryFloorForOverlay.rooms.length} | North: ${beforeSnapshot.northAngleDeg}° -> ${project.northAngleDeg}°`
      : `Selected Remedies Applied: ${(project.selectedRemedies || []).length} | Brahmasthan Clarity: ${analysis.brahmasthanStatus.clearPercentage}%`;
    doc.text(
      sanitizePdfText(`Score Change: ${beforeScore} -> ${afterScore} (${delta >= 0 ? '+' : ''}${delta} pts) | ${remediesNote}`),
      margin,
      cursorY + compH - 6.5
    );

    cursorY += compH + 2;
  }

  /* ============================================================================
     SECTION 04A: ROOM-BY-CARDINAL-ZONE VASTU COMPLIANCE MATRIX (9-ZONE)
     ============================================================================ */
  if (includeComplianceMatrix && analysis.roomAnalyses.length > 0) {
    const dossierMatrix = buildRoomComplianceMatrix(project, analysis, '9_zone');
    if (dossierMatrix.rows.length > 0) {
      if (cursorY > footerLimitY - 56) {
        doc.addPage();
        cursorY = 22;
      }
      drawSectionHeading(
        '04A',
        `Room-by-Cardinal-Zone Vastu Compliance Matrix (Index ${dossierMatrix.kpis.overallMatrixIndex}/100)`
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...PALETTE.muted);
      doc.text(
        sanitizePdfText(
          `Suitability scores (0-100) across all 8 cardinal sectors plus Brahmasthan Center. Bold framed cell [C] marks current placement; * marks optimal zone.`
        ),
        margin,
        cursorY
      );
      cursorY += 4.5;

      const matHead = [
        'Room',
        'Cur',
        'Gap',
        ...dossierMatrix.columns.map((c) => c.shortLabel),
      ];

      const matBody = dossierMatrix.rows.map((row) => [
        sanitizePdfText(project.floors.length > 1 ? `${row.roomName} (${row.floorLabel})` : row.roomName),
        `${row.currentZoneCode} ${row.currentScore}`,
        row.potentialGain > 0 ? `+${row.potentialGain}` : '0',
        ...dossierMatrix.columns.map((c) => {
          const cell = row.cells[c.code];
          if (!cell) return '-';
          const suffix = cell.isCurrent ? ' [C]' : cell.isBest ? '*' : '';
          return `${cell.score}${suffix}`;
        }),
      ]);

      // Footer summary row: Zone occupied averages
      matBody.push([
        'ZONE OCCUPIED AVG',
        `${dossierMatrix.kpis.overallMatrixIndex}`,
        `+${dossierMatrix.kpis.averageGapToIdeal}`,
        ...dossierMatrix.columns.map((c) => {
          const s = dossierMatrix.columnSummaries[c.code];
          return s?.averageOccupiedScore !== null && s?.averageOccupiedScore !== undefined
            ? `${s.averageOccupiedScore}`
            : '-';
        }),
      ]);

      const summaryRowIdx = matBody.length - 1;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: margin, right: margin, bottom: 20 },
        head: [matHead],
        body: matBody,
        theme: 'grid',
        headStyles: {
          fillColor: PALETTE.forest,
          textColor: PALETTE.white,
          fontStyle: 'bold',
          fontSize: 6.6,
          cellPadding: 1.8,
          halign: 'center',
        },
        styles: {
          font: 'courier',
          fontSize: 6.4,
          cellPadding: 1.7,
          textColor: PALETTE.charcoal,
          lineColor: PALETTE.hairline,
          lineWidth: 0.2,
          halign: 'center',
          valign: 'middle',
        },
        tableWidth: contentW,
        columnStyles: {
          0: { font: 'helvetica', fontStyle: 'bold', minCellWidth: 32, halign: 'left' },
          1: { font: 'courier', fontStyle: 'bold', cellWidth: 16, halign: 'center' },
          2: { font: 'courier', cellWidth: 10, halign: 'right' },
          3: { cellWidth: 13.0, halign: 'center' },
          4: { cellWidth: 13.0, halign: 'center' },
          5: { cellWidth: 13.0, halign: 'center' },
          6: { cellWidth: 13.0, halign: 'center' },
          7: { cellWidth: 13.0, halign: 'center' },
          8: { cellWidth: 13.0, halign: 'center' },
          9: { cellWidth: 13.0, halign: 'center' },
          10: { cellWidth: 13.0, halign: 'center' },
          11: { cellWidth: 13.0, halign: 'center' },
        },
        didParseCell: (data) => {
          if (data.section !== 'body') return;
          if (data.row.index === summaryRowIdx) {
            data.cell.styles.fillColor = PALETTE.forestLight;
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = PALETTE.forest;
            return;
          }
          const row = dossierMatrix.rows[data.row.index];
          if (!row) return;
          if (data.column.index >= 3) {
            const col = dossierMatrix.columns[data.column.index - 3];
            const cell = col ? row.cells[col.code] : undefined;
            if (cell) {
              const st = matrixTierStyle(cell.tier);
              data.cell.styles.fillColor = st.fill;
              data.cell.styles.textColor = st.text;
              if (cell.isCurrent || cell.isBest) {
                data.cell.styles.fontStyle = 'bold';
              }
            }
          }
        },
        didDrawCell: (data) => {
          if (data.section !== 'body' || data.row.index === summaryRowIdx || data.column.index < 3) return;
          const row = dossierMatrix.rows[data.row.index];
          const col = dossierMatrix.columns[data.column.index - 3];
          const cell = row && col ? row.cells[col.code] : undefined;
          if (cell?.isCurrent) {
            doc.setDrawColor(...PALETTE.forest);
            doc.setLineWidth(0.55);
            doc.rect(
              data.cell.x + 0.3,
              data.cell.y + 0.3,
              data.cell.width - 0.6,
              data.cell.height - 0.6,
              'S'
            );
          }
        },
      });

      cursorY =
        ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) + 8;
    }
  }

  /* ============================================================================
     SECTION 04B: FURNITURE VASTU AUDIT & WHAT-TO-CHANGE ACTION SCHEDULE
     ============================================================================ */
  if (analysis.furnitureAudit && analysis.furnitureAudit.items.length > 0) {
    drawSectionHeading(
      '04B',
      `Furniture Vastu Audit & Relocation Schedule (Score ${analysis.furnitureAudit.furnitureVastuScore} -> ${analysis.furnitureAudit.projectedFixedScore}/100)`
    );

    const furnRows = analysis.furnitureAudit.items.slice(0, 36).map((item) => [
      sanitizePdfText(item.roomName),
      sanitizePdfText(`${item.itemName}${item.isDetectedExisting ? ' [Detected]' : ''}`),
      item.severity === 'critical'
        ? 'CRITICAL'
        : item.severity === 'needs_change'
          ? 'CHANGE'
          : 'ALIGNED',
      sanitizePdfText(item.currentIssue),
      sanitizePdfText(item.severity === 'optimal' ? 'Verified aligned - no move needed.' : item.whatToChange),
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin, bottom: 20 },
      head: [['Room', 'Furniture', 'Status', 'Current Condition', 'What to Change (Before -> After)']],
      body: furnRows,
      theme: 'grid',
      headStyles: {
        fillColor: PALETTE.forest,
        textColor: PALETTE.white,
        fontStyle: 'bold',
        fontSize: 7,
        cellPadding: 2.1,
      },
      styles: {
        font: 'helvetica',
        fontSize: 6.7,
        cellPadding: 2,
        textColor: PALETTE.charcoal,
        lineColor: PALETTE.hairline,
        lineWidth: 0.22,
        valign: 'top',
      },
      alternateRowStyles: {
        fillColor: PALETTE.ivory,
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 26 },
        1: { cellWidth: 30 },
        2: { font: 'courier', fontStyle: 'bold', cellWidth: 18, halign: 'center' },
        3: { cellWidth: 50 },
        4: { cellWidth: 56 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 2) {
          const val = String(data.cell.raw || '');
          if (val === 'CRITICAL') data.cell.styles.textColor = PALETTE.critical;
          else if (val === 'CHANGE') data.cell.styles.textColor = PALETTE.moderate;
          else data.cell.styles.textColor = PALETTE.optimal;
        }
      },
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 26) + 8;
  }

  /* ============================================================================
     SECTION 05: IDENTIFIED VASTU CONCERNS & THREE-TIER PRACTICAL REMEDIES
     ============================================================================ */
  drawSectionHeading('05', 'Identified Concerns & Three-Tier Practical Remedies');

  if (analysis.concerns.length === 0) {
    ensureSpace(12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...PALETTE.optimal);
    doc.text(
      'No critical, moderate, or minor Vastu concerns were detected for the current calibrated plan.',
      margin,
      cursorY
    );
    cursorY += 8;
  } else {
    for (let i = 0; i < analysis.concerns.length; i++) {
      const c = analysis.concerns[i];
      const chosen = project.selectedRemedies.find((s) => s.concernId === c.id);

      const explainLines = doc.splitTextToSize(sanitizePdfText(c.explanation), contentW - 8);
      const headerCardH = 11 + explainLines.length * 3.5;

      // Keep concern header + its 3-option table cleanly together where possible
      ensureSpace(headerCardH + 34);

      doc.setFillColor(...severityFillTint(c.severity));
      doc.setDrawColor(...severityColor(c.severity));
      doc.setLineWidth(0.35);
      doc.rect(margin, cursorY, contentW, headerCardH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...PALETTE.charcoal);
      doc.text(sanitizePdfText(`${i + 1}. ${c.title}`), margin + 3.5, cursorY + 5);

      doc.setFont('courier', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...severityColor(c.severity));
      doc.text(
        sanitizePdfText(`${c.severity.toUpperCase()} | ${c.actualZone} -> ${c.idealZones.join('/')}`),
        pageW - margin - 3.5,
        cursorY + 5,
        { align: 'right' }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...PALETTE.charcoal);
      doc.text(explainLines, margin + 3.5, cursorY + 9.2);

      cursorY += headerCardH + 1.5;

      const remedyRows = c.options.map((o) => {
        const isSelected = chosen?.optionTier === o.tier;
        return [
          sanitizePdfText(
            `Option ${o.tier}\n${o.tierLabel}${isSelected ? '\n[SELECTED]' : ''}`
          ),
          sanitizePdfText(`${o.title}: ${o.description}`),
          sanitizePdfText(
            `Cost: ${o.costCategory}\nWork: ${o.constructionRequired ? 'Structural' : 'Non-structural'}\nEst. Gain: +${o.expectedScoreGain} pts`
          ),
        ];
      });

      autoTable(doc, {
        startY: cursorY,
        margin: { left: margin, right: margin, bottom: 20 },
        body: remedyRows,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 6.8,
          cellPadding: 2.1,
          textColor: PALETTE.charcoal,
          lineColor: PALETTE.hairline,
          lineWidth: 0.22,
          valign: 'top',
        },
        columnStyles: {
          0: { fontStyle: 'bold', cellWidth: 34, fillColor: PALETTE.ivory },
          1: { cellWidth: 112 },
          2: { font: 'courier', fontSize: 6.4, cellWidth: 34, textColor: PALETTE.muted },
        },
        didParseCell: (data) => {
          const opt = c.options[data.row.index];
          if (opt && chosen?.optionTier === opt.tier) {
            data.cell.styles.fillColor = PALETTE.forestLight;
            if (data.column.index === 0) {
              data.cell.styles.textColor = PALETTE.forest;
            }
          }
        },
      });

      cursorY =
        ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 24) + 5;
    }
  }

  /* ============================================================================
     SECTION 05B: REMEDY COST BOQ & EXECUTION TIMELINE SCHEDULE
     ============================================================================ */
  const boqReport = computeRemedyBoqReport(project, analysis);
  if (boqReport.items.length > 0) {
    const curPrefix = boqReport.currency === 'INR' ? 'INR ' : 'USD ';
    const fmtAmt = (val: number) => `${curPrefix}${Math.round(val).toLocaleString('en-US')}`;

    drawSectionHeading(
      '05B',
      `Remedy Cost BOQ & Execution Timeline (${boqReport.totalDurationDays}d | ${boqReport.completionPct}% Complete)`
    );

    const boqSummaryRows = [
      [
        'Scope & City Index',
        sanitizePdfText(`${boqReport.scopeMode === 'selected_only' ? 'Selected Remedies' : 'Full Recommended Plan'} | ${boqReport.cityPresetLabel}`),
        'Schedule Window',
        sanitizePdfText(`${boqReport.projectStartDate} -> ${boqReport.projectEndDate} (${boqReport.totalDurationWeeks} wks)`),
      ],
      [
        'Material / Labor Split',
        sanitizePdfText(`${fmtAmt(boqReport.materialDisplay)} Mat | ${fmtAmt(boqReport.laborDisplay)} Lab`),
        `Contingency (${boqReport.contingencyPercent}%) & GST (${boqReport.gstPercent}%)`,
        sanitizePdfText(`${fmtAmt(boqReport.contingencyDisplay)} + ${fmtAmt(boqReport.gstDisplay)}`),
      ],
      [
        'Estimated Grand Total',
        sanitizePdfText(fmtAmt(boqReport.grandTotalDisplay)),
        'Execution Health',
        sanitizePdfText(`${boqReport.completionPct}% done | ${boqReport.criticalPathIds.length} critical | ${boqReport.delayedTaskCount} delayed`),
      ],
    ];

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin, bottom: 20 },
      body: boqSummaryRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: 2.1,
        textColor: PALETTE.charcoal,
        lineColor: PALETTE.hairline,
        lineWidth: 0.22,
      },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: PALETTE.ivory, cellWidth: 34, textColor: PALETTE.muted },
        1: { cellWidth: 56 },
        2: { fontStyle: 'bold', fillColor: PALETTE.ivory, cellWidth: 36, textColor: PALETTE.muted },
        3: { cellWidth: 54 },
      },
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 24) + 4;

    // 4-Phase Execution Milestone Progress Summary
    const phaseRows = boqReport.phases
      .filter((ph) => ph.itemCount > 0)
      .map((ph) => [
        `Phase ${ph.phase}`,
        sanitizePdfText(ph.label),
        `${ph.itemCount} tasks`,
        sanitizePdfText(`${ph.startDateIso} -> ${ph.endDateIso}`),
        `${ph.progressPct}%`,
        sanitizePdfText(fmtAmt(ph.costDisplay)),
      ]);
    if (phaseRows.length > 0) {
      autoTable(doc, {
        startY: cursorY,
        margin: { left: margin, right: margin, bottom: 20 },
        head: [['Phase', 'Milestone Scope', 'Tasks', 'Window', 'Completion', 'Phase Budget']],
        body: phaseRows,
        theme: 'grid',
        headStyles: {
          fillColor: PALETTE.brass,
          textColor: PALETTE.white,
          fontStyle: 'bold',
          fontSize: 6.8,
          cellPadding: 1.9,
        },
        styles: {
          font: 'helvetica',
          fontSize: 6.6,
          cellPadding: 1.8,
          textColor: PALETTE.charcoal,
          lineColor: PALETTE.hairline,
          lineWidth: 0.2,
        },
        columnStyles: {
          0: { font: 'courier', fontStyle: 'bold', cellWidth: 18 },
          1: { cellWidth: 58 },
          2: { font: 'courier', cellWidth: 18, halign: 'center' },
          3: { font: 'courier', cellWidth: 38 },
          4: { font: 'courier', fontStyle: 'bold', cellWidth: 22, halign: 'center', textColor: PALETTE.forest },
          5: { font: 'courier', cellWidth: 26, halign: 'right' },
        },
      });
      cursorY =
        ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 20) + 4;
    }

    const timelineRows = boqReport.items.slice(0, 28).map((it) => [
      `P${it.phase}`,
      sanitizePdfText(`${it.concernTitle} (${it.targetName})`),
      sanitizePdfText(it.contractor),
      sanitizePdfText(`${it.startDateIso} -> ${it.endDateIso} (${it.durationDays}d)`),
      it.isCriticalPath ? 'CRITICAL' : `${it.slackDays}d slack`,
      it.isDelayed ? `DELAYED +${it.delayDays}d` : `${it.progressPct}%`,
      sanitizePdfText(
        fmtAmt(
          boqReport.currency === 'USD' ? Math.round(it.totalInr / 84) : it.totalInr
        )
      ),
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin, bottom: 20 },
      head: [['Ph', 'Remedy Task & Space', 'Contractor Lead', 'Schedule', 'CPM', 'Progress', 'Est. Cost']],
      body: timelineRows,
      theme: 'grid',
      headStyles: {
        fillColor: PALETTE.forest,
        textColor: PALETTE.white,
        fontStyle: 'bold',
        fontSize: 6.8,
        cellPadding: 2,
      },
      styles: {
        font: 'helvetica',
        fontSize: 6.5,
        cellPadding: 1.9,
        textColor: PALETTE.charcoal,
        lineColor: PALETTE.hairline,
        lineWidth: 0.2,
        valign: 'top',
      },
      alternateRowStyles: { fillColor: PALETTE.ivory },
      columnStyles: {
        0: { font: 'courier', fontStyle: 'bold', cellWidth: 10, halign: 'center' },
        1: { cellWidth: 48 },
        2: { cellWidth: 32 },
        3: { font: 'courier', cellWidth: 34 },
        4: { font: 'courier', cellWidth: 16, halign: 'center' },
        5: { font: 'courier', fontStyle: 'bold', cellWidth: 18, halign: 'center' },
        6: { font: 'courier', cellWidth: 22, halign: 'right' },
      },
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) + 6;
  }

  /* ============================================================================
     SECTION 06: CONSTRAINTS, METHODOLOGY, SOURCES & ENGINEERING DISCLAIMER
     ============================================================================ */
  ensureSpace(38);
  drawSectionHeading('06', 'Constraints, Classical Sources & Engineering Disclaimer');

  const metaBlocks: { label: string; body: string }[] = [
    {
      label: 'Active Vastu Framework & Primary Texts:',
      body: `${school.name} (${school.primarySources.join(', ')}). ${school.remedyPhilosophy}`,
    },
    {
      label: 'Declared Project Constraints:',
      body:
        project.constraints && project.constraints.length > 0
          ? project.constraints.join(' | ')
          : 'No structural or site restrictions declared.',
    },
    {
      label: 'Scoring Methodology & Professional Disclaimer:',
      body: analysis.methodologyNote,
    },
  ];

  if (analysis.missingInformation.length > 0) {
    metaBlocks.push({
      label: 'Pending Verifications / Assumptions:',
      body: analysis.missingInformation.join(' '),
    });
  }

  for (const block of metaBlocks) {
    const lines = doc.splitTextToSize(sanitizePdfText(block.body), contentW);
    ensureSpace(lines.length * 3.6 + 6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...PALETTE.charcoal);
    doc.text(sanitizePdfText(block.label), margin, cursorY);
    cursorY += 3.6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...PALETTE.muted);
    doc.text(lines, margin, cursorY);
    cursorY += lines.length * 3.5 + 3;
  }

  /* ============================================================================
     SECTION 07: ARCHITECTURAL CERTIFICATION & SIGN-OFF
     ============================================================================ */
  ensureSpace(42);
  drawSectionHeading('07', 'Architectural Certification & Practice Sign-Off');

  doc.setFillColor(...PALETTE.ivory);
  doc.setDrawColor(...PALETTE.hairline);
  doc.setLineWidth(0.35);
  doc.rect(margin, cursorY, contentW, 30, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...PALETTE.charcoal);
  doc.text(firmName, margin + 5, cursorY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.muted);
  doc.text(
    sanitizePdfText(`Issued by: ${consultantName} (${architectTitle})`),
    margin + 5,
    cursorY + 12.2
  );
  if (councilReg) {
    doc.text(sanitizePdfText(`Practice Registration: ${councilReg}`), margin + 5, cursorY + 17);
  }
  if (studioContact) {
    doc.text(studioContact.slice(0, 74), margin + 5, cursorY + 21.8);
  }
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.text(
    sanitizePdfText(`DOC REF: ${docRef}  |  CERTIFIED ON: ${generatedDate}`),
    margin + 5,
    cursorY + 26.5
  );

  // Right-side Architect Signature Box
  const sigBoxX = pageW - margin - 62;
  const sigUrl = profile?.architectSignatureDataUrl;
  if (sigUrl && sigUrl.startsWith('data:image/')) {
    try {
      const sigProps = doc.getImageProperties(sigUrl);
      const sScale = Math.min(48 / Math.max(1, sigProps.width), 14 / Math.max(1, sigProps.height));
      const sW = Math.max(10, sigProps.width * sScale);
      const sH = Math.max(5, sigProps.height * sScale);
      doc.addImage(sigUrl, 'PNG', sigBoxX + (56 - sW) / 2, cursorY + 18 - sH, sW, sH, undefined, 'FAST');
    } catch {
      // ignore signature image errors
    }
  }
  doc.setDrawColor(...PALETTE.charcoal);
  doc.setLineWidth(0.35);
  doc.line(sigBoxX, cursorY + 19.5, sigBoxX + 56, cursorY + 19.5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...PALETTE.charcoal);
  doc.text(consultantName.slice(0, 30), sigBoxX + 28, cursorY + 23.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(...PALETTE.muted);
  doc.text(architectTitle.slice(0, 34), sigBoxX + 28, cursorY + 27, { align: 'center' });
  cursorY += 34;

  /* ============================================================================
     RUNNING ARCHITECTURAL HEADER (PAGES 2+) & FOOTER (ALL PAGES)
     ============================================================================ */
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    if (p > 1) {
      doc.setFillColor(...PALETTE.forest);
      doc.rect(0, 0, pageW, 1.5, 'F');

      doc.setFont('courier', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...PALETTE.forest);
      doc.text(sanitizePdfText(firmName.toUpperCase()), margin, 10.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...PALETTE.muted);
      doc.text(
        sanitizePdfText(`${project.name}  |  Score ${analysis.overallScore}/100`),
        pageW - margin,
        10.5,
        { align: 'right' }
      );

      doc.setDrawColor(...PALETTE.hairline);
      doc.setLineWidth(0.3);
      doc.line(margin, 13, pageW - margin, 13);
    }

    // Footer on every page
    const footY = pageH - 10;
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.25);
    doc.line(margin, footY - 4, pageW - margin, footY - 4);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...PALETTE.muted);
    const footerLead = isWhiteLabel ? firmName : docRef;
    doc.text(
      sanitizePdfText(`${footerLead}  |  ${school.shortName}  |  Architectural Advisory Only`),
      margin,
      footY
    );
    doc.text(`PAGE ${p} OF ${totalPages}`, pageW - margin, footY, { align: 'right' });
  }

  const safeSlug = project.name
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'Vastu_Project';
  const fileName = `${safeSlug}_Architectural_Vastu_Dossier.pdf`;

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return {
    blob,
    blobUrl,
    fileName,
    pageCount: totalPages,
  };
}

export function exportArchitecturalPdfDossier(input: PdfDossierInput): string {
  const artifact = generateArchitecturalPdfDossier(input);
  const a = document.createElement('a');
  a.href = artifact.blobUrl;
  a.download = artifact.fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(artifact.blobUrl), 4000);
  return artifact.fileName;
}

/* ============================================================================
   STANDALONE LANDSCAPE ROOM VASTU COMPLIANCE MATRIX PDF (9-ZONE & 16-ZONE)
   ============================================================================ */
export function generateComplianceMatrixPdf({
  project,
  analysis,
  profile = null,
  granularity = '9_zone',
  floorFilterId,
}: ComplianceMatrixPdfInput): PdfDossierArtifact {
  const fullMatrix: RoomComplianceMatrixReport = buildRoomComplianceMatrix(
    project,
    analysis,
    granularity
  );
  const rows =
    floorFilterId && floorFilterId !== 'all'
      ? fullMatrix.rows.filter((r) => r.floorId === floorFilterId)
      : fullMatrix.rows;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth(); // 297mm
  const pageH = doc.internal.pageSize.getHeight(); // 210mm
  const margin = 12;
  const contentW = pageW - margin * 2; // 273mm

  const school = VASTU_SCHOOLS[project.vastuSchool] || VASTU_SCHOOLS.traditional_vastu_shastra;
  const firmName = sanitizePdfText(profile?.firmName || 'Sthapati Architectural Vastu Studio');
  const generatedDate = new Date(analysis.generatedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const docRef = `STH-MTX-${(project.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || '001'}`;
  const is16 = granularity === '16_zone';

  // Obsidian-Pine Masthead Banner
  doc.setFillColor(17, 25, 21); // #111915
  doc.rect(0, 0, pageW, 25, 'F');
  doc.setFillColor(...PALETTE.brass);
  doc.rect(0, 25, pageW, 1.0, 'F');

  let matrixTitleX = margin;
  if (profile?.firmLogoDataUrl && profile.firmLogoDataUrl.startsWith('data:image/')) {
    try {
      doc.setFillColor(...PALETTE.white);
      doc.roundedRect(margin, 3.8, 22, 16.5, 1.2, 1.2, 'F');
      const props = doc.getImageProperties(profile.firmLogoDataUrl);
      const scale = Math.min(19 / Math.max(1, props.width), 13.5 / Math.max(1, props.height));
      const dw = Math.max(4, props.width * scale);
      const dh = Math.max(4, props.height * scale);
      doc.addImage(
        profile.firmLogoDataUrl,
        'PNG',
        margin + (22 - dw) / 2,
        3.8 + (16.5 - dh) / 2,
        dw,
        dh,
        undefined,
        'FAST'
      );
      matrixTitleX = margin + 25.5;
    } catch {
      matrixTitleX = margin;
    }
  }

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(223, 192, 120); // #DFC078
  doc.text(
    sanitizePdfText(
      `ROOM VASTU COMPLIANCE MATRIX  |  ${is16 ? '16-ZONE MAHAVASTU + CENTER' : '9-ZONE CARDINAL + CENTER'}  |  ${firmName.toUpperCase()}`
    ),
    matrixTitleX,
    8.5
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(...PALETTE.white);
  doc.text(sanitizePdfText(project.name), matrixTitleX, 16.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(186, 200, 191);
  const floorScopeLabel =
    floorFilterId && floorFilterId !== 'all'
      ? project.floors.find((f) => f.id === floorFilterId)?.label || 'Selected Floor'
      : `${project.floors.length} Floor${project.floors.length === 1 ? '' : 's'}`;
  doc.text(
    sanitizePdfText(
      `Client: ${project.clientName || 'Private Commission'}  |  Scope: ${floorScopeLabel}  |  True North: ${project.northAngleDeg} deg  |  School: ${school.shortName}  |  ${generatedDate}`
    ),
    matrixTitleX,
    22
  );

  // Right-side score block inside masthead
  doc.setFont('courier', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(223, 192, 120);
  doc.text(`${fullMatrix.kpis.overallMatrixIndex}/100`, pageW - margin, 14.5, { align: 'right' });
  doc.setFont('courier', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(186, 200, 191);
  doc.text('MATRIX COMPLIANCE INDEX', pageW - margin, 20.5, { align: 'right' });

  // Executive KPI Ribbon
  let cursorY = 30;
  const kpiItems = [
    {
      label: 'ROOMS AUDITED',
      value: `${rows.length}`,
      sub: `${rows.filter((r) => r.currentScore >= 80).length} Optimal  |  ${rows.filter((r) => r.currentScore < 80).length} Needs Action`,
    },
    {
      label: 'OVERALL VASTU INDEX',
      value: `${analysis.overallScore}/100`,
      sub: `Projected w/ Remedies: ${analysis.projectedScoreWithRemedies}/100`,
    },
    {
      label: 'ZONES NEEDING ACTION',
      value: `${fullMatrix.kpis.zonesNeedingAction}`,
      sub: `Out of ${fullMatrix.columns.length} directional sectors`,
    },
    {
      label: 'MAX RELOCATION UPLIFT',
      value: `+${fullMatrix.kpis.maxRelocationUplift} pts`,
      sub: `Avg Gap to Ideal: +${fullMatrix.kpis.averageGapToIdeal} pts`,
    },
  ];

  const kpiW = (contentW - 9) / 4;
  kpiItems.forEach((k, idx) => {
    const kx = margin + idx * (kpiW + 3);
    doc.setFillColor(...PALETTE.ivory);
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.25);
    doc.rect(kx, cursorY, kpiW, 14.5, 'FD');

    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...PALETTE.muted);
    doc.text(k.label, kx + 3, cursorY + 4.5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...PALETTE.forest);
    doc.text(sanitizePdfText(k.value), kx + 3, cursorY + 9.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(...PALETTE.muted);
    doc.text(sanitizePdfText(k.sub), kx + 3, cursorY + 13.2);
  });

  cursorY += 18.5;

  // Build Matrix Table
  const headRow = [
    'Room & Floor',
    'Cur Zone',
    'Live',
    'Best',
    'Gap',
    ...fullMatrix.columns.map((c) => `${c.shortLabel}\n${c.element.slice(0, 3).toUpperCase()}`),
  ];

  const bodyRows = rows.map((row) => [
    sanitizePdfText(
      project.floors.length > 1
        ? `${row.roomName} (${row.floorLabel})`
        : `${row.roomName} (${row.areaSqFt} sf)`
    ),
    row.currentZoneCode === 'CENTER' ? 'CTR' : row.currentZoneCode,
    `${row.currentScore}`,
    row.bestZoneCode === 'CENTER' ? 'CTR' : row.bestZoneCode,
    row.potentialGain > 0 ? `+${row.potentialGain}` : '0',
    ...fullMatrix.columns.map((c) => {
      const cell = row.cells[c.code];
      if (!cell) return '-';
      if (cell.isCurrent) return is16 ? `${cell.score}#` : `${cell.score} [C]`;
      if (cell.isBest) return `${cell.score}*`;
      return `${cell.score}`;
    }),
  ]);

  // Footer Summary Row: Zone Occupied Average
  bodyRows.push([
    'DIRECTIONAL ZONE OCCUPIED AVG',
    '-',
    `${fullMatrix.kpis.overallMatrixIndex}`,
    '-',
    `+${fullMatrix.kpis.averageGapToIdeal}`,
    ...fullMatrix.columns.map((c) => {
      const occ = rows.filter((r) => r.currentZoneCode === c.code);
      if (occ.length === 0) return '-';
      const avg = Math.round(occ.reduce((s, r) => s + r.currentScore, 0) / occ.length);
      return is16 ? `${avg}` : `${avg} (${occ.length})`;
    }),
  ]);

  const summaryRowIdx = bodyRows.length - 1;
  const fixedColWidths = is16
    ? { 0: 40, 1: 11, 2: 9.5, 3: 11, 4: 9.5 } // 81mm -> 192mm / 17 = 11.29mm per zone col
    : { 0: 52, 1: 16, 2: 12, 3: 15, 4: 12 }; // 107mm -> 166mm / 9 = 18.44mm per zone col

  const zoneColWidth =
    Math.floor(
      ((contentW -
        (fixedColWidths[0] +
          fixedColWidths[1] +
          fixedColWidths[2] +
          fixedColWidths[3] +
          fixedColWidths[4])) /
        Math.max(1, fullMatrix.columns.length)) *
        100
    ) / 100;

  const columnStyles: Record<number, Record<string, unknown>> = {
    0: { font: 'helvetica', fontStyle: 'bold', minCellWidth: fixedColWidths[0] - 2, halign: 'left' },
    1: { font: 'courier', fontStyle: 'bold', cellWidth: fixedColWidths[1], halign: 'center' },
    2: { font: 'courier', fontStyle: 'bold', cellWidth: fixedColWidths[2], halign: 'right' },
    3: { font: 'courier', cellWidth: fixedColWidths[3], halign: 'center', textColor: PALETTE.optimal },
    4: { font: 'courier', cellWidth: fixedColWidths[4], halign: 'right' },
  };
  fullMatrix.columns.forEach((_, idx) => {
    columnStyles[5 + idx] = { cellWidth: zoneColWidth, halign: 'center' };
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin, bottom: 20 },
    tableWidth: contentW,
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: PALETTE.forest,
      textColor: PALETTE.white,
      fontStyle: 'bold',
      fontSize: is16 ? 5.8 : 7.0,
      cellPadding: is16 ? 1.4 : 2.0,
      halign: 'center',
      valign: 'middle',
    },
    styles: {
      font: 'courier',
      fontSize: is16 ? 6.0 : 7.2,
      cellPadding: is16 ? 1.3 : 1.9,
      textColor: PALETTE.charcoal,
      lineColor: PALETTE.hairline,
      lineWidth: 0.2,
      halign: 'center',
      valign: 'middle',
    },
    columnStyles,
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      if (data.row.index === summaryRowIdx) {
        data.cell.styles.fillColor = PALETTE.forestLight;
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = PALETTE.forest;
        return;
      }
      const row = rows[data.row.index];
      if (!row) return;
      if (data.column.index === 2) {
        data.cell.styles.textColor = severityColor(row.currentStatus);
      }
      if (data.column.index === 4 && row.potentialGain >= 15) {
        data.cell.styles.textColor = PALETTE.brass;
        data.cell.styles.fontStyle = 'bold';
      }
      if (data.column.index >= 5) {
        const col = fullMatrix.columns[data.column.index - 5];
        const cell = col ? row.cells[col.code] : undefined;
        if (cell) {
          const st = matrixTierStyle(cell.tier);
          data.cell.styles.fillColor = st.fill;
          data.cell.styles.textColor = st.text;
          if (cell.isCurrent || cell.isBest) {
            data.cell.styles.fontStyle = 'bold';
          }
        }
      }
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.row.index === summaryRowIdx || data.column.index < 5) return;
      const row = rows[data.row.index];
      const col = fullMatrix.columns[data.column.index - 5];
      const cell = row && col ? row.cells[col.code] : undefined;
      if (cell?.isCurrent) {
        doc.setDrawColor(...PALETTE.forest);
        doc.setLineWidth(0.6);
        doc.rect(
          data.cell.x + 0.3,
          data.cell.y + 0.3,
          data.cell.width - 0.6,
          data.cell.height - 0.6,
          'S'
        );
      }
    },
  });

  // Legend Strip below matrix
  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 40) + 5;
  if (finalY < pageH - 18) {
    const legendItems: { label: string; fill: Rgb; text: Rgb; border?: Rgb }[] = [
      { label: '80-98 Optimal / Ideal', fill: [233, 245, 238], text: PALETTE.optimal },
      { label: '65-79 Acceptable', fill: [252, 249, 236], text: PALETTE.minor },
      { label: '50-64 Suboptimal', fill: [254, 243, 230], text: PALETTE.moderate },
      { label: '<50 Avoid / Critical', fill: [253, 236, 235], text: PALETTE.critical },
      {
        label: is16 ? '# Framed = Current Zone  |  * = Best Zone' : '[C] Framed = Current Zone  |  * = Best Zone',
        fill: PALETTE.ivory,
        text: PALETTE.forest,
        border: PALETTE.forest,
      },
    ];
    let lx = margin;
    legendItems.forEach((item) => {
      doc.setFillColor(...item.fill);
      doc.setDrawColor(...(item.border || PALETTE.hairline));
      doc.setLineWidth(item.border ? 0.5 : 0.2);
      doc.rect(lx, finalY, 4.2, 4.2, 'FD');
      doc.setFont('courier', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...item.text);
      doc.text(item.label, lx + 5.8, finalY + 3.2);
      lx += doc.getTextWidth(item.label) + 12;
    });
  }

  // Running Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footY = pageH - 8;
    doc.setDrawColor(...PALETTE.hairline);
    doc.setLineWidth(0.25);
    doc.line(margin, footY - 3.5, pageW - margin, footY - 3.5);
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...PALETTE.muted);
    doc.text(
      sanitizePdfText(`${docRef}  |  ${firmName}  |  ${school.name}  |  True North ${project.northAngleDeg} deg`),
      margin,
      footY
    );
    doc.text(`PAGE ${p} OF ${totalPages}`, pageW - margin, footY, { align: 'right' });
  }

  const safeSlug =
    project.name
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 56) || 'Vastu_Project';
  const fileName = `${safeSlug}_Vastu_Compliance_Matrix_${is16 ? '16Zone' : '9Zone'}.pdf`;

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return {
    blob,
    blobUrl,
    fileName,
    pageCount: totalPages,
  };
}

export function exportComplianceMatrixPdf(input: ComplianceMatrixPdfInput): PdfDossierArtifact {
  const artifact = generateComplianceMatrixPdf(input);
  const a = document.createElement('a');
  a.href = artifact.blobUrl;
  a.download = artifact.fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(artifact.blobUrl), 4000);
  return artifact;
}

