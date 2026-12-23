/**
 * Checks that run before anything else looks at a request. Metka has no accounts, so the browser is
 * the only thing that keeps other web pages away from the API:
 * - The `Host` check stops DNS rebinding, where a page's own domain is pointed at this server.
 * - The origin and content type checks stop pages of other sites from sending changes.
 */
const DEFAULT_SUFFIXES = ['.local', '.lan', '.home.arpa', '.internal', '.localhost']
/** Paths that must never be answered with the app shell. */
const API_PREFIX = '/api/'
const TRPC_PREFIX = '/api/trpc/'
const SERVER_FUNCTION_PREFIX = '/_serverFn/'
/** An attacker chooses the names, so the log of rejected ones has to end somewhere. */
const MAX_LOGGED = 100

export const isServerPath = (pathname: string): boolean =>
  pathname === '/api' ||
  pathname.startsWith(API_PREFIX) ||
  pathname.startsWith(SERVER_FUNCTION_PREFIX)

/** Lower case, without port and final dot; brackets stay around IPv6. `null` if it is no host. */
export function parseHostname(host: string): string | null {
  if (!host || /[\s/\\?#@]/.test(host)) return null
  try {
    return new URL(`http://${host}`).hostname.replace(/\.$/, '') || null
  } catch {
    return null
  }
}

/** Names that a public DNS server cannot point somewhere, and addresses, which need no DNS. */
function isLocalHostname(hostname: string): boolean {
  if (hostname.startsWith('[') || !hostname.includes('.')) return true
  // `URL` has already turned every notation of an IPv4 address into this one.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return true
  return DEFAULT_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
}

/**
 * @param allowedHosts Value of `METKA_ALLOWED_HOSTS`: names separated by commas, in addition to the
 * local ones. `.example.com` stands for the domain and everything below it, `*` for any host.
 */
export function createHostCheck(allowedHosts = ''): (host: string) => boolean {
  const entries = allowedHosts
    .split(',')
    .map((entry) => entry.trim().replace(/^\*\./, '.'))
    .filter(Boolean)
  if (entries.includes('*')) return () => true
  const names = new Set<string>()
  const suffixes: string[] = []
  for (const entry of entries) {
    const isSuffix = entry.startsWith('.')
    const name = parseHostname(isSuffix ? entry.slice(1) : entry)
    if (!name) {
      console.warn(`[http] METKA_ALLOWED_HOSTS: ignoring ${JSON.stringify(entry)}, not a host name`)
      continue
    }
    names.add(name)
    if (isSuffix) suffixes.push(`.${name}`)
  }
  return (host) => {
    const hostname = parseHostname(host)
    if (!hostname) return false
    return (
      isLocalHostname(hostname) ||
      names.has(hostname) ||
      suffixes.some((suffix) => hostname.endsWith(suffix))
    )
  }
}

/** Compares host and port only: behind a proxy that ends HTTPS, the scheme here is always http. */
function isSameHost(origin: string, host: string): boolean {
  try {
    const url = new URL(origin)
    // With the scheme of the origin, so that a default port is dropped on both sides.
    return url.host === new URL(`${url.protocol}//${host}`).host
  } catch {
    // `null`, the origin of sandboxed frames and local files.
    return false
  }
}

/** JSON-RPC codes, as tRPC uses them. */
const rpcCodes = {
  FORBIDDEN: -32003,
  NOT_FOUND: -32004,
  METHOD_NOT_SUPPORTED: -32005,
  UNSUPPORTED_MEDIA_TYPE: -32015,
} as const
const httpStatuses = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_SUPPORTED: 405,
  UNSUPPORTED_MEDIA_TYPE: 415,
} as const

/** An error in the form that the tRPC client understands. */
function apiError(code: keyof typeof rpcCodes, message: string): Response {
  const httpStatus = httpStatuses[code]
  return secure(
    Response.json(
      { error: { message, code: rpcCodes[code], data: { code, httpStatus } } },
      { status: httpStatus },
    ),
  )
}

/** Returns the answer to a request that must not go any further, or `null` if it is fine. */
export type Guard = (request: Request) => Response | null

export function createGuard(allowedHosts = process.env.METKA_ALLOWED_HOSTS): Guard {
  const isAllowedHost = createHostCheck(allowedHosts)
  const logged = new Set<string>()
  const logOnce = (message: string) => {
    if (logged.has(message) || logged.size >= MAX_LOGGED) return
    logged.add(message)
    console.warn(`[http] ${message}`)
  }

  return (request) => {
    // Browsers always send it; without one, Bun fills in its own address.
    const host = request.headers.get('host') ?? new URL(request.url).host
    if (!isAllowedHost(host)) {
      const shown = JSON.stringify(host.slice(0, 200))
      logOnce(`Rejected host ${shown}. To allow it, add it to METKA_ALLOWED_HOSTS.`)
      return secure(
        new Response(
          `403 Forbidden\n\nMetka does not answer requests for the host ${shown}.\n` +
            'If this is your server, add the host name to the environment variable ' +
            'METKA_ALLOWED_HOSTS and restart Metka, for example:\n\n' +
            `  METKA_ALLOWED_HOSTS=${parseHostname(host) ?? 'labels.example.com'}\n`,
          { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
        ),
      )
    }

    const { pathname } = new URL(request.url)
    if (!isServerPath(pathname)) return null
    const isTrpc = pathname.startsWith(TRPC_PREFIX)
    if (!isTrpc && !pathname.startsWith(SERVER_FUNCTION_PREFIX)) {
      return apiError('NOT_FOUND', 'There is no such API')
    }
    if (request.method === 'GET' || request.method === 'HEAD') return null

    const site = request.headers.get('sec-fetch-site')
    const origin = request.headers.get('origin')
    // `none`: started by the user, not by a page.
    if (site !== null && site !== 'same-origin' && site !== 'none') {
      return apiError('FORBIDDEN', 'Requests from other sites are not allowed')
    }
    if (origin !== null && !isSameHost(origin, host)) {
      const shown = `${JSON.stringify(origin.slice(0, 200))} to host ${JSON.stringify(host)}`
      logOnce(
        `Rejected a request from origin ${shown}. A reverse proxy must pass on the Host header.`,
      )
      return apiError('FORBIDDEN', `The origin of the request does not match the host: ${shown}`)
    }
    if (request.method !== 'POST') {
      return apiError('METHOD_NOT_SUPPORTED', 'Only GET and POST are supported')
    }
    const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (type !== 'application/json') {
      return apiError('UNSUPPORTED_MEDIA_TYPE', 'The body must be application/json')
    }
    return null
  }
}

/** Adds the security headers. HTML additionally must not be shown in frames of other pages. */
export function secure(response: Response): Response {
  // Headers of a finished response can be read-only.
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  // Not `no-referrer`, with which browsers may send `Origin: null` to our own server.
  headers.set('Referrer-Policy', 'same-origin')
  if (headers.get('content-type')?.startsWith('text/html')) {
    headers.set('Content-Security-Policy', "frame-ancestors 'none'")
    headers.set('X-Frame-Options', 'DENY')
  }
  const { status, statusText } = response
  return new Response(response.body, { status, statusText, headers })
}
