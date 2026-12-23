import { useQuery } from '@tanstack/react-query'
import { ImageOffIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LabelCanvas } from '@/components/label-canvas'
import { getCanvasSize, type LabelDocument } from '@/lib/label'
import { labelThumbnailOptions } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

/** Size of an element, and whether it has been near the visible part of the page yet. */
function useFrame() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [isNear, setIsNear] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const resize = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect
        setSize({ width: Math.round(width), height: Math.round(height) })
      }
    })
    const intersection = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNear(true)
          intersection.disconnect()
        }
      },
      { rootMargin: '400px' },
    )
    resize.observe(element)
    intersection.observe(element)
    return () => {
      resize.disconnect()
      intersection.disconnect()
    }
  }, [])

  return { ref, size, isNear }
}

/** `fill`: how much of the width and height a label may cover. */
type Fill = readonly [width: number, height: number]
const FILL: Fill = [0.66, 0.74]
const TAPE_FILL: Fill = [0.8, 0.74]
const LARGE_FILL: Fill = [0.92, 0.88]

function getScale(document: LabelDocument, frame: { width: number; height: number }, fill?: Fill) {
  const { width, height } = getCanvasSize(document.label)
  const [x, y] = fill ?? (document.label.shape === 'tape' ? TAPE_FILL : FILL)
  return Math.min((frame.width * x) / width, (frame.height * y) / height)
}

interface PreviewFrameProps {
  document: LabelDocument | undefined
  /** `paper`: the label covers a white card, as in the template strip on Home. */
  variant?: 'muted' | 'paper'
  className?: string
  children?: ReactNode
  frame: ReturnType<typeof useFrame>
}

function PreviewFrame({
  document,
  variant = 'muted',
  className,
  children,
  frame,
}: PreviewFrameProps) {
  const { ref, size, isNear } = frame
  const isPaper = variant === 'paper'
  return (
    // The aspect ratio reserves the space, so nothing moves when the picture arrives.
    <div
      ref={ref}
      className={cn(
        'relative flex aspect-5/3 items-center justify-center overflow-hidden rounded-lg md:aspect-video',
        isPaper ? 'border border-[#e4e4e7] bg-white' : 'bg-muted',
        className,
      )}
    >
      {document && isNear && size.width > 0 && (
        <LabelCanvas
          document={document}
          pixelsPerMm={getScale(document, size, isPaper ? LARGE_FILL : undefined)}
          className={cn(!isPaper && 'drop-shadow-[0_1px_2px_rgb(0_0_0/0.14)]')}
        />
      )}
      {children}
    </div>
  )
}

/** Picture of a stored label. Its document is loaded when the card comes near the screen. */
export function LabelThumbnail({ label }: { label: { id: string; revision: number } }) {
  const frame = useFrame()
  const query = useQuery({ ...labelThumbnailOptions(label), enabled: frame.isNear })
  return (
    <PreviewFrame frame={frame} document={query.data?.document}>
      {query.isError && !query.data && (
        <span className="flex flex-col items-center gap-1.5 text-xs text-muted-foreground">
          <ImageOffIcon className="size-5" strokeWidth={1.75} />
          {m.home_preview_failed()}
        </span>
      )}
    </PreviewFrame>
  )
}

export function DocumentThumbnail(props: Omit<PreviewFrameProps, 'frame' | 'children'>) {
  const frame = useFrame()
  return <PreviewFrame {...props} frame={frame} />
}
