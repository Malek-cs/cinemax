import { NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { requireAdmin } from '@/lib/adminAuth';
import { isSafeHttpUrl } from '@/lib/servers';

const MAX_SERVERS = 10;

function positiveInt(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

// 1. قائمة السيرفرات المخصصة (GET ?tmdbId=&mediaType=)
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const { searchParams } = new URL(req.url);
    const tmdbId = positiveInt(searchParams.get('tmdbId'));
    const mediaType = searchParams.get('mediaType');

    const overrides = await db.customStreamOverride.findMany({
      where: {
        ...(tmdbId ? { tmdbId } : {}),
        ...(mediaType === 'movie' || mediaType === 'tv' ? { mediaType } : {}),
      },
      orderBy: [{ updatedAt: 'desc' }],
    });
    return NextResponse.json({ overrides });
  } catch (error) {
    console.error('Failed to fetch custom streams:', error);
    return NextResponse.json({ error: 'Failed to fetch custom streams' }, { status: 500 });
  }
}

// 2. حفظ السيرفرات المخصصة لعمل معيّن (POST)
//    تستبدل أي سيرفرات محفوظة سابقاً لنفس الفيلم أو نفس الحلقة.
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const tmdbId = positiveInt(body?.tmdbId);
    const mediaType = body?.mediaType;
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';

    if (!tmdbId || (mediaType !== 'movie' && mediaType !== 'tv') || !title) {
      return NextResponse.json({ error: 'A valid TMDB ID, type and title are required' }, { status: 400 });
    }

    const season = mediaType === 'tv' ? positiveInt(body.season) : null;
    const episode = mediaType === 'tv' ? positiveInt(body.episode) : null;
    if (mediaType === 'tv' && (!season || !episode)) {
      return NextResponse.json({ error: 'Season and episode are required for TV series' }, { status: 400 });
    }

    const rawServers: unknown[] = Array.isArray(body.servers) ? body.servers : [];
    const servers = rawServers
      .map((s) => {
        const item = s as { name?: unknown; url?: unknown };
        return {
          name: typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '',
          url: typeof item.url === 'string' ? item.url.trim() : '',
        };
      })
      .filter((s) => s.url);

    if (servers.length === 0) {
      return NextResponse.json({ error: 'Add at least one server URL' }, { status: 400 });
    }
    if (servers.length > MAX_SERVERS) {
      return NextResponse.json({ error: `At most ${MAX_SERVERS} servers are allowed` }, { status: 400 });
    }
    const invalid = servers.find((s) => !isSafeHttpUrl(s.url) || s.url.length > 1000);
    if (invalid) {
      return NextResponse.json({ error: `Invalid URL: ${invalid.url.slice(0, 100)}` }, { status: 400 });
    }

    const where = { tmdbId, mediaType, season, episode };
    await db.$transaction([
      db.customStreamOverride.deleteMany({ where }),
      ...servers.map((s, i) =>
        db.customStreamOverride.create({
          data: { ...where, title, serverName: s.name || `Server ${i + 1}`, customUrl: s.url },
        })
      ),
    ]);

    return NextResponse.json({ success: true, saved: servers.length });
  } catch (error) {
    console.error('Failed to save custom streams:', error);
    return NextResponse.json({ error: 'Failed to save custom streams' }, { status: 500 });
  }
}

// 3. حذف سيرفر مخصص (DELETE ?id=)
export async function DELETE(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }
    await db.customStreamOverride.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete custom stream:', error);
    return NextResponse.json({ error: 'Failed to delete custom stream' }, { status: 500 });
  }
}
