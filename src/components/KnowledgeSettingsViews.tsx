import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FolderKanban,
  History,
  Image as ImageIcon,
  Lock,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  CLASSICAL_CANON_GLOSSARY,
  DIRECTION_16_ZONES,
  DirectionalZoneInfo,
  ENTRANCE_32_PADAS,
  ROOM_RULES,
  VASTU_DESIGN_MYTHS,
  VASTU_SCHOOLS,
} from '../data/vastuKnowledge';
import { getFloorBounds } from '../engine/geometryEngine';
import {
  loadAiTaskRouting,
  saveAiTaskRouting,
} from '../lib/aiRouting';
import {
  AiProviderId,
  AiTaskKey,
  AiTaskRoutingConfig,
  Direction8,
  NavSectionId,
  ProjectAnalysisReport,
  ProjectRevision,
  UserProfile,
  VastuProject,
  VastuSchoolId,
} from '../types/vastu';
import { VastuCompass, VastuPurushaMandalaDiagram } from './VastuCompass';

async function normalizeBrandImageToPngDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const ratio = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
        const targetW = Math.max(1, Math.round(img.width * ratio));
        const targetH = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

const YONI_NAMES = [
  { name: 'Kaka (Crow · NE)', favored: false },
  { name: 'Dhwaja (Flag · East)', favored: true },
  { name: 'Dhooma (Smoke · SE)', favored: false },
  { name: 'Simha (Lion · South)', favored: true },
  { name: 'Shwana (Hound · SW)', favored: false },
  { name: 'Vrishabha (Bull · West)', favored: true },
  { name: 'Khara (Donkey · NW)', favored: false },
  { name: 'Gaja (Elephant · North)', favored: true },
];

const VARA_NAMES = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/* ==========================================================================
   1. KNOWLEDGE LIBRARY & VASTU LEARNING CENTRE
   ========================================================================== */
interface KnowledgeLibraryViewProps {
  project?: VastuProject | null;
  analysis?: ProjectAnalysisReport | null;
  onUpdateProject?: (updates: Partial<VastuProject>) => Promise<void>;
}

export const KnowledgeLibraryView: React.FC<KnowledgeLibraryViewProps> = ({
  project,
  analysis,
  onUpdateProject,
}) => {
  const [selectedZone, setSelectedZone] = useState<DirectionalZoneInfo>(DIRECTION_16_ZONES[2]);
  const [searchQuery, setSearchQuery] = useState('');
  const [ruleDomainFilter, setRuleDomainFilter] = useState<
    'all' | 'residential' | 'commercial' | 'hospitality' | 'utility'
  >('all');
  const [ruleZoneFilter, setRuleZoneFilter] = useState<'ALL' | Direction8>('ALL');

  const [entranceSideFilter, setEntranceSideFilter] = useState<'ALL' | 'N' | 'E' | 'S' | 'W'>('ALL');
  const [entranceRatingFilter, setEntranceRatingFilter] = useState<
    'ALL' | 'auspicious' | 'neutral' | 'caution' | 'avoid'
  >('ALL');

  const [glossarySearch, setGlossarySearch] = useState('');
  const [glossaryCat, setGlossaryCat] = useState<
    'ALL' | 'Geometry' | 'Elements' | 'Threshold' | 'Proportion' | 'Spatial Core'
  >('ALL');

  const [ayadiLength, setAyadiLength] = useState<number>(40);
  const [ayadiWidth, setAyadiWidth] = useState<number>(30);
  const [ayadiAppliedNote, setAyadiAppliedNote] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<
    'compass' | 'mandala' | 'schools' | 'entrances' | 'rules' | 'glossary' | 'ayadi'
  >('compass');

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return Object.values(ROOM_RULES).filter((r) => {
      if (ruleDomainFilter !== 'all' && r.domain !== ruleDomainFilter) return false;
      if (ruleZoneFilter !== 'ALL' && !r.idealZones.includes(ruleZoneFilter)) return false;
      if (
        q &&
        !r.label.toLowerCase().includes(q) &&
        !r.sourceRef.toLowerCase().includes(q) &&
        !r.idealZones.join(' ').toLowerCase().includes(q) &&
        !r.idealOrientation.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [searchQuery, ruleDomainFilter, ruleZoneFilter]);

  const filteredEntrances = useMemo(() => {
    return ENTRANCE_32_PADAS.filter((p) => {
      if (entranceSideFilter !== 'ALL' && p.side !== entranceSideFilter) return false;
      if (entranceRatingFilter !== 'ALL' && p.rating !== entranceRatingFilter) return false;
      return true;
    });
  }, [entranceSideFilter, entranceRatingFilter]);

  const filteredGlossary = useMemo(() => {
    const q = glossarySearch.trim().toLowerCase();
    return CLASSICAL_CANON_GLOSSARY.filter((g) => {
      if (glossaryCat !== 'ALL' && g.category !== glossaryCat) return false;
      if (
        q &&
        !g.term.toLowerCase().includes(q) &&
        !g.classicalMeaning.toLowerCase().includes(q) &&
        !g.modernArchitecturalTranslation.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [glossarySearch, glossaryCat]);

  const ayadiMetrics = useMemo(() => {
    const L = Math.max(4, Math.min(500, Number(ayadiLength) || 12));
    const W = Math.max(4, Math.min(500, Number(ayadiWidth) || 10));
    const area = Math.round(L * W);
    const perimeter = Math.round(2 * (L + W));
    const ratio = Number((Math.max(L, W) / Math.min(L, W)).toFixed(2));

    // Classical Mayamata Ayadi Shadvarga remainders using whole-unit footprint area
    const ayaRaw = (area * 8) % 12;
    const aya = ayaRaw === 0 ? 12 : ayaRaw;
    const vyayaRaw = (area * 9) % 10;
    const vyaya = vyayaRaw === 0 ? 10 : vyayaRaw;
    const yoniIdx = (area * 3) % 8;
    const yoni = YONI_NAMES[yoniIdx];
    const varaIdx = (area * 9) % 7;
    const vara = VARA_NAMES[varaIdx];
    const nakshatraRaw = (area * 8) % 27;
    const nakshatra = nakshatraRaw === 0 ? 27 : nakshatraRaw;
    const tithiRaw = (area * 9) % 30;
    const tithi = tithiRaw === 0 ? 30 : tithiRaw;

    const proportionGrade =
      ratio <= 1.05
        ? 'Square Symmetry (1:1 · Classical Ideal)'
        : ratio <= 1.65
          ? 'Golden / Classical Harmonic (1:1.1 – 1:1.65)'
          : ratio <= 2.0
            ? 'Acceptable Architectural Rectangle (≤ 1:2)'
            : 'Elongated Ratio (> 1:2 · Consider Zoning Subdivision)';

    return {
      L,
      W,
      area,
      perimeter,
      ratio,
      proportionGrade,
      ratioHealthy: ratio <= 2.0,
      aya,
      vyaya,
      ayaFavorable: aya > vyaya,
      yoni,
      vara,
      nakshatra,
      tithi,
    };
  }, [ayadiLength, ayadiWidth]);

  const harmonicCandidates = useMemo(() => {
    const baseL = Math.max(6, Math.min(400, Math.round(Number(ayadiLength) || 40)));
    const baseW = Math.max(6, Math.min(400, Math.round(Number(ayadiWidth) || 30)));
    const results: Array<{
      L: number;
      W: number;
      area: number;
      aya: number;
      vyaya: number;
      yoniName: string;
      ratio: number;
      delta: number;
    }> = [];
    for (let dL = -3; dL <= 3; dL++) {
      for (let dW = -3; dW <= 3; dW++) {
        if (dL === 0 && dW === 0) continue;
        const cL = baseL + dL;
        const cW = baseW + dW;
        if (cL < 6 || cW < 6) continue;
        const ratio = Math.max(cL, cW) / Math.min(cL, cW);
        if (ratio > 1.65) continue;
        const area = cL * cW;
        const ayaRaw = (area * 8) % 12;
        const aya = ayaRaw === 0 ? 12 : ayaRaw;
        const vyayaRaw = (area * 9) % 10;
        const vyaya = vyayaRaw === 0 ? 10 : vyayaRaw;
        const yoni = YONI_NAMES[(area * 3) % 8];
        if (aya > vyaya && yoni.favored) {
          results.push({
            L: cL,
            W: cW,
            area,
            aya,
            vyaya,
            yoniName: yoni.name.split(' ')[0],
            ratio: Number(ratio.toFixed(2)),
            delta: Math.abs(dL) + Math.abs(dW),
          });
        }
      }
    }
    return results
      .sort((a, b) => a.delta - b.delta || (b.aya - b.vyaya) - (a.aya - a.vyaya))
      .slice(0, 4);
  }, [ayadiLength, ayadiWidth]);

  const activeZoneRooms = useMemo(() => {
    if (!analysis) return [];
    const exact = analysis.roomAnalyses.filter((ra) => ra.direction16 === selectedZone.code);
    if (exact.length > 0) return exact;
    return analysis.roomAnalyses.filter((ra) => ra.direction8 === selectedZone.parent8);
  }, [analysis, selectedZone]);

  const roomsByType = useMemo(() => {
    const map = new Map<string, ProjectAnalysisReport['roomAnalyses']>();
    if (!analysis) return map;
    for (const ra of analysis.roomAnalyses) {
      const list = map.get(ra.roomType) || [];
      list.push(ra);
      map.set(ra.roomType, list);
    }
    return map;
  }, [analysis]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="atelier-card rounded-xl overflow-hidden">
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
                Traceable RAG Knowledge System
              </div>
              <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
                Vastu Shastra Knowledge Library &amp; Reference Canons
              </h2>
              <p className="text-xs text-[#A4B3AA] max-w-2xl mt-1 leading-relaxed">
                Every rule inside Sthapati carries a verifiable source tradition, consensus classification, and modern building-code safety boundary—never mixing contradictory schools silently.
              </p>
            </div>

            <div className="text-xs font-mono tabular-nums text-[#DF8565]">
              {Object.keys(ROOM_RULES).length} Room Rules · {ENTRANCE_32_PADAS.length} Padas ·{' '}
              {CLASSICAL_CANON_GLOSSARY.length} Canons
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center p-1 bg-[#221B17] rounded-lg border border-[#3C2F28]">
            {(
              [
                ['compass', '16-Zone Compass'],
                ['mandala', '81-Pada Mandala'],
                ['schools', '5 Schools'],
                ['entrances', '32 Entrances'],
                ['rules', `Room Rules (${Object.keys(ROOM_RULES).length})`],
                ['glossary', 'Glossary & Myths'],
                ['ayadi', 'Ayadi Calculator'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  activeTab === id
                    ? 'bg-[#C86446] text-[#161210] font-semibold'
                    : 'text-[#C6D1CA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeTab === 'compass' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#DDD2C6] rounded-xl p-6">
            <VastuCompass
              northAngleDeg={0}
              selectedZone={selectedZone.code}
              onSelectZone={(z) => setSelectedZone(z)}
              size={330}
            />
          </div>
          <div className="lg:col-span-7 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#EAE0D5] pb-3 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#9E533B]">
                  {selectedZone.code} · {selectedZone.azimuthStart}°–{selectedZone.azimuthEnd}° · Element: {selectedZone.element}
                </div>
                <h3 className="font-display text-lg font-semibold text-[#231C18] mt-0.5">
                  {selectedZone.name}
                </h3>
              </div>
              <span className="text-xs text-[#5A625E] font-mono">{selectedZone.sourceRef}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
                <div className="font-semibold text-[#231C18]">Presiding Dikpala / Attribute</div>
                <div className="text-[#A64E35] font-medium mt-1">{selectedZone.dikpala}</div>
                <p className="text-[#5A625E] mt-1">{selectedZone.energyAttribute}</p>
              </div>
              <div className="p-3.5 bg-[#F7F2EC] border border-[#EAE0D5] rounded-lg">
                <div className="font-semibold text-[#231C18]">Recommended Materials</div>
                <p className="text-[#5A625E] mt-1">{selectedZone.recommendedMaterials.join(' · ')}</p>
              </div>
              <div className="p-3.5 bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg">
                <div className="font-semibold text-[#A64E35]">Ideal Functions</div>
                <p className="text-[#3F4743] mt-1">{selectedZone.idealSpaces.join(' · ')}</p>
              </div>
              <div className="p-3.5 bg-[#FDF1F0] border border-[#F3C9C5] rounded-lg">
                <div className="font-semibold text-[#8E1C13]">Functions to Avoid</div>
                <p className="text-[#5A2A27] mt-1">{selectedZone.avoidSpaces.join(' · ')}</p>
              </div>
            </div>

            <div className="pt-2">
              <div className="text-xs font-semibold text-[#231C18] mb-2">Zone Colour Swatches</div>
              <div className="flex flex-wrap gap-2.5">
                {selectedZone.recommendedColours.map((c) => (
                  <div
                    key={c.hex}
                    className="flex items-center gap-2 px-3 py-1.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg text-xs"
                  >
                    <span
                      className="w-4 h-4 rounded border border-black/10"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="font-medium text-[#231C18]">{c.name}</span>
                    <span className="font-mono text-[#5A625E]">{c.hex}</span>
                  </div>
                ))}
              </div>
            </div>

            {project && analysis && (
              <div className="pt-3 border-t border-[#EAE0D5] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#231C18]">
                    Rooms in {project.name} Occupying {selectedZone.code} / {selectedZone.parent8}
                  </span>
                  <span className="font-mono text-[11px] text-[#5A625E] tabular-nums">
                    {activeZoneRooms.length} room{activeZoneRooms.length === 1 ? '' : 's'}
                  </span>
                </div>
                {activeZoneRooms.length === 0 ? (
                  <p className="text-[11px] text-[#5A625E]">
                    No room centroid currently falls inside the {selectedZone.code} ({selectedZone.parent8}) sector of your active floorplan.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {activeZoneRooms.map((ra) => (
                      <div
                        key={ra.roomId}
                        className="px-2.5 py-1.5 bg-[#F7F2EC] border border-[#DDD2C6] text-xs flex items-center gap-2"
                      >
                        <span className="font-medium text-[#231C18]">{ra.roomName}</span>
                        <span className="font-mono text-[10px] text-[#5A625E]">{ra.direction16}</span>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums ${
                            ra.score >= 80
                              ? 'text-[#9E533B]'
                              : ra.score >= 60
                                ? 'text-[#8E530B]'
                                : 'text-[#B42318]'
                          }`}
                        >
                          {ra.score}/100
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'mandala' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 bg-white border border-[#DDD2C6] rounded-xl p-6">
            <h3 className="font-display text-sm font-semibold text-[#231C18] mb-1">
              81-Pada Paramasayika Vastu Purusha Mandala
            </h3>
            <p className="text-xs text-[#5A625E] mb-4">
              Classical 9×9 spatial proportion grid separating the central 9-pada Brahmasthan from concentric Daivika, Manusha, and Paisacha perimeter bands.
            </p>
            <VastuPurushaMandalaDiagram />
          </div>
          <div className="lg:col-span-6 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4 text-xs">
            <h3 className="font-display text-sm font-semibold text-[#231C18]">
              Concentric Rings &amp; Panchabhuta Architecture
            </h3>
            <div className="space-y-3">
              <div className="p-3.5 bg-[#F7EFE8] border border-[#DFC9B8] rounded-lg">
                <div className="font-semibold text-[#6F5320]">1. Brahmasthan (Central 9 Padas · Space / Akasha)</div>
                <p className="text-[#5A625E] mt-1">
                  Sacred spatial lung of the dwelling. Classical texts prescribe keeping this core open, bright, and free of columns, wet toilets, heavy stairs, or hearths.
                </p>
              </div>
              <div className="p-3.5 bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg">
                <div className="font-semibold text-[#A64E35]">2. Daivika Band (16 Inner Padas)</div>
                <p className="text-[#5A625E] mt-1">
                  Transitional gallery surrounding the central core—ideal for open corridors, dining galleries, and contemplative alcoves.
                </p>
              </div>
              <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="font-semibold text-[#231C18]">3. Manusha Band (24 Habitable Padas)</div>
                <p className="text-[#5A625E] mt-1">
                  Primary living, sleeping, study, and workspace rooms oriented according to directional element equilibrium.
                </p>
              </div>
              <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="font-semibold text-[#231C18]">4. Paisacha Perimeter (32 Outer Entrance Padas)</div>
                <p className="text-[#5A625E] mt-1">
                  Outer enclosure governing the 32 main door thresholds (N1–N8, E1–E8, S1–S8, W1–W8), compound walls, verandas, and solar shading.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'schools' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Object.values(VASTU_SCHOOLS).map((s) => (
            <div key={s.id} className="bg-white border border-[#DDD2C6] rounded-xl p-5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#231C18]">{s.name}</h3>
                <span className="font-mono text-[11px] text-[#A64E35]">
                  Brahmasthan: {s.brahmasthanStrictness}
                </span>
              </div>
              <p className="text-[#3F4743] leading-relaxed">{s.description}</p>
              <div className="text-[#5A625E]">
                <strong>Primary Sources:</strong> {s.primarySources.join(' · ')}
              </div>
              <div className="text-[#5A625E]">
                <strong>Remedy Approach:</strong> {s.remedyPhilosophy}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'entrances' && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                32 Entrance Padas ({filteredEntrances.length}/32 Shown · Brihat Samhita &amp; Mayamata)
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Perimeter threshold classifications across North, East, South, and West elevations.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={entranceSideFilter}
                onChange={(e) => setEntranceSideFilter(e.target.value as 'ALL' | 'N' | 'E' | 'S' | 'W')}
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="ALL">All Faces</option>
                <option value="N">North (N1–N8)</option>
                <option value="E">East (E1–E8)</option>
                <option value="S">South (S1–S8)</option>
                <option value="W">West (W1–W8)</option>
              </select>
              <select
                value={entranceRatingFilter}
                onChange={(e) =>
                  setEntranceRatingFilter(
                    e.target.value as 'ALL' | 'auspicious' | 'neutral' | 'caution' | 'avoid'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="ALL">All Ratings</option>
                <option value="auspicious">Auspicious Only</option>
                <option value="neutral">Neutral</option>
                <option value="caution">Caution</option>
                <option value="avoid">Avoid</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {filteredEntrances.map((p) => (
              <div
                key={p.code}
                className="p-3 rounded-lg border border-[#DDD2C6] bg-[#F7F2EC] text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-semibold text-[#231C18]">
                    {p.code} · {p.name}
                  </span>
                  <span
                    className={`capitalize text-[11px] font-medium ${
                      p.rating === 'auspicious'
                        ? 'text-[#9E533B]'
                        : p.rating === 'avoid'
                          ? 'text-[#B42318]'
                          : 'text-[#8E530B]'
                    }`}
                  >
                    {p.rating}
                  </span>
                </div>
                <p className="text-[11px] text-[#5A625E] leading-snug">{p.note}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'rules' && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#A64E35]" />
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Searchable Architectural Vastu Rule Database ({filteredRules.length}/{Object.keys(ROOM_RULES).length})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-60">
                <Search className="w-3.5 h-3.5 text-[#5A625E] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search room, direction, text..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
              <select
                value={ruleDomainFilter}
                onChange={(e) =>
                  setRuleDomainFilter(
                    e.target.value as 'all' | 'residential' | 'commercial' | 'hospitality' | 'utility'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="all">All Domains</option>
                <option value="residential">Residential</option>
                <option value="commercial">Commercial</option>
                <option value="hospitality">Hospitality</option>
                <option value="utility">Utility</option>
              </select>
              <select
                value={ruleZoneFilter}
                onChange={(e) => setRuleZoneFilter(e.target.value as 'ALL' | Direction8)}
                className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                <option value="ALL">All Ideal Zones</option>
                {(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as Direction8[]).map((z) => (
                  <option key={z} value={z}>
                    Ideal in {z}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-[#EAE0D5]">
            {filteredRules.map((r) => {
              const matchedInPlan = roomsByType.get(r.type) || [];
              return (
                <div key={r.type} className="py-3.5 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-semibold text-[#231C18]">{r.label}</span>
                      <span className="text-[11px] text-[#5A625E] capitalize">
                        · {r.domain} · {r.element}
                      </span>
                      {matchedInPlan.map((ra) => (
                        <span
                          key={ra.roomId}
                          className={`font-mono text-[10px] px-1.5 py-0.5 border tabular-nums ${
                            ra.score >= 80
                              ? 'bg-[#F5EBE4] border-[#E0C9BA] text-[#9E533B]'
                              : ra.score >= 60
                                ? 'bg-[#F7ECE4] border-[#DFC9B8] text-[#8E530B]'
                                : 'bg-[#FDF1F0] border-[#F3C9C5] text-[#B42318]'
                          }`}
                        >
                          In Plan: {ra.roomName} ({ra.direction16} · {ra.score}/100)
                        </span>
                      ))}
                    </div>
                    <span className="font-mono text-[11px] text-[#A64E35]">
                      Ideal: {r.idealZones.join('/')} · Avoid: {r.avoidZones.join('/')} · {r.consensus}
                    </span>
                  </div>
                  <p className="text-[#3F4743]">{r.idealOrientation}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-[11px] text-[#5A625E]">
                    <div>
                      <strong className="text-[#231C18]">Door/Window:</strong> {r.doorGuidance}
                    </div>
                    <div>
                      <strong className="text-[#231C18]">Lighting &amp; Fixtures:</strong> {r.lightingGuidance}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-[#9E533B]">Source: {r.sourceRef}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'glossary' && (
        <div className="space-y-6">
          {/* Classical Sanskrit Architectural Lexicon */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18]">
                  Classical Sanskrit Architectural Lexicon ({filteredGlossary.length}/{CLASSICAL_CANON_GLOSSARY.length})
                </h3>
                <p className="text-xs text-[#5A625E] mt-0.5">
                  Canonical terms from Mayamata, Manasara, and Brihat Samhita paired with their modern architectural engineering translations.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-52">
                  <Search className="w-3.5 h-3.5 text-[#5A625E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search terms…"
                    value={glossarySearch}
                    onChange={(e) => setGlossarySearch(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <select
                  value={glossaryCat}
                  onChange={(e) =>
                    setGlossaryCat(
                      e.target.value as
                        | 'ALL'
                        | 'Geometry'
                        | 'Elements'
                        | 'Threshold'
                        | 'Proportion'
                        | 'Spatial Core'
                    )
                  }
                  className="px-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Geometry">Geometry</option>
                  <option value="Elements">Elements</option>
                  <option value="Threshold">Threshold</option>
                  <option value="Proportion">Proportion</option>
                  <option value="Spatial Core">Spatial Core</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredGlossary.map((g) => (
                <div
                  key={g.id}
                  className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display font-semibold text-sm text-[#231C18]">
                        {g.term}{' '}
                        <span className="font-normal text-[#9E533B] ml-1">{g.sanskrit}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#5A625E] mt-0.5">
                        {g.category} · {g.source}
                      </div>
                    </div>
                  </div>
                  <p className="text-[#3F4743] leading-relaxed">
                    <strong className="text-[#231C18]">Classical Canon:</strong> {g.classicalMeaning}
                  </p>
                  <p className="text-[#8B3E28] bg-[#F5EBE4] border border-[#E0C9BA] rounded-lg p-2.5 leading-relaxed">
                    <strong>Architectural Practice:</strong> {g.modernArchitecturalTranslation}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Evidence-Based Myths vs Classical Reality */}
          <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#EAE0D5] pb-3 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#231C18] flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-[#9E533B]" />
                  Evidence-Based Vastu: Common Myths vs Classical Canons
                </h3>
                <p className="text-xs text-[#5A625E] mt-0.5">
                  Separating folklore fear from verifiable treatises and modern building physics.
                </p>
              </div>
              <span className="text-xs font-mono text-[#5A625E]">{VASTU_DESIGN_MYTHS.length} topics</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {VASTU_DESIGN_MYTHS.map((m) => (
                <div
                  key={m.id}
                  className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl space-y-2 text-xs"
                >
                  <div className="text-[#8E1B12] font-semibold">
                    Myth: &ldquo;{m.myth}&rdquo;
                  </div>
                  <p className="text-[#231C18] leading-relaxed">
                    <strong className="text-[#A64E35]">Canonical Reality:</strong>{' '}
                    {m.classicalReality}
                  </p>
                  <p className="text-[#5A625E] leading-relaxed">
                    <strong>Design Solution:</strong> {m.architecturalGuidance}
                  </p>
                  <div className="text-[11px] font-mono text-[#9E533B]">{m.sourceRef}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'ayadi' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Inputs & Scaled Proportion Preview */}
          <div className="xl:col-span-5 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#EAE0D5] pb-3">
              <div className="text-[11px] font-mono uppercase tracking-[0.1em] text-[#9E533B]">
                Mayamata Ch. 9 · Harmonic Proportion Check
              </div>
              <h3 className="font-display text-base font-semibold text-[#231C18] flex items-center gap-1.5 mt-0.5">
                <Calculator className="w-4 h-4 text-[#A64E35]" />
                Ayadi Shadvarga &amp; Dimension Calculator
              </h3>
              <p className="text-xs text-[#5A625E] mt-1">
                Test any plot or room footprint in feet to inspect classical Ayadi remainders and architectural aspect-ratio balance.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5A625E] mb-1">
                  Length (ft)
                </label>
                <input
                  type="number"
                  min={4}
                  max={500}
                  value={ayadiLength}
                  onChange={(e) => setAyadiLength(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A625E] mb-1">
                  Width (ft)
                </label>
                <input
                  type="number"
                  min={4}
                  max={500}
                  value={ayadiWidth}
                  onChange={(e) => setAyadiWidth(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {project && project.floors[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const b = getFloorBounds(project.floors[0]);
                    setAyadiLength(Math.max(6, Math.round(b.width)));
                    setAyadiWidth(Math.max(6, Math.round(b.height)));
                    setAyadiAppliedNote(null);
                  }}
                  className="px-2.5 py-1 text-[11px] font-mono font-semibold text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
                >
                  Import Active Floor Bounds
                </button>
              )}
              {[
                { label: 'Master 16×14', l: 16, w: 14 },
                { label: 'Living 22×16', l: 22, w: 16 },
                { label: 'Plot 30×40', l: 40, w: 30 },
                { label: 'Plot 40×60', l: 60, w: 40 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setAyadiLength(preset.l);
                    setAyadiWidth(preset.w);
                    setAyadiAppliedNote(null);
                  }}
                  className="px-2.5 py-1 text-[11px] font-mono bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Live Scaled 3x3 Proportion SVG */}
            <div className="bg-[#F7F2EC] border border-[#DDD2C6] rounded-xl p-4 flex flex-col items-center">
              {(() => {
                const maxBox = 240;
                const scale = maxBox / Math.max(ayadiMetrics.L, ayadiMetrics.W);
                const rw = Math.max(40, ayadiMetrics.L * scale);
                const rh = Math.max(40, ayadiMetrics.W * scale);
                const ox = (280 - rw) / 2;
                const oy = (260 - rh) / 2;
                return (
                  <svg viewBox="0 0 280 260" className="w-full max-w-[280px] h-auto select-none">
                    <rect
                      x={ox}
                      y={oy}
                      width={rw}
                      height={rh}
                      fill="#FFFFFF"
                      stroke="#A64E35"
                      strokeWidth="1.6"
                    />
                    {[1, 2].map((i) => (
                      <g key={i}>
                        <line
                          x1={ox + (rw / 3) * i}
                          y1={oy}
                          x2={ox + (rw / 3) * i}
                          y2={oy + rh}
                          stroke="#D6D1C4"
                          strokeDasharray="3 3"
                        />
                        <line
                          x1={ox}
                          y1={oy + (rh / 3) * i}
                          x2={ox + rw}
                          y2={oy + (rh / 3) * i}
                          stroke="#D6D1C4"
                          strokeDasharray="3 3"
                        />
                      </g>
                    ))}
                    <rect
                      x={ox + rw / 3}
                      y={oy + rh / 3}
                      width={rw / 3}
                      height={rh / 3}
                      fill="rgba(154, 123, 62, 0.14)"
                      stroke="#9E533B"
                      strokeDasharray="2 2"
                    />
                    <text
                      x={140}
                      y={oy - 8}
                      textAnchor="middle"
                      fill="#231C18"
                      fontSize="10.5"
                      fontFamily="ui-monospace, monospace"
                    >
                      {ayadiMetrics.L} ft
                    </text>
                    <text
                      x={ox - 10}
                      y={130}
                      textAnchor="middle"
                      fill="#231C18"
                      fontSize="10.5"
                      fontFamily="ui-monospace, monospace"
                      transform={`rotate(-90 ${ox - 10} 130)`}
                    >
                      {ayadiMetrics.W} ft
                    </text>
                  </svg>
                );
              })()}
              <div className="text-[11px] font-mono text-[#5A625E]">
                Aspect Ratio 1 : {ayadiMetrics.ratio} · {ayadiMetrics.area} sq ft
              </div>
            </div>
          </div>

          {/* Right: 6-Fold Ayadi Readout + Architectural Assessment */}
          <div className="xl:col-span-7 bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="text-[11px] text-[#5A625E]">Footprint Area</div>
                <div className="font-mono tabular-nums text-lg font-semibold text-[#231C18] mt-0.5">
                  {ayadiMetrics.area.toLocaleString()} sq ft
                </div>
              </div>
              <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="text-[11px] text-[#5A625E]">Perimeter</div>
                <div className="font-mono tabular-nums text-lg font-semibold text-[#231C18] mt-0.5">
                  {ayadiMetrics.perimeter} ft
                </div>
              </div>
              <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                <div className="text-[11px] text-[#5A625E]">Proportion Ratio</div>
                <div
                  className={`font-mono tabular-nums text-lg font-semibold mt-0.5 ${
                    ayadiMetrics.ratioHealthy ? 'text-[#9E533B]' : 'text-[#B42318]'
                  }`}
                >
                  1 : {ayadiMetrics.ratio}
                </div>
              </div>
            </div>

            <div
              className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
                ayadiMetrics.ratioHealthy
                  ? 'bg-[#F5EBE4] border-[#E0C9BA] text-[#8B3E28]'
                  : 'bg-[#FCEBE9] border-[#EABAB5] text-[#8E1B12]'
              }`}
            >
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{ayadiMetrics.proportionGrade}</div>
                <p className="mt-0.5 opacity-90">
                  {ayadiMetrics.ratioHealthy
                    ? 'Dimensions support balanced daylight penetration, structural span efficiency, and harmonic classical proportions.'
                    : 'Ratio exceeds 1:2. Classical canons and acoustic/daylight standards advise subdividing elongated plates with a central courtyard or secondary bay.'}
                </p>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#231C18] mb-2.5">
                Ayadi Shadvarga — Six Traditional Harmonic Checks
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">1. Aya (Vitality / Inflow)</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-[#A64E35] mt-0.5">
                    {ayadiMetrics.aya} / 12
                  </div>
                  <div className="text-[11px] text-[#5A625E] mt-1">
                    {ayadiMetrics.ayaFavorable ? 'Exceeds Vyaya (Favorable)' : 'Tune dimension by ±1 ft'}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">2. Vyaya (Outflow / Loss)</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-[#231C18] mt-0.5">
                    {ayadiMetrics.vyaya} / 10
                  </div>
                  <div className="text-[11px] text-[#5A625E] mt-1">
                    Target lower than Aya ({ayadiMetrics.aya})
                  </div>
                </div>
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">3. Yoni (Directional Orientation)</div>
                  <div
                    className={`font-semibold text-xs mt-1 ${
                      ayadiMetrics.yoni.favored ? 'text-[#9E533B]' : 'text-[#8A4710]'
                    }`}
                  >
                    {ayadiMetrics.yoni.name}
                  </div>
                  <div className="text-[11px] text-[#5A625E] mt-1">
                    {ayadiMetrics.yoni.favored ? 'Cardinal Odd Yoni (Preferred)' : 'Sub-cardinal Yoni'}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">4. Vara (Solar Cycle)</div>
                  <div className="font-mono text-sm font-semibold text-[#231C18] mt-1">
                    {ayadiMetrics.vara}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">5. Nakshatra Index</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#231C18] mt-1">
                    Pada #{ayadiMetrics.nakshatra} / 27
                  </div>
                </div>
                <div className="p-3.5 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg">
                  <div className="text-[11px] text-[#5A625E]">6. Tithi Index</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#231C18] mt-1">
                    Lunar #{ayadiMetrics.tithi} / 30
                  </div>
                </div>
              </div>
            </div>

            {/* Harmonic Dimension Solver (±3 ft) */}
            <div className="pt-4 border-t border-[#EAE0D5] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#231C18] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#9E533B]" />
                    Harmonic Dimension Solver (±3 ft)
                  </div>
                  <p className="text-[11px] text-[#5A625E] mt-0.5">
                    Nearest integer footprints satisfying Aya &gt; Vyaya, Cardinal Yoni, and ratio ≤ 1:1.65.
                  </p>
                </div>
                {project && onUpdateProject && (
                  <button
                    type="button"
                    disabled={project.status === 'finalized'}
                    onClick={async () => {
                      await onUpdateProject({ plotAreaSqFt: ayadiMetrics.area });
                      setAyadiAppliedNote(
                        `Updated ${project.name} plot area to ${ayadiMetrics.area.toLocaleString()} sq ft.`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3 h-3" />
                    Apply {ayadiMetrics.area.toLocaleString()} sq ft to Project
                  </button>
                )}
              </div>

              {ayadiAppliedNote && (
                <div className="text-[11px] text-[#9E533B] bg-[#F5EBE4] border border-[#E0C9BA] px-3 py-1.5">
                  {ayadiAppliedNote}
                </div>
              )}

              {harmonicCandidates.length === 0 ? (
                <div className="text-[11px] text-[#5A625E] bg-[#F7F2EC] border border-[#DDD2C6] p-3">
                  No cardinal-Yoni harmonic solution within ±3 ft (try reducing aspect ratio below 1:1.65).
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {harmonicCandidates.map((cand) => (
                    <div
                      key={`${cand.L}x${cand.W}`}
                      className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#231C18] tabular-nums">
                          {cand.L} × {cand.W} ft{' '}
                          <span className="text-[#5A625E] font-normal">({cand.area} sq ft)</span>
                        </div>
                        <div className="font-mono text-[10px] text-[#9E533B] mt-0.5 tabular-nums">
                          Aya {cand.aya} &gt; Vyaya {cand.vyaya} · {cand.yoniName} · 1:{cand.ratio}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAyadiLength(cand.L);
                          setAyadiWidth(cand.W);
                          setAyadiAppliedNote(null);
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-[#A64E35] bg-white hover:bg-[#F5EBE4] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
                      >
                        Load
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   2. SETTINGS, CLIENT CONSULTANCY BRANDING & REVISION HISTORY
   ========================================================================== */
interface SettingsViewProps {
  profile: UserProfile | null;
  project: VastuProject | null;
  analysis: ProjectAnalysisReport | null;
  revisions: ProjectRevision[];
  projects?: VastuProject[];
  onSelectProject?: (id: string) => void;
  onCreateProject?: (projectData: Omit<VastuProject, 'id'>, targetSection?: NavSectionId) => Promise<void>;
  onDeleteProject?: (id: string) => Promise<void>;
  onOpenRevisions?: () => void;
  onUpdateProfile: (
    updates: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'firmName'
        | 'architectTitle'
        | 'councilRegNumber'
        | 'studioContactLine'
        | 'whiteLabelPdf'
        | 'firmLogoDataUrl'
        | 'architectSignatureDataUrl'
        | 'defaultSchool'
      >
    >
  ) => Promise<void>;
  onUpdateProject: (updates: Partial<VastuProject>) => Promise<void>;
  onCreateRevision: (label: string, summary: string) => Promise<void>;
  onRestoreRevision: (rev: ProjectRevision) => Promise<void>;
}

interface ProviderTestResult {
  testing?: boolean;
  ok?: boolean;
  configured?: boolean;
  model?: string;
  latencyMs?: number;
  message?: string;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  project,
  analysis,
  revisions,
  projects = [],
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenRevisions,
  onUpdateProfile,
  onUpdateProject,
  onCreateRevision,
  onRestoreRevision,
}) => {
  const [firmName, setFirmName] = useState(profile?.firmName || 'Sthapati Architectural Vastu Studio');
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [architectTitle, setArchitectTitle] = useState(profile?.architectTitle || 'Principal Vastu Architect');
  const [councilRegNumber, setCouncilRegNumber] = useState(profile?.councilRegNumber || '');
  const [studioContactLine, setStudioContactLine] = useState(profile?.studioContactLine || '');
  const [whiteLabelPdf, setWhiteLabelPdf] = useState<boolean>(Boolean(profile?.whiteLabelPdf));
  const [firmLogoDataUrl, setFirmLogoDataUrl] = useState<string>(profile?.firmLogoDataUrl || '');
  const [architectSignatureDataUrl, setArchitectSignatureDataUrl] = useState<string>(
    profile?.architectSignatureDataUrl || ''
  );
  const [defaultSchool, setDefaultSchool] = useState<VastuSchoolId>(
    profile?.defaultSchool || 'traditional_vastu_shastra'
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [brandUploadError, setBrandUploadError] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingSigRef = useRef(false);
  const [sigHasStroke, setSigHasStroke] = useState(false);

  const [newConstraint, setNewConstraint] = useState('');
  const [revLabel, setRevLabel] = useState('');
  const [portfolioSearch, setPortfolioSearch] = useState('');
  const [portfolioNote, setPortfolioNote] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const [providerStatus, setProviderStatus] = useState<{
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    anthropicConfigured: boolean;
    openrouterConfigured: boolean;
    imageRenderProvider: string;
    defaultTextProvider: string;
    models?: Record<string, string>;
  } | null>(null);
  const [taskRouting, setTaskRouting] = useState<AiTaskRoutingConfig>(() => loadAiTaskRouting());
  const [providerSavedMsg, setProviderSavedMsg] = useState<string | null>(null);
  const [providerTests, setProviderTests] = useState<Record<string, ProviderTestResult>>({});

  useEffect(() => {
    let active = true;
    void fetch('/api/vastu/ai-providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setProviderStatus(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!profile) return;
    setFirmName(profile.firmName || 'Sthapati Architectural Vastu Studio');
    setDisplayName(profile.displayName || '');
    setArchitectTitle(profile.architectTitle || 'Principal Vastu Architect');
    setCouncilRegNumber(profile.councilRegNumber || '');
    setStudioContactLine(profile.studioContactLine || '');
    setWhiteLabelPdf(Boolean(profile.whiteLabelPdf));
    setFirmLogoDataUrl(profile.firmLogoDataUrl || '');
    setArchitectSignatureDataUrl(profile.architectSignatureDataUrl || '');
    setDefaultSchool(profile.defaultSchool || 'traditional_vastu_shastra');
  }, [profile]);

  const isFinalized = project?.status === 'finalized';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSavedMsg(null);
    setBrandUploadError(null);
    try {
      await onUpdateProfile({
        firmName,
        displayName,
        architectTitle,
        councilRegNumber,
        studioContactLine,
        whiteLabelPdf,
        firmLogoDataUrl,
        architectSignatureDataUrl,
        defaultSchool,
      });
      setProfileSavedMsg('White-label branding, signature, and consultancy defaults saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBrandUploadError(null);
    try {
      const png = await normalizeBrandImageToPngDataUrl(file, 420, 160);
      setFirmLogoDataUrl(png);
    } catch (err) {
      setBrandUploadError(err instanceof Error ? err.message : 'Failed to load studio logo.');
    }
  };

  const handleSigUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBrandUploadError(null);
    try {
      const png = await normalizeBrandImageToPngDataUrl(file, 420, 140);
      setArchitectSignatureDataUrl(png);
    } catch (err) {
      setBrandUploadError(err instanceof Error ? err.message : 'Failed to load signature image.');
    }
  };

  const getCanvasPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPt(e);
    ctx.strokeStyle = '#161210';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    isDrawingSigRef.current = true;
    setSigHasStroke(true);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    const ctx = sigCanvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPt(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleSigPointerUp = () => {
    isDrawingSigRef.current = false;
  };

  const handleClearSigPad = () => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setSigHasStroke(false);
  };

  const handleSaveSigPadStroke = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas || !sigHasStroke) return;
    const dataUrl = canvas.toDataURL('image/png');
    setArchitectSignatureDataUrl(dataUrl);
  };

  const handleTestProvider = async (providerKey: 'gemini' | 'openai' | 'anthropic' | 'openrouter') => {
    setProviderTests((prev) => ({
      ...prev,
      [providerKey]: { testing: true },
    }));
    try {
      const resp = await fetch('/api/vastu/test-ai-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: providerKey }),
      });
      const data = await resp.json();
      setProviderTests((prev) => ({
        ...prev,
        [providerKey]: {
          testing: false,
          ok: Boolean(data.ok),
          configured: Boolean(data.configured),
          model: data.model,
          latencyMs: data.latencyMs,
          message: data.message,
        },
      }));
    } catch (err) {
      setProviderTests((prev) => ({
        ...prev,
        [providerKey]: {
          testing: false,
          ok: false,
          message: err instanceof Error ? err.message : 'Network test failed.',
        },
      }));
    }
  };

  const handleTestAllProviders = async () => {
    const keys: Array<'gemini' | 'openai' | 'anthropic' | 'openrouter'> = [
      'gemini',
      'openai',
      'anthropic',
      'openrouter',
    ];
    await Promise.all(keys.map((k) => handleTestProvider(k)));
  };

  const handleUpdateTaskRouting = (task: AiTaskKey, value: string) => {
    const next: AiTaskRoutingConfig = {
      ...taskRouting,
      [task]: value as AiProviderId,
    } as AiTaskRoutingConfig;
    setTaskRouting(next);
    saveAiTaskRouting(next);
    setProviderSavedMsg(`Updated ${task} routing to ${value.toUpperCase()}.`);
  };

  const addConstraint = async () => {
    if (!project || isFinalized || !newConstraint.trim()) return;
    await onUpdateProject({
      constraints: [...(project.constraints || []), newConstraint.trim().slice(0, 180)],
    });
    setNewConstraint('');
  };

  const removeConstraint = async (idx: number) => {
    if (!project || isFinalized) return;
    await onUpdateProject({
      constraints: (project.constraints || []).filter((_, i) => i !== idx),
    });
  };

  const handleSaveRevision = async () => {
    if (!project || !analysis) return;
    const label = revLabel.trim() || `Revision ${revisions.length + 1} (Score ${analysis.overallScore})`;
    await onCreateRevision(
      label,
      `North ${project.northAngleDeg}° · ${project.selectedRemedies.length} remedies selected · ${project.floors.length} floor(s).`
    );
    setRevLabel('');
  };

  const filteredProjects = useMemo(() => {
    const q = portfolioSearch.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.propertyType.toLowerCase().includes(q) ||
        (p.location || '').toLowerCase().includes(q)
    );
  }, [projects, portfolioSearch]);

  const handleExportProjectJson = (p: VastuProject) => {
    const payload = JSON.stringify(p, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_sthapati_backup.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setPortfolioNote(`Exported JSON backup for "${p.name}".`);
  };

  const handleDuplicateProject = async (p: VastuProject) => {
    if (!onCreateProject) return;
    const now = new Date().toISOString();
    const { id: _oldId, ...rest } = p;
    await onCreateProject(
      {
        ...rest,
        name: `${p.name} (Variant)`,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      },
      'settings'
    );
    setPortfolioNote(`Created editable variant "${p.name} (Variant)".`);
  };

  const handleImportProjectJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onCreateProject) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<VastuProject>;
      if (
        !parsed ||
        typeof parsed.name !== 'string' ||
        !Array.isArray(parsed.floors) ||
        parsed.floors.length === 0 ||
        !Array.isArray(parsed.floors[0]?.rooms)
      ) {
        setPortfolioNote('Invalid backup file: expected a Sthapati JSON project with valid floors and rooms.');
        return;
      }
      const now = new Date().toISOString();
      const { id: _ignoredId, ...rest } = parsed as VastuProject;
      await onCreateProject(
        {
          ...rest,
          ownerId: project?.ownerId || rest.ownerId || 'local',
          name: `${parsed.name.slice(0, 64)} (Imported)`,
          status: 'draft',
          createdAt: now,
          updatedAt: now,
        },
        'dashboard'
      );
      setPortfolioNote(`Imported "${parsed.name}" into your studio portfolio.`);
    } catch {
      setPortfolioNote('Could not parse JSON backup file. Please verify the file is valid JSON.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Client Consultancy Mode Branding & White-Label Dossier Sign-Off */}
      <form
        onSubmit={handleSaveProfile}
        className="atelier-card rounded-xl overflow-hidden"
      >
        <div className="bg-[#161210] text-[#F7F2EC] px-6 py-4 border-b border-[#2E2520]">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#DF8565]">
            Practice Identity, Studio Logo &amp; Architect Signature
          </div>
          <h2 className="font-editorial text-2xl font-semibold text-[#F7F2EC] mt-0.5">
            White-Label Dossier Branding &amp; Consultancy Defaults
          </h2>
          <p className="text-xs text-[#A4B3AA] mt-0.5">
            Personalize your architectural practice letterhead, studio logo, registration credentials, and architect signature on exported A4 PDF dossiers.
          </p>
        </div>
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Principal Consultant / Architect Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Consultancy Firm / Practice Name (Printed on Reports)
              </label>
              <input
                type="text"
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Architect Title / Designation
              </label>
              <input
                type="text"
                placeholder="e.g., Principal Architect & Vastu Consultant"
                value={architectTitle}
                onChange={(e) => setArchitectTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                COA / Practice Registration No.
              </label>
              <input
                type="text"
                placeholder="e.g., CA/2018/94812"
                value={councilRegNumber}
                onChange={(e) => setCouncilRegNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Studio Address, Contact &amp; Website Line
              </label>
              <input
                type="text"
                placeholder="e.g., 12 Indiranagar 100ft Rd, Bengaluru · studio@example.com · +91 98450 00000"
                value={studioContactLine}
                onChange={(e) => setStudioContactLine(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1">
                Default Vastu Framework for New Projects
              </label>
              <select
                value={defaultSchool}
                onChange={(e) => setDefaultSchool(e.target.value as VastuSchoolId)}
                className="w-full px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              >
                {Object.values(VASTU_SCHOOLS).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-start gap-2.5 p-2.5 bg-[#FBF7F2] border border-[#DDD2C6] rounded-lg cursor-pointer w-full">
                <input
                  type="checkbox"
                  checked={whiteLabelPdf}
                  onChange={(e) => setWhiteLabelPdf(e.target.checked)}
                  className="mt-0.5 accent-[#A64E35]"
                />
                <span className="text-xs text-[#231C18] leading-snug">
                  <strong>White-Label Dossier Mode</strong>
                  <span className="block text-[11px] text-[#5A625E]">
                    Hide Sthapati platform mark &amp; boilerplate on PDFs when your studio logo is set.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {brandUploadError && (
            <div className="text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2 rounded-lg">
              {brandUploadError}
            </div>
          )}

          {/* Studio Logo + Architect Signature Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Studio Logo Uploader */}
            <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#231C18] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#9E533B]" />
                  Studio Letterhead Logo
                </span>
                {firmLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setFirmLogoDataUrl('')}
                    className="text-[11px] text-[#B42318] hover:underline cursor-pointer"
                  >
                    Remove Logo
                  </button>
                )}
              </div>
              <div className="h-24 bg-white border border-dashed border-[#D5D0C3] rounded-lg flex items-center justify-center p-2 overflow-hidden">
                {firmLogoDataUrl ? (
                  <img
                    src={firmLogoDataUrl}
                    alt="Studio Logo Preview"
                    className="max-h-20 max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-[#7A817C] text-center px-3">
                    No studio logo uploaded yet. Upload PNG, JPG, or SVG (auto-sized for crisp A4 header).
                  </span>
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => void handleLogoUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {firmLogoDataUrl ? 'Replace Studio Logo' : 'Upload Studio Logo'}
              </button>
            </div>

            {/* Architect Signature Pad + Uploader */}
            <div className="p-4 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#231C18] flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5 text-[#9E533B]" />
                  Architect Ink Signature
                </span>
                {architectSignatureDataUrl && (
                  <button
                    type="button"
                    onClick={() => setArchitectSignatureDataUrl('')}
                    className="text-[11px] text-[#B42318] hover:underline cursor-pointer"
                  >
                    Remove Signature
                  </button>
                )}
              </div>
              <canvas
                ref={sigCanvasRef}
                width={420}
                height={110}
                onPointerDown={handleSigPointerDown}
                onPointerMove={handleSigPointerMove}
                onPointerUp={handleSigPointerUp}
                onPointerCancel={handleSigPointerUp}
                className="w-full h-24 bg-white border border-[#D5D0C3] rounded-lg cursor-crosshair touch-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleClearSigPad}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-[#5A625E] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer"
                  >
                    Clear Pad
                  </button>
                  <button
                    type="button"
                    disabled={!sigHasStroke}
                    onClick={handleSaveSigPadStroke}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg cursor-pointer disabled:opacity-45"
                  >
                    Apply Drawn Signature
                  </button>
                </div>
                <input
                  ref={sigInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => void handleSigUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => sigInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Upload Scan
                </button>
              </div>
              {architectSignatureDataUrl && (
                <div className="flex items-center justify-between bg-white border border-[#DDD2C6] px-3 py-1.5 rounded-lg">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#5A625E]">
                    Active Signature on File
                  </span>
                  <img
                    src={architectSignatureDataUrl}
                    alt="Active Architect Signature"
                    className="h-9 max-w-[160px] object-contain"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Live Consultancy Letterhead & Sign-Off Preview */}
          <div className="bg-[#FBF7F2] border border-[#DCD6C8] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD6C8] pb-3">
              <div className="flex items-center gap-3 min-w-0">
                {firmLogoDataUrl && (
                  <img
                    src={firmLogoDataUrl}
                    alt="Letterhead Logo"
                    className="h-10 max-w-[120px] object-contain shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#9E533B]">
                    {whiteLabelPdf && firmLogoDataUrl
                      ? 'White-Label Practice Dossier Preview'
                      : 'Live A4 PDF Dossier Letterhead Preview'}
                  </div>
                  <div className="font-editorial text-lg font-semibold text-[#161210] mt-0.5 truncate">
                    {firmName.trim() || 'Sthapati Architectural Vastu Studio'}
                  </div>
                  {studioContactLine.trim() && (
                    <div className="text-[11px] text-[#5A625E] truncate">{studioContactLine.trim()}</div>
                  )}
                </div>
              </div>
              <div className="text-right text-[11px] font-mono text-[#5A625E]">
                <div className="text-[#161210] font-semibold">
                  {displayName.trim() || 'Principal Vastu Architect'}
                </div>
                <div>{architectTitle.trim() || 'Principal Architect'}</div>
                {councilRegNumber.trim() && (
                  <div className="text-[10px] text-[#7A817C]">Reg: {councilRegNumber.trim()}</div>
                )}
                <div className="text-[#A64E35]">{VASTU_SCHOOLS[defaultSchool]?.name}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-[10px] font-mono text-[#7A817C]">
              <span>ARCHITECTURAL VASTU ASSESSMENT &amp; CERTIFICATION SIGN-OFF</span>
              <div className="flex items-center gap-3">
                {architectSignatureDataUrl ? (
                  <img
                    src={architectSignatureDataUrl}
                    alt="Signature Preview"
                    className="h-8 max-w-[120px] object-contain border-b border-[#161210]/30 pb-0.5"
                  />
                ) : (
                  <span className="italic text-[#8C887D]">Signature line reserved</span>
                )}
                <span>{project ? project.name.toUpperCase() : 'CLIENT DOSSIER'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-[#9E533B]">{profileSavedMsg}</span>
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? 'Saving...' : 'Save Studio Settings & Branding'}
            </button>
          </div>
        </div>
      </form>

      {/* AI Engine, Task-Based Routing & Live Connection Diagnostics */}
      <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#231C18] flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-[#9E533B]" />
              AI Engine, Task Routing &amp; Live Connection Diagnostics
            </h3>
            <p className="text-xs text-[#5A625E] mt-0.5">
              Configure provider keys safely in <strong>AI Studio Secrets</strong> (or <code>.env</code>). Keys stay server-side; assign specialized models per studio workflow and verify connectivity live.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleTestAllProviders()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            Test All Connected
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              key: 'gemini' as const,
              label: 'Google Gemini',
              envName: 'GEMINI_API_KEY',
              active: Boolean(providerStatus?.geminiConfigured),
              role: 'Live Voice + Tools + CAD Vision',
              model: providerStatus?.models?.gemini || 'gemini-4-hydrogen',
            },
            {
              key: 'openai' as const,
              label: 'OpenAI (GPT & DALL-E 3)',
              envName: 'OPENAI_API_KEY',
              active: Boolean(providerStatus?.openaiConfigured),
              role: 'Chat + Vision + Interior Renders',
              model: providerStatus?.models?.openai || 'gpt-4o-mini / dall-e-3',
            },
            {
              key: 'anthropic' as const,
              label: 'Anthropic Claude',
              envName: 'ANTHROPIC_API_KEY',
              active: Boolean(providerStatus?.anthropicConfigured),
              role: 'Canon Reasoning & Replanner',
              model: providerStatus?.models?.anthropic || 'claude-3-5-sonnet-latest',
            },
            {
              key: 'openrouter' as const,
              label: 'OpenRouter Gateway',
              envName: 'OPENROUTER_API_KEY',
              active: Boolean(providerStatus?.openrouterConfigured),
              role: 'Multi-Model Text Routing',
              model: providerStatus?.models?.openrouter || 'openai/gpt-4o-mini',
            },
          ].map((item) => {
            const test = providerTests[item.key];
            return (
              <div
                key={item.key}
                className={`p-3 border rounded-lg flex flex-col justify-between space-y-2 ${
                  item.active
                    ? 'bg-[#F5EBE4] border-[#BFD9C9]'
                    : 'bg-[#F7F2EC] border-[#DDD2C6]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1F1916]">{item.label}</span>
                    <span
                      className={`font-mono text-[10px] uppercase ${
                        item.active ? 'text-[#9E533B]' : 'text-[#7A827C]'
                      }`}
                    >
                      {item.active ? 'Configured' : 'Not Set'}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-[#5A625E] truncate">{item.envName}</div>
                  <div className="text-[11px] text-[#69726C]">{item.role}</div>
                  <div className="font-mono text-[10px] text-[#7A827C] truncate">{item.model}</div>
                </div>

                <div className="pt-1 border-t border-black/5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={Boolean(test?.testing)}
                    onClick={() => void handleTestProvider(item.key)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#231C18] bg-white hover:bg-[#EAE0D5] border border-[#D8D3C6] rounded cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${test?.testing ? 'animate-spin' : ''}`} />
                    {test?.testing ? 'Testing...' : 'Test Connection'}
                  </button>
                  {test && !test.testing && (
                    <span
                      title={test.message || ''}
                      className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
                        test.ok ? 'text-[#9E533B]' : 'text-[#B42318]'
                      }`}
                    >
                      {test.ok ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          {test.latencyMs !== undefined ? `${test.latencyMs} ms` : 'Verified'}
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3 h-3 shrink-0" />
                          {test.configured === false ? 'Key missing' : 'Failed'}
                        </>
                      )}
                    </span>
                  )}
                </div>
                {test && !test.testing && test.message && (
                  <div
                    className={`text-[10px] leading-snug ${
                      test.ok ? 'text-[#9E533B]' : 'text-[#B42318]'
                    }`}
                  >
                    {test.message}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Task-Based Provider Routing Matrix */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#231C18]">
              Task-Based Provider Routing
            </div>
            {providerSavedMsg && (
              <span className="text-xs text-[#9E533B] font-medium">{providerSavedMsg}</span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
              <label className="block font-semibold text-[#231C18]">
                1. Architectural Consultation &amp; Remedy Reasoning
              </label>
              <select
                value={taskRouting.consultation}
                onChange={(e) => handleUpdateTaskRouting('consultation', e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
              >
                <option value="auto">Auto (Best Connected Server Provider)</option>
                <option value="gemini">Google Gemini (Tool Calls + Live Voice)</option>
                <option value="openai">OpenAI (GPT-4o-mini)</option>
                <option value="anthropic">Anthropic Claude (3.5 Sonnet)</option>
                <option value="openrouter">OpenRouter Gateway</option>
              </select>
            </div>

            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
              <label className="block font-semibold text-[#231C18]">
                2. CAD / Blueprint Vision Extraction &amp; Photo Audit
              </label>
              <select
                value={taskRouting.visionCad}
                onChange={(e) => handleUpdateTaskRouting('visionCad', e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
              >
                <option value="auto">Auto (Gemini Vision Primary)</option>
                <option value="gemini">Google Gemini Vision</option>
                <option value="openai">OpenAI GPT-4o-mini Vision</option>
                <option value="anthropic">Anthropic Claude</option>
              </select>
            </div>

            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
              <label className="block font-semibold text-[#231C18]">
                3. Whole-Floorplan Auto-Replan Reasoning
              </label>
              <select
                value={taskRouting.replan}
                onChange={(e) => handleUpdateTaskRouting('replan', e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
              >
                <option value="auto">Auto (Connected Text Provider)</option>
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI GPT-4o-mini</option>
                <option value="anthropic">Anthropic Claude 3.5 Sonnet</option>
                <option value="openrouter">OpenRouter Gateway</option>
              </select>
            </div>

            <div className="p-3 bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg space-y-1.5">
              <label className="block font-semibold text-[#231C18]">
                4. 3D Room Photorealistic Interior Rendering
              </label>
              <select
                value={taskRouting.interiorRender}
                onChange={(e) => handleUpdateTaskRouting('interiorRender', e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#DDD2C6] rounded-lg"
              >
                <option value="auto">Auto (DALL-E 3 if set, else Atelier Concept)</option>
                <option value="openai">OpenAI DALL-E 3 (Requires OPENAI_API_KEY)</option>
                <option value="gemini">Atelier Architectural Concept + Gemini Brief</option>
              </select>
            </div>
          </div>
          <p className="text-[11px] text-[#5A625E] leading-relaxed">
            Add <code className="font-mono">OPENAI_API_KEY</code>, <code className="font-mono">ANTHROPIC_API_KEY</code>, or <code className="font-mono">OPENROUTER_API_KEY</code> in AI Studio Secrets and click Test Connection above without reloading your browser session.
          </p>
        </div>
      </div>

      {/* Active Project Constraints & Vastu School Override */}
      {project && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Active Project Architectural Constraints — {project.name}
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Locked facts the AI Vastu Intelligence Engine must never override.
                {isFinalized ? ' (Reopen project to modify constraints.)' : ''}
              </p>
            </div>
            <Lock className="w-4 h-4 text-[#9E533B]" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addConstraint();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              disabled={isFinalized}
              placeholder="e.g., Cannot shift concrete plumbing shaft or kitchen exterior wall"
              value={newConstraint}
              onChange={(e) => setNewConstraint(e.target.value)}
              className="flex-1 px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isFinalized || !newConstraint.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Constraint
            </button>
          </form>

          <div className="divide-y divide-[#EAE0D5]">
            {(project.constraints || []).length === 0 ? (
              <p className="text-xs text-[#5A625E] py-2">No structural constraints recorded for this project yet.</p>
            ) : (
              (project.constraints || []).map((c, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs gap-3">
                  <span className="text-[#231C18]">{c}</span>
                  <button
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void removeConstraint(idx)}
                    className="p-1 text-[#7A827E] hover:text-[#B42318] disabled:opacity-40 cursor-pointer"
                    title="Remove constraint"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Version & Revision History */}
      {project && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18]">
                Project Revision History (Snapshot &amp; Restore)
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Save immutable project checkpoints before testing major layout or remedy revisions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenRevisions && (
                <button
                  type="button"
                  onClick={onOpenRevisions}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  Open Visual Diff Timeline
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveRevision();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              placeholder="Revision checkpoint label (e.g., Baseline Audit v1)..."
              value={revLabel}
              onChange={(e) => setRevLabel(e.target.value)}
              className="flex-1 px-3 py-2 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Save Snapshot
            </button>
          </form>

          {revisions.length === 0 ? (
            <p className="text-xs text-[#5A625E] py-3">
              No saved revisions yet. Capture a snapshot above to enable instant restore.
            </p>
          ) : (
            <div className="divide-y divide-[#EAE0D5]">
              {revisions.map((rev) => (
                <div key={rev.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-[#231C18]">{rev.label}</div>
                    <div className="text-[#5A625E] font-mono tabular-nums mt-0.5">
                      Score {rev.overallScore}/100 · {rev.summary}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isFinalized}
                    onClick={() => void onRestoreRevision(rev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg cursor-pointer disabled:opacity-45 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Portfolio Manager & JSON Backup */}
      {projects.length > 0 && (
        <div className="bg-white border border-[#DDD2C6] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0D5] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#231C18] flex items-center gap-1.5">
                <FolderKanban className="w-4 h-4 text-[#9E533B]" />
                Studio Portfolio Manager &amp; JSON Backup ({projects.length})
              </h3>
              <p className="text-xs text-[#5A625E] mt-0.5">
                Switch active projects, clone design variants, export full JSON backups, or import archived dossiers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-48">
                <Search className="w-3.5 h-3.5 text-[#5A625E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter projects..."
                  value={portfolioSearch}
                  onChange={(e) => setPortfolioSearch(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
              {onCreateProject && (
                <>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleImportProjectJson(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import JSON
                  </button>
                </>
              )}
            </div>
          </div>

          {portfolioNote && (
            <div className="text-xs text-[#8B3E28] bg-[#F5EBE4] border border-[#E0C9BA] px-3 py-2">
              {portfolioNote}
            </div>
          )}

          <div className="divide-y divide-[#EAE0D5]">
            {filteredProjects.map((p) => {
              const isActive = p.id === project?.id;
              return (
                <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#231C18] truncate">{p.name}</span>
                      {isActive && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B] bg-[#F5EBE4] border border-[#E0C9BA] px-1.5 py-0.5">
                          Active
                        </span>
                      )}
                      {p.status === 'finalized' && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#6B511B] bg-[#F7ECE4] border border-[#DFC9B8] px-1.5 py-0.5">
                          Finalized
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-[#5A625E] mt-0.5 tabular-nums">
                      {p.propertyType.replace('_', ' ')} · {p.floors.length} floor(s) ·{' '}
                      {p.floors.reduce((acc, f) => acc + f.rooms.length, 0)} rooms · N {p.northAngleDeg}°
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isActive && onSelectProject && (
                      <button
                        type="button"
                        onClick={() => onSelectProject(p.id)}
                        className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#A64E35] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
                      >
                        Switch
                      </button>
                    )}
                    {onCreateProject && (
                      <button
                        type="button"
                        onClick={() => void handleDuplicateProject(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="w-3 h-3" />
                        Duplicate
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleExportProjectJson(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      JSON
                    </button>
                    {onDeleteProject && projects.length > 1 && (
                      confirmDeleteId === p.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteProject(p.id);
                              setConfirmDeleteId(null);
                              setPortfolioNote(`Deleted "${p.name}".`);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-white bg-[#B42318] hover:bg-[#8E1C13] cursor-pointer whitespace-nowrap"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] text-[#5A625E] hover:text-[#231C18] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="p-1 text-[#7A827E] hover:text-[#B42318] cursor-pointer"
                          title="Delete project"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
