import { useEffect, useRef, useState } from 'react'
import { getCanvasSize, type LabelDocument } from '@/lib/label'
import { prepareLabel, reflowDocument, renderLabel, retainImages } from '@/lib/label/render'
import { cn } from '@/lib/utils'

interface LabelCanvasProps {
  document: LabelDocument
  /** Size of one millimetre in CSS pixels. */
  pixelsPerMm: number
  /** Draws pictures in black and white, as printed. */
  monochrome?: boolean
  className?: string
  /** Text alternative. Leave out if the name of the label is next to it. */
  'aria-label'?: string
}

/**
 * Static picture of a label at the resolution of the screen, cut to its shape. Loads fonts and
 * pictures first and stays empty until then. For lists, previews and dialogs.
 */
export function LabelCanvas(props: LabelCanvasProps) {
  const { document, pixelsPerMm, monochrome = false, className } = props
  const ref = useRef<HTMLCanvasElement>(null)
  // The previous picture stays until the new one is ready.
  const [shown, setShown] = useState<LabelDocument>()
  const { width, height } = getCanvasSize((shown ?? document).label)

  useEffect(() => {
    let isCurrent = true
    // Drawn again whenever the size changes, so they have to stay for as long as this is shown.
    const release = retainImages(document)
    const show = (ready: LabelDocument) => {
      if (isCurrent) setShown(ready)
    }
    // If a font cannot be loaded, a fallback font is better than nothing. The pictures are there.
    prepareLabel(document).then(show, () => show(reflowDocument(document)))
    return () => {
      isCurrent = false
      release()
    }
  }, [document])

  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !shown) return
    const scale = pixelsPerMm * window.devicePixelRatio
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    renderLabel(shown, context, { pixelsPerMm: scale, clip: true, monochromeImages: monochrome })
  }, [shown, pixelsPerMm, monochrome, width, height])

  return (
    <canvas
      ref={ref}
      role={props['aria-label'] ? 'img' : undefined}
      aria-label={props['aria-label']}
      aria-hidden={props['aria-label'] ? undefined : true}
      className={cn('block', className)}
      style={{ width: width * pixelsPerMm, height: height * pixelsPerMm }}
    />
  )
}
