import React, { useState, useRef } from 'react';
import { ApiUsageMetadata, StudyMaterial } from '../types';
import { UsageCategory } from '../utils/saasPlans';

interface StudyPanelProps {
  isOpen: boolean;
  onClose: () => void;
  materials: StudyMaterial[];
  onAddMaterial: (material: StudyMaterial) => void;
  onToggleMaterial: (id: string) => void;
  onDeleteMaterial: (id: string) => void;
  onStudyPrompt: (prompt: string, materialId?: string) => void;
  isLiveActive: boolean;
  liveResearchQuery: string | null;
  avatarName: string;
  onUsageRecorded?: (
    category: UsageCategory,
    endpoint: string,
    usage?: ApiUsageMetadata
  ) => void;
}

type InputTab = 'topic' | 'link' | 'file';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const BINARY_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'pdf': return 'application/pdf';
    case 'png': return 'image/png';
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'webp': return 'image/webp';
    case 'md':
    case 'markdown': return 'text/markdown';
    case 'csv': return 'text/csv';
    case 'json': return 'application/json';
    case 'html':
    case 'htm': return 'text/html';
    case 'xml': return 'text/xml';
    case 'js': return 'text/javascript';
    case 'ts': return 'text/typescript';
    case 'py': return 'text/x-python';
    default: return 'text/plain';
  }
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de texto.'));
    reader.readAsText(file);
  });
}

const StudyPanel: React.FC<StudyPanelProps> = ({
  isOpen,
  onClose,
  materials,
  onAddMaterial,
  onToggleMaterial,
  onDeleteMaterial,
  onStudyPrompt,
  isLiveActive,
  liveResearchQuery,
  avatarName,
  onUsageRecorded,
}) => {
  const [activeTab, setActiveTab] = useState<InputTab>('topic');
  const [topicInput, setTopicInput] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [focusInput, setFocusInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const activeCount = materials.filter((m) => m.active).length;

  const handleSearchTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = topicInput.trim();
    if (!trimmed || isLoading) return;

    setError('');
    setIsLoading(true);
    setLoadingMessage(`Pesquisando fontes relevantes sobre "${trimmed}"...`);
    try {
      const response = await fetch('/api/study/topic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: trimmed, focus: focusInput.trim() || undefined }),
      });
      const data = await response.json();
      if (!response.ok || !data.material) {
        throw new Error(data.error || 'Erro ao pesquisar o assunto.');
      }
      onAddMaterial(data.material as StudyMaterial);
      onUsageRecorded?.('study_topic', '/api/study/topic', data.usage as ApiUsageMetadata | undefined);
      setExpandedId((data.material as StudyMaterial).id);
      setTopicInput('');
      setFocusInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao pesquisar fontes na internet.');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const handleAnalyzeLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkInput.trim();
    if (!trimmed || isLoading) return;

    setError('');
    setIsLoading(true);
    setLoadingMessage('Lendo e resumindo o conteúdo do link...');
    try {
      const response = await fetch('/api/study/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, focus: focusInput.trim() || undefined }),
      });
      const data = await response.json();
      if (!response.ok || !data.material) {
        throw new Error(data.error || 'Erro ao analisar o link.');
      }
      onAddMaterial(data.material as StudyMaterial);
      onUsageRecorded?.('study_link', '/api/study/link', data.usage as ApiUsageMetadata | undefined);
      setExpandedId((data.material as StudyMaterial).id);
      setLinkInput('');
      setFocusInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar o link.');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const handleFileSelect = (file: File | null) => {
    setError('');
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Arquivo muito grande. Selecione um arquivo de até 10 MB.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleAnalyzeFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || isLoading) return;

    setError('');
    setIsLoading(true);
    setLoadingMessage(`Analisando "${selectedFile.name}"...`);

    try {
      const mimeType = inferMimeType(selectedFile);
      let payload: Record<string, string | undefined> = {
        fileName: selectedFile.name,
        mimeType,
        focus: focusInput.trim() || undefined,
      };

      if (BINARY_MIMES.has(mimeType)) {
        payload.base64Data = await readFileAsBase64(selectedFile);
      } else {
        payload.textContent = await readFileAsText(selectedFile);
      }

      const response = await fetch('/api/study/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok || !data.material) {
        throw new Error(data.error || 'Erro ao analisar o arquivo.');
      }

      onAddMaterial(data.material as StudyMaterial);
      onUsageRecorded?.('study_file', '/api/study/file', data.usage as ApiUsageMetadata | undefined);
      setExpandedId((data.material as StudyMaterial).id);
      setSelectedFile(null);
      setFocusInput('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar o arquivo.');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const getTypeLabel = (type: StudyMaterial['type']) => {
    switch (type) {
      case 'topic': return 'Pesquisa Web';
      case 'link': return 'Link';
      case 'file': return 'Arquivo';
    }
  };

  return (
    <aside
      aria-label="Painel de Estudos"
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[440px] lg:static lg:z-20 lg:w-[430px] lg:shrink-0 h-full bg-gray-950/95 lg:bg-gray-950/80 border-l border-gray-800 flex flex-col text-white shadow-2xl"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-orbitron tracking-wider text-cyan-400 uppercase">
              Modo Estudo
            </h2>
            {activeCount > 0 && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                {activeCount} {activeCount === 1 ? 'ativo' : 'ativos'}
              </span>
            )}
          </div>
          <p className="text-xs text-gray-400 mt-0.5">
            Envie arquivo, link ou assunto para estudar com {avatarName}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
          aria-label="Fechar painel de estudos"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Input Tabs */}
      <div className="px-4 pt-3 pb-3 border-b border-gray-800/80 space-y-3">
        <div className="grid grid-cols-3 gap-1.5 bg-gray-900 p-1 rounded-lg border border-gray-800">
          <button
            type="button"
            onClick={() => { setActiveTab('topic'); setError(''); }}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'topic'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            Assunto
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('link'); setError(''); }}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'link'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            Link
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('file'); setError(''); }}
            className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'file'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            Arquivo
          </button>
        </div>

        {/* Tab Forms */}
        {activeTab === 'topic' && (
          <form onSubmit={handleSearchTopic} className="space-y-2">
            <input
              type="text"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder="Ex.: Revolução Francesa, Fotossíntese, React..."
              disabled={isLoading}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
            />
            <input
              type="text"
              value={focusInput}
              onChange={(e) => setFocusInput(e.target.value)}
              placeholder="Foco opcional (ex.: nível iniciante, cairá na prova)"
              disabled={isLoading}
              className="w-full bg-gray-900 border border-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={!topicInput.trim() || isLoading}
              className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-800 disabled:text-gray-500 text-white font-semibold py-2 px-3 rounded-lg text-xs transition-colors flex items-center justify-center gap-2"
            >
              {isLoading ? 'Pesquisando fontes na internet...' : 'Pesquisar fontes e montar estudo'}
            </button>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Dica: com a voz ativa, basta dizer <span className="text-cyan-300">&ldquo;Quero estudar sobre...&rdquo;</span> que {avatarName} busca fontes relevantes na internet automaticamente.
            </p>
          </form>
        )}

        {activeTab === 'link' && (
          <form onSubmit={handleAnalyzeLink} className="space-y-2">
            <input
              type="url"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://pt.wikipedia.org/wiki/..."
              disabled={isLoading}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
            />
            <input
              type="text"
              value={focusInput}
              onChange={(e) => setFocusInput(e.target.value)}
              placeholder="Foco opcional (ex.: destacar fórmulas ou datas)"
              disabled={isLoading}
              className="w-full bg-gray-900 border border-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={!linkInput.trim() || isLoading}
              className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-800 disabled:text-gray-500 text-white font-semibold py-2 px-3 rounded-lg text-xs transition-colors"
            >
              {isLoading ? 'Analisando página...' : 'Carregar link para estudar'}
            </button>
          </form>
        )}

        {activeTab === 'file' && (
          <form onSubmit={handleAnalyzeFile} className="space-y-2">
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                handleFileSelect(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-cyan-400 bg-cyan-950/30'
                  : 'border-gray-700 hover:border-cyan-500/70 bg-gray-900/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,.markdown,.csv,.json,.html,.xml,.js,.ts,.py,.png,.jpg,.jpeg,.webp"
                onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              {selectedFile ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-cyan-300 truncate">{selectedFile.name}</p>
                  <p className="text-[11px] text-gray-400">
                    {(selectedFile.size / 1024).toFixed(1)} KB — clique para trocar
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs text-gray-200 font-medium">
                    Clique ou arraste um arquivo aqui
                  </p>
                  <p className="text-[11px] text-gray-400">
                    PDF, TXT, Markdown, CSV, código ou imagem de anotações (até 10 MB)
                  </p>
                </div>
              )}
            </div>
            <input
              type="text"
              value={focusInput}
              onChange={(e) => setFocusInput(e.target.value)}
              placeholder="Foco opcional (ex.: criar perguntas de prova)"
              disabled={isLoading}
              className="w-full bg-gray-900 border border-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={!selectedFile || isLoading}
              className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-800 disabled:text-gray-500 text-white font-semibold py-2 px-3 rounded-lg text-xs transition-colors"
            >
              {isLoading ? 'Analisando arquivo...' : 'Enviar arquivo para o avatar'}
            </button>
          </form>
        )}

        {(isLoading && loadingMessage) && (
          <div className="flex items-center gap-2 text-xs text-cyan-300 bg-cyan-950/40 border border-cyan-800/50 rounded-lg px-3 py-2">
            <span className="inline-block w-3.5 h-3.5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{loadingMessage}</span>
          </div>
        )}

        {liveResearchQuery && (
          <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-3 py-2">
            <span className="inline-block w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{avatarName} está pesquisando na internet: &ldquo;{liveResearchQuery}&rdquo;...</span>
          </div>
        )}

        {error && (
          <div className="text-xs text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
      </div>

      {/* Materials List */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {materials.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <div className="w-11 h-11 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-center text-cyan-400 mb-3">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            </div>
            <p className="text-sm font-medium text-gray-200">Nenhum material carregado ainda</p>
            <p className="text-xs text-gray-400 mt-1 max-w-[280px] leading-relaxed">
              Pesquise um assunto acima, cole um link, envie um PDF/imagem ou simplesmente peça por voz para {avatarName} buscar fontes sobre o tema.
            </p>
          </div>
        ) : (
          materials.map((material) => {
            const isExpanded = expandedId === material.id || materials.length === 1;
            return (
              <div
                key={material.id}
                className={`rounded-xl border transition-colors ${
                  material.active
                    ? 'bg-gray-900/90 border-cyan-500/40'
                    : 'bg-gray-900/40 border-gray-800 opacity-80'
                }`}
              >
                <div className="p-3 flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expandedId === material.id ? null : material.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-gray-800 text-cyan-300">
                        {getTypeLabel(material.type)}
                      </span>
                      {material.sources.length > 0 && (
                        <span className="text-[10px] text-gray-400">
                          {material.sources.length} {material.sources.length === 1 ? 'fonte' : 'fontes'}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-white leading-snug break-words">
                      {material.title}
                    </h3>
                    <p className="text-[11px] text-gray-400 truncate mt-0.5">
                      {material.queryOrOrigin}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleMaterial(material.id)}
                      title={material.active ? 'Desativar na conversa' : 'Ativar na conversa'}
                      className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                        material.active
                          ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {material.active ? 'Ativo' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMaterial(material.id)}
                      title="Remover material"
                      aria-label="Remover material"
                      className="p-1.5 rounded-md text-gray-500 hover:text-red-400 hover:bg-gray-800 transition-colors"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-3 pb-3 pt-1 border-t border-gray-800/80 space-y-3">
                    {/* Quick Study Actions */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onStudyPrompt(
                            `Explique de forma clara e didática o material "${material.title}", começando pelos conceitos mais importantes.`,
                            material.id
                          )
                        }
                        className="bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 text-[11px] font-medium py-1.5 px-2 rounded-lg transition-colors"
                      >
                        Explicar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStudyPrompt(
                            `Vamos fazer um quiz sobre "${material.title}". Me faça uma pergunta de cada vez e avalie minha resposta antes de passar para a próxima.`,
                            material.id
                          )
                        }
                        className="bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium py-1.5 px-2 rounded-lg transition-colors"
                      >
                        Fazer Quiz
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStudyPrompt(
                            `Faça um resumo objetivo dos pontos principais de "${material.title}" em voz natural.`,
                            material.id
                          )
                        }
                        className="bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-[11px] font-medium py-1.5 px-2 rounded-lg transition-colors"
                      >
                        Resumir
                      </button>
                    </div>

                    {!isLiveActive && (
                      <p className="text-[11px] text-cyan-300/80">
                        Clique em qualquer ação acima para iniciar a aula por voz com {avatarName}.
                      </p>
                    )}

                    {/* Summary */}
                    {material.summary && (
                      <div>
                        <h4 className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1">
                          Resumo
                        </h4>
                        <p className="text-xs text-gray-200 leading-relaxed whitespace-pre-line">
                          {material.summary}
                        </p>
                      </div>
                    )}

                    {/* Key Points */}
                    {material.keyPoints.length > 0 && (
                      <div>
                        <h4 className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1">
                          Pontos-chave
                        </h4>
                        <ul className="space-y-1">
                          {material.keyPoints.map((point, idx) => (
                            <li key={idx} className="text-xs text-gray-300 flex items-start gap-1.5 leading-snug">
                              <span className="text-cyan-400 mt-0.5">•</span>
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Quiz Questions */}
                    {material.quizQuestions.length > 0 && (
                      <div>
                        <h4 className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1">
                          Perguntas sugeridas (clique para perguntar)
                        </h4>
                        <div className="space-y-1">
                          {material.quizQuestions.map((q, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                onStudyPrompt(
                                  `Sobre "${material.title}", me ajude a responder e entender esta pergunta: ${q}`,
                                  material.id
                                )
                              }
                              className="w-full text-left text-xs text-gray-300 hover:text-cyan-200 bg-gray-950/60 hover:bg-gray-800/80 border border-gray-800 rounded-lg px-2.5 py-1.5 transition-colors"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Relevant Web Sources */}
                    {material.sources.length > 0 && (
                      <div>
                        <h4 className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1">
                          Fontes relevantes na internet
                        </h4>
                        <div className="space-y-1">
                          {material.sources
                            .filter((src) => isSafeExternalUrl(src.url))
                            .map((src, idx) => (
                              <a
                                key={idx}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 text-xs text-cyan-300 hover:text-cyan-200 bg-gray-950/70 hover:bg-gray-800/80 border border-gray-800 rounded-lg px-2.5 py-1.5 transition-colors"
                              >
                                <span className="truncate">{src.title}</span>
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 shrink-0 opacity-75" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                </svg>
                              </a>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

export default StudyPanel;
