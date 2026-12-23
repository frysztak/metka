import { usePrinters } from './use-printers'
import type { Roll } from './rolls'

/**
 * Contract between the print feature and the rest of the app. Owned by the print feature;
 * other features only import from here.
 */
export interface ActivePrinterInfo {
  /** Saved printer id (printers.list row). */
  id: string
  name: string
  /** Always true for system printers. */
  connected: boolean
  batteryPercent: number | null
  /**
   * Roll the user chose (or the printer reported) for this printer, in mm. Sizes as in
   * `LabelDefinition`: for a tape `heightMm` is its width and `widthMm` means nothing.
   */
  roll: {
    widthMm: number
    heightMm: number
    shape: Roll['shape']
    mediaType: Roll['mediaType']
  } | null
  /** Widest media the printer accepts, in mm. */
  maxWidthMm: number | null
  dpi: number | null
}

/** The printer the app would print to right now, or null when none has been added. */
export function useActivePrinter(): ActivePrinterInfo | null {
  const { active } = usePrinters()
  if (!active) return null
  const { printer, driver, state, status, loaded } = active
  const isConnected = state === 'connected'
  return {
    id: printer.id,
    name: printer.name,
    connected: isConnected,
    batteryPercent: isConnected ? (status.batteryPercent ?? null) : null,
    roll: loaded.roll && {
      widthMm: loaded.roll.width,
      heightMm: loaded.roll.height,
      shape: loaded.roll.shape,
      mediaType: loaded.roll.mediaType,
    },
    maxWidthMm: driver?.capabilities.mediaWidthMm.max ?? null,
    dpi: driver?.capabilities.dpi ?? null,
  }
}
