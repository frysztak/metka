import { Link } from '@tanstack/react-router'
import { PrinterIcon } from 'lucide-react'
import { getRollSizeName, usePrinterRoll } from '@/features/label-size/printer-roll'
import { getPrinterStateText, StateDot } from '@/features/print/api'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

/** Phones only: the active printer, which the header shows on larger screens. */
export function PrinterCard() {
  const { settings } = useSettings()
  const { printer, roll } = usePrinterRoll()
  const problem = printer?.problem ?? null
  // Like in the header, a problem takes the place of the battery.
  const battery = problem ? null : (printer?.batteryPercent ?? null)
  const details = [
    ...(battery === null ? [] : [`${battery}%`]),
    ...(roll ? [getRollSizeName(roll, settings.units)] : []),
  ]

  return (
    <Link
      to="/printers"
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3.5 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden',
        !printer && 'border-dashed border-ring',
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
        <PrinterIcon className="size-5" strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-medium">
          {printer?.name ?? m.home_printer_none()}
        </span>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {printer && <StateDot state={printer.state} problem={problem} />}
          <span className="truncate">
            {printer ? (
              <>
                <span className={cn(problem && 'text-amber-700 dark:text-amber-400')}>
                  {getPrinterStateText(printer)}
                </span>
                {details.map((detail) => ` · ${detail}`)}
              </>
            ) : (
              m.home_printer_none_body()
            )}
          </span>
        </span>
      </span>
      <span className="shrink-0 text-sm font-medium">
        {printer ? m.home_printer_change() : m.home_printer_connect()}
      </span>
    </Link>
  )
}
