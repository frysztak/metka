import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { type FormEvent, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { BusyIcon } from './busy-icon'
import type { DiscoveredPrinter, DriverConfig, PrinterDriver } from '@/lib/printing'
import { m } from '@/paraglide/messages'
import { DriverConfigFields } from './driver-config-fields'
import { InfoBox } from './info-box'
import { getModelName, getVendorName } from './printer-names'
import { useFocusOnMount } from './initial-focus'
import { driverRegistry } from './session'
import { getVerificationText } from './texts'

/** Models a person can choose from, best guess first, grouped by vendor. */
export function getModelGroups(kind: DiscoveredPrinter['kind'] | null) {
  const drivers = driverRegistry
    .list()
    .filter((driver) => driver.id !== 'virtual')
    .filter((driver) => (kind === null ? true : kind === 'bluetooth' ? driver.ble : driver.usb))
  return [...Map.groupBy(drivers, (driver) => driver.vendor)].map(([vendor, models]) => ({
    vendor,
    drivers: models,
  }))
}

/** Whether nothing about a device tells that a driver was made for it. */
export const isUnknownDevice = ({ matches }: DiscoveredPrinter) =>
  matches.every((match) => match.confidence === 'generic')

/** Asks which model a device is. Most printers only tell their serial number. */
export function ModelPicker(props: {
  headingLevel: 2 | 3
  device: DiscoveredPrinter
  isBusy: boolean
  error: string | null
  onBack: () => void
  onSubmit: (model: { driver: PrinterDriver; config?: DriverConfig }) => void
}) {
  const { device, isBusy, error, onBack, onSubmit } = props
  const Heading = `h${props.headingLevel}` as const
  const id = useId()
  const [driverId, setDriverId] = useState<string | null>(null)
  const [config, setConfig] = useState<DriverConfig>({})
  const groups = getModelGroups(device.kind)
  const driver = groups.flatMap((group) => group.drivers).find((item) => item.id === driverId)
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const name = device.name || m.printers_model_unnamed()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (driver) onSubmit({ driver, config: driver.configure ? config : undefined })
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Heading
          ref={heading}
          id={`${id}-title`}
          tabIndex={-1}
          className="text-base font-semibold outline-none"
        >
          {m.printers_model_title()}
        </Heading>
        <p className="text-[13px] leading-normal text-muted-foreground">
          {isUnknownDevice(device)
            ? m.printers_model_unknown({ name })
            : m.printers_model_body({ name })}
        </p>
      </div>
      <RadioGroup
        aria-labelledby={`${id}-title`}
        value={driverId}
        onValueChange={(value) => setDriverId(typeof value === 'string' ? value : null)}
        className="flex max-h-80 flex-col overflow-y-auto rounded-lg border"
      >
        {groups.map((group) => (
          <fieldset key={group.vendor}>
            <legend className="w-full border-b bg-muted px-3.5 py-1.5 text-xs font-medium text-muted-foreground">
              {getVendorName(group.vendor)}
            </legend>
            {group.drivers.map((item) => (
              <Radio.Root
                key={item.id}
                value={item.id}
                className="group flex w-full cursor-default items-center gap-3 border-b px-3.5 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-border-strong group-data-checked:border-primary group-data-checked:bg-primary">
                  <Radio.Indicator className="size-1.5 rounded-full bg-primary-foreground" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{getModelName(item)}</span>
                  <span className="text-xs text-muted-foreground">
                    {getVerificationText(item.verification)}
                  </span>
                </span>
              </Radio.Root>
            ))}
          </fieldset>
        ))}
      </RadioGroup>
      {driver?.configure && <DriverConfigFields value={config} onChange={setConfig} />}
      {error && <InfoBox isError>{error}</InfoBox>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="px-3.5" onClick={onBack}>
          {m.printers_back()}
        </Button>
        <Button type="submit" className="px-3.5" disabled={!driver || isBusy}>
          {isBusy && <BusyIcon />}
          {m.printers_connect()}
        </Button>
      </div>
    </form>
  )
}
