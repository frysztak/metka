import { useEffect, useRef } from 'react'
import { getElement, LIMITS, pointsToMm, type TextElement } from '@/lib/label'
import { canvasMeasurer, getFont, layoutText } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { patchText } from '../commands'
import { useDocument, useEditor, useEditorContext } from '../context'

/** Typing directly on the label. */
export function InlineTextEditor() {
  const editingId = useEditor((state) => state.editingId)
  const document = useDocument()
  const element = editingId === null ? undefined : getElement(document, editingId)
  if (element?.type !== 'text') return null
  return <TextField key={element.id} element={element} />
}

/**
 * The letters themselves are drawn by the canvas below, exactly as they will be printed. The field
 * is transparent and only adds the caret and the marked text, at the same place.
 */
function TextField({ element }: { element: TextElement }) {
  const { store, focusCanvas } = useEditorContext()
  const view = useEditor((state) => state.view)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.select()
  }, [])

  const layout = layoutText(element.content, element, element, canvasMeasurer)
  const { scale } = view
  const fontSize = pointsToMm(layout.fontSize) * scale
  const free = Math.max(0, element.height - layout.height) * scale
  const paddingTop = { top: 0, middle: free / 2, bottom: free }[element.verticalAlign]

  return (
    <textarea
      ref={ref}
      aria-label={m.editor_text_content()}
      value={element.content}
      maxLength={LIMITS.textLength}
      wrap={element.fit === 'hug' ? 'off' : 'soft'}
      spellCheck={false}
      onChange={(event) =>
        patchText(store, [element.id], { content: event.target.value }, { join: true })
      }
      onBlur={() => store.finishEditing()}
      onKeyDown={(event) => {
        const isDone = event.key === 'Enter' && (event.ctrlKey || event.metaKey)
        if (event.key !== 'Escape' && !isDone) return
        event.preventDefault()
        event.stopPropagation()
        focusCanvas()
      }}
      className="absolute m-0 resize-none overflow-hidden border-0 bg-transparent p-0 text-transparent outline-[1.5px] outline-offset-2 outline-selection outline-solid selection:bg-selection/30 selection:text-transparent"
      style={{
        left: view.x + element.x * scale,
        top: view.y + element.y * scale,
        width: element.width * scale + (element.fit === 'hug' ? 2 : 0),
        height: element.height * scale,
        transform: element.rotation === 0 ? undefined : `rotate(${element.rotation}deg)`,
        fontFamily: `"${getFont(element.fontFamily).family}"`,
        fontWeight: element.fontWeight,
        fontSize,
        lineHeight: `${element.lineHeight * fontSize}px`,
        letterSpacing: `${element.letterSpacing}em`,
        fontKerning: element.letterSpacing === 0 ? undefined : 'none',
        textAlign: element.align,
        paddingTop,
        caretColor: element.invert ? '#fff' : '#000',
      }}
    />
  )
}
