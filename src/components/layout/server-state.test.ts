import { expect, test } from 'bun:test'
import { TRPCClientError } from '@trpc/client'
import { getServerState } from './server-state'

const apiError = (code: string, httpStatus: number) =>
  TRPCClientError.from({ error: { message: code, code: -32000, data: { code, httpStatus } } })
const unwritable = apiError('SERVICE_UNAVAILABLE', 503)
const unreachable = TRPCClientError.from(new TypeError('Failed to fetch'))

const success = { isError: false, isPending: false, errorUpdateCount: 0 }
const failure = { isError: true, isPending: false, errorUpdateCount: 1 }
const firstCheck = { isError: false, isPending: true, errorUpdateCount: 0 }
const checkingAgain = { isError: false, isPending: true, errorUpdateCount: 3 }

test('tells a server that cannot save from one that does not answer', () => {
  expect(getServerState(failure, unwritable)).toBe('unwritable')
  expect(getServerState(failure, unreachable)).toBe('unreachable')
  // The page of a proxy instead of an answer from the API.
  expect(getServerState(failure, TRPCClientError.from(new SyntaxError('<html>')))).toBe(
    'unreachable',
  )
  expect(getServerState(failure, apiError('INTERNAL_SERVER_ERROR', 500))).toBe('unreachable')
})

test('keeps the state while checking again', () => {
  expect(getServerState(checkingAgain, unwritable)).toBe('unwritable')
  expect(getServerState(checkingAgain, unreachable)).toBe('unreachable')
})

test('is fine before the first answer and after a good one, whatever was before', () => {
  expect(getServerState(firstCheck, null)).toBe('ok')
  expect(getServerState({ ...success, errorUpdateCount: 3 }, unwritable)).toBe('ok')
})
