import { describe, expect, test } from 'bun:test'
import { matchesSearch } from '../text'
import {
  createDocument,
  createElement,
  createLabelFile,
  DocumentError,
  type DocumentErrorCode,
  fitsRoll,
  formatDimensions,
  formatLength,
  LIMITS,
  migrateDocument,
  mmToDots,
  parseDocumentJson,
  parseLength,
  parseMetkaFile,
  resolveText,
} from '.'

const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [createElement('text')])
const codeOf = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return error instanceof DocumentError ? error.code : error
  }
  return null
}

const error = (code: DocumentErrorCode) => ({ kind: 'error' as const, code })

describe('untrusted documents', () => {
  test('valid ones survive, unknown properties are dropped', () => {
    expect(migrateDocument({ ...document, extra: 1 })).toEqual(document)
    expect(parseDocumentJson(JSON.stringify(document))).toEqual(document)
  })

  test('broken ones are refused', () => {
    const first = document.elements[0]
    const cases: unknown[] = [
      null,
      [],
      'text',
      {},
      { ...document, schemaVersion: 0 },
      { ...document, label: { ...document.label, width: Number.NaN } },
      { ...document, label: { ...document.label, width: 1e9 } },
      { ...document, elements: [{ ...first, type: 'script' }] },
      { ...document, elements: [first, first] },
      {
        ...document,
        elements: Array.from({ length: LIMITS.elements + 1 }, () => createElement('line')),
      },
      { ...document, elements: [createElement('image', { src: 'https://example.com/a.png' })] },
      {
        ...document,
        elements: [createElement('image', { src: 'data:image/svg+xml;base64,AAAA' })],
      },
    ]
    for (const value of cases) expect(codeOf(() => migrateDocument(value))).toBe('invalid')
    expect(codeOf(() => migrateDocument({ ...document, schemaVersion: 99 }))).toBe('newer-version')
    expect(codeOf(() => parseDocumentJson(' '.repeat(LIMITS.documentLength + 1)))).toBe('too-large')
  })

  test('files', () => {
    const file = createLabelFile('Jar', document)
    expect(parseMetkaFile(JSON.stringify(file))).toEqual({ kind: 'label', file })
    expect(parseMetkaFile('{')).toEqual(error('invalid'))
    expect(parseMetkaFile('{"format":"other","version":1}')).toEqual(error('invalid'))
    expect(parseMetkaFile(JSON.stringify({ ...file, version: 2 }))).toEqual(error('newer-version'))
    expect(
      parseMetkaFile(JSON.stringify({ ...file, document: { ...document, schemaVersion: 2 } })),
    ).toEqual(error('newer-version'))
  })
})

test('lengths', () => {
  expect(formatLength(2.84, 'mm')).toBe('2.8 mm')
  expect(formatLength(50, 'in')).toBe('1.97 in')
  expect(formatLength(2.8, 'mm', 'pl')).toBe('2,8 mm')
  expect(parseLength('2,8', 'mm')).toBe(2.8)
  expect(parseLength('1/2"', 'mm')).toBe(12.7)
  expect(parseLength('2', 'in')).toBe(50.8)
  expect(parseLength('5 cm', 'in')).toBe(50)
  expect(parseLength('abc', 'mm')).toBeNull()
  expect(parseLength('1/0', 'mm')).toBeNull()
  expect(mmToDots(50, 203)).toBe(400)
})

test('sizes', () => {
  expect(formatDimensions({ shape: 'round', width: 40, height: 40 }, 'mm')).toBe('⌀ 40 mm')
  expect(formatDimensions({ shape: 'rect', width: 50, height: 30 }, 'in')).toBe('1.97 × 1.18 in')
  const roll = { shape: 'rect', width: 50, height: 30 } as const
  expect(fitsRoll({ shape: 'rect', width: 50.8, height: 30 }, roll)).toBe(true)
  expect(fitsRoll({ shape: 'rect', width: 40, height: 30 }, roll)).toBe(false)
  expect(fitsRoll({ shape: 'round', width: 50, height: 50 }, roll)).toBe(false)
})

test('dates and serial numbers', () => {
  const now = new Date(2026, 11, 20, 23, 30)
  const date = (overrides: Parameters<typeof createElement<'date'>>[1]) =>
    resolveText(createElement('date', overrides), { now })
  expect(date({ prefix: 'Opened ' })).toBe('Opened 20 Dec 2026')
  expect(date({ locale: 'pl', offsetDays: 14 })).toBe('3 sty 2027')
  expect(date({ date: '2026-02-28', offsetDays: 1, format: 'dd.mm.yyyy' })).toBe('01.03.2026')
  const serial = createElement('serial', { prefix: 'A-', start: 9, step: 2, digits: 3 })
  expect(resolveText(serial)).toBe('A-009')
  expect(resolveText(serial, { copyIndex: 1 })).toBe('A-011')
})

test('search ignores case and diacritics', () => {
  expect(matchesSearch('Żółta Łódź', 'lodz zolta')).toBe(true)
  expect(matchesSearch('Pantry jar', 'jars')).toBe(false)
})
