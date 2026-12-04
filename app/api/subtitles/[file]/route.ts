import { getMovieDetails, getSeriesDetails } from '@/lib/tmdb';
import { getArabicSubtitle } from '@/lib/subtitles';

// GET /api/subtitles/movie-550.vtt
// GET /api/subtitles/tv-1396-1-1.vtt   (tv-<tmdbId>-<season>-<episode>)
// Arabic subtitles as WebVTT, loaded by the external players.

const CORS = { 'Access-Control-Allow-Origin': '*' };

const imdbCache = new Map<string, string | null>();

async function getImdbId(type: 'movie' | 'tv', tmdbId: string): Promise<string | null> {
  const key = `${type}:${tmdbId}`;
  if (imdbCache.has(key)) return imdbCache.get(key) ?? null;
  try {
    const imdbId =
      type === 'movie'
        ? (await getMovieDetails(tmdbId)).imdb_id
        : (await getSeriesDetails(tmdbId)).external_ids?.imdb_id;
    const value = imdbId && /^tt\d+$/.test(imdbId) ? imdbId : null;
    imdbCache.set(key, value);
    return value;
  } catch {
    return null;
  }
}

function notFound(message: string) {
  return new Response(message, { status: 404, headers: { ...CORS, 'Content-Type': 'text/plain' } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const match = file.match(/^(?:movie-(\d+)|tv-(\d+)-(\d+)-(\d+))\.vtt$/);
  if (!match) return notFound('Use movie-<id>.vtt or tv-<id>-<season>-<episode>.vtt');

  const isMovie = Boolean(match[1]);
  const tmdbId = isMovie ? match[1] : match[2];
  const imdbId = await getImdbId(isMovie ? 'movie' : 'tv', tmdbId);
  if (!imdbId) return notFound('No IMDb id for this title');

  const vtt = await getArabicSubtitle({
    imdbId,
    season: isMovie ? undefined : Number(match[3]),
    episode: isMovie ? undefined : Number(match[4]),
  });
  if (!vtt) return notFound('No Arabic subtitles found');

  return new Response(vtt, {
    headers: {
      ...CORS,
      'Content-Type': 'text/vtt; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
