import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ADMIN_COOKIE, verifyAdminToken } from '@/lib/adminAuth';
import { getMaintenanceMode } from '@/lib/settings';

const PUBLIC_ADMIN_APIS = new Set(['/api/admin/login', '/api/admin/logout']);

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAdmin = verifyAdminToken(request.cookies.get(ADMIN_COOKIE)?.value);

  // 1. Admin API: every route except login/logout needs an admin session.
  //    (Each route also checks this itself; this is the first line of defence.)
  if (pathname.startsWith('/api/admin')) {
    if (PUBLIC_ADMIN_APIS.has(pathname) || isAdmin) return NextResponse.next();
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // 2. Admin pages.
  if (pathname === '/admin/login') {
    return isAdmin ? NextResponse.redirect(new URL('/admin', request.url)) : NextResponse.next();
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (isAdmin) return NextResponse.next();
    const response = NextResponse.redirect(new URL('/admin/login', request.url));
    response.cookies.delete(ADMIN_COOKIE);
    return response;
  }

  // 3. Public pages: show the maintenance screen when it is switched on.
  //    Signed-in admins can still browse the site to check it.
  if (!isAdmin && pathname !== '/maintenance' && (await getMaintenanceMode())) {
    return NextResponse.rewrite(new URL('/maintenance', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/api/admin/:path*',
    // All pages except API routes, Next.js internals and static files.
    '/((?!api|_next/static|_next/image|favicon.ico|icon|apple-icon|manifest.json|.*\\.[a-zA-Z0-9]+$).*)',
  ],
};
