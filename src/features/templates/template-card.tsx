import { DocumentThumbnail } from '@/features/home/label-thumbnail'
import type { LabelTemplate } from '@/lib/label/templates'
import { getSizeName } from '@/lib/label/names'
import { useSettings } from '@/lib/use-settings'

interface TemplateCardProps {
  template: LabelTemplate
  /** `compact`: the strip on Home, `full`: the Templates screen. */
  variant: 'compact' | 'full'
  disabled: boolean
  onClick: () => void
}

/** Starts a new label from a template. */
export function TemplateCard({ template, variant, disabled, onClick }: TemplateCardProps) {
  const { settings } = useSettings()
  const document = template.getDocument()
  const isFull = variant === 'full'
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 md:gap-2 data-full:md:gap-2.5"
      data-full={isFull || undefined}
    >
      <DocumentThumbnail
        document={document}
        variant={isFull ? 'muted' : 'paper'}
        className={isFull ? 'w-full md:aspect-16/10 md:rounded-xl' : 'w-full'}
      />
      {isFull ? (
        <span className="flex w-full items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium md:text-sm">
            {template.name()}
          </span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground max-md:hidden">
            {getSizeName(document.label, settings.units)}
          </span>
        </span>
      ) : (
        <span className="text-[13px] text-subtle-foreground">{template.name()}</span>
      )}
    </button>
  )
}
