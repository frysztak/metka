import { useActivePrinter } from '@/features/print/api'
import type { LabelDocument } from '@/lib/label'
import { canvasMeasurer, DEFAULT_DPI, getLabelIssues, type LabelIssue } from '@/lib/label/render'
import { useDocument, useEditor } from './context'

/**
 * `_resourceVersion`: pictures can only be judged once they have been decoded. It is a parameter so
 * that React Compiler does not reuse the answer from before.
 */
function findIssues(document: LabelDocument, dpi: number, _resourceVersion: number): LabelIssue[] {
  return getLabelIssues(document, { dpi, measurer: canvasMeasurer })
}

/** Everything that would keep the label from printing as intended, on the printer in use. */
export function useIssues(): LabelIssue[] {
  const document = useDocument()
  const dpi = useActivePrinter()?.dpi ?? DEFAULT_DPI
  const resourceVersion = useEditor((state) => state.resourceVersion)
  return findIssues(document, dpi, resourceVersion)
}
