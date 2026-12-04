'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_GATEWAYS, buildStreamUrl, patternHasArabicSubtitles } from '@/lib/servers';

interface Gateway {
  id: string;
  name: string;
  moviePattern: string;
  tvPattern: string;
  isActive: boolean;
  order: number;
}

interface FormState {
  name: string;
  moviePattern: string;
  tvPattern: string;
}

const EMPTY_FORM: FormState = { name: '', moviePattern: '', tvPattern: '' };
const ARABIC_PRESET = DEFAULT_GATEWAYS.find((g) => patternHasArabicSubtitles(g.moviePattern))!;

// Sample titles for the test links: Fight Club (movie) and Game of Thrones S1E1 (TV)
const TEST_MOVIE = { tmdbId: 550 };
const TEST_TV = { tmdbId: 1399, season: 1, episode: 1 };

async function fetchGateways(): Promise<Gateway[]> {
  const res = await fetch('/api/admin/gateways', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load gateways');
  return data.gateways ?? [];
}

const inputClass =
  'w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500';

export default function AdminGatewaysPage() {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY_FORM);

  useEffect(() => {
    let ignore = false;
    fetchGateways()
      .then((list) => {
        if (!ignore) setGateways(list);
      })
      .catch((err: Error) => {
        if (!ignore) setMessage({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function reload() {
    try {
      setGateways(await fetchGateways());
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
    }
  }

  async function send(method: 'POST' | 'PATCH' | 'DELETE', body?: object, query = '') {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/gateways${query}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      await reload();
      return data;
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const data = await send('POST', form);
    if (data) {
      setForm(EMPTY_FORM);
      setMessage({
        type: 'ok',
        text: data.seeded
          ? `Server "${data.gateway.name}" added after the ${data.seeded} built-in servers, which are now saved here too.`
          : `Server "${data.gateway.name}" added.`,
      });
    }
  }

  async function handleSeedDefaults() {
    const data = await send('POST', { seedDefaults: true });
    if (data) {
      setMessage({
        type: 'ok',
        text: data.added ? `Added ${data.added} built-in server(s).` : 'All built-in servers are already in the list.',
      });
    }
  }

  async function handleSaveEdit(id: string) {
    const data = await send('PATCH', { id, ...editForm });
    if (data) {
      setEditingId(null);
      setMessage({ type: 'ok', text: 'Server updated.' });
    }
  }

  async function handleDelete(g: Gateway) {
    if (!window.confirm(`Delete server "${g.name}"?`)) return;
    const data = await send('DELETE', undefined, `?id=${encodeURIComponent(g.id)}`);
    if (data) setMessage({ type: 'ok', text: `Server "${g.name}" deleted.` });
  }

  const activeCount = gateways.filter((g) => g.isActive).length;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Stream Gateways</h1>
          <p className="text-xs text-slate-400 mt-1">
            The servers shown in the website player, in this order. Disabled servers are hidden from viewers.
          </p>
        </div>
        <button
          onClick={handleSeedDefaults}
          disabled={busy || loading}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 rounded-xl text-xs font-semibold transition disabled:opacity-50 self-start sm:self-auto"
        >
          + Add Built-in Servers (incl. Arabic Subtitles)
        </button>
      </div>

      {message && (
        <div
          role="status"
          className={`p-3 rounded-xl text-xs font-medium border ${
            message.type === 'ok'
              ? 'bg-emerald-950/70 border-emerald-800 text-emerald-300'
              : 'bg-red-950/60 border-red-800 text-red-300'
          }`}
        >
          {message.text}
        </div>
      )}

      {!loading && gateways.length === 0 && (
        <div className="p-4 bg-amber-950/40 border border-amber-800/50 rounded-xl text-xs text-amber-200 space-y-2">
          <p className="font-semibold">No servers are saved yet, so the player uses the built-in servers:</p>
          <ul className="list-disc pl-5 space-y-0.5">
            {DEFAULT_GATEWAYS.map((g) => (
              <li key={g.name}>{g.name}</li>
            ))}
          </ul>
          <p>Click “Add Built-in Servers” to copy them here so you can reorder, disable or edit them.</p>
        </div>
      )}

      {!loading && gateways.length > 0 && activeCount === 0 && (
        <div className="p-3 bg-amber-950/40 border border-amber-800/50 rounded-xl text-xs text-amber-200">
          All servers are disabled, so the player falls back to the built-in servers.
        </div>
      )}

      {/* Gateway list */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">Loading servers...</div>
        ) : gateways.length === 0 ? null : (
          <ul className="divide-y divide-slate-800/70">
            {gateways.map((g, i) => (
              <li key={g.id} className="p-4 space-y-3">
                {editingId === g.id ? (
                  <div className="space-y-2">
                    <input
                      className={inputClass}
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      placeholder="Server name"
                    />
                    <input
                      className={`${inputClass} font-mono`}
                      value={editForm.moviePattern}
                      onChange={(e) => setEditForm({ ...editForm, moviePattern: e.target.value })}
                      placeholder="Movie URL pattern"
                    />
                    <input
                      className={`${inputClass} font-mono`}
                      value={editForm.tvPattern}
                      onChange={(e) => setEditForm({ ...editForm, tvPattern: e.target.value })}
                      placeholder="TV URL pattern"
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(g.id)}
                        disabled={busy}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-7 h-7 shrink-0 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-xs font-bold text-slate-300">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{g.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold border ${
                              g.isActive
                                ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {g.isActive ? 'ACTIVE' : 'DISABLED'}
                          </span>
                          {patternHasArabicSubtitles(g.moviePattern) && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded font-bold border bg-slate-950 text-emerald-300 border-emerald-900">
                              ARABIC SUBS
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">Movie: {g.moviePattern}</div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">TV: {g.tvPattern}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap lg:justify-end shrink-0">
                      <a
                        href={buildStreamUrl(g.moviePattern, { ...TEST_MOVIE, origin: window.location.origin }, 'movie')}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 rounded-lg text-[11px]"
                      >
                        Test Movie ↗
                      </a>
                      <a
                        href={buildStreamUrl(g.tvPattern, { ...TEST_TV, origin: window.location.origin }, 'tv')}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 rounded-lg text-[11px]"
                      >
                        Test TV ↗
                      </a>
                      <button
                        onClick={() => send('PATCH', { id: g.id, move: 'up' })}
                        disabled={busy || i === 0}
                        title="Move up"
                        className="px-2 py-1.5 bg-slate-950 border border-slate-800 text-slate-300 rounded-lg text-[11px] disabled:opacity-30"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => send('PATCH', { id: g.id, move: 'down' })}
                        disabled={busy || i === gateways.length - 1}
                        title="Move down"
                        className="px-2 py-1.5 bg-slate-950 border border-slate-800 text-slate-300 rounded-lg text-[11px] disabled:opacity-30"
                      >
                        ↓
                      </button>
                      <button
                        onClick={() => send('PATCH', { id: g.id, isActive: !g.isActive })}
                        disabled={busy}
                        className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 text-slate-300 hover:text-white rounded-lg text-[11px] disabled:opacity-50"
                      >
                        {g.isActive ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(g.id);
                          setEditForm({ name: g.name, moviePattern: g.moviePattern, tvPattern: g.tvPattern });
                        }}
                        className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 text-slate-300 hover:text-white rounded-lg text-[11px]"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(g)}
                        disabled={busy}
                        className="px-2.5 py-1.5 bg-red-950/60 hover:bg-red-900/80 border border-red-800/40 text-red-400 rounded-lg text-[11px] disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Add form */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-emerald-400 uppercase tracking-wider">Add a Server</h2>
          <button
            type="button"
            onClick={() => setForm({ ...ARABIC_PRESET })}
            className="text-[11px] text-emerald-400 hover:underline font-semibold self-start"
          >
            Fill with Arabic-subtitles preset
          </button>
        </div>

        <form onSubmit={handleAdd} className="space-y-3">
          <input
            className={inputClass}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Server name, e.g. VidSrc (Arabic)"
            required
          />
          <input
            className={`${inputClass} font-mono`}
            value={form.moviePattern}
            onChange={(e) => setForm({ ...form, moviePattern: e.target.value })}
            placeholder="https://example.com/embed/movie/{tmdbId}"
            required
          />
          <input
            className={`${inputClass} font-mono`}
            value={form.tvPattern}
            onChange={(e) => setForm({ ...form, tvPattern: e.target.value })}
            placeholder="https://example.com/embed/tv/{tmdbId}/{season}/{episode}"
            required
          />
          <p className="text-[11px] text-slate-500">
            Placeholders: <code className="text-slate-300">{'{tmdbId}'}</code>,{' '}
            <code className="text-slate-300">{'{imdbId}'}</code>, <code className="text-slate-300">{'{season}'}</code>,{' '}
            <code className="text-slate-300">{'{episode}'}</code>,{' '}
            <code className="text-slate-300">{'{arSubUrl}'}</code> (link to this site&apos;s Arabic subtitles, for
            players with a <code className="text-slate-300">sub_file</code> option). New servers are added at the end
            of the list.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs tracking-wider transition shadow-lg shadow-emerald-600/30 disabled:opacity-50"
          >
            Add Server
          </button>
        </form>
      </div>
    </div>
  );
}
