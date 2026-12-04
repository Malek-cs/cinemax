'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { DEFAULT_GATEWAYS, buildSources, effectiveGateways } from '@/lib/servers';
import type { GatewayPattern } from '@/lib/servers';
import type { AdminMediaItem } from '@/lib/types';

interface Override {
  id: string;
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  serverName: string;
  customUrl: string;
  season: number | null;
  episode: number | null;
  updatedAt: string;
}

interface Catalog {
  items: AdminMediaItem[];
  page: number;
  totalPages: number;
}

type TypeFilter = 'all' | 'movie' | 'tv';
type ListName = 'popular' | 'trending' | 'top_rated' | 'latest';

const TYPE_LABELS: Record<TypeFilter, string> = { all: 'All', movie: 'Movies', tv: 'TV Series' };

const LISTS: { value: ListName; label: string }[] = [
  { value: 'popular', label: 'Popular' },
  { value: 'trending', label: 'Trending' },
  { value: 'top_rated', label: 'Top Rated' },
  { value: 'latest', label: 'New Releases' },
];

const pillClass = (active: boolean) =>
  `px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
    active
      ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/30'
      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
  }`;

const pageButtonClass =
  'px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg hover:text-white disabled:opacity-40 disabled:hover:text-slate-400 transition cursor-pointer';

function addServerHref(type: 'movie' | 'tv', id: number, season?: number | null, episode?: number | null) {
  const episodePart = type === 'tv' && season && episode ? `&season=${season}&episode=${episode}` : '';
  return `/admin/streams/new?mode=title&type=${type}&tmdbId=${id}${episodePart}`;
}

export default function AdminStreamsPage() {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [list, setList] = useState<ListName>('popular');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [jumpTo, setJumpTo] = useState('');
  const [result, setResult] = useState<{ key: string; data?: Catalog; error?: string } | null>(null);

  const [gateways, setGateways] = useState<GatewayPattern[]>(DEFAULT_GATEWAYS);
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [overridesError, setOverridesError] = useState('');

  const requestKey = `${typeFilter}|${list}|${page}|${query}`;
  const loading = result?.key !== requestKey;
  const catalog = result?.data;
  const totalPages = catalog?.totalPages ?? 1;

  // كتالوج TMDB كامل (يُجلب عبر الخادم حتى يبقى مفتاح API سرياً)
  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams({ action: 'catalog', type: typeFilter, list, page: String(page) });
    if (query) params.set('q', query);
    fetch(`/api/admin/tmdb?${params}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to load the TMDB catalog');
        return data as Catalog;
      })
      .then((data) => {
        if (!ignore) setResult({ key: requestKey, data });
      })
      .catch((err: Error) => {
        if (!ignore) setResult({ key: requestKey, error: err.message });
      });
    return () => {
      ignore = true;
    };
  }, [requestKey, typeFilter, list, page, query]);

  // البحث يبدأ بعد التوقف عن الكتابة
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === query) return;
    const timer = setTimeout(() => {
      setQuery(trimmed);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput, query]);

  // السيرفرات التي يعرضها المشغل + الروابط المخصصة
  useEffect(() => {
    let ignore = false;
    fetch('/api/admin/gateways')
      .then((res) => (res.ok ? res.json() : { gateways: [] }))
      .then((data: { gateways?: (GatewayPattern & { isActive: boolean })[] }) => {
        if (!ignore) setGateways(effectiveGateways(data.gateways ?? []));
      })
      .catch(() => {});

    fetch('/api/admin/custom-streams')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to load custom streams');
        if (!ignore) setOverrides(data.overrides ?? []);
      })
      .catch((err: Error) => {
        if (!ignore) setOverridesError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, []);

  const customCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of overrides) {
      const key = `${o.mediaType}-${o.tmdbId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [overrides]);

  function changeType(type: TypeFilter) {
    setTypeFilter(type);
    setPage(1);
  }

  function changeList(name: ListName) {
    setList(name);
    setPage(1);
  }

  function clearSearch() {
    setSearchInput('');
    setQuery('');
    setPage(1);
  }

  function goToPage(target: number) {
    setPage(Math.min(Math.max(1, target), totalPages));
    setJumpTo('');
  }

  async function handleDeleteOverride(o: Override) {
    if (!window.confirm(`Delete "${o.serverName}" for ${o.title}?`)) return;
    const res = await fetch(`/api/admin/custom-streams?id=${encodeURIComponent(o.id)}`, { method: 'DELETE' });
    if (res.ok) {
      setOverrides((prev) => prev.filter((x) => x.id !== o.id));
    } else {
      setOverridesError('Failed to delete the custom stream.');
    }
  }

  const items = catalog?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">All Movies & Series</h1>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Every movie and series on TMDB can be watched on the site. Browse the lists, or search by name or TMDB
            ID to find any title, then add extra servers to it.
          </p>
        </div>
        <div className="flex gap-2 self-start sm:self-auto">
          <Link
            href="/admin/streams/new"
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition whitespace-nowrap"
          >
            + Add Server
          </Link>
          <Link
            href="/admin/gateways"
            className="px-4 py-2.5 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition whitespace-nowrap"
          >
            Manage Servers
          </Link>
        </div>
      </div>

      {/* Servers shown for every title */}
      <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-2xl shadow-xl flex flex-col lg:flex-row lg:items-center gap-3">
        <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider shrink-0">
          Servers on every title ({gateways.length})
        </span>
        <div className="flex flex-wrap gap-1.5">
          {gateways.map((g, i) => (
            <span
              key={`${i}-${g.name}`}
              className="bg-slate-950 border border-slate-800 text-slate-300 px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap"
            >
              {i + 1}. {g.name}
            </span>
          ))}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-2xl space-y-3 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative w-full md:w-[28rem]">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <svg className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input
              type="text"
              placeholder="Search all movies & series by name or TMDB ID..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full pl-10 pr-8 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
            />
            {searchInput && (
              <button
                onClick={clearSearch}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-slate-400 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(['all', 'movie', 'tv'] as const).map((type) => (
              <button key={type} onClick={() => changeType(type)} className={pillClass(typeFilter === type)}>
                {TYPE_LABELS[type]}
              </button>
            ))}
          </div>
        </div>

        {query ? (
          <div className="text-xs text-slate-400">
            Search results for <span className="text-white font-semibold">&quot;{query}&quot;</span> in all of TMDB ·{' '}
            <button onClick={clearSearch} className="text-emerald-400 hover:underline cursor-pointer">
              back to browsing
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] uppercase font-bold text-slate-500 tracking-wider mr-1">List</span>
            {LISTS.map((l) => (
              <button key={l.value} onClick={() => changeList(l.value)} className={pillClass(list === l.value)}>
                {l.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Catalog Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3.5 px-4">Title</th>
                <th className="py-3.5 px-4 hidden sm:table-cell">Type</th>
                <th className="py-3.5 px-4 hidden sm:table-cell">Rating</th>
                <th className="py-3.5 px-4">Servers in Player</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                      <span>{query ? 'Searching TMDB...' : 'Loading movies & series...'}</span>
                    </div>
                  </td>
                </tr>
              ) : result?.error ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-red-400">
                    {result.error}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-slate-500">
                    {query ? <>Nothing found for &quot;{query}&quot;.</> : 'No titles on this page.'}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const custom = customCount.get(`${item.type}-${item.id}`) ?? 0;
                  return (
                    <tr key={`${item.type}-${item.id}`} className="hover:bg-slate-800/40 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 min-w-[12rem]">
                          {item.posterPath ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`https://image.tmdb.org/t/p/w92${item.posterPath}`}
                              alt={item.title}
                              loading="lazy"
                              className="w-8 h-12 object-cover rounded border border-slate-800 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-12 bg-slate-800 rounded flex items-center justify-center text-[10px] text-slate-500 shrink-0">
                              N/A
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-white">{item.title}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              ID: {item.id} · {item.year}
                              <span className="sm:hidden"> · {item.type === 'movie' ? 'Movie' : 'TV'}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs hidden sm:table-cell">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            item.type === 'movie'
                              ? 'bg-blue-950 text-blue-400 border border-blue-800'
                              : 'bg-purple-950 text-purple-400 border border-purple-800'
                          }`}
                        >
                          {item.type === 'movie' ? 'Movie' : 'TV Series'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-yellow-400 font-medium hidden sm:table-cell whitespace-nowrap">
                        ★ {item.rating.toFixed(1)}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1.5 min-w-[14rem]">
                          {custom > 0 && (
                            <Link
                              href={addServerHref(item.type, item.id)}
                              className="bg-emerald-950 border border-emerald-700 text-emerald-300 px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap"
                              title="Extra servers added for this title (shown first)"
                            >
                              ★ {custom} custom
                            </Link>
                          )}
                          {buildSources(gateways, item.type, {
                            tmdbId: item.id,
                            season: 1,
                            episode: 1,
                            origin: window.location.origin,
                          }).map((srv, idx) => (
                            <a
                              key={`${idx}-${srv.url}`}
                              href={srv.url}
                              target="_blank"
                              rel="noreferrer"
                              className="bg-slate-950 hover:bg-emerald-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 px-2.5 py-1 rounded text-[11px] font-medium transition inline-block whitespace-nowrap"
                              title={`Test ${srv.name}${item.type === 'tv' ? ' (S1 E1)' : ''}`}
                            >
                              {idx + 1}. {srv.name}
                            </a>
                          ))}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex flex-col sm:flex-row items-end sm:items-center justify-end gap-2">
                          <Link
                            href={addServerHref(item.type, item.id)}
                            className="px-2.5 py-1 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded text-[11px] font-semibold transition"
                          >
                            + Add Server
                          </Link>
                          <a
                            href={`/watch/${item.id}${item.type === 'tv' ? '?type=tv' : ''}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-emerald-400 hover:underline font-medium"
                          >
                            Watch ↗
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 bg-slate-950/60 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <div>
            Page <span className="text-white font-bold">{page.toLocaleString('en-US')}</span> of{' '}
            <span className="text-white font-bold">{totalPages.toLocaleString('en-US')}</span>
            {!query && <span className="text-slate-500"> · search finds titles beyond the last page</span>}
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <button onClick={() => goToPage(1)} disabled={page === 1 || loading} className={pageButtonClass}>
              « First
            </button>
            <button onClick={() => goToPage(page - 1)} disabled={page === 1 || loading} className={pageButtonClass}>
              ← Previous
            </button>
            <button
              onClick={() => goToPage(page + 1)}
              disabled={page >= totalPages || loading}
              className={pageButtonClass}
            >
              Next →
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = parseInt(jumpTo, 10);
                if (n > 0) goToPage(n);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="number"
                min={1}
                max={totalPages}
                value={jumpTo}
                onChange={(e) => setJumpTo(e.target.value)}
                placeholder="Page"
                aria-label="Go to page"
                className="w-20 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <button type="submit" disabled={!jumpTo || loading} className={pageButtonClass}>
                Go
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Custom overrides */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-slate-800">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">Servers Added to One Title ({overrides.length})</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Shown first in the player for that movie or episode, before the servers above.
          </p>
        </div>
        {overridesError && <div className="px-5 py-3 text-xs text-red-400">{overridesError}</div>}
        {overrides.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            None yet. Use <span className="text-slate-300">+ Add Server</span> on any title above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4">Episode</th>
                  <th className="py-3 px-4">Server</th>
                  <th className="py-3 px-4">URL</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {overrides.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{o.title}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {o.mediaType === 'movie' ? 'Movie' : 'TV'} · ID {o.tmdbId}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {o.mediaType === 'tv' ? `S${o.season} · E${o.episode}` : '—'}
                    </td>
                    <td className="py-3 px-4">{o.serverName}</td>
                    <td className="py-3 px-4 max-w-xs">
                      <a
                        href={o.customUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[11px] text-slate-400 hover:text-emerald-400 truncate block"
                      >
                        {o.customUrl}
                      </a>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <Link
                        href={addServerHref(o.mediaType, o.tmdbId, o.season, o.episode)}
                        className="px-2.5 py-1 bg-slate-950 border border-slate-800 text-slate-300 hover:text-white rounded text-[11px]"
                      >
                        Edit
                      </Link>
                      <button
                        onClick={() => handleDeleteOverride(o)}
                        className="px-2.5 py-1 bg-red-950/60 hover:bg-red-900/80 border border-red-800/40 text-red-400 rounded text-[11px]"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
