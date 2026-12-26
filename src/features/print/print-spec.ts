import { hasSerial, type LabelDocument } from '@/lib/label'
import { prepareLabel } from '@/lib/label/render'
import type { PrinterDriver, PrintSettings } from '@/lib/printing'
import type { SavedPrinter } from './connections'
import { renderCopy, renderTestLabel } from './raster'
import { fitToRoll, type Roll } from './rolls'
import type { PrintSpec } from './tasks'

function getPrintSettings(
  printer: SavedPrinter,
  { capabilities }: PrinterDriver,
  mediaType: Roll['mediaType'],
): PrintSettings {
  return {
    density: printer.density ?? undefined,
    speed: printer.speed ?? undefined,
    mediaType: capabilities.mediaTypes.includes(mediaType) ? mediaType : capabilities.mediaTypes[0],
    headAlignment: printer.headAlignment ?? undefined,
    offsetXMm: printer.offsetXMm ?? undefined,
    offsetYMm: printer.offsetYMm ?? undefined,
  }
}

export function createLabelSpec(options: {
  printer: SavedPrinter
  driver: PrinterDriver
  label: { id: string | null; name: string; document: LabelDocument }
  copies: number
  ignoreMediaMismatch: boolean
  /** Scale the label to this roll first. */
  fitTo?: Roll
}): PrintSpec {
  const { printer, driver, label, copies, ignoreMediaMismatch, fitTo } = options
  const target = fitTo ?? label.document.label
  let fitted: Promise<LabelDocument> | undefined
  const getDocument = () => {
    if (!fitTo) return Promise.resolve(label.document)
    fitted ??= prepareLabel(label.document).then((ready) => fitToRoll(ready, fitTo))
    // Printing again has to try again.
    fitted.catch(() => {
      fitted = undefined
    })
    return fitted
  }
  return {
    printer,
    label: { id: label.id, name: label.name },
    copies,
    settings: getPrintSettings(printer, driver, (printer.roll ?? target).mediaType),
    size: target.shape === 'tape' ? undefined : { widthMm: target.width, heightMm: target.height },
    ignoreMediaMismatch,
    roll: printer.roll,
    render: async (copyIndex) => renderCopy(await getDocument(), driver, copyIndex),
    isSerial: hasSerial(label.document),
    fitTo: (roll) => createLabelSpec({ ...options, fitTo: roll }),
  }
}

/** The ruler that shows where the roll sits under the print head. `name` is shown as the label. */
export function createTestSpec(
  printer: SavedPrinter,
  driver: PrinterDriver,
  name: string,
): PrintSpec {
  return {
    printer,
    label: { id: null, name },
    copies: 1,
    settings: {
      ...getPrintSettings(printer, driver, printer.roll?.mediaType ?? 'gap'),
      // Dot 0 of the ruler has to be dot 0 of the head, whatever is set.
      headAlignment: 'left',
      offsetXMm: 0,
      offsetYMm: 0,
    },
    ignoreMediaMismatch: true,
    roll: printer.roll,
    render: async () => renderTestLabel(driver, printer.roll),
    isSerial: false,
    isTest: true,
    fitTo: null,
  }
}
