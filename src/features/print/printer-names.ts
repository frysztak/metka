/** Names of printers in the language of the app. Call these during render, never at module level. */
import type { PrinterDriver } from '@/lib/printing'
import { m } from '@/paraglide/messages'
import type { SavedPrinter } from './connections'

/** Names of models that are not just product names. */
const modelNames: Partial<Record<string, () => string>> = {
  'generic-escpos': m.printers_model_escpos,
  'phomemo-m220-alternative': m.printers_model_m220_alternative,
  virtual: m.printers_transport_virtual,
}

export const getModelName = ({ id, name }: Pick<PrinterDriver, 'id' | 'name'>) =>
  modelNames[id]?.() ?? name

export const getVendorName = (vendor: string) =>
  vendor === 'Generic' ? m.printers_vendor_generic() : vendor

/**
 * What to call a saved printer. The server keeps the name it got in the language of whoever added the
 * printer, so as long as nobody has typed one, it is translated here; the number that tells it from
 * another printer stays.
 */
export function getPrinterName(
  printer: Pick<SavedPrinter, 'name' | 'nameIsAuto' | 'transport' | 'driverId'>,
): string {
  const { name, nameIsAuto, transport, driverId } = printer
  if (!nameIsAuto) return name
  const translated =
    transport === 'system' ? m.printers_transport_system() : modelNames[driverId ?? '']?.()
  return translated === undefined ? name : `${translated}${/ \d+$/.exec(name)?.[0] ?? ''}`
}

export const withPrinterName = <T extends SavedPrinter>(printer: T): T => {
  const name = getPrinterName(printer)
  return name === printer.name ? printer : { ...printer, name }
}
