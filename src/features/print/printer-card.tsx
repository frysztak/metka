import {
  BluetoothIcon,
  FlaskConicalIcon,
  type LucideIcon,
  PrinterIcon,
  Settings2Icon,
  UsbIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { getSizeName } from '@/lib/label/names'
import { formatNumber, toDisplayUnit, type UnitSystem } from '@/lib/label'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { BusyIcon } from './busy-icon'
import type { SavedPrinter, UnfinishedLabel } from './connections'
import { connectPrinter, printTestLabel } from './printer-actions'
import { StateDot } from './printer-status'
import type { Roll } from './rolls'
import { connections } from './session'
import { getUnfinishedText } from './task-texts'
import { formatTimeAgo, getErrorText, getPrinterStateText, getTransportName } from './texts'
import { type PrinterView, usePrintTask } from './use-printers'

export const transportIcons: Record<SavedPrinter['transport'], LucideIcon> = {
  bluetooth: BluetoothIcon,
  usb: UsbIcon,
  system: PrinterIcon,
  virtual: FlaskConicalIcon,
}

/** `50 × 30`: the unit does not fit and is clear from the context. */
function getShortSize(roll: Roll, units: UnitSystem): string {
  const format = (mm: number) => formatNumber(toDisplayUnit(mm, units), getLocale())
  if (roll.shape === 'rect') return `${format(roll.width)} × ${format(roll.height)}`
  return roll.shape === 'round' ? `⌀ ${format(roll.width)}` : getSizeName(roll, units)
}

/** A connected printer. */
export function PrinterCard({ view, onOpen }: { view: PrinterView; onOpen: () => void }) {
  const { printer, driver, isSystem, status, loaded, problem } = view
  const { settings } = useSettings()
  const task = usePrintTask()
  const isPrinting = task?.result === null && task.spec.printer.id === printer.id
  const scale = driver?.capabilities.density
  const stats = [
    status.batteryPercent !== undefined && {
      name: m.printers_battery(),
      value: `${status.batteryPercent}%`,
    },
    {
      name: m.printers_roll(),
      value: loaded.roll ? getShortSize(loaded.roll, settings.units) : m.printers_roll_unknown(),
    },
    scale && {
      name: m.printers_density(),
      value: `${printer.density ?? scale.default} / ${scale.max}`,
    },
  ].filter((stat) => typeof stat === 'object' && stat !== null)

  return (
    <li className="flex flex-col gap-3.5 rounded-2xl border p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <PrinterIcon className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold">
            <span className="min-w-0 break-words">{printer.name}</span>
            {printer.isDefault && <Badge variant="secondary">{m.printers_default()}</Badge>}
          </h3>
          <p
            className={cn(
              'flex items-center gap-1.5 text-[13px]',
              problem ? 'text-amber-700 dark:text-amber-400' : 'text-green-700 dark:text-green-400',
            )}
          >
            <StateDot state="connected" problem={problem} />
            {problem || isSystem || printer.transport === 'virtual'
              ? getPrinterStateText(view)
              : m.printers_connected_via({ transport: getTransportName(printer.transport) })}
          </p>
        </div>
        <SettingsButton name={printer.name} onOpen={onOpen} />
      </div>
      <dl className="grid auto-cols-fr grid-flow-col gap-2">
        {stats.map(({ name, value }) => (
          <div
            key={name}
            className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-muted p-2.5 max-[360px]:px-1.5"
          >
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="text-sm leading-snug max-[360px]:text-[13px] font-semibold break-words tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {view.unfinished && <UnfinishedNotice view={view} unfinished={view.unfinished} />}
      {!isSystem && (
        <div className="mt-auto flex gap-2">
          <Button
            variant="outline"
            className="h-11 flex-1 rounded-lg md:h-9 md:rounded-md"
            disabled={task?.result === null}
            onClick={() => printTestLabel(view)}
          >
            {m.printers_print_test()}
          </Button>
          <Button
            variant="outline"
            className="h-11 flex-1 rounded-lg md:h-9 md:rounded-md"
            disabled={isPrinting || view.unfinished?.progress != null}
            onClick={() => void connections.disconnect(printer.id)}
          >
            {m.printers_disconnect()}
          </Button>
        </div>
      )}
    </li>
  )
}

function getLastUsedText(time: number): string {
  const timeAgo = formatTimeAgo(time)
  return timeAgo ? m.printers_last_used({ time: timeAgo }) : m.printers_last_used_now()
}

/** A saved printer that is not connected. */
export function PrinterRow({ view, onOpen }: { view: PrinterView; onOpen: () => void }) {
  const { printer, driver, state, lost, error, unfinished } = view
  const task = usePrintTask()
  // Then `PrintAnnouncer` has said it.
  const isTaskError =
    task?.result === null ? task.spec.printer.id === printer.id : task?.result.error === error
  const Icon = transportIcons[printer.transport]
  const isConnecting = state === 'connecting'
  const detail = isConnecting
    ? m.printers_state_connecting()
    : !driver
      ? m.printers_model_missing()
      : lost
        ? m.printers_state_lost()
        : printer.lastConnectedAt === null
          ? m.printers_state_disconnected()
          : getLastUsedText(printer.lastConnectedAt)
  const kind =
    printer.transport === 'usb' || printer.transport === 'bluetooth' ? printer.transport : null
  return (
    <li className="flex flex-col justify-center gap-3 md:rounded-2xl md:border md:p-4">
      <div className="flex min-h-14 flex-wrap items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-medium">
            <span className="min-w-0 break-words">{printer.name}</span>
            {printer.isDefault && <Badge variant="secondary">{m.printers_default()}</Badge>}
          </h3>
          <p className={cn('text-[13px] text-muted-foreground', lost && 'text-destructive')}>
            {detail}
          </p>
        </div>
        <SettingsButton name={printer.name} onOpen={onOpen} />
        {isConnecting ? (
          <Button
            variant="outline"
            className="h-10 rounded-lg px-3.5 md:h-9 md:rounded-md"
            onClick={() => connections.cancelConnect(printer.id)}
          >
            <BusyIcon />
            {m.print_cancel()}
          </Button>
        ) : (
          <Button
            className="h-10 rounded-lg px-3.5 md:h-9 md:rounded-md"
            disabled={!driver}
            onClick={() => connectPrinter(printer)}
          >
            {lost ? m.printers_reconnect() : m.printers_connect()}
          </Button>
        )}
      </div>
      {error && !isConnecting && (
        <p
          role={isTaskError ? undefined : 'alert'}
          className="text-[13px] leading-normal text-destructive"
        >
          {getErrorText(error, kind)}
        </p>
      )}
      {unfinished && !isConnecting && (
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.printers_unfinished_title()}. {getUnfinishedText(unfinished)}
        </p>
      )}
    </li>
  )
}

/** Nothing comes out of the printer without the user asking for it: completing starts here or with a print. */
function UnfinishedNotice({
  view,
  unfinished,
}: {
  view: PrinterView
  unfinished: UnfinishedLabel
}) {
  const { progress } = unfinished
  const isPrinting = usePrintTask()?.result === null
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border p-3" data-print-unfinished>
      <output
        // `PrintAnnouncer` says it while a task is running.
        aria-live={isPrinting ? 'off' : 'polite'}
        className="block text-[13px] leading-normal"
      >
        <span className="block font-medium">
          {progress === null ? m.printers_unfinished_title() : m.print_finishing_title()}
        </span>
        <span className="text-muted-foreground">
          {progress === null
            ? `${m.printers_unfinished_status()} ${getUnfinishedText(unfinished)}`
            : m.print_finishing_hint()}
        </span>
      </output>
      {progress === null ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => void connections.finishLabel(view.printer.id)}
        >
          {m.printers_unfinished_action()}
        </Button>
      ) : (
        <Progress aria-label={m.print_progress_label()} value={Math.round(progress * 100)} />
      )}
    </div>
  )
}

function SettingsButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground max-md:size-11"
      aria-label={m.printers_settings_of({ name })}
      onClick={onOpen}
    >
      <Settings2Icon strokeWidth={1.75} />
    </Button>
  )
}
