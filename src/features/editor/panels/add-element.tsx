import type { ElementType } from '@/lib/label'
import { elementTypes } from '@/lib/label'
import { getElementTypeName } from '@/lib/label/names'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { useEditorContext, useSelectedElements } from '../context'
import { addShortcuts, elementIcons } from '../element-types'
import { Section } from '../fields'
import { formatShortcut } from '../shortcuts'

export function AddElementSection() {
  return (
    <Section title={m.editor_add_element()}>
      <div className="grid grid-cols-3 gap-1.5">
        {elementTypes.map((type) => (
          <AddButton key={type} type={type} />
        ))}
      </div>
    </Section>
  )
}

function AddButton({ type }: { type: ElementType }) {
  const { addElement } = useEditorContext()
  const selected = useSelectedElements()
  const Icon = elementIcons[type]
  const shortcut = addShortcuts[type]
  // Shows which kind of element is being worked on.
  const isActive = selected.length === 1 && selected[0]?.type === type
  const button = (
    <button
      type="button"
      onClick={() => addElement(type)}
      className={cn(
        'flex h-16 flex-col items-center justify-center gap-1.5 rounded-md border text-xs outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
        isActive && 'border-primary bg-primary text-primary-foreground hover:bg-primary/85',
      )}
    >
      <Icon className="size-4.5" strokeWidth={1.75} />
      {getElementTypeName(type)}
    </button>
  )
  if (!shortcut) return button
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>
        {m.editor_add_named({ name: getElementTypeName(type) })}
        <Kbd>{formatShortcut(shortcut)}</Kbd>
      </TooltipContent>
    </Tooltip>
  )
}
