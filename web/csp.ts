import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

/**
 * The policy every page of the app is served with (DESIGN.md 4.4). Book sections are blob: documents that inherit it,
 * so nothing here may allow inline script, except the one the engine's PDF page sets its size with. A book could repeat
 * that script but not change it. `public/_headers` is generated from this: see vite.config.ts.
 */
const pdfPage = readFileSync(new URL('../reader/engine-web/src/main/assets/pdf-page.html', import.meta.url), 'utf8')
const pdfPageScript = /<script>([^]*?)<\/script>/.exec(pdfPage.replaceAll('\r\n', '\n'))![1]!

export const contentSecurityPolicy = [
  "default-src 'none'",
  `script-src 'self' 'sha256-${createHash('sha256').update(pdfPageScript).digest('base64')}'`,
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline' blob:", // books rely on inline styles
  "img-src 'self' blob: data:",
  "font-src 'self' blob: data:",
  "media-src blob:",
  "frame-src 'self' blob:",
  // Wiktionary is only asked once the user switches the dictionary on, Wikipedia when they press its button (src/library/dictionary.ts).
  "connect-src 'self' blob: https://api.github.com https://en.wiktionary.org https://*.wikipedia.org",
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
