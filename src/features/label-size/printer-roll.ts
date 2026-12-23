import { useQuery } from '@tanstack/react-query'
import { type ActivePrinterInfo, useActivePrinter } from '@/features/print/api'
import type { LabelDefinition } from '@/lib/label'
import { trpc } from '@/lib/trpc'

export type LoadedRoll = Pick<LabelDefinition, 'shape' | 'width' | 'height'> &
  Partial<Pick<LabelDefinition, 'mediaType'>>

/**
 * What may be loaded in a printer, best guess first. The active printer only tells the dimensions;
 * the shape is known if the roll saved with the printer has the same ones.
 */
export function getRollCandidates(
  roll: ActivePrinterInfo['roll'],
  saved: LoadedRoll | null | undefined,
): LoadedRoll[] {
  if (!roll) return []
  const { widthMm: width, heightMm: height } = roll
  if (saved?.width === width && saved.height === height) return [saved]
  return [
    { shape: 'rect', width, height },
    ...(width === height ? [{ shape: 'round', width, height } as const] : []),
    { shape: 'tape', width, height },
  ]
}

export function usePrinterRoll() {
  const printer = useActivePrinter()
  const printers = useQuery(
    trpc.printers.list.queryOptions(undefined, { enabled: printer !== null }),
  )
  const saved = printers.data?.find((row) => row.id === printer?.id)?.roll
  const candidates = getRollCandidates(printer?.roll ?? null, saved)
  return { printer, candidates, roll: candidates[0] ?? null }
}
