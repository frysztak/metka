/**
 * Turns text into outlines, so that an SVG looks the same without our fonts installed. This module
 * brings a font parser along: import it only when it is needed.
 */
import { create, type Font, registerFormat } from 'fontkit/core'
import { WOFF2Font } from 'fontkit/formats/WOFF2Font'
import caveat from '@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2?url'
import caveatExt from '@fontsource-variable/caveat/files/caveat-latin-ext-wght-normal.woff2?url'
import geist from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import geistExt from '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2?url'
import mono from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url'
import monoExt from '@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2?url'
import nunito from '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2?url'
import nunitoExt from '@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2?url'
import roboto from '@fontsource-variable/roboto-condensed/files/roboto-condensed-latin-wght-normal.woff2?url'
import robotoExt from '@fontsource-variable/roboto-condensed/files/roboto-condensed-latin-ext-wght-normal.woff2?url'
import serif from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2?url'
import serifExt from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-ext-wght-normal.woff2?url'
import type { FontId } from '../schema'
import type { TextItem } from './scene'
import { splitGraphemes } from './text-layout'

registerFormat(WOFF2Font)

/** The files of `src/styles/label-fonts.css`. Characters are looked up in this order. */
const files: Record<FontId, readonly string[]> = {
  geist: [geist, geistExt],
  'geist-mono': [mono, monoExt],
  'source-serif': [serif, serifExt],
  'roboto-condensed': [roboto, robotoExt],
  nunito: [nunito, nunitoExt],
  caveat: [caveat, caveatExt],
}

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

/** Units per em of the paths returned by an outliner. */
export const OUTLINE_EM = 1000

const hasGlyphs = (font: Font, text: string) =>
  Array.from(text).every((character) => font.hasGlyphForCodePoint(character.codePointAt(0) ?? 0))

/** `null` if a character is in none of the fonts, e.g. an emoji. */
function outline(item: TextItem, fonts: readonly Font[]): string | null {
  // Neighbours from the same file are set together, for kerning. With letter spacing nothing is.
  const runs: { font: Font; text: string }[] = []
  for (const text of splitGraphemes(item.text.normalize('NFC'))) {
    const font = fonts.find((candidate) => hasGlyphs(candidate, text))
    if (!font) return null
    const last = runs.at(-1)
    if (last?.font === font && item.letterSpacing === 0) last.text += text
    else runs.push({ font, text })
  }
  let x = 0
  let path = ''
  for (const { font, text } of runs) {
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
  return path
}

const getKey = ({ font, weight }: TextItem) => `${font}/${weight}`

/** Loads what the given texts need. The result is synchronous, like the rest of drawing. */
export async function createOutliner(
  items: readonly TextItem[],
): Promise<(item: TextItem) => string | null> {
  const fonts = new Map<string, readonly Font[]>()
  for (const item of items) {
    if (fonts.has(getKey(item))) continue
    // oxlint-disable-next-line no-await-in-loop -- rarely more than one or two
    const all = await Promise.all(files[item.font].map(getFont))
    fonts.set(
      getKey(item),
      all.map((font) => font.getVariation({ wght: item.weight })),
    )
  }
  return (item) => outline(item, fonts.get(getKey(item)) ?? [])
}
