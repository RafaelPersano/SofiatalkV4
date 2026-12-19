import React, { useState } from 'react';
import {
  ApiUsageMetadata,
  AvatarModality,
  CatalogItem,
  OrderItem,
  PaymentMethod,
  SharedAvatarRecord,
  TranscriptMessage,
} from '../types';
import { formatBrlCurrency, getModalityPreset } from '../utils/avatarModalities';
import { createClientLead } from '../utils/usageMeter';
import { UsageCategory } from '../utils/saasPlans';
import { buildOrderShareUrl } from '../utils/orderService';

interface ClientLeadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sharedAvatar: SharedAvatarRecord | null;
  fallbackModality: AvatarModality;
  fallbackBusinessName: string;
  fallbackAvatarName: string;
  fallbackOwnerId: string | null;
  arrivedFromSocial?: boolean;
  transcript: TranscriptMessage[];
  onUsageRecorded: (category: UsageCategory, endpoint: string, usage?: ApiUsageMetadata) => void;
  onSubmitOrderFromDrawer?: (orderInput: {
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
  }) => Promise<string | null>;
}

const ClientLeadDrawer: React.FC<ClientLeadDrawerProps> = ({
  isOpen,
  onClose,
  sharedAvatar,
  fallbackModality,
  fallbackBusinessName,
  fallbackAvatarName,
  fallbackOwnerId,
  arrivedFromSocial = false,
  transcript,
  onUsageRecorded,
  onSubmitOrderFromDrawer,
}) => {
  const modality = sharedAvatar?.modality ?? fallbackModality;
  const preset = getModalityPreset(modality);
  const businessName = sharedAvatar?.businessName || fallbackBusinessName || preset.defaultBusinessName;
  const avatarName = sharedAvatar?.name || fallbackAvatarName;
  const catalog: CatalogItem[] =
    sharedAvatar?.catalogItems && sharedAvatar.catalogItems.length > 0
      ? sharedAvatar.catalogItems
      : preset.defaultCatalog;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [deliveryWindow, setDeliveryWindow] = useState('');
  const [deliveryEstimate, setDeliveryEstimate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [paymentDetails, setPaymentDetails] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<{
    summary: string;
    keyPoints: string[];
    clientIntent: string;
    estimatedTicket: string;
    savedToOwner: boolean;
    orderCode?: string | null;
  } | null>(null);

  if (!isOpen) return null;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectedItemsObj = catalog.filter((c) => selectedIds.includes(c.id));
  const selectedTotal = selectedItemsObj.reduce((acc, it) => acc + (Number(it.priceBrl) || 0), 0);

  const handleGenerateKeyPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);

    try {
      const selectedLabels = selectedItemsObj.map(
        (it) => `${it.name} (${formatBrlCurrency(it.priceBrl)})`
      );

      const res = await fetch('/api/summarize-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modality,
          businessName,
          clientName: clientName.trim() || 'Cliente',
          clientContact: clientContact.trim(),
          notes: `${deliveryAddress ? `Endereço: ${deliveryAddress}. ` : ''}Pagamento: ${paymentMethod}${paymentDetails ? ` (${paymentDetails})` : ''}. ${notes.trim()}`,
          selectedItems: selectedLabels,
          transcript: transcript.slice(-20),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao gerar Key Points.');
      }

      onUsageRecorded('lead_keypoints', '/api/summarize-lead', data.usage as ApiUsageMetadata | undefined);

      let savedToOwner = false;
      const targetOwnerId = sharedAvatar?.ownerId ?? fallbackOwnerId;
      const targetAvatarId = sharedAvatar?.id ?? 'local-workspace';

      if (targetOwnerId) {
        try {
          await createClientLead({
            avatarId: targetAvatarId,
            avatarName,
            ownerId: targetOwnerId,
            modality,
            clientName: clientName.trim() || 'Cliente',
            clientContact: clientContact.trim(),
            selectedItems: selectedLabels,
            summary: data.summary,
            keyPoints: data.keyPoints,
            clientIntent: data.clientIntent,
            estimatedTicket:
              selectedTotal > 0 ? formatBrlCurrency(selectedTotal) : data.estimatedTicket,
            transcriptPreview: transcript
              .slice(-8)
              .map((t) => `${t.speaker === 'user' ? 'Cliente' : avatarName}: ${t.text}`)
              .join('\n'),
          });
          savedToOwner = true;
        } catch (saveErr) {
          console.warn('Could not persist lead to Firestore:', saveErr);
        }
      }

      let orderCode: string | null = null;
      if (onSubmitOrderFromDrawer) {
        const orderItems: OrderItem[] =
          selectedItemsObj.length > 0
            ? selectedItemsObj.map((it) => ({
                name: it.name,
                quantity: 1,
                unitPriceBrl: Number(it.priceBrl) || 0,
                ...(it.imageUrl ? { imageUrl: it.imageUrl } : {}),
              }))
            : [{ name: data.clientIntent || `Solicitação (${preset.shortLabel})`, quantity: 1, unitPriceBrl: 0 }];

        orderCode = await onSubmitOrderFromDrawer({
          customerName: clientName.trim() || 'Cliente',
          customerPhone: clientContact.trim(),
          deliveryAddress: deliveryAddress.trim() || 'Endereço a confirmar',
          deliveryDate: deliveryDate.trim(),
          deliveryWindow: deliveryWindow.trim(),
          deliveryEstimate: deliveryEstimate.trim(),
          paymentMethod,
          paymentDetails: paymentDetails.trim(),
          items: orderItems,
          totalBrl: selectedTotal,
          notes: notes.trim(),
          summary: data.summary,
        });
      }

      setResult({
        summary: data.summary,
        keyPoints: data.keyPoints,
        clientIntent: data.clientIntent,
        estimatedTicket:
          selectedTotal > 0 ? formatBrlCurrency(selectedTotal) : data.estimatedTicket,
        savedToOwner,
        orderCode,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao finalizar pedido.');
    } finally {
      setBusy(false);
    }
  };

  const ownerWaDigits = (sharedAvatar?.whatsappNumber || '').replace(/\D/g, '');
  const clientWaDigits = (clientContact || '').replace(/\D/g, '');
  const orderLinkUrl = result?.orderCode
    ? buildOrderShareUrl(result.orderCode, sharedAvatar?.id)
    : '';
  const waConfirmHref =
    ownerWaDigits.length >= 10 && result
      ? `https://wa.me/${ownerWaDigits.startsWith('55') ? ownerWaDigits : `55${ownerWaDigits}`}?text=${encodeURIComponent(
          `Olá ${businessName}! Sou ${clientName || 'cliente'}${result.orderCode ? ` (Pedido ${result.orderCode})` : ''}.\nWhatsApp: ${clientContact || 'Não informado'}\nEndereço: ${deliveryAddress || 'A confirmar'}\nResumo: ${result.summary}${orderLinkUrl ? `\nLink do pedido: ${orderLinkUrl}` : ''}\nKey Points:\n${result.keyPoints.map((k) => `- ${k}`).join('\n')}`
        )}`
      : null;
  const waClientReceiptHref =
    clientWaDigits.length >= 10 && result
      ? `https://wa.me/${clientWaDigits.startsWith('55') ? clientWaDigits : `55${clientWaDigits}`}?text=${encodeURIComponent(
          `Olá ${clientName || 'cliente'}! Aqui estão os dados do seu pedido${result.orderCode ? ` ${result.orderCode}` : ''} em ${businessName}:\n${result.summary}\nTotal estimado: ${result.estimatedTicket}\nEndereço: ${deliveryAddress || 'A confirmar'}${orderLinkUrl ? `\nAcompanhe pelo link: ${orderLinkUrl}` : ''}`
        )}`
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Catálogo, Dados do Pedido e Key Points"
    >
      <div className="w-full max-w-md h-full bg-gray-900 border-l border-cyan-500/30 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 bg-gray-950/90 border-b border-gray-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
              {preset.label}
            </div>
            <h3 className="text-sm font-bold text-white truncate">{businessName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 cursor-pointer"
          >
            Fechar
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Interactive Menu / Services Catalog */}
          {catalog.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-200">
                  Cardápio / Serviços ({catalog.length})
                </h4>
                {selectedTotal > 0 && (
                  <span className="text-xs font-bold text-emerald-300 font-mono">
                    Total: {formatBrlCurrency(selectedTotal)}
                  </span>
                )}
              </div>
              <div className="space-y-1.5">
                {catalog.map((item) => {
                  const checked = selectedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                        checked
                          ? 'bg-emerald-950/50 border-emerald-500/70'
                          : 'bg-gray-800/70 border-gray-700 hover:border-cyan-500/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-lg object-cover border border-gray-600/80 shrink-0 bg-gray-900"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg border border-gray-700 bg-gray-900/80 flex items-center justify-center text-xs font-bold text-cyan-300/80 shrink-0">
                            {item.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white flex items-center gap-1.5">
                            <span
                              className={`inline-block w-3.5 h-3.5 rounded border text-center leading-[12px] text-[10px] shrink-0 ${
                                checked
                                  ? 'bg-emerald-500 border-emerald-400 text-gray-950 font-bold'
                                  : 'border-gray-500'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            <span className="truncate">{item.name}</span>
                          </div>
                          {item.description && (
                            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug line-clamp-2">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-bold text-emerald-300 shrink-0">
                        {formatBrlCurrency(item.priceBrl)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Client Info, Address, Payment & Finalize Order / Key Points Form */}
          <form onSubmit={handleGenerateKeyPoints} className="space-y-2.5 rounded-xl bg-gray-800/60 border border-gray-700 p-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              Fechar Pedido na Sequência & Key Points IA
            </h4>
            <p className="text-[11px] text-gray-400">
              Preencha seus dados ou fale direto com o avatar — o pedido entra automaticamente na fila Kanban do lojista.
            </p>

            {/* Small Product Photo Strip of Selected Items in the Order */}
            {selectedItemsObj.length > 0 && (
              <div className="rounded-xl bg-gray-950/75 border border-emerald-500/35 p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-emerald-300">
                    Itens no Pedido ({selectedItemsObj.length})
                  </span>
                  <span className="font-mono tabular-nums font-bold text-white">
                    {formatBrlCurrency(selectedTotal)}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {selectedItemsObj.map((it) => (
                    <div
                      key={`sel-${it.id}`}
                      className="flex items-center justify-between gap-2 bg-gray-900/90 border border-gray-800 rounded-lg px-2 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {it.imageUrl ? (
                          <img
                            src={it.imageUrl}
                            alt={it.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-md object-cover border border-gray-700 shrink-0 bg-gray-950"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-md border border-gray-700 bg-gray-950 flex items-center justify-center text-[10px] font-bold text-emerald-300 shrink-0">
                            {it.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-white truncate">{it.name}</div>
                          <div className="text-[10px] font-mono tabular-nums text-emerald-300">
                            1x · {formatBrlCurrency(it.priceBrl)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleItem(it.id)}
                        className="text-gray-400 hover:text-red-300 text-xs px-1.5 py-0.5 cursor-pointer"
                        aria-label={`Remover ${it.name}`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                maxLength={100}
                placeholder="Seu nome"
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={clientContact}
                onChange={(e) => setClientContact(e.target.value)}
                maxLength={40}
                placeholder="WhatsApp com DDD (p/ enviar link) *"
                className={`bg-gray-900 border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500 ${
                  arrivedFromSocial && !clientContact.trim()
                    ? 'border-amber-400/80 ring-1 ring-amber-400/40'
                    : 'border-gray-700'
                }`}
              />
            </div>
            {arrivedFromSocial && !clientContact.trim() && (
              <p className="text-[11px] text-amber-300">
                Informe seu WhatsApp com DDD para dispararmos o link e os dados do seu pedido direto no seu celular.
              </p>
            )}

            <input
              type="text"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              maxLength={260}
              placeholder="Endereço completo de entrega ou local do serviço"
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                title="Data de entrega"
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={deliveryWindow}
                onChange={(e) => setDeliveryWindow(e.target.value)}
                maxLength={60}
                placeholder="Quando (Hoje 20h...)"
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={deliveryEstimate}
                onChange={(e) => setDeliveryEstimate(e.target.value)}
                maxLength={60}
                placeholder="Prazo (ex: 40 min)"
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="pix">Pagamento: Pix</option>
                <option value="credit_card">Pagamento: Cartão de Crédito</option>
                <option value="debit_card">Pagamento: Cartão de Débito</option>
                <option value="cash">Pagamento: Dinheiro</option>
                <option value="transfer">Pagamento: Transferência/Boleto</option>
                <option value="pending">Pagamento: A combinar</option>
              </select>
              <input
                type="text"
                value={paymentDetails}
                onChange={(e) => setPaymentDetails(e.target.value)}
                maxLength={160}
                placeholder="Troco, parcelas ou detalhe..."
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Observações do pedido, ponto de referência, detalhes da reforma..."
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500 resize-none"
            />

            {errorMsg && (
              <div className="text-xs text-red-300 bg-red-950/60 border border-red-800/60 rounded-lg p-2">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 text-white transition-colors cursor-pointer"
            >
              {busy ? 'Consolidando Pedido & Key Points...' : 'Finalizar Pedido na Esteira & Gerar Key Points'}
            </button>
          </form>

          {/* AI Key Points & Confirmed Order Output */}
          {result && (
            <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                  {result.orderCode ? `Pedido ${result.orderCode} na Esteira!` : 'Key Points Gerados'}
                </span>
                <span className="text-[11px] font-mono text-amber-300 font-semibold">
                  {result.estimatedTicket}
                </span>
              </div>
              <p className="text-xs text-gray-100">{result.summary}</p>
              {selectedItemsObj.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedItemsObj.map((it) => (
                    <div
                      key={`res-${it.id}`}
                      className="flex items-center gap-1.5 bg-gray-950/75 border border-emerald-500/35 rounded-lg pr-2 p-1"
                    >
                      {it.imageUrl ? (
                        <img
                          src={it.imageUrl}
                          alt={it.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded object-cover shrink-0 bg-gray-900"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded bg-gray-900 flex items-center justify-center text-[9px] font-bold text-emerald-300 shrink-0">
                          {it.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <span className="text-[11px] text-gray-100 font-medium truncate max-w-[140px]">
                        {it.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <ul className="space-y-1 text-xs text-gray-200">
                {result.keyPoints.map((kp, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="text-emerald-400 font-bold">•</span>
                    <span>{kp}</span>
                  </li>
                ))}
              </ul>
              {result.savedToOwner && (
                <div className="text-[11px] text-emerald-300 font-medium">
                  Dados e Key Points enviados ao painel do responsável!
                </div>
              )}
              {waClientReceiptHref && (
                <a
                  href={waClientReceiptHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full text-center py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold"
                >
                  Enviar Link & Dados no WhatsApp do Cliente
                </a>
              )}
              {waConfirmHref && (
                <a
                  href={waConfirmHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full text-center py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Confirmar Resumo no WhatsApp da Empresa
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClientLeadDrawer;
