import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_DISPLAY_NAME,
  db,
  handleFirestoreError,
  isBootstrapAdminEmail,
  isFirestoreOfflineError,
  OperationType,
} from '../firebase';
import {
  computeUsageMetrics,
  getCurrentBillingCycle,
  LGPD_CURRENT_VERSION,
  MAX_AVATARS_PER_USER,
  PlanId,
  SAAS_PLANS,
  TRIAL_MAX_DAYS,
  UsageCategory,
} from './saasPlans';
import { sanitizeProductImageUrl } from './imageCompressor';
import {
  AccountType,
  AvatarConfig,
  AvatarModality,
  CatalogItem,
  ClientLeadRecord,
  SharedAvatarRecord,
} from '../types';

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'admin';
  accountType?: AccountType;
  planId: PlanId;
  monthlyTokenLimit: number;
  monthlyRequestLimit: number;
  promptTokens: number;
  outputTokens: number;
  audioTokens: number;
  hostingRequests: number;
  usageTokensTotal: number;
  activeUsageSeconds?: number;
  aiCostBrl?: number;
  hostingCostBrl?: number;
  estimatedCostBrl: number;
  billingCycle: string;
  lgpdAccepted?: boolean;
  lgpdVersion?: string;
  lgpdAcceptedAt?: unknown;
  trialStartedAt?: unknown;
  trialExpiresAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastActiveAt?: unknown;
}

export interface UsageEventDoc {
  id: string;
  userId: string;
  userEmail: string;
  category: UsageCategory;
  endpoint: string;
  promptTokens: number;
  outputTokens: number;
  audioTokens: number;
  hostingRequests: number;
  activeSeconds?: number;
  usageTokens: number;
  aiCostBrl?: number;
  hostingCostBrl?: number;
  estimatedCostBrl: number;
  createdAt?: unknown;
}

export interface UsageDeltaInput {
  category: UsageCategory;
  endpoint: string;
  promptTokens?: number;
  outputTokens?: number;
  audioTokens?: number;
  hostingRequests?: number;
  activeSeconds?: number;
}

export interface LocalGuestUsage {
  promptTokens: number;
  outputTokens: number;
  audioTokens: number;
  hostingRequests: number;
  activeUsageSeconds: number;
  usageTokensTotal: number;
  aiCostBrl: number;
  hostingCostBrl: number;
  estimatedCostBrl: number;
  billingCycle: string;
}

const GUEST_STORAGE_KEY = 'sofiatalk_guest_usage_v2';

export function loadGuestUsage(): LocalGuestUsage {
  const cycle = getCurrentBillingCycle();
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalGuestUsage>;
      if (parsed.billingCycle === cycle) {
        return {
          promptTokens: parsed.promptTokens ?? 0,
          outputTokens: parsed.outputTokens ?? 0,
          audioTokens: parsed.audioTokens ?? 0,
          hostingRequests: parsed.hostingRequests ?? 0,
          activeUsageSeconds: parsed.activeUsageSeconds ?? 0,
          usageTokensTotal: parsed.usageTokensTotal ?? 0,
          aiCostBrl: parsed.aiCostBrl ?? 0,
          hostingCostBrl: parsed.hostingCostBrl ?? 0,
          estimatedCostBrl: parsed.estimatedCostBrl ?? 0,
          billingCycle: cycle,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    promptTokens: 0,
    outputTokens: 0,
    audioTokens: 0,
    hostingRequests: 0,
    activeUsageSeconds: 0,
    usageTokensTotal: 0,
    aiCostBrl: 0,
    hostingCostBrl: 0,
    estimatedCostBrl: 0,
    billingCycle: cycle,
  };
}

export function recordGuestUsage(delta: UsageDeltaInput): LocalGuestUsage {
  const current = loadGuestUsage();
  const computed = computeUsageMetrics(delta);
  const next: LocalGuestUsage = {
    promptTokens: current.promptTokens + computed.promptTokens,
    outputTokens: current.outputTokens + computed.outputTokens,
    audioTokens: current.audioTokens + computed.audioTokens,
    hostingRequests: current.hostingRequests + computed.hostingRequests,
    activeUsageSeconds: current.activeUsageSeconds + computed.activeSeconds,
    usageTokensTotal: current.usageTokensTotal + computed.usageTokens,
    aiCostBrl: Number((current.aiCostBrl + computed.aiCostBrl).toFixed(6)),
    hostingCostBrl: Number((current.hostingCostBrl + computed.hostingCostBrl).toFixed(6)),
    estimatedCostBrl: Number((current.estimatedCostBrl + computed.estimatedCostBrl).toFixed(6)),
    billingCycle: current.billingCycle,
  };
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export async function checkUserIsAdmin(user: User): Promise<boolean> {
  if (user.emailVerified && isBootstrapAdminEmail(user.email)) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

function buildFallbackUserProfile(user: User): UserProfileDoc {
  const isBootstrapAdmin = Boolean(user.emailVerified && isBootstrapAdminEmail(user.email));
  const plan = isBootstrapAdmin ? SAAS_PLANS.business : SAAS_PLANS.free;
  const role: 'user' | 'admin' = isBootstrapAdmin ? 'admin' : 'user';
  const cleanEmail = (user.email ?? '').trim().toLowerCase();
  const displayName = isBootstrapAdmin
    ? (user.displayName?.trim() || ADMIN_DISPLAY_NAME).slice(0, 100)
    : (user.displayName?.trim() || cleanEmail.split('@')[0] || 'Usuário').slice(0, 100);
  const trialExpireDate = new Date(Date.now() + TRIAL_MAX_DAYS * 24 * 60 * 60 * 1000);

  return {
    uid: user.uid,
    email: cleanEmail,
    displayName,
    photoURL: user.photoURL && user.photoURL.length <= 512 ? user.photoURL : undefined,
    role,
    accountType: 'merchant',
    planId: plan.id,
    monthlyTokenLimit: plan.monthlyTokenLimit,
    monthlyRequestLimit: plan.monthlyRequestLimit,
    promptTokens: 0,
    outputTokens: 0,
    audioTokens: 0,
    hostingRequests: 0,
    usageTokensTotal: 0,
    activeUsageSeconds: 0,
    aiCostBrl: 0,
    hostingCostBrl: 0,
    estimatedCostBrl: 0,
    billingCycle: getCurrentBillingCycle(),
    lgpdAccepted: isBootstrapAdmin,
    lgpdVersion: LGPD_CURRENT_VERSION,
    trialExpiresAt: trialExpireDate.getTime(),
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const userRef = doc(db, 'users', user.uid);
  const isBootstrapAdmin = Boolean(user.emailVerified && isBootstrapAdminEmail(user.email));

  try {
    let existing;
    try {
      existing = await getDoc(userRef);
    } catch (firstErr) {
      if (isFirestoreOfflineError(firstErr)) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        existing = await getDoc(userRef);
      } else {
        throw firstErr;
      }
    }

    if (existing.exists()) {
      const data = existing.data() as UserProfileDoc;
      if (isBootstrapAdmin) {
        try {
          const adminRef = doc(db, 'admins', user.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            await setDoc(adminRef, {
              uid: user.uid,
              email: (user.email ?? '').toLowerCase(),
              grantedBy: user.uid,
              createdAt: serverTimestamp(),
            });
          }
          if (data.role !== 'admin') {
            await updateDoc(userRef, {
              role: 'admin',
              displayName: data.displayName || ADMIN_DISPLAY_NAME,
              updatedAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
            return { ...data, role: 'admin', displayName: data.displayName || ADMIN_DISPLAY_NAME };
          }
        } catch {
          // non-fatal
        }
      }
      return data;
    }

    const plan = isBootstrapAdmin ? SAAS_PLANS.business : SAAS_PLANS.free;
    const role: 'user' | 'admin' = isBootstrapAdmin ? 'admin' : 'user';
    const cleanEmail = (user.email ?? '').trim().toLowerCase();
    const displayName = isBootstrapAdmin
      ? (user.displayName?.trim() || ADMIN_DISPLAY_NAME).slice(0, 100)
      : (user.displayName?.trim() || cleanEmail.split('@')[0] || 'Usuário').slice(0, 100);

    const trialExpireDate = new Date(Date.now() + TRIAL_MAX_DAYS * 24 * 60 * 60 * 1000);

    const payload: Record<string, unknown> = {
      uid: user.uid,
      email: cleanEmail,
      displayName,
      role,
      accountType: 'merchant',
      planId: plan.id,
      monthlyTokenLimit: plan.monthlyTokenLimit,
      monthlyRequestLimit: plan.monthlyRequestLimit,
      promptTokens: 0,
      outputTokens: 0,
      audioTokens: 0,
      hostingRequests: 0,
      usageTokensTotal: 0,
      activeUsageSeconds: 0,
      aiCostBrl: 0,
      hostingCostBrl: 0,
      estimatedCostBrl: 0,
      billingCycle: getCurrentBillingCycle(),
      lgpdAccepted: isBootstrapAdmin,
      lgpdVersion: LGPD_CURRENT_VERSION,
      trialStartedAt: serverTimestamp(),
      trialExpiresAt: Timestamp.fromDate(trialExpireDate),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    };
    if (isBootstrapAdmin) {
      payload.lgpdAcceptedAt = serverTimestamp();
    }
    if (user.photoURL && user.photoURL.length <= 512) {
      payload.photoURL = user.photoURL;
    }

    await setDoc(userRef, payload);

    if (isBootstrapAdmin) {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: user.uid,
        email: cleanEmail,
        grantedBy: user.uid,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }

    return {
      ...(payload as unknown as UserProfileDoc),
      trialExpiresAt: trialExpireDate.getTime(),
    };
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      console.warn('Firestore temporariamente offline ao carregar perfil; mantendo sessão local até reconectar.');
      return buildFallbackUserProfile(user);
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function persistUsageToFirestore(user: User, delta: UsageDeltaInput): Promise<void> {
  const computed = computeUsageMetrics(delta);
  if (
    computed.usageTokens <= 0 &&
    computed.hostingRequests <= 0 &&
    computed.activeSeconds <= 0
  ) {
    return;
  }

  const userRef = doc(db, 'users', user.uid);
  const cleanEmail = (user.email ?? '').trim().toLowerCase();

  try {
    await updateDoc(userRef, {
      promptTokens: increment(computed.promptTokens),
      outputTokens: increment(computed.outputTokens),
      audioTokens: increment(computed.audioTokens),
      hostingRequests: increment(computed.hostingRequests),
      usageTokensTotal: increment(computed.usageTokens),
      activeUsageSeconds: increment(computed.activeSeconds),
      aiCostBrl: increment(computed.aiCostBrl),
      hostingCostBrl: increment(computed.hostingCostBrl),
      estimatedCostBrl: increment(computed.estimatedCostBrl),
      updatedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'usageEvents'), {
      userId: user.uid,
      userEmail: cleanEmail,
      category: delta.category,
      endpoint: delta.endpoint.slice(0, 120),
      promptTokens: computed.promptTokens,
      outputTokens: computed.outputTokens,
      audioTokens: computed.audioTokens,
      hostingRequests: computed.hostingRequests,
      activeSeconds: computed.activeSeconds,
      usageTokens: computed.usageTokens,
      aiCostBrl: computed.aiCostBrl,
      hostingCostBrl: computed.hostingCostBrl,
      estimatedCostBrl: computed.estimatedCostBrl,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function switchUserPlanWithLgpd(
  uid: string,
  planId: PlanId,
  lgpdAccepted: boolean
): Promise<void> {
  if (!lgpdAccepted) {
    throw new Error('É obrigatório aceitar o Termo LGPD para assinar ou ativar um pacote.');
  }
  const plan = SAAS_PLANS[planId];
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      planId: plan.id,
      monthlyTokenLimit: plan.monthlyTokenLimit,
      monthlyRequestLimit: plan.monthlyRequestLimit,
      lgpdAccepted: true,
      lgpdVersion: LGPD_CURRENT_VERSION,
      lgpdAcceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserAccountType(
  uid: string,
  accountType: AccountType
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      accountType,
      updatedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adminUpdateUserPlan(
  targetUid: string,
  planId: PlanId
): Promise<void> {
  const plan = SAAS_PLANS[planId];
  const userRef = doc(db, 'users', targetUid);
  try {
    await updateDoc(userRef, {
      planId: plan.id,
      monthlyTokenLimit: plan.monthlyTokenLimit,
      monthlyRequestLimit: plan.monthlyRequestLimit,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminResetUserCycle(targetUid: string): Promise<void> {
  const userRef = doc(db, 'users', targetUid);
  const newExpireDate = new Date(Date.now() + TRIAL_MAX_DAYS * 24 * 60 * 60 * 1000);
  try {
    await updateDoc(userRef, {
      promptTokens: 0,
      outputTokens: 0,
      audioTokens: 0,
      hostingRequests: 0,
      usageTokensTotal: 0,
      activeUsageSeconds: 0,
      aiCostBrl: 0,
      hostingCostBrl: 0,
      estimatedCostBrl: 0,
      billingCycle: getCurrentBillingCycle(),
      trialStartedAt: serverTimestamp(),
      trialExpiresAt: Timestamp.fromDate(newExpireDate),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function fetchAllUsersForAdmin(): Promise<UserProfileDoc[]> {
  try {
    const q = query(
      collection(db, 'users'),
      orderBy('usageTokensTotal', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfileDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function fetchRecentUsageEventsForAdmin(): Promise<UsageEventDoc[]> {
  try {
    const q = query(
      collection(db, 'usageEvents'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<UsageEventDoc, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'usageEvents');
  }
}

export async function fetchUserUsageEvents(uid: string): Promise<UsageEventDoc[]> {
  try {
    const q = query(
      collection(db, 'usageEvents'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<UsageEventDoc, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'usageEvents');
  }
}

/* ============================================================================
 * SHARED AVATARS (up to 10 per user) — Public read by ID for WhatsApp / Social
 * ============================================================================ */

function sanitizeAvatarConfigForFirestore(config: AvatarConfig): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(config)) {
    if (val === undefined) continue;
    if (key === 'companyLogoDataUrl') {
      if (
        typeof val === 'string' &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(val) &&
        val.length <= 65_000
      ) {
        clean[key] = val;
      }
      continue;
    }
    clean[key] = val;
  }
  return clean;
}

export async function fetchUserSharedAvatars(uid: string): Promise<SharedAvatarRecord[]> {
  try {
    const q = query(
      collection(db, 'avatars'),
      where('ownerId', '==', uid),
      limit(MAX_AVATARS_PER_USER + 2)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedAvatarRecord, 'id'>),
    }));
    return rows.sort((a, b) => {
      const aT = typeof (a.updatedAt as { toMillis?: () => number })?.toMillis === 'function'
        ? (a.updatedAt as { toMillis: () => number }).toMillis()
        : 0;
      const bT = typeof (b.updatedAt as { toMillis?: () => number })?.toMillis === 'function'
        ? (b.updatedAt as { toMillis: () => number }).toMillis()
        : 0;
      return bT - aT;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'avatars');
  }
}

export async function fetchPublicAvatarById(avatarId: string): Promise<SharedAvatarRecord | null> {
  if (!avatarId || !/^[A-Za-z0-9_-]{4,64}$/.test(avatarId)) return null;
  try {
    const snap = await getDoc(doc(db, 'avatars', avatarId));
    if (!snap.exists()) return null;
    return {
      id: snap.id,
      ...(snap.data() as Omit<SharedAvatarRecord, 'id'>),
    };
  } catch (err) {
    console.warn('Could not load shared avatar:', err);
    return null;
  }
}

export async function saveSharedAvatar(
  user: User,
  params: {
    id?: string;
    name: string;
    businessName: string;
    modality: AvatarModality;
    whatsappNumber: string;
    welcomeMessage: string;
    catalogItems: CatalogItem[];
    avatarConfig: AvatarConfig;
    isPublic: boolean;
  },
  existingCount: number
): Promise<SharedAvatarRecord> {
  const isUpdate = Boolean(params.id);
  if (!isUpdate && existingCount >= MAX_AVATARS_PER_USER) {
    throw new Error(`Limite de ${MAX_AVATARS_PER_USER} avatares por conta atingido. Exclua ou edite um avatar existente.`);
  }

  const cleanCatalog = (params.catalogItems || []).slice(0, 16).map((item, idx) => {
    const cleanImg = sanitizeProductImageUrl(item.imageUrl);
    return {
      id: (item.id || `item-${idx + 1}`).slice(0, 40),
      name: (item.name || '').trim().slice(0, 90),
      priceBrl: Math.max(0, Math.min(999_999, Number(item.priceBrl) || 0)),
      description: (item.description || '').trim().slice(0, 220),
      category: (item.category || 'Geral').trim().slice(0, 50),
      ...(cleanImg ? { imageUrl: cleanImg } : {}),
    };
  }).filter((i) => i.name.length > 0);

  const sanitizedConfig = sanitizeAvatarConfigForFirestore({
    ...params.avatarConfig,
    modality: params.modality,
    businessName: params.businessName.trim().slice(0, 90),
  });

  const payload = {
    ownerId: user.uid,
    ownerEmail: (user.email ?? '').trim().toLowerCase(),
    ownerName: (user.displayName?.trim() || 'Empreendedor').slice(0, 100),
    name: params.name.trim().slice(0, 80) || 'Meu Avatar',
    businessName: params.businessName.trim().slice(0, 90) || 'Minha Empresa',
    modality: params.modality,
    whatsappNumber: params.whatsappNumber.replace(/[^\d+]/g, '').slice(0, 24),
    welcomeMessage: params.welcomeMessage.trim().slice(0, 320),
    catalogItems: cleanCatalog,
    avatarConfig: sanitizedConfig,
    isPublic: params.isPublic,
    updatedAt: serverTimestamp(),
  };

  try {
    if (isUpdate && params.id) {
      const ref = doc(db, 'avatars', params.id);
      await updateDoc(ref, payload);
      return {
        id: params.id,
        ...(payload as unknown as Omit<SharedAvatarRecord, 'id' | 'shareViews'>),
        shareViews: 0,
      };
    }

    const docRef = await addDoc(collection(db, 'avatars'), {
      ...payload,
      shareViews: 0,
      createdAt: serverTimestamp(),
    });
    return {
      id: docRef.id,
      ...(payload as unknown as Omit<SharedAvatarRecord, 'id' | 'shareViews'>),
      shareViews: 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, params.id ? `avatars/${params.id}` : 'avatars');
  }
}

export async function deleteSharedAvatar(avatarId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'avatars', avatarId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `avatars/${avatarId}`);
  }
}

/* ============================================================================
 * CLIENT LEADS & KEY POINTS (Collected by avatars from clients)
 * ============================================================================ */

export async function createClientLead(lead: {
  avatarId: string;
  avatarName: string;
  ownerId: string;
  modality: AvatarModality;
  clientName: string;
  clientContact: string;
  selectedItems: string[];
  summary: string;
  keyPoints: string[];
  clientIntent: string;
  estimatedTicket: string;
  transcriptPreview: string;
}): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'leads'), {
      avatarId: lead.avatarId.slice(0, 64),
      avatarName: lead.avatarName.trim().slice(0, 80) || 'Avatar',
      ownerId: lead.ownerId.slice(0, 128),
      modality: lead.modality,
      clientName: lead.clientName.trim().slice(0, 100) || 'Cliente',
      clientContact: lead.clientContact.trim().slice(0, 80),
      selectedItems: lead.selectedItems.slice(0, 15).map((s) => s.slice(0, 100)),
      summary: lead.summary.trim().slice(0, 600),
      keyPoints: lead.keyPoints.slice(0, 10).map((k) => k.slice(0, 220)),
      clientIntent: lead.clientIntent.trim().slice(0, 120) || 'Atendimento',
      estimatedTicket: lead.estimatedTicket.trim().slice(0, 60) || 'A confirmar',
      transcriptPreview: lead.transcriptPreview.trim().slice(0, 1500),
      status: 'new',
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'leads');
  }
}

export async function fetchOwnerLeads(ownerUid: string): Promise<ClientLeadRecord[]> {
  try {
    const q = query(
      collection(db, 'leads'),
      where('ownerId', '==', ownerUid),
      limit(60)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ClientLeadRecord, 'id'>),
    }));
    return rows.sort((a, b) => {
      const aT = typeof (a.createdAt as { toMillis?: () => number })?.toMillis === 'function'
        ? (a.createdAt as { toMillis: () => number }).toMillis()
        : 0;
      const bT = typeof (b.createdAt as { toMillis?: () => number })?.toMillis === 'function'
        ? (b.createdAt as { toMillis: () => number }).toMillis()
        : 0;
      return bT - aT;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'leads');
  }
}

export async function updateLeadStatus(
  leadId: string,
  status: 'new' | 'contacted' | 'closed'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'leads', leadId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${leadId}`);
  }
}
