import { Link, useMatchRoute, useSearch } from '@tanstack/react-router'
import {
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  SlidersVerticalIcon,
  TagIcon,
  TriangleAlertIcon,
  WifiOffIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { AppActionsProvider } from '@/features/command/app-actions'
import { useAppActions } from '@/features/command/app-actions-context'
import { useCreateLabel } from '@/features/home/create-label'
import { FolderNav } from '@/features/home/folder-nav'
import { PrinterStatus } from '@/features/print/printer-status'
import type { FileRouteTypes } from '@/routeTree.gen'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { Logo } from './logo'
import { useReloadWhenOnline, useServerHealth } from './server-connection'

interface NavItem {
  to: FileRouteTypes['to']
  label: () => string
  icon: LucideIcon
}

const desktopNav: NavItem[] = [
  { to: '/', label: m.nav_labels, icon: TagIcon },
  { to: '/templates', label: m.nav_templates, icon: LayoutGridIcon },
  { to: '/printers', label: m.nav_printers, icon: PrinterIcon },
  { to: '/settings', label: m.nav_settings, icon: SlidersVerticalIcon },
]

// Settings is reached from the page header on phones, see PageHeader.
const mobileNav: NavItem[] = [
  { to: '/', label: m.nav_labels_short, icon: HouseIcon },
  { to: '/templates', label: m.nav_templates, icon: LayoutGridIcon },
  { to: '/printers', label: m.nav_printers, icon: PrinterIcon },
]

/** Header, sidebar and mobile tab bar around the main screens (not the editor). */
export function AppShell({ children }: { children: ReactNode }) {
  useReloadWhenOnline()
  const matchRoute = useMatchRoute()
  const isHome = matchRoute({ to: '/' }) !== false
  // A sub-page of Home on phones: with a way back instead of the tab bar.
  const isSettings = matchRoute({ to: '/settings' }) !== false
  const folder = useSearch({ from: '/_app/', shouldThrow: false })?.folder

  return (
    <AppActionsProvider>
      <div className={cn('flex min-h-dvh flex-col', isSettings && 'max-md:bg-muted/50')}>
        <header className="sticky top-0 z-10 hidden min-h-14 items-center gap-3 border-b bg-background px-4 py-2 pointer-coarse:py-1 md:flex">
          <Link
            to="/"
            className="shrink-0 rounded-sm pointer-coarse:py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:w-56"
          >
            <Logo />
          </Link>
          <SearchButton />
          <div className="flex-1" />
          <PrinterStatus className="pointer-coarse:h-11" />
          <NewLabelButton className="px-4 pointer-coarse:h-11" />
        </header>
        <OfflineNotice />

        <div className="flex flex-1">
          <nav
            aria-label={m.nav_main()}
            className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-64 shrink-0 flex-col gap-0.5 overflow-y-auto border-r px-3 py-4 md:flex"
          >
            {desktopNav.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                // With a folder open, the folder is the current page, not "My labels".
                activeOptions={{ exact: true, includeSearch: to === '/' }}
                className="flex h-9 pointer-coarse:h-11 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-sm text-subtle-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                <Icon className="size-4" strokeWidth={1.75} />
                {label()}
              </Link>
            ))}
            {isHome && <FolderNav folder={folder} />}
          </nav>
          <main
            className={cn(
              'min-w-0 flex-1 px-4 pt-5 md:px-10 md:py-8',
              isHome ? 'pb-40' : isSettings ? 'pb-10' : 'pb-24',
            )}
          >
            {children}
          </main>
        </div>

        {!isSettings && (
          <nav
            aria-label={m.nav_main()}
            className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-3 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
          >
            {mobileNav.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ includeSearch: false, exact: true }}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-sm text-[11px] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                <Icon className="size-5" strokeWidth={1.75} />
                {label()}
              </Link>
            ))}
            {isHome && (
              // Toasts keep clear of it, see `Toaster`. The border separates it from labels of the
              // same colour behind it.
              <NewLabelButton
                data-floating-button
                className="absolute -top-[74px] right-3.5 h-14 rounded-2xl border-3 border-background pr-5 pl-4 text-[15px] shadow-lg [&_svg:not([class*='size-'])]:size-5"
              />
            )}
          </nav>
        )}
      </div>
    </AppActionsProvider>
  )
}

const isApple = () => /mac|iphone|ipad/i.test(navigator.platform)

/** Looks like a search field and opens the command palette, which searches everything. */
function SearchButton() {
  const { openPalette } = useAppActions()
  const shortcut = isApple() ? '⌘K' : 'Ctrl K'
  return (
    <button
      type="button"
      onClick={openPalette}
      aria-haspopup="dialog"
      aria-keyshortcuts={isApple() ? 'Meta+K' : 'Control+K'}
      className="flex h-9 pointer-coarse:h-11 max-w-110 min-w-0 flex-1 cursor-text items-center gap-2 rounded-md border px-3 text-left text-sm text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <SearchIcon className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{m.search_placeholder()}</span>
      <kbd
        aria-hidden="true"
        className="rounded-xs border px-1.5 py-0.5 font-mono text-[11px] leading-none"
      >
        {shortcut}
      </kbd>
    </button>
  )
}

function NewLabelButton(props: { className: string; 'data-floating-button'?: boolean }) {
  const { createDefault, isDisabled } = useCreateLabel()
  return (
    <Button {...props} disabled={isDisabled} onClick={createDefault}>
      <PlusIcon />
      {m.action_new_label()}
    </Button>
  )
}

/** Stays as long as nothing can be saved. The page below keeps working with what was loaded. */
function OfflineNotice() {
  const { state, health } = useServerHealth()
  const isUnwritable = state === 'unwritable'
  const Icon = isUnwritable ? TriangleAlertIcon : WifiOffIcon
  return (
    <output className="block md:sticky md:top-14 md:z-10">
      {state !== 'ok' && (
        <div className="flex items-center gap-2.5 border-b bg-muted px-4 py-2 text-[13px]">
          <Icon className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="flex-1">{isUnwritable ? m.shell_unwritable() : m.shell_offline()}</span>
          <Button
            variant="outline"
            size="sm"
            className="shadow-none pointer-coarse:h-11"
            onClick={() => void health.refetch()}
          >
            {m.action_retry()}
          </Button>
        </div>
      )}
    </output>
  )
}
