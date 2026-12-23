import { Link } from '@tanstack/react-router'
import type { PauseReason } from '@/lib/printing'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getProblemText } from './texts'
import { usePrinters } from './use-printers'

export interface PrinterStatusProps {
  className?: string
}

/** Header chip: active printer with battery, or a "connect" link to /printers. */
export function PrinterStatus({ className }: PrinterStatusProps) {
  const { active, isLoaded } = usePrinters()
  const chip = cn(
    'flex h-8 max-w-64 min-w-0 shrink-0 items-center gap-2 rounded-full border bg-background px-3 text-[13px] whitespace-nowrap outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
    className,
  )
  if (!active) {
    // Saying "no printer" before the list is loaded would be wrong most of the time.
    if (!isLoaded) return null
    return (
      <Link to="/printers" className={cn(chip, 'border-dashed border-ring')}>
        <span className="size-2 shrink-0 rounded-full bg-border-strong" />
        {m.printer_none_connect()}
      </Link>
    )
  }
  const { printer, state, status, isSystem, problem } = active
  const stateText = problem
    ? getProblemText(problem)
    : isSystem
      ? m.printers_state_system()
      : state === 'connected'
        ? m.printers_state_connected()
        : state === 'connecting'
          ? m.printers_state_connecting()
          : m.printers_state_disconnected()
  const battery = state === 'connected' ? status.batteryPercent : undefined
  return (
    <Link to="/printers" className={chip} title={stateText}>
      <StateDot state={state} problem={problem} />
      <span className="truncate">{printer.name}</span>
      {problem ? (
        <span className="shrink-0 text-amber-700 dark:text-amber-400">· {stateText}</span>
      ) : (
        <span className="sr-only">{stateText}</span>
      )}
      {battery !== undefined && !problem && (
        <span className="text-muted-foreground">· {battery}%</span>
      )}
    </Link>
  )
}

export function StateDot({
  state,
  problem,
}: {
  state: 'disconnected' | 'connecting' | 'connected'
  problem?: PauseReason | null
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-2 shrink-0 rounded-full bg-border-strong',
        state === 'connected' && (problem ? 'bg-amber-500' : 'bg-success'),
        state === 'connecting' && 'animate-pulse bg-amber-500',
      )}
    />
  )
}
