import { MinusIcon, PlusIcon, PrinterIcon, XIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
} from '@/components/ui/select'
import { formatLength, type LabelDocument } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import { prepareLabel } from '@/lib/label/render'
import { isPrintError, MAX_COPIES, type PrinterDriver, type PrintSpeed } from '@/lib/printing'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { AddPrinterDialog } from './add-printer-dialog'
import { BusyIcon } from './busy-icon'
import type { SavedPrinter } from './connections'
import { DensitySlider } from './density-slider'
import { InfoBox } from './info-box'
import { useInitialFocus } from './initial-focus'
import { MismatchDialog } from './mismatch-dialog'
import { PrintIssues, usePrintIssues } from './print-issues'
import { PrintPreview } from './print-preview'
import { createLabelSpec } from './print-spec'
import { saveSettings } from './printer-actions'
import { StateDot } from './printer-status'
import { RollSelect } from './roll-select'
import { fitToRoll, getLoadedRoll, getPrintSize, matchesRoll, type Roll } from './rolls'
import { connections, printTasks } from './session'
import { printWithSystem, SYSTEM_DPI } from './system-print'
import { TaskLine } from './task-line'
import { getUnfinishedText } from './task-texts'
import { getErrorText, getSpeedName, getTransportName } from './texts'
import { touchTargets } from './touch'
import { type PrinterView, usePrinters, usePrintTask } from './use-printers'

export interface PrintDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** `id` is null for a document that is not stored (for example a template preview). */
  label: { id: string | null; name: string; document: LabelDocument }
}

/** For the preview without a printer, and for system printers, whose resolution is unknown. */
const PREVIEW_DPI = 203
const ADD_PRINTER = 'add'

/** Print dialog with preview, printer, roll, copies, density and speed. */
export function PrintDialog({ open, onOpenChange, label }: PrintDialogProps) {
  const focus = useInitialFocus()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...focus}
        showCloseButton={false}
        className={cn(
          touchTargets,
          'flex flex-col gap-0 overflow-hidden rounded-2xl p-0 max-md:inset-0 max-md:h-dvh max-md:max-w-none max-md:translate-0 max-md:rounded-none max-md:ring-0 md:h-160 md:max-h-[calc(100dvh-2rem)] md:max-w-[min(1000px,calc(100%-2rem))] data-nested-dialog-open:after:absolute data-nested-dialog-open:after:inset-0 data-nested-dialog-open:after:z-10 data-nested-dialog-open:after:bg-black/20',
        )}
      >
        <PrintForm isOpen={open} label={label} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PrintForm(props: {
  isOpen: boolean
  label: PrintDialogProps['label']
  onClose: () => void
}) {
  const { isOpen, label, onClose } = props
  const { document } = label
  const { settings } = useSettings()
  const { units } = settings
  const { printers, active, isLoaded } = usePrinters()
  const task = usePrintTask()
  const id = useId()
  const [isAdding, setIsAdding] = useState(false)
  // As typed; `null` copies while that is no possible number.
  const [copiesText, setCopiesText] = useState('1')
  const copies = parseCopies(copiesText)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [mismatch, setMismatch] = useState<Roll | null>(null)
  // Belongs to a printer: another one has its own values.
  const [draft, setDraft] = useState<PrintDraft | null>(null)

  useEffect(() => {
    // The report on the last print would cover the buttons.
    const outcome = printTasks.getSnapshot()?.result?.outcome
    if (outcome === 'completed' || outcome === 'cancelled') printTasks.dismiss()
  }, [])

  // Ends what the buttons have started. The form stays mounted while the dialog fades out.
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => {
    if (isOpen) return () => attempt.current?.abort()
  }, [isOpen])
  const startAttempt = () => {
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    return controller.signal
  }

  const driver = active?.driver ?? null
  const capabilities = driver?.capabilities ?? null
  const chosen = draft?.printerId === active?.printer.id ? draft : null
  const issues = usePrintIssues(document, capabilities?.dpi ?? SYSTEM_DPI)
  const density =
    chosen?.density ?? active?.printer.density ?? capabilities?.density?.default ?? null
  const speed = chosen?.speed ?? active?.printer.speed ?? capabilities?.defaultSpeed ?? null
  const isPrinting = task?.result === null

  const change = (values: Partial<PrintDraft>) => {
    if (active) setDraft({ density, speed, ...values, printerId: active.printer.id })
  }

  const printSystem = async (fitTo?: Roll) => {
    if (copies === null) return
    const signal = startAttempt()
    setIsBusy(true)
    setError(null)
    try {
      const source = fitTo ? fitToRoll(await prepareLabel(document), fitTo) : document
      await printWithSystem(source, copies, signal)
      if (!signal.aborted) onClose()
    } catch (cause) {
      if (!signal.aborted) setError(cause)
    } finally {
      setIsBusy(false)
    }
  }

  const print = async (view: PrinterView, choice: { anyway?: boolean; fitTo?: Roll } = {}) => {
    setMismatch(null)
    setError(null)
    if (copies === null) return
    const mayMismatch = choice.anyway || choice.fitTo !== undefined || !settings.warnOnRollMismatch
    if (!mayMismatch && !matchesRoll(document.label, view.loaded)) {
      setMismatch(view.loaded.roll)
      return
    }
    if (view.isSystem) {
      await printSystem(choice.fitTo)
      return
    }
    if (!view.driver) return
    const printer: SavedPrinter = { ...view.printer, density, speed }
    const signal = startAttempt()
    setIsBusy(true)
    try {
      // First, so that a chooser still counts as opened by the click.
      const connection = await connections.connect(view.printer, { signal })
      if (signal.aborted) return
      const loaded = getLoadedRoll(printer.roll, connection.status)
      if (!mayMismatch && !matchesRoll(document.label, loaded)) {
        setMismatch(loaded.roll)
        return
      }
    } catch (cause) {
      const isWanted = signal.aborted || (isPrintError(cause) && cause.code === 'chooser-cancelled')
      if (!isWanted) setError(cause)
      return
    } finally {
      setIsBusy(false)
    }
    if (density !== view.printer.density || speed !== view.printer.speed)
      void saveSettings(view.printer, { density, speed })
    void printTasks.start(
      createLabelSpec({
        printer,
        driver: view.driver,
        label,
        copies,
        // A label that fits by our rules may still differ from the reported size, e.g. on a
        // continuous roll. Only what has not been checked here is left to the printing library.
        ignoreMediaMismatch: mayMismatch || view.loaded.isDetected,
        fitTo: choice.fitTo,
      }),
    )
    onClose()
  }

  const kind =
    active?.printer.transport === 'usb' || active?.printer.transport === 'bluetooth'
      ? active.printer.transport
      : null
  const errorText = error
    ? isPrintError(error)
      ? getErrorText(error, kind)
      : m.print_error_invalid_job()
    : null
  const warning = driver && getSizeWarning(document, driver)

  return (
    <>
      <header className="flex h-18 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <DialogTitle className="text-lg leading-snug font-semibold">
            {m.print_title()}
          </DialogTitle>
          <DialogDescription className="truncate text-[13px]">
            {label.name} · {getSizeName(document.label, units)}
          </DialogDescription>
        </div>
        <DialogClose
          render={
            <Button variant="ghost" size="icon" className="text-muted-foreground max-md:size-11" />
          }
          aria-label={m.print_close()}
        >
          <XIcon strokeWidth={1.75} />
        </DialogClose>
      </header>

      <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto">
        <PreviewPane
          document={document}
          name={label.name}
          dpi={capabilities?.dpi ?? PREVIEW_DPI}
          caption={
            capabilities
              ? m.print_preview_caption({ dpi: capabilities.dpi })
              : m.print_preview_plain()
          }
        />

        <div className="flex shrink-0 flex-col gap-5 p-4 md:w-95 md:overflow-y-auto md:border-l md:p-6">
          {isLoaded && !active ? (
            <NoPrinter
              isBusy={isBusy}
              canPrint={copies !== null}
              onAdd={() => setIsAdding(true)}
              onSystemPrint={() => void printSystem()}
            />
          ) : (
            active && (
              <>
                <PrinterField
                  id={`${id}-printer`}
                  active={active}
                  printers={printers}
                  onAdd={() => setIsAdding(true)}
                />
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-roll`} className="text-[13px] font-medium">
                    {m.print_roll()}
                  </Label>
                  <RollSelect
                    id={`${id}-roll`}
                    loaded={active.loaded}
                    capabilities={capabilities}
                    label={document.label}
                    onChange={(roll) => void saveSettings(active.printer, { roll })}
                  />
                </div>
              </>
            )
          )}

          <CopiesField text={copiesText} onChange={setCopiesText} />

          {capabilities?.density && density !== null && (
            <DensitySlider
              scale={capabilities.density}
              value={density}
              onChange={(value) => change({ density: value })}
              // Saved with the first print.
              hint={active?.printer.density === null ? m.print_density_first() : undefined}
            />
          )}
          {capabilities && capabilities.speeds.length > 0 && speed && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">{m.print_speed()}</span>
              <SegmentedControl
                aria-label={m.print_speed()}
                value={speed}
                onValueChange={(value) => change({ speed: value })}
                options={capabilities.speeds.map((value) => ({
                  value,
                  label: getSpeedName(value),
                }))}
              />
            </div>
          )}
        </div>
      </div>

      {/* Outside of the scrolling part: a reason not to print has to be seen. */}
      <div className="flex max-h-1/3 shrink-0 flex-col gap-2 overflow-y-auto border-t px-4 py-3 empty:hidden md:px-6">
        {warning && (
          <InfoBox>
            {warning.text({
              size: formatLength(warning.sizeMm, units, getLocale()),
              limit: formatLength(warning.limitMm, units, getLocale()),
            })}
          </InfoBox>
        )}
        {active && !active.isSystem && !driver && (
          <InfoBox isError>{m.printers_model_missing()}</InfoBox>
        )}
        {active?.unfinished && !isPrinting && (
          <InfoBox>{getUnfinishedText(active.unfinished)}</InfoBox>
        )}
        {errorText && <InfoBox isError>{errorText}</InfoBox>}
        <PrintIssues id={`${id}-issues`} document={document} issues={issues} />
        <TaskLine />
      </div>

      <footer className="flex h-18 shrink-0 items-center justify-end gap-2.5 border-t px-4 pb-[env(safe-area-inset-bottom)] md:px-6">
        <DialogClose
          render={<Button variant="outline" className="h-9.5 px-4 max-md:h-11 max-md:flex-1" />}
        >
          {m.print_cancel()}
        </DialogClose>
        <Button
          className="h-9.5 gap-2 px-4 max-md:h-11 max-md:flex-2"
          aria-describedby={issues.length > 0 ? `${id}-issues` : undefined}
          disabled={
            !active || copies === null || isBusy || isPrinting || (!active.isSystem && !driver)
          }
          onClick={() => active && void print(active)}
        >
          {isBusy ? <BusyIcon /> : <PrinterIcon strokeWidth={1.75} />}
          {isBusy && !active?.isSystem
            ? m.printers_state_connecting()
            : copies === null
              ? m.print_title()
              : m.print_submit({ count: copies })}
        </Button>
      </footer>

      <AddPrinterDialog open={isAdding} onOpenChange={setIsAdding} />
      <MismatchDialog
        label={document.label}
        roll={mismatch}
        onClose={() => setMismatch(null)}
        onPrintAnyway={() => active && void print(active, { anyway: true })}
        onFit={(roll) => active && void print(active, { fitTo: roll })}
      />
    </>
  )
}

interface PrintDraft {
  printerId: string
  density: number | null
  speed: PrintSpeed | null
}

/** Whether a label is outside of what the printer is made for, by its data sheet or the experience of its owners. */
function getSizeWarning(document: LabelDocument, { capabilities }: PrinterDriver) {
  const { acrossMm, alongMm } = getPrintSize(document.label, capabilities.rotation)
  const { mediaWidthMm, mediaLengthMm, safeLengthMm = mediaLengthMm.max } = capabilities
  if (acrossMm < mediaWidthMm.min)
    return { text: m.print_too_narrow, sizeMm: acrossMm, limitMm: mediaWidthMm.min }
  if (acrossMm > mediaWidthMm.max)
    return { text: m.print_too_wide, sizeMm: acrossMm, limitMm: mediaWidthMm.max }
  if (alongMm > mediaLengthMm.max)
    return { text: m.print_too_long, sizeMm: alongMm, limitMm: mediaLengthMm.max }
  if (alongMm > safeLengthMm)
    return { text: m.print_long_unreliable, sizeMm: alongMm, limitMm: safeLengthMm }
  return null
}

function PreviewPane(props: {
  document: LabelDocument
  name: string
  dpi: number
  caption: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3.5 bg-[#fafafa] bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-size-[16px_16px] p-6 max-md:h-64 max-md:flex-none max-md:border-b dark:bg-[#18181b]"
    >
      {room && (
        <PrintPreview
          document={props.document}
          dpi={props.dpi}
          name={props.name}
          maxWidth={room.width}
          // Leaves space for the caption.
          maxHeight={room.height - 40}
        />
      )}
      <span className="rounded-sm bg-[#fafafa] px-1.5 text-xs text-muted-foreground dark:bg-[#18181b]">
        {props.caption}
      </span>
    </div>
  )
}

const getOptionName = ({ printer }: PrinterView) =>
  printer.transport === 'system' || printer.transport === 'virtual'
    ? printer.name
    : `${printer.name} · ${getTransportName(printer.transport)}`

function PrinterField(props: {
  id: string
  active: PrinterView
  printers: PrinterView[]
  onAdd: () => void
}) {
  const { id, active, printers, onAdd } = props
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[13px] font-medium">
        {m.print_printer()}
      </Label>
      <Select
        value={active.printer.id}
        onValueChange={(value) => {
          if (value === ADD_PRINTER) onAdd()
          else if (value) connections.select(value)
        }}
      >
        <SelectTrigger id={id} data-autofocus className="h-9.5! w-full gap-2 px-3 max-md:h-11!">
          <StateDot state={active.state} problem={active.problem} />
          <span className="min-w-0 flex-1 truncate text-left">{getOptionName(active)}</span>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {printers.map((view) => (
            <SelectItem
              key={view.printer.id}
              value={view.printer.id}
              className="pointer-coarse:min-h-11"
            >
              <span className="flex items-center gap-2">
                <StateDot state={view.state} problem={view.problem} />
                {getOptionName(view)}
              </span>
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={ADD_PRINTER} className="pointer-coarse:min-h-11">
            <PlusIcon />
            {m.print_add_printer()}
          </SelectItem>
        </SelectContent>
      </Select>
      {active.state === 'disconnected' && (
        <p className="text-xs leading-normal text-muted-foreground">
          {active.printer.transport === 'bluetooth'
            ? m.print_will_connect_bluetooth()
            : m.print_will_connect()}
        </p>
      )}
    </div>
  )
}

function NoPrinter(props: {
  isBusy: boolean
  canPrint: boolean
  onAdd: () => void
  onSystemPrint: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border-strong p-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{m.print_no_printer_title()}</h3>
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.print_no_printer_body()}
        </p>
      </div>
      <Button data-autofocus className="max-md:h-11" onClick={props.onAdd}>
        <PlusIcon />
        {m.printers_add()}
      </Button>
      <Button
        variant="outline"
        className="max-md:h-11"
        disabled={props.isBusy || !props.canPrint}
        onClick={props.onSystemPrint}
      >
        {props.isBusy && <BusyIcon />}
        {m.print_with_system()}
      </Button>
    </div>
  )
}

/** `null` if it is not a number of copies one can print. */
function parseCopies(text: string): number | null {
  const copies = Number(text)
  return copies >= 1 && copies <= MAX_COPIES ? copies : null
}

function CopiesField({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const id = useId()
  const copies = Number(text)
  const isValid = parseCopies(text) !== null
  const step = (by: number) => onChange(String(Math.min(MAX_COPIES, Math.max(1, copies + by))))
  const button =
    'flex h-full w-9 items-center justify-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40 max-md:w-11 pointer-coarse:w-11'
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-[13px] font-medium">
          {m.print_copies()}
        </Label>
        <div
          className={cn(
            'flex h-9 items-center overflow-hidden rounded-md border max-md:h-11 pointer-coarse:h-11.5',
            !isValid && 'border-destructive',
          )}
        >
          <button
            type="button"
            aria-label={m.print_copies_fewer()}
            disabled={copies <= 1}
            className={button}
            onClick={() => step(-1)}
          >
            <MinusIcon className="size-4" strokeWidth={1.75} />
          </button>
          <input
            id={id}
            inputMode="numeric"
            autoComplete="off"
            value={text}
            aria-invalid={!isValid}
            aria-describedby={isValid ? undefined : `${id}-error`}
            className="h-full w-11 bg-transparent text-center text-sm tabular-nums outline-none focus-visible:bg-accent"
            onChange={(event) => onChange(event.target.value.replaceAll(/\D/g, '').slice(0, 4))}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
              event.preventDefault()
              step(event.key === 'ArrowUp' ? 1 : -1)
            }}
          />
          <button
            type="button"
            aria-label={m.print_copies_more()}
            disabled={copies >= MAX_COPIES}
            className={button}
            onClick={() => step(1)}
          >
            <PlusIcon className="size-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
      {!isValid && (
        <p id={`${id}-error`} role="alert" className="text-right text-[13px] text-destructive">
          {m.print_copies_range({ max: MAX_COPIES })}
        </p>
      )}
    </div>
  )
}
