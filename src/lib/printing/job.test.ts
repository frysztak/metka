import { describe, expect, test } from 'bun:test'
import { createBitmap, setDot } from './bitmap'
import { PrinterConnection } from './connection'
import { decodePrintStream } from './decoder'
import { createGenericEscPosDriver } from './drivers/escpos'
import { phomemoM220 } from './drivers/phomemo-m'
import { phomemoM02 } from './drivers/phomemo-m02'
import { virtualPrinter } from './drivers/virtual'
import { MAX_COPIES } from './limits'
import type { JobSnapshot, PrintJob, PrintRequest } from './job'
import { PrintError } from './errors'
import type { Bytes, EncodedSegment, PrinterDriver } from './types'
import { delay } from './util'
import { type VirtualPrinterOptions, VirtualTransport } from './transport/virtual'

/** Removes the pauses and the time estimate, which only slow down tests. */
function fast(driver: PrinterDriver): PrinterDriver {
  return {
    ...driver,
    estimatePrintMs: () => 0,
    *encode(job): Generator<EncodedSegment> {
      for (const segment of driver.encode(job)) yield { ...segment, delayAfterMs: 0 }
    },
  }
}

const timing = {
  statusTimeoutMs: 50,
  pollIntervalMs: 20,
  completionGraceMs: 200,
  cancelTimeoutMs: 500,
}

function label(height = 40) {
  const bitmap = createBitmap(320, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < 320; x++) if ((x + y) % 3 === 0) setDot(bitmap, x, y)
  return bitmap
}

async function setUp(options: VirtualPrinterOptions = {}, driver: PrinterDriver = virtualPrinter) {
  const transport = new VirtualTransport(options)
  const connection = new PrinterConnection(transport, fast(driver))
  await connection.connect()
  const print = (request: Partial<PrintRequest> = {}) =>
    connection.print({ bitmap: label(), timing, ...request })
  return { transport, connection, print }
}

function record(job: PrintJob): JobSnapshot[] {
  const snapshots: JobSnapshot[] = []
  job.subscribe(() => snapshots.push(job.getSnapshot()))
  return snapshots
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await delay(5)
  }
  throw new Error('Condition not met in time')
}

describe('print job', () => {
  test('prints all copies and reports progress', async () => {
    const { transport, print } = await setUp()
    const job = print({ copies: 3 })
    const snapshots = record(job)
    expect(await job.done).toEqual({
      outcome: 'completed',
      completedCopies: 3,
      remainingCopies: 0,
      confirmed: true,
      error: null,
    })
    expect(transport.pages).toHaveLength(3)
    expect(transport.pages[0]?.bitmap.width).toBe(576)
    expect([...new Set(snapshots.map((snapshot) => snapshot.currentCopy))]).toEqual([1, 2, 3])
    const sent = snapshots.map((snapshot) => snapshot.bytesSent)
    expect(sent).toEqual(sent.toSorted((a, b) => a - b))
    expect(job.getSnapshot()).toMatchObject({
      state: 'completed',
      completedCopies: 3,
      remainingMs: 0,
    })
    expect(job.getSnapshot().bytesSent).toBe(job.getSnapshot().bytesTotal)
  })

  test('renders every copy when they differ', async () => {
    const { transport, print } = await setUp()
    const asked: number[] = []
    const job = print({
      copies: 3,
      bitmap: label(40),
      renderCopy: async (copyIndex) => {
        asked.push(copyIndex)
        return label(40 + copyIndex * 10)
      },
    })
    expect((await job.done).outcome).toBe('completed')
    expect(asked).toEqual([1, 2])
    expect(transport.pages.map((page) => page.bitmap.height)).toEqual([40, 50, 60])
    expect(job.getSnapshot().bytesSent).toBe(job.getSnapshot().bytesTotal)
  })

  test('a copy that cannot be rendered fails the job, not the promise', async () => {
    const { print } = await setUp()
    const job = print({ copies: 2, renderCopy: () => Promise.reject(new Error('No canvas')) })
    expect(await job.done).toMatchObject({
      outcome: 'failed',
      completedCopies: 1,
      error: { code: 'invalid-job' },
    })
  })

  test('the next copy waits until the previous one is out', async () => {
    const { transport, print } = await setUp({ printMs: 60 })
    const job = print({ copies: 2 })
    await until(() => transport.pages.length === 1)
    await delay(30)
    expect(transport.pages).toHaveLength(1)
    expect((await job.done).outcome).toBe('completed')
  })

  test('remaining time shrinks', async () => {
    const { print } = await setUp({ latencyMs: 2 })
    const job = print({ copies: 3, bitmap: label(200) })
    const start = job.getSnapshot().remainingMs
    expect(start).toBeGreaterThan(0)
    await until(() => job.getSnapshot().completedCopies === 2)
    expect(job.getSnapshot().remainingMs).toBeLessThan(start)
    await job.done
  })

  test('reports the battery and warns when it is low', async () => {
    const { connection, print } = await setUp({ batteryPercent: 9 })
    await until(() => connection.status.batteryPercent === 9)
    const job = print()
    await job.done
    expect(job.getSnapshot().warnings).toEqual(['low-battery'])
  })

  test('works, unconfirmed, with a printer that never answers', async () => {
    const { print } = await setUp({ responsive: false })
    expect(await print({ copies: 2 }).done).toMatchObject({
      outcome: 'completed',
      completedCopies: 2,
      confirmed: false,
    })
  })

  test('works with drivers without status reports', async () => {
    const { transport, print } = await setUp({}, createGenericEscPosDriver())
    expect(await print({ copies: 2 }).done).toMatchObject({
      outcome: 'completed',
      confirmed: false,
    })
    expect(transport.pages).toHaveLength(2)
    expect(decodePrintStream(transport.received).unknownBytes).toBe(0)
  })

  test('a second job is refused while one is running', async () => {
    const { connection, print } = await setUp({ printMs: 30 })
    const job = print()
    expect(connection.isPrinting).toBe(true)
    expect(() => print()).toThrow(expect.objectContaining({ code: 'busy' }))
    await job.done
    expect((await print().done).outcome).toBe('completed')
    expect(() => print({ copies: 0 })).toThrow('Invalid number of copies')
    expect(() => print({ copies: MAX_COPIES + 1 })).toThrow('Invalid number of copies')
  })
})

describe('losing the connection', () => {
  test('tells how many copies are left; reconnecting prints them', async () => {
    const { transport, connection, print } = await setUp({ disconnectAfterPages: 1 })
    const result = await print({ copies: 3 }).done
    expect(result).toMatchObject({
      outcome: 'failed',
      completedCopies: 1,
      remainingCopies: 2,
      error: { code: 'disconnected' },
    })
    expect(connection.getSnapshot()).toMatchObject({ state: 'disconnected', lost: true })
    await connection.connect()
    expect(connection.getSnapshot().lost).toBe(false)
    expect((await print({ copies: result.remainingCopies }).done).outcome).toBe('completed')
    expect(transport.pages).toHaveLength(3)
  })

  test('while waiting for the printer', async () => {
    const { transport, print } = await setUp({ paperOut: true })
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    transport.simulateDisconnect()
    expect(await job.done).toMatchObject({ outcome: 'failed', error: { code: 'disconnected' } })
  })

  test('printing without a connection fails', async () => {
    const { connection, print } = await setUp()
    await connection.disconnect()
    expect(await print().done).toMatchObject({ outcome: 'failed', error: { code: 'disconnected' } })
  })
})

describe('out of labels and open cover', () => {
  test('pauses before the first copy and continues by itself', async () => {
    const { transport, print } = await setUp({ coverOpen: true })
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    expect(job.getSnapshot().pauseReason).toBe('cover-open')
    expect(transport.pages).toHaveLength(0)
    transport.simulate({ coverOpen: false })
    expect((await job.done).outcome).toBe('completed')
    expect(transport.pages).toHaveLength(1)
  })

  test('pauses between copies', async () => {
    const { transport, print } = await setUp({ paperOutAfterPages: 1 })
    const job = print({ copies: 3 })
    await until(() => job.getSnapshot().state === 'paused')
    expect(job.getSnapshot()).toMatchObject({ pauseReason: 'out-of-labels', completedCopies: 1 })
    transport.simulate({ paperOut: false })
    expect(await job.done).toMatchObject({ outcome: 'completed', completedCopies: 3 })
    expect(transport.pages).toHaveLength(3)
  })

  test('notices by polling if the printer does not report the change by itself', async () => {
    const { transport, print } = await setUp({ paperOut: true })
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    transport.options.paperOut = false
    expect((await job.done).outcome).toBe('completed')
  })

  test('out of labels inside an image: completes it, then pauses and asks again', async () => {
    const { transport, print } = await setUp({ latencyMs: 3, printMs: 20 })
    const job = print({ bitmap: label(200) })
    const states = record(job)
    await until(() => job.getSnapshot().bytesSent > 3000)
    transport.simulate({ paperOut: true })
    expect(job.getSnapshot().warnings).toEqual(['out-of-labels'])
    await until(() => job.getSnapshot().state === 'paused')
    expect(transport.pages[0]?.bitmap.height).toBe(200)
    expect(job.getSnapshot().warnings).toEqual([])
    // Not reported, so only polling can notice it.
    transport.options.paperOut = false
    await until(() => job.getSnapshot().state !== 'paused')
    expect((await job.done).outcome).toBe('completed')
    expect(states.some(({ state }) => state === 'paused')).toBe(true)
    expect(transport.pages).toHaveLength(1)
    expect(decodePrintStream(transport.received).unknownBytes).toBe(0)
  })

  test('resume() overrides a wrong report', async () => {
    const { transport, print } = await setUp({ coverOpen: true })
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    job.resume()
    await until(() => transport.pages.length === 1)
    expect(await job.done).toMatchObject({ outcome: 'completed', confirmed: false })
  })

  test('an outdated report does not block a printer that has been refilled', async () => {
    const { transport, connection, print } = await setUp({ paperOut: true })
    await until(() => connection.status.paperOut === true)
    transport.options.paperOut = false
    const job = print()
    const states = record(job).map((snapshot) => snapshot.state)
    expect((await job.done).outcome).toBe('completed')
    expect(states).not.toContain('paused')
  })

  test('prints a copy again that the printer gave up', async () => {
    const { transport, print } = await setUp({ printMs: 1000 })
    const job = print()
    await until(() => transport.pages.length === 1)
    transport.simulate({ paperOut: true })
    await until(() => job.getSnapshot().state === 'paused')
    transport.simulateData(0x1a, 0x0b, 0xb8)
    transport.options.printMs = 0
    transport.simulate({ paperOut: false })
    expect(await job.done).toMatchObject({ outcome: 'completed', completedCopies: 1 })
    expect(transport.pages).toHaveLength(2)
  })

  test('a job the printer rejects for no known reason fails', async () => {
    const { transport, print } = await setUp({ printMs: 1000 })
    const job = print()
    await until(() => transport.pages.length === 1)
    await delay(20)
    transport.simulateData(0x1a, 0x0b, 0xb8)
    expect(await job.done).toMatchObject({
      outcome: 'failed',
      error: { code: 'printer-cancelled' },
    })
  })
})

describe('cancelling', () => {
  test('between copies', async () => {
    const { transport, print } = await setUp()
    const job = print({ copies: 5 })
    job.subscribe(() => {
      if (job.getSnapshot().completedCopies === 2) job.cancel()
    })
    expect(await job.done).toMatchObject({
      outcome: 'cancelled',
      completedCopies: 2,
      remainingCopies: 3,
      error: null,
    })
    expect(transport.pages).toHaveLength(2)
  })

  test('inside a label: sends the rest blank, so the next job is not swallowed', async () => {
    const { transport, print } = await setUp({ latencyMs: 2 })
    const job = print({ copies: 2, bitmap: label(200) })
    await until(() => job.getSnapshot().bytesSent > 3000)
    job.cancel()
    expect(job.getSnapshot().state).toBe('cancelling')
    expect(await job.done).toMatchObject({ outcome: 'cancelled', completedCopies: 0 })
    expect(transport.pages).toHaveLength(1)
    expect(transport.pages[0]?.bitmap.height).toBe(200)
    expect(transport.pages[0]?.bitmap.data.subarray(-72)).toEqual(new Uint8Array(72))
    expect((await print().done).outcome).toBe('completed')
    expect(transport.pages[1]?.bitmap.height).toBe(40)
  })

  test('multi-block jobs stop after the current block', async () => {
    const { transport, print } = await setUp({ latencyMs: 2 }, phomemoM02)
    const job = print({ bitmap: label(900) })
    await until(() => job.getSnapshot().bytesSent > 3000)
    job.cancel()
    expect((await job.done).outcome).toBe('cancelled')
    expect(transport.pages[0]?.blocks).toBe(1)
  })

  test('while paused', async () => {
    const { transport, print } = await setUp({ paperOut: true })
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    job.cancel()
    expect(await job.done).toMatchObject({ outcome: 'cancelled', completedCopies: 0 })
    expect(transport.pages).toHaveLength(0)
  })

  test('gives up on a printer that hangs', async () => {
    const { transport, print } = await setUp({ latencyMs: 5000 })
    const job = print({ timing: { ...timing, cancelTimeoutMs: 50 } })
    await until(() => transport.received.length > 0)
    job.cancel()
    expect((await job.done).outcome).toBe('cancelled')
  })
})

describe('label size', () => {
  const size = { widthMm: 50, heightMm: 30 }

  test('a different roll stops the job before anything is printed', async () => {
    const { transport, print } = await setUp({ loadedLabel: { widthMm: 40, heightMm: 30 } })
    expect(await print({ label: size }).done).toMatchObject({
      outcome: 'failed',
      error: {
        code: 'media-mismatch',
        details: { label: size, loadedLabel: { widthMm: 40, heightMm: 30 } },
      },
    })
    expect(transport.pages).toHaveLength(0)
    expect((await print({ label: size, ignoreMediaMismatch: true }).done).outcome).toBe('completed')
  })

  test('a simulated roll can be changed and removed', async () => {
    const { transport, connection } = await setUp({ loadedLabel: { widthMm: 40, heightMm: 30 } })
    transport.simulate({ loadedLabel: { widthMm: 62.5, heightMm: 29 } })
    expect(connection.status.loadedLabel).toEqual({ widthMm: 62.5, heightMm: 29 })
    transport.simulate({ loadedLabel: undefined })
    expect(connection.status.loadedLabel).toBeUndefined()
  })

  test('the right roll is fine', async () => {
    const { print } = await setUp({ loadedLabel: { widthMm: 50, heightMm: 30 } })
    expect((await print({ label: size }).done).outcome).toBe('completed')
  })
})

/** Rejects one write as soon as `failAfter` bytes have been sent; the bytes may arrive all the same. */
class FlakyTransport extends VirtualTransport {
  failAfter = Number.POSITIVE_INFINITY
  failures = 1
  arrives = false

  protected override async writeChunk(chunk: Bytes): Promise<void> {
    if (this.received.length >= this.failAfter && this.failures > 0) {
      this.failures--
      if (this.arrives) await super.writeChunk(chunk)
      throw new PrintError('write-failed', 'GATT operation failed for unknown reason.')
    }
    await super.writeChunk(chunk)
  }
}

async function failInside(change: Partial<FlakyTransport>, driver: PrinterDriver = virtualPrinter) {
  const transport = Object.assign(new FlakyTransport({ responsive: true }), change)
  const connection = new PrinterConnection(transport, fast(driver))
  await connection.connect()
  const print = () => connection.print({ bitmap: label(200), timing })
  const failed = await print().done
  expect(failed).toMatchObject({ outcome: 'failed', error: { code: 'write-failed' } })
  return { transport, connection, print }
}

describe('a write that fails inside a label', () => {
  test.each([
    [false, virtualPrinter],
    [true, virtualPrinter],
    [false, phomemoM02],
    [true, phomemoM02],
  ])(
    'the next job completes the label blank first (chunk arrived: %p)',
    async (arrives, driver) => {
      const { transport, print } = await failInside({ failAfter: 5000, arrives }, driver)
      expect(transport.pages).toHaveLength(0)
      expect(await print().done).toMatchObject({ outcome: 'completed', completedCopies: 1 })
      expect(transport.pages).toHaveLength(2)
      expect(transport.pages[0]?.bitmap.data.subarray(-72)).toEqual(new Uint8Array(72))
      const reference = new VirtualTransport()
      const clean = new PrinterConnection(reference, fast(driver))
      await clean.connect()
      await clean.print({ bitmap: label(200), timing }).done
      expect(transport.pages[1]?.bitmap).toEqual(reference.pages[0]?.bitmap as never)
    },
  )

  test('a header that failed may have arrived', async () => {
    // Two rounds of queries (24 bytes) and the settings (11) come before it.
    const { transport, print } = await failInside({ failAfter: 35, arrives: true })
    expect((await print().done).outcome).toBe('completed')
    expect(transport.pages.map((page) => page.bitmap.height)).toEqual([200, 200])
  })

  test('status queries stay out of the open label', async () => {
    const { transport, connection } = await failInside({ failAfter: 5000 })
    const before = transport.received.length
    await connection.refreshStatus()
    expect(transport.received.length).toBe(before)
  })

  test('if that fails, too, the connection is closed', async () => {
    const { transport, connection, print } = await failInside({ failAfter: 5000, failures: 2 })
    expect(await print().done).toMatchObject({ outcome: 'failed', error: { code: 'disconnected' } })
    expect(connection.getSnapshot().state).toBe('disconnected')
    await connection.connect()
    expect((await print().done).outcome).toBe('completed')
    // The rest of the interrupted label and the new one.
    expect(transport.pages).toHaveLength(2)
  })
})

describe('cancelling on a slow link', () => {
  test('waits as long as data moves, however long the label', async () => {
    // 200 rows take about 300 ms, several times the timeout.
    const { transport, print } = await setUp({ latencyMs: 20 })
    const job = print({ bitmap: label(200), timing: { ...timing, cancelTimeoutMs: 60 } })
    await until(() => job.getSnapshot().bytesSent > 1000)
    job.cancel()
    expect((await job.done).outcome).toBe('cancelled')
    expect(transport.pages).toHaveLength(1)
    expect((await print().done).outcome).toBe('completed')
    expect(transport.pages[1]?.bitmap.height).toBe(40)
  })

  test('a hard stop inside a label is repaired by the next job', async () => {
    const { transport, print } = await setUp({ latencyMs: 80 })
    const job = print({ bitmap: label(200), timing: { ...timing, cancelTimeoutMs: 30 } })
    await until(() => job.getSnapshot().bytesSent > 1000)
    job.cancel()
    expect((await job.done).outcome).toBe('cancelled')
    expect(transport.pages).toHaveLength(0)
    transport.options.latencyMs = 0
    expect((await print().done).outcome).toBe('completed')
    expect(transport.pages.map((page) => page.bitmap.height)).toEqual([200, 40])
  })
})

describe('unreliable status reports', () => {
  test('an open cover is only a warning if the driver may misread it', async () => {
    const { transport, connection, print } = await setUp({}, phomemoM220)
    // What an M220 with a closed cover would send if phomymo is right.
    const report = () => transport.simulateData(0x1a, 0x05, 0x99)
    report()
    const job = print({ copies: 2 })
    const snapshots = record(job)
    job.subscribe(() => {
      if (connection.status.coverOpen === false) report()
    })
    expect(await job.done).toMatchObject({ outcome: 'completed', confirmed: true })
    expect(snapshots.some(({ warnings }) => warnings.includes('cover-open'))).toBe(true)
    expect(snapshots.some(({ state }) => state === 'paused')).toBe(false)
    // The label came out, so the report was wrong.
    report()
    expect(connection.status.coverOpen).toBeUndefined()
  })

  test('it pauses the job once the printer does not print either', async () => {
    const { transport, print } = await setUp({ coverOpen: true }, phomemoM220)
    const job = print()
    await until(() => job.getSnapshot().state === 'paused')
    expect(job.getSnapshot().pauseReason).toBe('cover-open')
    transport.simulate({ coverOpen: false })
    expect((await job.done).outcome).toBe('completed')
  })

  test('ignoreStatus never pauses or warns', async () => {
    const { print } = await setUp({ coverOpen: true, paperOut: true })
    const job = print({ ignoreStatus: true })
    const snapshots = record(job)
    expect((await job.done).outcome).toBe('completed')
    expect(snapshots.every((s) => s.state !== 'paused' && s.warnings.length === 0)).toBe(true)
  })
})

test('rests between copies', async () => {
  const { transport, print } = await setUp()
  const times: number[] = []
  transport.onPage(() => times.push(Date.now()))
  await print({ copies: 2, copyDelayMs: 80 }).done
  expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(75)
})

describe('a link that breaks inside a label', () => {
  test.each([true, false])(
    'reconnecting prints clean labels, whether the printer forgets the image (%p) or not',
    async (forgetsOnDisconnect) => {
      const { transport, connection, print } = await setUp({ latencyMs: 2, forgetsOnDisconnect })
      const job = print({ bitmap: label(200) })
      await until(() => job.getSnapshot().bytesSent > 5000)
      transport.simulateDisconnect()
      expect((await job.done).error?.code).toBe('disconnected')
      await connection.connect()
      expect(await print({ copies: 2 }).done).toMatchObject({ outcome: 'completed' })
      const heights = transport.pages.map((page) => page.bitmap.height)
      expect(heights).toEqual(forgetsOnDisconnect ? [40, 40] : [200, 40, 40])
      const reference = await setUp()
      await reference.print().done
      expect(transport.pages.at(-2)?.bitmap).toEqual(reference.transport.pages[0]?.bitmap as never)
    },
  )
})
