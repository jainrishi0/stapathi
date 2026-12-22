import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  MessageSquarePlus,
  Sparkles,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  CadDraftEntity,
  CadSymbolBlockEntity,
  FloorPlan,
  ProjectAnalysisReport,
  VastuProject,
} from '../types/vastu';
import {
  computeCostedConstructionBoq,
  computeMunicipalCompliance,
  formatInrCompact,
} from '../engine/complianceBoqEngine';
import { buildGfcSheetSvg, GFC_SHEET_CATALOG, GfcSheetId } from '../engine/gfcSheetEngine';
import { ROOM_RULES } from '../data/vastuKnowledge';

export type WorkbenchTabId = 'schedules' | 'auto_mep' | 'ayadi' | 'gfc_pins';

interface MarkupPin {
  id: string;
  author: string;
  roomName: string;
  category: 'client' | 'structural' | 'vastu' | 'mep';
  note: string;
  resolved: boolean;
  createdAt: string;
}

interface CadEngineeringWorkbenchProps {
  open: boolean;
  initialTab: WorkbenchTabId;
  project: VastuProject;
  analysis: ProjectAnalysisReport;
  floor: FloorPlan;
  activeFloorIdx: number;
  onClose: () => void;
  onCommitFloorPatch: (mutator: (draft: FloorPlan) => FloorPlan, label: string) => void;
  onSelectRoom?: (roomId: string) => void;
  onNotify?: (msg: string) => void;
}

const YONI_NAMES = ['Dhwaja (Banner)', 'Dhooma (Smoke)', 'Simha (Lion)', 'Shwana (Dog)', 'Vrishabha (Bull)', 'Khara (Donkey)', 'Gaja (Elephant)', 'Kaka (Crow)'];
const YONI_GOOD = [true, false, true, false, true, false, true, false];
const VARA_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NAKSHATRAS = [
  'Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra', 'Punarvasu', 'Pushya', 'Ashlesha',
  'Magha', 'Purva Phal.', 'Uttara Phal.', 'Hasta', 'Chitra', 'Swati', 'Vishakha', 'Anuradha', 'Jyeshtha',
  'Mula', 'Purva Ash.', 'Uttara Ash.', 'Shravana', 'Dhanishta', 'Shatabhisha', 'Purva Bhad.', 'Uttara Bhad.', 'Revati',
];

function computeAyadiMetrics(widthFt: number, depthFt: number) {
  const w = Math.max(1, Math.round(widthFt));
  const d = Math.max(1, Math.round(depthFt));
  const area = Math.max(1, Math.round(w * d));
  const perim = Math.round(2 * (w + d));
  const aya = ((area * 8) % 12) || 12;
  const vyaya = ((area * 9) % 10) || 10;
  const yoniIdx = (((area * 3) % 8) + 8) % 8;
  const nakIdx = (((area * 8) % 27) + 27) % 27;
  const varaIdx = (((area * 9) % 7) + 7) % 7;
  const ayushya = ((perim * 27) % 100) || 60;
  const favorable = aya > vyaya && YONI_GOOD[yoniIdx];
  return {
    area,
    perim,
    aya,
    vyaya,
    yoni: YONI_NAMES[yoniIdx],
    yoniGood: YONI_GOOD[yoniIdx],
    nakshatra: NAKSHATRAS[nakIdx],
    vara: VARA_NAMES[varaIdx],
    ayushya,
    favorable,
  };
}

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function roomWallDir(wall: string, northAngleDeg: number): string {
  const baseMap: Record<string, number> = { N: 0, E: 90, S: 180, W: 270, north: 0, east: 90, south: 180, west: 270 };
  const base = baseMap[wall] ?? 0;
  const deg = ((base - northAngleDeg) % 360 + 360) % 360;
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

export const CadEngineeringWorkbench: React.FC<CadEngineeringWorkbenchProps> = ({
  open,
  initialTab,
  project,
  analysis,
  floor,
  activeFloorIdx,
  onClose,
  onCommitFloorPatch,
  onSelectRoom,
  onNotify,
}) => {
  const [tab, setTab] = useState<WorkbenchTabId>(initialTab);
  const [schedKind, setSchedKind] = useState<'doors' | 'windows' | 'finishes'>('doors');
  const [gfcSheet, setGfcSheet] = useState<GfcSheetId>('A-102');
  const [plotPaper, setPlotPaper] = useState<'A3' | 'A2' | 'A1'>('A3');
  const [plotScale, setPlotScale] = useState<'1:50' | '1:100' | '1:150' | '1:200'>('1:100');
  const [pinAuthor, setPinAuthor] = useState('Architect');
  const [pinCategory, setPinCategory] = useState<MarkupPin['category']>('client');
  const [pinRoom, setPinRoom] = useState('');
  const [pinText, setPinText] = useState('');
  const [pinFilter, setPinFilter] = useState<'all' | 'open' | 'resolved'>('all');

  const pinStorageKey = `sthapati_markup_pins_v1_${project.id}`;
  const [pins, setPins] = useState<MarkupPin[]>(() => {
    try {
      const raw = localStorage.getItem(pinStorageKey);
      return raw ? (JSON.parse(raw) as MarkupPin[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(pinStorageKey);
      setPins(raw ? (JSON.parse(raw) as MarkupPin[]) : []);
    } catch {
      setPins([]);
    }
  }, [pinStorageKey]);

  const persistPins = (next: MarkupPin[]) => {
    setPins(next);
    try {
      localStorage.setItem(pinStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const doorRows = useMemo(() => {
    let idx = 1;
    const rows: { tag: string; room: string; roomId: string; wall: string; dir: string; widthFt: number; heightFt: number; swing: string }[] = [];
    for (const r of floor.rooms) {
      const doors = (r.openings || []).filter((o) => o.kind === 'door');
      if (doors.length === 0) {
        const doorW = /main|living|foyer/i.test(r.name) ? 3.5 : /bath|toilet|wc/i.test(r.name) ? 2.5 : 3.0;
        const wall = r.doorWall || 'E';
        rows.push({
          tag: `D${idx++}`,
          room: r.name,
          roomId: r.id,
          wall,
          dir: roomWallDir(wall, project.northAngleDeg),
          widthFt: doorW,
          heightFt: 7.0,
          swing: /bath|toilet|wc/i.test(r.name) ? 'Inward RH' : 'Standard LH',
        });
      } else {
        for (const d of doors) {
          rows.push({
            tag: d.code || `D${idx++}`,
            room: r.name,
            roomId: r.id,
            wall: d.wall,
            dir: roomWallDir(d.wall, project.northAngleDeg),
            widthFt: Number((d.widthFt || 3.0).toFixed(1)),
            heightFt: Number((d.heightFt || 7.0).toFixed(1)),
            swing: d.leafStyle === 'arch' ? 'Open Arch' : d.swingDir || 'Inward',
          });
        }
      }
    }
    return rows;
  }, [floor.rooms, project.northAngleDeg]);

  const windowRows = useMemo(() => {
    let idx = 1;
    const rows: { tag: string; room: string; roomId: string; wall: string; dir: string; widthFt: number; sillFt: number; glazeSqFt: number }[] = [];
    for (const r of floor.rooms) {
      const wins = (r.openings || []).filter((o) => o.kind === 'window' || o.kind === 'ventilator');
      if (wins.length === 0) {
        if (!/store|corridor|lift|shaft/i.test(r.name)) {
          const w = /living|hall|master/i.test(r.name) ? 6.0 : /bath|toilet|wc/i.test(r.name) ? 2.0 : 4.5;
          const h = /bath|toilet|wc/i.test(r.name) ? 2.0 : 4.5;
          const wall = r.windowWalls?.[0] || 'N';
          rows.push({
            tag: `W${idx++}`,
            room: r.name,
            roomId: r.id,
            wall,
            dir: roomWallDir(wall, project.northAngleDeg),
            widthFt: w,
            sillFt: /bath|toilet|wc/i.test(r.name) ? 5.0 : 2.5,
            glazeSqFt: Number((w * h).toFixed(1)),
          });
        }
      } else {
        for (const w of wins) {
          const wf = Number((w.widthFt || 4.0).toFixed(1));
          const hf = Number((w.heightFt || 4.5).toFixed(1));
          const sill = Number((w.sillHeightFt ?? (/bath|toilet/i.test(r.name) ? 5.0 : 2.5)).toFixed(1));
          rows.push({
            tag: w.code || `W${idx++}`,
            room: r.name,
            roomId: r.id,
            wall: w.wall,
            dir: roomWallDir(w.wall, project.northAngleDeg),
            widthFt: wf,
            sillFt: sill,
            glazeSqFt: Number((wf * hf).toFixed(1)),
          });
        }
      }
    }
    return rows;
  }, [floor.rooms, project.northAngleDeg]);

  const finishRows = useMemo(() => {
    return floor.rooms.map((r) => {
      const ra = analysis.roomAnalyses.find((a) => a.roomId === r.id);
      const hatch = (floor.hatches || []).find((h) => h.roomId === r.id);
      const rule = ROOM_RULES[r.roomType];
      return {
        id: r.id,
        name: r.name,
        zone: ra?.direction16 || '—',
        areaSqFt: Math.round(r.areaSqFt ?? r.width * r.height),
        perimFt: Math.round(2 * (r.width + r.height)),
        floorFinish: hatch
          ? hatch.pattern.replace('_', ' ')
          : /bath|toilet|wc/i.test(r.name)
            ? 'anti-skid tile'
            : /kitchen/i.test(r.name)
              ? 'matte vitrified'
              : 'travertine / marble',
        ceilingHt: `${/bath|toilet|store/i.test(r.name) ? 9 : 10}'-0"`,
        wallTone: rule?.element ? `${rule.element} plaster` : 'Warm ivory plaster',
      };
    });
  }, [floor.rooms, floor.hatches, analysis.roomAnalyses]);

  const ayadiRows = useMemo(() => {
    return floor.rooms.map((r) => {
      const ra = analysis.roomAnalyses.find((a) => a.roomId === r.id);
      return {
        id: r.id,
        name: r.name,
        zone: ra?.direction16 || '—',
        score: ra?.score ?? 75,
        dims: `${r.width.toFixed(1)}' × ${r.height.toFixed(1)}'`,
        ...computeAyadiMetrics(r.width, r.height),
      };
    });
  }, [floor.rooms, analysis.roomAnalyses]);

  const compliance = useMemo(() => computeMunicipalCompliance(project), [project]);
  const boq = useMemo(() => computeCostedConstructionBoq(project, 'standard'), [project]);

  const gfcPreviewSvg = useMemo(() => {
    if (!open || tab !== 'gfc_pins') return '';
    return buildGfcSheetSvg({
      sheetId: gfcSheet,
      project,
      profile: null,
      activeFloorIdx,
      compliance,
      boq,
      revisionLabel: `${plotPaper} · ${plotScale}`,
    });
  }, [open, tab, gfcSheet, project, activeFloorIdx, compliance, boq, plotPaper, plotScale]);

  const handleExportScheduleCsv = () => {
    const slug = project.name.replace(/\s+/g, '_');
    if (schedKind === 'doors') {
      const csv = ['Tag,Room,Wall,Direction,Width(ft),Height(ft),Swing', ...doorRows.map((r) => `${r.tag},"${r.room}",${r.wall},${r.dir},${r.widthFt},${r.heightFt},"${r.swing}"`)].join('\n');
      downloadText(csv, `${slug}_Door_Schedule.csv`, 'text/csv');
    } else if (schedKind === 'windows') {
      const csv = ['Tag,Room,Wall,Direction,Width(ft),Sill(ft),Glazing(sq ft)', ...windowRows.map((r) => `${r.tag},"${r.room}",${r.wall},${r.dir},${r.widthFt},${r.sillFt},${r.glazeSqFt}`)].join('\n');
      downloadText(csv, `${slug}_Window_Schedule.csv`, 'text/csv');
    } else {
      const csv = ['Room,Zone,Area(sq ft),Perimeter(ft),Flooring,Ceiling,Wall Tone', ...finishRows.map((r) => `"${r.name}",${r.zone},${r.areaSqFt},${r.perimFt},"${r.floorFinish}","${r.ceilingHt}","${r.wallTone}"`)].join('\n');
      downloadText(csv, `${slug}_Finish_Schedule.csv`, 'text/csv');
    }
    onNotify?.(`Exported ${schedKind} schedule CSV`);
  };

  const handleAutoStructuralFraming = () => {
    let added = 0;
    onCommitFloorPatch((draft) => {
      const existing = draft.draftEntities || [];
      const xs = new Set<number>();
      const ys = new Set<number>();
      for (const r of draft.rooms) {
        xs.add(Math.round(r.x * 2) / 2);
        xs.add(Math.round((r.x + r.width) * 2) / 2);
        ys.add(Math.round(r.y * 2) / 2);
        ys.add(Math.round((r.y + r.height) * 2) / 2);
      }
      const xList = [...xs].sort((a, b) => a - b);
      const yList = [...ys].sort((a, b) => a - b);
      if (xList.length < 2 || yList.length < 2) return draft;
      const minX = xList[0];
      const maxX = xList[xList.length - 1];
      const minY = yList[0];
      const maxY = yList[yList.length - 1];
      const beams: CadDraftEntity[] = [];
      const kept = existing.filter((e) => !e.id.startsWith('auto_beam_'));
      xList.forEach((x, i) => {
        beams.push({
          id: `auto_beam_v_${i}`,
          kind: 'line',
          layerId: 'A-GRID',
          points: [{ x, y: minY }, { x, y: maxY }],
          color: '#A64E35',
          lineweightMm: 0.25,
          lineType: 'dashed',
        });
      });
      yList.forEach((y, i) => {
        beams.push({
          id: `auto_beam_h_${i}`,
          kind: 'line',
          layerId: 'A-GRID',
          points: [{ x: minX, y }, { x: maxX, y }],
          color: '#A64E35',
          lineweightMm: 0.25,
          lineType: 'dashed',
        });
      });
      added = beams.length;
      return { ...draft, draftEntities: [...kept, ...beams] };
    }, 'Auto-generated structural framing beam loop');
    onNotify?.(`Generated ${added} structural framing beams on layer A-GRID.`);
  };

  const handleAutoElectricalPlan = () => {
    let added = 0;
    onCommitFloorPatch((draft) => {
      const keptSyms = (draft.symbolBlocks || []).filter((s) => !s.id.startsWith('auto_elec_'));
      const keptLines = (draft.draftEntities || []).filter((e) => !e.id.startsWith('auto_eloop_'));
      const syms: CadSymbolBlockEntity[] = [];
      const loops: CadDraftEntity[] = [];
      const stamp = Date.now();
      for (const r of draft.rooms) {
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        syms.push({
          id: `auto_elec_fan_${r.id}_${stamp}`,
          kind: 'elec_fan',
          category: 'electrical',
          x: cx,
          y: cy,
          widthFt: 3.5,
          depthFt: 3.5,
          rotationDeg: 0,
          scale: 1,
          layerId: 'A-ELEC',
          roomId: r.id,
        });
        const inset = Math.min(2.2, Math.min(r.width, r.height) * 0.22);
        const corners = [
          { x: r.x + inset, y: r.y + inset },
          { x: r.x + r.width - inset, y: r.y + inset },
          { x: r.x + r.width - inset, y: r.y + r.height - inset },
          { x: r.x + inset, y: r.y + r.height - inset },
        ];
        corners.forEach((pt, idx) => {
          syms.push({
            id: `auto_elec_dl_${r.id}_${idx}_${stamp}`,
            kind: 'elec_downlight',
            category: 'electrical',
            x: pt.x,
            y: pt.y,
            widthFt: 0.9,
            depthFt: 0.9,
            rotationDeg: 0,
            scale: 1,
            layerId: 'A-ELEC',
            roomId: r.id,
          });
          loops.push({
            id: `auto_eloop_${r.id}_${idx}_${stamp}`,
            kind: 'line',
            layerId: 'A-ELEC',
            points: [pt, { x: cx, y: cy }],
            color: '#C8782B',
            lineweightMm: 0.13,
            lineType: 'dotted',
          });
        });
        syms.push({
          id: `auto_elec_sw_${r.id}_${stamp}`,
          kind: 'elec_switch',
          category: 'electrical',
          x: r.x + 1.1,
          y: r.y + 0.6,
          widthFt: 0.9,
          depthFt: 0.9,
          rotationDeg: 0,
          scale: 1,
          layerId: 'A-ELEC',
          roomId: r.id,
        });
        if (/bed|living|hall|office/i.test(r.name)) {
          syms.push({
            id: `auto_elec_ac_${r.id}_${stamp}`,
            kind: 'elec_ac_split',
            category: 'electrical',
            x: r.x + r.width - 2.0,
            y: r.y + 0.7,
            widthFt: 2.6,
            depthFt: 0.8,
            rotationDeg: 0,
            scale: 1,
            layerId: 'A-ELEC',
            roomId: r.id,
          });
        }
      }
      if (draft.rooms[0]) {
        syms.push({
          id: `auto_elec_db_${stamp}`,
          kind: 'elec_db_board',
          category: 'electrical',
          x: draft.rooms[0].x + 1.2,
          y: draft.rooms[0].y + draft.rooms[0].height - 0.8,
          widthFt: 1.8,
          depthFt: 0.7,
          rotationDeg: 0,
          scale: 1,
          layerId: 'A-ELEC',
          label: 'DB',
        });
      }
      added = syms.length;
      return {
        ...draft,
        symbolBlocks: [...keptSyms, ...syms],
        draftEntities: [...keptLines, ...loops],
      };
    }, 'Auto-generated electrical lighting & circuit loops');
    onNotify?.(`Stamped ${added} electrical symbols and circuit loop lines on layer A-ELEC.`);
  };

  const handleAutoPlumbingStack = () => {
    let added = 0;
    onCommitFloorPatch((draft) => {
      const kept = (draft.symbolBlocks || []).filter((s) => !s.id.startsWith('auto_plmb_'));
      const syms: CadSymbolBlockEntity[] = [];
      const stamp = Date.now();
      for (const r of draft.rooms) {
        if (/bath|toilet|wc|wash|utility|laundry|kitchen/i.test(r.name) || /bath|kitchen/i.test(r.roomType)) {
          syms.push({
            id: `auto_plmb_trap_${r.id}_${stamp}`,
            kind: 'sanitary_floor_trap',
            category: 'sanitary',
            x: r.x + r.width - 1.2,
            y: r.y + r.height - 1.2,
            widthFt: 1.0,
            depthFt: 1.0,
            rotationDeg: 0,
            scale: 1,
            layerId: 'A-PLMB',
            roomId: r.id,
          });
          if (/kitchen/i.test(r.name) || r.roomType === 'kitchen') {
            syms.push({
              id: `auto_plmb_sink_${r.id}_${stamp}`,
              kind: 'kitchen_sink',
              category: 'kitchen',
              x: r.x + 2.2,
              y: r.y + 1.1,
              widthFt: 2.6,
              depthFt: 1.6,
              rotationDeg: 0,
              scale: 1,
              layerId: 'A-PLMB',
              roomId: r.id,
            });
          } else {
            syms.push({
              id: `auto_plmb_wc_${r.id}_${stamp}`,
              kind: 'sanitary_wc',
              category: 'sanitary',
              x: r.x + 1.6,
              y: r.y + 1.6,
              widthFt: 1.8,
              depthFt: 2.2,
              rotationDeg: 0,
              scale: 1,
              layerId: 'A-PLMB',
              roomId: r.id,
            });
          }
        }
      }
      added = syms.length;
      return { ...draft, symbolBlocks: [...kept, ...syms] };
    }, 'Auto-generated plumbing & wet-area stack');
    onNotify?.(`Placed ${added} plumbing/sanitary symbols on layer A-PLMB.`);
  };

  const handleAddPin = () => {
    const trimmed = pinText.trim();
    if (!trimmed) return;
    const next: MarkupPin = {
      id: `pin_${Date.now()}`,
      author: pinAuthor.trim() || 'Reviewer',
      roomName: pinRoom || floor.rooms[0]?.name || 'General Plan',
      category: pinCategory,
      note: trimmed,
      resolved: false,
      createdAt: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    };
    persistPins([next, ...pins]);
    setPinText('');
    onNotify?.('Pinned collaborative review note to plan.');
  };

  if (!open) return null;

  const filteredPins = pins.filter((p) =>
    pinFilter === 'all' ? true : pinFilter === 'open' ? !p.resolved : p.resolved
  );

  return (
    <div className="bg-[#161210] text-[#F7F2EC] border border-[#C86446]/35 rounded-xl overflow-hidden shadow-xl">
      {/* Header */}
      <div className="px-4 py-2.5 bg-[#120E0C] border-b border-[#F7F2EC]/12 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              ['schedules', 'Schedules', FileSpreadsheet],
              ['auto_mep', 'Framing & MEP', Zap],
              ['ayadi', 'Ayadi & 32-Pada', Compass],
              ['gfc_pins', 'GFC Plot & Pins', FileText],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#C86446] text-[#FAF6F1]'
                    : 'text-[#C9BEB3] hover:bg-[#241D19] hover:text-[#F7F2EC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-[#A6998D] hover:text-[#DF8565] cursor-pointer"
          aria-label="Close Engineering Workbench"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-4 max-h-[420px] overflow-y-auto space-y-4">
        {tab === 'schedules' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#1F1916] p-1 rounded-lg border border-[#F7F2EC]/10">
                {(
                  [
                    ['doors', `Doors (${doorRows.length})`],
                    ['windows', `Windows (${windowRows.length})`],
                    ['finishes', `Room Finishes (${finishRows.length})`],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSchedKind(k)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                      schedKind === k ? 'bg-[#C86446] text-[#FAF6F1]' : 'text-[#C9BEB3] hover:text-[#F7F2EC]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleExportScheduleCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-[#28201C] hover:bg-[#362A24] text-[#DF8565] border border-[#C86446]/40 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#F7F2EC]/12">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#1F1916] text-[#A6998D] font-mono text-[10px] uppercase tracking-wider">
                  {schedKind === 'doors' && (
                    <tr>
                      <th className="py-2 px-3">Tag</th>
                      <th className="py-2 px-3">Space</th>
                      <th className="py-2 px-3">Wall / Dir</th>
                      <th className="py-2 px-3 text-right">Size (W×H)</th>
                      <th className="py-2 px-3">Swing</th>
                    </tr>
                  )}
                  {schedKind === 'windows' && (
                    <tr>
                      <th className="py-2 px-3">Tag</th>
                      <th className="py-2 px-3">Space</th>
                      <th className="py-2 px-3">Wall / Dir</th>
                      <th className="py-2 px-3 text-right">Width / Sill</th>
                      <th className="py-2 px-3 text-right">Glazing</th>
                    </tr>
                  )}
                  {schedKind === 'finishes' && (
                    <tr>
                      <th className="py-2 px-3">Space</th>
                      <th className="py-2 px-3">Zone</th>
                      <th className="py-2 px-3 text-right">Area</th>
                      <th className="py-2 px-3">Flooring</th>
                      <th className="py-2 px-3">Ceiling</th>
                      <th className="py-2 px-3">Wall Finish</th>
                    </tr>
                  )}
                </thead>
                <tbody className="divide-y divide-[#F7F2EC]/08">
                  {schedKind === 'doors' &&
                    doorRows.map((d) => (
                      <tr key={`${d.tag}_${d.roomId}`} onClick={() => onSelectRoom?.(d.roomId)} className="hover:bg-[#241D19] cursor-pointer">
                        <td className="py-2 px-3 font-mono font-semibold text-[#DF8565]">{d.tag}</td>
                        <td className="py-2 px-3 text-[#F7F2EC]">{d.room}</td>
                        <td className="py-2 px-3 font-mono text-[#C9BEB3] capitalize">{d.wall} · {d.dir}</td>
                        <td className="py-2 px-3 font-mono text-right tabular-nums text-[#F7F2EC]">{d.widthFt}' × {d.heightFt}'</td>
                        <td className="py-2 px-3 text-[#C9BEB3]">{d.swing}</td>
                      </tr>
                    ))}
                  {schedKind === 'windows' &&
                    windowRows.map((w) => (
                      <tr key={`${w.tag}_${w.roomId}`} onClick={() => onSelectRoom?.(w.roomId)} className="hover:bg-[#241D19] cursor-pointer">
                        <td className="py-2 px-3 font-mono font-semibold text-[#78A0AD]">{w.tag}</td>
                        <td className="py-2 px-3 text-[#F7F2EC]">{w.room}</td>
                        <td className="py-2 px-3 font-mono text-[#C9BEB3] capitalize">{w.wall} · {w.dir}</td>
                        <td className="py-2 px-3 font-mono text-right tabular-nums text-[#F7F2EC]">{w.widthFt}' / +{w.sillFt}'</td>
                        <td className="py-2 px-3 font-mono text-right tabular-nums text-[#DF8565]">{w.glazeSqFt} sf</td>
                      </tr>
                    ))}
                  {schedKind === 'finishes' &&
                    finishRows.map((f) => (
                      <tr key={f.id} onClick={() => onSelectRoom?.(f.id)} className="hover:bg-[#241D19] cursor-pointer">
                        <td className="py-2 px-3 font-medium text-[#F7F2EC]">{f.name}</td>
                        <td className="py-2 px-3 font-mono text-[#DF8565]">{f.zone}</td>
                        <td className="py-2 px-3 font-mono text-right tabular-nums text-[#F7F2EC]">{f.areaSqFt} sf</td>
                        <td className="py-2 px-3 text-[#C9BEB3] capitalize">{f.floorFinish}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-[#C9BEB3]">{f.ceilingHt}</td>
                        <td className="py-2 px-3 text-[#C9BEB3]">{f.wallTone}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'auto_mep' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="bg-[#1F1916] border border-[#F7F2EC]/12 rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <Layers className="w-5 h-5 text-[#DF8565]" />
                <h3 className="font-serif text-xl text-[#F7F2EC]">Structural Framing Loops</h3>
                <p className="text-xs text-[#C9BEB3] leading-relaxed">
                  Traces every wall boundary across {floor.rooms.length} rooms to lay down continuous dashed RCC beam lines on layer <span className="font-mono text-[#DF8565]">A-GRID</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoStructuralFraming}
                className="w-full py-2 text-xs font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] rounded-lg cursor-pointer transition-colors"
              >
                Auto-Generate Beams
              </button>
            </div>

            <div className="bg-[#1F1916] border border-[#F7F2EC]/12 rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <Zap className="w-5 h-5 text-[#D4A373]" />
                <h3 className="font-serif text-xl text-[#F7F2EC]">Electrical &amp; Lighting Loops</h3>
                <p className="text-xs text-[#C9BEB3] leading-relaxed">
                  Stamps ceiling fans, 4 corner LED downlights, switch boards, split ACs, DB panel, and dotted wiring loops on layer <span className="font-mono text-[#DF8565]">A-ELEC</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoElectricalPlan}
                className="w-full py-2 text-xs font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] rounded-lg cursor-pointer transition-colors"
              >
                Auto-Generate Electrical
              </button>
            </div>

            <div className="bg-[#1F1916] border border-[#F7F2EC]/12 rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <Wrench className="w-5 h-5 text-[#78A0AD]" />
                <h3 className="font-serif text-xl text-[#F7F2EC]">Plumbing &amp; Wet Stack</h3>
                <p className="text-xs text-[#C9BEB3] leading-relaxed">
                  Detects kitchens, baths, toilets, and utility zones to auto-place floor traps, sinks, and WC risers on layer <span className="font-mono text-[#78A0AD]">A-PLMB</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoPlumbingStack}
                className="w-full py-2 text-xs font-semibold bg-[#2D454E] hover:bg-[#3A5965] text-[#F7F2EC] rounded-lg cursor-pointer transition-colors"
              >
                Auto-Generate Plumbing
              </button>
            </div>
          </div>
        )}

        {tab === 'ayadi' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#C9BEB3]">
              <span>Room-by-room classical <strong className="text-[#F7F2EC]">Ayadi Shadvarga</strong> ratios &amp; live Vastu scores. Click any card to focus on canvas.</span>
              <span className="font-mono text-[11px] text-[#DF8565] tabular-nums">
                {ayadiRows.filter((r) => r.favorable).length}/{ayadiRows.length} favorable Yoni &amp; Aya
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ayadiRows.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelectRoom?.(a.id)}
                  className="text-left p-3.5 rounded-xl bg-[#1F1916] hover:bg-[#2A211C] border border-[#F7F2EC]/12 hover:border-[#C86446]/45 transition-colors cursor-pointer space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F7F2EC] truncate">{a.name}</div>
                      <div className="font-mono text-[10px] text-[#A6998D] tabular-nums">
                        {a.dims} · {a.zone} · {a.area} sf
                      </div>
                    </div>
                    <span className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${a.favorable ? 'text-[#78A0AD]' : 'text-[#DF8565]'}`}>
                      {a.score}/100
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F7F2EC]/08 font-mono text-[10px]">
                    <div>
                      <div className="text-[#84766B]">Aya/Vyaya</div>
                      <div className={a.aya > a.vyaya ? 'text-[#78A0AD]' : 'text-[#DF8565]'}>{a.aya} / {a.vyaya}</div>
                    </div>
                    <div>
                      <div className="text-[#84766B]">Yoni</div>
                      <div className={a.yoniGood ? 'text-[#78A0AD] truncate' : 'text-[#DF8565] truncate'}>{a.yoni.split(' ')[0]}</div>
                    </div>
                    <div>
                      <div className="text-[#84766B]">Star</div>
                      <div className="text-[#E5DBD0] truncate">{a.nakshatra}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'gfc_pins' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Multi-Sheet GFC Plotter */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {GFC_SHEET_CATALOG.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setGfcSheet(s.id)}
                      className={`px-2 py-1 text-[10.5px] font-mono rounded border cursor-pointer ${
                        gfcSheet === s.id
                          ? 'bg-[#C86446] text-[#FAF6F1] border-[#DF8565]'
                          : 'bg-[#1F1916] text-[#C9BEB3] border-[#F7F2EC]/12 hover:text-[#F7F2EC]'
                      }`}
                    >
                      {s.id}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={plotPaper}
                    onChange={(e) => setPlotPaper(e.target.value as 'A3' | 'A2' | 'A1')}
                    aria-label="Plot sheet size"
                    className="px-2 py-1 text-[10.5px] font-mono bg-[#1F1916] border border-[#F7F2EC]/14 rounded text-[#F7F2EC]"
                  >
                    <option value="A3">A3</option>
                    <option value="A2">A2</option>
                    <option value="A1">A1</option>
                  </select>
                  <select
                    value={plotScale}
                    onChange={(e) => setPlotScale(e.target.value as '1:50' | '1:100' | '1:150' | '1:200')}
                    aria-label="Plot scale"
                    className="px-2 py-1 text-[10.5px] font-mono bg-[#1F1916] border border-[#F7F2EC]/14 rounded text-[#F7F2EC]"
                  >
                    <option value="1:50">1:50</option>
                    <option value="1:100">1:100</option>
                    <option value="1:150">1:150</option>
                    <option value="1:200">1:200</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      downloadText(gfcPreviewSvg, `${project.name.replace(/\s+/g, '_')}_${gfcSheet}_${plotPaper}.svg`, 'image/svg+xml');
                      onNotify?.(`Downloaded GFC sheet ${gfcSheet} (${plotPaper} @ ${plotScale})`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    Plot SVG
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-lg border border-[#F7F2EC]/15 overflow-hidden aspect-[1190/842] max-h-[270px] w-full flex items-center justify-center">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(gfcPreviewSvg)}`}
                  alt={`GFC Sheet ${gfcSheet}`}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between text-[11px] text-[#A6998D] font-mono">
                <span>BOQ Est. {formatInrCompact(boq.grandTotalInr)} · FAR {compliance.achievedFar}/{compliance.preset.maxFar}</span>
                <span className="text-[#DF8565]">{plotPaper} Landscape · Scale {plotScale}</span>
              </div>
            </div>

            {/* Collaborative Review Comment Pins */}
            <div className="lg:col-span-5 bg-[#1F1916] border border-[#F7F2EC]/12 rounded-xl p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F7F2EC]">
                  <MessageSquarePlus className="w-3.5 h-3.5 text-[#DF8565]" />
                  <span>Review Pins ({pins.filter((p) => !p.resolved).length} open)</span>
                </div>
                <div className="flex items-center gap-1 text-[10px]">
                  {(['all', 'open', 'resolved'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setPinFilter(f)}
                      className={`px-1.5 py-0.5 rounded capitalize cursor-pointer ${
                        pinFilter === f ? 'bg-[#C86446] text-[#FAF6F1]' : 'text-[#A6998D] hover:text-[#F7F2EC]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  value={pinAuthor}
                  onChange={(e) => setPinAuthor(e.target.value)}
                  placeholder="Name"
                  className="px-2 py-1 text-[11px] bg-[#161210] border border-[#F7F2EC]/14 rounded text-[#F7F2EC]"
                />
                <select
                  value={pinRoom}
                  onChange={(e) => setPinRoom(e.target.value)}
                  aria-label="Pin room"
                  className="px-2 py-1 text-[11px] bg-[#161210] border border-[#F7F2EC]/14 rounded text-[#F7F2EC]"
                >
                  {floor.rooms.map((r) => (
                    <option key={r.id} value={r.name}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-1.5">
                <select
                  value={pinCategory}
                  onChange={(e) => setPinCategory(e.target.value as MarkupPin['category'])}
                  aria-label="Pin category"
                  className="px-2 py-1 text-[11px] bg-[#161210] border border-[#F7F2EC]/14 rounded text-[#DF8565] shrink-0"
                >
                  <option value="client">Client</option>
                  <option value="vastu">Vastu</option>
                  <option value="structural">Struct</option>
                  <option value="mep">MEP</option>
                </select>
                <input
                  value={pinText}
                  onChange={(e) => setPinText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleAddPin(); }}
                  placeholder="Add markup note..."
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#161210] border border-[#F7F2EC]/14 rounded text-[#F7F2EC]"
                />
                <button
                  type="button"
                  onClick={handleAddPin}
                  className="px-2.5 py-1 text-[11px] font-semibold bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] rounded cursor-pointer shrink-0"
                >
                  Pin
                </button>
              </div>

              <div className="space-y-1.5 max-h-[175px] overflow-y-auto">
                {filteredPins.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-[#84766B] flex flex-col items-center gap-1">
                    <Sparkles className="w-4 h-4 text-[#C86446]/60" />
                    <span>No review pins yet. Tag any room note above.</span>
                  </div>
                ) : (
                  filteredPins.map((p) => (
                    <div key={p.id} className="p-2 rounded-lg bg-[#161210] border border-[#F7F2EC]/10 flex items-start justify-between gap-2 text-[11px]">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono">
                          <span className="text-[#DF8565] uppercase">{p.category}</span>
                          <span className="text-[#84766B]">·</span>
                          <span className="text-[#C9BEB3] truncate">{p.roomName}</span>
                          <span className="text-[#84766B]">· {p.author}</span>
                        </div>
                        <div className={p.resolved ? 'line-through text-[#84766B]' : 'text-[#F7F2EC]'}>{p.note}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => persistPins(pins.map((x) => (x.id === p.id ? { ...x, resolved: !x.resolved } : x)))}
                          title={p.resolved ? 'Reopen pin' : 'Resolve pin'}
                          className={`p-1 cursor-pointer ${p.resolved ? 'text-[#78A0AD]' : 'text-[#93867B] hover:text-[#78A0AD]'}`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => persistPins(pins.filter((x) => x.id !== p.id))}
                          title="Delete pin"
                          className="p-1 text-[#93867B] hover:text-[#C45B54] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
