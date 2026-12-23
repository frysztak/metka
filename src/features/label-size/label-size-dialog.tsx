import type { LabelDefinition } from '@/lib/label'

export interface LabelSizeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'create' starts a new label, 'edit' changes the size of an open one. */
  mode: 'create' | 'edit'
  /** Starting values; defaults to the first featured preset. */
  initial?: LabelDefinition
  onSubmit: (label: LabelDefinition) => void
}

/** Custom label size: shape, width, height, roll type and safe margin. Placeholder. */
export function LabelSizeDialog(_props: LabelSizeDialogProps) {
  return null
}
