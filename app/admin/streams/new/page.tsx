'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_GATEWAYS,
  buildSources,
  buildStreamUrl,
  effectiveGateways,
  isSafeHttpUrl,
  isValidPattern,
  missingPlaceholders,
  patternHasArabicSubtitles,
} from '@/lib/servers';
import type { GatewayPattern, StreamSource } from '@/lib/servers';
import type { AdminMediaItem } from '@/lib/types';

type Mode = 'all' | 'title';
type MediaType = 'movie' | 'tv';

interface SavedGateway extends GatewayPattern {
  id: string;
  isActive: boolean;
}

interface Override {
  id: string;
  serverName: string;
  customUrl: string;
  season: number | null;
  episode: number | null;
}

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

type Message = { type: 'ok' | 'error'; text: string } | null;

const inputClass =
  'w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500';
const labelClass = 'text-[11px] uppercase font-bold text-slate-400 tracking-wider block mb-2';

// Sample titles for the test links: Fight Club (movie) and Breaking Bad S1 E1 (TV)
const TEST_MOVIE = { tmdbId: 550 };
const TEST_TV = { tmdbId: 1396, season: 1, episode: 1 };

const EMPTY_GATEWAY: GatewayPattern = { name: '', moviePattern: '', tvPattern: '' };

function positiveInt(value: string | string[] | undefined): number {
  const n = typeof value === 'string' ? parseInt(value, 10) : NaN;
  return n > 0 ? n : 1;
}

async function lookupMedia(type: MediaType, id: string | number): Promise<AdminMediaItem> {
  const res = await fetch(`/api/admin/tmdb?action=details&type=${type}&id=${encodeURIComponent(String(id))}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'This title was not found on TMDB.' : data.error || 'TMDB lookup failed.');
  }
  return data.item;
}

async function loadOverrides(type: MediaType, id: number): Promise<Override[]> {
  const res = await fetch(`/api/admin/custom-streams?tmdbId=${id}&mediaType=${type}`);
  const data = await res.json().catch(() => ({}));
  return res.ok ? data.overrides ?? [] : [];
}

async function loadSavedGateways(): Promise<SavedGateway[]> {
  const res = await fetch('/api/admin/gateways', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data.gateways ?? [] : [];
}

function StatusMessage({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className={`p-3 border text-xs rounded-xl text-center font-medium ${
        message.type === 'ok'
          ? 'bg-emerald-950/80 border-emerald-800 text-emerald-300'
          : 'bg-red-950/60 border-red-800 text-red-300'
      }`}
    >
      {message.type === 'ok' ? '✓ ' : ''}
      {message.text}
    </div>
  );
}

function TypeToggle({ value, onChange }: { value: MediaType; onChange: (type: MediaType) => void }) {
  return (
    <div className="flex gap-3">
      {(['movie', 'tv'] as const).map((type) => (
        <button
          key={type}
          type="button"
          onClick={() => onChange(type)}
          className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition border ${
            value === type
              ? type === 'movie'
                ? 'bg-emerald-600 border-emerald-500 text-white shadow-lg shadow-emerald-600/30'
                : 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/30'
              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
          }`}
        >
          {type === 'movie' ? 'Movie' : 'TV Series'}
        </button>
      ))}
    </div>
  );
}

export default function AddServerPage({ searchParams }: PageProps) {
  const query = use(searchParams);
  const initialType: MediaType = query.type === 'tv' ? 'tv' : 'movie';
  const initialId = typeof query.tmdbId === 'string' && /^\d+$/.test(query.tmdbId) ? query.tmdbId : '';
  const initialMode: Mode = query.mode === 'title' || initialId ? 'title' : 'all';

  const [mode, setMode] = useState<Mode>(initialMode);
  const [saved, setSaved] = useState<SavedGateway[] | null>(null);

  useEffect(() => {
    let ignore = false;
    loadSavedGateways()
      .then((list) => {
        if (!ignore) setSaved(list);
      })
      .catch(() => {
        if (!ignore) setSaved([]);
      });
    return () => {
      ignore = true;
    };
  }, []);

  // The servers the player shows for every title (saved ones, or the built-in ones).
  const playerGateways = saved ? effectiveGateways(saved) : DEFAULT_GATEWAYS;
  const usingBuiltIn = saved !== null && !saved.some((g) => g.isActive);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Add a Server</h1>
        <p className="text-xs text-slate-400 mt-1">
          Add a server for every movie and series, like the current {playerGateways.length}, or extra links for a
          single title.
        </p>
      </div>

      {/* Mode */}
      <div className="grid sm:grid-cols-2 gap-3">
        {(
          [
            {
              value: 'all',
              title: 'For all movies & series',
              text: `A server like the current ${playerGateways.length}: it appears in the player for every title.`,
            },
            {
              value: 'title',
              title: 'For one movie / episode',
              text: 'Extra links for a single title, shown first in its player.',
            },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setMode(option.value)}
            className={`text-left p-4 rounded-2xl border transition ${
              mode === option.value
                ? 'bg-emerald-950/60 border-emerald-600 shadow-lg shadow-emerald-900/30'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className={`text-sm font-bold ${mode === option.value ? 'text-emerald-300' : 'text-white'}`}>
              {option.title}
            </div>
            <div className="text-xs text-slate-400 mt-1">{option.text}</div>
          </button>
        ))}
      </div>

      {mode === 'all' ? (
        <AllTitlesForm
          playerGateways={playerGateways}
          usingBuiltIn={usingBuiltIn}
          onSaved={(list) => setSaved(list)}
        />
      ) : (
        <SingleTitleForm
          initialType={initialType}
          initialId={initialId}
          initialSeason={positiveInt(query.season)}
          initialEpisode={positiveInt(query.episode)}
          gateways={playerGateways}
        />
      )}
    </div>
  );
}

// ─── A server for every title (saved as a stream gateway) ────────────────────

function AllTitlesForm({
  playerGateways,
  usingBuiltIn,
  onSaved,
}: {
  playerGateways: GatewayPattern[];
  usingBuiltIn: boolean;
  onSaved: (list: SavedGateway[]) => void;
}) {
  const [form, setForm] = useState<GatewayPattern>(EMPTY_GATEWAY);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [origin] = useState(() => (typeof window === 'undefined' ? '' : window.location.origin));

  const movieMissing = form.moviePattern.trim() ? missingPlaceholders(form.moviePattern, 'movie') : [];
  const tvMissing = form.tvPattern.trim() ? missingPlaceholders(form.tvPattern, 'tv') : [];
  const movieTest =
    isValidPattern(form.moviePattern.trim()) && movieMissing.length === 0
      ? buildStreamUrl(form.moviePattern.trim(), { ...TEST_MOVIE, origin }, 'movie')
      : null;
  const tvTest =
    isValidPattern(form.tvPattern.trim()) && tvMissing.length === 0
      ? buildStreamUrl(form.tvPattern.trim(), { ...TEST_TV, origin }, 'tv')
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const body = {
      name: form.name.trim(),
      moviePattern: form.moviePattern.trim(),
      tvPattern: form.tvPattern.trim(),
    };
    if (!body.name || !body.moviePattern || !body.tvPattern) {
      setMessage({ type: 'error', text: 'Fill in the server name, the movie URL and the TV URL.' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/gateways', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to add the server.');

      const list = await loadSavedGateways();
      onSaved(list);
      setForm(EMPTY_GATEWAY);
      const position = list.filter((g) => g.isActive).findIndex((g) => g.id === data.gateway.id) + 1;
      setMessage({
        type: 'ok',
        text:
          `"${data.gateway.name}" added as server ${position || list.length} for every movie and series.` +
          (data.seeded ? ` The ${data.seeded} built-in servers were saved too, so they keep working.` : ''),
      });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Current servers */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">
            Servers in the player now ({playerGateways.length})
          </span>
          <Link href="/admin/gateways" className="text-[11px] text-emerald-400 hover:underline font-semibold">
            Reorder, edit or disable →
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {playerGateways.map((g, i) => (
            <span
              key={`${i}-${g.name}`}
              className="bg-slate-950 border border-slate-800 text-slate-300 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap"
            >
              {i + 1}. {g.name}
              {patternHasArabicSubtitles(g.moviePattern) && <span className="ml-1.5 text-emerald-400">CC</span>}
            </span>
          ))}
        </div>
        {usingBuiltIn && (
          <p className="text-[11px] text-slate-500">
            These are the built-in servers. Adding a server saves them too, and puts yours after them.
          </p>
        )}
      </div>

      {/* New server */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <span className={labelClass}>Start from a built-in server (optional)</span>
            <div className="flex flex-wrap gap-2">
              {DEFAULT_GATEWAYS.map((g) => (
                <button
                  key={g.name}
                  type="button"
                  onClick={() => setForm({ ...g })}
                  className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-300 rounded-lg text-[11px] font-semibold transition"
                >
                  {g.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="gw-name" className={labelClass}>
              Server Name
            </label>
            <input
              id="gw-name"
              className={inputClass}
              placeholder="e.g. My Server"
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <div>
            <label htmlFor="gw-movie" className={labelClass}>
              Movie URL
            </label>
            <input
              id="gw-movie"
              className={`${inputClass} font-mono`}
              placeholder="https://example.com/embed/movie/{tmdbId}"
              value={form.moviePattern}
              onChange={(e) => setForm({ ...form, moviePattern: e.target.value })}
            />
            {movieMissing.length > 0 && (
              <p className="text-[11px] text-amber-400 mt-1.5">
                Add {movieMissing.join(', ')} where the movie id goes, or every movie would play the same video.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="gw-tv" className={labelClass}>
              TV Episode URL
            </label>
            <input
              id="gw-tv"
              className={`${inputClass} font-mono`}
              placeholder="https://example.com/embed/tv/{tmdbId}/{season}/{episode}"
              value={form.tvPattern}
              onChange={(e) => setForm({ ...form, tvPattern: e.target.value })}
            />
            {tvMissing.length > 0 && (
              <p className="text-[11px] text-amber-400 mt-1.5">Add {tvMissing.join(', ')} to the TV URL.</p>
            )}
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Write the URL the server gives for one title, then replace its numbers with{' '}
            <code className="text-slate-300">{'{tmdbId}'}</code> (or <code className="text-slate-300">{'{imdbId}'}</code>
            ), <code className="text-slate-300">{'{season}'}</code> and{' '}
            <code className="text-slate-300">{'{episode}'}</code>. Optional:{' '}
            <code className="text-slate-300">{'{arSubUrl}'}</code> is a link to this site&apos;s Arabic subtitles, for
            servers with a <code className="text-slate-300">sub_file</code> option.
          </p>

          {(movieTest || tvTest) && (
            <div className="flex flex-wrap gap-2">
              {movieTest && (
                <a
                  href={movieTest}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 rounded-lg text-[11px]"
                >
                  Test with Fight Club ↗
                </a>
              )}
              {tvTest && (
                <a
                  href={tvTest}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 rounded-lg text-[11px]"
                >
                  Test with Breaking Bad S1 E1 ↗
                </a>
              )}
            </div>
          )}

          <StatusMessage message={message} />

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs tracking-wider uppercase transition shadow-lg shadow-emerald-600/30 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Adding...' : 'Add Server for All Titles'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Extra links for one movie / episode (saved as custom streams) ───────────

function SingleTitleForm({
  initialType,
  initialId,
  initialSeason,
  initialEpisode,
  gateways,
}: {
  initialType: MediaType;
  initialId: string;
  initialSeason: number;
  initialEpisode: number;
  gateways: GatewayPattern[];
}) {
  const [mediaType, setMediaType] = useState<MediaType>(initialType);
  const [media, setMedia] = useState<AdminMediaItem | null>(null);
  const [title, setTitle] = useState('');
  const [season, setSeason] = useState(initialSeason);
  const [episode, setEpisode] = useState(initialEpisode);
  const [servers, setServers] = useState<StreamSource[]>([{ name: 'Custom Server 1', url: '' }]);
  const [existing, setExisting] = useState<Override[]>([]);

  const [findInput, setFindInput] = useState('');
  const [found, setFound] = useState<{ key: string; items: AdminMediaItem[]; error?: string } | null>(null);
  const [lookingUp, setLookingUp] = useState(Boolean(initialId));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  // Coming from the catalog page (?type=&tmdbId=): load that title.
  useEffect(() => {
    if (!initialId) return;
    let ignore = false;
    lookupMedia(initialType, initialId)
      .then(async (item) => {
        const saved = await loadOverrides(initialType, item.id);
        if (ignore) return;
        setMedia(item);
        setTitle(item.title);
        setExisting(saved);
      })
      .catch((err: Error) => {
        if (!ignore) setMessage({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (!ignore) setLookingUp(false);
      });
    return () => {
      ignore = true;
    };
  }, [initialId, initialType]);

  // Search TMDB by name or id while typing.
  const findQuery = findInput.trim();
  const findKey = `${mediaType}|${findQuery}`;
  useEffect(() => {
    if (!findQuery) return;
    let ignore = false;
    const timer = setTimeout(() => {
      fetch(`/api/admin/tmdb?action=catalog&type=${mediaType}&q=${encodeURIComponent(findQuery)}`)
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Search failed');
          return (data.items as AdminMediaItem[]).slice(0, 8);
        })
        .then((items) => {
          if (!ignore) setFound({ key: `${mediaType}|${findQuery}`, items });
        })
        .catch((err: Error) => {
          if (!ignore) setFound({ key: `${mediaType}|${findQuery}`, items: [], error: err.message });
        });
    }, 350);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [findQuery, mediaType]);
  const searching = findQuery !== '' && found?.key !== findKey;

  const existingForTarget = useMemo(
    () => existing.filter((o) => mediaType === 'movie' || (o.season === season && o.episode === episode)),
    [existing, mediaType, season, episode]
  );

  const sourceParams = media
    ? {
        tmdbId: media.id,
        imdbId: media.imdbId,
        season,
        episode,
        origin: typeof window === 'undefined' ? '' : window.location.origin,
      }
    : null;

  function switchType(type: MediaType) {
    if (type === mediaType) return;
    setMediaType(type);
    setMedia(null);
    setTitle('');
    setExisting([]);
    setMessage(null);
  }

  async function selectMedia(item: AdminMediaItem) {
    setFindInput('');
    setLookingUp(true);
    setMessage(null);
    try {
      const full = await lookupMedia(item.type, item.id);
      setMedia(full);
      setTitle(full.title);
      setExisting(await loadOverrides(item.type, full.id));
    } catch (err) {
      setMedia(null);
      setExisting([]);
      setMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setLookingUp(false);
    }
  }

  function updateServer(index: number, patch: Partial<StreamSource>) {
    setServers((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  // Add one of the player's servers, with its URL built for this title / episode.
  function addFromGateways(list: GatewayPattern[]) {
    if (!sourceParams) return;
    const built = buildSources(list, mediaType, sourceParams);
    setServers((prev) => {
      const rows = prev.filter((r) => r.url.trim());
      const urls = new Set(rows.map((r) => r.url.trim()));
      return [...rows, ...built.filter((b) => !urls.has(b.url))];
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (!media || !title.trim()) {
      setMessage({ type: 'error', text: 'Choose a movie or series first.' });
      return;
    }
    const filled = servers.filter((s) => s.url.trim());
    if (filled.length === 0) {
      setMessage({ type: 'error', text: 'Add at least one server URL.' });
      return;
    }
    const bad = filled.find((s) => !isSafeHttpUrl(s.url.trim()));
    if (bad) {
      setMessage({ type: 'error', text: `"${bad.url}" is not a valid http(s) URL.` });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/custom-streams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tmdbId: media.id,
          mediaType,
          title: title.trim(),
          season: mediaType === 'tv' ? season : undefined,
          episode: mediaType === 'tv' ? episode : undefined,
          servers: filled.map((s) => ({ name: s.name.trim() || 'Custom Server', url: s.url.trim() })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save.');

      setExisting(await loadOverrides(mediaType, media.id));
      setMessage({
        type: 'ok',
        text: `Saved ${data.saved} server(s). They now appear first in the player for this ${mediaType === 'movie' ? 'movie' : 'episode'}.`,
      });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const watchUrl = media
    ? `/watch/${media.id}${mediaType === 'tv' ? `?type=tv&season=${season}&episode=${episode}` : ''}`
    : null;

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <span className={labelClass}>Category</span>
            <TypeToggle value={mediaType} onChange={switchType} />
          </div>

          {/* Find the title */}
          {media ? (
            <div className="flex gap-4 items-start">
              {media.posterPath && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`https://image.tmdb.org/t/p/w342${media.posterPath}`}
                  alt={media.title}
                  className="w-20 h-28 object-cover rounded-xl border border-slate-800 shrink-0 shadow-lg"
                />
              )}
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="title" className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">
                    Title
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMedia(null);
                      setExisting([]);
                      setMessage(null);
                    }}
                    className="text-[11px] text-emerald-400 hover:underline font-semibold"
                  >
                    Change title
                  </button>
                </div>
                <input id="title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
                <div className="text-[11px] text-slate-500 font-mono">
                  TMDB {media.id} · {media.year} · ★ {media.rating.toFixed(1)}
                  {watchUrl && (
                    <>
                      {' · '}
                      <a href={watchUrl} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline">
                        Open in player ↗
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="find-title" className={labelClass}>
                Find the {mediaType === 'movie' ? 'movie' : 'series'}
              </label>
              <input
                id="find-title"
                type="text"
                autoComplete="off"
                placeholder={mediaType === 'movie' ? 'Name or TMDB ID, e.g. Fight Club or 550' : 'Name or TMDB ID, e.g. Breaking Bad or 1396'}
                value={findInput}
                onChange={(e) => setFindInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
                className={inputClass}
              />
              {lookingUp && <p className="text-[11px] text-slate-500 mt-2">Loading title...</p>}
              {findQuery && (
                <div className="mt-2 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
                  {searching ? (
                    <div className="px-4 py-3 text-xs text-slate-500">Searching...</div>
                  ) : found?.error ? (
                    <div className="px-4 py-3 text-xs text-red-400">{found.error}</div>
                  ) : !found?.items.length ? (
                    <div className="px-4 py-3 text-xs text-slate-500">Nothing found.</div>
                  ) : (
                    found.items.map((item) => (
                      <button
                        key={`${item.type}-${item.id}`}
                        type="button"
                        onClick={() => selectMedia(item)}
                        className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-800/60 border-b border-slate-800/60 last:border-b-0 transition"
                      >
                        {item.posterPath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`https://image.tmdb.org/t/p/w92${item.posterPath}`}
                            alt=""
                            className="w-7 h-10 object-cover rounded border border-slate-800 shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-10 bg-slate-800 rounded shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {item.year} · ID {item.id}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Season and episode */}
          {mediaType === 'tv' && (
            <div className="grid grid-cols-2 gap-4 p-4 bg-slate-950/60 border border-slate-800/80 rounded-xl">
              <div>
                <label htmlFor="season" className="text-[11px] uppercase font-bold text-slate-400 tracking-wider block mb-1.5">
                  Season
                </label>
                <input
                  id="season"
                  type="number"
                  min={1}
                  value={season}
                  onChange={(e) => setSeason(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label htmlFor="episode" className="text-[11px] uppercase font-bold text-slate-400 tracking-wider block mb-1.5">
                  Episode
                </label>
                <input
                  id="episode"
                  type="number"
                  min={1}
                  value={episode}
                  onChange={(e) => setEpisode(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>
          )}

          {existingForTarget.length > 0 && (
            <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>
                {existingForTarget.length} saved server(s) for this {mediaType === 'movie' ? 'movie' : 'episode'}.
                Saving replaces them.
              </span>
              <button
                type="button"
                onClick={() => setServers(existingForTarget.map((o) => ({ name: o.serverName, url: o.customUrl })))}
                className="text-emerald-400 hover:underline font-semibold self-start sm:self-auto"
              >
                Load saved servers
              </button>
            </div>
          )}

          {/* Quick add from the player's servers */}
          {media && gateways.length > 0 && (
            <div className="space-y-2">
              <span className={labelClass}>
                Add one of the player&apos;s servers{mediaType === 'tv' ? ` (for S${season} E${episode})` : ''}
              </span>
              <div className="flex flex-wrap gap-2">
                {gateways.map((g, i) => (
                  <button
                    key={`${i}-${g.name}`}
                    type="button"
                    onClick={() => addFromGateways([g])}
                    className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-300 rounded-lg text-[11px] font-semibold transition"
                  >
                    + {g.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => addFromGateways(gateways)}
                  className="px-3 py-1.5 bg-emerald-950 border border-emerald-800 text-emerald-300 hover:text-white rounded-lg text-[11px] font-semibold transition"
                >
                  + All {gateways.length}
                </button>
              </div>
            </div>
          )}

          {/* Server rows */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">Servers for this title</span>
              <button
                type="button"
                onClick={() => setServers((prev) => [...prev, { name: `Custom Server ${prev.length + 1}`, url: '' }])}
                className="text-[11px] text-emerald-400 hover:underline font-semibold"
              >
                + Add a link by hand
              </button>
            </div>

            {servers.map((server, idx) => (
              <div
                key={idx}
                className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex flex-col sm:flex-row items-center gap-3"
              >
                <input
                  type="text"
                  aria-label="Server name"
                  value={server.name}
                  onChange={(e) => updateServer(idx, { name: e.target.value })}
                  className="w-full sm:w-44 px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs font-semibold text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <input
                  type="url"
                  aria-label="Server URL"
                  placeholder="https://server.domain/embed/... or .m3u8"
                  value={server.url}
                  onChange={(e) => updateServer(idx, { url: e.target.value })}
                  className="flex-1 w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-300 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  {isSafeHttpUrl(server.url.trim()) && (
                    <a
                      href={server.url.trim()}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 text-xs rounded-lg transition"
                      title="Test URL"
                    >
                      Test ↗
                    </a>
                  )}
                  {servers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setServers((prev) => prev.filter((_, i) => i !== idx))}
                      className="px-2.5 py-2 bg-red-950/60 hover:bg-red-900/80 text-red-400 text-xs rounded-lg border border-red-800/40 transition"
                      title="Remove Server"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <StatusMessage message={message} />

          <button
            type="submit"
            disabled={saving || !media}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs tracking-wider uppercase transition shadow-lg shadow-emerald-600/30 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Saving...' : `Save for this ${mediaType === 'movie' ? 'movie' : 'episode'}`}
          </button>
        </form>
      </div>

      <p className="text-[11px] text-slate-500">
        Saved servers are listed on the{' '}
        <Link href="/admin/streams" className="text-emerald-400 hover:underline">
          Streams & Media
        </Link>{' '}
        page, where you can delete them.
      </p>
    </div>
  );
}
