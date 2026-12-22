import { computeStaircaseSpec, tessellateArcWall } from './parametricCadEngine';
import { FloorPlan, RoomOpening } from '../types/vastu';

export type ElevationViewId = 'N' | 'E' | 'S' | 'W' | 'SEC_AA' | 'SEC_BB';

export interface ElevationWallBox {
  id: string;
  xStart: number;
  xEnd: number;
  yBottom: number;
  yTop: number;
  kind: 'exterior' | 'cut_poche' | 'interior' | 'curved';
  label?: string;
}

export interface ElevationOpeningRect {
  id: string;
  xCenter: number;
  widthFt: number;
  ySill: number;
  yHead: number;
  kind: RoomOpening['kind'];
  leafStyle: string;
  code: string;
  frameFinish: string;
}

export interface ElevationStairFlight {
  id: string;
  label: string;
  xStart: number;
  xEnd: number;
  yBottom: number;
  yTop: number;
  riserCount: number;
}

export interface ElevationDatumLevel {
  label: string;
  yFt: number;
}

export interface ElevationProjection {
  viewId: ElevationViewId;
  title: string;
  subtitle: string;
  spanFt: number;
  totalHeightFt: number;
  floorCount: number;
  walls: ElevationWallBox[];
  openings: ElevationOpeningRect[];
  stairs: ElevationStairFlight[];
  columns: Array<{ id: string; xCenter: number; widthFt: number; yBottom: number; yTop: number; code: string }>;
  datums: ElevationDatumLevel[];
  roomLabels: Array<{ text: string; xFt: number; yFt: number }>;
  cutPlaneFt?: number;
}

const FRAME_COLORS: Record<string, string> = {
  teak: '#7A4F2B',
  walnut: '#4B3425',
  matte_black: '#222624',
  champagne_brass: '#A98A47',
  white_upvc: '#E2E0D8',
};

export function fmtFtIn(ft: number): string {
  const neg = ft < 0;
  const abs = Math.abs(ft);
  const whole = Math.floor(abs);
  const inches = Math.round((abs - whole) * 12);
  const w = inches === 12 ? whole + 1 : whole;
  const inc = inches === 12 ? 0 : inches;
  return `${neg ? '-' : ''}${w}'-${inc}"`;
}

export function computeElevationOrSection(params: {
  floors: FloorPlan[];
  activeFloorIdx: number;
  viewId: ElevationViewId;
  cutXFt: number;
  cutYFt: number;
  stackAllFloors: boolean;
}): ElevationProjection {
  const { floors, activeFloorIdx, viewId, cutXFt, cutYFt, stackAllFloors } = params;
  const baseFloor = floors[activeFloorIdx] || floors[0];
  const selectedFloors = stackAllFloors && floors.length > 0 ? floors : baseFloor ? [baseFloor] : [];

  const plinthH = 1.5;
  const storeyH = 10.0;
  const parapetH = 3.0;
  const slabThick = 0.5;

  const isHorizontalSpan = viewId === 'N' || viewId === 'S' || viewId === 'SEC_AA';
  const spanFt = Math.max(
    24,
    ...selectedFloors.map((f) => (isHorizontalSpan ? f.widthFt : f.heightFt))
  );

  const walls: ElevationWallBox[] = [];
  const openings: ElevationOpeningRect[] = [];
  const stairs: ElevationStairFlight[] = [];
  const columns: ElevationProjection['columns'] = [];
  const roomLabels: ElevationProjection['roomLabels'] = [];
  const datums: ElevationDatumLevel[] = [
    { label: 'GL ±0\'-0"', yFt: 0 },
    { label: `PLINTH +${fmtFtIn(plinthH)}`, yFt: plinthH },
  ];

  selectedFloors.forEach((floor, fIdx) => {
    const levelBase = plinthH + fIdx * (storeyH + slabThick);
    const levelTop = levelBase + storeyH;
    datums.push({
      label: fIdx === 0 ? `LINTEL +${fmtFtIn(levelBase + 7)}` : `FF${fIdx} +${fmtFtIn(levelBase)}`,
      yFt: fIdx === 0 ? levelBase + 7 : levelBase,
    });
    datums.push({
      label: fIdx === selectedFloors.length - 1 ? `ROOF SLAB +${fmtFtIn(levelTop)}` : `SLAB +${fmtFtIn(levelTop)}`,
      yFt: levelTop,
    });

    const mapX = (x: number, y: number): number => {
      if (viewId === 'N') return spanFt - x; // Looking south from north
      if (viewId === 'S' || viewId === 'SEC_AA') return x;
      if (viewId === 'E') return y;
      if (viewId === 'W') return spanFt - y;
      return y; // SEC_BB
    };

    const sortedRooms = [...(floor.rooms || [])];
    for (const r of sortedRooms) {
      if (viewId === 'SEC_AA') {
        if (cutYFt < r.y || cutYFt > r.y + r.height) continue;
        // Cut walls left and right of this room
        walls.push({ id: `cut_l_${floor.id}_${r.id}`, xStart: r.x - 0.38, xEnd: r.x + 0.38, yBottom: levelBase, yTop: levelTop, kind: 'cut_poche' });
        walls.push({ id: `cut_r_${floor.id}_${r.id}`, xStart: r.x + r.width - 0.38, xEnd: r.x + r.width + 0.38, yBottom: levelBase, yTop: levelTop, kind: 'cut_poche' });
        // Back wall interior elevation
        walls.push({ id: `bk_${floor.id}_${r.id}`, xStart: r.x, xEnd: r.x + r.width, yBottom: levelBase, yTop: levelTop, kind: 'interior', label: r.name });
        roomLabels.push({ text: r.name, xFt: r.x + r.width / 2, yFt: levelBase + storeyH * 0.56 });
        // Openings visible on N wall behind cut line
        for (const op of r.openings || []) {
          if (op.wall === 'N' || op.wall === 'S') {
            const oh = op.heightFt || (op.kind === 'door' ? 7 : 4.5);
            const sill = op.kind === 'window' ? op.sillHeightFt ?? 3 : 0;
            openings.push({
              id: `${floor.id}_${r.id}_${op.id}`,
              xCenter: r.x + op.offsetFt,
              widthFt: op.widthFt,
              ySill: levelBase + sill,
              yHead: levelBase + sill + oh,
              kind: op.kind,
              leafStyle: op.leafStyle || (op.kind === 'door' ? 'single' : 'sliding'),
              code: op.code || (op.leafStyle === 'arch' ? 'AR' : op.kind === 'door' ? 'D' : 'W'),
              frameFinish: op.frameFinish || 'teak',
            });
          }
        }
      } else if (viewId === 'SEC_BB') {
        if (cutXFt < r.x || cutXFt > r.x + r.width) continue;
        walls.push({ id: `cut_t_${floor.id}_${r.id}`, xStart: r.y - 0.38, xEnd: r.y + 0.38, yBottom: levelBase, yTop: levelTop, kind: 'cut_poche' });
        walls.push({ id: `cut_b_${floor.id}_${r.id}`, xStart: r.y + r.height - 0.38, xEnd: r.y + r.height + 0.38, yBottom: levelBase, yTop: levelTop, kind: 'cut_poche' });
        walls.push({ id: `bk_${floor.id}_${r.id}`, xStart: r.y, xEnd: r.y + r.height, yBottom: levelBase, yTop: levelTop, kind: 'interior', label: r.name });
        roomLabels.push({ text: r.name, xFt: r.y + r.height / 2, yFt: levelBase + storeyH * 0.56 });
        for (const op of r.openings || []) {
          if (op.wall === 'E' || op.wall === 'W') {
            const oh = op.heightFt || (op.kind === 'door' ? 7 : 4.5);
            const sill = op.kind === 'window' ? op.sillHeightFt ?? 3 : 0;
            openings.push({
              id: `${floor.id}_${r.id}_${op.id}`,
              xCenter: r.y + op.offsetFt,
              widthFt: op.widthFt,
              ySill: levelBase + sill,
              yHead: levelBase + sill + oh,
              kind: op.kind,
              leafStyle: op.leafStyle || (op.kind === 'door' ? 'single' : 'sliding'),
              code: op.code || (op.leafStyle === 'arch' ? 'AR' : op.kind === 'door' ? 'D' : 'W'),
              frameFinish: op.frameFinish || 'teak',
            });
          }
        }
      } else {
        // Exterior Elevation (N, E, S, W)
        const a = mapX(r.x, r.y);
        const b = mapX(r.x + r.width, r.y + r.height);
        walls.push({
          id: `ext_${floor.id}_${r.id}`,
          xStart: Math.min(a, b),
          xEnd: Math.max(a, b),
          yBottom: levelBase,
          yTop: levelTop,
          kind: 'exterior',
          label: r.name,
        });
        for (const op of r.openings || []) {
          if (op.wall !== viewId) continue;
          const worldX =
            op.wall === 'N' || op.wall === 'S' ? r.x + op.offsetFt : r.x + (op.wall === 'E' ? r.width : 0);
          const worldY =
            op.wall === 'E' || op.wall === 'W' ? r.y + op.offsetFt : r.y + (op.wall === 'S' ? r.height : 0);
          const oh = op.heightFt || (op.kind === 'door' ? 7 : 4.5);
          const sill = op.kind === 'window' ? op.sillHeightFt ?? 3 : 0;
          openings.push({
            id: `${floor.id}_${r.id}_${op.id}`,
            xCenter: mapX(worldX, worldY),
            widthFt: op.widthFt,
            ySill: levelBase + sill,
            yHead: levelBase + sill + oh,
            kind: op.kind,
            leafStyle: op.leafStyle || (op.kind === 'door' ? 'single' : 'sliding'),
            code: op.code || (op.leafStyle === 'arch' ? 'AR' : op.kind === 'door' ? 'D' : 'W'),
            frameFinish: op.frameFinish || 'teak',
          });
        }
      }
    }

    // Standalone & curved walls projected or cut
    for (const w of floor.walls || []) {
      const { points } = tessellateArcWall(w, w.arcMid ? 12 : 1);
      const xs = points.map((p) => mapX(p.x, p.y));
      const xMin = Math.min(...xs);
      const xMax = Math.max(...xs);
      const wh = Math.min(storeyH, w.heightFt || storeyH);
      if (viewId === 'SEC_AA' || viewId === 'SEC_BB') {
        const yMin = Math.min(...points.map((p) => (viewId === 'SEC_AA' ? p.y : p.x)));
        const yMax = Math.max(...points.map((p) => (viewId === 'SEC_AA' ? p.y : p.x)));
        const cutPos = viewId === 'SEC_AA' ? cutYFt : cutXFt;
        if (cutPos >= yMin - 0.8 && cutPos <= yMax + 0.8) {
          const hitX = mapX((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2);
          walls.push({
            id: `cut_w_${w.id}`,
            xStart: hitX - 0.35,
            xEnd: hitX + 0.35,
            yBottom: levelBase,
            yTop: levelBase + wh,
            kind: 'cut_poche',
          });
        }
      } else if (w.arcMid && xMax - xMin > 0.5) {
        walls.push({
          id: `arc_el_${w.id}`,
          xStart: xMin,
          xEnd: xMax,
          yBottom: levelBase,
          yTop: levelBase + wh,
          kind: 'curved',
          label: 'Curved Wall',
        });
      }
    }

    // Columns
    for (const col of floor.columns || []) {
      const pos = mapX(col.x, col.y);
      const show =
        viewId === 'SEC_AA'
          ? Math.abs(col.y - cutYFt) <= 4.5
          : viewId === 'SEC_BB'
            ? Math.abs(col.x - cutXFt) <= 4.5
            : true;
      if (show) {
        columns.push({
          id: `${floor.id}_${col.id}`,
          xCenter: pos,
          widthFt: col.widthFt || 1,
          yBottom: levelBase,
          yTop: levelTop,
          code: col.code,
        });
      }
    }

    // Staircases
    for (const st of floor.staircases || []) {
      const spec = computeStaircaseSpec(st);
      const a = mapX(st.x, st.y);
      const b = mapX(st.x + spec.footprintWidthFt, st.y + spec.footprintDepthFt);
      stairs.push({
        id: `${floor.id}_${st.id}`,
        label: st.label,
        xStart: Math.min(a, b),
        xEnd: Math.max(a, b),
        yBottom: levelBase,
        yTop: levelBase + (st.totalRiseFt || storeyH),
        riserCount: spec.riserCount,
      });
    }
  });

  const roofTopY = plinthH + selectedFloors.length * (storeyH + slabThick);
  const totalHeightFt = roofTopY + parapetH;
  datums.push({ label: `PARAPET +${fmtFtIn(totalHeightFt)}`, yFt: totalHeightFt });

  const TITLE_MAP: Record<ElevationViewId, { title: string; subtitle: string }> = {
    N: { title: 'North Exterior Elevation', subtitle: 'Orthographic projection viewed from True North' },
    E: { title: 'East Exterior Elevation', subtitle: 'Orthographic projection viewed from True East' },
    S: { title: 'South Exterior Elevation', subtitle: 'Orthographic projection viewed from True South' },
    W: { title: 'West Exterior Elevation', subtitle: 'Orthographic projection viewed from True West' },
    SEC_AA: { title: 'Cross-Section A–A', subtitle: `Horizontal cut plane at Y = ${cutYFt.toFixed(1)} ft` },
    SEC_BB: { title: 'Cross-Section B–B', subtitle: `Vertical cut plane at X = ${cutXFt.toFixed(1)} ft` },
  };

  return {
    viewId,
    title: TITLE_MAP[viewId].title,
    subtitle: TITLE_MAP[viewId].subtitle,
    spanFt,
    totalHeightFt,
    floorCount: selectedFloors.length,
    walls,
    openings,
    stairs,
    columns,
    datums,
    roomLabels,
    cutPlaneFt: viewId === 'SEC_AA' ? cutYFt : viewId === 'SEC_BB' ? cutXFt : undefined,
  };
}

export function buildElevationSvgString(proj: ElevationProjection, projectName: string): string {
  const px = 14;
  const padL = 88;
  const padR = 46;
  const padT = 56;
  const padB = 54;
  const W = Math.max(640, Math.round(proj.spanFt * px + padL + padR));
  const H = Math.max(360, Math.round(proj.totalHeightFt * px + padT + padB));
  const sx = (ft: number) => padL + ft * px;
  const sy = (ft: number) => H - padB - ft * px;

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<defs><pattern id="cutHatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="8" stroke="#111915" stroke-width="1.6"/></pattern></defs>`,
    `<rect width="${W}" height="${H}" fill="#FAF8F3"/>`,
    `<text x="${padL}" y="26" font-family="Georgia,serif" font-size="16" fill="#111915" font-weight="600">${projectName} — ${proj.title}</text>`,
    `<text x="${padL}" y="42" font-family="monospace" font-size="9" fill="#5C6760">${proj.subtitle} · Scale 1 ft = ${px} px</text>`,
    `<line x1="${padL - 24}" y1="${sy(0)}" x2="${W - 20}" y2="${sy(0)}" stroke="#111915" stroke-width="2.2"/>`,
  ];

  // Datums
  for (const d of proj.datums) {
    const yy = sy(d.yFt);
    lines.push(`<line x1="${padL - 12}" y1="${yy}" x2="${W - padR + 8}" y2="${yy}" stroke="#9A7B3E" stroke-width="0.7" stroke-dasharray="4 3"/>`);
    lines.push(`<text x="${padL - 16}" y="${yy + 3}" text-anchor="end" font-family="monospace" font-size="8" fill="#7C5E22">${d.label}</text>`);
  }

  // Walls
  for (const w of proj.walls) {
    const fill = w.kind === 'cut_poche' ? 'url(#cutHatch)' : w.kind === 'curved' ? '#ECE6D8' : w.kind === 'interior' ? '#FFFFFF' : '#F3EFE4';
    const strokeW = w.kind === 'cut_poche' ? 2 : 1.1;
    lines.push(
      `<rect x="${sx(w.xStart).toFixed(1)}" y="${sy(w.yTop).toFixed(1)}" width="${Math.max(2, (w.xEnd - w.xStart) * px).toFixed(1)}" height="${((w.yTop - w.yBottom) * px).toFixed(1)}" fill="${fill}" stroke="#143628" stroke-width="${strokeW}"/>`
    );
  }

  // Columns
  for (const c of proj.columns) {
    lines.push(
      `<rect x="${sx(c.xCenter - c.widthFt / 2).toFixed(1)}" y="${sy(c.yTop).toFixed(1)}" width="${Math.max(6, c.widthFt * px).toFixed(1)}" height="${((c.yTop - c.yBottom) * px).toFixed(1)}" fill="#C4CBC6" fill-opacity="0.7" stroke="#111915" stroke-width="1"/>`
    );
  }

  // Stairs
  for (const st of proj.stairs) {
    const steps = Math.min(20, Math.max(4, st.riserCount));
    const sw = (st.xEnd - st.xStart) * px;
    const sh = (st.yTop - st.yBottom) * px;
    const pts: string[] = [];
    for (let i = 0; i < steps; i++) {
      const rx = sx(st.xStart) + (sw * i) / steps;
      const ry = sy(st.yBottom) - (sh * i) / steps;
      pts.push(`${rx.toFixed(1)},${ry.toFixed(1)}`, `${rx.toFixed(1)},${(ry - sh / steps).toFixed(1)}`);
    }
    pts.push(`${sx(st.xEnd).toFixed(1)},${sy(st.yTop).toFixed(1)}`);
    lines.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#9A7B3E" stroke-width="1.8"/>`);
  }

  // Openings & Arches
  for (const op of proj.openings) {
    const ow = op.widthFt * px;
    const oh = (op.yHead - op.ySill) * px;
    const x0 = sx(op.xCenter - op.widthFt / 2);
    const y0 = sy(op.yHead);
    const col = FRAME_COLORS[op.frameFinish] || '#7A4F2B';
    if (op.leafStyle === 'arch') {
      const r = Math.min(ow / 2, oh * 0.45);
      lines.push(
        `<path d="M ${x0} ${y0 + oh} L ${x0} ${y0 + r} A ${ow / 2} ${r} 0 0 1 ${x0 + ow} ${y0 + r} L ${x0 + ow} ${y0 + oh} Z" fill="#E9EFF0" stroke="${col}" stroke-width="2.4"/>`
      );
    } else {
      lines.push(
        `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(1)}" fill="${op.kind === 'window' ? '#DCEBF0' : '#EFE7D8'}" stroke="${col}" stroke-width="2"/>`
      );
    }
    lines.push(`<text x="${sx(op.xCenter).toFixed(1)}" y="${(y0 + oh / 2 + 3).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="7.5" fill="#111915">${op.code}</text>`);
  }

  // Parapet Cap
  const roofY = proj.totalHeightFt - 3;
  lines.push(`<rect x="${sx(0)}" y="${sy(proj.totalHeightFt)}" width="${proj.spanFt * px}" height="${3 * px}" fill="#EAE5D8" stroke="#143628" stroke-width="1.4"/>`);
  lines.push(`<line x1="${sx(-0.5)}" y1="${sy(roofY)}" x2="${sx(proj.spanFt + 0.5)}" y2="${sy(roofY)}" stroke="#111915" stroke-width="2.2"/>`);

  // Room labels for sections
  for (const rl of proj.roomLabels) {
    lines.push(`<text x="${sx(rl.xFt)}" y="${sy(rl.yFt)}" text-anchor="middle" font-family="monospace" font-size="9" fill="#143628" font-weight="600">${rl.text}</text>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}
