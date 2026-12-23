import type { FontId, FontWeight, TextLikeElement } from '../schema'
import { pointsToMm } from '../units'

export interface TextInk {
  left: number
  right: number
  ascent: number
  descent: number
}

/** Text widths and font metrics as multiples of the font size, so they hold at any scale. */
export interface TextMeasurer {
  width(text: string, font: FontId, weight: FontWeight): number
  metrics(font: FontId, weight: FontWeight): { ascent: number; descent: number }
  /** How far the letters themselves reach from the start of the baseline, also beyond their width. */
  ink?(text: string, font: FontId, weight: FontWeight): TextInk
}

export type TextStyle = Pick<
  TextLikeElement,
  | 'fontFamily'
  | 'fontSize'
  | 'fontWeight'
  | 'align'
  | 'verticalAlign'
  | 'lineHeight'
  | 'letterSpacing'
  | 'fit'
>

export interface TextLine {
  text: string
  /** Left end and baseline in mm, relative to the box. */
  x: number
  baseline: number
  width: number
}

export interface TextLayout {
  lines: TextLine[]
  /** Points; smaller than the style's font size if `shrink` had to act. */
  fontSize: number
  /** Size of the text itself in mm. */
  width: number
  height: number
  /** The text is larger than the box. */
  overflows: boolean
}

const MIN_FONT_SIZE = 3
const EPSILON = 0.001

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function splitGraphemes(text: string): string[] {
  return Array.from(graphemes.segment(text), (part) => part.segment)
}

/** Width in em. With letter spacing characters are placed one by one, so there is no kerning. */
function measureLine(text: string, style: TextStyle, measurer: TextMeasurer): number {
  const { fontFamily, fontWeight, letterSpacing } = style
  if (letterSpacing === 0) return measurer.width(text, fontFamily, fontWeight)
  const parts = splitGraphemes(text)
  const width = parts.reduce((sum, part) => sum + measurer.width(part, fontFamily, fontWeight), 0)
  return width + letterSpacing * Math.max(0, parts.length - 1)
}

/** Greedy line breaking. Words longer than a line are broken if `breakWords`. */
function wrapLine(
  line: string,
  maxWidth: number,
  measure: (text: string) => number,
  breakWords: boolean,
): string[] {
  if (measure(line) <= maxWidth + EPSILON) return [line]
  const lines: string[] = []
  let current = ''
  for (const word of line.split(' ')) {
    const candidate = current === '' ? word : `${current} ${word}`
    if (measure(candidate) <= maxWidth + EPSILON) {
      current = candidate
      continue
    }
    if (current !== '') lines.push(current)
    current = word
    if (!breakWords || measure(word) <= maxWidth + EPSILON) continue
    current = ''
    for (const character of splitGraphemes(word)) {
      if (current !== '' && measure(current + character) > maxWidth + EPSILON) {
        lines.push(current)
        current = ''
      }
      current += character
    }
  }
  lines.push(current)
  return lines
}

export function layoutText(
  text: string,
  style: TextStyle,
  box: { width: number; height: number },
  measurer: TextMeasurer,
): TextLayout {
  const paragraphs = text.replaceAll('\t', '    ').split(/\r\n|\r|\n/)
  const measure = (line: string) => measureLine(line, style, measurer)

  const attempt = (fontSize: number) => {
    const em = pointsToMm(fontSize)
    const texts =
      style.fit === 'hug'
        ? paragraphs
        : paragraphs.flatMap((line) =>
            wrapLine(line, box.width / em, measure, style.fit === 'wrap'),
          )
    const widths = texts.map((line) => measure(line) * em)
    const width = Math.max(0, ...widths)
    const height = texts.length * style.lineHeight * em
    const overflows = width > box.width + 0.01 || height > box.height + 0.01
    return { fontSize, em, texts, widths, width, height, overflows }
  }

  let result = attempt(style.fontSize)
  if (style.fit === 'shrink' && result.overflows) {
    // Tenths of a point.
    let low = Math.min(MIN_FONT_SIZE, style.fontSize) * 10
    let high = style.fontSize * 10
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (attempt(middle / 10).overflows) high = middle
      else low = middle
    }
    result = attempt(low / 10)
  }

  const { em, texts, widths, width, height, fontSize, overflows } = result
  const { ascent, descent } = measurer.metrics(style.fontFamily, style.fontWeight)
  const lineHeight = style.lineHeight * em
  const free = box.height - height
  const top = style.verticalAlign === 'top' ? 0 : style.verticalAlign === 'middle' ? free / 2 : free
  const firstBaseline = top + (lineHeight - (ascent + descent) * em) / 2 + ascent * em
  const lines = texts.map((line, index): TextLine => {
    const lineWidth = widths[index] ?? 0
    const slack = box.width - lineWidth
    return {
      text: line,
      x: style.align === 'left' ? 0 : style.align === 'center' ? slack / 2 : slack,
      baseline: firstBaseline + index * lineHeight,
      width: lineWidth,
    }
  })
  return { lines, fontSize, width, height, overflows }
}
