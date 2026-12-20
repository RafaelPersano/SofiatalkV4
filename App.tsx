import React, { useState, useRef, useCallback, useEffect, ReactElement } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AgentStatus,
  ApiUsageMetadata,
  TranscriptMessage,
  Sentiment,
  AvatarConfig,
  BrazilRegionId,
  BroadcastReport,
  NewsCategory,
  NewsImageItem,
  OrderDraft,
  OrderItem,
  OrderKanbanStatus,
  OrderRecord,
  PaymentMethod,
  SavedAvatarModel,
  SharedAvatarRecord,
  StudyMaterial,
} from './types';
import Face from './components/Face';
import LiveCityVideoBackdrop from './components/LiveCityVideoBackdrop';
import NewsImageMonitor from './components/NewsImageMonitor';
import TalkShowStage from './components/TalkShowStage';
import { encode, decode, decodeAudioData, float32ToPcm16Bytes } from './utils';
import {
  clearAudioLipSyncTimeline,
  getSynchronizedLipSyncSample,
  playStreamingGeminiVoice,
  registerAudioLipSyncBuffer,
  StreamVoiceHandle,
} from './utils/streamingAudioPlayer';

type SoloCameraShot = 'wide' | 'medium' | 'close' | 'intense' | 'angle';

const SOLO_CAMERA_LABELS: Record<SoloCameraShot, string> = {
  wide: 'Plano Bancada',
  medium: 'Plano Médio',
  close: 'Close Jornal',
  intense: 'Super Close · Clímax',
  angle: 'Corte Lateral · Câm 2',
};

function computeSoloAvatarFaceCenterY(cameraHeight: number): number {
  const stops = [
    { t: 0, y: 34, h: 308 },
    { t: 0.25, y: 24, h: 416 },
    { t: 0.5, y: 16, h: 510 },
    { t: 0.75, y: 12, h: 660 },
    { t: 1, y: 12, h: 1068 },
  ];
  const clamped = Math.max(0, Math.min(1, cameraHeight));
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (clamped >= stops[i].t && clamped <= stops[i + 1].t) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const localT = b.t > a.t ? (clamped - a.t) / (b.t - a.t) : 0;
  const vbY = a.y + (b.y - a.y) * localT;
  const vbH = a.h + (b.h - a.h) * localT;
  // Face center sits around SVG Y ≈ 194 across both male and female reporter rigs
  return Math.max(12, Math.min(42, ((194 - vbY) / vbH) * 100));
}

function getSoloCameraTransform(shot: SoloCameraShot, cameraHeight: number): React.CSSProperties {
  const faceY = computeSoloAvatarFaceCenterY(cameraHeight);
  const mediumOriginY = Math.min(48, faceY + 8.5);
  const closeOriginY = Math.min(42, faceY + 2.5);
  const intenseOriginY = Math.max(9.5, faceY - 0.8);

  switch (shot) {
    case 'medium':
      return {
        transformOrigin: `50% ${mediumOriginY.toFixed(1)}%`,
        transform: 'scale(1.24)',
      };
    case 'close':
      return {
        transformOrigin: `50% ${closeOriginY.toFixed(1)}%`,
        transform: 'scale(1.56)',
      };
    case 'intense':
      return {
        transformOrigin: `50% ${intenseOriginY.toFixed(1)}%`,
        transform: 'scale(1.90)',
      };
    case 'angle':
      return {
        transformOrigin: `46% ${closeOriginY.toFixed(1)}%`,
        transform: 'scale(1.42) translateX(-2.4%)',
      };
    case 'wide':
    default:
      return {
        transformOrigin: '50% 50%',
        transform: 'scale(1)',
      };
  }
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() =>
    loader().catch(async () => {
      await new Promise((r) => setTimeout(r, 350));
      return loader();
    })
  );
}

const LiveOrderCardOverlay = lazyWithRetry(() => import('./components/LiveOrderCardOverlay'));
const AvatarCustomizer = lazyWithRetry(() => import('./components/AvatarCustomizer'));
const StudyPanel = lazyWithRetry(() => import('./components/StudyPanel'));
const SaasAccountPanel = lazyWithRetry(() => import('./components/SaasAccountPanel'));
const ClientLeadDrawer = lazyWithRetry(() => import('./components/ClientLeadDrawer'));
const OrderKanbanBoard = lazyWithRetry(() => import('./components/OrderKanbanBoard'));
const ConsumerCartStatusView = lazyWithRetry(() => import('./components/ConsumerCartStatusView'));
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isBootstrapAdminEmail,
  isFirestoreOfflineError,
  OperationType,
} from './firebase';
import { evaluateTrialStatus, formatTokenCount, UsageCategory } from './utils/saasPlans';
import {
  BRAZIL_ONLY_REGIONS,
  US_ONLY_REGIONS,
  DEFAULT_TALK_SHOW_CONFIG,
  getModalityPreset,
  getRegionProfile,
  isBroadcastModality,
  NEWS_CATEGORY_OPTIONS,
} from './utils/avatarModalities';
import {
  computeNextSequenceNumber,
  createConsolidatedOrder,
  enrichOrderItemsWithCatalogPhotos,
  loadLocalOrders,
  OrderViewRole,
  subscribeOrdersForRole,
} from './utils/orderService';
import {
  checkUserIsAdmin,
  ensureUserProfile,
  fetchPublicAvatarById,
  loadGuestUsage,
  LocalGuestUsage,
  persistUsageToFirestore,
  recordGuestUsage,
  UsageDeltaInput,
  UserProfileDoc,
} from './utils/usageMeter';

const initialAvatarConfig: AvatarConfig = {
  gender: 'female',
  voice: 'Zephyr',
  skinColor: '#EAD3C1',
  hairColor: '#5D3A2A',
  irisColor: '#8D5524',
  shirtColor: '#8A9A8A',
  shirtSecondaryColor: '#F1F5F9',
  bodyType: 'sculptural',
  bustSize: 0.35,
  bustSeparation: 0.25,
  avatarHeight: 0.95,
  shoulderWidth: 0,
  bodyPose: 'relaxed',
  legPose: 'natural',
  bodyRotation: 0,
  hipRotation: 0,
  clothingStyle: 'blazer',
  bottomStyle: 'auto',
  footwearStyle: 'auto',
  clothingPattern: 'solid',
  clothingAccessory: 'necklace-gold',
  lipColor: '#D18E79',
  hairStyle: 'side-part',
  faceShape: 'delicate-oval',
  eyeShape: 'almond',
  eyebrowShape: 'arched',
  noseShape: 'delicate',
  earShape: 'natural',
  earSize: 'medium',
  earAngle: 0,
  earringStyle: 'none',
  jawDefinition: 0.25,
  mouthShape: 'smile',
  facialHairStyle: 'none',
  hasEyelashes: true,
  eyelashStyle: 'long',
  neckShadowOpacity: 0.48,
  faceShadingIntensity: 0.68,
  bodyShadowIntensity: 0.55,
  lightIntensity: 0.78,
  expressionLinesIntensity: 0.35,
  eyeLinesIntensity: 0.35,
  mouthLinesIntensity: 0.35,
  glabellaCreaseStyle: 'single',
  foreheadLinesIntensity: 0.35,
  lightDirection: 'left',
  cheekboneFullness: 0,
  chinSize: 0,
  mouthSize: 0,
  lipFullness: 0,
  nostrilWidth: 0,
  microExpressionsEnabled: true,
  microExpressionsIntensity: 0.65,
  handGesturesEnabled: true,
  handGesturesIntensity: 0.72,
  emotionalTone: 0.55,
  personalityMode: 'balanced',
  danceIntensity: 0.6,
  skinTexture: 'smooth',
  skinTextureIntensity: 0.6,
  beautyMarks: 'none',
  toothGap: 0,
};

function detectSentiment(rawText: string): Sentiment {
  const text = rawText.toLowerCase();
  if (/(haha|hehe|kkkk|rsrs|hihi)|\b(engraçad\w*|piada|divertid\w*|gargalh\w*|brincadeir\w*)\b/.test(text)) return Sentiment.HAPPY;
  if (/\b(não|nunca|errado|problema|pare|raiva|absurdo|péssimo)\b/.test(text)) return Sentiment.ANGRY;
  if (/\b(triste|infelizmente|sinto muito|desculpe|desculpa|pena|lamento)\b/.test(text)) return Sentiment.SAD;
  if (/\b(cuidado|perigo|medo|assustador|alerta)\b/.test(text)) return Sentiment.FEARFUL;
  if (text.includes('!') || /\b(uau|nossa|incrível|caramba|surpresa|nossa senhora|uauu)\b/.test(text)) return Sentiment.SURPRISED;
  if (text.includes('?') || /\b(como|qual|por que|será|talvez|dúvida|hmm|pensando)\b/.test(text)) return Sentiment.DOUBTFUL;
  if (/\b(ótimo|excelente|feliz|claro|sim|obrigad\w*|legal|maravilh\w*|alegria|olá|oi|bom dia|boa tarde|boa noite)\b/.test(text)) return Sentiment.HAPPY;
  return Sentiment.NEUTRAL;
}

function serializeStudyMaterialsForLive(materials: StudyMaterial[]) {
  return materials
    .filter((m) => m.active)
    .slice(0, 6)
    .map((m) => ({
      title: m.title,
      type: m.type,
      summary: m.summary,
      keyPoints: m.keyPoints,
      contentForTutor: m.contentForTutor,
      sources: m.sources,
    }));
}

function App(): ReactElement {
  const [status, setStatus] = useState<AgentStatus>(AgentStatus.IDLE);
  const [sentiment, setSentiment] = useState<Sentiment>(Sentiment.NEUTRAL);
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([]);
  const [partialTranscript, setPartialTranscript] = useState<TranscriptMessage | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [isStudyPanelOpen, setIsStudyPanelOpen] = useState(false);
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterial[]>([]);
  const [liveResearchQuery, setLiveResearchQuery] = useState<string | null>(null);
  const [liveResearchError, setLiveResearchError] = useState<string>('');
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(initialAvatarConfig);
  const [savedModels, setSavedModels] = useState<SavedAvatarModel[]>([]);
  const [activeModelName, setActiveModelName] = useState<string>('');
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [cameraMessage, setCameraMessage] = useState<string>('');
  const [textInput, setTextInput] = useState<string>('');
  const [cameraHeight, setCameraHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('avatarCameraHeightV2');
      if (saved !== null) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return 1;
  });
  const [isCameraMenuOpen, setIsCameraMenuOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isLeadDrawerOpen, setIsLeadDrawerOpen] = useState(false);
  const [isKanbanOpen, setIsKanbanOpen] = useState(false);
  const [kanbanInitialView, setKanbanInitialView] = useState<'kanban' | 'sequence'>('kanban');
  const [activeSharedAvatar, setActiveSharedAvatar] = useState<SharedAvatarRecord | null>(null);
  const [isClientLinkMode, setIsClientLinkMode] = useState(false);
  const [arrivedFromSocial, setArrivedFromSocial] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [activeRoleView, setActiveRoleView] = useState<OrderViewRole>('merchant');
  const [orders, setOrders] = useState<OrderRecord[]>(() => loadLocalOrders());
  const [liveOrderDraft, setLiveOrderDraft] = useState<OrderDraft | null>(null);
  const [latestConfirmedOrder, setLatestConfirmedOrder] = useState<OrderRecord | null>(null);
  const [isExtractingOrder, setIsExtractingOrder] = useState(false);
  const [guestUsage, setGuestUsage] = useState<LocalGuestUsage>(() => loadGuestUsage());

  const authUserRef = useRef<User | null>(null);
  const activeSharedAvatarRef = useRef<SharedAvatarRecord | null>(null);
  const arrivedFromSocialRef = useRef<boolean>(false);
  const ordersRef = useRef<OrderRecord[]>(orders);
  const liveOrderDraftRef = useRef<OrderDraft | null>(null);
  const userProfileRef = useRef<UserProfileDoc | null>(null);
  const sessionActiveTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActiveFlushMsRef = useRef<number>(0);
  const cameraMenuRef = useRef<HTMLDivElement | null>(null);
  const mouseTargetRef = useRef({ x: 0, y: 0 });
  const studyMaterialsRef = useRef<StudyMaterial[]>([]);
  const transcriptRef = useRef<TranscriptMessage[]>([]);
  const pendingStudyPromptRef = useRef<string | null>(null);
  const avatarConfigRef = useRef<AvatarConfig>(avatarConfig);
  const moodSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const isSessionReadyRef = useRef<boolean>(false);
  const isClosingIntentionallyRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(false);
  const isMicWiredRef = useRef<boolean>(false);

  const resumptionHandleRef = useRef<string | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const connectedAtRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speakingEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partialTranscriptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPartialTranscriptRef = useRef<TranscriptMessage | null>(null);

  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserNodeRef = useRef<AnalyserNode | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const currentInputTranscriptionRef = useRef<string>('');
  const currentOutputTranscriptionRef = useRef<string>('');
  const nextStartTimeRef = useRef<number>(0);
  const audioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const micBarRef = useRef<HTMLDivElement | null>(null);
  const micRingRef = useRef<HTMLSpanElement | null>(null);
  const lastMicVisualAtRef = useRef<number>(0);

  const updateMicVisuals = useCallback((level: number) => {
    const clamped = Math.max(0, Math.min(1, level));
    if (micBarRef.current) {
      micBarRef.current.style.width = `${Math.round(clamped * 100)}%`;
    }
    if (micRingRef.current) {
      const scale = isMutedRef.current ? 1 : 1 + clamped * 0.35;
      micRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
    }
  }, []);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const [broadcastReport, setBroadcastReport] = useState<BroadcastReport | null>(null);
  const [isBroadcastMenuOpen, setIsBroadcastMenuOpen] = useState(true);
  const [isLoadingBroadcast, setIsLoadingBroadcast] = useState(false);
  const [isPlayingBroadcast, setIsPlayingBroadcast] = useState(false);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const [soloAutoCameraEnabled, setSoloAutoCameraEnabled] = useState(true);
  const [soloCameraShot, setSoloCameraShot] = useState<SoloCameraShot>('wide');
  const [soloCameraTransition, setSoloCameraTransition] = useState<'cut' | 'push'>('push');
  const broadcastAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const broadcastAbortRef = useRef<AbortController | null>(null);
  const soloCameraShotRef = useRef<SoloCameraShot>('wide');
  const soloLastCutAtRef = useRef<number>(0);
  const soloCutCycleRef = useRef<number>(0);
  const soloIntensityEmaRef = useRef<number>(0.18);
  const soloFloatBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  useEffect(() => {
    avatarConfigRef.current = avatarConfig;
  }, [avatarConfig]);

  useEffect(() => {
    studyMaterialsRef.current = studyMaterials;
  }, [studyMaterials]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    activeSharedAvatarRef.current = activeSharedAvatar;
  }, [activeSharedAvatar]);

  useEffect(() => {
    arrivedFromSocialRef.current = arrivedFromSocial;
  }, [arrivedFromSocial]);

  const getActiveCatalogItems = useCallback(() => {
    const sharedAv = activeSharedAvatarRef.current;
    if (sharedAv?.catalogItems && sharedAv.catalogItems.length > 0) {
      return sharedAv.catalogItems;
    }
    const effModality = sharedAv?.modality ?? avatarConfigRef.current.modality ?? 'general';
    return getModalityPreset(effModality).defaultCatalog;
  }, []);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  useEffect(() => {
    liveOrderDraftRef.current = liveOrderDraft;
  }, [liveOrderDraft]);

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  // Synchronize default activeRoleView based on Admin / Merchant / Consumer context
  useEffect(() => {
    if (isAdminUser) {
      setActiveRoleView((prev) => (prev === 'admin' || prev === 'merchant' || prev === 'customer' ? prev : 'admin'));
      return;
    }
    if (isClientLinkMode && activeSharedAvatar && activeSharedAvatar.ownerId !== authUser?.uid) {
      setActiveRoleView('customer');
      return;
    }
    if (userProfile?.accountType === 'customer' || userProfile?.accountType === 'merchant') {
      setActiveRoleView(userProfile.accountType);
    }
  }, [isAdminUser, isClientLinkMode, activeSharedAvatar, authUser?.uid, userProfile?.accountType]);

  // Default Rafael Persano to Admin mode on first login
  useEffect(() => {
    if (isAdminUser) {
      setActiveRoleView('admin');
    }
  }, [isAdminUser]);

  // Real-time role-scoped Firestore subscription for Orders & Kanban Pipeline
  useEffect(() => {
    const unsub = subscribeOrdersForRole({
      role: activeRoleView,
      userUid: authUser?.uid ?? null,
      onOrders: (nextOrders) => {
        setOrders(nextOrders);
        setLatestConfirmedOrder((cur) => {
          if (!cur) return null;
          const updated = nextOrders.find((o) => o.id === cur.id);
          return updated ?? cur;
        });
      },
      onError: (err) => {
        console.warn('Orders subscription error:', err);
      },
    });
    return () => unsub();
  }, [activeRoleView, authUser?.uid]);

  // Load shared public avatar automatically when opened via WhatsApp / Social link (?avatar=<id>)
  // Also detect social-link entry (?src=social / utm_source) and direct order tracking links (?order=PED-...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedId = params.get('avatar');
    const srcParam = (params.get('src') || '').toLowerCase();
    const orderParam = params.get('order');

    const isSocialEntry =
      srcParam === 'social' ||
      Boolean(params.get('utm_source')) ||
      (Boolean(sharedId) && srcParam !== 'whatsapp');
    if (isSocialEntry) {
      setArrivedFromSocial(true);
    }

    if (orderParam) {
      setActiveRoleView('customer');
      setKanbanInitialView('sequence');
      setIsKanbanOpen(true);
    }

    if (!sharedId) return;
    let cancelled = false;
    fetchPublicAvatarById(sharedId).then((loaded) => {
      if (cancelled || !loaded) return;
      setActiveSharedAvatar(loaded);
      setIsClientLinkMode(true);
      setActiveModelName(loaded.name);
      setAvatarConfig((prev) => ({
        ...prev,
        ...loaded.avatarConfig,
        modality: loaded.modality,
        businessName: loaded.businessName,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Firebase Auth listener + live UserProfile subscription
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      setAuthUser(user);
      setAuthError('');

      if (!user) {
        setUserProfile(null);
        setIsAdminUser(false);
        setAuthLoading(false);
        return;
      }

      if (user.emailVerified && isBootstrapAdminEmail(user.email)) {
        setIsAdminUser(true);
      }

      let retriedCreateOnOnline = false;
      const attachProfileListener = () => {
        if (unsubProfile) unsubProfile();
        unsubProfile = onSnapshot(
          doc(db, 'users', user.uid),
          (snap) => {
            const fromCache = snap.metadata.fromCache;
            if (snap.exists()) {
              const data = snap.data() as UserProfileDoc;
              setUserProfile(data);
              setAuthError('');
              if (data.role === 'admin') {
                setIsAdminUser(true);
              }
            } else if (!fromCache && !retriedCreateOnOnline) {
              retriedCreateOnOnline = true;
              ensureUserProfile(user)
                .then((created) => {
                  setUserProfile(created);
                  setAuthError('');
                })
                .catch(() => {});
            }
          },
          (err) => {
            if (isFirestoreOfflineError(err)) return;
            try {
              handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
            } catch {
              // keep UI alive
            }
          }
        );
      };

      try {
        const [initialProfile, adminFlag] = await Promise.all([
          ensureUserProfile(user),
          checkUserIsAdmin(user),
        ]);
        setUserProfile(initialProfile);
        setIsAdminUser(adminFlag);
        attachProfileListener();
      } catch (err) {
        console.error('Failed to initialize user profile:', err);
        setAuthError('Não foi possível carregar o perfil da conta.');
        attachProfileListener();
      } finally {
        setAuthLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao entrar com Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Não foi possível concluir o login com Google. Tente novamente.');
      }
      setAuthLoading(false);
    }
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    setAuthError('');
    try {
      await signOut(auth);
    } catch {
      setAuthError('Erro ao sair da conta.');
    }
  }, []);

  const recordMeteredUsage = useCallback((delta: UsageDeltaInput) => {
    const activeUser = authUserRef.current;
    if (activeUser && activeUser.emailVerified) {
      persistUsageToFirestore(activeUser, delta).catch((err) => {
        console.warn('Could not persist usage event:', err);
      });
    } else {
      const next = recordGuestUsage(delta);
      setGuestUsage(next);
    }
  }, []);

  const handleApiUsageRecorded = useCallback(
    (category: UsageCategory, endpoint: string, usage?: ApiUsageMetadata) => {
      recordMeteredUsage({
        category,
        endpoint,
        promptTokens: usage?.promptTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        audioTokens: usage?.audioTokens ?? 0,
        hostingRequests: usage?.hostingRequests ?? 1,
      });
    },
    [recordMeteredUsage]
  );

  const persistConfirmedOrder = useCallback(
    async (payload: {
      customerName: string;
      customerPhone: string;
      deliveryAddress: string;
      deliveryDate?: string;
      deliveryWindow?: string;
      deliveryEstimate?: string;
      paymentMethod: PaymentMethod;
      paymentDetails: string;
      items: OrderItem[];
      totalBrl: number;
      notes: string;
      summary: string;
      source: 'voice_live' | 'drawer_form';
    }): Promise<OrderRecord> => {
      const sharedAv = activeSharedAvatarRef.current;
      const curCfg = avatarConfigRef.current;
      const curUser = authUserRef.current;
      const curProf = userProfileRef.current;
      const effModality = sharedAv?.modality ?? curCfg.modality ?? 'general';
      const modPreset = getModalityPreset(effModality);

      const merchantId = sharedAv?.ownerId ?? (curUser?.emailVerified ? curUser.uid : null);
      const merchantName =
        sharedAv?.ownerName ||
        curProf?.displayName ||
        curUser?.displayName ||
        'Lojista / Prestador';
      const avatarId = sharedAv?.id ?? 'local-workspace';
      const avatarName = sharedAv?.name || (curCfg.gender === 'male' ? 'Lucas' : 'Sofia');
      const businessName =
        sharedAv?.businessName || curCfg.businessName || modPreset.defaultBusinessName;
      const seqNum = computeNextSequenceNumber(ordersRef.current);
      const enrichedItems = enrichOrderItemsWithCatalogPhotos(payload.items, getActiveCatalogItems());

      const { order, persistedToCloud } = await createConsolidatedOrder({
        sequenceNumber: seqNum,
        merchantId,
        merchantName,
        avatarId,
        avatarName,
        businessName,
        modality: effModality,
        customerId: curUser?.uid ?? '',
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        deliveryAddress: payload.deliveryAddress,
        deliveryDate: payload.deliveryDate,
        deliveryWindow: payload.deliveryWindow,
        deliveryEstimate: payload.deliveryEstimate,
        paymentMethod: payload.paymentMethod,
        paymentDetails: payload.paymentDetails,
        items: enrichedItems,
        totalBrl: payload.totalBrl,
        notes: payload.notes,
        summary: payload.summary,
        source: payload.source,
      });

      setLiveOrderDraft(null);
      setLatestConfirmedOrder(order);
      if (!persistedToCloud) {
        setOrders((prev) => [...prev.filter((o) => o.id !== order.id), order]);
      }
      return order;
    },
    [getActiveCatalogItems]
  );

  const handleConfirmLiveDraft = useCallback(async () => {
    const draft = liveOrderDraftRef.current;
    if (!draft) return;
    await persistConfirmedOrder({
      customerName: draft.customerName || 'Cliente',
      customerPhone: draft.customerPhone || '',
      deliveryAddress: draft.deliveryAddress || 'Endereço a confirmar',
      deliveryDate: draft.deliveryDate || '',
      deliveryWindow: draft.deliveryWindow || '',
      deliveryEstimate: draft.deliveryEstimate || '',
      paymentMethod: draft.paymentMethod,
      paymentDetails: draft.paymentDetails || '',
      items: draft.items,
      totalBrl: draft.totalBrl,
      notes: draft.notes || '',
      summary: '',
      source: 'voice_live',
    });
  }, [persistConfirmedOrder]);

  const handleExtractOrderFromTranscript = useCallback(async () => {
    if (isExtractingOrder) return;
    setIsExtractingOrder(true);
    try {
      const sharedAv = activeSharedAvatarRef.current;
      const curCfg = avatarConfigRef.current;
      const effModality = sharedAv?.modality ?? curCfg.modality ?? 'general';
      const modPreset = getModalityPreset(effModality);
      const activeCatalog = getActiveCatalogItems();
      const lightweightCatalog = activeCatalog.map(({ imageUrl: _img, ...rest }) => rest);
      const res = await fetch('/api/extract-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modality: effModality,
          businessName: sharedAv?.businessName || curCfg.businessName || modPreset.defaultBusinessName,
          catalogItems: lightweightCatalog,
          transcript: transcriptRef.current.slice(-26),
          existingDraft: liveOrderDraftRef.current
            ? {
                ...liveOrderDraftRef.current,
                items: liveOrderDraftRef.current.items.map(({ imageUrl: _img, ...rest }) => rest),
              }
            : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.order) {
        throw new Error(data.error || 'Não foi possível extrair pedido da conversa.');
      }
      handleApiUsageRecorded('lead_keypoints', '/api/extract-order', data.usage as ApiUsageMetadata | undefined);
      const extracted = data.order as {
        customerName: string;
        customerPhone: string;
        deliveryAddress: string;
        deliveryDate?: string;
        deliveryWindow?: string;
        deliveryEstimate?: string;
        paymentMethod: PaymentMethod;
        paymentDetails: string;
        items: OrderItem[];
        totalBrl: number;
        notes: string;
        summary: string;
      };
      const enrichedExtractedItems = enrichOrderItemsWithCatalogPhotos(
        extracted.items || [],
        activeCatalog
      );
      if (enrichedExtractedItems.length > 0 && extracted.customerName && extracted.deliveryAddress) {
        await persistConfirmedOrder({
          ...extracted,
          items: enrichedExtractedItems,
          source: 'voice_live',
        });
      } else {
        setLiveOrderDraft({
          customerName: extracted.customerName || '',
          customerPhone: extracted.customerPhone || '',
          deliveryAddress: extracted.deliveryAddress || '',
          deliveryDate: extracted.deliveryDate || '',
          deliveryWindow: extracted.deliveryWindow || '',
          deliveryEstimate: extracted.deliveryEstimate || '',
          paymentMethod: extracted.paymentMethod || 'pending',
          paymentDetails: extracted.paymentDetails || '',
          items: enrichedExtractedItems,
          notes: extracted.notes || '',
          totalBrl: extracted.totalBrl || 0,
          updatedAtMs: Date.now(),
        });
      }
    } catch (err) {
      console.error('Error extracting order:', err);
    } finally {
      setIsExtractingOrder(false);
    }
  }, [getActiveCatalogItems, handleApiUsageRecorded, isExtractingOrder, persistConfirmedOrder]);

  const handleOrderMutatedLocally = useCallback(
    (
      orderId: string,
      nextStatus: OrderKanbanStatus | 'deleted',
      deliveryPatch?: {
        deliveryDate?: string;
        deliveryWindow?: string;
        deliveryEstimate?: string;
      }
    ) => {
      if (nextStatus === 'deleted') {
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
        setLatestConfirmedOrder((cur) => (cur?.id === orderId ? null : cur));
      } else {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  kanbanStatus: nextStatus,
                  ...(deliveryPatch ?? {}),
                }
              : o
          )
        );
        setLatestConfirmedOrder((cur) =>
          cur?.id === orderId
            ? {
                ...cur,
                kanbanStatus: nextStatus,
                ...(deliveryPatch ?? {}),
              }
            : cur
        );
      }
    },
    []
  );

  const handleCreateQuickOrder = useCallback(
    async (payload: {
      customerName: string;
      customerPhone: string;
      deliveryAddress: string;
      deliveryDate?: string;
      deliveryWindow?: string;
      deliveryEstimate?: string;
      paymentMethod: PaymentMethod;
      paymentDetails: string;
      itemName: string;
      quantity: number;
      unitPriceBrl: number;
      notes: string;
    }) => {
      await persistConfirmedOrder({
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        deliveryAddress: payload.deliveryAddress,
        deliveryDate: payload.deliveryDate,
        deliveryWindow: payload.deliveryWindow,
        deliveryEstimate: payload.deliveryEstimate,
        paymentMethod: payload.paymentMethod,
        paymentDetails: payload.paymentDetails,
        items: [
          {
            name: payload.itemName,
            quantity: payload.quantity,
            unitPriceBrl: payload.unitPriceBrl,
          },
        ],
        totalBrl: Number((payload.quantity * payload.unitPriceBrl).toFixed(2)),
        notes: payload.notes,
        summary: `${payload.quantity}x ${payload.itemName}`,
        source: 'drawer_form',
      });
    },
    [persistConfirmedOrder]
  );

  useEffect(() => {
    if (!liveResearchQuery) return;
    const guard = setTimeout(() => {
      setLiveResearchQuery(null);
      setLiveResearchError('A pesquisa demorou demais. Tente novamente ou use o painel Estudar.');
    }, 30_000);
    return () => clearTimeout(guard);
  }, [liveResearchQuery]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const x = (event.clientX / window.innerWidth) * 2 - 1;
      const y = (event.clientY / window.innerHeight) * 2 - 1;
      mouseTargetRef.current = { x, y };
    };
    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  useEffect(() => {
    const savedConfig = localStorage.getItem('avatarConfig');
    if (savedConfig) {
      try {
        const parsedConfig = JSON.parse(savedConfig);
        if (parsedConfig && typeof parsedConfig === 'object' && !Array.isArray(parsedConfig)) {
          setAvatarConfig(currentConfig => ({ ...currentConfig, ...parsedConfig }));
        }
      } catch (error) {
        console.error('Error parsing avatar config from localStorage:', error);
        localStorage.removeItem('avatarConfig');
      }
    }

    const storedModels = localStorage.getItem('savedAvatarModels');
    if (storedModels) {
      try {
        const parsedModels = JSON.parse(storedModels);
        if (Array.isArray(parsedModels)) {
          const validModels = parsedModels.filter(
            (m): m is SavedAvatarModel =>
              Boolean(
                m &&
                  typeof m === 'object' &&
                  typeof m.id === 'string' &&
                  typeof m.name === 'string' &&
                  m.config &&
                  typeof m.config === 'object'
              )
          );
          setSavedModels(validModels);
        }
      } catch (error) {
        console.error('Error parsing savedAvatarModels:', error);
        localStorage.removeItem('savedAvatarModels');
      }
    }

    const storedStudy = localStorage.getItem('studyMaterials');
    if (storedStudy) {
      try {
        const parsedStudy = JSON.parse(storedStudy);
        if (Array.isArray(parsedStudy)) {
          setStudyMaterials(parsedStudy);
        }
      } catch (error) {
        console.error('Error parsing studyMaterials:', error);
        localStorage.removeItem('studyMaterials');
      }
    }
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [transcript, partialTranscript]);

  const schedulePartialTranscript = useCallback((next: TranscriptMessage | null, immediate = false) => {
    pendingPartialTranscriptRef.current = next;
    if (immediate) {
      if (partialTranscriptTimerRef.current) {
        clearTimeout(partialTranscriptTimerRef.current);
        partialTranscriptTimerRef.current = null;
      }
      setPartialTranscript(next);
      return;
    }
    if (!partialTranscriptTimerRef.current) {
      partialTranscriptTimerRef.current = setTimeout(() => {
        partialTranscriptTimerRef.current = null;
        setPartialTranscript(pendingPartialTranscriptRef.current);
      }, 85);
    }
  }, []);

  const persistStudyMaterials = useCallback((next: StudyMaterial[]) => {
    const bounded = next.slice(0, 15);
    studyMaterialsRef.current = bounded;
    setStudyMaterials(bounded);
    try {
      localStorage.setItem('studyMaterials', JSON.stringify(bounded));
    } catch (err) {
      console.warn('Could not persist studyMaterials to localStorage:', err);
    }
    return bounded;
  }, []);

  const syncStudyContextToLive = useCallback((materials: StudyMaterial[], announceTitle?: string) => {
    if (!isSessionReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'updateStudyContext',
        studyMaterials: serializeStudyMaterialsForLive(materials),
        announceTitle,
      })
    );
  }, []);

  const syncEmotionalToneToLive = useCallback((tone: number) => {
    if (moodSyncTimerRef.current) {
      clearTimeout(moodSyncTimerRef.current);
    }
    moodSyncTimerRef.current = setTimeout(() => {
      moodSyncTimerRef.current = null;
      if (!isSessionReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
      wsRef.current.send(
        JSON.stringify({
          type: 'updateEmotionalTone',
          emotionalTone: tone,
        })
      );
    }, 250);
  }, []);

  const stopCamera = useCallback(() => {
    if (videoIntervalRef.current) {
      clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach(track => track.stop());
      videoStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
  }, []);

  const stopPlayback = useCallback(() => {
    if (speakingEndTimerRef.current) {
      clearTimeout(speakingEndTimerRef.current);
      speakingEndTimerRef.current = null;
    }
    audioSourcesRef.current.forEach(source => {
      try {
        source.onended = null;
        source.stop();
      } catch {
        // Ignore already stopped sources
      }
    });
    audioSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const clearConnectionTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const flushActiveSessionSeconds = useCallback(() => {
    if (lastActiveFlushMsRef.current <= 0) return;
    const now = Date.now();
    const elapsedSec = Math.floor((now - lastActiveFlushMsRef.current) / 1000);
    if (elapsedSec >= 3) {
      lastActiveFlushMsRef.current = now;
      recordMeteredUsage({
        category: 'hosting_request',
        endpoint: '/api/live#session-time',
        promptTokens: 0,
        outputTokens: 0,
        audioTokens: 0,
        hostingRequests: 0,
        activeSeconds: elapsedSec,
      });
    }
  }, [recordMeteredUsage]);

  const stopConversation = useCallback(async (keepError = false) => {
    if (sessionActiveTickRef.current) {
      clearInterval(sessionActiveTickRef.current);
      sessionActiveTickRef.current = null;
    }
    flushActiveSessionSeconds();
    lastActiveFlushMsRef.current = 0;

    isClosingIntentionallyRef.current = true;
    isSessionReadyRef.current = false;
    isMicWiredRef.current = false;
    pendingStudyPromptRef.current = null;
    resumptionHandleRef.current = null;
    reconnectAttemptsRef.current = 0;
    connectedAtRef.current = 0;

    clearConnectionTimers();
    stopCamera();
    stopPlayback();

    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.onmessage = null;
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }

    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.onaudioprocess = null;
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }

    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
      audioStreamRef.current = null;
    }

    if (inputAudioContextRef.current && inputAudioContextRef.current.state !== 'closed') {
      await inputAudioContextRef.current.close().catch(() => {});
    }
    inputAudioContextRef.current = null;

    if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
      await outputAudioContextRef.current.close().catch(() => {});
    }
    outputAudioContextRef.current = null;
    analyserNodeRef.current = null;

    currentInputTranscriptionRef.current = '';
    currentOutputTranscriptionRef.current = '';
    schedulePartialTranscript(null, true);
    setLiveResearchQuery(null);
    setIsReconnecting(false);
    updateMicVisuals(0);
    setSentiment(Sentiment.NEUTRAL);
    setIsMuted(false);

    if (!keepError) {
      setStatus(AgentStatus.IDLE);
    }
  }, [clearConnectionTimers, flushActiveSessionSeconds, schedulePartialTranscript, stopCamera, stopPlayback, updateMicVisuals]);

  useEffect(() => {
    return () => {
      if (moodSyncTimerRef.current) {
        clearTimeout(moodSyncTimerRef.current);
        moodSyncTimerRef.current = null;
      }
      if (partialTranscriptTimerRef.current) {
        clearTimeout(partialTranscriptTimerRef.current);
        partialTranscriptTimerRef.current = null;
      }
      stopConversation();
    };
  }, [stopConversation]);

  const scheduleAudioChunk = useCallback(async (base64Pcm: string) => {
    const audioCtx = outputAudioContextRef.current;
    const analyser = analyserNodeRef.current;
    if (!audioCtx || !analyser) return;

    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }

    const pcmBytes = decode(base64Pcm);
    if (pcmBytes.byteLength < 2) return;

    if (speakingEndTimerRef.current) {
      clearTimeout(speakingEndTimerRef.current);
      speakingEndTimerRef.current = null;
    }

    const audioBuffer = decodeAudioData(pcmBytes, audioCtx, 24000, 1);
    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(analyser);

    const now = audioCtx.currentTime;
    // Tight 35ms initial jitter buffer for crisp, low-latency first-word response without micro-gaps
    const startAt = nextStartTimeRef.current > now + 0.004 ? nextStartTimeRef.current : now + 0.035;
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    registerAudioLipSyncBuffer(analyser, audioBuffer, startAt, now);

    source.onended = () => {
      audioSourcesRef.current.delete(source);
      if (audioSourcesRef.current.size === 0) {
        speakingEndTimerRef.current = setTimeout(() => {
          speakingEndTimerRef.current = null;
          if (audioSourcesRef.current.size === 0) {
            nextStartTimeRef.current = 0;
            clearAudioLipSyncTimeline(analyser);
            if (isSessionReadyRef.current) {
              setStatus(AgentStatus.LISTENING);
            }
          }
        }, 170);
      }
    };

    audioSourcesRef.current.add(source);
    setStatus(prev => (prev === AgentStatus.SPEAKING ? prev : AgentStatus.SPEAKING));
    source.start(startAt);
  }, []);

  const wireMicrophoneCapture = useCallback(async () => {
    if (isMicWiredRef.current || !inputAudioContextRef.current || !audioStreamRef.current) return;
    const ctx = inputAudioContextRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    const source = ctx.createMediaStreamSource(audioStreamRef.current);
    // 1024 samples @ 16kHz (~64ms) cuts mic capture latency in half vs 2048 (~128ms)
    const bufferSize = ctx.sampleRate <= 24000 ? 1024 : 2048;
    const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
    scriptProcessorRef.current = processor;
    isMicWiredRef.current = true;

    processor.onaudioprocess = (audioEvent) => {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (!isSessionReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;

      const inputData = audioEvent.inputBuffer.getChannelData(0);

      if (isMutedRef.current) {
        updateMicVisuals(0);
        return;
      }

      // Compute microphone volume for visual feedback (DOM-ref throttled — zero React re-renders)
      const nowMs = performance.now();
      if (nowMs - lastMicVisualAtRef.current >= 75) {
        lastMicVisualAtRef.current = nowMs;
        let sum = 0;
        for (let i = 0; i < inputData.length; i += 2) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sum / (inputData.length / 2));
        updateMicVisuals(Math.min(1, rms * 8));
      }

      const pcmBytes = float32ToPcm16Bytes(inputData, ctx.sampleRate, 16000);
      try {
        wsRef.current.send(JSON.stringify({
          type: 'audio',
          data: encode(pcmBytes),
        }));
      } catch {
        // Socket may be transitioning during reconnect
      }
    };

    source.connect(processor);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
  }, [updateMicVisuals]);

  const openWebSocket = useCallback((isReconnect: boolean) => {
    if (isClosingIntentionallyRef.current) return;

    clearConnectionTimers();
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.onmessage = null;
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    isSessionReadyRef.current = false;
    if (isReconnect) {
      setIsReconnecting(true);
    }

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${wsProtocol}//${window.location.host}/api/live`);
    wsRef.current = ws;

    const connectGuardTimer = setTimeout(() => {
      if (wsRef.current === ws && !isSessionReadyRef.current && !isClosingIntentionallyRef.current) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }, 12_000);

    const scheduleClientReconnect = (reasonText?: string) => {
      clearTimeout(connectGuardTimer);
      if (isClosingIntentionallyRef.current) return;
      isSessionReadyRef.current = false;
      clearConnectionTimers();

      if (connectedAtRef.current > 0 && Date.now() - connectedAtRef.current > 15_000) {
        reconnectAttemptsRef.current = 0;
      }

      if (reconnectAttemptsRef.current < 6) {
        const attempt = reconnectAttemptsRef.current;
        reconnectAttemptsRef.current += 1;
        const delayMs = Math.min(8000, 800 * Math.pow(2, attempt));
        setIsReconnecting(true);
        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          if (!isClosingIntentionallyRef.current) {
            openWebSocket(true);
          }
        }, delayMs);
      } else {
        setIsReconnecting(false);
        setErrorMessage(
          reasonText
            ? `Conexão encerrada: ${reasonText}`
            : 'A conexão caiu várias vezes. Clique em Iniciar para reconectar.'
        );
        setStatus(AgentStatus.ERROR);
        stopConversation(true);
      }
    };

    ws.onopen = () => {
      if (isClosingIntentionallyRef.current || wsRef.current !== ws) {
        clearTimeout(connectGuardTimer);
        ws.close();
        return;
      }

      // Send keep-alive ping every 20s so reverse proxies never drop idle sessions
      heartbeatTimerRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // Ignore send error
          }
        }
      }, 20_000);

      const sharedAv = activeSharedAvatarRef.current;
      const curCfg = avatarConfigRef.current;
      const effModality = sharedAv?.modality ?? curCfg.modality ?? 'general';
      const modPreset = getModalityPreset(effModality);
      const lightweightCatalog = getActiveCatalogItems().map(({ imageUrl: _img, ...rest }) => rest);

      ws.send(JSON.stringify({
        type: 'init',
        voice: curCfg.voice,
        gender: curCfg.gender,
        personaName: sharedAv?.name || undefined,
        emotionalTone: curCfg.emotionalTone ?? 0.55,
        studyMaterials: serializeStudyMaterialsForLive(studyMaterialsRef.current),
        businessContext: {
          modality: effModality,
          businessName: sharedAv?.businessName || curCfg.businessName || modPreset.defaultBusinessName,
          welcomeMessage: sharedAv?.welcomeMessage || modPreset.defaultWelcomeMessage,
          catalogItems: lightweightCatalog,
          clientMode: Boolean(sharedAv),
          arrivedFromSocial: arrivedFromSocialRef.current,
          hasCustomerWhatsapp: Boolean(liveOrderDraftRef.current?.customerPhone?.trim()),
          newsCategory: curCfg.newsCategory ?? 'tecnologia',
          newsCustomTopic: curCfg.newsCustomTopic ?? '',
          regionId: curCfg.regionId ?? 'sp-paulista',
          speechLanguage: curCfg.speechLanguage ?? 'pt-BR',
        },
        isReconnect,
        resumptionHandle: isReconnect ? resumptionHandleRef.current ?? undefined : undefined,
        transcriptHistory: isReconnect ? transcriptRef.current.slice(-10) : undefined,
      }));
    };

    ws.onmessage = async (event) => {
      if (wsRef.current !== ws) return;
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        message?: string;
        reason?: string;
        status?: string;
        query?: string;
        handle?: string;
        retryable?: boolean;
        material?: StudyMaterial;
        draft?: OrderDraft;
        order?: {
          customerName: string;
          customerPhone: string;
          deliveryAddress: string;
          deliveryDate?: string;
          deliveryWindow?: string;
          deliveryEstimate?: string;
          paymentMethod: PaymentMethod;
          paymentDetails: string;
          items: OrderItem[];
          totalBrl: number;
          notes: string;
          summary: string;
        };
        category?: UsageCategory;
        endpoint?: string;
        promptTokens?: number;
        outputTokens?: number;
        audioTokens?: number;
        hostingRequests?: number;
      };
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'pong':
          break;

        case 'resumptionHandle': {
          if (msg.handle) {
            resumptionHandleRef.current = msg.handle;
          }
          break;
        }

        case 'reconnecting': {
          isSessionReadyRef.current = false;
          setIsReconnecting(true);
          break;
        }

        case 'ready': {
          clearTimeout(connectGuardTimer);
          isSessionReadyRef.current = true;
          connectedAtRef.current = Date.now();
          if (lastActiveFlushMsRef.current === 0) {
            lastActiveFlushMsRef.current = Date.now();
          }
          if (!sessionActiveTickRef.current) {
            sessionActiveTickRef.current = setInterval(() => {
              flushActiveSessionSeconds();
            }, 30_000);
          }
          setIsReconnecting(false);
          setErrorMessage('');
          if (audioSourcesRef.current.size === 0) {
            setStatus(AgentStatus.LISTENING);
          }

          await wireMicrophoneCapture();

          if (pendingStudyPromptRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
            const promptToSend = pendingStudyPromptRef.current;
            pendingStudyPromptRef.current = null;
            wsRef.current.send(JSON.stringify({ type: 'text', text: promptToSend }));
            setTranscript(prev => [...prev, { speaker: 'user', text: promptToSend }].slice(-20));
            setStatus(AgentStatus.THINKING);
          }
          break;
        }

        case 'audio': {
          if (msg.data) {
            await scheduleAudioChunk(msg.data);
          }
          break;
        }

        case 'inputTranscription': {
          if (msg.text) {
            currentInputTranscriptionRef.current += msg.text;
            schedulePartialTranscript({ speaker: 'user', text: currentInputTranscriptionRef.current });
          }
          break;
        }

        case 'outputTranscription': {
          if (msg.text) {
            currentOutputTranscriptionRef.current += msg.text;
            schedulePartialTranscript({ speaker: 'model', text: currentOutputTranscriptionRef.current });
            const nextSentiment = detectSentiment(currentOutputTranscriptionRef.current);
            setSentiment(prev => (prev === nextSentiment ? prev : nextSentiment));
          }
          break;
        }

        case 'researchStatus': {
          if (msg.status === 'searching') {
            setLiveResearchError('');
            setLiveResearchQuery(msg.query || 'fontes na internet');
            if (audioSourcesRef.current.size === 0) {
              setStatus(AgentStatus.THINKING);
            }
          } else if (msg.status === 'error') {
            setLiveResearchQuery(null);
            setLiveResearchError(msg.message || 'Não foi possível concluir a pesquisa agora.');
          } else {
            setLiveResearchQuery(null);
            setLiveResearchError('');
          }
          break;
        }

        case 'studyMaterialAdded': {
          setLiveResearchQuery(null);
          setLiveResearchError('');
          if (msg.material) {
            const added = msg.material;
            const next = [added, ...studyMaterialsRef.current.filter((m) => m.id !== added.id)];
            persistStudyMaterials(next);
            setIsStudyPanelOpen(true);
          }
          break;
        }

        case 'orderDraftUpdated': {
          if (msg.draft) {
            const incoming = msg.draft;
            const activeCatalog = getActiveCatalogItems();
            setLiveOrderDraft((prev) => {
              const rawItems =
                incoming.items && incoming.items.length > 0 ? incoming.items : prev?.items || [];
              return {
                customerName: incoming.customerName || prev?.customerName || '',
                customerPhone: incoming.customerPhone || prev?.customerPhone || '',
                deliveryAddress: incoming.deliveryAddress || prev?.deliveryAddress || '',
                deliveryDate: incoming.deliveryDate || prev?.deliveryDate || '',
                deliveryWindow: incoming.deliveryWindow || prev?.deliveryWindow || '',
                deliveryEstimate: incoming.deliveryEstimate || prev?.deliveryEstimate || '',
                paymentMethod:
                  incoming.paymentMethod && incoming.paymentMethod !== 'pending'
                    ? incoming.paymentMethod
                    : prev?.paymentMethod || 'pending',
                paymentDetails: incoming.paymentDetails || prev?.paymentDetails || '',
                items: enrichOrderItemsWithCatalogPhotos(rawItems, activeCatalog),
                notes: incoming.notes || prev?.notes || '',
                totalBrl: incoming.totalBrl > 0 ? incoming.totalBrl : prev?.totalBrl || 0,
                updatedAtMs: Date.now(),
              };
            });
          }
          break;
        }

        case 'orderConfirmed': {
          if (msg.order) {
            const prevDraft = liveOrderDraftRef.current;
            const ord = msg.order;
            const rawItems =
              ord.items && ord.items.length > 0 ? ord.items : prevDraft?.items || [];
            const enrichedItems = enrichOrderItemsWithCatalogPhotos(
              rawItems,
              getActiveCatalogItems()
            );
            persistConfirmedOrder({
              customerName: ord.customerName || prevDraft?.customerName || 'Cliente',
              customerPhone: ord.customerPhone || prevDraft?.customerPhone || '',
              deliveryAddress: ord.deliveryAddress || prevDraft?.deliveryAddress || 'Endereço a confirmar',
              deliveryDate: ord.deliveryDate || prevDraft?.deliveryDate || '',
              deliveryWindow: ord.deliveryWindow || prevDraft?.deliveryWindow || '',
              deliveryEstimate: ord.deliveryEstimate || prevDraft?.deliveryEstimate || '',
              paymentMethod:
                ord.paymentMethod && ord.paymentMethod !== 'pending'
                  ? ord.paymentMethod
                  : prevDraft?.paymentMethod || 'pending',
              paymentDetails: ord.paymentDetails || prevDraft?.paymentDetails || '',
              items: enrichedItems,
              totalBrl: ord.totalBrl > 0 ? ord.totalBrl : prevDraft?.totalBrl || 0,
              notes: ord.notes || prevDraft?.notes || '',
              summary: ord.summary || '',
              source: 'voice_live',
            }).catch((err) => {
              console.error('Failed to persist live confirmed order:', err);
            });
          }
          break;
        }

        case 'interactionStatus': {
          if (msg.status === 'IDLE' && audioSourcesRef.current.size === 0 && isSessionReadyRef.current) {
            setStatus(AgentStatus.LISTENING);
            setLiveResearchQuery(null);
          }
          break;
        }

        case 'interrupted': {
          stopPlayback();
          if (currentOutputTranscriptionRef.current) {
            const finalModelText = currentOutputTranscriptionRef.current;
            setTranscript(prev => [...prev, { speaker: 'model', text: finalModelText }]);
            currentOutputTranscriptionRef.current = '';
          }
          schedulePartialTranscript(null, true);
          setSentiment(Sentiment.NEUTRAL);
          if (isSessionReadyRef.current) {
            setStatus(AgentStatus.LISTENING);
          }
          break;
        }

        case 'turnComplete': {
          const userText = currentInputTranscriptionRef.current.trim();
          const modelText = currentOutputTranscriptionRef.current.trim();

          if (userText || modelText) {
            setTranscript(prev => {
              const next = [...prev];
              if (userText) next.push({ speaker: 'user', text: userText });
              if (modelText) next.push({ speaker: 'model', text: modelText });
              return next.slice(-20);
            });
          }
          currentInputTranscriptionRef.current = '';
          currentOutputTranscriptionRef.current = '';
          schedulePartialTranscript(null, true);

          if (audioSourcesRef.current.size === 0 && isSessionReadyRef.current) {
            setStatus(AgentStatus.LISTENING);
            setSentiment(Sentiment.NEUTRAL);
          }
          break;
        }

        case 'usage': {
          recordMeteredUsage({
            category: msg.category ?? 'live_voice',
            endpoint: msg.endpoint ?? '/api/live',
            promptTokens: msg.promptTokens ?? 0,
            outputTokens: msg.outputTokens ?? 0,
            audioTokens: msg.audioTokens ?? 0,
            hostingRequests: msg.hostingRequests ?? 1,
          });
          break;
        }

        case 'error': {
          setErrorMessage(msg.message || 'Erro na comunicação com o assistente.');
          setStatus(AgentStatus.ERROR);
          stopConversation(true);
          break;
        }

        case 'closed': {
          if (isClosingIntentionallyRef.current) break;
          if (msg.retryable !== false) {
            scheduleClientReconnect(msg.reason);
          } else {
            setErrorMessage(msg.reason ? `Conexão encerrada: ${msg.reason}` : 'A conexão de voz foi encerrada. Clique em Iniciar para reconectar.');
            setStatus(AgentStatus.ERROR);
            stopConversation(true);
          }
          break;
        }
      }
    };

    ws.onerror = () => {
      // onclose immediately follows onerror and handles seamless auto-reconnect
    };

    ws.onclose = () => {
      clearTimeout(connectGuardTimer);
      if (wsRef.current !== ws) return;
      clearConnectionTimers();
      if (!isClosingIntentionallyRef.current) {
        scheduleClientReconnect();
      }
    };
  }, [clearConnectionTimers, flushActiveSessionSeconds, persistConfirmedOrder, persistStudyMaterials, recordMeteredUsage, scheduleAudioChunk, stopConversation, stopPlayback, wireMicrophoneCapture]);

  const startConversation = useCallback(async (initialPrompt?: string) => {
    if (!navigator.onLine) {
      setErrorMessage('Você parece estar offline. Verifique sua conexão com a internet.');
      setStatus(AgentStatus.ERROR);
      return;
    }

    // Enforce real Trial limits (1.000 tokens / 1 hora / 3 dias) for non-admin free users
    if (userProfile && !isAdminUser && !isClientLinkMode) {
      const trial = evaluateTrialStatus({
        planId: userProfile.planId,
        role: userProfile.role,
        usageTokensTotal: userProfile.usageTokensTotal,
        monthlyTokenLimit: userProfile.monthlyTokenLimit,
        activeUsageSeconds: userProfile.activeUsageSeconds,
        createdAt: userProfile.createdAt,
        trialExpiresAt: userProfile.trialExpiresAt,
      });
      if (trial.isBlocked) {
        setErrorMessage(trial.blockReason);
        setStatus(AgentStatus.ERROR);
        setIsAccountOpen(true);
        return;
      }
    }

    // Create AudioContexts synchronously inside the user click gesture BEFORE any async await
    // so Chrome/Safari inside iframes never block or hang AudioContext.resume().
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const preInputCtx = new AudioContextCtor({ sampleRate: 16000 });
    const preOutputCtx = new AudioContextCtor({ sampleRate: 24000 });
    const resumeWithTimeout = (ctx: AudioContext) =>
      ctx.state === 'suspended'
        ? Promise.race([
            ctx.resume().catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ])
        : Promise.resolve();
    const resumePromise = Promise.all([
      resumeWithTimeout(preInputCtx),
      resumeWithTimeout(preOutputCtx),
    ]);

    await stopConversation();
    pendingStudyPromptRef.current = initialPrompt ?? null;
    isClosingIntentionallyRef.current = false;
    setErrorMessage('');
    setCameraMessage('');
    setLiveResearchQuery(null);
    setIsReconnecting(false);
    setSentiment(Sentiment.NEUTRAL);
    setPartialTranscript(null);
    setStatus(AgentStatus.CONNECTING);

    try {
      inputAudioContextRef.current = preInputCtx;
      outputAudioContextRef.current = preOutputCtx;

      await resumePromise;

      const analyser = preOutputCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.05;
      analyser.connect(preOutputCtx.destination);
      analyserNodeRef.current = analyser;

      // Request microphone with echo cancellation so the avatar doesn't hear itself
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      audioStreamRef.current = stream;

      openWebSocket(false);
    } catch (err) {
      console.error('Failed to start conversation:', err);
      let message = 'Não foi possível iniciar a conversa.';
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          message = 'Permissão de microfone negada. Libere o acesso ao microfone no navegador e tente novamente.';
        } else if (err.name === 'NotFoundError') {
          message = 'Nenhum microfone encontrado neste dispositivo.';
        } else {
          message = err.message || message;
        }
      }
      setErrorMessage(message);
      setStatus(AgentStatus.ERROR);
      stopConversation(true);
    }
  }, [isAdminUser, isClientLinkMode, openWebSocket, stopConversation, userProfile]);

  const toggleCamera = useCallback(async () => {
    if (isCameraOn) {
      stopCamera();
      setCameraMessage('');
      return;
    }

    setCameraMessage('');
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      videoStreamRef.current = videoStream;
      setIsCameraOn(true);

      if (videoRef.current) {
        videoRef.current.srcObject = videoStream;
        await videoRef.current.play().catch(() => {});
      }

      const canvas = document.createElement('canvas');
      videoIntervalRef.current = setInterval(() => {
        const videoEl = videoRef.current;
        if (!videoEl || videoEl.videoWidth === 0 || !isSessionReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) {
          return;
        }
        canvas.width = 320;
        canvas.height = Math.round((videoEl.videoHeight / videoEl.videoWidth) * 320) || 240;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          wsRef.current.send(JSON.stringify({ type: 'video', data: base64 }));
        }
      }, 1000);
    } catch (err) {
      console.warn('Camera unavailable:', err);
      setCameraMessage('Câmera indisponível ou sem permissão. A conversa continua apenas por voz.');
      stopCamera();
    }
  }, [isCameraOn, stopCamera]);

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !isSessionReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;

    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    setTranscript(prev => [...prev, { speaker: 'user', text: trimmed }].slice(-20));
    setTextInput('');
    setStatus(AgentStatus.THINKING);
  };

  const handleAddStudyMaterial = useCallback((material: StudyMaterial) => {
    const next = persistStudyMaterials([
      material,
      ...studyMaterialsRef.current.filter((m) => m.id !== material.id),
    ]);
    syncStudyContextToLive(next, material.title);
  }, [persistStudyMaterials, syncStudyContextToLive]);

  const handleToggleStudyMaterial = useCallback((id: string) => {
    const next = persistStudyMaterials(
      studyMaterialsRef.current.map((m) => (m.id === id ? { ...m, active: !m.active } : m))
    );
    syncStudyContextToLive(next);
  }, [persistStudyMaterials, syncStudyContextToLive]);

  const handleDeleteStudyMaterial = useCallback((id: string) => {
    const next = persistStudyMaterials(
      studyMaterialsRef.current.filter((m) => m.id !== id)
    );
    syncStudyContextToLive(next);
  }, [persistStudyMaterials, syncStudyContextToLive]);

  const handleStudyPrompt = useCallback((prompt: string, materialId?: string) => {
    // Ensure the clicked material is active in the avatar's study context
    if (materialId) {
      const target = studyMaterialsRef.current.find((m) => m.id === materialId);
      if (target && !target.active) {
        const next = persistStudyMaterials(
          studyMaterialsRef.current.map((m) => (m.id === materialId ? { ...m, active: true } : m))
        );
        syncStudyContextToLive(next);
      }
    }

    if (isSessionReadyRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text: prompt }));
      setTranscript(prev => [...prev, { speaker: 'user', text: prompt }].slice(-20));
      setStatus(AgentStatus.THINKING);
    } else {
      startConversation(prompt);
    }
  }, [persistStudyMaterials, startConversation, syncStudyContextToLive]);

  const handleSaveAvatarConfig = (newConfig: AvatarConfig) => {
    setAvatarConfig(newConfig);
    localStorage.setItem('avatarConfig', JSON.stringify(newConfig));
    syncEmotionalToneToLive(newConfig.emotionalTone ?? 0.55);
    setIsCustomizerOpen(false);
  };

  const handleSaveModel = (name: string, configToSave: AvatarConfig) => {
    const newModel: SavedAvatarModel = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      config: configToSave,
      createdAt: Date.now(),
    };
    setSavedModels(prev => {
      const updated = [newModel, ...prev.filter(m => m.name.toLowerCase() !== name.toLowerCase())];
      localStorage.setItem('savedAvatarModels', JSON.stringify(updated));
      return updated;
    });
    setActiveModelName(name);
  };

  const handleDeleteModel = (id: string) => {
    setSavedModels(prev => {
      const updated = prev.filter(m => m.id !== id);
      localStorage.setItem('savedAvatarModels', JSON.stringify(updated));
      return updated;
    });
  };

  const handleSelectSavedModel = (modelId: string) => {
    const found = savedModels.find(m => m.id === modelId);
    if (!found) return;
    setAvatarConfig(prev => {
      const next: AvatarConfig =
        prev.sceneMode === 'talk-show'
          ? {
              ...found.config,
              sceneMode: 'talk-show',
              chairStyle: prev.chairStyle,
              talkShowConfig: prev.talkShowConfig
                ? {
                    ...prev.talkShowConfig,
                    hostName: found.name,
                    hostPersonality: found.config.personalityMode ?? prev.talkShowConfig.hostPersonality,
                    hostPersonalityNote: found.config.personalityNote ?? prev.talkShowConfig.hostPersonalityNote,
                  }
                : undefined,
            }
          : found.config;
      localStorage.setItem('avatarConfig', JSON.stringify(next));
      return next;
    });
    setActiveModelName(found.name);
    syncEmotionalToneToLive(found.config.emotionalTone ?? 0.55);
  };

  const handleAnalyzeAvatarImage = async (base64Image: string, mimeType: string): Promise<AvatarConfig | null> => {
    try {
      const response = await fetch('/api/analyze-avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Image, mimeType }),
      });
      const data = await response.json();
      if (!response.ok || !data.config) {
        throw new Error(data.error || 'Erro ao analisar imagem.');
      }
      handleApiUsageRecorded('avatar_analyze', '/api/analyze-avatar', data.usage as ApiUsageMetadata | undefined);
      return data.config as AvatarConfig;
    } catch (error) {
      console.error('Erro ao analisar imagem do avatar:', error);
      return null;
    }
  };

  const handleStartStopClick = () => {
    if (status === AgentStatus.IDLE || status === AgentStatus.ERROR) {
      startConversation();
    } else {
      stopConversation();
    }
  };

  useEffect(() => {
    const handleOnline = () => {
      if (!isClosingIntentionallyRef.current && isReconnecting) {
        reconnectAttemptsRef.current = 0;
        openWebSocket(true);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isReconnecting, openWebSocket]);

  const isActive = status !== AgentStatus.IDLE && status !== AgentStatus.ERROR;
  const activeStudyMaterials = studyMaterials.filter((m) => m.active);
  const avatarDisplayName = activeModelName || (avatarConfig.gender === 'male' ? 'Lucas' : 'Sofia');

  const getStatusText = () => {
    if (isReconnecting) return 'Reconectando...';
    if (liveResearchQuery) return 'Pesquisando fontes...';
    switch (status) {
      case AgentStatus.IDLE: return activeStudyMaterials.length > 0 ? 'Pronto para estudar' : 'Pronto para conversar';
      case AgentStatus.CONNECTING: return 'Conectando...';
      case AgentStatus.PREPARING: return 'Preparando...';
      case AgentStatus.LISTENING: return isMuted ? 'Microfone mutado' : 'Ouvindo...';
      case AgentStatus.THINKING: return 'Pensando...';
      case AgentStatus.SPEAKING: return 'Falando...';
      case AgentStatus.ERROR: return 'Erro na conexão';
      default: return '';
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('avatarCameraHeightV2', String(cameraHeight));
    } catch {
      // ignore storage errors
    }
  }, [cameraHeight]);

  useEffect(() => {
    if (!isCameraMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (cameraMenuRef.current && !cameraMenuRef.current.contains(event.target as Node)) {
        setIsCameraMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [isCameraMenuOpen]);

  const cameraPresets = [
    { label: 'Rosto', value: 0 },
    { label: 'Busto', value: 0.25 },
    { label: 'Cintura', value: 0.5 },
    { label: 'Coxas', value: 0.75 },
    { label: 'Pés', value: 1 },
  ];

  const framingLabel =
    cameraHeight <= 0.12
      ? 'Rosto'
      : cameraHeight <= 0.37
        ? 'Busto'
        : cameraHeight <= 0.62
          ? 'Cintura'
          : cameraHeight <= 0.87
            ? 'Coxas'
            : 'Corpo Inteiro';

  const [broadcastNewsImages, setBroadcastNewsImages] = useState<NewsImageItem[]>([]);
  const [isLoadingBroadcastImages, setIsLoadingBroadcastImages] = useState(false);
  const [broadcastHandTrigger, setBroadcastHandTrigger] = useState(0);
  const [broadcastMicroTrigger, setBroadcastMicroTrigger] = useState(0);
  const broadcastImagesAbortRef = useRef<AbortController | null>(null);
  const broadcastStreamRef = useRef<StreamVoiceHandle | null>(null);

  const fetchBroadcastNewsImages = useCallback(async (query: string, urls: string[] = []) => {
    if (!query.trim()) return;
    if (broadcastImagesAbortRef.current) {
      broadcastImagesAbortRef.current.abort();
    }
    const ctrl = new AbortController();
    broadcastImagesAbortRef.current = ctrl;
    setIsLoadingBroadcastImages(true);
    try {
      const res = await fetch('/api/news/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({ query, urls: urls.slice(0, 3) }),
      });
      const data = await res.json();
      if (!ctrl.signal.aborted && res.ok && Array.isArray(data.images)) {
        setBroadcastNewsImages(data.images);
      }
    } catch {
      // ignore transient image search errors
    } finally {
      if (!ctrl.signal.aborted) {
        setIsLoadingBroadcastImages(false);
      }
    }
  }, []);

  // Automatically load contextual news photos strictly matching the active report headline or user custom topic
  useEffect(() => {
    const broadcastOn = isBroadcastModality(avatarConfig.modality);
    const imagesOn = avatarConfig.newsImagesEnabled !== false;
    if (!broadcastOn || !imagesOn) {
      if (broadcastImagesAbortRef.current) broadcastImagesAbortRef.current.abort();
      setIsLoadingBroadcastImages(false);
      setBroadcastNewsImages([]);
      return;
    }
    const q = broadcastReport?.headline?.trim() || avatarConfig.newsCustomTopic?.trim() || '';
    if (!q) {
      setBroadcastNewsImages([]);
      return;
    }
    const urls = broadcastReport?.sources?.map((s) => s.url) ?? [];
    void fetchBroadcastNewsImages(q, urls);
  }, [
    avatarConfig.modality,
    avatarConfig.newsCustomTopic,
    avatarConfig.newsImagesEnabled,
    broadcastReport?.headline,
    broadcastReport?.sources,
    fetchBroadcastNewsImages,
  ]);

  // Keep Reporter / Sports Commentator gesticulating vividly throughout live broadcasts
  useEffect(() => {
    if (!isPlayingBroadcast) return;
    setBroadcastHandTrigger((n) => n + 1);
    setBroadcastMicroTrigger((n) => n + 1);
    const id = setInterval(() => {
      setBroadcastHandTrigger((n) => n + 1);
      setBroadcastMicroTrigger((n) => n + 1);
    }, 1850);
    return () => clearInterval(id);
  }, [isPlayingBroadcast]);

  const stopBroadcastPlayback = useCallback(() => {
    if (broadcastAbortRef.current) {
      broadcastAbortRef.current.abort();
      broadcastAbortRef.current = null;
    }
    if (broadcastStreamRef.current) {
      try {
        broadcastStreamRef.current.stop();
      } catch {
        // already stopped
      }
      broadcastStreamRef.current = null;
    }
    if (broadcastAudioSourceRef.current) {
      try {
        broadcastAudioSourceRef.current.onended = null;
        broadcastAudioSourceRef.current.stop();
        broadcastAudioSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      broadcastAudioSourceRef.current = null;
    }
    clearAudioLipSyncTimeline(analyserNodeRef.current);
    setIsLoadingBroadcast(false);
    setIsPlayingBroadcast(false);
    setStatus((prev) => (prev === AgentStatus.SPEAKING ? AgentStatus.IDLE : prev));
  }, []);

  const handleRunBroadcastReport = useCallback(
    async (overrideCategory?: NewsCategory) => {
      stopBroadcastPlayback();
      setBroadcastError(null);
      setIsLoadingBroadcast(true);

      const curCfg = avatarConfigRef.current;
      const modality =
        curCfg.modality === 'sports-commentator'
          ? 'sports-commentator'
          : curCfg.modality === 'reporter-america'
            ? 'reporter-america'
            : 'reporter';
      const chosenCategory = overrideCategory ?? curCfg.newsCategory ?? 'tecnologia';
      if (overrideCategory && overrideCategory !== curCfg.newsCategory) {
        setAvatarConfig((prev) => ({ ...prev, newsCategory: overrideCategory }));
      }

      // Synchronously create/resume Web Audio graph inside user gesture for lip-sync
      try {
        if (!outputAudioContextRef.current || outputAudioContextRef.current.state === 'closed') {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const outCtx = new AudioCtx();
          outputAudioContextRef.current = outCtx;
          const analyser = outCtx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.05;
          analyser.connect(outCtx.destination);
          analyserNodeRef.current = analyser;
        }
        if (outputAudioContextRef.current.state === 'suspended') {
          await Promise.race([
            outputAudioContextRef.current.resume(),
            new Promise((r) => setTimeout(r, 1200)),
          ]);
        }
      } catch {
        // ignore audio init error; text report will still display
      }

      const ctrl = new AbortController();
      broadcastAbortRef.current = ctrl;

      try {
        const res = await fetch('/api/broadcast/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            modality,
            category: chosenCategory,
            customTopic: curCfg.newsCustomTopic ?? '',
            personaName: curCfg.gender === 'male' ? 'Lucas' : 'Sofia',
            isMale: curCfg.gender === 'male',
            regionId: curCfg.regionId ?? 'sp-paulista',
            speechLanguage: curCfg.speechLanguage ?? 'pt-BR',
            useTrendingExpressions: curCfg.useTrendingExpressions !== false,
            voice: curCfg.voice,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.report) {
          throw new Error(data.error || 'Não foi possível gerar a reportagem agora.');
        }
        if (ctrl.signal.aborted) return;

        const report: BroadcastReport = data.report;
        setBroadcastReport(report);
        if (report.sentiment && Object.values(Sentiment).includes(report.sentiment)) {
          setSentiment(report.sentiment);
        }

        setIsLoadingBroadcast(false);

        if (outputAudioContextRef.current && analyserNodeRef.current) {
          const outCtx = outputAudioContextRef.current;
          const analyser = analyserNodeRef.current;
          setIsPlayingBroadcast(true);

          if (typeof data.audioBase64 === 'string' && data.audioBase64.length > 200) {
            if (outCtx.state === 'suspended') {
              await Promise.race([
                outCtx.resume().catch(() => {}),
                new Promise((r) => setTimeout(r, 600)),
              ]);
            }
            const bin = atob(data.audioBase64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const decoded = await outCtx.decodeAudioData(bytes.buffer.slice(0));
            if (!ctrl.signal.aborted) {
              await new Promise<void>((resolve) => {
                const src = outCtx.createBufferSource();
                src.buffer = decoded;
                src.connect(analyser);
                broadcastAudioSourceRef.current = src;
                clearAudioLipSyncTimeline(analyser);
                const now = outCtx.currentTime;
                const startAt = now + 0.01;
                registerAudioLipSyncBuffer(analyser, decoded, startAt, now);
                setStatus(AgentStatus.SPEAKING);

                let done = false;
                const finish = () => {
                  if (done) return;
                  done = true;
                  clearTimeout(safetyTimer);
                  ctrl.signal.removeEventListener('abort', onAbort);
                  if (broadcastAudioSourceRef.current === src) {
                    broadcastAudioSourceRef.current = null;
                  }
                  clearAudioLipSyncTimeline(analyser);
                  resolve();
                };
                const onAbort = () => {
                  try {
                    src.onended = null;
                    src.stop();
                    src.disconnect();
                  } catch {
                    // ignore
                  }
                  finish();
                };
                ctrl.signal.addEventListener('abort', onAbort, { once: true });
                const safetyTimer = setTimeout(finish, Math.max(1500, Math.ceil(decoded.duration * 1000) + 1500));
                src.onended = finish;
                src.start(startAt);
              });
            }
          } else {
            const regionProf = getRegionProfile(curCfg.regionId ?? 'sp-paulista');
            const chosenLang = curCfg.speechLanguage ?? 'pt-BR';
            const broadcastStyle =
              chosenLang === 'en-US'
                ? modality === 'sports-commentator'
                  ? `Vibrant, sharp live TV sports commentator. ${regionProf.englishAccentCue || regionProf.accentCue}`
                  : `Crisp, charismatic live TV anchor and correspondent. ${regionProf.englishAccentCue || regionProf.accentCue}`
                : modality === 'sports-commentator'
                  ? `Comentarista esportivo vibrante, técnico e carismático. ${regionProf.accentCue}`
                  : `Âncora e repórter de telejornal claro, dinâmico e profissional. ${regionProf.accentCue}`;

            const streamHandle = playStreamingGeminiVoice({
              text: report.script,
              voice: curCfg.voice,
              style: broadcastStyle,
              language: chosenLang,
              audioCtx: outCtx,
              analyser,
              signal: ctrl.signal,
              onAudioStart: () => {
                if (!ctrl.signal.aborted) {
                  setIsPlayingBroadcast(true);
                  setStatus(AgentStatus.SPEAKING);
                }
              },
            });
            broadcastStreamRef.current = streamHandle;
            await streamHandle.finished;
            if (broadcastStreamRef.current === streamHandle) {
              broadcastStreamRef.current = null;
            }
          }
          if (!ctrl.signal.aborted) {
            setIsPlayingBroadcast(false);
            setStatus(AgentStatus.IDLE);
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setIsLoadingBroadcast(false);
        setIsPlayingBroadcast(false);
        setBroadcastError(err instanceof Error ? err.message : 'Erro ao apresentar reportagem.');
      }
    },
    [stopBroadcastPlayback]
  );

  const isTalkShowScene = avatarConfig.sceneMode === 'talk-show';
  const isBroadcastMode = isBroadcastModality(avatarConfig.modality);
  const broadcastNewsImagesOn = avatarConfig.newsImagesEnabled !== false;

  // Automatic Multi-Camera TV Director for Solo Reporter / Sports Commentator:
  // Reacts in real time to vocal intensity peaks & dramatic moments with crisp broadcast cuts and intense facial close-ups
  useEffect(() => {
    const soloSpeaking = isPlayingBroadcast || status === AgentStatus.SPEAKING;
    if (!isBroadcastMode || isTalkShowScene || !soloAutoCameraEnabled) {
      soloCameraShotRef.current = 'wide';
      setSoloCameraShot('wide');
      setSoloCameraTransition('push');
      return;
    }

    if (!soloSpeaking) {
      const settleTimer = setTimeout(() => {
        soloCameraShotRef.current = 'wide';
        setSoloCameraShot('wide');
        setSoloCameraTransition('push');
      }, 850);
      return () => clearTimeout(settleTimer);
    }

    // Immediate broadcast opening cut when the solo reporter starts speaking
    const applyShot = (next: SoloCameraShot, transition: 'cut' | 'push', nowMs: number) => {
      if (soloCameraShotRef.current === next) return;
      soloCameraShotRef.current = next;
      soloLastCutAtRef.current = nowMs;
      setSoloCameraTransition(transition);
      setSoloCameraShot(next);
      if (next === 'intense' || next === 'close') {
        setBroadcastMicroTrigger((n) => n + 1);
      }
    };

    const startNow = performance.now();
    soloIntensityEmaRef.current = 0.22;
    soloCutCycleRef.current = 0;
    const openTimer = setTimeout(() => {
      applyShot('medium', 'push', performance.now());
    }, 380);

    const activeScript = `${broadcastReport?.headline ?? ''} ${broadcastReport?.script ?? ''}`;
    const hasHighDramaText =
      /[!]{1,}|urgente|atenção|bomba|gol|escalação|decisão|polêmica|históric|chocante|virada/i.test(
        activeScript
      ) ||
      sentiment === Sentiment.SURPRISED ||
      sentiment === Sentiment.ANGRY;

    const pollId = setInterval(() => {
      const now = performance.now();
      const analyser = analyserNodeRef.current;
      const outCtx = outputAudioContextRef.current;

      let instantIntensity = 0;
      let onset = 0;
      const syncSample = getSynchronizedLipSyncSample(analyser, outCtx);
      if (syncSample && syncSample.active) {
        instantIntensity = syncSample.intensity;
        onset = syncSample.onset;
      } else if (analyser && outCtx && outCtx.state !== 'closed') {
        if (!soloFloatBufRef.current || soloFloatBufRef.current.length !== analyser.fftSize) {
          soloFloatBufRef.current = new Float32Array(analyser.fftSize);
        }
        analyser.getFloatTimeDomainData(soloFloatBufRef.current);
        let sumSq = 0;
        const buf = soloFloatBufRef.current;
        for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
        const rms = Math.sqrt(sumSq / buf.length);
        instantIntensity = Math.max(0, Math.min(1, rms * 5.2));
      }

      const prevEma = soloIntensityEmaRef.current;
      soloIntensityEmaRef.current = prevEma * 0.84 + instantIntensity * 0.16;
      const surge = instantIntensity - prevEma;
      const sinceLastCut = now - soloLastCutAtRef.current;
      const curShot = soloCameraShotRef.current;

      const isHighIntensityMoment =
        instantIntensity >= (hasHighDramaText ? 0.62 : 0.68) ||
        (surge >= 0.24 && instantIntensity >= 0.50) ||
        (onset >= 0.62 && instantIntensity >= 0.52);

      // 1. Reactive high-intensity cut/push-in directly onto the reporter's face
      if (isHighIntensityMoment && sinceLastCut >= 1550) {
        if (curShot === 'close' || curShot === 'medium') {
          applyShot('intense', 'push', now);
        } else if (curShot === 'intense' && sinceLastCut >= 2800) {
          // Dramatic angle cut after holding super close
          applyShot('angle', 'cut', now);
        } else if (curShot !== 'intense') {
          applyShot(hasHighDramaText ? 'intense' : 'close', 'cut', now);
        }
        return;
      }

      // 2. Release super-close cleanly after intensity subsides so framing stays dynamic
      if (curShot === 'intense' && sinceLastCut >= 2700 && instantIntensity < 0.44) {
        applyShot(soloCutCycleRef.current % 2 === 0 ? 'angle' : 'medium', 'cut', now);
        soloCutCycleRef.current += 1;
        return;
      }

      // 3. Rhythmic multi-camera TV control-room cuts every 3.4s - 4.4s
      const rhythmicInterval = curShot === 'wide' ? 2800 : 3800;
      if (sinceLastCut >= rhythmicInterval && now - startNow > 1600) {
        const sequence: SoloCameraShot[] = hasHighDramaText
          ? ['close', 'angle', 'intense', 'medium', 'close', 'wide']
          : ['close', 'angle', 'medium', 'close', 'wide'];
        const nextShot = sequence[soloCutCycleRef.current % sequence.length];
        soloCutCycleRef.current += 1;
        const transition: 'cut' | 'push' =
          (curShot === 'wide' && nextShot === 'medium') ||
          (curShot === 'close' && nextShot === 'intense')
            ? 'push'
            : 'cut';
        applyShot(nextShot, transition, now);
      }
    }, 115);

    return () => {
      clearTimeout(openTimer);
      clearInterval(pollId);
    };
  }, [
    isBroadcastMode,
    isTalkShowScene,
    soloAutoCameraEnabled,
    isPlayingBroadcast,
    status,
    broadcastReport?.headline,
    broadcastReport?.script,
    sentiment,
  ]);

  const resolvedSoloCameraShot: SoloCameraShot =
    isBroadcastMode && !isTalkShowScene && soloAutoCameraEnabled ? soloCameraShot : 'wide';
  const soloCameraTransformStyle = getSoloCameraTransform(resolvedSoloCameraShot, cameraHeight);
  const effectiveSoloConfig: AvatarConfig = isBroadcastMode
    ? {
        ...avatarConfig,
        bodyPose: 'relaxed',
        handGesturesEnabled: true,
        handGesturesIntensity: Math.max(0.95, avatarConfig.handGesturesIntensity ?? 0.95),
        microExpressionsEnabled: true,
        microExpressionsIntensity: Math.max(0.92, avatarConfig.microExpressionsIntensity ?? 0.92),
      }
    : avatarConfig;

  return (
    <div className="w-full h-full flex bg-black overflow-hidden">
      <main className={`flex-1 h-full flex flex-col items-center justify-between bg-black text-white relative overflow-hidden min-w-0 ${isTalkShowScene ? 'px-2 py-1 sm:px-3 sm:py-1' : 'px-3 pt-1.5 pb-1.5 sm:px-4 sm:pt-2 sm:pb-2'}`}>
        {/* Living 60fps Dynamic City Skyline Video Backdrop for Reporter & Sports Commentator */}
        {!isTalkShowScene && isBroadcastMode && (
          <LiveCityVideoBackdrop
            variant={avatarConfig.modality === 'sports-commentator' ? 'sports' : 'reporter'}
          />
        )}

        {/* Top Controls */}
        <div
          className={`w-full ${
            isTalkShowScene
              ? 'px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/10 backdrop-blur-md'
              : isBroadcastMode
                ? 'px-3 py-1.5 rounded-xl bg-slate-950/75 border border-white/10 backdrop-blur-md'
                : 'max-w-5xl'
          } flex items-center justify-between gap-2 sm:gap-3 z-30 shrink-0`}
        >
          <div className="flex items-center gap-2 min-w-0 shrink">
            <div className="text-sm font-orbitron tracking-wider text-cyan-400 truncate uppercase whitespace-nowrap">
              {avatarDisplayName}
            </div>
            {savedModels.length > 0 && (
              <select
                aria-label="Escolher modelo salvo"
                value=""
                onChange={e => {
                  if (e.target.value) handleSelectSavedModel(e.target.value);
                }}
                className="bg-gray-900/95 border border-gray-700 text-gray-200 text-xs rounded-lg px-2 py-1 focus:outline-none focus:border-cyan-500 max-w-[130px] shrink-0"
              >
                <option value="">Modelos ({savedModels.length})</option>
                {savedModels.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
            {/* Camera Height & Framing Selector */}
            <div className="relative shrink-0" ref={cameraMenuRef}>
              <button
                type="button"
                onClick={() => setIsCameraMenuOpen(open => !open)}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isCameraMenuOpen
                    ? 'bg-cyan-950/95 text-cyan-200 border-cyan-500/60'
                    : 'bg-gray-900/95 hover:bg-gray-800 text-gray-200 border-gray-700'
                }`}
                aria-label={`Escolher altura da câmera (atual: ${framingLabel})`}
                aria-expanded={isCameraMenuOpen}
                title="Escolher altura da câmera do avatar"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-cyan-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="hidden xs:inline sm:inline">{framingLabel}</span>
              </button>

              {isCameraMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-gray-900/98 border border-gray-700 shadow-2xl p-3 z-40">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-orbitron uppercase tracking-wider text-cyan-300">
                      Altura da Câmera
                    </span>
                    <span className="text-[11px] font-semibold text-gray-300">{framingLabel}</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 mb-2.5">
                    {cameraPresets.map(preset => {
                      const isActivePreset = Math.abs(cameraHeight - preset.value) < 0.08;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setCameraHeight(preset.value)}
                          className={`py-1.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer ${
                            isActivePreset
                              ? 'bg-cyan-600 text-white'
                              : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={cameraHeight}
                    onChange={e => setCameraHeight(Number(e.target.value))}
                    aria-label="Ajustar altura da câmera do rosto até os pés"
                    className="w-full accent-cyan-500 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                    <span>Rosto</span>
                    <span>Cintura</span>
                    <span>Até os Pés</span>
                  </div>
                </div>
              )}
            </div>

            {isActive && (
              <>
                <button
                  type="button"
                  onClick={() => setIsMuted(m => !m)}
                  className={`p-2 rounded-full transition-colors ${isMuted ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-gray-800/90 hover:bg-gray-700 text-gray-200 border border-gray-700'}`}
                  aria-label={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
                  title={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
                >
                  {isMuted ? (
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3l18 18" />
                    </svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`p-2 rounded-full transition-colors ${isCameraOn ? 'bg-cyan-600 hover:bg-cyan-500 text-white' : 'bg-gray-800/90 hover:bg-gray-700 text-gray-200 border border-gray-700'}`}
                  aria-label={isCameraOn ? 'Desligar câmera' : 'Ligar câmera'}
                  title={isCameraOn ? 'Desligar câmera' : 'Ligar câmera'}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsStudyPanelOpen(open => !open)}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border max-w-[165px] sm:max-w-[220px] whitespace-nowrap shrink-0 ${
                isStudyPanelOpen || activeStudyMaterials.length > 0
                  ? 'bg-cyan-950/95 hover:bg-cyan-900 text-cyan-200 border-cyan-500/50'
                  : 'bg-gray-900/95 hover:bg-gray-800 text-white border-gray-700'
              }`}
              aria-label="Abrir Modo Estudo"
              title={
                activeStudyMaterials.length > 0
                  ? `Estudando: ${activeStudyMaterials.map(m => m.title).join(', ')} — Clique para ver fontes`
                  : 'Estudar com arquivo, link ou pesquisa na internet'
              }
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              {activeStudyMaterials.length > 0 ? (
                <>
                  <span className="truncate text-left">
                    <span className="hidden sm:inline text-cyan-300 font-normal">Estudando: </span>
                    <span className="text-white font-semibold">{activeStudyMaterials[0].title}</span>
                  </span>
                  <span className="bg-cyan-500 text-gray-950 font-bold text-[10px] px-1.5 py-0.5 rounded shrink-0">
                    {activeStudyMaterials.length}
                  </span>
                </>
              ) : (
                <span>Estudar</span>
              )}
            </button>

            {/* Interactive Catalog & Key Points button for Commercial/Training Modalities or Shared Client Links (hidden in Reporter/Sports Broadcast modes) */}
            {(activeSharedAvatar || (avatarConfig.modality && avatarConfig.modality !== 'general' && !isBroadcastMode)) && (
              <button
                type="button"
                onClick={() => setIsLeadDrawerOpen(true)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors border bg-emerald-950/95 hover:bg-emerald-900 text-emerald-200 border-emerald-500/60 cursor-pointer whitespace-nowrap shrink-0"
                title="Ver Cardápio / Catálogo e Gerar Key Points do Atendimento"
              >
                <span>{activeSharedAvatar ? 'Catálogo' : 'Menu'}</span>
              </button>
            )}

            {/* Role-Aware Orders Button: Carrinho & Status (Consumidor) vs. Kanban (Lojista/Admin) */}
            <button
              type="button"
              onClick={() => {
                setKanbanInitialView(activeRoleView === 'customer' ? 'sequence' : 'kanban');
                setIsKanbanOpen(true);
              }}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors border cursor-pointer whitespace-nowrap shrink-0 ${
                activeRoleView === 'customer'
                  ? 'bg-emerald-950/95 hover:bg-emerald-900 text-emerald-100 border-emerald-500/60'
                  : 'bg-cyan-950/95 hover:bg-cyan-900 text-cyan-100 border-cyan-500/60'
              }`}
              title={
                activeRoleView === 'customer'
                  ? 'Abrir Meu Carrinho e Status do Pedido'
                  : 'Abrir Esteira de Produção Kanban e Pedidos na Sequência'
              }
            >
              <span>{activeRoleView === 'customer' ? 'Carrinho' : 'Kanban'}</span>
              <span
                className={`px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] font-extrabold ${
                  activeRoleView === 'customer'
                    ? 'bg-emerald-400 text-gray-950'
                    : 'bg-cyan-400 text-gray-950'
                }`}
              >
                {activeRoleView === 'customer'
                  ? orders.filter((o) => o.kanbanStatus !== 'cancelled' && o.kanbanStatus !== 'completed').length + (liveOrderDraft ? 1 : 0)
                  : orders.filter((o) => o.kanbanStatus !== 'cancelled' && o.kanbanStatus !== 'completed').length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsAccountOpen(true)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border cursor-pointer whitespace-nowrap shrink-0 ${
                isAdminUser
                  ? 'bg-amber-950/95 hover:bg-amber-900 text-amber-200 border-amber-500/50'
                  : authUser
                    ? 'bg-emerald-950/95 hover:bg-emerald-900 text-emerald-200 border-emerald-500/40'
                    : 'bg-gray-900/95 hover:bg-gray-800 text-gray-200 border-gray-700'
              }`}
              aria-label="Abrir Conta, Consumo e Planos SaaS"
              title="Conta Usuário / Admin, Consumo de Tokens e Planos SaaS"
            >
              {authUser?.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={authUser.displayName || 'Conta'}
                  className="h-4 w-4 rounded-full object-cover shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              )}
              <span className="hidden sm:inline">
                {isAdminUser ? 'Admin' : authUser ? 'Conta' : 'Entrar'}
              </span>
              <span className="text-[10px] font-mono tabular-nums opacity-85 hidden md:inline">
                {formatTokenCount(userProfile ? userProfile.usageTokensTotal : guestUsage.usageTokensTotal)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsCustomizerOpen(true)}
              className="bg-gray-900/95 hover:bg-gray-800 text-white p-1.5 sm:p-2 rounded-full transition-colors border border-gray-700 shrink-0"
              aria-label="Personalizar Avatar"
              title="Personalizar Avatar"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Dual-Avatar Face-to-Face Talk Show Stage OR Solo Stage Spacer + Bottom HUD */}
        {isTalkShowScene ? (
          <div className="flex-1 w-full min-h-0 relative z-20 mt-1">
            <React.Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center text-xs text-gray-400">
                  Carregando estúdio Talk Show...
                </div>
              }
            >
              <TalkShowStage
                config={avatarConfig}
                cameraHeight={cameraHeight}
                onOpenSettings={() => setIsCustomizerOpen(true)}
                onUpdateTalkShow={(patch) =>
                  setAvatarConfig((prev) => ({
                    ...prev,
                    talkShowConfig: {
                      ...DEFAULT_TALK_SHOW_CONFIG,
                      ...(prev.talkShowConfig ?? {}),
                      ...patch,
                    },
                  }))
                }
                onExitTalkShow={() =>
                  setAvatarConfig((prev) => ({ ...prev, sceneMode: 'seated-chair' }))
                }
              />
            </React.Suspense>
          </div>
        ) : (
          <>
        {/* Full Unobstructed Solo / Reporter Stage (Sits cleanly ABOVE the bottom bar so text never covers face or body!) */}
        <div className="relative flex-1 min-h-0 w-full flex items-end justify-center overflow-hidden z-10 pointer-events-none">
          <div
            style={soloCameraTransformStyle}
            className={`h-full max-h-full flex items-end justify-center will-change-transform ${
              soloCameraTransition === 'cut'
                ? 'transition-transform duration-200 ease-out'
                : 'transition-transform duration-700 ease-out'
            }`}
          >
            <Face
              status={status}
              sentiment={sentiment}
              analyserRef={analyserNodeRef}
              outputAudioContextRef={outputAudioContextRef}
              config={effectiveSoloConfig}
              mouseTargetRef={mouseTargetRef}
              isCameraOn={isCameraOn}
              size={680}
              cameraHeight={cameraHeight}
              handGestureTrigger={broadcastHandTrigger}
              microExpressionTrigger={broadcastMicroTrigger}
              latestContextText={
                broadcastReport?.script ||
                partialTranscript?.text ||
                (transcript.length > 0 ? transcript[transcript.length - 1].text : '')
              }
              className="pointer-events-auto h-full max-h-full w-auto max-w-[98vw]"
            />
          </div>

          {/* Broadcast Over-The-Shoulder Dynamic News Images TV Monitor (Auto-fades during intense facial close-ups) */}
          {isBroadcastMode && broadcastNewsImagesOn && (
            <div
              className={`absolute top-2 right-1 sm:top-3 sm:right-2 z-20 w-40 sm:w-56 md:w-64 lg:w-72 transition-opacity duration-300 ${
                resolvedSoloCameraShot === 'intense'
                  ? 'opacity-0 pointer-events-none'
                  : 'opacity-100'
              }`}
            >
              <NewsImageMonitor
                images={broadcastNewsImages}
                isLoading={isLoadingBroadcastImages}
                topicTitle={
                  broadcastReport?.headline ||
                  avatarConfig.newsCustomTopic ||
                  (avatarConfig.modality === 'sports-commentator' ? 'Esportes Hoje' : 'Notícias Hoje')
                }
                accent={avatarConfig.modality === 'sports-commentator' ? 'emerald' : 'sky'}
                onRefresh={() => {
                  const q = broadcastReport?.headline?.trim() || avatarConfig.newsCustomTopic?.trim() || '';
                  if (q) {
                    void fetchBroadcastNewsImages(q, broadcastReport?.sources?.map((s) => s.url) ?? []);
                  }
                }}
                onDisable={() =>
                  setAvatarConfig((prev) => ({ ...prev, newsImagesEnabled: false }))
                }
              />
            </div>
          )}
        </div>

        {/* Full-Width Docked Bottom Control & Broadcast Lower-Third Deck (Always positioned BELOW the avatar stage!) */}
        <div
          className={`w-full ${
            isBroadcastMode && isBroadcastMenuOpen ? 'px-3 sm:px-4' : 'max-w-3xl px-2.5'
          } flex flex-col items-center gap-1.5 z-20 shrink-0 ${
            isBroadcastMode && !isBroadcastMenuOpen ? 'pt-1 pb-1' : 'pt-2 pb-1'
          } rounded-t-xl bg-slate-950/92 border-t border-x border-white/10 backdrop-blur-md`}
        >
          {/* Broadcast Lower-Third Bar for Repórter Brasil, Repórter América & Comentarista Esportivo */}
          {isBroadcastMode && isBroadcastMenuOpen && (
            <div className="w-full bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`text-[11px] font-orbitron uppercase tracking-wider font-bold ${
                      avatarConfig.modality === 'sports-commentator'
                        ? 'text-emerald-400'
                        : avatarConfig.modality === 'reporter-america'
                          ? 'text-amber-300'
                          : 'text-sky-400'
                    }`}
                  >
                    {avatarConfig.modality === 'sports-commentator'
                      ? 'Arena Esporte'
                      : avatarConfig.modality === 'reporter-america'
                        ? 'América News EUA'
                        : 'Plantão Jornal'}
                  </span>
                  {(avatarConfig.modality === 'reporter' || avatarConfig.modality === 'reporter-america') && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const toAmerica = avatarConfig.modality !== 'reporter-america';
                          setAvatarConfig((prev) => ({
                            ...prev,
                            modality: toAmerica ? 'reporter-america' : 'reporter',
                            businessName: toAmerica ? 'América News EUA' : 'Canal Brasil News',
                            regionId: toAmerica
                              ? prev.regionId && prev.regionId.startsWith('us-')
                                ? prev.regionId
                                : 'us-nyc'
                              : prev.regionId && !prev.regionId.startsWith('us-')
                                ? prev.regionId
                                : 'sp-paulista',
                          }));
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          avatarConfig.modality === 'reporter-america'
                            ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
                            : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border-sky-500/40'
                        }`}
                        title="Alternar entre Repórter Brasil e Repórter na América (EUA)"
                      >
                        {avatarConfig.modality === 'reporter-america' ? 'Direto EUA' : 'Ir p/ América'}
                      </button>
                      {NEWS_CATEGORY_OPTIONS.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleRunBroadcastReport(cat.id)}
                          disabled={isLoadingBroadcast}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            (avatarConfig.newsCategory ?? 'tecnologia') === cat.id
                              ? 'bg-sky-500 text-gray-950'
                              : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <select
                    aria-label="Região e sotaque da transmissão"
                    value={avatarConfig.regionId ?? 'sp-paulista'}
                    onChange={(e) => {
                      const nextReg = e.target.value as BrazilRegionId;
                      setAvatarConfig((prev) => ({
                        ...prev,
                        regionId: nextReg,
                        ...(prev.modality === 'reporter' && nextReg.startsWith('us-')
                          ? { modality: 'reporter-america', businessName: 'América News EUA' }
                          : prev.modality === 'reporter-america' && !nextReg.startsWith('us-')
                            ? { modality: 'reporter', businessName: 'Canal Brasil News' }
                            : {}),
                      }));
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-amber-200 border border-amber-500/40 cursor-pointer focus:outline-none shrink-0"
                    title="Escolher região e modo de falar (Brasil ou Estados Unidos)"
                  >
                    <optgroup label="Brasil" className="bg-slate-950 text-amber-300">
                      {BRAZIL_ONLY_REGIONS.map((reg) => (
                        <option key={reg.id} value={reg.id} className="bg-slate-900 text-slate-100">
                          {reg.shortLabel}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Estados Unidos (América)" className="bg-slate-950 text-sky-300">
                      {US_ONLY_REGIONS.map((reg) => (
                        <option key={reg.id} value={reg.id} className="bg-slate-900 text-slate-100">
                          {reg.shortLabel}
                        </option>
                      ))}
                    </optgroup>
                  </select>

                  <div
                    className="inline-flex items-center rounded-lg border border-sky-500/40 bg-slate-900 overflow-hidden shrink-0"
                    role="group"
                    aria-label="Idioma falado pelo repórter"
                    title="Alternar idioma da fala: Português (Brasil / Faria Lima) ou Inglês com expressões da região selecionada"
                  >
                    <button
                      type="button"
                      onClick={() => setAvatarConfig((prev) => ({ ...prev, speechLanguage: 'pt-BR' }))}
                      className={`px-2 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                        (avatarConfig.speechLanguage ?? 'pt-BR') === 'pt-BR'
                          ? 'bg-emerald-500/30 text-emerald-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      PT
                    </button>
                    <button
                      type="button"
                      onClick={() => setAvatarConfig((prev) => ({ ...prev, speechLanguage: 'en-US' }))}
                      className={`px-2 py-1 text-[11px] font-bold cursor-pointer transition-colors border-l border-slate-700/80 ${
                        avatarConfig.speechLanguage === 'en-US'
                          ? 'bg-sky-500/35 text-sky-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      EN
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSoloAutoCameraEnabled((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      soloAutoCameraEnabled
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                    title="Alternar direção automática de câmeras e cortes em momentos de intensidade"
                  >
                    {soloAutoCameraEnabled
                      ? `Câm Auto · ${SOLO_CAMERA_LABELS[resolvedSoloCameraShot].split(' · ')[0]}`
                      : 'Câm Fixa'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setAvatarConfig((prev) => ({
                        ...prev,
                        newsImagesEnabled: prev.newsImagesEnabled === false ? true : false,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      broadcastNewsImagesOn
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {broadcastNewsImagesOn ? 'Imagens: On' : 'Imagens: Off'}
                  </button>

                  {isPlayingBroadcast ? (
                    <button
                      type="button"
                      onClick={stopBroadcastPlayback}
                      className="px-3 py-1 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Parar Boletim
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRunBroadcastReport()}
                      disabled={isLoadingBroadcast}
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                        avatarConfig.modality === 'sports-commentator'
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-gray-950'
                          : 'bg-sky-500 hover:bg-sky-400 text-gray-950'
                      }`}
                    >
                      {isLoadingBroadcast
                        ? 'Buscando notícias...'
                        : avatarConfig.modality === 'sports-commentator'
                          ? 'Comentário do Dia'
                          : 'Reportagem do Dia'}
                    </button>
                  )}
                    <button
                      type="button"
                      onClick={() => setIsBroadcastMenuOpen(false)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 cursor-pointer whitespace-nowrap shrink-0"
                      title="Fechar menu do repórter para liberar a tela"
                      aria-label="Fechar menu do repórter"
                    >
                      ✕ Fechar
                    </button>
                </div>
              </div>

              {broadcastError && (
                <div className="text-[11px] text-amber-300">{broadcastError}</div>
              )}

              {broadcastReport && (
                <div className="pt-1 border-t border-slate-800/80 space-y-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-white leading-snug truncate">
                      {broadcastReport.headline}
                    </div>
                    <button
                      type="button"
                      onClick={() => setBroadcastReport(null)}
                      className="text-[10px] text-slate-400 hover:text-white px-1 cursor-pointer shrink-0"
                      title="Ocultar texto da reportagem"
                      aria-label="Ocultar texto da reportagem"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                    {broadcastReport.script}
                  </div>
                  {broadcastReport.sources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-400 pt-0.5">
                      <span>Fontes:</span>
                      {broadcastReport.sources.slice(0, 3).map((s) => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-400 hover:underline truncate max-w-[160px]"
                        >
                          {s.title}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {/* Alerts / Research feedback */}
          {liveResearchQuery && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-950/95 border border-emerald-700/50 px-3 py-1.5 rounded-lg max-w-md">
              <span className="inline-block w-3 h-3 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin shrink-0" />
              <span className="truncate">Buscando fontes sobre &ldquo;{liveResearchQuery}&rdquo;...</span>
            </div>
          )}

          {!liveResearchQuery && liveResearchError && (
            <div className="text-center text-amber-300 bg-amber-950/95 border border-amber-700/50 px-3 py-1.5 rounded-lg max-w-md text-xs">
              {liveResearchError}
            </div>
          )}

          {cameraMessage && (
            <div className="text-center text-amber-300 bg-amber-950/95 px-3 py-1.5 rounded-lg max-w-md text-xs">
              {cameraMessage}
            </div>
          )}

          {status === AgentStatus.ERROR && errorMessage && (
            <div className="text-center text-red-300 bg-red-950/95 border border-red-700/60 px-4 py-1.5 rounded-lg max-w-md text-xs sm:text-sm">
              {errorMessage}
            </div>
          )}

          {/* Compact Live Transcript Captions (only occupies space when messages exist) */}
          {(transcript.length > 0 || partialTranscript) && (
            <div className={`max-h-16 sm:max-h-20 w-full ${isBroadcastMode ? 'max-w-4xl' : 'max-w-lg'} overflow-y-auto px-3 py-1 space-y-1 text-xs sm:text-sm bg-gray-950/90 rounded-xl border border-gray-800/80`}>
              {transcript.slice(-3).map((item, idx) => (
                <p
                  key={idx}
                  className={`text-center leading-snug ${item.speaker === 'user' ? 'text-gray-400' : 'text-gray-100'}`}
                >
                  <span className="font-semibold text-[11px] uppercase tracking-wide mr-1.5 text-cyan-400/85">
                    {item.speaker === 'user' ? 'Você:' : `${avatarConfig.gender === 'male' ? 'Lucas' : 'Sofia'}:`}
                  </span>
                  {item.text}
                </p>
              ))}
              {partialTranscript && (
                <p className={`text-center leading-snug ${partialTranscript.speaker === 'user' ? 'text-gray-300 italic' : 'text-white font-medium'}`}>
                  {partialTranscript.text}
                </p>
              )}
              <div ref={transcriptEndRef} />
            </div>
          )}

          {/* Compact Status + Live Mic Bar + Inline Start/Stop Control */}
          <div className={`w-full ${isBroadcastMode ? 'max-w-4xl' : 'max-w-lg'} flex items-center justify-center gap-3`}>
            {isBroadcastMode && !isBroadcastMenuOpen && (
              <button
                type="button"
                onClick={() => setIsBroadcastMenuOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-sky-300 border border-sky-500/50 cursor-pointer whitespace-nowrap shrink-0"
                title="Abrir menu do repórter"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
                <span>Menu Repórter</span>
              </button>
            )}
            {isBroadcastMode && !isBroadcastMenuOpen && isPlayingBroadcast && (
              <button
                type="button"
                onClick={stopBroadcastPlayback}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                Parar Boletim
              </button>
            )}
            <p className="text-xs sm:text-sm font-bold font-orbitron text-cyan-300 tracking-wider drop-shadow whitespace-nowrap shrink-0">
              {getStatusText()}
            </p>
            {isActive && (
              <div className="flex items-center gap-1.5 w-24 sm:w-28 shrink-0">
                <span className="text-[10px] uppercase tracking-wider text-gray-400">Mic</span>
                <div className="flex-1 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                  <div
                    ref={micBarRef}
                    className="h-full bg-cyan-400 transition-[width] duration-75"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Inline Bottom Control Bar: Start/Stop + Text Input side-by-side when active */}
          <div className={`w-full ${isBroadcastMode ? 'max-w-4xl' : 'max-w-lg'} flex items-center justify-center gap-2.5`}>
            {isActive && (
              <form onSubmit={handleSendText} className="flex-1 flex gap-2 min-w-0">
                <input
                  type="text"
                  value={textInput}
                  onChange={e => setTextInput(e.target.value)}
                  placeholder="Fale no microfone ou digite aqui..."
                  className="flex-1 min-w-0 bg-gray-900/95 border border-gray-700 rounded-full px-4 py-2 text-xs sm:text-sm text-white placeholder-gray-400 focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim()}
                  className="bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-semibold px-3.5 py-2 rounded-full text-xs sm:text-sm transition-colors shrink-0"
                >
                  Enviar
                </button>
              </form>
            )}

            <div className="relative flex items-center justify-center shrink-0">
              {isActive && !isMuted && (
                <span
                  ref={micRingRef}
                  className="absolute w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-cyan-500/25 pointer-events-none transition-transform duration-75"
                  style={{ transform: 'scale(1)' }}
                />
              )}
              <button
                type="button"
                onClick={handleStartStopClick}
                disabled={status === AgentStatus.CONNECTING}
                className={`relative rounded-full text-white font-bold font-orbitron transition-all duration-200 flex items-center justify-center shadow-lg disabled:bg-gray-600 disabled:cursor-wait ${
                  !isActive
                    ? 'w-16 h-16 sm:w-[70px] sm:h-[70px] text-xs sm:text-sm bg-green-600 hover:bg-green-500'
                    : 'w-12 h-12 sm:w-14 sm:h-14 text-xs bg-red-600 hover:bg-red-500'
                }`}
              >
                {status === AgentStatus.CONNECTING ? '...' : !isActive ? 'Iniciar' : 'Parar'}
              </button>
            </div>
          </div>
        </div>
          </>
        )}

        {/* Small Corner Camera Preview when enabled */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={
            isCameraOn
              ? 'fixed bottom-20 left-3 w-24 h-18 object-cover rounded-lg border border-cyan-500/50 shadow-lg z-30'
              : 'hidden'
          }
        />
        {/* Live Consolidated Order Card Overlay (Draft, Confirmed Ticket & Logged-In Consumer Live Status) */}
        {(liveOrderDraft ||
          latestConfirmedOrder ||
          orders.some((o) => o.kanbanStatus !== 'completed' && o.kanbanStatus !== 'cancelled')) && (
          <React.Suspense fallback={null}>
            <LiveOrderCardOverlay
              draft={liveOrderDraft}
              latestConfirmedOrder={latestConfirmedOrder}
              activeCustomerOrders={orders.filter(
                (o) => o.kanbanStatus !== 'completed' && o.kanbanStatus !== 'cancelled'
              )}
              viewRole={activeRoleView}
              isLoggedIn={Boolean(authUser)}
              arrivedFromSocial={arrivedFromSocial}
              hasTranscript={transcript.length > 0}
              isExtractingOrder={isExtractingOrder}
              onUpdateDraftField={(patch) =>
                setLiveOrderDraft((prev) => (prev ? { ...prev, ...patch, updatedAtMs: Date.now() } : null))
              }
              onConfirmDraft={handleConfirmLiveDraft}
              onDismissDraft={() => setLiveOrderDraft(null)}
              onDismissConfirmed={() => setLatestConfirmedOrder(null)}
              onExtractFromTranscript={handleExtractOrderFromTranscript}
              onOpenKanban={(mode) => {
                setKanbanInitialView(mode ?? (activeRoleView === 'customer' ? 'sequence' : 'kanban'));
                setIsKanbanOpen(true);
              }}
            />
          </React.Suspense>
        )}
      </main>

      <React.Suspense fallback={null}>
      {isStudyPanelOpen && (
          <StudyPanel
            isOpen={isStudyPanelOpen}
            onClose={() => setIsStudyPanelOpen(false)}
            materials={studyMaterials}
            onAddMaterial={handleAddStudyMaterial}
            onToggleMaterial={handleToggleStudyMaterial}
            onDeleteMaterial={handleDeleteStudyMaterial}
            onStudyPrompt={handleStudyPrompt}
            isLiveActive={isActive}
            liveResearchQuery={liveResearchQuery}
            avatarName={avatarDisplayName}
            onUsageRecorded={handleApiUsageRecorded}
          />
        )}

        {isCustomizerOpen && (
          <AvatarCustomizer
            isOpen={isCustomizerOpen}
            onClose={() => setIsCustomizerOpen(false)}
            onSave={handleSaveAvatarConfig}
            initialConfig={avatarConfig}
            onAnalyze={handleAnalyzeAvatarImage}
            savedModels={savedModels}
            onSaveModel={handleSaveModel}
            onDeleteModel={handleDeleteModel}
          />
        )}

        {isAccountOpen && (
          <SaasAccountPanel
            isOpen={isAccountOpen}
            onClose={() => setIsAccountOpen(false)}
            user={authUser}
            authLoading={authLoading}
            profile={userProfile}
            isAdmin={isAdminUser}
            activeRoleView={activeRoleView}
            onChangeRoleView={setActiveRoleView}
            guestUsage={guestUsage}
            orders={orders}
            draft={liveOrderDraft}
            arrivedFromSocial={arrivedFromSocial}
            onUpdateDraftField={(patch) =>
              setLiveOrderDraft((prev) => (prev ? { ...prev, ...patch, updatedAtMs: Date.now() } : null))
            }
            onConfirmDraft={handleConfirmLiveDraft}
            onDismissDraft={() => setLiveOrderDraft(null)}
            onOrderMutatedLocally={handleOrderMutatedLocally}
            onCreateQuickOrder={handleCreateQuickOrder}
            hasTranscript={transcript.length > 0}
            isExtractingOrder={isExtractingOrder}
            onExtractFromTranscript={handleExtractOrderFromTranscript}
            onSignIn={handleGoogleSignIn}
            onSignOut={handleGoogleSignOut}
            authError={authError}
            currentAvatarConfig={avatarConfig}
            onApplySharedAvatar={(av) => {
              setActiveSharedAvatar(av);
              setIsClientLinkMode(false);
              setActiveModelName(av.name);
              setAvatarConfig((prev) => ({
                ...prev,
                ...av.avatarConfig,
                modality: av.modality,
                businessName: av.businessName,
              }));
            }}
            onOpenClientPreview={(av) => {
              setActiveSharedAvatar(av);
              setIsClientLinkMode(true);
              setArrivedFromSocial(true);
              setActiveModelName(av.name);
              setAvatarConfig((prev) => ({
                ...prev,
                ...av.avatarConfig,
                modality: av.modality,
                businessName: av.businessName,
              }));
              setIsLeadDrawerOpen(true);
            }}
          />
        )}

        {isLeadDrawerOpen && (
          <ClientLeadDrawer
            isOpen={isLeadDrawerOpen}
            onClose={() => setIsLeadDrawerOpen(false)}
            sharedAvatar={activeSharedAvatar}
            fallbackModality={avatarConfig.modality ?? 'general'}
            fallbackBusinessName={avatarConfig.businessName ?? ''}
            fallbackAvatarName={avatarDisplayName}
            fallbackOwnerId={authUser?.uid ?? null}
            transcript={transcript}
            arrivedFromSocial={arrivedFromSocial}
            onUsageRecorded={handleApiUsageRecorded}
            onSubmitOrderFromDrawer={async (orderInput) => {
              const created = await persistConfirmedOrder({
                ...orderInput,
                source: 'drawer_form',
              });
              return created.orderCode;
            }}
          />
        )}

        {isKanbanOpen && (
          activeRoleView === 'customer' ? (
            <ConsumerCartStatusView
              user={authUser}
              authLoading={authLoading}
              onSignIn={handleGoogleSignIn}
              draft={liveOrderDraft}
              orders={orders}
              arrivedFromSocial={arrivedFromSocial}
              isModal
              onClose={() => setIsKanbanOpen(false)}
              onUpdateDraftField={(patch) =>
                setLiveOrderDraft((prev) => (prev ? { ...prev, ...patch, updatedAtMs: Date.now() } : null))
              }
              onConfirmDraft={handleConfirmLiveDraft}
              onDismissDraft={() => setLiveOrderDraft(null)}
              hasTranscript={transcript.length > 0}
              isExtractingOrder={isExtractingOrder}
              onExtractFromTranscript={handleExtractOrderFromTranscript}
              onCreateQuickOrder={handleCreateQuickOrder}
            />
          ) : (
            <OrderKanbanBoard
              orders={orders}
              viewRole={activeRoleView}
              isAdmin={isAdminUser}
              isModal
              initialViewMode={kanbanInitialView}
              onClose={() => setIsKanbanOpen(false)}
              onOrderMutatedLocally={handleOrderMutatedLocally}
              onCreateQuickOrder={handleCreateQuickOrder}
              hasTranscript={transcript.length > 0}
              isExtractingOrder={isExtractingOrder}
              onExtractFromTranscript={handleExtractOrderFromTranscript}
            />
          )
        )}
      </React.Suspense>
    </div>
  );
}

export default App;