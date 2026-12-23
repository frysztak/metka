import type { EncodedSegment, PrinterDriver, PrintSpeed, UsbMatcher } from '../types'
import { bytes, encodeRaster, ESC, printMs, US } from './commands'
import {
  createPhomemoStatusParser,
  PHOMEMO_BLE,
  PHOMEMO_COPY_DELAY_MS,
  PHOMEMO_STATUS_QUERIES,
} from './phomemo-status'

/*
 * Phomemo M02 / M02S / M02 Pro / T02: pocket printers for continuous 53 mm paper.
 *
 * Confirmed by phomemo-tools (cups/filter/rastertopm02_t02.py, README section 4, cups/drv/phomemo-m02*.drv):
 *   1B 40, 1B 61 01        initialize, centre
 *   1D 76 30 00 ...        raster blocks of at most 255 lines
 *   1B 64 n                feed: 2 lines on the M02, 4 on the T02
 * `1F 11 02 04` is in the README's M02 capture; s04/phomemo verified it on an M02 Pro.
 */
const MAX_ROWS = 255

/** UNVERIFIED: only used for time estimates. */
const MM_PER_SECOND: Record<PrintSpeed, number> = { slow: 15, normal: 15, fast: 15 }

interface M02Model {
  id: string
  model: string
  namePrefixes: readonly string[]
  dpi: number
  headWidthDots: number
  feedLines: number
  init: readonly number[]
  usb?: readonly UsbMatcher[]
}

function createM02Driver(spec: M02Model): PrinterDriver {
  return {
    id: spec.id,
    vendor: 'Phomemo',
    name: `Phomemo ${spec.model}`,
    models: [spec.model],
    verification: 'protocol-reference',
    capabilities: {
      dpi: spec.dpi,
      headWidthDots: spec.headWidthDots,
      mediaWidthMm: { min: 15, max: 53 },
      mediaLengthMm: { min: 5, max: 1000 },
      mediaTypes: ['continuous'],
      // phomymo sends ESC 7 heat settings, but no source confirms an effect on these models.
      density: null,
      speeds: [],
      defaultSpeed: null,
      headAlignment: 'center',
      rotation: 0,
      reports: {
        battery: true,
        paper: true,
        cover: true,
        // The meaning of the frames was observed on this model (s04/phomemo).
        coverVerified: spec.id === 'phomemo-m02-pro',
        labelSize: false,
        completion: true,
      },
    },
    match: {
      names: spec.namePrefixes.map((prefix) => ({ prefix, confidence: 'model' as const })),
      usb: spec.usb ?? [],
    },
    ble: PHOMEMO_BLE,
    usb: { chunkSize: 1024, chunkDelayMs: 0 },
    *encode({ bitmap }): Generator<EncodedSegment> {
      yield { kind: 'setup', bytes: bytes(ESC, 0x40), delayAfterMs: 100 }
      yield { kind: 'setup', bytes: bytes(ESC, 0x61, 0x01, ...spec.init), delayAfterMs: 30 }
      yield* encodeRaster(bitmap, MAX_ROWS)
      yield { kind: 'finish', bytes: bytes(ESC, 0x64, spec.feedLines), delayAfterMs: 300 }
    },
    statusQueries: PHOMEMO_STATUS_QUERIES,
    createStatusParser: () => createPhomemoStatusParser(),
    copyDelayMs: PHOMEMO_COPY_DELAY_MS,
    estimatePrintMs: (bitmap) => printMs(bitmap, spec.dpi, MM_PER_SECOND, 'normal'),
  }
}

const M02_INIT = [US, 0x11, 0x02, 0x04]

export const phomemoM02: PrinterDriver = createM02Driver({
  id: 'phomemo-m02',
  model: 'M02',
  namePrefixes: ['M02', 'Mr.in_M02'],
  dpi: 203,
  headWidthDots: 384,
  feedLines: 2,
  init: M02_INIT,
  usb: [{ vendorId: 0x0493, productId: 0xb002, confidence: 'model' }], // cups/backend/phomemo.py
})

export const phomemoM02S: PrinterDriver = createM02Driver({
  id: 'phomemo-m02s',
  model: 'M02S',
  namePrefixes: ['M02S'],
  dpi: 300, // cups/drv/phomemo-m02pro.drv
  headWidthDots: 576, // UNVERIFIED: taken over from the M02 Pro
  feedLines: 2,
  init: M02_INIT,
})

export const phomemoM02Pro: PrinterDriver = createM02Driver({
  id: 'phomemo-m02-pro',
  model: 'M02 Pro',
  namePrefixes: ['M02 Pro', 'M02Pro'],
  dpi: 300, // cups/drv/phomemo-m02pro.drv
  headWidthDots: 576, // s04/phomemo PROTOCOL.md, verified on hardware (phomymo assumes 624)
  feedLines: 2,
  init: M02_INIT,
})

export const phomemoT02: PrinterDriver = createM02Driver({
  id: 'phomemo-t02',
  model: 'T02',
  namePrefixes: ['T02'],
  dpi: 203,
  headWidthDots: 384,
  feedLines: 4,
  init: [],
})
