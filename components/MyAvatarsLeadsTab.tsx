import React, { useState, useEffect, useCallback } from 'react';
import type { User } from 'firebase/auth';
import {
  AvatarConfig,
  AvatarModality,
  CatalogItem,
  ClientLeadRecord,
  SharedAvatarRecord,
} from '../types';
import {
  AVATAR_MODALITY_LIST,
  formatBrlCurrency,
  getModalityPreset,
} from '../utils/avatarModalities';
import { MAX_AVATARS_PER_USER } from '../utils/saasPlans';
import {
  deleteSharedAvatar,
  fetchOwnerLeads,
  fetchUserSharedAvatars,
  saveSharedAvatar,
  updateLeadStatus,
} from '../utils/usageMeter';
import { compressProductPhotoFile } from '../utils/imageCompressor';

interface MyAvatarsLeadsTabProps {
  user: User;
  currentAvatarConfig: AvatarConfig;
  onApplySharedAvatar: (avatar: SharedAvatarRecord) => void;
  onOpenClientPreview: (avatar: SharedAvatarRecord) => void;
}

const MyAvatarsLeadsTab: React.FC<MyAvatarsLeadsTabProps> = ({
  user,
  currentAvatarConfig,
  onApplySharedAvatar,
  onOpenClientPreview,
}) => {
  const [subView, setSubView] = useState<'avatars' | 'leads'>('avatars');
  const [avatars, setAvatars] = useState<SharedAvatarRecord[]>([]);
  const [leads, setLeads] = useState<ClientLeadRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Editor state for creating or updating one of the 10 avatars
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState(currentAvatarConfig.businessName || '');
  const [modality, setModality] = useState<AvatarModality>(currentAvatarConfig.modality || 'property-maintenance');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>(
    () => getModalityPreset(currentAvatarConfig.modality || 'property-maintenance').defaultCatalog
  );
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemImageUrl, setNewItemImageUrl] = useState('');
  const [uploadingPhotoFor, setUploadingPhotoFor] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [avList, leadList] = await Promise.all([
        fetchUserSharedAvatars(user.uid),
        fetchOwnerLeads(user.uid),
      ]);
      setAvatars(avList);
      setLeads(leadList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar seus avatares e leads.');
    } finally {
      setLoading(false);
    }
  }, [user.uid]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectModality = (mod: AvatarModality) => {
    const preset = getModalityPreset(mod);
    setModality(mod);
    if (!businessName.trim()) setBusinessName(preset.defaultBusinessName);
    if (!welcomeMessage.trim()) setWelcomeMessage(preset.defaultWelcomeMessage);
    setCatalogItems(preset.defaultCatalog);
  };

  const handleUploadNewItemPhoto = async (file?: File) => {
    if (!file) return;
    setErrorMsg('');
    setUploadingPhotoFor('__new__');
    try {
      const compressed = await compressProductPhotoFile(file);
      setNewItemImageUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar a foto do produto.');
    } finally {
      setUploadingPhotoFor(null);
    }
  };

  const handleUploadItemPhoto = async (itemId: string, file?: File) => {
    if (!file) return;
    setErrorMsg('');
    setUploadingPhotoFor(itemId);
    try {
      const compressed = await compressProductPhotoFile(file);
      setCatalogItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, imageUrl: compressed } : it))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar a foto do produto.');
    } finally {
      setUploadingPhotoFor(null);
    }
  };

  const handleAddCatalogItem = () => {
    const trimmed = newItemName.trim();
    if (!trimmed) return;
    const price = Math.max(0, Number(newItemPrice.replace(',', '.')) || 0);
    setCatalogItems((prev) => [
      ...prev.slice(0, 15),
      {
        id: `item-${Date.now().toString(36)}`,
        name: trimmed.slice(0, 90),
        priceBrl: price,
        description: newItemDesc.trim().slice(0, 220),
        category: getModalityPreset(modality).shortLabel,
        ...(newItemImageUrl ? { imageUrl: newItemImageUrl } : {}),
      },
    ]);
    setNewItemName('');
    setNewItemPrice('');
    setNewItemDesc('');
    setNewItemImageUrl('');
  };

  const handleSaveAvatar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    setSaving(true);
    try {
      const preset = getModalityPreset(modality);
      const saved = await saveSharedAvatar(
        user,
        {
          id: editingId ?? undefined,
          name: name.trim() || `Avatar ${preset.shortLabel}`,
          businessName: businessName.trim() || preset.defaultBusinessName,
          modality,
          whatsappNumber: whatsappNumber.trim(),
          welcomeMessage: welcomeMessage.trim() || preset.defaultWelcomeMessage,
          catalogItems,
          avatarConfig: {
            ...currentAvatarConfig,
            modality,
            businessName: businessName.trim() || preset.defaultBusinessName,
          },
          isPublic,
        },
        avatars.length
      );
      setFeedback(
        editingId
          ? `Avatar "${saved.name}" atualizado com sucesso!`
          : `Avatar "${saved.name}" salvo! Agora você pode compartilhar o link no WhatsApp ou redes sociais.`
      );
      setEditingId(null);
      setName('');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível salvar o avatar.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditAvatar = (av: SharedAvatarRecord) => {
    setEditingId(av.id);
    setName(av.name);
    setBusinessName(av.businessName);
    setModality(av.modality);
    setWhatsappNumber(av.whatsappNumber || '');
    setWelcomeMessage(av.welcomeMessage || '');
    setCatalogItems(av.catalogItems || []);
    setIsPublic(av.isPublic);
    onApplySharedAvatar(av);
    setFeedback(`Editando "${av.name}" — você também pode ajustar roupa/logo na engrenagem e clicar em Atualizar.`);
  };

  const handleDeleteAvatar = async (id: string) => {
    setErrorMsg('');
    try {
      await deleteSharedAvatar(id);
      setAvatars((prev) => prev.filter((a) => a.id !== id));
      if (editingId === id) setEditingId(null);
      setFeedback('Avatar removido.');
    } catch {
      setErrorMsg('Erro ao excluir avatar.');
    }
  };

  const buildShareUrl = (avatarId: string, source?: 'social' | 'whatsapp') => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const srcQuery = source ? `&src=${source}` : '';
    return `${base}?avatar=${encodeURIComponent(avatarId)}${srcQuery}`;
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 2200);
    } catch {
      setFeedback(`Copie o link: ${text}`);
    }
  };

  const buildWhatsAppShareHref = (av: SharedAvatarRecord) => {
    const link = buildShareUrl(av.id, 'whatsapp');
    const preset = getModalityPreset(av.modality);
    const msg = `Olá! Converse agora com ${av.name}, atendente virtual da ${av.businessName} (${preset.shortLabel}). Tire dúvidas, veja opções e faça seu pedido/orçamento ao vivo:\n${link}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const handleLeadStatusChange = async (leadId: string, status: 'new' | 'contacted' | 'closed') => {
    try {
      await updateLeadStatus(leadId, status);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status } : l)));
    } catch {
      setErrorMsg('Não foi possível atualizar o status do lead.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation: Meus Avatares (X/10) vs Leads & Key Points */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('avatars')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
              subView === 'avatars'
                ? 'bg-cyan-600/25 border-cyan-400 text-cyan-100'
                : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:text-white'
            }`}
          >
            Meus Avatares ({avatars.length}/{MAX_AVATARS_PER_USER})
          </button>
          <button
            type="button"
            onClick={() => setSubView('leads')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors flex items-center gap-1.5 ${
              subView === 'leads'
                ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100'
                : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:text-white'
            }`}
          >
            <span>Leads & Key Points</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-bold">
              {leads.length}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-xs text-gray-300 cursor-pointer"
        >
          {loading ? 'Atualizando...' : 'Atualizar'}
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg bg-emerald-950/70 border border-emerald-700/60 px-3 py-2 text-xs text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg bg-red-950/70 border border-red-700/60 px-3 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {subView === 'avatars' ? (
        <div className="space-y-4">
          {/* Save / Edit Current Avatar as Shareable Link */}
          <form
            onSubmit={handleSaveAvatar}
            className="rounded-xl bg-gray-800/60 border border-cyan-500/30 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-white">
                  {editingId ? 'Editar Avatar Compartilhável' : 'Criar Novo Avatar Compartilhável (até 10)'}
                </h4>
                <p className="text-[11px] text-gray-400">
                  Salva a aparência atual (incluindo logo na roupa e elemento interativo) com cardápio/serviços e gera link para clientes.
                </p>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setName('');
                  }}
                  className="text-xs text-gray-400 hover:text-white underline cursor-pointer"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            {/* Modality Picker */}
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1.5">
                Modalidade & Elemento Interativo
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {AVATAR_MODALITY_LIST.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectModality(m.id)}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      modality === m.id
                        ? 'bg-cyan-600/25 border-cyan-400 text-white'
                        : 'bg-gray-900/70 border-gray-700 text-gray-300 hover:border-gray-500'
                    }`}
                  >
                    <div className="text-xs font-bold truncate">{m.shortLabel}</div>
                    <div className="text-[10px] text-gray-400 truncate">{m.propLabel}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Nome do Avatar</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="Ex.: Sofia da Pizzaria"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Nome da Empresa</label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  maxLength={90}
                  placeholder="Ex.: Forneria Express"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">WhatsApp p/ Retorno (com DDD)</label>
                <input
                  type="text"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  maxLength={24}
                  placeholder="Ex.: 5511999998888"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-gray-400 mb-1">Mensagem de Boas-vindas do Avatar</label>
              <input
                type="text"
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                maxLength={320}
                placeholder={getModalityPreset(modality).defaultWelcomeMessage}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Editable Menu / Services Catalog */}
            <div className="rounded-lg bg-gray-900/70 border border-gray-700/80 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-cyan-200">
                  Cardápio / Catálogo de Serviços ({catalogItems.length} itens)
                </span>
                <button
                  type="button"
                  onClick={() => setCatalogItems(getModalityPreset(modality).defaultCatalog)}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                >
                  Restaurar modelo da modalidade
                </button>
              </div>
              {catalogItems.length > 0 && (
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                  {catalogItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 text-xs bg-gray-800/80 border border-gray-700/60 rounded-lg px-2.5 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg object-cover border border-gray-600 shrink-0 bg-gray-900"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg border border-dashed border-gray-600 bg-gray-900/80 flex items-center justify-center text-[9px] text-gray-500 font-semibold uppercase shrink-0">
                            Foto
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white truncate">{item.name}</span>
                            <span className="text-emerald-300 font-mono tabular-nums shrink-0">
                              {formatBrlCurrency(item.priceBrl)}
                            </span>
                          </div>
                          {item.description && (
                            <div className="text-[10px] text-gray-400 truncate">{item.description}</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="px-2 py-1 rounded bg-gray-700 hover:bg-gray-600 text-[10px] text-cyan-200 font-semibold cursor-pointer">
                          {uploadingPhotoFor === item.id
                            ? '...'
                            : item.imageUrl
                              ? 'Trocar Foto'
                              : '+ Foto'}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadItemPhoto(item.id, file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {item.imageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setCatalogItems((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, imageUrl: undefined } : x))
                              )
                            }
                            className="px-1.5 py-1 rounded bg-gray-900 hover:bg-gray-700 text-[10px] text-gray-400 hover:text-white cursor-pointer"
                            title="Remover foto do item"
                          >
                            ✕
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCatalogItems((prev) => prev.filter((x) => x.id !== item.id))}
                          className="text-red-400 hover:text-red-300 text-[11px] cursor-pointer ml-1"
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add new catalog item with optional compressed product photo */}
              <div className="space-y-1.5 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Novo item (ex.: Pizza Portuguesa)"
                    className="sm:col-span-4 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    placeholder="Preço R$ (ex.: 69,90)"
                    className="sm:col-span-2 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newItemDesc}
                    onChange={(e) => setNewItemDesc(e.target.value)}
                    placeholder="Descrição curta"
                    className="sm:col-span-3 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white"
                  />
                  <label className="sm:col-span-2 flex items-center justify-center gap-1 bg-gray-800 hover:bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-xs text-cyan-200 font-semibold cursor-pointer">
                    {uploadingPhotoFor === '__new__'
                      ? 'Carregando...'
                      : newItemImageUrl
                        ? 'Foto OK'
                        : '+ Foto'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleUploadNewItemPhoto(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddCatalogItem}
                    className="sm:col-span-1 bg-cyan-700 hover:bg-cyan-600 text-white rounded px-2 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
                {newItemImageUrl && (
                  <div className="flex items-center gap-2 text-[11px] text-emerald-300 bg-gray-800/80 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
                    <img
                      src={newItemImageUrl}
                      alt="Prévia do novo produto"
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded object-cover border border-gray-600"
                    />
                    <span className="flex-1 truncate">Foto pronta para exibir no catálogo e no carrinho de pedidos.</span>
                    <button
                      type="button"
                      onClick={() => setNewItemImageUrl('')}
                      className="text-gray-400 hover:text-red-300 cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>Link público ativo (clientes podem abrir pelo WhatsApp/Redes Sociais sem login)</span>
              </label>

              <button
                type="submit"
                disabled={saving || (!editingId && avatars.length >= MAX_AVATARS_PER_USER)}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-700 disabled:text-gray-500 text-white transition-colors cursor-pointer"
              >
                {saving
                  ? 'Salvando...'
                  : editingId
                    ? 'Atualizar Avatar'
                    : `Salvar Avatar (${avatars.length}/${MAX_AVATARS_PER_USER})`}
              </button>
            </div>
          </form>

          {/* Saved Shareable Avatars List */}
          <div className="space-y-2.5">
            {avatars.length === 0 && !loading ? (
              <div className="rounded-xl bg-gray-800/40 border border-gray-700/70 p-5 text-center text-xs text-gray-400">
                Você ainda não criou nenhum avatar compartilhável. Configure a modalidade acima e clique em <strong>Salvar Avatar</strong> para gerar links de WhatsApp e Redes Sociais!
              </div>
            ) : (
              avatars.map((av) => {
                const preset = getModalityPreset(av.modality);
                const socialShareUrl = buildShareUrl(av.id, 'social');
                const socialCaption = `Conheça ${av.name}, atendente virtual interativo da ${av.businessName}! Fale por voz, veja nosso catálogo com fotos e faça seu pedido agora: ${socialShareUrl}`;

                return (
                  <div
                    key={av.id}
                    className="rounded-xl bg-gray-800/70 border border-gray-700 p-3.5 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{av.name}</span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-500/40">
                            {preset.shortLabel}
                          </span>
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${av.isPublic ? 'bg-emerald-500/20 text-emerald-300' : 'bg-gray-700 text-gray-300'}`}>
                            {av.isPublic ? 'Link Público' : 'Privado'}
                          </span>
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">
                          {av.businessName} · {av.catalogItems?.length ?? 0} itens no catálogo
                          {(av.catalogItems?.filter((i) => Boolean(i.imageUrl)).length ?? 0) > 0
                            ? ` (${av.catalogItems.filter((i) => Boolean(i.imageUrl)).length} com foto)`
                            : ''}
                          {av.avatarConfig?.companyLogoDataUrl || av.avatarConfig?.companyLogoText
                            ? ' · Logo na roupa ativo'
                            : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onApplySharedAvatar(av)}
                          className="px-2.5 py-1 rounded-lg bg-gray-700 hover:bg-gray-600 text-xs text-white cursor-pointer"
                        >
                          Usar no Palco
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenClientPreview(av)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          Ver como Cliente
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditAvatar(av)}
                          className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs text-cyan-200 cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAvatar(av.id)}
                          className="px-2 py-1 rounded-lg bg-red-950/60 hover:bg-red-900 text-xs text-red-300 cursor-pointer"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>

                    {/* WhatsApp & Social Sharing Bar */}
                    <div className="space-y-1.5 pt-2 border-t border-gray-700/70">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={buildWhatsAppShareHref(av)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                        >
                          Compartilhar no WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`link-${av.id}`, socialShareUrl)}
                          className="px-3 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-700 border border-gray-600 text-xs text-cyan-200 font-semibold cursor-pointer"
                        >
                          {copiedId === `link-${av.id}` ? 'Link Copiado!' : 'Copiar Link p/ Redes Sociais'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`social-${av.id}`, socialCaption)}
                          className="px-3 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/40 text-xs text-purple-200 font-semibold cursor-pointer"
                        >
                          {copiedId === `social-${av.id}` ? 'Texto Copiado!' : 'Copiar Post p/ Redes Sociais'}
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-400">
                        Quando o cliente acessa pelo link das redes sociais, o avatar pede automaticamente o WhatsApp dele para disparar o link e os dados do pedido.
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* Client Leads & AI Key Points Viewer */
        <div className="space-y-3">
          {leads.length === 0 && !loading ? (
            <div className="rounded-xl bg-gray-800/40 border border-gray-700/70 p-6 text-center text-xs text-gray-400">
              Nenhum lead captado ainda. Compartilhe o link de um dos seus avatares no WhatsApp ou redes sociais — quando o cliente conversar e finalizar, os dados e <strong>Key Points</strong> gerados pela IA aparecerão aqui!
            </div>
          ) : (
            leads.map((lead) => {
              const digits = (lead.clientContact || '').replace(/\D/g, '');
              const waFollowUp = digits.length >= 10
                ? `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}?text=${encodeURIComponent(
                    `Olá ${lead.clientName}! Vi o resumo do seu atendimento com ${lead.avatarName} (${lead.clientIntent}). Vamos dar continuidade?`
                  )}`
                : null;

              return (
                <div
                  key={lead.id}
                  className="rounded-xl bg-gray-800/75 border border-gray-700 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{lead.clientName}</span>
                        <span className="text-[11px] font-mono text-cyan-300">
                          {lead.clientContact || 'Sem contato informado'}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        Avatar: <strong className="text-gray-200">{lead.avatarName}</strong> · Intenção:{' '}
                        <strong className="text-emerald-300">{lead.clientIntent}</strong> · Ticket est.:{' '}
                        <strong className="text-amber-300">{lead.estimatedTicket}</strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {waFollowUp && (
                        <a
                          href={waFollowUp}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                        >
                          Chamar no WhatsApp
                        </a>
                      )}
                      <select
                        value={lead.status}
                        onChange={(e) =>
                          handleLeadStatusChange(lead.id, e.target.value as 'new' | 'contacted' | 'closed')
                        }
                        aria-label="Status do lead"
                        className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-[11px] text-gray-200"
                      >
                        <option value="new">Novo</option>
                        <option value="contacted">Contatado</option>
                        <option value="closed">Fechado</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-xs text-gray-200 bg-gray-900/60 rounded-lg p-2.5 border border-gray-800">
                    {lead.summary}
                  </p>

                  {lead.keyPoints?.length > 0 && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wider font-bold text-cyan-300 mb-1">
                        Key Points Extraídos pela IA
                      </div>
                      <ul className="space-y-1 text-xs text-gray-300">
                        {lead.keyPoints.map((kp, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-emerald-400 font-bold">•</span>
                            <span>{kp}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {lead.selectedItems?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {lead.selectedItems.map((item, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-700/50 text-cyan-200"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

export default MyAvatarsLeadsTab;
