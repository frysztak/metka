import { expect, spyOn, test } from 'bun:test'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { renderToString } from 'react-dom/server'
import { labelTemplates } from '@/lib/label/templates'
import { queryClient } from '@/lib/trpc'
import { useCreateLabel } from './create-label'

type Creator = ReturnType<typeof useCreateLabel>

test('all controls together create one label, however often they are used in one tick', async () => {
  const requests: string[] = []
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: string | URL) => {
    requests.push(String(url))
    return Response.json({ result: { data: { id: 'new' } } })
  }) as typeof fetch)

  const rootRoute = createRootRoute()
  const editor = createRoute({ getParentRoute: () => rootRoute, path: '/labels/$labelId' })
  const router = createRouter({
    routeTree: rootRoute.addChildren([editor]),
    history: createMemoryHistory(),
  })
  const navigate = spyOn(router, 'navigate').mockResolvedValue(undefined)
  const creators: Creator[] = []
  function Control() {
    creators.push(useCreateLabel())
    return null
  }
  renderToString(
    <QueryClientProvider client={queryClient}>
      {/* The hook uses the routes of the app, this has only the one it goes to. */}
      <RouterContextProvider router={router as never}>
        <Control />
        <Control />
      </RouterContextProvider>
    </QueryClientProvider>,
  )

  const [template] = labelTemplates
  expect(creators).toHaveLength(2)
  for (const creator of creators) {
    for (let i = 0; i < 5; i++) creator.createBlank({ shape: 'rect', width: 50, height: 30 })
    creator.createDefault()
    if (template) creator.createFromTemplate(template)
  }
  await Bun.sleep(50)
  expect(requests.filter((url) => url.includes('labels.create'))).toHaveLength(1)
  expect(navigate).toHaveBeenCalledTimes(1)
  fetchSpy.mockRestore()
})
