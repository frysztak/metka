import { expect, test } from 'bun:test'
import {
  createDocument,
  createElement,
  getElement,
  type LabelDocument,
  patchElements,
  pointsToMm,
} from '@/lib/label'
import { fakeMeasurer } from '@/lib/label/testing'
import { followTextHeight } from './text-box'

const line = 1.2 * pointsToMm(10)
// Eight characters per line.
const text = createElement('text', {
  id: 'a',
  y: 5,
  width: pointsToMm(10) * 4,
  height: line,
  fontSize: 10,
  fit: 'wrap',
  content: 'one two',
})
const document = createDocument({ shape: 'rect', width: 50, height: 30 }, [text])
const heightAfter = (before: LabelDocument, content: string) =>
  getElement(
    followTextHeight(before, patchElements(before, 'a', { content }), ['a'], fakeMeasurer),
    'a',
  )?.height

test('a box as high as its text grows and shrinks with it', () => {
  expect(heightAfter(document, 'one two three')).toBeCloseTo(2 * line, 2)
  const two = patchElements(document, 'a', { content: 'one two three', height: 2 * line })
  expect(heightAfter(two, 'one')).toBeCloseTo(line, 2)
})

test('a box made higher on purpose only grows when needed', () => {
  const high = patchElements(document, 'a', { height: 2.5 * line })
  expect(heightAfter(high, 'one')).toBeCloseTo(2.5 * line, 2)
  expect(heightAfter(high, 'one two three four five six')).toBeGreaterThan(2.5 * line)
})
