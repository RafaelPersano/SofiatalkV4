import React, { useState, useEffect, useCallback } from 'react';
import type { User } from 'firebase/auth';
import {
  AccountType,
  AvatarConfig,
  OrderDraft,
  OrderKanbanStatus,
  OrderRecord,
  PaymentMethod,
  SharedAvatarRecord,
} from '../types';
import {
  computeUsageMetrics,
  evaluateTrialStatus,
  formatBrl,
  formatDurationShort,
  formatTokenCount,
  HOSTING_TOKENS_PER_REQUEST,
  PlanId,
  SAAS_PLAN_LIST,
  SAAS_PLANS,
  SaasPlan,
  TRIAL_MAX_DAYS,
  TRIAL_MAX_TOKENS,
  UsageCategory,
} from '../utils/saasPlans';
import {
  adminResetUserCycle,
  adminUpdateUserPlan,
  fetchAllUsersForAdmin,
  fetchRecentUsageEventsForAdmin,
  fetchUserUsageEvents,
  LocalGuestUsage,
  persistUsageToFirestore,
  switchUserPlanWithLgpd,
  updateUserAccountType,
  UsageEventDoc,
  UserProfileDoc,
} from '../utils/usageMeter';
import { OrderViewRole } from '../utils/orderService';
import { ADMIN_DISPLAY_NAME } from '../firebase';
import LgpdConsentModal from './LgpdConsentModal';
import MyAvatarsLeadsTab from './MyAvatarsLeadsTab';
import OrderKanbanBoard from './OrderKanbanBoard';
import ConsumerCartStatusView from './ConsumerCartStatusView';

interface SaasAccountPanelProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  authLoading: boolean;
  profile: UserProfileDoc | null;
  isAdmin: boolean;
  activeRoleView: OrderViewRole;
  onChangeRoleView: (next: OrderViewRole) => void;
  guestUsage: LocalGuestUsage;
  orders: OrderRecord[];
  draft: OrderDraft | null;
  arrivedFromSocial?: boolean;
  onUpdateDraftField: (patch: Partial<OrderDraft>) => void;
  onConfirmDraft: () => void;
  onDismissDraft: () => void;
  onOrderMutatedLocally: (
    orderId: string,
    nextStatus: OrderKanbanStatus | 'deleted',
    deliveryPatch?: {
      deliveryDate?: string;
      deliveryWindow?: string;
      deliveryEstimate?: string;
    }
  ) => void;
  onCreateQuickOrder: (payload: {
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
  }) => Promise<void>;
  hasTranscript: boolean;
  isExtractingOrder: boolean;
  onExtractFromTranscript: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  authError?: string;
  currentAvatarConfig: AvatarConfig;
  onApplySharedAvatar: (avatar: SharedAvatarRecord) => void;
  onOpenClientPreview: (avatar: SharedAvatarRecord) => void;
}

const CATEGORY_LABELS: Record<UsageCategory, string> = {
  live_voice: 'Voz em Tempo Real',
  study_topic: 'Pesquisa de Estudo',
  study_link: 'Análise de Link',
  study_file: 'Análise de Arquivo',
  avatar_analyze: 'Análise de Foto',
  hosting_request: 'Requisição de Hosting',
  lead_keypoints: 'Key Points de Lead IA',
  admin_usage_test: 'Teste Real (Admin)',
};

type PanelTab = 'kanban' | 'usage' | 'avatars' | 'plans' | 'admin';

interface AdminTestResult {
  scenario: string;
  iterations: number;
  latencyMs: number;
  promptTokens: number;
  outputTokens: number;
  hostingRequests: number;
  usageTokens: number;
  aiCostBrl: number;
  hostingCostBrl: number;
  totalCostBrl: number;
  preview: string;
}

const SaasAccountPanel: React.FC<SaasAccountPanelProps> = ({
  isOpen,
  onClose,
  user,
  authLoading,
  profile,
  isAdmin,
  activeRoleView,
  onChangeRoleView,
  guestUsage,
  orders,
  draft,
  arrivedFromSocial = false,
  onUpdateDraftField,
  onConfirmDraft,
  onDismissDraft,
  onOrderMutatedLocally,
  onCreateQuickOrder,
  hasTranscript,
  isExtractingOrder,
  onExtractFromTranscript,
  onSignIn,
  onSignOut,
  authError,
  currentAvatarConfig,
  onApplySharedAvatar,
  onOpenClientPreview,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>('kanban');
  const [userEvents, setUserEvents] = useState<UsageEventDoc[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserProfileDoc[]>([]);
  const [adminEvents, setAdminEvents] = useState<UsageEventDoc[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  // Mandatory LGPD Consent Modal when subscribing/switching plan
  const [pendingLgpdPlan, setPendingLgpdPlan] = useState<SaasPlan | null>(null);

  // Admin-only Real Usage Test Runner state
  const [testScenario, setTestScenario] = useState<'quick_ping' | 'sales_pitch' | 'lead_keypoints'>('sales_pitch');
  const [testIterations, setTestIterations] = useState<number>(1);
  const [runningTest, setRunningTest] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<AdminTestResult | null>(null);

  // Admin Promotional CTA Link state
  const [ctaCampaign, setCtaCampaign] = useState('rafael-persano');
  const [ctaCopied, setCtaCopied] = useState<'link' | 'social' | null>(null);

  const effectiveAdminMode = isAdmin;
  const isMerchantMode = activeRoleView === 'merchant' || activeRoleView === 'admin';

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('kanban');
    }
    if (activeRoleView === 'customer' && activeTab === 'avatars') {
      setActiveTab('kanban');
    }
  }, [isAdmin, activeRoleView, activeTab]);

  const handleSelectRoleView = async (next: OrderViewRole) => {
    if (next === 'admin' && !isAdmin) return;
    onChangeRoleView(next);
    if (next === 'customer') {
      setActiveTab('kanban');
    }
    if (user && !isAdmin && (next === 'merchant' || next === 'customer')) {
      const targetType: AccountType = next;
      if (profile?.accountType !== targetType) {
        updateUserAccountType(user.uid, targetType).catch(() => {});
      }
    }
  };

  const handleAdminToggleAccountType = async (targetUid: string, nextType: AccountType) => {
    setBusyActionId(`admin-type-${targetUid}`);
    setActionError('');
    setActionFeedback('');
    try {
      await updateUserAccountType(targetUid, nextType);
      setAdminUsers((prev) =>
        prev.map((u) => (u.uid === targetUid ? { ...u, accountType: nextType } : u))
      );
      setActionFeedback(
        `Perfil atualizado para ${nextType === 'merchant' ? 'Lojista / Prestador' : 'Usuário'}.`
      );
    } catch {
      setActionError('Falha ao alterar tipo de conta.');
    } finally {
      setBusyActionId(null);
    }
  };

  const loadUserEvents = useCallback(async () => {
    if (!user) return;
    setLoadingEvents(true);
    try {
      const events = await fetchUserUsageEvents(user.uid);
      setUserEvents(events);
    } catch {
      // non-fatal
    } finally {
      setLoadingEvents(false);
    }
  }, [user]);

  const loadAdminData = useCallback(async () => {
    if (!effectiveAdminMode) return;
    setLoadingAdmin(true);
    setActionError('');
    try {
      const [usersList, eventsList] = await Promise.all([
        fetchAllUsersForAdmin(),
        fetchRecentUsageEventsForAdmin(),
      ]);
      setAdminUsers(usersList);
      setAdminEvents(eventsList);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao carregar painel administrativo.');
    } finally {
      setLoadingAdmin(false);
    }
  }, [effectiveAdminMode]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeTab === 'usage' && user) {
      loadUserEvents();
    } else if (activeTab === 'admin' && effectiveAdminMode) {
      loadAdminData();
    }
  }, [isOpen, activeTab, user, effectiveAdminMode, loadUserEvents, loadAdminData]);

  if (!isOpen) return null;

  const activePlan = SAAS_PLANS[profile?.planId ?? 'free'];
  const tokensUsed = profile ? profile.usageTokensTotal : guestUsage.usageTokensTotal;
  const tokensLimit = profile ? profile.monthlyTokenLimit : TRIAL_MAX_TOKENS;
  const reqsUsed = profile ? profile.hostingRequests : guestUsage.hostingRequests;
  const reqsLimit = profile ? profile.monthlyRequestLimit : SAAS_PLANS.free.monthlyRequestLimit;
  const promptTok = profile ? profile.promptTokens : guestUsage.promptTokens;
  const outputTok = profile ? profile.outputTokens : guestUsage.outputTokens;
  const audioTok = profile ? profile.audioTokens : guestUsage.audioTokens;
  const activeSec = profile ? (profile.activeUsageSeconds ?? 0) : guestUsage.activeUsageSeconds;
  const totalCostBrl = profile ? profile.estimatedCostBrl : guestUsage.estimatedCostBrl;
  const aiCostBrl =
    profile?.aiCostBrl !== undefined
      ? profile.aiCostBrl
      : computeUsageMetrics({ promptTokens: promptTok, outputTokens: outputTok, audioTokens: audioTok }).aiCostBrl;
  const hostingCostBrl =
    profile?.hostingCostBrl !== undefined
      ? profile.hostingCostBrl
      : Math.max(0, totalCostBrl - aiCostBrl);

  const trialStatus = evaluateTrialStatus({
    planId: profile?.planId ?? 'free',
    role: profile?.role ?? (isAdmin ? 'admin' : 'user'),
    usageTokensTotal: tokensUsed,
    monthlyTokenLimit: tokensLimit,
    activeUsageSeconds: activeSec,
    createdAt: profile?.createdAt,
    trialExpiresAt: profile?.trialExpiresAt,
  });

  const tokenPct = Math.min(100, Math.round((tokensUsed / Math.max(1, tokensLimit)) * 100));
  const reqPct = Math.min(100, Math.round((reqsUsed / Math.max(1, reqsLimit)) * 100));
  const timePct = Math.min(100, Math.round((trialStatus.secondsUsed / Math.max(1, trialStatus.secondsLimit)) * 100));

  const handleConfirmPlanWithLgpd = async (plan: SaasPlan) => {
    if (!user) return;
    setBusyActionId(`plan-${plan.id}`);
    setActionError('');
    setActionFeedback('');
    try {
      await switchUserPlanWithLgpd(user.uid, plan.id, true);
      setPendingLgpdPlan(null);
      setActionFeedback(
        `Termo LGPD aceito e pacote "${plan.name}" ativado com sucesso!`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível ativar o pacote.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleAdminChangePlan = async (targetUid: string, planId: PlanId) => {
    setBusyActionId(`admin-plan-${targetUid}`);
    setActionError('');
    setActionFeedback('');
    try {
      await adminUpdateUserPlan(targetUid, planId);
      setAdminUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUid
            ? {
                ...u,
                planId,
                monthlyTokenLimit: SAAS_PLANS[planId].monthlyTokenLimit,
                monthlyRequestLimit: SAAS_PLANS[planId].monthlyRequestLimit,
              }
            : u
        )
      );
      setActionFeedback('Plano do usuário atualizado.');
    } catch {
      setActionError('Falha ao atualizar plano do usuário.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleAdminResetCycle = async (targetUid: string) => {
    setBusyActionId(`admin-reset-${targetUid}`);
    setActionError('');
    setActionFeedback('');
    try {
      await adminResetUserCycle(targetUid);
      setAdminUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUid
            ? {
                ...u,
                promptTokens: 0,
                outputTokens: 0,
                audioTokens: 0,
                hostingRequests: 0,
                usageTokensTotal: 0,
                activeUsageSeconds: 0,
                aiCostBrl: 0,
                hostingCostBrl: 0,
                estimatedCostBrl: 0,
              }
            : u
        )
      );
      setActionFeedback('Consumo e período de teste reiniciados com sucesso.');
    } catch {
      setActionError('Falha ao reiniciar o ciclo do usuário.');
    } finally {
      setBusyActionId(null);
    }
  };

  // STRICTLY ADMIN-ONLY: Real metered Gemini + Hosting test runner
  const handleRunAdminUsageTest = async () => {
    if (!effectiveAdminMode || !user) return;
    setRunningTest(true);
    setActionError('');
    setActionFeedback('');
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/usage-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          scenario: testScenario,
          iterations: testIterations,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Falha ao disparar teste real de uso.');
      }

      const metrics = computeUsageMetrics({
        promptTokens: data.usage?.promptTokens ?? 0,
        outputTokens: data.usage?.outputTokens ?? 0,
        audioTokens: 0,
        hostingRequests: data.usage?.hostingRequests ?? testIterations,
        activeSeconds: data.activeSeconds ?? 1,
      });

      await persistUsageToFirestore(user, {
        category: 'admin_usage_test',
        endpoint: `/api/admin/usage-test#${testScenario}`,
        promptTokens: metrics.promptTokens,
        outputTokens: metrics.outputTokens,
        audioTokens: 0,
        hostingRequests: metrics.hostingRequests,
        activeSeconds: metrics.activeSeconds,
      });

      setLastTestResult({
        scenario: testScenario,
        iterations: data.iterations ?? testIterations,
        latencyMs: data.latencyMs ?? 0,
        promptTokens: metrics.promptTokens,
        outputTokens: metrics.outputTokens,
        hostingRequests: metrics.hostingRequests,
        usageTokens: metrics.usageTokens,
        aiCostBrl: metrics.aiCostBrl,
        hostingCostBrl: metrics.hostingCostBrl,
        totalCostBrl: metrics.estimatedCostBrl,
        preview: data.preview || '',
      });
      setActionFeedback(
        `Teste real concluído em ${data.latencyMs}ms e contabilizado no Firestore!`
      );
      await loadAdminData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao executar teste de uso.');
    } finally {
      setRunningTest(false);
    }
  };

  // Admin SaaS Viability Aggregates
  const totalAdminTokens = adminUsers.reduce((acc, u) => acc + (u.usageTokensTotal || 0), 0);
  const totalAdminReqs = adminUsers.reduce((acc, u) => acc + (u.hostingRequests || 0), 0);
  const totalAdminSeconds = adminUsers.reduce((acc, u) => acc + (u.activeUsageSeconds || 0), 0);
  const totalAdminCostBrl = adminUsers.reduce((acc, u) => acc + (u.estimatedCostBrl || 0), 0);
  const totalAdminAiCostBrl = adminUsers.reduce((acc, u) => {
    if (typeof u.aiCostBrl === 'number') return acc + u.aiCostBrl;
    return (
      acc +
      computeUsageMetrics({
        promptTokens: u.promptTokens,
        outputTokens: u.outputTokens,
        audioTokens: u.audioTokens,
      }).aiCostBrl
    );
  }, 0);
  const totalAdminHostingCostBrl = Math.max(0, totalAdminCostBrl - totalAdminAiCostBrl);
  const totalAdminMrr = adminUsers.reduce(
    (acc, u) => acc + (SAAS_PLANS[u.planId]?.priceBrlMonthly ?? 0),
    0
  );
  const netProfitBrl = totalAdminMrr - totalAdminCostBrl;
  const marginPct =
    totalAdminMrr > 0 ? Math.round((netProfitBrl / totalAdminMrr) * 100) : 0;
  const costPerHourBrl =
    totalAdminSeconds >= 30
      ? (totalAdminCostBrl / totalAdminSeconds) * 3600
      : 0;

  // Admin CTA Promo Link Builder
  const cleanRef = ctaCampaign.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'rafael-persano';
  const promoUrl = `${window.location.origin}${window.location.pathname}?ref=${encodeURIComponent(cleanRef)}`;
  const promoWhatsappText = `🚀 Crie até 10 avatares falantes com o logo da sua empresa na roupa! Ideal para pizzarias, hamburguerias, doces gourmet, reformas/condomínios e treinamentos técnicos — com coleta automática de Key Points dos clientes. Teste grátis por 3 dias (1.000 tokens / 1h):\n${promoUrl}`;
  const promoWhatsappHref = `https://wa.me/?text=${encodeURIComponent(promoWhatsappText)}`;

  const copyCta = async (mode: 'link' | 'social') => {
    try {
      await navigator.clipboard.writeText(mode === 'link' ? promoUrl : promoWhatsappText);
      setCtaCopied(mode);
      setTimeout(() => setCtaCopied(null), 2200);
    } catch {
      setActionFeedback(`Link CTA: ${promoUrl}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Conta SaaS, Meus Avatares, Planos e Painel Administrativo"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-gray-800 bg-gray-950/75">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shrink-0 font-bold text-sm">
              {isAdmin ? 'RP' : 'AT'}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold font-orbitron text-white truncate">
                  {isAdmin ? `${ADMIN_DISPLAY_NAME} · SaaS Admin & Usuário` : 'Conta SaaS & Avatares'}
                </h2>
                {isAdmin && (
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    Admin + Usuário
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400 truncate">
                {user
                  ? `${profile?.displayName || user.displayName || 'Usuário'} (${user.email})`
                  : 'Entre com sua conta Google para ganhar 1.000 tokens (1h / 3 dias grátis) e criar até 10 avatares'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 3-Role Switcher: Admin | Lojista / Prestador | Usuário */}
            <div className="flex items-center bg-gray-800 border border-gray-700 rounded-lg p-0.5 text-[11px]">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleSelectRoleView('admin')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeRoleView === 'admin'
                      ? 'bg-amber-500 text-gray-950'
                      : 'text-gray-300 hover:text-white'
                  }`}
                >
                  Admin
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectRoleView('merchant')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeRoleView === 'merchant'
                    ? 'bg-cyan-500 text-gray-950'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                Lojista / Prestador
              </button>
              <button
                type="button"
                onClick={() => handleSelectRoleView('customer')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeRoleView === 'customer'
                    ? 'bg-[#FF5A36] text-gray-950'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                Usuário
              </button>
            </div>

            {user && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 cursor-pointer"
              >
                Sair
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white cursor-pointer"
              aria-label="Fechar painel"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 sm:px-6 pt-3 border-b border-gray-800 bg-gray-900/90 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('kanban')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'kanban'
                ? 'border-emerald-400 text-emerald-300 bg-gray-800/60'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <span>
              {activeRoleView === 'customer'
                ? 'Meu Carrinho & Status'
                : activeRoleView === 'admin'
                  ? 'Kanban Global & Pedidos'
                  : 'Esteira Kanban & Pedidos'}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono tabular-nums text-[10px]">
              {activeRoleView === 'customer'
                ? orders.filter((o) => o.kanbanStatus !== 'cancelled').length + (draft ? 1 : 0)
                : orders.filter((o) => o.kanbanStatus !== 'cancelled').length}
            </span>
          </button>

          {isMerchantMode && (
            <button
              type="button"
              onClick={() => setActiveTab('avatars')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'avatars'
                  ? 'border-cyan-400 text-cyan-300 bg-gray-800/60'
                  : 'border-transparent text-gray-400 hover:text-gray-200'
              }`}
            >
              Meus Avatares (10) & Leads
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('usage')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'usage'
                ? 'border-cyan-400 text-cyan-300 bg-gray-800/60'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            Consumo & Trial
          </button>

          {isMerchantMode && (
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'plans'
                  ? 'border-emerald-400 text-emerald-300 bg-gray-800/60'
                  : 'border-transparent text-gray-400 hover:text-gray-200'
              }`}
            >
              Planos & LGPD
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'admin'
                  ? 'border-amber-400 text-amber-300 bg-amber-500/10'
                  : 'border-transparent text-amber-300/80 hover:text-amber-200'
              }`}
            >
              <span>Painel Admin · Acessos & Viabilidade</span>
            </button>
          )}
        </div>

        {/* Admin Quick-Access Bar to jump directly into Lojista/Prestador or Usuário perspectives */}
        {isAdmin && (
          <div className="px-4 sm:px-6 py-2 bg-amber-500/10 border-b border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-200 font-semibold">
              Acesso Master Admin · Perfil ativo:{' '}
              <strong className="text-white">
                {activeRoleView === 'admin'
                  ? 'Admin Global'
                  : activeRoleView === 'merchant'
                    ? 'Lojista / Prestador'
                    : 'Usuário (Carrinho Pop)'}
              </strong>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  handleSelectRoleView('merchant');
                  setActiveTab('kanban');
                }}
                className="px-2.5 py-1 rounded-md bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/45 text-cyan-200 font-semibold cursor-pointer whitespace-nowrap"
              >
                Abrir Lojista (Kanban)
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectRoleView('merchant');
                  setActiveTab('avatars');
                }}
                className="px-2.5 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/45 text-indigo-200 font-semibold cursor-pointer whitespace-nowrap"
              >
                Abrir Lojista (Avatares & Leads)
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectRoleView('customer');
                  setActiveTab('kanban');
                }}
                className="px-2.5 py-1 rounded-md bg-[#FF5A36]/20 hover:bg-[#FF5A36]/35 border border-[#FF5A36]/55 text-orange-200 font-semibold cursor-pointer whitespace-nowrap"
              >
                Abrir Usuário (Carrinho Pop)
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {(authError || actionError) && (
            <div className="rounded-xl bg-red-950/70 border border-red-700/60 px-4 py-2.5 text-xs text-red-200">
              {authError || actionError}
            </div>
          )}
          {actionFeedback && (
            <div className="rounded-xl bg-emerald-950/70 border border-emerald-700/60 px-4 py-2.5 text-xs text-emerald-200">
              {actionFeedback}
            </div>
          )}

          {/* Sign-In CTA when logged out */}
          {!user && (
            <div className="rounded-xl bg-gradient-to-r from-cyan-950/70 via-gray-800/90 to-indigo-950/70 border border-cyan-500/35 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Teste Grátis: 1.000 Tokens · 1 Hora Total · 3 Dias
                </h3>
                <p className="text-xs text-gray-300 mt-0.5">
                  Entre com sua conta Google para criar até 10 avatares comerciais, colocar o logo da sua empresa na roupa e captar leads com Key Points automáticos.
                </p>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="px-4 py-2 rounded-lg bg-white hover:bg-gray-100 text-gray-900 font-semibold text-xs flex items-center gap-2 shrink-0 shadow cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Conectando...' : 'Entrar com Google'}
              </button>
            </div>
          )}

          {/* TAB 0: CARRINHO & STATUS (CONSUMIDOR) vs. ESTEIRA KANBAN (LOJISTA / ADMIN) */}
          {activeTab === 'kanban' && (
            activeRoleView === 'customer' ? (
              <ConsumerCartStatusView
                user={user}
                authLoading={authLoading}
                onSignIn={onSignIn}
                draft={draft}
                orders={orders}
                arrivedFromSocial={arrivedFromSocial}
                onUpdateDraftField={onUpdateDraftField}
                onConfirmDraft={onConfirmDraft}
                onDismissDraft={onDismissDraft}
                hasTranscript={hasTranscript}
                isExtractingOrder={isExtractingOrder}
                onExtractFromTranscript={onExtractFromTranscript}
                onCreateQuickOrder={onCreateQuickOrder}
              />
            ) : (
              <OrderKanbanBoard
                orders={orders}
                viewRole={activeRoleView}
                isAdmin={isAdmin}
                onOrderMutatedLocally={onOrderMutatedLocally}
                onCreateQuickOrder={onCreateQuickOrder}
                hasTranscript={hasTranscript}
                isExtractingOrder={isExtractingOrder}
                onExtractFromTranscript={onExtractFromTranscript}
              />
            )
          )}

          {/* TAB 1: USAGE & TRIAL METERING */}
          {activeTab === 'usage' && (
            <div className="space-y-4">
              {/* Trial Status Banner */}
              {trialStatus.isTrialPlan && (
                <div
                  className={`rounded-xl border p-4 ${
                    trialStatus.isBlocked
                      ? 'bg-red-950/60 border-red-500/60'
                      : 'bg-cyan-950/40 border-cyan-500/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                        Período de Testes ({TRIAL_MAX_TOKENS.toLocaleString('pt-BR')} tokens · 1h total · {TRIAL_MAX_DAYS} dias)
                      </span>
                      <p className="text-xs text-gray-300 mt-0.5">
                        {trialStatus.isBlocked
                          ? trialStatus.blockReason
                          : `Restam ${trialStatus.tokensRemaining.toLocaleString('pt-BR')} tokens · ${formatDurationShort(trialStatus.secondsRemaining)} de tempo ativo · ${trialStatus.daysRemaining} dia(s).`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('plans')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Assinar Pacote (LGPD)
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                    <div>
                      <div className="flex justify-between text-[11px] text-gray-300 mb-1">
                        <span>Tokens do Teste</span>
                        <span className="font-mono">{trialStatus.tokensUsed.toLocaleString('pt-BR')} / 1.000</span>
                      </div>
                      <div className="h-2 bg-gray-900 rounded-full overflow-hidden">
                        <div className="h-full bg-cyan-400" style={{ width: `${tokenPct}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-gray-300 mb-1">
                        <span>Tempo Ativo de Uso (máx. 1 hora)</span>
                        <span className="font-mono">{formatDurationShort(trialStatus.secondsUsed)} / 1h</span>
                      </div>
                      <div className="h-2 bg-gray-900 rounded-full overflow-hidden">
                        <div className="h-full bg-amber-400" style={{ width: `${timePct}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Plan + Real Cost Split Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-xl bg-gray-800/70 border border-gray-700 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-gray-400">Plano & LGPD</div>
                  <div className="text-lg font-bold text-white mt-0.5">{activePlan.name}</div>
                  <div className="text-xs text-gray-400 mt-1">
                    {profile?.lgpdAccepted ? (
                      <span className="text-emerald-300 font-semibold">
                        ✓ Termo LGPD v{profile.lgpdVersion || '2026.1'} aceito
                      </span>
                    ) : (
                      <span className="text-amber-300">Aceite LGPD exigido ao assinar pacote</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-gray-800/70 border border-gray-700 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-gray-400">
                    Tokens + Hosting ({tokenPct}%)
                  </div>
                  <div className="text-lg font-bold text-cyan-300 mt-0.5 font-mono">
                    {formatTokenCount(tokensUsed)}{' '}
                    <span className="text-xs text-gray-400 font-normal">/ {formatTokenCount(tokensLimit)}</span>
                  </div>
                  <div className="text-[11px] text-gray-400 mt-1">
                    {reqsUsed.toLocaleString('pt-BR')} req. hosting ({reqPct}%) · {formatDurationShort(activeSec)} ativos
                  </div>
                </div>

                <div className="rounded-xl bg-gray-800/70 border border-gray-700 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-gray-400">Custo Real Acumulado</div>
                  <div className="text-lg font-bold text-emerald-300 mt-0.5 font-mono">
                    {formatBrl(totalCostBrl)}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-1">
                    IA: <span className="text-white">{formatBrl(aiCostBrl)}</span> · Hosting:{' '}
                    <span className="text-white">{formatBrl(hostingCostBrl)}</span>
                  </div>
                </div>
              </div>

              {/* Token Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-gray-800/50 border border-gray-800 p-3">
                  <div className="text-[11px] text-gray-400">Tokens Prompt (IA)</div>
                  <div className="text-sm font-bold font-mono text-white mt-0.5">{formatTokenCount(promptTok)}</div>
                </div>
                <div className="rounded-xl bg-gray-800/50 border border-gray-800 p-3">
                  <div className="text-[11px] text-gray-400">Tokens Resposta (IA)</div>
                  <div className="text-sm font-bold font-mono text-white mt-0.5">{formatTokenCount(outputTok)}</div>
                </div>
                <div className="rounded-xl bg-gray-800/50 border border-gray-800 p-3">
                  <div className="text-[11px] text-gray-400">Tokens Voz (Live)</div>
                  <div className="text-sm font-bold font-mono text-cyan-300 mt-0.5">{formatTokenCount(audioTok)}</div>
                </div>
                <div className="rounded-xl bg-gray-800/50 border border-gray-800 p-3">
                  <div className="text-[11px] text-gray-400">Peso Hosting ({HOSTING_TOKENS_PER_REQUEST}/req)</div>
                  <div className="text-sm font-bold font-mono text-indigo-300 mt-0.5">
                    {formatTokenCount(reqsUsed * HOSTING_TOKENS_PER_REQUEST)}
                  </div>
                </div>
              </div>

              {/* Recent Events */}
              {user && (
                <div className="rounded-xl bg-gray-800/40 border border-gray-800 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                      Histórico Real de Consumo (Tokens + Hosting)
                    </h3>
                    <button
                      type="button"
                      onClick={loadUserEvents}
                      disabled={loadingEvents}
                      className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                    >
                      {loadingEvents ? 'Atualizando...' : 'Atualizar'}
                    </button>
                  </div>
                  {userEvents.length === 0 ? (
                    <p className="text-xs text-gray-500">Nenhum evento registrado ainda.</p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-800/80">
                      {userEvents.map((ev) => (
                        <div key={ev.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold text-gray-200">
                              {CATEGORY_LABELS[ev.category] ?? ev.category}
                            </span>
                            <span className="text-gray-500 ml-2 font-mono text-[11px]">{ev.endpoint}</span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                            <span className="text-cyan-300">+{formatTokenCount(ev.usageTokens)} tok</span>
                            <span className="text-indigo-300">+{ev.hostingRequests} req</span>
                            <span className="text-emerald-300">{formatBrl(ev.estimatedCostBrl)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: MY AVATARS (UP TO 10) & CLIENT LEADS / KEY POINTS */}
          {activeTab === 'avatars' && (
            user ? (
              <MyAvatarsLeadsTab
                user={user}
                currentAvatarConfig={currentAvatarConfig}
                onApplySharedAvatar={(av) => {
                  onApplySharedAvatar(av);
                  setActionFeedback(`Avatar "${av.name}" carregado no palco!`);
                }}
                onOpenClientPreview={(av) => {
                  onOpenClientPreview(av);
                  onClose();
                }}
              />
            ) : (
              <div className="rounded-xl bg-gray-800/50 border border-gray-700 p-6 text-center space-y-3">
                <p className="text-sm font-bold text-white">Crie até 10 Avatares Compartilháveis</p>
                <p className="text-xs text-gray-400">
                  Faça login com sua conta Google para salvar até 10 avatares de pizzaria, hamburgueria, brigadeiros gourmet, reformas/condomínios ou treinamento técnico e compartilhar por WhatsApp e Redes Sociais.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
                >
                  Entrar com Google
                </button>
              </div>
            )
          )}

          {/* TAB 3: SAAS PLANS & MANDATORY LGPD CONSENT */}
          {activeTab === 'plans' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/35 p-3.5 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-emerald-300">Proteção de Dados (LGPD — Lei nº 13.709/2018):</strong>{' '}
                  Ao assinar ou alterar qualquer pacote, você revisa e confirma o Termo de Consentimento LGPD com registro auditável de data e versão.
                </div>
                {profile?.lgpdAccepted && (
                  <span className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-400/50 text-[11px] font-bold text-emerald-200">
                    LGPD Ativo (v{profile.lgpdVersion || '2026.1'})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {SAAS_PLAN_LIST.map((plan) => {
                  const isCurrent = (profile?.planId ?? 'free') === plan.id;
                  const isBusy = busyActionId === `plan-${plan.id}`;
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-2xl border p-5 flex flex-col justify-between transition-colors ${
                        isCurrent
                          ? 'bg-cyan-950/40 border-cyan-400 shadow-lg shadow-cyan-950/40'
                          : 'bg-gray-800/60 border-gray-700 hover:border-gray-600'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-white">{plan.name}</h3>
                          {plan.badge && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                              {plan.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mt-1">{plan.tagline}</p>
                        <div className="mt-4 flex items-baseline gap-1">
                          <span className="text-2xl font-bold text-white">
                            {plan.priceBrlMonthly === 0 ? 'Grátis' : formatBrl(plan.priceBrlMonthly)}
                          </span>
                          {plan.priceBrlMonthly > 0 && (
                            <span className="text-xs text-gray-400">/mês</span>
                          )}
                        </div>
                        <ul className="mt-4 space-y-2 text-xs text-gray-300">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="text-emerald-400 font-bold">✓</span>
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-5 pt-3 border-t border-gray-700/70">
                        {!user ? (
                          <button
                            type="button"
                            onClick={onSignIn}
                            className="w-full py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
                          >
                            Entrar para escolher
                          </button>
                        ) : isCurrent && profile?.lgpdAccepted ? (
                          <div className="w-full py-2 rounded-lg text-xs font-bold text-center bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                            Plano Atual (LGPD Aceito)
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => setPendingLgpdPlan(plan)}
                            className="w-full py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 text-white transition-colors cursor-pointer"
                          >
                            {isBusy
                              ? 'Processando...'
                              : isCurrent
                                ? 'Confirmar Termo LGPD'
                                : `Assinar ${plan.name} (LGPD)`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: ADMIN PANEL (STRICTLY RAFAEL PERSANO IN ADMIN MODE) */}
          {activeTab === 'admin' && effectiveAdminMode && (
            <div className="space-y-5">
              {/* 1. Real SaaS Viability Economics */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Viabilidade Real do Modelo SaaS (Tokens IA + Hospedagem)
                  </h3>
                  <button
                    type="button"
                    onClick={loadAdminData}
                    disabled={loadingAdmin}
                    className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-xs text-amber-200 cursor-pointer"
                  >
                    {loadingAdmin ? 'Atualizando...' : 'Recarregar Dados'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div className="rounded-xl bg-gray-800/80 border border-gray-700 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Usuários</div>
                    <div className="text-lg font-bold text-white mt-0.5">{adminUsers.length}</div>
                    <div className="text-[10px] text-gray-400">{formatTokenCount(totalAdminTokens)} tok</div>
                  </div>
                  <div className="rounded-xl bg-gray-800/80 border border-cyan-500/30 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Custo IA (Tokens)</div>
                    <div className="text-lg font-bold font-mono text-cyan-300 mt-0.5">
                      {formatBrl(totalAdminAiCostBrl)}
                    </div>
                    <div className="text-[10px] text-gray-400">Gemini API</div>
                  </div>
                  <div className="rounded-xl bg-gray-800/80 border border-indigo-500/30 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Custo Hosting</div>
                    <div className="text-lg font-bold font-mono text-indigo-300 mt-0.5">
                      {formatBrl(totalAdminHostingCostBrl)}
                    </div>
                    <div className="text-[10px] text-gray-400">{totalAdminReqs} req · {formatDurationShort(totalAdminSeconds)}</div>
                  </div>
                  <div className="rounded-xl bg-gray-800/80 border border-amber-500/30 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Custo Total Real</div>
                    <div className="text-lg font-bold font-mono text-amber-300 mt-0.5">
                      {formatBrl(totalAdminCostBrl)}
                    </div>
                    <div className="text-[10px] text-gray-400">
                      {costPerHourBrl > 0 ? `~${formatBrl(costPerHourBrl)}/h` : 'Aguardando uso'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-gray-800/80 border border-emerald-500/30 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Receita MRR</div>
                    <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">
                      {formatBrl(totalAdminMrr)}
                    </div>
                    <div className="text-[10px] text-gray-400">Planos ativos</div>
                  </div>
                  <div className="rounded-xl bg-gray-800/80 border border-emerald-500/40 p-3">
                    <div className="text-[10px] uppercase text-gray-400">Margem Líquida</div>
                    <div className={`text-lg font-bold font-mono mt-0.5 ${netProfitBrl >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                      {totalAdminMrr > 0 ? `${marginPct}%` : formatBrl(netProfitBrl)}
                    </div>
                    <div className="text-[10px] text-gray-400">{formatBrl(netProfitBrl)}</div>
                  </div>
                </div>
              </div>

              {/* 2. Admin Promotional CTA Link Card + Admin-Only Usage Test Runner side by side */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* CTA de Divulgação por Link (Admin) */}
                <div className="rounded-xl bg-gradient-to-br from-emerald-950/50 to-gray-900 border border-emerald-500/40 p-4 space-y-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      CTA Administrativo · Aquisição de Clientes
                    </div>
                    <h4 className="text-sm font-bold text-white mt-0.5">
                      Divulgar Plataforma por Link (WhatsApp & Redes)
                    </h4>
                    <p className="text-xs text-gray-300 mt-0.5">
                      Compartilhe seu link oficial convidando empresas para o teste grátis de 3 dias (1.000 tokens / 1h).
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400 shrink-0">Código Ref:</span>
                    <input
                      type="text"
                      value={ctaCampaign}
                      onChange={(e) => setCtaCampaign(e.target.value)}
                      maxLength={32}
                      className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1 text-xs text-cyan-200 font-mono"
                    />
                  </div>

                  <div className="rounded-lg bg-gray-950/80 border border-gray-800 px-3 py-2 text-[11px] font-mono text-gray-300 break-all">
                    {promoUrl}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={promoWhatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
                    >
                      Divulgar no WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => copyCta('link')}
                      className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold text-cyan-200 cursor-pointer"
                    >
                      {ctaCopied === 'link' ? 'Link Copiado!' : 'Copiar Link CTA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyCta('social')}
                      className="px-3 py-2 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/45 border border-indigo-400/40 text-xs font-semibold text-indigo-200 cursor-pointer"
                    >
                      {ctaCopied === 'social' ? 'Texto Copiado!' : 'Copiar Copy Redes Sociais'}
                    </button>
                  </div>
                </div>

                {/* Disparador de Testes Reais de Uso (SOMENTE ADMIN) */}
                <div className="rounded-xl bg-gradient-to-br from-amber-950/45 to-gray-900 border border-amber-500/40 p-4 space-y-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Restrito ao Administrador · Rafael Persano
                    </div>
                    <h4 className="text-sm font-bold text-white mt-0.5">
                      Disparar Testes Reais de Uso (Tokens + Hosting)
                    </h4>
                    <p className="text-xs text-gray-300 mt-0.5">
                      Executa chamadas reais no servidor Gemini para auditar latência, consumo exato de tokens e custo de hospedagem por requisição.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">Cenário de Teste</label>
                      <select
                        value={testScenario}
                        onChange={(e) => setTestScenario(e.target.value as 'quick_ping' | 'sales_pitch' | 'lead_keypoints')}
                        className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="quick_ping">Saudação Curta (Ping)</option>
                        <option value="sales_pitch">Venda Comercial (Pizza/Reforma)</option>
                        <option value="lead_keypoints">Extração de Key Points</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">Disparos Reais</label>
                      <select
                        value={testIterations}
                        onChange={(e) => setTestIterations(Number(e.target.value))}
                        className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value={1}>1x chamada real</option>
                        <option value={3}>3x lote real</option>
                        <option value={5}>5x stress test real</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleRunAdminUsageTest}
                    disabled={runningTest}
                    className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-gray-700 text-gray-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    {runningTest
                      ? 'Executando teste real no servidor...'
                      : `Disparar Teste Real (${testIterations}x)`}
                  </button>

                  {lastTestResult && (
                    <div className="rounded-lg bg-gray-950/85 border border-amber-500/30 p-2.5 text-[11px] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-amber-200">
                        <span>Latência: {lastTestResult.latencyMs}ms</span>
                        <span>Tokens: {lastTestResult.usageTokens} ({lastTestResult.promptTokens}p/{lastTestResult.outputTokens}o)</span>
                        <span>Req: {lastTestResult.hostingRequests}</span>
                      </div>
                      <div className="text-emerald-300 font-mono">
                        Custo Real: {formatBrl(lastTestResult.totalCostBrl)} (IA: {formatBrl(lastTestResult.aiCostBrl)} · Hosting: {formatBrl(lastTestResult.hostingCostBrl)})
                      </div>
                      {lastTestResult.preview && (
                        <p className="text-gray-400 italic truncate">&ldquo;{lastTestResult.preview}&rdquo;</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Per-User Table */}
              <div className="rounded-xl bg-gray-800/40 border border-gray-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                    Contas, Limite Trial (1.000 tok / 1h / 3d) & Consumo Real
                  </h4>
                  <span className="text-[11px] text-gray-400">{adminUsers.length} contas</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-950/70 text-[10px] uppercase tracking-wider text-gray-400">
                      <tr>
                        <th className="px-3 py-2.5">Usuário</th>
                        <th className="px-3 py-2.5">Plano / LGPD</th>
                        <th className="px-3 py-2.5 text-right">Tokens</th>
                        <th className="px-3 py-2.5 text-right">Tempo / Req</th>
                        <th className="px-3 py-2.5 text-right">IA + Hosting</th>
                        <th className="px-3 py-2.5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800">
                      {adminUsers.map((u) => {
                        const tStat = evaluateTrialStatus({
                          planId: u.planId,
                          role: u.role,
                          usageTokensTotal: u.usageTokensTotal,
                          monthlyTokenLimit: u.monthlyTokenLimit,
                          activeUsageSeconds: u.activeUsageSeconds,
                          createdAt: u.createdAt,
                          trialExpiresAt: u.trialExpiresAt,
                        });
                        const uAi = u.aiCostBrl ?? 0;
                        const uHost = u.hostingCostBrl ?? Math.max(0, (u.estimatedCostBrl || 0) - uAi);
                        return (
                          <tr key={u.uid} className="hover:bg-gray-800/50">
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-white flex items-center gap-1.5">
                                <span>{u.displayName}</span>
                                {u.role === 'admin' && (
                                  <span className="px-1.5 py-0.5 text-[9px] rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-400">{u.email}</div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <select
                                  value={u.planId}
                                  disabled={busyActionId === `admin-plan-${u.uid}`}
                                  onChange={(e) => handleAdminChangePlan(u.uid, e.target.value as PlanId)}
                                  className="bg-gray-900 border border-gray-700 rounded-md px-2 py-1 text-xs text-gray-200"
                                >
                                  <option value="free">Trial (1k / 3d)</option>
                                  <option value="pro">Pro (R$ 79)</option>
                                  <option value="business">Business (R$ 249)</option>
                                </select>
                                <select
                                  value={u.accountType ?? 'merchant'}
                                  disabled={busyActionId === `admin-type-${u.uid}`}
                                  onChange={(e) =>
                                    handleAdminToggleAccountType(u.uid, e.target.value as AccountType)
                                  }
                                  className="bg-gray-900 border border-gray-700 rounded-md px-2 py-1 text-xs text-cyan-200"
                                >
                                  <option value="merchant">Lojista / Prestador</option>
                                  <option value="customer">Usuário</option>
                                </select>
                              </div>
                              <div className="text-[10px] mt-1">
                                {u.lgpdAccepted ? (
                                  <span className="text-emerald-400">✓ LGPD OK</span>
                                ) : (
                                  <span className="text-gray-500">LGPD pendente</span>
                                )}
                                {u.planId === 'free' && (
                                  <span className={`ml-2 ${tStat.isBlocked ? 'text-red-400 font-bold' : 'text-cyan-400'}`}>
                                    {tStat.isBlocked ? 'Trial encerrado' : `${tStat.daysRemaining}d rest.`}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">
                              <div className="text-cyan-300 font-semibold">
                                {formatTokenCount(u.usageTokensTotal)}
                              </div>
                              <div className="text-[10px] text-gray-500">
                                / {formatTokenCount(u.monthlyTokenLimit)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">
                              <div className="text-gray-200">{formatDurationShort(u.activeUsageSeconds ?? 0)}</div>
                              <div className="text-[10px] text-indigo-300">{u.hostingRequests} req</div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">
                              <div className="text-emerald-300 font-semibold">{formatBrl(u.estimatedCostBrl)}</div>
                              <div className="text-[10px] text-gray-400">
                                IA {formatBrl(uAi)} · H {formatBrl(uHost)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={busyActionId === `admin-reset-${u.uid}`}
                                onClick={() => handleAdminResetCycle(u.uid)}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 border border-gray-600 text-[11px] text-gray-200 cursor-pointer"
                              >
                                Zerar / Renovar 3d
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Global Event Feed */}
              <div className="rounded-xl bg-gray-800/40 border border-gray-800 p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-300 mb-2">
                  Últimos Eventos Reais de Consumo (Global)
                </h4>
                {adminEvents.length === 0 ? (
                  <p className="text-xs text-gray-500">Nenhum evento registrado ainda.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-gray-800/80">
                    {adminEvents.map((ev) => (
                      <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-amber-300 font-medium">{ev.userEmail}</span>
                          <span className="text-gray-500 mx-1.5">·</span>
                          <span className="text-gray-200">{CATEGORY_LABELS[ev.category] ?? ev.category}</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                          <span className="text-cyan-300">+{formatTokenCount(ev.usageTokens)} tok</span>
                          <span className="text-indigo-300">+{ev.hostingRequests} req</span>
                          <span className="text-emerald-300">{formatBrl(ev.estimatedCostBrl)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mandatory LGPD Consent Modal when subscribing or confirming a package */}
      <LgpdConsentModal
        plan={pendingLgpdPlan}
        busy={Boolean(busyActionId && busyActionId.startsWith('plan-'))}
        onCancel={() => setPendingLgpdPlan(null)}
        onConfirm={handleConfirmPlanWithLgpd}
      />
    </div>
  );
};

export default SaasAccountPanel;
