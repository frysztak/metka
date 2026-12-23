import { QueryClientProvider } from '@tanstack/react-query'
import { ClientOnly, createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { type ReactNode, useEffect } from 'react'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PrintRuntime } from '@/features/print/print-runtime'
import { registerServiceWorker } from '@/lib/pwa'
import { themeScript } from '@/lib/theme'
import { queryClient } from '@/lib/trpc'
import { getLocale } from '@/paraglide/runtime'
import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Metka' },
      // Like the title the same for every language, see `Document`.
      { name: 'description', content: 'Label maker for thermal printers' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    ],
  }),
  shellComponent: Document,
  component: Root,
})

/**
 * Prerendered once at build time, so it must not contain anything that depends on the user
 * (language, theme, data). The inline script and Root adjust <html> in the browser.
 */
function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Client and server builds print the function differently; it has already run by then. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} suppressHydrationWarning />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function Root() {
  useEffect(() => {
    document.documentElement.lang = getLocale()
    void registerServiceWorker()
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {/* The shell is empty, so the first client render has to be as well. Without this the
            router can load the route before hydration ends (scripts come from the service worker
            cache), which React reports as a mismatch. */}
        <ClientOnly>
          <Outlet />
        </ClientOnly>
      </TooltipProvider>
      <ClientOnly>
        <PrintRuntime />
      </ClientOnly>
      <Toaster />
    </QueryClientProvider>
  )
}
