import { useMutation, useQuery } from '@tanstack/react-query'
import { defaultSettings, type Settings } from './settings'
import { queryClient, trpc } from './trpc'

/**
 * Server-side preferences. Returns the defaults until loaded; check `isLoaded` where that matters
 * (onboarding). `update` applies at once and is undone if the server refuses.
 */
export function useSettings() {
  const query = useQuery(trpc.settings.get.queryOptions())
  const queryKey = trpc.settings.get.queryKey()
  const mutation = useMutation(
    trpc.settings.update.mutationOptions({
      onMutate: async (changes) => {
        await queryClient.cancelQueries({ queryKey })
        const previous = queryClient.getQueryData(queryKey)
        queryClient.setQueryData(queryKey, (old) => ({ ...defaultSettings, ...old, ...changes }))
        return { previous }
      },
      onError: (_error, _changes, context) => queryClient.setQueryData(queryKey, context?.previous),
      onSettled: () => queryClient.invalidateQueries({ queryKey }),
    }),
  )
  const settings: Settings = query.data ?? defaultSettings
  return {
    settings,
    isLoaded: query.isSuccess,
    update: (changes: Partial<Settings>) => mutation.mutate(changes),
    updateError: mutation.error,
  }
}
