import { Link } from '@tanstack/react-router'
import { PrinterIcon } from 'lucide-react'
import { usePrinterRoll } from '@/features/label-size/printer-roll'
import { getSizeName } from '@/lib/label/names'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

/** Phones only: the active printer, which the header shows on larger screens. */
export function PrinterCard() {
  const { settings } = useSettings()
  const { printer, roll } = usePrinterRoll()
  const details = printer
    ? [
        printer.connected ? m.home_printer_connected() : m.home_printer_disconnected(),
        ...(printer.batteryPercent === null ? [] : [`${printer.batteryPercent}%`]),
        ...(roll ? [getSizeName(roll, settings.units)] : []),
      ].join(' · ')
    : m.home_printer_none_body()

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
          {printer && (
            <span
              className={cn(
                'size-[7px] shrink-0 rounded-full',
                printer.connected ? 'bg-success' : 'bg-border-strong',
              )}
            />
          )}
          <span className="truncate">{details}</span>
        </span>
      </span>
      <span className="shrink-0 text-sm font-medium">
        {printer ? m.home_printer_change() : m.home_printer_connect()}
      </span>
    </Link>
  )
}
