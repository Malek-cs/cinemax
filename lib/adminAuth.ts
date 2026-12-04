import crypto from 'crypto';
import { NextResponse } from 'next/server';

// Signed admin session cookie: "<base64url(payload)>.<base64url(hmac)>".
// Shared by the login route, proxy.ts and every /api/admin route.

export const ADMIN_COOKIE = 'admin_session';
export const ADMIN_SESSION_MAX_AGE = 7 * 24 * 60 * 60; // seconds

function getSecret(): string | undefined {
  return process.env.SESSION_SECRET || process.env.NEXTAUTH_SECRET;
}

function sign(payloadBase64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadBase64).digest('base64url');
}

export function createAdminToken(email: string): string | null {
  const secret = getSecret();
  if (!secret) return null;

  const now = Date.now();
  const payload = JSON.stringify({
    email,
    iat: now,
    exp: now + ADMIN_SESSION_MAX_AGE * 1000,
  });
  const payloadBase64 = Buffer.from(payload).toString('base64url');
  return `${payloadBase64}.${sign(payloadBase64, secret)}`;
}

export function verifyAdminToken(token: string | undefined | null): boolean {
  if (!token) return false;

  const secret = getSecret();
  if (!secret) return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadBase64, signature] = parts;

  const expected = Buffer.from(sign(payloadBase64, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return false;
  }

  try {
    const { exp } = JSON.parse(Buffer.from(payloadBase64, 'base64url').toString('utf-8'));
    return typeof exp === 'number' && Date.now() < exp;
  } catch {
    return false;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export function isAdminRequest(req: Request): boolean {
  return verifyAdminToken(readCookie(req, ADMIN_COOKIE));
}

/** Returns a 401 response when the request has no valid admin session, otherwise null. */
export function requireAdmin(req: Request): NextResponse | null {
  if (isAdminRequest(req)) return null;
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
