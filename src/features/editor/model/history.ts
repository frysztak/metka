/** Undo history of a document. Pure functions over an immutable value. */
import type { LabelDocument, LabelElement } from '@/lib/label'

export interface HistoryEntry {
  document: LabelDocument
  /** Restored together with the document, so that undoing a deletion selects what came back. */
  selection: readonly string[]
}

export interface History {
  past: readonly HistoryEntry[]
  present: HistoryEntry
  /** Next one to redo first. */
  future: readonly HistoryEntry[]
  /** The kind of edit that made `present`, while further ones of the same kind may join it. */
  group: { key: string; at: number } | null
}

export interface CommitOptions {
  /**
   * Edits in a row with the same key become one step, e.g. typing in one field. Without a key every
   * edit is a step of its own.
   */
  key?: string
  /** Milliseconds; a longer pause starts a new step. */
  now: number
}

export const MAX_STEPS = 300
const GROUP_PAUSE_MS = 1000

export function createHistory(document: LabelDocument): History {
  return { past: [], present: { document, selection: [] }, future: [], group: null }
}

function isShallowEqual(a: object, b: object): boolean {
  if (a === b) return true
  const [entriesA, entriesB] = [Object.entries(a), new Map(Object.entries(b))]
  return (
    entriesA.length === entriesB.size &&
    entriesA.every(([key, value]) => Object.is(value, entriesB.get(key)))
  )
}

/** Elements and the label are flat objects, so comparing their properties is a full comparison. */
export function isSameDocument(a: LabelDocument, b: LabelDocument): boolean {
  if (a === b) return true
  return (
    isShallowEqual(a.label, b.label) &&
    a.elements.length === b.elements.length &&
    a.elements.every((element: LabelElement, index) => {
      const other = b.elements[index]
      return other !== undefined && isShallowEqual(element, other)
    })
  )
}

/** Records an edit. An edit that changes nothing is not a step. */
export function commit(history: History, entry: HistoryEntry, options: CommitOptions): History {
  const { past, present, group } = history
  if (isSameDocument(present.document, entry.document)) return select(history, entry.selection)
  const { key, now } = options
  const joins = key !== undefined && group?.key === key && now - group.at <= GROUP_PAUSE_MS
  return {
    past: joins ? past : [...past, present].slice(-MAX_STEPS),
    present: entry,
    future: [],
    group: key === undefined ? null : { key, at: now },
  }
}

/** Ends the current group: the next edit is a new step, whatever its key. */
export function seal(history: History): History {
  return history.group ? { ...history, group: null } : history
}

/** Selecting is not a step of its own. */
export function select(history: History, selection: readonly string[]): History {
  const { present } = history
  const isSame =
    selection.length === present.selection.length &&
    selection.every((id, index) => id === present.selection[index])
  return isSame ? history : { ...history, present: { ...present, selection }, group: null }
}

/** Corrects the current document without a new step, e.g. after a font has been loaded. */
export function amend(history: History, document: LabelDocument): History {
  return { ...history, present: { ...history.present, document } }
}

export function undo(history: History): History {
  const { past, present, future } = history
  const previous = past.at(-1)
  if (!previous) return history
  return { past: past.slice(0, -1), present: previous, future: [present, ...future], group: null }
}

export function redo(history: History): History {
  const { past, present, future } = history
  const [next, ...rest] = future
  if (!next) return history
  return { past: [...past, present], present: next, future: rest, group: null }
}
