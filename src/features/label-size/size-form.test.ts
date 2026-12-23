import { describe, expect, test } from 'bun:test'
import { createLabelDefinition, parseLength } from '@/lib/label'
import { toLoadedRoll } from './printer-roll'
import {
  formatSideLimits,
  getDraftErrors,
  isSameSize,
  parseLengthValue,
  toDraft,
  toLabelDefinition,
} from './size-form'

const rect = createLabelDefinition({ shape: 'rect', width: 50, height: 30 })
const tape = createLabelDefinition({ shape: 'tape', width: 52, height: 12 })

const errorsFor = (width: string, safeMargin: string) =>
  getDraftErrors('rect', {
    ...toDraft(rect, 'mm'),
    width: parseLengthValue(width, 'mm'),
    safeMargin: parseLengthValue(safeMargin, 'mm'),
  })

describe('label size form', () => {
  test('an unchanged label survives the round trip, also in inches', () => {
    const custom = { ...rect, orientation: 'portrait', cornerRadius: 3, safeMargin: 1.3 } as const
    for (const units of ['mm', 'in'] as const) {
      expect(toLabelDefinition('rect', toDraft(custom, units), custom)).toEqual(custom)
      expect(toLabelDefinition('tape', toDraft(tape, units), tape)).toEqual(tape)
    }
  })

  test('editing one length keeps the others exact', () => {
    const draft = { ...toDraft(rect, 'in'), width: parseLengthValue('2,5', 'in') }
    expect(toLabelDefinition('rect', draft, rect)).toEqual({ ...rect, width: 63.5 })
  })

  test('orientation starts over when the longer side changes', () => {
    const draft = { ...toDraft(rect, 'mm'), height: parseLengthValue('80', 'mm') }
    expect(toLabelDefinition('rect', draft, rect)?.orientation).toBe('portrait')
  })

  test('an empty length means automatic, for tapes only', () => {
    const empty = parseLengthValue('', 'mm')
    expect(toLabelDefinition('tape', { ...toDraft(tape, 'mm'), width: empty })).toMatchObject({
      width: 40,
      autoLength: true,
    })
    expect(
      toLabelDefinition('tape', { ...toDraft(tape, 'mm'), width: parseLengthValue('70', 'mm') }),
    ).toMatchObject({ width: 70, autoLength: false })
    expect(getDraftErrors('rect', { ...toDraft(rect, 'mm'), width: empty })).toEqual({
      width: 'number',
    })
  })

  test('round labels only have a diameter', () => {
    const draft = { ...toDraft(rect, 'mm'), height: parseLengthValue('nonsense', 'mm') }
    expect(toLabelDefinition('round', draft)).toMatchObject({ width: 50, height: 50 })
  })

  test('reports what is wrong', () => {
    expect(errorsFor('2.9', '1')).toEqual({ width: 'range' })
    expect(errorsFor('501', '1')).toEqual({ width: 'range' })
    expect(errorsFor('50', '15')).toEqual({ safeMargin: 'margin' })
    expect(errorsFor('50', '-1')).toEqual({ safeMargin: 'number' })
    expect(errorsFor('50', '0')).toEqual({})
  })

  test('the limits it names are accepted', () => {
    for (const units of ['mm', 'in'] as const) {
      const { min, max } = formatSideLimits(units)
      expect(parseLength(min, units)).toBeGreaterThanOrEqual(3)
      expect(parseLength(max, units)).toBeLessThanOrEqual(500)
    }
  })

  test('the current length of an automatic tape does not make another size', () => {
    expect(isSameSize(tape, { ...tape, width: 99 })).toBe(true)
    expect(isSameSize(rect, { ...rect, width: 99 })).toBe(false)
    expect(isSameSize(rect, { ...rect, mediaType: 'continuous' })).toBe(false)
  })
})

test('a label for a tape does not take its length from the roll', () => {
  const tapeRoll = { shape: 'tape', widthMm: 999, heightMm: 12, mediaType: 'continuous' } as const
  expect(toLoadedRoll(tapeRoll)).toEqual({
    shape: 'tape',
    width: 40,
    height: 12,
    mediaType: 'continuous',
  })
  const roundRoll = { shape: 'round', widthMm: 50, heightMm: 50, mediaType: 'gap' } as const
  expect(toLoadedRoll(roundRoll)).toEqual({
    shape: 'round',
    width: 50,
    height: 50,
    mediaType: 'gap',
  })
})
