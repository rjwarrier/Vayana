import { request } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import { securityHeaders } from './csp.ts'

/** The `_headers` file static hosts read, so the deployed policy is the one the tests ran with. */
const headersFile: Plugin = {
  name: 'vayana-headers',
  generateBundle() {
    const lines = Object.entries(securityHeaders).map(([name, value]) => `  ${name}: ${value}`)
    this.emitFile({ type: 'asset', fileName: '_headers', source: `/*\n${lines.join('\n')}\n` })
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

/** `--mode test` adds the page the browser tests drive. It is never part of a release. */
export default defineConfig(({ mode }) => ({
  appType: 'mpa', // unknown paths must be 404: the engine probes /page-cache/ and /ocr/
  plugins: [headersFile, mode === 'test' && fakeGitHub],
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
