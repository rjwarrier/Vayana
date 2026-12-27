/**
 * The policy every page of the app is served with (DESIGN.md 4.4). Book sections are blob: documents that inherit it,
 * so nothing here may allow inline script. `public/_headers` is generated from this: see vite.config.ts.
 */
export const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline' blob:", // books rely on inline styles
  "img-src 'self' blob: data:",
  "font-src 'self' blob: data:",
  "media-src blob:",
  "frame-src 'self' blob:",
  "connect-src 'self' blob: https://api.github.com",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join('; ')

export const securityHeaders: Record<string, string> = {
  'Content-Security-Policy': contentSecurityPolicy,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}
