import { NextResponse, type NextRequest } from 'next/server';

// Next 16: file "middleware" diganti "proxy" (runtime Node.js).
// Proxy hanya cek optimistik (cookie ada & formatnya benar). Validasi sesi + role yang sebenarnya
// dilakukan di server: requireApiAuth() untuk /api/*, <RoleGuard> untuk halaman.

const SESSION_COOKIE_NAME = 'vcp_session';
const SESSION_TOKEN_RE = /^[a-f0-9]{64}$/;

const PUBLIC_PATHS = ['/', '/login'];
// '/r/' = report evidence publik (akses dikontrol token acak, lihat lib/reports/shareLinks.ts)
// '/dock/register' = form registrasi kedatangan driver (publik, QR di pos security; API-nya divalidasi + rate limit)
// '/dock/e/' = link evidence driver per kedatangan (token acak dibuat security, lihat lib/dock/data.ts)
const PUBLIC_PREFIXES = ['/r/', '/dock/register', '/api/dock/register', '/dock/e/', '/api/dock/e/', '/api/auth/login', '/api/auth/session'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Tolak request yang mengubah data dari origin lain (CSRF), sebagai lapisan tambahan di atas SameSite=Lax */
function isCrossSiteMutation(request: NextRequest): boolean {
  if (SAFE_METHODS.has(request.method)) return false;
  const origin = request.headers.get('origin');
  if (origin) {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host;
    try {
      return new URL(origin).host !== host;
    } catch {
      return true;
    }
  }
  // Tanpa Origin: browser modern tetap mengirim Sec-Fetch-Site; klien non-browser tidak membawa cookie sesi secara otomatis
  return request.headers.get('sec-fetch-site') === 'cross-site';
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/api/') && isCrossSiteMutation(request)) {
    return NextResponse.json({ error: 'Cross-site request rejected.' }, { status: 403 });
  }

  if (PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!sessionToken || !SESSION_TOKEN_RE.test(sessionToken)) {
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
  // Lewati aset Next & file statis di /public (gambar) supaya halaman publik / login tetap tampil
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
