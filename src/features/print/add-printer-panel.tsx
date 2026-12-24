import { useQuery } from '@tanstack/react-query'
import {
  BluetoothIcon,
  CheckIcon,
  CircleHelpIcon,
  FlaskConicalIcon,
  type LucideIcon,
  PrinterIcon,
  UsbIcon,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { BusyIcon } from './busy-icon'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  type DiscoveredPrinter,
  type DriverConfig,
  getPrintingSupport,
  isPrintError,
  listPermittedPrinters,
  type PrinterDriver,
  requestBluetoothPrinter,
  requestUsbPrinter,
  withAbort,
} from '@/lib/printing'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { isSameDevice, type SavedPrinter } from './connections'
import { InfoBox } from './info-box'
import { useFocusOnMount } from './initial-focus'
import { isUnknownDevice, ModelPicker } from './model-picker'
import { hasSharedSerial } from './open-pages'
import { getModelName, withPrinterName } from './printer-names'
import { addSystemPrinter, connections, driverRegistry } from './session'
import { getErrorText, getRollName, getUnsupportedText } from './texts'
import { touchArea } from './touch'
import { type PrinterView, usePrinters } from './use-printers'

type Kind = DiscoveredPrinter['kind']
type Tab = Kind | 'system'

interface NewDevice {
  device: DiscoveredPrinter
  /** Another one although the server would recognise it as a saved printer. */
  separate: boolean
}

/** The server takes a Bluetooth printer with this name for the same one, seen from another browser. */
const hasSameName = (printer: SavedPrinter, device: DiscoveredPrinter) =>
  device.kind === 'bluetooth' &&
  printer.transport === 'bluetooth' &&
  device.name !== '' &&
  printer.deviceName === device.name

async function connectKnown(
  printer: SavedPrinter,
  device: DiscoveredPrinter,
  signal: AbortSignal,
): Promise<SavedPrinter> {
  await connections.connect(printer, { device, signal })
  return printer
}

/** USB devices come and go; Bluetooth ones only after using the chooser. */
function usePermittedPrinters() {
  const query = useQuery({
    queryKey: ['permitted-printers'],
    queryFn: () => listPermittedPrinters(driverRegistry),
    staleTime: 0,
    gcTime: 0,
    // The entries hold device objects, which must not be compared or copied.
    structuralSharing: false,
  })
  const { refetch } = query
  useEffect(() => {
    if (!getPrintingSupport().usb) return
    const { usb } = navigator
    const refresh = () => void refetch()
    usb.addEventListener('connect', refresh)
    usb.addEventListener('disconnect', refresh)
    return () => {
      usb.removeEventListener('connect', refresh)
      usb.removeEventListener('disconnect', refresh)
    }
  }, [refetch])
  return query.data ?? []
}

/** Everything about adding a printer, for the dialog and the first-run screens. */
export function AddPrinterPanel(props: {
  onAdded: (printer: SavedPrinter) => void
  /** One below that of the heading around it. */
  headingLevel: 2 | 3
}) {
  const { onAdded, headingLevel } = props
  const support = getPrintingSupport()
  const [tab, setTab] = useState<Tab>(support.bluetooth || !support.usb ? 'bluetooth' : 'usb')
  /** What is being connected: a device id, `choose`, `all`, `system` or `virtual`. */
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [unidentified, setUnidentified] = useState<NewDevice | null>(null)
  /** Looks like a printer that is saved, but may be another one of the same kind. */
  const [known, setKnown] = useState<{ device: DiscoveredPrinter; printer: SavedPrinter } | null>(
    null,
  )
  /** Chosen devices no driver was made for. They stay in the list, so the user sees what became of them. */
  const [unknown, setUnknown] = useState<readonly DiscoveredPrinter[]>([])
  const root = useRef<HTMLDivElement>(null)
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  const { printers } = usePrinters()
  const permitted = usePermittedPrinters()
  const kind = tab === 'system' ? null : tab

  const run = async (
    key: string,
    action: (signal: AbortSignal) => Promise<SavedPrinter | null>,
  ) => {
    const { signal } = (attempt.current = new AbortController())
    setBusy(key)
    setError(null)
    try {
      const printer = await withAbort(action(signal), signal)
      if (printer) onAdded(withPrinterName(printer))
    } catch (cause) {
      // Closing the chooser is a decision, not a problem.
      const isWanted = signal.aborted || (isPrintError(cause) && cause.code === 'chooser-cancelled')
      if (!isWanted) setError(cause)
    } finally {
      setBusy(null)
    }
  }

  const addNew = async ({ device: found, separate }: NewDevice, signal: AbortSignal) => {
    const device = found.certain ? found : ((await found.identify?.(signal)) ?? found)
    // Cancelled while the printer was being asked.
    if (signal.aborted) return null
    const [best] = device.matches
    if (!device.certain || !best) {
      if (isUnknownDevice(device))
        setUnknown((list) => [...list.filter(({ id }) => id !== device.id), device])
      setUnidentified({ device, separate })
      return null
    }
    return connections.add(device, { driver: best.driver }, { signal, separate })
  }
  const addDevice = async (
    device: DiscoveredPrinter,
    signal: AbortSignal,
  ): Promise<SavedPrinter | null> => {
    // Closed while the chooser was open.
    if (signal.aborted) return null
    const all = printers.map(({ printer }) => printer)
    const same = all.find((printer) => isSameDevice(printer, device))
    if (same && !hasSharedSerial(device)) return connectKnown(same, device, signal)
    const similar = same ?? all.find((printer) => hasSameName(printer, device))
    if (similar) {
      setKnown({ device, printer: similar })
      return null
    }
    return addNew({ device, separate: false }, signal)
  }
  const choose = (acceptAll: boolean) =>
    run(acceptAll ? 'all' : 'choose', async (signal) =>
      addDevice(
        await (tab === 'usb'
          ? requestUsbPrinter(driverRegistry)
          : requestBluetoothPrinter(driverRegistry, { acceptAll })),
        signal,
      ),
    )
  const addModel = (model: { driver: PrinterDriver; config?: DriverConfig }) => {
    if (!unidentified) return
    const { device, separate } = unidentified
    void run('model', (signal) => connections.add(device, model, { signal, separate }))
  }

  /** From one of the steps below to the list; the button that had the focus is gone. */
  const goBack = () => {
    setUnidentified(null)
    setKnown(null)
    setError(null)
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(),
    )
  }

  const errorText = error ? getErrorText(error, kind) : null
  const cancelRow = busy !== null && busy !== 'system' && busy !== 'virtual' && (
    <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
      <output>{m.printers_state_connecting()}</output>
      <Button
        variant="outline"
        size="sm"
        className="px-3 max-md:h-10"
        onClick={() => attempt.current?.abort()}
      >
        {m.printers_connect_cancel()}
      </Button>
    </div>
  )
  if (unidentified) {
    return (
      <div className="flex flex-col gap-4">
        <ModelPicker
          headingLevel={headingLevel}
          device={unidentified.device}
          isBusy={busy !== null}
          error={errorText}
          onBack={goBack}
          onSubmit={addModel}
        />
        {cancelRow}
      </div>
    )
  }
  if (known) {
    const { device, printer } = known
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <StepTitle level={headingLevel}>{m.printers_known_title()}</StepTitle>
          <p className="text-[13px] leading-normal text-muted-foreground">
            {m.printers_known_body({
              device: device.name || m.printers_model_unnamed(),
              name: printer.name,
            })}
          </p>
        </div>
        {errorText && <InfoBox isError>{errorText}</InfoBox>}
        <div className="flex gap-2 max-md:flex-col-reverse">
          <Button
            variant="ghost"
            className="max-md:h-11 md:-ml-2.5"
            disabled={busy !== null}
            onClick={goBack}
          >
            {m.printers_back()}
          </Button>
          <Button
            variant="outline"
            className="max-md:h-11 md:ml-auto"
            disabled={busy !== null}
            onClick={() =>
              void run('separate', async (signal) => {
                const added = await addNew({ device, separate: true }, signal)
                if (!added) setKnown(null)
                return added
              })
            }
          >
            {m.printers_add_separate()}
          </Button>
          <Button
            className="max-md:h-11"
            disabled={busy !== null}
            onClick={() => void run('same', (signal) => connectKnown(printer, device, signal))}
          >
            {m.printers_known_same()}
          </Button>
        </div>
        {cancelRow}
      </div>
    )
  }

  const tabs = [
    {
      value: 'bluetooth',
      name: 'Bluetooth',
      unsupported: getUnsupportedText('bluetooth', support),
    },
    { value: 'usb', name: 'USB', unsupported: getUnsupportedText('usb', support) },
    { value: 'system', name: m.printers_tab_system(), unsupported: null },
  ] as const
  return (
    <div ref={root} className="flex flex-col gap-4">
      <Tabs
        value={tab}
        onValueChange={(value: Tab) => {
          setTab(value)
          setError(null)
        }}
        className="gap-4"
      >
        <TabsList
          aria-label={m.printers_add_connection()}
          className="grid h-9.5! w-full grid-cols-3 rounded-md max-md:h-11!"
        >
          {tabs.map(({ value, name, unsupported }) => (
            <TabsTrigger
              key={value}
              value={value}
              // Without a button to start with, another tab is the way to go.
              data-autofocus={value === tab && unsupported ? '' : undefined}
              className="rounded-sm text-[13px]"
            >
              {name}
            </TabsTrigger>
          ))}
        </TabsList>

        {(['bluetooth', 'usb'] as const).map((value) => (
          <TabsContent key={value} value={value} className="flex flex-col gap-4">
            <DeviceTab
              kind={value}
              unsupported={getUnsupportedText(value, support)}
              busy={busy}
              printers={printers.filter(({ printer }) => printer.transport === value)}
              devices={[
                ...permitted,
                ...unknown.filter((device) => permitted.every(({ id }) => id !== device.id)),
              ].filter((device) => device.kind === value)}
              onChoose={() => void choose(false)}
              onChooseAll={() => void choose(true)}
              onConnect={(printer) =>
                void run(printer.id, async (signal) => {
                  await connections.connect(printer, { signal })
                  return printer
                })
              }
              onConnectDevice={(device) =>
                void run(device.id, (signal) => addDevice(device, signal))
              }
            />
          </TabsContent>
        ))}

        <TabsContent value="system" className="flex flex-col gap-4">
          <p className="text-[13px] leading-normal text-muted-foreground">
            {m.printers_system_body()}
          </p>
          <div>
            <Button
              data-autofocus
              className="px-3.5 max-md:h-11"
              disabled={busy !== null}
              onClick={() =>
                void run('system', () => addSystemPrinter(m.printers_transport_system()))
              }
            >
              {busy === 'system' ? <BusyIcon /> : <PrinterIcon />}
              {m.printers_system_add()}
            </Button>
          </div>
        </TabsContent>
      </Tabs>

      {cancelRow}
      {errorText && <InfoBox isError>{errorText}</InfoBox>}
      {tab !== 'system' && (
        <InfoBox>
          {m.printers_browsers_before()}{' '}
          <button
            type="button"
            className={cn(
              touchArea,
              'font-semibold underline-offset-2 hover:underline focus-visible:underline',
            )}
            onClick={() => setTab('system')}
          >
            {m.printers_tab_system()}
          </button>{' '}
          {m.printers_browsers_after()}
        </InfoBox>
      )}
      <div className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
        <FlaskConicalIcon className="size-4" strokeWidth={1.75} aria-hidden />
        {m.printers_virtual_question()}
        <button
          type="button"
          disabled={busy !== null}
          className={cn(touchArea, link)}
          onClick={() =>
            void run('virtual', () => connections.addVirtual(m.printers_transport_virtual()))
          }
        >
          {m.printers_virtual_add()}
        </button>
      </div>
    </div>
  )
}

const link =
  'font-medium text-foreground underline-offset-2 hover:underline focus-visible:underline disabled:opacity-50'

function StepTitle({ level, children }: { level: 2 | 3; children: ReactNode }) {
  const Heading = `h${level}` as const
  const ref = useFocusOnMount<HTMLHeadingElement>()
  return (
    <Heading ref={ref} tabIndex={-1} className="text-[15px] font-semibold outline-none">
      {children}
    </Heading>
  )
}

function DeviceTab(props: {
  kind: Kind
  unsupported: string | null
  busy: string | null
  printers: PrinterView[]
  devices: DiscoveredPrinter[]
  onChoose: () => void
  onChooseAll: () => void
  onConnect: (printer: SavedPrinter) => void
  onConnectDevice: (device: DiscoveredPrinter) => void
}) {
  const { kind, unsupported, busy, printers, devices } = props
  const { settings } = useSettings()
  if (unsupported) return <InfoBox>{unsupported}</InfoBox>
  const newDevices = devices.filter(
    (device) => !printers.some(({ printer }) => isSameDevice(printer, device)),
  )
  const connectButton = (key: string, onClick: () => void, isUnknown = false) => (
    <Button
      size="sm"
      variant={isUnknown ? 'outline' : 'default'}
      className="px-3 max-md:h-10"
      disabled={busy !== null}
      onClick={onClick}
    >
      {busy === key && <BusyIcon />}
      {isUnknown ? m.printers_model_choose() : m.printers_connect()}
    </Button>
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px] text-muted-foreground">
        <Button
          data-autofocus
          className="px-3.5 max-md:h-11"
          disabled={busy !== null}
          onClick={props.onChoose}
        >
          {busy === 'choose' ? (
            <BusyIcon />
          ) : kind === 'usb' ? (
            <UsbIcon strokeWidth={1.75} />
          ) : (
            <BluetoothIcon strokeWidth={1.75} />
          )}
          {m.printers_choose()}
        </Button>
        <span>{kind === 'usb' ? m.printers_choose_hint_usb() : m.printers_choose_hint()}</span>
      </div>
      {printers.length + newDevices.length > 0 && (
        <ul className="overflow-hidden rounded-lg border">
          {printers.map(({ printer, state, loaded }) => (
            <DeviceRow
              key={printer.id}
              icon={PrinterIcon}
              name={printer.name}
              detail={
                state === 'connected'
                  ? m.printers_already_added()
                  : [
                      m.printers_paired_before(),
                      loaded.roll && getRollName(loaded.roll, settings.units),
                    ]
                      .filter(Boolean)
                      .join(' · ')
              }
            >
              {state === 'connected' ? (
                <span className="flex items-center gap-1 text-[13px] text-green-700 dark:text-green-400">
                  <CheckIcon className="size-4" strokeWidth={1.75} aria-hidden />
                  {m.printers_state_connected()}
                </span>
              ) : (
                connectButton(printer.id, () => props.onConnect(printer))
              )}
            </DeviceRow>
          ))}
          {newDevices.map((device) => {
            const isUnknown = isUnknownDevice(device)
            return (
              <DeviceRow
                key={device.id}
                icon={isUnknown ? CircleHelpIcon : PrinterIcon}
                isMuted={isUnknown}
                name={
                  (device.certain && device.matches[0] && getModelName(device.matches[0].driver)) ||
                  device.name ||
                  m.printers_model_unnamed()
                }
                detail={
                  isUnknown
                    ? m.printers_not_supported()
                    : kind === 'usb'
                      ? m.printers_plugged_in()
                      : m.printers_allowed_before()
                }
              >
                {connectButton(device.id, () => props.onConnectDevice(device), isUnknown)}
              </DeviceRow>
            )
          })}
        </ul>
      )}
      {kind === 'bluetooth' && (
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.printers_not_listed()}{' '}
          <button
            type="button"
            disabled={busy !== null}
            className={cn(touchArea, link)}
            onClick={props.onChooseAll}
          >
            {m.printers_show_all()}
          </button>
        </p>
      )}
    </>
  )
}

function DeviceRow(props: {
  icon: LucideIcon
  name: string
  detail: string
  isMuted?: boolean
  children?: ReactNode
}) {
  const { icon: Icon, name, detail, isMuted, children } = props
  return (
    <li className="flex items-center gap-3 border-b px-3.5 py-3 last:border-b-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon
          className={cn('size-4', isMuted && 'text-muted-foreground')}
          strokeWidth={1.75}
          aria-hidden
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium break-words">{name}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
      {children}
    </li>
  )
}
