import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Compass,
  FileCode2,
  Home,
  Hotel,
  Landmark,
  Store,
  Upload,
} from 'lucide-react';
import { ARCHITECTURAL_CASE_STUDIES, ArchitecturalCaseStudy } from '../data/caseStudies';
import { PROPERTY_SUBTYPES, VASTU_SCHOOLS } from '../data/vastuKnowledge';
import { deriveAutoHydrationFromPlan } from '../engine/architecturalIntelligenceEngine';
import { syncFurnitureCadLayer } from '../engine/furnitureAuditEngine';
import { buildDefaultCadLayersForFloor, getFloorBounds } from '../engine/geometryEngine';
import {
  createStarterProjectTemplate,
  runCompleteVastuAnalysis,
} from '../engine/vastuAnalysisEngine';
import { FloorPlan, NavSectionId, PropertyCategory, VastuProject, VastuSchoolId } from '../types/vastu';
import { CadNorthUploadModal, CadUploadApplyPayload } from './CadNorthUploadModal';

interface NewProjectWizardProps {
  ownerId: string;
  defaultSchool: VastuSchoolId;
  onCreateProject: (
    project: Omit<VastuProject, 'id'>,
    targetSection?: NavSectionId
  ) => Promise<void>;
}

const CATEGORIES: { id: PropertyCategory; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'residential', label: 'Residential', desc: 'Apartments, villas, duplexes, farmhouses', icon: <Home className="w-4 h-4" /> },
  { id: 'multi_storey', label: 'Multi-Storey', desc: 'G+1 to G+N floors, basement & terrace', icon: <Building2 className="w-4 h-4" /> },
  { id: 'commercial', label: 'Commercial', desc: 'Corporate offices, retail, clinics, factories', icon: <Store className="w-4 h-4" /> },
  { id: 'hospitality', label: 'Hospitality', desc: 'Hotels, resorts, restaurants, commercial kitchens', icon: <Hotel className="w-4 h-4" /> },
  { id: 'institutional', label: 'Institutional', desc: 'Schools, universities, libraries, civic spaces', icon: <Landmark className="w-4 h-4" /> },
];

export const NewProjectWizard: React.FC<NewProjectWizardProps> = ({
  ownerId,
  defaultSchool,
  onCreateProject,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PropertyCategory>('residential');
  const [propertyType, setPropertyType] = useState(PROPERTY_SUBTYPES.residential[3]);
  const [location, setLocation] = useState('');
  const [clientName, setClientName] = useState('');
  const [plotAreaSqFt, setPlotAreaSqFt] = useState(2400);
  const [builtUpAreaSqFt, setBuiltUpAreaSqFt] = useState(1850);
  const [floorCount, setFloorCount] = useState(1);
  const [northAngleDeg, setNorthAngleDeg] = useState(0);
  const [vastuSchool, setVastuSchool] = useState<VastuSchoolId>(defaultSchool);
  const [submitting, setSubmitting] = useState(false);
  const [loadingStudyId, setLoadingStudyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadedPlan, setUploadedPlan] = useState<CadUploadApplyPayload | null>(null);

  const previewBlueprint = useMemo(() => {
    const starter = createStarterProjectTemplate({
      ownerId: ownerId || 'preview',
      name: name.trim() || `${propertyType} Preview`,
      category,
      propertyType,
      location: location.trim() || 'Site Preview',
      clientName: clientName.trim() || '',
      plotAreaSqFt: Math.max(200, Number(plotAreaSqFt) || 2000),
      builtUpAreaSqFt: Math.max(200, Number(builtUpAreaSqFt) || 1500),
      floorCount,
      northAngleDeg,
      vastuSchool,
    });
    if (uploadedPlan && uploadedPlan.rooms.length > 0) {
      starter.floors = [
        {
          ...starter.floors[0],
          rooms: uploadedPlan.rooms,
        },
        ...starter.floors.slice(1),
      ];
    }
    const floor = starter.floors[0];
    const bounds = getFloorBounds(floor);
    const analysis = runCompleteVastuAnalysis({ ...starter, id: 'wizard_preview' });
    return { floor, bounds, analysis, totalFloors: starter.floors.length };
  }, [
    ownerId,
    name,
    category,
    propertyType,
    location,
    clientName,
    plotAreaSqFt,
    builtUpAreaSqFt,
    floorCount,
    northAngleDeg,
    vastuSchool,
    uploadedPlan,
  ]);

  const handleLoadCaseStudy = async (study: ArchitecturalCaseStudy) => {
    setLoadingStudyId(study.id);
    setError(null);
    try {
      const payload = study.buildProject(ownerId, vastuSchool);
      await onCreateProject(payload, 'dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load architectural case study.');
    } finally {
      setLoadingStudyId(null);
    }
  };

  const handleCategoryChange = (next: PropertyCategory) => {
    setCategory(next);
    setPropertyType(PROPERTY_SUBTYPES[next][0]);
    if (next === 'multi_storey' && floorCount < 2) setFloorCount(2);
  };

  const applyUploadedPlanToStarter = (
    base: Omit<VastuProject, 'id'>,
    plan: CadUploadApplyPayload
  ): Omit<VastuProject, 'id'> => {
    base.northAngleDeg = plan.northAngleDeg;
    base.northConfirmed = plan.northConfirmed;

    const importedFloors: FloorPlan[] =
      plan.additionalFloors && plan.additionalFloors.length >= 2
        ? plan.additionalFloors.map((fl, idx) => {
            const floorObj: FloorPlan = {
              id: idx === 0 && base.floors[0] ? base.floors[0].id : `fl_import_${Date.now()}_${idx}`,
              floorIndex: idx,
              label: fl.label || (idx === 0 ? `Ground Floor · ${plan.fileName}` : `Floor ${idx}`),
              widthFt: fl.widthFt,
              heightFt: fl.heightFt,
              unitSystem: plan.unitSystem,
              extractedClusterLabel: fl.label,
              drawingFormat: plan.drawingFormat,
              sourceFileName: plan.fileName,
              rasterPreviewDataUrl: idx === 0 ? plan.rasterPreviewDataUrl : undefined,
              cadLayerSummary: idx === 0 ? plan.cadLayerSummary : undefined,
              cadLayers: idx === 0 ? plan.cadLayers : undefined,
              cadVectorPrimitives: idx === 0 ? plan.cadVectorPrimitives : undefined,
              cadDiagnostics: idx === 0 ? plan.cadDiagnostics : undefined,
              skpMetadata: idx === 0 ? plan.skpMetadata : undefined,
              northMarker: idx === 0 ? plan.northMarker : undefined,
              rooms: fl.rooms,
            };
            floorObj.cadLayers =
              floorObj.cadLayers && floorObj.cadLayers.length > 0
                ? floorObj.cadLayers
                : buildDefaultCadLayersForFloor(floorObj, plan.northAngleDeg);
            return syncFurnitureCadLayer(floorObj);
          })
        : base.floors.map((f, idx) => {
            if (idx !== 0) return f;
            const singleFloor: FloorPlan = {
              ...f,
              widthFt: plan.widthFt,
              heightFt: plan.heightFt,
              unitSystem: plan.unitSystem,
              drawingFormat: plan.drawingFormat,
              sourceFileName: plan.fileName,
              rasterPreviewDataUrl: plan.rasterPreviewDataUrl,
              cadLayerSummary: plan.cadLayerSummary,
              cadLayers: plan.cadLayers,
              cadVectorPrimitives: plan.cadVectorPrimitives,
              cadDiagnostics: plan.cadDiagnostics,
              skpMetadata: plan.skpMetadata,
              northMarker: plan.northMarker,
              rooms: plan.rooms,
            };
            singleFloor.cadLayers =
              plan.cadLayers && plan.cadLayers.length > 0
                ? plan.cadLayers
                : buildDefaultCadLayersForFloor(singleFloor, plan.northAngleDeg);
            return syncFurnitureCadLayer(singleFloor);
          });

    base.floors = importedFloors;
    base.floorCount = importedFloors.length;

    const hydrateOpts = plan.hydrateOptions || {
      site: true,
      building: true,
      colours: true,
      landscape: true,
    };
    const hydrated = deriveAutoHydrationFromPlan(
      importedFloors,
      plan.northAngleDeg,
      plan.hydration
    );
    if (hydrateOpts.site) {
      base.siteData = { ...base.siteData, ...hydrated.siteDataPatch };
    }
    if (hydrateOpts.building) {
      base.buildingData = { ...base.buildingData, ...hydrated.buildingDataPatch };
    }
    if (hydrateOpts.colours && Object.keys(hydrated.colourSelections).length > 0) {
      base.colourSelections = { ...(base.colourSelections || {}), ...hydrated.colourSelections };
    }
    if (hydrateOpts.landscape && hydrated.landscapeFeatures.length > 0) {
      base.landscapeData = {
        ...base.landscapeData,
        features: hydrated.landscapeFeatures,
      };
    }

    return base;
  };

  const buildProjectPayload = (): Omit<VastuProject, 'id'> => {
    const projectTitle =
      name.trim() ||
      (uploadedPlan
        ? uploadedPlan.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ')
        : 'Untitled Vastu Project');

    const base = createStarterProjectTemplate({
      ownerId,
      name: projectTitle,
      category,
      propertyType,
      location: location.trim() || 'Bengaluru, India',
      clientName: clientName.trim() || 'Private Client',
      plotAreaSqFt,
      builtUpAreaSqFt,
      floorCount: uploadedPlan?.additionalFloors?.length || floorCount,
      northAngleDeg: uploadedPlan ? uploadedPlan.northAngleDeg : northAngleDeg,
      vastuSchool,
    });

    return uploadedPlan ? applyUploadedPlanToStarter(base, uploadedPlan) : base;
  };

  const handlePlanUploaded = async (payload: CadUploadApplyPayload) => {
    setUploadedPlan(payload);
    setNorthAngleDeg(payload.northAngleDeg);
    const estArea = Math.max(400, Math.round(payload.widthFt * payload.heightFt));
    setBuiltUpAreaSqFt(estArea);
    setPlotAreaSqFt(Math.round(estArea * 1.25));
    if (payload.additionalFloors && payload.additionalFloors.length >= 2) {
      setFloorCount(payload.additionalFloors.length);
    }
    if (!name.trim()) {
      setName(payload.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
    }

    // Autonomously create the project and open whichever destination Apply button the user clicked
    if (
      payload.navigateTo === 'reports' ||
      payload.navigateTo === 'furniture_planner' ||
      payload.navigateTo === 'drawing_studio'
    ) {
      setSubmitting(true);
      try {
        const projectTitle =
          name.trim() || payload.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        const base = createStarterProjectTemplate({
          ownerId,
          name: projectTitle,
          category,
          propertyType,
          location: location.trim() || 'Bengaluru, India',
          clientName: clientName.trim() || 'Private Client',
          plotAreaSqFt: Math.round(estArea * 1.25),
          builtUpAreaSqFt: estArea,
          floorCount: payload.additionalFloors?.length || floorCount,
          northAngleDeg: payload.northAngleDeg,
          vastuSchool,
        });
        await onCreateProject(applyUploadedPlanToStarter(base, payload), payload.navigateTo);
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent, targetSection: NavSectionId = 'drawing_studio') => {
    e.preventDefault();
    if (!name.trim() && !uploadedPlan) {
      setError('Please enter a project name or upload a floor plan.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = buildProjectPayload();
      await onCreateProject(payload, targetSection);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="max-w-5xl space-y-6">
        {/* Curated Architectural Case Studies Shelf */}
        <section className="atelier-card rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#EAE0D5] pb-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#9E533B]">
                Curated Atelier Monograph Collection
              </div>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#1F1916] mt-0.5">
                Start From an Architectural Case Study
              </h2>
            </div>
            <p className="text-xs text-[#5C635E] max-w-md">
              Load a fully furnished, True-North-calibrated architectural study with real site, envelope, and remediation telemetry in one click.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ARCHITECTURAL_CASE_STUDIES.map((study) => {
              const isBusy = loadingStudyId === study.id;
              return (
                <div
                  key={study.id}
                  onClick={() => !submitting && void handleLoadCaseStudy(study)}
                  className="group bg-[#FBF7F2] border border-[#DDD2C6] hover:border-[#B8954F] rounded-xl overflow-hidden transition-all duration-200 flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="relative aspect-[4/3] overflow-hidden bg-[#18241E]">
                      <img
                        src={study.coverImage}
                        alt={study.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0D1612]/75 via-transparent to-transparent" />
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-[#EFE9DC] tabular-nums">
                        <span>{study.code} · {study.category}</span>
                        <span>N {study.northAngleDeg}°</span>
                      </div>
                    </div>

                    <div className="p-4">
                      <h3 className="font-editorial text-xl font-semibold text-[#1F1916] leading-snug group-hover:text-[#A64E35] transition-colors">
                        {study.title}
                      </h3>
                      <div className="text-[11px] text-[#5C635E] mt-0.5">
                        {study.location} · {study.plotDimensionsLabel}
                      </div>
                      <p className="text-xs text-[#434B46] mt-2 leading-relaxed line-clamp-2">
                        {study.vastuNarrative}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-[#E5DACE] bg-white flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#5C635E] truncate">
                      {study.propertyType}
                    </span>
                    <button
                      type="button"
                      disabled={isBusy || submitting}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleLoadCaseStudy(study);
                      }}
                      className="px-3 py-1.5 text-[11px] font-medium text-[#F7F2EC] bg-[#A64E35] hover:bg-[#8B3E28] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? 'Opening...' : 'Open Study'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

      <form onSubmit={(e) => void handleSubmit(e, 'drawing_studio')} className="space-y-6">
        <div className="bg-white border border-[#DDD2C6] p-6 space-y-6">
          <div className="border-b border-[#EAE0D5] pb-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#7A817C]">
              Custom Commission or CAD Import
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[#231C18] mt-0.5">
              Initialize Custom Vastu Consultancy Project
            </h2>
            <p className="text-xs text-[#5A625E] mt-1">
              Upload your PDF, DWG, SVG, DXF, or floor plan image directly below for autonomous room extraction, North calibration, layout furniture generation, and instant Vastu reporting—or configure a parametric starter below.
            </p>
          </div>

          {error && (
            <div className="px-4 py-2.5 text-xs bg-[#FDF1F0] border border-[#F3C9C5] text-[#8E1C13]">
              {error}
            </div>
          )}

          {/* 00. Autonomous Floor Plan Import */}
          <div
            className={`p-4 rounded-xl border-2 border-dashed flex flex-wrap items-center justify-between gap-3 ${
              uploadedPlan
                ? 'bg-[#F5EBE4] border-[#A64E35]'
                : 'bg-[#F7F2EC] border-[#C8C3B6]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-white border border-[#DDD2C6] flex items-center justify-center text-[#A64E35] shrink-0">
                {uploadedPlan ? (
                  <CheckCircle2 className="w-5 h-5 text-[#9E533B]" />
                ) : (
                  <FileCode2 className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#231C18]">
                  {uploadedPlan
                    ? `Plan Attached: ${uploadedPlan.fileName}`
                    : '00. Autonomous Floor Plan Import (PDF, DWG, SVG, DXF, PNG, JPG)'}
                </div>
                <div className="text-[11px] text-[#5A625E] mt-0.5">
                  {uploadedPlan
                    ? `${uploadedPlan.rooms.length} rooms extracted · ${uploadedPlan.widthFt}×${uploadedPlan.heightFt} ft · True North locked at ${uploadedPlan.northAngleDeg}° · Furniture populated`
                    : 'Upload your drawing with North direction marker to auto-fill project envelope, rooms, furniture & Vastu report'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploadedPlan ? 'Change / Recalibrate Plan' : 'Upload PDF / DWG / SVG / Image'}
            </button>
          </div>

          {/* Property Category Selection */}
          <div>
            <label className="block text-xs font-semibold text-[#231C18] mb-2.5">
              01. Property Category
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleCategoryChange(c.id)}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A64E35] text-white border-[#A64E35]'
                        : 'bg-[#F7F2EC] text-[#231C18] border-[#DDD2C6] hover:border-[#A64E35]'
                    }`}
                  >
                    <div className="mb-2">{c.icon}</div>
                    <div className="font-display text-xs font-semibold">{c.label}</div>
                    <div
                      className={`text-[11px] mt-0.5 leading-snug ${
                        active ? 'text-white/80' : 'text-[#5A625E]'
                      }`}
                    >
                      {c.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Metadata Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Project Name *
              </label>
              <input
                type="text"
                required={!uploadedPlan}
                placeholder="e.g., Indiranagar Courtyard Residence"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Property Sub-Type
              </label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
              >
                {PROPERTY_SUBTYPES[category].map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                City / Site Location
              </label>
              <input
                type="text"
                placeholder="e.g., Pune, Maharashtra"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Client / Organization Name
              </label>
              <input
                type="text"
                placeholder="e.g., Mehta Family Trust"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg focus:outline-none focus:border-[#A64E35]"
              />
            </div>
          </div>

          {/* Dimensions & Orientation */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Plot Area (sq ft)
              </label>
              <input
                type="number"
                min={100}
                value={plotAreaSqFt}
                onChange={(e) => setPlotAreaSqFt(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Built-Up Area (sq ft)
              </label>
              <input
                type="number"
                min={100}
                value={builtUpAreaSqFt}
                onChange={(e) => setBuiltUpAreaSqFt(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Floors / Levels
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={floorCount}
                onChange={(e) => setFloorCount(Math.max(1, Math.min(12, Number(e.target.value))))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A625E] mb-1.5">
                Initial True North (°)
              </label>
              <div className="flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-[#9E533B] shrink-0" />
                <input
                  type="number"
                  min={0}
                  max={359}
                  value={northAngleDeg}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setNorthAngleDeg(Number.isFinite(parsed) ? ((Math.round(parsed) % 360) + 360) % 360 : 0);
                  }}
                  className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-[#F7F2EC] border border-[#DDD2C6] rounded-lg"
                />
              </div>
              <div className="mt-1.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setNorthAngleDeg((d) => (d + 345) % 360)}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer"
                >
                  -15°
                </button>
                <button
                  type="button"
                  onClick={() => setNorthAngleDeg((d) => (d + 15) % 360)}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] cursor-pointer"
                >
                  +15°
                </button>
                {[0, 90, 180, 270].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => setNorthAngleDeg(deg)}
                    className={`px-1.5 py-0.5 text-[10px] font-mono border cursor-pointer ${
                      northAngleDeg === deg
                        ? 'bg-[#A64E35] text-white border-[#A64E35]'
                        : 'bg-white text-[#5A625E] border-[#DDD2C6] hover:border-[#9E533B]'
                    }`}
                  >
                    {deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : 'W'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Starter Blueprint Silhouette & Interactive Compass Preview */}
          <div className="bg-[#FBF7F2] border border-[#DCD6C8] p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 flex flex-col items-center">
              {(() => {
                const { floor, bounds } = previewBlueprint;
                const svgW = 320;
                const svgH = 190;
                const pad = 22;
                const scale = Math.min(
                  (svgW - pad * 2) / Math.max(10, bounds.width),
                  (svgH - pad * 2) / Math.max(10, bounds.height)
                );
                const ox = (svgW - bounds.width * scale) / 2;
                const oy = (svgH - bounds.height * scale) / 2;
                const raMap = new Map(previewBlueprint.analysis.roomAnalyses.map((r) => [r.roomId, r]));
                return (
                  <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[340px] h-auto bg-white border border-[#DDD2C6]">
                    {floor.rooms.map((rm) => {
                      const rx = ox + (rm.x - bounds.minX) * scale;
                      const ry = oy + (rm.y - bounds.minY) * scale;
                      const rw = Math.max(8, rm.width * scale);
                      const rh = Math.max(8, rm.height * scale);
                      const ra = raMap.get(rm.id);
                      const fill = !ra
                        ? '#F7F2EC'
                        : ra.score >= 80
                          ? '#F5EBE4'
                          : ra.score >= 60
                            ? '#F7ECE4'
                            : '#FDF1F0';
                      return (
                        <g key={rm.id}>
                          <rect
                            x={rx}
                            y={ry}
                            width={rw}
                            height={rh}
                            fill={fill}
                            stroke="#A64E35"
                            strokeWidth="1"
                          />
                          {rw > 26 && rh > 16 && (
                            <text
                              x={rx + rw / 2}
                              y={ry + rh / 2 + 2.5}
                              textAnchor="middle"
                              fontSize="6.5"
                              fontFamily="JetBrains Mono, monospace"
                              fill="#231C18"
                            >
                              {rm.name.slice(0, 12)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
            </div>

            <div className="md:col-span-5 flex items-center gap-4">
              {/* Interactive Brass Compass Dial */}
              <svg viewBox="0 0 92 92" className="w-24 h-24 shrink-0 select-none">
                <circle cx="46" cy="46" r="40" fill="#161210" stroke="#C86446" strokeWidth="1.5" />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const tx = 46 + 31 * Math.sin(rad);
                  const ty = 46 - 31 * Math.cos(rad);
                  const lbl = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][deg / 45];
                  return (
                    <text
                      key={deg}
                      x={tx}
                      y={ty + 3}
                      textAnchor="middle"
                      fontSize="7"
                      fontFamily="JetBrains Mono, monospace"
                      fill={northAngleDeg === deg ? '#DF8565' : '#8FA096'}
                      fontWeight={northAngleDeg === deg ? '700' : '500'}
                      onClick={() => setNorthAngleDeg(deg)}
                      className="cursor-pointer"
                    >
                      {lbl}
                    </text>
                  );
                })}
                <g transform={`rotate(${northAngleDeg} 46 46)`}>
                  <polygon points="46,16 50,46 42,46" fill="#E04F45" />
                  <polygon points="46,76 50,46 42,46" fill="#C86446" opacity="0.65" />
                  <circle cx="46" cy="46" r="3" fill="#F7F2EC" />
                </g>
              </svg>

              <div className="space-y-1 text-xs">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#9E533B]">
                  Live Starter Preview
                </div>
                <div className="font-display font-semibold text-[#231C18]">
                  {uploadedPlan ? 'Uploaded Plan Geometry' : propertyType}
                </div>
                <div className="font-mono text-[11px] text-[#5A625E] tabular-nums">
                  {previewBlueprint.floor.rooms.length} rooms · {previewBlueprint.totalFloors} floor(s) ·{' '}
                  {Math.round(previewBlueprint.bounds.width)}×{Math.round(previewBlueprint.bounds.height)} ft
                </div>
                <div className="font-mono text-xs font-semibold text-[#A64E35] tabular-nums pt-0.5">
                  Est. Baseline Score: {previewBlueprint.analysis.overallScore}/100 · N {northAngleDeg}°
                </div>
              </div>
            </div>
          </div>

          {/* Vastu School Selection */}
          <div>
            <label className="block text-xs font-semibold text-[#231C18] mb-2.5">
              02. Preferred Vastu Knowledge Framework
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {Object.values(VASTU_SCHOOLS).map((school) => {
                const selected = vastuSchool === school.id;
                return (
                  <button
                    key={school.id}
                    type="button"
                    onClick={() => setVastuSchool(school.id)}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#F5EBE4] border-[#A64E35]'
                        : 'bg-[#F7F2EC] border-[#DDD2C6] hover:border-[#9E533B]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-xs font-semibold text-[#231C18]">
                        {school.name}
                      </span>
                      {selected && (
                        <span className="text-[11px] font-medium text-[#A64E35]">Selected</span>
                      )}
                    </div>
                    <p className="text-xs text-[#5A625E] mt-1 leading-relaxed">{school.description}</p>
                    <div className="text-[11px] text-[#7A827E] mt-1.5">
                      Sources: {school.primarySources.join(' · ')}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EAE0D5] flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={(e) => void handleSubmit(e, 'furniture_planner')}
              className="px-4 py-2.5 text-xs font-medium text-[#231C18] bg-[#F7F2EC] hover:bg-[#EAE0D5] border border-[#DDD2C6] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              Create &amp; Open Furniture Plan
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={(e) => void handleSubmit(e, 'reports')}
              className="px-4 py-2.5 text-xs font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              Create &amp; Generate Vastu Report
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-xs font-medium text-white bg-[#A64E35] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Creating Workspace...' : 'Create Project & Open Drawing Studio'}
            </button>
          </div>
        </div>
      </form>
      </div>

      <CadNorthUploadModal
        open={uploadModalOpen}
        currentNorthAngleDeg={northAngleDeg}
        propertyCategory={category}
        existingRooms={uploadedPlan?.rooms || []}
        existingWidthFt={uploadedPlan?.widthFt || 48}
        existingHeightFt={uploadedPlan?.heightFt || 38}
        onClose={() => setUploadModalOpen(false)}
        onApply={handlePlanUploaded}
      />
    </>
  );
};
