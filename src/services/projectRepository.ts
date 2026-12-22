import {
  collection,
  deleteDoc,
  doc,
  FieldValue,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import {
  ConsultantMessage,
  ProjectRevision,
  SharedReviewComment,
  SharedReviewSnapshot,
  StudioLibraryItem,
  UserProfile,
  VastuProject,
} from '../types/vastu';

function sanitizeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (value instanceof FieldValue || value instanceof Timestamp || value instanceof Date) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips `undefined` values from plain objects & arrays while preserving
 * Firestore sentinel instances (`FieldValue` / `serverTimestamp()`, `Timestamp`, `Date`).
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message : String(error);
  return code === 'permission-denied' || msg.includes('Missing or insufficient permissions');
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Ensures serialized Firestore documents stay well beneath Firestore's strict 1 MiB document limit.
 * High-res raster/SVG underlays exceeding the cloud budget are omitted from the cloud blob while
 * remaining active in local UI memory so Apply & Save NEVER fail with a document-size error.
 */
function fitFloorsForFirestore<
  T extends {
    rasterPreviewDataUrl?: string;
    rawSvgOverlay?: string;
    cadVectorPrimitives?: unknown;
    cadDiagnostics?: { rawTextAnnotations?: unknown };
  }
>(floors: T[], stripPreviewsEntirely = false): T[] {
  const MAX_SINGLE_PREVIEW_BYTES = 220_000;
  let remainingPreviewBudget = stripPreviewsEntirely ? 0 : 320_000;

  return floors.slice(0, 12).map((floor) => {
    const copy = { ...floor };
    // Never write heavy per-entity DXF vector primitives to Firestore (kept live in browser memory cache)
    delete copy.cadVectorPrimitives;
    if (copy.rawSvgOverlay && copy.rawSvgOverlay.length > 80_000) {
      delete copy.rawSvgOverlay;
    }
    if (copy.cadDiagnostics && typeof copy.cadDiagnostics === 'object') {
      const diagCopy = { ...copy.cadDiagnostics };
      if (stripPreviewsEntirely) {
        delete diagCopy.rawTextAnnotations;
      } else if (Array.isArray(diagCopy.rawTextAnnotations) && diagCopy.rawTextAnnotations.length > 25) {
        diagCopy.rawTextAnnotations = diagCopy.rawTextAnnotations.slice(0, 25);
      }
      copy.cadDiagnostics = diagCopy;
    }
    if (copy.rasterPreviewDataUrl) {
      const len = copy.rasterPreviewDataUrl.length;
      if (stripPreviewsEntirely || len > MAX_SINGLE_PREVIEW_BYTES || len > remainingPreviewBudget) {
        delete copy.rasterPreviewDataUrl;
      } else {
        remainingPreviewBudget -= len;
      }
    }
    return copy;
  });
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const profile: UserProfile = {
    uid: user.uid,
    displayName: (user.displayName?.trim() || 'Principal Architect').slice(0, 120),
    email: (user.email?.trim() || 'consultant@sthapati.studio').slice(0, 200),
    firmName: 'Sthapati Architectural Vastu Studio',
    defaultSchool: 'traditional_vastu_shastra',
    brandAccent: '#1B4332',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      console.warn('Firestore temporarily offline while loading user profile; using session profile until reconnected.');
      return {
        ...profile,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface LocalStudioVisualAssets {
  firmLogoDataUrl?: string;
  architectSignatureDataUrl?: string;
}

const LS_BRAND_ASSETS_KEY = 'sthapati_studio_brand_assets_v1';

export function loadLocalStudioBrandAssets(): LocalStudioVisualAssets {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LS_BRAND_ASSETS_KEY);
    return raw ? (JSON.parse(raw) as LocalStudioVisualAssets) : {};
  } catch {
    return {};
  }
}

export function saveLocalStudioBrandAssets(assets: LocalStudioVisualAssets): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_BRAND_ASSETS_KEY, JSON.stringify(assets));
  } catch {
    // ignore quota errors
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'firmName'
      | 'architectTitle'
      | 'councilRegNumber'
      | 'studioContactLine'
      | 'whiteLabelPdf'
      | 'defaultSchool'
      | 'brandAccent'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  const trimmedDisplayName = updates.displayName?.trim();
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...stripUndefined({
        displayName: trimmedDisplayName ? trimmedDisplayName.slice(0, 120) : undefined,
        firmName: updates.firmName !== undefined ? updates.firmName.slice(0, 160) : undefined,
        architectTitle:
          updates.architectTitle !== undefined ? updates.architectTitle.slice(0, 100) : undefined,
        councilRegNumber:
          updates.councilRegNumber !== undefined ? updates.councilRegNumber.slice(0, 60) : undefined,
        studioContactLine:
          updates.studioContactLine !== undefined ? updates.studioContactLine.slice(0, 180) : undefined,
        whiteLabelPdf: updates.whiteLabelPdf,
        defaultSchool: updates.defaultSchool,
        brandAccent: updates.brandAccent !== undefined ? updates.brandAccent.slice(0, 32) : undefined,
      }),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProjects(
  ownerId: string,
  onData: (projects: VastuProject[]) => void
): () => void {
  const path = 'projects';
  const q = query(
    collection(db, path),
    where('ownerId', '==', ownerId),
    orderBy('updatedAt', 'desc'),
    limit(50)
  );
  let fallbackUnsub: (() => void) | null = null;
  const primaryUnsub = onSnapshot(
    q,
    (snapshot) => {
      // Avoid overwriting locally loaded projects with an empty offline-cache snapshot before server responds
      if (snapshot.metadata.fromCache && snapshot.empty) {
        return;
      }
      const list: VastuProject[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<VastuProject, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      if (isFirestoreOfflineError(error)) {
        console.warn('Firestore projects listener temporarily offline; waiting for reconnection.');
        return;
      }
      // Fallback without orderBy if composite index is still building
      if (error.message.includes('index')) {
        const fallbackQ = query(
          collection(db, path),
          where('ownerId', '==', ownerId),
          limit(50)
        );
        fallbackUnsub = onSnapshot(
          fallbackQ,
          (snap) => {
            if (snap.metadata.fromCache && snap.empty) {
              return;
            }
            const list: VastuProject[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<VastuProject, 'id'>),
            }));
            onData(list);
          },
          (err2) => {
            if (isFirestoreOfflineError(err2)) {
              console.warn('Firestore fallback projects listener temporarily offline.');
              return;
            }
            handleFirestoreError(err2, OperationType.LIST, path);
          }
        );
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
  return () => {
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export async function createProjectInFirestore(
  projectData: Omit<VastuProject, 'id'>
): Promise<string> {
  const id = sanitizeId('proj');
  const path = `projects/${id}`;
  const effectiveOwnerId = auth.currentUser?.uid || projectData.ownerId;

  const buildPayload = (stripPreviews: boolean) => ({
    ...stripUndefined({
      ownerId: effectiveOwnerId,
      name: (projectData.name?.trim() || 'Untitled Vastu Project').slice(0, 160),
      category: projectData.category || 'residential',
      propertyType: (projectData.propertyType?.trim() || 'Independent Residence').slice(0, 80),
      location: (projectData.location || '').slice(0, 160),
      clientName: (projectData.clientName || '').slice(0, 120),
      plotAreaSqFt: clampFinite(projectData.plotAreaSqFt, 0, 10_000_000, 0),
      builtUpAreaSqFt: clampFinite(projectData.builtUpAreaSqFt, 0, 10_000_000, 0),
      floorCount: clampFinite(projectData.floorCount, 1, 100, 1),
      northAngleDeg: clampFinite(projectData.northAngleDeg, -360, 360, 0),
      northConfirmed: Boolean(projectData.northConfirmed),
      vastuSchool: projectData.vastuSchool || 'traditional_vastu_shastra',
      status: projectData.status || 'in_review',
      siteData: projectData.siteData,
      buildingData: projectData.buildingData,
      landscapeData: projectData.landscapeData,
      floors: fitFloorsForFirestore(projectData.floors || [], stripPreviews),
      constraints: (projectData.constraints || []).filter((c) => typeof c === 'string').slice(0, 40),
      selectedRemedies: (projectData.selectedRemedies || []).slice(0, 60),
      colourSelections: projectData.colourSelections || {},
      analysisSummary: projectData.analysisSummary,
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'projects', id), buildPayload(false));
    return id;
  } catch (error) {
    // Only retry compactly for payload-size errors (not security rule permission denials)
    if (!isPermissionDeniedError(error)) {
      try {
        await setDoc(doc(db, 'projects', id), buildPayload(true));
        return id;
      } catch {
        // fall through to standard Firestore error handler
      }
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProjectInFirestore(
  projectId: string,
  updates: Partial<Omit<VastuProject, 'id' | 'ownerId' | 'createdAt'>>,
  wasFinalized = false
): Promise<void> {
  const path = `projects/${projectId}`;

  // Explicitly allowlist mutable fields matching firestore.rules affectedKeys().hasOnly(...)
  const buildClean = (stripPreviews: boolean) => ({
    ...stripUndefined({
      name:
        updates.name !== undefined
          ? (updates.name.trim() || 'Untitled Vastu Project').slice(0, 160)
          : undefined,
      category: updates.category,
      propertyType:
        updates.propertyType !== undefined
          ? (updates.propertyType.trim() || 'Independent Residence').slice(0, 80)
          : undefined,
      location: updates.location !== undefined ? updates.location.slice(0, 160) : undefined,
      clientName: updates.clientName !== undefined ? updates.clientName.slice(0, 120) : undefined,
      plotAreaSqFt:
        updates.plotAreaSqFt !== undefined
          ? clampFinite(updates.plotAreaSqFt, 0, 10_000_000, 0)
          : undefined,
      builtUpAreaSqFt:
        updates.builtUpAreaSqFt !== undefined
          ? clampFinite(updates.builtUpAreaSqFt, 0, 10_000_000, 0)
          : undefined,
      floorCount:
        updates.floorCount !== undefined
          ? clampFinite(updates.floorCount, 1, 100, 1)
          : undefined,
      northAngleDeg:
        updates.northAngleDeg !== undefined
          ? clampFinite(updates.northAngleDeg, -360, 360, 0)
          : undefined,
      northConfirmed:
        updates.northConfirmed !== undefined ? Boolean(updates.northConfirmed) : undefined,
      vastuSchool: updates.vastuSchool,
      status: updates.status,
      siteData: updates.siteData,
      buildingData: updates.buildingData,
      landscapeData: updates.landscapeData,
      floors:
        updates.floors !== undefined
          ? fitFloorsForFirestore(updates.floors, stripPreviews)
          : undefined,
      constraints:
        updates.constraints !== undefined
          ? updates.constraints.filter((c) => typeof c === 'string').slice(0, 40)
          : undefined,
      selectedRemedies:
        updates.selectedRemedies !== undefined ? updates.selectedRemedies.slice(0, 60) : undefined,
      colourSelections: updates.colourSelections,
      analysisSummary: updates.analysisSummary,
    }),
    updatedAt: serverTimestamp(),
  });

  try {
    // Firestore rules require reopening a finalized project in its own isolated status update first
    if (wasFinalized && updates.status === 'in_review') {
      await updateDoc(doc(db, 'projects', projectId), {
        status: 'in_review',
        updatedAt: serverTimestamp(),
      });
      const extraKeys = Object.keys(updates).filter(
        (k) => k !== 'status' && (updates as Record<string, unknown>)[k] !== undefined
      );
      if (extraKeys.length === 0) {
        return;
      }
    }
    await updateDoc(doc(db, 'projects', projectId), buildClean(false));
  } catch (error) {
    // Automatic compact retry stripping heavy previews/diagnostics for payload-size errors
    if (updates.floors !== undefined && !isPermissionDeniedError(error)) {
      try {
        await updateDoc(doc(db, 'projects', projectId), buildClean(true));
        return;
      } catch {
        // fall through to standard handler
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProjectInFirestore(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createRevisionSnapshot(
  project: VastuProject,
  label: string,
  summary: string,
  overallScore: number
): Promise<string> {
  const revId = sanitizeId('rev');
  const path = `projects/${project.id}/revisions/${revId}`;
  const effectiveOwnerId = auth.currentUser?.uid || project.ownerId;
  const payload = {
    ...stripUndefined({
      ownerId: effectiveOwnerId,
      projectId: project.id,
      label: (label.trim() || 'Architectural Checkpoint').slice(0, 140),
      summary: (summary || '').slice(0, 500),
      overallScore: Math.round(clampFinite(overallScore, 0, 100, 0)),
      northAngleDeg: clampFinite(project.northAngleDeg, -360, 360, 0),
      snapshot: {
        northAngleDeg: clampFinite(project.northAngleDeg, -360, 360, 0),
        vastuSchool: project.vastuSchool,
        floors: fitFloorsForFirestore(project.floors || [], true),
        siteData: project.siteData,
        buildingData: project.buildingData,
        constraints: (project.constraints || []).slice(0, 40),
        selectedRemedies: (project.selectedRemedies || []).slice(0, 60),
      },
    }),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', project.id, 'revisions', revId), payload);
    return revId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeProjectRevisions(
  projectId: string,
  ownerId: string,
  onData: (revisions: ProjectRevision[]) => void
): () => void {
  const path = `projects/${projectId}/revisions`;
  const q = query(
    collection(db, 'projects', projectId, 'revisions'),
    where('ownerId', '==', ownerId),
    where('projectId', '==', projectId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectRevision, 'id'>) }))
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => {
      if (isFirestoreOfflineError(error)) {
        console.warn('Firestore revisions listener temporarily offline.');
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveConsultantMessage(params: {
  ownerId: string;
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  actionsApplied?: string[];
}): Promise<string> {
  const msgId = sanitizeId('msg');
  const path = `projects/${params.projectId}/messages/${msgId}`;
  const effectiveOwnerId = auth.currentUser?.uid || params.ownerId;
  const payload = {
    ...stripUndefined({
      ownerId: effectiveOwnerId,
      projectId: params.projectId,
      role: params.role,
      content: (params.content.trim() || '...').slice(0, 12000),
      actionsApplied: (params.actionsApplied || []).filter((a) => typeof a === 'string').slice(0, 20),
    }),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'projects', params.projectId, 'messages', msgId), payload);
    return msgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeProjectMessages(
  projectId: string,
  ownerId: string,
  onData: (messages: ConsultantMessage[]) => void
): () => void {
  const path = `projects/${projectId}/messages`;
  const q = query(
    collection(db, 'projects', projectId, 'messages'),
    where('ownerId', '==', ownerId),
    where('projectId', '==', projectId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ConsultantMessage, 'id'>) }))
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return ta - tb;
        });
      onData(list);
    },
    (error) => {
      if (isFirestoreOfflineError(error)) {
        console.warn('Firestore messages listener temporarily offline.');
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// ============================================================================
// CLOUD CLIENT REVIEW PORTAL & PINNED PLAN COMMENTS
// ============================================================================

const LOCAL_REVIEWS_KEY = 'sthapati_local_shared_reviews_v1';
const LOCAL_COMMENTS_KEY = 'sthapati_local_shared_comments_v1';

function makeShareToken(): string {
  const randA = Math.random().toString(36).slice(2, 12);
  const randB = Math.random().toString(36).slice(2, 12);
  const raw = `shr_${Date.now().toString(36)}_${randA}${randB}`.replace(/[^a-zA-Z0-9_\-]/g, '');
  return raw.length >= 22 ? raw.slice(0, 64) : `${raw}0123456789abcdef`.slice(0, 32);
}

function readLocalReviews(): SharedReviewSnapshot[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_REVIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SharedReviewSnapshot[]) : [];
  } catch {
    return [];
  }
}

function writeLocalReviews(items: SharedReviewSnapshot[]): void {
  try {
    window.localStorage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // ignore storage quota
  }
}

function readLocalComments(shareToken: string): SharedReviewComment[] {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_COMMENTS_KEY}_${shareToken}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SharedReviewComment[]) : [];
  } catch {
    return [];
  }
}

function writeLocalComments(shareToken: string, items: SharedReviewComment[]): void {
  try {
    window.localStorage.setItem(`${LOCAL_COMMENTS_KEY}_${shareToken}`, JSON.stringify(items.slice(0, 120)));
  } catch {
    // ignore storage quota
  }
}

export async function createSharedReviewLink(
  snapshot: Omit<SharedReviewSnapshot, 'shareToken' | 'createdAt' | 'updatedAt'>
): Promise<SharedReviewSnapshot> {
  const shareToken = makeShareToken();
  const effectiveOwnerId = auth.currentUser?.uid || snapshot.ownerId || 'local';
  const cleanPayload = stripUndefined({
    shareToken,
    ownerId: effectiveOwnerId,
    projectId: snapshot.projectId,
    projectName: (snapshot.projectName || 'Vastu Project').slice(0, 160),
    propertyType: (snapshot.propertyType || 'Residence').slice(0, 80),
    location: (snapshot.location || '').slice(0, 160),
    clientName: (snapshot.clientName || 'Valued Client').slice(0, 120),
    firmName: (snapshot.firmName || 'Sthapati Architectural Vastu Studio').slice(0, 160),
    principalName: (snapshot.principalName || 'Principal Vastu Architect').slice(0, 120),
    status: snapshot.status || 'active',
    allowClientComments: Boolean(snapshot.allowClientComments),
    northAngleDeg: clampFinite(snapshot.northAngleDeg, -360, 360, 0),
    overallScore: Math.round(clampFinite(snapshot.overallScore, 0, 100, 75)),
    projectedScore: Math.round(clampFinite(snapshot.projectedScore, 0, 100, 88)),
    brahmasthanClearPct: Math.round(clampFinite(snapshot.brahmasthanClearPct, 0, 100, 100)),
    floors: (snapshot.floors || []).slice(0, 12),
    concernsSummary: (snapshot.concernsSummary || []).slice(0, 30),
  });

  if (!auth.currentUser) {
    const localSnap: SharedReviewSnapshot = {
      ...cleanPayload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const prev = readLocalReviews();
    writeLocalReviews([localSnap, ...prev.filter((r) => r.shareToken !== shareToken)]);
    return localSnap;
  }

  const path = `sharedReviews/${shareToken}`;
  try {
    await setDoc(doc(db, 'sharedReviews', shareToken), {
      ...cleanPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...cleanPayload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeArchitectSharedReviews(
  ownerId: string,
  projectId: string,
  onData: (reviews: SharedReviewSnapshot[]) => void
): () => void {
  if (!auth.currentUser) {
    onData(readLocalReviews().filter((r) => r.projectId === projectId));
    return () => undefined;
  }
  const path = 'sharedReviews';
  const q = query(
    collection(db, 'sharedReviews'),
    where('ownerId', '==', ownerId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SharedReviewSnapshot)
        .filter((r) => r.projectId === projectId)
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => {
      if (isFirestoreOfflineError(error)) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateSharedReviewStatus(
  shareToken: string,
  updates: { status?: 'active' | 'revoked'; allowClientComments?: boolean }
): Promise<void> {
  if (!auth.currentUser) {
    const next = readLocalReviews().map((r) =>
      r.shareToken === shareToken
        ? { ...r, ...updates, updatedAt: new Date().toISOString() }
        : r
    );
    writeLocalReviews(next);
    return;
  }
  const path = `sharedReviews/${shareToken}`;
  try {
    await updateDoc(doc(db, 'sharedReviews', shareToken), {
      ...stripUndefined(updates),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getSharedReviewByToken(
  shareToken: string
): Promise<SharedReviewSnapshot | null> {
  const localMatch = readLocalReviews().find((r) => r.shareToken === shareToken);
  try {
    const snap = await getDoc(doc(db, 'sharedReviews', shareToken));
    if (snap.exists()) {
      return snap.data() as SharedReviewSnapshot;
    }
    return localMatch || null;
  } catch (error) {
    if (localMatch) return localMatch;
    if (isPermissionDeniedError(error) || isFirestoreOfflineError(error)) {
      return null;
    }
    return null;
  }
}

export function subscribeSharedReviewComments(
  shareToken: string,
  onData: (comments: SharedReviewComment[]) => void
): () => void {
  const localInitial = readLocalComments(shareToken);
  const path = `sharedReviews/${shareToken}/comments`;
  const q = query(
    collection(db, 'sharedReviews', shareToken, 'comments'),
    where('shareToken', '==', shareToken),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SharedReviewComment, 'id'>),
        }))
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return ta - tb;
        });
      onData(list.length > 0 || auth.currentUser ? list : localInitial);
    },
    (error) => {
      if (localInitial.length > 0) {
        onData(localInitial);
        return;
      }
      if (isFirestoreOfflineError(error) || isPermissionDeniedError(error)) {
        onData([]);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addSharedReviewComment(params: {
  shareToken: string;
  authorName: string;
  authorRole: 'client' | 'architect';
  floorId: string;
  roomId?: string;
  roomName?: string;
  xPct: number;
  yPct: number;
  message: string;
}): Promise<SharedReviewComment> {
  const commentId = sanitizeId('pin');
  const cleanPayload = stripUndefined({
    shareToken: params.shareToken,
    authorName: (params.authorName.trim() || 'Client Reviewer').slice(0, 100),
    authorRole: params.authorRole,
    floorId: (params.floorId || 'floor_0').slice(0, 128),
    roomId: params.roomId ? params.roomId.slice(0, 128) : undefined,
    roomName: params.roomName ? params.roomName.slice(0, 120) : undefined,
    xPct: Number(clampFinite(params.xPct, 0, 100, 50).toFixed(2)),
    yPct: Number(clampFinite(params.yPct, 0, 100, 50).toFixed(2)),
    message: (params.message.trim() || 'Review note').slice(0, 2000),
    pinStatus: 'open' as const,
  });

  if (!auth.currentUser && readLocalReviews().some((r) => r.shareToken === params.shareToken)) {
    const localItem: SharedReviewComment = {
      id: commentId,
      ...cleanPayload,
      createdAt: new Date().toISOString(),
    };
    writeLocalComments(params.shareToken, [...readLocalComments(params.shareToken), localItem]);
    return localItem;
  }

  const path = `sharedReviews/${params.shareToken}/comments/${commentId}`;
  try {
    await setDoc(doc(db, 'sharedReviews', params.shareToken, 'comments', commentId), {
      ...cleanPayload,
      createdAt: serverTimestamp(),
    });
    return {
      id: commentId,
      ...cleanPayload,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSharedReviewCommentStatus(
  shareToken: string,
  commentId: string,
  pinStatus: 'open' | 'resolved'
): Promise<void> {
  if (!auth.currentUser) {
    const next = readLocalComments(shareToken).map((c) =>
      c.id === commentId ? { ...c, pinStatus } : c
    );
    writeLocalComments(shareToken, next);
    return;
  }
  const path = `sharedReviews/${shareToken}/comments/${commentId}`;
  try {
    await updateDoc(doc(db, 'sharedReviews', shareToken, 'comments', commentId), {
      pinStatus,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// OWNER-ISOLATED STUDIO LIBRARY (Custom Furniture & Reusable CAD Blocks)
// ============================================================================

const LOCAL_STUDIO_LIBRARY_KEY = 'sthapati_studio_library_v1';

function readLocalStudioLibrary(): StudioLibraryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STUDIO_LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudioLibraryItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStudioLibrary(items: StudioLibraryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STUDIO_LIBRARY_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeStudioLibrary(
  ownerId: string | undefined,
  onData: (items: StudioLibraryItem[]) => void
): () => void {
  const effectiveUid = auth.currentUser?.uid;
  if (!effectiveUid || !ownerId || ownerId !== effectiveUid) {
    onData(readLocalStudioLibrary());
    return () => undefined;
  }
  const path = `users/${effectiveUid}/studioLibrary`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', effectiveUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StudioLibraryItem, 'id'>),
        }))
        .sort((a, b) => {
          const ta = (a.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.updatedAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => {
      if (isFirestoreOfflineError(error) || isPermissionDeniedError(error)) {
        onData(readLocalStudioLibrary());
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveStudioLibraryItem(params: {
  id?: string;
  itemKind: 'furniture' | 'block';
  name: string;
  category: string;
  payload: StudioLibraryItem['payload'];
}): Promise<StudioLibraryItem> {
  const itemId = params.id ? params.id.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128) : sanitizeId(params.itemKind === 'furniture' ? 'furn' : 'blk');
  const effectiveUid = auth.currentUser?.uid;
  const cleanName = (params.name.trim() || 'Custom Studio Item').slice(0, 120);
  const cleanCategory = (params.category.trim() || 'custom').slice(0, 60);
  const cleanPayload = stripUndefined(params.payload);

  if (!effectiveUid) {
    const localItem: StudioLibraryItem = {
      id: itemId,
      ownerId: 'local',
      itemKind: params.itemKind,
      name: cleanName,
      category: cleanCategory,
      payload: cleanPayload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const prev = readLocalStudioLibrary();
    writeLocalStudioLibrary([localItem, ...prev.filter((i) => i.id !== itemId)]);
    return localItem;
  }

  const path = `users/${effectiveUid}/studioLibrary/${itemId}`;
  try {
    await setDoc(doc(db, 'users', effectiveUid, 'studioLibrary', itemId), {
      ownerId: effectiveUid,
      itemKind: params.itemKind,
      name: cleanName,
      category: cleanCategory,
      payload: cleanPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: itemId,
      ownerId: effectiveUid,
      itemKind: params.itemKind,
      name: cleanName,
      category: cleanCategory,
      payload: cleanPayload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      const localItem: StudioLibraryItem = {
        id: itemId,
        ownerId: effectiveUid,
        itemKind: params.itemKind,
        name: cleanName,
        category: cleanCategory,
        payload: cleanPayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const prev = readLocalStudioLibrary();
      writeLocalStudioLibrary([localItem, ...prev.filter((i) => i.id !== itemId)]);
      return localItem;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteStudioLibraryItem(itemId: string): Promise<void> {
  const effectiveUid = auth.currentUser?.uid;
  const prevLocal = readLocalStudioLibrary();
  writeLocalStudioLibrary(prevLocal.filter((i) => i.id !== itemId));
  if (!effectiveUid) return;
  const path = `users/${effectiveUid}/studioLibrary/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', effectiveUid, 'studioLibrary', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

