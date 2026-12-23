import { describe, expect, test } from 'bun:test'
import { createLabelDefinition, parseLength } from '@/lib/label'
import { toLoadedRoll, withShape } from './printer-roll'
import {
  formatMarginLimits,
  formatSideLimits,
  getDraftErrors,
  isSameSize,
  parseLengthValue,
  toDraft,
  toLabelDefinition,
  toLengthValue,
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
    expect(errorsFor('50', '15')).toEqual({ safeMargin: 'range' })
    expect(errorsFor('50', '-1')).toEqual({ safeMargin: 'range' })
    expect(errorsFor('50', 'x')).toEqual({ safeMargin: 'number' })
    expect(errorsFor('50', '0')).toEqual({})
  })

  test('the limits it names are accepted', () => {
    for (const units of ['mm', 'in'] as const) {
      const { min, max } = formatSideLimits(units)
      expect(parseLength(min, units)).toBeGreaterThanOrEqual(3)
      expect(parseLength(max, units)).toBeLessThanOrEqual(500)
    }
  })

  test('the largest margin it names is accepted, a bit more is not', () => {
    for (const units of ['mm', 'in'] as const) {
      for (const label of [
        rect,
        tape,
        createLabelDefinition({ ...rect, width: 300, height: 300 }),
      ]) {
        const draft = toDraft(label, units)
        const { max } = formatMarginLimits(label.shape, draft, units)
        const withMargin = (mm: number) => ({ ...draft, safeMargin: toLengthValue(mm, units) })
        const limit = parseLength(max, units) ?? 0
        expect(getDraftErrors(label.shape, withMargin(limit))).toEqual({})
        expect(getDraftErrors(label.shape, withMargin(limit + 0.3))).toEqual({
          safeMargin: 'range',
        })
      }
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
    isShapeCertain: true,
  })
  const roundRoll = { shape: 'round', widthMm: 50, heightMm: 50, mediaType: 'gap' } as const
  expect(toLoadedRoll(roundRoll)).toEqual({
    shape: 'round',
    width: 50,
    height: 50,
    mediaType: 'gap',
    isShapeCertain: true,
  })
})

test('reading a roll of unknown shape keeps the selected one', () => {
  const size = { shape: 'rect', widthMm: 40, heightMm: 40, mediaType: 'gap' } as const
  const guessed = toLoadedRoll({ ...size, isShapeCertain: false })
  expect(withShape(guessed, 'round').shape).toBe('round')
  expect(withShape(guessed, 'rect').shape).toBe('rect')
  // Equal sides cannot be a tape.
  expect(withShape(guessed, 'tape').shape).toBe('rect')
  expect(withShape(toLoadedRoll(size), 'round').shape).toBe('rect')
})
