import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createDocument, createElement, type LabelDocument } from '..'
import { areImagesLoaded, ensureImagesLoaded, retainImages } from './images'

const original = globalThis.createImageBitmap

beforeAll(() => {
  globalThis.createImageBitmap = () =>
    Promise.resolve({ width: 1, height: 1, close: () => undefined })
})
afterAll(() => {
  globalThis.createImageBitmap = original
})

const pictures = (name: string, count: number): LabelDocument =>
  createDocument(
    { shape: 'rect', width: 50, height: 30 },
    Array.from({ length: count }, (_, index) =>
      createElement('image', { src: `data:image/png;base64,${btoa(`${name} ${index}`)}` }),
    ),
  )

test('a label with more pictures than are normally kept gets all of them', async () => {
  const document = pictures('many', 70)
  await ensureImagesLoaded(document)
  expect(areImagesLoaded(document)).toBe(true)
})

test('labels loading at the same time do not take pictures from each other', async () => {
  const labels = Array.from({ length: 5 }, (_, index) => pictures(`label ${index}`, 20))
  const releases = labels.map(retainImages)
  await Promise.all(labels.map(ensureImagesLoaded))
  expect(labels.map(areImagesLoaded)).toEqual([true, true, true, true, true])
  for (const release of releases) release()
})

test('pictures are kept while in use and make room afterwards', async () => {
  const shown = pictures('shown', 3)
  const release = retainImages(shown)
  await ensureImagesLoaded(shown)
  await ensureImagesLoaded(pictures('others', 80))
  expect(areImagesLoaded(shown)).toBe(true)
  release()
  release()
  await ensureImagesLoaded(pictures('more', 80))
  expect(areImagesLoaded(shown)).toBe(false)
})
