/** @type {import('next').NextConfig} */
const isDevelopment = process.env.NODE_ENV !== 'production';

const scriptSrc = [
  "'self'",
  // Next.js injects inline bootstrap/hydration scripts (streaming SSR `self.__next_f`),
  // so 'unsafe-inline' is REQUIRED in production too — removing it blocks those scripts
  // and the app renders a blank page. 'unsafe-eval' stays dev-only.
  "'unsafe-inline'",
  ...(isDevelopment ? ["'unsafe-eval'"] : []),
  'https://challenges.cloudflare.com',
].join(' ');

const connectSrc = [
  "'self'",
  'https://challenges.cloudflare.com',
  ...(isDevelopment
    ? ['http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*']
    : []),
].join(' ');

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "manifest-src 'self'",
].join('; ');

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: contentSecurityPolicy,
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value:
      'accelerometer=(), bluetooth=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), serial=(), usb=()',
  },
];

const nextConfig = {
  // Keep development chunks isolated from `next build`. Running a production
  // build while `next dev` is active must not invalidate the browser's dev
  // chunk manifest.
  distDir: isDevelopment ? '.next-dev' : '.next',
  // Standalone output bundles only the required files for self-hosting in Docker.
  // Vercel ignores this; local `next dev` is unaffected (distDir override above).
  output: isDevelopment ? undefined : 'standalone',
  // pdf-parse (pdfjs-dist) rusak bila di-bundle webpack di server
  // ("Object.defineProperty called on non-object") — muat native via Node.
  serverExternalPackages: ['pdf-parse'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/&',
        destination: '/login',
        permanent: false,
      },
      {
        source: '/%26',
        destination: '/login',
        permanent: false,
      },
    ];
  },
};
module.exports = nextConfig;
