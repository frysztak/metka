import { PlusIcon, PrinterIcon } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '@/components/layout/page-header'
import { PageMessage } from '@/components/layout/page-message'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { AddPrinterDialog } from './add-printer-dialog'
import { PrinterCard, PrinterRow } from './printer-card'
import { TaskDock } from './print-notices'
import { PrinterSettingsDialog } from './printer-settings-dialog'
import { touchTargets } from './touch'
import { usePrinters } from './use-printers'
import { VirtualPrinterPanel } from './virtual-printer-panel'

export function PrintersPage() {
  const { printers, isLoaded, error, retry } = usePrinters()
  const [isAdding, setIsAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const connected = printers.filter((view) => view.state === 'connected')
  const others = printers.filter((view) => view.state !== 'connected')
  const virtual = printers.find((view) => view.printer.transport === 'virtual')

  return (
    <div className={cn('flex flex-col gap-5.5', touchTargets)}>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <PageHeader title={m.nav_printers()} />
        </div>
        <Button className="hidden px-3.5 md:inline-flex" onClick={() => setIsAdding(true)}>
          <PlusIcon />
          {m.printers_add()}
        </Button>
      </div>

      {!isLoaded &&
        (error ? (
          <PageMessage title={m.print_error_server()}>
            <Button variant="outline" onClick={() => void retry()}>
              {m.action_retry()}
            </Button>
          </PageMessage>
        ) : (
          <Skeleton className="h-44 rounded-2xl md:max-w-sm" />
        ))}

      {isLoaded && printers.length === 0 && (
        <PageMessage title={m.printers_empty_title()} body={m.printers_empty_body()}>
          <Button className="max-md:h-11" onClick={() => setIsAdding(true)}>
            <PrinterIcon />
            {m.printers_add()}
          </Button>
        </PageMessage>
      )}

      {connected.length > 0 && (
        <section>
          <h2 className="sr-only">{m.printers_group_connected()}</h2>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3">
            {connected.map((view) => (
              <PrinterCard
                key={view.printer.id}
                view={view}
                onOpen={() => setOpenId(view.printer.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[13px] font-medium text-muted-foreground">
            {m.printers_group_saved()}
          </h2>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-2 md:grid-cols-2 md:gap-y-4 xl:grid-cols-3">
            {others.map((view) => (
              <PrinterRow
                key={view.printer.id}
                view={view}
                onOpen={() => setOpenId(view.printer.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {isLoaded && printers.length > 0 && (
        <Button
          variant="outline"
          className="h-11 rounded-lg md:hidden"
          onClick={() => setIsAdding(true)}
        >
          <PlusIcon />
          {m.printers_add()}
        </Button>
      )}

      <TaskDock />

      {virtual && <VirtualPrinterPanel view={virtual} />}

      <p className="max-w-prose text-[13px] leading-normal text-muted-foreground">
        {m.printers_footer()}
      </p>

      <AddPrinterDialog
        open={isAdding}
        onOpenChange={setIsAdding}
        // Nobody but the user knows which labels are in it.
        onAdded={(printer) => !printer.roll && setOpenId(printer.id)}
      />
      <PrinterSettingsDialog
        view={printers.find(({ printer }) => printer.id === openId) ?? null}
        onClose={() => setOpenId(null)}
      />
    </div>
  )
}
