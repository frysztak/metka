import { LayoutGridIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { m } from '@/paraglide/messages'
import { useEditorContext } from '../context'
import { Section } from '../fields'
import { AddElementSection } from './add-element'
import { ContentScalingField, OrientationField, SizeField } from './label-settings'
import { LayersList } from './layers'

export function LeftPanel() {
  const { openDialog } = useEditorContext()
  return (
    <aside
      aria-label={m.editor_left_panel()}
      className="flex w-62 shrink-0 flex-col gap-6 overflow-y-auto border-r p-4"
    >
      <AddElementSection />
      <Section title={m.editor_label()}>
        <SizeField />
        <OrientationField />
        <ContentScalingField />
      </Section>
      <Section title={m.editor_layers()}>
        <LayersList />
      </Section>
      <Button
        variant="ghost"
        className="mt-auto justify-start gap-2.5 rounded-sm text-[13px] font-normal"
        onClick={() => openDialog('templates')}
      >
        <LayoutGridIcon strokeWidth={1.75} />
        {m.nav_templates()}
      </Button>
    </aside>
  )
}
