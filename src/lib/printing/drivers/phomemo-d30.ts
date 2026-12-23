import type { Bitmap1 } from '../bitmap'
import type { EncodedSegment, PrinterDriver } from '../types'
import { bytes, DENSITY_SCALE, encodeRaster, ESC, nativeDensity, printMs, US } from './commands'
import { M_MEDIA } from './phomemo-m'
import {
  createPhomemoStatusParser,
  PHOMEMO_BLE,
  PHOMEMO_COPY_DELAY_MS,
  PHOMEMO_STATUS_QUERIES,
} from './phomemo-status'

/** phomymo printer.js printDSeries: distance from the head to the cutter, about 7 mm. */
const CUTTER_ROWS = 56

function appendBlankRows(bitmap: Bitmap1, rows: number): Bitmap1 {
  const data = new Uint8Array(bitmap.data.length + rows * bitmap.stride)
  data.set(bitmap.data)
  return { ...bitmap, height: bitmap.height + rows, data }
}

/**
 * Phomemo D30: 12-15 mm tape, printed sideways.
 *
 * phomemo-tools (cups/filter/rastertopd30.py) confirms ESC @ followed by one GS v 0 block with the image
 * turned by 90 degrees. The rest follows the BLE implementations phomymo (printDSeries) and
 * odensc/phomemo-d30-web-bluetooth, which end with ESC d 0. The `1F 11 24 00` prefix of the CUPS filter
 * ("unsure what it does") is left out: the BLE implementations work without it.
 */
export const phomemoD30: PrinterDriver = {
  id: 'phomemo-d30',
  vendor: 'Phomemo',
  name: 'Phomemo D30',
  models: ['D30'],
  verification: 'protocol-reference',
  capabilities: {
    dpi: 203,
    // UNVERIFIED: 15 mm is the widest tape phomymo offers; rasters are sent as wide as the tape.
    headWidthDots: 120,
    mediaWidthMm: { min: 12, max: 15 },
    mediaLengthMm: { min: 10, max: 300 },
    mediaTypes: ['gap', 'continuous'],
    density: DENSITY_SCALE,
    speeds: [],
    defaultSpeed: null,
    headAlignment: 'none',
    // Clockwise as in phomymo. rastertopd30.py turns the other way; that only flips which end comes out first.
    rotation: 90,
    reports: {
      battery: true,
      paper: true,
      cover: true,
      coverVerified: false,
      labelSize: false,
      completion: true,
    },
  },
  match: { names: [{ prefix: 'D30', confidence: 'model' }], usb: [] },
  ble: PHOMEMO_BLE,
  usb: null,
  *encode({ bitmap, settings }): Generator<EncodedSegment> {
    const media = settings.mediaType === 'continuous' ? 'continuous' : 'gap'
    // UNVERIFIED: ESC 7 with a heat time of 40-200, as in phomymo.
    yield {
      kind: 'setup',
      bytes: bytes(ESC, 0x37, 7, nativeDensity(settings.density, 40, 200), 2),
      delayAfterMs: 30,
    }
    yield { kind: 'setup', bytes: bytes(US, 0x11, M_MEDIA[media]), delayAfterMs: 30 }
    yield { kind: 'setup', bytes: bytes(ESC, 0x40) }
    yield* encodeRaster(
      media === 'continuous' ? appendBlankRows(bitmap, CUTTER_ROWS) : bitmap,
      0xffff,
    )
    yield { kind: 'finish', bytes: new Uint8Array(0), delayAfterMs: 100 }
    yield { kind: 'finish', bytes: bytes(ESC, 0x64, 0x00), delayAfterMs: 300 }
  },
  statusQueries: PHOMEMO_STATUS_QUERIES,
  createStatusParser: () => createPhomemoStatusParser(),
  copyDelayMs: PHOMEMO_COPY_DELAY_MS,
  estimatePrintMs: (bitmap) => printMs(bitmap, 203, { slow: 20, normal: 20, fast: 20 }, 'normal'),
}
