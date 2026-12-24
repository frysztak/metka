/** Production build: client + server bundles, service worker, standalone executable. */
import { $ } from 'bun'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import { generateSW } from 'workbox-build'
import { apiCacheName, renderApiCacheCleanup } from './api-cache'

const root = join(import.meta.dir, '..')
const dist = join(root, 'dist')
const client = join(dist, 'client')
const outfile = join(dist, 'metka')

await rm(dist, { recursive: true, force: true })

// `--bun`: prerendering the SPA shell loads the server bundle, which imports `bun:sqlite`.
await $`bun --bun vite build`.cwd(root)

// Not vite-plugin-pwa: the shell only exists after TanStack Start has prerendered it, which is too
// late for a plugin of the client build.
const cleanupScript = 'sw-cleanup.js'
await Bun.write(join(client, cleanupScript), renderApiCacheCleanup())
const { count, size, warnings } = await generateSW({
  swDest: join(client, 'sw.js'),
  globDirectory: client,
  globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
  globIgnores: [cleanupScript],
  importScripts: [`/${cleanupScript}`],
  dontCacheBustURLsMatching: /^assets\//,
  maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
  sourcemap: false,
  // A new version waits until the user accepts it (src/lib/pwa.ts), so open work is never lost.
  skipWaiting: false,
  clientsClaim: true,
  cleanupOutdatedCaches: true,
  navigateFallback: '/_shell.html',
  navigateFallbackDenylist: [/^\/api\//, /^\/_serverFn\//],
  runtimeCaching: [
    {
      // `health` tells whether the server is reachable, so it must never come from a cache.
      urlPattern: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname.startsWith('/api/trpc/') && url.pathname !== '/api/trpc/health',
      method: 'GET',
      handler: 'NetworkFirst',
      options: {
        cacheName: apiCacheName,
        networkTimeoutSeconds: 5,
        cacheableResponse: { statuses: [200] },
        expiration: { maxEntries: 500, purgeOnQuotaError: true },
      },
    },
  ],
})
for (const warning of warnings) console.warn(`[sw] ${warning}`)
console.log(`[sw] precaching ${count} files, ${(size / 1024).toFixed(0)} KiB`)

// Each client file becomes a `type: "file"` import, which `bun compile` embeds into the binary. Text
// is embedded in compressed form as well, so that nothing has to be compressed while serving.
// Browsers accept Brotli only over HTTPS and on localhost, hence gzip too.
const COMPRESSIBLE = /\.(?:css|html|js|json|svg|webmanifest)$/
const compressors = {
  br: (data: Buffer) =>
    promisify(brotliCompress)(data, {
      params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
    }),
  gzip: (data: Buffer) => promisify(gzip)(data, { level: constants.Z_BEST_COMPRESSION }),
}
const files = [...new Bun.Glob('**/*').scanSync({ cwd: client })].toSorted()
const assets = await Promise.all(
  files.map(async (file, i) => {
    const source = Bun.file(join(client, file))
    const data = Buffer.from(await source.arrayBuffer())
    const type = file.endsWith('.webmanifest') ? 'application/manifest+json' : source.type
    const hash = new Bun.CryptoHasher('sha256').update(data).digest('base64url').slice(0, 22)
    const imports = [importFile(`f${i}`, `client/${file}`)]
    const fields = [`path: f${i}`, `type: ${JSON.stringify(type)}`, `hash: '${hash}'`]
    if (COMPRESSIBLE.test(file)) {
      await Promise.all(
        (['br', 'gzip'] as const).map(async (encoding) => {
          const compressed = await compressors[encoding](data)
          if (compressed.length > data.length * 0.9) return
          const path = `compressed/${file}.${encoding}`
          await Bun.write(join(dist, path), compressed)
          imports.push(importFile(`${encoding}${i}`, path))
          fields.push(`${encoding}: ${encoding}${i}`)
        }),
      )
    }
    return { imports, entry: `  [${JSON.stringify(`/${file}`)}, { ${fields.join(', ')} }],` }
  }),
)
await Bun.write(
  join(dist, 'assets.gen.js'),
  [
    ...assets.flatMap((asset) => asset.imports),
    'export const assets = new Map([',
    ...assets.map((asset) => asset.entry),
    '])\n',
  ].join('\n'),
)

// Machine code instead of JavaScript, without the parts of Bun that the server does not use. Code
// from strings would keep nearly all of them, hence `strict`; zod does without it. If the executable
// grows, `--explain=trim` tells why. `.env` would not be read by default.
await $`bun compile --trim --minify --disallow-code-generation-from-strings=strict --compile-autoload-dotenv --define process.env.NODE_ENV='"production"' ${join(root, 'server/main.ts')} --outfile ${outfile}`.cwd(
  root,
)
console.log(`[bin] ${outfile} ${(Bun.file(outfile).size / 1024 / 1024).toFixed(1)} MiB`)

function importFile(name: string, path: string): string {
  return `import ${name} from ${JSON.stringify(`./${path}`)} with { type: 'file' }`
}
