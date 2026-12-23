import { expect, test } from 'bun:test'
import { Countdown } from './countdown'

test('time while paused does not count', async () => {
  let isOver = false
  const { promise, resolve } = Promise.withResolvers<void>()
  const countdown = new Countdown(120, () => {
    isOver = true
    resolve()
  })
  await Bun.sleep(150)
  expect(isOver).toBe(false)
  countdown.start()
  countdown.start()
  await Bun.sleep(60)
  countdown.pause()
  countdown.pause()
  await Bun.sleep(200)
  expect(isOver).toBe(false)
  const start = Date.now()
  countdown.start()
  await promise
  // What was left, neither all of it nor nothing.
  expect(Date.now() - start).toBeGreaterThan(20)
  expect(Date.now() - start).toBeLessThan(110)
})
