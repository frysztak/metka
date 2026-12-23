import type { LabelDocument } from '@/lib/label'

export interface ExportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: { name: string; document: LabelDocument }
}

/** Export a label as PNG, PDF, SVG or a Metka JSON file. Placeholder. */
export function ExportDialog(_props: ExportDialogProps) {
  return null
}
