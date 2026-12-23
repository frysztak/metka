import { expect, test } from 'bun:test'
import en from '../../../messages/en.json'
import pl from '../../../messages/pl.json'
import { getBounds, getCanvasSize, migrateDocument } from '.'
import { getTemplatesForRoll, labelTemplates, templateCategories } from './templates'

test('templates are valid and stay inside the label', () => {
  for (const { id, getDocument } of labelTemplates) {
    const document = getDocument()
    expect(migrateDocument(document)).toEqual(document)
    expect(getDocument()).toBe(document)
    const canvas = getCanvasSize(document.label)
    for (const element of document.elements) {
      if (element.type === 'shape') continue
      const bounds = getBounds(element)
      const isInside =
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= canvas.width &&
        bounds.y + bounds.height <= canvas.height
      expect(`${id} ${element.type} ${isInside}`).toBe(`${id} ${element.type} true`)
    }
  }
})

test('every category has templates', () => {
  const used = new Set(labelTemplates.map((template) => template.category))
  expect([...used].toSorted()).toEqual([...templateCategories].toSorted())
  const roll = { shape: 'round', width: 40, height: 40 } as const
  expect(getTemplatesForRoll(roll).map((template) => template.id)).toEqual([
    'spice-lid',
    'sale-dot',
  ])
})

test('both languages have the same messages', () => {
  expect(Object.keys(pl)).toEqual(Object.keys(en))
})
