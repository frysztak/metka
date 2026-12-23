import { useEffect, useRef, useState } from 'react'
import { LabelCanvas } from '@/components/label-canvas'
import { Button } from '@/components/ui/button'
import { createId } from '@/lib/id'
import { getCanvasSize, type LabelDocument, type LabelElement, setLabel } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import {
  getCategoryName,
  type LabelTemplate,
  labelTemplates,
  templateCategories,
} from '@/lib/label/templates'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { insertElements } from '../commands'
import { useDocument, useEditorContext } from '../context'
import type { EditorStore } from '../model/store'
import { DialogFrame } from './dialog-frame'

interface TemplatesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Elements of a template, scaled to the open label. */
function getTemplateElements(template: LabelTemplate, target: LabelDocument): LabelElement[] {
  // The length of an automatic tape follows what is put on it.
  const label = target.label.autoLength ? { ...target.label, autoLength: false } : target.label
  const scaled = setLabel(template.getDocument(), label, { scaleContent: true })
  return scaled.elements.map((element) => ({ ...element, id: createId() }))
}

function replaceContent(store: EditorStore, elements: LabelElement[]): void {
  store.edit((document) => ({ ...document, elements }), { selection: [] })
}

export function TemplatesDialog({ open, onOpenChange }: TemplatesDialogProps) {
  const { store } = useEditorContext()
  const isEmpty = useDocument().elements.length === 0
  const [selected, setSelected] = useState<LabelTemplate | null>(null)

  // Not twice with a double click, while the dialog closes.
  const isDone = useRef(false)
  useEffect(() => {
    if (open) isDone.current = false
  }, [open])

  const insert = (mode: 'add' | 'replace') => {
    if (!selected || isDone.current) return
    const elements = getTemplateElements(selected, store.document)
    if (mode === 'replace') replaceContent(store, elements)
    else if (!insertElements(store, elements)) return
    isDone.current = true
    onOpenChange(false)
  }

  return (
    <DialogFrame
      open={open}
      onOpenChange={onOpenChange}
      title={m.editor_insert_template()}
      className="h-170 sm:max-w-190"
      footer={
        <>
          <Button variant="outline" disabled={!selected || isEmpty} onClick={() => insert('add')}>
            {m.editor_template_add()}
          </Button>
          <Button disabled={!selected} onClick={() => insert('replace')}>
            {isEmpty ? m.editor_template_use() : m.editor_template_replace()}
          </Button>
        </>
      }
    >
      <TemplateGrid selected={selected} onSelect={setSelected} />
    </DialogFrame>
  )
}

const PREVIEW = { width: 150, height: 90 }

function TemplateGrid(props: {
  selected: LabelTemplate | null
  onSelect: (template: LabelTemplate) => void
}) {
  const { units } = useSettings().settings
  return (
    <div className="flex flex-col gap-5 px-6 py-5">
      <p className="text-sm text-muted-foreground">{m.editor_template_hint()}</p>
      {templateCategories.map((category) => (
        <section key={category} className="flex flex-col gap-2.5">
          <h3 className="text-xs font-medium text-muted-foreground">{getCategoryName(category)}</h3>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {labelTemplates
              .filter((template) => template.category === category)
              .map((template) => {
                const document = template.getDocument()
                const { width, height } = getCanvasSize(document.label)
                const scale = Math.min(PREVIEW.width / width, PREVIEW.height / height)
                return (
                  <button
                    key={template.id}
                    type="button"
                    aria-pressed={props.selected === template}
                    onClick={() => props.onSelect(template)}
                    className="flex flex-col overflow-hidden rounded-lg border text-left outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-border"
                  >
                    <span className="flex h-28 items-center justify-center bg-muted p-2">
                      <LabelCanvas document={document} pixelsPerMm={scale * 0.88} />
                    </span>
                    <span className="flex flex-col px-3 py-2">
                      <span className="truncate text-[13px] font-medium">{template.name()}</span>
                      <span className="text-xs text-muted-foreground">
                        {getSizeName(document.label, units)}
                      </span>
                    </span>
                  </button>
                )
              })}
          </div>
        </section>
      ))}
    </div>
  )
}
