import { describe, expect, test } from 'bun:test'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import {
  createDocument,
  createElement,
  getBounds,
  type LabelElement,
  isSameDocument,
  type LabelDefinition,
  pointsToMm,
  setBorder,
  setLabel,
  symbologies,
} from '..'
import { encodeBarcode, getCheckDigit, validateBarcode, validateQr } from '../codes'
import { getIconPaths, iconCatalogue } from '../icons'
import { labelTemplates } from '../templates'
import { fakeMeasurer, rasterizeRects } from '../testing'
import { fitPicture, invertColors } from './canvas'
import { getExportResolution } from './export'
import { getLabelIssues } from './issues'
import { type Pixels, rotatePixels, tintWhite, toMonochrome } from './monochrome'
import { setPngResolution } from './png'
import { reflow } from './reflow'
import {
  buildScene,
  type CodeShape,
  getBorderItem,
  layoutBarcode,
  layoutQr,
  placeCodeOnGrid,
} from './scene'
import { buildSvg } from './svg'
import { layoutText, type TextStyle } from './text-layout'

await prepareZXingModule({
  overrides: {
    wasmBinary: await Bun.file(
      Bun.fileURLToPath(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm')),
    ).arrayBuffer(),
  },
  fireImmediately: true,
})

async function decode(pixels: Pixels): Promise<string[]> {
  const results = await readBarcodes(pixels as ImageData, { formats: [] })
  return results.map((result) => `${result.format} ${result.text}`)
}

function toPixels(code: CodeShape, rotation: 0 | 90 | 180 | 270): Pixels {
  // 40 dots of quiet zone on each side.
  const turned = rotation % 180 !== 0
  const width = (turned ? code.rows : code.columns) + 80
  const height = (turned ? code.columns : code.rows) + 80
  const dpi = 203
  const center = { x: (width / 2 / dpi) * 25.4, y: (height / 2 / dpi) * 25.4 }
  return rasterizeRects(width, height, placeCodeOnGrid(code, center, rotation, dpi))
}

const codesOf = (...elements: LabelElement[]) =>
  getLabelIssues(createDocument({ shape: 'rect', width: 50, height: 30 }, elements), {
    dpi: 203,
    measurer: fakeMeasurer,
  }).map((issue) => issue.code)

const block = (x: number, overrides = {}) =>
  createElement('shape', { x, y: 5, width: 5, height: 10, fill: 'black', ...overrides })

describe('codes', () => {
  const samples = {
    code128: ['Metka-123', 'Code128 Metka-123'],
    ean13: ['590123412345', 'EAN13 5901234123457'],
    ean8: ['96385074', 'EAN8 96385074'],
    // UPC-A is EAN-13 with a leading zero, which is how the decoder reports it.
    upca: ['036000291452', 'EAN13 0036000291452'],
    code39: ['METKA 39', 'Code39 METKA 39'],
    itf: ['12345678', 'ITF 12345678'],
  } as const

  test.each(symbologies)('%s decodes and has bars of whole dots', async (symbology) => {
    const [value, expected] = samples[symbology]
    const element = createElement('barcode', { symbology, value, width: 48, height: 12 })
    const layout = layoutBarcode(element, 203)
    if (!layout) throw new Error('No barcode')
    expect(layout.code.moduleDots).toBeGreaterThanOrEqual(2)
    for (const rotation of [0, 90, 180, 270] as const) {
      const rects = placeCodeOnGrid(layout.code, { x: 24.13, y: 9.77 }, rotation, 203)
      expect(rects.flat().every(Number.isInteger)).toBe(true)
    }
    expect(await decode(toPixels(layout.code, 0))).toEqual([expected])
  })

  test('QR codes decode in every orientation, with Polish text', async () => {
    const element = createElement('qr', { value: 'Zażółć gęślą jaźń', width: 20, height: 20 })
    const code = layoutQr(element, 203)
    if (!code) throw new Error('No QR code')
    expect(code.columns).toBeLessThanOrEqual(160)
    for (const rotation of [0, 90, 180, 270] as const) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await decode(toPixels(code, rotation))).toEqual(['QRCode Zażółć gęślą jaźń'])
    }
  })

  test('validation', () => {
    expect(validateBarcode('code128', '')).toBe('empty')
    expect(validateBarcode('code128', 'zażółć')).toBe('invalid-characters')
    expect(validateBarcode('code39', 'abc')).toBe('invalid-characters')
    expect(validateBarcode('ean13', '5901234123457')).toBeNull()
    expect(validateBarcode('ean13', '5901234123450')).toBe('invalid-check-digit')
    expect(validateBarcode('ean13', '59012')).toBe('invalid-length')
    expect(validateBarcode('itf', '123')).toBe('invalid-length')
    expect(validateBarcode('code128', 'x'.repeat(81))).toBe('too-long')
    expect(validateQr('ą'.repeat(700), 'H')).toBe('too-long')
    expect(getCheckDigit('03600029145')).toBe('2')
    expect(encodeBarcode('ean8', '9638507')?.text).toBe('96385074')
    expect(encodeBarcode('ean8', '1')).toBeNull()
  })

  test('issues', () => {
    expect(codesOf(createElement('barcode', { value: '1', symbology: 'ean8' }))).toEqual([
      'code-invalid-length',
    ])
    expect(codesOf(createElement('qr', { width: 2, height: 2 }))).toEqual(['code-too-small'])
    expect(codesOf(createElement('qr', { x: 10, y: 5, rotation: 45 }))).toEqual(['code-tilted'])
    expect(codesOf(createElement('icon', { icon: 'nope', x: 45 }))).toEqual([
      'icon-unknown',
      'outside-label',
    ])
    expect(codesOf(createElement('text', { fit: 'wrap', width: 3, height: 3 }))).toEqual([
      'text-overflow',
    ])
    expect(codesOf(createElement('qr', { value: '', hidden: true }))).toEqual([])
  })

  test('half an emoji is a wrong value, not a crash', () => {
    const qr = createElement('qr', { x: 10, y: 5, value: 'a\ud83d' })
    expect(codesOf(qr)).toEqual(['code-invalid-characters'])
    expect(layoutQr(qr, 203)).toBe(null)
    expect(validateQr('a\ud83d\ude00', 'M')).toBe(null)
  })

  test('an element that cannot be drawn is reported and leaves the others alone', () => {
    const broken = createElement('text', { x: 5, y: 5, fit: 'wrap', content: 'throw' })
    const measurer = {
      ...fakeMeasurer,
      width: (text: string) => {
        if (text.includes('throw')) throw new Error('unexpected')
        return fakeMeasurer.width(text, 'geist', 400)
      },
    }
    const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
      broken,
      createElement('qr', { x: 20, y: 5 }),
    ])
    const issues = getLabelIssues(document, { dpi: 203, measurer })
    expect(issues).toEqual([{ elementId: broken.id, code: 'element-broken', severity: 'error' }])
    expect(buildSvg(document, { measurer })).toContain('crispEdges')
    expect(() => buildSvg(document, { measurer, isStrict: true })).toThrow('unexpected')
  })

  test('codes need empty space around them', () => {
    // 29 modules of 4 dots in 15 mm: 0.25 mm of white in the box, 2 mm are needed.
    const qr = createElement('qr', { x: 15, y: 5, width: 15, height: 15 })
    expect(codesOf(qr)).toEqual([])
    expect(codesOf(qr, block(33))).toEqual([])
    expect(codesOf(qr, block(30.5))).toEqual(['code-crowded'])
    expect(codesOf(qr, block(30.5, { hidden: true }))).toEqual([])
    expect(codesOf(qr, block(30.5, { fill: 'white', strokeWidth: 0 }))).toEqual([])
    expect(codesOf(createElement('qr', { ...qr, x: 0.2 }))).toEqual(['code-crowded'])
    // A frame around it is fine as long as its line keeps the distance.
    const frame = { fill: 'none', strokeWidth: 0.5 } as const
    expect(codesOf(qr, block(10, { ...frame, y: 0, width: 25, height: 25 }))).toEqual([])
    expect(codesOf(qr, block(14.5, { ...frame, y: 4.5, width: 16, height: 16 }))).toEqual([
      'code-crowded',
    ])
  })

  test('templates give their codes enough space', () => {
    const crowded = labelTemplates.flatMap((template) =>
      getLabelIssues(reflow(template.getDocument(), fakeMeasurer), {
        dpi: 203,
        measurer: fakeMeasurer,
      })
        .filter((issue) => issue.code === 'code-crowded')
        .map(() => template.id),
    )
    expect(crowded).toEqual([])
  })
})

describe('text layout', () => {
  // 72 pt = 25.4 mm, so one character is 12.7 mm wide.
  const style: TextStyle = {
    fontFamily: 'geist',
    fontSize: 72,
    fontWeight: 400,
    align: 'left',
    verticalAlign: 'top',
    lineHeight: 1,
    letterSpacing: 0,
    fit: 'wrap',
  }
  const textsOf = (text: string, width: number, overrides: Partial<TextStyle> = {}) =>
    layoutText(text, { ...style, ...overrides }, { width, height: 100 }, fakeMeasurer).lines.map(
      (line) => line.text,
    )

  test('wraps at spaces, then inside words, and keeps line breaks', () => {
    expect(textsOf('ab cd ef', 12.7 * 5)).toEqual(['ab cd', 'ef'])
    expect(textsOf('abcdef g', 12.7 * 4)).toEqual(['abcd', 'ef g'])
    expect(textsOf('a\r\n\nb', 100)).toEqual(['a', '', 'b'])
    expect(textsOf('ab cd', 1, { fit: 'hug' })).toEqual(['ab cd'])
  })

  test('aligns in both directions', () => {
    const layout = layoutText(
      'ab',
      { ...style, align: 'right', verticalAlign: 'bottom' },
      { width: 100, height: 100 },
      fakeMeasurer,
    )
    expect(layout.lines[0]?.x).toBeCloseTo(100 - 25.4)
    // Ascent + descent are 1.2 em in a line of 1 em, so 0.1 em stick out at either end.
    expect(layout.lines[0]?.baseline).toBeCloseTo(100 - 25.4 + 0.8 * 25.4)
  })

  test('shrinks to the box without breaking words', () => {
    const box = { width: 25.4, height: 10 }
    const layout = layoutText('abcd', { ...style, fit: 'shrink' }, box, fakeMeasurer)
    expect(layout.lines).toHaveLength(1)
    expect(layout.overflows).toBe(false)
    expect(layout.fontSize).toBeCloseTo(28.3, 0)
  })

  test('letter spacing goes between characters only', () => {
    const layout = layoutText(
      'abc',
      { ...style, letterSpacing: 1 },
      { width: 200, height: 50 },
      fakeMeasurer,
    )
    expect(layout.width).toBeCloseTo(3.5 * 25.4)
  })
})

describe('reflow', () => {
  test('boxes follow the text, away from the aligned side', () => {
    const text = createElement('text', {
      content: 'abcd',
      fontSize: 72,
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      align: 'right',
      lineHeight: 1,
    })
    const document = createDocument({ shape: 'rect', width: 100, height: 50 }, [text])
    const next = reflow(document, fakeMeasurer)
    expect(next.elements[0]).toMatchObject({ x: 49.2, y: 0, width: 50.8, height: 25.4 })
    expect(reflow(next, fakeMeasurer)).toBe(next)
  })

  test('the right edge of rotated text stays in place', () => {
    const text = createElement('text', {
      content: 'ab',
      fontSize: 36,
      x: 20,
      y: 20,
      width: 30,
      height: 12.7,
      align: 'left',
      lineHeight: 1,
      rotation: 90,
    })
    const document = createDocument({ shape: 'rect', width: 100, height: 100 }, [text])
    const [element] = reflow(document, fakeMeasurer).elements
    if (!element) throw new Error('No element')
    // The text starts at the top when turned by 90 degrees.
    expect(getBounds(element).y).toBeCloseTo(getBounds(text).y, 2)
    expect(getBounds(element).height).toBeCloseTo(12.7, 2)
  })

  test('tape length follows the content', () => {
    const line = createElement('line', { x: 2, y: 5, width: 61.03 })
    const document = createDocument({ shape: 'tape', width: 40, height: 12 }, [line])
    expect(reflow(document, fakeMeasurer).label.width).toBe(64.1)
    const fixed = { ...document, label: { ...document.label, autoLength: false } }
    expect(reflow(fixed, fakeMeasurer)).toBe(fixed)
  })

  test('an upright tape as long as it is wide grows downwards', () => {
    const text = createElement('shape', { x: 2, y: 5, width: 8, height: 36 })
    const document = createDocument({ shape: 'tape', width: 24, height: 24 }, [text])
    const upright = { ...document, label: { ...document.label, orientation: 'portrait' as const } }
    expect(reflow(upright, fakeMeasurer).label.width).toBeGreaterThan(41)
  })
})

const gray = (width: number, height: number, value: number, alpha = 255): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([value, value, value, alpha], i)
  return { width, height, data }
}
const blackShare = ({ data }: Pixels) =>
  data.filter((value, index) => index % 4 === 0 && value === 0).length / (data.length / 4)
const run = (pixels: Pixels, options: Parameters<typeof toMonochrome>[1]) => {
  toMonochrome(pixels, options)
  return blackShare(pixels)
}

describe('pixels', () => {
  test('threshold, dither, inversion and transparency', () => {
    expect(run(gray(8, 8, 100), {})).toBe(1)
    expect(run(gray(8, 8, 100), { threshold: 90 })).toBe(0)
    expect(run(gray(8, 8, 100), { invert: true })).toBe(0)
    expect(run(gray(8, 8, 0, 0), {})).toBe(0)
    expect(run(gray(64, 64, 191), { mode: 'dither' })).toBeCloseTo(0.25, 1)
    expect(run(gray(64, 64, 64), { mode: 'dither' })).toBeCloseTo(0.75, 1)
    const transparent = gray(2, 2, 0, 0)
    toMonochrome(transparent, { keepTransparency: true })
    expect(transparent.data[3]).toBe(0)
  })

  test('rotates clockwise', () => {
    // 1 2 3
    const pixels: Pixels = {
      width: 3,
      height: 1,
      data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255]),
    }
    const reds = (rotation: 90 | 180 | 270) => {
      const { width, height, data } = rotatePixels(pixels, rotation)
      return [width, height, ...data.filter((_, index) => index % 4 === 0)]
    }
    expect(reds(90)).toEqual([1, 3, 1, 2, 3])
    expect(reds(180)).toEqual([3, 1, 3, 2, 1])
    expect(reds(270)).toEqual([1, 3, 3, 2, 1])
  })

  test('PNG resolution', () => {
    // The checksum is part of the well-known chunk for 2835 dots per metre (72 dpi).
    const png = setPngResolution(new Uint8Array(40), 2835 * 0.0254)
    expect(png.length).toBe(61)
    expect(Buffer.from(png.subarray(33, 54)).toString('hex')).toBe(
      '000000097048597300000b1300000b1301009a9c18',
    )
  })
})

test('SVG escapes text and contains every element', () => {
  const document = createDocument({ shape: 'round', width: 40, height: 40 }, [
    createElement('text', { content: '<b>"A" & B</b>\u0001', invert: true }),
    createElement('qr', { rotation: 90 }),
    createElement('barcode'),
    createElement('image', { invert: true }),
    createElement('icon'),
    createElement('line', { style: 'dashed' }),
  ])
  const svg = buildSvg(document, { measurer: fakeMeasurer })
  expect(svg).toContain('width="40mm" height="40mm" viewBox="0 0 40 40"')
  expect(svg).toContain('&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;</text>')
  expect(svg).toContain('rotate(90 7.5 7.5)')
  expect(svg).toContain('<image')
  expect(svg).not.toContain('NaN')
  expect(svg).not.toContain('undefined')
})

test('SVG fills shapes whose outline is wider than they are', () => {
  const shapes = (['rect', 'ellipse'] as const).map((shape) =>
    createElement('shape', { shape, x: 5, y: 5, width: 10, height: 2, strokeWidth: 1.5 }),
  )
  const svg = buildSvg(createDocument({ shape: 'rect', width: 50, height: 30 }, shapes), {
    measurer: fakeMeasurer,
  })
  expect(svg).toContain('<rect x="0" y="0" width="10" height="2" fill="black"/>')
  expect(svg).toContain('<ellipse cx="5" cy="1" rx="5" ry="1" fill="black"/>')
})

test('export resolutions that fit into memory', () => {
  const small = createDocument({ shape: 'rect', width: 100, height: 150 })
  const large = createDocument({ shape: 'rect', width: 500, height: 500 })
  expect(getExportResolution(small, 600)).toBe(600)
  expect(getExportResolution(large, 600)).toBe(300)
  expect(getExportResolution(large, 203)).toBe(203)
})

test('every icon can be drawn', () => {
  expect(iconCatalogue.length).toBeGreaterThan(100)
  for (const { id } of iconCatalogue) {
    const paths = getIconPaths(id)
    expect(paths?.length).toBeGreaterThan(0)
    expect(paths?.join()).not.toMatch(/NaN|undefined/)
  }
})

const getBackground = (measurer = fakeMeasurer) => {
  const element = createElement('text', {
    content: 'Rice',
    invert: true,
    align: 'center',
    fontSize: 10,
    width: 20,
    height: 8,
    verticalAlign: 'middle',
  })
  const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [element])
  const [scene] = buildScene(document, { measurer, dpi: 203 })
  const item = scene?.items[0]
  if (item?.kind !== 'rect') throw new Error('No background')
  return item
}

describe('inverted text', () => {
  test('keeps the box as its background while the letters fit', () => {
    expect(getBackground()).toMatchObject({ x: 0, y: 0, width: 20, height: 8 })
  })

  test('has its background extended to letters that stick out', () => {
    const slanted = {
      ...fakeMeasurer,
      ink: () => ({ left: -2.5, right: 8, ascent: 0.9, descent: 0.3 }),
    }
    const { x, width } = getBackground(slanted)
    const em = pointsToMm(10)
    // Two em wide and centred.
    const start = 10 - em
    expect(x).toBeCloseTo(Math.min(0, start - 2.6 * em), 2)
    expect(x + width).toBeCloseTo(start + 8.1 * em, 2)
  })
})

test('an outline replaces the text of an SVG', () => {
  const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
    createElement('text', { content: 'Rice' }),
  ])
  const svg = buildSvg(document, {
    measurer: fakeMeasurer,
    outline: () => ({ path: 'M0 0L1 1Z', rest: [] }),
  })
  expect(svg).toContain('d="M0 0L1 1Z"')
  expect(svg).not.toContain('<text')
  const rest = [{ text: '😀', x: 2 }]
  const mixed = buildSvg(document, {
    measurer: fakeMeasurer,
    outline: () => ({ path: 'M0 0L1 1Z', rest }),
  })
  expect(mixed).toContain('d="M0 0L1 1Z"')
  expect(mixed).toMatch(/<text[^>]*>😀<\/text>/)
  expect(mixed).not.toContain('Rice')
})

test('a cropped picture covers its box from the middle, others stay inside', () => {
  const picture = { width: 200, height: 100 }
  const box = { width: 50, height: 50 }
  expect(fitPicture('cover', picture, box)).toEqual({ x: -25, y: 0, width: 100, height: 50 })
  expect(fitPicture('contain', picture, box)).toEqual({ x: 0, y: 12.5, width: 50, height: 25 })
  expect(fitPicture('fill', picture, box)).toEqual({ x: 0, y: 0, width: 50, height: 50 })
  const tall = { width: 100, height: 200 }
  expect(fitPicture('cover', tall, box)).toEqual({ x: 0, y: -25, width: 50, height: 100 })
})

test('inverting changes colours but not transparency', () => {
  const data = new Uint8ClampedArray([0, 100, 255, 255, 10, 20, 30, 0])
  invertColors(data)
  expect([...data]).toEqual([255, 155, 0, 255, 245, 235, 225, 0])
})

test('only white gets the colour of the paper', () => {
  const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
  tintWhite({ data, width: 2, height: 1 }, [1, 2, 3])
  expect([...data]).toEqual([0, 0, 0, 255, 1, 2, 3, 255])
})

const withBorder = (
  size: Pick<LabelDefinition, 'shape' | 'width' | 'height'> & Partial<LabelDefinition>,
  elements: LabelElement[] = [],
  border = { offset: 1, thickness: 0.5 },
) => setBorder(createDocument(size, elements), border)

describe('border', () => {
  const rect = { shape: 'rect', width: 50, height: 30, cornerRadius: 3 } as const

  test('follows the shape and the direction of the label', () => {
    const box = { x: 1, y: 1, width: 48, height: 28, radius: 2 }
    expect(getBorderItem(withBorder(rect))).toMatchObject({ kind: 'rect', ...box })
    expect(getBorderItem(withBorder({ ...rect, orientation: 'portrait' }))).toMatchObject({
      width: 28,
      height: 48,
    })
    expect(getBorderItem(withBorder({ shape: 'round', width: 40, height: 40 }))).toMatchObject({
      kind: 'ellipse',
      width: 38,
      height: 38,
    })
    expect(getBorderItem(createDocument(rect))).toBeNull()
    expect(getBorderItem(withBorder(rect, [], { offset: 15, thickness: 1 }))).toBeNull()
  })

  test('is part of an SVG, below the elements', () => {
    const svg = buildSvg(withBorder(rect, [createElement('qr')]), { measurer: fakeMeasurer })
    const line = '<rect x="1.25" y="1.25" width="47.5" height="27.5" rx="1.75" fill="none"'
    expect(svg).toContain(line)
    expect(svg.indexOf(line)).toBeLessThan(svg.indexOf('crispEdges'))
  })

  test('counts as a change, scales with the content and survives another size', () => {
    const document = withBorder(rect)
    expect(isSameDocument(document, setBorder(document, { offset: 1, thickness: 0.5 }))).toBe(true)
    expect(isSameDocument(document, setBorder(document, { offset: 2, thickness: 0.5 }))).toBe(false)
    expect(isSameDocument(document, setBorder(document, null))).toBe(false)
    const half = { width: 25, height: 15 }
    expect(setLabel(document, half).border).toEqual(document.border)
    expect(setLabel(document, half, { scaleContent: true }).border).toEqual({
      offset: 0.5,
      thickness: 0.25,
    })
  })

  test('crowds codes that are too close', () => {
    const qr = createElement('qr', { x: 3, y: 7, width: 15, height: 15 })
    const issues = (thickness: number) =>
      getLabelIssues(withBorder(rect, [qr], { offset: 0.5, thickness }), {
        dpi: 203,
        measurer: fakeMeasurer,
      }).map((issue) => issue.code)
    expect(issues(0.3)).toEqual([])
    expect(issues(2)).toEqual(['code-crowded'])
  })

  test('a tape with automatic length leaves room for it', () => {
    const line = createElement('line', { x: 5, y: 5, width: 45 })
    const tape = { shape: 'tape', width: 40, height: 12 } as const
    const lengthWith = (offset: number) =>
      reflow(withBorder(tape, [line], { offset, thickness: 0.5 }), fakeMeasurer).label.width
    expect(lengthWith(0.2)).toBe(51)
    expect(lengthWith(2)).toBe(52.5)
  })
})
