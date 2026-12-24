import type {
  BluetoothChooserOptions,
  DeviceIdentity,
  DriverMatch,
  DriverRegistry,
} from './drivers/registry'
import { PrintError } from './errors'
import type { PrinterDriver } from './types'
import {
  assertSupported,
  chooserError,
  isWebBluetoothSupported,
  isWebUsbSupported,
} from './transport/support'
import type { Transport } from './transport/transport'
import { WebBluetoothTransport } from './transport/web-bluetooth'
import { readUsbModel, usbDeviceId, WebUsbTransport } from './transport/web-usb'

/** A device the user has given this site access to. */
export interface DiscoveredPrinter {
  kind: 'bluetooth' | 'usb'
  /** Matches `Transport.deviceId`; persist it to recognize the printer in `listPermittedPrinters`. */
  id: string
  name: string
  /** Best first. Use `matches[0]` right away only if `certain`; otherwise ask for the model. */
  matches: DriverMatch[]
  certain: boolean
  /** Only for USB devices. */
  usb: { vendorId: number; productId: number; serialNumber: string | null } | null
  /**
   * Asks the device for its model, if it can be asked. Returns it with better `matches`, or as it was if
   * the answer does not help. Rejects if the device cannot be opened.
   */
  identify?(signal: AbortSignal): Promise<DiscoveredPrinter>
  /** Any driver can be passed, not only a matching one. */
  createTransport(driver: PrinterDriver): Transport
}

function describe(
  registry: DriverRegistry,
  identity: DeviceIdentity,
  id: string,
  usb: DiscoveredPrinter['usb'],
  createTransport: DiscoveredPrinter['createTransport'],
): DiscoveredPrinter {
  const matches = registry.match(identity)
  const certain = matches[0]?.confidence === 'model' && matches[1]?.confidence !== 'model'
  return {
    kind: identity.kind,
    id,
    name: identity.name ?? '',
    matches,
    certain,
    usb,
    createTransport,
  }
}

function fromBluetooth(registry: DriverRegistry, device: BluetoothDevice): DiscoveredPrinter {
  return describe(registry, { kind: 'bluetooth', name: device.name }, device.id, null, (driver) => {
    if (!driver.ble)
      throw new PrintError('no-compatible-interface', `${driver.name} has no Bluetooth support`)
    return new WebBluetoothTransport(device, driver.ble)
  })
}

function fromUsb(registry: DriverRegistry, device: USBDevice, model?: string): DiscoveredPrinter {
  const classCodes = device.configurations.flatMap((configuration) =>
    configuration.interfaces.flatMap((item) =>
      item.alternates.map((alternate) => alternate.interfaceClass),
    ),
  )
  const { vendorId, productId } = device
  const name = device.productName ?? undefined
  const printer = describe(
    registry,
    { kind: 'usb', name, vendorId, productId, classCodes, model },
    usbDeviceId(device),
    { vendorId, productId, serialNumber: device.serialNumber ?? null },
    (driver) => {
      if (!driver.usb)
        throw new PrintError('no-compatible-interface', `${driver.name} has no USB support`)
      return new WebUsbTransport(device, driver.usb)
    },
  )
  return {
    ...printer,
    identify: async (signal) => {
      const answer = await readUsbModel(device, signal)
      return answer ? fromUsb(registry, device, answer) : printer
    },
  }
}

/** Opens the browser's Bluetooth chooser. Must be called from a click handler. */
export async function requestBluetoothPrinter(
  registry: DriverRegistry,
  options: BluetoothChooserOptions = {},
): Promise<DiscoveredPrinter> {
  assertSupported('bluetooth')
  try {
    return fromBluetooth(
      registry,
      await navigator.bluetooth.requestDevice(registry.bluetoothRequestOptions(options)),
    )
  } catch (error) {
    throw chooserError(error)
  }
}

/** Opens the browser's USB chooser. Must be called from a click handler. */
export async function requestUsbPrinter(registry: DriverRegistry): Promise<DiscoveredPrinter> {
  assertSupported('usb')
  try {
    return fromUsb(registry, await navigator.usb.requestDevice(registry.usbRequestOptions()))
  } catch (error) {
    throw chooserError(error)
  }
}

/**
 * Devices permitted earlier, usable without a chooser. USB ones are plugged in; Bluetooth ones may
 * be out of range. Chrome only has `bluetooth.getDevices()` behind a flag, so expect Bluetooth
 * printers to be missing after a page reload and offer the chooser again.
 */
export async function listPermittedPrinters(
  registry: DriverRegistry,
): Promise<DiscoveredPrinter[]> {
  const found: DiscoveredPrinter[] = []
  if (isWebBluetoothSupported() && typeof navigator.bluetooth.getDevices === 'function') {
    const devices = await navigator.bluetooth.getDevices().catch(() => [])
    found.push(...devices.map((device) => fromBluetooth(registry, device)))
  }
  if (isWebUsbSupported()) {
    const devices = await navigator.usb.getDevices().catch(() => [])
    found.push(...devices.map((device) => fromUsb(registry, device)))
  }
  return found
}
