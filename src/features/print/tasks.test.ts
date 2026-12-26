import { describe, expect, test } from 'bun:test'
import {
  createBitmap,
  type EncodedSegment,
  mmToDots,
  PrinterConnection,
  type PrinterDriver,
  PrintError,
  setDot,
  virtualPrinter,
  type VirtualPrinterOptions,
  VirtualTransport,
} from '@/lib/printing'
import type { SavedPrinter } from './connections'
import { type PrintSpec, type PrintTask, PrintTasks } from './tasks'

/** Without the pauses a real printer needs. */
const fastDriver: PrinterDriver = {
  ...virtualPrinter,
  estimatePrintMs: () => 0,
  *encode(job): Generator<EncodedSegment> {
    for (const segment of virtualPrinter.encode(job)) yield { ...segment, delayAfterMs: 0 }
  },
}

const printer: SavedPrinter = {
  id: 'p1',
  driverId: 'virtual',
  driverConfig: null,
  transport: 'virtual',
  name: 'Virtual printer',
  nameIsAuto: true,
  deviceName: null,
  bluetoothIds: [],
  usbVendorId: null,
  usbProductId: null,
  usbSerialNumber: null,
  roll: null,
  density: null,
  speed: null,
  headAlignment: null,
  offsetXMm: null,
  offsetYMm: null,
  ignoreStatus: false,
  bleChunkSize: null,
  bleChunkDelayMs: null,
  copyDelayMs: null,
  finishInterrupted: true,
  isDefault: true,
  createdAt: 0,
  lastConnectedAt: null,
}

/** Copy n has a black column at dot n, to tell the copies apart. */
function render(copyIndex: number) {
  const bitmap = createBitmap(mmToDots(50, 203), 40)
  for (let y = 0; y < 40; y++) setDot(bitmap, copyIndex, y)
  return Promise.resolve(bitmap)
}

function createSpec(changes: Partial<PrintSpec> = {}): PrintSpec {
  return {
    printer,
    label: { id: 'l1', name: 'Jar' },
    copies: 3,
    settings: { headAlignment: 'left' },
    ignoreMediaMismatch: false,
    roll: null,
    render,
    isSerial: true,
    fitTo: null,
    ...changes,
  }
}

function setUp(options: VirtualPrinterOptions = {}) {
  const transport = new VirtualTransport(options)
  const connection = new PrinterConnection(transport, fastDriver)
  const printed: string[] = []
  const failures: PrintError[] = []
  const tasks = new PrintTasks({
    connect: async () => {
      const failure = failures.shift()
      if (failure) throw failure
      await connection.connect()
      return connection
    },
    onPrinted: (id) => printed.push(id),
  })
  const until = async (condition: (task: PrintTask | null) => boolean) => {
    for (let i = 0; i < 1000 && !condition(tasks.getSnapshot()); i++) await Bun.sleep(5)
    expect(condition(tasks.getSnapshot())).toBe(true)
  }
  /** Which copies came out, read from the column that is black. */
  const copies = () =>
    transport.pages.map(
      ({ bitmap }) =>
        [...(bitmap.data.subarray(0, 1) ?? [])].map((byte) => Math.clz32(byte) - 24)[0],
    )
  return { transport, tasks, printed, failures, until, copies }
}

test('cancelling reaches the attempt to connect', async () => {
  const tasks = new PrintTasks({
    connect: (_, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new PrintError('aborted', 'Aborted')))
      }),
    onPrinted: () => undefined,
  })
  const done = tasks.start(createSpec())
  tasks.cancel()
  await done
  expect(tasks.getSnapshot()?.result).toEqual({ outcome: 'cancelled', error: null })
})

describe('print tasks', () => {
  test('"do not ask again" ends the pause for this task, also when it is printed again', async () => {
    const { tasks, until, transport } = setUp({ paperOut: true })
    const done = tasks.start(createSpec({ copies: 2 }))
    await until((task) => task?.job?.pauseReason === 'out-of-labels')
    tasks.ignoreStatus()
    await until(() => transport.pages.length === 1)
    transport.simulateData(0x1a, 0x0f, 0x0c)
    await until(() => transport.pages.length === 2)
    transport.simulateData(0x1a, 0x0f, 0x0c)
    await done
    const task = tasks.getSnapshot()
    expect(task?.result?.outcome).toBe('completed')
    expect(task?.spec.printer.ignoreStatus).toBe(true)
  })

  test('prints every copy and reports the label as printed once', async () => {
    const { tasks, printed, copies } = setUp()
    const done = tasks.start(createSpec())
    expect(tasks.isActive).toBe(true)
    await done
    expect(tasks.getSnapshot()).toMatchObject({
      completedCopies: 3,
      result: { outcome: 'completed', error: null },
    })
    expect(copies()).toEqual([0, 1, 2])
    expect(printed).toEqual(['l1'])
    tasks.dismiss()
    expect(tasks.getSnapshot()).toBeNull()
  })

  test('a notice that expires late does not dismiss the next task', async () => {
    const { tasks } = setUp()
    const running = tasks.start(createSpec({ copies: 1 }))
    const id = tasks.getSnapshot()?.id
    tasks.dismiss(id)
    expect(tasks.isActive).toBe(true)
    await running
    await tasks.start(createSpec({ copies: 1 }))
    tasks.dismiss(id)
    expect(tasks.getSnapshot()?.result?.outcome).toBe('completed')
    tasks.dismiss(tasks.getSnapshot()?.id)
    expect(tasks.getSnapshot()).toBeNull()
  })

  test('after a lost connection prints only what is missing and goes on counting', async () => {
    const { tasks, copies, failures } = setUp({ disconnectAfterPages: 1 })
    await tasks.start(createSpec())
    const lost = {
      completedCopies: 1,
      result: { outcome: 'failed', error: { code: 'disconnected' } },
    }
    expect(tasks.getSnapshot()).toMatchObject(lost)
    // The user closes the chooser: nothing changes.
    failures.push(new PrintError('chooser-cancelled', 'Closed'))
    await tasks.retry()
    expect(tasks.getSnapshot()).toMatchObject(lost)
    const id = tasks.getSnapshot()?.id
    await tasks.retry()
    expect(tasks.getSnapshot()).toMatchObject({
      id,
      completedCopies: 3,
      result: { outcome: 'completed' },
    })
    expect(copies()).toEqual([0, 1, 2])
  })

  test('out of labels: goes on by itself, or when the user says so', async () => {
    const { transport, tasks, until } = setUp({ paperOutAfterPages: 1 })
    const done = tasks.start(createSpec())
    await until((task) => task?.job?.pauseReason === 'out-of-labels')
    tasks.resume()
    await until(() => transport.pages.length === 2)
    transport.simulate({ paperOut: false })
    await done
    expect(tasks.getSnapshot()?.result?.outcome).toBe('completed')
  })

  test('cancelling', async () => {
    const { transport, tasks, printed, until } = setUp({ printMs: 50 })
    const done = tasks.start(createSpec())
    await until((task) => task?.completedCopies === 1)
    tasks.cancel()
    expect(tasks.getSnapshot()?.isCancelling).toBe(true)
    await done
    expect(tasks.getSnapshot()?.result).toEqual({ outcome: 'cancelled', error: null })
    expect(transport.pages.length).toBeLessThan(3)
    expect(printed).toEqual(['l1'])
  })

  test('cancelling before the printer is connected prints nothing', async () => {
    const { transport, tasks, printed } = setUp()
    const done = tasks.start(createSpec())
    tasks.cancel()
    await done
    expect(tasks.getSnapshot()?.result?.outcome).toBe('cancelled')
    expect([transport.pages.length, printed.length]).toEqual([0, 0])
  })

  test('failures before printing end up in the snapshot', async () => {
    const { tasks, printed } = setUp()
    await tasks.start(createSpec({ render: () => Promise.reject(new Error('No canvas')) }))
    expect(tasks.getSnapshot()?.result).toMatchObject({
      outcome: 'failed',
      error: { code: 'invalid-job' },
    })
    expect(printed).toEqual([])
  })

  test('a later copy that cannot be drawn is reported; trying again continues there', async () => {
    const { tasks, copies } = setUp()
    let isBroken = true
    const flaky = (index: number) =>
      index === 1 && isBroken
        ? Promise.reject(new Error('A picture of the label is not loaded'))
        : render(index)
    await tasks.start(createSpec({ render: flaky }))
    expect(tasks.getSnapshot()).toMatchObject({
      completedCopies: 1,
      result: { outcome: 'failed', error: { code: 'invalid-job' } },
    })
    await tasks.retry()
    expect(tasks.getSnapshot()).toMatchObject({
      completedCopies: 1,
      result: { outcome: 'failed', error: { code: 'invalid-job' } },
    })
    isBroken = false
    await tasks.retry()
    expect(tasks.getSnapshot()?.result?.outcome).toBe('completed')
    expect(copies()).toEqual([0, 1, 2])
  })

  test('a different roll is reported before anything is printed', async () => {
    const { transport, tasks } = setUp({ loadedLabel: { widthMm: 40, heightMm: 30 } })
    const size = { widthMm: 50, heightMm: 30 }
    await tasks.start(createSpec({ size }))
    expect(tasks.getSnapshot()?.result?.error).toMatchObject({
      code: 'media-mismatch',
      details: { loadedLabel: { widthMm: 40, heightMm: 30 } },
    })
    expect(transport.pages).toHaveLength(0)
    await tasks.start(createSpec({ size, ignoreMediaMismatch: true }))
    expect(tasks.getSnapshot()?.result?.outcome).toBe('completed')
  })

  test('only one task at a time', async () => {
    const { transport, tasks } = setUp({ printMs: 20 })
    const done = tasks.start(createSpec({ copies: 1 }))
    await tasks.start(createSpec({ copies: 5 }))
    await done
    expect(transport.pages).toHaveLength(1)
  })

  test('warns about a low battery', async () => {
    const { tasks } = setUp({ batteryPercent: 9 })
    await tasks.start(createSpec({ copies: 1 }))
    expect(tasks.getSnapshot()).toMatchObject({
      batteryPercent: 9,
      job: { warnings: ['low-battery'] },
    })
  })
})
