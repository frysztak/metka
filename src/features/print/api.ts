/**
 * Contract between the print feature and the rest of the app. Owned by the print feature;
 * other features only import from here.
 */
export interface ActivePrinterInfo {
  /** Saved printer id (printers.list row). */
  id: string
  name: string
  connected: boolean
  batteryPercent: number | null
  /** Roll the user chose (or the printer reported) for this printer, in mm. */
  roll: { widthMm: number; heightMm: number } | null
  /** Widest media the printer accepts, in mm. */
  maxWidthMm: number | null
  dpi: number | null
}

/** The printer the app would print to right now, or null when none has been added. */
export function useActivePrinter(): ActivePrinterInfo | null {
  return null
}
