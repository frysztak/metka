import type {
  DriverCapabilities,
  EncodedSegment,
  EncodeJob,
  HeadAlignment,
  LabelSize,
  MediaType,
  PrinterDriver,
  PrintSpeed,
  UsbMatcher,
  Verification,
} from '../types'
import { bytes, DENSITY_SCALE, encodeRaster, ESC, nativeDensity, printMs, US } from './commands'
import {
  createPhomemoStatusParser,
  PHOMEMO_BLE,
  PHOMEMO_COPY_DELAY_MS,
  PHOMEMO_STATUS_QUERIES,
} from './phomemo-status'

/*
 * Phomemo M110 / M120 / M220 / M221 / M421.
 *
 * Confirmed by phomemo-tools (cups/filter/rastertopm110.py, README section 5, cups/drv/phomemo-m110.drv
 * and phomemo-m421.drv), including USB captures of the vendor software on an M110 and an M220:
 *   1B 4E 0D n   speed 1 (slow) - 5 (fast)
 *   1B 4E 04 n   density 1 - 15
 *   1F 11 n      media: 0A gaps, 0B continuous, 26 black marks
 *   1D 76 30 00  one raster block for the whole page
 *   1F F0 05 00 1F F0 03 00   end of page
 */

/** cups/drv/phomemo-m110.drv: MediaType 10, 11, 38. */
export const M_MEDIA: Record<MediaType, number> = {
  gap: 0x0a,
  continuous: 0x0b,
  'black-mark': 0x26,
}

/** The scale is documented (1-5); which steps the UI names map to is our choice. */
const M_SPEED: Record<PrintSpeed, number> = { slow: 1, normal: 3, fast: 5 }

/** M220 manual: 30-50 mm/s in five steps. */
const M_MM_PER_SECOND: Record<PrintSpeed, number> = { slow: 30, normal: 40, fast: 50 }

/*
 * phomymo printer.js printM110 and pyphomemo printer.py send every command as its own write with these
 * pauses; pyphomemo notes that an M110 discards the job if everything is merged into one stream.
 */
const COMMAND_DELAY_MS = 30
const BEFORE_FOOTER_DELAY_MS = 300
const AFTER_FOOTER_DELAY_MS = 500

/*
 * The block height field is 16 bit, and the whole page must be ONE block: on an M220 every further
 * GS v 0 starts a new label (phomemo-tools issue 13, confirmed there with vendor captures).
 */
const MAX_ROWS = 0xffff

function command(...values: number[]): EncodedSegment {
  return { kind: 'setup', bytes: bytes(...values), delayAfterMs: COMMAND_DELAY_MS }
}

export function* encodeMFamily({ bitmap, settings }: EncodeJob): Generator<EncodedSegment> {
  yield command(ESC, 0x4e, 0x0d, M_SPEED[settings.speed ?? 'normal'])
  yield command(ESC, 0x4e, 0x04, nativeDensity(settings.density, 1, 15))
  yield command(US, 0x11, M_MEDIA[settings.mediaType ?? 'gap'])
  yield* encodeRaster(bitmap, MAX_ROWS)
  yield { kind: 'finish', bytes: new Uint8Array(0), delayAfterMs: BEFORE_FOOTER_DELAY_MS }
  yield {
    kind: 'finish',
    bytes: bytes(US, 0xf0, 0x05, 0x00, US, 0xf0, 0x03, 0x00),
    delayAfterMs: AFTER_FOOTER_DELAY_MS,
  }
}

interface MModel {
  model: string
  /** Other names the same hardware reports. */
  aliases?: readonly string[]
  headWidthDots: number
  mediaWidthMm: { min: number; max: number }
  headAlignment: HeadAlignment
  isHeadAlignmentKnown?: boolean
  verification: Verification
  usb?: readonly UsbMatcher[]
  /** On the 1-10 scale. */
  defaultDensity?: number
  safeLengthMm?: number
  suppliedLabel?: LabelSize
}

/*
 * M110, M120, M220 and M221 share this STMicroelectronics "Virtual COM Port" ID with countless other
 * devices (phomemo-tools issues 37 and 53, the latter an lsusb dump of an M220). They expose a
 * printer-class interface with bulk IN and OUT. The user has to pick the model.
 */
const SHARED_USB: UsbMatcher = { vendorId: 0x0483, productId: 0x5740, confidence: 'family' }

function createMDriver(spec: MModel): PrinterDriver {
  const models = [spec.model, ...(spec.aliases ?? [])]
  const density = {
    ...DENSITY_SCALE,
    default: spec.defaultDensity ?? DENSITY_SCALE.default,
  }
  const capabilities: DriverCapabilities = {
    dpi: 203,
    headWidthDots: spec.headWidthDots,
    mediaWidthMm: spec.mediaWidthMm,
    mediaLengthMm: { min: 10, max: 300 },
    safeLengthMm: spec.safeLengthMm,
    suppliedLabel: spec.suppliedLabel,
    mediaTypes: ['gap', 'continuous', 'black-mark'],
    density,
    speeds: ['slow', 'normal', 'fast'],
    defaultSpeed: 'normal',
    headAlignment: spec.headAlignment,
    isHeadAlignmentKnown: spec.isHeadAlignmentKnown,
    rotation: 0,
    // UNVERIFIED on this family; see phomemo-status.ts. There is no safe way to ask for the label size.
    reports: {
      battery: true,
      paper: true,
      cover: true,
      coverVerified: false,
      labelSize: false,
      completion: true,
    },
  }
  return {
    id: `phomemo-${spec.model.toLowerCase()}`,
    vendor: 'Phomemo',
    name: `Phomemo ${spec.model}`,
    models,
    verification: spec.verification,
    capabilities,
    match: {
      names: [
        ...models.flatMap((model) => [
          { prefix: model, confidence: 'model' as const },
          // Bluetooth Classic name of older units: phomemo-tools cups/backend/phomemo.py.
          { prefix: `Mr.in_${model}`, confidence: 'model' as const },
        ]),
        // Most units advertise their serial number, e.g. Q199E... (M110S) or Q218E... (M221):
        // phomemo-tools issue 37, phomymo issues 14 and 16.
        { prefix: 'Q', pattern: /^Q\d{3}[A-Z]\w{6,}$/i, confidence: 'family' },
      ],
      usb: [SHARED_USB, ...(spec.usb ?? [])],
    },
    ble: PHOMEMO_BLE,
    // USB has back pressure; phomemo-tools writes to it without any pacing.
    usb: { chunkSize: 1024, chunkDelayMs: 0 },
    encode: ({ bitmap, settings }) =>
      encodeMFamily({
        bitmap,
        settings: { ...settings, density: settings.density ?? density.default },
      }),
    statusQueries: PHOMEMO_STATUS_QUERIES,
    createStatusParser: () => createPhomemoStatusParser(),
    copyDelayMs: PHOMEMO_COPY_DELAY_MS,
    estimatePrintMs: (bitmap, settings) =>
      printMs(bitmap, 203, M_MM_PER_SECOND, settings.speed ?? 'normal'),
  }
}

export const phomemoM220: PrinterDriver = createMDriver({
  model: 'M220',
  // 72 bytes per line: phomymo printers.json. The same width was measured on the sister model M221
  // (phomemo-tools PR 58, ruler test). The manual only says "effective printing width 20-75 mm".
  headWidthDots: 576,
  mediaWidthMm: { min: 20, max: 75 },
  /*
   * The roll sits against the RIGHT edge and cannot be centred: ruler prints on a real M220 (a 40 mm roll
   * covers about 32-72 mm) and the owner in phomymo issues 14 and 52. A comment in phomemo-tools issue 53
   * supposes that a newer design differs, but nobody describes one; `headAlignment` is there in case.
   */
  headAlignment: 'right',
  isHeadAlignmentKnown: true,
  verification: 'protocol-reference',
  // Native 6 of 15. The CUPS filter's 10 at speed 5 is "MUCH too bold" on an M220 (phomemo-tools
  // issue 53), and our normal speed heats every line for longer than that. Too pale is easy to see
  // and to correct; too dark smears barcodes and strains the head.
  defaultDensity: 4,
  // An M220 owner only gets blank feed beyond 100 mm (phomemo-tools issue 35); another one measured at
  // most 1200 lines, 150 mm, per GS v 0 (issue 13).
  safeLengthMm: 100,
  suppliedLabel: { widthMm: 40, heightMm: 30 },
})

export const phomemoM221: PrinterDriver = createMDriver({
  model: 'M221',
  headWidthDots: 576, // cups/drv/phomemo-m110.drv, ModelName "M221"
  mediaWidthMm: { min: 20, max: 75 },
  headAlignment: 'center',
  verification: 'protocol-reference',
})

export const phomemoM110: PrinterDriver = createMDriver({
  model: 'M110',
  aliases: ['M110S'],
  headWidthDots: 384, // phomymo printers.json, pyphomemo models.py
  mediaWidthMm: { min: 20, max: 50 }, // sizes in cups/drv/phomemo-m110.drv
  headAlignment: 'none', // rastertopm110.py sends the label width as is
  verification: 'protocol-reference',
  usb: [{ vendorId: 0x0493, productId: 0x8760, confidence: 'model' }], // cups/backend/phomemo.py
})

export const phomemoM120: PrinterDriver = createMDriver({
  model: 'M120',
  headWidthDots: 384,
  mediaWidthMm: { min: 20, max: 50 },
  headAlignment: 'none',
  verification: 'protocol-reference',
})

export const phomemoM421: PrinterDriver = createMDriver({
  model: 'M421',
  // UNVERIFIED: the largest medium in cups/drv/phomemo-m421.drv is 4 inch wide; 104 mm is the usual head for that.
  headWidthDots: 832,
  mediaWidthMm: { min: 40, max: 102 },
  headAlignment: 'none',
  verification: 'unverified',
})
