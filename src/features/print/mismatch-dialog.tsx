import { TriangleAlertIcon } from 'lucide-react'
import { useId } from 'react'
import { AlertDialog, AlertDialogContent } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { LabelDefinition } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { Notice } from './notice'
import type { Roll } from './rolls'
import { touchTargets } from './touch'

/** "Different roll loaded", before printing. */
export function MismatchDialog(props: {
  label: LabelDefinition
  /** `null` closes the dialog. */
  roll: Roll | null
  onClose: () => void
  onPrintAnyway: () => void
  onFit: (roll: Roll) => void
}) {
  const { label, roll, onClose, onPrintAnyway, onFit } = props
  const { settings } = useSettings()
  const id = useId()
  return (
    <AlertDialog open={roll !== null} onOpenChange={(open) => !open && onClose()}>
      {roll && (
        <AlertDialogContent
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-body`}
          className={cn(
            touchTargets,
            'gap-3.5 p-5 data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-md',
          )}
        >
          <Notice
            tone="warning"
            icon={TriangleAlertIcon}
            title={m.print_mismatch_title()}
            titleId={`${id}-title`}
            body={m.print_mismatch_body({
              label: getSizeName(label, settings.units),
              roll: getSizeName(roll, settings.units),
            })}
            bodyId={`${id}-body`}
          >
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" className="px-3 text-[13px]" onClick={onClose}>
                {m.print_cancel()}
              </Button>
              <Button variant="outline" className="px-3 text-[13px]" onClick={onPrintAnyway}>
                {m.print_anyway()}
              </Button>
              <Button className="px-3 text-[13px]" onClick={() => onFit(roll)}>
                {m.print_fit_to({ size: getSizeName(roll, settings.units) })}
              </Button>
            </div>
          </Notice>
        </AlertDialogContent>
      )}
    </AlertDialog>
  )
}
