import { errorMessage, errorName, PrintError } from '../errors'

/** Web Bluetooth and WebUSB only exist on HTTPS pages and localhost. */
export function isSecureContextAvailable(): boolean {
  return globalThis.isSecureContext === true
}

export function isWebBluetoothSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator &&
    navigator.bluetooth !== undefined
  )
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator && navigator.usb !== undefined
}

export interface PrintingSupport {
  secureContext: boolean
  bluetooth: boolean
  usb: boolean
}

export function getPrintingSupport(): PrintingSupport {
  return {
    secureContext: isSecureContextAvailable(),
    bluetooth: isWebBluetoothSupported(),
    usb: isWebUsbSupported(),
  }
}

export function assertSupported(kind: 'bluetooth' | 'usb'): void {
  if (kind === 'bluetooth' ? isWebBluetoothSupported() : isWebUsbSupported()) return
  if (!isSecureContextAvailable()) {
    throw new PrintError(
      'insecure-context',
      'Printers are only accessible on HTTPS pages or localhost',
    )
  }
  throw new PrintError(
    'unsupported-browser',
    `This browser does not support ${kind === 'usb' ? 'WebUSB' : 'Web Bluetooth'}`,
  )
}

/** Interprets a rejection of `requestDevice()`. */
export function chooserError(error: unknown): PrintError {
  // Both APIs reject with NotFoundError when the user closes the chooser. Web Bluetooth does the
  // same if Bluetooth is off, telling the cases apart only by an unspecified message.
  if (errorName(error) === 'NotFoundError') {
    return new PrintError('chooser-cancelled', errorMessage(error), { cause: error })
  }
  if (errorName(error) === 'SecurityError' || errorName(error) === 'NotAllowedError') {
    return new PrintError('permission-denied', errorMessage(error), { cause: error })
  }
  return new PrintError('connect-failed', errorMessage(error), { cause: error })
}
