import { expect, test } from 'bun:test'
import type { ServerState } from '@/components/layout/server-state'
import type { SaveFailure } from './save-errors'
import { getRetryDelay, getSaveProblem, isTemporary, SaveRetry } from './save-retry'

const temporary: SaveFailure[] = [{ kind: 'unreachable' }, { kind: 'server-error' }]
const permanent: SaveFailure[] = [
  { kind: 'refused' },
  { kind: 'deleted' },
  { kind: 'too-large' },
  { kind: 'invalid', elementId: null },
]
const states: ServerState[] = ['ok', 'unreachable', 'unwritable']

test('waits longer after every failure', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 50].map(getRetryDelay)).toEqual([
    0, 8000, 16_000, 32_000, 60_000, 60_000, 60_000, 60_000,
  ])
})

test('saves again as soon as the server is back, however often it has failed', () => {
  const retry = new SaveRetry()
  for (let i = 0; i < 6; i++) retry.failed(1000)
  // Seen working before the failure, and too early after it.
  expect(retry.isDue(900)).toBe(false)
  expect(retry.isDue(5000)).toBe(false)
  retry.serverFailed()
  expect(retry.isDue(900)).toBe(false)
  expect(retry.isDue(5001)).toBe(true)
})

test('keeps trying, with pauses, while the server seems to work', () => {
  const retry = new SaveRetry()
  retry.failed(1000)
  expect(retry.isDue(1001)).toBe(true)
  retry.failed(1100)
  expect(retry.isDue(5000)).toBe(false)
  expect(retry.isDue(9100)).toBe(true)
  retry.saved()
  expect(retry.isDue(99_999)).toBe(false)
})

test('only failures that can pass are repeated', () => {
  expect(temporary.every(isTemporary)).toBe(true)
  expect(permanent.some(isTemporary)).toBe(false)
})

test('a promise to save later is made only where saving is repeated', () => {
  // Whatever the server does, a refusal stays one.
  for (const failure of permanent) {
    expect(states.map((server) => getSaveProblem('error', failure, server))).toEqual([
      failure.kind,
      failure.kind,
      failure.kind,
    ])
  }
  for (const failure of temporary) {
    expect(states.map((server) => getSaveProblem('error', failure, server))).toEqual([
      failure.kind,
      'unreachable',
      'unwritable',
    ])
  }
  expect(states.map((server) => getSaveProblem('saved', null, server))).toEqual([
    null,
    'unreachable',
    'unwritable',
  ])
  expect(getSaveProblem('conflict', null, 'unreachable')).toBe(null)
})
