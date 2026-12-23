/** Production build: client + server bundles, service worker, standalone executable. */
import { $ } from 'bun'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { generateSW } from 'workbox-build'

const root = join(import.meta.dir, '..')
const dist = join(root, 'dist')
const client = join(dist, 'client')
const outfile = join(dist, 'metka')

await rm(dist, { recursive: true, force: true })

// `--bun`: prerendering the SPA shell loads the server bundle, which imports `bun:sqlite`.
await $`bun --bun vite build`.cwd(root)

// Not vite-plugin-pwa: the shell only exists after TanStack Start has prerendered it, which is too
// late for a plugin of the client build.
const { count, size, warnings } = await generateSW({
  swDest: join(client, 'sw.js'),
  globDirectory: client,
  globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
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
        cacheName: 'metka-trpc',
        networkTimeoutSeconds: 5,
        cacheableResponse: { statuses: [200] },
        expiration: { maxEntries: 500, purgeOnQuotaError: true },
      },
    },
  ],
})
for (const warning of warnings) console.warn(`[sw] ${warning}`)
console.log(`[sw] precaching ${count} files, ${(size / 1024).toFixed(0)} KiB`)

// Each client file becomes a `type: "file"` import, which `--compile` embeds into the binary.
const files = [...new Bun.Glob('**/*').scanSync({ cwd: client })].toSorted()
const imports = files.map(
  (file, i) => `import f${i} from ${JSON.stringify(`./client/${file}`)} with { type: 'file' }`,
)
const entries = files.map((file, i) => {
  const type = file.endsWith('.webmanifest')
    ? 'application/manifest+json'
    : Bun.file(join(client, file)).type
  return `  [${JSON.stringify(`/${file}`)}, { path: f${i}, type: ${JSON.stringify(type)} }],`
})
await Bun.write(
  join(dist, 'assets.gen.js'),
  `${imports.join('\n')}\nexport const assets = new Map([\n${entries.join('\n')}\n])\n`,
)

await $`bun build --compile --minify --sourcemap --no-compile-autoload-bunfig --define process.env.NODE_ENV='"production"' ${join(root, 'server/main.ts')} --outfile ${outfile}`.cwd(
  root,
)
console.log(`[bin] ${outfile} ${(Bun.file(outfile).size / 1024 / 1024).toFixed(1)} MiB`)
