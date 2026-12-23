import { expect, test } from 'bun:test'
import { LIMITS } from './label'
import { getSaveTimeout, parseStoredRequest } from './labels'

const url = (path: string, input: unknown) =>
  `http://localhost/api/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`
const parse = (path: string, input: unknown) => parseStoredRequest(url(path, input), 'a')

test('finds what has been stored for a label', () => {
  expect(parse('labels.get', { id: 'a', revision: 4 })).toEqual({ revision: 4 })
  expect(parse('labels.get', { id: 'a' })).toEqual({ revision: null })
  expect(parse('labels.get', { id: 'b', revision: 4 })).toBe(null)
  expect(parse('labels.list', { id: 'a', revision: 4 })).toBe(null)
  expect(parseStoredRequest('http://localhost/api/trpc/labels.get?input=%7B', 'a')).toBe(null)
})

test('the largest label may take minutes to save, a normal one half a minute', () => {
  expect(getSaveTimeout(5000)).toBeLessThan(31_000)
  expect(getSaveTimeout(LIMITS.documentLength)).toBeGreaterThan(240_000)
})
