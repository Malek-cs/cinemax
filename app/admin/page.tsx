import Link from 'next/link';
import { connection } from 'next/server';
import { headers } from 'next/headers';
import { db } from '@/lib/prisma';
import { getTrending } from '@/lib/tmdb';
import { DEFAULT_GATEWAYS, buildStreamUrl, patternHasArabicSubtitles } from '@/lib/servers';
import type { GatewayPattern } from '@/lib/servers';
import type { Movie, Series } from '@/lib/types';

interface TrendingRow {
  id: number;
  title: string;
  posterPath: string | null;
  mediaType: 'movie' | 'tv';
  rating: number;
  date: string;
}

interface GatewayRow extends GatewayPattern {
  id: string;
  isActive: boolean;
}

async function getTrendingData() {
  if (!process.env.TMDB_API_KEY) {
    return { trending: [] as TrendingRow[], count: 0, latency: 'No API key' };
  }

  const start = Date.now();
  try {
    const [movies, series] = await Promise.all([getTrending('movie', 'day'), getTrending('tv', 'day')]);
    const latency = `${Date.now() - start}ms`;

    const toRow = (m: Movie | Series, mediaType: 'movie' | 'tv'): TrendingRow => ({
      id: m.id,
      title: ('title' in m && m.title) || (m as Series).name || 'Untitled',
      posterPath: m.poster_path,
      mediaType,
      rating: m.vote_average ?? 0,
      date: ('release_date' in m && m.release_date) || (m as Series).first_air_date || 'N/A',
    });

    return {
      trending: [
        ...movies.slice(0, 5).map((m) => toRow(m, 'movie')),
        ...series.slice(0, 5).map((s) => toRow(s, 'tv')),
      ],
      count: movies.length + series.length,
      latency,
    };
  } catch {
    return { trending: [] as TrendingRow[], count: 0, latency: 'Error' };
  }
}

async function getDatabaseData() {
  try {
    const [gateways, users, bannedUsers, overrides] = await Promise.all([
      db.streamGateway.findMany({ orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] }),
      db.user.count(),
      db.user.count({ where: { isBanned: true } }),
      db.customStreamOverride.count(),
    ]);
    return { ok: true, gateways: gateways as GatewayRow[], users, bannedUsers, overrides };
  } catch (error) {
    console.error('Admin dashboard database error:', error);
    return { ok: false, gateways: [] as GatewayRow[], users: 0, bannedUsers: 0, overrides: 0 };
  }
}

const icons = {
  trend: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6',
  server: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01',
  users: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
  bolt: 'M13 10V3L4 14h7v7l9-11h-7z',
};

export default async function AdminDashboardPage() {
  await connection();
  const [tmdb, data] = await Promise.all([getTrendingData(), getDatabaseData()]);

  // Site origin for the Arabic-subtitles link ({arSubUrl}) in the test links.
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const origin = `${proto.split(',')[0]}://${host.split(',')[0]}`;

  // السيرفرات التي يستخدمها المشغل فعلياً: من قاعدة البيانات، أو الافتراضية إن كانت فارغة
  const usingDefaults = data.gateways.length === 0;
  const gateways: GatewayRow[] = usingDefaults
    ? DEFAULT_GATEWAYS.map((g, i) => ({ ...g, id: `default-${i}`, isActive: true }))
    : data.gateways;
  const activeGateways = gateways.filter((g) => g.isActive);
  const testGateway = activeGateways[0] ?? DEFAULT_GATEWAYS[0];

  const stats = [
    {
      title: 'Trending Media Today',
      value: tmdb.count.toString(),
      subtext: 'Live daily trending from TMDB',
      icon: icons.trend,
      color: 'text-blue-400',
      border: 'border-blue-500/20',
    },
    {
      title: 'Active Stream Gateways',
      value: `${activeGateways.length} / ${gateways.length}`,
      subtext: usingDefaults ? 'Using built-in default servers' : 'Configured in the database',
      icon: icons.server,
      color: 'text-emerald-400',
      border: 'border-emerald-500/20',
    },
    {
      title: 'Registered Users',
      value: data.users.toLocaleString('en-US'),
      subtext: `${data.bannedUsers} banned · ${data.overrides} custom stream URLs`,
      icon: icons.users,
      color: 'text-purple-400',
      border: 'border-purple-500/20',
    },
    {
      title: 'TMDB API Latency',
      value: tmdb.latency,
      subtext: 'Response time of this page load',
      icon: icons.bolt,
      color: 'text-yellow-400',
      border: 'border-yellow-500/20',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Dashboard Overview</h1>
          <p className="text-xs text-slate-400 mt-1">Live status of the catalog, stream servers and users.</p>
        </div>
        <Link
          href="/admin/gateways"
          className="bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-semibold px-4 py-2.5 rounded-xl transition self-start sm:self-auto"
        >
          Manage Gateways
        </Link>
      </div>

      {!data.ok && (
        <div className="p-4 bg-red-950/50 border border-red-800/60 text-red-300 text-xs rounded-xl">
          Could not reach the database. Run <code className="font-mono">npx prisma db push</code> to create it, then
          restart the dev server.
        </div>
      )}

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div
            key={stat.title}
            className={`p-5 bg-slate-900/90 border ${stat.border} rounded-2xl shadow-xl flex flex-col justify-between`}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] uppercase font-bold tracking-wider text-slate-400">{stat.title}</span>
              <div className="p-2 bg-slate-950 rounded-xl border border-slate-800">
                <svg className={`w-5 h-5 ${stat.color}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={stat.icon} />
                </svg>
              </div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-white tracking-tight">{stat.value}</div>
              <div className="text-[11px] text-slate-400 font-medium mt-1">{stat.subtext}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Connected Gateways */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-xs font-bold text-white uppercase tracking-wider">Stream Gateways (Player Order)</h2>
          </div>
          <Link href="/admin/gateways" className="text-[11px] text-emerald-400 hover:underline font-medium">
            Edit →
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {gateways.map((g, i) => (
            <div
              key={g.id}
              className="bg-slate-950/80 border border-slate-800/80 p-3.5 rounded-xl flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${g.isActive ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span className="truncate">
                    {i + 1}. {g.name}
                  </span>
                </div>
                <div className={`text-[10px] mt-1 font-mono ${g.isActive ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {g.isActive ? 'Active' : 'Disabled'}
                </div>
              </div>
              {patternHasArabicSubtitles(g.moviePattern) && (
                <span className="text-[9px] bg-slate-900 text-emerald-400 border border-emerald-900/40 px-2 py-0.5 rounded font-mono shrink-0">
                  AR SUBS
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Trending Media Live Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">Trending Media (Real-Time TMDB)</h2>
            <p className="text-xs text-slate-400 mt-0.5">Test links use the first active gateway: {testGateway.name}</p>
          </div>
          <Link href="/admin/streams" className="text-xs text-emerald-400 hover:underline font-medium shrink-0">
            View All Streams →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3.5 px-5">Title & Poster</th>
                <th className="py-3.5 px-5">TMDB ID</th>
                <th className="py-3.5 px-5">Type</th>
                <th className="py-3.5 px-5">Rating</th>
                <th className="py-3.5 px-5">Release Date</th>
                <th className="py-3.5 px-5 text-right">Instant Stream Test</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {tmdb.trending.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    No catalog items found. Check TMDB_API_KEY in your .env file.
                  </td>
                </tr>
              ) : (
                tmdb.trending.map((item) => (
                  <tr key={`${item.mediaType}-${item.id}`} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        {item.posterPath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`https://image.tmdb.org/t/p/w92${item.posterPath}`}
                            alt={item.title}
                            className="w-7 h-10 object-cover rounded shadow border border-slate-800 shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-10 bg-slate-800 rounded flex items-center justify-center text-[10px]">
                            N/A
                          </div>
                        )}
                        <span className="font-semibold text-white">{item.title}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-slate-400">{item.id}</td>
                    <td className="py-3.5 px-5 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                          item.mediaType === 'movie'
                            ? 'bg-blue-950 text-blue-400 border border-blue-800'
                            : 'bg-purple-950 text-purple-400 border border-purple-800'
                        }`}
                      >
                        {item.mediaType === 'movie' ? 'Movie' : 'TV Series'}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-yellow-400 font-medium">★ {item.rating.toFixed(1)}</td>
                    <td className="py-3.5 px-5 text-xs text-slate-400">{item.date}</td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-2">
                      <a
                        href={buildStreamUrl(
                          item.mediaType === 'movie' ? testGateway.moviePattern : testGateway.tvPattern,
                          { tmdbId: item.id, origin },
                          item.mediaType
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block bg-slate-950 hover:bg-emerald-950 border border-slate-800 hover:border-emerald-700 text-slate-300 hover:text-emerald-400 text-xs px-2.5 py-1 rounded transition"
                      >
                        Test Server ↗
                      </a>
                      <a
                        href={`/watch/${item.id}${item.mediaType === 'tv' ? '?type=tv' : ''}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs text-emerald-400 hover:underline"
                      >
                        Player ↗
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
