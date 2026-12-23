import { z } from 'zod'
import type { DiscoveredPrinter, OpenPage } from '@/lib/printing'

const recordSchema = z.object({
  page: z.object({
    blockBytes: z
      .int()
      .min(1)
      .max(0xffff * 0xffff),
    printMs: z.number().min(0).max(3_600_000),
  }),
  /** Id of the saved printer; `null` after it was removed. */
  printerId: z.string().nullable(),
  /** Identifies this very device. */
  keys: z.array(z.string()),
  /** What it has in common with others of its model. */
  sharedKey: z.string().nullable(),
})

type OpenPageRecord = z.infer<typeof recordSchema>

export interface OpenPageStorage {
  load: () => string | null
  save: (value: string | null) => void
}

export type DeviceIdentity = Pick<DiscoveredPrinter, 'kind' | 'id' | 'name' | 'usb'>

/** What several USB printers of one kind may report: M220s all have this one (phomemo-tools issue 53). */
const GENERIC_SERIALS = ['', '1234567890ABCDEF']

export const hasSharedSerial = ({ usb }: Pick<DiscoveredPrinter, 'usb'>) =>
  usb !== null && GENERIC_SERIALS.includes(usb.serialNumber ?? '')

/** Most printers call themselves by their serial number (`Q199E1234567`), some by their model (`M220`). */
const isSerialNumber = (name: string) => (name.match(/\d/g)?.length ?? 0) >= 5

/** `null`: the virtual printer, of which there is one. */
function identify(device: DeviceIdentity | null): Pick<OpenPageRecord, 'keys' | 'sharedKey'> {
  if (!device) return { keys: ['virtual'], sharedKey: null }
  if (device.usb) {
    const { vendorId, productId, serialNumber } = device.usb
    const key = `usb:${vendorId}:${productId}:${serialNumber ?? ''}`
    return hasSharedSerial(device) ? { keys: [], sharedKey: key } : { keys: [key], sharedKey: null }
  }
  const nameKey = `name:${device.name}`
  const keys = [`bluetooth:${device.id}`]
  // The id changes with every visit, the name does not.
  if (isSerialNumber(device.name)) return { keys: [...keys, nameKey], sharedKey: null }
  return { keys, sharedKey: device.name ? nameKey : null }
}

/**
 * Which printers may still be in the middle of an image, also after reloading the page or after removing
 * and adding the printer. In the browser, not on the server: only the browser that was cut off knows, it
 * has to be written while the server may be unreachable, and Bluetooth ids are different in every browser.
 */
export class OpenPages {
  readonly #storage: OpenPageStorage | undefined
  /** The virtual printer forgets everything when the page is closed, so nothing about it is stored. */
  #virtual: OpenPageRecord[] = []
  #others: OpenPageRecord[] = []
  #lastStored: string | null = null

  constructor(storage?: OpenPageStorage) {
    this.#storage = storage
  }

  /** With `null` as `printerId` for a device that is being added. */
  find(printerId: string | null, device: DeviceIdentity | null): OpenPage | null {
    return this.#find(printerId, device)?.page ?? null
  }

  /** Remembers the open page of a saved printer, or that there is none any more. */
  set(printerId: string, device: DeviceIdentity | null, page: OpenPage | null): void {
    const { keys, sharedKey } = identify(device)
    const records = this.#read()
    const rest = records.filter(
      (record) => record.printerId !== printerId && !record.keys.some((key) => keys.includes(key)),
    )
    if (page || rest.length < records.length)
      this.#write(page ? [...rest, { page, printerId, keys, sharedKey }] : rest)
  }

  /** The device was added; what is known about it belongs to the saved printer from now on. */
  claim(printerId: string, device: DeviceIdentity | null): void {
    const found = this.#find(null, device)
    if (!found) return
    const rest = this.#read().filter((record) => record !== found)
    this.#write([...rest, { page: found.page, printerId, ...identify(device) }])
  }

  /** The printer was removed, but the device may be added again. */
  release(printerId: string): void {
    const records = this.#read()
    if (!records.some((record) => record.printerId === printerId)) return
    this.#write(
      records.map((record) =>
        record.printerId === printerId ? { ...record, printerId: null } : record,
      ),
    )
  }

  #find(printerId: string | null, device: DeviceIdentity | null): OpenPageRecord | undefined {
    const { keys, sharedKey } = identify(device)
    const records = this.#read()
    return (
      records.find((record) => printerId !== null && record.printerId === printerId) ??
      records.find((record) => record.keys.some((key) => keys.includes(key))) ??
      // Two printers that look alike cannot be told apart, but one that is still saved is another one.
      records.find(
        (record) =>
          printerId === null &&
          record.printerId === null &&
          sharedKey !== null &&
          record.sharedKey === sharedKey,
      )
    )
  }

  /** Always from the storage, because other tabs write to it, too. */
  #read(): readonly OpenPageRecord[] {
    if (this.#storage) {
      const stored = this.#storage.load()
      if (stored !== this.#lastStored) {
        this.#lastStored = stored
        this.#others = parseRecords(stored)
      }
    }
    return [...this.#virtual, ...this.#others]
  }

  #write(records: readonly OpenPageRecord[]): void {
    const isVirtual = ({ keys }: OpenPageRecord) => keys.includes('virtual')
    this.#virtual = records.filter(isVirtual)
    this.#others = records.filter((record) => !isVirtual(record))
    this.#lastStored = this.#others.length > 0 ? JSON.stringify(this.#others) : null
    this.#storage?.save(this.#lastStored)
  }
}

function parseRecords(text: string | null): OpenPageRecord[] {
  if (!text) return []
  try {
    return z.array(recordSchema).parse(JSON.parse(text))
  } catch {
    // From another version. The worst that can happen is a spoiled label.
    return []
  }
}
