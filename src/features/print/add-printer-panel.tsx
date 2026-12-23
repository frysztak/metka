import { useQuery } from '@tanstack/react-query'
import {
  BluetoothIcon,
  CheckIcon,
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
import { m } from '@/paraglide/messages'
import { isSameDevice, type SavedPrinter } from './connections'
import { InfoBox } from './info-box'
import { ModelPicker } from './model-picker'
import { addSystemPrinter, connections, driverRegistry } from './session'
import { getErrorText, getUnsupportedText } from './texts'
import { type PrinterView, usePrinters } from './use-printers'

type Kind = DiscoveredPrinter['kind']
type Tab = Kind | 'system'

interface NewDevice {
  device: DiscoveredPrinter
  /** Another one although the server would recognise it as a saved printer. */
  separate: boolean
}

/** What several USB printers of one kind may report: M220s all have this one (phomemo-tools issue 53). */
const GENERIC_SERIALS = ['', '1234567890ABCDEF']

const hasSharedIdentity = ({ usb }: DiscoveredPrinter) =>
  usb !== null && GENERIC_SERIALS.includes(usb.serialNumber ?? '')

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
export function AddPrinterPanel({ onAdded }: { onAdded: (printer: SavedPrinter) => void }) {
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
      if (printer) onAdded(printer)
    } catch (cause) {
      // Closing the chooser is a decision, not a problem.
      const isWanted = signal.aborted || (isPrintError(cause) && cause.code === 'chooser-cancelled')
      if (!isWanted) setError(cause)
    } finally {
      setBusy(null)
    }
  }

  const addNew = async ({ device, separate }: NewDevice, signal: AbortSignal) => {
    const [best] = device.matches
    if (!device.certain || !best) {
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
    if (same && !hasSharedIdentity(device)) return connectKnown(same, device, signal)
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
          device={unidentified.device}
          isBusy={busy !== null}
          error={errorText}
          onBack={() => {
            setUnidentified(null)
            setError(null)
          }}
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
          <h3 className="text-[15px] font-semibold">{m.printers_known_title()}</h3>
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
            onClick={() => {
              setKnown(null)
              setError(null)
            }}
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

  return (
    <div className="flex flex-col gap-4">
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
          <TabsTrigger value="bluetooth" className="rounded-sm text-[13px]">
            Bluetooth
          </TabsTrigger>
          <TabsTrigger value="usb" className="rounded-sm text-[13px]">
            USB
          </TabsTrigger>
          <TabsTrigger value="system" className="rounded-sm text-[13px]">
            {m.printers_tab_system()}
          </TabsTrigger>
        </TabsList>

        {(['bluetooth', 'usb'] as const).map((value) => (
          <TabsContent key={value} value={value} className="flex flex-col gap-4">
            <DeviceTab
              kind={value}
              unsupported={getUnsupportedText(value, support)}
              busy={busy}
              printers={printers.filter(({ printer }) => printer.transport === value)}
              devices={permitted.filter((device) => device.kind === value)}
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
            className="font-semibold underline-offset-2 hover:underline focus-visible:underline"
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
          className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:underline disabled:opacity-50 max-md:py-2"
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
  if (unsupported) return <InfoBox>{unsupported}</InfoBox>
  const newDevices = devices.filter(
    (device) => !printers.some(({ printer }) => isSameDevice(printer, device)),
  )
  const connectButton = (key: string, onClick: () => void) => (
    <Button size="sm" className="px-3 max-md:h-10" disabled={busy !== null} onClick={onClick}>
      {busy === key && <BusyIcon />}
      {m.printers_connect()}
    </Button>
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px] text-muted-foreground">
        <Button className="px-3.5 max-md:h-11" disabled={busy !== null} onClick={props.onChoose}>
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
          {newDevices.map((device) => (
            <DeviceRow
              key={device.id}
              icon={PrinterIcon}
              name={(device.certain && device.matches[0]?.driver.name) || device.name || device.id}
              detail={kind === 'usb' ? m.printers_plugged_in() : m.printers_paired_before()}
            >
              {connectButton(device.id, () => props.onConnectDevice(device))}
            </DeviceRow>
          ))}
          {printers.map(({ printer, state }) => (
            <DeviceRow
              key={printer.id}
              icon={PrinterIcon}
              name={printer.name}
              detail={m.printers_already_added()}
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
        </ul>
      )}
      {kind === 'bluetooth' && (
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.printers_not_listed()}{' '}
          <button
            type="button"
            disabled={busy !== null}
            className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:underline disabled:opacity-50"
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
  children?: ReactNode
}) {
  const { icon: Icon, name, detail, children } = props
  return (
    <li className="flex items-center gap-3 border-b px-3.5 py-3 last:border-b-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
      {children}
    </li>
  )
}
