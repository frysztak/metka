import { toast } from 'sonner'
import { isPrintError } from '@/lib/printing'
import { m } from '@/paraglide/messages'
import type { SavedPrinter } from './connections'
import { createTestSpec } from './print-spec'
import { connections, printTasks, updatePrinter } from './session'
import type { PrinterView } from './use-printers'

/** Connects after a click. The reason of a failure is shown with the printer. */
export function connectPrinter(printer: SavedPrinter): void {
  connections.connect(printer).catch(() => undefined)
}

/** Saves a change of the settings; the previous value comes back if that fails. */
export async function saveSettings(
  printer: SavedPrinter,
  changes: Parameters<typeof updatePrinter>[1],
): Promise<void> {
  try {
    const saved = await updatePrinter(printer, changes)
    if (changes.driverId !== undefined || changes.driverConfig !== undefined)
      await connections.applyModel(saved)
    if (changes.finishInterrupted !== undefined) connections.applyTuning(saved)
  } catch (error) {
    // A failed connection is shown with the printer.
    if (!isPrintError(error)) toast.error(m.printers_save_failed())
  }
}

export function printTestLabel({ printer, driver }: PrinterView): void {
  if (driver) void printTasks.start(createTestSpec(printer, driver, m.printers_test_label_name()))
}
