import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  OrderDraft,
  OrderKanbanStatus,
  OrderRecord,
  PaymentMethod,
} from '../types';
import { formatBrlCurrency } from '../utils/avatarModalities';
import {
  ACTIVE_KANBAN_STAGES,
  buildOrderWhatsappHref,
  formatDeliveryDateLabel,
  formatOrderDateShort,
  getKanbanStageMeta,
  PAYMENT_METHOD_LABELS,
} from '../utils/orderService';

interface ConsumerCartStatusViewProps {
  user: User | null;
  authLoading?: boolean;
  onSignIn: () => void;
  draft: OrderDraft | null;
  orders: OrderRecord[];
  arrivedFromSocial?: boolean;
  isModal?: boolean;
  onClose?: () => void;
  onUpdateDraftField: (patch: Partial<OrderDraft>) => void;
  onConfirmDraft: () => void;
  onDismissDraft: () => void;
  hasTranscript?: boolean;
  isExtractingOrder?: boolean;
  onExtractFromTranscript?: () => void;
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
}

const CONSUMER_STAGE_DESCRIPTIONS: Record<OrderKanbanStatus, string> = {
  new: 'Pedido recebido pelo estabelecimento e aguardando início do preparo.',
  preparing: 'Na chapa / forno agora mesmo! Seu pedido está sendo preparado.',
  ready: 'Embalado e quentinho, pronto para coleta ou saída da entrega.',
  delivering: 'A caminho! O entregador já saiu com o seu pedido.',
  completed: 'Pedido entregue e concluído com sucesso.',
  cancelled: 'Este pedido foi cancelado.',
};

const DELIVERY_WINDOW_PRESETS = [
  'Hoje · Mais rápido possível',
  'Manhã (08h às 12h)',
  'Tarde (13h às 18h)',
  'Noite (18h às 22h)',
];

const ConsumerCartStatusView: React.FC<ConsumerCartStatusViewProps> = ({
  user,
  authLoading = false,
  onSignIn,
  draft,
  orders,
  arrivedFromSocial = false,
  isModal = false,
  onClose,
  onUpdateDraftField,
  onConfirmDraft,
  onDismissDraft,
  hasTranscript = false,
  isExtractingOrder = false,
  onExtractFromTranscript,
  onCreateQuickOrder,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [showManualForm, setShowManualForm] = useState(false);
  const [qName, setQName] = useState(user?.displayName || '');
  const [qPhone, setQPhone] = useState('');
  const [qAddress, setQAddress] = useState('');
  const [qDeliveryDate, setQDeliveryDate] = useState('');
  const [qDeliveryWindow, setQDeliveryWindow] = useState('Hoje · Mais rápido possível');
  const [qDeliveryEstimate, setQDeliveryEstimate] = useState('');
  const [qPayment, setQPayment] = useState<PaymentMethod>('pix');
  const [qPaymentDetails, setQPaymentDetails] = useState('');
  const [qItemName, setQItemName] = useState('');
  const [qQty, setQQty] = useState(1);
  const [qPrice, setQPrice] = useState(0);
  const [qNotes, setQNotes] = useState('');
  const [savingManual, setSavingManual] = useState(false);
  const [formMsg, setFormMsg] = useState('');
  const [formErr, setFormErr] = useState('');

  const activeOrders = useMemo(
    () => orders.filter((o) => o.kanbanStatus !== 'completed' && o.kanbanStatus !== 'cancelled'),
    [orders]
  );

  const visibleOrders = useMemo(() => {
    if (statusFilter === 'active') {
      return orders.filter((o) => o.kanbanStatus !== 'completed' && o.kanbanStatus !== 'cancelled');
    }
    if (statusFilter === 'completed') {
      return orders.filter((o) => o.kanbanStatus === 'completed' || o.kanbanStatus === 'cancelled');
    }
    return orders;
  }, [orders, statusFilter]);

  const draftItemCount = useMemo(
    () => (draft ? draft.items.reduce((sum, it) => sum + Math.max(1, it.quantity), 0) : 0),
    [draft]
  );

  const handleAdjustDraftItemQty = (index: number, delta: number) => {
    if (!draft) return;
    const nextItems = draft.items
      .map((item, idx) =>
        idx === index ? { ...item, quantity: Math.max(0, item.quantity + delta) } : item
      )
      .filter((item) => item.quantity > 0);
    const nextTotal = nextItems.reduce(
      (sum, item) => sum + item.quantity * (Number(item.unitPriceBrl) || 0),
      0
    );
    onUpdateDraftField({ items: nextItems, totalBrl: Math.round(nextTotal * 100) / 100 });
  };

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateQuickOrder) return;
    if (!qName.trim() || !qItemName.trim()) {
      setFormErr('Informe seu nome e o item ou serviço desejado.');
      return;
    }
    setSavingManual(true);
    setFormErr('');
    setFormMsg('');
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
      setQItemName('');
      setQQty(1);
      setQPrice(0);
      setQNotes('');
      setShowManualForm(false);
      setFormMsg('Pedido enviado! Acompanhe abaixo cada etapa em tempo real.');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Não foi possível enviar o pedido.');
    } finally {
      setSavingManual(false);
    }
  };

  const content = (
    <div className="flex flex-col space-y-5 text-white">
      {/* POP STOREFRONT HEADER */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#FF4D2E] via-[#F97316] to-[#FFB800] p-4 sm:p-5 text-slate-950 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-950/75">
              Sua Sacola Pop · Delivery & Pedidos
            </div>
            <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-950 mt-0.5 leading-tight">
              Meu Carrinho & Status ao Vivo
            </h3>
            <p className="text-xs font-medium text-slate-950/80 mt-1">
              {draftItemCount > 0
                ? `${draftItemCount} ${draftItemCount === 1 ? 'item na sacola' : 'itens na sacola'} · pronto para fechar`
                : `${activeOrders.length} ${activeOrders.length === 1 ? 'pedido em andamento' : 'pedidos em andamento'} · acompanhamento em tempo real`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasTranscript && onExtractFromTranscript && (
              <button
                type="button"
                onClick={onExtractFromTranscript}
                disabled={isExtractingOrder}
                className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-900 text-amber-300 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-transform active:scale-95 disabled:opacity-50"
              >
                {isExtractingOrder ? 'Atualizando...' : 'Puxar da Conversa'}
              </button>
            )}
            {onCreateQuickOrder && (
              <button
                type="button"
                onClick={() => setShowManualForm((v) => !v)}
                className="px-3.5 py-2 rounded-xl bg-white/95 hover:bg-white text-slate-950 text-xs font-extrabold whitespace-nowrap shadow-xs cursor-pointer transition-transform active:scale-95"
              >
                {showManualForm ? 'Fechar Formulário' : '+ Novo Pedido'}
              </button>
            )}
            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-xl bg-slate-950/20 hover:bg-slate-950/35 text-slate-950 text-xs font-extrabold whitespace-nowrap cursor-pointer"
              >
                Fechar
              </button>
            )}
          </div>
        </div>
      </div>

      {formErr && (
        <div className="rounded-xl bg-rose-950/75 border border-rose-500/60 px-4 py-2.5 text-xs font-medium text-rose-100">
          {formErr}
        </div>
      )}
      {formMsg && (
        <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/60 px-4 py-2.5 text-xs font-medium text-emerald-100">
          {formMsg}
        </div>
      )}

      {/* SECTION 1: POP SHOPPING BAG (LIVE DRAFT) */}
      <section className="rounded-2xl bg-[#131624] border-2 border-[#FF5A36]/35 p-4 sm:p-5 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div>
            <h4 className="text-base font-black tracking-tight text-white">Sacola do Pedido</h4>
            <p className="text-xs text-slate-300 mt-0.5">
              {draft
                ? `${draftItemCount} ${draftItemCount === 1 ? 'unidade selecionada' : 'unidades selecionadas'} · ajuste quantidades abaixo`
                : 'Fale com o avatar o que deseja pedir ou toque em "+ Novo Pedido" para montar sua sacola.'}
            </p>
          </div>
          {draft && (
            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                  Total da Sacola
                </div>
                <div className="text-lg font-black font-mono tabular-nums text-[#FFB800]">
                  {draft.totalBrl > 0 ? formatBrlCurrency(draft.totalBrl) : 'A confirmar'}
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissDraft}
                className="text-xs font-semibold text-slate-400 hover:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                Esvaziar
              </button>
            </div>
          )}
        </div>

        {draft ? (
          <div className="space-y-4">
            {/* Appetizing Pop Product Cards */}
            <div className="space-y-2.5">
              {draft.items.length === 0 ? (
                <div className="rounded-xl bg-slate-950/70 border border-dashed border-slate-700 p-5 text-center text-xs text-slate-300">
                  Sua sacola está vazia. Peça ao avatar o que deseja saborear ou contratar!
                </div>
              ) : (
                draft.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-[#1B1F33] border border-white/10 hover:border-[#FF5A36]/55 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-xl object-cover border-2 border-amber-400/40 shrink-0 bg-slate-900 shadow-md"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#FF4D2E] to-[#FFB800] flex items-center justify-center text-sm font-black text-slate-950 shrink-0 shadow-md">
                          {item.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">{item.name}</div>
                        <div className="text-xs text-slate-300 mt-0.5 font-mono tabular-nums">
                          {item.unitPriceBrl > 0 ? `${formatBrlCurrency(item.unitPriceBrl)} cada` : 'Valor a confirmar'}
                        </div>
                        {item.notes && (
                          <div className="text-[11px] text-amber-300/90 mt-0.5 truncate">{item.notes}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="flex items-center rounded-xl overflow-hidden bg-slate-950 border border-white/15">
                        <button
                          type="button"
                          onClick={() => handleAdjustDraftItemQty(idx, -1)}
                          className="w-8 h-8 flex items-center justify-center text-base font-black text-rose-400 hover:bg-white/10 cursor-pointer"
                          aria-label="Diminuir quantidade"
                        >
                          −
                        </button>
                        <span className="w-8 text-center font-mono tabular-nums font-black text-white text-xs">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAdjustDraftItemQty(idx, 1)}
                          className="w-8 h-8 flex items-center justify-center text-base font-black text-[#FFB800] hover:bg-white/10 cursor-pointer"
                          aria-label="Aumentar quantidade"
                        >
                          +
                        </button>
                      </div>
                      {item.unitPriceBrl > 0 && (
                        <span className="font-mono tabular-nums font-black text-sm text-[#FFB800] w-20 text-right">
                          {formatBrlCurrency(item.quantity * item.unitPriceBrl)}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Delivery & Payment Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs pt-1">
              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Seu Nome</span>
                <input
                  type="text"
                  value={draft.customerName}
                  onChange={(e) => onUpdateDraftField({ customerName: e.target.value })}
                  placeholder="Nome completo"
                  maxLength={100}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">
                  WhatsApp {arrivedFromSocial ? '(p/ link do pedido)' : 'com DDD'}
                </span>
                <input
                  type="text"
                  value={draft.customerPhone}
                  onChange={(e) => onUpdateDraftField({ customerPhone: e.target.value })}
                  placeholder="(11) 99999-9999"
                  maxLength={40}
                  className={`w-full bg-slate-950 border rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36] ${
                    !draft.customerPhone.trim()
                      ? 'border-amber-400/80 ring-1 ring-amber-400/40'
                      : 'border-white/15'
                  }`}
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Pagamento</span>
                <select
                  value={draft.paymentMethod}
                  onChange={(e) =>
                    onUpdateDraftField({ paymentMethod: e.target.value as PaymentMethod })
                  }
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                >
                  <option value="pix">Pix (Instantâneo)</option>
                  <option value="credit_card">Cartão de Crédito</option>
                  <option value="debit_card">Cartão de Débito</option>
                  <option value="cash">Dinheiro</option>
                  <option value="transfer">Transferência / Boleto</option>
                  <option value="pending">A combinar</option>
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Onde entregar?</span>
                <input
                  type="text"
                  value={draft.deliveryAddress}
                  onChange={(e) => onUpdateDraftField({ deliveryAddress: e.target.value })}
                  placeholder="Rua, número, complemento e bairro"
                  maxLength={260}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Data de Entrega</span>
                <input
                  type="date"
                  value={draft.deliveryDate || ''}
                  onChange={(e) => onUpdateDraftField({ deliveryDate: e.target.value })}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Período / Horário</span>
                <input
                  type="text"
                  list="consumer-delivery-window-presets"
                  value={draft.deliveryWindow || ''}
                  onChange={(e) => onUpdateDraftField({ deliveryWindow: e.target.value })}
                  placeholder="Ex.: Hoje às 20h, Tarde..."
                  maxLength={60}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                />
                <datalist id="consumer-delivery-window-presets">
                  {DELIVERY_WINDOW_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">Prazo Estimado</span>
                <input
                  type="text"
                  value={draft.deliveryEstimate || ''}
                  onChange={(e) => onUpdateDraftField({ deliveryEstimate: e.target.value })}
                  placeholder="Ex.: 35 a 50 min"
                  maxLength={60}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
                />
              </label>
            </div>

            {!draft.customerPhone.trim() && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/45 px-3.5 py-2.5 text-xs text-amber-200">
                Informe seu WhatsApp com DDD (ou fale para o avatar) para enviarmos o link de acompanhamento direto no seu celular.
              </div>
            )}

            {/* Bold Pop Checkout Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
              <span className="text-xs text-slate-300">
                Envio imediato para a fila de preparo do lojista.
              </span>
              <button
                type="button"
                onClick={onConfirmDraft}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FF4D2E] to-[#FF8A00] hover:brightness-110 text-slate-950 text-xs sm:text-sm font-black tracking-tight shadow-lg shadow-orange-600/25 cursor-pointer transition-transform active:scale-[0.98] whitespace-nowrap"
              >
                Confirmar Pedido Agora · {draft.totalBrl > 0 ? formatBrlCurrency(draft.totalBrl) : 'Enviar'}
              </button>
            </div>
          </div>
        ) : showManualForm && onCreateQuickOrder ? (
          <form onSubmit={handleSubmitManual} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs pt-1">
            <input
              type="text"
              value={qName}
              onChange={(e) => setQName(e.target.value)}
              placeholder="Seu nome *"
              required
              maxLength={100}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
            />
            <input
              type="text"
              value={qPhone}
              onChange={(e) => setQPhone(e.target.value)}
              placeholder="WhatsApp / Telefone"
              maxLength={40}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
            />
            <select
              value={qPayment}
              onChange={(e) => setQPayment(e.target.value as PaymentMethod)}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
            >
              <option value="pix">Pagamento: Pix</option>
              <option value="credit_card">Pagamento: Cartão de Crédito</option>
              <option value="debit_card">Pagamento: Cartão de Débito</option>
              <option value="cash">Pagamento: Dinheiro</option>
              <option value="transfer">Pagamento: Transferência / Boleto</option>
              <option value="pending">Pagamento: A combinar</option>
            </select>
            <input
              type="text"
              value={qItemName}
              onChange={(e) => setQItemName(e.target.value)}
              placeholder="Produto ou Serviço desejado *"
              required
              maxLength={100}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-[#FF5A36]"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={999}
                value={qQty}
                onChange={(e) => setQQty(Number(e.target.value))}
                placeholder="Qtd"
                className="w-20 bg-slate-950 border border-white/15 rounded-xl px-2.5 py-2 text-white"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                value={qPrice}
                onChange={(e) => setQPrice(Number(e.target.value))}
                placeholder="Valor R$ (opc.)"
                className="flex-1 bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>
            <input
              type="text"
              value={qPaymentDetails}
              onChange={(e) => setQPaymentDetails(e.target.value)}
              placeholder="Troco / Parcelas (opc.)"
              maxLength={160}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              value={qAddress}
              onChange={(e) => setQAddress(e.target.value)}
              placeholder="Endereço de entrega *"
              maxLength={260}
              className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white sm:col-span-2 lg:col-span-3"
            />
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Data de Entrega</span>
              <input
                type="date"
                value={qDeliveryDate}
                onChange={(e) => setQDeliveryDate(e.target.value)}
                className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Quando Entrega</span>
              <input
                type="text"
                value={qDeliveryWindow}
                onChange={(e) => setQDeliveryWindow(e.target.value)}
                placeholder="Ex.: Hoje às 20h, Tarde..."
                maxLength={60}
                className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Prazo Estimado (opc.)</span>
              <input
                type="text"
                value={qDeliveryEstimate}
                onChange={(e) => setQDeliveryEstimate(e.target.value)}
                placeholder="Ex.: 40 min ou 2 dias"
                maxLength={60}
                className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </label>
            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between gap-2 pt-1">
              <input
                type="text"
                value={qNotes}
                onChange={(e) => setQNotes(e.target.value)}
                placeholder="Observações (ponto de referência, sem cebola, etc.)"
                maxLength={500}
                className="flex-1 bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-white"
              />
              <button
                type="submit"
                disabled={savingManual}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#FF4D2E] to-[#FF8A00] text-slate-950 font-black cursor-pointer shrink-0 disabled:opacity-60"
              >
                {savingManual ? 'Enviando...' : 'Enviar Pedido'}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* SECTION 2: LIVE ORDER TRACKER */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-black tracking-tight text-white">Meus Pedidos</h4>
            <p className="text-xs text-slate-400">
              {user
                ? `${activeOrders.length} em andamento · ${orders.length} no total · atualização ao vivo`
                : 'Entre com sua conta para acompanhar o preparo e a entrega em tempo real.'}
            </p>
          </div>

          {user && orders.length > 0 && (
            <div className="flex items-center bg-[#131624] border border-white/10 rounded-xl p-1 text-xs">
              {(
                [
                  { id: 'all', label: `Todos (${orders.length})` },
                  { id: 'active', label: `Ativos (${activeOrders.length})` },
                  { id: 'completed', label: 'Finalizados' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#FF5A36] text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sign-in Prompt */}
        {!user && (
          <div className="rounded-2xl bg-[#131624] border border-amber-400/35 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-black text-white">
                Conecte sua conta para acompanhar cada etapa ao vivo
              </div>
              <p className="text-xs text-slate-300">
                Receba a atualização instantânea quando o pedido passar para Em Preparo, Pronto, Saiu para Entrega e Entregue.
              </p>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-950 text-xs font-black shrink-0 cursor-pointer disabled:opacity-60"
            >
              {authLoading ? 'Conectando...' : 'Entrar com Google'}
            </button>
          </div>
        )}

        {/* Orders Feed */}
        {visibleOrders.length === 0 ? (
          <div className="rounded-2xl bg-[#131624]/70 border border-dashed border-white/15 p-8 text-center space-y-1.5">
            <div className="text-sm font-bold text-slate-200">
              {user ? 'Nenhum pedido nesta visualização' : 'Nenhum pedido realizado nesta sessão'}
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Converse com o avatar ou finalize sua sacola acima para acompanhar a entrega passo a passo.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleOrders.map((order) => {
              const stage = getKanbanStageMeta(order.kanbanStatus);
              const activeStageIndex = ACTIVE_KANBAN_STAGES.findIndex(
                (s) => s.id === order.kanbanStatus
              );
              const isCancelled = order.kanbanStatus === 'cancelled';

              return (
                <article
                  key={order.id}
                  className="rounded-2xl bg-[#131624] border border-white/10 p-4 sm:p-5 space-y-4 shadow-lg"
                >
                  {/* Top Row: Clean unboxed metadata + bold Pop price */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-white font-mono tabular-nums">
                        Pedido {order.orderCode}
                        <span className="font-sans font-semibold text-slate-300"> · {order.businessName}</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {formatOrderDateShort(order.createdAt)}
                        {user ? ` · ${stage.label}` : ' · Salvo localmente'}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-base font-black font-mono tabular-nums text-[#FFB800]">
                        {order.totalBrl > 0 ? formatBrlCurrency(order.totalBrl) : 'A orçar'}
                      </div>
                    </div>
                  </div>

                  {/* Pop 5-Stage Progress Rail */}
                  {user && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-white">
                        {CONSUMER_STAGE_DESCRIPTIONS[order.kanbanStatus]}
                      </div>
                      {!isCancelled && (
                        <div className="grid grid-cols-5 gap-2">
                          {ACTIVE_KANBAN_STAGES.map((st, idx) => {
                            const reached = activeStageIndex >= idx;
                            const isCurrent = activeStageIndex === idx;
                            return (
                              <div key={st.id} className="space-y-1.5">
                                <div
                                  className={`h-2.5 rounded-full transition-colors ${
                                    reached
                                      ? isCurrent
                                        ? 'bg-gradient-to-r from-[#FF4D2E] to-[#FFB800]'
                                        : 'bg-emerald-400'
                                      : 'bg-slate-800'
                                  }`}
                                />
                                <div
                                  className={`text-[11px] text-center truncate ${
                                    isCurrent
                                      ? 'text-[#FFB800] font-black'
                                      : reached
                                        ? 'text-slate-200 font-semibold'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {st.shortLabel}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Delivery ETA / Window Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-[#1B1F33] rounded-xl p-3 border border-white/10">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Data</div>
                      <div className="font-bold text-white mt-0.5 font-mono tabular-nums">
                        {formatDeliveryDateLabel(order.deliveryDate)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Janela</div>
                      <div className="font-bold text-amber-200 mt-0.5">
                        {order.deliveryWindow?.trim() || 'Assim que pronto'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Previsão</div>
                      <div className="font-bold text-emerald-300 mt-0.5">
                        {order.deliveryEstimate?.trim() || 'A confirmar com o lojista'}
                      </div>
                    </div>
                  </div>

                  {/* Itemized Products with Photos + Address / Payment */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
                    <div className="md:col-span-6 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Itens do Pedido
                      </div>
                      <ul className="space-y-2">
                        {order.items.map((it, i) => (
                          <li
                            key={i}
                            className="flex items-center justify-between gap-2.5 bg-slate-950/60 border border-white/5 rounded-xl p-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {it.imageUrl ? (
                                <img
                                  src={it.imageUrl}
                                  alt={it.name}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 rounded-lg object-cover border border-amber-400/35 shrink-0 bg-slate-900"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-[#FF4D2E]/80 to-[#FFB800]/80 flex items-center justify-center text-[11px] font-black text-slate-950 shrink-0">
                                  {it.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <span className="truncate font-semibold text-white">
                                <strong className="text-[#FFB800] font-mono tabular-nums">
                                  {it.quantity}x
                                </strong>{' '}
                                {it.name}
                              </span>
                            </div>
                            {it.unitPriceBrl > 0 && (
                              <span className="font-mono tabular-nums font-bold text-slate-200 shrink-0">
                                {formatBrlCurrency(it.quantity * it.unitPriceBrl)}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Entrega
                      </div>
                      <div className="text-slate-200 leading-snug">{order.deliveryAddress}</div>
                      {order.customerPhone && (
                        <div className="text-[11px] text-amber-200 font-mono tabular-nums pt-0.5">
                          {order.customerPhone}
                        </div>
                      )}
                      {order.notes && (
                        <div className="text-[11px] text-slate-300 pt-1">Obs.: {order.notes}</div>
                      )}
                    </div>

                    <div className="md:col-span-3 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Pagamento
                      </div>
                      <div className="font-bold text-white">
                        {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                      </div>
                      {order.paymentDetails && (
                        <div className="text-[11px] text-slate-400">{order.paymentDetails}</div>
                      )}
                      {(() => {
                        const waOrderHref = buildOrderWhatsappHref(order, {
                          includeOrderLink: true,
                          isStatusUpdate: false,
                        });
                        if (!waOrderHref) return null;
                        return (
                          <a
                            href={waOrderHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center w-full mt-2 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black transition-colors"
                          >
                            Acompanhar no WhatsApp
                          </a>
                        );
                      })()}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );

  if (!isModal) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Meu Carrinho e Status do Pedido"
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-[#0B0D17] border border-white/10 rounded-3xl shadow-2xl p-4 sm:p-6 overflow-y-auto">
        {content}
      </div>
    </div>
  );
};

export default ConsumerCartStatusView;
