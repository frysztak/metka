import { Link } from '@tanstack/react-router'
import {
  HouseIcon,
  LayoutGridIcon,
  type LucideIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  SlidersVerticalIcon,
  TagIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Kbd } from '@/components/ui/kbd'
import type { FileRouteTypes } from '@/routeTree.gen'
import { m } from '@/paraglide/messages'
import { Logo } from './logo'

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
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 hidden min-h-14 items-center gap-3 border-b bg-background px-4 py-2 md:flex">
        <Link to="/" className="shrink-0 lg:w-56">
          <Logo />
        </Link>
        <InputGroup className="max-w-110 flex-1">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            placeholder={m.search_placeholder()}
            aria-label={m.search_placeholder()}
          />
          <InputGroupAddon align="inline-end">
            <Kbd>⌘K</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <div className="flex-1" />
        <Link
          to="/printers"
          className="flex h-8 shrink-0 items-center gap-2 rounded-full border border-dashed border-ring px-3 text-[13px]"
        >
          <span className="size-2 rounded-full bg-border-strong" />
          {m.printer_none_connect()}
        </Link>
        <Button className="px-4">
          <PlusIcon />
          {m.action_new_label()}
        </Button>
      </header>

      <div className="flex flex-1">
        <nav
          aria-label={m.nav_main()}
          className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-64 shrink-0 flex-col gap-0.5 overflow-y-auto border-r px-3 py-4 md:flex"
        >
          {desktopNav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm text-subtle-foreground hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              <Icon className="size-4" strokeWidth={1.75} />
              {label()}
            </Link>
          ))}
        </nav>
        <main className="min-w-0 flex-1 px-4 pt-5 pb-40 md:px-10 md:py-8">{children}</main>
      </div>

      <nav
        aria-label={m.nav_main()}
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-3 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {mobileNav.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            <Icon className="size-5" strokeWidth={1.75} />
            {label()}
          </Link>
        ))}
        <Button className="absolute -top-[72px] right-4 h-13 rounded-2xl pr-5 pl-4 text-[15px] shadow-lg [&_svg:not([class*='size-'])]:size-5">
          <PlusIcon />
          {m.action_new_label()}
        </Button>
      </nav>
    </div>
  )
}
