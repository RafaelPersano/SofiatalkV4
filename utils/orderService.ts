import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AvatarModality,
  CatalogItem,
  OrderItem,
  OrderKanbanStatus,
  OrderRecord,
  PaymentMethod,
} from '../types';
import { formatBrlCurrency } from './avatarModalities';
import { sanitizeProductImageUrl } from './imageCompressor';

export interface KanbanStageMeta {
  id: OrderKanbanStatus;
  label: string;
  shortLabel: string;
  description: string;
  accentBg: string;
  accentBorder: string;
  accentText: string;
  dotColor: string;
}

export const ACTIVE_KANBAN_STAGES: KanbanStageMeta[] = [
  {
    id: 'new',
    label: 'Novos Pedidos',
    shortLabel: 'Novo',
    description: 'Fila de entrada na sequência',
    accentBg: 'bg-cyan-500/15',
    accentBorder: 'border-cyan-500/50',
    accentText: 'text-cyan-300',
    dotColor: 'bg-cyan-400',
  },
  {
    id: 'preparing',
    label: 'Em Preparo / Execução',
    shortLabel: 'Preparo',
    description: 'Em produção na cozinha ou equipe',
    accentBg: 'bg-amber-500/15',
    accentBorder: 'border-amber-500/50',
    accentText: 'text-amber-300',
    dotColor: 'bg-amber-400',
  },
  {
    id: 'ready',
    label: 'Pronto / Conferência',
    shortLabel: 'Pronto',
    description: 'Embalado ou aguardando saída',
    accentBg: 'bg-indigo-500/15',
    accentBorder: 'border-indigo-500/50',
    accentText: 'text-indigo-300',
    dotColor: 'bg-indigo-400',
  },
  {
    id: 'delivering',
    label: 'Saiu p/ Entrega',
    shortLabel: 'Entrega',
    description: 'Em rota ou atendimento no local',
    accentBg: 'bg-purple-500/15',
    accentBorder: 'border-purple-500/50',
    accentText: 'text-purple-300',
    dotColor: 'bg-purple-400',
  },
  {
    id: 'completed',
    label: 'Concluído',
    shortLabel: 'Concluído',
    description: 'Entregue e finalizado',
    accentBg: 'bg-emerald-500/15',
    accentBorder: 'border-emerald-500/50',
    accentText: 'text-emerald-300',
    dotColor: 'bg-emerald-400',
  },
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de Crédito',
  debit_card: 'Cartão de Débito',
  cash: 'Dinheiro',
  transfer: 'Transferência / Boleto',
  pending: 'A combinar',
};

export function getKanbanStageMeta(status: OrderKanbanStatus): KanbanStageMeta {
  if (status === 'cancelled') {
    return {
      id: 'cancelled',
      label: 'Cancelado',
      shortLabel: 'Cancelado',
      description: 'Pedido cancelado',
      accentBg: 'bg-red-500/15',
      accentBorder: 'border-red-500/50',
      accentText: 'text-red-300',
      dotColor: 'bg-red-400',
    };
  }
  return ACTIVE_KANBAN_STAGES.find((s) => s.id === status) ?? ACTIVE_KANBAN_STAGES[0];
}

export function getNextKanbanStage(status: OrderKanbanStatus): OrderKanbanStatus | null {
  const idx = ACTIVE_KANBAN_STAGES.findIndex((s) => s.id === status);
  if (idx < 0 || idx >= ACTIVE_KANBAN_STAGES.length - 1) return null;
  return ACTIVE_KANBAN_STAGES[idx + 1].id;
}

export function getPrevKanbanStage(status: OrderKanbanStatus): OrderKanbanStatus | null {
  const idx = ACTIVE_KANBAN_STAGES.findIndex((s) => s.id === status);
  if (idx <= 0) return null;
  return ACTIVE_KANBAN_STAGES[idx - 1].id;
}

export function defaultDeliveryEstimateForModality(modality: AvatarModality): string {
  switch (modality) {
    case 'food-pizza':
      return '35 a 50 min';
    case 'food-burger':
      return '25 a 40 min';
    case 'food-sweets':
      return '40 a 60 min (ou agendado)';
    case 'property-maintenance':
      return 'Agendamento em 24h a 48h';
    case 'tech-training':
      return 'Acesso / agendamento imediato';
    default:
      return 'A combinar';
  }
}

export function formatDeliveryDateLabel(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-');
    return `${d}/${m}/${y}`;
  }
  return val;
}

export function formatOrderCode(sequenceNumber: number): string {
  const safe = Math.max(1, Math.round(sequenceNumber));
  return `#${String(safe).padStart(3, '0')}`;
}

export function formatOrderTimestamp(raw: unknown): string {
  let ms = 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw;
  } else if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    ms = (raw as { toMillis: () => number }).toMillis();
  }
  if (!ms) return 'Agora';
  try {
    return new Date(ms).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Agora';
  }
}

export function formatOrderDateShort(raw: unknown): string {
  let ms = 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw;
  } else if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    ms = (raw as { toMillis: () => number }).toMillis();
  }
  if (!ms) return 'Hoje';
  try {
    return new Date(ms).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Hoje';
  }
}

/* ============================================================================
 * Local Storage Mirror (supports immediate guest/demo orders & fast preview)
 * ============================================================================ */

const LOCAL_ORDERS_KEY = 'avatartalk_local_orders_v1';

export function loadLocalOrders(): OrderRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrderRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalOrder(order: OrderRecord): OrderRecord[] {
  const existing = loadLocalOrders().filter((o) => o.id !== order.id);
  const next = [...existing, order].slice(-80);
  try {
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
  return next;
}

export function updateLocalOrderStatus(
  orderId: string,
  kanbanStatus: OrderKanbanStatus,
  extra?: {
    notes?: string;
    paymentDetails?: string;
    deliveryDate?: string;
    deliveryWindow?: string;
    deliveryEstimate?: string;
  }
): OrderRecord[] {
  const next = loadLocalOrders().map((o) =>
    o.id === orderId
      ? {
          ...o,
          kanbanStatus,
          ...(typeof extra?.notes === 'string' ? { notes: extra.notes.trim().slice(0, 500) } : {}),
          ...(typeof extra?.paymentDetails === 'string'
            ? { paymentDetails: extra.paymentDetails.trim().slice(0, 160) }
            : {}),
          ...(typeof extra?.deliveryDate === 'string'
            ? { deliveryDate: extra.deliveryDate.trim().slice(0, 40) }
            : {}),
          ...(typeof extra?.deliveryWindow === 'string'
            ? { deliveryWindow: extra.deliveryWindow.trim().slice(0, 60) }
            : {}),
          ...(typeof extra?.deliveryEstimate === 'string'
            ? { deliveryEstimate: extra.deliveryEstimate.trim().slice(0, 60) }
            : {}),
          updatedAt: Date.now(),
        }
      : o
  );
  try {
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteLocalOrder(orderId: string): OrderRecord[] {
  const next = loadLocalOrders().filter((o) => o.id !== orderId);
  try {
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function computeNextSequenceNumber(existingOrders: OrderRecord[]): number {
  const localOrders = loadLocalOrders();
  const maxRemote = existingOrders.reduce((max, o) => Math.max(max, o.sequenceNumber || 0), 0);
  const maxLocal = localOrders.reduce((max, o) => Math.max(max, o.sequenceNumber || 0), 0);
  return Math.max(maxRemote, maxLocal) + 1;
}

/* ============================================================================
 * Firestore Order CRUD & Real-Time Kanban Subscriptions
 * ============================================================================ */

function sanitizeItems(rawItems: OrderItem[]): OrderItem[] {
  const cleaned = (rawItems || [])
    .slice(0, 30)
    .map((it): OrderItem | null => {
      const name = (it.name || '').trim().slice(0, 100);
      if (!name) return null;
      const quantity = Math.max(1, Math.min(999, Math.round(Number(it.quantity) || 1)));
      const unitPriceBrl = Math.max(0, Math.min(999_999, Number(it.unitPriceBrl) || 0));
      const notes = (it.notes || '').trim().slice(0, 120);
      const imageUrl = sanitizeProductImageUrl(it.imageUrl);
      const item: OrderItem = { name, quantity, unitPriceBrl };
      if (notes) item.notes = notes;
      if (imageUrl) item.imageUrl = imageUrl;
      return item;
    })
    .filter((x): x is OrderItem => x !== null);

  if (cleaned.length === 0) {
    return [{ name: 'Pedido personalizado via conversa', quantity: 1, unitPriceBrl: 0 }];
  }
  return cleaned;
}

/**
 * Automatically attaches uploaded product photos from the avatar's catalog
 * to matching order/cart items (case-insensitive substring match).
 */
export function enrichOrderItemsWithCatalogPhotos(
  items: OrderItem[],
  catalogItems?: CatalogItem[]
): OrderItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const catalog = Array.isArray(catalogItems) ? catalogItems : [];
  if (catalog.length === 0) return items;

  return items.map((item) => {
    const existingImg = sanitizeProductImageUrl(item.imageUrl);
    if (existingImg) return { ...item, imageUrl: existingImg };
    const needle = (item.name || '').trim().toLowerCase();
    if (!needle) return item;
    const matched = catalog.find((c) => {
      const cname = (c.name || '').trim().toLowerCase();
      if (!cname || !c.imageUrl) return false;
      return cname === needle || cname.includes(needle) || needle.includes(cname);
    });
    const matchedImg = matched ? sanitizeProductImageUrl(matched.imageUrl) : undefined;
    return matchedImg ? { ...item, imageUrl: matchedImg } : item;
  });
}

/**
 * Builds a direct link to reopen the avatar & order tracking cart via WhatsApp.
 */
export function buildOrderShareUrl(orderCode: string, avatarId?: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  if (avatarId && avatarId !== 'local-workspace') {
    url.searchParams.set('avatar', avatarId);
  }
  url.searchParams.set('order', orderCode.replace(/^#/, ''));
  return url.toString();
}

/**
 * Generates a ready-to-send WhatsApp link with full order summary, delivery schedule,
 * payment info, and direct order tracking link.
 */
export function buildOrderWhatsappHref(
  order: OrderRecord,
  options?: {
    targetPhone?: string;
    includeOrderLink?: boolean;
    isStatusUpdate?: boolean;
  }
): string | null {
  const rawPhone = options?.targetPhone ?? order.customerPhone ?? '';
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  const stageLabel = getKanbanStageMeta(order.kanbanStatus).label;
  const deliveryBits = [
    order.deliveryDate ? `Data: ${formatDeliveryDateLabel(order.deliveryDate)}` : '',
    order.deliveryWindow ? `Quando: ${order.deliveryWindow}` : '',
    order.deliveryEstimate ? `Prazo: ${order.deliveryEstimate}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const itemLines = order.items
    .map(
      (i) =>
        `• ${i.quantity}x ${i.name}${i.unitPriceBrl > 0 ? ` (${formatBrlCurrency(i.quantity * i.unitPriceBrl)})` : ''}`
    )
    .join('\n');

  const trackingLink =
    options?.includeOrderLink !== false
      ? buildOrderShareUrl(order.orderCode, order.avatarId)
      : '';

  const header = options?.isStatusUpdate
    ? `Olá ${order.customerName}! Atualização do seu pedido *${order.orderCode}* em *${order.businessName}*:`
    : `Olá ${order.customerName}! Segue o resumo e o link do seu pedido *${order.orderCode}* em *${order.businessName}*:`;

  const lines = [
    header,
    `Status atual: *${stageLabel}*`,
    '',
    '*Itens do Pedido:*',
    itemLines,
    order.totalBrl > 0 ? `*Total:* ${formatBrlCurrency(order.totalBrl)}` : '*Total:* A orçar',
    deliveryBits ? `*Entrega:* ${deliveryBits}` : '',
    `*Endereço:* ${order.deliveryAddress}`,
    `*Pagamento:* ${PAYMENT_METHOD_LABELS[order.paymentMethod]}${order.paymentDetails ? ` (${order.paymentDetails})` : ''}`,
    order.notes ? `*Obs.:* ${order.notes}` : '',
    trackingLink ? `\nAcompanhe seu pedido por este link:\n${trackingLink}` : '',
  ].filter((l) => l !== '');

  return `https://wa.me/${full}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface CreateOrderInput {
  sequenceNumber: number;
  merchantId: string | null;
  merchantName: string;
  avatarId: string;
  avatarName: string;
  businessName: string;
  modality: AvatarModality;
  customerId: string;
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
}

export async function createConsolidatedOrder(
  input: CreateOrderInput
): Promise<{ order: OrderRecord; persistedToCloud: boolean }> {
  const safeSeq = Math.max(1, Math.min(9_999_999, Math.round(input.sequenceNumber || 1)));
  const orderCode = formatOrderCode(safeSeq);
  const items = sanitizeItems(input.items);
  const computedTotal = items.reduce((acc, it) => acc + it.quantity * it.unitPriceBrl, 0);
  const totalBrl =
    Number.isFinite(input.totalBrl) && input.totalBrl > 0
      ? Number(Math.min(9_999_999, input.totalBrl).toFixed(2))
      : Number(computedTotal.toFixed(2));

  const safeAvatarId = /^[a-zA-Z0-9_-]{1,128}$/.test(input.avatarId)
    ? input.avatarId
    : 'local-workspace';
  const safeMerchantId =
    input.merchantId && /^[a-zA-Z0-9_-]{1,128}$/.test(input.merchantId)
      ? input.merchantId
      : '';

  const customerName = input.customerName.trim().slice(0, 100) || 'Cliente';
  const customerPhone = input.customerPhone.trim().slice(0, 40);
  const deliveryAddress = input.deliveryAddress.trim().slice(0, 260) || 'Endereço a confirmar';
  const todayIso = new Date().toISOString().slice(0, 10);
  const deliveryDate = (input.deliveryDate || '').trim().slice(0, 40) || todayIso;
  const deliveryWindow = (input.deliveryWindow || '').trim().slice(0, 60) || 'Hoje · o quanto antes';
  const deliveryEstimate =
    (input.deliveryEstimate || '').trim().slice(0, 60) ||
    defaultDeliveryEstimateForModality(input.modality);
  const paymentMethod: PaymentMethod = input.paymentMethod || 'pending';
  const paymentDetails = input.paymentDetails.trim().slice(0, 160);
  const notes = input.notes.trim().slice(0, 500);
  const summary =
    input.summary.trim().slice(0, 400) ||
    items.map((it) => `${it.quantity}x ${it.name}`).join(', ').slice(0, 400);

  const baseRecord: Omit<OrderRecord, 'id' | 'createdAt' | 'updatedAt'> = {
    sequenceNumber: safeSeq,
    orderCode,
    merchantId: safeMerchantId || 'local-merchant',
    merchantName: input.merchantName.trim().slice(0, 100) || 'Lojista / Prestador',
    avatarId: safeAvatarId,
    avatarName: input.avatarName.trim().slice(0, 80) || 'Avatar',
    businessName: input.businessName.trim().slice(0, 90) || 'Minha Empresa',
    modality: input.modality,
    customerId: input.customerId.slice(0, 128),
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryDate,
    deliveryWindow,
    deliveryEstimate,
    paymentMethod,
    paymentDetails,
    items,
    totalBrl,
    notes,
    summary,
    kanbanStatus: 'new',
    source: input.source,
  };

  if (safeMerchantId) {
    try {
      const ref = await addDoc(collection(db, 'orders'), {
        ...baseRecord,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const created: OrderRecord = {
        ...baseRecord,
        id: ref.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      return { order: created, persistedToCloud: true };
    } catch (err) {
      console.warn('Could not persist order to Firestore, saving locally:', err);
    }
  }

  const localOrder: OrderRecord = {
    ...baseRecord,
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveLocalOrder(localOrder);
  return { order: localOrder, persistedToCloud: false };
}

export type OrderViewRole = 'admin' | 'merchant' | 'customer';

function sortOrdersSequentially(rows: OrderRecord[]): OrderRecord[] {
  return [...rows].sort((a, b) => {
    const seqDiff = (a.sequenceNumber || 0) - (b.sequenceNumber || 0);
    if (seqDiff !== 0) return seqDiff;
    const aMs =
      typeof a.createdAt === 'number'
        ? a.createdAt
        : typeof (a.createdAt as { toMillis?: () => number })?.toMillis === 'function'
          ? (a.createdAt as { toMillis: () => number }).toMillis()
          : 0;
    const bMs =
      typeof b.createdAt === 'number'
        ? b.createdAt
        : typeof (b.createdAt as { toMillis?: () => number })?.toMillis === 'function'
          ? (b.createdAt as { toMillis: () => number }).toMillis()
          : 0;
    return aMs - bMs;
  });
}

export function subscribeOrdersForRole(params: {
  role: OrderViewRole;
  userUid: string | null;
  onOrders: (orders: OrderRecord[]) => void;
  onError?: (err: Error) => void;
}): () => void {
  if (!params.userUid) {
    params.onOrders(sortOrdersSequentially(loadLocalOrders()));
    return () => {};
  }

  let q;
  if (params.role === 'admin') {
    q = query(collection(db, 'orders'), limit(100));
  } else if (params.role === 'merchant') {
    q = query(
      collection(db, 'orders'),
      where('merchantId', '==', params.userUid),
      limit(100)
    );
  } else {
    q = query(
      collection(db, 'orders'),
      where('customerId', '==', params.userUid),
      limit(100)
    );
  }

  return onSnapshot(
    q,
    (snap) => {
      const remoteRows: OrderRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<OrderRecord, 'id'>),
      }));
      params.onOrders(sortOrdersSequentially(remoteRows));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      } catch (wrapped) {
        if (params.onError && wrapped instanceof Error) {
          params.onError(wrapped);
        }
      }
    }
  );
}

export async function updateOrderKanbanStatus(
  orderId: string,
  kanbanStatus: OrderKanbanStatus,
  extra?: {
    notes?: string;
    paymentDetails?: string;
    deliveryDate?: string;
    deliveryWindow?: string;
    deliveryEstimate?: string;
  }
): Promise<void> {
  if (orderId.startsWith('local-')) {
    updateLocalOrderStatus(orderId, kanbanStatus, extra);
    return;
  }
  try {
    const patch: Record<string, unknown> = {
      kanbanStatus,
      updatedAt: serverTimestamp(),
    };
    if (typeof extra?.notes === 'string') {
      patch.notes = extra.notes.trim().slice(0, 500);
    }
    if (typeof extra?.paymentDetails === 'string') {
      patch.paymentDetails = extra.paymentDetails.trim().slice(0, 160);
    }
    if (typeof extra?.deliveryDate === 'string') {
      patch.deliveryDate = extra.deliveryDate.trim().slice(0, 40);
    }
    if (typeof extra?.deliveryWindow === 'string') {
      patch.deliveryWindow = extra.deliveryWindow.trim().slice(0, 60);
    }
    if (typeof extra?.deliveryEstimate === 'string') {
      patch.deliveryEstimate = extra.deliveryEstimate.trim().slice(0, 60);
    }
    await updateDoc(doc(db, 'orders', orderId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function deleteOrderRecord(orderId: string): Promise<void> {
  if (orderId.startsWith('local-')) {
    deleteLocalOrder(orderId);
    return;
  }
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${orderId}`);
  }
}
