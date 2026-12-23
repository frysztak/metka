/** Answers requests in production: API, embedded files, and the app shell for every other path. */
import { createGuard, isServerPath, secure } from '@/server/http/guard'

export interface Asset {
  path: string
  type: string
  /** Hash of the content. */
  hash: string
  /** Paths of the compressed variants, if compressing is worth it. */
  br?: string
  gzip?: string
}

export interface AppOptions {
  assets: ReadonlyMap<string, Asset>
  /** Handles `/api/trpc/`. */
  api: (request: Request) => Response | Promise<Response>
  /** Value of `METKA_ALLOWED_HOSTS`. */
  allowedHosts?: string | undefined
}

const SHELL_PATH = '/_shell.html'
/**
 * The largest request is one label (`LIMITS.documentLength` characters, up to three bytes each) or
 * one part of a backup, which is smaller (`src/lib/backup.ts`).
 */
export const MAX_BODY_BYTES = 64 * 1024 * 1024

/** Options for `Bun.serve`. */
export function createApp({ assets, api, allowedHosts }: AppOptions) {
  const guard = createGuard(allowedHosts)
  return {
    maxRequestBodySize: MAX_BODY_BYTES,
    async fetch(request: Request): Promise<Response> {
      const rejection = guard(request)
      if (rejection) return rejection
      const { pathname } = new URL(request.url)
      if (isServerPath(pathname)) return secure(await api(request))
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return text('Method not allowed', 405)
      }
      const asset = assets.get(pathname)
      if (asset) return serveAsset(request, pathname, asset)
      // Missing files must not be answered with HTML; everything else is a client-side route.
      const shell = /\.\w+$/.test(pathname) ? undefined : assets.get(SHELL_PATH)
      return shell ? serveAsset(request, SHELL_PATH, shell) : text('Not found', 404)
    },
  }
}

const text = (body: string, status: number) =>
  secure(new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))

function serveAsset(request: Request, pathname: string, asset: Asset): Response {
  const encoding = chooseEncoding(request.headers.get('accept-encoding') ?? '', asset)
  const etag = `"${asset.hash}${encoding ? `-${encoding}` : ''}"`
  const headers = new Headers({
    'Content-Type': asset.type,
    // Vite puts content-hashed files in /assets; the rest keeps its name between releases.
    'Cache-Control': pathname.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
    ETag: etag,
  })
  if (asset.br || asset.gzip) headers.set('Vary', 'Accept-Encoding')
  if (matchesEtag(request.headers.get('if-none-match'), etag)) {
    return secure(new Response(null, { status: 304, headers }))
  }
  if (encoding) headers.set('Content-Encoding', encoding)
  const path = (encoding && asset[encoding]) || asset.path
  return secure(new Response(Bun.file(path), { headers }))
}

/** The smallest variant that the client accepts. */
function chooseEncoding(accepted: string, asset: Asset): 'br' | 'gzip' | undefined {
  const codings = accepted.split(',').flatMap((part) => {
    const [name = '', ...parameters] = part.split(';').map((value) => value.trim().toLowerCase())
    return parameters.some((parameter) => /^q=0(\.0*)?$/.test(parameter)) ? [] : [name]
  })
  return (['br', 'gzip'] as const).find((name) => asset[name] && codings.includes(name))
}

/** Proxies that compress turn our tags into weak ones, which is good enough to compare. */
function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) return false
  return header.split(',').some((part) => {
    const tag = part.trim().replace(/^W\//, '')
    return tag === '*' || tag === etag
  })
}
