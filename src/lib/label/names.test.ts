import { expect, test } from 'bun:test'
import { matchesSearch } from '@/lib/text'
import { createElement } from './document'
import { getIconSearchText } from './icon-names'
import { type IconId, iconCatalogue } from './icons'
import { getLayerName } from './names'

const find = (query: string): IconId[] =>
  iconCatalogue.filter(({ id }) => matchesSearch(getIconSearchText(id), query)).map(({ id }) => id)

test('icons are found in both languages, without diacritics too', () => {
  expect(find('śmieci')).toContain('trash-2')
  expect(find('smieci')).toContain('trash-2')
  expect(find('lodowka')).toEqual(['refrigerator'])
  expect(find('fridge')).toEqual(['refrigerator'])
  expect(find('gluten free')).toContain('wheat-off')
})

test('codes are told apart by their kind and content', () => {
  expect(getLayerName(createElement('barcode', { symbology: 'ean13', value: '123' }))).toBe(
    'EAN-13 · 123',
  )
  const long = createElement('qr', { value: 'https://example.com/a/very/long/address' })
  expect(getLayerName(long)).toMatch(/ · https:.{24}…$/)
  expect(getLayerName({ ...long, name: 'Shop' })).toBe('Shop')
})
