import { useMutation, useQuery } from '@tanstack/react-query'
import { DownloadIcon, UploadIcon } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/page-header'
import { createRunOnce } from '@/components/layout/run-once'
import {
  showMutationError,
  useIsOffline,
  useServerHealth,
} from '@/components/layout/server-connection'
import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAppActions } from '@/features/command/app-actions-context'
import { type BackupProgress, exportBackup } from '@/lib/backup'
import { downloadFile } from '@/lib/download'
import { unitSystems } from '@/lib/label'
import { setTheme, type Theme, themes, useTheme } from '@/lib/theme'
import { trpc, trpcClient } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale, type Locale, locales, setLocale } from '@/paraglide/runtime'
import { version } from '../../../package.json'

const themeLabels: Record<Theme, () => string> = {
  light: m.settings_theme_light,
  dark: m.settings_theme_dark,
  system: m.settings_theme_system,
}

/** Languages are listed under their own names, so these are not translated. */
const localeNames: Record<Locale, string> = { en: 'English', pl: 'Polski' }

export function SettingsPage() {
  const theme = useTheme()
  const { settings, isLoaded, update, updateError } = useSettings()
  const isOffline = useIsOffline()
  const isLocked = isOffline || !isLoaded

  useEffect(() => {
    if (updateError) showMutationError(updateError)
  }, [updateError])

  return (
    <div className="flex max-w-180 flex-col gap-5 md:gap-6">
      <PageHeader title={m.nav_settings()} mobileLink="back" />

      <Section title={m.settings_general()}>
        <ChoiceRow
          label={m.settings_theme()}
          value={theme}
          onValueChange={setTheme}
          options={themes.map((value) => ({ value, label: themeLabels[value]() }))}
        />
        <ChoiceRow
          label={m.settings_language()}
          description={m.settings_language_hint()}
          value={getLocale()}
          // Messages are plain function calls, so nothing would re-render without a reload.
          onValueChange={(locale) => void setLocale(locale)}
          options={locales.map((value) => ({ value, label: localeNames[value] }))}
          isList
        />
        <ChoiceRow
          label={m.settings_units()}
          value={settings.units}
          onValueChange={(units) => update({ units })}
          disabled={isLocked}
          options={unitSystems.map((value) => ({
            value,
            label: value === 'mm' ? m.settings_units_mm() : m.settings_units_in(),
          }))}
        />
      </Section>

      <Section title={m.settings_printing()}>
        <SwitchRow
          label={m.settings_reconnect()}
          description={m.settings_reconnect_hint()}
          checked={settings.reconnectToLastPrinter}
          disabled={isLocked}
          onCheckedChange={(reconnectToLastPrinter) => update({ reconnectToLastPrinter })}
        />
        <SwitchRow
          label={m.settings_warn_roll()}
          description={m.settings_warn_roll_hint()}
          checked={settings.warnOnRollMismatch}
          disabled={isLocked}
          onCheckedChange={(warnOnRollMismatch) => update({ warnOnRollMismatch })}
        />
      </Section>

      <DataSection isOffline={isOffline} />

      <Section title={m.settings_about()}>
        <Row label={m.settings_version()}>
          <span className="text-muted-foreground">{version}</span>
        </Row>
        <Row label={m.settings_server()}>
          <ServerStatus />
        </Row>
      </Section>
    </div>
  )
}

/** A card with its title inside; on phones the title is above it. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col max-md:gap-2 md:rounded-xl md:border md:bg-background"
    >
      <h2
        id={id}
        className="text-[13px] font-medium text-muted-foreground max-md:px-1 md:border-b md:px-5 md:py-4 md:text-[15px] md:leading-5 md:font-semibold md:text-foreground"
      >
        {title}
      </h2>
      <div className="divide-y max-md:rounded-xl max-md:border max-md:bg-background">
        {children}
      </div>
    </section>
  )
}

const rowClass =
  'relative flex items-center justify-between gap-4 px-3.5 py-3 text-[15px] max-md:min-h-13 md:px-5 md:py-3.5 md:text-sm'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={rowClass}>
      <RowText label={label} />
      {children}
    </div>
  )
}

function RowText({ label, description }: { label: string; description?: string | undefined }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="md:font-medium">{label}</span>
      {description && <span className="text-[13px] text-muted-foreground">{description}</span>}
    </span>
  )
}

interface ChoiceRowProps<Value extends string> {
  label: string
  description?: string
  value: Value
  onValueChange: (value: Value) => void
  options: readonly { value: Value; label: string }[]
  disabled?: boolean
  /** A list on large screens too, for options that may become many. */
  isList?: boolean
}

/** Buttons side by side, or a list that opens from the whole row on phones. */
function ChoiceRow<Value extends string>(props: ChoiceRowProps<Value>) {
  const { label, description, value, onValueChange, options, disabled = false, isList } = props
  const select = (className: string) => (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => next !== null && next !== value && onValueChange(next)}
      disabled={disabled}
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="pointer-coarse:min-h-11">
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className={rowClass}>
      <RowText label={label} description={description} />
      <div className="contents md:hidden">
        {/* The trigger covers the row. */}
        {select(
          'data-[size=default]:h-auto border-0 bg-transparent p-0 text-[15px] text-muted-foreground shadow-none after:absolute after:inset-0 after:rounded-xl focus-visible:ring-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 md:hidden dark:bg-transparent [&>svg]:-rotate-90',
        )}
      </div>
      <div className="hidden w-67.5 shrink-0 md:block pointer-coarse:[&_:is(button,[role=radio])]:min-h-11">
        {isList ? (
          select('w-full shadow-none')
        ) : (
          <SegmentedControl
            aria-label={label}
            value={value}
            onValueChange={onValueChange}
            options={options}
            disabled={disabled}
          />
        )}
      </div>
    </div>
  )
}

interface SwitchRowProps {
  label: string
  description: string
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}

function SwitchRow({ label, description, checked, disabled, onCheckedChange }: SwitchRowProps) {
  return (
    // The whole row is the target.
    // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- Switch renders an input
    <label className={rowClass}>
      <RowText label={label} description={description} />
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onCheckedChange(value)}
      />
    </label>
  )
}

function DataSection({ isOffline }: { isOffline: boolean }) {
  const { pickFile } = useAppActions()
  const folders = useQuery(trpc.folders.list.queryOptions())
  const [progress, setProgress] = useState<BackupProgress | null>(null)
  const [exportOnce] = useState(createRunOnce)
  const backup = useMutation({
    mutationFn: () => exportBackup(trpcClient.backup, { onProgress: setProgress }),
    onSuccess: ({ file, exportedAt, unreadableLabels }) => {
      const date = new Date(exportedAt).toLocaleDateString('sv')
      downloadFile(file, `metka-backup-${date}`, 'json')
      if (unreadableLabels > 0) {
        toast.warning(m.settings_exported(), {
          description: m.backup_unreadable({ count: unreadableLabels }),
          duration: 15_000,
        })
      } else {
        toast.success(m.settings_exported())
      }
    },
    onError: showMutationError,
    onSettled: () => setProgress(null),
  })
  const count = folders.data?.totalCount
  const details = progress
    ? m.backup_progress({ done: progress.done, total: progress.total })
    : [
        ...(count === undefined ? [] : [m.home_label_count({ count })]),
        m.settings_backup_format(),
      ].join(' · ')
  const exportAll = () => exportOnce(() => backup.mutateAsync())
  const isExportDisabled = isOffline || backup.isPending

  return (
    <div className="flex flex-col gap-2">
      <Section title={m.settings_data()}>
        {/* One child: the lines of the section count hidden rows as well. */}
        <div>
          <div className="hidden items-center justify-between gap-4 px-5 py-3.5 text-sm md:flex">
            <RowText label={m.settings_backup()} description={details} />
            <div className="flex shrink-0 gap-2 pointer-coarse:*:min-h-11">
              <Button
                variant="outline"
                className="px-3.5 shadow-none"
                disabled={isOffline}
                onClick={pickFile}
              >
                {m.settings_import()}
              </Button>
              <Button
                variant="outline"
                className="px-3.5 shadow-none"
                disabled={isExportDisabled}
                onClick={exportAll}
              >
                {m.settings_export()}
              </Button>
            </div>
          </div>
          <div className="divide-y md:hidden">
            <ActionRow
              icon={<DownloadIcon />}
              label={m.settings_export_labels()}
              disabled={isExportDisabled}
              onClick={exportAll}
            />
            <ActionRow
              icon={<UploadIcon />}
              label={m.settings_import_labels()}
              disabled={isOffline}
              onClick={pickFile}
            />
          </div>
        </div>
      </Section>
      <p className="px-1 text-[13px]/normal text-muted-foreground">
        <span className="md:hidden">{details}. </span>
        {m.settings_data_hint()}
      </p>
    </div>
  )
}

interface ActionRowProps {
  icon: ReactNode
  label: string
  disabled: boolean
  onClick: () => void
}

function ActionRow({ icon, label, disabled, onClick }: ActionRowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-13 w-full items-center gap-3 px-3.5 text-left text-[15px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50',
        '[&_svg]:size-4.5 [&_svg]:stroke-[1.75]',
      )}
    >
      {icon}
      {label}
    </button>
  )
}

function ServerStatus() {
  const { health, state } = useServerHealth()
  const text =
    state === 'unwritable'
      ? m.shell_unwritable()
      : state === 'unreachable'
        ? m.settings_server_unreachable()
        : health.data
          ? m.settings_server_ok({ version: health.data.sqlite })
          : m.settings_server_checking()
  return <span className="text-right text-muted-foreground">{text}</span>
}
