import { db } from '@/lib/prisma';

// Platform settings stored in the SiteSetting table.

const MAINTENANCE_KEY = 'maintenanceMode';

// proxy.ts checks maintenance mode on every page request, so keep the value in
// memory for a few seconds instead of hitting the database each time.
const CACHE_TTL_MS = 5000;
let cached: { value: boolean; at: number } | null = null;

export async function getMaintenanceMode(): Promise<boolean> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  try {
    const row = await db.siteSetting.findUnique({ where: { key: MAINTENANCE_KEY } });
    const value = row?.value === 'true';
    cached = { value, at: Date.now() };
    return value;
  } catch (error) {
    console.error('Failed to read maintenance mode:', error);
    return false;
  }
}

export async function setMaintenanceMode(enabled: boolean): Promise<void> {
  const value = enabled ? 'true' : 'false';
  await db.siteSetting.upsert({
    where: { key: MAINTENANCE_KEY },
    update: { value },
    create: { key: MAINTENANCE_KEY, value },
  });
  cached = { value: enabled, at: Date.now() };
}
