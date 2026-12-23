import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/app-shell'
import { queryClient, trpc } from '@/lib/trpc'

export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    // Without an answer the app opens anyway and says that the server is unreachable.
    const settings = await queryClient
      .ensureQueryData(trpc.settings.get.queryOptions(undefined, { retry: false }))
      .catch(() => null)
    // The onboarding saves the setting and leaves without waiting for the answer.
    const isSaving = queryClient.isMutating({ mutationKey: trpc.settings.update.mutationKey() }) > 0
    if (settings && !settings.onboardingCompleted && !isSaving) {
      throw redirect({ to: '/welcome', replace: true })
    }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
})
