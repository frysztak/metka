/**
 * Turns text into outlines, so that an SVG looks the same without our fonts installed. This module
 * brings a font parser along: import it only when it is needed.
 */
import { create, type Font, registerFormat } from 'fontkit/core'
import { WOFF2Font } from 'fontkit/formats/WOFF2Font'
import type { FontId } from '../schema'
import type { TextItem } from './scene'
import type { TextOutline } from './svg'
import { splitGraphemes, type TextMeasurer } from './text-layout'

registerFormat(WOFF2Font)

const loaded = new Map<string, Promise<Font>>()

async function loadFont(url: string): Promise<Font> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Font not available: ${response.status}`)
  const font = create(new Uint8Array(await response.arrayBuffer()))
  if (!('getVariation' in font)) throw new Error('Not a single font')
  return font
}

function getFont(url: string): Promise<Font> {
  let font = loaded.get(url)
  if (!font) {
    font = loadFont(url)
    loaded.set(url, font)
    font.catch(() => loaded.delete(url))
  }
  return font
}

/** Units per em of the paths, see `TextOutline`. */
const OUTLINE_EM = 1000

const hasGlyphs = (font: Font, text: string) =>
  Array.from(text).every((character) => font.hasGlyphForCodePoint(character.codePointAt(0) ?? 0))

/**
 * Characters that none of the fonts has, e.g. emoji, are left over as text. Its direction and its
 * width come from the fonts of the browser.
 */
function outline(item: TextItem, fonts: readonly Font[], measurer: TextMeasurer): TextOutline {
  // Neighbours from the same file are set together, for kerning. With letter spacing nothing is.
  const runs: { font: Font | null; text: string }[] = []
  for (const text of splitGraphemes(item.text.normalize('NFC'))) {
    const font = fonts.find((candidate) => hasGlyphs(candidate, text)) ?? null
    const last = runs.at(-1)
    if (last?.font === font && item.letterSpacing === 0) last.text += text
    else runs.push({ font, text })
  }
  const rest: { text: string; x: number }[] = []
  let x = 0
  let path = ''
  for (const { font, text } of runs) {
    if (!font) {
      rest.push({ text, x: x / OUTLINE_EM })
      x += (measurer.width(text, item.font, item.weight) + item.letterSpacing) * OUTLINE_EM
      continue
    }
    const scale = OUTLINE_EM / font.unitsPerEm
    const { glyphs, positions } = font.layout(text)
    glyphs.forEach((glyph, index) => {
      const position = positions[index]
      if (!position) return
      const left = x + position.xOffset * scale
      // Fonts count upwards.
      path += glyph.path.transform(scale, 0, 0, -scale, left, -position.yOffset * scale).toSVG()
      x += position.xAdvance * scale
    })
    x += item.letterSpacing * OUTLINE_EM
  }
  return { path, rest }
}

const getKey = ({ font, weight }: TextItem) => `${font}/${weight}`

/** Loads what the given texts need. The result is synchronous, like the rest of drawing. */
export async function createOutliner(
  items: readonly TextItem[],
  /** Addresses of the font files. Characters are looked up in their order. */
  files: Partial<Record<FontId, readonly string[]>>,
  measurer: TextMeasurer,
): Promise<(item: TextItem) => TextOutline> {
  const fonts = new Map<string, readonly Font[]>()
  for (const item of items) {
    if (fonts.has(getKey(item))) continue
    // oxlint-disable-next-line no-await-in-loop -- rarely more than one or two
    const all = await Promise.all((files[item.font] ?? []).map(getFont))
    fonts.set(
      getKey(item),
      // Fonts with a single weight have no axes, and `getVariation` throws.
      all.map((font) =>
        'wght' in font.variationAxes ? font.getVariation({ wght: item.weight }) : font,
      ),
    )
  }
  return (item) => outline(item, fonts.get(getKey(item)) ?? [], measurer)
}
