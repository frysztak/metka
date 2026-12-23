import { expect, test } from 'bun:test'
import { createTRPCClient, httpLink } from '@trpc/client'
import { checkAnswer, DocumentProblemError } from '@/lib/labels'
import type { AppRouter } from '@/server/trpc/router'
import { getSaveFailure } from './save-errors'

/** What the real client makes of an answer. */
async function failWith(answer: () => Promise<Response>): Promise<unknown> {
  const client = createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: 'http://localhost/api/trpc',
        fetch: async () => checkAnswer(await answer()),
      }),
    ],
  })
  return client.labels.delete.mutate({ id: 'a' }).catch((error: unknown) => error)
}
const html = (status: number) => () =>
  Promise.resolve(
    new Response('<html>nginx</html>', { status, headers: { 'content-type': 'text/html' } }),
  )
const api = (code: string, httpStatus: number) => () =>
  Promise.resolve(
    Response.json(
      { error: { message: code, code: -32600, data: { code, httpStatus } } },
      { status: httpStatus },
    ),
  )
const kindOf = async (answer: () => Promise<Response>) =>
  getSaveFailure(await failWith(answer)).kind

test('tells a refusal from a server that is away', async () => {
  expect(await kindOf(() => Promise.reject(new TypeError('Failed to fetch')))).toBe('unreachable')
  expect(await kindOf(html(502))).toBe('unreachable')
  expect(await kindOf(html(429))).toBe('unreachable')
  expect(await kindOf(html(413))).toBe('too-large')
  expect(await kindOf(html(403))).toBe('refused')
  expect(await kindOf(api('BAD_REQUEST', 400))).toBe('refused')
  expect(await kindOf(api('NOT_FOUND', 404))).toBe('deleted')
})

test('knows the element that cannot be saved', () => {
  const invalid = new DocumentProblemError({ code: 'invalid', elementId: 'a' })
  expect(getSaveFailure(invalid)).toEqual({ kind: 'invalid', elementId: 'a' })
  const tooLarge = new DocumentProblemError({ code: 'too-large', elementId: null })
  expect(getSaveFailure(tooLarge)).toEqual({ kind: 'too-large' })
})

test('an error of the server itself says nothing about the label', async () => {
  expect(await kindOf(api('INTERNAL_SERVER_ERROR', 500))).toBe('server-error')
  expect(await kindOf(api('SERVICE_UNAVAILABLE', 503))).toBe('server-error')
  expect(await kindOf(api('TOO_MANY_REQUESTS', 429))).toBe('server-error')
  expect(await kindOf(html(503))).toBe('unreachable')
})
