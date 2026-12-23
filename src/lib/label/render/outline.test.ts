import { expect, test } from 'bun:test'
import { type FontId, fontIds } from '../schema'
import { fakeMeasurer } from '../testing'
import { createOutliner } from './outline'
import type { TextItem } from './scene'

const packages: Record<FontId, string> = {
  geist: 'geist',
  'geist-mono': 'geist-mono',
  'source-serif': 'source-serif-4',
  'roboto-condensed': 'roboto-condensed',
  nunito: 'nunito',
  caveat: 'caveat',
}
/** The same files as in `outline-fonts.ts`, which only Vite can load. */
const getFiles = (font: FontId) =>
  ['latin', 'latin-ext'].map((subset) => {
    const name = packages[font]
    return import.meta.resolve(
      `@fontsource-variable/${name}/files/${name}-${subset}-wght-normal.woff2`,
    )
  })
const files: Record<FontId, readonly string[]> = {
  geist: getFiles('geist'),
  'geist-mono': getFiles('geist-mono'),
  'source-serif': getFiles('source-serif'),
  'roboto-condensed': getFiles('roboto-condensed'),
  nunito: getFiles('nunito'),
  caveat: getFiles('caveat'),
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
  return (await createOutliner([target], files, fakeMeasurer))(target)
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
