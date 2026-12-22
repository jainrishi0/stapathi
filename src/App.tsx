import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Armchair,
  BookOpen,
  Box,
  Building2,
  Cloud,
  Compass,
  Download,
  FileDown,
  FileText,
  FolderPlus,
  History,
  Hotel,
  Layers,
  LayoutDashboard,
  LogOut,
  MapPin,
  Maximize2,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Play,
  Plug,
  Redo2,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareStack,
  Store,
  Trees,
  Undo2,
  Upload,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { AiConsultantView } from './components/AiConsultantView';
import { CadNorthUploadModal, CadUploadApplyPayload } from './components/CadNorthUploadModal';
import { deriveAutoHydrationFromPlan } from './engine/architecturalIntelligenceEngine';
import { CadPluginSuiteView } from './components/CadPluginSuiteView';
import { ClientPresentationMode } from './components/ClientPresentationMode';
import { ClientReviewPortalView } from './components/ClientReviewPortalView';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { DashboardView } from './components/DashboardView';
import { DrawingStudio } from './components/DrawingStudio';
import { FurniturePlannerView } from './components/FurniturePlannerView';
import { KnowledgeLibraryView, SettingsView } from './components/KnowledgeSettingsViews';
import { ColourStudioView, LandscapeVastuView } from './components/LandscapeColourViews';
import { LiveNorthPopover } from './components/LiveNorthPopover';
import { NewProjectWizard } from './components/NewProjectWizard';
import { RemedyCentreView } from './components/RemedyCentreView';
import { ReportsView } from './components/ReportsView';
import { RevisionTimelineModal } from './components/RevisionTimelineModal';
import {
  BuildingVastuView,
  CommercialHospitalityView,
  RoomVastuView,
  SiteVastuView,
} from './components/SpatialAnalysisViews';
import { Vastu3DViewer } from './components/Vastu3DViewer';
import { StudioLobbyPortal } from './components/StudioLobbyPortal';
import { generateArchitecturalPdfDossier } from './engine/pdfDossierExporter';
import { ArchitecturalCaseStudy } from './data/caseStudies';
import {
  getDirection16Info,
  MATERIAL_DATABASE,
  VASTU_SCHOOLS,
} from './data/vastuKnowledge';
import { buildAutonomousOptimizationPatch } from './engine/autonomousOptimizer';
import { recalculateFurnitureDirectionsForNorth } from './engine/furnitureAuditEngine';
import {
  DEFAULT_PLUGIN_LAYERS,
  executeAutonomousCadCommand,
  exportAutonomousVastuDxf,
  generateAutonomousAutoCadScript,
} from './engine/cadPluginEngine';
import {
  auditFloorFurniture,
  computeFloorCadSpatialSyncReport,
  recordSpatialDiagnosticEvent,
  syncFurnitureCadLayer,
} from './engine/furnitureAuditEngine';
import { buildDefaultCadLayersForFloor, parseSvgFloorPlan } from './engine/geometryEngine';
import { parseDxfWithRecognition } from './engine/cadRecognitionEngine';
import {
  createStarterProjectTemplate,
  runCompleteVastuAnalysis,
} from './engine/vastuAnalysisEngine';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  createProjectInFirestore,
  createRevisionSnapshot,
  deleteProjectInFirestore,
  ensureUserProfile,
  loadLocalStudioBrandAssets,
  saveConsultantMessage,
  saveLocalStudioBrandAssets,
  subscribeProjectMessages,
  subscribeProjectRevisions,
  subscribeUserProjects,
  updateProjectInFirestore,
  updateUserProfile,
} from './services/projectRepository';
import {
  CadExtractionDiagnostics,
  CadVectorPrimitive,
  ConsultantMessage,
  FloorPlan,
  NavSectionId,
  ProjectRevision,
  UserProfile,
  VastuProject,
  VastuSchoolId,
} from './types/vastu';

interface SubTabDef {
  id: NavSectionId;
  label: string;
}

interface StudioPillarDef {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  defaultSection: NavSectionId;
  tabs: SubTabDef[];
}

const STUDIO_PILLARS: StudioPillarDef[] = [
  {
    id: 'overview',
    label: 'Project & Studio',
    subtitle: 'Overview & intake',
    icon: <LayoutDashboard className="w-4 h-4" />,
    defaultSection: 'dashboard',
    tabs: [
      { id: 'dashboard', label: 'Project Dashboard' },
      { id: 'new_project', label: 'New Project Wizard' },
    ],
  },
  {
    id: 'cad_3d',
    label: 'CAD & 3D Studio',
    subtitle: 'Drafting & massing',
    icon: <PenTool className="w-4 h-4" />,
    defaultSection: 'drawing_studio',
    tabs: [
      { id: 'drawing_studio', label: '2D Drawing Studio' },
      { id: 'studio_3d', label: '3D Vastu Model' },
      { id: 'cad_plugin', label: 'CAD Plugin Suite' },
    ],
  },
  {
    id: 'spatial_mep',
    label: 'Spatial & MEP Audits',
    subtitle: 'Site, MEP & matrices',
    icon: <Compass className="w-4 h-4" />,
    defaultSection: 'building_vastu',
    tabs: [
      { id: 'site_vastu', label: 'Site Vastu' },
      { id: 'building_vastu', label: 'Building & Multi-Floor MEP' },
      { id: 'room_vastu', label: 'Room Matrix' },
      { id: 'landscape_vastu', label: 'Landscape Vastu' },
      { id: 'commercial_vastu', label: 'Commercial' },
      { id: 'hospitality_vastu', label: 'Hospitality' },
    ],
  },
  {
    id: 'design_remedies',
    label: 'Interiors & Remedies',
    subtitle: 'Furniture, colour & fixes',
    icon: <ShieldCheck className="w-4 h-4" />,
    defaultSection: 'remedy_centre',
    tabs: [
      { id: 'furniture_planner', label: 'Furniture Planner' },
      { id: 'colour_studio', label: 'Colour Studio' },
      { id: 'remedy_centre', label: 'Remedy Centre' },
    ],
  },
  {
    id: 'consultancy',
    label: 'Consultancy & Review',
    subtitle: 'AI, dossier & client pins',
    icon: <Sparkles className="w-4 h-4" />,
    defaultSection: 'ai_consultant',
    tabs: [
      { id: 'ai_consultant', label: 'AI & Live Voice' },
      { id: 'reports', label: 'Reports & PDF' },
      { id: 'client_review', label: 'Client Review Links & Pins' },
    ],
  },
  {
    id: 'canon_practice',
    label: 'Canon & Practice',
    subtitle: 'Treatises & AI routing',
    icon: <Settings className="w-4 h-4" />,
    defaultSection: 'knowledge_library',
    tabs: [
      { id: 'knowledge_library', label: 'Knowledge Library' },
      { id: 'settings', label: 'Studio Settings & AI Keys' },
    ],
  },
];

function findPillarForSection(section: NavSectionId): StudioPillarDef {
  return (
    STUDIO_PILLARS.find((p) => p.tabs.some((t) => t.id === section)) ||
    STUDIO_PILLARS[0]
  );
}

const LOCAL_OWNER_ID = 'local_autonomous_studio';
const LS_PROJECTS_KEY = 'sthapati_local_projects_v1';
const LS_PROFILE_KEY = 'sthapati_local_profile_v1';
const LS_REVISIONS_KEY = 'sthapati_local_revisions_v1';
const LS_MESSAGES_KEY = 'sthapati_local_messages_v1';

function buildSeededShowcaseProject(ownerId: string): Omit<VastuProject, 'id'> {
  const starter = createStarterProjectTemplate({
    ownerId,
    name: 'Indiranagar Courtyard Residence',
    category: 'multi_storey',
    propertyType: 'G+1 Duplex Residence',
    location: 'Bengaluru, Karnataka',
    clientName: 'Ar. Meera & Rohan Deshmukh',
    plotAreaSqFt: 2400,
    builtUpAreaSqFt: 3250,
    floorCount: 2,
    northAngleDeg: 0,
    vastuSchool: 'traditional_vastu_shastra',
  });
  const previewReport = runCompleteVastuAnalysis({ id: 'seed_preview', ...starter });
  return {
    ...starter,
    analysisSummary: {
      overallScore: previewReport.overallScore,
      projectedScore: previewReport.projectedScoreWithRemedies,
      criticalCount: previewReport.concerns.filter((c) => c.severity === 'critical').length,
      moderateCount: previewReport.concerns.filter((c) => c.severity === 'moderate').length,
      minorCount: previewReport.concerns.filter((c) => c.severity === 'minor').length,
      roomCount: previewReport.roomAnalyses.length,
      lastAnalyzedAt: previewReport.generatedAt,
    },
  };
}

function loadLocalProjects(): VastuProject[] {
  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VastuProject[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  const seeded: VastuProject = {
    id: `local_proj_${Date.now()}`,
    ...buildSeededShowcaseProject(LOCAL_OWNER_ID),
  };
  try {
    localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify([seeded]));
  } catch {
    // storage quota fallback
  }
  return [seeded];
}

function loadLocalProfile(): UserProfile {
  const visualAssets = loadLocalStudioBrandAssets();
  try {
    const raw = localStorage.getItem(LS_PROFILE_KEY);
    if (raw) {
      return {
        ...(JSON.parse(raw) as UserProfile),
        ...visualAssets,
      };
    }
  } catch {
    // ignore
  }
  return {
    uid: LOCAL_OWNER_ID,
    displayName: 'Principal Vastu Architect',
    email: 'studio@sthapati.local',
    firmName: 'Sthapati Architectural Vastu Studio',
    defaultSchool: 'traditional_vastu_shastra',
    brandAccent: '#A64E35',
    ...visualAssets,
  };
}

function loadLocalMap<T>(key: string): Record<string, T[]> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as Record<string, T[]>;
  } catch {
    // ignore
  }
  return {};
}

function SthapatiMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" stroke="currentColor" strokeWidth="1.75" />
      <line x1="11.33" y1="2" x2="11.33" y2="30" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <line x1="20.66" y1="2" x2="20.66" y2="30" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <line x1="2" y1="11.33" x2="30" y2="11.33" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <line x1="2" y1="20.66" x2="30" y2="20.66" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <rect x="11.33" y="11.33" width="9.34" height="9.34" fill="#9E533B" fillOpacity="0.28" stroke="#9E533B" strokeWidth="1.25" />
      <path d="M16 4.5L17.4 8.2H14.6L16 4.5Z" fill="currentColor" />
    </svg>
  );
}

type HistorySnapshot = Pick<
  VastuProject,
  | 'northAngleDeg'
  | 'northConfirmed'
  | 'vastuSchool'
  | 'floors'
  | 'siteData'
  | 'buildingData'
  | 'landscapeData'
  | 'constraints'
  | 'selectedRemedies'
  | 'colourSelections'
>;

function extractHistorySnapshot(project: VastuProject): HistorySnapshot {
  return {
    northAngleDeg: project.northAngleDeg,
    northConfirmed: project.northConfirmed,
    vastuSchool: project.vastuSchool,
    floors: structuredClone(project.floors),
    siteData: structuredClone(project.siteData),
    buildingData: structuredClone(project.buildingData),
    landscapeData: structuredClone(project.landscapeData),
    constraints: [...(project.constraints || [])],
    selectedRemedies: structuredClone(project.selectedRemedies || []),
    colourSelections: structuredClone(project.colourSelections || {}),
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(() => loadLocalProfile());
  const [projects, setProjects] = useState<VastuProject[]>(() => loadLocalProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(
    () => loadLocalProjects()[0]?.id || null
  );

  const [revisions, setRevisions] = useState<ProjectRevision[]>([]);
  const [messages, setMessages] = useState<ConsultantMessage[]>([]);

  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [reviewToken, setReviewToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const tok = new URLSearchParams(window.location.search).get('review');
    return tok && tok.trim().length > 0 ? tok.trim() : null;
  });
  const [cadPaletteMode, setCadPaletteMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('plugin') === 'cad';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [cadMaximized, setCadMaximized] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [presentationChapter, setPresentationChapter] = useState<number>(0);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [visitorName, setVisitorName] = useState<string>(() => {
    try {
      return localStorage.getItem('sthapati_lobby_plaque_v1') || '';
    } catch {
      return '';
    }
  });
  const handleChangeVisitorName = (name: string) => {
    setVisitorName(name);
    try {
      localStorage.setItem('sthapati_lobby_plaque_v1', name);
    } catch {
      // ignore storage errors
    }
  };
  const [northPopoverOpen, setNorthPopoverOpen] = useState(false);
  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(null);
  const [activeFloorIdx, setActiveFloorIdx] = useState(0);
  const [scoreDelta, setScoreDelta] = useState<{
    delta: number;
    from: number;
    to: number;
    key: number;
  } | null>(null);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [lastAppliedUploadBanner, setLastAppliedUploadBanner] = useState<{
    fileName: string;
    roomCount: number;
    detectedFurnitureCount: number;
    fixesNeeded: number;
    overallScore: number;
    projectedScore: number;
    northAngleDeg: number;
  } | null>(null);
  const lastTrackedScoreRef = useRef<{ projectId: string; score: number } | null>(null);

  const seededCloudRef = useRef(false);
  // Preserves high-resolution CAD/PDF underlays, DXF vector primitives, and diagnostics in memory
  // even when cloud persistence compacts/omits oversized blobs to stay beneath Firestore's 1 MiB limit.
  const floorMediaCacheRef = useRef<
    Map<
      string,
      {
        rasterPreviewDataUrl?: string;
        cadVectorPrimitives?: CadVectorPrimitive[];
        cadDiagnostics?: CadExtractionDiagnostics;
      }
    >
  >(new Map());
  // Prevents stale Firestore onSnapshot rollbacks from wiping out freshly applied CAD uploads
  const localProjectOverrideRef = useRef<Map<string, VastuProject>>(new Map());
  // Coalesced per-project Firestore write debouncer (prevents write storms & race overwrites during rapid drags/sliders)
  const pendingCloudSyncRef = useRef<
    Map<
      string,
      {
        payload: Partial<Omit<VastuProject, 'id' | 'ownerId' | 'createdAt'>>;
        wasFinalized: boolean;
        expectedState: VastuProject;
        timer: number | null;
      }
    >
  >(new Map());

  const flushCloudSync = useCallback((targetProjectId?: string) => {
    const entries = targetProjectId
      ? (() => {
          const item = pendingCloudSyncRef.current.get(targetProjectId);
          return item ? [[targetProjectId, item] as const] : [];
        })()
      : Array.from(pendingCloudSyncRef.current.entries());

    for (const [projectId, entry] of entries) {
      if (entry.timer !== null) {
        window.clearTimeout(entry.timer);
      }
      pendingCloudSyncRef.current.delete(projectId);
      const { payload, wasFinalized, expectedState } = entry;
      void updateProjectInFirestore(projectId, payload, wasFinalized)
        .then(() => {
          setCloudSyncWarning((prev) => (prev?.projectId === projectId ? null : prev));
          window.setTimeout(() => {
            if (localProjectOverrideRef.current.get(projectId) === expectedState) {
              localProjectOverrideRef.current.delete(projectId);
            }
          }, 2200);
        })
        .catch((err) => {
          console.warn(
            '[flushCloudSync] Cloud sync deferred (protected locally in workspace):',
            err
          );
          setCloudSyncWarning({
            projectId,
            message: 'Latest edits are saved locally in your workspace but pending cloud sync.',
          });
        });
    }
  }, []);

  useEffect(() => {
    const handleVisibilityOrUnload = () => {
      if (document.visibilityState === 'hidden') {
        flushCloudSync();
      }
    };
    const handleBeforeUnload = () => flushCloudSync();
    document.addEventListener('visibilitychange', handleVisibilityOrUnload);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushCloudSync();
    };
  }, [flushCloudSync]);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3600);
    return () => clearTimeout(t);
  }, [toastMessage]);

  // 1. Firebase Auth listener — immediately usable locally when logged out, cloud-synced when logged in
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        const localProjs = loadLocalProjects();
        setProfile(loadLocalProfile());
        setProjects(localProjs);
        setActiveProjectId((curr) =>
          curr && localProjs.some((p) => p.id === curr) ? curr : localProjs[0]?.id || null
        );
        seededCloudRef.current = false;
      } else {
        try {
          const prof = await ensureUserProfile({
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName,
            email: firebaseUser.email,
          });
          setProfile({ ...prof, ...loadLocalStudioBrandAssets() });
        } catch (err) {
          console.error('Failed to ensure cloud profile:', err);
        }
      }
    });
    return () => unsub();
  }, []);

  // Re-sync cloud user profile seamlessly when network reconnects after an offline period
  useEffect(() => {
    if (!user) return;
    const handleOnline = () => {
      void ensureUserProfile({
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
      })
        .then((prof) => setProfile({ ...prof, ...loadLocalStudioBrandAssets() }))
        .catch(() => {
          // handled by ensureUserProfile
        });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user]);

  // 2. Cloud Firestore project subscription when signed in
  useEffect(() => {
    if (!user) return;
    const unsub = subscribeUserProjects(user.uid, (list) => {
      const hydratedMap = new Map<string, VastuProject>();

      for (const proj of list) {
        // If this project has a protected local override (in-flight or deferred cloud sync), keep it!
        const localOverride = localProjectOverrideRef.current.get(proj.id);
        if (localOverride) {
          hydratedMap.set(proj.id, localOverride);
          continue;
        }
        hydratedMap.set(proj.id, {
          ...proj,
          floors: (proj.floors || []).map((fl) => {
            const cached = floorMediaCacheRef.current.get(fl.id);
            const mergedFloor = {
              ...fl,
              rasterPreviewDataUrl: fl.rasterPreviewDataUrl || cached?.rasterPreviewDataUrl,
              cadVectorPrimitives: fl.cadVectorPrimitives || cached?.cadVectorPrimitives,
              cadDiagnostics: fl.cadDiagnostics || cached?.cadDiagnostics,
            };
            if (mergedFloor.rasterPreviewDataUrl || mergedFloor.cadVectorPrimitives) {
              floorMediaCacheRef.current.set(fl.id, {
                rasterPreviewDataUrl: mergedFloor.rasterPreviewDataUrl,
                cadVectorPrimitives: mergedFloor.cadVectorPrimitives,
                cadDiagnostics: mergedFloor.cadDiagnostics,
              });
            }
            return mergedFloor;
          }),
        });
      }

      // Also preserve any locally created fallback projects not yet in Firestore snapshot
      for (const [overrideId, overrideProj] of localProjectOverrideRef.current.entries()) {
        if (!hydratedMap.has(overrideId)) {
          hydratedMap.set(overrideId, overrideProj);
        }
      }

      const hydrated = Array.from(hydratedMap.values());
      setProjects(hydrated);
      if (hydrated.length === 0 && !seededCloudRef.current) {
        seededCloudRef.current = true;
        const starter = buildSeededShowcaseProject(user.uid);
        void createProjectInFirestore(starter)
          .then((newId) => {
            setActiveProjectId(newId);
          })
          .catch((err) => {
            console.error('Failed to seed initial showcase project in Firestore:', err);
          });
      }
    });
    return () => unsub();
  }, [user]);

  // Persist local projects cleanly when operating in autonomous local mode
  useEffect(() => {
    if (user || !authReady) return;
    try {
      localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(projects));
    } catch {
      // ignore storage quota
    }
  }, [projects, user, authReady]);

  // Keep activeProjectId valid whenever projects list changes
  useEffect(() => {
    if (projects.length === 0) {
      setActiveProjectId(null);
      return;
    }
    if (!activeProjectId || !projects.some((p) => p.id === activeProjectId)) {
      setActiveProjectId(projects[0].id);
    }
  }, [projects, activeProjectId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );
  const activeProjectRef = useRef<VastuProject | null>(null);
  activeProjectRef.current = activeProject;
  const [cloudSyncWarning, setCloudSyncWarning] = useState<{
    projectId: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    // Flush any queued edits for the previous project before switching
    flushCloudSync();
    setUndoStack([]);
    setRedoStack([]);
    setFocusedRoomId(null);
    setActiveFloorIdx(0);
    setScoreDelta(null);
    setNorthPopoverOpen(false);
    setCloudSyncWarning(null);
  }, [activeProjectId, flushCloudSync]);

  // Keep activeFloorIdx safely clamped if floor count shrinks
  useEffect(() => {
    const count = activeProject?.floors?.length ?? 0;
    if (count > 0 && activeFloorIdx >= count) {
      setActiveFloorIdx(count - 1);
    }
  }, [activeProject?.floors?.length, activeFloorIdx]);

  // 3. Load revisions & messages (Firestore for cloud projects when signed in, localStorage for local projects)
  useEffect(() => {
    if (!activeProject) {
      setRevisions([]);
      setMessages([]);
      return;
    }
    const isCloudProject = Boolean(user && !activeProject.id.startsWith('local_proj_'));
    if (!isCloudProject) {
      const revMap = loadLocalMap<ProjectRevision>(LS_REVISIONS_KEY);
      const msgMap = loadLocalMap<ConsultantMessage>(LS_MESSAGES_KEY);
      setRevisions(revMap[activeProject.id] || []);
      setMessages(msgMap[activeProject.id] || []);
      return;
    }
    const unsubRev = subscribeProjectRevisions(activeProject.id, user!.uid, setRevisions);
    const unsubMsg = subscribeProjectMessages(activeProject.id, user!.uid, setMessages);
    return () => {
      unsubRev();
      unsubMsg();
    };
  }, [user, activeProject?.id]);

  // 4. Deterministic 7-stage Vastu analysis report
  const activeAnalysis = useMemo(
    () => (activeProject ? runCompleteVastuAnalysis(activeProject) : null),
    [activeProject]
  );

  // Live Score Delta tracker for instant quantitative feedback on edits
  useEffect(() => {
    if (!activeProject || !activeAnalysis) {
      lastTrackedScoreRef.current = null;
      return;
    }
    const prev = lastTrackedScoreRef.current;
    if (prev && prev.projectId === activeProject.id && prev.score !== activeAnalysis.overallScore) {
      const delta = activeAnalysis.overallScore - prev.score;
      setScoreDelta({
        delta,
        from: prev.score,
        to: activeAnalysis.overallScore,
        key: Date.now(),
      });
    }
    lastTrackedScoreRef.current = {
      projectId: activeProject.id,
      score: activeAnalysis.overallScore,
    };
  }, [activeProject?.id, activeAnalysis?.overallScore]);

  useEffect(() => {
    if (!scoreDelta) return;
    const t = window.setTimeout(() => setScoreDelta(null), 4200);
    return () => window.clearTimeout(t);
  }, [scoreDelta]);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
      showToast('Signed in with Google — Cloud Sync active');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was interrupted.';
      if (!msg.includes('popup-closed-by-user')) {
        showToast(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('Switched back to Autonomous Local Studio');
  };

  const handleCreateProject = useCallback(
    async (
      projectData: Omit<VastuProject, 'id'>,
      targetSection: NavSectionId = 'drawing_studio'
    ) => {
      const preview = runCompleteVastuAnalysis({ id: 'new_preview', ...projectData });
      const withSummary: Omit<VastuProject, 'id'> = {
        ...projectData,
        analysisSummary: {
          overallScore: preview.overallScore,
          projectedScore: preview.projectedScoreWithRemedies,
          criticalCount: preview.concerns.filter((c) => c.severity === 'critical').length,
          moderateCount: preview.concerns.filter((c) => c.severity === 'moderate').length,
          minorCount: preview.concerns.filter((c) => c.severity === 'minor').length,
          roomCount: preview.roomAnalyses.length,
          lastAnalyzedAt: preview.generatedAt,
        },
      };

      for (const fl of withSummary.floors) {
        if (fl.rasterPreviewDataUrl || fl.cadVectorPrimitives || fl.cadDiagnostics) {
          floorMediaCacheRef.current.set(fl.id, {
            rasterPreviewDataUrl: fl.rasterPreviewDataUrl,
            cadVectorPrimitives: fl.cadVectorPrimitives,
            cadDiagnostics: fl.cadDiagnostics,
          });
        }
      }

      if (user) {
        try {
          const newId = await createProjectInFirestore(withSummary);
          const createdLocal: VastuProject = { id: newId, ...withSummary, updatedAt: new Date().toISOString() };
          localProjectOverrideRef.current.set(newId, createdLocal);
          setProjects((prev) => [createdLocal, ...prev.filter((p) => p.id !== newId)]);
          setActiveProjectId(newId);
          window.setTimeout(() => {
            localProjectOverrideRef.current.delete(newId);
          }, 2500);
        } catch (err) {
          console.warn('[handleCreateProject] Cloud create fallback to local session:', err);
          const fallbackProj: VastuProject = {
            id: `local_proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            ...withSummary,
          };
          localProjectOverrideRef.current.set(fallbackProj.id, fallbackProj);
          setProjects((prev) => [fallbackProj, ...prev]);
          setActiveProjectId(fallbackProj.id);
        }
      } else {
        const newProj: VastuProject = {
          id: `local_proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ...withSummary,
        };
        setProjects((prev) => [newProj, ...prev]);
        setActiveProjectId(newProj.id);
      }
      setActiveSection(targetSection);
      showToast(
        `Created "${projectData.name}" (${preview.overallScore}/100 Vastu score) and opened ${targetSection.replace('_', ' ')}`
      );
    },
    [user, showToast]
  );

  const handleUpdateProject = useCallback(
    async (updates: Partial<VastuProject>, options?: { skipHistory?: boolean }) => {
      const current = activeProjectRef.current;
      if (!current) return;

      const wasFinalized = current.status === 'finalized';
      if (wasFinalized && updates.status !== 'in_review') {
        showToast('Project is finalized. Reopen it from the banner to apply edits.');
        return;
      }

      if (!options?.skipHistory) {
        const snapshot = extractHistorySnapshot(current);
        setUndoStack((prev) => [...prev.slice(-19), snapshot]);
        setRedoStack([]);
      }

      const effectiveUpdates: Partial<VastuProject> = { ...updates };
      if (
        typeof updates.northAngleDeg === 'number' &&
        updates.northAngleDeg !== current.northAngleDeg &&
        !updates.floors
      ) {
        // Strictly preserve all manually dragged and placed furniture coordinates; refresh facing metadata only
        effectiveUpdates.floors = current.floors.map((fl) => ({
          ...fl,
          rooms: recalculateFurnitureDirectionsForNorth(fl.rooms, updates.northAngleDeg as number),
        }));
      }

      const merged: VastuProject = { ...current, ...effectiveUpdates };
      const freshReport = runCompleteVastuAnalysis(merged);

      const summary = {
        overallScore: freshReport.overallScore,
        projectedScore: freshReport.projectedScoreWithRemedies,
        criticalCount: freshReport.concerns.filter((c) => c.severity === 'critical').length,
        moderateCount: freshReport.concerns.filter((c) => c.severity === 'moderate').length,
        minorCount: freshReport.concerns.filter((c) => c.severity === 'minor').length,
        roomCount: freshReport.roomAnalyses.length,
        lastAnalyzedAt: freshReport.generatedAt,
      };

      // Cache crisp CAD/PDF raster previews, DXF vector primitives, and diagnostics in memory
      if (updates.floors) {
        for (const fl of updates.floors) {
          const prev = floorMediaCacheRef.current.get(fl.id);
          floorMediaCacheRef.current.set(fl.id, {
            rasterPreviewDataUrl: fl.rasterPreviewDataUrl ?? prev?.rasterPreviewDataUrl,
            cadVectorPrimitives: fl.cadVectorPrimitives ?? prev?.cadVectorPrimitives,
            cadDiagnostics: fl.cadDiagnostics ?? prev?.cadDiagnostics,
          });
        }
      }

      const nextProjectState: VastuProject = {
        ...current,
        ...effectiveUpdates,
        analysisSummary: summary,
        updatedAt: new Date().toISOString(),
      };

      // Synchronously advance ref so rapid consecutive edits in the same frame/tick never overwrite each other
      activeProjectRef.current = nextProjectState;

      // Lock local override while Firestore syncs so an incoming rollback snapshot can NEVER wipe out the applied plan
      localProjectOverrideRef.current.set(current.id, nextProjectState);

      // Immediately update active workspace state so CAD Studio, Furniture Plan, and Vastu Reports reflect changes with zero lag
      setProjects((prev) =>
        prev.map((p) => (p.id === current.id ? nextProjectState : p))
      );

      if (user && !current.id.startsWith('local_proj_')) {
        const isPureReopen =
          wasFinalized &&
          updates.status === 'in_review' &&
          Object.keys(updates).every((k) => k === 'status');

        const cloudPayload: Partial<Omit<VastuProject, 'id' | 'ownerId' | 'createdAt'>> = isPureReopen
          ? { status: 'in_review' }
          : {
              ...updates,
              analysisSummary: summary,
            };

        const existingPending = pendingCloudSyncRef.current.get(current.id);
        if (existingPending?.timer !== null && existingPending?.timer !== undefined) {
          window.clearTimeout(existingPending.timer);
        }

        const mergedPayload: Partial<Omit<VastuProject, 'id' | 'ownerId' | 'createdAt'>> = isPureReopen
          ? { status: 'in_review' }
          : {
              ...(existingPending?.payload || {}),
              ...cloudPayload,
              analysisSummary: summary,
            };

        const needsImmediateFlush = isPureReopen || updates.status === 'finalized';
        const timer = needsImmediateFlush
          ? null
          : window.setTimeout(() => {
              flushCloudSync(current.id);
            }, 1200);

        pendingCloudSyncRef.current.set(current.id, {
          payload: mergedPayload,
          wasFinalized: existingPending?.wasFinalized || wasFinalized,
          expectedState: nextProjectState,
          timer,
        });

        if (needsImmediateFlush) {
          flushCloudSync(current.id);
        }
      }
    },
    [user, showToast, flushCloudSync]
  );

  const handleRetryCloudSync = useCallback(async () => {
    const current = activeProjectRef.current;
    if (!current || !user || current.id.startsWith('local_proj_')) return;
    const queued = pendingCloudSyncRef.current.get(current.id);
    if (queued?.timer !== null && queued?.timer !== undefined) {
      window.clearTimeout(queued.timer);
    }
    pendingCloudSyncRef.current.delete(current.id);
    try {
      const { id: _id, ownerId: _ownerId, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = current;
      await updateProjectInFirestore(current.id, rest, false);
      setCloudSyncWarning(null);
      localProjectOverrideRef.current.delete(current.id);
      showToast('Cloud sync restored — all edits saved to Firestore.');
    } catch {
      showToast('Cloud sync still unreachable. Your edits remain safely preserved locally.');
    }
  }, [user, showToast]);

  const handleAutonomousOptimize = useCallback(async () => {
    const current = activeProjectRef.current;
    if (!current || !activeAnalysis) return;
    if (current.status === 'finalized') {
      showToast('Reopen the finalized project before running Autonomous Optimization.');
      return;
    }

    const result = buildAutonomousOptimizationPatch(current, activeAnalysis);
    await handleUpdateProject(result.updates);

    // Automatically record a revision checkpoint
    const revLabel = `Autonomous Optimization (${result.previousScore} → ${result.projectedScore})`;
    const isCloudProject = Boolean(user && !current.id.startsWith('local_proj_'));
    if (isCloudProject) {
      try {
        await createRevisionSnapshot(
          { ...current, ...result.updates },
          revLabel,
          result.summary,
          result.projectedScore
        );
      } catch (err) {
        console.warn('Auto revision save skipped:', err);
      }
    } else {
      const localRev: ProjectRevision = {
        id: `rev_${Date.now()}`,
        ownerId: LOCAL_OWNER_ID,
        projectId: current.id,
        label: revLabel,
        summary: result.summary,
        overallScore: result.projectedScore,
        northAngleDeg: current.northAngleDeg,
        snapshot: {
          northAngleDeg: current.northAngleDeg,
          vastuSchool: current.vastuSchool,
          floors: result.updates.floors || current.floors,
          siteData: current.siteData,
          buildingData: current.buildingData,
          constraints: current.constraints,
          selectedRemedies: result.updates.selectedRemedies || current.selectedRemedies,
        },
        createdAt: { seconds: Math.floor(Date.now() / 1000) },
      };
      setRevisions((prev) => {
        const next = [localRev, ...prev];
        const map = loadLocalMap<ProjectRevision>(LS_REVISIONS_KEY);
        map[current.id] = next;
        try {
          localStorage.setItem(LS_REVISIONS_KEY, JSON.stringify(map));
        } catch {
          // ignore
        }
        return next;
      });
    }

    showToast(result.summary);
  }, [activeAnalysis, handleUpdateProject, user, showToast]);

  const handleUndo = useCallback(async () => {
    if (!activeProject || undoStack.length === 0) return;
    const prevSnapshot = undoStack[undoStack.length - 1];
    const currentSnapshot = extractHistorySnapshot(activeProject);
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack.slice(-19), currentSnapshot]);
    await handleUpdateProject(prevSnapshot, { skipHistory: true });
    showToast('Undid last architectural change');
  }, [activeProject, undoStack, handleUpdateProject, showToast]);

  const handleRedo = useCallback(async () => {
    if (!activeProject || redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    const currentSnapshot = extractHistorySnapshot(activeProject);
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack.slice(-19), currentSnapshot]);
    await handleUpdateProject(nextSnapshot, { skipHistory: true });
    showToast('Redid architectural change');
  }, [activeProject, redoStack, handleUpdateProject, showToast]);

  const handleDeleteProject = useCallback(
    async (id: string) => {
      localProjectOverrideRef.current.delete(id);
      const isCloudProject = Boolean(user && !id.startsWith('local_proj_'));
      if (isCloudProject) {
        await deleteProjectInFirestore(id);
      }
      setProjects((prev) => prev.filter((p) => p.id !== id));
      showToast('Project removed from studio portfolio');
    },
    [user, showToast]
  );

  const handleUpdateProfile = useCallback(
    async (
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
    ) => {
      const { firmLogoDataUrl, architectSignatureDataUrl, ...cloudMetadata } = updates;
      if (firmLogoDataUrl !== undefined || architectSignatureDataUrl !== undefined) {
        const currentAssets = loadLocalStudioBrandAssets();
        saveLocalStudioBrandAssets({
          firmLogoDataUrl:
            firmLogoDataUrl !== undefined
              ? firmLogoDataUrl || undefined
              : currentAssets.firmLogoDataUrl,
          architectSignatureDataUrl:
            architectSignatureDataUrl !== undefined
              ? architectSignatureDataUrl || undefined
              : currentAssets.architectSignatureDataUrl,
        });
      }
      if (user && Object.keys(cloudMetadata).length > 0) {
        await updateUserProfile(user.uid, cloudMetadata);
      }
      setProfile((prev) => {
        const next = prev ? { ...prev, ...updates } : null;
        if (!user && next) {
          try {
            const {
              firmLogoDataUrl: _logo,
              architectSignatureDataUrl: _sig,
              ...metaOnly
            } = next;
            localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(metaOnly));
          } catch {
            // ignore
          }
        }
        return next;
      });
      showToast('Studio profile & dossier branding updated');
    },
    [user, showToast]
  );

  const handleCreateRevision = useCallback(
    async (label: string, summary: string) => {
      const current = activeProjectRef.current;
      if (!current || !activeAnalysis) return;
      const isCloudProject = Boolean(user && !current.id.startsWith('local_proj_'));
      if (isCloudProject) {
        await createRevisionSnapshot(current, label, summary, activeAnalysis.overallScore);
      } else {
        const localRev: ProjectRevision = {
          id: `rev_${Date.now()}`,
          ownerId: LOCAL_OWNER_ID,
          projectId: current.id,
          label,
          summary,
          overallScore: activeAnalysis.overallScore,
          northAngleDeg: current.northAngleDeg,
          snapshot: {
            northAngleDeg: current.northAngleDeg,
            vastuSchool: current.vastuSchool,
            floors: structuredClone(current.floors),
            siteData: structuredClone(current.siteData),
            buildingData: structuredClone(current.buildingData),
            constraints: [...current.constraints],
            selectedRemedies: structuredClone(current.selectedRemedies),
          },
          createdAt: { seconds: Math.floor(Date.now() / 1000) },
        };
        setRevisions((prev) => {
          const next = [localRev, ...prev];
          const map = loadLocalMap<ProjectRevision>(LS_REVISIONS_KEY);
          map[current.id] = next;
          try {
            localStorage.setItem(LS_REVISIONS_KEY, JSON.stringify(map));
          } catch {
            // ignore
          }
          return next;
        });
      }
      showToast(`Saved revision "${label}"`);
    },
    [activeAnalysis, user, showToast]
  );

  const [revisionModalOpen, setRevisionModalOpen] = useState(false);

  const handleRestoreRevision = useCallback(
    async (rev: ProjectRevision) => {
      const current = activeProjectRef.current;
      if (!current || !rev.snapshot) return;
      if (current.status === 'finalized') {
        showToast('Project is finalized. Reopen it from the banner before restoring a milestone.');
        return;
      }
      await handleUpdateProject({
        northAngleDeg: rev.snapshot.northAngleDeg ?? current.northAngleDeg,
        vastuSchool: rev.snapshot.vastuSchool ?? current.vastuSchool,
        floors: rev.snapshot.floors ?? current.floors,
        siteData: rev.snapshot.siteData ?? current.siteData,
        buildingData: rev.snapshot.buildingData ?? current.buildingData,
        constraints: rev.snapshot.constraints ?? current.constraints,
        selectedRemedies: rev.snapshot.selectedRemedies ?? current.selectedRemedies,
      });
      setRevisionModalOpen(false);
      showToast(`Restored milestone "${rev.label}" (${rev.overallScore}/100)`);
    },
    [handleUpdateProject, showToast]
  );

  const handleAutoHarmonizeColours = useCallback(async () => {
    const current = activeProjectRef.current;
    if (!current || !activeAnalysis) return;
    if (current.status === 'finalized') {
      showToast('Project is finalized. Reopen it from the banner before applying colour harmonies.');
      return;
    }
    const nextSelections: VastuProject['colourSelections'] = { ...current.colourSelections };
    for (const ra of activeAnalysis.roomAnalyses) {
      const zInfo = getDirection16Info(ra.direction16);
      const wallHex = zInfo.recommendedColours[0]?.hex || '#F4F1EA';
      const accentHex = zInfo.recommendedColours[1]?.hex || wallHex;
      const mat =
        MATERIAL_DATABASE.find((m) => m.element === ra.element) || MATERIAL_DATABASE[0];
      nextSelections[ra.roomId] = {
        wallHex,
        accentHex,
        material: mat.name,
      };
    }
    await handleUpdateProject({ colourSelections: nextSelections });
    showToast(
      `Harmonized ${activeAnalysis.roomAnalyses.length} room palettes & synced straight to 2D and 3D`
    );
  }, [activeAnalysis, handleUpdateProject, showToast]);

  const handleSaveMessage = useCallback(
    async (role: 'user' | 'assistant', content: string, actionsApplied?: string[]) => {
      const current = activeProjectRef.current;
      if (!current) return;
      const isCloudProject = Boolean(user && !current.id.startsWith('local_proj_'));
      if (isCloudProject) {
        await saveConsultantMessage({
          ownerId: user!.uid,
          projectId: current.id,
          role,
          content,
          actionsApplied,
        });
      } else {
        const msg: ConsultantMessage = {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ownerId: LOCAL_OWNER_ID,
          projectId: current.id,
          role,
          content,
          actionsApplied,
          createdAt: { seconds: Math.floor(Date.now() / 1000) },
        };
        setMessages((prev) => {
          const next = [...prev, msg];
          const map = loadLocalMap<ConsultantMessage>(LS_MESSAGES_KEY);
          map[current.id] = next;
          try {
            localStorage.setItem(LS_MESSAGES_KEY, JSON.stringify(map));
          } catch {
            // ignore
          }
          return next;
        });
      }
    },
    [user]
  );

  const handleAskAi = useCallback((prompt: string) => {
    setAiInitialPrompt(prompt);
    setActiveSection('ai_consultant');
  }, []);

  const handleAskAiAboutRoom = useCallback((roomName: string, zone: string) => {
    setAiInitialPrompt(
      `Analyze ${roomName} currently positioned in the ${zone} zone. Provide exact architectural Vastu findings and compare our Minimal, Moderate, and Comprehensive remedy options.`
    );
    setActiveSection('ai_consultant');
  }, []);

  const handleNavigate = useCallback((section: NavSectionId) => {
    setActiveSection(section);
    setMobileNavOpen(false);
  }, []);

  const handleFocusRoom = useCallback(
    (roomId: string | null, targetSection?: NavSectionId) => {
      setFocusedRoomId(roomId);
      if (roomId && activeProject) {
        const floorIndex = activeProject.floors.findIndex((fl) =>
          fl.rooms.some((r) => r.id === roomId)
        );
        if (floorIndex >= 0) {
          setActiveFloorIdx(floorIndex);
        }
      }
      if (targetSection) {
        setActiveSection(targetSection);
        setMobileNavOpen(false);
      }
    },
    [activeProject]
  );

  const handleOpenPresentation = useCallback(
    (explicitChapter?: number) => {
      if (typeof explicitChapter === 'number') {
        setPresentationChapter(explicitChapter);
      } else {
        const autoChapter =
          activeSection === 'studio_3d'
            ? 1
            : activeSection === 'drawing_studio' ||
                activeSection === 'room_vastu' ||
                activeSection === 'furniture_planner'
              ? 2
              : activeSection === 'remedy_centre'
                ? 3
                : activeSection === 'reports'
                  ? 4
                  : 0;
        setPresentationChapter(autoChapter);
      }
      setPresentationOpen(true);
    },
    [activeSection]
  );

  const handleDownloadPdfDossier = useCallback(() => {
    if (!activeProject || !activeAnalysis) return;
    try {
      const artifact = generateArchitecturalPdfDossier({
        project: activeProject,
        analysis: activeAnalysis,
        profile,
      });
      const a = document.createElement('a');
      a.href = artifact.blobUrl;
      a.download = artifact.fileName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(artifact.blobUrl), 4000);
      showToast(`Downloaded architectural PDF dossier: ${artifact.fileName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate PDF dossier.');
    }
  }, [activeProject, activeAnalysis, profile, showToast]);

  const handleRotateNorthBy = useCallback(
    async (deltaDeg: number) => {
      if (!activeProject) return;
      const nextAngle = ((activeProject.northAngleDeg + deltaDeg) % 360 + 360) % 360;
      await handleUpdateProject({ northAngleDeg: nextAngle });
      showToast(`True North calibrated to ${nextAngle}°`);
    },
    [activeProject, handleUpdateProject, showToast]
  );

  // Global Studio Keyboard Shortcuts (Cmd+K, Cmd+Z, Cmd+Shift+Z, Shift+P)
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (isEditable) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
        return;
      }

      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && e.shiftKey) ||
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y')
      ) {
        if (redoStack.length > 0) {
          e.preventDefault();
          void handleRedo();
        }
        return;
      }

      if (e.shiftKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'p') {
        if (activeProject && !commandPaletteOpen && !uploadModalOpen) {
          e.preventDefault();
          if (presentationOpen) {
            setPresentationOpen(false);
          } else {
            handleOpenPresentation();
          }
        }
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    undoStack.length,
    redoStack.length,
    handleUndo,
    handleRedo,
    activeProject,
    commandPaletteOpen,
    uploadModalOpen,
    presentationOpen,
    handleOpenPresentation,
  ]);

  const handleApplyUniversalUpload = useCallback(
    async (payload: CadUploadApplyPayload) => {
      const targetSection: NavSectionId = payload.navigateTo || 'reports';
      const cleanedTitle =
        payload.fileName
          .replace(/\.[^/.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'Uploaded Architectural Plan';

      const buildFloorsFromPayload = (baseFloorId: string): FloorPlan[] => {
        if (payload.additionalFloors && payload.additionalFloors.length >= 2) {
          return payload.additionalFloors.map((fl, idx) => {
            const floorObj: FloorPlan = {
              id: idx === 0 ? baseFloorId : `fl_import_${Date.now()}_${idx}`,
              floorIndex: idx,
              label: fl.label || (idx === 0 ? `Ground Floor · ${payload.fileName}` : `Floor ${idx}`),
              widthFt: fl.widthFt,
              heightFt: fl.heightFt,
              unitSystem: payload.unitSystem,
              wallThicknessSummary: idx === 0 ? payload.wallThicknessSummary : undefined,
              extractedClusterLabel: fl.label,
              drawingFormat: payload.drawingFormat,
              sourceFileName: payload.fileName,
              rasterPreviewDataUrl: idx === 0 ? payload.rasterPreviewDataUrl : undefined,
              cadLayerSummary: idx === 0 ? payload.cadLayerSummary : undefined,
              cadLayers: idx === 0 ? payload.cadLayers : undefined,
              cadVectorPrimitives: idx === 0 ? payload.cadVectorPrimitives : undefined,
              cadDiagnostics: idx === 0 ? payload.cadDiagnostics : undefined,
              skpMetadata: idx === 0 ? payload.skpMetadata : undefined,
              northMarker: idx === 0 ? payload.northMarker : undefined,
              walls: idx === 0 ? payload.walls : undefined,
              columns: idx === 0 ? payload.columns : undefined,
              shafts: idx === 0 ? payload.shafts : undefined,
              rooms: fl.rooms,
            };
            floorObj.cadLayers =
              floorObj.cadLayers && floorObj.cadLayers.length > 0
                ? floorObj.cadLayers
                : buildDefaultCadLayersForFloor(floorObj, payload.northAngleDeg);
            return syncFurnitureCadLayer(floorObj);
          });
        }

        const singleFloor: FloorPlan = {
          id: baseFloorId,
          floorIndex: 0,
          label: `Ground Floor · ${payload.fileName}`,
          widthFt: payload.widthFt,
          heightFt: payload.heightFt,
          unitSystem: payload.unitSystem,
          wallThicknessSummary: payload.wallThicknessSummary,
          drawingFormat: payload.drawingFormat,
          sourceFileName: payload.fileName,
          rasterPreviewDataUrl: payload.rasterPreviewDataUrl,
          cadLayerSummary: payload.cadLayerSummary,
          cadLayers: payload.cadLayers,
          cadVectorPrimitives: payload.cadVectorPrimitives,
          cadDiagnostics: payload.cadDiagnostics,
          skpMetadata: payload.skpMetadata,
          northMarker: payload.northMarker,
          walls: payload.walls,
          columns: payload.columns,
          shafts: payload.shafts,
          rooms: payload.rooms,
        };
        singleFloor.cadLayers =
          payload.cadLayers && payload.cadLayers.length > 0
            ? payload.cadLayers
            : buildDefaultCadLayersForFloor(singleFloor, payload.northAngleDeg);
        return [syncFurnitureCadLayer(singleFloor)];
      };

      const hydrateOpts = payload.hydrateOptions || {
        site: true,
        building: true,
        colours: true,
        landscape: true,
      };
      const shouldCreateNew = !activeProject || payload.applyMode === 'create_new';

      if (shouldCreateNew) {
        const importedFloors = buildFloorsFromPayload(`fl_ground_${Date.now()}`);
        const hydrated = deriveAutoHydrationFromPlan(
          importedFloors,
          payload.northAngleDeg,
          payload.hydration
        );
        const estArea = Math.max(
          450,
          hydrated.estimatedBuiltUpSqFt || Math.round(payload.widthFt * payload.heightFt)
        );
        const starter = createStarterProjectTemplate({
          ownerId: user?.uid || LOCAL_OWNER_ID,
          name: cleanedTitle,
          category: hydrated.category || activeProject?.category || 'residential',
          propertyType: hydrated.propertyType || activeProject?.propertyType || 'Independent Residence',
          location: activeProject?.location || 'Site Location',
          clientName: activeProject?.clientName || 'Private Client',
          plotAreaSqFt: Math.round(estArea * 1.2),
          builtUpAreaSqFt: estArea,
          floorCount: importedFloors.length,
          northAngleDeg: payload.northAngleDeg,
          vastuSchool: profile?.defaultSchool || 'traditional_vastu_shastra',
        });
        starter.northConfirmed = payload.northConfirmed;
        starter.floors = importedFloors;
        if (hydrateOpts.site) {
          starter.siteData = { ...starter.siteData, ...hydrated.siteDataPatch };
        }
        if (hydrateOpts.building) {
          starter.buildingData = { ...starter.buildingData, ...hydrated.buildingDataPatch };
        }
        if (hydrateOpts.colours && Object.keys(hydrated.colourSelections).length > 0) {
          starter.colourSelections = { ...starter.colourSelections, ...hydrated.colourSelections };
        }
        if (hydrateOpts.landscape && hydrated.landscapeFeatures.length > 0) {
          starter.landscapeData = {
            ...starter.landscapeData,
            features: hydrated.landscapeFeatures,
          };
        }

        const previewReport = runCompleteVastuAnalysis({ id: 'upload_new_preview', ...starter });
        const audit = starter.floors[0]
          ? auditFloorFurniture(starter.floors[0], payload.northAngleDeg)
          : null;
        setLastAppliedUploadBanner({
          fileName: payload.fileName,
          roomCount: importedFloors.reduce((s, f) => s + f.rooms.length, 0),
          detectedFurnitureCount: payload.detectedFurnitureCount ?? audit?.detectedExistingCount ?? 0,
          fixesNeeded: (audit?.criticalCount || 0) + (audit?.needsChangeCount || 0),
          overallScore: previewReport.overallScore,
          projectedScore: previewReport.projectedScoreWithRemedies,
          northAngleDeg: payload.northAngleDeg,
        });
        await handleCreateProject(starter, targetSection);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const importedFloors = buildFloorsFromPayload(activeProject.floors[0]?.id || `fl_ground_${Date.now()}`);
      const nextFloors: FloorPlan[] =
        importedFloors.length >= 2
          ? importedFloors
          : [importedFloors[0], ...activeProject.floors.slice(1)];

      const hydrated = deriveAutoHydrationFromPlan(
        nextFloors,
        payload.northAngleDeg,
        payload.hydration
      );
      const estArea = Math.max(
        450,
        hydrated.estimatedBuiltUpSqFt || Math.round(payload.widthFt * payload.heightFt)
      );

      const isStarterDefaultName =
        activeProject.name === 'Indiranagar Courtyard Residence' ||
        activeProject.name === 'Sthapati Courtyard Residence';
      const nextProjectName = isStarterDefaultName ? cleanedTitle : activeProject.name;

      const mergedSiteData = hydrateOpts.site
        ? { ...activeProject.siteData, ...hydrated.siteDataPatch }
        : activeProject.siteData;
      const mergedBuildingData = hydrateOpts.building
        ? { ...activeProject.buildingData, ...hydrated.buildingDataPatch }
        : activeProject.buildingData;
      const mergedLandscapeData =
        hydrateOpts.landscape && hydrated.landscapeFeatures.length > 0
          ? { ...activeProject.landscapeData, features: hydrated.landscapeFeatures }
          : activeProject.landscapeData;

      const updatedProject: VastuProject = {
        ...activeProject,
        name: nextProjectName,
        category: hydrated.category || activeProject.category,
        propertyType: hydrated.propertyType || activeProject.propertyType,
        builtUpAreaSqFt: estArea,
        plotAreaSqFt: Math.max(estArea, Math.round(estArea * 1.15)),
        floorCount: nextFloors.length,
        northAngleDeg: payload.northAngleDeg,
        northConfirmed: payload.northConfirmed,
        siteData: mergedSiteData,
        buildingData: mergedBuildingData,
        landscapeData: mergedLandscapeData,
        floors: nextFloors,
      };
      const freshReport = runCompleteVastuAnalysis(updatedProject);
      const optPatch = buildAutonomousOptimizationPatch(updatedProject, freshReport);
      const finalFloors = optPatch.updates.floors || nextFloors;
      const mergedColours = hydrateOpts.colours
        ? {
            ...(activeProject.colourSelections || {}),
            ...hydrated.colourSelections,
            ...(optPatch.updates.colourSelections || {}),
          }
        : optPatch.updates.colourSelections || activeProject.colourSelections;

      const finalAudit = finalFloors[0]
        ? auditFloorFurniture(finalFloors[0], payload.northAngleDeg)
        : null;

      await handleUpdateProject({
        ...(activeProject.status === 'finalized' ? { status: 'in_review' as const } : {}),
        name: nextProjectName,
        category: hydrated.category || activeProject.category,
        propertyType: hydrated.propertyType || activeProject.propertyType,
        builtUpAreaSqFt: estArea,
        plotAreaSqFt: Math.max(estArea, Math.round(estArea * 1.15)),
        floorCount: finalFloors.length,
        northAngleDeg: payload.northAngleDeg,
        northConfirmed: payload.northConfirmed,
        siteData: mergedSiteData,
        buildingData: mergedBuildingData,
        landscapeData: mergedLandscapeData,
        floors: finalFloors,
        colourSelections: mergedColours,
        selectedRemedies: optPatch.updates.selectedRemedies,
      });

      const totalRoomCount = finalFloors.reduce((s, f) => s + f.rooms.length, 0);
      setLastAppliedUploadBanner({
        fileName: payload.fileName,
        roomCount: totalRoomCount,
        detectedFurnitureCount: payload.detectedFurnitureCount ?? finalAudit?.detectedExistingCount ?? 0,
        fixesNeeded: (finalAudit?.criticalCount || 0) + (finalAudit?.needsChangeCount || 0),
        overallScore: freshReport.overallScore,
        projectedScore: optPatch.projectedScore,
        northAngleDeg: payload.northAngleDeg,
      });

      setActiveSection(targetSection);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(
        `Imported ${payload.fileName} (${totalRoomCount} rooms${finalFloors.length >= 2 ? `, ${finalFloors.length} floors` : ''}, N ${payload.northAngleDeg}°) — Score ${freshReport.overallScore}/100`
      );
    },
    [activeProject, user, profile, handleCreateProject, handleUpdateProject, showToast]
  );

  // Live CAD WebView Palette Bridge (AutoCAD WEBLOAD / BricsCAD / Rhino / Revit CefSharp postMessage SDK)
  useEffect(() => {
    const handleCadMessage = async (event: MessageEvent) => {
      const raw = event.data as
        | {
            type?: string;
            format?: 'dxf' | 'svg';
            content?: string;
            dxfText?: string;
            svgText?: string;
            fileName?: string;
            northAngleDeg?: number;
            dryRun?: boolean;
            navigateTo?: 'drawing_studio' | 'furniture_planner' | 'reports';
            payload?: {
              format?: 'dxf' | 'svg';
              content?: string;
              dxfText?: string;
              svgText?: string;
              fileName?: string;
              northAngleDeg?: number;
              dryRun?: boolean;
              navigateTo?: 'drawing_studio' | 'furniture_planner' | 'reports';
            };
          }
        | undefined;
      if (!raw || raw.type !== 'STHAPATI_CAD_SYNC') {
        return;
      }

      const payloadShape = raw.payload ? 'nested' : 'flat';
      const src = raw.payload || raw;
      const cadText = src.dxfText ?? src.svgText ?? src.content ?? raw.content;
      const replyTarget =
        event.source && 'postMessage' in event.source
          ? (event.source as Window)
          : window;

      console.groupCollapsed(
        `[STHAPATI_CAD_SYNC] Incoming ${src.fileName || 'unnamed'} (${payloadShape}, origin: ${event.origin || 'same-window'})`
      );
      recordSpatialDiagnosticEvent({
        source: 'STHAPATI_CAD_SYNC',
        level: 'info',
        stage: 'RECEIVE',
        message: `Received STHAPATI_CAD_SYNC (${payloadShape}) from ${event.origin || 'window'} — file: ${src.fileName || 'cad_sync'}, bytes: ${typeof cadText === 'string' ? cadText.length : 0}, dryRun: ${Boolean(src.dryRun)}.`,
        details: {
          origin: event.origin,
          payloadShape,
          fileName: src.fileName,
          declaredFormat: src.format,
          hasDxfText: typeof src.dxfText === 'string',
          hasSvgText: typeof src.svgText === 'string',
          hasContent: typeof (src.content ?? raw.content) === 'string',
          charLength: typeof cadText === 'string' ? cadText.length : 0,
          explicitNorthAngleDeg: src.northAngleDeg,
          dryRun: Boolean(src.dryRun),
        },
      });

      if (typeof cadText !== 'string' || !cadText.trim()) {
        recordSpatialDiagnosticEvent({
          source: 'STHAPATI_CAD_SYNC',
          level: 'error',
          stage: 'VALIDATE',
          message: 'Aborted STHAPATI_CAD_SYNC: payload contained empty or non-string CAD text (missing dxfText/svgText/content).',
          details: { keys: Object.keys(src || {}) },
        });
        console.groupEnd();
        replyTarget.postMessage(
          {
            type: 'STHAPATI_VASTU_RESULT',
            ok: false,
            error: 'Empty CAD payload: provide dxfText, svgText, or content string.',
          },
          '*'
        );
        return;
      }

      const format: 'dxf' | 'svg' =
        src.format || (src.svgText || cadText.trim().startsWith('<svg') ? 'svg' : 'dxf');
      const dryRun = Boolean(src.dryRun);

      try {
        const cadFileName = src.fileName || `cad_sync.${format}`;
        const svgParsed = format === 'svg' ? parseSvgFloorPlan(cadText, cadFileName) : null;
        const dxfParsed = format === 'dxf' ? parseDxfWithRecognition(cadText) : null;
        const parsed = (svgParsed || dxfParsed)!;

        const northDeg =
          typeof src.northAngleDeg === 'number' && Number.isFinite(src.northAngleDeg)
            ? ((src.northAngleDeg % 360) + 360) % 360
            : parsed.northDetected
              ? (dxfParsed ? dxfParsed.northAngleDeg : svgParsed!.detectedNorthAngle)
              : activeProject?.northAngleDeg ?? 0;

        const parsedFurnitureCount = parsed.rooms.reduce(
          (sum, r) => sum + (r.furniture?.length || 0),
          0
        );
        const previewDataUrl = dxfParsed
          ? dxfParsed.cadPreviewDataUrl
          : svgParsed?.svgPreviewDataUrl;

        recordSpatialDiagnosticEvent({
          source: 'STHAPATI_CAD_SYNC',
          level: parsed.rooms.length > 0 ? 'ok' : 'warn',
          stage: 'PARSE',
          message: `Parsed ${format.toUpperCase()} "${cadFileName}": ${parsed.widthFt.toFixed(1)}×${parsed.heightFt.toFixed(1)} ft, ${parsed.rooms.length} room(s), ${parsedFurnitureCount} furniture block(s), ${dxfParsed?.cadVectorPrimitives?.length || 0} CAD primitive(s), N ${northDeg}°.`,
          details: {
            format,
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            roomCount: parsed.rooms.length,
            roomNames: parsed.rooms.map((r) => `${r.name} (${r.width}x${r.height})`),
            parsedFurnitureCount,
            cadVectorPrimitiveCount: dxfParsed?.cadVectorPrimitives?.length || 0,
            cadLayerCount: dxfParsed?.cadLayers?.length || 0,
            previewBytes: previewDataUrl?.length || 0,
            northDetected: parsed.northDetected,
            northDeg,
          },
        });

        // Build transient project snapshot to compute full live Vastu scores, spatial sync check, script, and DXF patch
        const baseProj: VastuProject =
          activeProject || {
            id: 'cad_sync_eval',
            ...createStarterProjectTemplate({
              ownerId: user?.uid || LOCAL_OWNER_ID,
              name: cadFileName,
              category: 'residential',
              propertyType: '3 BHK Residence',
              location: 'Site Location',
              clientName: 'CAD Sync Client',
              plotAreaSqFt: Math.round(parsed.widthFt * parsed.heightFt * 1.15),
              builtUpAreaSqFt: Math.round(parsed.widthFt * parsed.heightFt),
              floorCount: 1,
              northAngleDeg: northDeg,
              vastuSchool: profile?.defaultSchool || 'traditional_vastu_shastra',
            }),
          };

        const rawEvalFloor = {
          ...(baseProj.floors[0] || {
            id: 'floor_cad_sync',
            floorIndex: 0,
            label: `Ground Floor · ${cadFileName}`,
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            drawingFormat: format,
            rooms: parsed.rooms,
          }),
          label: `Ground Floor · ${cadFileName}`,
          drawingFormat: format,
          sourceFileName: cadFileName,
          widthFt: parsed.widthFt,
          heightFt: parsed.heightFt,
          rooms: parsed.rooms,
          cadLayerSummary: dxfParsed?.layerNames,
          cadLayers: dxfParsed?.cadLayers,
          cadVectorPrimitives: dxfParsed?.cadVectorPrimitives,
          rasterPreviewDataUrl: previewDataUrl,
        };
        const evalFloor = syncFurnitureCadLayer(rawEvalFloor);
        const spatialSyncReport = computeFloorCadSpatialSyncReport(evalFloor, northDeg);

        recordSpatialDiagnosticEvent({
          source: 'STHAPATI_CAD_SYNC',
          level: spatialSyncReport.isSynced ? 'ok' : 'warn',
          stage: 'SPATIAL_CHECK',
          message: spatialSyncReport.isSynced
            ? `CAD geometry & Furniture Planner bounds verified synced (drift ${spatialSyncReport.cadDriftFt} ft, ${spatialSyncReport.furnLayerPrimitiveCount} I-FURN-VASTU primitives).`
            : `Spatial sync warning(s): ${spatialSyncReport.issues.join(' | ')}`,
          details: {
            cadDriftFt: spatialSyncReport.cadDriftFt,
            roomsBoundsFt: spatialSyncReport.roomsBoundsFt,
            cadBoundsFt: spatialSyncReport.cadBoundsFt,
            outOfBoundsRooms: spatialSyncReport.outOfBoundsRoomIds.length,
            outOfBoundsBlocks: spatialSyncReport.outOfBoundsBlockIds.length,
            furnLayerPrimitiveCount: spatialSyncReport.furnLayerPrimitiveCount,
          },
        });

        const evalProject: VastuProject = {
          ...baseProj,
          northAngleDeg: northDeg,
          northConfirmed: true,
          floors: [evalFloor, ...baseProj.floors.slice(1)],
        };
        const evalReport = runCompleteVastuAnalysis(evalProject);
        const evalFurnitureAudit = auditFloorFurniture(evalFloor, northDeg);

        const cadDiagnostics: CadExtractionDiagnostics = {
          fileName: cadFileName,
          drawingFormat: format,
          parsedAt: new Date().toISOString(),
          parserSource: 'cad_plugin_sync',
          rawEnvelope: {
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            aspectRatio: Number((parsed.widthFt / Math.max(1, parsed.heightFt)).toFixed(2)),
          },
          entityCount: dxfParsed?.cadVectorPrimitives?.length || parsed.rooms.length,
          layerNames: dxfParsed?.layerNames,
          previewByteLength: previewDataUrl?.length || 0,
          northDetected: parsed.northDetected,
          detectedNorthAngleDeg: northDeg,
          northDetectionDetail: parsed.northDetected
            ? `Auto-detected at ${northDeg}° from CAD payload`
            : `Applied host/project bearing ${northDeg}°`,
          summary: parsed.summary,
          parserWarnings: spatialSyncReport.issues,
        };

        if (!dryRun) {
          recordSpatialDiagnosticEvent({
            source: 'STHAPATI_CAD_SYNC',
            level: 'info',
            stage: 'APPLY',
            message: `Applying CAD payload "${cadFileName}" (${parsed.rooms.length} rooms, ${evalFloor.cadLayers?.length || 0} layers, ${evalFloor.cadVectorPrimitives?.length || 0} vector primitives) to workspace.`,
            details: {
              navigateTo: src.navigateTo || 'drawing_studio',
              furnitureAuditScore: evalFurnitureAudit.furnitureVastuScore,
            },
          });

          await handleApplyUniversalUpload({
            fileName: cadFileName,
            drawingFormat: format,
            widthFt: parsed.widthFt,
            heightFt: parsed.heightFt,
            rooms: evalFloor.rooms,
            northAngleDeg: northDeg,
            northConfirmed: true,
            northMarker: { x: parsed.widthFt * 0.88, y: parsed.heightFt * 0.14, source: 'detected' },
            rasterPreviewDataUrl: previewDataUrl,
            cadLayerSummary: dxfParsed?.layerNames,
            cadLayers: evalFloor.cadLayers,
            cadVectorPrimitives: evalFloor.cadVectorPrimitives,
            cadDiagnostics,
            detectedFurnitureCount: evalFurnitureAudit.detectedExistingCount,
            summary: parsed.summary,
            navigateTo: src.navigateTo || 'drawing_studio',
          });
        }

        const autoCadScript = generateAutonomousAutoCadScript(
          evalProject,
          evalReport,
          DEFAULT_PLUGIN_LAYERS
        );
        const patchDxf = exportAutonomousVastuDxf(
          evalProject,
          evalReport,
          DEFAULT_PLUGIN_LAYERS
        );

        recordSpatialDiagnosticEvent({
          source: 'STHAPATI_CAD_SYNC',
          level: 'ok',
          stage: 'REPLY',
          message: `Completed STHAPATI_CAD_SYNC: Overall ${evalReport.overallScore} → ${evalReport.projectedScoreWithRemedies}/100, Furniture ${evalFurnitureAudit.furnitureVastuScore}/100 (${evalFurnitureAudit.criticalCount} critical, ${evalFurnitureAudit.needsChangeCount} change).`,
          details: {
            overallScore: evalReport.overallScore,
            projectedScore: evalReport.projectedScoreWithRemedies,
            roomsDetected: parsed.rooms.length,
            furnitureScore: evalFurnitureAudit.furnitureVastuScore,
          },
        });
        console.groupEnd();

        replyTarget.postMessage(
          {
            type: 'STHAPATI_VASTU_RESULT',
            ok: true,
            overallScore: evalReport.overallScore,
            projectedScore: evalReport.projectedScoreWithRemedies,
            roomsDetected: parsed.rooms.length,
            northAngleDeg: northDeg,
            brahmasthanClearPct: evalReport.brahmasthanStatus.clearPercentage,
            furnitureAudit: {
              score: evalFurnitureAudit.furnitureVastuScore,
              projectedScore: evalFurnitureAudit.projectedFixedScore,
              totalItems: evalFurnitureAudit.totalItems,
              criticalCount: evalFurnitureAudit.criticalCount,
              needsChangeCount: evalFurnitureAudit.needsChangeCount,
              alignedCount: evalFurnitureAudit.alignedCount,
            },
            spatialSync: {
              isSynced: spatialSyncReport.isSynced,
              cadDriftFt: spatialSyncReport.cadDriftFt,
              cadPrimitiveCount: spatialSyncReport.cadPrimitiveCount,
              furnLayerPrimitiveCount: spatialSyncReport.furnLayerPrimitiveCount,
              issues: spatialSyncReport.issues,
            },
            roomScores: evalReport.roomAnalyses.map((ra) => ({
              roomName: ra.roomName,
              zone: ra.direction16,
              score: ra.score,
              status: ra.status,
            })),
            autoCadScript,
            patchDxf,
          },
          '*'
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'CAD sync failed';
        recordSpatialDiagnosticEvent({
          source: 'STHAPATI_CAD_SYNC',
          level: 'error',
          stage: 'ERROR',
          message: `STHAPATI_CAD_SYNC failed: ${message}`,
          details: { fileName: src.fileName, format },
        });
        console.warn('[STHAPATI_CAD_SYNC] failed:', err);
        console.groupEnd();
        replyTarget.postMessage(
          {
            type: 'STHAPATI_VASTU_RESULT',
            ok: false,
            error: message,
          },
          '*'
        );
      }
    };
    window.addEventListener('message', handleCadMessage);
    return () => window.removeEventListener('message', handleCadMessage);
  }, [activeProject, user, profile, handleApplyUniversalUpload]);

  const activeOwnerId = user?.uid || LOCAL_OWNER_ID;

  const renderEmptyProjectPrompt = () => (
    <div className="max-w-lg mx-auto my-16 bg-white border border-[#E2DFD6] p-8 text-center space-y-4">
      <Compass className="w-8 h-8 text-[#A64E35] mx-auto" />
      <h2 className="font-display text-lg font-semibold text-[#1C1F1D]">
        No Active Architectural Project
      </h2>
      <p className="text-sm text-[#5C635E]">
        Create a residential, commercial, or hospitality Vastu project to unlock the CAD Drawing
        Studio, 7-stage directional analysis, furniture planner, and remedy centre.
      </p>
      <button
        type="button"
        onClick={() => handleNavigate('new_project')}
        className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#A64E35] text-white text-sm font-medium hover:bg-[#8B3E28] transition-colors cursor-pointer"
      >
        <FolderPlus className="w-4 h-4" />
        Create New Vastu Project
      </button>
    </div>
  );

  const handleLoadCaseStudy = useCallback(
    async (study: ArchitecturalCaseStudy) => {
      const payload = study.buildProject(
        activeOwnerId,
        profile?.defaultSchool || 'traditional_vastu_shastra'
      );
      await handleCreateProject(payload, 'dashboard');
      showToast(`Loaded case study: ${study.title}`);
    },
    [activeOwnerId, profile?.defaultSchool, handleCreateProject, showToast]
  );

  const focusedRoomDetails = useMemo(() => {
    if (!focusedRoomId || !activeProject || !activeAnalysis) return null;
    for (const fl of activeProject.floors) {
      const room = fl.rooms.find((r) => r.id === focusedRoomId);
      if (room) {
        const ra = activeAnalysis.roomAnalyses.find((a) => a.roomId === room.id);
        return { room, floorLabel: fl.label, analysis: ra || null };
      }
    }
    return null;
  }, [focusedRoomId, activeProject, activeAnalysis]);

  const renderMainContent = () => {
    if (activeSection === 'dashboard') {
      return (
        <DashboardView
          projects={projects}
          activeProject={activeProject}
          activeAnalysis={activeAnalysis}
          revisions={revisions}
          focusedRoomId={focusedRoomId}
          onFocusRoom={handleFocusRoom}
          onSelectProject={(id) => setActiveProjectId(id)}
          onDeleteProject={handleDeleteProject}
          onNavigate={handleNavigate}
          onOpenUploadModal={() => setUploadModalOpen(true)}
          onAutoOptimize={handleAutonomousOptimize}
          onUpdateProject={(u) => handleUpdateProject(u)}
          onCreateRevision={handleCreateRevision}
          onRestoreRevision={handleRestoreRevision}
          onOpenPresentation={() => handleOpenPresentation(0)}
          onOpenLobby={() => setLobbyOpen(true)}
          onDownloadPdfDossier={handleDownloadPdfDossier}
          onLoadCaseStudy={handleLoadCaseStudy}
          activeFloorIdx={activeFloorIdx}
          onChangeFloorIdx={setActiveFloorIdx}
        />
      );
    }

    if (activeSection === 'new_project') {
      return (
        <NewProjectWizard
          ownerId={activeOwnerId}
          defaultSchool={profile?.defaultSchool || 'traditional_vastu_shastra'}
          onCreateProject={handleCreateProject}
        />
      );
    }

    if (activeSection === 'knowledge_library') {
      return (
        <KnowledgeLibraryView
          project={activeProject}
          analysis={activeAnalysis}
          onUpdateProject={(u) => handleUpdateProject(u)}
        />
      );
    }

    if (activeSection === 'settings') {
      return (
        <SettingsView
          profile={profile}
          project={activeProject}
          analysis={activeAnalysis}
          revisions={revisions}
          projects={projects}
          onSelectProject={(id) => setActiveProjectId(id)}
          onCreateProject={handleCreateProject}
          onDeleteProject={handleDeleteProject}
          onOpenRevisions={() => setRevisionModalOpen(true)}
          onUpdateProfile={handleUpdateProfile}
          onUpdateProject={(u) => handleUpdateProject(u)}
          onCreateRevision={handleCreateRevision}
          onRestoreRevision={handleRestoreRevision}
        />
      );
    }

    if (!activeProject || !activeAnalysis) {
      return renderEmptyProjectPrompt();
    }

    switch (activeSection) {
      case 'drawing_studio':
        return (
          <DrawingStudio
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onAskAiAboutRoom={handleAskAiAboutRoom}
            onNavigate={handleNavigate}
            focusedRoomId={focusedRoomId}
            onFocusRoom={(id) => handleFocusRoom(id)}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={setActiveFloorIdx}
            isMaximized={cadMaximized}
            onToggleMaximize={() => setCadMaximized((v) => !v)}
          />
        );
      case 'studio_3d':
        return (
          <Vastu3DViewer
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            externalSelectedRoomId={focusedRoomId}
            onInspectRoom={(roomId) => handleFocusRoom(roomId)}
            onNavigate={handleNavigate}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={setActiveFloorIdx}
          />
        );
      case 'cad_plugin':
        return (
          <CadPluginSuiteView
            project={activeProject}
            analysis={activeAnalysis}
            onOpenUploadModal={() => setUploadModalOpen(true)}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onEnterPaletteMode={() => setCadPaletteMode(true)}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={setActiveFloorIdx}
          />
        );
      case 'site_vastu':
        return (
          <SiteVastuView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onAskAi={handleAskAi}
          />
        );
      case 'building_vastu':
        return (
          <BuildingVastuView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onAskAi={handleAskAi}
            onSelectFloor={(idx, targetSec) => {
              setActiveFloorIdx(idx);
              if (targetSec) handleNavigate(targetSec);
            }}
          />
        );
      case 'room_vastu':
        return (
          <RoomVastuView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onAskAi={handleAskAi}
            focusedRoomId={focusedRoomId}
            onFocusRoom={handleFocusRoom}
          />
        );
      case 'furniture_planner':
        return (
          <FurniturePlannerView
            project={activeProject}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            focusedRoomId={focusedRoomId}
            onFocusRoom={(id) => handleFocusRoom(id)}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={setActiveFloorIdx}
          />
        );
      case 'landscape_vastu':
        return (
          <LandscapeVastuView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
          />
        );
      case 'commercial_vastu':
        return (
          <CommercialHospitalityView
            mode="commercial"
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onAskAi={handleAskAi}
            onFocusRoom={handleFocusRoom}
          />
        );
      case 'hospitality_vastu':
        return (
          <CommercialHospitalityView
            mode="hospitality"
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            onAskAi={handleAskAi}
            onFocusRoom={handleFocusRoom}
          />
        );
      case 'colour_studio':
        return (
          <ColourStudioView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            focusedRoomId={focusedRoomId}
          />
        );
      case 'remedy_centre':
        return (
          <RemedyCentreView
            project={activeProject}
            analysis={activeAnalysis}
            onUpdateProject={(u) => handleUpdateProject(u)}
            onNavigate={handleNavigate}
            focusedRoomId={focusedRoomId}
            onFocusRoom={handleFocusRoom}
            activeFloorIdx={activeFloorIdx}
            onChangeFloorIdx={setActiveFloorIdx}
          />
        );
      case 'ai_consultant':
        return (
          <AiConsultantView
            project={activeProject}
            analysis={activeAnalysis}
            messages={messages}
            initialPrompt={aiInitialPrompt}
            onClearInitialPrompt={() => setAiInitialPrompt(undefined)}
            onSaveMessage={handleSaveMessage}
            onUpdateProject={(u) => handleUpdateProject(u)}
            focusedRoomId={focusedRoomId}
            onFocusRoom={handleFocusRoom}
          />
        );
      case 'reports':
        return (
          <ReportsView
            project={activeProject}
            analysis={activeAnalysis}
            profile={profile}
            revisions={revisions}
            onOpenPresentation={() => handleOpenPresentation(4)}
          />
        );
      case 'client_review':
        return (
          <ClientReviewPortalView
            mode="architect"
            project={activeProject}
            analysis={activeAnalysis}
            profile={profile}
            onFocusRoom={handleFocusRoom}
          />
        );
      default:
        return null;
    }
  };

  const userInitials = (profile?.displayName || user?.displayName || user?.email || 'ST')
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#110E0C] text-[#F7F2EC] border-r border-[#F7F2EC]/10">
      {/* Espresso × Terracotta Wordmark */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#F7F2EC]/10 shrink-0">
        <button
          type="button"
          onClick={() => setLobbyOpen(true)}
          title="Open Interactive House Directory"
          className="flex items-center gap-3 text-left cursor-pointer group"
        >
          <SthapatiMark className="w-7 h-7 text-[#DF8565] shrink-0 transition-transform duration-300 group-hover:scale-105" />
          <div className="leading-none">
            <span className="font-serif italic text-[24px] font-medium tracking-tight text-[#F7F2EC] block">
              Sthapati
            </span>
            <span className="text-[8.5px] font-mono uppercase tracking-[0.26em] text-[#C88469] mt-0.5 block">
              House · Vastu &amp; CAD
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setSidebarCollapsed(true)}
          className="hidden lg:inline-flex p-1.5 text-[#93867B] hover:text-[#DF8565] transition-colors cursor-pointer shrink-0"
          aria-label="Collapse sidebar"
          title="Collapse sidebar for wider canvas"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 text-[#93867B] hover:text-[#F7F2EC] transition-colors"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Command Palette Trigger (Cmd+K) */}
      <div className="px-3.5 pt-4 pb-1 space-y-2 shrink-0">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#1A1512] hover:bg-[#241D19] border border-[#F7F2EC]/10 hover:border-[#C86446]/45 text-xs text-[#C9BEB3] hover:text-[#F7F2EC] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
            <span className="truncate">Quick jump…</span>
          </span>
          <span className="font-mono text-[10px] text-[#C88469] shrink-0">
            ⌘K
          </span>
        </button>
        <button
          type="button"
          onClick={() => setLobbyOpen(true)}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#241C18] hover:bg-[#2F231E] border border-[#C86446]/30 text-[11px] font-medium text-[#E9D7C9] hover:text-[#F7F2EC] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <Compass className="w-3.5 h-3.5 text-[#DF8565] shrink-0" />
            <span className="truncate">Walk the Studio</span>
          </span>
          <span className="font-mono text-[9.5px] text-[#DF8565] shrink-0">6</span>
        </button>
      </div>

      {/* Consolidated Six Studio Pillars Navigation */}
      <nav
        className="flex-1 overflow-y-auto atelier-rail-scroll px-3.5 py-4 space-y-2"
        aria-label="Studio Pillars Navigation"
      >
        <div className="px-3 mb-2 text-[10px] font-mono uppercase tracking-[0.22em] text-[#84766B]">
          Floors
        </div>
        <ul className="space-y-1">
          {STUDIO_PILLARS.map((pillar, idx) => {
            const activePillar = findPillarForSection(activeSection);
            const isActive = activePillar.id === pillar.id;
            const criticalRemedies = activeAnalysis
              ? activeAnalysis.concerns.filter((c) => c.severity === 'critical').length
              : 0;
            const furnFixes = activeAnalysis?.furnitureAudit
              ? activeAnalysis.furnitureAudit.criticalCount +
                activeAnalysis.furnitureAudit.needsChangeCount
              : 0;
            const alertCount =
              pillar.id === 'design_remedies' ? criticalRemedies + furnFixes : 0;

            return (
              <li key={pillar.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (!isActive) {
                      handleNavigate(pillar.defaultSection);
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-left rounded-lg transition-all duration-200 cursor-pointer ${
                    isActive
                      ? 'bg-[#281F1B] text-[#F7F2EC] border border-[#C86446]/48 shadow-[0_10px_28px_-16px_rgba(200,100,70,0.5)]'
                      : 'text-[#BDB1A6] hover:text-[#F7F2EC] hover:bg-[#1B1613] border border-transparent'
                  }`}
                >
                  <span className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-0.5 shrink-0 transition-colors ${
                        isActive ? 'text-[#DF8565]' : 'text-[#7B6F65]'
                      }`}
                    >
                      {pillar.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-1.5 text-[13px] font-medium leading-tight truncate">
                        <span className={`font-mono text-[9.5px] ${isActive ? 'text-[#DF8565]' : 'text-[#7A6D62]'}`}>
                          0{idx + 1}
                        </span>
                        <span className="truncate">{pillar.label}</span>
                      </span>
                      <span className={`block text-[10.5px] mt-0.5 truncate ${isActive ? 'text-[#D3C6BA]' : 'text-[#7D7167]'}`}>
                        {pillar.subtitle}
                      </span>
                    </span>
                  </span>
                  {alertCount > 0 && (
                    <span
                      className={`font-mono text-[10px] font-semibold tabular-nums shrink-0 ${
                        isActive ? 'text-[#DF8565]' : 'text-[#C86446]'
                      }`}
                    >
                      {alertCount}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Quiet Studio Account Footer */}
      <div className="p-4 border-t border-[#F7F2EC]/10 bg-[#0E0B0A] shrink-0">
        {user ? (
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#2A201B] border border-[#C86446]/48 text-[#DF8565] text-[11px] font-mono font-semibold flex items-center justify-center shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#F7F2EC] truncate">
                  {profile?.displayName || user.displayName || 'Principal Architect'}
                </div>
                <div className="text-[10px] text-[#78A0AD] truncate">Cloud · {user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              className="p-1.5 rounded text-[#93867B] hover:text-[#F7F2EC] hover:bg-[#1F1916] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[10px] text-[#93867B] font-mono">
              <span>Studio Archive</span>
              <span>Local</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{signingIn ? 'Connecting…' : 'Sign in with Google'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // Standalone Cloud Client Review Portal (?review=<token>)
  if (reviewToken) {
    return (
      <ClientReviewPortalView
        mode="client"
        shareToken={reviewToken}
        onExitToStudio={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setReviewToken(null);
        }}
      />
    );
  }

  // Compact Dockable CAD Palette Mode (/?plugin=cad) for AutoCAD WEBLOAD / Revit CefSharp / SketchUp HtmlDialog
  if (cadPaletteMode && activeProject && activeAnalysis) {
    const runPaletteCmd = async (cmd: string) => {
      const res = executeAutonomousCadCommand(cmd, activeProject, activeAnalysis, DEFAULT_PLUGIN_LAYERS);
      if (res.projectUpdates) {
        if (activeProject.status === 'finalized') {
          showToast('Project is finalized. Switch to Full Studio and reopen before running CAD mutations.');
          return;
        }
        await handleUpdateProject(res.projectUpdates);
      }
      if (res.downloadPayload) {
        const blob = new Blob([res.downloadPayload.content], { type: res.downloadPayload.mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.downloadPayload.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      showToast(res.logs[res.logs.length - 1] || `${cmd} completed.`);
    };

    return (
      <div className="min-h-screen bg-[#F4F1EA] text-[#1F1916] flex flex-col max-w-md mx-auto border-x border-[#E5E0D5]">
        <header className="h-12 px-3 bg-white border-b border-[#E5E0D5] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <SthapatiMark className="w-5 h-5 text-[#A64E35] shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-xs font-semibold text-[#1F1916] truncate">
                Sthapati CAD Palette
              </div>
              <div className="font-mono text-[9px] text-[#5C635E] truncate">
                {activeProject.name} · N {activeProject.northAngleDeg}°
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCadPaletteMode(false)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-[#A64E35] bg-[#F5EBE4] hover:bg-[#EBD8CC] border border-[#E0C9BA] rounded cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3 h-3" />
            Full Studio
          </button>
        </header>

        <div className="p-3 space-y-3 flex-1 overflow-y-auto">
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white border border-[#E5E0D5] rounded-md p-2.5 text-center">
              <div className="font-mono text-[9px] uppercase text-[#7A817C]">Vastu Score</div>
              <div className="font-mono text-base font-bold text-[#A64E35] tabular-nums">
                {activeAnalysis.overallScore}
                <span className="text-[10px] font-normal text-[#9E533B]">
                  →{activeAnalysis.projectedScoreWithRemedies}
                </span>
              </div>
            </div>
            <div className="bg-white border border-[#E5E0D5] rounded-md p-2.5 text-center">
              <div className="font-mono text-[9px] uppercase text-[#7A817C]">Brahmasthan</div>
              <div className="font-mono text-base font-bold text-[#82652E] tabular-nums">
                {activeAnalysis.brahmasthanStatus.clearPercentage}%
              </div>
            </div>
            <div className="bg-white border border-[#E5E0D5] rounded-md p-2.5 text-center">
              <div className="font-mono text-[9px] uppercase text-[#7A817C]">Spaces</div>
              <div className="font-mono text-base font-bold text-[#1F1916] tabular-nums">
                {activeProject.floors[0]?.rooms.length || 0}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E5E0D5] rounded-md p-3 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
              Autonomous CAD Actions
            </div>
            <button
              type="button"
              onClick={() => void runPaletteCmd('STHAPATI_AUTO_FIX_ALL')}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#A64E35] hover:bg-[#8B3E28] text-white rounded cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-[#E6D5A9]" />
              Auto-Fix Furniture + Remedies
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void runPaletteCmd('STHAPATI_PLOT_OVERLAYS')}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium bg-[#F5EBE4] hover:bg-[#EBD8CC] text-[#A64E35] border border-[#E0C9BA] rounded cursor-pointer"
              >
                <Layers className="w-3 h-3" />
                Plot Overlays
              </button>
              <button
                type="button"
                onClick={() => void runPaletteCmd('STHAPATI_EXPORT_PATCH')}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium bg-[#FBF7F2] hover:bg-[#EAE0D5] text-[#1F1916] border border-[#E5E0D5] rounded cursor-pointer"
              >
                <Download className="w-3 h-3 text-[#9E533B]" />
                Patch DXF
              </button>
            </div>
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-white hover:bg-[#FBF7F2] text-[#1F1916] border border-[#E5E0D5] rounded cursor-pointer"
            >
              <Upload className="w-3 h-3 text-[#A64E35]" />
              Sync / Upload Active DXF Sheet
            </button>
          </div>

          <div className="bg-white border border-[#E5E0D5] rounded-md p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#7A817C]">
                Room Conformance ({activeAnalysis.roomAnalyses.length})
              </span>
            </div>
            <div className="divide-y divide-[#EAE0D5] max-h-[340px] overflow-y-auto">
              {activeAnalysis.roomAnalyses.map((ra) => (
                <div key={ra.roomId} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#1F1916] truncate">{ra.roomName}</div>
                    <div className="font-mono text-[10px] text-[#5C635E]">Zone {ra.direction16}</div>
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      ra.score >= 80
                        ? 'text-[#1B6E4A]'
                        : ra.score >= 60
                          ? 'text-[#B45309]'
                          : 'text-[#B42318]'
                    }`}
                  >
                    {ra.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <CadNorthUploadModal
          open={uploadModalOpen}
          currentNorthAngleDeg={activeProject.northAngleDeg}
          propertyCategory={activeProject.category}
          existingRooms={activeProject.floors[0]?.rooms ?? []}
          existingWidthFt={activeProject.floors[0]?.widthFt ?? 48}
          existingHeightFt={activeProject.floors[0]?.heightFt ?? 38}
          onClose={() => setUploadModalOpen(false)}
          onApply={handleApplyUniversalUpload}
        />

        {toastMessage && (
          <div
            role="status"
            className="fixed bottom-3 right-3 left-3 z-50 bg-[#161210] text-[#F1E9E0] text-[11px] px-3 py-2 rounded-md border border-[#3A2D26] shadow-lg"
          >
            {toastMessage}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#161210] text-[#F7F2EC] flex overflow-x-clip relative">
      {/* Subtle 35mm Film Grain Atmosphere */}
      <div className="cinema-grain fixed inset-0 z-40 print:hidden" aria-hidden="true" />

      {/* Desktop Smoked Walnut Studio Rail */}
      {!cadMaximized && !sidebarCollapsed && (
        <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen z-20 print:hidden">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 lg:hidden flex print:hidden"
          >
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setMobileNavOpen(false)}
            />
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative w-[264px] max-w-[82vw] h-full z-10"
            >
              {renderSidebarContent()}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Google Maps Platform Demo Key Quota Exceeded Notice */}
        {gmpQuotaExceeded && (
          <div className="sticky top-0 z-50 w-full bg-amber-50 border-b border-amber-200 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-4 print:hidden">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline text-amber-950 hover:text-amber-800"
                >
                  maps developer site
                </a>{' '}
                for instructions to update your account.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGmpQuotaExceeded(false)}
              className="p-1 text-amber-800 hover:text-amber-950 cursor-pointer shrink-0"
              aria-label="Dismiss quota notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Espresso Walnut Top Bar (hidden during Maximize CAD) */}
        {!(cadMaximized && activeSection === 'drawing_studio') && (
        <header className="h-14 bg-[#14100E]/95 backdrop-blur-md border-b border-[#F7F2EC]/10 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 print:hidden">
          {/* Left Zone: Project Switcher & Precision Score */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#F7F2EC] hover:bg-[#241D19] transition-colors cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                className="hidden lg:inline-flex p-2 rounded-lg text-[#D3C9BE] hover:text-[#DF8565] hover:bg-[#241D19] transition-colors cursor-pointer shrink-0"
                aria-label="Expand sidebar"
                title="Show studio sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            {projects.length > 0 ? (
              <div className="flex items-center gap-3.5 min-w-0">
                <select
                  aria-label="Active Vastu project"
                  value={activeProjectId || ''}
                  onChange={(e) => setActiveProjectId(e.target.value)}
                  className="text-sm font-medium text-[#F7F2EC] bg-[#1F1916] hover:bg-[#28201C] border border-[#F7F2EC]/12 rounded-lg px-3 py-1.5 max-w-[200px] sm:max-w-[280px] truncate focus:outline-none focus:border-[#C86446]/65 transition-colors cursor-pointer"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#1B1613] text-[#F7F2EC]">
                      {p.name}
                    </option>
                  ))}
                </select>
                {activeAnalysis && activeProject && (
                  <div className="hidden md:flex items-center gap-2.5 text-xs text-[#A6998D] whitespace-nowrap relative">
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <span>Harmony</span>
                      <strong className="text-[#DF8565] font-semibold">
                        {activeAnalysis.overallScore}/100
                      </strong>
                      {scoreDelta && (
                        <span
                          key={scoreDelta.key}
                          className={`font-mono text-[11px] font-semibold tabular-nums ${
                            scoreDelta.delta > 0 ? 'text-[#78A0AD]' : 'text-[#C86446]'
                          }`}
                        >
                          ({scoreDelta.delta > 0 ? `+${scoreDelta.delta}` : scoreDelta.delta})
                        </span>
                      )}
                    </span>
                    <span aria-hidden="true" className="text-[#F7F2EC]/20">·</span>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setNorthPopoverOpen((v) => !v)}
                        title="Open interactive True North calibration dial"
                        className={`inline-flex items-center gap-1 font-mono tabular-nums px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                          northPopoverOpen
                            ? 'bg-[#C86446] text-[#FAF6F1]'
                            : 'hover:bg-[#241D19] text-[#D3C9BE]'
                        }`}
                      >
                        <Compass className={`w-3.5 h-3.5 ${northPopoverOpen ? 'text-[#FAF6F1]' : 'text-[#DF8565]'}`} />
                        <span>N {activeProject.northAngleDeg}°</span>
                      </button>
                      <LiveNorthPopover
                        open={northPopoverOpen}
                        northAngleDeg={activeProject.northAngleDeg}
                        northConfirmed={activeProject.northConfirmed}
                        overallScore={activeAnalysis.overallScore}
                        disabled={activeProject.status === 'finalized'}
                        onClose={() => setNorthPopoverOpen(false)}
                        onChangeNorth={async (angle, confirmed) => {
                          await handleUpdateProject({
                            northAngleDeg: angle,
                            ...(typeof confirmed === 'boolean' ? { northConfirmed: confirmed } : {}),
                          });
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span className="text-sm font-medium text-[#A6998D] whitespace-nowrap">
                Sthapati Architectural Atelier
              </span>
            )}
          </div>

          {/* Right Zone: Clean, Focused Studio Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Open Command Palette (Cmd+K)"
              className="lg:hidden p-2 bg-[#1F1916] hover:bg-[#28201C] border border-[#F7F2EC]/12 text-[#F7F2EC] rounded-lg cursor-pointer"
              aria-label="Open Command Palette"
            >
              <Search className="w-3.5 h-3.5 text-[#DF8565]" />
            </button>

            {activeProject && (
              <>
                <div className="hidden sm:flex items-center border border-[#F7F2EC]/12 bg-[#1F1916] rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => void handleUndo()}
                    disabled={undoStack.length === 0}
                    title="Undo last change (Cmd+Z)"
                    className="p-2 text-[#D3C9BE] hover:bg-[#2A221D] hover:text-[#F7F2EC] disabled:opacity-30 cursor-pointer disabled:cursor-default transition-colors"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRedo()}
                    disabled={redoStack.length === 0}
                    title="Redo change (Cmd+Shift+Z)"
                    className="p-2 border-l border-[#F7F2EC]/10 text-[#D3C9BE] hover:bg-[#2A221D] hover:text-[#F7F2EC] disabled:opacity-30 cursor-pointer disabled:cursor-default transition-colors"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setRevisionModalOpen(true)}
                  title="Visual Revision Timeline & Side-by-Side Comparison"
                  className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 bg-[#1F1916] hover:bg-[#28201C] border border-[#F7F2EC]/12 text-[#ECE4DB] text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5 text-[#DF8565]" />
                  <span>Revisions</span>
                  <span className="font-mono text-[10px] text-[#A6998D] tabular-nums">
                    ({revisions.length})
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#1F1916] hover:bg-[#28201C] border border-[#F7F2EC]/12 text-[#ECE4DB] text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#DF8565]" />
              <span className="hidden sm:inline">Upload</span>
            </button>

            {activeProject && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadPdfDossier}
                  title="One-click A4 architectural PDF dossier download"
                  className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 bg-[#1F1916] hover:bg-[#28201C] border border-[#F7F2EC]/12 text-[#ECE4DB] text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#D3C9BE]" />
                  <span>PDF Dossier</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleAutonomousOptimize()}
                  title="Autonomously apply constraint-safe remedies, harmonized colours, and Vastu furniture"
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 bg-[#2B211C] hover:bg-[#382A23] border border-[#C86446]/42 text-[#DF8565] text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#DF8565]" />
                  <span>Auto-Optimize</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenPresentation()}
                  title="Launch Client Presentation Story Mode (Shift+P)"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#C86446] hover:bg-[#DF8565] text-[#FAF6F1] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-[0_8px_24px_-12px_rgba(200,100,70,0.68)]"
                >
                  <Play className="w-3 h-3 text-[#FAF6F1] fill-[#FAF6F1]" />
                  <span>Present</span>
                </button>
              </>
            )}
          </div>
        </header>
        )}

        {/* Contextual Pillar Sub-Tab Bar (hidden during Maximize CAD) */}
        {!(cadMaximized && activeSection === 'drawing_studio') && (() => {
          const activePillar = findPillarForSection(activeSection);
          return (
            <div className="bg-[#130F0D]/95 border-b border-[#F7F2EC]/08 px-4 lg:px-6 flex items-center gap-5 overflow-x-auto no-scrollbar print:hidden">
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C88469] py-2 shrink-0 whitespace-nowrap">
                {activePillar.label}
              </span>
              <div className="flex items-center gap-1.5">
                {activePillar.tabs.map((tab) => {
                  const isTabActive = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleNavigate(tab.id)}
                      className={`px-2.5 py-2 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                        isTabActive
                          ? 'text-[#F7F2EC] font-semibold border-[#DF8565]'
                          : 'text-[#9B8E82] hover:text-[#ECE4DB] border-transparent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Synchronized Focused Room Context Strip */}
        {!(cadMaximized && activeSection === 'drawing_studio') &&
          focusedRoomDetails &&
          !['new_project', 'knowledge_library', 'settings'].includes(activeSection) && (
            <div className="bg-[#231B17] text-[#F7F2EC] border-b border-[#C86446]/28 px-4 lg:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#DF8565] whitespace-nowrap">
                  Focused Space
                </span>
                <span aria-hidden="true" className="text-[#7D6E62]">/</span>
                <span className="font-medium text-white truncate">
                  {focusedRoomDetails.room.name}
                </span>
                <span aria-hidden="true" className="text-[#7D6E62]">·</span>
                <span className="font-mono text-[11px] text-[#D8C6B6] tabular-nums whitespace-nowrap">
                  {focusedRoomDetails.floorLabel}
                  {focusedRoomDetails.analysis
                    ? ` · Zone ${focusedRoomDetails.analysis.direction16} · ${focusedRoomDetails.analysis.score}/100`
                    : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {(
                  [
                    { id: 'drawing_studio', label: '2D Plan' },
                    { id: 'studio_3d', label: '3D Massing' },
                    { id: 'furniture_planner', label: 'Furniture' },
                    { id: 'remedy_centre', label: 'Remedies' },
                  ] as const
                ).map((tab) => {
                  const isCurrent = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleNavigate(tab.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        isCurrent
                          ? 'bg-[#DF8565] text-[#161210] font-semibold'
                          : 'bg-white/10 text-[#EDE5DC] hover:bg-white/20'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() =>
                    handleAskAiAboutRoom(
                      focusedRoomDetails.room.name,
                      focusedRoomDetails.analysis?.direction16 || 'active'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#C86446]/25 text-[#F2C6B5] hover:bg-[#C86446]/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Ask AI
                </button>
                <button
                  type="button"
                  onClick={() => setFocusedRoomId(null)}
                  className="p-1 text-[#C9BEB3] hover:text-white cursor-pointer"
                  aria-label="Clear focused space"
                  title="Clear focused space"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

        {/* Cloud Sync Pending Retry Notice */}
        {cloudSyncWarning && activeProject && cloudSyncWarning.projectId === activeProject.id && (
          <div className="bg-[#FDF1F0] border-b border-[#F3C9C5] px-4 lg:px-6 py-2 flex items-center justify-between gap-4 text-xs text-[#8E1C13] print:hidden">
            <span>{cloudSyncWarning.message}</span>
            <button
              type="button"
              onClick={() => void handleRetryCloudSync()}
              className="px-3 py-1 bg-[#8E1C13] text-white font-medium hover:bg-[#6E140D] rounded cursor-pointer whitespace-nowrap"
            >
              Retry Cloud Sync
            </button>
          </div>
        )}

        {/* Finalized Lock Notice if applicable */}
        {activeProject?.status === 'finalized' && (
          <div className="bg-[#FAF5E8] border-b border-[#E5D4A8] px-4 lg:px-6 py-2 flex items-center justify-between gap-4 text-xs text-[#6B511B] print:hidden">
            <span>
              This project dossier is marked <strong>Finalized</strong> and locked against edits.
            </span>
            <button
              type="button"
              onClick={() => void handleUpdateProject({ status: 'in_review' })}
              className="px-3 py-1 bg-[#A64E35] text-white font-medium hover:bg-[#8B3E28] cursor-pointer whitespace-nowrap"
            >
              Reopen for Editing
            </button>
          </div>
        )}

        {/* Active Imported Plan Summary Strip */}
        {lastAppliedUploadBanner && (
          <div className="bg-[#F5EBE4] border-b border-[#E0C9BA] px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#2B211C] print:hidden">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span className="font-mono font-semibold text-[#A64E35] uppercase tracking-wider text-[11px]">
                Plan Applied
              </span>
              <span className="font-semibold text-[#1C1F1D] truncate max-w-[240px]">
                {lastAppliedUploadBanner.fileName}
              </span>
              <span className="font-mono tabular-nums text-[#3B403D]">
                {lastAppliedUploadBanner.roomCount} rooms · N {lastAppliedUploadBanner.northAngleDeg}° · Score{' '}
                <strong>{lastAppliedUploadBanner.overallScore}/100</strong>
                {lastAppliedUploadBanner.projectedScore > lastAppliedUploadBanner.overallScore
                  ? ` → ${lastAppliedUploadBanner.projectedScore}`
                  : ''}
              </span>
              {lastAppliedUploadBanner.fixesNeeded > 0 && (
                <span className="font-mono tabular-nums font-semibold text-[#B42318]">
                  · {lastAppliedUploadBanner.fixesNeeded} furniture{' '}
                  {lastAppliedUploadBanner.fixesNeeded === 1 ? 'change' : 'changes'} recommended
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleNavigate('furniture_planner')}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#A64E35] text-white hover:bg-[#8B3E28] cursor-pointer whitespace-nowrap"
              >
                Open Furniture Audit
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('drawing_studio')}
                className="px-2.5 py-1 text-[11px] font-medium bg-white text-[#1C1F1D] border border-[#E0C9BA] hover:bg-[#F7F2EC] cursor-pointer whitespace-nowrap"
              >
                CAD Studio
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('reports')}
                className="px-2.5 py-1 text-[11px] font-medium bg-white text-[#1C1F1D] border border-[#E0C9BA] hover:bg-[#F7F2EC] cursor-pointer whitespace-nowrap"
              >
                Vastu Report
              </button>
              <button
                type="button"
                onClick={() => setLastAppliedUploadBanner(null)}
                className="p-1 text-[#5A625E] hover:text-[#1C1F1D] cursor-pointer"
                aria-label="Dismiss imported plan banner"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Section Content — Dark Cinematic Canvas for Dashboard/3D, Illuminated Warm-Paper Folio for Light Drafting/Ledger Sub-Views */}
        <main
          className={
            cadMaximized && activeSection === 'drawing_studio'
              ? 'flex-1 p-1.5 sm:p-2 w-full max-w-none relative z-10'
              : 'flex-1 p-4 sm:p-5 lg:p-6 max-w-[1640px] w-full mx-auto relative z-10'
          }
        >
          <AnimatePresence mode="wait">
            {!presentationOpen && (
              <motion.div
                key={`${activeSection}_${activeProject?.id || 'none'}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className={
                  activeSection === 'dashboard' || activeSection === 'studio_3d'
                    ? ''
                    : cadMaximized && activeSection === 'drawing_studio'
                      ? 'folio-sheet rounded-xl p-1.5 sm:p-2'
                      : 'folio-sheet rounded-2xl p-4 sm:p-5'
                }
              >
                {renderMainContent()}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Interactive Architectural Building Walkthrough Lobby (Krupowies × Movie-Advent × Olivar) */}
      <StudioLobbyPortal
        open={lobbyOpen}
        onClose={() => setLobbyOpen(false)}
        onNavigate={handleNavigate}
        onOpenPresentation={activeProject && activeAnalysis ? () => handleOpenPresentation(0) : undefined}
        activeProject={activeProject}
        activeAnalysis={activeAnalysis}
        visitorName={visitorName}
        onChangeVisitorName={handleChangeVisitorName}
      />

      {/* Fullscreen 5-Chapter Cinematic Client Presentation Story Mode */}
      {activeProject && activeAnalysis && (
        <ClientPresentationMode
          open={presentationOpen}
          initialChapter={presentationChapter}
          project={activeProject}
          analysis={activeAnalysis}
          onClose={() => setPresentationOpen(false)}
          onUpdateProject={(u) => handleUpdateProject(u)}
          onNavigate={handleNavigate}
          onDownloadPdfDossier={handleDownloadPdfDossier}
        />
      )}

      {/* Global Atelier Command Palette (Cmd+K / Ctrl+K) */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        projects={projects}
        activeProject={activeProject}
        activeAnalysis={activeAnalysis}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onNavigate={handleNavigate}
        onFocusRoom={(roomId, targetSection) => handleFocusRoom(roomId, targetSection)}
        onSelectProject={(id) => setActiveProjectId(id)}
        onLoadCaseStudy={handleLoadCaseStudy}
        onAutoOptimize={handleAutonomousOptimize}
        onOpenPresentation={handleOpenPresentation}
        onDownloadPdfDossier={handleDownloadPdfDossier}
        onOpenUploadModal={() => setUploadModalOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onRotateNorthBy={handleRotateNorthBy}
        onSetNorthAngle={(deg) => handleUpdateProject({ northAngleDeg: deg, northConfirmed: true })}
        onOpenRevisions={() => setRevisionModalOpen(true)}
        onAutoHarmonizeColours={handleAutoHarmonizeColours}
      />

      {/* Visual Revision Timeline & Side-by-Side Comparison Modal */}
      {activeProject && activeAnalysis && (
        <RevisionTimelineModal
          open={revisionModalOpen}
          project={activeProject}
          analysis={activeAnalysis}
          revisions={revisions}
          onClose={() => setRevisionModalOpen(false)}
          onSaveSnapshot={handleCreateRevision}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {/* Global Autonomous Floor Plan Upload Modal (Accessible from Dashboard & Top Bar) */}
      <CadNorthUploadModal
        open={uploadModalOpen}
        currentNorthAngleDeg={activeProject?.northAngleDeg ?? 0}
        propertyCategory={activeProject?.category ?? 'residential'}
        existingRooms={activeProject?.floors[0]?.rooms ?? []}
        existingWidthFt={activeProject?.floors[0]?.widthFt ?? 48}
        existingHeightFt={activeProject?.floors[0]?.heightFt ?? 38}
        onClose={() => setUploadModalOpen(false)}
        onApply={handleApplyUniversalUpload}
      />

      {/* Actionable Atelier Toast Notification with 1-Click Undo */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-md bg-[#161210] text-[#F7F2EC] text-xs px-4 py-2.5 rounded-lg border border-[#3A2D26] shadow-xl flex items-center gap-3 print:hidden"
        >
          <span className="leading-snug">{toastMessage}</span>
          {undoStack.length > 0 && !toastMessage.startsWith('Undid') && (
            <button
              type="button"
              onClick={() => void handleUndo()}
              className="px-2 py-1 text-[11px] font-medium text-[#DF8565] bg-[#28201C] hover:bg-[#352923] rounded cursor-pointer whitespace-nowrap shrink-0"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
