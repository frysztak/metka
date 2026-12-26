/**
 * The label document. Everything is in millimetres and independent of any printer resolution, except
 * font sizes, which are in points (1/72 inch).
 *
 * To change the format: bump `SCHEMA_VERSION`, add a step to `migrations` in `migrate.ts`.
 */
import { z } from 'zod'

export const SCHEMA_VERSION = 3

export const LIMITS = {
  /** Longest side of a label. Keeps a 600 dpi raster below the browsers' 16384 px canvas limit. */
  labelMaxMm: 500,
  labelMinMm: 3,
  elements: 200,
  nameLength: 200,
  textLength: 5000,
  /** Characters of one image data URL. `imageElementFromFile` scales images down to fit. */
  imageDataUrlLength: 2_000_000,
  /** Characters of one serialized document. */
  documentLength: 8_000_000,
} as const

/** Lowest and highest value of every number that editing can change. See `clampDocument`. */
export const RANGES = {
  labelSide: [LIMITS.labelMinMm, LIMITS.labelMaxMm],
  safeMargin: [0, 50],
  labelCornerRadius: [0, 50],
  position: [-1000, 1000],
  side: [0.05, 1000],
  /** Points. */
  fontSize: [1, 500],
  outlineWidth: [0, 50],
  shapeCornerRadius: [0, 250],
  borderOffset: [0, 50],
  borderThickness: [0.05, 50],
} as const

export const labelShapes = ['rect', 'round', 'tape'] as const
export const orientations = ['landscape', 'portrait'] as const
export const mediaTypes = ['gap', 'continuous', 'black-mark'] as const
export const elementTypes = [
  'text',
  'barcode',
  'qr',
  'image',
  'shape',
  'icon',
  'date',
  'serial',
  'line',
] as const
export const fontIds = [
  'geist',
  'geist-mono',
  'source-serif',
  'roboto-condensed',
  'nunito',
  'caveat',
  'baloo-2',
  'cherry-bomb-one',
  'bangers',
  'amatic-sc',
  'pacifico',
  'dancing-script',
  'shrikhand',
  'abril-fatface',
  'limelight',
  'sancreek',
  'grenze-gotisch',
  'big-shoulders-stencil',
  'cutive-mono',
  'press-start-2p',
  'audiowide',
  'bungee-shade',
  'nosifer',
] as const
/** Fonts with a single weight ignore them, see `hasWeights` in `render/fonts.ts`. */
export const fontWeights = [400, 500, 600, 700] as const
export const textAligns = ['left', 'center', 'right'] as const
export const verticalAligns = ['top', 'middle', 'bottom'] as const
export const textFits = ['hug', 'wrap', 'shrink'] as const
export const symbologies = ['code128', 'ean13', 'ean8', 'upca', 'code39', 'itf'] as const
export const errorCorrectionLevels = ['L', 'M', 'Q', 'H'] as const
export const monochromeModes = ['threshold', 'dither'] as const
export const imageFits = ['contain', 'cover', 'fill'] as const
export const shapeKinds = ['rect', 'ellipse'] as const
export const shapeFills = ['none', 'black', 'white'] as const
export const lineStyles = ['solid', 'dashed', 'dotted'] as const
export const dateFormats = [
  'd-mmm-yyyy',
  'dd.mm.yyyy',
  'yyyy-mm-dd',
  'dd/mm/yyyy',
  'mm/dd/yyyy',
  'mmm-yyyy',
] as const
export const dateLocales = ['en', 'pl'] as const

const inRange = ([min, max]: readonly [number, number]) => z.number().min(min).max(max)

export const labelDefinitionSchema = z.object({
  shape: z.enum(labelShapes),
  /**
   * Size of the media, as the user measures one label: `rect` width x height, `round` twice the
   * diameter, `tape` length x tape width. Not affected by `orientation`; use `getCanvasSize`.
   */
  width: inRange(RANGES.labelSide),
  height: inRange(RANGES.labelSide),
  /** Direction in which the content is laid out. See `getCanvasSize`. */
  orientation: z.enum(orientations),
  mediaType: z.enum(mediaTypes),
  safeMargin: inRange(RANGES.safeMargin),
  /** Only meaningful for `rect` and `tape`. */
  cornerRadius: inRange(RANGES.labelCornerRadius),
  /** `tape` only: `width` follows the content, see `reflowDocument`. */
  autoLength: z.boolean(),
})

/** A line around the whole label, below the elements. It follows the shape of the label. */
export const labelBorderSchema = z.object({
  /** From the edge of the label to the outside of the line. */
  offset: inRange(RANGES.borderOffset),
  thickness: inRange(RANGES.borderThickness),
})

const elementBase = {
  id: z.string().min(1).max(64),
  /** Layer name given by the user. Empty: derived from the content, see `getLayerName`. */
  name: z.string().max(LIMITS.nameLength),
  /** Top left corner of the unrotated box. */
  x: inRange(RANGES.position),
  y: inRange(RANGES.position),
  width: inRange(RANGES.side),
  height: inRange(RANGES.side),
  /** Degrees clockwise around the centre of the box, 0 <= rotation < 360. */
  rotation: z.number().min(0).lt(360),
  locked: z.boolean(),
  hidden: z.boolean(),
  /** Shared by the elements of a group, see `groups.ts`. */
  groupId: z.string().min(1).max(64).nullable(),
}

const textStyle = {
  fontFamily: z.enum(fontIds),
  /** Points. */
  fontSize: inRange(RANGES.fontSize),
  fontWeight: z.literal(fontWeights),
  align: z.enum(textAligns),
  verticalAlign: z.enum(verticalAligns),
  /** Multiple of the font size. */
  lineHeight: z.number().min(0.5).max(4),
  /** In em. */
  letterSpacing: z.number().min(-0.2).max(2),
  /** White on black; the whole box is filled. */
  invert: z.boolean(),
  /**
   * `hug`: the box follows the text, no wrapping (`reflowDocument` updates it).
   * `wrap`: text wraps at the box width and may overflow the box vertically.
   * `shrink`: like `wrap`, but the font gets smaller until the text fits.
   */
  fit: z.enum(textFits),
}

export const textElementSchema = z.object({
  ...elementBase,
  type: z.literal('text'),
  ...textStyle,
  content: z.string().max(LIMITS.textLength),
})

export const dateElementSchema = z.object({
  ...elementBase,
  type: z.literal('date'),
  ...textStyle,
  prefix: z.string().max(LIMITS.nameLength),
  suffix: z.string().max(LIMITS.nameLength),
  /** `YYYY-MM-DD`, or `null` for the day of printing. */
  date: z.iso.date().nullable(),
  /** Days added to the date, e.g. for "use by". */
  offsetDays: z.int().min(-36_500).max(36_500),
  format: z.enum(dateFormats),
  /** Language of month names. Part of the label, not of the app language. */
  locale: z.enum(dateLocales),
})

export const serialElementSchema = z.object({
  ...elementBase,
  type: z.literal('serial'),
  ...textStyle,
  prefix: z.string().max(LIMITS.nameLength),
  suffix: z.string().max(LIMITS.nameLength),
  /** Number on the first copy. */
  start: z.int().min(0).max(999_999_999),
  /** Added for every further copy. */
  step: z.int().min(-10_000).max(10_000),
  /** Minimum number of digits, padded with zeros. */
  digits: z.int().min(1).max(12),
})

export const barcodeElementSchema = z.object({
  ...elementBase,
  type: z.literal('barcode'),
  symbology: z.enum(symbologies),
  value: z.string().max(200),
  showText: z.boolean(),
})

export const qrElementSchema = z.object({
  ...elementBase,
  type: z.literal('qr'),
  value: z.string().max(3000),
  errorCorrection: z.enum(errorCorrectionLevels),
})

export const imageElementSchema = z.object({
  ...elementBase,
  type: z.literal('image'),
  /** Data URL, so documents are self-contained. No SVG, it may refer to other files. */
  src: z
    .string()
    .max(LIMITS.imageDataUrlLength)
    .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  fit: z.enum(imageFits),
  /** How grey levels become black dots. */
  mode: z.enum(monochromeModes),
  /** 0-255; darker pixels are printed. In `dither` mode it shifts the brightness. */
  threshold: z.int().min(0).max(255),
  invert: z.boolean(),
})

export const shapeElementSchema = z.object({
  ...elementBase,
  type: z.literal('shape'),
  shape: z.enum(shapeKinds),
  /** Drawn inside the box. 0: no outline. */
  strokeWidth: inRange(RANGES.outlineWidth),
  fill: z.enum(shapeFills),
  /** `rect` only. */
  cornerRadius: inRange(RANGES.shapeCornerRadius),
})

export const iconElementSchema = z.object({
  ...elementBase,
  type: z.literal('icon'),
  /** Id from `iconCatalogue`. Not an enum, so files with unknown icons still open. */
  icon: z.string().min(1).max(64),
  /** On the icon's 24 x 24 grid. */
  strokeWidth: z.number().min(0.5).max(4),
  invert: z.boolean(),
})

/** Runs along the box from left to right; `height` is its thickness. */
export const lineElementSchema = z.object({
  ...elementBase,
  type: z.literal('line'),
  style: z.enum(lineStyles),
})

export const labelElementSchema = z.discriminatedUnion('type', [
  textElementSchema,
  barcodeElementSchema,
  qrElementSchema,
  imageElementSchema,
  shapeElementSchema,
  iconElementSchema,
  dateElementSchema,
  serialElementSchema,
  lineElementSchema,
])

export const labelDocumentSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  label: labelDefinitionSchema,
  /** Not part of `label`, which describes the media and is replaced when another size is chosen. */
  border: labelBorderSchema.nullable(),
  /** Bottom to top: the last element prints on top. */
  elements: z
    .array(labelElementSchema)
    .max(LIMITS.elements)
    .refine((elements) => new Set(elements.map((element) => element.id)).size === elements.length, {
      error: 'Element ids must be unique',
    }),
})

export type LabelShape = (typeof labelShapes)[number]
export type Orientation = (typeof orientations)[number]
export type MediaType = (typeof mediaTypes)[number]
export type ElementType = (typeof elementTypes)[number]
export type FontId = (typeof fontIds)[number]
export type FontWeight = (typeof fontWeights)[number]
export type TextAlign = (typeof textAligns)[number]
export type VerticalAlign = (typeof verticalAligns)[number]
export type TextFit = (typeof textFits)[number]
export type Symbology = (typeof symbologies)[number]
export type ErrorCorrection = (typeof errorCorrectionLevels)[number]
export type MonochromeMode = (typeof monochromeModes)[number]
export type DateFormat = (typeof dateFormats)[number]
export type DateLocale = (typeof dateLocales)[number]

export type LabelDefinition = z.infer<typeof labelDefinitionSchema>
export type LabelBorder = z.infer<typeof labelBorderSchema>
export type LabelDocument = z.infer<typeof labelDocumentSchema>
export type LabelElement = z.infer<typeof labelElementSchema>
export type ElementOf<T extends ElementType> = Extract<LabelElement, { type: T }>
export type TextElement = ElementOf<'text'>
export type DateElement = ElementOf<'date'>
export type SerialElement = ElementOf<'serial'>
export type BarcodeElement = ElementOf<'barcode'>
export type QrElement = ElementOf<'qr'>
export type ImageElement = ElementOf<'image'>
export type ShapeElement = ElementOf<'shape'>
export type IconElement = ElementOf<'icon'>
export type LineElement = ElementOf<'line'>
/** The elements that share the text properties. */
export type TextLikeElement = TextElement | DateElement | SerialElement

export function isTextLike(element: LabelElement): element is TextLikeElement {
  return element.type === 'text' || element.type === 'date' || element.type === 'serial'
}
