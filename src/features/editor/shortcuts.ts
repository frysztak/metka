/** Keyboard shortcuts of the editor: the list in the dialog and what they do come from here. */
import { m } from '@/paraglide/messages'

export const shortcutIds = [
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'duplicate',
  'delete',
  'select-all',
  'edit-text',
  'add-text',
  'add-barcode',
  'add-qr',
  'add-image',
  'add-shape',
  'nudge',
  'nudge-more',
  'forward',
  'backward',
  'group',
  'ungroup',
  'lock',
  'zoom-in',
  'zoom-out',
  'zoom-fit',
  'pan',
  'grid',
  'preview',
  'print',
  'search',
  'help',
] as const
export type ShortcutId = (typeof shortcutIds)[number]

interface Shortcut {
  label: () => string
  /** `mod` is ⌘ on Apple devices and Ctrl elsewhere. */
  keys: readonly string[]
}

export const shortcuts: Record<ShortcutId, Shortcut> = {
  undo: { label: m.editor_undo, keys: ['mod', 'Z'] },
  redo: { label: m.editor_redo, keys: ['shift', 'mod', 'Z'] },
  cut: { label: m.editor_cut, keys: ['mod', 'X'] },
  copy: { label: m.editor_copy, keys: ['mod', 'C'] },
  paste: { label: m.editor_paste, keys: ['mod', 'V'] },
  duplicate: { label: m.editor_duplicate, keys: ['mod', 'D'] },
  delete: { label: m.editor_delete, keys: ['delete'] },
  'select-all': { label: m.editor_select_all, keys: ['mod', 'A'] },
  'edit-text': { label: m.editor_edit_text, keys: ['enter'] },
  'add-text': { label: m.element_text, keys: ['T'] },
  'add-barcode': { label: m.element_barcode, keys: ['B'] },
  'add-qr': { label: m.element_qr, keys: ['Q'] },
  'add-image': { label: m.element_image, keys: ['I'] },
  'add-shape': { label: m.element_shape, keys: ['R'] },
  nudge: { label: m.shortcuts_nudge, keys: ['arrows'] },
  'nudge-more': { label: m.shortcuts_nudge_more, keys: ['shift', '+', 'arrows-word'] },
  forward: { label: m.editor_bring_forward, keys: ['mod', ']'] },
  backward: { label: m.editor_send_backward, keys: ['mod', '['] },
  group: { label: m.editor_group, keys: ['mod', 'G'] },
  ungroup: { label: m.editor_ungroup, keys: ['shift', 'mod', 'G'] },
  lock: { label: m.shortcuts_lock, keys: ['shift', 'mod', 'L'] },
  'zoom-in': { label: m.editor_zoom_in, keys: ['+'] },
  'zoom-out': { label: m.editor_zoom_out, keys: ['−'] },
  'zoom-fit': { label: m.shortcuts_zoom_fit, keys: ['shift', '1'] },
  pan: { label: m.shortcuts_pan, keys: ['space', '+', 'drag'] },
  grid: { label: m.shortcuts_grid, keys: ['mod', "'"] },
  preview: { label: m.editor_preview, keys: ['shift', 'P'] },
  print: { label: m.editor_print, keys: ['mod', 'P'] },
  search: { label: m.shortcuts_search, keys: ['mod', 'K'] },
  help: { label: m.shortcuts_title, keys: ['?'] },
}

/** The dialog's two columns. */
export const shortcutColumns: readonly (readonly {
  title: () => string
  ids: readonly ShortcutId[]
}[])[] = [
  [
    {
      title: m.shortcuts_editing,
      ids: [
        'undo',
        'redo',
        'cut',
        'copy',
        'paste',
        'duplicate',
        'delete',
        'select-all',
        'edit-text',
      ],
    },
    {
      title: m.editor_add_element,
      ids: ['add-text', 'add-barcode', 'add-qr', 'add-image', 'add-shape'],
    },
  ],
  [
    {
      title: m.shortcuts_arrange,
      ids: ['nudge', 'nudge-more', 'forward', 'backward', 'group', 'ungroup', 'lock'],
    },
    {
      title: m.shortcuts_view,
      ids: ['zoom-in', 'zoom-out', 'zoom-fit', 'pan', 'grid', 'preview', 'print', 'search', 'help'],
    },
  ],
]

export function isApplePlatform(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.platform)
}

/** `⇧ ⌘ Z` or `Ctrl Shift Z`. Call during render. */
export function formatShortcut(id: ShortcutId, isApple = isApplePlatform()): string {
  const symbols: Record<string, string> = {
    mod: isApple ? '⌘' : 'Ctrl',
    shift: isApple ? '⇧' : 'Shift',
    delete: isApple ? '⌫' : 'Del',
    enter: isApple ? '↵' : 'Enter',
    arrows: '← ↑ → ↓',
    'arrows-word': m.shortcuts_arrows(),
    space: m.shortcuts_space(),
    drag: m.shortcuts_drag(),
  }
  const { keys } = shortcuts[id]
  // Apple puts Shift first, everybody else last.
  const ordered =
    !isApple && keys[0] === 'shift' && keys[1] === 'mod' ? ['mod', 'shift', ...keys.slice(2)] : keys
  return ordered.map((key) => symbols[key] ?? key).join(' ')
}

type KeyInput = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

/**
 * The shortcut for a key press. Letters are compared by the character they produce, except where
 * Shift changes it. Cut, copy and paste are not here: they arrive as clipboard events.
 */
export function matchShortcut(event: KeyInput, isApple = isApplePlatform()): ShortcutId | null {
  const { code, shiftKey: shift } = event
  const key = event.key.toLowerCase()
  const mod = isApple ? event.metaKey : event.ctrlKey
  const other = isApple ? event.ctrlKey : event.metaKey
  // AltGr types letters such as "ł" and is reported as Ctrl + Alt.
  if (event.altKey || other) return null
  if (mod) {
    if (key === 'z') return shift ? 'redo' : 'undo'
    if (key === 'l' && shift) return 'lock'
    if (key === 'g') return shift ? 'ungroup' : 'group'
    if (key === "'" || code === 'Quote') return 'grid'
    if (shift) return null
    if (key === 'y') return 'redo'
    if (key === 'd') return 'duplicate'
    if (key === 'a') return 'select-all'
    if (key === ']' || code === 'BracketRight') return 'forward'
    if (key === '[' || code === 'BracketLeft') return 'backward'
    if (key === 'p') return 'print'
    if (key === 'k') return 'search'
    if (key === '0') return 'zoom-fit'
    if (key === '=' || key === '+') return 'zoom-in'
    if (key === '-') return 'zoom-out'
    return null
  }
  if (key === '?') return 'help'
  if (key === '+' || key === '=') return 'zoom-in'
  if (key === '-') return 'zoom-out'
  if (key === 'delete' || key === 'backspace') return 'delete'
  if (key.startsWith('arrow')) return shift ? 'nudge-more' : 'nudge'
  if (shift) return code === 'Digit1' ? 'zoom-fit' : key === 'p' ? 'preview' : null
  if (key === 'enter') return 'edit-text'
  const letters: Record<string, ShortcutId> = {
    t: 'add-text',
    b: 'add-barcode',
    q: 'add-qr',
    i: 'add-image',
    r: 'add-shape',
  }
  return letters[key] ?? null
}

/** Shortcuts that work while typing in a field, because the browser's own would only get in the way. */
export const isGlobalShortcut = (id: ShortcutId) => id === 'print' || id === 'search'

export type FocusKind =
  /** A text field, or a dialog or menu: the keyboard is theirs. */
  | 'typing'
  /** Arrows, letters and Enter belong to it, e.g. a slider or select. */
  | 'widget'
  /** Enter and Space belong to it, everything else is free. */
  | 'button'
  | 'free'

const TYPING =
  'input:not([type="range"], [type="radio"], [type="checkbox"]), textarea, select, ' +
  '[contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
const WIDGET = 'input, [role="combobox"], [role="radio"], [role="slider"], [role="tab"]'

export function getFocusKind(target: EventTarget | null): FocusKind {
  if (!(target instanceof Element)) return 'free'
  if (target.closest(TYPING)) return 'typing'
  if (target.closest(WIDGET)) return 'widget'
  return target.closest('button, a, [role="switch"]') ? 'button' : 'free'
}
