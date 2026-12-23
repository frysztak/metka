import { useEffect, useRef, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { getCanvasSize, type LabelDocument } from '@/lib/label'
import { renderToCanvas } from '@/lib/label/render'
import { m } from '@/paraglide/messages'

interface Raster {
  canvas: OffscreenCanvas
  borderRadius: string
}

/**
 * The very dots that are going to be printed. One dot is one CSS pixel, or a whole number of them for
 * small labels, so that the picture is not blurred; it only shrinks if there is not enough room.
 */
export function PrintPreview(props: {
  document: LabelDocument
  dpi: number
  name: string
  maxWidth: number
  maxHeight: number
}) {
  const { document, dpi, name, maxWidth, maxHeight } = props
  const ref = useRef<HTMLCanvasElement>(null)
  const [raster, setRaster] = useState<Raster | 'failed'>()

  useEffect(() => {
    let isCurrent = true
    renderToCanvas(document, { dpi }).then(
      (canvas) => {
        if (!isCurrent) return
        const { shape, cornerRadius } = document.label
        // Canvas and media have the same corners, whichever way the label is laid out.
        const { width, height } = getCanvasSize(document.label)
        const borderRadius =
          shape === 'round'
            ? '50%'
            : `${(cornerRadius / width) * 100}% / ${(cornerRadius / height) * 100}%`
        setRaster({ canvas, borderRadius })
      },
      () => isCurrent && setRaster('failed'),
    )
    return () => {
      isCurrent = false
    }
  }, [document, dpi])

  useEffect(() => {
    const target = ref.current
    if (!target || !raster || raster === 'failed') return
    target.width = raster.canvas.width
    target.height = raster.canvas.height
    target.getContext('2d')?.drawImage(raster.canvas, 0, 0)
  }, [raster])

  if (raster === 'failed') return <p className="text-sm">{m.print_error_invalid_job()}</p>
  if (!raster) return <Skeleton className="h-40 w-64 rounded-xl" />
  const { width, height } = raster.canvas
  const room = Math.min(maxWidth / width, maxHeight / height)
  const scale = room >= 1 ? Math.floor(room) : room
  return (
    <canvas
      ref={ref}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- drawn, there is no file
      role="img"
      aria-label={m.print_preview_alt({ name })}
      className="block bg-white shadow-[0_0_0_1px_var(--border),0_10px_28px_-8px_rgb(9_9_11/.18)]"
      style={{
        width: width * scale,
        height: height * scale,
        borderRadius: raster.borderRadius,
        imageRendering: scale >= 1 ? 'pixelated' : undefined,
      }}
    />
  )
}
