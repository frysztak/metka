import { afterAll, beforeAll, describe, expect, type Mock, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { openDatabase } from '@/server/db/client'
import { createTrpcHandler } from '@/server/trpc/handler'
import { type Asset, createApp, MAX_BODY_BYTES } from './app'

const SHELL = '<!doctype html><title>Metka</title>'
const SCRIPT = 'console.log("metka");'.repeat(100)

let directory: string
let server: ReturnType<typeof Bun.serve>
let warn: Mock<typeof console.warn>
const { db, sqlite } = openDatabase(':memory:')

beforeAll(async () => {
  warn = spyOn(console, 'warn').mockImplementation(() => {})
  directory = await mkdtemp(join(tmpdir(), 'metka-app-'))
  const write = async (name: string, content: string | Uint8Array<ArrayBuffer>) => {
    await Bun.write(join(directory, name), content)
    return join(directory, name)
  }
  const assets = new Map<string, Asset>([
    ['/_shell.html', { path: await write('a', SHELL), type: 'text/html;charset=utf-8', hash: 'a' }],
    [
      '/assets/x.js',
      {
        path: await write('b', SCRIPT),
        type: 'text/javascript;charset=utf-8',
        hash: 'b',
        // Not really Brotli; only the choice of the file matters here.
        br: await write('b.br', 'brotli'),
        gzip: await write('b.gz', gzipSync(SCRIPT)),
      },
    ],
  ])
  server = Bun.serve({
    port: 0,
    ...createApp({ assets, api: createTrpcHandler(() => db), allowedHosts: 'labels.example.com' }),
  })
})
afterAll(async () => {
  warn.mockRestore()
  await server.stop(true)
  await rm(directory, { recursive: true })
})

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(new URL(path, server.url), { headers, decompress: false })
const createFolder = (name: string, headers: Record<string, string> = {}) =>
  fetch(new URL('/api/trpc/folders.create', server.url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ name }),
  })
const send = async (
  headers: Record<string, string>,
  body: string | FormData | Uint8Array<ArrayBuffer>,
) =>
  (await fetch(new URL('/api/trpc/folders.create', server.url), { method: 'POST', headers, body }))
    .status
const countFolders = () => sqlite.query('SELECT * FROM folders').all().length

describe('hosts', () => {
  test('pages of a foreign host name get an explanation', async () => {
    const response = await get('/', { host: 'evil.test:3000' })
    expect(response.status).toBe(403)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    const body = await response.text()
    expect(body).toContain('"evil.test:3000"')
    expect(body).toContain('METKA_ALLOWED_HOSTS=evil.test')
  })

  test('the API and files are protected too', async () => {
    const foreign = { host: 'evil.test', origin: 'http://evil.test' }
    expect((await createFolder('Rebound', foreign)).status).toBe(403)
    expect((await get('/api/trpc/folders.list', foreign)).status).toBe(403)
    expect((await get('/assets/x.js', foreign)).status).toBe(403)
    expect(countFolders()).toBe(0)
  })

  test('X-Forwarded-Host is not trusted', async () => {
    const headers = { host: 'evil.test', 'x-forwarded-host': 'localhost' }
    expect((await get('/', headers)).status).toBe(403)
  })

  test('local and configured hosts are fine', async () => {
    const hosts = ['localhost', '192.168.1.2:3000', '[::1]:3000', 'nas', 'labels.example.com']
    const statuses = await Promise.all(hosts.map(async (host) => (await get('/', { host })).status))
    expect(statuses).toEqual([200, 200, 200, 200, 200])
  })
})

describe('changes', () => {
  test('from the app itself are accepted', async () => {
    const same = { origin: server.url.origin, 'sec-fetch-site': 'same-origin' }
    expect((await createFolder('Same origin', same)).status).toBe(200)
    // Not a browser.
    expect((await createFolder('No origin')).status).toBe(200)
    // Behind a proxy that ends HTTPS and passes on the host.
    const proxied = { host: 'labels.example.com', origin: 'https://labels.example.com' }
    expect((await createFolder('Proxied', proxied)).status).toBe(200)
  })

  test('from other sites are refused', async () => {
    const before = countFolders()
    const cases: Record<string, string>[] = [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'http://evil.test' },
      { origin: 'null' },
      { origin: `http://localhost:${Number(server.port) + 1}` },
      // Host rewritten by a proxy.
      { host: 'metka:3000', origin: 'https://labels.example.com', 'sec-fetch-site': 'same-origin' },
    ]
    const responses = await Promise.all(cases.map((headers) => createFolder('Foreign', headers)))
    expect(responses.map((response) => response.status)).toEqual(cases.map(() => 403))
    expect(await responses[0]?.json()).toMatchObject({ error: { data: { code: 'FORBIDDEN' } } })
    expect(countFolders()).toBe(before)
  })

  test('must be JSON', async () => {
    const body = '{"name":"Type"}'
    const form = new FormData()
    form.set('name', 'Form')
    expect(await send({ 'Content-Type': 'Application/JSON; charset=utf-8' }, body)).toBe(200)
    expect(await send({ 'Content-Type': 'text/plain' }, body)).toBe(415)
    expect(await send({ 'Content-Type': 'application/x-www-form-urlencoded' }, body)).toBe(415)
    expect(await send({}, form)).toBe(415)
    expect(await send({}, new TextEncoder().encode(body))).toBe(415)
  })

  test('are limited in size', async () => {
    const statusLine = await new Promise<string>((resolve, reject) => {
      const socket = connect(Number(server.port), 'localhost', () => {
        socket.write(
          'POST /api/trpc/folders.create HTTP/1.1\r\nHost: localhost\r\n' +
            `Content-Type: application/json\r\nContent-Length: ${MAX_BODY_BYTES + 1}\r\n\r\n`,
        )
      })
      socket.once('data', (data) => {
        resolve(data.toString().split('\r\n')[0] ?? '')
        socket.destroy()
      })
      socket.once('error', reject)
    })
    expect(statusLine).toContain('413')
  })
})

describe('API errors', () => {
  test('unknown paths and methods get JSON, not the app', async () => {
    for (const path of ['/api', '/api/nope', '/api/trpc/nope.nope']) {
      // oxlint-disable-next-line no-await-in-loop
      const response = await get(path)
      expect(response.status).toBe(404)
      expect(response.headers.get('content-type')).toStartWith('application/json')
      // oxlint-disable-next-line no-await-in-loop
      expect(await response.json()).toMatchObject({ error: { data: { code: 'NOT_FOUND' } } })
    }
    const put = await fetch(new URL('/api/trpc/health', server.url), { method: 'PUT' })
    expect(put.status).toBe(405)
    expect((await get('/api/trpc/folders.create')).status).toBe(405)
  })

  test('say nothing about the inside', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {})
    sqlite.run('ALTER TABLE printers RENAME TO printers_gone')
    const response = await get('/api/trpc/printers.list')
    sqlite.run('ALTER TABLE printers_gone RENAME TO printers')
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: {
        message: 'Internal server error',
        code: -32603,
        data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500, path: 'printers.list' },
      },
    })
    expect(Bun.inspect(log.mock.calls)).toContain('no such table')
    log.mockRestore()
    const missing = await get('/api/trpc/labels.get?input={"id":"x"}')
    expect(await missing.text()).not.toContain('stack')
  })
})

test('health tells when writing fails, and when it works again', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => {})
  const health = async () => (await get('/api/trpc/health')).status
  sqlite.run('PRAGMA query_only = ON')
  expect(await health()).toBe(200)
  expect((await createFolder('Read-only')).status).toBe(500)
  expect(await health()).toBe(503)
  expect(await (await get('/api/trpc/health')).text()).toContain('database cannot be written')
  sqlite.run('PRAGMA query_only = OFF')
  expect(await health()).toBe(200)
  log.mockRestore()
})

describe('files', () => {
  test('client-side routes get the shell, which no other page may frame', async () => {
    const response = await get('/labels/abc')
    expect(await response.text()).toBe(SHELL)
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'text/html;charset=utf-8',
      'cache-control': 'no-cache',
      'content-security-policy': "frame-ancestors 'none'",
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
    })
    expect((await get('/missing.js')).status).toBe(404)
    expect((await fetch(server.url, { method: 'POST' })).status).toBe(405)
  })

  test('are sent compressed if the client can read it', async () => {
    const encodingFor = async (accepted: string) => {
      const response = await get('/assets/x.js', { 'accept-encoding': accepted })
      expect(response.headers.get('vary')).toBe('Accept-Encoding')
      return response.headers.get('content-encoding')
    }
    expect(await encodingFor('gzip, deflate, br, zstd')).toBe('br')
    expect(await encodingFor('gzip, br;q=0')).toBe('gzip')
    expect(await encodingFor('br;q=0.5')).toBe('br')
    expect(await encodingFor('identity')).toBeNull()
    const gzipped = await get('/assets/x.js', { 'accept-encoding': 'gzip' })
    expect(Buffer.from(Bun.gunzipSync(await gzipped.arrayBuffer())).toString()).toBe(SCRIPT)
    expect(gzipped.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect((await get('/')).headers.get('vary')).toBeNull()
  })

  test('are not sent again while unchanged', async () => {
    const etag = (await get('/')).headers.get('etag') ?? ''
    expect(etag).toBe('"a"')
    for (const header of [etag, `W/${etag}`, `"x", ${etag}`, '*']) {
      // oxlint-disable-next-line no-await-in-loop
      const response = await get('/', { 'if-none-match': header })
      expect(response.status).toBe(304)
      expect(response.headers.get('etag')).toBe(etag)
      expect(response.headers.get('cache-control')).toBe('no-cache')
    }
    expect((await get('/', { 'if-none-match': '"old"' })).status).toBe(200)
    // Each encoding is a file of its own.
    const encoded = { 'accept-encoding': 'gzip', 'if-none-match': '"b"' }
    expect((await get('/assets/x.js', encoded)).status).toBe(200)
  })
})
