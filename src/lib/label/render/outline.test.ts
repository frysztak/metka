import { expect, test } from 'bun:test'
import { type FontId, fontIds } from '../schema'
import { fakeMeasurer } from '../testing'
import { getFont } from './fonts'
import { createOutliner } from './outline'
import type { TextItem } from './scene'

/** The same files as in `outline-fonts.ts`, which only Vite can load. */
const getFiles = (id: FontId) => {
  const name = id === 'source-serif' ? 'source-serif-4' : id
  const [scope, weight] = getFont(id).hasWeights
    ? ['@fontsource-variable', 'wght']
    : ['@fontsource', '400']
  return ['latin', 'latin-ext'].map((subset) =>
    import.meta.resolve(`${scope}/${name}/files/${name}-${subset}-${weight}-normal.woff2`),
  )
}

const item = (text: string, changes: Partial<TextItem> = {}): TextItem => ({
  kind: 'text',
  text,
  x: 0,
  baseline: 0,
  size: 1,
  font: 'geist',
  weight: 400,
  letterSpacing: 0,
  color: 'black',
  ...changes,
})
const outline = async (text: string, changes: Partial<TextItem> = {}) => {
  const target = item(text, changes)
  return (await createOutliner([target], { [target.font]: getFiles(target.font) }, fakeMeasurer))(
    target,
  )
}

test('every font has shapes for Polish letters', async () => {
  const outlines = await Promise.all(
    fontIds.map((font) => outline('Zażółć gęślą jaźń', { font, weight: 700 })),
  )
  for (const { path, rest } of outlines) {
    expect(rest).toEqual([])
    expect(path.length).toBeGreaterThan(1000)
    expect(path).not.toMatch(/NaN|undefined/)
  }
})

test('only the characters without a shape stay text', async () => {
  const [plain, mixed] = await Promise.all([outline('Rice '), outline('Rice 😀שלום ok')])
  expect(mixed.rest.map(({ text }) => text).join('')).toBe('😀שלום')
  // What comes before is drawn as without them, what comes after as well.
  expect(mixed.path.startsWith(plain.path)).toBe(true)
  expect(mixed.path.length).toBeGreaterThan(plain.path.length)
  expect(mixed.rest[0]?.x).toBeGreaterThan(1)
})

test('weight and letter spacing change the shapes', async () => {
  const [normal, bold, spaced] = await Promise.all([
    outline('Rice'),
    outline('Rice', { weight: 700 }),
    outline('Rice', { letterSpacing: 0.2 }),
  ])
  expect(new Set([normal.path, bold.path, spaced.path]).size).toBe(3)
})
