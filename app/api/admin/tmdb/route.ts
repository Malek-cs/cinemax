import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { getCatalogPage, getMovieDetails, getSeriesDetails, searchMovies, searchSeries } from '@/lib/tmdb';
import type { CatalogList } from '@/lib/tmdb';
import type { AdminMediaItem, Movie, Series, TMDBResponse } from '@/lib/types';

// TMDB lookups for the admin pages. The API key stays on the server.
//
// GET ?action=catalog&type=all|movie|tv&list=popular|trending|top_rated|latest&page=N[&q=text or TMDB id]
// GET ?action=details&type=movie|tv&id=N

const LISTS: CatalogList[] = ['popular', 'trending', 'top_rated', 'latest'];
const MAX_PAGES = 500; // TMDB refuses pages above 500

function toItem(m: Movie | Series, type: 'movie' | 'tv'): AdminMediaItem {
  const title = 'title' in m && m.title ? m.title : (m as Series).name;
  const date = 'release_date' in m && m.release_date ? m.release_date : (m as Series).first_air_date;
  return {
    id: m.id,
    type,
    title: title || 'Untitled',
    posterPath: m.poster_path ?? null,
    rating: typeof m.vote_average === 'number' ? m.vote_average : 0,
    year: date ? date.slice(0, 4) : 'N/A',
  };
}

function uniqueById(items: AdminMediaItem[]): AdminMediaItem[] {
  const seen = new Set<number>();
  return items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

// Alternate movies and series, so the "All" view mixes both.
function interleave(lists: AdminMediaItem[][]): AdminMediaItem[] {
  const out: AdminMediaItem[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) if (list[i]) out.push(list[i]);
  }
  return out;
}

async function getDetailsItem(type: 'movie' | 'tv', id: string): Promise<AdminMediaItem> {
  const details = type === 'movie' ? await getMovieDetails(id) : await getSeriesDetails(id);
  const imdbId = type === 'movie' ? (details as Movie).imdb_id : (details as Series).external_ids?.imdb_id;
  return { ...toItem(details, type), imdbId: imdbId ?? null };
}

export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action');

  try {
    if (action === 'catalog') {
      const typeParam = searchParams.get('type');
      const types: ('movie' | 'tv')[] =
        typeParam === 'movie' ? ['movie'] : typeParam === 'tv' ? ['tv'] : ['movie', 'tv'];
      const listParam = searchParams.get('list') as CatalogList | null;
      const list: CatalogList = listParam && LISTS.includes(listParam) ? listParam : 'popular';
      const page = Math.min(Math.max(parseInt(searchParams.get('page') || '1', 10) || 1, 1), MAX_PAGES);
      const q = (searchParams.get('q') || '').trim().slice(0, 100);

      // A TMDB id: look it up directly (as a movie and/or a series).
      if (/^\d+$/.test(q)) {
        const found = await Promise.all(types.map((t) => getDetailsItem(t, q).catch(() => null)));
        const items = found.filter((i): i is AdminMediaItem => i !== null);
        return NextResponse.json({ items, page: 1, totalPages: 1 });
      }

      const pages: TMDBResponse<Movie | Series>[] = await Promise.all(
        types.map((t) =>
          q ? (t === 'movie' ? searchMovies(q, page) : searchSeries(q, page)) : getCatalogPage(t, list, page)
        )
      );
      const items = interleave(pages.map((p, i) => uniqueById(p.results.map((r) => toItem(r, types[i])))));
      const totalPages = Math.min(MAX_PAGES, Math.max(1, ...pages.map((p) => p.total_pages || 0)));
      return NextResponse.json({ items, page, totalPages });
    }

    if (action === 'details') {
      const type = searchParams.get('type');
      const id = searchParams.get('id') || '';
      if ((type !== 'movie' && type !== 'tv') || !/^\d+$/.test(id)) {
        return NextResponse.json({ error: 'A valid type and numeric id are required' }, { status: 400 });
      }
      return NextResponse.json({ item: await getDetailsItem(type, id) });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status;
    if (status === 404) {
      return NextResponse.json({ error: 'Not found on TMDB' }, { status: 404 });
    }
    console.error('Admin TMDB request failed:', error);
    return NextResponse.json({ error: 'TMDB request failed' }, { status: 502 });
  }
}
