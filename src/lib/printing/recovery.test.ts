import { describe, expect, test } from 'bun:test'
import { type Bitmap1, createBitmap, setDot } from './bitmap'
import { PrinterConnection } from './connection'
import { PrintStreamDecoder } from './decoder'
import { createGenericEscPosDriver } from './drivers/escpos'
import { phomemoD30 } from './drivers/phomemo-d30'
import { phomemoM220 } from './drivers/phomemo-m'
import { phomemoM02, phomemoM02Pro } from './drivers/phomemo-m02'
import { phomemoM220Alternative } from './drivers/phomemo-m220-alternative'
import { VirtualTransport } from './transport/virtual'
import type { Bytes, EncodedSegment, PrinterDriver } from './types'

const timing = {
  statusTimeoutMs: 15,
  pollIntervalMs: 20,
  completionGraceMs: 40,
  cancelTimeoutMs: 500,
}

const drivers: PrinterDriver[] = [
  phomemoM220,
  phomemoM220Alternative,
  phomemoD30,
  phomemoM02,
  phomemoM02Pro,
  createGenericEscPosDriver(),
]

/** Without pauses. */
function fast(driver: PrinterDriver): PrinterDriver {
  return {
    ...driver,
    copyDelayMs: 0,
    estimatePrintMs: () => 0,
    *encode(job): Generator<EncodedSegment> {
      for (const segment of driver.encode(job)) yield { ...segment, delayAfterMs: 0 }
    },
  }
}

/** 260 rows on the paper, so more than one block for drivers that split images after 255. */
function label(driver: PrinterDriver, length = 260, step = 3): Bitmap1 {
  const isTurned = driver.capabilities.rotation % 180 !== 0
  const [width, height] = isTurned ? [length, 96] : [320, length]
  const bitmap = createBitmap(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if ((x + y) % step === 0) setDot(bitmap, x, y)
  return bitmap
}

/**
 * What the browser has accepted waits in a queue. When the link breaks, up to `lag` bytes of it have not
 * reached the printer and are gone.
 */
class LossyTransport extends VirtualTransport {
  lag = 0
  accepted = 0
  /** Break the link once this many bytes were accepted. */
  breakAt = Number.POSITIVE_INFINITY
  isDeliberate = false
  #queue: number[] = []

  protected override async writeChunk(chunk: Bytes): Promise<void> {
    this.accepted += chunk.length
    this.#queue.push(...chunk)
    const arriving = this.#queue.splice(0, Math.max(0, this.#queue.length - this.lag))
    if (arriving.length > 0) await super.writeChunk(new Uint8Array(arriving))
    if (this.accepted >= this.breakAt) this.breakLink()
  }

  breakLink(): void {
    this.breakAt = Number.POSITIVE_INFINITY
    this.#queue = []
    if (this.isDeliberate) void this.disconnect()
    else this.handleLinkLost()
  }
}

interface Situation {
  /** Bytes of the job after which the link breaks. */
  at: number
  lag: number
  forgets: boolean
  isDeliberate?: boolean
  copies?: number
  chunkSize?: number
}

async function interrupt(driver: PrinterDriver, situation: Situation) {
  const { at, lag, forgets, isDeliberate = false, copies = 1, chunkSize = 128 } = situation
  const transport = new LossyTransport({ forgetsOnDisconnect: forgets })
  transport.setPacing({ chunkSize, chunkDelayMs: 0 })
  const connection = new PrinterConnection(transport, fast(driver))
  // The queries of `connect` and of the job come first; without answers there are none.
  const queries = driver.statusQueries.reduce((sum, { length }) => sum + length, 0)
  await connection.connect()
  await connection.queriesDone
  transport.lag = lag
  transport.isDeliberate = isDeliberate
  transport.breakAt = transport.accepted + queries + at
  const job = connection.print({ bitmap: label(driver), copies, timing })
  const result = await job.done
  if (transport.state === 'connected') transport.breakLink()
  transport.lag = 0
  transport.setPacing(null)
  return { transport, connection, result }
}

const references = new Map<string, Bitmap1>()
/** The next label, as it comes out of a printer that nothing has happened to. */
async function getReference(
  driver: PrinterDriver,
  bitmap = label(driver, 280, 5),
): Promise<Bitmap1> {
  const key = `${driver.id} ${bitmap.width} ${bitmap.height}`
  const known = references.get(key)
  if (known) return known
  const transport = new VirtualTransport()
  const connection = new PrinterConnection(transport, fast(driver))
  await connection.connect()
  await connection.print({ bitmap, timing }).done
  const [page] = transport.pages
  if (!page) throw new Error('Nothing printed')
  references.set(key, page.bitmap)
  return page.bitmap
}

const isEqual = (a: Bitmap1 | undefined, b: Bitmap1) =>
  a !== undefined &&
  a.width === b.width &&
  a.height === b.height &&
  Buffer.compare(a.data, b.data) === 0

/** Prints two more labels and tells what is wrong with them. */
async function checkNext(driver: PrinterDriver, connection: PrinterConnection) {
  const { transport } = connection
  if (!(transport instanceof VirtualTransport)) throw new Error('Not simulated')
  const reference = await getReference(driver)
  await connection.connect()
  const bitmap = label(driver, 280, 5)
  const result = await connection.print({ bitmap, copies: 2, timing }).done
  const problems: string[] = []
  if (result.outcome !== 'completed') problems.push(result.outcome)
  if (!isEqual(transport.pages.at(-2)?.bitmap, reference)) problems.push('first label')
  if (!isEqual(transport.pages.at(-1)?.bitmap, reference)) problems.push('second label')
  return { problems, result }
}

/** Where in the byte stream of a copy something interesting is. */
function getPositions(driver: PrinterDriver): Record<string, number> {
  const connection = new PrinterConnection(new VirtualTransport(), driver)
  let bitmap = label(driver)
  if (driver.capabilities.rotation % 180 !== 0)
    bitmap = { ...bitmap, width: 96, height: 260, stride: 12, data: new Uint8Array(12 * 260) }
  else {
    const stride = driver.capabilities.headWidthDots / 8
    bitmap = { width: stride * 8, height: 260, stride, data: new Uint8Array(stride * 260) }
  }
  const segments = [...connection.driver.encode({ bitmap, settings: {} })]
  const positions: Record<string, number> = {}
  let offset = 0
  let block = 0
  for (const { kind, bytes, rasterBytes = 0 } of segments) {
    if (kind === 'raster-header') {
      block++
      positions[`before header ${block}`] = offset
      positions[`inside header ${block}`] = offset + 4
      positions[`after header ${block}`] = offset + 8
      positions[`inside a row of block ${block}`] = offset + 8 + Math.floor(rasterBytes / 2) + 5
      positions[`end of block ${block}`] = offset + 8 + rasterBytes
      positions[`just after the start of block ${block}`] = offset + 8 + 1
    }
    if (kind === 'finish' && bytes.length > 0) positions['inside the footer'] = offset + 2
    offset += bytes.length
  }
  positions['after the footer'] = offset
  positions['setup of the second copy'] = offset + 2
  positions['image of the second copy'] = offset + 3000
  return positions
}

const LOST = [0, 128, 4096, 20_480]

describe.each(drivers.map((driver) => [driver.id, driver] as const))(
  'after the link of a %s broke',
  (_, driver) => {
    test.each([
      ['lost', false],
      ['closed', true],
    ] as const)(
      'and was %s, the next labels are clean',
      async (_name, isDeliberate) => {
        const cases = Object.entries(getPositions(driver)).flatMap(([where, at]) =>
          LOST.flatMap((lag) =>
            [true, false].flatMap((forgets) =>
              // The last one tears commands apart. No transport uses pieces that small.
              (where.startsWith('inside') ? [128, 3] : [128]).map((chunkSize) => ({
                where,
                at,
                lag,
                forgets,
                isDeliberate,
                chunkSize,
              })),
            ),
          ),
        )
        expect(cases.length).toBeGreaterThan(70)
        const failures: unknown[] = []
        await Promise.all(
          cases.map(async (situation) => {
            const { connection, result, transport } = await interrupt(driver, {
              ...situation,
              copies: 2,
            })
            // Whole labels that arrived before the link broke.
            const whole = await getReference(driver, label(driver))
            const arrived = transport.pages.filter(({ bitmap }) => isEqual(bitmap, whole)).length
            if (result.confirmed && result.completedCopies > arrived)
              failures.push([situation, 'confirmed without a label'])
            const { problems } = await checkNext(driver, connection)
            if (problems.length > 0) failures.push([situation, ...problems])
          }),
        )
        expect(failures).toEqual([])
      },
      60_000,
    )

    test('also if it breaks again while the old label is completed', async () => {
      const failures: unknown[] = []
      const total = driver.id === 'phomemo-d30' ? 12 * 260 : 12_000
      await Promise.all(
        [1, 500, total, total + 2000].flatMap((again) =>
          LOST.flatMap((lag) =>
            [true, false].map(async (forgets) => {
              const situation = { at: 2000, lag, forgets }
              const { connection, transport } = await interrupt(driver, situation)
              await connection.connect()
              transport.lag = lag
              transport.breakAt = transport.accepted + again
              await connection.print({ bitmap: label(driver), timing }).done
              if (transport.state === 'connected') transport.breakLink()
              transport.lag = 0
              const { problems } = await checkNext(driver, connection)
              if (problems.length > 0) failures.push([again, lag, forgets, ...problems])
            }),
          ),
        ),
      )
      expect(failures).toEqual([])
    }, 60_000)
  },
)

describe('completing an interrupted label', () => {
  const middle = { at: 6000, lag: 1500 }

  test('sends one block of zeros at most, and only once', async () => {
    const { connection, transport } = await interrupt(phomemoM02, { ...middle, forgets: false })
    expect(connection.openPage).toMatchObject({ blockBytes: 255 * 48 })
    const before = transport.accepted
    await connection.connect()
    await connection.finishOpenPage({ graceMs: 40 })
    // A block with its header, and the footer.
    expect(transport.accepted - before).toBe(255 * 48 + 8 + 3)
    expect(connection.openPage).toBeNull()
    await connection.disconnect()
    expect(connection.openPage).toBeNull()
  })

  test('the status stays out of the image and is asked for afterwards', async () => {
    const { connection, transport } = await interrupt(phomemoM220, { ...middle, forgets: false })
    await connection.connect()
    const before = transport.accepted
    await connection.refreshStatus()
    expect(transport.accepted).toBe(before)
    expect(connection.status.batteryPercent).toBeUndefined()
    const progress: number[] = []
    await connection.finishOpenPage({ graceMs: 40, onProgress: (value) => progress.push(value) })
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    await connection.refreshStatus()
    expect(connection.status.batteryPercent).toBe(82)
    expect(connection.getSnapshot().finishing).toBeNull()
  })

  test('a job reports the progress and can be cancelled meanwhile', async () => {
    const { connection } = await interrupt(phomemoM220, { ...middle, forgets: false })
    await connection.connect()
    const job = connection.print({ bitmap: label(phomemoM220), timing })
    const seen: (number | null)[] = []
    job.subscribe(() => {
      const { finishing } = job.getSnapshot()
      seen.push(finishing)
      if (finishing !== null && finishing > 0.5) job.cancel()
    })
    expect(await job.done).toMatchObject({ outcome: 'cancelled', completedCopies: 0 })
    expect(seen).toContain(1)
    expect(seen.at(-1)).toBeNull()
    expect((await checkNext(phomemoM220, connection)).problems).toEqual([])
  })

  test('turned off: prints at once, but does not claim to know that it worked', async () => {
    for (const forgets of [true, false]) {
      const { connection, transport } = await interrupt(phomemoM220, { ...middle, forgets })
      connection.setFinishesInterrupted(false)
      const pages = transport.pages.length
      await connection.connect()
      expect(connection.openPage).toBeNull()
      const { problems, result } = await checkNext(phomemoM220, connection)
      expect(result.confirmed).toBe(false)
      expect(transport.pages.length - pages).toBeLessThanOrEqual(2)
      // This is what the setting is for: right for one kind of printer, wrong for the other.
      expect(problems.length === 0).toBe(forgets)
    }
  })

  test('turned off: a write that failed on a connection that lasts is still repaired', async () => {
    const { connection } = await interrupt(phomemoM220, { at: 6000, lag: 0, forgets: false })
    await connection.connect()
    await connection.finishOpenPage({ graceMs: 40 })
    connection.setFinishesInterrupted(false)
    connection.pageStarted({ blockBytes: 100, printMs: 0 })
    connection.setFinishesInterrupted(false)
    expect(connection.openPage).not.toBeNull()
  })

  test('nothing is completed after a label that came out, or after a disconnect at rest', async () => {
    for (const responsive of [true, false]) {
      const transport = new VirtualTransport({ responsive })
      const connection = new PrinterConnection(transport, fast(phomemoM220))
      await connection.connect()
      const { confirmed } = await connection.print({ bitmap: label(phomemoM220), timing }).done
      expect(confirmed).toBe(responsive)
      expect(connection.openPage).toBeNull()
      await connection.disconnect()
      expect(connection.openPage).toBeNull()
    }
  })

  test('a header that was torn apart is completed, too', () => {
    const decoder = new PrintStreamDecoder()
    decoder.push(new Uint8Array([0x1d, 0x76, 0x30, 0, 72, 0, 200]))
    decoder.push(new Uint8Array(72 * 200))
    expect(decoder.insideRaster).toBe(true)
    decoder.push(new Uint8Array(8))
    expect(decoder.insideRaster).toBe(false)
  })
})
