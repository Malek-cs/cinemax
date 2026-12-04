'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { DEFAULT_GATEWAYS, buildSources, hasArabicSubtitles } from '@/lib/servers';
import type { StreamSource } from '@/lib/servers';

interface EmbedPlayerProps {
  tmdbId: string;
  imdbId?: string;
  type: 'movie' | 'tv';
  season?: number;
  episode?: number;
  title?: string;
  /** Label of the next episode, e.g. "S1 · E2". When missing there is no next episode. */
  nextEpisodeLabel?: string | null;
  onNextEpisode?: () => void;
}

const NEXT_EPISODE_DELAY = 8; // seconds
const LOAD_TIMEOUT_MS = 8000;
const PREFERRED_SERVER_KEY = 'cinemax_preferred_server';

function readPreferredServer(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(PREFERRED_SERVER_KEY);
  } catch {
    return null;
  }
}

export default function EmbedPlayer({
  tmdbId,
  imdbId,
  type,
  season = 1,
  episode = 1,
  title,
  nextEpisodeLabel,
  onNextEpisode,
}: EmbedPlayerProps) {
  const { t } = useLanguage();

  const requestKey = `${type}:${tmdbId}:${season}:${episode}:${imdbId ?? ''}`;
  const [result, setResult] = useState<{ key: string; servers: StreamSource[] }>({ key: '', servers: [] });
  const loadingServers = result.key !== requestKey;
  const servers = loadingServers ? [] : result.servers;

  // السيرفر المفضل يبقى محفوظاً بين الحلقات (مثلاً سيرفر الترجمة العربية)
  const [preferredServer, setPreferredServer] = useState<string | null>(readPreferredServer);
  const sourceIdx = Math.max(0, servers.findIndex((s) => s.name === preferredServer));
  const embedUrl = servers[sourceIdx]?.url || '';

  const [reloadNonce, setReloadNonce] = useState(0);
  const frameKey = `${embedUrl}#${reloadNonce}`;
  const [loadedFrame, setLoadedFrame] = useState('');
  const loaded = loadedFrame === frameKey;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showNextOverlay, setShowNextOverlay] = useState(false);
  const [dismissedFor, setDismissedFor] = useState('');
  const [countdown, setCountdown] = useState(NEXT_EPISODE_DELAY);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // جلب السيرفرات لهذا الفيلم / هذه الحلقة
  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams({ tmdbId, type, season: String(season), episode: String(episode) });
    if (imdbId) params.set('imdbId', imdbId);
    const fallback = () => buildSources(DEFAULT_GATEWAYS, type, {
        tmdbId,
        imdbId,
        season,
        episode,
        origin: window.location.origin,
      });

    fetch(`/api/streams?${params}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { servers?: StreamSource[] } | null) => {
        if (ignore) return;
        const list = data?.servers?.length ? data.servers : fallback();
        setResult({ key: requestKey, servers: list });
      })
      .catch(() => {
        if (!ignore) setResult({ key: requestKey, servers: fallback() });
      });

    return () => {
      ignore = true;
    };
  }, [requestKey, tmdbId, imdbId, type, season, episode]);

  // إخفاء شاشة التحميل حتى لو لم يُرسل المشغل حدث onLoad
  useEffect(() => {
    if (!embedUrl) return;
    const timer = setTimeout(() => setLoadedFrame(frameKey), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [embedUrl, frameKey]);

  const toggleFullscreen = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const goToNextEpisode = useCallback(() => {
    setShowNextOverlay(false);
    onNextEpisode?.();
  }, [onNextEpisode]);

  // رسائل المشغل: إظهار بطاقة "الحلقة التالية" عند اقتراب النهاية
  useEffect(() => {
    if (type !== 'tv' || !nextEpisodeLabel || !onNextEpisode) return;

    const handleMessage = (event: MessageEvent) => {
      // تجاهل رسائل الصفحة نفسها (بعض المشغلات ترسل من إطار داخلي، لذلك لا نشترط إطار المشغل مباشرة)
      if (event.source === window) return;

      let msg = event.data;
      if (typeof msg === 'string') {
        try {
          msg = JSON.parse(msg);
        } catch {
          // رسالة نصية عادية
        }
      }

      const isEnded =
        msg === 'ended' ||
        msg?.event === 'ended' ||
        msg?.type === 'PLAYER_ENDED' ||
        msg?.status === 'ended' ||
        (msg?.event === 'timeupdate' &&
          msg?.currentTime > 0 &&
          msg?.duration > 0 &&
          msg.duration - msg.currentTime <= 15);

      if (isEnded && dismissedFor !== requestKey && !showNextOverlay) {
        setCountdown(NEXT_EPISODE_DELAY);
        setShowNextOverlay(true);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [type, nextEpisodeLabel, onNextEpisode, dismissedFor, requestKey, showNextOverlay]);

  // العد التنازلي ثم الانتقال تلقائياً
  useEffect(() => {
    if (!showNextOverlay) return;
    const startedAt = Date.now();
    const interval = setInterval(() => {
      const left = NEXT_EPISODE_DELAY - Math.floor((Date.now() - startedAt) / 1000);
      if (left <= 0) {
        clearInterval(interval);
        goToNextEpisode();
      } else {
        setCountdown(left);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [showNextOverlay, goToNextEpisode]);

  function selectServer(server: StreamSource) {
    setPreferredServer(server.name);
    setShowNextOverlay(false);
    try {
      localStorage.setItem(PREFERRED_SERVER_KEY, server.name);
    } catch {
      // التخزين غير متاح
    }
  }

  function dismissOverlay() {
    setShowNextOverlay(false);
    setDismissedFor(requestKey);
  }

  const overlayVisible = showNextOverlay && dismissedFor !== requestKey && Boolean(nextEpisodeLabel);

  return (
    <div className="space-y-2.5">
      {/* شريط السيرفرات */}
      <div className="flex items-center gap-2 flex-wrap min-h-[36px]">
        {loadingServers ? (
          <div className="text-xs text-gray-500 mx-1 animate-pulse">{t.loadingServers}</div>
        ) : (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-gray-500 text-xs mx-1 hidden sm:inline">{t.server}:</span>
            {servers.map((s, i) => {
              const arabic = hasArabicSubtitles(s.url);
              return (
                <button
                  key={`${i}-${s.url}`}
                  onClick={() => selectServer(s)}
                  title={s.name}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 max-w-[180px] ${
                    sourceIdx === i
                      ? 'bg-[#e63946] text-white shadow-md shadow-[#e63946]/30'
                      : 'bg-[#1a1a24] text-gray-400 hover:text-white hover:bg-[#252530]'
                  }`}
                >
                  <span>{i + 1}</span>
                  <span className="truncate font-semibold">{s.name}</span>
                  {arabic && (
                    <span
                      className={`text-[9px] px-1 py-px rounded border ${
                        sourceIdx === i ? 'border-white/50' : 'border-emerald-500/50 text-emerald-400'
                      }`}
                    >
                      CC
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <button
          onClick={() => {
            setShowNextOverlay(false);
            setReloadNonce((n) => n + 1);
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 border ms-auto bg-[#1a1a24] text-gray-400 border-white/10 hover:text-white hover:bg-[#252530]"
          title={t.refresh}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          <span>{t.refresh}</span>
        </button>
      </div>

      {/* شاشة الفيديو */}
      <div ref={wrapperRef} className="relative w-full aspect-video bg-black rounded-xl overflow-hidden shadow-2xl group/player">
        {(!loaded || loadingServers) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0d0d14] z-10 pointer-events-none">
            <div className="w-10 h-10 border-2 border-[#e63946] border-t-transparent rounded-full animate-spin" />
            <p className="text-gray-500 text-sm">{t.loadingPlayer}</p>
          </div>
        )}

        {embedUrl && (
          <iframe
            ref={iframeRef}
            key={frameKey}
            src={embedUrl}
            title={title ?? 'Video Player'}
            allowFullScreen
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            referrerPolicy="origin"
            className="absolute inset-0 w-full h-full border-0"
            onLoad={() => setLoadedFrame(frameKey)}
          />
        )}

        {/* بطاقة الحلقة التالية */}
        {overlayVisible && (
          <div className="absolute bottom-6 right-6 z-30 animate-in fade-in zoom-in-95 duration-300">
            <div className="bg-[#0e0e16]/95 backdrop-blur-md border border-white/20 p-4 rounded-2xl shadow-2xl shadow-black max-w-[280px] sm:max-w-[320px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold tracking-wider text-[#e63946] uppercase">
                  {t.nextEpisodeIn} {countdown}
                  {t.seconds}
                </span>
                <button onClick={dismissOverlay} className="text-gray-400 hover:text-white text-xs p-1" aria-label={t.stay}>
                  ✕
                </button>
              </div>

              <h4 className="text-white text-sm font-bold truncate mb-1">{title ?? ''}</h4>
              <p className="text-gray-400 text-xs mb-3">{nextEpisodeLabel}</p>

              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mb-3.5">
                <div
                  className="h-full bg-[#e63946] transition-all duration-1000 ease-linear"
                  style={{ width: `${((NEXT_EPISODE_DELAY - countdown) / NEXT_EPISODE_DELAY) * 100}%` }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={goToNextEpisode}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-[#e63946] hover:bg-[#c1121f] text-white text-xs font-bold rounded-xl transition-colors shadow-lg shadow-[#e63946]/40"
                >
                  <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>{t.playNow}</span>
                </button>
                <button
                  onClick={dismissOverlay}
                  className="py-2 px-3 bg-[#1a1a24] hover:bg-[#252535] text-gray-300 text-xs font-semibold rounded-xl transition-colors"
                >
                  {t.stay}
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          onClick={toggleFullscreen}
          aria-label={t.fullscreen}
          className="hidden md:block absolute bottom-3 right-3 z-20 p-2 rounded-lg bg-black/60 text-white opacity-0 group-hover/player:opacity-100 transition-opacity duration-200 hover:bg-black/80"
        >
          {isFullscreen ? (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 9V4.5M9 9H4.5M9 9 3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5M15 15l5.25 5.25" />
            </svg>
          ) : (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
            </svg>
          )}
        </button>
      </div>

      {!loadingServers && servers.length > 1 && (
        <p className="text-[11px] text-gray-600 px-1">{t.serverHint}</p>
      )}
    </div>
  );
}
