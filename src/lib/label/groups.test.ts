import { describe, expect, test } from 'bun:test'
import {
  alignElements,
  canGroup,
  copyElements,
  createDocument,
  createElement,
  duplicateElements,
  expandGroups,
  getElement,
  getGroupMembers,
  getUnionBounds,
  getUnits,
  groupElements,
  isWholeGroup,
  type LabelDocument,
  type LabelElement,
  migrateDocument,
  patchElements,
  pickElement,
  removeElements,
  rotateElements,
  rotateElementsBy,
  setLabel,
  togglePicked,
  ungroupElements,
} from '.'

const box = (id: string, x: number, y: number, width = 10, height = 5): LabelElement =>
  createElement('shape', { id, x, y, width, height })
/** `a` and `b` are grouped, `c` lies between them in the stacking order. */
const plain = createDocument({ shape: 'rect', width: 50, height: 30 }, [
  box('a', 5, 5),
  box('c', 30, 20),
  box('b', 20, 12, 6, 6),
])
const grouped = groupElements(plain, ['a', 'b'])
const place = (document: LabelDocument, id: string) => {
  const element = getElement(document, id)
  return element && { x: element.x, y: element.y, rotation: element.rotation }
}
const boundsOf = (document: LabelDocument, ...ids: string[]) =>
  getUnionBounds(document.elements.filter((element) => ids.includes(element.id)))

describe('grouping', () => {
  test('changes neither the order nor the look, and can be undone', () => {
    expect(getGroupMembers(grouped, 'a')).toEqual(['a', 'b'])
    expect(getGroupMembers(grouped, 'c')).toEqual(['c'])
    expect(grouped.elements.map(({ id }) => id)).toEqual(['a', 'c', 'b'])
    expect(ungroupElements(grouped, ['b'])).toEqual(plain)
    expect(migrateDocument(JSON.parse(JSON.stringify(grouped)))).toEqual(grouped)
  })

  test('needs two elements that are not in the same group already', () => {
    expect(canGroup(plain, [])).toBe(false)
    expect(canGroup(plain, ['a'])).toBe(false)
    expect(canGroup(grouped, ['a', 'b'])).toBe(false)
    expect(groupElements(grouped, ['a', 'b'])).toBe(grouped)
    const all = groupElements(grouped, ['a', 'b', 'c'])
    expect(isWholeGroup(all, ['c', 'b', 'a'])).toBe(true)
    expect(isWholeGroup(all, ['a', 'b'])).toBe(false)
  })

  test('what is left of a group with one element is not a group', () => {
    const rest = removeElements(grouped, 'b')
    expect(isWholeGroup(rest, ['a'])).toBe(false)
    expect(pickElement(rest, [], 'a')).toEqual(['a'])
    expect(canGroup(rest, ['a', 'c'])).toBe(true)
  })

  test('older documents have no groups', () => {
    const elements = plain.elements.map((element) =>
      Object.fromEntries(Object.entries(element).filter(([key]) => key !== 'groupId')),
    )
    expect(migrateDocument({ ...plain, elements, schemaVersion: 2 })).toEqual(plain)
    expect(() => migrateDocument({ ...plain, elements: 1, schemaVersion: 2 })).toThrow()
    expect(() => migrateDocument({ ...plain, elements: [null], schemaVersion: 2 })).toThrow()
  })
})

describe('selecting', () => {
  test('a click selects the group, the next one the element in it', () => {
    expect(pickElement(grouped, [], 'a')).toEqual(['b', 'a'])
    expect(pickElement(grouped, ['c'], 'a')).toEqual(['b', 'a'])
    expect(pickElement(grouped, ['a', 'b'], 'a')).toEqual(['a'])
    expect(pickElement(grouped, ['a'], 'b')).toEqual(['b'])
    expect(pickElement(grouped, ['a'], 'c')).toEqual(['c'])
  })

  test('adding and removing works with whole groups, and with elements inside one', () => {
    expect(togglePicked(grouped, ['c'], 'a')).toEqual(['c', 'b', 'a'])
    expect(togglePicked(grouped, ['c', 'b', 'a'], 'b')).toEqual(['c'])
    expect(togglePicked(grouped, ['a', 'b'], 'a')).toEqual([])
    expect(togglePicked(grouped, ['a'], 'b')).toEqual(['a', 'b'])
    expect(expandGroups(grouped, ['c', 'a'])).toEqual(['b', 'c', 'a'])
  })
})

describe('arranging', () => {
  test('a group is one unit, a part of it is not', () => {
    const sizes = (...ids: string[]) => getUnits(grouped, ids).map((unit) => unit.length)
    expect(sizes('a', 'b', 'c')).toEqual([2, 1])
    const three = groupElements(grouped, ['a', 'b', 'c'])
    expect(getUnits(three, ['a', 'b'])).toHaveLength(2)
  })

  test('aligning keeps the places within a group', () => {
    const aligned = alignElements(grouped, ['a', 'b'], 'center')
    const bounds = boundsOf(aligned, 'a', 'b')
    expect(bounds && bounds.x + bounds.width / 2).toBeCloseTo(25)
    expect((place(aligned, 'b')?.x ?? 0) - (place(aligned, 'a')?.x ?? 0)).toBe(15)
    // Without the group both are centred.
    expect(place(alignElements(plain, ['a', 'b'], 'center'), 'a')?.x).toBe(20)
  })

  test('turning goes around the middle of the group', () => {
    const before = boundsOf(grouped, 'a', 'b')
    const turned = rotateElementsBy(grouped, ['a', 'b'], 90)
    const after = boundsOf(turned, 'a', 'b')
    expect(after?.width).toBeCloseTo(before?.height ?? 0)
    expect(after && after.x + after.width / 2).toBeCloseTo((before?.x ?? 0) + 21 / 2)
    expect(place(turned, 'c')).toEqual(place(grouped, 'c'))
    let document = turned
    for (let i = 0; i < 3; i++) document = rotateElementsBy(document, ['a', 'b'], 90)
    expect(document).toEqual(grouped)
  })

  test('turning by any angle and back restores every place', () => {
    let document = grouped
    for (const degrees of [33, 145, 270, 0]) {
      document = rotateElements(document, ['a', 'b'], degrees)
      expect(place(document, 'a')?.rotation).toBe(degrees)
    }
    for (const id of ['a', 'b']) {
      expect(place(document, id)?.x).toBeCloseTo(place(grouped, id)?.x ?? 0, 1)
      expect(place(document, id)?.y).toBeCloseTo(place(grouped, id)?.y ?? 0, 1)
    }
  })

  test('locked elements stay where they are', () => {
    const locked = patchElements(grouped, 'a', { locked: true })
    const turned = alignElements(rotateElementsBy(locked, ['a', 'b'], 90), ['a', 'b'], 'right')
    expect(getElement(turned, 'a')).toEqual(getElement(locked, 'a'))
    expect(place(turned, 'b')).toMatchObject({ rotation: 90, x: 42 })
  })

  test('a smaller label moves a group as one', () => {
    const small = setLabel(grouped, { width: 12, height: 10 })
    const [a, b] = [place(small, 'a'), place(small, 'b')]
    expect((b?.x ?? 0) - (a?.x ?? 0)).toBe(15)
    expect((b?.y ?? 0) - (a?.y ?? 0)).toBe(7)
  })
})

test('copies of a group are a group of their own', () => {
  const { document, newIds } = duplicateElements(grouped, ['a', 'b', 'c'])
  const [a = '', c = '', b = ''] = newIds
  expect(getGroupMembers(document, a)).toEqual([a, b])
  expect(getGroupMembers(document, c)).toEqual([c])
  expect(getGroupMembers(document, 'a')).toEqual(['a', 'b'])
  // A copy of a single element does not join the group.
  const [copy] = copyElements(grouped.elements.slice(0, 1))
  expect(copy?.groupId).not.toBe(getElement(grouped, 'a')?.groupId)
})
