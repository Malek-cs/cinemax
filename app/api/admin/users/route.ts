import { NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { requireAdmin } from '@/lib/adminAuth';

const ROLES = new Set(['USER', 'ADMIN']);

// جلب قائمة المستخدمين
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const users = await db.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isBanned: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ users });
  } catch (error) {
    console.error('Failed to fetch users:', error);
    return NextResponse.json({ error: 'Failed to fetch users' }, { status: 500 });
  }
}

// تحديث حالة المستخدم أو رتبته
export async function PATCH(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const userId = typeof body?.userId === 'string' ? body.userId : '';
    const { role, isBanned } = body ?? {};

    if (!userId) {
      return NextResponse.json({ error: 'User ID is required' }, { status: 400 });
    }
    if (role !== undefined && !ROLES.has(role)) {
      return NextResponse.json({ error: 'Role must be USER or ADMIN' }, { status: 400 });
    }
    if (isBanned !== undefined && typeof isBanned !== 'boolean') {
      return NextResponse.json({ error: 'isBanned must be true or false' }, { status: 400 });
    }

    const user = await db.user.update({
      where: { id: userId },
      data: {
        ...(role !== undefined && { role }),
        ...(isBanned !== undefined && { isBanned }),
      },
      select: { id: true, role: true, isBanned: true },
    });

    return NextResponse.json({ success: true, user });
  } catch (error) {
    console.error('Failed to update user:', error);
    return NextResponse.json({ error: 'Failed to update user' }, { status: 500 });
  }
}
