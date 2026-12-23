import { describe, expect, test } from 'bun:test'
import { filterTemplates } from '@/features/templates/filter-templates'
import { filterByFolder, parseHomeSearch } from './folder-filter'
import { sortLabels } from './label-sort'
import { formatRelativeDay } from './relative-date'

describe('formatRelativeDay', () => {
  const now = new Date(2026, 11, 23, 0, 30).getTime()
  const format = (month: number, day: number, locale = 'en', year = 2026) =>
    formatRelativeDay(new Date(year, month - 1, day, 23, 50).getTime(), now, locale)

  test('counts calendar days, not hours', () => {
    expect(format(12, 23)).toBe('today')
    expect(format(12, 22)).toBe('yesterday')
    expect(format(12, 20)).toBe('3 days ago')
  })
  test('gets coarser with time', () => {
    expect(format(12, 15)).toBe('last week')
    expect(format(12, 1)).toBe('3 weeks ago')
    expect(format(10, 1)).toBe('2 months ago')
    expect(format(12, 1, 'en', 2024)).toBe('2 years ago')
  })
  test('speaks Polish', () => {
    expect(format(12, 23, 'pl')).toBe('dzisiaj')
    expect(format(12, 20, 'pl')).toBe('3 dni temu')
    expect(format(12, 15, 'pl')).toBe('w zeszłym tygodniu')
  })
  test('never lies in the future', () => {
    expect(format(12, 25)).toBe('today')
  })
  test('survives timestamps that are not dates', () => {
    for (const timestamp of [9e15, -9e15, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatRelativeDay(timestamp, now, 'en')).toBeNull()
    }
  })
})

test('labels are sorted the Polish way', () => {
  const names = ['zebra', 'Łyżka', 'lampa', 'Box 10', 'Box 9', 'mak']
  const sorted = sortLabels(
    names.map((name) => ({ name })),
    'name',
    'pl',
  )
  expect(sorted.map((label) => label.name)).toEqual([
    'Box 9',
    'Box 10',
    'lampa',
    'Łyżka',
    'mak',
    'zebra',
  ])
})

test('folder filter', () => {
  const labels = [{ folderId: 'a' }, { folderId: null }]
  expect(filterByFolder(labels, 'a')).toEqual([{ folderId: 'a' }])
  expect(filterByFolder(labels, 'none')).toEqual([{ folderId: null }])
  expect(filterByFolder(labels, 'all')).toHaveLength(2)
  expect(parseHomeSearch({ folder: 12 })).toEqual({ folder: '12' })
  expect(parseHomeSearch({ folder: ['x'] })).toEqual({})
})

const findIds = (...args: Parameters<typeof filterTemplates>) =>
  filterTemplates(...args).map((template) => template.id)

test('templates are filtered by category, words and roll together', () => {
  expect(findIds({})).toHaveLength(16)
  expect(findIds({ category: 'cables' })).toEqual(['cable-flag', 'cable-tag'])
  expect(findIds({ search: ' FREEZER ' })).toEqual(['freezer-bag'])
  const roll = {
    shape: 'rect',
    width: 40,
    height: 30,
    mediaType: 'gap',
    isShapeCertain: true,
  } as const
  expect(findIds({ category: 'kitchen', roll })).toEqual(['freezer-bag'])
  expect(findIds({ roll: { ...roll, shape: 'round' } })).toEqual([])
})

test('a roll of unknown shape does not rule out templates because of their shape', () => {
  const guessed = {
    shape: 'rect',
    width: 40,
    height: 40,
    mediaType: 'gap',
    isShapeCertain: false,
  } as const
  const round = findIds({ roll: { ...guessed, shape: 'round', isShapeCertain: true } })
  expect(round).toContain('spice-lid')
  expect(findIds({ roll: { ...guessed, isShapeCertain: true } })).not.toContain('spice-lid')
  expect(findIds({ roll: guessed })).toEqual(expect.arrayContaining(round))
  expect(findIds({ roll: { ...guessed, shape: 'round' } })).toEqual(findIds({ roll: guessed }))
  // The size still counts.
  expect(findIds({ roll: { ...guessed, width: 50, height: 50 } })).toEqual([])
})
