import { DownloadIcon, XIcon } from 'lucide-react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useId, useRef, useState } from 'react'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import type { LabelDocument } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import { type ExportResolution, exportResolutions, getExportResolution } from '@/lib/label/render'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { exportLabel, type ExportFormat, exportFormats } from './export-label'

export interface ExportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: { name: string; document: LabelDocument }
}

/** Export a label as PNG, PDF, SVG or a Metka JSON file. */
export function ExportDialog({ open, onOpenChange, label }: ExportDialogProps) {
  const { units } = useSettings().settings
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-150"
      >
        <header className="flex shrink-0 items-start gap-3 px-6 pt-5">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <DialogTitle className="text-lg leading-snug font-semibold">
              {m.export_title()}
            </DialogTitle>
            <DialogDescription className="truncate">
              {label.name} · {getSizeName(label.document.label, units)}
            </DialogDescription>
          </div>
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.export_close()}
                className="text-muted-foreground max-lg:size-11 pointer-coarse:size-11"
              >
                <XIcon strokeWidth={1.75} />
              </Button>
            }
          />
        </header>
        <ExportForm label={label} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

const formatTexts: Record<ExportFormat, { name: () => string; description: () => string }> = {
  png: { name: m.export_png, description: m.export_png_hint },
  pdf: { name: m.export_pdf, description: m.export_pdf_hint },
  svg: { name: m.export_svg, description: m.export_svg_hint },
  json: { name: m.export_json, description: m.export_json_hint },
}

/** Rendered only while the dialog is open, so every time it starts with the defaults. */
function ExportForm({ label, onDone }: Pick<ExportDialogProps, 'label'> & { onDone: () => void }) {
  const [format, setFormat] = useState<ExportFormat>('png')
  const [wantedDpi, setWantedDpi] = useState<ExportResolution>(exportResolutions[0])
  const [isMonochrome, setMonochrome] = useState(true)
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const id = useId()
  const isBusy = status === 'busy'
  const resolutions = exportResolutions.filter(
    (value) => getExportResolution(label.document, value) === value,
  )
  const dpi = getExportResolution(label.document, wantedDpi)
  const isRaster = format === 'png' || format === 'pdf'

  // The state only follows with the next render, too late for a double click.
  const isRunning = useRef(false)
  const start = async () => {
    if (isRunning.current) return
    isRunning.current = true
    setStatus('busy')
    try {
      await exportLabel(label, { format, dpi, monochrome: isMonochrome })
      onDone()
    } catch (error) {
      console.error(error)
      setStatus('failed')
      isRunning.current = false
    }
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-6 py-5 sm:min-h-83">
        <RadioGroup
          aria-label={m.export_format()}
          value={format}
          disabled={isBusy}
          onValueChange={(value: ExportFormat) => {
            setFormat(value)
            setStatus('idle')
          }}
          className="grid grid-cols-2 gap-2.5"
        >
          {exportFormats.map((value) => (
            <Radio.Root
              key={value}
              value={value}
              nativeButton
              // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- gets the children below
              render={<button type="button" />}
              className="flex min-h-19 cursor-default flex-col gap-1 rounded-lg border px-3.5 py-3 text-left outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:shadow-[inset_0_0_0_0.5px_var(--color-primary),0_0_0_3px_var(--color-border)]"
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-semibold">{formatTexts[value].name()}</span>
                <span className="font-mono text-xs text-muted-foreground">.{value}</span>
              </span>
              <span className="text-[13px] text-muted-foreground">
                {formatTexts[value].description()}
              </span>
            </Radio.Root>
          ))}
        </RadioGroup>

        {isRaster && (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span className="text-sm font-medium">{m.export_resolution()}</span>
              <div className="w-full sm:w-67.5">
                <SegmentedControl
                  aria-label={m.export_resolution()}
                  value={String(dpi)}
                  onValueChange={(value) =>
                    setWantedDpi(resolutions.find((dots) => String(dots) === value) ?? dpi)
                  }
                  options={resolutions.map((value) => ({
                    value: String(value),
                    label: `${value} dpi`,
                  }))}
                />
              </div>
              {resolutions.length < exportResolutions.length && (
                <p className="w-full text-[13px] text-muted-foreground">
                  {m.export_resolution_limited({ dpi: resolutions.at(-1) ?? dpi })}
                </p>
              )}
            </div>
            <div className="flex items-center justify-between gap-4">
              <label htmlFor={id} className="flex flex-col gap-0.5 text-sm font-medium">
                {m.export_monochrome()}
                <span className="text-[13px] font-normal text-muted-foreground">
                  {m.export_monochrome_hint()}
                </span>
              </label>
              <Switch
                id={id}
                checked={isMonochrome}
                className="pointer-coarse:after:-inset-y-3.5"
                onCheckedChange={setMonochrome}
              />
            </div>
          </div>
        )}
        {format === 'json' && (
          <p className="rounded-lg bg-muted px-3.5 py-3 text-[13px] leading-normal text-subtle-foreground">
            {m.export_json_note()}
          </p>
        )}
        {format === 'svg' && (
          <p className="rounded-lg bg-muted px-3.5 py-3 text-[13px] leading-normal text-subtle-foreground">
            {m.export_svg_note()}
          </p>
        )}
        {status === 'failed' && (
          <p role="alert" className="text-[13px] text-destructive">
            {m.export_failed()}
          </p>
        )}
      </div>
      <footer className="flex shrink-0 justify-end gap-2.5 border-t px-6 py-4">
        <DialogClose
          render={
            <Button
              variant="outline"
              className="h-9.5 px-4 shadow-none max-lg:h-11 pointer-coarse:h-11"
            >
              {m.export_cancel()}
            </Button>
          }
        />
        <Button
          className="h-9.5 gap-2 px-4 data-disabled:opacity-50 max-lg:h-11 pointer-coarse:h-11"
          disabled={isBusy}
          focusableWhenDisabled
          onClick={() => void start()}
        >
          {isBusy ? <Spinner aria-hidden="true" /> : <DownloadIcon strokeWidth={1.75} />}
          {m.export_action({ extension: `.${format}` })}
        </Button>
      </footer>
    </>
  )
}
