import {
  EyeIcon,
  EyeOffIcon,
  GroupIcon,
  GripVerticalIcon,
  LockIcon,
  LockOpenIcon,
  Trash2Icon,
} from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  expandGroups,
  isGrouped,
  type LabelElement,
  LIMITS,
  moveElementToIndex,
  pickElement,
} from '@/lib/label'
import { getLayerName } from '@/lib/label/names'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { removeSelected, reorderSelected, toggleHidden, toggleLocked } from '../commands'
import { useDocument, useEditor, useEditorContext } from '../context'
import { ElementMenuItems } from '../element-menu'
import { elementIcons } from '../element-types'
import { getSelection } from '../model/store'

interface Drag {
  id: string
  from: number
  to: number
  /** Pixels. */
  offset: number
}

const HOLD_MS = 300
const MOUSE_DISTANCE = 4

interface LayersListProps {
  /** Rows for fingers, with all buttons visible. */
  isLarge?: boolean
}

/** All elements, the topmost first. Also the way to select and reorder them without a mouse. */
export function LayersList({ isLarge = false }: LayersListProps) {
  const { store, focusCanvas } = useEditorContext()
  const document = useDocument()
  const elements = document.elements.toReversed()
  const selection = useEditor(getSelection)
  const [renamedId, setRenamedId] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const rowHeight = isLarge ? 56 : 34
  const { drag, startDrag, wasDragged } = useReordering(list, elements, rowHeight, (id, to) => {
    // The document counts from the bottom.
    const index = elements.length - 1 - to
    store.edit((current) => moveElementToIndex(current, id, index))
  })

  if (elements.length === 0) {
    return <p className="text-[13px] text-muted-foreground">{m.editor_layers_empty()}</p>
  }

  const pick = (id: string) => store.select(pickElement(store.document, store.selection, id))

  const click = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, id: string) => {
    if (wasDragged()) return
    if (event.ctrlKey || event.metaKey || store.getState().multiSelect) {
      store.toggleSelected(id)
      return
    }
    const anchor = elements.findIndex((element) => element.id === selection.at(-1))
    if (!event.shiftKey || anchor === -1) {
      pick(id)
      return
    }
    const index = elements.findIndex((element) => element.id === id)
    const range = elements.slice(Math.min(anchor, index), Math.max(anchor, index) + 1)
    const ids = range.map((element) => element.id)
    // The anchor stays last, so that the range can be changed again.
    store.select(expandGroups(store.document, index > anchor ? ids.toReversed() : ids))
  }

  const onKeyDown = (event: KeyboardEvent, element: LabelElement) => {
    const { key, altKey } = event
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      if (altKey) {
        if (!selection.includes(element.id)) store.select([element.id])
        reorderSelected(store, key === 'ArrowUp' ? 'forward' : 'backward')
        return
      }
      const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-layer]') ?? [])
      const index = buttons.indexOf(event.currentTarget as HTMLElement)
      buttons[index + (key === 'ArrowUp' ? -1 : 1)]?.focus()
    } else if (key === 'F2') {
      event.preventDefault()
      setRenamedId(element.id)
    } else if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      const index = elements.indexOf(element)
      if (!selection.includes(element.id)) store.select([element.id])
      removeSelected(store)
      // To the layer that has moved up, for deleting the next one.
      requestAnimationFrame(() => {
        const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-layer]') ?? [])
        const next = rows[Math.min(index, rows.length - 1)]
        if (next) next.focus()
        else focusCanvas()
      })
    }
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <ul
            ref={list}
            aria-label={m.editor_layers()}
            data-base-ui-swipe-ignore=""
            className="relative flex flex-col"
          >
            {elements.map((element, index) => (
              <LayerRow
                key={element.id}
                element={element}
                isSelected={selection.includes(element.id)}
                isGrouped={isGrouped(document, element.id)}
                isLarge={isLarge}
                isRenaming={renamedId === element.id}
                isDragged={drag?.id === element.id}
                shift={getShift(drag, index, rowHeight)}
                height={rowHeight}
                onRename={(isRenaming) => setRenamedId(isRenaming ? element.id : null)}
                onClick={(event) => click(event, element.id)}
                onKeyDown={(event) => onKeyDown(event, element)}
                onPointerDown={(event) => startDrag(event, element.id, index)}
                onContextMenu={() => {
                  if (!selection.includes(element.id)) pick(element.id)
                }}
              />
            ))}
          </ul>
        }
      />
      <ContextMenuContent className="w-60">
        <ElementMenuItems />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** How far a row moves to make room for the dragged one. */
function getShift(drag: Drag | null, index: number, rowHeight: number): number {
  if (!drag) return 0
  if (index === drag.from) return drag.offset
  if (index > drag.from && index <= drag.to) return -rowHeight
  if (index < drag.from && index >= drag.to) return rowHeight
  return 0
}

/**
 * Reordering by dragging: at once with the mouse or at the grip, after holding with a finger, since
 * swiping has to scroll the list.
 */
function useReordering(
  list: React.RefObject<HTMLUListElement | null>,
  elements: readonly LabelElement[],
  rowHeight: number,
  onMove: (id: string, to: number) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const lastDragAt = useRef(0)
  useEffect(() => () => stop.current?.(), [])

  const startDrag = (event: ReactPointerEvent, id: string, from: number) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    if (event.target.closest('[data-layer-action], input')) return
    stop.current?.()
    const isGrip = event.target.closest('[data-grip]') !== null
    const isTouch = event.pointerType === 'touch'
    const { pointerId, clientY: startY } = event
    const abort = new AbortController()
    let current: Drag | null = null
    let hold: ReturnType<typeof setTimeout> | undefined

    const update = (next: Drag | null) => {
      current = next
      setDrag(next)
    }
    const activate = () => update({ id, from, to: from, offset: 0 })
    const finish = () => {
      clearTimeout(hold)
      abort.abort()
      stop.current = null
      setDrag(null)
    }
    stop.current = finish
    if (isTouch) {
      if (isGrip) activate()
      else hold = setTimeout(activate, HOLD_MS)
    }

    const options = { signal: abort.signal }
    window.addEventListener(
      'pointermove',
      (move) => {
        if (move.pointerId !== pointerId) return
        const offset = move.clientY - startY
        if (!current) {
          if (Math.abs(offset) < MOUSE_DISTANCE) return
          // The finger scrolls.
          if (isTouch) return finish()
          activate()
        }
        const to = Math.min(Math.max(from + Math.round(offset / rowHeight), 0), elements.length - 1)
        update({ id, from, to, offset })
      },
      options,
    )
    window.addEventListener(
      'pointerup',
      (up) => {
        if (up.pointerId !== pointerId) return
        const result = current
        finish()
        if (!result) return
        lastDragAt.current = performance.now()
        if (result.to !== from) onMove(id, result.to)
      },
      options,
    )
    window.addEventListener('pointercancel', finish, options)
    // Keeps the browser from scrolling once the row is being dragged.
    list.current?.addEventListener(
      'touchmove',
      (touch) => {
        if (current) touch.preventDefault()
      },
      { ...options, passive: false },
    )
  }

  return {
    drag,
    startDrag,
    /** Releasing the mouse also produces a click. */
    wasDragged: () => performance.now() - lastDragAt.current < 50,
  }
}

interface LayerRowProps {
  element: LabelElement
  isSelected: boolean
  isGrouped: boolean
  isLarge: boolean
  isRenaming: boolean
  isDragged: boolean
  shift: number
  height: number
  onRename: (isRenaming: boolean) => void
  onClick: (event: React.MouseEvent) => void
  onKeyDown: (event: KeyboardEvent) => void
  onPointerDown: (event: ReactPointerEvent) => void
  onContextMenu: () => void
}

function LayerRow(props: LayerRowProps) {
  const { element, isSelected, isLarge, isDragged } = props
  const { store } = useEditorContext()
  const button = useRef<HTMLButtonElement>(null)
  const isReturning = useRef(false)
  useEffect(() => {
    if (!props.isRenaming && isReturning.current) button.current?.focus()
    isReturning.current = false
  }, [props.isRenaming])
  const Icon = elementIcons[element.type]
  const name = getLayerName(element)
  const iconSize = isLarge ? 'size-5' : 'size-4'
  const actionIcon = isLarge ? 'size-5' : 'size-3.5'
  const action = cn(
    'flex shrink-0 items-center justify-center rounded-xs outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring',
    isLarge ? 'size-11' : 'size-6.5',
  )
  // On desktop only the buttons in use are always visible.
  const revealed =
    !isLarge && !isSelected && 'not-group-hover/layer:not-group-focus-within/layer:sr-only'

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the button inside has the same actions
    <li
      onPointerDown={props.onPointerDown}
      onContextMenu={props.onContextMenu}
      className={cn(
        'group/layer flex items-center select-none [-webkit-touch-callout:none]',
        isLarge
          ? 'gap-2.5 rounded-xl pr-1 pl-2 text-[15px]'
          : cn('gap-2 rounded-sm pr-1 text-[13px]', isSelected ? 'pl-1.5' : 'pl-2.5'),
        isSelected ? 'bg-accent font-medium' : 'text-subtle-foreground',
        !isLarge && !isSelected && 'hover:bg-accent/60',
        element.hidden && 'text-muted-foreground',
        isDragged ? 'relative z-10 bg-accent shadow-md' : 'transition-transform',
      )}
      style={{
        height: props.height,
        transform: props.shift === 0 ? undefined : `translateY(${props.shift}px)`,
        transitionDuration: '120ms',
      }}
    >
      <span
        data-grip=""
        aria-hidden="true"
        className={cn(
          'flex shrink-0 cursor-grab touch-none items-center text-muted-foreground/80',
          isLarge && '-my-2 h-11',
          // On desktop the whole row can be dragged, this is only a hint.
          !isLarge && !isSelected && 'hidden',
        )}
      >
        <GripVerticalIcon className={isLarge ? 'size-5' : 'size-3.5'} strokeWidth={1.75} />
      </span>
      {props.isRenaming ? (
        <NameInput
          element={element}
          onDone={(isByKey) => {
            isReturning.current = isByKey
            props.onRename(false)
          }}
        />
      ) : (
        <button
          ref={button}
          type="button"
          data-layer=""
          aria-pressed={isSelected}
          title={m.editor_layer_hint()}
          onClick={props.onClick}
          onDoubleClick={() => props.onRename(true)}
          onKeyDown={props.onKeyDown}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-xs text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className={cn(iconSize, 'shrink-0')} strokeWidth={1.75} />
          <span className={cn('truncate', element.hidden && 'line-through')}>{name}</span>
          {props.isGrouped && (
            <>
              <GroupIcon
                aria-hidden="true"
                className={cn(actionIcon, 'shrink-0 text-muted-foreground')}
                strokeWidth={1.75}
              />
              <span className="sr-only">{m.editor_grouped()}</span>
            </>
          )}
        </button>
      )}
      <div className="flex">
        {isLarge && isSelected && !element.locked && (
          <button
            type="button"
            data-layer-action=""
            aria-label={m.editor_delete_named({ name })}
            onClick={() => {
              store.select([element.id])
              removeSelected(store)
            }}
            className={action}
          >
            <Trash2Icon className={actionIcon} strokeWidth={1.75} />
          </button>
        )}
        <button
          type="button"
          data-layer-action=""
          aria-label={
            element.hidden ? m.editor_show_named({ name }) : m.editor_hide_named({ name })
          }
          onClick={() => toggleHidden(store, [element.id])}
          className={cn(action, element.hidden ? 'text-selection' : revealed)}
        >
          {element.hidden ? (
            <EyeOffIcon className={actionIcon} strokeWidth={1.75} />
          ) : (
            <EyeIcon className={actionIcon} strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          data-layer-action=""
          aria-label={
            element.locked ? m.editor_unlock_named({ name }) : m.editor_lock_named({ name })
          }
          onClick={() => toggleLocked(store, [element.id])}
          className={cn(action, element.locked ? isLarge && 'text-selection' : revealed)}
        >
          {element.locked ? (
            <LockIcon className={actionIcon} strokeWidth={1.75} />
          ) : (
            <LockOpenIcon className={actionIcon} strokeWidth={1.75} />
          )}
        </button>
      </div>
    </li>
  )
}

/** `isByKey`: not left with Tab or a click. */
function NameInput(props: { element: LabelElement; onDone: (isByKey: boolean) => void }) {
  const { element, onDone } = props
  const { store } = useEditorContext()
  const isCancelled = useRef(false)
  const isByKey = useRef(false)
  return (
    <input
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- replaces the text the user double-clicked
      autoFocus
      aria-label={m.editor_layer_name()}
      defaultValue={element.name}
      placeholder={getLayerName({ ...element, name: '' })}
      maxLength={LIMITS.nameLength}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => {
        if (!isCancelled.current) store.patch([element.id], { name: event.target.value.trim() })
        onDone(isByKey.current)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          isCancelled.current = true
        }
        if (event.key !== 'Escape' && event.key !== 'Enter') return
        // Or Enter would press the button that takes the place of the field.
        event.preventDefault()
        isByKey.current = true
        event.currentTarget.blur()
      }}
      className="h-6.5 min-w-0 flex-1 rounded-xs border bg-background px-1.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring lg:text-[13px]"
    />
  )
}
