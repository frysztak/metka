export type { Bitmap1, RgbaImage } from './bitmap'
export {
  bitmapToRgba,
  createBitmap,
  dotsToMm,
  fitToHead,
  getDot,
  mmToDots,
  prepareBitmap,
  rotateBitmap,
  setDot,
} from './bitmap'
export type { ConnectionSnapshot, FinishOptions, OpenPage } from './connection'
export { PrinterConnection } from './connection'
export type { DecodedItem, DecodedPage, DecodedParams } from './decoder'
export { decodePrintStream, PrintStreamDecoder } from './decoder'
export { fromNativeDensity } from './drivers/commands'
export type { DiscoveredPrinter } from './discovery'
export { listPermittedPrinters, requestBluetoothPrinter, requestUsbPrinter } from './discovery'
export type { DitherAlgorithm, RasterizeOptions } from './dither'
export { rasterize, toGrayscale } from './dither'
export { createGenericEscPosDriver, GENERIC_ESCPOS_DEFAULTS } from './drivers/escpos'
export { phomemoD30 } from './drivers/phomemo-d30'
export {
  phomemoM110,
  phomemoM120,
  phomemoM220,
  phomemoM221,
  phomemoM421,
} from './drivers/phomemo-m'
export { phomemoM220Alternative } from './drivers/phomemo-m220-alternative'
export { phomemoM02, phomemoM02Pro, phomemoM02S, phomemoT02 } from './drivers/phomemo-m02'
export type { BluetoothChooserOptions, DeviceIdentity, DriverMatch } from './drivers/registry'
export { createDefaultRegistry, DriverRegistry } from './drivers/registry'
export { virtualPrinter } from './drivers/virtual'
export type { PrintErrorCode, PrintErrorDetails } from './errors'
export { isPrintError, PrintError, toPrintError } from './errors'
export type {
  JobSnapshot,
  JobState,
  JobTiming,
  PauseReason,
  PrintJob,
  PrintRequest,
  PrintResult,
  PrintWarning,
} from './job'
export { LOW_BATTERY_PERCENT } from './job'
export { DRIVER_CONFIG_LIMITS, MAX_COPIES, MAX_OFFSET_Y_MM, TUNING_LIMITS } from './limits'
export { startTimer } from './timer'
export { withAbort } from './util'
export { createTestPattern } from './test-pattern'
export type { PrintingSupport } from './transport/support'
export {
  getPrintingSupport,
  isSecureContextAvailable,
  isWebBluetoothSupported,
  isWebUsbSupported,
} from './transport/support'
export type {
  Transport,
  TransportKind,
  TransportState,
  TransportStateChange,
  WriteOptions,
} from './transport/transport'
export { BaseTransport } from './transport/transport'
export type { VirtualPrinterOptions } from './transport/virtual'
export { VirtualTransport } from './transport/virtual'
export type { WebBluetoothOptions } from './transport/web-bluetooth'
export { WebBluetoothTransport } from './transport/web-bluetooth'
export { WebUsbTransport } from './transport/web-usb'
export type * from './types'
