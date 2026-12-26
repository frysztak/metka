import { describe, expect, test } from 'bun:test'
import { matchShortcut, shortcutColumns, shortcutIds, shortcuts } from './shortcuts'

const press = (key: string, options: Partial<KeyboardEvent> = {}) => ({
  key,
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...options,
})
const ctrl = { ctrlKey: true }
const meta = { metaKey: true }
const shift = { shiftKey: true }

describe('shortcuts', () => {
  test('use Ctrl or ⌘ depending on the platform', () => {
    expect(matchShortcut(press('z', ctrl), false)).toBe('undo')
    expect(matchShortcut(press('z', meta), true)).toBe('undo')
    expect(matchShortcut(press('z', ctrl), true)).toBe(null)
    expect(matchShortcut(press('Z', { ...meta, ...shift }), true)).toBe('redo')
    expect(matchShortcut(press('y', ctrl), false)).toBe('redo')
    expect(matchShortcut(press('g', ctrl), false)).toBe('group')
    expect(matchShortcut(press('G', { ...ctrl, ...shift }), false)).toBe('ungroup')
  })

  test('do not depend on what Shift makes of a key', () => {
    expect(matchShortcut(press('!', { ...shift, code: 'Digit1' }), false)).toBe('zoom-fit')
    expect(matchShortcut(press('P', shift), false)).toBe('preview')
    expect(matchShortcut(press('?', shift), false)).toBe('help')
    expect(matchShortcut(press('T', shift), false)).toBe(null)
  })

  test('leave Polish letters and the browser alone', () => {
    expect(matchShortcut(press('ł', { ...ctrl, altKey: true, code: 'KeyL' }), false)).toBe(null)
    expect(matchShortcut(press('r', ctrl), false)).toBe(null)
    expect(matchShortcut(press('c', ctrl), false)).toBe(null)
  })

  test('every shortcut is in the dialog once', () => {
    const listed = shortcutColumns.flat().flatMap((group) => group.ids)
    expect(listed.toSorted()).toEqual([...shortcutIds].toSorted())
    expect(Object.keys(shortcuts)).toHaveLength(shortcutIds.length)
  })
})
