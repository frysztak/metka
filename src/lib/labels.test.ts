import { expect, test } from 'bun:test'
import { parseStoredRevision } from './labels'

const url = (path: string, input: unknown) =>
  `http://localhost/api/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`

test('finds the revisions of a label among stored requests', () => {
  expect(parseStoredRevision(url('labels.get', { id: 'a', revision: 4 }), 'a')).toBe(4)
  expect(parseStoredRevision(url('labels.get', { id: 'b', revision: 4 }), 'a')).toBe(null)
  expect(parseStoredRevision(url('labels.get', { id: 'a' }), 'a')).toBe(null)
  expect(parseStoredRevision(url('labels.list', { id: 'a', revision: 4 }), 'a')).toBe(null)
  expect(parseStoredRevision('http://localhost/api/trpc/labels.get?input=%7B', 'a')).toBe(null)
})
