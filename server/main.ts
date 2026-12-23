/** Production entry point, compiled into the standalone binary. Requests are handled in app.ts. */
import { assets } from '#build/assets'
import start, { closeDb, getDb } from '#build/server'
import { createApp } from './app'
import { loadTls } from './tls'

const port = Number(process.env.PORT || 3000)
const certFile = process.env.TLS_CERT_FILE
const keyFile = process.env.TLS_KEY_FILE
if (Boolean(certFile) !== Boolean(keyFile)) {
  console.error('Set both TLS_CERT_FILE and TLS_KEY_FILE, or neither.')
  process.exit(1)
}
const scheme = certFile ? 'https' : 'http'

if (process.argv.includes('healthcheck')) await healthcheck()

let tls: ReturnType<typeof loadTls> | undefined
try {
  // Before the database, which should not be migrated by a server that cannot start.
  if (certFile && keyFile) tls = loadTls(certFile, keyFile)
  getDb()
} catch (error) {
  // By name, because the server bundle has a class of its own.
  const isExplained = error instanceof Error && error.name === 'StartupError'
  console.error(isExplained ? error.message : error)
  process.exit(1)
}

const server = Bun.serve({
  port,
  tls,
  ...createApp({
    assets,
    api: (request) => start.fetch(request),
    allowedHosts: process.env.METKA_ALLOWED_HOSTS,
  }),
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

/** `metka healthcheck`: probes a running instance, because the image has no shell or curl. */
async function healthcheck(): Promise<never> {
  try {
    const response = await fetch(`${scheme}://127.0.0.1:${port}/api/trpc/health`, {
      signal: AbortSignal.timeout(4000),
      // The certificate is for the public host name, not for the loopback address.
      tls: { rejectUnauthorized: false },
    })
    // Docker keeps the output of the last checks, see `docker inspect`.
    if (!response.ok) console.error(`${response.status} ${await response.text()}`)
    process.exit(response.ok ? 0 : 1)
  } catch (error) {
    console.error(error)
    process.exit(1)
  }
}
