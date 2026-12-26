/**
 * Groups: elements with the same `groupId`. They are selected, moved, turned and aligned as one, but
 * keep their own places in the stacking order, so grouping never changes what is printed. There are no
 * groups within groups. An element whose group has no other member counts as not grouped.
 */
import { createId } from '@/lib/id'
import {
  getBounds,
  getCenter,
  getUnionBounds,
  normalizeRotation,
  type Point,
  type Rect,
  rotateVector,
  roundMm,
} from './geometry'
import { clampElement } from './limits'
import type { LabelDocument, LabelElement } from './schema'

/** The element and everything grouped with it, bottom to top. */
export function getGroupMembers(document: LabelDocument, id: string): string[] {
  const groupId = document.elements.find((element) => element.id === id)?.groupId ?? null
  if (groupId === null) return [id]
  return document.elements
    .filter((element) => element.groupId === groupId)
    .map((element) => element.id)
}

export const isGrouped = (document: LabelDocument, id: string): boolean =>
  getGroupMembers(document, id).length > 1

/** Whether `ids` are exactly the members of one group. */
export function isWholeGroup(document: LabelDocument, ids: readonly string[]): boolean {
  const [first] = ids
  if (first === undefined || ids.length < 2) return false
  const members = getGroupMembers(document, first)
  return members.length === ids.length && members.every((id) => ids.includes(id))
}

/** Adds the rest of every group. The given ids stay last and in order. */
export function expandGroups(document: LabelDocument, ids: readonly string[]): string[] {
  const members = ids.flatMap((id) => getGroupMembers(document, id))
  return [...new Set(members.filter((id) => !ids.includes(id))), ...ids]
}

/** Whether nothing but elements of the same group is selected. */
function isInsideGroup(document: LabelDocument, selection: readonly string[], id: string): boolean {
  const members = getGroupMembers(document, id)
  return (
    members.length > 1 &&
    selection.length > 0 &&
    selection.every((other) => members.includes(other))
  )
}

/** What a click on an element selects: its group, and within the selected group the element itself. */
export function pickElement(
  document: LabelDocument,
  selection: readonly string[],
  id: string,
): string[] {
  return isInsideGroup(document, selection, id) ? [id] : expandGroups(document, [id])
}

/** The selection after a click that adds or removes. Whole groups, unless only a part of one is selected. */
export function togglePicked(
  document: LabelDocument,
  selection: readonly string[],
  id: string,
): string[] {
  const isPart = isInsideGroup(document, selection, id) && !isWholeGroup(document, selection)
  const ids = isPart ? [id] : expandGroups(document, [id])
  const rest = selection.filter((other) => !ids.includes(other))
  return selection.includes(id) ? rest : [...rest, ...ids]
}

/** Not for a part of a group: that would only split it. */
export function canGroup(document: LabelDocument, ids: readonly string[]): boolean {
  const [first] = ids
  if (first === undefined || ids.length < 2) return false
  const members = getGroupMembers(document, first)
  return !ids.every((id) => members.includes(id))
}

/** Groups that are included become part of the new one. */
export function groupElements(document: LabelDocument, ids: readonly string[]): LabelDocument {
  if (!canGroup(document, ids)) return document
  const groupId = createId()
  return {
    ...document,
    elements: document.elements.map((element) =>
      ids.includes(element.id) ? { ...element, groupId } : element,
    ),
  }
}

/** Dissolves every group that one of the elements belongs to. */
export function ungroupElements(document: LabelDocument, ids: readonly string[]): LabelDocument {
  const members = new Set(expandGroups(document, ids))
  return {
    ...document,
    elements: document.elements.map((element) =>
      members.has(element.id) && element.groupId !== null ? { ...element, groupId: null } : element,
    ),
  }
}

/** Unlocked copies with new ids. Copies of a group are a group of their own. */
export function copyElements(elements: readonly LabelElement[]): LabelElement[] {
  const groupIds = new Map<string, string>()
  return elements.map((element) => {
    let groupId: string | null = null
    if (element.groupId !== null) {
      groupId = groupIds.get(element.groupId) ?? createId()
      groupIds.set(element.groupId, groupId)
    }
    return { ...element, id: createId(), groupId, locked: false }
  })
}

/** Elements that are arranged as one: a group of which all is given, or a single element. */
export type Unit = readonly LabelElement[]

export function getUnits(document: LabelDocument, ids: readonly string[]): Unit[] {
  const units: LabelElement[][] = []
  const groups = new Map<string, LabelElement[]>()
  for (const element of document.elements) {
    if (!ids.includes(element.id)) continue
    const { groupId } = element
    const group = groupId === null ? undefined : groups.get(groupId)
    if (group) {
      group.push(element)
      continue
    }
    const unit = [element]
    units.push(unit)
    const isWhole = getGroupMembers(document, element.id).every((id) => ids.includes(id))
    if (groupId !== null && isWhole) groups.set(groupId, unit)
  }
  return units
}

/** Without what is locked. */
export function getMovableUnits(document: LabelDocument, ids: readonly string[]): Unit[] {
  return getUnits(document, ids)
    .map((unit) => unit.filter((element) => !element.locked))
    .filter((unit) => unit.length > 0)
}

function replaceElements(document: LabelDocument, changed: readonly LabelElement[]): LabelDocument {
  const byId = new Map(changed.map((element) => [element.id, clampElement(element)]))
  return {
    ...document,
    elements: document.elements.map((element) => byId.get(element.id) ?? element),
  }
}

/** Puts the top left corner of the bounds of each unit at a target; without one it stays. */
export function moveUnits(
  document: LabelDocument,
  units: readonly Unit[],
  getTarget: (bounds: Rect, index: number) => Partial<Point>,
): LabelDocument {
  const moved = units.flatMap((unit, index) => {
    const bounds = getUnionBounds(unit)
    if (!bounds) return []
    const { x = bounds.x, y = bounds.y } = getTarget(bounds, index)
    return unit.map((element) => ({
      ...element,
      x: roundMm(element.x + x - bounds.x),
      y: roundMm(element.y + y - bounds.y),
    }))
  })
  return replaceElements(document, moved)
}

/**
 * The point a unit is turned around: the centre of its bounds, measured along its first element. That
 * way it is the same before and after turning, and turning back restores every place.
 */
function getPivot(unit: Unit): Point | null {
  const frame = unit[0]?.rotation ?? 0
  const upright = unit.map((element) => {
    const center = rotateVector(getCenter(element), -frame)
    const { width, height } = element
    return getBounds({
      width,
      height,
      x: center.x - width / 2,
      y: center.y - height / 2,
      rotation: normalizeRotation(element.rotation - frame),
    })
  })
  const bounds = getUnionBounds(upright.map((rect) => ({ ...rect, rotation: 0 })))
  return bounds && rotateVector(getCenter(bounds), frame)
}

/** Turns each unit around its own centre. */
export function rotateUnits(
  document: LabelDocument,
  units: readonly Unit[],
  getDegrees: (unit: Unit) => number,
): LabelDocument {
  const turned = units.flatMap((unit) => {
    const degrees = getDegrees(unit)
    const pivot = getPivot(unit)
    return unit.map((element) => {
      const rotation = normalizeRotation(element.rotation + degrees)
      if (unit.length === 1 || !pivot) return { ...element, rotation }
      const center = getCenter(element)
      const offset = rotateVector({ x: center.x - pivot.x, y: center.y - pivot.y }, degrees)
      return {
        ...element,
        rotation,
        x: roundMm(pivot.x + offset.x - element.width / 2),
        y: roundMm(pivot.y + offset.y - element.height / 2),
      }
    })
  })
  return replaceElements(document, turned)
}
