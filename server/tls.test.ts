import { afterAll, beforeAll, expect, test } from 'bun:test'
import { generateKeyPairSync } from 'node:crypto'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTls } from './tls'

/** Self-signed for localhost, valid until 2126. Only used here. */
const CERT = `-----BEGIN CERTIFICATE-----
MIIBXjCCAQSgAwIBAgIUSKoLOFZ+miV92Mw0ZNh5D7Qn9T8wCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIyMzE0MTEzOFoYDzIxMjYxMTI5
MTQxMTM4WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAAR1IPoRzxvxItplkXB1WH/D1K2mpDKk23naUE3Ol3uy82/cAS1nF1Xw
S6VscaknLWLIOp+UpY5dSQEURS5hZ3LsozIwMDAdBgNVHQ4EFgQUETiPaB8Xz9zv
AEBoPXnJeRdKw7MwDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiAa
nXfJZ1fRVlPnqaYNErnwD8GLbOEl7DCObnoLTEjdtQIhAOU465Ooq/HkR52gIjIq
B07oiQwYfSsNHrZyzi+ULLJT
-----END CERTIFICATE-----
`
const KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgyJuYS/huxaBWXp5V
43unJ0aqBbJODwnhiJyVrMiUUu6hRANCAAR1IPoRzxvxItplkXB1WH/D1K2mpDKk
23naUE3Ol3uy82/cAS1nF1XwS6VscaknLWLIOp+UpY5dSQEURS5hZ3Ls
-----END PRIVATE KEY-----
`

let directory: string
const path = (name: string) => join(directory, name)
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'metka-tls-'))
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
  const files = {
    'cert.pem': CERT,
    'key.pem': KEY,
    'other.pem': other.export({ type: 'pkcs8', format: 'pem' }),
    'encrypted.pem': other.export({
      type: 'pkcs8',
      format: 'pem',
      cipher: 'aes-256-cbc',
      passphrase: 'x',
    }),
    'text.pem': 'not a certificate',
    'damaged-cert.pem': CERT.replace(/\n.{20}/, '\n'),
    'damaged-key.pem': KEY.replace(/\n.{20}/, '\n'),
    'locked.pem': KEY,
  }
  await Promise.all(Object.entries(files).map(([name, text]) => Bun.write(path(name), text)))
  await chmod(path('locked.pem'), 0)
})
afterAll(() => rm(directory, { recursive: true }))

test('a certificate and its key are accepted', async () => {
  const tls = loadTls(path('cert.pem'), path('key.pem'))
  const server = Bun.serve({ port: 0, tls, fetch: () => new Response('ok') })
  const response = await fetch(server.url, { tls: { rejectUnauthorized: false } })
  expect(await response.text()).toBe('ok')
  await server.stop(true)
})

test.each([
  ['missing.pem', 'key.pem', 'TLS_CERT_FILE', 'does not exist'],
  ['cert.pem', 'missing.pem', 'TLS_KEY_FILE', 'does not exist'],
  ['cert.pem', '.', 'TLS_KEY_FILE', 'is a directory'],
  ['text.pem', 'key.pem', 'TLS_CERT_FILE', 'not a PEM certificate'],
  ['key.pem', 'cert.pem', 'TLS_CERT_FILE', 'not a PEM certificate'],
  ['cert.pem', 'text.pem', 'TLS_KEY_FILE', 'not a PEM private key'],
  ['damaged-cert.pem', 'key.pem', 'TLS_CERT_FILE', 'damaged'],
  ['cert.pem', 'damaged-key.pem', 'TLS_KEY_FILE', 'damaged'],
  ['cert.pem', 'encrypted.pem', 'TLS_KEY_FILE', 'passphrase'],
  ['cert.pem', 'other.pem', 'TLS_KEY_FILE', 'does not belong to the certificate'],
  // root may read everything.
  ...(process.getuid?.() === 0 ? [] : [['cert.pem', 'locked.pem', 'TLS_KEY_FILE', 'not readable']]),
])('%s with %s names %s', (cert = '', key = '', variable = '', reason = '') => {
  let message = ''
  try {
    loadTls(path(cert), path(key))
  } catch (error) {
    if (error instanceof Error && error.name === 'StartupError') message = error.message
  }
  expect(message).toStartWith(`${variable}=${path(variable === 'TLS_CERT_FILE' ? cert : key)}: `)
  expect(message).toContain(reason)
  expect(message).not.toContain('\n')
})
