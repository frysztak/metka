import { afterEach, beforeEach, expect, type Mock, spyOn, test } from 'bun:test'
import { createGuard, createHostCheck, parseHostname } from './guard'

let warn: Mock<typeof console.warn>
beforeEach(() => {
  warn = spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => warn.mockRestore())

test('host names without port, in one notation', () => {
  expect(parseHostname('LocalHost:3000')).toBe('localhost')
  expect(parseHostname('metka.lan.')).toBe('metka.lan')
  expect(parseHostname('[::1]:3000')).toBe('[::1]')
  expect(parseHostname('0x7f.1')).toBe('127.0.0.1')
  for (const host of ['', 'a b', 'x@localhost', 'localhost/x', 'localhost:port', '[::1']) {
    expect(parseHostname(host)).toBeNull()
  }
})

test('local names and addresses are accepted by default', () => {
  const isAllowed = createHostCheck()
  const allowed = [
    'localhost',
    'localhost:3000',
    '127.0.0.1:3000',
    '192.168.1.20',
    '[fe80::1]:3000',
    'metka',
    'NAS:3000',
    'metka.local',
    'metka.lan',
    'metka.home.arpa',
    'metka.internal',
    'metka.localhost',
  ]
  expect(allowed.filter((host) => !isAllowed(host))).toEqual([])
  const refused = [
    '',
    'evil.test',
    'evil.test:3000',
    'localhost.evil.test',
    '192.168.1.20.evil.test',
    'evil-local',
    'metka.local.evil.test',
  ]
  expect(refused.filter(isAllowed)).toEqual(['evil-local'])
})

test('METKA_ALLOWED_HOSTS adds names', () => {
  const isAllowed = createHostCheck(' Labels.example.com, .example.org ,*.example.net:443,a/b')
  expect(warn).toHaveBeenCalledTimes(1)
  const allowed = ['labels.example.com:8443', 'example.org', 'a.b.example.org', 'x.example.net']
  expect(allowed.filter((host) => !isAllowed(host))).toEqual([])
  const refused = ['example.com', 'x.labels.example.com', 'badexample.org', 'evil.test']
  expect(refused.filter(isAllowed)).toEqual([])
  expect(isAllowed('localhost')).toBe(true)
  expect(createHostCheck('*')('evil.test')).toBe(true)
})

test('rejected hosts are logged once each, and not without end', () => {
  const guard = createGuard('')
  const request = (host: string) => guard(new Request('http://localhost/', { headers: { host } }))
  request('evil.test')
  request('evil.test')
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0]?.[0]).toContain('"evil.test"')
  for (let i = 0; i < 200; i++) request(`${i}.test`)
  expect(warn).toHaveBeenCalledTimes(100)
})
