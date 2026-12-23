import type { EncodedSegment, PrinterDriver } from '../types'
import { clamp } from '../util'
import { bytes, encodeRaster, ESC, GS, printMs } from './commands'
import { phomemoM220 } from './phomemo-m'

/** `ESC 7` heat times for phomymo's density 1-8 (printer.js densityToHeatTime). */
const HEAT_TIMES = [40, 60, 80, 100, 120, 140, 160, 200]
const DENSITY = { min: 1, max: HEAT_TIMES.length, default: 6 } as const

const MAX_ROWS = 0xffff
/** phomymo's default for "feed after print", in dots. */
const FEED_DOTS = 32

/**
 * The M220 with generic ESC/POS commands instead of the M110's, for units that ignore those.
 *
 * Byte for byte what transcriptionstream/phomymo sends to an "M220" over Bluetooth (printer.js
 * printBLE, printers.json protocol "m-series"). An owner confirmed it in phomymo issue 14, but also
 * that the M110 commands print on the same unit. UNVERIFIED here. It has no command for speed or for the
 * kind of roll; the printer uses what was set last. phomymo sends something else over USB, where the
 * M110 commands are confirmed by a capture, so this is for Bluetooth only.
 */
export const phomemoM220Alternative: PrinterDriver = {
  ...phomemoM220,
  id: 'phomemo-m220-alternative',
  name: 'Phomemo M220 (alternative commands)',
  verification: 'unverified',
  capabilities: {
    ...phomemoM220.capabilities,
    mediaTypes: ['gap'],
    density: DENSITY,
    speeds: [],
    defaultSpeed: null,
  },
  // Never suggested; it has to be chosen.
  match: { names: [], usb: [] },
  usb: null,
  *encode({ bitmap, settings }): Generator<EncodedSegment> {
    const density = clamp(Math.round(settings.density ?? DENSITY.default), DENSITY.min, DENSITY.max)
    yield { kind: 'setup', bytes: bytes(ESC, 0x40), delayAfterMs: 100 }
    yield {
      kind: 'setup',
      bytes: bytes(ESC, 0x37, 7, HEAT_TIMES[density - 1] ?? 140, 2),
      delayAfterMs: 30,
    }
    yield { kind: 'setup', bytes: bytes(GS, 0x7c, density), delayAfterMs: 50 }
    yield* encodeRaster(bitmap, MAX_ROWS)
    yield { kind: 'finish', bytes: new Uint8Array(0), delayAfterMs: 300 }
    yield { kind: 'finish', bytes: bytes(ESC, 0x4a, FEED_DOTS), delayAfterMs: 800 }
  },
  estimatePrintMs: (bitmap) => printMs(bitmap, 203, { slow: 30, normal: 30, fast: 30 }, 'normal'),
}
