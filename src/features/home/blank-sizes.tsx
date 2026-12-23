import { useMutation, useQuery } from '@tanstack/react-query'
import { PlusIcon, XIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { createRunOnce } from '@/components/layout/run-once'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { useAppActions } from '@/features/command/app-actions-context'
import { LabelOutline } from '@/features/label-size/label-outline'
import { type LabelDefinition, labelSizePresets } from '@/lib/label'
import { getSizeName } from '@/lib/label/names'
import { queryClient, trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { useCreateLabel } from './create-label'

const featured = labelSizePresets.filter((preset) => preset.featured)

/** "Start from a blank label": built-in sizes, the user's own ones, and any other size. */
export function BlankSizes() {
  const { settings } = useSettings()
  const { createBlank, isDisabled } = useCreateLabel()
  const { openSizeDialog } = useAppActions()
  const sizes = useQuery(trpc.sizes.list.queryOptions())

  return (
    <ul className="grid gap-3 max-md:-mx-4 max-md:auto-cols-[132px] max-md:grid-flow-col max-md:overflow-x-auto max-md:px-4 max-md:py-1 max-md:[scrollbar-width:none] md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
      {featured.map((preset) => (
        <SizeTile
          key={preset.id}
          label={getSizeName(preset, settings.units)}
          picture={<SizePicture size={preset} />}
          disabled={isDisabled}
          onClick={() => createBlank(preset)}
        />
      ))}
      {sizes.data?.map((size) => (
        <SizeTile
          key={size.id}
          label={size.name ?? getSizeName(size.label, settings.units)}
          picture={<SizePicture size={size.label} />}
          disabled={isDisabled}
          onClick={() => createBlank(size.label)}
        >
          <RemoveSize size={size} label={size.name ?? getSizeName(size.label, settings.units)} />
        </SizeTile>
      ))}
      <SizeTile
        label={m.home_custom_size()}
        picture={<PlusIcon className="size-5.5" strokeWidth={1.75} />}
        className="border-dashed border-border-strong text-subtle-foreground"
        disabled={isDisabled}
        onClick={openSizeDialog}
      />
    </ul>
  )
}

/** One pixel per millimetre, like in the design; tapes are drawn longer than they start out. */
function SizePicture({ size }: { size: Pick<LabelDefinition, 'shape' | 'width' | 'height'> }) {
  const label = size.shape === 'tape' ? { ...size, width: 60 } : size
  return <LabelOutline label={label} maxWidth={72} maxHeight={48} maxScale={1} />
}

interface SizeTileProps {
  label: string
  picture: ReactNode
  className?: string
  disabled: boolean
  onClick: () => void
  children?: ReactNode
}

function SizeTile({ label, picture, className, disabled, onClick, children }: SizeTileProps) {
  return (
    <li className="group/tile relative">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'flex h-27 w-full flex-col items-center justify-center gap-2.5 rounded-lg border px-2 outline-none hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 disabled:hover:bg-transparent',
          className,
        )}
      >
        {picture}
        <span className="max-w-full truncate text-[13px] font-medium">{label}</span>
      </button>
      {children}
    </li>
  )
}

interface SavedSize {
  id: string
  name: string | null
  label: LabelDefinition
}

const refreshSizes = () => queryClient.invalidateQueries(trpc.sizes.pathFilter())

function RemoveSize({ size, label }: { size: SavedSize; label: string }) {
  const isOffline = useIsOffline()
  const [removeOnce] = useState(createRunOnce)
  const [restoreOnce] = useState(createRunOnce)
  const restore = useMutation(
    trpc.sizes.create.mutationOptions({ onSuccess: refreshSizes, onError: showMutationError }),
  )
  const remove = useMutation(
    trpc.sizes.delete.mutationOptions({
      onSuccess: () => {
        void refreshSizes()
        toast(m.home_size_removed({ size: label }), {
          action: {
            label: m.shell_undo(),
            onClick: () =>
              void restoreOnce(() => restore.mutateAsync({ name: size.name, label: size.label })),
          },
        })
      },
      onError: showMutationError,
    }),
  )
  if (isOffline) return null
  return (
    <button
      type="button"
      aria-label={m.home_remove_size({ size: label })}
      disabled={remove.isPending}
      onClick={() => void removeOnce(() => remove.mutateAsync({ id: size.id }))}
      className="absolute top-1.5 right-1.5 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:size-11 flex size-7 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none group-hover/tile:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:opacity-100"
    >
      <XIcon className="size-3.5" />
    </button>
  )
}
