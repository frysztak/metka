/**
 * Production entry point, compiled into the standalone binary. Serves the embedded client build,
 * forwards API requests to the TanStack Start handler and falls back to the SPA shell.
 */
import { assets } from '../dist/assets.gen'
import start, { closeDb, getDb } from '../dist/server/server.js'

const SHELL_PATH = '/_shell.html'
const SERVER_PREFIXES = ['/api/', '/_serverFn/']

const port = Number(process.env.PORT || 3000)
const certFile = process.env.TLS_CERT_FILE
const keyFile = process.env.TLS_KEY_FILE
if (Boolean(certFile) !== Boolean(keyFile)) {
  console.error('Set both TLS_CERT_FILE and TLS_KEY_FILE, or neither.')
  process.exit(1)
}
const tls = certFile && keyFile ? { cert: Bun.file(certFile), key: Bun.file(keyFile) } : undefined
const scheme = tls ? 'https' : 'http'

if (process.argv.includes('healthcheck')) await healthcheck()

getDb()

const server = Bun.serve({
  port,
  tls,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (SERVER_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return start.fetch(request)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 })
    }
    if (assets.has(pathname)) return serveAsset(pathname)
    // Missing files must not be answered with HTML; everything else is a client-side route.
    if (/\.\w+$/.test(pathname)) return new Response('Not found', { status: 404 })
    return serveAsset(SHELL_PATH)
  },
})
console.log(`Metka is listening on ${scheme}://localhost:${server.port}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void server.stop().finally(() => {
      closeDb()
      process.exit(0)
    })
  })
}

function serveAsset(pathname: string): Response {
  const file = assets.get(pathname)
  if (!file) return new Response('Not found', { status: 404 })
  return new Response(Bun.file(file.path), {
    headers: {
      'Content-Type': file.type,
      // Vite puts content-hashed files in /assets; the rest keeps its name between releases.
      'Cache-Control': pathname.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** `metka healthcheck`: probes a running instance, because the image has no shell or curl. */
async function healthcheck(): Promise<never> {
  try {
    const response = await fetch(`${scheme}://127.0.0.1:${port}/api/trpc/health`, {
      signal: AbortSignal.timeout(4000),
      // The certificate is for the public host name, not for the loopback address.
      tls: { rejectUnauthorized: false },
    })
    process.exit(response.ok ? 0 : 1)
  } catch (error) {
    console.error(error)
    process.exit(1)
  }
}
