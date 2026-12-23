import { useNavigate } from '@tanstack/react-router'
import { CheckIcon, PlusIcon, PrinterIcon } from 'lucide-react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LogoMark } from '@/components/layout/logo'
import { Button } from '@/components/ui/button'
import { AddPrinterPanel } from '@/features/print/add-printer-panel'
import { CustomRollDialog } from '@/features/print/custom-roll-dialog'
import { saveSettings } from '@/features/print/printer-actions'
import { getRollKey, getRollPresets, type Roll, toRoll } from '@/features/print/rolls'
import { touchTargets } from '@/features/print/touch'
import { type PrinterView, usePrinters } from '@/features/print/use-printers'
import { getSizeName } from '@/lib/label/names'
import { defaultSettings } from '@/lib/settings'
import { queryClient, trpc } from '@/lib/trpc'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

const STEPS = [1, 2, 3]

/** First-run onboarding: welcome, connect a printer, choose the loaded roll. */
export function WelcomePage() {
  const navigate = useNavigate()
  const { update } = useSettings()
  const { active } = usePrinters()
  const [step, setStep] = useState(1)
  const next = useRef<HTMLButtonElement>(null)

  const finish = () => {
    // At once, so that the first screen does not send the user back here.
    queryClient.setQueryData(trpc.settings.get.queryKey(), (old) => ({
      ...defaultSettings,
      ...old,
      onboardingCompleted: true,
    }))
    update({ onboardingCompleted: true })
    void navigate({ to: '/', replace: true })
  }
  // Without a printer there is no roll to ask about.
  const isLast = step === 3 || (step === 2 && !active)
  const callToAction =
    step === 1
      ? m.onboarding_start()
      : step === 3
        ? m.onboarding_finish()
        : active
          ? m.onboarding_continue()
          : m.onboarding_continue_without()

  return (
    <main
      className={cn(
        touchTargets,
        'flex min-h-dvh flex-col bg-background md:items-center md:justify-center md:bg-muted md:p-6 dark:md:bg-background',
      )}
    >
      <div className="flex w-full flex-1 flex-col gap-4 px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] md:min-h-180 md:max-w-lg md:flex-none md:rounded-2xl md:border md:bg-background md:px-8 md:py-6 md:shadow-sm">
        <div className="flex h-11 shrink-0 items-center justify-between">
          <div className="flex gap-1.5">
            <span className="sr-only">{m.onboarding_step({ step, total: STEPS.length })}</span>
            {STEPS.map((number) => (
              <span
                key={number}
                aria-hidden
                className={cn(
                  'h-1.5 rounded-full transition-[width]',
                  number === step ? 'w-5.5 bg-primary' : 'w-1.5 bg-border-strong',
                )}
              />
            ))}
          </div>
          <Button
            variant="ghost"
            className="-mr-2.5 h-11 text-[15px] font-normal text-muted-foreground"
            onClick={finish}
          >
            {m.onboarding_skip()}
          </Button>
        </div>

        {step === 1 && <Welcome />}
        {step === 2 && <ConnectPrinter active={active} onAdded={() => next.current?.focus()} />}
        {step === 3 && active && <ChooseRoll view={active} />}

        <div className="flex shrink-0 gap-2.5 pt-2">
          {step > 1 && (
            <Button
              variant="outline"
              className="h-13 rounded-xl px-5 text-base"
              onClick={() => setStep(step - 1)}
            >
              {m.printers_back()}
            </Button>
          )}
          <Button
            ref={next}
            className="h-13 min-w-0 flex-1 rounded-xl text-base"
            onClick={isLast ? finish : () => setStep(step + 1)}
          >
            <span className="truncate">{callToAction}</span>
          </Button>
        </div>
      </div>
    </main>
  )
}

function Welcome() {
  const points = [
    m.onboarding_point_server(),
    m.onboarding_point_content(),
    m.onboarding_point_templates(),
  ]
  return (
    <div className="flex flex-1 flex-col justify-center gap-7">
      <div className="flex items-center gap-3.5">
        <LogoMark className="size-22 shrink-0 rounded-[22px] shadow-[0_16px_32px_-12px_rgb(9_9_11/.45)]" />
        <span className="text-[34px] leading-none font-semibold tracking-[-0.035em]">metka</span>
      </div>
      <div className="flex flex-col gap-2.5">
        <h1 className="text-3xl leading-[1.15] font-semibold tracking-[-0.02em] text-balance">
          {m.onboarding_welcome_title()}
        </h1>
        <p className="text-base leading-normal text-muted-foreground">
          {m.onboarding_welcome_body()}
        </p>
      </div>
      <ul className="flex flex-col gap-3 text-[15px]">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5">
            <CheckIcon className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden />
            {point}
          </li>
        ))}
      </ul>
    </div>
  )
}

function StepHeading({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  // The content of the page has changed; screen readers should start here.
  useEffect(() => ref.current?.focus(), [])
  return (
    <div className="flex flex-col gap-2">
      <h1
        ref={ref}
        tabIndex={-1}
        className="text-[26px] leading-tight font-semibold tracking-[-0.02em] outline-none"
      >
        {title}
      </h1>
      <p className="text-[15px] leading-normal text-muted-foreground">{children}</p>
    </div>
  )
}

function ConnectPrinter(props: {
  active: PrinterView | null
  /** The button that had the focus is gone. */
  onAdded: () => void
}) {
  const { active, onAdded } = props
  // Adding another one is possible, but rarely what somebody wants here.
  const [isAdding, setIsAdding] = useState(active === null)
  const [announcement, setAnnouncement] = useState('')
  return (
    <div className="flex flex-1 flex-col gap-5 pt-6">
      <StepHeading title={m.onboarding_printer_title()}>{m.onboarding_printer_body()}</StepHeading>
      <output className="sr-only">{announcement}</output>
      {active && !isAdding ? (
        <>
          <div className="flex items-center gap-3 rounded-xl border-[1.5px] border-primary p-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <PrinterIcon className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-medium break-words">{active.printer.name}</span>
              <span className="text-[13px] text-muted-foreground">
                {active.isSystem
                  ? m.printers_state_system()
                  : active.state === 'connected'
                    ? m.printers_state_connected()
                    : m.printers_state_disconnected()}
              </span>
            </span>
            {active.state === 'connected' && (
              <CheckIcon className="size-5" strokeWidth={1.75} aria-hidden />
            )}
          </div>
          <Button variant="outline" className="h-11 self-start" onClick={() => setIsAdding(true)}>
            <PlusIcon />
            {m.onboarding_add_other()}
          </Button>
        </>
      ) : (
        <>
          <AddPrinterPanel
            onAdded={({ name, transport }) => {
              setIsAdding(false)
              setAnnouncement(
                transport === 'system'
                  ? m.onboarding_added({ name })
                  : m.onboarding_connected({ name }),
              )
              onAdded()
            }}
          />
          <p className="text-[13px] leading-normal text-muted-foreground">
            {m.onboarding_printer_skip_hint()}
          </p>
        </>
      )}
    </div>
  )
}

function ChooseRoll({ view }: { view: PrinterView }) {
  const { printer, driver, loaded } = view
  const { roll, isDetected } = loaded
  const { settings } = useSettings()
  const [isCustomOpen, setIsCustomOpen] = useState(false)
  const capabilities = driver?.capabilities ?? null
  const presets = getRollPresets(capabilities).slice(0, 3).map(toRoll)
  const isPreset = presets.some((preset) => roll && getRollKey(preset) === getRollKey(roll))
  const rolls = roll && !isPreset ? [roll, ...presets.slice(0, 2)] : presets
  const byKey = new Map(rolls.map((value) => [getRollKey(value), value]))
  const select = (value: Roll) => void saveSettings(printer, { roll: value })

  return (
    <div className="flex flex-1 flex-col gap-5 pt-6">
      <StepHeading title={m.onboarding_roll_title()}>
        {roll && isDetected
          ? m.onboarding_roll_detected({
              name: printer.name,
              size: getSizeName(roll, settings.units),
            })
          : m.onboarding_roll_body({ name: printer.name })}
      </StepHeading>
      <RadioGroup
        aria-label={m.print_roll()}
        value={roll ? getRollKey(roll) : null}
        readOnly={isDetected}
        onValueChange={(key) => {
          const value = typeof key === 'string' ? byKey.get(key) : undefined
          if (value) select(value)
        }}
        className="grid grid-cols-2 gap-2.5"
      >
        {rolls.map((value) => (
          <Radio.Root key={getRollKey(value)} value={getRollKey(value)} className={tile}>
            <RollOutline roll={value} />
            <span className="text-sm">{getSizeName(value, settings.units)}</span>
          </Radio.Root>
        ))}
        {!isDetected && (
          <button
            type="button"
            className={cn(tile, 'border-dashed border-border-strong')}
            onClick={() => setIsCustomOpen(true)}
          >
            <PlusIcon className="size-5" strokeWidth={1.75} aria-hidden />
            <span className="text-sm">{m.onboarding_roll_custom()}</span>
          </button>
        )}
      </RadioGroup>
      <CustomRollDialog
        open={isCustomOpen}
        onOpenChange={setIsCustomOpen}
        initial={roll}
        capabilities={capabilities}
        onSubmit={select}
      />
    </div>
  )
}

const tile =
  'flex h-24 cursor-default flex-col items-center justify-center gap-2.5 rounded-xl border bg-background outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:font-medium data-checked:shadow-[inset_0_0_0_0.5px_var(--primary)]'

/** Shape of a roll in proportion, at most 50 x 40 px. */
function RollOutline({ roll }: { roll: Roll }) {
  const scale = Math.min(1, 50 / roll.width, 40 / roll.height)
  return (
    <span
      aria-hidden
      className={cn(
        'border-[1.5px] border-foreground',
        roll.shape === 'round' ? 'rounded-full' : 'rounded-xs',
      )}
      style={{ width: roll.width * scale, height: roll.height * scale }}
    />
  )
}
