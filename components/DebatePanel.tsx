import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TalkShowConfig, TalkShowTurn } from '../types';

interface DebatePanelProps {
  topic: string;
  hostName: string;
  hostTopic: string;
  guestName: string;
  guestTopic: string;
  activeSpeaker: 'host' | 'guest' | null;
  isRunning: boolean;
  isLoadingTurn: boolean;
  turns: TalkShowTurn[];
  topicTurnsCount: number;
  turnsPerTopic: number;
  persuasionLevel: number;
  originalityLevel: number;
  polemicLevel: number;
  unpredictabilityLevel: number;
  onUpdateTalkShow?: (patch: Partial<TalkShowConfig>) => void;
  onStartIntenseDebate: () => void;
  onToggleDebate: () => void;
  onNextTurn: () => void;
  onClose: () => void;
}

const INTENSITY_PRESETS = [
  { id: 'leve', label: 'Leve', persuasionLevel: 25, polemicLevel: 20, unpredictabilityLevel: 30, originalityLevel: 45 },
  { id: 'firme', label: 'Firme', persuasionLevel: 55, polemicLevel: 45, unpredictabilityLevel: 55, originalityLevel: 70 },
  { id: 'intenso', label: 'Intenso', persuasionLevel: 80, polemicLevel: 70, unpredictabilityLevel: 72, originalityLevel: 85 },
  { id: 'fogo', label: 'Fogo Cruzado', persuasionLevel: 100, polemicLevel: 90, unpredictabilityLevel: 85, originalityLevel: 95 },
] as const;

function getPersuasionTierLabel(level: number): string {
  if (level <= 25) return 'Troca Solta';
  if (level <= 55) return 'Argumento Firme';
  if (level <= 80) return 'Tentando Convencer';
  return 'Persuasão Máxima';
}

function getOriginalityTierLabel(level: number): string {
  if (level <= 25) return 'Clássico';
  if (level <= 55) return 'Criativo';
  if (level <= 80) return 'Fora do Clichê';
  return 'Zero Clichê';
}

const DebatePanel: React.FC<DebatePanelProps> = ({
  topic,
  hostName,
  hostTopic,
  guestName,
  guestTopic,
  activeSpeaker,
  isRunning,
  isLoadingTurn,
  turns,
  topicTurnsCount,
  turnsPerTopic,
  persuasionLevel,
  originalityLevel,
  polemicLevel,
  unpredictabilityLevel,
  onUpdateTalkShow,
  onStartIntenseDebate,
  onToggleDebate,
  onNextTurn,
  onClose,
}) => {
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const [isEditingAngles, setIsEditingAngles] = useState(false);
  const [draftHostTopic, setDraftHostTopic] = useState(hostTopic);
  const [draftGuestTopic, setDraftGuestTopic] = useState(guestTopic);

  useEffect(() => {
    setDraftHostTopic(hostTopic);
  }, [hostTopic]);

  useEffect(() => {
    setDraftGuestTopic(guestTopic);
  }, [guestTopic]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length]);

  const counts = useMemo(() => {
    let host = 0;
    let guest = 0;
    for (const t of turns) {
      if (t.speaker === 'host') host += 1;
      else if (t.speaker === 'guest') guest += 1;
    }
    return { host, guest };
  }, [turns]);

  const activePresetId = useMemo(() => {
    for (const p of INTENSITY_PRESETS) {
      if (
        Math.abs(persuasionLevel - p.persuasionLevel) <= 5 &&
        Math.abs(polemicLevel - p.polemicLevel) <= 10
      ) {
        return p.id;
      }
    }
    return null;
  }, [persuasionLevel, polemicLevel]);

  const handleSaveAngles = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateTalkShow) return;
    onUpdateTalkShow({
      hostTopic: draftHostTopic.trim() || hostTopic,
      guestTopic: draftGuestTopic.trim() || guestTopic,
    });
    setIsEditingAngles(false);
  };

  const handleSwapAngles = () => {
    if (!onUpdateTalkShow) return;
    onUpdateTalkShow({
      hostTopic: guestTopic,
      guestTopic: hostTopic,
    });
  };

  const persuasionTier = getPersuasionTierLabel(persuasionLevel);
  const originalityTier = getOriginalityTierLabel(originalityLevel);
  const clampedCount = Math.min(topicTurnsCount, turnsPerTopic);
  const progressPct = Math.max(0, Math.min(100, Math.round((clampedCount / Math.max(1, turnsPerTopic)) * 100)));

  return (
    <aside
      aria-label="Painel de Debate"
      className="flex flex-col h-full w-full lg:w-[340px] xl:w-[376px] shrink-0 bg-slate-950/96 border-l border-white/10 text-slate-100 overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-white truncate">
            Painel de Debate
          </h2>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums mt-0.5">
            <span>{persuasionTier}</span>
            <span aria-hidden="true">·</span>
            <span>{clampedCount}/{turnsPerTopic} falas</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-white/10 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          title="Fechar painel de debate"
        >
          Fechar
        </button>
      </div>

      {/* Topic & Opposing Reporters Comparison */}
      <div className="px-4 py-3 border-b border-white/10 shrink-0 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">Pauta em disputa</div>
            <p className="text-xs font-medium text-slate-100 leading-snug line-clamp-2 mt-0.5">
              {topic}
            </p>
          </div>
          {onUpdateTalkShow && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleSwapAngles}
                className="px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-white/10 whitespace-nowrap cursor-pointer transition-colors"
                title="Inverter os argumentos entre os dois repórteres"
              >
                Inverter
              </button>
              <button
                type="button"
                onClick={() => setIsEditingAngles((v) => !v)}
                className="px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-white/10 whitespace-nowrap cursor-pointer transition-colors"
              >
                {isEditingAngles ? 'Cancelar' : 'Editar'}
              </button>
            </div>
          )}
        </div>

        {/* Progress hairline for current topic */}
        <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-400 transition-transform duration-300 origin-left"
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>

        {isEditingAngles && onUpdateTalkShow ? (
          <form onSubmit={handleSaveAngles} className="space-y-2 pt-1">
            <div>
              <label className="block text-[11px] font-medium text-cyan-300 mb-1">
                Posição de {hostName}
              </label>
              <input
                type="text"
                value={draftHostTopic}
                onChange={(e) => setDraftHostTopic(e.target.value)}
                maxLength={180}
                className="w-full bg-slate-900 border border-white/15 focus:border-cyan-400 rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-amber-300 mb-1">
                Posição de {guestName}
              </label>
              <input
                type="text"
                value={draftGuestTopic}
                onChange={(e) => setDraftGuestTopic(e.target.value)}
                maxLength={180}
                className="w-full bg-slate-900 border border-white/15 focus:border-amber-400 rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 rounded-md text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer transition-colors"
            >
              Aplicar posições
            </button>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-3 pt-0.5">
            <div
              className={`rounded-lg p-2.5 border transition-colors ${
                activeSpeaker === 'host'
                  ? 'bg-cyan-950/40 border-cyan-400/50'
                  : 'bg-slate-900/70 border-white/8'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="font-semibold text-cyan-300 truncate">{hostName}</span>
                <span className="text-slate-400 tabular-nums shrink-0">
                  {activeSpeaker === 'host' ? 'Falando' : `${counts.host}f`}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug line-clamp-2 mt-1">
                {hostTopic}
              </p>
            </div>

            <div
              className={`rounded-lg p-2.5 border transition-colors ${
                activeSpeaker === 'guest'
                  ? 'bg-amber-950/40 border-amber-400/50'
                  : 'bg-slate-900/70 border-white/8'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="font-semibold text-amber-300 truncate">{guestName}</span>
                <span className="text-slate-400 tabular-nums shrink-0">
                  {activeSpeaker === 'guest' ? 'Falando' : `${counts.guest}f`}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug line-clamp-2 mt-1">
                {guestTopic}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Argument Intensity & Debate Rulers */}
      {onUpdateTalkShow && (
        <div className="px-4 py-3 border-b border-white/10 shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Régua de Argumentos
            </span>
            <span className="text-[11px] text-rose-300 font-semibold tabular-nums">
              {persuasionLevel}%
            </span>
          </div>

          {/* Segmented Intensity Presets */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-900 rounded-lg border border-white/8">
            {INTENSITY_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onUpdateTalkShow({
                      persuasionLevel: preset.persuasionLevel,
                      polemicLevel: preset.polemicLevel,
                      unpredictabilityLevel: preset.unpredictabilityLevel,
                      originalityLevel: preset.originalityLevel,
                    })
                  }
                  className={`py-1 px-1.5 rounded-md text-[11px] font-medium whitespace-nowrap truncate transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-rose-500 text-white'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Primary Ruler: Persuasão / Intensidade de Argumentos */}
          <div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={persuasionLevel}
              onChange={(e) => onUpdateTalkShow({ persuasionLevel: Number(e.target.value) })}
              className="w-full accent-rose-500 cursor-pointer"
              aria-label="Intensidade de argumentos para convencer o colega"
            />
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>Troca Solta</span>
              <span>Firme</span>
              <span>Convencer na Marra</span>
            </div>
          </div>

          {/* Originality Index Ruler (Fora do Clichê) */}
          <div className="pt-1 border-t border-white/8">
            <div className="flex items-center justify-between text-[11px] mb-0.5">
              <span className="font-medium text-slate-200">Originalidade (Fora do Clichê)</span>
              <span className="text-violet-300 font-semibold tabular-nums">
                {originalityTier} · {originalityLevel}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={originalityLevel}
              onChange={(e) => onUpdateTalkShow({ originalityLevel: Number(e.target.value) })}
              className="w-full accent-violet-400 cursor-pointer"
              aria-label="Índice de originalidade fora do clichê"
            />
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>Clássico</span>
              <span>Criativo</span>
              <span>Zero Clichê</span>
            </div>
          </div>

          {/* Secondary Compact Rulers: Polêmica & Falas por Assunto */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <span className="text-slate-300">Polêmica</span>
                <span className="text-amber-300 font-semibold tabular-nums">{polemicLevel}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={polemicLevel}
                onChange={(e) => onUpdateTalkShow({ polemicLevel: Number(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
                aria-label="Nível de polêmica e deboche"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <span className="text-slate-300">Falas/Pauta</span>
                <span className="text-emerald-300 font-semibold tabular-nums">
                  {turnsPerTopic} ({Math.floor(turnsPerTopic / 2)}x2)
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
            </div>
          </div>
        </div>
      )}

      {/* Live Argument Exchange Feed */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="px-4 py-2 border-b border-white/8 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span className="font-medium text-slate-300">Fio de Argumentos</span>
          <span className="tabular-nums">
            {isLoadingTurn ? 'Preparando réplica...' : `${turns.length} registros`}
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 divide-y divide-white/8">
          {turns.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-slate-400 leading-relaxed">
                Ajuste a régua de argumentos acima e inicie o confronto ao vivo entre {hostName} e {guestName}.
              </p>
              <button
                type="button"
                onClick={onStartIntenseDebate}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white cursor-pointer transition-colors"
              >
                Iniciar Debate Intenso
              </button>
            </div>
          ) : (
            turns.map((turn, idx) => {
              const isHost = turn.speaker === 'host';
              const isUser = turn.speaker === 'user';
              return (
                <div key={turn.id || `${idx}-${turn.timestamp}`} className="py-2.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span
                        className={`font-semibold shrink-0 ${
                          isHost
                            ? 'text-cyan-300'
                            : isUser
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {turn.speakerName}
                      </span>
                      {turn.summaryPoint && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-400 truncate">{turn.summaryPoint}</span>
                        </>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                      #{idx + 1}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">{turn.text}</p>
                </div>
              );
            })
          )}
          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Footer Action Strip */}
      <div className="px-4 py-2.5 border-t border-white/10 flex items-center gap-2 shrink-0 bg-slate-950">
        <button
          type="button"
          onClick={onToggleDebate}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            isRunning
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
          }`}
        >
          {isRunning ? 'Pausar Debate' : turns.length > 0 ? 'Continuar Debate' : 'Iniciar Debate'}
        </button>
        <button
          type="button"
          onClick={onNextTurn}
          disabled={isLoadingTurn || Boolean(activeSpeaker)}
          className="py-1.5 px-3 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-slate-200 border border-white/10 transition-colors cursor-pointer whitespace-nowrap"
        >
          Réplica
        </button>
      </div>
    </aside>
  );
};

export default React.memo(DebatePanel);
