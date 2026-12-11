import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === 'development';

// Origin Supabase (REST, storage foto, realtime) untuk CSP img-src / connect-src
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').origin;
  } catch {
    return '';
  }
})();
const supabaseWs = supabaseOrigin.replace(/^http/, 'ws');

// CSP tanpa nonce (sesuai docs Next "Without Nonces") supaya halaman statis / cacheComponents tetap jalan.
// Dikirim sebagai Report-Only dulu: cek console browser di semua halaman, lalu ganti key ke 'Content-Security-Policy'.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${supabaseOrigin}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs}`.trim(),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Content-Security-Policy-Report-Only', value: csp },
];

// Halaman dengan token rahasia di URL: jangan kirim URL lewat header Referer ke situs lain
const noReferrer = [{ key: 'Referrer-Policy', value: 'no-referrer' }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/r/:path*', headers: noReferrer },
      { source: '/dock/e/:path*', headers: noReferrer },
    ];
  },
  allowedDevOrigins: ['127.0.0.1'],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  // exceljs (export Excel streaming di /api/reports/shipments/export) dipakai apa adanya dari node_modules
  serverExternalPackages: ['exceljs'],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
