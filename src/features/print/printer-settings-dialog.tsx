import { ChevronDownIcon, Trash2Icon, XIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { toast } from 'sonner'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { formatLength, LIMITS, parseLength, toDisplayUnit, formatNumber } from '@/lib/label'
import { getMediaTypeName } from '@/lib/label/names'
import {
  dotsToMm,
  type HeadAlignment,
  MAX_OFFSET_Y_MM,
  type PrinterDriver,
  TUNING_LIMITS,
} from '@/lib/printing'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import type { SavedPrinter } from './connections'
import { DensitySlider } from './density-slider'
import { DriverConfigFields } from './driver-config-fields'
import { useInitialFocus } from './initial-focus'
import { InfoBox } from './info-box'
import { MediaTypeSelect } from './media-type-select'
import { getModelGroups } from './model-picker'
import { printTestLabel, saveSettings } from './printer-actions'
import { RollSelect } from './roll-select'
import { type Roll, rollFromSize } from './rolls'
import { driverRegistry, removePrinter, setDefaultPrinter } from './session'
import { getModelName, getVendorName } from './printer-names'
import { TaskLine } from './task-line'
import { getAlignmentName, getSpeedName, getTransportName, getVerificationText } from './texts'
import { touchTargets } from './touch'
import { type PrinterView, usePrintTask } from './use-printers'

/** Settings of one saved printer. Every change is saved at once. */
export function PrinterSettingsDialog(props: { view: PrinterView | null; onClose: () => void }) {
  const { view, onClose } = props
  const focus = useInitialFocus()
  return (
    <Dialog open={view !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        {...focus}
        showCloseButton={false}
        className={cn(
          touchTargets,
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-140 data-nested-dialog-open:after:absolute data-nested-dialog-open:after:inset-0 data-nested-dialog-open:after:z-10 data-nested-dialog-open:after:bg-black/20',
        )}
      >
        {view && <PrinterSettings key={view.printer.id} view={view} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function PrinterSettings({ view, onClose }: { view: PrinterView; onClose: () => void }) {
  const { printer, driver, isSystem, loaded } = view
  const id = useId()
  const task = usePrintTask()
  const [isRemoving, setIsRemoving] = useState(false)
  const capabilities = driver?.capabilities ?? null
  const isPrinting = task?.result === null && task.spec.printer.id === printer.id
  const save = (changes: Parameters<typeof saveSettings>[1]) => void saveSettings(printer, changes)

  const position = driver && (
    <PositionFields
      key={`position-${printer.driverId}`}
      view={view}
      driver={driver}
      roll={loaded.roll}
      isBusy={task?.result === null}
    />
  )

  const remove = async () => {
    try {
      await removePrinter(printer.id)
      onClose()
    } catch {
      toast.error(m.printers_save_failed())
    }
  }

  return (
    <>
      <header className="flex items-start gap-3 border-b px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <DialogTitle className="text-lg break-words leading-snug font-semibold">
            {printer.name}
          </DialogTitle>
          <DialogDescription>{getTransportName(printer.transport)}</DialogDescription>
        </div>
        <DialogClose
          render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
          aria-label={m.print_close()}
        >
          <XIcon strokeWidth={1.75} />
        </DialogClose>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6">
        <TaskLine />
        <FormRow label={m.printers_name()} htmlFor={`${id}-name`}>
          <NameInput id={`${id}-name`} printer={printer} />
        </FormRow>

        {(printer.transport === 'bluetooth' || printer.transport === 'usb') && (
          <ModelField id={`${id}-model`} printer={printer} driver={driver} isLocked={isPrinting} />
        )}

        <FormRow
          label={m.print_roll()}
          htmlFor={`${id}-roll`}
          hint={loaded.isDetected ? m.printers_roll_detected_hint() : m.printers_roll_hint()}
        >
          <RollSelect
            id={`${id}-roll`}
            loaded={loaded}
            capabilities={capabilities}
            onChange={(roll) => save({ roll })}
          />
        </FormRow>

        {loaded.roll && capabilities && capabilities.mediaTypes.length > 1 && (
          <FormRow label={m.print_media_type()} htmlFor={`${id}-media`}>
            <MediaTypeSelect
              id={`${id}-media`}
              value={loaded.roll.mediaType}
              options={capabilities.mediaTypes}
              getName={getMediaTypeName}
              onChange={(mediaType) => loaded.roll && save({ roll: { ...loaded.roll, mediaType } })}
            />
          </FormRow>
        )}

        {capabilities?.density && (
          // The value starts anew with another model.
          <DensityField
            key={`density-${printer.driverId}`}
            printer={printer}
            scale={capabilities.density}
          />
        )}

        {capabilities && capabilities.speeds.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{m.print_speed()}</span>
            <SegmentedControl
              aria-label={m.print_speed()}
              value={printer.speed ?? capabilities.defaultSpeed ?? 'normal'}
              onValueChange={(speed) => save({ speed })}
              options={capabilities.speeds.map((value) => ({ value, label: getSpeedName(value) }))}
            />
          </div>
        )}

        {!driver?.capabilities.isHeadAlignmentKnown && position}

        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${id}-default`} className="flex flex-col items-start gap-0.5">
            <span className="text-[13px] font-medium">{m.printers_use_as_default()}</span>
            <span className="text-[13px] leading-normal font-normal text-muted-foreground">
              {m.printers_default_hint()}
            </span>
          </Label>
          <Switch
            id={`${id}-default`}
            checked={printer.isDefault}
            // One printer always is the default; choose another one to change it.
            disabled={printer.isDefault}
            onCheckedChange={() =>
              void setDefaultPrinter(printer.id).catch(() => toast.error(m.printers_save_failed()))
            }
          />
        </div>
        {isSystem && <InfoBox>{m.printers_system_hint()}</InfoBox>}
        {driver && (
          <AdvancedFields printer={printer} driver={driver}>
            {driver.capabilities.isHeadAlignmentKnown && position}
          </AdvancedFields>
        )}
        {isPrinting && <InfoBox>{m.printers_locked()}</InfoBox>}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-4 sm:px-6">
        {isRemoving ? (
          <>
            <p role="alert" className="text-[13px]">
              {m.printers_remove_confirm()}
            </p>
            <div className="ml-auto flex gap-2">
              <Button variant="outline" onClick={() => setIsRemoving(false)}>
                {m.print_cancel()}
              </Button>
              <Button variant="destructive" disabled={isPrinting} onClick={() => void remove()}>
                {m.printers_remove()}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              className="-ml-2.5 text-destructive hover:text-destructive"
              disabled={isPrinting}
              onClick={() => setIsRemoving(true)}
            >
              <Trash2Icon strokeWidth={1.75} />
              {m.printers_remove()}
            </Button>
            <DialogClose render={<Button className="px-3.5" />}>{m.printers_done()}</DialogClose>
          </>
        )}
      </footer>
    </>
  )
}

function FormRow(props: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={props.htmlFor} className="text-[13px] font-medium">
        {props.label}
      </Label>
      {props.children}
      {props.hint && (
        <p className="text-[13px] leading-normal text-muted-foreground">{props.hint}</p>
      )}
    </div>
  )
}

/** Saves when the user leaves the field or presses Enter. An empty name is not accepted. */
function NameInput({ id, printer }: { id: string; printer: SavedPrinter }) {
  const [name, setName] = useState(printer.name)
  // Another model may bring another name.
  const [savedName, setSavedName] = useState(printer.name)
  if (savedName !== printer.name) {
    setSavedName(printer.name)
    setName(printer.name)
  }
  const commit = () => {
    const trimmed = name.trim()
    setName(trimmed || printer.name)
    if (trimmed && trimmed !== printer.name) void saveSettings(printer, { name: trimmed })
  }
  return (
    <Input
      id={id}
      data-autofocus
      value={name}
      maxLength={LIMITS.nameLength}
      autoComplete="off"
      className="max-md:h-11"
      onChange={(event) => setName(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  )
}

function ModelField(props: {
  id: string
  printer: SavedPrinter
  driver: PrinterDriver | null
  /** Changing the model closes the connection. */
  isLocked: boolean
}) {
  const { id, printer, driver, isLocked } = props
  const kind = printer.transport === 'usb' ? 'usb' : 'bluetooth'
  const change = (driverId: string | null) => {
    if (!driverId || driverId === printer.driverId) return
    const model = driverRegistry.get(driverId)
    const suppliedLabel = model?.capabilities.suppliedLabel
    // The other settings are on the scale of the previous model.
    void saveSettings(printer, {
      driverId,
      modelName: model?.name,
      ...(!printer.roll && suppliedLabel && { roll: rollFromSize(suppliedLabel, null) }),
      driverConfig: null,
      density: null,
      speed: null,
      headAlignment: null,
      offsetXMm: null,
      offsetYMm: null,
    })
  }
  return (
    <>
      <FormRow
        label={m.printers_model()}
        htmlFor={id}
        hint={driver ? getVerificationText(driver.verification) : m.printers_model_missing()}
      >
        <Select value={driver?.id ?? null} disabled={isLocked} onValueChange={change}>
          <SelectTrigger id={id} className="w-full px-3 max-md:h-11!">
            <span className="min-w-0 flex-1 truncate text-left">
              {driver ? getModelName(driver) : m.printers_model_choose()}
            </span>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} className="max-h-80">
            {getModelGroups(kind).map(({ vendor, drivers }) => (
              <SelectGroup key={vendor}>
                <SelectLabel>{getVendorName(vendor)}</SelectLabel>
                {drivers.map((item) => (
                  <SelectItem key={item.id} value={item.id} className="pointer-coarse:min-h-11">
                    {getModelName(item)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
      {driver?.configure && (
        <DriverConfigFields
          value={printer.driverConfig ?? {}}
          isDisabled={isLocked}
          onChange={(driverConfig) => void saveSettings(printer, { driverConfig })}
        />
      )}
    </>
  )
}

function DensityField(props: {
  printer: SavedPrinter
  scale: NonNullable<PrinterDriver['capabilities']['density']>
}) {
  const { printer, scale } = props
  const [value, setValue] = useState(printer.density ?? scale.default)
  return (
    <DensitySlider
      scale={scale}
      value={value}
      onChange={setValue}
      onCommit={(density) => void saveSettings(printer, { density })}
      hint={m.printers_density_hint()}
    />
  )
}

/** For printers that do not quite behave as the driver expects. */
function AdvancedFields(props: {
  printer: SavedPrinter
  driver: PrinterDriver
  children?: ReactNode
}) {
  const { printer, driver, children } = props
  const id = useId()
  const { reports } = driver.capabilities
  const ble = printer.transport === 'bluetooth' ? driver.ble : null
  return (
    <details className="group rounded-xl border">
      <summary className="flex pointer-coarse:min-h-11 cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {m.printers_advanced()}
        <ChevronDownIcon
          className="size-4 text-muted-foreground group-open:rotate-180"
          strokeWidth={1.75}
          aria-hidden
        />
      </summary>
      <div className="flex flex-col gap-4 px-4 pb-4">
        {(reports.cover || reports.paper) && (
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor={`${id}-status`} className="flex flex-col items-start gap-0.5">
              <span className="text-[13px] leading-normal font-medium">
                {m.printers_ignore_status()}
              </span>
              <span className="text-[13px] leading-normal font-normal text-muted-foreground">
                {m.printers_ignore_status_hint()}
              </span>
            </Label>
            <Switch
              id={`${id}-status`}
              checked={printer.ignoreStatus}
              onCheckedChange={(ignoreStatus) => void saveSettings(printer, { ignoreStatus })}
            />
          </div>
        )}
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${id}-finish`} className="flex flex-col items-start gap-0.5">
            <span className="text-[13px] leading-normal font-medium">
              {m.printers_finish_interrupted()}
            </span>
            <span className="text-[13px] leading-normal font-normal text-muted-foreground">
              {m.printers_finish_interrupted_hint()}
            </span>
          </Label>
          <Switch
            id={`${id}-finish`}
            checked={printer.finishInterrupted}
            onCheckedChange={(finishInterrupted) =>
              void saveSettings(printer, { finishInterrupted })
            }
          />
        </div>
        {ble && (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 items-end gap-3">
              <NumberField
                label={m.printers_chunk_size()}
                value={printer.bleChunkSize}
                fallback={ble.chunkSize}
                limits={TUNING_LIMITS.chunkSize}
                onChange={(bleChunkSize) => void saveSettings(printer, { bleChunkSize })}
              />
              <NumberField
                label={m.printers_chunk_delay()}
                value={printer.bleChunkDelayMs}
                fallback={ble.chunkDelayMs}
                limits={TUNING_LIMITS.chunkDelayMs}
                onChange={(bleChunkDelayMs) => void saveSettings(printer, { bleChunkDelayMs })}
              />
            </div>
            <p className="text-[13px] leading-normal text-muted-foreground">
              {m.printers_chunk_hint()}
            </p>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <NumberField
            label={m.printers_copy_delay()}
            value={printer.copyDelayMs}
            fallback={driver.copyDelayMs ?? 0}
            limits={TUNING_LIMITS.copyDelayMs}
            onChange={(copyDelayMs) => void saveSettings(printer, { copyDelayMs })}
          />
          <p className="text-[13px] leading-normal text-muted-foreground">
            {m.printers_copy_delay_hint()}
          </p>
        </div>
        {children}
      </div>
    </details>
  )
}

/** A whole number; empty means the driver's value. */
function NumberField(props: {
  label: string
  value: number | null
  fallback: number
  limits: { min: number; max: number }
  onChange: (value: number | null) => void
}) {
  const { label, value, fallback, limits, onChange } = props
  const id = useId()
  const [text, setText] = useState(value === null ? '' : String(value))
  const commit = () => {
    const next =
      text === '' ? null : Math.min(limits.max, Math.max(limits.min, Number.parseInt(text, 10)))
    setText(next === null ? '' : String(next))
    if (next !== value) onChange(next)
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </Label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={text}
        placeholder={m.printers_number_default({ value: fallback })}
        className="max-md:h-11"
        onChange={(event) => setText(event.target.value.replaceAll(/\D/g, '').slice(0, 5))}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
      />
    </div>
  )
}

/** Where on the print head the roll sits, found out with a printed ruler. */
function PositionFields(props: {
  view: PrinterView
  driver: PrinterDriver
  roll: Roll | null
  isBusy: boolean
}) {
  const { view, driver, roll, isBusy } = props
  const { printer } = view
  const { settings } = useSettings()
  const id = useId()
  const { headWidthDots, dpi, headAlignment, rotation } = driver.capabilities
  const headMm = dotsToMm(headWidthDots, dpi)
  const isSideways = roll?.shape === 'tape' || rotation % 180 !== 0
  const rollMm = roll ? (isSideways ? roll.height : roll.width) : null
  const slack = rollMm === null ? null : Math.max(0, headMm - rollMm)
  const starts: Record<HeadAlignment, number> | null =
    slack === null ? null : { left: 0, center: slack / 2, right: slack, none: 0 }
  // Always millimetres: that is what the ruler on the test label shows.
  const getRange = (alignment: HeadAlignment) =>
    starts && rollMm !== null
      ? `${Math.round(starts[alignment])}–${Math.round(Math.min(headMm, starts[alignment] + rollMm))}`
      : null
  const canPrint = view.state === 'connected' && !isBusy

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-title`} className="text-[13px] font-medium">
          {m.printers_position()}
        </h3>
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.printers_position_body()}
        </p>
      </div>
      <SegmentedControl
        aria-label={m.printers_position()}
        value={printer.headAlignment ?? headAlignment}
        onValueChange={(next) => void saveSettings(printer, { headAlignment: next })}
        options={(['left', 'center', 'right', 'none'] as const).map((value) => ({
          value,
          label: getAlignmentName(value),
        }))}
      />
      <ol className="flex list-decimal flex-col gap-1 pl-4 text-[13px] leading-normal text-muted-foreground">
        <li>{m.printers_position_step_print()}</li>
        <li>
          {roll && slack !== null && slack >= 1
            ? m.printers_position_step_read({
                left: getRange('left') ?? '',
                center: getRange('center') ?? '',
                right: getRange('right') ?? '',
              })
            : roll
              ? m.printers_position_step_full()
              : m.printers_position_step_no_roll()}
        </li>
        <li>{m.printers_position_step_offset()}</li>
        <li>{m.printers_position_step_offset_feed()}</li>
      </ol>
      <div className="flex flex-wrap items-end gap-3">
        <OffsetField
          label={m.printers_offset({ unit: settings.units })}
          valueMm={printer.offsetXMm ?? 0}
          maxMm={100}
          onCommit={(offsetXMm) => void saveSettings(printer, { offsetXMm })}
        />
        <OffsetField
          label={m.printers_offset_feed({ unit: settings.units })}
          valueMm={printer.offsetYMm ?? 0}
          maxMm={MAX_OFFSET_Y_MM}
          onCommit={(offsetYMm) => void saveSettings(printer, { offsetYMm })}
        />
        <Button
          variant="outline"
          className="max-md:h-11"
          disabled={!canPrint}
          onClick={() => printTestLabel(view)}
        >
          {m.printers_print_test()}
        </Button>
      </div>
      {view.state !== 'connected' && (
        <p className="text-[13px] text-muted-foreground">{m.printers_test_needs_connection()}</p>
      )}
    </section>
  )
}

/** A distance in either direction, saved when the field is left. */
function OffsetField(props: {
  label: string
  valueMm: number
  /** In both directions. */
  maxMm: number
  onCommit: (mm: number) => void
}) {
  const { label, valueMm, maxMm, onCommit } = props
  const { settings } = useSettings()
  const id = useId()
  const format = (mm: number) => formatNumber(toDisplayUnit(mm, settings.units), getLocale())
  const [text, setText] = useState(() => format(valueMm))
  const commit = () => {
    // The text is rounded, so an untouched one must not replace the exact value.
    if (text === format(valueMm)) return
    const mm = parseSignedLength(text, settings.units)
    const next = mm === null ? valueMm : Math.min(maxMm, Math.max(-maxMm, mm))
    setText(format(next))
    if (next !== valueMm) onCommit(next)
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </Label>
      <Input
        id={id}
        value={text}
        autoComplete="off"
        className="w-28 max-md:h-11"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
      />
    </div>
  )
}

/** People type a minus sign in several ways. */
function parseSignedLength(text: string, units: Parameters<typeof formatLength>[1]) {
  return parseLength(text.replace(/[−–]/, '-').replace(/^\s*\+/, ''), units)
}
