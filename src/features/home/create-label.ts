import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { toast } from 'sonner'
import { createRunOnce } from '@/components/layout/run-once'
import { showMutationError, useIsOffline } from '@/components/layout/server-connection'
import { usePrinterRoll } from '@/features/label-size/printer-roll'
import { createDocument, type LabelDefinition, type LabelDocument } from '@/lib/label'
import type { LabelTemplate } from '@/lib/label/templates'
import { queryClient, trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'

/** Call after any change of labels or folders; folders carry the number of their labels. */
export function refreshLabels() {
  void queryClient.invalidateQueries(trpc.labels.list.pathFilter())
  void queryClient.invalidateQueries(trpc.folders.pathFilter())
}

/** One for all controls that create labels, because several of them are on the same page. */
const createOnce = createRunOnce()

/**
 * Creates labels and opens them in the editor. New labels go to the folder that is open. `isDisabled`
 * while the server is unreachable or a label is just being created.
 */
export function useCreateLabel() {
  const navigate = useNavigate()
  const isOffline = useIsOffline()
  const isCreating =
    useIsMutating({ mutationKey: trpc.labels.create.mutationKey(), exact: false }) > 0
  const search = useSearch({ from: '/_app/', shouldThrow: false })
  const folders = useQuery(trpc.folders.list.queryOptions())
  const { printer, roll } = usePrinterRoll()
  // Not "all" or "none", and not a folder that was deleted elsewhere.
  const folderId = folders.data?.folders.find(({ id }) => id === search?.folder)?.id ?? null

  const mutation = useMutation(
    trpc.labels.create.mutationOptions({
      // Pending until the editor has opened.
      onSuccess: async (label) => {
        refreshLabels()
        await navigate({ to: '/labels/$labelId', params: { labelId: label.id } })
      },
      onError: showMutationError,
    }),
  )
  const create = (name: string, document: LabelDocument, notice?: string) => {
    void createOnce(async () => {
      await mutation.mutateAsync({ name, document, folderId })
      if (notice) toast.info(notice)
    })
  }

  return {
    isDisabled: isOffline || isCreating,
    create,
    createBlank: (size: Parameters<typeof createDocument>[0] | LabelDefinition) =>
      create(m.home_untitled(), createDocument(size)),
    /** "New label": in the size of the loaded roll, or the most common one. */
    createDefault: () =>
      create(
        m.home_untitled(),
        createDocument(roll ?? { shape: 'rect', width: 50, height: 30 }),
        printer && roll?.isShapeCertain === false
          ? m.home_shape_unknown({ printer: printer.name })
          : undefined,
      ),
    createFromTemplate: (template: LabelTemplate) =>
      create(template.name(), template.getDocument()),
  }
}
