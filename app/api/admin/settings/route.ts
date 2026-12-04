import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { getMaintenanceMode, setMaintenanceMode } from '@/lib/settings';

// جلب الإعدادات الحالية من قاعدة البيانات
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  return NextResponse.json({ maintenanceMode: await getMaintenanceMode() });
}

// حفظ الإعدادات عند الضغط على زر Save
export async function PATCH(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    if (typeof body?.maintenanceMode !== 'boolean') {
      return NextResponse.json({ error: 'maintenanceMode must be true or false' }, { status: 400 });
    }

    await setMaintenanceMode(body.maintenanceMode);
    return NextResponse.json({ success: true, maintenanceMode: body.maintenanceMode });
  } catch (error) {
    console.error('Failed to update settings:', error);
    return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
  }
}
