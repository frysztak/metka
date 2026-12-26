import type { Bitmap1 } from './bitmap'

export type Bytes = Uint8Array<ArrayBuffer>
export type Unsubscribe = () => void

export interface LabelSize {
  widthMm: number
  heightMm: number
}

export type MediaType = 'gap' | 'continuous' | 'black-mark'
export type PrintSpeed = 'slow' | 'normal' | 'fast'

/**
 * Where the roll sits under a print head that is wider than the label.
 * `none` sends a raster only as wide as the label and lets the firmware place it.
 */
export type HeadAlignment = 'none' | 'left' | 'center' | 'right'

/**
 * - `hardware-tested`: printed on a real device with this library
 * - `protocol-reference`: bytes follow a published, working implementation for this model
 * - `unverified`: at least one essential parameter is a guess
 */
export type Verification = 'hardware-tested' | 'protocol-reference' | 'unverified'

export interface DriverCapabilities {
  dpi: number
  /** Print-head width in dots; the maximum raster width. */
  headWidthDots: number
  mediaWidthMm: { min: number; max: number }
  mediaLengthMm: { min: number; max: number }
  /** The labels that come with the printer, assumed to be loaded until the user says otherwise. */
  suppliedLabel?: LabelSize
  /** Longer labels are possible, but users report failures. */
  safeLengthMm?: number
  /** The first one is the default. */
  mediaTypes: readonly MediaType[]
  /** UI scale. `null` if the printer has no known density command. */
  density: { min: number; max: number; default: number } | null
  /** Empty if speed cannot be changed. */
  speeds: readonly PrintSpeed[]
  defaultSpeed: PrintSpeed | null
  headAlignment: HeadAlignment
  /** Seen on a real printer, so the user is not bothered with it. Otherwise it is a prominent setting. */
  isHeadAlignmentKnown?: boolean
  /** Clockwise rotation applied before printing (tape printers feed along the label's long side). */
  rotation: Rotation
  reports: {
    battery: boolean
    paper: boolean
    cover: boolean
    /**
     * Whether it is certain which value means "open". If not, a reported open cover is only a
     * warning until the printer also fails to print.
     */
    coverVerified: boolean
    /** Whether the printer can tell the size of the loaded label. */
    labelSize: boolean
    /** Whether the printer announces that a page is physically finished. */
    completion: boolean
  }
}

export type Rotation = 0 | 90 | 180 | 270

export interface PrintSettings {
  /** On the driver's `capabilities.density` scale; clamped. */
  density?: number
  speed?: PrintSpeed
  mediaType?: MediaType
  headAlignment?: HeadAlignment
  /** Fine-tuning, positive moves the print right (as seen in the raster). */
  offsetXMm?: number
  /**
   * Fine-tuning along the feed, positive moves the print towards the end that comes out last. Ignored
   * on continuous media, which have no edge to line up with.
   */
  offsetYMm?: number
}

export interface EncodeJob {
  /** Already rotated and fitted to the head; see `prepareBitmap`. */
  bitmap: Bitmap1
  settings: PrintSettings
}

/**
 * One piece of a print job. Segments are written separately because some
 * firmware drops commands that are merged into the data stream.
 */
export interface EncodedSegment {
  /** `raster-header` announces `rasterBytes` bytes, delivered by the following `raster` segments. */
  kind: 'setup' | 'raster-header' | 'raster' | 'finish'
  bytes: Bytes
  rasterBytes?: number
  delayAfterMs?: number
}

export interface PrinterStatus {
  batteryPercent?: number
  paperOut?: boolean
  coverOpen?: boolean
  overheated?: boolean
  loadedLabel?: LabelSize
  firmware?: string
  serial?: string
}

export type PrinterEvent =
  | { type: 'status'; status: PrinterStatus }
  | { type: 'print-complete' }
  | { type: 'print-cancelled' }

/** Stateful: frames may be split over several notifications. */
export interface StatusParser {
  push(data: Uint8Array): PrinterEvent[]
}

export interface BleProfile {
  service: string
  /** Found by its properties when omitted. */
  writeCharacteristic?: string
  notifyCharacteristic?: string
}

export interface BleSupport {
  /** Tried in order. */
  profiles: readonly BleProfile[]
  chunkSize: number
  chunkDelayMs: number
}

/** How fast data is handed over. Omitted values come from the driver. */
export interface Pacing {
  chunkSize?: number
  chunkDelayMs?: number
}

export interface UsbSupport {
  chunkSize: number
  chunkDelayMs: number
}

/** How sure a match is. Anything but `model` should be confirmed by the user. */
export type MatchConfidence = 'model' | 'family' | 'generic'

export interface NameMatcher {
  /** Case-insensitive for matching; used as is for the browser's device filter. */
  prefix: string
  /** Additional condition for short, ambiguous prefixes. */
  pattern?: RegExp
  confidence: MatchConfidence
}

export interface UsbMatcher {
  vendorId?: number
  productId?: number
  classCode?: number
  confidence: MatchConfidence
}

/** User-supplied parameters for drivers with `configurable: true`. */
export interface DriverConfig {
  headWidthDots?: number
  dpi?: number
}

export interface PrinterDriver {
  /** Stable; safe to persist. */
  readonly id: string
  readonly vendor: string
  readonly name: string
  readonly models: readonly string[]
  readonly verification: Verification
  readonly capabilities: DriverCapabilities
  readonly match: { names: readonly NameMatcher[]; usb: readonly UsbMatcher[] }
  /** `null` if the model cannot be used over that link. */
  readonly ble: BleSupport | null
  readonly usb: UsbSupport | null
  /** Encodes one copy. Lazy, so a job can be stopped between segments. */
  encode(job: EncodeJob): Iterable<EncodedSegment>
  /** Commands that make the printer report its state; must never be sent inside raster data. */
  readonly statusQueries: readonly Bytes[]
  createStatusParser(): StatusParser | null
  /** Rough time to print one copy, excluding data transfer. */
  estimatePrintMs(bitmap: Bitmap1, settings: PrintSettings): number
  /** Rest between a printed copy and the next one. Default 0. */
  readonly copyDelayMs?: number
  /** Only on configurable drivers. */
  configure?(config: DriverConfig): PrinterDriver
}
