import type { Roll } from './rolls'
import { type PrinterView, usePrinters } from './use-printers'

export { AddPrinterPanel } from './add-printer-panel'
export { CustomRollDialog } from './custom-roll-dialog'
export { saveSettings } from './printer-actions'
export { StateDot } from './printer-status'
export { getRollKey, getRollPresets, type Roll, toRoll } from './rolls'
export { getPrinterStateText } from './texts'
export { touchTargets } from './touch'
export { type PrinterView, usePrinters } from './use-printers'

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
  /** With `getPrinterStateText` in words, with `StateDot` as a colour. */
  state: PrinterView['state']
  /** Why it cannot print although it is connected. */
  problem: PrinterView['problem']
  /** Prints through the dialog of the browser. */
  isSystem: boolean
  batteryPercent: number | null
  /**
   * Roll the user chose (or the printer reported) for this printer, in mm. Sizes as in
   * `LabelDefinition`: for a tape `heightMm` is its width and `widthMm` means nothing.
   */
  roll: {
    widthMm: number
    heightMm: number
    /**
     * Printers report a size, but no shape. A reported size that matches the roll the user chose has the
     * shape of that. Otherwise it is `rect`, or `round` if the sides are equal and the chosen roll was
     * round, too. See `isShapeCertain`.
     */
    shape: Roll['shape']
    /**
     * `false` if the roll may as well have another shape: the printer reported equal sides that differ
     * from the chosen roll, so it is a square or a circle. Fine as a starting point for a new label; do
     * not rule anything out because of the shape then.
     */
    isShapeCertain?: boolean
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
  const { printer, driver, state, problem, isSystem, status, loaded } = active
  const isConnected = state === 'connected'
  return {
    id: printer.id,
    name: printer.name,
    connected: isConnected,
    state,
    problem,
    isSystem,
    batteryPercent: isConnected ? (status.batteryPercent ?? null) : null,
    roll: loaded.roll && {
      widthMm: loaded.roll.width,
      heightMm: loaded.roll.height,
      shape: loaded.roll.shape,
      isShapeCertain: loaded.isShapeCertain,
      mediaType: loaded.roll.mediaType,
    },
    maxWidthMm: driver?.capabilities.mediaWidthMm.max ?? null,
    dpi: driver?.capabilities.dpi ?? null,
  }
}
