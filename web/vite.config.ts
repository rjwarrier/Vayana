import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import { securityHeaders } from './csp.ts'
import { Folder, Offers } from './src/library/dictionaries.ts'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/** What hosts read, not browsers. */
const HostFiles = ['_headers', '.htaccess']
/** Only for hosts: always HTTPS, for a year. Only this address, as the user's other sites are not ours to decide on. */
const hostHeaders = { ...securityHeaders, 'Strict-Transport-Security': 'max-age=31536000' }

/**
 * The policy for the host, so the deployed one is the one the tests ran with: `_headers` for Netlify and Cloudflare,
 * `.htaccess` for Apache and LiteSpeed. Without mod_headers the latter gives an error, which is better than no policy.
 */
const headersFile: Plugin = {
  name: 'vayana-headers',
  generateBundle() {
    const lines = Object.entries(hostHeaders).map(([name, value]) => `  ${name}: ${value}`)
    this.emitFile({ type: 'asset', fileName: '_headers', source: `/*\n${lines.join('\n')}\n` })
    this.emitFile({
      type: 'asset', fileName: '.htaccess',
      source: `${Object.entries(hostHeaders).map(([name, value]) => `Header always set ${name} "${value}"`).join('\n')}
# Asks each time if a file is new, so an update is seen at once.
Header set Cache-Control "no-cache"

AddType text/javascript .js .mjs
AddType application/manifest+json .webmanifest
AddType image/svg+xml .svg
Options -Indexes

# The browser gives the app encryption and offline use only over HTTPS.
RewriteEngine On
RewriteCond %{HTTPS} !=on
RewriteCond %{HTTP:X-Forwarded-Proto} !=https
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
`,
    })
  },
}

/** The service worker, with the list of every file of this build. */
const serviceWorker: Plugin = {
  name: 'vayana-service-worker',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const isFile = (path: string) => /\.\w+$/.test(path) && !/\.md$|LICENSE/.test(path)
      const shared = readdirSync('public', { recursive: true }).map(path => String(path).replaceAll('\\', '/')).filter(isFile)
        // Large, and kept in IndexedDB by those who want it.
        .filter(path => !path.startsWith('dictionary/')).sort()
      const built = Object.keys(bundle).filter(path => !HostFiles.includes(path)).sort()
      const script = readFileSync('src/sw.js', 'utf8')
      const sha256 = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex')
      const hashes: Record<string, string> = {}
      for (const path of built) {
        const file = bundle[path]!
        hashes[path] = sha256(file.type === 'chunk' ? file.code : file.source)
      }
      for (const path of shared) hashes[path] = sha256(readFileSync(`public/${path}`))
      const version = sha256(script + JSON.stringify([hashes, securityHeaders])).slice(0, 16)
      if (hashes['index.html']) hashes['./'] = hashes['index.html']
      const isPdf = (path: string) => /(^|\/)pdf/.test(path)
      const list = (paths: string[]) => JSON.stringify(paths)
      this.emitFile({
        type: 'asset', fileName: 'sw.js',
        // The app is asked for as the folder it is in.
        source: `const Files = ${list(['./', ...built, ...shared.filter(path => !isPdf(path))])}
const PdfFiles = ${list(shared.filter(isPdf))}
const Hashes = ${JSON.stringify(hashes)}
const Policy = ${JSON.stringify(securityHeaders)}
const Version = '${version}'
${script}`,
      })
    },
  },
}

/** Passes /api/<port>/ on to the fake GitHub a browser test started there: the app's policy allows no other address. */
const fakeGitHub: Plugin = {
  name: 'vayana-fake-github',
  configurePreviewServer(server) {
    server.middlewares.use('/api', (from, to) => {
      const [, port, path] = /^\/(\d+)(\/.*)$/.exec(from.url!)!
      const onward = request({ host: '127.0.0.1', port, path, method: from.method, headers: from.headers }, answer => {
        to.writeHead(answer.statusCode!, answer.headers)
        answer.pipe(to)
      })
      onward.on('error', () => to.destroy())
      from.pipe(onward)
    })
  },
}

/** For the About page. Marked when the build has changes that no commit holds. */
function commit(): string {
  try {
    return execFileSync('git', ['describe', '--always', '--exclude=*', '--dirty=+'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown' // built from a copy without its history
  }
}

/** `--mode test` adds the page the browser tests drive. It is never part of a release. */
export default defineConfig(({ mode }) => ({
  appType: 'mpa', // unknown paths must be 404: the engine probes /page-cache/ and /ocr/
  plugins: [headersFile, serviceWorker, mode === 'test' && fakeGitHub],
  // The tests answer for the dictionaries themselves.
  define: { __VERSION__: JSON.stringify(version), __COMMIT__: JSON.stringify(commit()), __DICTIONARIES__: JSON.stringify(Offers.map(({ file }) => file).filter(file => mode === 'test' || existsSync(`public/${Folder}${file}`))) },
  build: {
    target: 'es2023',
    // The first with light-dark(). For older ones it is rewritten in a way that ignores the theme of the reader.
    cssTarget: ['chrome123', 'firefox120', 'safari17.5'],
    outDir: mode === 'test' ? 'dist-test' : 'dist',
    rolldownOptions: {
      input: {
        app: 'index.html', reader: 'reader.html', ...(mode === 'test' && { harness: 'tests/browser/harness.html', testApp: 'tests/browser/app.html' }),
      },
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, headers: securityHeaders },
  server: { host: '127.0.0.1' },
}))
