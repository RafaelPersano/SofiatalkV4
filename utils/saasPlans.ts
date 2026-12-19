export type PlanId = 'free' | 'pro' | 'business';

export interface SaasPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceBrlMonthly: number;
  monthlyTokenLimit: number;
  monthlyRequestLimit: number;
  maxAvatars: number;
  trialMaxSeconds?: number;
  trialMaxDays?: number;
  badge?: string;
  features: string[];
}

/**
 * New-user Trial Rules (Free Tier):
 * - ~1.000 tokens de uso
 * - Até 1 hora total (3.600 segundos) de uso ativo
 * - Válido por 3 dias corridos a partir do cadastro
 */
export const TRIAL_MAX_TOKENS = 1_000;
export const TRIAL_MAX_SECONDS = 3_600; // 1 hora total
export const TRIAL_MAX_DAYS = 3;
export const MAX_AVATARS_PER_USER = 10;

export const LGPD_CURRENT_VERSION = '2026.1';

export const LGPD_CONSENT_SUMMARY = {
  controller: 'Rafael Persano — Plataforma AvatarTalk SaaS (corretorpersano@gmail.com.br)',
  legalBasis: 'Execução de contrato e consentimento expresso (Art. 7º, I e V da Lei nº 13.709/2018 - LGPD)',
  purposes: [
    'Autenticação de conta, controle de planos SaaS e contabilização real de tokens de IA e requisições de hospedagem.',
    'Processamento de voz em tempo real, transcrições e geração automática de Key Points para atendimento aos seus clientes.',
    'Armazenamento seguro dos seus até 10 avatares personalizados, logotipos comerciais e leads captados via links compartilhados.',
    'Auditoria de viabilidade técnica, prevenção contra abusos e cumprimento de obrigações legais.',
  ],
  rights:
    'Você pode solicitar acesso, correção, portabilidade ou exclusão definitiva dos seus dados e dos leads captados a qualquer momento, conforme o Art. 18 da LGPD.',
};

/**
 * Conversion formula for unified SaaS Usage Tokens & Real BRL Viability Accounting:
 * - Prompt/Output AI tokens: 1:1
 * - Realtime Voice Audio tokens: 1:1
 * - Hosting / Cloud Run / API Request weight: 40 usage tokens per request
 *
 * Real Unit Economics (approximate BRL at R$ 5.80/USD):
 * - Text prompt tokens:  R$ 0,0020 / 1k tokens
 * - Text output tokens:  R$ 0,0080 / 1k tokens
 * - Realtime audio:      R$ 0,0450 / 1k tokens
 * - Hosting request:     R$ 0,0018 / HTTP or WS op
 * - Active Cloud Run / WS streaming compute: R$ 0,00065 / active second (~R$ 2,34/hora de streaming ativo)
 */
export const HOSTING_TOKENS_PER_REQUEST = 40;
export const BRL_PER_1K_PROMPT_TOKENS = 0.0020;
export const BRL_PER_1K_OUTPUT_TOKENS = 0.0080;
export const BRL_PER_1K_AUDIO_TOKENS = 0.0450;
export const BRL_PER_HOSTING_REQUEST = 0.0018;
export const BRL_PER_ACTIVE_HOSTING_SECOND = 0.00065;

export const SAAS_PLANS: Record<PlanId, SaasPlan> = {
  free: {
    id: 'free',
    name: 'Teste Grátis (Trial 3 Dias)',
    tagline: '1.000 tokens · até 1 hora total · válido por 3 dias',
    priceBrlMonthly: 0,
    monthlyTokenLimit: TRIAL_MAX_TOKENS,
    monthlyRequestLimit: 50,
    maxAvatars: 10,
    trialMaxSeconds: TRIAL_MAX_SECONDS,
    trialMaxDays: TRIAL_MAX_DAYS,
    badge: 'Trial 3 Dias',
    features: [
      '1.000 tokens de uso real no período de testes',
      'Até 1 hora total (60 min) de uso distribuídos em 3 dias',
      'Até 10 avatares personalizados com logo na roupa',
      'Links compartilháveis para WhatsApp e Redes Sociais',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Profissional',
    tagline: 'Para vendas, pizzarias, reformas e treinamentos diários',
    priceBrlMonthly: 79,
    monthlyTokenLimit: 500_000,
    monthlyRequestLimit: 2_000,
    maxAvatars: 10,
    badge: 'Mais Popular',
    features: [
      '500.000 tokens de uso/mês sem limite de 3 dias',
      '2.000 requisições de hospedagem/mês',
      'Até 10 avatares ativos com cardápio/catálogo e Key Points IA',
      'Logo da empresa na roupa e compartilhamento ilimitado no WhatsApp',
    ],
  },
  business: {
    id: 'business',
    name: 'Empresarial',
    tagline: 'Escala comercial com alto volume de atendimentos e leads',
    priceBrlMonthly: 249,
    monthlyTokenLimit: 2_500_000,
    monthlyRequestLimit: 15_000,
    maxAvatars: 10,
    badge: 'Escala',
    features: [
      '2.500.000 tokens de uso/mês',
      '15.000 requisições de hospedagem/mês',
      'Até 10 avatares com captura completa de leads e Key Points',
      'Relatórios de consumo real (tokens + hosting) e conformidade LGPD',
    ],
  },
};

export const SAAS_PLAN_LIST: SaasPlan[] = [
  SAAS_PLANS.free,
  SAAS_PLANS.pro,
  SAAS_PLANS.business,
];

export type UsageCategory =
  | 'live_voice'
  | 'study_topic'
  | 'study_link'
  | 'study_file'
  | 'avatar_analyze'
  | 'hosting_request'
  | 'lead_keypoints'
  | 'admin_usage_test';

export function computeUsageMetrics(params: {
  promptTokens?: number;
  outputTokens?: number;
  audioTokens?: number;
  hostingRequests?: number;
  activeSeconds?: number;
}): {
  promptTokens: number;
  outputTokens: number;
  audioTokens: number;
  hostingRequests: number;
  activeSeconds: number;
  usageTokens: number;
  aiCostBrl: number;
  hostingCostBrl: number;
  estimatedCostBrl: number;
} {
  const promptTokens = Math.max(0, Math.round(params.promptTokens ?? 0));
  const outputTokens = Math.max(0, Math.round(params.outputTokens ?? 0));
  const audioTokens = Math.max(0, Math.round(params.audioTokens ?? 0));
  const hostingRequests = Math.max(0, Math.round(params.hostingRequests ?? 0));
  const activeSeconds = Math.max(0, Math.round(params.activeSeconds ?? 0));

  const usageTokens =
    promptTokens +
    outputTokens +
    audioTokens +
    hostingRequests * HOSTING_TOKENS_PER_REQUEST;

  const rawAiCost =
    (promptTokens / 1000) * BRL_PER_1K_PROMPT_TOKENS +
    (outputTokens / 1000) * BRL_PER_1K_OUTPUT_TOKENS +
    (audioTokens / 1000) * BRL_PER_1K_AUDIO_TOKENS;

  const rawHostingCost =
    hostingRequests * BRL_PER_HOSTING_REQUEST +
    activeSeconds * BRL_PER_ACTIVE_HOSTING_SECOND;

  const aiCostBrl = Number(rawAiCost.toFixed(6));
  const hostingCostBrl = Number(rawHostingCost.toFixed(6));
  const estimatedCostBrl = Number((aiCostBrl + hostingCostBrl).toFixed(6));

  return {
    promptTokens,
    outputTokens,
    audioTokens,
    hostingRequests,
    activeSeconds,
    usageTokens,
    aiCostBrl,
    hostingCostBrl,
    estimatedCostBrl,
  };
}

export function getCurrentBillingCycle(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatTokenCount(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString('pt-BR');
}

export function formatBrl(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: safe > 0 && safe < 0.05 ? 4 : 2,
  });
}

export function formatDurationShort(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}min`;
  }
  return `${mins}min ${remSec}s`;
}

export function timestampToMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return null;
}

export interface TrialStatus {
  isTrialPlan: boolean;
  tokensUsed: number;
  tokensLimit: number;
  tokensRemaining: number;
  secondsUsed: number;
  secondsLimit: number;
  secondsRemaining: number;
  daysRemaining: number;
  expiresAtMs: number | null;
  isTokenExhausted: boolean;
  isTimeExhausted: boolean;
  isExpiredByDate: boolean;
  isBlocked: boolean;
  blockReason: string;
}

export function evaluateTrialStatus(params: {
  planId: PlanId;
  role?: 'user' | 'admin';
  usageTokensTotal: number;
  monthlyTokenLimit: number;
  activeUsageSeconds?: number;
  createdAt?: unknown;
  trialExpiresAt?: unknown;
}): TrialStatus {
  const isTrialPlan = params.planId === 'free';
  const isAdmin = params.role === 'admin';
  const tokensLimit = isTrialPlan ? TRIAL_MAX_TOKENS : Math.max(1, params.monthlyTokenLimit);
  const tokensUsed = Math.max(0, Math.round(params.usageTokensTotal || 0));
  const tokensRemaining = Math.max(0, tokensLimit - tokensUsed);

  const secondsLimit = TRIAL_MAX_SECONDS;
  const secondsUsed = Math.max(0, Math.round(params.activeUsageSeconds || 0));
  const secondsRemaining = Math.max(0, secondsLimit - secondsUsed);

  const createdMs = timestampToMillis(params.createdAt);
  const explicitExpMs = timestampToMillis(params.trialExpiresAt);
  const expiresAtMs =
    explicitExpMs ??
    (createdMs ? createdMs + TRIAL_MAX_DAYS * 24 * 60 * 60 * 1000 : null);

  const nowMs = Date.now();
  const remainingMs = expiresAtMs !== null ? Math.max(0, expiresAtMs - nowMs) : TRIAL_MAX_DAYS * 86_400_000;
  const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));

  const isTokenExhausted = isTrialPlan && tokensUsed >= tokensLimit;
  const isTimeExhausted = isTrialPlan && secondsUsed >= secondsLimit;
  const isExpiredByDate = isTrialPlan && expiresAtMs !== null && nowMs > expiresAtMs;

  const isBlocked = !isAdmin && isTrialPlan && (isTokenExhausted || isTimeExhausted || isExpiredByDate);
  let blockReason = '';
  if (isBlocked) {
    if (isExpiredByDate) {
      blockReason = 'Seu período de testes de 3 dias terminou. Assine um plano para continuar usando seus avatares.';
    } else if (isTimeExhausted) {
      blockReason = 'Você atingiu o limite de 1 hora total do período de testes. Assine um plano para liberar uso contínuo.';
    } else if (isTokenExhausted) {
      blockReason = 'Você atingiu os 1.000 tokens do período de testes. Assine um plano para continuar.';
    }
  }

  return {
    isTrialPlan,
    tokensUsed,
    tokensLimit,
    tokensRemaining,
    secondsUsed,
    secondsLimit,
    secondsRemaining,
    daysRemaining,
    expiresAtMs,
    isTokenExhausted,
    isTimeExhausted,
    isExpiredByDate,
    isBlocked,
    blockReason,
  };
}
