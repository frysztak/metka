import { type DragEvent, type RefObject, useEffect, useImperativeHandle, useRef } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useActivePrinter } from '@/features/print/api'
import type { LabelElement } from '@/lib/label'
import { getLayerName } from '@/lib/label/names'
import { DEFAULT_DPI } from '@/lib/label/render'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { addImageFiles } from '../commands'
import { useDocument, useEditor, useEditorContext, useSelectedElements } from '../context'
import { ElementMenuItems } from '../element-menu'
import { type Insets, toLabelPoint } from '../model/viewport'
import { getSelectionTitle } from '../panels/properties'
import { CanvasController } from './controller'
import { InlineTextEditor } from './inline-text-editor'
import { CanvasRenderer } from './renderer'

export interface CanvasHandle {
  focus: () => void
  /** Stops an unfinished drag. Returns whether there was one. */
  cancel: () => boolean
}

interface EditorCanvasProps {
  ref: RefObject<CanvasHandle | null>
  insets: Insets
  showRulers: boolean
  onEdit: (element: LabelElement) => void
}

export function EditorCanvas({ ref, insets, showRulers, onEdit }: EditorCanvasProps) {
  const { store } = useEditorContext()
  const { units } = useSettings().settings
  const dpi = useActivePrinter()?.dpi ?? DEFAULT_DPI
  const showGrid = useEditor((state) => state.showGrid)
  const root = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const controller = useRef<CanvasController>(null)
  const renderer = useRef<CanvasRenderer>(null)
  const latest = useRef({
    onEdit,
    options: { units, dpi, insets, showRulers, locale: getLocale() },
  })

  useImperativeHandle(ref, () => ({
    focus: () => root.current?.focus({ preventScroll: true }),
    cancel: () => {
      const isBusy = controller.current?.isBusy ?? false
      controller.current?.cancel()
      return isBusy
    },
  }))

  useEffect(() => {
    if (!root.current || !paper.current || !label.current || !overlay.current) return undefined
    const elements = {
      root: root.current,
      paper: paper.current,
      label: label.current,
      overlay: overlay.current,
    }
    const drawing = new CanvasRenderer(store, elements, latest.current.options)
    const input = new CanvasController(store, elements.root, {
      onEdit: (element) => latest.current.onEdit(element),
      onTouchChange: (isTouch) => {
        drawing.isTouch = isTouch
        drawing.requestDraw()
      },
    })
    renderer.current = drawing
    controller.current = input
    return () => {
      drawing.destroy()
      input.destroy()
    }
  }, [store])

  useEffect(() => {
    const options = { units, dpi, insets, showRulers, locale: getLocale() }
    latest.current = { onEdit, options }
    renderer.current?.setOptions(options)
  }, [units, dpi, insets, showRulers, onEdit])

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer.files)
    if (files.length === 0 || !root.current) return
    const { left, top } = root.current.getBoundingClientRect()
    const point = { x: event.clientX - left, y: event.clientY - top }
    void addImageFiles(store, files, toLabelPoint(store.getState().view, point))
  }

  return (
    <ContextMenu
      onOpenChange={(isOpen) => {
        if (isOpen) controller.current?.selectForMenu()
      }}
    >
      <ContextMenuTrigger
        render={
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- takes dropped files
          <div
            ref={root}
            role="application"
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard shortcuts
            tabIndex={0}
            aria-label={m.editor_canvas()}
            aria-describedby="editor-canvas-hint"
            onDragOver={(event) => event.preventDefault()}
            onDrop={onDrop}
            className={cn(
              'absolute inset-0 touch-none overflow-hidden outline-none select-none focus:data-keyboard:ring-2 focus:data-keyboard:ring-ring focus:data-keyboard:ring-inset [-webkit-touch-callout:none]',
              showGrid &&
                'bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] lg:bg-[radial-gradient(var(--color-border-strong)_1px,transparent_1px)]',
            )}
          >
            <div
              ref={paper}
              className="absolute top-0 left-0 bg-white shadow-[0_0_0_1px_var(--color-border),0_12px_32px_-8px_rgb(9_9_11/0.18)]"
            />
            <canvas ref={label} className="absolute inset-0 size-full" />
            <canvas ref={overlay} className="absolute inset-0 size-full" />
            <InlineTextEditor />
          </div>
        }
      />
      <ContextMenuContent className="w-60">
        <ElementMenuItems />
      </ContextMenuContent>
      <SelectionAnnouncer />
    </ContextMenu>
  )
}

/** Tells screen readers what is selected on the canvas and how else to work with it. */
function SelectionAnnouncer() {
  const document = useDocument()
  const selected = useSelectedElements()
  const [first] = selected
  return (
    <>
      <p id="editor-canvas-hint" className="sr-only">
        {m.editor_canvas_hint()}
      </p>
      <p aria-live="polite" className="sr-only">
        {selected.length > 1
          ? getSelectionTitle(document, selected)
          : first && m.editor_selected({ name: getLayerName(first) })}
      </p>
    </>
  )
}
