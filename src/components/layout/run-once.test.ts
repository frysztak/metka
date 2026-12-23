import { expect, test } from 'bun:test'
import { createRunOnce } from './run-once'

function setUp() {
  let time = 0
  let count = 0
  const runOnce = createRunOnce(() => time)
  return {
    wait: (duration: number) => (time += duration),
    call: (result: Promise<unknown> = Promise.resolve()) =>
      runOnce(() => {
        count++
        return result
      }),
    getCount: () => count,
  }
}

test('several calls in one tick run one task', async () => {
  const { call, getCount } = setUp()
  await Promise.all(Array.from({ length: 5 }, () => call()))
  expect(getCount()).toBe(1)
})

test('the second click of a double click is ignored even after a fast answer', async () => {
  const { call, wait, getCount } = setUp()
  await call()
  wait(120)
  await call()
  expect(getCount()).toBe(1)
})

test('a key held down runs one task, however long it is held', async () => {
  const { call, wait, getCount } = setUp()
  for (let i = 0; i < 100; i++) {
    // oxlint-disable-next-line no-await-in-loop -- one after the other, like the key
    await call()
    wait(30)
  }
  expect(getCount()).toBe(1)
})

test('nothing else starts while a task takes long', async () => {
  const { call, wait, getCount } = setUp()
  const { promise, resolve } = Promise.withResolvers<void>()
  const first = call(promise)
  wait(10_000)
  await call()
  expect(getCount()).toBe(1)
  resolve()
  await first
  wait(1_000)
  await call()
  expect(getCount()).toBe(2)
})

test('a failure does not prevent another attempt', async () => {
  const { call, wait, getCount } = setUp()
  await call(Promise.reject(new Error('offline')))
  wait(1_000)
  await call()
  expect(getCount()).toBe(2)
})
