/**
 * Fonts for labels, all under the SIL Open Font License 1.1. They are declared in
 * `src/styles/label-fonts.css` (Latin and Latin Extended) and served by the app itself.
 */
import { type ContentContext, resolveText } from '../content'
import { type FontId, fontIds, type FontWeight, isTextLike, type LabelDocument } from '../schema'
import type { TextInk, TextMeasurer } from './text-layout'

export interface LabelFont {
  id: FontId
  /** Proper name, not translated. */
  name: string
  /** CSS family. */
  family: string
  category: 'sans' | 'serif' | 'mono' | 'handwritten' | 'display'
  generic: 'sans-serif' | 'serif' | 'monospace' | 'cursive'
  /** Whether `fontWeight` makes a difference. */
  hasWeights: boolean
}

const fonts: Record<FontId, LabelFont> = {
  geist: {
    id: 'geist',
    name: 'Geist',
    family: 'Geist Variable',
    category: 'sans',
    generic: 'sans-serif',
    hasWeights: true,
  },
  'geist-mono': {
    id: 'geist-mono',
    name: 'Geist Mono',
    family: 'Geist Mono Variable',
    category: 'mono',
    generic: 'monospace',
    hasWeights: true,
  },
  'source-serif': {
    id: 'source-serif',
    name: 'Source Serif',
    family: 'Source Serif 4 Variable',
    category: 'serif',
    generic: 'serif',
    hasWeights: true,
  },
  'roboto-condensed': {
    id: 'roboto-condensed',
    name: 'Roboto Condensed',
    family: 'Roboto Condensed Variable',
    category: 'sans',
    generic: 'sans-serif',
    hasWeights: true,
  },
  nunito: {
    id: 'nunito',
    name: 'Nunito',
    family: 'Nunito Variable',
    category: 'sans',
    generic: 'sans-serif',
    hasWeights: true,
  },
  caveat: {
    id: 'caveat',
    name: 'Caveat',
    family: 'Caveat Variable',
    category: 'handwritten',
    generic: 'cursive',
    hasWeights: true,
  },
  'baloo-2': {
    id: 'baloo-2',
    name: 'Baloo 2',
    family: 'Baloo 2 Variable',
    category: 'sans',
    generic: 'sans-serif',
    hasWeights: true,
  },
  'cherry-bomb-one': {
    id: 'cherry-bomb-one',
    name: 'Cherry Bomb One',
    family: 'Cherry Bomb One',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: false,
  },
  bangers: {
    id: 'bangers',
    name: 'Bangers',
    family: 'Bangers',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: false,
  },
  'amatic-sc': {
    id: 'amatic-sc',
    name: 'Amatic SC',
    family: 'Amatic SC',
    category: 'handwritten',
    generic: 'cursive',
    hasWeights: false,
  },
  pacifico: {
    id: 'pacifico',
    name: 'Pacifico',
    family: 'Pacifico',
    category: 'handwritten',
    generic: 'cursive',
    hasWeights: false,
  },
  'dancing-script': {
    id: 'dancing-script',
    name: 'Dancing Script',
    family: 'Dancing Script Variable',
    category: 'handwritten',
    generic: 'cursive',
    hasWeights: true,
  },
  shrikhand: {
    id: 'shrikhand',
    name: 'Shrikhand',
    family: 'Shrikhand',
    category: 'display',
    generic: 'serif',
    hasWeights: false,
  },
  'abril-fatface': {
    id: 'abril-fatface',
    name: 'Abril Fatface',
    family: 'Abril Fatface',
    category: 'serif',
    generic: 'serif',
    hasWeights: false,
  },
  limelight: {
    id: 'limelight',
    name: 'Limelight',
    family: 'Limelight',
    category: 'display',
    generic: 'serif',
    hasWeights: false,
  },
  sancreek: {
    id: 'sancreek',
    name: 'Sancreek',
    family: 'Sancreek',
    category: 'display',
    generic: 'serif',
    hasWeights: false,
  },
  'grenze-gotisch': {
    id: 'grenze-gotisch',
    name: 'Grenze Gotisch',
    family: 'Grenze Gotisch Variable',
    category: 'display',
    generic: 'serif',
    hasWeights: true,
  },
  'big-shoulders-stencil': {
    id: 'big-shoulders-stencil',
    name: 'Big Shoulders Stencil',
    family: 'Big Shoulders Stencil Variable',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: true,
  },
  'cutive-mono': {
    id: 'cutive-mono',
    name: 'Cutive Mono',
    family: 'Cutive Mono',
    category: 'mono',
    generic: 'monospace',
    hasWeights: false,
  },
  'press-start-2p': {
    id: 'press-start-2p',
    name: 'Press Start 2P',
    family: 'Press Start 2P',
    category: 'display',
    generic: 'monospace',
    hasWeights: false,
  },
  audiowide: {
    id: 'audiowide',
    name: 'Audiowide',
    family: 'Audiowide',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: false,
  },
  'bungee-shade': {
    id: 'bungee-shade',
    name: 'Bungee Shade',
    family: 'Bungee Shade',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: false,
  },
  nosifer: {
    id: 'nosifer',
    name: 'Nosifer',
    family: 'Nosifer',
    category: 'display',
    generic: 'sans-serif',
    hasWeights: false,
  },
}

export const fontCatalogue: readonly LabelFont[] = fontIds.map((id) => fonts[id])

export function getFont(id: FontId): LabelFont {
  return fonts[id]
}

/** Value for the canvas `font` property or CSS `font` shorthand. */
export function getFontCss(id: FontId, weight: FontWeight, sizePx: number): string {
  const { family, generic } = fonts[id]
  return `${weight} ${sizePx}px "${family}", ${generic}`
}

/** The fonts a document prints with, and the characters needed from each. */
function getFontUses(
  document: LabelDocument,
  context: ContentContext,
): [css: string, text: string][] {
  const uses = new Map<string, string>()
  const add = (id: FontId, weight: FontWeight, text: string) => {
    const css = `${weight} 16px "${fonts[id].family}"`
    uses.set(css, (uses.get(css) ?? '') + text)
  }
  for (const element of document.elements) {
    if (element.hidden) continue
    if (isTextLike(element)) {
      add(element.fontFamily, element.fontWeight, resolveText(element, context))
    } else if (element.type === 'barcode' && element.showText) {
      add('geist-mono', 500, element.value || '0')
    }
  }
  return [...uses]
}

/** Whether rendering now would use the right fonts. */
export function areFontsLoaded(document: LabelDocument, context: ContentContext = {}): boolean {
  return getFontUses(document, context).every(([css, text]) =>
    globalThis.document.fonts.check(css, text),
  )
}

/**
 * Loads the bundled fonts a document needs. Rendering or measuring before this has resolved uses
 * fallback fonts. Rejects if a font cannot be downloaded.
 */
export async function ensureFontsLoaded(
  document: LabelDocument,
  context: ContentContext = {},
): Promise<void> {
  const faces = globalThis.document.fonts
  const missing = getFontUses(document, context).filter(([css, text]) => !faces.check(css, text))
  if (missing.length === 0) return
  const results = await Promise.allSettled(missing.map(([css, text]) => faces.load(css, text)))
  // Widths measured with a fallback font are wrong from now on, even if only one font has arrived.
  widths.clear()
  metrics.clear()
  inks.clear()
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}

/** Loads all fonts, e.g. before opening a font menu that previews them. */
export async function loadAllFonts(weight: FontWeight = 400): Promise<void> {
  await Promise.all(
    fontCatalogue.map(({ family }) =>
      globalThis.document.fonts.load(`${weight} 16px "${family}"`, 'Aą'),
    ),
  )
}

/** Measuring at a large size avoids rounding and hinting. */
const REFERENCE_PX = 200
const MAX_CACHED_WIDTHS = 20_000
const widths = new Map<string, number>()
const metrics = new Map<string, { ascent: number; descent: number }>()
const inks = new Map<string, TextInk>()

let measuring: CanvasRenderingContext2D | null = null
let currentFont = ''

function measure(text: string, font: FontId, weight: FontWeight): TextMetrics {
  measuring ??= document.createElement('canvas').getContext('2d')
  if (!measuring) throw new Error('Canvas is not available')
  const css = getFontCss(font, weight, REFERENCE_PX)
  if (css !== currentFont) {
    measuring.font = css
    measuring.textRendering = 'geometricPrecision'
    currentFont = css
  }
  return measuring.measureText(text)
}

/** Measures with the browser's canvas. Call `ensureFontsLoaded` first. */
export const canvasMeasurer: TextMeasurer = {
  width(text, font, weight) {
    const key = `${font}/${weight}/${text}`
    let width = widths.get(key)
    if (width === undefined) {
      if (widths.size > MAX_CACHED_WIDTHS) widths.clear()
      width = measure(text, font, weight).width / REFERENCE_PX
      widths.set(key, width)
    }
    return width
  },
  ink(text, font, weight) {
    const key = `${font}/${weight}/${text}`
    let result = inks.get(key)
    if (!result) {
      if (inks.size > MAX_CACHED_WIDTHS) inks.clear()
      const measured = measure(text, font, weight)
      result = {
        left: -measured.actualBoundingBoxLeft / REFERENCE_PX,
        right: measured.actualBoundingBoxRight / REFERENCE_PX,
        ascent: measured.actualBoundingBoxAscent / REFERENCE_PX,
        descent: measured.actualBoundingBoxDescent / REFERENCE_PX,
      }
      inks.set(key, result)
    }
    return result
  },
  metrics(font, weight) {
    const key = `${font}/${weight}`
    let result = metrics.get(key)
    if (!result) {
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } = measure('x', font, weight)
      result = {
        ascent: fontBoundingBoxAscent / REFERENCE_PX,
        descent: fontBoundingBoxDescent / REFERENCE_PX,
      }
      metrics.set(key, result)
    }
    return result
  },
}
