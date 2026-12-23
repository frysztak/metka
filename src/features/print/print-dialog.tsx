import type { LabelDocument } from '@/lib/label'

export interface PrintDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** `id` is null for a document that is not stored (for example a template preview). */
  label: { id: string | null; name: string; document: LabelDocument }
}

/** Print dialog with preview, printer, roll, copies, density and speed. Placeholder. */
export function PrintDialog(_props: PrintDialogProps) {
  return null
}
