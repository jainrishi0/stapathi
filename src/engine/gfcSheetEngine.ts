import {
  CostedBoqReport,
  formatInrCompact,
  MunicipalComplianceReport,
} from './complianceBoqEngine';
import {
  buildElevationSvgString,
  computeElevationOrSection,
} from './elevationSectionEngine';
import { computeStaircaseSpec, tessellateArcWall } from './parametricCadEngine';
import { FloorPlan, RoomOpening, UserProfile, VastuProject } from '../types/vastu';

export type GfcSheetId = 'A-101' | 'A-102' | 'A-103' | 'A-104' | 'A-105' | 'A-106';

export interface GfcSheetMeta {
  id: GfcSheetId;
  shortTitle: string;
  fullTitle: string;
  scaleLabel: string;
  discipline: string;
}

export const GFC_SHEET_CATALOG: GfcSheetMeta[] = [
  { id: 'A-101', shortTitle: 'Site & FAR', fullTitle: 'Site Layout, Setbacks & FAR Compliance', scaleLabel: '1:200', discipline: 'ARCH / STATUTORY' },
  { id: 'A-102', shortTitle: 'Floor Plan', fullTitle: 'GFC Dimensioned Floor Plan & Structural Grid', scaleLabel: '1:100', discipline: 'ARCH / GFC' },
  { id: 'A-103', shortTitle: 'Schedules', fullTitle: 'Door, Window, Arch & Room Finish Schedules', scaleLabel: 'NTS', discipline: 'ARCH / SCHED' },
  { id: 'A-104', shortTitle: 'Elevations', fullTitle: 'Exterior Elevations & Cross-Section A–A', scaleLabel: '1:100', discipline: 'ARCH / SECT' },
  { id: 'A-105', shortTitle: 'MEP & Grid', fullTitle: 'Structural Framing & MEP Services Layout', scaleLabel: '1:100', discipline: 'STR / MEP' },
  { id: 'A-106', shortTitle: 'Costed BOQ', fullTitle: 'Construction BOQ Summary & Contractor RFQ', scaleLabel: 'NTS', discipline: 'QS / TENDER' },
];

const SHEET_W = 1190; // A3 landscape @ 72dpi
const SHEET_H = 842;
const MARGIN = 26;
const TITLE_BLOCK_W = 240;

function escXml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTitleBlockSvg(params: {
  sheet: GfcSheetMeta;
  project: VastuProject;
  profile: UserProfile | null;
  revisionLabel: string;
  issueDate: string;
}): string {
  const { sheet, project, profile, revisionLabel, issueDate } = params;
  const x = SHEET_W - MARGIN - TITLE_BLOCK_W;
  const y = MARGIN;
  const h = SHEET_H - MARGIN * 2;
  const firm = profile?.firmName || 'Sthapati Architectural Studio';
  const principal = profile?.displayName || 'Principal Architect';
  const reg = profile?.councilRegNumber || 'COA Pending';
  const contact = profile?.studioContactLine || project.location || '';

  return `
  <g id="title-block">
    <rect x="${x}" y="${y}" width="${TITLE_BLOCK_W}" height="${h}" fill="#FAF8F3" stroke="#111915" stroke-width="1.6"/>
    <!-- Dark Obsidian-Pine Studio Header -->
    <rect x="${x}" y="${y}" width="${TITLE_BLOCK_W}" height="96" fill="#111915"/>
    <text x="${x + 16}" y="${y + 34}" font-family="Georgia,serif" font-size="16" font-weight="600" fill="#FAF8F3">${escXml(firm.slice(0, 26))}</text>
    <text x="${x + 16}" y="${y + 54}" font-family="monospace" font-size="9" fill="#DFC078">${escXml(principal)} · ${escXml(reg)}</text>
    <text x="${x + 16}" y="${y + 72}" font-family="monospace" font-size="8.2" fill="#A9B6AE">${escXml(contact.slice(0, 34))}</text>
    <line x1="${x}" y1="${y + 96}" x2="${x + TITLE_BLOCK_W}" y2="${y + 96}" stroke="#9A7B3E" stroke-width="2"/>

    <!-- True North Rose -->
    <g transform="translate(${x + TITLE_BLOCK_W / 2}, ${y + 158})">
      <circle r="34" fill="#F2EDE1" stroke="#143628" stroke-width="1.2"/>
      <g transform="rotate(${project.northAngleDeg || 0})">
        <polygon points="0,-28 7,4 0,-2 -7,4" fill="#9A7B3E"/>
        <polygon points="0,28 5,4 0,8 -5,4" fill="#43544B"/>
        <text x="0" y="-31" text-anchor="middle" font-family="monospace" font-size="8" font-weight="700" fill="#111915">N</text>
      </g>
      <text x="0" y="48" text-anchor="middle" font-family="monospace" font-size="7.5" fill="#5C6760">TRUE NORTH ${project.northAngleDeg || 0}°</text>
    </g>

    <!-- Project Metadata -->
    <line x1="${x}" y1="${y + 224}" x2="${x + TITLE_BLOCK_W}" y2="${y + 224}" stroke="#143628" stroke-width="0.9"/>
    <text x="${x + 14}" y="${y + 242}" font-family="monospace" font-size="7.5" fill="#7C5E22">PROJECT</text>
    <text x="${x + 14}" y="${y + 260}" font-family="Georgia,serif" font-size="13" font-weight="600" fill="#111915">${escXml((project.name || 'Untitled').slice(0, 26))}</text>
    <text x="${x + 14}" y="${y + 276}" font-family="monospace" font-size="8.2" fill="#525E57">${escXml((project.location || 'Site TBD').slice(0, 32))}</text>

    <line x1="${x}" y1="${y + 292}" x2="${x + TITLE_BLOCK_W}" y2="${y + 292}" stroke="#C8C0AE" stroke-width="0.8"/>
    <text x="${x + 14}" y="${y + 310}" font-family="monospace" font-size="7.5" fill="#7C5E22">CLIENT</text>
    <text x="${x + 14}" y="${y + 327}" font-family="sans-serif" font-size="10.5" font-weight="600" fill="#1C2420">${escXml((project.clientName || 'Client Name').slice(0, 28))}</text>

    <line x1="${x}" y1="${y + 344}" x2="${x + TITLE_BLOCK_W}" y2="${y + 344}" stroke="#C8C0AE" stroke-width="0.8"/>
    <text x="${x + 14}" y="${y + 362}" font-family="monospace" font-size="7.5" fill="#7C5E22">DRAWING TITLE</text>
    <text x="${x + 14}" y="${y + 380}" font-family="Georgia,serif" font-size="11" font-weight="600" fill="#111915">${escXml(sheet.fullTitle.slice(0, 28))}</text>
    <text x="${x + 14}" y="${y + 395}" font-family="Georgia,serif" font-size="11" font-weight="600" fill="#111915">${escXml(sheet.fullTitle.slice(28, 56))}</text>

    <line x1="${x}" y1="${y + 412}" x2="${x + TITLE_BLOCK_W}" y2="${y + 412}" stroke="#C8C0AE" stroke-width="0.8"/>
    <text x="${x + 14}" y="${y + 430}" font-family="monospace" font-size="7.5" fill="#7C5E22">DISCIPLINE</text>
    <text x="${x + 14}" y="${y + 446}" font-family="monospace" font-size="9.5" font-weight="600" fill="#143628">${escXml(sheet.discipline)}</text>
    <text x="${x + 135}" y="${y + 430}" font-family="monospace" font-size="7.5" fill="#7C5E22">SCALE</text>
    <text x="${x + 135}" y="${y + 446}" font-family="monospace" font-size="9.5" font-weight="600" fill="#143628">${escXml(sheet.scaleLabel)}</text>

    <!-- Status Stamp Box -->
    <rect x="${x + 14}" y="${y + 474}" width="${TITLE_BLOCK_W - 28}" height="64" rx="4" fill="#F1ECE0" stroke="#9A7B3E" stroke-width="1.3" stroke-dasharray="4 2"/>
    <text x="${x + TITLE_BLOCK_W / 2}" y="${y + 498}" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="700" fill="#143628">GOOD FOR CONSTRUCTION</text>
    <text x="${x + TITLE_BLOCK_W / 2}" y="${y + 514}" text-anchor="middle" font-family="monospace" font-size="8" fill="#7C5E22">REV ${escXml(revisionLabel)} · ${escXml(issueDate)}</text>
    <text x="${x + TITLE_BLOCK_W / 2}" y="${y + 528}" text-anchor="middle" font-family="monospace" font-size="7" fill="#5C6760">DO NOT SCALE FROM DRAWING</text>

    <!-- Approval Sign-Off -->
    <line x1="${x + 14}" y1="${y + h - 150}" x2="${x + TITLE_BLOCK_W - 14}" y2="${y + h - 150}" stroke="#C8C0AE" stroke-width="0.8"/>
    <text x="${x + 14}" y="${y + h - 134}" font-family="monospace" font-size="7.5" fill="#7C5E22">ARCHITECT SIGNATURE</text>
    <line x1="${x + 14}" y1="${y + h - 98}" x2="${x + TITLE_BLOCK_W - 14}" y2="${y + h - 98}" stroke="#525E57" stroke-width="0.8"/>
    <text x="${x + 14}" y="${y + h - 84}" font-family="monospace" font-size="7.5" fill="#5C6760">${escXml(principal)} · ${escXml(reg)}</text>

    <!-- Sheet Number Block -->
    <line x1="${x}" y1="${y + h - 68}" x2="${x + TITLE_BLOCK_W}" y2="${y + h - 68}" stroke="#111915" stroke-width="1.5"/>
    <text x="${x + 16}" y="${y + h - 46}" font-family="monospace" font-size="8" fill="#7C5E22">SHEET NO. (ISO A3)</text>
    <text x="${x + 16}" y="${y + h - 16}" font-family="Georgia,serif" font-size="28" font-weight="700" fill="#143628">${sheet.id}</text>
  </g>`;
}

function drawFloorPlanWithGrid(floor: FloorPlan, x0: number, y0: number, boxW: number, boxH: number, showMep: boolean): string {
  const fw = Math.max(20, floor.widthFt || 40);
  const fh = Math.max(20, floor.heightFt || 35);
  const pad = 42;
  const px = Math.min((boxW - pad * 2) / fw, (boxH - pad * 2) / fh);
  const ox = x0 + (boxW - fw * px) / 2;
  const oy = y0 + (boxH - fh * px) / 2;
  const tx = (x: number) => ox + x * px;
  const ty = (y: number) => oy + y * px;

  const out: string[] = [];

  // Structural Grid Lines & Bubbles (prefers live YQArch BG axisGrid when enabled)
  let filteredXs: number[] = [];
  let filteredYs: number[] = [];
  if (floor.axisGrid?.enabled && floor.axisGrid.xAxes.length > 0 && floor.axisGrid.yAxes.length > 0) {
    filteredXs = floor.axisGrid.xAxes.map((a) => a.coordFt);
    filteredYs = floor.axisGrid.yAxes.map((a) => a.coordFt);
  } else {
    const xs = Array.from(new Set([0, fw, ...(floor.rooms || []).flatMap((r) => [Math.round(r.x), Math.round(r.x + r.width)])])).sort((a, b) => a - b);
    for (const x of xs) {
      if (filteredXs.length === 0 || x - filteredXs[filteredXs.length - 1] >= 4.5) filteredXs.push(x);
    }
    const ys = Array.from(new Set([0, fh, ...(floor.rooms || []).flatMap((r) => [Math.round(r.y), Math.round(r.y + r.height)])])).sort((a, b) => a - b);
    for (const y of ys) {
      if (filteredYs.length === 0 || y - filteredYs[filteredYs.length - 1] >= 4.5) filteredYs.push(y);
    }
  }

  filteredXs.slice(0, 10).forEach((gx, i) => {
    const label = String.fromCharCode(65 + i);
    out.push(`<line x1="${tx(gx)}" y1="${oy - 22}" x2="${tx(gx)}" y2="${oy + fh * px + 14}" stroke="#B8C0BA" stroke-width="0.6" stroke-dasharray="6 4"/>`);
    out.push(`<circle cx="${tx(gx)}" cy="${oy - 28}" r="9" fill="#FAF8F3" stroke="#143628" stroke-width="1"/>`);
    out.push(`<text x="${tx(gx)}" y="${oy - 25}" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="#143628">${label}</text>`);
  });

  filteredYs.slice(0, 10).forEach((gy, i) => {
    const label = `${i + 1}`;
    out.push(`<line x1="${ox - 22}" y1="${ty(gy)}" x2="${ox + fw * px + 14}" y2="${ty(gy)}" stroke="#B8C0BA" stroke-width="0.6" stroke-dasharray="6 4"/>`);
    out.push(`<circle cx="${ox - 28}" cy="${ty(gy)}" r="9" fill="#FAF8F3" stroke="#143628" stroke-width="1"/>`);
    out.push(`<text x="${ox - 28}" y="${ty(gy) + 3}" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="#143628">${label}</text>`);
  });

  // Rooms
  for (const r of floor.rooms || []) {
    if (r.polygon && r.polygon.length >= 3) {
      const pts = r.polygon.map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`).join(' ');
      out.push(`<polygon points="${pts}" fill="${showMep ? '#F7F9F8' : '#FFFFFF'}" stroke="#111915" stroke-width="2"/>`);
    } else {
      out.push(`<rect x="${tx(r.x)}" y="${ty(r.y)}" width="${r.width * px}" height="${r.height * px}" fill="${showMep ? '#F7F9F8' : '#FFFFFF'}" stroke="#111915" stroke-width="2"/>`);
    }
    const cx = tx(r.x + r.width / 2);
    const cy = ty(r.y + r.height / 2);
    out.push(`<text x="${cx}" y="${cy - 3}" text-anchor="middle" font-family="sans-serif" font-size="8.5" font-weight="700" fill="#111915">${escXml(r.name.slice(0, 16))}</text>`);
    out.push(`<text x="${cx}" y="${cy + 9}" text-anchor="middle" font-family="monospace" font-size="7.2" fill="#525E57">${r.width.toFixed(1)}′×${r.height.toFixed(1)}′ (${Math.round(r.areaSqFt || r.width * r.height)} sf)</text>`);

    // Openings markers
    for (const op of r.openings || []) {
      const oxp = op.wall === 'N' || op.wall === 'S' ? tx(r.x + op.offsetFt) : tx(r.x + (op.wall === 'E' ? r.width : 0));
      const oyp = op.wall === 'E' || op.wall === 'W' ? ty(r.y + op.offsetFt) : ty(r.y + (op.wall === 'S' ? r.height : 0));
      const col = op.leafStyle === 'arch' ? '#9A7B3E' : op.kind === 'window' ? '#0E7490' : '#143628';
      out.push(`<circle cx="${oxp}" cy="${oyp}" r="4.5" fill="${col}"/>`);
      out.push(`<text x="${oxp + 6}" y="${oyp + 2}" font-family="monospace" font-size="6.5" fill="${col}" font-weight="700">${escXml(op.code || (op.kind === 'door' ? 'D' : 'W'))}</text>`);
    }
  }

  // Curved / Standalone Walls
  for (const w of floor.walls || []) {
    if (w.arcMid) {
      const d = tessellateArcWall(w, 16).points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${tx(p.x).toFixed(1)} ${ty(p.y).toFixed(1)}`).join(' ');
      out.push(`<path d="${d}" fill="none" stroke="#143628" stroke-width="${Math.max(2, (w.thicknessIn / 12) * px)}"/>`);
    } else {
      out.push(`<line x1="${tx(w.x1)}" y1="${ty(w.y1)}" x2="${tx(w.x2)}" y2="${ty(w.y2)}" stroke="#111915" stroke-width="${Math.max(2, (w.thicknessIn / 12) * px)}"/>`);
    }
  }

  // Staircases
  for (const st of floor.staircases || []) {
    const sp = computeStaircaseSpec(st);
    out.push(`<rect x="${tx(st.x)}" y="${ty(st.y)}" width="${sp.footprintWidthFt * px}" height="${sp.footprintDepthFt * px}" fill="#EDE7D8" stroke="#9A7B3E" stroke-width="1.2"/>`);
    out.push(`<text x="${tx(st.x + sp.footprintWidthFt / 2)}" y="${ty(st.y + sp.footprintDepthFt / 2) + 3}" text-anchor="middle" font-family="monospace" font-size="6.8" fill="#111915">STAIR ${sp.riserCount}R</text>`);
  }

  // Structural Columns & MEP
  for (const c of floor.columns || []) {
    const cw = Math.max(7, (c.widthFt || 1) * px);
    out.push(`<rect x="${tx(c.x) - cw / 2}" y="${ty(c.y) - cw / 2}" width="${cw}" height="${cw}" fill="#111915" fill-opacity="0.88"/>`);
    out.push(`<text x="${tx(c.x) + cw / 2 + 3}" y="${ty(c.y) + 2}" font-family="monospace" font-size="6" fill="#7C5E22">${escXml(c.code)}</text>`);
  }

  if (showMep) {
    for (const m of floor.mepElements || []) {
      const mx = tx(m.x);
      const my = ty(m.y);
      const mw = Math.max(8, (m.width || 2) * px);
      const md = Math.max(8, (m.height || 2) * px);
      const col = m.kind.includes('water') || m.kind.includes('plumbing') || m.kind.includes('drain') ? '#0284C7' : m.kind.includes('electr') || m.kind.includes('solar') ? '#B45309' : '#143628';
      out.push(`<rect x="${mx}" y="${my}" width="${mw}" height="${md}" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="1.3"/>`);
      out.push(`<text x="${mx + mw / 2}" y="${my + md / 2 + 2.5}" text-anchor="middle" font-family="monospace" font-size="6.5" font-weight="700" fill="${col}">${escXml(m.label.slice(0, 10))}</text>`);
    }
  }

  // Live CAD Hatches
  for (const h of floor.hatches || []) {
    if (h.polygon.length >= 3) {
      const pts = h.polygon.map((p) => `${tx(p.x).toFixed(1)},${ty(p.y).toFixed(1)}`).join(' ');
      out.push(`<polygon points="${pts}" fill="${h.bgColor || '#EDEAE1'}" fill-opacity="0.4" stroke="${h.color || '#7D877F'}" stroke-width="0.6" stroke-dasharray="3 2"/>`);
    }
  }

  // Live Freeform Draft Entities & Annotations
  for (const d of floor.draftEntities || []) {
    const col = d.color || '#143628';
    if (d.kind === 'line' && d.points.length >= 2) {
      out.push(`<line x1="${tx(d.points[0].x)}" y1="${ty(d.points[0].y)}" x2="${tx(d.points[1].x)}" y2="${ty(d.points[1].y)}" stroke="${col}" stroke-width="0.9"/>`);
    } else if (d.kind === 'rect' && d.points.length >= 2) {
      const [a, b] = d.points;
      out.push(`<rect x="${tx(Math.min(a.x, b.x))}" y="${ty(Math.min(a.y, b.y))}" width="${Math.abs(b.x - a.x) * px}" height="${Math.abs(b.y - a.y) * px}" fill="none" stroke="${col}" stroke-width="0.9"/>`);
    } else if (d.kind === 'circle' && d.points[0] && d.radiusFt) {
      out.push(`<circle cx="${tx(d.points[0].x)}" cy="${ty(d.points[0].y)}" r="${d.radiusFt * px}" fill="none" stroke="${col}" stroke-width="0.9"/>`);
    } else if ((d.kind === 'text' || d.kind === 'datum') && d.points[0] && d.text) {
      out.push(`<text x="${tx(d.points[0].x)}" y="${ty(d.points[0].y)}" text-anchor="middle" font-family="monospace" font-size="6.4" fill="${col}">${escXml(d.text)}</text>`);
    } else if ((d.kind === 'dim_linear' || d.kind === 'dim_aligned') && d.points.length >= 2) {
      const [a, b] = d.points;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      out.push(`<line x1="${tx(a.x)}" y1="${ty(a.y)}" x2="${tx(b.x)}" y2="${ty(b.y)}" stroke="#7A5F2C" stroke-width="0.7"/>`);
      out.push(`<text x="${(tx(a.x) + tx(b.x)) / 2}" y="${(ty(a.y) + ty(b.y)) / 2 - 2}" text-anchor="middle" font-family="monospace" font-size="6" fill="#7A5F2C">${escXml(d.dimValueText || `${len.toFixed(1)}'`)}</text>`);
    }
  }

  // Live Smart Symbol Blocks (YQ)
  for (const s of floor.symbolBlocks || []) {
    const col = s.category === 'electrical' ? '#B45309' : s.category === 'sanitary' || s.category === 'kitchen' ? '#0E7490' : '#2D6A4F';
    out.push(`<circle cx="${tx(s.x)}" cy="${ty(s.y)}" r="${Math.max(4, Math.min(s.widthFt, s.depthFt) * px * 0.35)}" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="0.9"/>`);
  }

  // Overall Plan Dimension Bar
  out.push(`<line x1="${ox}" y1="${oy + fh * px + 26}" x2="${ox + fw * px}" y2="${oy + fh * px + 26}" stroke="#9A7B3E" stroke-width="1"/>`);
  out.push(`<text x="${ox + (fw * px) / 2}" y="${oy + fh * px + 39}" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="#7C5E22">OVERALL ${fw.toFixed(1)}′ × ${fh.toFixed(1)}′</text>`);

  return out.join('\n');
}

export function buildGfcSheetSvg(params: {
  sheetId: GfcSheetId;
  project: VastuProject;
  profile: UserProfile | null;
  activeFloorIdx: number;
  compliance: MunicipalComplianceReport;
  boq: CostedBoqReport;
  revisionLabel?: string;
}): string {
  const { sheetId, project, profile, activeFloorIdx, compliance, boq, revisionLabel = 'R0' } = params;
  const sheet = GFC_SHEET_CATALOG.find((s) => s.id === sheetId) || GFC_SHEET_CATALOG[1];
  const floor = project.floors[activeFloorIdx] || project.floors[0];
  const issueDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const contentW = SHEET_W - MARGIN * 2 - TITLE_BLOCK_W - 14;
  const contentH = SHEET_H - MARGIN * 2;
  const cx = MARGIN;
  const cy = MARGIN;

  let body = '';

  if (sheetId === 'A-101') {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">Site Boundary, Setbacks &amp; Statutory FAR Summary</text>`;
    body += `<text x="${cx + 18}" y="${cy + 47}" font-family="monospace" font-size="9" fill="#525E57">Code Reference: ${escXml(compliance.preset.label)} · Plot Area: ${compliance.plotAreaSqFt.toLocaleString()} sq ft</text>`;
    // Compliance Table
    let tyPos = cy + 72;
    body += `<rect x="${cx + 18}" y="${tyPos}" width="${contentW - 36}" height="24" fill="#143628"/>`;
    body += `<text x="${cx + 28}" y="${tyPos + 15}" font-family="monospace" font-size="8.5" font-weight="700" fill="#FAF8F3">STATUTORY PARAMETER</text>`;
    body += `<text x="${cx + 280}" y="${tyPos + 15}" font-family="monospace" font-size="8.5" font-weight="700" fill="#FAF8F3">PROPOSED</text>`;
    body += `<text x="${cx + 420}" y="${tyPos + 15}" font-family="monospace" font-size="8.5" font-weight="700" fill="#FAF8F3">PERMISSIBLE</text>`;
    body += `<text x="${cx + 560}" y="${tyPos + 15}" font-family="monospace" font-size="8.5" font-weight="700" fill="#FAF8F3">STATUS</text>`;
    tyPos += 24;
    for (const chk of compliance.checks) {
      const badgeCol = chk.status === 'pass' ? '#14532D' : chk.status === 'review' ? '#92400E' : '#991B1B';
      body += `<rect x="${cx + 18}" y="${tyPos}" width="${contentW - 36}" height="28" fill="#FAF8F3" stroke="#DED6C5" stroke-width="0.7"/>`;
      body += `<text x="${cx + 28}" y="${tyPos + 18}" font-family="sans-serif" font-size="10" font-weight="600" fill="#111915">${escXml(chk.metric)}</text>`;
      body += `<text x="${cx + 280}" y="${tyPos + 18}" font-family="monospace" font-size="9.5" fill="#143628" font-weight="700">${escXml(chk.actual)}</text>`;
      body += `<text x="${cx + 420}" y="${tyPos + 18}" font-family="monospace" font-size="9.5" fill="#525E57">${escXml(chk.limit)}</text>`;
      body += `<text x="${cx + 560}" y="${tyPos + 18}" font-family="monospace" font-size="9" font-weight="700" fill="${badgeCol}">${chk.status.toUpperCase()}</text>`;
      tyPos += 28;
    }
    if (floor) {
      body += drawFloorPlanWithGrid(floor, cx + 18, tyPos + 16, contentW - 36, contentH - (tyPos - cy) - 34, false);
    }
  } else if (sheetId === 'A-102' && floor) {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">${escXml(floor.label)} — Dimensioned GFC Floor Plan</text>`;
    body += `<text x="${cx + 18}" y="${cy + 47}" font-family="monospace" font-size="9" fill="#525E57">Structural Grid Bubbles A–Z / 1–9 · Walls, Arches, Staircases &amp; Room Areas</text>`;
    body += drawFloorPlanWithGrid(floor, cx + 16, cy + 56, contentW - 32, contentH - 74, false);
  } else if (sheetId === 'A-103' && floor) {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">Door, Window, Arch &amp; Room Area Schedules</text>`;
    const openings: Array<{ room: string; op: RoomOpening }> = [];
    for (const r of floor.rooms || []) {
      for (const op of r.openings || []) openings.push({ room: r.name, op });
    }
    let yP = cy + 58;
    body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="24" fill="#143628"/>`;
    body += `<text x="${cx + 28}" y="${yP + 15}" font-family="monospace" font-size="8.5" font-weight="700" fill="#FAF8F3">CODE · ROOM · TYPE · SIZE (W × H ft) · SILL · STYLE · FINISH</text>`;
    yP += 24;
    if (openings.length === 0) {
      body += `<text x="${cx + 28}" y="${yP + 26}" font-family="monospace" font-size="10" fill="#5C6760">No parametric openings placed yet — use Cut Opening in Drawing Studio to populate schedule.</text>`;
      yP += 44;
    } else {
      for (const item of openings.slice(0, 14)) {
        const line = `${item.op.code || item.op.kind.toUpperCase()}  |  ${item.room.slice(0, 18)}  |  ${item.op.wall} wall  |  ${item.op.widthFt.toFixed(1)}′ × ${(item.op.heightFt || 7).toFixed(1)}′  |  Sill ${(item.op.sillHeightFt ?? 0).toFixed(1)}′  |  ${item.op.leafStyle || 'single'}  |  ${item.op.frameFinish || 'teak'}`;
        body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="22" fill="#FAF8F3" stroke="#E0D8C7" stroke-width="0.6"/>`;
        body += `<text x="${cx + 28}" y="${yP + 15}" font-family="monospace" font-size="8.5" fill="#111915">${escXml(line)}</text>`;
        yP += 22;
      }
    }
    yP += 26;
    body += `<text x="${cx + 18}" y="${yP}" font-family="Georgia,serif" font-size="14" font-weight="600" fill="#143628">Room Area &amp; Finish Schedule (${escXml(floor.label)})</text>`;
    yP += 12;
    body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="22" fill="#9A7B3E"/>`;
    body += `<text x="${cx + 28}" y="${yP + 14}" font-family="monospace" font-size="8.2" font-weight="700" fill="#FAF8F3">ROOM NAME              · TYPE              · DIMS (ft)      · AREA (sq ft) · WALL FINISH</text>`;
    yP += 22;
    for (const r of (floor.rooms || []).slice(0, 14)) {
      const col = project.colourSelections?.[r.id]?.wallHex || '#FAF8F3';
      const line = `${r.name.padEnd(22, ' ').slice(0, 22)} · ${r.roomType.padEnd(17, ' ').slice(0, 17)} · ${r.width.toFixed(1)}×${r.height.toFixed(1)}         · ${Math.round(r.areaSqFt || r.width * r.height)} sf       · ${col}`;
      body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="21" fill="#FFFFFF" stroke="#E0D8C7" stroke-width="0.6"/>`;
      body += `<text x="${cx + 28}" y="${yP + 14}" font-family="monospace" font-size="8.2" fill="#111915">${escXml(line)}</text>`;
      yP += 21;
    }
  } else if (sheetId === 'A-104' && floor) {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">South Exterior Elevation &amp; Cross-Section A–A</text>`;
    const southProj = computeElevationOrSection({
      floors: project.floors,
      activeFloorIdx,
      viewId: 'S',
      cutXFt: floor.widthFt / 2,
      cutYFt: floor.heightFt / 2,
      stackAllFloors: true,
    });
    const secProj = computeElevationOrSection({
      floors: project.floors,
      activeFloorIdx,
      viewId: 'SEC_AA',
      cutXFt: floor.widthFt / 2,
      cutYFt: floor.heightFt / 2,
      stackAllFloors: true,
    });
    const sSvg = buildElevationSvgString(southProj, project.name || 'Sthapati').replace(/<\?xml.*?\?>/g, '');
    const aSvg = buildElevationSvgString(secProj, project.name || 'Sthapati').replace(/<\?xml.*?\?>/g, '');
    body += `<g transform="translate(${cx + 16}, ${cy + 46}) scale(0.96)">${sSvg.replace(/width="[^"]+"/, `width="${contentW - 24}"`).replace(/height="[^"]+"/, `height="330"`)}</g>`;
    body += `<g transform="translate(${cx + 16}, ${cy + 408}) scale(0.96)">${aSvg.replace(/width="[^"]+"/, `width="${contentW - 24}"`).replace(/height="[^"]+"/, `height="330"`)}</g>`;
  } else if (sheetId === 'A-105' && floor) {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">Structural Framing &amp; MEP Services Coordination</text>`;
    body += `<text x="${cx + 18}" y="${cy + 47}" font-family="monospace" font-size="9" fill="#525E57">Columns: ${(floor.columns || []).length} · MEP Elements: ${(floor.mepElements || []).length} · Staircases: ${(floor.staircases || []).length}</text>`;
    body += drawFloorPlanWithGrid(floor, cx + 16, cy + 56, contentW - 32, contentH - 74, true);
  } else if (sheetId === 'A-106') {
    body += `<text x="${cx + 18}" y="${cy + 30}" font-family="Georgia,serif" font-size="18" font-weight="600" fill="#111915">Costed Construction BOQ &amp; Contractor RFQ Schedule</text>`;
    body += `<text x="${cx + 18}" y="${cy + 47}" font-family="monospace" font-size="9" fill="#525E57">Specification Tier: ${boq.tier.toUpperCase()} · Built-Up Area: ${boq.builtUpAreaSqFt.toLocaleString()} sq ft · Est. Rate: ₹${boq.costPerSqFtInr.toLocaleString('en-IN')}/sf</text>`;
    let yP = cy + 72;
    body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="24" fill="#143628"/>`;
    body += `<text x="${cx + 28}" y="${yP + 15}" font-family="monospace" font-size="8.2" font-weight="700" fill="#FAF8F3">CODE   · DESCRIPTION                                          · QTY        · UNIT   · RATE (₹)  · AMOUNT (₹)</text>`;
    yP += 24;
    for (const l of boq.lines) {
      body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="30" fill="#FAF8F3" stroke="#DCD4C0" stroke-width="0.7"/>`;
      body += `<text x="${cx + 28}" y="${yP + 19}" font-family="monospace" font-size="8.5" font-weight="700" fill="#7C5E22">${l.code}</text>`;
      body += `<text x="${cx + 88}" y="${yP + 19}" font-family="sans-serif" font-size="9.5" fill="#111915">${escXml(l.item.slice(0, 48))}</text>`;
      body += `<text x="${cx + 510}" y="${yP + 19}" font-family="monospace" font-size="9" fill="#111915" text-anchor="end">${l.quantity.toLocaleString()}</text>`;
      body += `<text x="${cx + 566}" y="${yP + 19}" font-family="monospace" font-size="8.5" fill="#525E57" text-anchor="end">${l.unit}</text>`;
      body += `<text x="${cx + 650}" y="${yP + 19}" font-family="monospace" font-size="9" fill="#111915" text-anchor="end">${l.unitRateInr.toLocaleString('en-IN')}</text>`;
      body += `<text x="${cx + contentW - 32}" y="${yP + 19}" font-family="monospace" font-size="9.5" font-weight="700" fill="#143628" text-anchor="end">${formatInrCompact(l.amountInr)}</text>`;
      yP += 30;
    }
    yP += 18;
    body += `<rect x="${cx + 18}" y="${yP}" width="${contentW - 36}" height="58" rx="4" fill="#111915"/>`;
    body += `<text x="${cx + 34}" y="${yP + 26}" font-family="monospace" font-size="9" fill="#DFC078">TOTAL ESTIMATED CONSTRUCTION BUDGET (INCL. ${boq.contingencyPct}% CONTINGENCY)</text>`;
    body += `<text x="${cx + 34}" y="${yP + 46}" font-family="Georgia,serif" font-size="20" font-weight="700" fill="#FAF8F3">${formatInrCompact(boq.grandTotalInr)}  ·  ₹${boq.costPerSqFtInr.toLocaleString('en-IN')} / sq ft</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET_W} ${SHEET_H}" width="${SHEET_W}" height="${SHEET_H}">
  <rect width="${SHEET_W}" height="${SHEET_H}" fill="#EFECE3"/>
  <rect x="${cx}" y="${cy}" width="${contentW}" height="${contentH}" fill="#FFFFFF" stroke="#111915" stroke-width="1.6"/>
  ${body}
  ${buildTitleBlockSvg({ sheet, project, profile, revisionLabel, issueDate })}
</svg>`;
}
