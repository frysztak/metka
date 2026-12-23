import { describe, expect, test } from 'bun:test'
import { createDocument, createElement, createLabelDefinition } from '@/lib/label'
import { phomemoD30, phomemoM220 } from '@/lib/printing'
import {
  fitToRoll,
  getLoadedRoll,
  getPrintSize,
  getRollPresets,
  matchesRoll,
  type Roll,
} from './rolls'
import { buildPrintDocument } from './system-print'

const roll = (width: number, height: number, changes: Partial<Roll> = {}): Roll => ({
  shape: 'rect',
  width,
  height,
  mediaType: 'gap',
  ...changes,
})
const chosen = (value: Roll | null) => ({ roll: value, isDetected: false })
const label = (width: number, height: number) =>
  createLabelDefinition({ shape: 'rect', width, height })
const tape = createLabelDefinition({ shape: 'tape', width: 40, height: 12 })

describe('loaded roll', () => {
  test('is only detected if the printer reports it', () => {
    expect(getLoadedRoll(roll(50, 30), {})).toEqual({ roll: roll(50, 30), isDetected: false })
    expect(getLoadedRoll(null, { loadedLabel: { widthMm: 40, heightMm: 30 } })).toEqual({
      roll: roll(40, 30),
      isDetected: true,
    })
    const round = roll(40, 40, { shape: 'round' })
    expect(getLoadedRoll(round, { loadedLabel: { widthMm: 40, heightMm: 40 } }).roll).toBe(round)
  })

  test('matches', () => {
    expect(matchesRoll(label(50, 30), chosen(null))).toBe(true)
    expect(matchesRoll(label(50, 30), chosen(roll(50, 30)))).toBe(true)
    expect(matchesRoll(label(50, 30), chosen(roll(40, 30)))).toBe(false)
    // Continuous media: only the width counts.
    expect(matchesRoll(label(50, 30), chosen(roll(50, 80, { mediaType: 'continuous' })))).toBe(true)
    expect(
      matchesRoll(label(50, 30), chosen(roll(40, 50, { shape: 'tape', mediaType: 'continuous' }))),
    ).toBe(true)
    expect(
      matchesRoll(tape, chosen(roll(99, 12, { shape: 'tape', mediaType: 'continuous' }))),
    ).toBe(true)
    const round = createLabelDefinition({ shape: 'round', width: 40, height: 40 })
    expect(matchesRoll(round, chosen(roll(40, 40)))).toBe(false)
    expect(matchesRoll(round, { roll: roll(40, 40), isDetected: true })).toBe(true)
  })
})

test('size across the print head', () => {
  expect(getPrintSize(label(50, 30))).toEqual({ acrossMm: 50, alongMm: 30 })
  // Laid out upright on landscape media: turned back for printing.
  expect(getPrintSize({ ...label(50, 30), orientation: 'portrait' })).toEqual({
    acrossMm: 50,
    alongMm: 30,
  })
  expect(getPrintSize(tape)).toEqual({ acrossMm: 12, alongMm: 40 })
  expect(getPrintSize(tape, 90)).toEqual({ acrossMm: 12, alongMm: 40 })
  expect(getPrintSize(label(40, 12), 90)).toEqual({ acrossMm: 12, alongMm: 40 })
})

test('fitting a label to a roll scales its content', () => {
  const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [
    createElement('qr', { x: 10, y: 5, width: 20, height: 20 }),
  ])
  const fitted = fitToRoll(document, roll(25, 15))
  expect(fitted.label).toMatchObject({ width: 25, height: 15 })
  expect(fitted.elements[0]).toMatchObject({ width: 10, height: 10 })
  const onTape = fitToRoll(document, roll(40, 15, { shape: 'tape', mediaType: 'continuous' }))
  expect(onTape.label).toMatchObject({ shape: 'tape', width: 25, height: 15, autoLength: false })
})

const ids = (driver: typeof phomemoM220) => getRollPresets(driver.capabilities).map(({ id }) => id)

test('presets are limited to what the printer takes', () => {
  expect(ids(phomemoM220).slice(0, 3)).toEqual(['50x30', '40x30', 'round-40'])
  expect(ids(phomemoM220)).not.toContain('100x150')
  expect(ids(phomemoD30)).toContain('tape-12')
  expect(ids(phomemoD30)).toContain('40x12')
  expect(ids(phomemoD30)).not.toContain('50x30')
})

test('system print document has one page per copy', () => {
  const page = { src: 'blob:a', widthMm: 50, heightMm: 30 }
  const html = buildPrintDocument([page, page, page])
  expect(html).toContain('@page{size:50mm 30mm;margin:0}')
  expect(html.match(/<img/g)).toHaveLength(3)
})
