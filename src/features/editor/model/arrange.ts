/** Arranging several elements relative to each other. For aligning to the label: `alignElements`. */
import {
  getBounds,
  getUnionBounds,
  type LabelAlignment,
  type LabelDocument,
  type LabelElement,
  type Rect,
  roundMm,
  updateElements,
} from '@/lib/label'

const getMovable = (document: LabelDocument, ids: readonly string[]) =>
  document.elements.filter((element) => ids.includes(element.id) && !element.locked)

function moveBounds(
  document: LabelDocument,
  elements: readonly LabelElement[],
  getTarget: (bounds: Rect, id: string) => { x?: number; y?: number },
): LabelDocument {
  return updateElements(
    document,
    elements.map((element) => element.id),
    (element) => {
      const bounds = getBounds(element)
      const target = getTarget(bounds, element.id)
      return {
        ...element,
        x: roundMm(element.x + (target.x ?? bounds.x) - bounds.x),
        y: roundMm(element.y + (target.y ?? bounds.y) - bounds.y),
      }
    },
  )
}

/** Aligns elements to the rectangle around all of them. */
export function alignToEachOther(
  document: LabelDocument,
  ids: readonly string[],
  alignment: LabelAlignment,
): LabelDocument {
  const elements = getMovable(document, ids)
  // Locked elements stay, but the others can be aligned to them.
  const group = getUnionBounds(document.elements.filter((element) => ids.includes(element.id)))
  if (!group || elements.length === 0) return document
  return moveBounds(document, elements, ({ width, height }) => {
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
  const elements = getMovable(document, ids)
  const size = axis === 'x' ? 'width' : 'height'
  const sorted = elements
    .map((element) => ({ id: element.id, bounds: getBounds(element) }))
    .toSorted((a, b) => a.bounds[axis] + a.bounds[size] / 2 - b.bounds[axis] - b.bounds[size] / 2)
  const [first, last] = [sorted[0], sorted.at(-1)]
  if (!first || !last || sorted.length < 3) return document
  const total = last.bounds[axis] + last.bounds[size] - first.bounds[axis]
  const occupied = sorted.reduce((sum, { bounds }) => sum + bounds[size], 0)
  const gap = (total - occupied) / (sorted.length - 1)
  const targets = new Map<string, number>()
  let position = first.bounds[axis]
  for (const { id, bounds } of sorted) {
    targets.set(id, position)
    position += bounds[size] + gap
  }
  return moveBounds(document, elements, (_bounds, id) => ({ [axis]: targets.get(id) }))
}
