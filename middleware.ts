import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'vcp_session';

const PUBLIC_PATHS = ['/', '/login'];
// '/r/' = report evidence publik (akses dikontrol token acak, lihat lib/reports/shareLinks.ts)
// '/dock/register' = form registrasi kedatangan driver (publik, QR di pos security; API-nya divalidasi + rate limit)
// '/dock/e/' = link evidence driver per kedatangan (token acak dibuat security, lihat lib/dock/data.ts)
const PUBLIC_PREFIXES = ['/r/', '/tools/hioki', '/dock/register', '/api/dock/register', '/dock/e/', '/api/dock/e/', '/api/auth/login', '/api/auth/session', '/_next', '/favicon.ico'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    /\.(svg|png|jpg|jpeg|gif|webp|ico|css|js)$/.test(pathname)
  ) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!sessionToken) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};