import { describe, expect, test } from 'bun:test'
import { createBitmap, getDot, prepareBitmap, setDot } from '../bitmap'
import { decodePrintStream, PrintStreamDecoder } from '../decoder'
import type { PrinterDriver, PrintSettings } from '../types'
import { concatBytes } from '../util'
import { fromNativeDensity, nativeDensity } from './commands'
import { createGenericEscPosDriver } from './escpos'
import { phomemoD30 } from './phomemo-d30'
import { phomemoM110, phomemoM220 } from './phomemo-m'
import { phomemoM220Alternative } from './phomemo-m220-alternative'
import { phomemoM02, phomemoT02 } from './phomemo-m02'
import { createPhomemoStatusParser, PHOMEMO_STATUS_QUERIES } from './phomemo-status'
import { createDefaultRegistry } from './registry'
import { virtualPrinter } from './virtual'

function hex(data: Uint8Array): string {
  return [...data].map((byte) => byte.toString(16).padStart(2, '0')).join(' ')
}

function encode(driver: PrinterDriver, bitmap = tiny(), settings: PrintSettings = {}): Uint8Array {
  return concatBytes([...driver.encode({ bitmap, settings })].map((segment) => segment.bytes))
}

/** 9x2: a full first row and the last dot of the second. */
function tiny() {
  const bitmap = createBitmap(9, 2)
  for (let x = 0; x < 9; x++) setDot(bitmap, x, 0)
  setDot(bitmap, 8, 1)
  return bitmap
}

function pattern(width: number, height: number) {
  const bitmap = createBitmap(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if ((x * 7 + y * 13) % 11 < 4) setDot(bitmap, x, y)
  return bitmap
}

describe('Phomemo M family', () => {
  // Expected bytes follow rastertopm110.py and section 5 of the phomemo-tools README.
  test("exact bytes with the reference filter's parameters", () => {
    // rastertopm110.py: speed 5, density 10, media 10. Native density 10 is about 6.8 here.
    expect(
      hex(encode(phomemoM220, tiny(), { speed: 'fast', density: 6.8, mediaType: 'gap' })),
    ).toBe(
      '1b 4e 0d 05 1b 4e 04 0a 1f 11 0a 1d 76 30 00 02 00 02 00 ff 80 00 80 1f f0 05 00 1f f0 03 00',
    )
  })

  test.each([
    ['slow', 1],
    ['normal', 3],
    ['fast', 5],
  ] as const)('speed %s', (speed, native) => {
    expect(encode(phomemoM220, tiny(), { speed })[3]).toBe(native)
  })

  test.each([
    [1, 1],
    [6, 9],
    [10, 15],
    [99, 15],
    [-3, 1],
    [undefined, 6],
  ])('density %p', (density, native) => {
    expect(encode(phomemoM220, tiny(), { density })[7]).toBe(native)
  })

  test('the setting can be told from the native density', () => {
    for (let density = 1; density <= 10; density++)
      expect(fromNativeDensity(nativeDensity(density, 1, 15))).toBe(density)
  })

  test.each([
    ['gap', 0x0a],
    ['continuous', 0x0b],
    ['black-mark', 0x26],
  ] as const)('media %s', (mediaType, native) => {
    expect(hex(encode(phomemoM220, tiny(), { mediaType }).subarray(8, 11))).toBe(
      hex(Uint8Array.of(0x1f, 0x11, native)),
    )
  })

  test('a tall page is a single block with a 16-bit height', () => {
    const { pages } = decodePrintStream(encode(phomemoM220, pattern(576, 1200)))
    expect(pages).toHaveLength(1)
    expect(pages[0]?.blocks).toBe(1)
    expect(hex(encode(phomemoM220, pattern(576, 1200)).subarray(11, 19))).toBe(
      '1d 76 30 00 48 00 b0 04',
    )
  })

  test('commands are separate, paced writes', () => {
    const segments = [...phomemoM220.encode({ bitmap: tiny(), settings: {} })]
    expect(
      segments.map((segment) => [segment.kind, segment.bytes.length, segment.delayAfterMs]),
    ).toEqual([
      ['setup', 4, 30],
      ['setup', 4, 30],
      ['setup', 3, 30],
      ['raster-header', 8, undefined],
      ['raster', 4, undefined],
      ['finish', 0, 300],
      ['finish', 8, 500],
    ])
  })

  test('M220 pads to the full head, M110 sends the label width', () => {
    const label = pattern(320, 10)
    const right = prepareBitmap(label, phomemoM220.capabilities)
    expect([right.width, right.stride]).toEqual([576, 72])
    expect(getDot(right, 256, 0)).toBe(true)
    const centered = prepareBitmap(label, phomemoM220.capabilities, { headAlignment: 'center' })
    expect(getDot(centered, 128, 0)).toBe(true)
    expect(prepareBitmap(label, phomemoM110.capabilities).width).toBe(320)
  })
})

describe('Phomemo M220, alternative commands', () => {
  test('exact bytes and pauses of phomymo printBLE', () => {
    const segments = [...phomemoM220Alternative.encode({ bitmap: tiny(), settings: {} })]
    expect(segments.map(({ bytes, delayAfterMs }) => [hex(bytes), delayAfterMs])).toEqual([
      ['1b 40', 100],
      ['1b 37 07 8c 02', 30],
      ['1d 7c 06', 50],
      ['1d 76 30 00 02 00 02 00', undefined],
      ['ff 80 00 80', undefined],
      ['', 300],
      ['1b 4a 20', 800],
    ])
  })

  test.each([
    [1, 40],
    [8, 200],
    [10, 200],
  ])('density %p', (density, heatTime) => {
    expect(encode(phomemoM220Alternative, tiny(), { density })[5]).toBe(heatTime)
  })

  test('can be decoded, and only chosen by hand', () => {
    const bitmap = pattern(576, 300)
    const { pages, unknownBytes } = decodePrintStream(encode(phomemoM220Alternative, bitmap))
    expect(unknownBytes).toBe(0)
    expect(pages).toHaveLength(1)
    expect(pages[0]?.bitmap).toEqual(bitmap)
    expect(pages[0]?.params).toMatchObject({ heatTime: 140, escPosDensity: 6 })
    const registry = createDefaultRegistry()
    expect(registry.get('phomemo-m220-alternative')).toBeDefined()
    const matches = registry.match({ kind: 'bluetooth', name: 'M220' })
    expect(matches.map((match) => match.driver.id)).not.toContain('phomemo-m220-alternative')
  })
})

describe('Phomemo M02 family', () => {
  test('exact bytes', () => {
    expect(hex(encode(phomemoM02))).toBe(
      '1b 40 1b 61 01 1f 11 02 04 1d 76 30 00 02 00 02 00 ff 80 00 80 1b 64 02',
    )
    expect(hex(encode(phomemoT02))).toBe(
      '1b 40 1b 61 01 1d 76 30 00 02 00 02 00 ff 80 00 80 1b 64 04',
    )
  })

  test('splits into blocks of 255 lines', () => {
    const heights = [...phomemoM02.encode({ bitmap: pattern(384, 600), settings: {} })]
      .filter((segment) => segment.kind === 'raster-header')
      .map((segment) => (segment.bytes[6] ?? 0) | ((segment.bytes[7] ?? 0) << 8))
    expect(heights).toEqual([255, 255, 90])
  })
})

describe('Phomemo D30', () => {
  test('exact bytes', () => {
    expect(hex(encode(phomemoD30, tiny(), { density: 10 }))).toBe(
      '1b 37 07 c8 02 1f 11 0a 1b 40 1d 76 30 00 02 00 02 00 ff 80 00 80 1b 64 00',
    )
  })

  test('turns a 40x12 mm label so that its length runs along the tape', () => {
    const { width, height } = prepareBitmap(createBitmap(320, 96), phomemoD30.capabilities)
    expect([width, height]).toEqual([96, 320])
  })

  test('feeds continuous tape to the cutter', () => {
    const { pages } = decodePrintStream(encode(phomemoD30, tiny(), { mediaType: 'continuous' }))
    expect(pages[0]?.bitmap.height).toBe(2 + 56)
  })
})

describe('generic ESC/POS', () => {
  test('exact bytes', () => {
    expect(hex(encode(createGenericEscPosDriver()))).toBe(
      '1b 40 1d 76 30 00 02 00 02 00 ff 80 00 80 1b 64 03',
    )
  })

  test('is configurable and validates its configuration', () => {
    const driver = createDefaultRegistry().get('generic-escpos', { headWidthDots: 576, dpi: 300 })
    expect(driver?.capabilities).toMatchObject({
      headWidthDots: 576,
      dpi: 300,
      mediaWidthMm: { max: 49 },
    })
    expect(() => createGenericEscPosDriver({ headWidthDots: 0 })).toThrow(
      'Invalid printer configuration',
    )
  })
})

describe('round trip', () => {
  test.each(
    createDefaultRegistry()
      .list()
      .map((driver) => [driver.id, driver] as const),
  )('%s', (_id, driver) => {
    const width = Math.min(driver.capabilities.headWidthDots, 320)
    const bitmap = prepareBitmap(pattern(width, 700), { ...driver.capabilities, rotation: 0 })
    const { pages, unknownBytes } = decodePrintStream(encode(driver, bitmap))
    expect(unknownBytes).toBe(0)
    expect(pages).toHaveLength(1)
    expect(pages[0]?.bitmap.stride).toBe(bitmap.stride)
    expect(pages[0]?.bitmap.data).toEqual(bitmap.data)
  })

  test('recovers parameters, regardless of chunking', () => {
    const decoder = new PrintStreamDecoder()
    const data = encode(phomemoM220, pattern(576, 20), {
      density: 8,
      speed: 'slow',
      mediaType: 'black-mark',
    })
    const items = [...data].flatMap((byte) => decoder.push(Uint8Array.of(byte)))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: 'page',
      page: { params: { speed: 1, density: 12, mediaType: 'black-mark' }, blocks: 1 },
    })
  })

  test('reports queries and unknown bytes', () => {
    expect(new PrintStreamDecoder().push(Uint8Array.of(0x1f, 0x11, 0x08, 0x41))).toEqual([
      { type: 'query', query: 8 },
      { type: 'unknown', byte: 0x41 },
    ])
  })
})

function parse(...packets: number[][]) {
  const parser = createPhomemoStatusParser()
  return packets.flatMap((packet) => parser.push(Uint8Array.from(packet)))
}

describe('Phomemo status', () => {
  test('known frames', () => {
    expect(
      parse([0x1a, 0x04, 0x5a], [0x1a, 0x06, 0x88], [0x1a, 0x05, 0x99], [0x1a, 0x03, 0xa9]),
    ).toEqual([
      { type: 'status', status: { batteryPercent: 90 } },
      { type: 'status', status: { paperOut: true } },
      { type: 'status', status: { coverOpen: true } },
      { type: 'status', status: { overheated: true } },
    ])
    expect(parse([0x1a, 0x0f, 0x0c], [0x1a, 0x0b, 0xb8])).toEqual([
      { type: 'print-complete' },
      { type: 'print-cancelled' },
    ])
  })

  test('frames split over packets and mixed with flow control', () => {
    expect(
      parse([0x02, 0xb6, 0x00], [0x01, 0x01, 0x1a], [0x06], [0x89, 0x01, 0x01, 0x1a, 0x0f, 0x0c]),
    ).toEqual([{ type: 'status', status: { paperOut: false } }, { type: 'print-complete' }])
  })

  test('firmware and serial number', () => {
    const serial = [...new TextEncoder().encode('Q001E05C0')]
    expect(parse([0x1a, 0x07, 1, 0, 0], [0x1a, 0x08], serial)).toEqual([
      { type: 'status', status: { firmware: '1.0.0' } },
      { type: 'status', status: { serial: 'Q001E05C0' } },
    ])
  })

  test.each([
    [0xa1, 10],
    [0xa2, 5],
    [0xa3, 3],
    [0xa4, 0],
  ])('battery step %p is %p percent', (step, batteryPercent) => {
    expect(parse([0x1a, 0x04, step])).toEqual([{ type: 'status', status: { batteryPercent } }])
  })

  test('ignores a step right after a percentage, unknown steps and simulator frames', () => {
    expect(parse([0x1a, 0x04, 0x55, 0x1a, 0x04, 0xa1])).toEqual([
      { type: 'status', status: { batteryPercent: 85 } },
    ])
    expect(parse([0x1a, 0x04, 0xa5], [0x1a, 0xfe, 1, 0, 1, 0])).toEqual([])
  })

  test('no driver queries an opcode above 0x14, which can brick printers', () => {
    for (const driver of createDefaultRegistry().list()) {
      for (const query of driver.statusQueries) expect(query[2]).toBeLessThanOrEqual(0x14)
    }
    expect(PHOMEMO_STATUS_QUERIES.map(hex)).toEqual([
      '1f 11 07',
      '1f 11 08',
      '1f 11 11',
      '1f 11 12',
    ])
  })
})

describe('registry', () => {
  const registry = createDefaultRegistry()
  const ids = (name: string) =>
    registry
      .match({ kind: 'bluetooth', name })
      .map(({ driver, confidence }) => [driver.id, confidence])

  test('recognizes model names, preferring the longest', () => {
    expect(ids('M220')).toEqual([
      ['phomemo-m220', 'model'],
      ['generic-escpos', 'generic'],
    ])
    expect(ids('M02 Pro')).toEqual([
      ['phomemo-m02-pro', 'model'],
      ['generic-escpos', 'generic'],
    ])
    expect(ids('m110s-1234')[0]).toEqual(['phomemo-m110', 'model'])
  })

  test('a serial number only tells the family, M220 first', () => {
    const matches = ids('Q218E45F1990012')
    expect(matches[0]).toEqual(['phomemo-m220', 'family'])
    expect(matches.filter(([, confidence]) => confidence === 'family')).toHaveLength(5)
  })

  test('other devices only get the generic driver', () => {
    expect(ids('LP-Q30')).toEqual([['generic-escpos', 'generic']])
    expect(ids('Q30S')).toEqual([['generic-escpos', 'generic']])
  })

  test('USB: shared id is ambiguous, unique ids are not', () => {
    const shared = registry.match({
      kind: 'usb',
      vendorId: 0x0483,
      productId: 0x5740,
      classCodes: [7],
    })
    expect(shared[0]).toMatchObject({ driver: { id: 'phomemo-m220' }, confidence: 'family' })
    const m02 = registry.match({
      kind: 'usb',
      vendorId: 0x0493,
      productId: 0xb002,
      classCodes: [2, 10, 7],
    })
    expect(m02[0]).toMatchObject({ driver: { id: 'phomemo-m02' }, confidence: 'model' })
    expect(registry.match({ kind: 'usb', vendorId: 1, productId: 2, classCodes: [3] })).toEqual([])
  })

  const usbModels = (model: string, vendorId = 0x0483) =>
    registry
      .match({ kind: 'usb', vendorId, productId: 0x5740, classCodes: [7], model })
      .filter(({ confidence }) => confidence === 'model')
      .map(({ driver }) => driver.id)

  test('USB: the reported model decides, but only among drivers for that device', () => {
    expect(usbModels('M220')).toEqual(['phomemo-m220'])
    expect(usbModels('m110s')).toEqual(['phomemo-m110'])
    expect(usbModels('M2200')).toEqual([])
    expect(usbModels('M220', 0x1234)).toEqual([])
  })

  test('chooser options', () => {
    const options = registry.bluetoothRequestOptions()
    expect('filters' in options && options.filters).toContainEqual({ namePrefix: 'M220' })
    expect('filters' in options && options.filters).toContainEqual({ namePrefix: 'Q' })
    expect(options.optionalServices).toContain('0000ff00-0000-1000-8000-00805f9b34fb')
    expect(registry.bluetoothRequestOptions({ acceptAll: true })).toMatchObject({
      acceptAllDevices: true,
    })
    expect(registry.usbRequestOptions().filters).toEqual([
      { vendorId: 0x0483, productId: 0x5740 },
      { vendorId: 0x0493, productId: 0x8760 },
      { vendorId: 0x0493, productId: 0xb002 },
      { classCode: 7 },
    ])
  })

  test('rejects duplicate ids; nothing claims to be tested on hardware', () => {
    expect(() => registry.register(virtualPrinter)).toThrow('Duplicate driver id')
    expect(registry.list().some((driver) => driver.verification === 'hardware-tested')).toBe(false)
  })
})
