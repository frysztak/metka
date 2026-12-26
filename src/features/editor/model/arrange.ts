/**
 * Arranging several elements or groups relative to each other. For aligning to the label:
 * `alignElements`.
 */
import {
  getMovableUnits,
  getUnionBounds,
  type LabelAlignment,
  type LabelDocument,
  moveUnits,
  type Unit,
} from '@/lib/label'

/** Aligns elements to the rectangle around all of them. */
export function alignToEachOther(
  document: LabelDocument,
  ids: readonly string[],
  alignment: LabelAlignment,
): LabelDocument {
  const units = getMovableUnits(document, ids)
  // Locked elements stay, but the others can be aligned to them.
  const group = getUnionBounds(document.elements.filter((element) => ids.includes(element.id)))
  if (!group || units.length === 0) return document
  return moveUnits(document, units, ({ width, height }) => {
    switch (alignment) {
      case 'left':
        return { x: group.x }
      case 'center':
        return { x: group.x + (group.width - width) / 2 }
      case 'right':
        return { x: group.x + group.width - width }
      case 'top':
        return { y: group.y }
      case 'middle':
        return { y: group.y + (group.height - height) / 2 }
      case 'bottom':
        return { y: group.y + group.height - height }
    }
  })
}

/** Makes the gaps between elements equal; the outermost two stay. Needs at least three. */
export function distributeElements(
  document: LabelDocument,
  ids: readonly string[],
  axis: 'x' | 'y',
): LabelDocument {
  const size = axis === 'x' ? 'width' : 'height'
  const sorted = getMovableUnits(document, ids)
    .flatMap((unit) => {
      const bounds = getUnionBounds(unit)
      return bounds ? [{ unit, bounds }] : []
    })
    .toSorted((a, b) => a.bounds[axis] + a.bounds[size] / 2 - b.bounds[axis] - b.bounds[size] / 2)
  const [first, last] = [sorted[0], sorted.at(-1)]
  if (!first || !last || sorted.length < 3) return document
  const total = last.bounds[axis] + last.bounds[size] - first.bounds[axis]
  const occupied = sorted.reduce((sum, { bounds }) => sum + bounds[size], 0)
  const gap = (total - occupied) / (sorted.length - 1)
  const targets: number[] = []
  let position = first.bounds[axis]
  for (const { bounds } of sorted) {
    targets.push(position)
    position += bounds[size] + gap
  }
  const units: Unit[] = sorted.map(({ unit }) => unit)
  return moveUnits(document, units, (_bounds, index) => ({ [axis]: targets[index] }))
}
