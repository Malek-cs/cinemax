import { NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { DEFAULT_GATEWAYS, buildSources, isSafeHttpUrl } from '@/lib/servers';
import type { GatewayPattern, StreamSource } from '@/lib/servers';

function positiveInt(value: string | null, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tmdbId = searchParams.get('tmdbId') ?? '';
  const type = searchParams.get('type');
  const season = positiveInt(searchParams.get('season'), 1);
  const episode = positiveInt(searchParams.get('episode'), 1);
  const imdbParam = searchParams.get('imdbId');
  const imdbId = imdbParam && /^tt\d+$/.test(imdbParam) ? imdbParam : null;

  if (!/^\d+$/.test(tmdbId) || (type !== 'movie' && type !== 'tv')) {
    return NextResponse.json({ error: 'A numeric tmdbId and a type of movie or tv are required' }, { status: 400 });
  }

  const params = { tmdbId, imdbId, season, episode, origin: new URL(req.url).origin };
  let custom: StreamSource[] = [];
  let gateways: GatewayPattern[] = [];

  try {
    // 1. السيرفرات المخصصة لهذا الفيلم / هذه الحلقة (من صفحة Add New Stream)
    const overrides = await db.customStreamOverride.findMany({
      where: {
        tmdbId: Number(tmdbId),
        mediaType: type,
        ...(type === 'tv' ? { season, episode } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    custom = overrides
      .filter((o) => isSafeHttpUrl(o.customUrl))
      .map((o) => ({ name: o.serverName, url: o.customUrl }));

    // 2. السيرفرات العامة المفعّلة (من صفحة Stream Gateways)
    gateways = await db.streamGateway.findMany({
      where: { isActive: true },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      select: { name: true, moviePattern: true, tvPattern: true },
    });
  } catch (error) {
    console.error('Error fetching streams from the database:', error);
  }

  // 3. السيرفرات الافتراضية إذا لم يتم إعداد أي سيرفر في قاعدة البيانات
  if (gateways.length === 0) gateways = DEFAULT_GATEWAYS;

  // السيرفرات المخصصة أولاً، ثم العامة كبدائل احتياطية (بدون تكرار)
  const seen = new Set<string>();
  const servers = [...custom, ...buildSources(gateways, type, params)].filter((s) =>
    seen.has(s.url) ? false : (seen.add(s.url), true)
  );

  return NextResponse.json({ servers });
}
