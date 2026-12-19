import React, { useState } from 'react';
import { OrderDraft, OrderRecord, PaymentMethod } from '../types';
import { formatBrlCurrency } from '../utils/avatarModalities';
import {
  buildOrderWhatsappHref,
  formatDeliveryDateLabel,
  formatOrderTimestamp,
  getKanbanStageMeta,
  OrderViewRole,
  PAYMENT_METHOD_LABELS,
} from '../utils/orderService';

interface LiveOrderCardOverlayProps {
  draft: OrderDraft | null;
  latestConfirmedOrder: OrderRecord | null;
  activeCustomerOrders?: OrderRecord[];
  viewRole: OrderViewRole;
  isLoggedIn: boolean;
  arrivedFromSocial?: boolean;
  hasTranscript: boolean;
  isExtractingOrder: boolean;
  onUpdateDraftField: (patch: Partial<OrderDraft>) => void;
  onConfirmDraft: () => void;
  onDismissDraft: () => void;
  onDismissConfirmed: () => void;
  onExtractFromTranscript: () => void;
  onOpenKanban: (initialView?: 'kanban' | 'sequence') => void;
}

const LiveOrderCardOverlay: React.FC<LiveOrderCardOverlayProps> = ({
  draft,
  latestConfirmedOrder,
  activeCustomerOrders = [],
  viewRole,
  isLoggedIn,
  arrivedFromSocial = false,
  hasTranscript,
  isExtractingOrder,
  onUpdateDraftField,
  onConfirmDraft,
  onDismissDraft,
  onDismissConfirmed,
  onExtractFromTranscript,
  onOpenKanban,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [editingDraft, setEditingDraft] = useState(false);

  const isCustomer = viewRole === 'customer';

  if (!draft && !latestConfirmedOrder) {
    // When a logged-in consumer has an active order (preparing / ready / delivering), show compact live status badge
    const topActiveOrder = isCustomer && isLoggedIn ? activeCustomerOrders[0] : null;
    if (topActiveOrder) {
      const stage = getKanbanStageMeta(topActiveOrder.kanbanStatus);
      return (
        <div className="fixed right-3 top-14 sm:top-16 z-30 pointer-events-auto">
          <button
            type="button"
            onClick={() => onOpenKanban('sequence')}
            className="flex flex-col items-end gap-0.5 px-3.5 py-2 rounded-xl bg-gray-950/95 hover:bg-gray-900 border border-gray-700 hover:border-emerald-500/60 text-left shadow-xl transition-colors cursor-pointer max-w-[270px]"
            title="Clique para abrir seu Carrinho e Status do Pedido"
          >
            <div className="flex items-center gap-2 w-full justify-between">
              <span className="font-mono tabular-nums text-[11px] font-bold text-white">
                Pedido {topActiveOrder.orderCode}
              </span>
              <span className={`text-[11px] font-bold ${stage.accentText}`}>
                {stage.label}
              </span>
            </div>
            <div className="text-[10px] text-gray-300 truncate w-full">
              {topActiveOrder.deliveryEstimate
                ? `Prazo: ${topActiveOrder.deliveryEstimate}`
                : formatDeliveryDateLabel(topActiveOrder.deliveryDate)}
              {topActiveOrder.deliveryWindow ? ` · ${topActiveOrder.deliveryWindow}` : ''}
            </div>
          </button>
        </div>
      );
    }

    if (!hasTranscript) return null;
    return (
      <div className="fixed right-3 bottom-24 sm:bottom-28 z-30 pointer-events-auto">
        <button
          type="button"
          onClick={onExtractFromTranscript}
          disabled={isExtractingOrder}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-900/95 hover:bg-gray-800 border border-emerald-500/50 text-emerald-200 text-xs font-bold shadow-xl transition-colors cursor-pointer disabled:opacity-60"
          title="Consolidar os dados falados na conversa em um Card de Pedido"
        >
          <span>{isExtractingOrder ? 'Consolidando...' : 'Consolidar Pedido da Conversa'}</span>
        </button>
      </div>
    );
  }

  if (collapsed) {
    return (
      <div className="fixed right-3 top-14 sm:top-16 z-30 pointer-events-auto">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-950/95 hover:bg-gray-900 border border-cyan-500/60 text-white text-xs font-bold shadow-2xl cursor-pointer"
        >
          <span>
            {draft
              ? `Carrinho em Montagem (${draft.items.length} ${draft.items.length === 1 ? 'item' : 'itens'})`
              : `Pedido ${latestConfirmedOrder?.orderCode} Consolidado`}
          </span>
        </button>
      </div>
    );
  }

  // Confirmed Consolidated Order Card takes priority if no active draft is being edited
  if (!draft && latestConfirmedOrder) {
    const stage = getKanbanStageMeta(latestConfirmedOrder.kanbanStatus);
    return (
      <div className="fixed right-3 top-14 sm:top-16 z-30 w-[calc(100vw-24px)] max-w-[335px] rounded-2xl bg-gray-950/96 border border-emerald-500/60 shadow-2xl text-white overflow-hidden pointer-events-auto">
        <div className="px-3.5 py-2.5 bg-emerald-950/60 border-b border-emerald-500/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-gray-950 font-mono tabular-nums font-extrabold text-xs shrink-0">
              {latestConfirmedOrder.orderCode}
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 truncate">
                Pedido Consolidado
              </div>
              <div className="text-[10px] text-gray-300 truncate">
                {latestConfirmedOrder.businessName} · {formatOrderTimestamp(latestConfirmedOrder.createdAt)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="px-1.5 py-0.5 rounded text-[11px] text-gray-300 hover:bg-gray-800 cursor-pointer"
              title="Minimizar card"
            >
              —
            </button>
            <button
              type="button"
              onClick={onDismissConfirmed}
              className="px-1.5 py-0.5 rounded text-[11px] text-gray-300 hover:bg-gray-800 cursor-pointer"
              title="Fechar notificação"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-3.5 space-y-2.5 text-xs">
          {/* Status indicator */}
          <div className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border ${stage.accentBg} ${stage.accentBorder}`}>
            <span className="text-[10px] uppercase tracking-wider text-gray-300">
              {isCustomer ? 'Status Atual' : 'Na Esteira Kanban'}
            </span>
            <span className={`font-bold text-[11px] ${stage.accentText}`}>
              {stage.label}
            </span>
          </div>

          {/* Customer Name, Address, Delivery Schedule, Payment */}
          <div className="space-y-1.5 bg-gray-900/90 border border-gray-800 rounded-xl p-2.5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase text-gray-400 shrink-0">Nome:</span>
              <span className="font-semibold text-white text-right truncate">
                {latestConfirmedOrder.customerName}
                {latestConfirmedOrder.customerPhone ? ` · ${latestConfirmedOrder.customerPhone}` : ''}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase text-gray-400 shrink-0">Endereço:</span>
              <span className="text-gray-200 text-right leading-snug">
                {latestConfirmedOrder.deliveryAddress}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase text-gray-400 shrink-0">Entrega:</span>
              <span className="text-cyan-200 text-right leading-snug">
                {formatDeliveryDateLabel(latestConfirmedOrder.deliveryDate)}
                {latestConfirmedOrder.deliveryWindow ? ` · ${latestConfirmedOrder.deliveryWindow}` : ''}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase text-gray-400 shrink-0">Prazo:</span>
              <span className="font-semibold text-emerald-300 text-right">
                {latestConfirmedOrder.deliveryEstimate?.trim() || 'A confirmar'}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase text-gray-400 shrink-0">Pagamento:</span>
              <span className="font-semibold text-amber-300 text-right">
                {PAYMENT_METHOD_LABELS[latestConfirmedOrder.paymentMethod]}
                {latestConfirmedOrder.paymentDetails ? ` (${latestConfirmedOrder.paymentDetails})` : ''}
              </span>
            </div>
          </div>

          {/* Consolidated Items with Product Photos */}
          <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
            {latestConfirmedOrder.items.map((it, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  {it.imageUrl && (
                    <img
                      src={it.imageUrl}
                      alt={it.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-md object-cover border border-gray-700 shrink-0 bg-gray-900"
                    />
                  )}
                  <span className="text-gray-200 truncate">
                    <strong className="text-cyan-300">{it.quantity}x</strong> {it.name}
                  </span>
                </div>
                {it.unitPriceBrl > 0 && (
                  <span className="font-mono tabular-nums text-gray-300 shrink-0">
                    {formatBrlCurrency(it.quantity * it.unitPriceBrl)}
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-gray-800 flex items-center justify-between">
            <span className="text-[11px] text-gray-400 uppercase font-semibold">Total</span>
            <span className="text-sm font-extrabold font-mono tabular-nums text-emerald-300">
              {latestConfirmedOrder.totalBrl > 0
                ? formatBrlCurrency(latestConfirmedOrder.totalBrl)
                : 'A orçar'}
            </span>
          </div>

          {(() => {
            const waOrderHref = buildOrderWhatsappHref(latestConfirmedOrder, {
              includeOrderLink: true,
              isStatusUpdate: false,
            });
            return waOrderHref ? (
              <a
                href={waOrderHref}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full text-center py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
              >
                Enviar Link & Dados no WhatsApp
              </a>
            ) : null;
          })()}

          {isCustomer ? (
            <button
              type="button"
              onClick={() => onOpenKanban('sequence')}
              className="w-full py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-xs font-bold text-emerald-200 cursor-pointer"
            >
              Abrir Carrinho & Status
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => onOpenKanban('sequence')}
                className="py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-[11px] font-semibold text-cyan-200 cursor-pointer"
              >
                Ver Fichas (#)
              </button>
              <button
                type="button"
                onClick={() => onOpenKanban('kanban')}
                className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white cursor-pointer"
              >
                Abrir Kanban
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Live Draft Card being assembled during voice conversation
  if (!draft) return null;
  const missingName = !draft.customerName.trim();
  const missingPhone = !draft.customerPhone.trim();
  const missingAddr = !draft.deliveryAddress.trim();
  const missingPay = draft.paymentMethod === 'pending';

  return (
    <div className="fixed right-3 top-14 sm:top-16 z-30 w-[calc(100vw-24px)] max-w-[345px] rounded-2xl bg-gray-950/96 border border-cyan-500/60 shadow-2xl text-white overflow-hidden pointer-events-auto">
      <div className="px-3.5 py-2.5 bg-cyan-950/60 border-b border-cyan-500/30 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-200 truncate">
            {isCustomer ? 'Carrinho da Conversa' : 'Gravando Pedido da Conversa'}
          </div>
          <div className="text-[10px] text-gray-300 truncate">
            Atualizado automaticamente pelo avatar
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setEditingDraft((e) => !e)}
            className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-cyan-200 cursor-pointer"
          >
            {editingDraft ? 'Ok' : 'Editar'}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="px-1.5 py-0.5 rounded text-[11px] text-gray-300 hover:bg-gray-800 cursor-pointer"
            title="Minimizar"
          >
            —
          </button>
          <button
            type="button"
            onClick={onDismissDraft}
            className="px-1.5 py-0.5 rounded text-[11px] text-gray-300 hover:bg-gray-800 cursor-pointer"
            title="Descartar rascunho"
          >
            ✕
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-2.5 text-xs">
        {/* Items List with Product Photos */}
        <div className="space-y-1.5 max-h-28 overflow-y-auto bg-gray-900/75 border border-gray-800 rounded-xl p-2">
          {draft.items.length === 0 ? (
            <p className="text-[11px] text-gray-400 italic">Fale os itens desejados para o avatar anotar...</p>
          ) : (
            draft.items.map((it, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  {it.imageUrl && (
                    <img
                      src={it.imageUrl}
                      alt={it.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-md object-cover border border-gray-700 shrink-0 bg-gray-950"
                    />
                  )}
                  <span className="text-gray-100 truncate">
                    <strong className="text-cyan-300">{it.quantity}x</strong> {it.name}
                    {it.notes ? <span className="text-gray-400"> ({it.notes})</span> : null}
                  </span>
                </div>
                {it.unitPriceBrl > 0 && (
                  <span className="font-mono tabular-nums text-emerald-300 shrink-0">
                    {formatBrlCurrency(it.quantity * it.unitPriceBrl)}
                  </span>
                )}
              </div>
            ))
          )}
        </div>

        {/* Name, Address, Delivery Date/Window/Estimate, Payment */}
        {editingDraft ? (
          <div className="space-y-1.5">
            <input
              type="text"
              value={draft.customerName}
              onChange={(e) => onUpdateDraftField({ customerName: e.target.value })}
              placeholder="Nome do cliente"
              maxLength={100}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
            <input
              type="text"
              value={draft.customerPhone}
              onChange={(e) => onUpdateDraftField({ customerPhone: e.target.value })}
              placeholder="WhatsApp / Telefone"
              maxLength={40}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
            <input
              type="text"
              value={draft.deliveryAddress}
              onChange={(e) => onUpdateDraftField({ deliveryAddress: e.target.value })}
              placeholder="Endereço de entrega ou serviço"
              maxLength={260}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={draft.deliveryDate || ''}
                onChange={(e) => onUpdateDraftField({ deliveryDate: e.target.value })}
                title="Data de entrega"
                className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={draft.deliveryWindow || ''}
                onChange={(e) => onUpdateDraftField({ deliveryWindow: e.target.value })}
                placeholder="Quando (Hoje 20h...)"
                maxLength={60}
                className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <input
              type="text"
              value={draft.deliveryEstimate || ''}
              onChange={(e) => onUpdateDraftField({ deliveryEstimate: e.target.value })}
              placeholder="Prazo de entrega (ex: 35 a 50 min)"
              maxLength={60}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
            <select
              value={draft.paymentMethod}
              onChange={(e) => onUpdateDraftField({ paymentMethod: e.target.value as PaymentMethod })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            >
              <option value="pending">Forma de pagamento (A combinar)</option>
              <option value="pix">Pix</option>
              <option value="credit_card">Cartão de Crédito</option>
              <option value="debit_card">Cartão de Débito</option>
              <option value="cash">Dinheiro</option>
              <option value="transfer">Transferência / Boleto</option>
            </select>
          </div>
        ) : (
          <div className="space-y-1 bg-gray-900/75 border border-gray-800 rounded-xl p-2.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-gray-400">Nome:</span>
              <span className={missingName ? 'text-amber-300 italic' : 'text-white font-semibold truncate'}>
                {draft.customerName || 'Aguardando falar...'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-400 shrink-0">WhatsApp:</span>
              <span className={missingPhone ? 'text-amber-300 italic text-right' : 'text-cyan-300 font-mono tabular-nums truncate'}>
                {draft.customerPhone || (arrivedFromSocial ? 'Pedir p/ enviar link...' : 'Aguardando WhatsApp...')}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-400 shrink-0">Endereço:</span>
              <span className={`text-right leading-snug ${missingAddr ? 'text-amber-300 italic' : 'text-gray-100'}`}>
                {draft.deliveryAddress || 'Aguardando falar...'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-400 shrink-0">Entrega:</span>
              <span className="text-right text-cyan-200 truncate">
                {draft.deliveryDate || draft.deliveryWindow
                  ? `${formatDeliveryDateLabel(draft.deliveryDate)}${draft.deliveryWindow ? ` · ${draft.deliveryWindow}` : ''}`
                  : 'A combinar'}
              </span>
            </div>
            {draft.deliveryEstimate && (
              <div className="flex justify-between gap-2">
                <span className="text-gray-400 shrink-0">Prazo:</span>
                <span className="text-emerald-300 font-medium text-right truncate">
                  {draft.deliveryEstimate}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-gray-400">Pagamento:</span>
              <span className={missingPay ? 'text-amber-300 italic' : 'text-emerald-300 font-semibold'}>
                {PAYMENT_METHOD_LABELS[draft.paymentMethod]}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] text-gray-400 uppercase font-semibold">Subtotal</span>
          <span className="text-sm font-extrabold font-mono tabular-nums text-emerald-300">
            {draft.totalBrl > 0 ? formatBrlCurrency(draft.totalBrl) : 'A confirmar'}
          </span>
        </div>

        <button
          type="button"
          onClick={onConfirmDraft}
          className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer transition-colors"
        >
          {isCustomer ? 'Confirmar Pedido no Carrinho' : 'Confirmar & Enviar p/ Esteira Kanban'}
        </button>
      </div>
    </div>
  );
};

export default LiveOrderCardOverlay;
