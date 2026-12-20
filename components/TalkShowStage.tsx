import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  AgentStatus,
  AvatarConfig,
  BrazilRegionId,
  NewsImageItem,
  Sentiment,
  SocialTrendPlatform,
  StudySource,
  TalkShowConfig,
  TalkShowTopicPreset,
  TalkShowTurn,
  TrendingExpression,
} from '../types';
import {
  BRAZIL_ONLY_REGIONS,
  DEFAULT_TALK_SHOW_CONFIG,
  DEFAULT_TRENDING_EXPRESSIONS,
  getRegionProfile,
  LUCAS_PRESET_CONFIG,
  resolveAvatarHeight,
  TALK_SHOW_PRESETS,
  US_ONLY_REGIONS,
} from '../utils/avatarModalities';
import Face, { MicroExpressionKind } from './Face';
import LiveCityVideoBackdrop from './LiveCityVideoBackdrop';
import NewsImageMonitor from './NewsImageMonitor';
import DebatePanel from './DebatePanel';
import {
  clearAudioLipSyncTimeline,
  getSpeakerOutputTime,
  playStreamingGeminiVoice,
  registerAudioLipSyncBuffer,
  registerContextStopper,
  stopAllAudioOnContext,
  StreamVoiceHandle,
  trimAudioBufferSilence,
} from '../utils/streamingAudioPlayer';

interface TalkShowStageProps {
  config: AvatarConfig;
  cameraHeight: number;
  onOpenSettings: () => void;
  onUpdateTalkShow?: (patch: Partial<TalkShowConfig>) => void;
  onExitTalkShow: () => void;
}

interface PreparedTurn {
  speaker: 'host' | 'guest';
  speakerVoice: string;
  turn: TalkShowTurn;
  audioBuffer: AudioBuffer | null;
  audioPromise?: Promise<AudioBuffer | null>;
  abortAudioPrefetch?: () => void;
  sources: StudySource[];
  rhythmCue: 'fast' | 'normal' | 'dramatic';
  reactionCue: 'laugh' | 'shock' | 'skeptic' | 'nod';
  safeSent: Sentiment;
}

type CameraShot =
  | 'wide'
  | 'host-close'
  | 'guest-close'
  | 'host-detail'
  | 'guest-detail'
  | 'host-face'
  | 'guest-face';
type ManualShotOption = 'auto' | 'wide' | 'host-close' | 'guest-close' | 'detail' | 'face';

const HOST_LOOK_TARGET = { x: 0.78, y: 0.02 };
const GUEST_LOOK_TARGET = { x: -0.78, y: 0.02 };
const DEFAULT_TURNS_PER_TOPIC = 8;

const REACTION_MANNERISM_MAP: Record<
  'laugh' | 'shock' | 'skeptic' | 'nod',
  { sentiment: Sentiment; mannerisms: MicroExpressionKind[]; reactionText: string }
> = {
  laugh: {
    sentiment: Sentiment.HAPPY,
    mannerisms: ['big_laugh', 'smug_chuckle', 'cheeky_wink_smile', 'nose_scrunch'],
    reactionText: 'haha que piada engraçada demais!',
  },
  shock: {
    sentiment: Sentiment.SURPRISED,
    mannerisms: ['shocked_blink_gasp', 'wide_gasp_tongue', 'disbelief_headshake', 'brow_flash'],
    reactionText: 'uau incrível que surpresa!',
  },
  skeptic: {
    sentiment: Sentiment.DOUBTFUL,
    mannerisms: ['eye_roll_skeptic', 'disbelief_headshake', 'flirty_smirk_brow', 'curious_brow', 'wry_mouth_shift'],
    reactionText: 'hmm sei não hein',
  },
  nod: {
    sentiment: Sentiment.HAPPY,
    mannerisms: ['emphatic_brow_nod', 'smug_chuckle', 'warm_smirk', 'soft_wink_smile'],
    reactionText: 'legal gostei demais!',
  },
};

const SPEAKER_EMPHASIS_MANNERISMS: Record<
  'fast' | 'normal' | 'dramatic',
  MicroExpressionKind[]
> = {
  dramatic: ['shocked_blink_gasp', 'disbelief_headshake', 'emphatic_brow_nod', 'eye_roll_skeptic'],
  fast: ['smug_chuckle', 'emphatic_brow_nod', 'brow_flash', 'cheeky_wink_smile'],
  normal: ['emphatic_brow_nod', 'smug_chuckle', 'curious_brow', 'warm_smirk'],
};

function normalizeClientSentence(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitClientSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/[^.!?…]+(?:[.!?…]+|$)/g);
  return (matches || [cleaned]).map((s) => s.trim()).filter(Boolean);
}

function areClientSentencesSimilar(a: string, b: string): boolean {
  const na = normalizeClientSentence(a);
  const nb = normalizeClientSentence(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 16 && longer.includes(shorter)) return true;

  const tokensA = new Set(na.split(' ').filter((w) => w.length >= 3));
  const tokensB = new Set(nb.split(' ').filter((w) => w.length >= 3));
  if (tokensA.size < 3 || tokensB.size < 3) return false;
  let overlap = 0;
  for (const w of tokensA) {
    if (tokensB.has(w)) overlap++;
  }
  const union = tokensA.size + tokensB.size - overlap;
  return union > 0 && overlap / union >= 0.72;
}

function deduplicateClientTurnText(candidateText: string, recentTurns: TalkShowTurn[]): string {
  const recentSentences: string[] = [];
  for (const t of recentTurns.slice(-6)) {
    if (t.speaker === 'user') continue;
    for (const s of splitClientSentences(t.text)) {
      if (s.length >= 8) recentSentences.push(s);
    }
  }
  const kept: string[] = [];
  for (const s of splitClientSentences(candidateText)) {
    if (kept.some((prev) => areClientSentencesSimilar(s, prev))) continue;
    if (recentSentences.some((hist) => areClientSentencesSimilar(s, hist))) continue;
    kept.push(s);
  }
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

function computeAvatarViewBox(
  effectiveCam: number,
  stageMaxHeightScale = 1
): { y: number; h: number; bottom: number } {
  const stops = [
    { t: 0, y: 34, h: 308 },
    { t: 0.25, y: 24, h: 416 },
    { t: 0.5, y: 16, h: 510 },
    { t: 0.75, y: 12, h: 660 },
    { t: 1, y: 12, h: 1068 },
  ];
  const clamped = Math.max(0, Math.min(1, effectiveCam));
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
  const fullHeightWeight = Math.max(0, Math.min(1, (clamped - 0.42) / 0.35));
  const extraTopSvg = Math.max(0, (Math.max(1, stageMaxHeightScale) - 1) * 975) * fullHeightWeight;
  const y = a.y + (b.y - a.y) * localT - extraTopSvg;
  const h = a.h + (b.h - a.h) * localT + extraTopSvg;
  return { y, h, bottom: y + h };
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function getCameraTransformStyle(
  shot: CameraShot,
  isSeated: boolean,
  effectiveCam: number,
  stageMaxHeightScale = 1,
  hostHeight = 0.95,
  guestHeight = 1.05
): React.CSSProperties {
  const vb = computeAvatarViewBox(effectiveCam, stageMaxHeightScale);
  const avatarHeightFrac = isSeated ? 0.98 : 0.98;
  const topOffsetPct = (1 - avatarHeightFrac) * 100 - 0.6;
  const speakerScale = shot.startsWith('guest-') ? guestHeight : hostHeight;
  const anchorY = isSeated ? 724 : 1030;
  const rawFaceY = isSeated ? 328 : 196;
  const scaledFaceY = anchorY - (anchorY - rawFaceY) * speakerScale;
  const faceCenterPctY = Math.max(
    8,
    Math.min(44, topOffsetPct + avatarHeightFrac * ((scaledFaceY - vb.y) / vb.h) * 100)
  );
  const closeOriginY = Math.min(46, faceCenterPctY + 5.5);
  const detailOriginY = Math.min(42, faceCenterPctY + 1.4);
  const tightFaceOriginY = Math.max(7.5, faceCenterPctY - 0.8);

  // Use fixed transformOrigin (50% 50%) with pure GPU translate3d() + scale() so camera cuts
  // interpolate silky-smoothly on the compositor thread with zero transformOrigin jumps or layer reallocations!
  const toCenteredTransform = (originX: number, originY: number, scale: number): React.CSSProperties => {
    const tx = (1 - scale) * (originX - 50);
    const ty = (1 - scale) * (originY - 50);
    return {
      transformOrigin: '50% 50%',
      transform: `translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0) scale(${scale})`,
    };
  };

  switch (shot) {
    case 'host-close':
      return toCenteredTransform(28.5, closeOriginY, 1.48);
    case 'guest-close':
      return toCenteredTransform(71.5, closeOriginY, 1.48);
    case 'host-detail':
      return toCenteredTransform(28.5, detailOriginY, 1.78);
    case 'guest-detail':
      return toCenteredTransform(71.5, detailOriginY, 1.78);
    case 'host-face':
      return toCenteredTransform(28.5, tightFaceOriginY, 2.08);
    case 'guest-face':
      return toCenteredTransform(71.5, tightFaceOriginY, 2.08);
    case 'wide':
    default:
      return {
        transformOrigin: '50% 50%',
        transform: 'translate3d(0%, 0%, 0) scale(1)',
      };
  }
}

const TalkShowStage: React.FC<TalkShowStageProps> = ({
  config,
  cameraHeight,
  onOpenSettings,
  onUpdateTalkShow,
  onExitTalkShow,
}) => {
  const talkCfg = useMemo(
    () => ({
      ...DEFAULT_TALK_SHOW_CONFIG,
      ...(config.talkShowConfig ?? {}),
    }),
    [config.talkShowConfig]
  );

  const polemicLevel = Math.max(0, Math.min(100, talkCfg.polemicLevel ?? 65));
  const unpredictabilityLevel = Math.max(0, Math.min(100, talkCfg.unpredictabilityLevel ?? 70));
  const persuasionLevel = Math.max(0, Math.min(100, talkCfg.persuasionLevel ?? 70));
  const originalityLevel = Math.max(0, Math.min(100, talkCfg.originalityLevel ?? 75));
  const turnsPerTopic = Math.max(2, Math.min(16, Math.round(talkCfg.turnsPerTopic ?? DEFAULT_TURNS_PER_TOPIC)));
  const isSeatedPosture = (talkCfg.posture ?? 'seated') === 'seated';
  const directorCamerasEnabled = talkCfg.directorCamerasEnabled !== false;
  const autoRotateTopics = talkCfg.autoRotateTopics !== false;
  const newsImagesEnabled = talkCfg.newsImagesEnabled !== false;
  const studioTheme = talkCfg.studioTheme ?? 'late-night';
  const regionId: BrazilRegionId = talkCfg.regionId ?? 'sp-paulista';
  const activeRegion = useMemo(() => getRegionProfile(regionId), [regionId]);
  const useTrendingExpressions = talkCfg.useTrendingExpressions !== false;

  const hostPersonalityMode = config.personalityMode ?? talkCfg.hostPersonality ?? 'playful';
  const hostEmotionalTone = useMemo(() => {
    if (typeof config.emotionalTone === 'number') return Math.max(0, Math.min(1, config.emotionalTone));
    return hostPersonalityMode === 'playful' ? 0.86 : hostPersonalityMode === 'serious' ? 0.18 : 0.55;
  }, [config.emotionalTone, hostPersonalityMode]);

  const hostConfig = useMemo<AvatarConfig>(
    () => ({
      ...config,
      sceneMode: isSeatedPosture ? 'seated-chair' : 'standing',
      chairStyle: config.chairStyle ?? 'studio',
      bodyRotation: 22,
      bodyPose: 'relaxed',
      modality: 'general',
      microExpressionsEnabled: config.microExpressionsEnabled !== false,
      microExpressionsIntensity: config.microExpressionsIntensity ?? 0.9,
      handGesturesEnabled: config.handGesturesEnabled !== false,
      handGesturesIntensity: config.handGesturesIntensity ?? 0.9,
      personalityMode: hostPersonalityMode,
      emotionalTone: hostEmotionalTone,
    }),
    [config, isSeatedPosture, hostPersonalityMode, hostEmotionalTone]
  );

  const guestConfig = useMemo<AvatarConfig>(() => {
    const customGuest = talkCfg.guestAvatarConfig;
    const baseGuest: AvatarConfig = customGuest
      ? { ...LUCAS_PRESET_CONFIG, ...customGuest }
      : {
          ...LUCAS_PRESET_CONFIG,
          gender: talkCfg.guestGender,
          avatarHeight: talkCfg.guestGender === 'male' ? 1.05 : 0.95,
          voice: talkCfg.guestVoice,
          skinColor: talkCfg.guestSkinColor,
          hairColor: talkCfg.guestHairColor,
          hairStyle: talkCfg.guestHairStyle,
          shirtColor: talkCfg.guestShirtColor,
          clothingStyle: talkCfg.guestClothingStyle,
          facialHairStyle: talkCfg.guestGender === 'male' ? 'stubble' : 'none',
          hasEyelashes: talkCfg.guestGender !== 'male',
          eyelashStyle: talkCfg.guestGender !== 'male' ? 'long' : 'none',
          lipColor: talkCfg.guestGender === 'male' ? '#B97A6A' : '#C96D7B',
          bodyType: talkCfg.guestGender === 'male' ? 'balanced' : 'sculptural',
          bustSize: talkCfg.guestGender === 'male' ? 0.12 : 0.32,
          eyebrowShape: talkCfg.guestGender === 'male' ? 'bold-male' : 'arched',
          faceShape: talkCfg.guestGender === 'male' ? 'square' : 'delicate-oval',
        };
    const guestPMode = baseGuest.personalityMode ?? talkCfg.guestPersonality ?? 'balanced';
    const guestTone =
      typeof baseGuest.emotionalTone === 'number'
        ? Math.max(0, Math.min(1, baseGuest.emotionalTone))
        : guestPMode === 'playful'
          ? 0.86
          : guestPMode === 'serious'
            ? 0.18
            : 0.55;

    return {
      ...baseGuest,
      sceneMode: isSeatedPosture ? 'seated-chair' : 'standing',
      chairStyle: config.chairStyle ?? baseGuest.chairStyle ?? 'studio',
      bodyRotation: -22,
      bodyPose: 'relaxed',
      modality: 'general',
      microExpressionsEnabled: baseGuest.microExpressionsEnabled !== false,
      microExpressionsIntensity: baseGuest.microExpressionsIntensity ?? 0.85,
      handGesturesEnabled: baseGuest.handGesturesEnabled !== false,
      handGesturesIntensity: baseGuest.handGesturesIntensity ?? 0.85,
      personalityMode: guestPMode,
      emotionalTone: guestTone,
      companyLogoDataUrl: '',
      companyLogoText: '',
    };
  }, [
    talkCfg.guestAvatarConfig,
    talkCfg.guestGender,
    talkCfg.guestVoice,
    talkCfg.guestSkinColor,
    talkCfg.guestHairColor,
    talkCfg.guestHairStyle,
    talkCfg.guestShirtColor,
    talkCfg.guestClothingStyle,
    talkCfg.guestPersonality,
    talkCfg.guestPersonalityNote,
    config.chairStyle,
    isSeatedPosture,
  ]);

  const [turns, setTurns] = useState<TalkShowTurn[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isLoadingTurn, setIsLoadingTurn] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState<'host' | 'guest' | null>(null);
  const [hostSentiment, setHostSentiment] = useState<Sentiment>(Sentiment.HAPPY);
  const [guestSentiment, setGuestSentiment] = useState<Sentiment>(Sentiment.HAPPY);
  const [liveCaption, setLiveCaption] = useState<{
    speaker: 'host' | 'guest' | 'user';
    speakerName: string;
    text: string;
    summaryPoint?: string;
  } | null>(null);
  const [sources, setSources] = useState<StudySource[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userQuestion, setUserQuestion] = useState('');
  const [isListeningToUser, setIsListeningToUser] = useState(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [topicTurnsCount, setTopicTurnsCount] = useState(0);
  const [isMenuCollapsed, setIsMenuCollapsed] = useState(false);
  const [showLiveRulers, setShowLiveRulers] = useState(false);
  const [showTopicDrawer, setShowTopicDrawer] = useState(false);
  const [showCameraDrawer, setShowCameraDrawer] = useState(false);
  const [showCustomTopicModal, setShowCustomTopicModal] = useState(false);
  const [customTopicInput, setCustomTopicInput] = useState('');
  const [customTopicStance, setCustomTopicStance] = useState('');
  const [customTopicKeepFixed, setCustomTopicKeepFixed] = useState(true);
  const [customTopicContinuous, setCustomTopicContinuous] = useState(true);
  const [isListeningCustomTopic, setIsListeningCustomTopic] = useState(false);
  const [showDebatePanel, setShowDebatePanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  // Expressive facial & hand gesture triggers for both avatars
  const [hostHandTrigger, setHostHandTrigger] = useState(0);
  const [guestHandTrigger, setGuestHandTrigger] = useState(0);
  const [hostMicroTrigger, setHostMicroTrigger] = useState(0);
  const [guestMicroTrigger, setGuestMicroTrigger] = useState(0);
  const [hostForcedMannerism, setHostForcedMannerism] = useState<{ kind: MicroExpressionKind; seq: number } | null>(null);
  const [guestForcedMannerism, setGuestForcedMannerism] = useState<{ kind: MicroExpressionKind; seq: number } | null>(null);
  const [hostContextText, setHostContextText] = useState('');
  const [guestContextText, setGuestContextText] = useState('');

  // Multi-camera TV director state
  const [manualShot, setManualShot] = useState<ManualShotOption>('auto');
  const [directorShot, setDirectorShot] = useState<CameraShot>('wide');
  const [directorCutLabel, setDirectorCutLabel] = useState<string>('Plano Geral');

  // Daily trending topics, live hot trends & current viral/regional expressions
  const [dailyTopics, setDailyTopics] = useState<TalkShowTopicPreset[]>([]);
  const [dailyDateLabel, setDailyDateLabel] = useState<string>('');
  const [isLoadingDaily, setIsLoadingDaily] = useState(false);
  const [hotTrendTopics, setHotTrendTopics] = useState<TalkShowTopicPreset[]>([]);
  const [trendPlatform, setTrendPlatform] = useState<SocialTrendPlatform>('all');
  const [trendQuery, setTrendQuery] = useState<string>('');
  const [trendSources, setTrendSources] = useState<StudySource[]>([]);
  const [trendingExpressions, setTrendingExpressions] = useState<TrendingExpression[]>(
    DEFAULT_TRENDING_EXPRESSIONS
  );
  const [isLoadingTrends, setIsLoadingTrends] = useState(false);
  const [showTrendsDrawer, setShowTrendsDrawer] = useState(false);
  const [topicSwitchBanner, setTopicSwitchBanner] = useState<string | null>(null);

  // Dynamic news images for the active agenda topic
  const [topicImages, setTopicImages] = useState<NewsImageItem[]>([]);
  const [isLoadingImages, setIsLoadingImages] = useState(false);

  const allTopics = useMemo<TalkShowTopicPreset[]>(
    () => [...hotTrendTopics, ...dailyTopics, ...TALK_SHOW_PRESETS],
    [hotTrendTopics, dailyTopics]
  );

  const trendingExpressionsRef = useRef<TrendingExpression[]>(trendingExpressions);
  trendingExpressionsRef.current = trendingExpressions;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const hostAnalyserRef = useRef<AnalyserNode | null>(null);
  const guestAnalyserRef = useRef<AnalyserNode | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeStreamRef = useRef<StreamVoiceHandle | null>(null);
  const turnSessionRef = useRef<number>(0);
  const isRunningRef = useRef(false);
  const isFetchingTurnRef = useRef(false);
  const isMountedRef = useRef(true);
  const consecutiveErrorCountRef = useRef(0);
  const turnsRef = useRef<TalkShowTurn[]>([]);
  const talkCfgRef = useRef(talkCfg);
  const allTopicsRef = useRef(allTopics);
  const hostVoiceRef = useRef(config.voice);
  const hostPersonalityRef = useRef(hostConfig.personalityMode ?? 'playful');
  const hostBioRef = useRef(hostConfig.personalityNote ?? talkCfg.hostPersonalityNote ?? '');
  const guestVoiceRef = useRef(guestConfig.voice);
  const guestPersonalityRef = useRef(guestConfig.personalityMode ?? 'balanced');
  const guestBioRef = useRef(guestConfig.personalityNote ?? talkCfg.guestPersonalityNote ?? '');
  hostPersonalityRef.current = hostConfig.personalityMode ?? 'playful';
  hostBioRef.current = hostConfig.personalityNote ?? talkCfg.hostPersonalityNote ?? '';
  guestVoiceRef.current = guestConfig.voice;
  guestPersonalityRef.current = guestConfig.personalityMode ?? 'balanced';
  guestBioRef.current = guestConfig.personalityNote ?? talkCfg.guestPersonalityNote ?? '';
  const nextSpeakerRef = useRef<'host' | 'guest'>('host');
  const pendingInterventionRef = useRef<string>('');
  const lastUserRemarkRef = useRef<string>('');
  const userFollowUpTurnsRef = useRef<number>(0);
  const speechRecRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const liveUserTranscriptRef = useRef<string>('');
  const userInputRef = useRef<HTMLInputElement | null>(null);
  const customTopicInputRef = useRef<HTMLInputElement | null>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchPromiseRef = useRef<Promise<PreparedTurn | null> | null>(null);
  const prefetchSpeakerRef = useRef<'host' | 'guest' | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const directorTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const imagesAbortRef = useRef<AbortController | null>(null);
  const topicTurnsCountRef = useRef(0);
  const seamlessTopicSwitchRef = useRef(false);
  const directorCamerasEnabledRef = useRef(directorCamerasEnabled);
  const manualShotRef = useRef(manualShot);

  turnsRef.current = turns;
  talkCfgRef.current = talkCfg;
  allTopicsRef.current = allTopics;
  hostVoiceRef.current = config.voice;
  directorCamerasEnabledRef.current = directorCamerasEnabled;
  manualShotRef.current = manualShot;

  const fetchDynamicTopicImages = useCallback(
    async (query: string, articleUrls: string[] = []) => {
      if (!query.trim()) return;
      if (imagesAbortRef.current) {
        imagesAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      imagesAbortRef.current = ctrl;
      setIsLoadingImages(true);
      try {
        const res = await fetch('/api/news/images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            query,
            urls: articleUrls.slice(0, 3),
          }),
        });
        const data = await res.json();
        if (!ctrl.signal.aborted && isMountedRef.current && res.ok && Array.isArray(data.images)) {
          setTopicImages(data.images);
        }
      } catch {
        // ignore transient image lookup failures
      } finally {
        if (!ctrl.signal.aborted && isMountedRef.current) {
          setIsLoadingImages(false);
        }
      }
    },
    []
  );

  // Dynamically load topic images whenever the topic changes or newsImagesEnabled turns ON
  useEffect(() => {
    if (!newsImagesEnabled) {
      if (imagesAbortRef.current) imagesAbortRef.current.abort();
      setIsLoadingImages(false);
      setTopicImages([]);
      return;
    }
    void fetchDynamicTopicImages(talkCfg.topic);
  }, [newsImagesEnabled, talkCfg.topic, fetchDynamicTopicImages]);

  const clearDirectorTimers = useCallback(() => {
    for (const id of directorTimersRef.current) {
      clearTimeout(id);
    }
    directorTimersRef.current = [];
  }, []);

  const invalidatePrefetch = useCallback(() => {
    if (prefetchAbortRef.current) {
      prefetchAbortRef.current.abort();
      prefetchAbortRef.current = null;
    }
    prefetchPromiseRef.current = null;
    prefetchSpeakerRef.current = null;
  }, []);

  const ensureAudioGraph = useCallback(async () => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const hostAnalyser = ctx.createAnalyser();
      hostAnalyser.fftSize = 256;
      hostAnalyser.smoothingTimeConstant = 0.05;
      hostAnalyser.connect(ctx.destination);
      hostAnalyserRef.current = hostAnalyser;

      const guestAnalyser = ctx.createAnalyser();
      guestAnalyser.fftSize = 256;
      guestAnalyser.smoothingTimeConstant = 0.05;
      guestAnalyser.connect(ctx.destination);
      guestAnalyserRef.current = guestAnalyser;
    }

    if (audioCtxRef.current.state === 'suspended') {
      await Promise.race([
        audioCtxRef.current.resume(),
        new Promise((r) => setTimeout(r, 1200)),
      ]);
    }
    return audioCtxRef.current;
  }, []);

  const stopAudioPlayback = useCallback(() => {
    // Invalidate every in-flight runNextTurn coroutine immediately so stale turns can NEVER wake up or overlap audio
    turnSessionRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    clearDirectorTimers();
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
    invalidatePrefetch();
    if (activeStreamRef.current) {
      try {
        activeStreamRef.current.stop();
      } catch {
        // ignore
      }
      activeStreamRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      activeSourceRef.current = null;
    }
    stopAllAudioOnContext(audioCtxRef.current);
    clearAudioLipSyncTimeline(hostAnalyserRef.current);
    clearAudioLipSyncTimeline(guestAnalyserRef.current);
    setActiveSpeaker(null);
    isFetchingTurnRef.current = false;
    setIsLoadingTurn(false);
    setDirectorShot('wide');
    setDirectorCutLabel('Plano Geral');
  }, [clearDirectorTimers, invalidatePrefetch]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isRunningRef.current = false;
      if (speechRecRef.current) {
        try {
          speechRecRef.current.abort();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }
      if (imagesAbortRef.current) imagesAbortRef.current.abort();
      stopAudioPlayback();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopAudioPlayback]);

  // Reset conversation neatly when main topic changes manually (unless switched seamlessly mid-show)
  const prevTopicRef = useRef(talkCfg.topic);
  useEffect(() => {
    if (prevTopicRef.current !== talkCfg.topic) {
      prevTopicRef.current = talkCfg.topic;
      topicTurnsCountRef.current = 0;
      setTopicTurnsCount(0);
      invalidatePrefetch();
      if (seamlessTopicSwitchRef.current) {
        seamlessTopicSwitchRef.current = false;
        turnsRef.current = [];
        setTurns([]);
        nextSpeakerRef.current = 'host';
      } else {
        isRunningRef.current = false;
        setIsRunning(false);
        stopAudioPlayback();
        turnsRef.current = [];
        setTurns([]);
        setLiveCaption(null);
        setSources([]);
        nextSpeakerRef.current = 'host';
      }
    }
  }, [talkCfg.topic, invalidatePrefetch, stopAudioPlayback]);

  // When debate rulers change mid-show, invalidate any prefetched turn so the very next speech uses the new mood immediately
  const prevMoodKeyRef = useRef(
    `${polemicLevel}-${unpredictabilityLevel}-${persuasionLevel}-${originalityLevel}-${turnsPerTopic}`
  );
  useEffect(() => {
    const key = `${polemicLevel}-${unpredictabilityLevel}-${persuasionLevel}-${originalityLevel}-${turnsPerTopic}`;
    if (prevMoodKeyRef.current !== key) {
      prevMoodKeyRef.current = key;
      invalidatePrefetch();
    }
  }, [polemicLevel, unpredictabilityLevel, persuasionLevel, originalityLevel, turnsPerTopic, invalidatePrefetch]);

  // Reset camera to wide immediately if user turns director cameras OFF
  useEffect(() => {
    if (!directorCamerasEnabled) {
      clearDirectorTimers();
      setDirectorShot('wide');
      setDirectorCutLabel('Câmera Fixa');
    } else if (manualShot === 'auto' && !activeSpeaker) {
      setDirectorShot('wide');
      setDirectorCutLabel('Plano Geral');
    }
  }, [directorCamerasEnabled, manualShot, activeSpeaker, clearDirectorTimers]);

  // Helper: schedule lively gestures, listening facial reaction & dynamic TV director camera cuts for a turn
  const choreographTurnVisuals = useCallback(
    (
      speaker: 'host' | 'guest',
      rhythmCue: 'fast' | 'normal' | 'dramatic',
      reactionCue: 'laugh' | 'shock' | 'skeptic' | 'nod',
      estimatedDurationMs: number,
      turnIndex: number
    ) => {
      clearDirectorTimers();
      const listener: 'host' | 'guest' = speaker === 'host' ? 'guest' : 'host';
      const reactionProfile = REACTION_MANNERISM_MAP[reactionCue] || REACTION_MANNERISM_MAP.nod;
      const pickedMannerism =
        reactionProfile.mannerisms[
          (turnIndex + Math.floor(Math.random() * reactionProfile.mannerisms.length)) %
            reactionProfile.mannerisms.length
        ];

      // 1) Immediate speaking hand gesture + facial expression burst
      const speakerMannerismPool =
        SPEAKER_EMPHASIS_MANNERISMS[rhythmCue] || SPEAKER_EMPHASIS_MANNERISMS.normal;
      const speakerEmphasisMannerism =
        speakerMannerismPool[
          (turnIndex + Math.floor(Math.random() * speakerMannerismPool.length)) %
            speakerMannerismPool.length
        ];

      const pulseSpeaker = (withEmphasisExpr = false) => {
        if (!isMountedRef.current) return;
        if (speaker === 'host') {
          setHostHandTrigger((n) => n + 1);
          setHostMicroTrigger((n) => n + 1);
          if (withEmphasisExpr) {
            setHostForcedMannerism((prev) => ({
              kind: speakerEmphasisMannerism,
              seq: (prev?.seq ?? 0) + 1,
            }));
          }
        } else {
          setGuestHandTrigger((n) => n + 1);
          setGuestMicroTrigger((n) => n + 1);
          if (withEmphasisExpr) {
            setGuestForcedMannerism((prev) => ({
              kind: speakerEmphasisMannerism,
              seq: (prev?.seq ?? 0) + 1,
            }));
          }
        }
      };

      pulseSpeaker(rhythmCue === 'dramatic');

      // Expressive gesticulation pulses every ~2.4s during speech (keeps gestures lively without mid-speech React re-render churn)
      let pulseIdx = 0;
      for (let t = 2350; t < estimatedDurationMs - 550; t += 2400) {
        const triggerEmphasis = pulseIdx === 0;
        pulseIdx += 1;
        directorTimersRef.current.push(setTimeout(() => pulseSpeaker(triggerEmphasis), t));
      }

      // 2) Reactive facial expression & hand gesture on the LISTENING avatar mid-sentence
      const reactionDelayMs = Math.min(1450, Math.max(800, Math.round(estimatedDurationMs * 0.28)));
      directorTimersRef.current.push(
        setTimeout(() => {
          if (!isMountedRef.current) return;
          if (listener === 'host') {
            setHostSentiment(reactionProfile.sentiment);
            setHostContextText(`${reactionProfile.reactionText} #${turnIndex}`);
            setHostForcedMannerism((prev) => ({ kind: pickedMannerism, seq: (prev?.seq ?? 0) + 1 }));
            setHostHandTrigger((n) => n + 1);
          } else {
            setGuestSentiment(reactionProfile.sentiment);
            setGuestContextText(`${reactionProfile.reactionText} #${turnIndex}`);
            setGuestForcedMannerism((prev) => ({ kind: pickedMannerism, seq: (prev?.seq ?? 0) + 1 }));
            setGuestHandTrigger((n) => n + 1);
          }
        }, reactionDelayMs)
      );

      // 3) Broadcast TV Multi-Camera Director Cuts (dynamic push-in to face on intense/expressive moments)
      if (!directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') {
        return;
      }

      const speakerClose: CameraShot = speaker === 'host' ? 'host-close' : 'guest-close';
      const speakerDetail: CameraShot = speaker === 'host' ? 'host-detail' : 'guest-detail';
      const speakerFace: CameraShot = speaker === 'host' ? 'host-face' : 'guest-face';
      const listenerClose: CameraShot = listener === 'host' ? 'host-close' : 'guest-close';
      const listenerFace: CameraShot = listener === 'host' ? 'host-face' : 'guest-face';
      const speakerName = speaker === 'host' ? talkCfgRef.current.hostName : talkCfgRef.current.guestName;
      const listenerName = listener === 'host' ? talkCfgRef.current.hostName : talkCfgRef.current.guestName;
      const curPolemic = Math.max(0, Math.min(100, talkCfgRef.current.polemicLevel ?? 65));
      const isHighIntensityMoment =
        rhythmCue === 'dramatic' ||
        reactionCue === 'shock' ||
        reactionCue === 'skeptic' ||
        (curPolemic >= 55 && turnIndex % 2 === 1);

      if (rhythmCue === 'dramatic') {
        setDirectorShot(speakerDetail);
        setDirectorCutLabel(`Detalhe · ${speakerName}`);
        if (estimatedDurationMs > 2300) {
          directorTimersRef.current.push(
            setTimeout(() => {
              if (!isMountedRef.current || !directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') return;
              setDirectorShot(speakerFace);
              setDirectorCutLabel(`Foco Rosto · ${speakerName}`);
            }, Math.min(1150, Math.round(estimatedDurationMs * 0.28)))
          );
        }
      } else if (rhythmCue === 'fast' && turnIndex % 2 === 1) {
        setDirectorShot(speakerFace);
        setDirectorCutLabel(`Foco Rosto · ${speakerName}`);
      } else if (turnIndex % 4 === 0) {
        setDirectorShot('wide');
        setDirectorCutLabel('Plano Geral');
        if (estimatedDurationMs > 2400) {
          directorTimersRef.current.push(
            setTimeout(() => {
              if (!isMountedRef.current || !directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') return;
              const pushShot = isHighIntensityMoment ? speakerDetail : speakerClose;
              setDirectorShot(pushShot);
              setDirectorCutLabel(
                pushShot === speakerDetail ? `Detalhe · ${speakerName}` : `Close · ${speakerName}`
              );
            }, 1150)
          );
        }
      } else {
        setDirectorShot(speakerClose);
        setDirectorCutLabel(`Close · ${speakerName}`);
        // Smooth punchline push-in onto the speaker's face on expressive moments
        if (isHighIntensityMoment && estimatedDurationMs > 2600 && estimatedDurationMs <= 3400) {
          directorTimersRef.current.push(
            setTimeout(() => {
              if (!isMountedRef.current || !directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') return;
              setDirectorShot(speakerFace);
              setDirectorCutLabel(`Foco Rosto · ${speakerName}`);
            }, Math.round(estimatedDurationMs * 0.42))
          );
        }
      }

      // Mid-turn reaction cut onto the listening avatar — uses tight Foco Rosto on shock/skeptic/laugh!
      if (estimatedDurationMs > 3200) {
        const cutToListenerAt = Math.min(2600, Math.round(estimatedDurationMs * 0.46));
        const cutBackAt = Math.min(estimatedDurationMs - 650, cutToListenerAt + 1650);
        const useTightReactionFace =
          reactionCue === 'shock' ||
          reactionCue === 'skeptic' ||
          (reactionCue === 'laugh' && curPolemic >= 50);

        directorTimersRef.current.push(
          setTimeout(() => {
            if (!isMountedRef.current || !directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') return;
            setDirectorShot(useTightReactionFace ? listenerFace : listenerClose);
            setDirectorCutLabel(
              useTightReactionFace
                ? `Foco Rosto · Reação ${listenerName}`
                : `Reação · ${listenerName}`
            );
            if (listener === 'host') {
              setHostForcedMannerism((prev) => ({ kind: pickedMannerism, seq: (prev?.seq ?? 0) + 1 }));
              setHostHandTrigger((n) => n + 1);
            } else {
              setGuestForcedMannerism((prev) => ({ kind: pickedMannerism, seq: (prev?.seq ?? 0) + 1 }));
              setGuestHandTrigger((n) => n + 1);
            }
          }, cutToListenerAt)
        );

        if (cutBackAt > cutToListenerAt + 750) {
          directorTimersRef.current.push(
            setTimeout(() => {
              if (!isMountedRef.current || !directorCamerasEnabledRef.current || manualShotRef.current !== 'auto') return;
              const finishShot: CameraShot =
                rhythmCue === 'dramatic'
                  ? speakerFace
                  : isHighIntensityMoment
                    ? speakerDetail
                    : turnIndex % 3 === 0
                      ? 'wide'
                      : speakerClose;
              setDirectorShot(finishShot);
              setDirectorCutLabel(
                finishShot === 'wide'
                  ? 'Plano Geral'
                  : finishShot === speakerFace
                    ? `Foco Rosto · ${speakerName}`
                    : finishShot === speakerDetail
                      ? `Detalhe · ${speakerName}`
                      : `Close · ${speakerName}`
              );
            }, cutBackAt)
          );
        }
      }
    },
    [clearDirectorTimers]
  );

  const playBufferForSpeaker = useCallback(
    async (decoded: AudioBuffer, speaker: 'host' | 'guest', expectedSession?: number): Promise<void> => {
      const ctx = await ensureAudioGraph();
      if (
        !isMountedRef.current ||
        (expectedSession !== undefined && turnSessionRef.current !== expectedSession)
      ) {
        return;
      }
      const targetAnalyser =
        speaker === 'host' ? hostAnalyserRef.current : guestAnalyserRef.current;
      if (!targetAnalyser) return;

      return new Promise<void>((resolve) => {
        if (
          !isMountedRef.current ||
          (expectedSession !== undefined && turnSessionRef.current !== expectedSession)
        ) {
          resolve();
          return;
        }
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        // Hard-stop any lingering stream or buffer on this AudioContext so voices NEVER overlap!
        if (activeStreamRef.current) {
          try {
            activeStreamRef.current.stop();
          } catch {
            // ignore
          }
          activeStreamRef.current = null;
        }
        if (activeSourceRef.current) {
          try {
            activeSourceRef.current.onended = null;
            activeSourceRef.current.stop();
            activeSourceRef.current.disconnect();
          } catch {
            // ignore
          }
          activeSourceRef.current = null;
        }
        stopAllAudioOnContext(ctx);
        clearAudioLipSyncTimeline(hostAnalyserRef.current);
        clearAudioLipSyncTimeline(guestAnalyserRef.current);

        const trimmed = trimAudioBufferSilence(ctx, decoded);
        const src = ctx.createBufferSource();
        src.buffer = trimmed;
        src.connect(targetAnalyser);
        activeSourceRef.current = src;
        const now = ctx.currentTime;
        // 40ms first-sample cushion prevents DAC underrun and lets Face wake up at 60fps before syllable 1 plays
        const startAt = now + 0.040;
        const expectedEndAt = startAt + trimmed.duration;
        registerAudioLipSyncBuffer(targetAnalyser, trimmed, startAt, now);
        setActiveSpeaker(speaker);

        let settled = false;
        let tailTimer: ReturnType<typeof setTimeout> | null = null;
        let unregisterStopper: (() => void) | null = null;
        const finishPlayback = () => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          if (tailTimer) {
            clearTimeout(tailTimer);
            tailTimer = null;
          }
          if (unregisterStopper) {
            unregisterStopper();
            unregisterStopper = null;
          }
          try {
            src.onended = null;
            src.stop();
            src.disconnect();
          } catch {
            // already ended/stopped
          }
          // Only clear timeline/activeSpeaker if this source is still the active one (prevents interrupting a new turn)
          if (activeSourceRef.current === src) {
            activeSourceRef.current = null;
            clearAudioLipSyncTimeline(targetAnalyser);
            if (isMountedRef.current) {
              setActiveSpeaker(null);
            }
          }
          resolve();
        };

        unregisterStopper = registerContextStopper(ctx, finishPlayback);

        const safetyTimer = setTimeout(
          finishPlayback,
          Math.max(1500, Math.ceil(trimmed.duration * 1000) + 1400)
        );
        // src.onended fires at Web Audio render-quantum end BEFORE OS/Bluetooth DAC output finishes.
        // Hold lip-sync open until the last syllable actually exits the speakers!
        src.onended = () => {
          if (settled || activeSourceRef.current !== src) {
            finishPlayback();
            return;
          }
          const remainingSpeakerMs = Math.max(
            0,
            Math.round((expectedEndAt - getSpeakerOutputTime(ctx)) * 1000)
          );
          if (remainingSpeakerMs <= 12) {
            finishPlayback();
          } else {
            tailTimer = setTimeout(finishPlayback, Math.min(320, remainingSpeakerMs));
          }
        };
        src.start(startAt);
      });
    },
    [ensureAudioGraph]
  );

  const fetchPreparedTurn = useCallback(
    async (
      speaker: 'host' | 'guest',
      historySnapshot: TalkShowTurn[],
      intervention: string,
      signal: AbortSignal,
      prefetchAudioBuffer = false,
      userFollowUp = ''
    ): Promise<PreparedTurn> => {
      const cfg = talkCfgRef.current;
      const hostVoice = hostVoiceRef.current;
      const curPolemic = Math.max(0, Math.min(100, cfg.polemicLevel ?? 65));
      const curUnpred = Math.max(0, Math.min(100, cfg.unpredictabilityLevel ?? 70));
      const curPersuasion = Math.max(0, Math.min(100, cfg.persuasionLevel ?? 70));
      const curOriginality = Math.max(0, Math.min(100, cfg.originalityLevel ?? 75));

      const guestVoice = guestVoiceRef.current || cfg.guestVoice;
      const speakerVoice =
        speaker === 'host'
          ? hostVoice
          : guestVoice === hostVoice
            ? hostVoice === 'Zephyr'
              ? 'Puck'
              : 'Zephyr'
            : guestVoice;

      const turnRes = await fetch('/api/talkshow/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          topic: cfg.topic,
          hostName: cfg.hostName,
          hostTopic: cfg.hostTopic,
          hostPersonality: hostPersonalityRef.current,
          hostPersonalityNote: hostBioRef.current,
          guestName: cfg.guestName,
          guestTopic: cfg.guestTopic,
          guestPersonality: guestPersonalityRef.current,
          guestPersonalityNote: guestBioRef.current,
          nextSpeaker: speaker,
          voice: speakerVoice,
          history: historySnapshot.slice(-8),
          userIntervention: intervention,
          userFollowUp,
          polemicLevel: curPolemic,
          unpredictabilityLevel: curUnpred,
          persuasionLevel: curPersuasion,
          originalityLevel: curOriginality,
          regionId: cfg.regionId ?? 'sp-paulista',
          speechLanguage: cfg.speechLanguage ?? 'pt-BR',
          useTrendingExpressions: cfg.useTrendingExpressions !== false,
          trendingExpressions: trendingExpressionsRef.current.map((e) => e.phrase).slice(0, 10),
        }),
      });

      const turnData = await turnRes.json();
      if (!turnRes.ok || !turnData.text) {
        throw new Error(turnData.error || 'Não foi possível gerar a próxima fala.');
      }

      const activeLang = cfg.speechLanguage ?? 'pt-BR';
      const dynamicStyle =
        typeof turnData.voiceStyle === 'string' && turnData.voiceStyle.trim()
          ? turnData.voiceStyle.trim()
          : activeLang === 'en-US'
            ? speaker === 'host'
              ? 'Charismatic, witty live TV talk show host in natural English'
              : 'Articulate, lively talk show guest in natural English'
            : speaker === 'host'
              ? 'Apresentador de talk show carismático, bem-humorado e expressivo em português do Brasil'
              : 'Convidado de talk show articulado, irônico e envolvente em português do Brasil';

      // If /api/talkshow/turn already returned synthesized gemini-4-live audioBase64, decode & trim it directly!
      let decodedBuffer: AudioBuffer | null = null;
      if (typeof turnData.audioBase64 === 'string' && turnData.audioBase64.length > 200 && !signal.aborted) {
        try {
          const ctx = await ensureAudioGraph();
          const arrayBuf = base64ToArrayBuffer(turnData.audioBase64);
          decodedBuffer = trimAudioBufferSilence(ctx, await ctx.decodeAudioData(arrayBuf.slice(0)));
        } catch {
          decodedBuffer = null;
        }
      }

      // Kick off background WAV synthesis NON-BLOCKING so text resolves in ~1s while audio decodes in parallel
      // during the current speaker's turn — eliminating multi-second stalls between debate turns!
      let audioPromise: Promise<AudioBuffer | null> | undefined;
      let abortAudioPrefetch: (() => void) | undefined;
      if (!decodedBuffer && prefetchAudioBuffer && !signal.aborted) {
        const ttsCtrl = new AbortController();
        const onParentAbort = () => ttsCtrl.abort();
        signal.addEventListener('abort', onParentAbort, { once: true });
        const ttsTimer = setTimeout(() => ttsCtrl.abort(), 14000);
        abortAudioPrefetch = () => {
          clearTimeout(ttsTimer);
          signal.removeEventListener('abort', onParentAbort);
          ttsCtrl.abort();
        };
        audioPromise = (async (): Promise<AudioBuffer | null> => {
          try {
            const ttsRes = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: ttsCtrl.signal,
              body: JSON.stringify({
                text: turnData.text,
                voice: speakerVoice,
                style: dynamicStyle,
                language: activeLang,
              }),
            });
            if (ttsRes.ok && !signal.aborted && !ttsCtrl.signal.aborted) {
              const ttsData = await ttsRes.json();
              if (ttsData.audioBase64 && !signal.aborted && !ttsCtrl.signal.aborted) {
                const ctx = await ensureAudioGraph();
                const arrayBuf = base64ToArrayBuffer(ttsData.audioBase64);
                return trimAudioBufferSilence(ctx, await ctx.decodeAudioData(arrayBuf.slice(0)));
              }
            }
          } catch {
            return null;
          } finally {
            clearTimeout(ttsTimer);
            signal.removeEventListener('abort', onParentAbort);
          }
          return null;
        })();
      }

      const safeSent: Sentiment =
        typeof turnData.sentiment === 'string' &&
        Object.values(Sentiment).includes(turnData.sentiment.toUpperCase() as Sentiment)
          ? (turnData.sentiment.toUpperCase() as Sentiment)
          : Sentiment.HAPPY;

      const rhythmCue: 'fast' | 'normal' | 'dramatic' =
        turnData.rhythmCue === 'fast' || turnData.rhythmCue === 'dramatic'
          ? turnData.rhythmCue
          : 'normal';

      const reactionCue: 'laugh' | 'shock' | 'skeptic' | 'nod' =
        turnData.reactionCue === 'laugh' ||
        turnData.reactionCue === 'shock' ||
        turnData.reactionCue === 'skeptic' ||
        turnData.reactionCue === 'nod'
          ? turnData.reactionCue
          : safeSent === Sentiment.SURPRISED
            ? 'shock'
            : safeSent === Sentiment.DOUBTFUL
              ? 'skeptic'
              : 'laugh';

      const turn: TalkShowTurn = {
        id: `${Date.now()}-${speaker}-${Math.random().toString(36).slice(2, 6)}`,
        speaker,
        speakerName: turnData.speakerName || (speaker === 'host' ? cfg.hostName : cfg.guestName),
        text: turnData.text,
        sentiment: safeSent,
        reactionCue,
        summaryPoint: turnData.summaryPoint,
        voiceStyle: dynamicStyle,
        rhythmCue,
        timestamp: Date.now(),
      };

      return {
        speaker,
        speakerVoice,
        turn,
        audioBuffer: decodedBuffer,
        audioPromise,
        abortAudioPrefetch,
        sources: Array.isArray(turnData.sources) ? turnData.sources.slice(0, 4) : [],
        rhythmCue,
        reactionCue,
        safeSent,
      };
    },
    [ensureAudioGraph]
  );

  const scheduleBackgroundPrefetch = useCallback(
    (nextSpeaker: 'host' | 'guest', updatedHistory: TalkShowTurn[], userFollowUp = '') => {
      invalidatePrefetch();
      const allowPrefetch = isRunningRef.current || Boolean(userFollowUp);
      if (!allowPrefetch || !isMountedRef.current || pendingInterventionRef.current) return;

      const pCtrl = new AbortController();
      prefetchAbortRef.current = pCtrl;
      prefetchSpeakerRef.current = nextSpeaker;

      prefetchPromiseRef.current = fetchPreparedTurn(
        nextSpeaker,
        updatedHistory,
        '',
        pCtrl.signal,
        true,
        userFollowUp
      ).catch(() => null);
    },
    [fetchPreparedTurn, invalidatePrefetch]
  );

  const applyTopicPreset = useCallback(
    (preset: TalkShowTopicPreset, keepRunning: boolean) => {
      if (!onUpdateTalkShow) return;
      seamlessTopicSwitchRef.current = keepRunning;
      invalidatePrefetch();
      topicTurnsCountRef.current = 0;
      setTopicTurnsCount(0);
      talkCfgRef.current = {
        ...talkCfgRef.current,
        topic: preset.topic,
        hostTopic: preset.hostTopic,
        guestTopic: preset.guestTopic,
      };
      onUpdateTalkShow({
        topic: preset.topic,
        hostTopic: preset.hostTopic,
        guestTopic: preset.guestTopic,
      });
      setTopicSwitchBanner(`Próxima pauta: ${preset.label}`);
      setTimeout(() => {
        if (isMountedRef.current) setTopicSwitchBanner(null);
      }, 3200);
    },
    [invalidatePrefetch, onUpdateTalkShow]
  );

  const pickNextTopicInQueue = useCallback((): TalkShowTopicPreset | null => {
    const pool = allTopicsRef.current;
    if (pool.length === 0) return null;
    const currentIdx = pool.findIndex(
      (item) => item.topic.toLowerCase() === talkCfgRef.current.topic.toLowerCase()
    );
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % pool.length : 0;
    return pool[nextIdx];
  }, []);

  const runNextTurn = useCallback(
    async (continueLoop: boolean) => {
      if (!isMountedRef.current) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Single-flight turn session mutex: any older suspended turn immediately aborts instead of overlapping audio!
      const mySession = ++turnSessionRef.current;
      setErrorMsg(null);

      const activeTurnsPerTopic = Math.max(
        2,
        Math.min(16, Math.round(talkCfgRef.current.turnsPerTopic ?? DEFAULT_TURNS_PER_TOPIC))
      );

      // Auto-rotate to the next trending/main topic after configured turnsPerTopic (never mid-user-conversation!)
      if (
        continueLoop &&
        talkCfgRef.current.autoRotateTopics !== false &&
        !pendingInterventionRef.current &&
        userFollowUpTurnsRef.current === 0 &&
        topicTurnsCountRef.current >= activeTurnsPerTopic &&
        onUpdateTalkShow
      ) {
        const nextPreset = pickNextTopicInQueue();
        if (nextPreset) {
          applyTopicPreset(nextPreset, true);
          turnsRef.current = [];
          setTurns([]);
          nextSpeakerRef.current = 'host';
        }
      }

      const speaker = nextSpeakerRef.current;
      const intervention = pendingInterventionRef.current;
      pendingInterventionRef.current = '';
      const userFollowUp =
        !intervention && userFollowUpTurnsRef.current === 1 ? lastUserRemarkRef.current : '';

      try {
        await ensureAudioGraph();
        if (!isMountedRef.current || turnSessionRef.current !== mySession) return;

        let prepared: PreparedTurn | null = null;

        if (
          !intervention &&
          prefetchPromiseRef.current &&
          prefetchSpeakerRef.current === speaker
        ) {
          const pendingPromise = prefetchPromiseRef.current;
          prefetchPromiseRef.current = null;
          prefetchSpeakerRef.current = null;
          prefetchAbortRef.current = null;

          let settledFast = false;
          const loadGuard = setTimeout(() => {
            if (!settledFast && isMountedRef.current && turnSessionRef.current === mySession) {
              setIsLoadingTurn(true);
            }
          }, 120);
          prepared = await pendingPromise;
          settledFast = true;
          clearTimeout(loadGuard);

          if (prepared) {
            const cleanPrefetch = deduplicateClientTurnText(prepared.turn.text, turnsRef.current);
            if (prepared.speaker !== speaker || cleanPrefetch.length < 14) {
              prepared.abortAudioPrefetch?.();
              prepared = null;
            } else if (cleanPrefetch !== prepared.turn.text) {
              prepared.abortAudioPrefetch?.();
              prepared = {
                ...prepared,
                turn: { ...prepared.turn, text: cleanPrefetch },
                audioBuffer: null,
                audioPromise: undefined,
                abortAudioPrefetch: undefined,
              };
            }
          }
        }

        if (!isMountedRef.current || turnSessionRef.current !== mySession) return;

        if (!prepared) {
          isFetchingTurnRef.current = true;
          setIsLoadingTurn(true);
          const ctrl = new AbortController();
          abortCtrlRef.current = ctrl;
          // Fetch text fast (~1.5s) without blocking on full WAV; voice will stream progressively in ~0.8s!
          prepared = await fetchPreparedTurn(
            speaker,
            turnsRef.current,
            intervention,
            ctrl.signal,
            false,
            userFollowUp
          );
          if (!isMountedRef.current || ctrl.signal.aborted || turnSessionRef.current !== mySession) return;
        }

        // Final safety check: if the freshly fetched turn still contains a repeated sentence, strip it or fetch one replacement
        const cleanedFetched = deduplicateClientTurnText(prepared.turn.text, turnsRef.current);
        if (cleanedFetched.length < 14 && !intervention) {
          const retryCtrl = new AbortController();
          abortCtrlRef.current = retryCtrl;
          const guardTurn: TalkShowTurn = {
            ...prepared.turn,
            id: `${Date.now()}-dedup-guard`,
          };
          const replacement = await fetchPreparedTurn(
            speaker,
            [...turnsRef.current, guardTurn].slice(-8),
            '',
            retryCtrl.signal,
            false,
            userFollowUp
          );
          if (!isMountedRef.current || retryCtrl.signal.aborted || turnSessionRef.current !== mySession) return;
          const cleanedRetry = deduplicateClientTurnText(replacement.turn.text, turnsRef.current);
          prepared = {
            ...replacement,
            turn: {
              ...replacement.turn,
              text: cleanedRetry.length >= 14 ? cleanedRetry : replacement.turn.text,
            },
            audioBuffer: cleanedRetry === replacement.turn.text ? replacement.audioBuffer : null,
          };
        } else if (cleanedFetched.length >= 14 && cleanedFetched !== prepared.turn.text) {
          prepared.abortAudioPrefetch?.();
          prepared = {
            ...prepared,
            turn: { ...prepared.turn, text: cleanedFetched },
            audioBuffer: null,
            audioPromise: undefined,
            abortAudioPrefetch: undefined,
          };
        }

        isFetchingTurnRef.current = false;
        const {
          turn: newTurn,
          speakerVoice,
          audioBuffer: directAudioBuffer,
          audioPromise,
          abortAudioPrefetch,
          sources: turnSources,
          safeSent,
          rhythmCue,
          reactionCue,
        } = prepared;
        const updatedHistory = [...turnsRef.current.slice(-14), newTurn];
        topicTurnsCountRef.current += 1;
        setTopicTurnsCount(topicTurnsCountRef.current);

        setTurns(updatedHistory);
        turnsRef.current = updatedHistory;
        setLiveCaption({
          speaker,
          speakerName: newTurn.speakerName,
          text: newTurn.text,
          summaryPoint: newTurn.summaryPoint,
        });
        if (turnSources.length > 0) {
          setSources(turnSources);
          if (talkCfgRef.current.newsImagesEnabled !== false && topicTurnsCountRef.current === 1) {
            void fetchDynamicTopicImages(
              talkCfgRef.current.topic,
              turnSources.map((s) => s.url)
            );
          }
        }

        if (speaker === 'host') {
          setHostSentiment(safeSent || Sentiment.HAPPY);
          setHostContextText(newTurn.text);
        } else {
          setGuestSentiment(safeSent || Sentiment.HAPPY);
          setGuestContextText(newTurn.text);
        }

        setIsLoadingTurn(false);
        const upcomingSpeaker: 'host' | 'guest' = speaker === 'host' ? 'guest' : 'host';
        nextSpeakerRef.current = upcomingSpeaker;

        const willRotateAfterThis =
          talkCfgRef.current.autoRotateTopics !== false &&
          userFollowUpTurnsRef.current === 0 &&
          topicTurnsCountRef.current >= activeTurnsPerTopic;

        const pendingFollowUpForNext =
          userFollowUpTurnsRef.current === 2 ? lastUserRemarkRef.current : '';
        if (
          isMountedRef.current &&
          (pendingFollowUpForNext || (continueLoop && isRunningRef.current && !willRotateAfterThis))
        ) {
          scheduleBackgroundPrefetch(upcomingSpeaker, updatedHistory, pendingFollowUpForNext);
        }

        // If background WAV prefetch is already done (or lands within 1500ms), play glitch-free pre-decoded audio from RAM!
        // Only abort and fall back to progressive /api/tts/stream if the prefetch is genuinely stalled.
        let audioBuffer: AudioBuffer | null = directAudioBuffer;
        if (!audioBuffer && audioPromise) {
          const raceCtrl = new AbortController();
          abortCtrlRef.current = raceCtrl;
          const onRaceAbort = () => abortAudioPrefetch?.();
          raceCtrl.signal.addEventListener('abort', onRaceAbort, { once: true });
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          const raceResult = await Promise.race([
            audioPromise,
            new Promise<'timeout'>((resolve) => {
              timeoutId = setTimeout(() => resolve('timeout'), 1500);
              raceCtrl.signal.addEventListener('abort', () => resolve('timeout'), { once: true });
            }),
          ]);
          if (timeoutId) clearTimeout(timeoutId);
          raceCtrl.signal.removeEventListener('abort', onRaceAbort);
          if (!isMountedRef.current || raceCtrl.signal.aborted || turnSessionRef.current !== mySession) {
            abortAudioPrefetch?.();
            return;
          }
          if (raceResult === 'timeout') {
            abortAudioPrefetch?.();
            audioBuffer = null;
          } else {
            audioBuffer = raceResult;
          }
        }

        if (!isMountedRef.current || turnSessionRef.current !== mySession) return;

        const estimatedMs = audioBuffer
          ? Math.round(audioBuffer.duration * 1000)
          : Math.max(2800, Math.min(7200, newTurn.text.length * 52));

        if (audioBuffer) {
          choreographTurnVisuals(speaker, rhythmCue, reactionCue, estimatedMs, updatedHistory.length);
          await playBufferForSpeaker(audioBuffer, speaker, mySession);
        } else {
          const ctx = await ensureAudioGraph();
          if (!isMountedRef.current || turnSessionRef.current !== mySession) return;
          const targetAnalyser =
            speaker === 'host' ? hostAnalyserRef.current : guestAnalyserRef.current;
          if (targetAnalyser) {
            // Ensure zero residual audio from previous turn before opening stream
            stopAllAudioOnContext(ctx);
            clearAudioLipSyncTimeline(hostAnalyserRef.current);
            clearAudioLipSyncTimeline(guestAnalyserRef.current);
            const playCtrl = new AbortController();
            abortCtrlRef.current = playCtrl;
            let didChoreograph = false;
            const streamHandle = playStreamingGeminiVoice({
              text: newTurn.text,
              voice: speakerVoice,
              style: newTurn.voiceStyle,
              language: talkCfgRef.current.speechLanguage ?? 'pt-BR',
              audioCtx: ctx,
              analyser: targetAnalyser,
              signal: playCtrl.signal,
              onAudioStart: () => {
                if (
                  !isMountedRef.current ||
                  playCtrl.signal.aborted ||
                  turnSessionRef.current !== mySession
                ) {
                  return;
                }
                setActiveSpeaker(speaker);
                if (!didChoreograph) {
                  didChoreograph = true;
                  choreographTurnVisuals(
                    speaker,
                    rhythmCue,
                    reactionCue,
                    estimatedMs,
                    updatedHistory.length
                  );
                }
              },
            });
            activeStreamRef.current = streamHandle;
            await streamHandle.finished;
            if (activeStreamRef.current === streamHandle) {
              activeStreamRef.current = null;
            }
            if (isMountedRef.current && turnSessionRef.current === mySession) {
              setActiveSpeaker(null);
            }
          }
        }

        if (!isMountedRef.current || turnSessionRef.current !== mySession) return;

        clearDirectorTimers();
        consecutiveErrorCountRef.current = 0;

        if (userFollowUpTurnsRef.current > 0) {
          userFollowUpTurnsRef.current -= 1;
          if (userFollowUpTurnsRef.current === 0) {
            lastUserRemarkRef.current = '';
          }
        }

        const shouldContinueDebate = continueLoop && isRunningRef.current;
        const shouldReplyWithSecondHost = userFollowUpTurnsRef.current > 0;

        if ((shouldContinueDebate || shouldReplyWithSecondHost) && isMountedRef.current) {
          const beatMs = shouldReplyWithSecondHost
            ? 55
            : rhythmCue === 'fast'
              ? 35
              : rhythmCue === 'dramatic'
                ? 140
                : 75;
          timerRef.current = setTimeout(() => {
            if (
              isMountedRef.current &&
              turnSessionRef.current === mySession &&
              (isRunningRef.current || userFollowUpTurnsRef.current > 0)
            ) {
              void runNextTurn(isRunningRef.current);
            }
          }, beatMs);
        } else if (isMountedRef.current && manualShotRef.current === 'auto') {
          setDirectorShot('wide');
          setDirectorCutLabel('Plano Geral');
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!isMountedRef.current || turnSessionRef.current !== mySession) return;
        clearDirectorTimers();
        isFetchingTurnRef.current = false;
        setIsLoadingTurn(false);
        setActiveSpeaker(null);
        if (continueLoop && isRunningRef.current && consecutiveErrorCountRef.current < 2) {
          consecutiveErrorCountRef.current += 1;
          setErrorMsg('Reconectando voz ao vivo...');
          timerRef.current = setTimeout(() => {
            if (
              isRunningRef.current &&
              isMountedRef.current &&
              turnSessionRef.current === mySession
            ) {
              setErrorMsg(null);
              void runNextTurn(true);
            }
          }, 1200);
          return;
        }
        consecutiveErrorCountRef.current = 0;
        isRunningRef.current = false;
        setIsRunning(false);
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao conduzir o Talk Show.');
      }
    },
    [
      applyTopicPreset,
      choreographTurnVisuals,
      clearDirectorTimers,
      ensureAudioGraph,
      fetchDynamicTopicImages,
      fetchPreparedTurn,
      onUpdateTalkShow,
      pickNextTopicInQueue,
      playBufferForSpeaker,
      scheduleBackgroundPrefetch,
    ]
  );

  const handleLoadDailyTopics = async () => {
    if (isLoadingDaily) return;
    setIsLoadingDaily(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/talkshow/daily-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalityLevel: talkCfgRef.current.originalityLevel ?? 75,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.topics)) {
        throw new Error(data.error || 'Falha ao buscar assuntos de hoje.');
      }
      const loaded: TalkShowTopicPreset[] = data.topics;
      setDailyTopics(loaded);
      setDailyDateLabel(typeof data.dateLabel === 'string' ? data.dateLabel : 'Hoje');
      setShowTrendsDrawer(false);
      setShowLiveRulers(false);
      setShowCameraDrawer(false);
      setShowTopicDrawer(true);
      if (Array.isArray(data.sources) && data.sources.length > 0) {
        setSources(data.sources.slice(0, 4));
      }
      if (loaded.length > 0 && !isRunningRef.current && turnsRef.current.length === 0 && onUpdateTalkShow) {
        applyTopicPreset(loaded[0], false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar a pauta do dia.');
    } finally {
      setIsLoadingDaily(false);
    }
  };

  const handleLoadHotTrends = async (options?: {
    regionId?: BrazilRegionId;
    platform?: SocialTrendPlatform;
    query?: string;
  }) => {
    if (isLoadingTrends) return;
    const chosenRegion = options?.regionId ?? talkCfgRef.current.regionId ?? 'sp-paulista';
    const chosenPlatform = options?.platform ?? trendPlatform;
    const chosenQuery = (options?.query !== undefined ? options.query : trendQuery).trim();

    if (options?.platform) {
      setTrendPlatform(options.platform);
    }
    setShowTrendsDrawer(true);
    setShowTopicDrawer(false);
    setShowCameraDrawer(false);
    setShowLiveRulers(false);
    setIsLoadingTrends(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/trends/hot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          regionId: chosenRegion,
          platform: chosenPlatform,
          query: chosenQuery || undefined,
          originalityLevel: talkCfgRef.current.originalityLevel ?? 75,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao buscar trends do Instagram e X.');
      }
      if (Array.isArray(data.topics)) {
        setHotTrendTopics(data.topics);
      }
      if (Array.isArray(data.trendingExpressions) && data.trendingExpressions.length > 0) {
        setTrendingExpressions(data.trendingExpressions);
      }
      if (typeof data.dateLabel === 'string') {
        setDailyDateLabel(data.dateLabel);
      }
      if (Array.isArray(data.sources)) {
        const cleanSources = data.sources.slice(0, 6);
        setTrendSources(cleanSources);
        if (cleanSources.length > 0) {
          setSources(cleanSources.slice(0, 4));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível buscar trends do Instagram e X agora.');
    } finally {
      setIsLoadingTrends(false);
    }
  };

  const handleChangeRegion = (nextRegion: BrazilRegionId) => {
    if (!onUpdateTalkShow) return;
    invalidatePrefetch();
    talkCfgRef.current = { ...talkCfgRef.current, regionId: nextRegion };
    onUpdateTalkShow({ regionId: nextRegion });
    const prof = getRegionProfile(nextRegion);
    setTopicSwitchBanner(`Sotaque & Expressões: ${prof.label}`);
    setTimeout(() => {
      if (isMountedRef.current) setTopicSwitchBanner(null);
    }, 3000);
  };

  const handleNextTopicClick = () => {
    const nextPreset = pickNextTopicInQueue();
    if (!nextPreset) return;
    const wasLive = isRunningRef.current;
    if (wasLive) {
      stopAudioPlayback();
      applyTopicPreset(nextPreset, true);
      turnsRef.current = [];
      setTurns([]);
      nextSpeakerRef.current = 'host';
      isRunningRef.current = true;
      setIsRunning(true);
      timerRef.current = setTimeout(() => {
        if (isRunningRef.current && isMountedRef.current) {
          void runNextTurn(true);
        }
      }, 120);
    } else {
      applyTopicPreset(nextPreset, false);
    }
  };

  const handleSelectTopicFromDrawer = (preset: TalkShowTopicPreset, startNow = false) => {
    const shouldStart = startNow || isRunningRef.current;
    setShowTopicDrawer(false);
    setShowTrendsDrawer(false);
    if (shouldStart) {
      stopAudioPlayback();
      applyTopicPreset(preset, true);
      turnsRef.current = [];
      setTurns([]);
      nextSpeakerRef.current = 'host';
      isRunningRef.current = true;
      setIsRunning(true);
      timerRef.current = setTimeout(() => {
        if (isRunningRef.current && isMountedRef.current) {
          void runNextTurn(true);
        }
      }, 120);
    } else {
      applyTopicPreset(preset, true);
    }
  };

  const handleToggleDebate = useCallback(() => {
    if (isRunningRef.current) {
      isRunningRef.current = false;
      setIsRunning(false);
      stopAudioPlayback();
    } else {
      stopAudioPlayback();
      isRunningRef.current = true;
      setIsRunning(true);
      void runNextTurn(true);
    }
  }, [runNextTurn, stopAudioPlayback]);

  const handleStartIntenseDebate = useCallback(() => {
    const nextPersuasion = Math.max(talkCfgRef.current.persuasionLevel ?? 70, 85);
    const nextPolemic = Math.max(talkCfgRef.current.polemicLevel ?? 65, 70);
    if (onUpdateTalkShow) {
      talkCfgRef.current = {
        ...talkCfgRef.current,
        persuasionLevel: nextPersuasion,
        polemicLevel: nextPolemic,
      };
      onUpdateTalkShow({
        persuasionLevel: nextPersuasion,
        polemicLevel: nextPolemic,
      });
    }
    invalidatePrefetch();
    if (!isRunningRef.current) {
      stopAudioPlayback();
      isRunningRef.current = true;
      setIsRunning(true);
      void runNextTurn(true);
    }
  }, [invalidatePrefetch, onUpdateTalkShow, runNextTurn, stopAudioPlayback]);

  const handleSingleTurn = useCallback(() => {
    if (isFetchingTurnRef.current || isLoadingTurn || activeSpeaker) return;
    stopAudioPlayback();
    isFetchingTurnRef.current = true;
    isRunningRef.current = false;
    setIsRunning(false);
    void runNextTurn(false);
  }, [activeSpeaker, isLoadingTurn, runNextTurn, stopAudioPlayback]);

  const handleCloseDebatePanel = useCallback(() => {
    setShowDebatePanel(false);
  }, []);

  const stopVoiceCapture = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setIsListeningToUser(false);
    setIsListeningCustomTopic(false);
    setLiveUserTranscript('');
    liveUserTranscriptRef.current = '';
  }, []);

  const dispatchUserConversation = useCallback(
    (rawMessage: string) => {
      const q = rawMessage.trim();
      if (!q || !isMountedRef.current) return;
      setErrorMsg(null);
      stopAudioPlayback();

      const userTurn: TalkShowTurn = {
        id: `${Date.now()}-user`,
        speaker: 'user',
        speakerName: 'Você',
        text: q,
        timestamp: Date.now(),
      };
      const nextTurns = [...turnsRef.current.slice(-14), userTurn];
      turnsRef.current = nextTurns;
      setTurns(nextTurns);
      setLiveCaption({
        speaker: 'user',
        speakerName: 'Você',
        text: q,
        summaryPoint: `${talkCfgRef.current.hostName} e ${talkCfgRef.current.guestName} respondendo agora...`,
      });

      pendingInterventionRef.current = q;
      lastUserRemarkRef.current = q;
      // Ensure BOTH reporters respond consecutively to what you just said!
      userFollowUpTurnsRef.current = 2;
      invalidatePrefetch();

      void runNextTurn(isRunningRef.current);
    },
    [invalidatePrefetch, runNextTurn, stopAudioPlayback]
  );

  const handleToggleUserVoiceChat = useCallback(() => {
    if (isListeningToUser) {
      const buffered = liveUserTranscriptRef.current.trim();
      stopVoiceCapture();
      if (buffered) {
        dispatchUserConversation(buffered);
      }
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onstart: (() => void) | null;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onstart: (() => void) | null;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };

    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      setErrorMsg('Reconhecimento de voz indisponível neste navegador — digite sua mensagem abaixo para falar com os 2 repórteres.');
      userInputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    stopAudioPlayback();
    // Unlock Web Audio right on the user click gesture so both replies speak immediately!
    void ensureAudioGraph();

    let dispatched = false;
    const rec = new SpeechRecCtor();
    rec.lang = talkCfgRef.current.speechLanguage === 'en-US' ? 'en-US' : 'pt-BR';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (!isMountedRef.current) return;
      setIsListeningToUser(true);
      setLiveUserTranscript('');
      liveUserTranscriptRef.current = '';
    };

    rec.onresult = (ev) => {
      if (!isMountedRef.current) return;
      let interim = '';
      let finalChunk = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interim += transcript;
        }
      }
      const combined = (finalChunk || interim).trim();
      liveUserTranscriptRef.current = combined;
      setLiveUserTranscript(combined);

      if (finalChunk.trim() && !dispatched) {
        dispatched = true;
        speechRecRef.current = null;
        setIsListeningToUser(false);
        setLiveUserTranscript('');
        liveUserTranscriptRef.current = '';
        dispatchUserConversation(finalChunk.trim());
      }
    };

    rec.onerror = (ev) => {
      if (!isMountedRef.current) return;
      speechRecRef.current = null;
      setIsListeningToUser(false);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setErrorMsg('Permita o microfone no navegador ou digite abaixo para conversar com os 2 repórteres.');
      } else if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setErrorMsg('Não foi possível captar sua voz agora. Tente novamente ou digite abaixo.');
      }
    };

    rec.onend = () => {
      if (!isMountedRef.current) return;
      speechRecRef.current = null;
      setIsListeningToUser(false);
      const leftover = liveUserTranscriptRef.current.trim();
      setLiveUserTranscript('');
      liveUserTranscriptRef.current = '';
      if (leftover && !dispatched) {
        dispatched = true;
        dispatchUserConversation(leftover);
      }
    };

    speechRecRef.current = rec;
    try {
      rec.start();
    } catch {
      speechRecRef.current = null;
      setIsListeningToUser(false);
      setErrorMsg('Microfone ocupado — tente clicar em Conversar novamente ou digite abaixo.');
    }
  }, [dispatchUserConversation, ensureAudioGraph, isListeningToUser, stopAudioPlayback, stopVoiceCapture]);

  const handleReset = () => {
    isRunningRef.current = false;
    setIsRunning(false);
    stopVoiceCapture();
    userFollowUpTurnsRef.current = 0;
    lastUserRemarkRef.current = '';
    pendingInterventionRef.current = '';
    stopAudioPlayback();
    turnsRef.current = [];
    topicTurnsCountRef.current = 0;
    setTopicTurnsCount(0);
    setTurns([]);
    setLiveCaption(null);
    setSources([]);
    setErrorMsg(null);
    nextSpeakerRef.current = 'host';
  };

  const handleStartCustomTopicConversation = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const cleanTopic = customTopicInput.trim();
      if (!cleanTopic || !isMountedRef.current) return;
      const cleanStance = customTopicStance.trim();

      setErrorMsg(null);
      stopVoiceCapture();
      stopAudioPlayback();
      invalidatePrefetch();
      void ensureAudioGraph();

      const hostAngle = `Defende uma visão envolvente, prática e provocativa sobre "${cleanTopic}", trazendo exemplos concretos e conversando diretamente com o espectador que sugeriu o tema.`;
      const guestAngle = `Traz o contraponto crítico, criativo e bem-humorado sobre "${cleanTopic}", desafiando argumentos óbvios e dialogando direto com o espectador que sugeriu o tema.`;

      const nextAutoRotate = customTopicKeepFixed
        ? false
        : (talkCfgRef.current.autoRotateTopics ?? true);

      talkCfgRef.current = {
        ...talkCfgRef.current,
        topic: cleanTopic,
        hostTopic: hostAngle,
        guestTopic: guestAngle,
        autoRotateTopics: nextAutoRotate,
      };
      if (onUpdateTalkShow) {
        seamlessTopicSwitchRef.current = true;
        onUpdateTalkShow({
          topic: cleanTopic,
          hostTopic: hostAngle,
          guestTopic: guestAngle,
          autoRotateTopics: nextAutoRotate,
        });
      }

      const displayMessage = cleanStance
        ? `Assunto sugerido: ${cleanTopic} — “${cleanStance}”`
        : `Assunto sugerido por você: ${cleanTopic}`;

      const userTurn: TalkShowTurn = {
        id: `${Date.now()}-user-topic`,
        speaker: 'user',
        speakerName: 'Você',
        text: displayMessage,
        timestamp: Date.now(),
      };

      topicTurnsCountRef.current = 0;
      setTopicTurnsCount(0);
      nextSpeakerRef.current = 'host';
      turnsRef.current = [userTurn];
      setTurns([userTurn]);
      setLiveCaption({
        speaker: 'user',
        speakerName: 'Você',
        text: displayMessage,
        summaryPoint: `${talkCfgRef.current.hostName} e ${talkCfgRef.current.guestName} abrindo conversa sobre seu assunto...`,
      });

      const openingPrompt = cleanStance
        ? `O espectador sugeriu este assunto próprio para conversar com vocês: "${cleanTopic}". Comentário inicial dele(a): "${cleanStance}". Acolham o tema com entusiasmo, respondam diretamente a ele(a) e debatam entre vocês.`
        : `O espectador sugeriu este assunto próprio para conversar com vocês: "${cleanTopic}". Abram o papo agradecendo a sugestão, conversem diretamente com ele(a) e tragam visões contrastantes e originais sobre o tema.`;

      pendingInterventionRef.current = openingPrompt;
      lastUserRemarkRef.current = openingPrompt;
      userFollowUpTurnsRef.current = 2;

      setShowCustomTopicModal(false);
      setCustomTopicInput('');
      setCustomTopicStance('');
      setTopicSwitchBanner(`Seu assunto no ar: ${cleanTopic}`);
      setTimeout(() => {
        if (isMountedRef.current) setTopicSwitchBanner(null);
      }, 3400);

      isRunningRef.current = customTopicContinuous;
      setIsRunning(customTopicContinuous);
      void runNextTurn(customTopicContinuous);
    },
    [
      customTopicContinuous,
      customTopicInput,
      customTopicKeepFixed,
      customTopicStance,
      ensureAudioGraph,
      invalidatePrefetch,
      onUpdateTalkShow,
      runNextTurn,
      stopAudioPlayback,
      stopVoiceCapture,
    ]
  );

  const handleDictateCustomTopic = useCallback(() => {
    if (isListeningCustomTopic) {
      stopVoiceCapture();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onstart: (() => void) | null;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        onstart: (() => void) | null;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };

    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      setErrorMsg('Reconhecimento de voz indisponível neste navegador — digite seu assunto no campo.');
      customTopicInputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    stopVoiceCapture();

    const rec = new SpeechRecCtor();
    rec.lang = talkCfgRef.current.speechLanguage === 'en-US' ? 'en-US' : 'pt-BR';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (isMountedRef.current) setIsListeningCustomTopic(true);
    };
    rec.onresult = (ev) => {
      if (!isMountedRef.current) return;
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0]?.transcript || '';
      }
      const clean = transcript.trim();
      if (clean) setCustomTopicInput(clean);
    };
    rec.onerror = (ev) => {
      if (!isMountedRef.current) return;
      speechRecRef.current = null;
      setIsListeningCustomTopic(false);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setErrorMsg('Permita o microfone no navegador ou digite o assunto diretamente.');
      }
    };
    rec.onend = () => {
      if (!isMountedRef.current) return;
      speechRecRef.current = null;
      setIsListeningCustomTopic(false);
    };

    speechRecRef.current = rec;
    try {
      rec.start();
    } catch {
      speechRecRef.current = null;
      setIsListeningCustomTopic(false);
    }
  }, [isListeningCustomTopic, stopVoiceCapture]);

  const handleSendIntervention = (e: React.FormEvent) => {
    e.preventDefault();
    const q = userQuestion.trim();
    if (!q) return;
    setUserQuestion('');
    dispatchUserConversation(q);
  };

  const hostAvatarHeight = resolveAvatarHeight(hostConfig);
  const guestAvatarHeight = resolveAvatarHeight(guestConfig);
  const stageMaxHeightScale = Math.max(1.08, hostAvatarHeight, guestAvatarHeight);

  const effectiveCam = Math.max(0.62, Math.min(1, cameraHeight));
  const stageAvatarVb = useMemo(
    () => computeAvatarViewBox(effectiveCam, stageMaxHeightScale),
    [effectiveCam, stageMaxHeightScale]
  );

  const resolvedCameraShot: CameraShot = useMemo(() => {
    if (!directorCamerasEnabled) return 'wide';
    if (manualShot === 'wide') return 'wide';
    if (manualShot === 'host-close') return 'host-close';
    if (manualShot === 'guest-close') return 'guest-close';
    if (manualShot === 'detail') {
      return activeSpeaker === 'guest' ? 'guest-detail' : 'host-detail';
    }
    if (manualShot === 'face') {
      return activeSpeaker === 'guest' ? 'guest-face' : 'host-face';
    }
    return directorShot;
  }, [directorCamerasEnabled, manualShot, activeSpeaker, directorShot]);

  const cameraTransformStyle = useMemo(
    () =>
      getCameraTransformStyle(
        resolvedCameraShot,
        isSeatedPosture,
        effectiveCam,
        stageMaxHeightScale,
        hostAvatarHeight,
        guestAvatarHeight
      ),
    [
      resolvedCameraShot,
      isSeatedPosture,
      effectiveCam,
      stageMaxHeightScale,
      hostAvatarHeight,
      guestAvatarHeight,
    ]
  );

  const closeAllHeaderDrawers = useCallback(() => {
    setShowTrendsDrawer(false);
    setShowTopicDrawer(false);
    setShowLiveRulers(false);
    setShowCameraDrawer(false);
    setShowCustomTopicModal(false);
  }, []);

  useEffect(() => {
    if (
      !showTrendsDrawer &&
      !showTopicDrawer &&
      !showLiveRulers &&
      !showCameraDrawer &&
      !showCustomTopicModal
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllHeaderDrawers();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showTrendsDrawer,
    showTopicDrawer,
    showLiveRulers,
    showCameraDrawer,
    showCustomTopicModal,
    closeAllHeaderDrawers,
  ]);

  const showCenterMonitor = newsImagesEnabled && resolvedCameraShot === 'wide';

  return (
    <div className="relative flex flex-col w-full h-full overflow-hidden bg-slate-950 rounded-xl border border-white/10">
      {/* BAND 1: Compact Broadcast Header Strip (Collapsible to free 100% of stage!) */}
      {isMenuCollapsed ? (
        <div className="absolute top-2 left-2 z-30 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsMenuCollapsed(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-950/95 hover:bg-slate-900 text-amber-300 border border-amber-500/50 shadow-lg cursor-pointer transition-colors"
            title="Mostrar menu completo do Talk Show"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span>Menu</span>
          </button>
          <span className="hidden sm:inline-block max-w-[260px] truncate px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-950/92 text-slate-200 border border-white/10">
            {talkCfg.topic}
          </span>
        </div>
      ) : (
      <div className="relative z-30 shrink-0 w-full px-2.5 py-1 border-b border-white/10 bg-slate-950/96">
        <div className="flex items-center justify-between gap-2 flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="min-w-[110px] flex-1 flex items-center gap-2 overflow-hidden">
            <span className="hidden lg:inline-block shrink-0 text-[10px] font-orbitron uppercase tracking-wider text-amber-400">
              {talkCfg.hostName} &amp; {talkCfg.guestName}
            </span>
            <button
              type="button"
              onClick={() => {
                setShowTrendsDrawer(false);
                setShowLiveRulers(false);
                setShowCameraDrawer(false);
                setShowTopicDrawer((v) => !v);
              }}
              className="min-w-0 text-left text-xs text-white hover:text-amber-200 font-semibold truncate cursor-pointer transition-colors"
              title={`Pauta atual: ${talkCfg.topic} (clique para trocar)`}
            >
              {talkCfg.topic}
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0 flex-nowrap">
            {onUpdateTalkShow && (
              <select
                aria-label="Escolher região e expressões locais"
                value={regionId}
                onChange={(e) => handleChangeRegion(e.target.value as BrazilRegionId)}
                className="px-1.5 py-1 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-amber-200 border border-amber-500/40 cursor-pointer focus:outline-none focus:border-amber-400 max-w-[140px] truncate"
                title={`Região atual: ${activeRegion.label} (${activeRegion.expressions.slice(0, 4).join(', ')})`}
              >
                <optgroup label="Brasil" className="bg-slate-950 text-amber-300">
                  {BRAZIL_ONLY_REGIONS.map((reg) => (
                    <option key={reg.id} value={reg.id} className="bg-slate-900 text-slate-100">
                      {reg.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Estados Unidos (América)" className="bg-slate-950 text-sky-300">
                  {US_ONLY_REGIONS.map((reg) => (
                    <option key={reg.id} value={reg.id} className="bg-slate-900 text-slate-100">
                      {reg.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}

            {onUpdateTalkShow && (
              <div
                className="inline-flex items-center rounded-md border border-sky-500/40 bg-slate-900 overflow-hidden shrink-0"
                role="group"
                aria-label="Idioma do debate"
                title="Escolher idioma da conversa: PT (Português / Faria Lima) ou EN (Inglês com expressões da região)"
              >
                <button
                  type="button"
                  onClick={() => {
                    invalidatePrefetch();
                    talkCfgRef.current = { ...talkCfgRef.current, speechLanguage: 'pt-BR' };
                    onUpdateTalkShow({ speechLanguage: 'pt-BR' });
                  }}
                  className={`px-1.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                    (talkCfg.speechLanguage ?? 'pt-BR') === 'pt-BR'
                      ? 'bg-emerald-500/30 text-emerald-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  PT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    invalidatePrefetch();
                    talkCfgRef.current = { ...talkCfgRef.current, speechLanguage: 'en-US' };
                    onUpdateTalkShow({ speechLanguage: 'en-US' });
                  }}
                  className={`px-1.5 py-1 text-[11px] font-bold cursor-pointer transition-colors border-l border-slate-700/80 ${
                    talkCfg.speechLanguage === 'en-US'
                      ? 'bg-sky-500/35 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  EN
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (showTrendsDrawer) {
                  setShowTrendsDrawer(false);
                } else {
                  setShowTopicDrawer(false);
                  setShowLiveRulers(false);
                  setShowCameraDrawer(false);
                  setShowTrendsDrawer(true);
                  if (hotTrendTopics.length === 0 && !isLoadingTrends) {
                    void handleLoadHotTrends();
                  }
                }
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                showTrendsDrawer
                  ? 'bg-rose-500/30 text-rose-100 border-rose-400/80'
                  : 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-500/50'
              }`}
              title="Pesquisar trends em alta no Instagram e no X (Twitter) para selecionar no debate"
            >
              {isLoadingTrends ? 'Buscando IG/X...' : 'Trends IG & X'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (showTopicDrawer) {
                  setShowTopicDrawer(false);
                } else {
                  setShowTrendsDrawer(false);
                  setShowLiveRulers(false);
                  setShowCameraDrawer(false);
                  setShowTopicDrawer(true);
                  if (dailyTopics.length === 0 && !isLoadingDaily) {
                    void handleLoadDailyTopics();
                  }
                }
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                showTopicDrawer
                  ? 'bg-amber-500/30 text-amber-100 border-amber-400/70'
                  : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-500/50'
              }`}
              title="Abrir pauta do dia e temas do debate"
            >
              {isLoadingDaily ? 'Pautas...' : 'Pautas'}
            </button>

            {onUpdateTalkShow && (
              <button
                type="button"
                onClick={handleNextTopicClick}
                className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700 whitespace-nowrap cursor-pointer transition-colors"
                title="Passar imediatamente para o próximo assunto da pauta"
              >
                Próximo
              </button>
            )}

            {onUpdateTalkShow && (
              <button
                type="button"
                onClick={() => onUpdateTalkShow({ newsImagesEnabled: !newsImagesEnabled })}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                  newsImagesEnabled
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                }`}
                title="Ligar ou desligar imagens do debate"
              >
                {newsImagesEnabled ? 'Imgs: On' : 'Imgs: Off'}
              </button>
            )}

            {onUpdateTalkShow && (
              <button
                type="button"
                onClick={() => {
                  setShowTrendsDrawer(false);
                  setShowTopicDrawer(false);
                  setShowLiveRulers(false);
                  setShowCameraDrawer((v) => !v);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                  showCameraDrawer
                    ? 'bg-cyan-500/30 text-cyan-100 border-cyan-400/70'
                    : directorCamerasEnabled
                      ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-500/50'
                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                }`}
                title={`Direção de câmeras e estúdio (${directorCamerasEnabled ? directorCutLabel : 'Câmera Fixa'})`}
              >
                {directorCamerasEnabled ? `Câm · ${directorCutLabel.split(' · ')[0]}` : 'Câm: Fixa'}
              </button>
            )}

            {onUpdateTalkShow && (
              <button
                type="button"
                onClick={() => {
                  setShowTrendsDrawer(false);
                  setShowTopicDrawer(false);
                  setShowCameraDrawer(false);
                  setShowLiveRulers((v) => !v);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                  showLiveRulers
                    ? 'bg-amber-500/25 text-amber-100 border-amber-400/70'
                    : 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-slate-700'
                }`}
                title={`Deboche ${polemicLevel}% · Surpresa ${unpredictabilityLevel}% · Persuasão ${persuasionLevel}% · Originalidade ${originalityLevel}% · ${turnsPerTopic} falas/assunto`}
              >
                Réguas
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowDebatePanel((v) => !v)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                showDebatePanel
                  ? 'bg-rose-500/25 text-rose-100 border-rose-400/70'
                  : 'bg-slate-900 hover:bg-slate-800 text-rose-300 border-slate-700'
              }`}
              title="Abrir ou ocultar o painel de debate com régua de argumentos"
            >
              Debate
            </button>

            <button
              type="button"
              onClick={onExitTalkShow}
              className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap cursor-pointer transition-colors"
              title="Voltar para modo de 1 repórter"
            >
              1 Avatar
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllHeaderDrawers();
                setIsMenuCollapsed(true);
              }}
              className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 whitespace-nowrap cursor-pointer transition-colors"
              title="Ocultar menu para liberar 100% da tela"
              aria-label="Ocultar menu"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Floating TV Director Camera & Studio Overlay Drawer (zero vertical height when closed!) */}
        {showCameraDrawer && onUpdateTalkShow && (
          <div className="absolute top-full left-0 right-0 z-40 px-3 py-2 bg-slate-950/96 border-b border-cyan-500/35 shadow-2xl backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !directorCamerasEnabled;
                    onUpdateTalkShow({ directorCamerasEnabled: nextVal });
                    if (nextVal) setManualShot('auto');
                  }}
                  className={`px-2 py-0.5 rounded font-semibold border cursor-pointer transition-colors ${
                    directorCamerasEnabled
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/60'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  {directorCamerasEnabled ? 'Câmeras: On' : 'Câmera Fixa'}
                </button>
                {directorCamerasEnabled &&
                  (
                    [
                      { id: 'auto', label: 'Direção Auto' },
                      { id: 'wide', label: 'Geral' },
                      { id: 'host-close', label: `Close ${talkCfg.hostName}` },
                      { id: 'guest-close', label: `Close ${talkCfg.guestName}` },
                      { id: 'detail', label: 'Detalhe' },
                      { id: 'face', label: 'Foco Rosto' },
                    ] as Array<{ id: ManualShotOption; label: string }>
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => {
                        setManualShot(cam.id);
                        if (cam.id === 'wide') setDirectorCutLabel('Plano Geral');
                        else if (cam.id === 'host-close') setDirectorCutLabel(`Close · ${talkCfg.hostName}`);
                        else if (cam.id === 'guest-close') setDirectorCutLabel(`Close · ${talkCfg.guestName}`);
                        else if (cam.id === 'detail') setDirectorCutLabel('Detalhe Expressão');
                        else if (cam.id === 'face') setDirectorCutLabel('Foco Rosto');
                        else setDirectorCutLabel('Direção Auto');
                      }}
                      className={`px-2 py-0.5 rounded font-semibold border cursor-pointer transition-colors ${
                        manualShot === cam.id
                          ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/60'
                          : 'bg-slate-900/80 hover:bg-slate-800 text-slate-300 border-slate-700/80'
                      }`}
                    >
                      {cam.label}
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTalkShow({ posture: isSeatedPosture ? 'standing' : 'seated' })
                  }
                  className="px-2 py-0.5 rounded font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-200 border border-slate-700 cursor-pointer"
                >
                  Postura: {isSeatedPosture ? 'Sentados' : 'Em Pé'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateTalkShow({ autoRotateTopics: !autoRotateTopics })}
                  className={`px-2 py-0.5 rounded border font-semibold cursor-pointer transition-colors ${
                    autoRotateTopics
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                      : 'bg-slate-900/80 text-slate-400 border-slate-700'
                  }`}
                >
                  {autoRotateTopics ? 'Rodar Pauta: Auto' : 'Pauta Fixa'}
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-2 py-0.5 rounded font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  Config
                </button>
                <button
                  type="button"
                  onClick={() => setShowCameraDrawer(false)}
                  className="px-2 py-0.5 rounded font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 cursor-pointer"
                >
                  ✕ Fechar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Live Instagram & X Trends Drawer (Floating overlay so it never squashes avatars) */}
        {showTrendsDrawer && (
          <div className="absolute top-full left-0 right-0 z-40 px-3 py-2.5 bg-slate-950/98 border-b border-rose-500/35 shadow-2xl max-h-[68vh] overflow-y-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  Trends em Alta · Instagram &amp; X · {activeRegion.shortLabel}
                </span>
                {dailyDateLabel && (
                  <span className="text-[10px] text-slate-400">({dailyDateLabel})</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {onUpdateTalkShow && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTalkShow({ useTrendingExpressions: !useTrendingExpressions })
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                      useTrendingExpressions
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {useTrendingExpressions ? 'Gírias Atuais: On' : 'Gírias Atuais: Off'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTrendsDrawer(false)}
                  className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 cursor-pointer"
                >
                  ✕ Fechar
                </button>
              </div>
            </div>

            {/* Platform Filter + Live Search Form for Instagram & X */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLoadHotTrends({ platform: trendPlatform, query: trendQuery });
              }}
              className="flex flex-wrap items-center gap-2 pb-2 border-b border-white/10"
            >
              <div className="inline-flex rounded-md overflow-hidden border border-slate-700/90 bg-slate-900 shrink-0">
                {(
                  [
                    { id: 'all', label: 'IG + X' },
                    { id: 'instagram', label: 'Instagram' },
                    { id: 'x', label: 'X (Twitter)' },
                  ] as const
                ).map((tab, idx) => {
                  const active = trendPlatform === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={isLoadingTrends}
                      onClick={() => void handleLoadHotTrends({ platform: tab.id, query: trendQuery })}
                      className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                        idx > 0 ? 'border-l border-slate-700/80' : ''
                      } ${
                        active
                          ? tab.id === 'instagram'
                            ? 'bg-pink-600/35 text-pink-100'
                            : tab.id === 'x'
                              ? 'bg-sky-600/35 text-sky-100'
                              : 'bg-rose-500/35 text-white'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={trendQuery}
                onChange={(e) => setTrendQuery(e.target.value)}
                placeholder="Filtrar assunto/nicho (ex: futebol, famosos, tech, economia...)"
                className="flex-1 min-w-[200px] px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-rose-400"
              />

              <button
                type="submit"
                disabled={isLoadingTrends}
                className="px-3 py-1 rounded-md text-[11px] font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isLoadingTrends ? 'Pesquisando...' : 'Pesquisar Agora'}
              </button>
            </form>

            {/* Hot Viral Topics from Instagram & X ready to select or launch immediately */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  {trendPlatform === 'instagram'
                    ? 'Bombando no Instagram Agora'
                    : trendPlatform === 'x'
                      ? 'Trending Topics no X Agora'
                      : 'Assuntos Bombando no Instagram & X Agora'}
                  {trendQuery.trim() ? ` · "${trendQuery.trim()}"` : ''}
                </div>
                <span className="text-[10px] text-slate-400">
                  Clique em um card para selecionar no debate
                </span>
              </div>

              {isLoadingTrends && hotTrendTopics.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-300 bg-slate-900/70 rounded-lg border border-slate-800">
                  Pesquisando trends em tempo real no Instagram e no X...
                </div>
              ) : hotTrendTopics.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400 bg-slate-900/70 rounded-lg border border-slate-800">
                  Clique em <strong className="text-rose-200">Pesquisar Agora</strong> para buscar os assuntos em alta no Instagram e no X.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {hotTrendTopics.map((preset) => {
                    const isCurrent = preset.topic === talkCfg.topic;
                    const plat = preset.platform ?? 'both';
                    const platBadge =
                      plat === 'instagram'
                        ? { text: 'Instagram', cls: 'bg-pink-500/20 text-pink-200 border-pink-400/40' }
                        : plat === 'x'
                          ? { text: 'X', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' }
                          : { text: 'IG + X', cls: 'bg-violet-500/20 text-violet-200 border-violet-400/40' };
                    return (
                      <div
                        key={`hot-${preset.label}-${preset.topic}`}
                        className={`flex flex-col justify-between p-2.5 rounded-lg border text-xs transition-colors ${
                          isCurrent
                            ? 'bg-rose-500/20 border-rose-400 text-white'
                            : 'bg-slate-900/95 hover:bg-slate-800/95 border-slate-700/80 text-slate-200'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide border ${platBadge.cls}`}>
                              {platBadge.text}
                            </span>
                            {preset.hashtag ? (
                              <span className="text-[10px] font-semibold text-amber-300 truncate">
                                {preset.hashtag}
                              </span>
                            ) : preset.category ? (
                              <span className="text-[10px] text-rose-300 shrink-0">{preset.category}</span>
                            ) : null}
                          </div>
                          <div className="font-bold text-slate-100 leading-snug">{preset.label}</div>
                          <div className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                            {preset.topic}
                          </div>
                          {preset.buzzNote && (
                            <div className="text-[10px] text-slate-400 leading-snug line-clamp-2">
                              {preset.buzzNote}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-2 pt-1.5 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() => handleSelectTopicFromDrawer(preset, false)}
                            className="flex-1 px-2 py-1 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 cursor-pointer transition-colors"
                          >
                            {isCurrent ? 'Pauta Atual' : 'Selecionar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectTopicFromDrawer(preset, true)}
                            className="flex-1 px-2 py-1 rounded text-[10px] font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer transition-colors"
                          >
                            Debater Agora
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Expressões da Região + Atuais em Alta (clickable to inject live into the debate!) */}
            <div className="pt-1 border-t border-white/10">
              <div className="text-[10px] font-semibold text-slate-300 mb-1">
                Expressões em Alta nas Redes &amp; de {activeRegion.shortLabel} (clique para jogar na conversa):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeRegion.expressions.slice(0, 5).map((expr) => (
                  <button
                    key={`reg-${expr}`}
                    type="button"
                    onClick={() => {
                      pendingInterventionRef.current = `Mandem uma tirada usando a expressão "${expr}" do jeito de ${activeRegion.label}!`;
                      invalidatePrefetch();
                      setTopicSwitchBanner(`Jogando "${expr}" no debate!`);
                      setTimeout(() => {
                        if (isMountedRef.current) setTopicSwitchBanner(null);
                      }, 2400);
                    }}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/35 text-amber-100 border border-amber-400/40 cursor-pointer transition-colors"
                    title={`Expressão de ${activeRegion.label} — clique para usar na próxima fala`}
                  >
                    “{expr}”
                  </button>
                ))}
                {trendingExpressions.map((item) => (
                  <button
                    key={`trend-expr-${item.phrase}`}
                    type="button"
                    onClick={() => {
                      pendingInterventionRef.current = `Mandem uma reação usando a expressão em alta "${item.phrase}"!`;
                      invalidatePrefetch();
                      setTopicSwitchBanner(`Jogando "${item.phrase}" no debate!`);
                      setTimeout(() => {
                        if (isMountedRef.current) setTopicSwitchBanner(null);
                      }, 2400);
                    }}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/30 text-rose-100 border border-rose-400/40 cursor-pointer transition-colors"
                    title={`${item.meaning} — clique para usar na próxima fala`}
                  >
                    “{item.phrase}”
                  </button>
                ))}
              </div>
            </div>

            {trendSources.length > 0 && (
              <div className="pt-1.5 border-t border-white/10 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                <span className="font-semibold text-slate-300">Fontes verificadas:</span>
                {trendSources.slice(0, 4).map((src, idx) => (
                  <a
                    key={`trend-src-${idx}-${src.url}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 hover:text-sky-200 underline truncate max-w-[220px]"
                  >
                    {src.title || src.url}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Topic Queue Drawer (Floating overlay with explicit close button) */}
        {showTopicDrawer && (
          <div className="absolute top-full left-0 right-0 z-40 px-3 py-2.5 bg-slate-950/98 border-b border-amber-500/30 shadow-2xl max-h-[55vh] overflow-y-auto space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-white/10">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Pautas &amp; Temas do Debate ({allTopics.length})
              </span>
              <div className="flex items-center gap-1.5">
                {onUpdateTalkShow && (
                  <button
                    type="button"
                    onClick={() => onUpdateTalkShow({ autoRotateTopics: !autoRotateTopics })}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                      autoRotateTopics
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {autoRotateTopics ? 'Rodar Pauta: Auto' : 'Pauta Fixa'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLoadDailyTopics()}
                  disabled={isLoadingDaily}
                  className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 cursor-pointer disabled:opacity-50"
                >
                  {isLoadingDaily ? 'Atualizando...' : 'Atualizar Hoje'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowTopicDrawer(false);
                    setShowCustomTopicModal(true);
                    setTimeout(() => customTopicInputRef.current?.focus(), 60);
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-semibold bg-violet-500/25 hover:bg-violet-500/35 text-violet-100 border border-violet-400/50 cursor-pointer"
                >
                  + Meu Assunto
                </button>
                <button
                  type="button"
                  onClick={() => setShowTopicDrawer(false)}
                  className="px-2.5 py-0.5 rounded text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 cursor-pointer"
                >
                  ✕ Fechar
                </button>
              </div>
            </div>
            {dailyTopics.length > 0 && (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                  Em Alta Hoje ({dailyDateLabel || 'Notícias Atuais'})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {dailyTopics.map((preset) => {
                    const isCurrent = preset.topic === talkCfg.topic;
                    return (
                      <button
                        key={`daily-${preset.label}-${preset.topic}`}
                        type="button"
                        onClick={() => handleSelectTopicFromDrawer(preset)}
                        className={`text-left px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          isCurrent
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900/90 hover:bg-slate-800 border-amber-500/30 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold truncate">{preset.label}</span>
                          {preset.category && (
                            <span className="text-[10px] text-amber-300 shrink-0">{preset.category}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">{preset.topic}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 mb-1">
                Temas Principais do Talk Show ({TALK_SHOW_PRESETS.length} pautas variadas)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {TALK_SHOW_PRESETS.map((preset) => {
                  const isCurrent = preset.topic === talkCfg.topic;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleSelectTopicFromDrawer(preset)}
                      className={`text-left px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-cyan-500/20 border-cyan-400 text-white'
                          : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700/80 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold truncate">{preset.label}</span>
                        {preset.category && (
                          <span className="text-[10px] text-cyan-300/90 shrink-0">{preset.category}</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{preset.topic}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Live On-Stage Studio Rulers (Floating overlay with explicit close button) */}
        {showLiveRulers && onUpdateTalkShow && (
          <div className="absolute top-full left-0 right-0 z-40 px-3 py-2.5 bg-slate-950/96 border-b border-amber-500/30 shadow-2xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Réguas ao Vivo do Debate
                </span>
                <span className="text-[10px] text-emerald-300/90 font-semibold">
                  Notícia atual: {Math.min(topicTurnsCount, turnsPerTopic)}/{turnsPerTopic} falas
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowLiveRulers(false)}
                className="px-2.5 py-0.5 rounded text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 cursor-pointer"
              >
                ✕ Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-slate-200">Polêmica / Deboche</span>
                  <span className="font-bold text-amber-300">{polemicLevel}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={polemicLevel}
                  onChange={(e) => onUpdateTalkShow({ polemicLevel: Number(e.target.value) })}
                  className="w-full accent-amber-400 cursor-pointer"
                  aria-label="Polêmica e Deboche ao vivo"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Cordial</span>
                  <span>Brincalhão</span>
                  <span>Deboche Ácido</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-slate-200">Previsibilidade vs. Surpresa</span>
                  <span className="font-bold text-cyan-300">{unpredictabilityLevel}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={unpredictabilityLevel}
                  onChange={(e) => onUpdateTalkShow({ unpredictabilityLevel: Number(e.target.value) })}
                  className="w-full accent-cyan-400 cursor-pointer"
                  aria-label="Previsibilidade e Quebra de Ritmo ao vivo"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Previsível</span>
                  <span>Dinâmico</span>
                  <span>Quebra de Ritmo</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-slate-200">Persuasão &amp; Intensidade de Argumentos</span>
                  <span className="font-bold text-rose-300">{persuasionLevel}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={persuasionLevel}
                  onChange={(e) => onUpdateTalkShow({ persuasionLevel: Number(e.target.value) })}
                  className="w-full accent-rose-400 cursor-pointer"
                  aria-label="Intensidade de persuasão e argumentos ao vivo"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Troca Solta</span>
                  <span>Argumento Firme</span>
                  <span>Convencer na Marra!</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-slate-200">Índice de Originalidade (Fora do Clichê)</span>
                  <span className="font-bold text-violet-300 tabular-nums">{originalityLevel}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={originalityLevel}
                  onChange={(e) => onUpdateTalkShow({ originalityLevel: Number(e.target.value) })}
                  className="w-full accent-violet-400 cursor-pointer"
                  aria-label="Índice de originalidade fora do clichê ao vivo"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Clássico</span>
                  <span>Criativo</span>
                  <span>Zero Clichê / Fora da Caixa</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-slate-200">Falas por Assunto (Notícia)</span>
                  <span className="font-bold text-emerald-300 tabular-nums">
                    {turnsPerTopic} falas ({Math.floor(turnsPerTopic / 2)} de cada{turnsPerTopic % 2 === 1 ? '+' : ''})
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={16}
                  step={1}
                  value={turnsPerTopic}
                  onChange={(e) => onUpdateTalkShow({ turnsPerTopic: Number(e.target.value) })}
                  className="w-full accent-emerald-400 cursor-pointer"
                  aria-label="Quantidade de falas por assunto"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>2 · Rápido</span>
                  <span>8 · 4 de cada</span>
                  <span>16 · Debate Longo</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* BAND 2: Full Unobstructed Stage Viewport + Collapsible Side Debate Panel */}
      <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
        <div
          className="relative flex-1 min-w-0 h-full overflow-hidden"
          onClick={() => {
            if (showTrendsDrawer || showTopicDrawer || showLiveRulers || showCameraDrawer) {
              closeAllHeaderDrawers();
            }
          }}
        >
        {/* Broadcast Camera Layer (Living City Video Backdrop + Avatars + Studio Table move together) */}
        <div
          className="absolute inset-0 pointer-events-none select-none overflow-hidden transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={cameraTransformStyle}
        >
          <LiveCityVideoBackdrop
            variant="talkshow"
            studioTheme={studioTheme}
            activeSpeaker={activeSpeaker}
          />

          {/* Dual Face-to-Face Avatars Grounded Cleanly Above the Docked Bottom Bar */}
          <div className="relative w-full max-w-5xl mx-auto h-full flex items-end justify-center pb-0.5 sm:pb-1 px-2 sm:px-6">
            {/* Left Avatar: Host facing right (+22°) */}
            <div
              style={{ contain: 'layout style paint' }}
              className={`relative flex-1 h-[98%] max-w-[460px] flex items-end justify-center transition-opacity duration-300 -mr-4 sm:-mr-8 ${
                activeSpeaker === 'guest' ? 'opacity-92' : 'opacity-100'
              }`}
            >
              <Face
                status={
                  activeSpeaker === 'host'
                    ? AgentStatus.SPEAKING
                    : activeSpeaker === 'guest'
                      ? AgentStatus.LISTENING
                      : AgentStatus.IDLE
                }
                sentiment={hostSentiment}
                analyserRef={hostAnalyserRef}
                outputAudioContextRef={audioCtxRef}
                config={hostConfig}
                mouseTarget={HOST_LOOK_TARGET}
                isCameraOn={false}
                size={440}
                cameraHeight={effectiveCam}
                stageMaxHeightScale={stageMaxHeightScale}
                bodyYawOverride={22}
                headYawOverride={activeSpeaker === 'host' ? 14 : 21}
                handGestureTrigger={hostHandTrigger}
                microExpressionTrigger={hostMicroTrigger}
                forcedMannerism={hostForcedMannerism}
                latestContextText={hostContextText}
                className="pointer-events-auto h-full max-h-full w-auto"
              />
            </div>

            {/* Central Studio Table locked 1:1 to Avatar SVG Anatomical Scale & Floor Line */}
            <div
              className="relative z-10 h-[98%] shrink-0 flex items-end justify-center pointer-events-none -mx-3 sm:-mx-5"
            >
              <svg
                viewBox={`0 ${stageAvatarVb.y.toFixed(1)} 190 ${stageAvatarVb.h.toFixed(1)}`}
                className="h-full max-h-full w-auto overflow-visible"
              >
                <defs>
                  <linearGradient id="ts-tableTop" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="55%" stopColor="#1E293B" />
                    <stop offset="100%" stopColor="#0B1120" />
                  </linearGradient>
                  <linearGradient id="ts-tableRim" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#475569" />
                    <stop offset="50%" stopColor="#CBD5E1" />
                    <stop offset="100%" stopColor="#334155" />
                  </linearGradient>
                  <linearGradient id="ts-tableLeg" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#1E293B" />
                    <stop offset="45%" stopColor="#94A3B8" />
                    <stop offset="100%" stopColor="#0F172A" />
                  </linearGradient>
                  <linearGradient id="ts-micBody" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#475569" />
                    <stop offset="100%" stopColor="#0F172A" />
                  </linearGradient>
                </defs>
                {isSeatedPosture ? (
                  <>
                    {/* Grounded contact shadow aligned to StudioChair floor line (Y = 898) */}
                    <ellipse cx="95" cy="898" rx="64" ry="10" fill="rgba(0,0,0,0.58)" />
                    {/* Weighted round brushed-metal pedestal base */}
                    <ellipse cx="95" cy="891" rx="44" ry="8.5" fill="#1E293B" stroke="#475569" strokeWidth="1.4" />
                    <ellipse cx="95" cy="888" rx="34" ry="5.5" fill="#334155" opacity="0.65" />
                    {/* Central steel column from floor base to coffee-table top (Y = 576, natural seated lap/knee height) */}
                    <rect x="88" y="582" width="14" height="306" rx="3" fill="url(#ts-tableLeg)" />
                    {/* Tabletop thickness bevel */}
                    <path
                      d="M 19,576 L 19,583 A 76,15 0 0,0 171,583 L 171,576 Z"
                      fill="#0B1120"
                      stroke="#334155"
                      strokeWidth="1"
                    />
                    {/* Glossy oval broadcast coffee tabletop (sits cleanly at knee/lower-armrest height) */}
                    <ellipse
                      cx="95"
                      cy="576"
                      rx="76"
                      ry="15"
                      fill="url(#ts-tableTop)"
                      stroke="url(#ts-tableRim)"
                      strokeWidth="1.6"
                    />
                    <path
                      d="M 32,573 Q 95,565 158,573"
                      fill="none"
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="1.4"
                    />

                    {/* Subtle studio water/coffee mugs scaled 1:1 to human hand size */}
                    <g transform="translate(72 558)">
                      <path d="M 12,4 C 16,4 16,12 12,12" fill="none" stroke="#38BDF8" strokeWidth="1.6" />
                      <rect x="0" y="0" width="12" height="15" rx="2.5" fill="#0284C7" stroke="#7DD3FC" strokeWidth="0.7" />
                      <ellipse cx="6" cy="1" rx="5.5" ry="1.6" fill="#0F172A" opacity="0.55" />
                    </g>
                    <g transform="translate(106 558)">
                      <path d="M 0,4 C -4,4 -4,12 0,12" fill="none" stroke="#FBBF24" strokeWidth="1.6" />
                      <rect x="0" y="0" width="12" height="15" rx="2.5" fill="#D97706" stroke="#FDE68A" strokeWidth="0.7" />
                      <ellipse cx="6" cy="1" rx="5.5" ry="1.6" fill="#0F172A" opacity="0.55" />
                    </g>

                    {/* Left Host Broadcast Boom Microphone (rises cleanly to lower-chest height Y=442, never covering face) */}
                    <g transform="translate(46 572)">
                      <ellipse cx="0" cy="1.5" rx="10" ry="3.4" fill="#0F172A" stroke="#64748B" strokeWidth="1" />
                      <rect x="-3" y="-6" width="6" height="7" rx="1.5" fill="#334155" />
                      <path
                        d="M 0,-5 C -4,-44 -14,-82 -26,-116 C -31,-126 -38,-131 -46,-132"
                        fill="none"
                        stroke="#94A3B8"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                      />
                      <g transform="translate(-50 -134) rotate(24)">
                        <rect
                          x="-10"
                          y="-5"
                          width="20"
                          height="10"
                          rx="5"
                          fill="url(#ts-micBody)"
                          stroke={activeSpeaker === 'host' ? '#38BDF8' : '#94A3B8'}
                          strokeWidth={activeSpeaker === 'host' ? '1.8' : '1.2'}
                        />
                        <line x1="-4" y1="-4.5" x2="-4" y2="4.5" stroke={activeSpeaker === 'host' ? '#38BDF8' : '#64748B'} strokeWidth="1.4" />
                        {activeSpeaker === 'host' && (
                          <circle cx="4" cy="0" r="1.8" fill="#38BDF8" />
                        )}
                      </g>
                    </g>

                    {/* Right Guest Broadcast Boom Microphone (symmetric, Y=442) */}
                    <g transform="translate(144 572)">
                      <ellipse cx="0" cy="1.5" rx="10" ry="3.4" fill="#0F172A" stroke="#64748B" strokeWidth="1" />
                      <rect x="-3" y="-6" width="6" height="7" rx="1.5" fill="#334155" />
                      <path
                        d="M 0,-5 C 4,-44 14,-82 26,-116 C 31,-126 38,-131 46,-132"
                        fill="none"
                        stroke="#94A3B8"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                      />
                      <g transform="translate(50 -134) rotate(-24)">
                        <rect
                          x="-10"
                          y="-5"
                          width="20"
                          height="10"
                          rx="5"
                          fill="url(#ts-micBody)"
                          stroke={activeSpeaker === 'guest' ? '#F59E0B' : '#94A3B8'}
                          strokeWidth={activeSpeaker === 'guest' ? '1.8' : '1.2'}
                        />
                        <line x1="4" y1="-4.5" x2="4" y2="4.5" stroke={activeSpeaker === 'guest' ? '#F59E0B' : '#64748B'} strokeWidth="1.4" />
                        {activeSpeaker === 'guest' && (
                          <circle cx="-4" cy="0" r="1.8" fill="#F59E0B" />
                        )}
                      </g>
                    </g>
                  </>
                ) : (
                  <>
                    {/* Standing Bistro / Highboy Table aligned to Standing Avatar Floor (Y = 1018) & Waist (Y = 516) */}
                    <ellipse cx="95" cy="1018" rx="60" ry="10" fill="rgba(0,0,0,0.58)" />
                    <ellipse cx="95" cy="1011" rx="44" ry="8.5" fill="#1E293B" stroke="#475569" strokeWidth="1.4" />
                    <rect x="89" y="522" width="12" height="488" rx="3" fill="url(#ts-tableLeg)" />
                    <path
                      d="M 24,516 L 24,523 A 71,14 0 0,0 166,523 L 166,516 Z"
                      fill="#0B1120"
                      stroke="#334155"
                      strokeWidth="1"
                    />
                    <ellipse
                      cx="95"
                      cy="516"
                      rx="71"
                      ry="14"
                      fill="url(#ts-tableTop)"
                      stroke="url(#ts-tableRim)"
                      strokeWidth="1.6"
                    />
                    <path
                      d="M 36,513 Q 95,506 154,513"
                      fill="none"
                      stroke="rgba(255,255,255,0.22)"
                      strokeWidth="1.4"
                    />

                    {/* Standing mugs scaled 1:1 */}
                    <g transform="translate(74 499)">
                      <rect x="0" y="0" width="11" height="14" rx="2.5" fill="#0284C7" stroke="#7DD3FC" strokeWidth="0.7" />
                    </g>
                    <g transform="translate(105 499)">
                      <rect x="0" y="0" width="11" height="14" rx="2.5" fill="#D97706" stroke="#FDE68A" strokeWidth="0.7" />
                    </g>

                    {/* Standing Dual Broadcast Boom Microphones (rising from waist Y=512 to lower-chest Y=392) */}
                    <g transform="translate(49 512)">
                      <ellipse cx="0" cy="1.5" rx="9.5" ry="3.2" fill="#0F172A" stroke="#64748B" strokeWidth="1" />
                      <path
                        d="M 0,-2 C -4,-38 -13,-74 -25,-106 C -30,-116 -37,-120 -45,-121"
                        fill="none"
                        stroke="#94A3B8"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                      />
                      <g transform="translate(-49 -123) rotate(24)">
                        <rect
                          x="-10"
                          y="-5"
                          width="20"
                          height="10"
                          rx="5"
                          fill="url(#ts-micBody)"
                          stroke={activeSpeaker === 'host' ? '#38BDF8' : '#94A3B8'}
                          strokeWidth={activeSpeaker === 'host' ? '1.8' : '1.2'}
                        />
                        {activeSpeaker === 'host' && (
                          <circle cx="4" cy="0" r="1.8" fill="#38BDF8" />
                        )}
                      </g>
                    </g>
                    <g transform="translate(141 512)">
                      <ellipse cx="0" cy="1.5" rx="9.5" ry="3.2" fill="#0F172A" stroke="#64748B" strokeWidth="1" />
                      <path
                        d="M 0,-2 C 4,-38 13,-74 25,-106 C 30,-116 37,-120 45,-121"
                        fill="none"
                        stroke="#94A3B8"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                      />
                      <g transform="translate(49 -123) rotate(-24)">
                        <rect
                          x="-10"
                          y="-5"
                          width="20"
                          height="10"
                          rx="5"
                          fill="url(#ts-micBody)"
                          stroke={activeSpeaker === 'guest' ? '#F59E0B' : '#94A3B8'}
                          strokeWidth={activeSpeaker === 'guest' ? '1.8' : '1.2'}
                        />
                        {activeSpeaker === 'guest' && (
                          <circle cx="-4" cy="0" r="1.8" fill="#F59E0B" />
                        )}
                      </g>
                    </g>
                  </>
                )}
              </svg>
            </div>

            {/* Right Avatar: Guest facing left (-22°) */}
            <div
              style={{ contain: 'layout style paint' }}
              className={`relative flex-1 h-[98%] max-w-[460px] flex items-end justify-center transition-opacity duration-300 -ml-4 sm:-ml-8 ${
                activeSpeaker === 'host' ? 'opacity-92' : 'opacity-100'
              }`}
            >
              <Face
                status={
                  activeSpeaker === 'guest'
                    ? AgentStatus.SPEAKING
                    : activeSpeaker === 'host'
                      ? AgentStatus.LISTENING
                      : AgentStatus.IDLE
                }
                sentiment={guestSentiment}
                analyserRef={guestAnalyserRef}
                outputAudioContextRef={audioCtxRef}
                config={guestConfig}
                mouseTarget={GUEST_LOOK_TARGET}
                isCameraOn={false}
                size={440}
                cameraHeight={effectiveCam}
                stageMaxHeightScale={stageMaxHeightScale}
                bodyYawOverride={-22}
                headYawOverride={activeSpeaker === 'guest' ? -14 : -21}
                handGestureTrigger={guestHandTrigger}
                microExpressionTrigger={guestMicroTrigger}
                forcedMannerism={guestForcedMannerism}
                latestContextText={guestContextText}
                className="pointer-events-auto h-full max-h-full w-auto"
              />
            </div>
          </div>
        </div>

        {/* Studio Wall Dynamic News Images Monitor (positioned neatly in upper-center wall between hosts, fades during tight close-ups) */}
        <div
          className={`absolute top-2.5 left-1/2 -translate-x-1/2 z-10 w-44 sm:w-56 md:w-64 transition-opacity duration-300 ${
            showCenterMonitor ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {newsImagesEnabled && (
            <NewsImageMonitor
              images={topicImages}
              isLoading={isLoadingImages}
              topicTitle={talkCfg.topic}
              accent="amber"
              onRefresh={() =>
                void fetchDynamicTopicImages(
                  talkCfg.topic,
                  sources.map((s) => s.url)
                )
              }
              onDisable={
                onUpdateTalkShow
                  ? () => onUpdateTalkShow({ newsImagesEnabled: false })
                  : undefined
              }
            />
          )}
        </div>

        {/* Transient Topic Switch Notice at Top of Stage */}
        {topicSwitchBanner && (
          <div className="absolute top-2 right-3 z-20 text-xs font-semibold text-amber-200 bg-amber-950/90 border border-amber-500/50 px-3 py-1 rounded-lg shadow-lg">
            {topicSwitchBanner}
          </div>
        )}
        </div>

        {/* Collapsible Live Debate Panel (Docked right on desktop, crisp overlay on mobile) */}
        {showDebatePanel && (
          <div className="absolute inset-0 z-30 lg:static lg:inset-auto lg:z-auto flex justify-end bg-slate-950/60 lg:bg-transparent">
            <DebatePanel
              topic={talkCfg.topic}
              hostName={talkCfg.hostName}
              hostTopic={talkCfg.hostTopic}
              guestName={talkCfg.guestName}
              guestTopic={talkCfg.guestTopic}
              activeSpeaker={activeSpeaker}
              isRunning={isRunning}
              isLoadingTurn={isLoadingTurn}
              turns={turns}
              topicTurnsCount={topicTurnsCount}
              turnsPerTopic={turnsPerTopic}
              persuasionLevel={persuasionLevel}
              originalityLevel={originalityLevel}
              polemicLevel={polemicLevel}
              unpredictabilityLevel={unpredictabilityLevel}
              onUpdateTalkShow={onUpdateTalkShow}
              onStartIntenseDebate={handleStartIntenseDebate}
              onToggleDebate={handleToggleDebate}
              onNextTurn={handleSingleTurn}
              onClose={handleCloseDebatePanel}
            />
          </div>
        )}
      </div>

      {/* BAND 3: Docked Slim Bottom Text & Playback Deck (100% BELOW avatars — zero face or body overlap!) */}
      <div className="relative z-20 shrink-0 w-full bg-slate-950/96 border-t border-white/10 px-3 py-1.5">
        <div className="max-w-4xl mx-auto flex flex-col gap-1.5">
          {errorMsg && (
            <div className="text-center text-xs text-red-300 bg-red-950/90 border border-red-800/70 px-3 py-1 rounded-lg">
              {errorMsg}
            </div>
          )}

          {/* Compact Docked Broadcast Subtitle Strip */}
          {liveCaption && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-1.5 text-left">
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-[11px] font-orbitron uppercase tracking-wider font-bold shrink-0 ${
                    liveCaption.speaker === 'host'
                      ? 'text-cyan-400'
                      : liveCaption.speaker === 'user'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {liveCaption.speakerName}:
                </span>
                <p className="text-xs sm:text-sm text-slate-100 leading-snug line-clamp-2 flex-1">
                  {liveCaption.text}
                </p>
              </div>
              {(liveCaption.summaryPoint || sources.length > 0) && (
                <div className="mt-1 pt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  {liveCaption.summaryPoint && (
                    <span className="text-slate-300 truncate max-w-[260px]">
                      {liveCaption.summaryPoint}
                    </span>
                  )}
                  {sources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span>Fontes:</span>
                      {sources.slice(0, 3).map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-cyan-400 hover:underline truncate max-w-[150px]"
                        >
                          {src.title}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Voice Capture Banner when speaking directly to both reporters */}
          {isListeningToUser && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-xs text-emerald-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
                <span className="truncate">
                  {liveUserTranscript
                    ? `“${liveUserTranscript}”`
                    : `Fale agora com ${talkCfg.hostName} e ${talkCfg.guestName}...`}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleUserVoiceChat}
                className="text-[11px] font-semibold text-emerald-300 hover:text-white shrink-0 cursor-pointer"
              >
                Enviar voz
              </button>
            </div>
          )}

      {/* Floating Panel: Conversar a partir de um Assunto Sugerido pelo Usuário */}
      {showCustomTopicModal && (
        <div
          className="absolute inset-x-0 bottom-full mb-2 z-50 px-3 flex justify-center pointer-events-none"
          role="dialog"
          aria-label="Sugerir assunto próprio para conversar com os repórteres"
        >
          <form
            onSubmit={handleStartCustomTopicConversation}
            className="pointer-events-auto w-full max-w-2xl bg-slate-950/97 border border-violet-500/50 rounded-xl shadow-2xl backdrop-blur-md p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  Conversar a partir do Seu Assunto
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Sugira qualquer tema por texto ou voz e {talkCfg.hostName} &amp; {talkCfg.guestName} debatem direto com você.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isListeningCustomTopic) stopVoiceCapture();
                  setShowCustomTopicModal(false);
                }}
                className="px-2 py-1 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                  Qual assunto você quer puxar?
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={customTopicInputRef}
                    type="text"
                    value={customTopicInput}
                    onChange={(e) => setCustomTopicInput(e.target.value)}
                    maxLength={160}
                    placeholder="Ex: Morar fora do Brasil vale a pena hoje? / O futuro dos carros elétricos..."
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleDictateCustomTopic}
                    title="Falar o assunto no microfone"
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${
                      isListeningCustomTopic
                        ? 'bg-red-600 hover:bg-red-500 text-white border-red-400 animate-pulse'
                        : 'bg-violet-500/20 hover:bg-violet-500/30 text-violet-100 border-violet-400/50'
                    }`}
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.93V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.07A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0Z" />
                    </svg>
                    <span>{isListeningCustomTopic ? 'Ouvindo...' : 'Ditar'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Sua opinião ou pergunta inicial <span className="text-slate-500 font-normal">(opcional)</span>
                </label>
                <input
                  type="text"
                  value={customTopicStance}
                  onChange={(e) => setCustomTopicStance(e.target.value)}
                  maxLength={220}
                  placeholder="Ex: Eu acho que está caro demais, o que vocês acham?"
                  className="w-full bg-slate-900 border border-slate-700 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={customTopicKeepFixed}
                    onChange={(e) => setCustomTopicKeepFixed(e.target.checked)}
                    className="accent-violet-400 rounded cursor-pointer"
                  />
                  <span>Fixar meu assunto</span>
                </label>
                <div className="inline-flex items-center rounded-md border border-slate-700 bg-slate-900 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setCustomTopicContinuous(true)}
                    className={`px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                      customTopicContinuous
                        ? 'bg-violet-500/30 text-violet-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Debate Contínuo
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomTopicContinuous(false)}
                    className={`px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors border-l border-slate-700 ${
                      !customTopicContinuous
                        ? 'bg-emerald-500/30 text-emerald-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    2 Respostas e Pausa
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!customTopicInput.trim()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-white cursor-pointer transition-colors"
              >
                Iniciar Conversa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Compact Combined Voice Conversation + Custom Topic + Input + Playback Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Always-enabled Voice Conversation Button for talking directly with BOTH reporters */}
            <button
              type="button"
              onClick={handleToggleUserVoiceChat}
              title={`Conversar por voz com ${talkCfg.hostName} e ${talkCfg.guestName}`}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 border ${
                isListeningToUser
                  ? 'bg-red-600 hover:bg-red-500 text-white border-red-400 animate-pulse'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400'
              }`}
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {isListeningToUser ? (
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                ) : (
                  <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.93V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.07A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0Z" />
                )}
              </svg>
              <span>{isListeningToUser ? 'Ouvindo...' : 'Conversar'}</span>
            </button>

            {/* Dedicated Option: Start a conversation with both reporters on a user-suggested topic */}
            <button
              type="button"
              onClick={() => {
                const next = !showCustomTopicModal;
                closeAllHeaderDrawers();
                setShowCustomTopicModal(next);
                if (next) {
                  setTimeout(() => customTopicInputRef.current?.focus(), 60);
                }
              }}
              title="Sugerir um assunto próprio para conversar com os dois repórteres"
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 border ${
                showCustomTopicModal
                  ? 'bg-violet-500 text-white border-violet-300'
                  : 'bg-violet-500/20 hover:bg-violet-500/35 text-violet-100 border-violet-400/50'
              }`}
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span>Meu Assunto</span>
            </button>

            <form onSubmit={handleSendIntervention} className="flex-1 min-w-[200px] flex items-center gap-1.5">
              <input
                ref={userInputRef}
                type="text"
                value={userQuestion}
                onChange={(e) => setUserQuestion(e.target.value)}
                maxLength={220}
                placeholder={`Converse com ${talkCfg.hostName} e ${talkCfg.guestName}...`}
                className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!userQuestion.trim()}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-emerald-200 border border-slate-700 cursor-pointer transition-colors shrink-0"
              >
                Enviar
              </button>
            </form>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="hidden md:inline text-[11px] text-slate-400 mr-1">
                {isListeningToUser
                  ? 'Você falando...'
                  : isLoadingTurn
                    ? `Preparando ${nextSpeakerRef.current === 'host' ? talkCfg.hostName : talkCfg.guestName}...`
                  : activeSpeaker === 'host'
                    ? `${talkCfg.hostName} falando · ${Math.min(topicTurnsCount, turnsPerTopic)}/${turnsPerTopic}`
                    : activeSpeaker === 'guest'
                      ? `${talkCfg.guestName} falando · ${Math.min(topicTurnsCount, turnsPerTopic)}/${turnsPerTopic}`
                      : topicTurnsCount > 0
                        ? `${Math.min(topicTurnsCount, turnsPerTopic)}/${turnsPerTopic} falas`
                        : 'Pronto'}
              </span>
              <button
                type="button"
                onClick={handleToggleDebate}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  isRunning
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                }`}
              >
                {isRunning ? 'Pausar' : turns.length > 0 ? 'Continuar' : 'Iniciar Talk Show'}
              </button>
              <button
                type="button"
                onClick={handleSingleTurn}
                disabled={isLoadingTurn || Boolean(activeSpeaker)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 cursor-pointer transition-colors"
              >
                Próxima Fala
              </button>
              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800 cursor-pointer transition-colors"
                >
                  Reiniciar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TalkShowStage;
