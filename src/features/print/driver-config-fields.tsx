import { useId } from 'react'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { type DriverConfig, GENERIC_ESCPOS_DEFAULTS } from '@/lib/printing'
import { m } from '@/paraglide/messages'

const HEAD_WIDTHS = [384, 512, 576, 640, 832]
const RESOLUTIONS = [180, 203, 300]

/** Print head of a printer the app has no own driver for. */
export function DriverConfigFields(props: {
  value: DriverConfig
  onChange: (config: DriverConfig) => void
  isDisabled?: boolean
}) {
  const { onChange } = props
  const id = useId()
  const config = { ...GENERIC_ESCPOS_DEFAULTS, ...props.value }
  const fields = [
    {
      key: 'headWidthDots' as const,
      label: m.printers_config_width(),
      options: HEAD_WIDTHS,
      format: (dots: number) =>
        m.printers_config_dots({ dots, mm: Math.round((dots * 25.4) / config.dpi) }),
    },
    {
      key: 'dpi' as const,
      label: m.printers_config_resolution(),
      options: RESOLUTIONS,
      format: (dpi: number) => `${dpi} dpi`,
    },
  ]
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-3">
        {fields.map(({ key, label, options, format }) => (
          <Field key={key} className="gap-1.5">
            <FieldLabel htmlFor={`${id}-${key}`} className="text-[13px]">
              {label}
            </FieldLabel>
            <Select
              value={config[key]}
              disabled={props.isDisabled}
              onValueChange={(next) => next !== null && onChange({ ...config, [key]: next })}
            >
              <SelectTrigger id={`${id}-${key}`} className="w-full px-3 max-md:h-11!">
                <span className="truncate">{format(config[key])}</span>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {options.map((option) => (
                  <SelectItem key={option} value={option} className="pointer-coarse:min-h-11">
                    {format(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ))}
      </div>
      <FieldDescription className="text-[13px]">{m.printers_config_hint()}</FieldDescription>
    </div>
  )
}
