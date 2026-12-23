import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import {
  bitmapToRgba,
  type DecodedPage,
  dotsToMm,
  fromNativeDensity,
  type VirtualPrinterOptions,
} from '@/lib/printing'
import { formatDimensions } from '@/lib/label'
import { useSettings } from '@/lib/use-settings'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { connections } from './session'
import type { PrinterView } from './use-printers'

/** Of the setting; the printer itself counts to 15. */
const DENSITY_MAX = 10
const COUNTS = [0, 1, 2, 3]
const LOADED_SIZES = [null, [50, 30], [40, 30], [40, 40], [62, 29]] as const
const LATENCIES = [0, 20, 100]

const getCountName = (value: number) =>
  value === 0 ? m.printers_sim_never() : m.printers_sim_after({ count: value })

/** Simulation controls and output of the virtual printer. */
export function VirtualPrinterPanel({ view }: { view: PrinterView }) {
  const transport = connections.virtualTransport
  const { settings } = useSettings()
  const [options, setOptions] = useState<VirtualPrinterOptions>({ ...transport.options })
  const [pages, setPages] = useState<readonly DecodedPage[]>([...transport.pages])

  useEffect(() => {
    // Both limits are cleared once they are reached.
    const refresh = () => {
      setPages([...transport.pages])
      setOptions({ ...transport.options })
    }
    const stopPages = transport.onPage(refresh)
    const stopState = transport.onStateChange(refresh)
    return () => {
      stopPages()
      stopState()
    }
  }, [transport])
  // Status changes also come from the simulation itself, such as running out of labels.
  const { status, state } = view
  const paperOut = state === 'connected' ? (status.paperOut ?? false) : (options.paperOut ?? false)
  const coverOpen =
    state === 'connected' ? (status.coverOpen ?? false) : (options.coverOpen ?? false)

  const simulate = (change: Parameters<typeof transport.simulate>[0]) => {
    transport.simulate(change)
    setOptions({ ...transport.options })
  }
  /** The simulation counts all pages, people count from now on. */
  const getLeft = (limit: number | undefined) =>
    limit === undefined ? 0 : Math.max(0, limit - pages.length)
  const getLimit = (count: number) => (count > 0 ? transport.pages.length + count : undefined)
  const size = (value: (typeof LOADED_SIZES)[number]) =>
    value
      ? formatDimensions(
          { shape: 'rect', width: value[0], height: value[1] },
          settings.units,
          getLocale(),
        )
      : m.printers_sim_size_unknown()
  const loadedIndex = LOADED_SIZES.findIndex(
    (value) =>
      value?.[0] === options.loadedLabel?.widthMm && value?.[1] === options.loadedLabel?.heightMm,
  )

  return (
    <section
      aria-labelledby="virtual-printer-title"
      className="flex flex-col gap-5 rounded-2xl border border-dashed border-border-strong p-4 md:p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="virtual-printer-title" className="text-base font-semibold">
          {view.printer.name}
        </h2>
        <p className="text-[13px] leading-normal text-muted-foreground">
          {m.printers_virtual_body()}
        </p>
      </div>

      <div className="grid gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
        <BatteryControl
          value={options.batteryPercent ?? 0}
          onChange={(batteryPercent) => simulate({ batteryPercent })}
        />
        <SelectControl
          label={m.printers_sim_size()}
          value={Math.max(0, loadedIndex)}
          options={LOADED_SIZES.map((_, index) => index)}
          getName={(index) => size(LOADED_SIZES[index] ?? null)}
          onChange={(index) => {
            const next = LOADED_SIZES[index]
            simulate({ loadedLabel: next ? { widthMm: next[0], heightMm: next[1] } : undefined })
          }}
        />
        <SelectControl
          label={m.printers_sim_speed()}
          value={options.latencyMs ?? 0}
          options={LATENCIES}
          getName={(value) =>
            value === 0
              ? m.printers_sim_speed_instant()
              : value > 50
                ? m.printers_sim_speed_slow()
                : m.printers_sim_speed_normal()
          }
          onChange={(latencyMs) => simulate({ latencyMs, printMs: latencyMs * 30 })}
        />
        <SelectControl
          label={m.printers_sim_paper_out_after()}
          value={getLeft(options.paperOutAfterPages)}
          options={COUNTS}
          getName={getCountName}
          onChange={(value) => simulate({ paperOutAfterPages: getLimit(value) })}
        />
        <SelectControl
          label={m.printers_sim_disconnect_after()}
          value={getLeft(options.disconnectAfterPages)}
          options={COUNTS}
          getName={getCountName}
          onChange={(value) => simulate({ disconnectAfterPages: getLimit(value) })}
        />
        <div className="flex flex-col justify-end gap-3 pointer-coarse:gap-1">
          <SwitchControl
            label={m.printers_sim_paper_out()}
            checked={paperOut}
            onChange={(next) => simulate({ paperOut: next })}
          />
          <SwitchControl
            label={m.printers_sim_cover_open()}
            checked={coverOpen}
            onChange={(next) => simulate({ coverOpen: next })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex min-h-9 items-center justify-between gap-3">
          <h3 className="text-[13px] font-medium">
            {m.printers_virtual_pages({ count: pages.length })}
          </h3>
          {pages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                transport.clear()
                setPages([])
                // They refer to pages that are gone.
                simulate({ paperOutAfterPages: undefined, disconnectAfterPages: undefined })
              }}
            >
              {m.printers_virtual_clear()}
            </Button>
          )}
        </div>
        {pages.length > 0 && (
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
            {pages.map((page, index) => (
              <PageItem
                // Pages are only ever added at the end.
                // oxlint-disable-next-line react/no-array-index-key
                key={index}
                page={page}
                number={index + 1}
                dpi={view.driver?.capabilities.dpi ?? 203}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

function PageItem({ page, number, dpi }: { page: DecodedPage; number: number; dpi: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { bitmap, params } = page
  useEffect(() => {
    const { data, width, height } = bitmapToRgba(bitmap)
    ref.current?.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0)
  }, [bitmap])
  const size = [bitmap.width, bitmap.height].map((dots) => Math.round(dotsToMm(dots, dpi)))
  return (
    <li className="flex flex-col gap-1.5">
      <canvas
        ref={ref}
        width={bitmap.width}
        height={bitmap.height}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- drawn, there is no file
        role="img"
        aria-label={m.printers_virtual_page_alt({ number })}
        className="w-full rounded-sm border bg-white"
      />
      <span className="text-xs text-muted-foreground tabular-nums">
        {m.printers_virtual_page({
          number,
          width: size[0] ?? 0,
          height: size[1] ?? 0,
          density: params.density === undefined ? '–' : fromNativeDensity(params.density),
          max: DENSITY_MAX,
          speed: params.speed ?? '–',
        })}
      </span>
    </li>
  )
}

function BatteryControl(props: { value: number; onChange: (value: number) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex justify-between text-[13px]">
        <span id={id} className="font-medium">
          {m.printers_battery()}
        </span>
        <span className="text-muted-foreground tabular-nums">{props.value}%</span>
      </div>
      <Slider
        aria-labelledby={id}
        min={0}
        max={100}
        value={[props.value]}
        onValueChange={(next) => props.onChange(typeof next === 'number' ? next : (next[0] ?? 0))}
        className="py-1"
      />
    </div>
  )
}

function SelectControl(props: {
  label: string
  value: number
  options: readonly number[]
  getName: (value: number) => string
  onChange: (value: number) => void
}): ReactNode {
  const id = useId()
  const { label, value, options, getName, onChange } = props
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </Label>
      <Select value={value} onValueChange={(next) => next !== null && onChange(next)}>
        <SelectTrigger id={id} className="w-full px-3 max-md:h-11!">
          <span className="truncate">{getName(value)}</span>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {options.map((option) => (
            <SelectItem key={option} value={option} className="pointer-coarse:min-h-11">
              {getName(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function SwitchControl(props: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-3 pointer-coarse:min-h-11">
      <Label htmlFor={id} className="text-[13px] font-medium">
        {props.label}
      </Label>
      <Switch id={id} checked={props.checked} onCheckedChange={props.onChange} />
    </div>
  )
}
