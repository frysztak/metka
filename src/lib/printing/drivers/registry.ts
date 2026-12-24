import type { DriverConfig, MatchConfidence, PrinterDriver } from '../types'
import { createGenericEscPosDriver } from './escpos'
import { phomemoD30 } from './phomemo-d30'
import { phomemoM110, phomemoM120, phomemoM220, phomemoM221, phomemoM421 } from './phomemo-m'
import { phomemoM220Alternative } from './phomemo-m220-alternative'
import { phomemoM02, phomemoM02Pro, phomemoM02S, phomemoT02 } from './phomemo-m02'
import { virtualPrinter } from './virtual'

/** What is known about a device before connecting to it. */
export interface DeviceIdentity {
  kind: 'bluetooth' | 'usb'
  name?: string
  vendorId?: number
  productId?: number
  /** What a USB printer answered when asked for its model. */
  model?: string
  /** USB interface classes. */
  classCodes?: readonly number[]
}

export interface DriverMatch {
  driver: PrinterDriver
  confidence: MatchConfidence
}

export interface BluetoothChooserOptions {
  acceptAll?: boolean
  name?: string
}

const RANK: Record<MatchConfidence, number> = { model: 2, family: 1, generic: 0 }

export class DriverRegistry {
  readonly #drivers = new Map<string, PrinterDriver>()

  constructor(drivers: Iterable<PrinterDriver> = []) {
    for (const driver of drivers) this.register(driver)
  }

  register(driver: PrinterDriver): void {
    if (this.#drivers.has(driver.id)) throw new Error(`Duplicate driver id "${driver.id}"`)
    this.#drivers.set(driver.id, driver)
  }

  list(): PrinterDriver[] {
    return [...this.#drivers.values()]
  }

  /** Looks up a persisted driver id, applying the persisted configuration if the driver has one. */
  get(id: string, config?: DriverConfig): PrinterDriver | undefined {
    const driver = this.#drivers.get(id)
    return config && driver?.configure ? driver.configure(config) : driver
  }

  /**
   * Candidate drivers, best first. Only a single `model` match is certain; otherwise let the user
   * choose. Bluetooth devices nobody recognizes get the configurable drivers as `generic` matches.
   */
  match(device: DeviceIdentity): DriverMatch[] {
    const found: { driver: PrinterDriver; confidence: MatchConfidence; specificity: number }[] = []
    for (const driver of this.#drivers.values()) {
      const hits =
        device.kind === 'usb'
          ? driver.usb
            ? matchUsb(driver, device)
            : []
          : driver.ble
            ? matchName(driver, device)
            : []
      const best = hits.toSorted(
        (a, b) => RANK[b.confidence] - RANK[a.confidence] || b.specificity - a.specificity,
      )[0]
      if (best) found.push({ driver, ...best })
    }
    found.sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || b.specificity - a.specificity)
    // "M02 Pro" also starts with "M02": keep only the longest model name.
    const top = found[0]
    return found
      .filter(
        (entry) =>
          entry === top || entry.confidence !== 'model' || entry.specificity === top?.specificity,
      )
      .map(({ driver, confidence }) => ({ driver, confidence }))
  }

  /**
   * Options for `navigator.bluetooth.requestDevice`. With `acceptAll` the browser lists every device
   * nearby, which is needed for printers no driver knows by name. With `name` it lists only that one,
   * for connecting a known printer again.
   */
  bluetoothRequestOptions({
    acceptAll = false,
    name,
  }: BluetoothChooserOptions = {}): RequestDeviceOptions {
    const drivers = this.list().filter((driver) => driver.ble)
    const services = new Set(
      drivers.flatMap((driver) => driver.ble?.profiles.map((profile) => profile.service) ?? []),
    )
    // Without being listed here, a service is inaccessible after connecting.
    const optionalServices = [...services]
    if (name) return { filters: [{ name }], optionalServices }
    if (acceptAll) return { acceptAllDevices: true, optionalServices }
    const prefixes = new Set(
      drivers.flatMap((driver) => driver.match.names.map(({ prefix }) => prefix)),
    )
    return { filters: [...prefixes].map((namePrefix) => ({ namePrefix })), optionalServices }
  }

  /** Options for `navigator.usb.requestDevice`. */
  usbRequestOptions(): USBDeviceRequestOptions {
    const filters = new Map<string, USBDeviceFilter>()
    for (const driver of this.#drivers.values()) {
      if (!driver.usb) continue
      for (const { vendorId, productId, classCode } of driver.match.usb) {
        const filter: USBDeviceFilter = {}
        if (vendorId !== undefined) filter.vendorId = vendorId
        if (productId !== undefined) filter.productId = productId
        if (classCode !== undefined) filter.classCode = classCode
        filters.set(JSON.stringify(filter), filter)
      }
    }
    return { filters: [...filters.values()] }
  }
}

type Hit = { confidence: MatchConfidence; specificity: number }

function matchName(driver: PrinterDriver, { name = '' }: DeviceIdentity): Hit[] {
  const hits: Hit[] = driver.match.names
    .filter(
      ({ prefix, pattern }) =>
        name.toLowerCase().startsWith(prefix.toLowerCase()) && (pattern?.test(name) ?? true),
    )
    .map(({ prefix, confidence }) => ({ confidence, specificity: prefix.length }))
  return hits.length === 0 && driver.configure ? [{ confidence: 'generic', specificity: 0 }] : hits
}

function matchUsb(driver: PrinterDriver, device: DeviceIdentity): Hit[] {
  const reported = device.model?.toLowerCase()
  const isReported = driver.models.some((model) => model.toLowerCase() === reported)
  return driver.match.usb
    .filter(
      ({ vendorId, productId, classCode }) =>
        (vendorId === undefined || vendorId === device.vendorId) &&
        (productId === undefined || productId === device.productId) &&
        (classCode === undefined || device.classCodes?.includes(classCode)),
    )
    .map(({ confidence }) => ({ confidence: isReported ? 'model' : confidence, specificity: 0 }))
}

/** All built-in drivers. The order decides which of several equally likely models is offered first. */
export function createDefaultRegistry(): DriverRegistry {
  return new DriverRegistry([
    phomemoM220,
    phomemoM221,
    phomemoM110,
    phomemoM120,
    phomemoM421,
    phomemoM02,
    phomemoM02S,
    phomemoM02Pro,
    phomemoT02,
    phomemoD30,
    phomemoM220Alternative,
    createGenericEscPosDriver(),
    virtualPrinter,
  ])
}
