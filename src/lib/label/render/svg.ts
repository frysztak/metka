import type { ContentContext } from '../content'
import { roundMm } from '../geometry'
import type { ImageElement, LabelDocument } from '../schema'
import { getCanvasSize, type Size } from '../size'
import { MM_PER_INCH } from '../units'
import { DEFAULT_DPI } from './canvas'
import { getFont } from './fonts'
import { buildScene, getBorderItem, type SceneItem, type TextItem } from './scene'
import type { TextMeasurer } from './text-layout'

export interface TextOutline {
  /** Path data in thousandths of the font size, from the start of the baseline. */
  path: string
  /** What the fonts do not have, with its distance from the start in em. */
  rest: readonly { text: string; x: number }[]
}

export interface SvgOptions extends ContentContext {
  measurer: TextMeasurer
  /** Decides the size of barcode modules, as in print. Default 203. */
  dpi?: number
  /** White paper under the content. Default true. */
  background?: boolean
  /** Draws the letters. Otherwise text stays text, which needs the font to be installed. */
  outline?: (item: TextItem) => TextOutline
  /** Throws if an element cannot be drawn, instead of leaving it out. */
  isStrict?: boolean
}

const FIT: Record<ImageElement['fit'], string> = {
  contain: 'xMidYMid meet',
  cover: 'xMidYMid slice',
  fill: 'none',
}

export function escapeXml(text: string): string {
  return (
    text
      // Control characters are not allowed in XML, not even escaped.
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  )
}

type AttributeValue = string | number | null | undefined

function tag(name: string, attributes: Record<string, AttributeValue>, content = ''): string {
  const list = Object.entries(attributes)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => {
      const text = typeof value === 'number' ? String(roundMm(value)) : escapeXml(String(value))
      return ` ${key}="${text}"`
    })
    .join('')
  return content === '' ? `<${name}${list}/>` : `<${name}${list}>${content}</${name}>`
}

function itemToSvg(
  item: SceneItem,
  /** Size of the box the item belongs to. */
  element: Size,
  options: Pick<SvgOptions, 'outline'> & { dpi: number },
): string {
  const { dpi } = options
  switch (item.kind) {
    case 'rect':
    case 'ellipse': {
      const { stroke } = item
      if (stroke && 2 * stroke.width >= Math.min(item.width, item.height)) {
        // The outline covers everything; drawn as one it would have a size of zero or less.
        return itemToSvg({ ...item, fill: stroke.color, stroke: null }, element, options)
      }
      const inset = (stroke?.width ?? 0) / 2
      const width = Math.max(0, item.width - 2 * inset)
      const height = Math.max(0, item.height - 2 * inset)
      const paint = {
        fill: item.fill ?? 'none',
        stroke: stroke?.color,
        'stroke-width': stroke?.width,
      }
      if (item.kind === 'ellipse') {
        const center = { cx: item.x + item.width / 2, cy: item.y + item.height / 2 }
        return tag('ellipse', { ...center, rx: width / 2, ry: height / 2, ...paint })
      }
      const rx = item.radius > 0 ? Math.max(0, item.radius - inset) : null
      return tag('rect', { x: item.x + inset, y: item.y + inset, width, height, rx, ...paint })
    }
    case 'text': {
      if (options.outline) {
        const { path, rest } = options.outline(item)
        const position = `translate(${roundMm(item.x)} ${roundMm(item.baseline)})`
        const scale = `scale(${(item.size / 1000).toFixed(8)})`
        const texts = rest.map(({ text, x }) =>
          itemToSvg({ ...item, text, x: item.x + x * item.size }, element, { dpi }),
        )
        const shapes =
          path && tag('path', { d: path, transform: `${position} ${scale}`, fill: item.color })
        return shapes + texts.join('')
      }
      const { family, generic } = getFont(item.font)
      return tag(
        'text',
        {
          x: item.x,
          y: item.baseline,
          'font-family': `'${family}', '${family.replace(' Variable', '')}', ${generic}`,
          'font-size': item.size,
          'font-weight': item.weight,
          'letter-spacing': item.letterSpacing === 0 ? null : item.letterSpacing * item.size,
          fill: item.color,
          'xml:space': 'preserve',
        },
        escapeXml(item.text),
      )
    }
    case 'icon':
      return tag(
        'g',
        {
          // Not rounded like lengths: a small error would be multiplied by the grid.
          transform: `translate(${roundMm(item.x)} ${roundMm(item.y)}) scale(${item.scale.toFixed(6)})`,
          fill: 'none',
          stroke: item.color,
          'stroke-width': item.strokeWidth,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
        item.paths.map((d) => tag('path', { d })).join(''),
      )
    case 'code': {
      const dot = MM_PER_INCH / dpi
      const x = item.centerX - (item.columns * dot) / 2
      const y = item.centerY - (item.rows * dot) / 2
      const d = item.rects.map(([rx, ry, w, h]) => `M${rx} ${ry}h${w}v${h}h${-w}z`).join('')
      return tag('path', {
        d,
        transform: `translate(${roundMm(x)} ${roundMm(y)}) scale(${dot.toFixed(8)})`,
        fill: 'black',
        'shape-rendering': 'crispEdges',
      })
    }
    case 'image': {
      const { src, fit, invert } = item.image
      return tag('image', {
        width: element.width,
        height: element.height,
        href: src,
        preserveAspectRatio: FIT[fit],
        filter: invert ? 'url(#invert)' : null,
      })
    }
  }
}

const INVERT_FILTER =
  '<filter id="invert" color-interpolation-filters="sRGB"><feColorMatrix values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>'

/**
 * A standalone SVG in millimetres. Text refers to the fonts by name unless `outline` is given.
 * Pictures keep their original colours.
 */
export function buildSvg(document: LabelDocument, options: SvgOptions): string {
  const { dpi = DEFAULT_DPI, background = true } = options
  const { width, height } = getCanvasSize(document.label)
  const { shape, cornerRadius } = document.label
  const outline = (fill?: string) =>
    tag('rect', { width, height, rx: shape === 'round' ? width / 2 : cornerRadius || null, fill })
  const scene = buildScene(document, { ...options, dpi })
  const needsFilter = scene.some(({ element }) => element.type === 'image' && element.invert)
  const border = getBorderItem(document)
  const elements = scene
    .map(({ element, items }) => {
      const { x, y, rotation } = element
      const rotate = rotation
        ? ` rotate(${rotation} ${roundMm(element.width / 2)} ${roundMm(element.height / 2)})`
        : ''
      const content = items.map((item) => itemToSvg(item, element, { ...options, dpi })).join('')
      return (
        content &&
        tag('g', { transform: `translate(${roundMm(x)} ${roundMm(y)})${rotate}` }, content)
      )
    })
    .join('\n')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    `<defs><clipPath id="label">${outline()}</clipPath>${needsFilter ? INVERT_FILTER : ''}</defs>`,
    background ? outline('white') : '',
    `<g clip-path="url(#label)">`,
    border ? itemToSvg(border, { width, height }, { dpi }) : '',
    elements,
    '</g>',
    '</svg>',
    '',
  ].join('\n')
}
