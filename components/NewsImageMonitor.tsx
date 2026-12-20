import React, { useEffect, useState } from 'react';
import { NewsImageItem } from '../types';

interface NewsImageMonitorProps {
  images: NewsImageItem[];
  isLoading: boolean;
  topicTitle: string;
  accent?: 'amber' | 'sky' | 'emerald';
  onRefresh?: () => void;
  onDisable?: () => void;
  className?: string;
}

/**
 * Sleek broadcast studio TV monitor ("Telão / OTS") displaying strictly contextual news images
 * matching the current agenda topic without obstructing any avatar's face or body.
 */
const NewsImageMonitor: React.FC<NewsImageMonitorProps> = ({
  images,
  isLoading,
  topicTitle,
  accent = 'amber',
  onRefresh,
  onDisable,
  className = '',
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const validImages = images.filter((img) => !failedUrls[img.displayUrl]);

  useEffect(() => {
    setActiveIndex(0);
    setFailedUrls({});
  }, [images]);

  useEffect(() => {
    if (validImages.length <= 1) return;
    const id = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % validImages.length);
    }, 6500);
    return () => clearInterval(id);
  }, [validImages.length]);

  const current = validImages.length > 0 ? validImages[activeIndex % validImages.length] : null;

  const accentBorder =
    accent === 'emerald'
      ? 'border-emerald-400/50'
      : accent === 'sky'
        ? 'border-sky-400/50'
        : 'border-amber-400/50';
  const accentText =
    accent === 'emerald'
      ? 'text-emerald-300'
      : accent === 'sky'
        ? 'text-sky-300'
        : 'text-amber-300';

  if (!isLoading && !current) {
    return null;
  }

  return (
    <div
      className={`pointer-events-auto rounded-xl overflow-hidden bg-slate-950/90 border ${accentBorder} shadow-[0_14px_34px_rgba(0,0,0,0.68)] backdrop-blur-md ${className}`}
    >
      {/* Monitor Top Bezel Header */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-1 bg-slate-900/95 border-b border-white/10">
        <span className={`text-[10px] font-orbitron uppercase tracking-wider font-bold truncate ${accentText}`}>
          Na Pauta · Imagens
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {validImages.length > 1 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((prev) => (prev - 1 + validImages.length) % validImages.length)
                }
                className="px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                aria-label="Imagem anterior da pauta"
              >
                ‹
              </button>
              <span className="text-[10px] font-mono tabular-nums text-slate-400">
                {(activeIndex % validImages.length) + 1}/{validImages.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % validImages.length)}
                className="px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                aria-label="Próxima imagem da pauta"
              >
                ›
              </button>
            </>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded cursor-pointer"
              title="Buscar novas imagens desta pauta"
            >
              {isLoading ? '...' : 'Atualizar'}
            </button>
          )}
          {onDisable && (
            <button
              type="button"
              onClick={onDisable}
              className="px-1.5 py-0.5 text-[10px] font-bold text-rose-200 hover:text-white bg-rose-950/90 hover:bg-rose-800 border border-rose-500/40 rounded cursor-pointer"
              title="Desligar imagens da pauta"
              aria-label="Desligar imagens da pauta"
            >
              Desligar
            </button>
          )}
        </div>
      </div>

      {/* Monitor Screen Content */}
      <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
        {isLoading && !current ? (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] text-slate-300 px-3 text-center">
            Buscando imagens da pauta...
          </div>
        ) : current ? (
          <>
            <img
              key={current.displayUrl}
              src={current.displayUrl}
              alt={current.title || topicTitle}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedUrls((prev) => ({
                  ...prev,
                  [current.displayUrl]: true,
                }))
              }
              className="w-full h-full object-cover object-center transition-opacity duration-500"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-transparent px-2.5 pt-5 pb-1.5">
              <div className="text-[10px] text-white font-medium leading-tight line-clamp-1">
                {current.title || topicTitle}
              </div>
              {current.source && (
                <div className="text-[9px] text-slate-300 truncate">{current.source}</div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};

export default React.memo(NewsImageMonitor);
