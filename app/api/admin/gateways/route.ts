import { NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { requireAdmin } from '@/lib/adminAuth';
import { DEFAULT_GATEWAYS, isValidPattern, missingPlaceholders } from '@/lib/servers';

function cleanText(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// Error message for a pattern that is not a URL or lacks the id / season / episode placeholders.
function patternError(pattern: string, type: 'movie' | 'tv'): string | null {
  const label = type === 'movie' ? 'Movie URL' : 'TV URL';
  if (!isValidPattern(pattern)) return `${label} must be a valid http(s) URL`;
  const missing = missingPlaceholders(pattern, type);
  return missing.length > 0 ? `${label} must contain ${missing.join(', ')}` : null;
}

// 1. جلب السيرفرات (GET)
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const gateways = await db.streamGateway.findMany({
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    return NextResponse.json({ gateways });
  } catch (error) {
    console.error('Failed to fetch gateways:', error);
    return NextResponse.json({ error: 'Failed to fetch gateways' }, { status: 500 });
  }
}

// 2. إضافة سيرفر جديد (POST)
//    { name, moviePattern, tvPattern }  أو  { seedDefaults: true } لإضافة السيرفرات الافتراضية
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const last = await db.streamGateway.findFirst({ orderBy: { order: 'desc' } });
    let nextOrder = (last?.order ?? 0) + 1;

    if (body.seedDefaults === true) {
      const existing = await db.streamGateway.findMany({ select: { moviePattern: true } });
      const existingPatterns = new Set(existing.map((g) => g.moviePattern));
      const missing = DEFAULT_GATEWAYS.filter((g) => !existingPatterns.has(g.moviePattern));

      for (const g of missing) {
        await db.streamGateway.create({ data: { ...g, order: nextOrder++ } });
      }
      return NextResponse.json({ success: true, added: missing.length });
    }

    const name = cleanText(body.name, 80);
    const moviePattern = cleanText(body.moviePattern);
    const tvPattern = cleanText(body.tvPattern);

    if (!name || !moviePattern || !tvPattern) {
      return NextResponse.json({ error: 'Name, movie pattern and TV pattern are required' }, { status: 400 });
    }
    const invalid = patternError(moviePattern, 'movie') ?? patternError(tvPattern, 'tv');
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }

    // While nothing is saved the player uses the built-in servers. Save them
    // first, so adding a server adds to them instead of replacing them.
    let seeded = 0;
    if (!last) {
      for (const g of DEFAULT_GATEWAYS) {
        await db.streamGateway.create({ data: { ...g, order: nextOrder++ } });
        seeded++;
      }
    }

    const gateway = await db.streamGateway.create({
      data: { name, moviePattern, tvPattern, order: nextOrder },
    });

    return NextResponse.json({ success: true, gateway, seeded });
  } catch (error) {
    console.error('Failed to create gateway:', error);
    return NextResponse.json({ error: 'Failed to create gateway' }, { status: 500 });
  }
}

// 3. تعديل سيرفر (PATCH): { id, name?, moviePattern?, tvPattern?, isActive?, move?: 'up' | 'down' }
export async function PATCH(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const id = cleanText(body?.id, 64);
    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }

    const gateway = await db.streamGateway.findUnique({ where: { id } });
    if (!gateway) {
      return NextResponse.json({ error: 'Gateway not found' }, { status: 404 });
    }

    // تغيير الترتيب: تبديل المكان مع السيرفر المجاور
    if (body.move === 'up' || body.move === 'down') {
      const all = await db.streamGateway.findMany({
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      });
      const index = all.findIndex((g) => g.id === id);
      const swapIndex = body.move === 'up' ? index - 1 : index + 1;
      if (swapIndex >= 0 && swapIndex < all.length) {
        [all[index], all[swapIndex]] = [all[swapIndex], all[index]];
        await db.$transaction(
          all.map((g, i) => db.streamGateway.update({ where: { id: g.id }, data: { order: i + 1 } }))
        );
      }
      return NextResponse.json({ success: true });
    }

    const data: { name?: string; moviePattern?: string; tvPattern?: string; isActive?: boolean } = {};

    if (body.name !== undefined) {
      const name = cleanText(body.name, 80);
      if (!name) return NextResponse.json({ error: 'Name cannot be empty' }, { status: 400 });
      data.name = name;
    }
    for (const key of ['moviePattern', 'tvPattern'] as const) {
      if (body[key] !== undefined) {
        const pattern = cleanText(body[key]);
        const invalid = patternError(pattern, key === 'moviePattern' ? 'movie' : 'tv');
        if (invalid) {
          return NextResponse.json({ error: invalid }, { status: 400 });
        }
        data[key] = pattern;
      }
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        return NextResponse.json({ error: 'isActive must be true or false' }, { status: 400 });
      }
      data.isActive = body.isActive;
    }

    const updated = await db.streamGateway.update({ where: { id }, data });
    return NextResponse.json({ success: true, gateway: updated });
  } catch (error) {
    console.error('Failed to update gateway:', error);
    return NextResponse.json({ error: 'Failed to update gateway' }, { status: 500 });
  }
}

// 4. حذف سيرفر (DELETE ?id=)
export async function DELETE(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }

    await db.streamGateway.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete gateway:', error);
    return NextResponse.json({ error: 'Failed to delete gateway' }, { status: 500 });
  }
}
