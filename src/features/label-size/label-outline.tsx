import type { LabelDefinition } from '@/lib/label'
import { cn } from '@/lib/utils'

interface LabelOutlineProps {
  label: Pick<LabelDefinition, 'shape' | 'width' | 'height'> &
    Partial<Pick<LabelDefinition, 'safeMargin' | 'cornerRadius'>>
  /** Largest size in CSS pixels. */
  maxWidth: number
  maxHeight: number
  /** Small labels are not enlarged beyond this many pixels per millimetre. */
  maxScale?: number
  className?: string
}

const STROKE = 1.5

/** Drawing of an empty label, with the safe margin if given. */
export function LabelOutline({ label, className, ...limits }: LabelOutlineProps) {
  const { shape, safeMargin = 0 } = label
  const height = shape === 'round' ? label.width : label.height
  const scale = Math.min(
    limits.maxWidth / label.width,
    limits.maxHeight / height,
    limits.maxScale ?? Infinity,
  )
  // Extremely long labels stay visible.
  const w = Math.max(6, label.width * scale)
  const h = Math.max(6, height * scale)
  const radius =
    shape === 'round'
      ? w / 2
      : Math.min(limits.maxScale ? 4 : Math.max(3, (label.cornerRadius ?? 1.5) * scale), h / 4)
  const inset = safeMargin * scale

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      fill="none"
      aria-hidden="true"
      className={cn('block shrink-0', className)}
    >
      <rect
        x={STROKE / 2}
        y={STROKE / 2}
        width={w - STROKE}
        height={h - STROKE}
        rx={radius}
        strokeWidth={STROKE}
        className="fill-background stroke-primary"
      />
      {inset > STROKE && w > inset * 2 && h > inset * 2 && (
        <rect
          x={inset}
          y={inset}
          width={w - inset * 2}
          height={h - inset * 2}
          rx={Math.max(0, radius - inset)}
          className="stroke-border-strong"
        />
      )}
    </svg>
  )
}
