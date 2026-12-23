import { dotsToMm } from '../bitmap'
import { PrintError } from '../errors'
import { DRIVER_CONFIG_LIMITS } from '../limits'
import type { BleProfile, DriverConfig, EncodedSegment, PrinterDriver } from '../types'
import { bleUuid } from '../util'
import { bytes, encodeRaster, ESC, printMs } from './commands'

/** Serial-over-GATT services common on cheap thermal printers. Characteristics are found by their properties. */
const GENERIC_PROFILES: readonly BleProfile[] = [
  bleUuid(0xff00),
  bleUuid(0xffe0),
  bleUuid(0xae30),
  bleUuid(0x18f0),
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
].map((service) => ({ service }))

export const GENERIC_ESCPOS_DEFAULTS = { headWidthDots: 384, dpi: 203 } as const

const isWithin = (value: number, { min, max }: { min: number; max: number }) =>
  value >= min && value <= max

/**
 * Fallback for unknown printers: standard ESC/POS raster graphics (`GS v 0`), nothing vendor-specific.
 * The printer's state is unknown, so the end of a page is estimated.
 */
export function createGenericEscPosDriver(config: DriverConfig = {}): PrinterDriver {
  const {
    headWidthDots = GENERIC_ESCPOS_DEFAULTS.headWidthDots,
    dpi = GENERIC_ESCPOS_DEFAULTS.dpi,
  } = config
  if (
    !Number.isInteger(headWidthDots) ||
    !isWithin(headWidthDots, DRIVER_CONFIG_LIMITS.headWidthDots) ||
    !isWithin(dpi, DRIVER_CONFIG_LIMITS.dpi)
  ) {
    throw new PrintError(
      'invalid-job',
      `Invalid printer configuration: ${headWidthDots} dots at ${dpi} dpi`,
    )
  }
  return {
    id: 'generic-escpos',
    vendor: 'Generic',
    name: 'ESC/POS printer',
    models: [],
    verification: 'unverified',
    capabilities: {
      dpi,
      headWidthDots,
      mediaWidthMm: { min: 10, max: Math.ceil(dotsToMm(headWidthDots, dpi)) },
      mediaLengthMm: { min: 5, max: 1000 },
      mediaTypes: ['continuous'],
      density: null,
      speeds: [],
      defaultSpeed: null,
      headAlignment: 'center',
      rotation: 0,
      reports: {
        battery: false,
        paper: false,
        cover: false,
        coverVerified: false,
        labelSize: false,
        completion: false,
      },
    },
    match: { names: [], usb: [{ classCode: 7, confidence: 'generic' }] },
    ble: { profiles: GENERIC_PROFILES, chunkSize: 128, chunkDelayMs: 20 },
    usb: { chunkSize: 1024, chunkDelayMs: 0 },
    *encode({ bitmap }): Generator<EncodedSegment> {
      yield { kind: 'setup', bytes: bytes(ESC, 0x40), delayAfterMs: 100 }
      yield* encodeRaster(bitmap, 255)
      yield { kind: 'finish', bytes: bytes(ESC, 0x64, 0x03) }
    },
    statusQueries: [],
    createStatusParser: () => null,
    estimatePrintMs: (bitmap) => printMs(bitmap, dpi, { slow: 30, normal: 30, fast: 30 }, 'normal'),
    configure: createGenericEscPosDriver,
  }
}
