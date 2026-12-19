import React, { useMemo, useState } from 'react';
import {
  AvatarModality,
  OrderKanbanStatus,
  OrderRecord,
  PaymentMethod,
} from '../types';
import { formatBrlCurrency, getModalityPreset } from '../utils/avatarModalities';
import {
  ACTIVE_KANBAN_STAGES,
  buildOrderWhatsappHref,
  deleteOrderRecord,
  formatDeliveryDateLabel,
  formatOrderDateShort,
  formatOrderTimestamp,
  getKanbanStageMeta,
  getNextKanbanStage,
  getPrevKanbanStage,
  OrderViewRole,
  PAYMENT_METHOD_LABELS,
  updateOrderKanbanStatus,
} from '../utils/orderService';

interface OrderKanbanBoardProps {
  orders: OrderRecord[];
  viewRole: OrderViewRole;
  isAdmin: boolean;
  isModal?: boolean;
  initialViewMode?: 'kanban' | 'sequence';
  onClose?: () => void;
  onOrderMutatedLocally?: (
    orderId: string,
    nextStatus: OrderKanbanStatus | 'deleted',
    deliveryPatch?: {
      deliveryDate?: string;
      deliveryWindow?: string;
      deliveryEstimate?: string;
    }
  ) => void;
  onCreateQuickOrder?: (payload: {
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
  hasTranscript?: boolean;
  isExtractingOrder?: boolean;
  onExtractFromTranscript?: () => void;
}

const OrderKanbanBoard: React.FC<OrderKanbanBoardProps> = ({
  orders,
  viewRole,
  isAdmin,
  isModal = false,
  initialViewMode = 'kanban',
  onClose,
  onOrderMutatedLocally,
  onCreateQuickOrder,
  hasTranscript = false,
  isExtractingOrder = false,
  onExtractFromTranscript,
}) => {
  const [viewMode, setViewMode] = useState<'kanban' | 'sequence'>(
    viewRole === 'customer' ? 'sequence' : initialViewMode
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [businessFilter, setBusinessFilter] = useState<string>('all');
  const [showCancelled, setShowCancelled] = useState(false);
  const [draggingOrderId, setDraggingOrderId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<OrderKanbanStatus | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Quick Manual Order Creator
  const [showQuickForm, setShowQuickForm] = useState(false);
  const [qName, setQName] = useState('');
  const [qPhone, setQPhone] = useState('');
  const [qAddress, setQAddress] = useState('');
  const [qDeliveryDate, setQDeliveryDate] = useState('');
  const [qDeliveryWindow, setQDeliveryWindow] = useState('');
  const [qDeliveryEstimate, setQDeliveryEstimate] = useState('');
  const [qPayment, setQPayment] = useState<PaymentMethod>('pix');
  const [qPaymentDetails, setQPaymentDetails] = useState('');
  const [qItemName, setQItemName] = useState('');
  const [qQty, setQQty] = useState(1);
  const [qPrice, setQPrice] = useState(0);
  const [qNotes, setQNotes] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  // Inline delivery schedule editor for merchants/admins
  const [editingDeliveryId, setEditingDeliveryId] = useState<string | null>(null);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editDeliveryWindow, setEditDeliveryWindow] = useState('');
  const [editDeliveryEstimate, setEditDeliveryEstimate] = useState('');

  const canManagePipeline = viewRole === 'admin' || viewRole === 'merchant';

  const businessOptions = useMemo(() => {
    const names = new Set<string>();
    orders.forEach((o) => {
      if (o.businessName) names.add(o.businessName);
    });
    return Array.from(names).sort();
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (!showCancelled && o.kanbanStatus === 'cancelled') return false;
      if (businessFilter !== 'all' && o.businessName !== businessFilter) return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.deliveryAddress.toLowerCase().includes(q) ||
        o.businessName.toLowerCase().includes(q) ||
        o.items.some((it) => it.name.toLowerCase().includes(q))
      );
    });
  }, [orders, searchTerm, businessFilter, showCancelled]);

  const totalRevenueBrl = useMemo(
    () =>
      filteredOrders
        .filter((o) => o.kanbanStatus !== 'cancelled')
        .reduce((acc, o) => acc + (Number(o.totalBrl) || 0), 0),
    [filteredOrders]
  );

  const activeCount = useMemo(
    () =>
      filteredOrders.filter(
        (o) => o.kanbanStatus !== 'completed' && o.kanbanStatus !== 'cancelled'
      ).length,
    [filteredOrders]
  );

  const handleMoveStage = async (order: OrderRecord, targetStage: OrderKanbanStatus) => {
    if (!canManagePipeline || order.kanbanStatus === targetStage) return;
    if (
      !isAdmin &&
      (order.kanbanStatus === 'completed' || order.kanbanStatus === 'cancelled')
    ) {
      setErrorMsg('Pedidos concluídos ou cancelados só podem ser reabertos pelo Administrador.');
      return;
    }
    setBusyOrderId(order.id);
    setErrorMsg('');
    setFeedback('');
    try {
      await updateOrderKanbanStatus(order.id, targetStage);
      onOrderMutatedLocally?.(order.id, targetStage);
      setFeedback(
        `Pedido ${order.orderCode} movido para "${getKanbanStageMeta(targetStage).label}".`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar etapa do pedido.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: OrderRecord) => {
    if (!canManagePipeline) return;
    setBusyOrderId(order.id);
    setErrorMsg('');
    try {
      await deleteOrderRecord(order.id);
      onOrderMutatedLocally?.(order.id, 'deleted');
      setFeedback(`Pedido ${order.orderCode} removido.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir pedido.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDropOnStage = (stageId: OrderKanbanStatus) => {
    setDragOverStage(null);
    if (!draggingOrderId) return;
    const found = orders.find((o) => o.id === draggingOrderId);
    setDraggingOrderId(null);
    if (found && found.kanbanStatus !== stageId) {
      handleMoveStage(found, stageId);
    }
  };

  const openDeliveryEditor = (order: OrderRecord) => {
    if (editingDeliveryId === order.id) {
      setEditingDeliveryId(null);
      return;
    }
    setEditingDeliveryId(order.id);
    setEditDeliveryDate(order.deliveryDate || '');
    setEditDeliveryWindow(order.deliveryWindow || '');
    setEditDeliveryEstimate(order.deliveryEstimate || '');
  };

  const handleSaveDeliverySchedule = async (order: OrderRecord) => {
    if (!canManagePipeline) return;
    setBusyOrderId(order.id);
    setErrorMsg('');
    setFeedback('');
    const patch = {
      deliveryDate: editDeliveryDate.trim(),
      deliveryWindow: editDeliveryWindow.trim(),
      deliveryEstimate: editDeliveryEstimate.trim(),
    };
    try {
      await updateOrderKanbanStatus(order.id, order.kanbanStatus, patch);
      onOrderMutatedLocally?.(order.id, order.kanbanStatus, patch);
      setEditingDeliveryId(null);
      setFeedback(`Data e prazo de entrega do pedido ${order.orderCode} atualizados.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar prazo de entrega.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitQuickOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateQuickOrder) return;
    if (!qName.trim() || !qItemName.trim()) {
      setErrorMsg('Informe pelo menos o nome do cliente e o item/serviço.');
      return;
    }
    setSavingQuick(true);
    setErrorMsg('');
    try {
      await onCreateQuickOrder({
        customerName: qName.trim(),
        customerPhone: qPhone.trim(),
        deliveryAddress: qAddress.trim() || 'Retirada no local / A confirmar',
        deliveryDate: qDeliveryDate.trim(),
        deliveryWindow: qDeliveryWindow.trim(),
        deliveryEstimate: qDeliveryEstimate.trim(),
        paymentMethod: qPayment,
        paymentDetails: qPaymentDetails.trim(),
        itemName: qItemName.trim(),
        quantity: Math.max(1, Number(qQty) || 1),
        unitPriceBrl: Math.max(0, Number(qPrice) || 0),
        notes: qNotes.trim(),
      });
      setQName('');
      setQPhone('');
      setQAddress('');
      setQDeliveryDate('');
      setQDeliveryWindow('');
      setQDeliveryEstimate('');
      setQPayment('pix');
      setQPaymentDetails('');
      setQItemName('');
      setQQty(1);
      setQPrice(0);
      setQNotes('');
      setShowQuickForm(false);
      setFeedback('Novo pedido criado na sequência e enviado para a esteira Kanban!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível criar o pedido.');
    } finally {
      setSavingQuick(false);
    }
  };

  const buildWhatsappHref = (order: OrderRecord): string | null =>
    buildOrderWhatsappHref(order, {
      includeOrderLink: true,
      isStatusUpdate: true,
    });

  const roleHeaderInfo =
    viewRole === 'admin'
      ? {
          badge: 'Admin · Visão Global',
          badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
          title: 'Central Global de Pedidos & Esteira Kanban',
          subtitle: 'Você visualiza e gerencia todos os pedidos de todos os lojistas/prestadores e consumidores.',
        }
      : viewRole === 'merchant'
        ? {
            badge: 'Lojista / Prestador',
            badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
            title: 'Esteira de Produção Kanban & Fichas na Sequência',
            subtitle: 'Acompanhe os pedidos feitos pelos consumidores com o seu avatar e avance cada etapa da produção.',
          }
        : {
            badge: 'Consumidor · Meus Pedidos',
            badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
            title: 'Meus Pedidos em Acompanhamento',
            subtitle: 'Veja suas fichas de pedido consolidadas e acompanhe o andamento em tempo real na esteira do lojista.',
          };

  const boardContent = (
    <div className="flex flex-col h-full space-y-4 text-white">
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-bold font-orbitron text-white">
              {roleHeaderInfo.title}
            </h3>
            <span className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded border ${roleHeaderInfo.badgeClass}`}>
              {roleHeaderInfo.badge}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">{roleHeaderInfo.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Toggle: Kanban vs Fichas na Sequência */}
          <div className="flex items-center bg-gray-800 border border-gray-700 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-cyan-500 text-gray-950'
                  : 'text-gray-300 hover:text-white'
              }`}
            >
              Esteira Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sequence')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                viewMode === 'sequence'
                  ? 'bg-emerald-500 text-gray-950'
                  : 'text-gray-300 hover:text-white'
              }`}
            >
              Fichas na Sequência ({filteredOrders.length})
            </button>
          </div>

          {hasTranscript && onExtractFromTranscript && (
            <button
              type="button"
              onClick={onExtractFromTranscript}
              disabled={isExtractingOrder}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/50 text-emerald-200 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isExtractingOrder ? 'Consolidando...' : '+ Consolidar Conversa'}
            </button>
          )}

          {onCreateQuickOrder && (
            <button
              type="button"
              onClick={() => setShowQuickForm((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold text-gray-100 cursor-pointer"
            >
              {showQuickForm ? 'Fechar Formulário' : '+ Pedido Manual'}
            </button>
          )}

          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 border border-gray-700 cursor-pointer"
            >
              Fechar
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-800/60 border border-gray-700/80 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-gray-400">Na Fila Ativa: </span>
            <strong className="text-cyan-300 font-mono text-sm">{activeCount}</strong>
          </div>
          <div>
            <span className="text-gray-400">Total Listado: </span>
            <strong className="text-white font-mono text-sm">{filteredOrders.length}</strong>
          </div>
          <div>
            <span className="text-gray-400">Volume Consolidado: </span>
            <strong className="text-emerald-300 font-mono text-sm">
              {formatBrlCurrency(totalRevenueBrl)}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar #001, nome, endereço ou item..."
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 w-52 focus:outline-none focus:border-cyan-500"
          />
          {viewRole === 'admin' && businessOptions.length > 1 && (
            <select
              value={businessFilter}
              onChange={(e) => setBusinessFilter(e.target.value)}
              className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">Todas as Empresas ({businessOptions.length})</option>
              {businessOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
              className="accent-red-500"
            />
            <span>Mostrar cancelados</span>
          </label>
        </div>
      </div>

      {/* Feedback / Error */}
      {errorMsg && (
        <div className="rounded-xl bg-red-950/70 border border-red-700/60 px-3.5 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl bg-emerald-950/70 border border-emerald-700/60 px-3.5 py-2 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Quick Manual Order Form */}
      {showQuickForm && onCreateQuickOrder && (
        <form
          onSubmit={handleSubmitQuickOrder}
          className="rounded-xl bg-gray-800/80 border border-cyan-500/40 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
        >
          <input
            type="text"
            value={qName}
            onChange={(e) => setQName(e.target.value)}
            placeholder="Nome do cliente *"
            required
            maxLength={100}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <input
            type="text"
            value={qPhone}
            onChange={(e) => setQPhone(e.target.value)}
            placeholder="WhatsApp / Telefone"
            maxLength={40}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <input
            type="text"
            value={qAddress}
            onChange={(e) => setQAddress(e.target.value)}
            placeholder="Endereço completo *"
            maxLength={260}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white sm:col-span-2"
          />
          <input
            type="text"
            value={qItemName}
            onChange={(e) => setQItemName(e.target.value)}
            placeholder="Produto ou Serviço *"
            required
            maxLength={100}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={999}
              value={qQty}
              onChange={(e) => setQQty(Number(e.target.value))}
              placeholder="Qtd"
              className="w-20 bg-gray-950 border border-gray-700 rounded-lg px-2 py-1.5 text-white"
            />
            <input
              type="number"
              min={0}
              step="0.01"
              value={qPrice}
              onChange={(e) => setQPrice(Number(e.target.value))}
              placeholder="Valor R$"
              className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-2 py-1.5 text-white"
            />
          </div>
          <select
            value={qPayment}
            onChange={(e) => setQPayment(e.target.value as PaymentMethod)}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          >
            <option value="pix">Pix</option>
            <option value="credit_card">Cartão de Crédito</option>
            <option value="debit_card">Cartão de Débito</option>
            <option value="cash">Dinheiro</option>
            <option value="transfer">Transferência / Boleto</option>
            <option value="pending">A combinar</option>
          </select>
          <input
            type="text"
            value={qPaymentDetails}
            onChange={(e) => setQPaymentDetails(e.target.value)}
            placeholder="Troco / Parcelas / Obs."
            maxLength={160}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <input
            type="date"
            value={qDeliveryDate}
            onChange={(e) => setQDeliveryDate(e.target.value)}
            title="Data de entrega"
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <input
            type="text"
            value={qDeliveryWindow}
            onChange={(e) => setQDeliveryWindow(e.target.value)}
            placeholder="Quando entrega (ex: Hoje 20h, Tarde)"
            maxLength={60}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
          />
          <input
            type="text"
            value={qDeliveryEstimate}
            onChange={(e) => setQDeliveryEstimate(e.target.value)}
            placeholder="Prazo de entrega (ex: 40 min, 2 dias)"
            maxLength={60}
            className="bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white sm:col-span-2"
          />
          <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-2">
            <input
              type="text"
              value={qNotes}
              onChange={(e) => setQNotes(e.target.value)}
              placeholder="Observações para produção/entrega..."
              maxLength={500}
              className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-white"
            />
            <button
              type="submit"
              disabled={savingQuick}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer shrink-0 disabled:opacity-60"
            >
              {savingQuick ? 'Salvando...' : 'Criar Ficha na Sequência'}
            </button>
          </div>
        </form>
      )}

      {/* Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-2xl bg-gray-800/40 border border-dashed border-gray-700 p-8 text-center space-y-2">
          <div className="text-sm font-bold text-white">Nenhum pedido na fila ainda</div>
          <p className="text-xs text-gray-400 max-w-md mx-auto">
            Converse com o avatar dizendo o que deseja pedir, seu nome, endereço e forma de pagamento.
            O avatar grava automaticamente e gera o card consolidado aqui na sequência e na esteira Kanban!
          </p>
        </div>
      ) : viewMode === 'kanban' ? (
        /* ================================================================
         * VIEW 1: ESTEIRA DE PRODUÇÃO KANBAN (5 Colunas + Drag & Drop)
         * ================================================================ */
        <div className="flex-1 overflow-x-auto pb-2">
          <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 min-w-[280px]">
            {ACTIVE_KANBAN_STAGES.map((stage) => {
              const stageOrders = filteredOrders.filter((o) => o.kanbanStatus === stage.id);
              const isDropTarget = dragOverStage === stage.id;
              return (
                <div
                  key={stage.id}
                  onDragOver={(e) => {
                    if (!canManagePipeline) return;
                    e.preventDefault();
                    setDragOverStage(stage.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverStage === stage.id) setDragOverStage(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnStage(stage.id);
                  }}
                  className={`rounded-2xl border p-2.5 flex flex-col min-h-[280px] transition-colors ${
                    isDropTarget
                      ? `${stage.accentBg} ${stage.accentBorder} ring-2 ring-cyan-400/50`
                      : 'bg-gray-900/75 border-gray-800'
                  }`}
                >
                  {/* Column Header */}
                  <div className={`rounded-xl px-3 py-2 mb-2.5 border ${stage.accentBg} ${stage.accentBorder}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${stage.dotColor}`} />
                        <span className={`text-xs font-bold truncate ${stage.accentText}`}>
                          {stage.label}
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-gray-950/70 text-[11px] font-mono font-bold text-white shrink-0">
                        {stageOrders.length}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-300/80 mt-0.5 truncate">{stage.description}</p>
                  </div>

                  {/* Cards inside Column */}
                  <div className="space-y-2.5 flex-1">
                    {stageOrders.length === 0 ? (
                      <div className="h-24 rounded-xl border border-dashed border-gray-800 flex items-center justify-center text-[11px] text-gray-500 px-2 text-center">
                        {canManagePipeline ? 'Arraste um card aqui' : 'Nenhum pedido nesta etapa'}
                      </div>
                    ) : (
                      stageOrders.map((order) => {
                        const prevStage = getPrevKanbanStage(order.kanbanStatus);
                        const nextStage = getNextKanbanStage(order.kanbanStatus);
                        const isTerminal =
                          order.kanbanStatus === 'completed' || order.kanbanStatus === 'cancelled';
                        const canMoveThis = canManagePipeline && (!isTerminal || isAdmin);
                        const waHref = buildWhatsappHref(order);
                        const isBusy = busyOrderId === order.id;

                        return (
                          <div
                            key={order.id}
                            draggable={canMoveThis}
                            onDragStart={() => setDraggingOrderId(order.id)}
                            onDragEnd={() => {
                              setDraggingOrderId(null);
                              setDragOverStage(null);
                            }}
                            className={`rounded-xl bg-gray-950/95 border border-gray-700/80 hover:border-cyan-500/50 p-3 space-y-2 shadow-md transition-all ${
                              canMoveThis ? 'cursor-grab active:cursor-grabbing' : ''
                            } ${isBusy ? 'opacity-60' : ''}`}
                          >
                            {/* Card Top Row: Sequential Code + Time + Business */}
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 font-mono font-extrabold text-xs shrink-0">
                                  {order.orderCode}
                                </span>
                                <span className="text-[10px] text-gray-400 truncate">
                                  {formatOrderTimestamp(order.createdAt)}
                                </span>
                              </div>
                              <span className="text-[10px] font-mono font-bold text-emerald-300 shrink-0">
                                {order.totalBrl > 0 ? formatBrlCurrency(order.totalBrl) : 'A orçar'}
                              </span>
                            </div>

                            {viewRole === 'admin' && (
                              <div className="text-[10px] text-amber-300/90 font-semibold truncate">
                                Loja: {order.businessName} · {getModalityPreset(order.modality as AvatarModality).shortLabel}
                              </div>
                            )}

                            {/* Customer Name, Address, Payment */}
                            <div className="space-y-1 text-[11px] bg-gray-900/80 rounded-lg p-2 border border-gray-800">
                              <div className="font-bold text-white truncate">
                                {order.customerName}
                                {order.customerPhone ? (
                                  <span className="text-gray-400 font-normal"> · {order.customerPhone}</span>
                                ) : null}
                              </div>
                              <div className="text-gray-300 leading-snug break-words">
                                <span className="text-gray-500">End.: </span>
                                {order.deliveryAddress}
                              </div>
                              {/* Data, Quando e Prazo de Entrega */}
                              <div className="pt-1 border-t border-gray-800/80 space-y-0.5 text-[10px]">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-gray-400">Entrega:</span>
                                  <span className="text-cyan-200 font-medium truncate">
                                    {formatDeliveryDateLabel(order.deliveryDate)}
                                    {order.deliveryWindow ? ` · ${order.deliveryWindow}` : ''}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-gray-400">Prazo:</span>
                                  <span className="text-emerald-300 font-semibold truncate">
                                    {order.deliveryEstimate?.trim() || 'A definir'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[10px] font-semibold">
                                  {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                                </span>
                                {order.paymentDetails && (
                                  <span className="text-[10px] text-gray-400 truncate">
                                    {order.paymentDetails}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Inline Merchant Delivery Editor */}
                            {editingDeliveryId === order.id && canMoveThis && (
                              <div className="space-y-1.5 bg-gray-900 border border-cyan-500/40 rounded-lg p-2 text-[11px]">
                                <input
                                  type="date"
                                  value={editDeliveryDate}
                                  onChange={(e) => setEditDeliveryDate(e.target.value)}
                                  className="w-full bg-gray-950 border border-gray-700 rounded px-2 py-1 text-white"
                                />
                                <input
                                  type="text"
                                  value={editDeliveryWindow}
                                  onChange={(e) => setEditDeliveryWindow(e.target.value)}
                                  placeholder="Quando entrega (ex: 20h, Tarde)"
                                  maxLength={60}
                                  className="w-full bg-gray-950 border border-gray-700 rounded px-2 py-1 text-white"
                                />
                                <input
                                  type="text"
                                  value={editDeliveryEstimate}
                                  onChange={(e) => setEditDeliveryEstimate(e.target.value)}
                                  placeholder="Prazo (ex: 35-45 min)"
                                  maxLength={60}
                                  className="w-full bg-gray-950 border border-gray-700 rounded px-2 py-1 text-white"
                                />
                                <div className="flex justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingDeliveryId(null)}
                                    className="px-2 py-0.5 rounded bg-gray-800 text-gray-300 text-[10px] cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSaveDeliverySchedule(order)}
                                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] cursor-pointer"
                                  >
                                    Salvar Prazo
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Items with optional product photo thumbnails */}
                            <ul className="space-y-1 text-[11px] text-gray-200">
                              {order.items.slice(0, 5).map((it, i) => (
                                <li key={i} className="flex items-center gap-1.5">
                                  {it.imageUrl && (
                                    <img
                                      src={it.imageUrl}
                                      alt={it.name}
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className="w-7 h-7 rounded object-cover border border-gray-700 shrink-0 bg-gray-900"
                                    />
                                  )}
                                  <span className="truncate">
                                    <strong className="text-cyan-300">{it.quantity}x</strong> {it.name}
                                  </span>
                                </li>
                              ))}
                              {order.items.length > 5 && (
                                <li className="text-[10px] text-gray-400">
                                  +{order.items.length - 5} item(ns)...
                                </li>
                              )}
                            </ul>

                            {order.notes && (
                              <div className="text-[10px] text-amber-200/90 bg-amber-950/35 border border-amber-500/25 rounded px-2 py-1 leading-snug">
                                Obs.: {order.notes}
                              </div>
                            )}

                            {/* Kanban Controls (Merchant & Admin) */}
                            {canManagePipeline && (
                              <div className="pt-1.5 border-t border-gray-800 flex items-center justify-between gap-1">
                                <div className="flex items-center gap-1">
                                  {prevStage && canMoveThis && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleMoveStage(order, prevStage)}
                                      className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-200 cursor-pointer"
                                      title={`Voltar para ${getKanbanStageMeta(prevStage).label}`}
                                    >
                                      ←
                                    </button>
                                  )}
                                  {canMoveThis && (
                                    <button
                                      type="button"
                                      onClick={() => openDeliveryEditor(order)}
                                      className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-cyan-200 cursor-pointer"
                                      title="Editar data e prazo de entrega"
                                    >
                                      Prazo
                                    </button>
                                  )}
                                  {waHref && (
                                    <a
                                      href={waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2 py-1 rounded bg-emerald-900/50 hover:bg-emerald-800/70 border border-emerald-500/40 text-[10px] text-emerald-200 font-semibold"
                                      title="Avisar cliente no WhatsApp"
                                    >
                                      WhatsApp
                                    </a>
                                  )}
                                </div>

                                {nextStage && canMoveThis ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleMoveStage(order, nextStage)}
                                    className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    {getKanbanStageMeta(nextStage).shortLabel} →
                                  </button>
                                ) : isAdmin && isTerminal ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleMoveStage(order, 'preparing')}
                                    className="px-2 py-1 rounded bg-amber-600/30 hover:bg-amber-600/50 border border-amber-500/40 text-amber-200 text-[10px] font-semibold cursor-pointer"
                                  >
                                    Reabrir
                                  </button>
                                ) : null}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ================================================================
         * VIEW 2: LISTA DE PEDIDOS NA SEQUÊNCIA (FICHAS CONSOLIDADAS)
         * ================================================================ */
        <div className="space-y-2.5">
          {filteredOrders.map((order, idx) => {
            const stage = getKanbanStageMeta(order.kanbanStatus);
            const activeStageIndex = ACTIVE_KANBAN_STAGES.findIndex(
              (s) => s.id === order.kanbanStatus
            );
            const isTerminal =
              order.kanbanStatus === 'completed' || order.kanbanStatus === 'cancelled';
            const canMoveThis = canManagePipeline && (!isTerminal || isAdmin);
            const waHref = buildWhatsappHref(order);

            return (
              <div
                key={order.id}
                className="rounded-2xl bg-gray-900/90 border border-gray-700/80 hover:border-cyan-500/40 p-4 space-y-3 shadow"
              >
                {/* Sequential Ticket Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-500 text-gray-950 font-mono font-extrabold text-xs">
                      Ficha {order.orderCode}
                    </span>
                    <span className="text-[11px] text-gray-400 font-mono">
                      #{idx + 1} na fila · {formatOrderDateShort(order.createdAt)}
                    </span>
                    <span className="text-xs font-bold text-gray-200">
                      {order.businessName}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-gray-800 text-gray-300">
                      Avatar: {order.avatarName}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1.5 ${stage.accentBg} ${stage.accentBorder} ${stage.accentText}`}>
                      <span className={`w-2 h-2 rounded-full ${stage.dotColor}`} />
                      {stage.label}
                    </span>
                    <span className="text-sm font-extrabold font-mono text-emerald-300">
                      {order.totalBrl > 0 ? formatBrlCurrency(order.totalBrl) : 'A orçar'}
                    </span>
                  </div>
                </div>

                {/* Main Ficha Grid: Nome | Endereço | Forma de Pagamento | Itens */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                  <div className="md:col-span-3 bg-gray-950/70 border border-gray-800 rounded-xl p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400">Nome do Cliente</div>
                    <div className="font-bold text-white mt-0.5">{order.customerName}</div>
                    {order.customerPhone && (
                      <div className="text-[11px] text-cyan-300 mt-0.5 font-mono">
                        {order.customerPhone}
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-4 bg-gray-950/70 border border-gray-800 rounded-xl p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400">Endereço & Entrega</div>
                    <div className="text-gray-100 mt-0.5 leading-snug">{order.deliveryAddress}</div>
                    <div className="mt-2 pt-1.5 border-t border-gray-800/80 grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-[10px] text-gray-500 block">Data</span>
                        <span className="text-white font-mono tabular-nums">
                          {formatDeliveryDateLabel(order.deliveryDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-gray-500 block">Quando</span>
                        <span className="text-cyan-200">{order.deliveryWindow?.trim() || 'Assim que pronto'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-gray-500 block">Prazo</span>
                        <span className="text-emerald-300 font-semibold">
                          {order.deliveryEstimate?.trim() || 'A definir'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-2 bg-gray-950/70 border border-gray-800 rounded-xl p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400">Forma de Pagamento</div>
                    <div className="font-bold text-amber-300 mt-0.5">
                      {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                    </div>
                    {order.paymentDetails && (
                      <div className="text-[11px] text-gray-400 mt-0.5">{order.paymentDetails}</div>
                    )}
                  </div>

                  <div className="md:col-span-3 bg-gray-950/70 border border-gray-800 rounded-xl p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400">Itens do Pedido</div>
                    <ul className="mt-1 space-y-1 text-[11px] text-gray-200">
                      {order.items.map((it, i) => (
                        <li key={i} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {it.imageUrl && (
                              <img
                                src={it.imageUrl}
                                alt={it.name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-7 h-7 rounded object-cover border border-gray-700 shrink-0 bg-gray-900"
                              />
                            )}
                            <span className="truncate">
                              <strong className="text-cyan-300">{it.quantity}x</strong> {it.name}
                            </span>
                          </div>
                          {it.unitPriceBrl > 0 && (
                            <span className="font-mono tabular-nums text-gray-400 shrink-0">
                              {formatBrlCurrency(it.quantity * it.unitPriceBrl)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {order.notes && (
                      <div className="text-[10px] text-amber-300 mt-1.5">Obs.: {order.notes}</div>
                    )}
                  </div>
                </div>

                {/* Consumer Live Progress Stepper OR Merchant Quick Stage Bar */}
                {viewRole === 'customer' ? (
                  <div className="pt-1">
                    <div className="grid grid-cols-5 gap-1">
                      {ACTIVE_KANBAN_STAGES.map((st, sIdx) => {
                        const reached = activeStageIndex >= sIdx;
                        return (
                          <div key={st.id} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                reached ? st.dotColor : 'bg-gray-800'
                              }`}
                            />
                            <div
                              className={`text-[10px] text-center truncate ${
                                reached ? 'text-white font-semibold' : 'text-gray-500'
                              }`}
                            >
                              {st.shortLabel}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1">
                      {ACTIVE_KANBAN_STAGES.map((st) => {
                        const isCur = order.kanbanStatus === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            disabled={!canMoveThis || busyOrderId === order.id || isCur}
                            onClick={() => handleMoveStage(order, st.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:cursor-default ${
                              isCur
                                ? `${st.accentBg} ${st.accentBorder} ${st.accentText}`
                                : 'bg-gray-800/80 hover:bg-gray-700 border-gray-700 text-gray-300 disabled:opacity-45'
                            }`}
                          >
                            {st.shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold"
                        >
                          WhatsApp Cliente
                        </a>
                      )}
                      {canMoveThis && order.kanbanStatus !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handleMoveStage(order, 'cancelled')}
                          className="px-2 py-1 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-700/50 text-red-200 text-[11px] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(order)}
                        className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-red-950/80 text-gray-400 hover:text-red-200 text-[11px] cursor-pointer"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (!isModal) {
    return boardContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Esteira de Produção Kanban e Lista Sequencial de Pedidos"
    >
      <div className="w-full max-w-7xl max-h-[93vh] bg-gray-950 border border-gray-700/80 rounded-2xl shadow-2xl p-4 sm:p-6 overflow-y-auto">
        {boardContent}
      </div>
    </div>
  );
};

export default OrderKanbanBoard;
