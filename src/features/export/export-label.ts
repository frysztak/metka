import { downloadFile } from '@/lib/download'
import { createLabelFile, type LabelDocument } from '@/lib/label'
import { labelToPdf, labelToPng, labelToSvg } from '@/lib/label/render'

export const exportFormats = ['png', 'pdf', 'svg', 'json'] as const
export type ExportFormat = (typeof exportFormats)[number]

export interface ExportOptions {
  format: ExportFormat
  /** For PNG and PDF. */
  dpi: number
  monochrome: boolean
}

async function createFile(
  { name, document }: { name: string; document: LabelDocument },
  { format, dpi, monochrome }: ExportOptions,
): Promise<Blob | string> {
  // All of these load fonts and pictures first.
  switch (format) {
    case 'png':
      return labelToPng(document, { dpi, monochrome })
    case 'pdf':
      return labelToPdf(document, { dpi, monochrome })
    case 'svg':
      return labelToSvg(document)
    case 'json':
      return JSON.stringify(createLabelFile(name, document), null, 2)
  }
}

/** Creates the file and offers it as a download named after the label. */
export async function exportLabel(
  label: { name: string; document: LabelDocument },
  options: ExportOptions,
): Promise<void> {
  downloadFile(await createFile(label, options), label.name, options.format)
}
