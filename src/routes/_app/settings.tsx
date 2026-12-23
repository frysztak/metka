import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { PageHeader } from '@/components/layout/page-header'
import { SegmentedControl } from '@/components/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { setTheme, type Theme, themes, useTheme } from '@/lib/theme'
import { trpc } from '@/lib/trpc'
import { m } from '@/paraglide/messages'
import { getLocale, type Locale, locales, setLocale } from '@/paraglide/runtime'

export const Route = createFileRoute('/_app/settings')({ component: SettingsPage })

const themeLabels: Record<Theme, () => string> = {
  light: m.settings_theme_light,
  dark: m.settings_theme_dark,
  system: m.settings_theme_system,
}

/** Languages are listed under their own names, so these are not translated. */
const localeNames: Record<Locale, string> = { en: 'English', pl: 'Polski' }

function SettingsPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={m.nav_settings()} />
      <section className="divide-y rounded-xl border">
        <h2 className="px-5 py-4 text-[15px] font-semibold">{m.settings_general()}</h2>
        <SettingRow label={m.settings_theme()}>
          <ThemeSwitch />
        </SettingRow>
        <SettingRow label={m.settings_language()}>
          <LanguageSelect />
        </SettingRow>
        <SettingRow label={m.settings_server()}>
          <ServerStatus />
        </SettingRow>
      </section>
    </div>
  )
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="w-full sm:w-68">{children}</div>
    </div>
  )
}

function ThemeSwitch() {
  const theme = useTheme()
  return (
    <SegmentedControl
      aria-label={m.settings_theme()}
      value={theme}
      onValueChange={setTheme}
      options={themes.map((value) => ({ value, label: themeLabels[value]() }))}
    />
  )
}

function LanguageSelect() {
  return (
    <Select
      items={localeNames}
      value={getLocale()}
      // Reloads the page: messages are plain function calls, so nothing would re-render otherwise.
      onValueChange={(locale) => locale && void setLocale(locale)}
    >
      <SelectTrigger className="w-full" aria-label={m.settings_language()}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {locales.map((locale) => (
          <SelectItem key={locale} value={locale}>
            {localeNames[locale]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function ServerStatus() {
  const health = useQuery(trpc.health.queryOptions(undefined, { refetchInterval: 30_000 }))
  const text = health.isPending
    ? m.settings_server_checking()
    : health.isError
      ? m.settings_server_unreachable()
      : m.settings_server_ok({ version: health.data.sqlite })
  return <p className="text-sm text-muted-foreground">{text}</p>
}
