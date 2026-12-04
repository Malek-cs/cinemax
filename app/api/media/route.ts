import { NextResponse } from 'next/server';
import { getMovieDetails, getSeriesDetails } from '@/lib/tmdb';
import type { Series } from '@/lib/types';

// GET /api/media?id=123&type=movie|tv
// Returns the title and poster of a title. Used by "My List" to fill in
// entries that were saved without them.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id') || '';
  const type = searchParams.get('type');

  if (!/^\d+$/.test(id) || (type !== 'movie' && type !== 'tv')) {
    return NextResponse.json({ error: 'A numeric id and a type of movie or tv are required' }, { status: 400 });
  }

  try {
    const details = type === 'movie' ? await getMovieDetails(id) : await getSeriesDetails(id);
    const title = 'title' in details && details.title ? details.title : (details as Series).name;
    return NextResponse.json(
      { id: details.id, type, title, posterPath: details.poster_path ?? null },
      { headers: { 'Cache-Control': 'public, max-age=3600' } }
    );
  } catch {
    return NextResponse.json({ error: 'Media not found' }, { status: 404 });
  }
}
