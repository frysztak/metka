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
  category: 'sans' | 'serif' | 'mono' | 'handwritten'
  generic: 'sans-serif' | 'serif' | 'monospace' | 'cursive'
}

const fonts: Record<FontId, LabelFont> = {
  geist: {
    id: 'geist',
    name: 'Geist',
    family: 'Geist Variable',
    category: 'sans',
    generic: 'sans-serif',
  },
  'geist-mono': {
    id: 'geist-mono',
    name: 'Geist Mono',
    family: 'Geist Mono Variable',
    category: 'mono',
    generic: 'monospace',
  },
  'source-serif': {
    id: 'source-serif',
    name: 'Source Serif',
    family: 'Source Serif 4 Variable',
    category: 'serif',
    generic: 'serif',
  },
  'roboto-condensed': {
    id: 'roboto-condensed',
    name: 'Roboto Condensed',
    family: 'Roboto Condensed Variable',
    category: 'sans',
    generic: 'sans-serif',
  },
  nunito: {
    id: 'nunito',
    name: 'Nunito',
    family: 'Nunito Variable',
    category: 'sans',
    generic: 'sans-serif',
  },
  caveat: {
    id: 'caveat',
    name: 'Caveat',
    family: 'Caveat Variable',
    category: 'handwritten',
    generic: 'cursive',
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
