import { getRouteApi, Link } from '@tanstack/react-router'
import { CheckIcon, SearchIcon } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '@/components/layout/page-header'
import { PageMessage } from '@/components/layout/page-message'
import { Button, buttonVariants } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCreateLabel } from '@/features/home/create-label'
import { getRollSizeName, usePrinterRoll } from '@/features/label-size/printer-roll'
import { useSettings } from '@/lib/use-settings'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { CategoryChips } from './category-chips'
import { filterTemplates } from './filter-templates'
import { TemplateCard } from './template-card'

const route = getRouteApi('/_app/templates')

export function TemplatesPage() {
  const { category } = route.useSearch()
  const navigate = route.useNavigate()
  const { settings } = useSettings()
  const { createDefault, createFromTemplate, isDisabled } = useCreateLabel()
  const { printer, roll } = usePrinterRoll()
  const [search, setSearch] = useState('')
  const [onlyFitting, setOnlyFitting] = useState(false)
  // The roll can disappear while the filter is on.
  const isFiltered = onlyFitting && roll !== null

  const setCategory = (value: typeof category) =>
    void navigate({ search: value ? { category: value } : {}, replace: true })
  const templates = filterTemplates({
    search,
    ...(category ? { category } : {}),
    ...(isFiltered ? { roll } : {}),
  })
  const rollName = roll && getRollSizeName(roll, settings.units)
  // Whatever is searched for: no other word or category would help.
  const isRollUnmatched = isFiltered && filterTemplates({ roll }).length === 0

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <PageHeader title={m.nav_templates()} />
          <p className="text-sm text-muted-foreground max-md:hidden">{m.templates_intro()}</p>
        </div>
        <div className="flex gap-2 max-md:w-full">
          <InputGroup className="shadow-none max-md:h-11 max-md:flex-1 max-md:rounded-lg md:w-65 pointer-coarse:h-11">
            <InputGroupAddon className="pl-3">
              <SearchIcon strokeWidth={1.75} />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={m.templates_search_short()}
              aria-label={m.templates_search()}
              className="text-ellipsis max-md:text-base"
            />
          </InputGroup>
          {roll ? (
            <Button
              variant="outline"
              aria-pressed={isFiltered}
              onClick={() => setOnlyFitting(!isFiltered)}
              className={cn(
                'px-3 font-normal shadow-none max-md:h-11 max-md:rounded-lg pointer-coarse:h-11',
                isFiltered && 'border-primary font-medium dark:border-primary',
              )}
            >
              {isFiltered && <CheckIcon />}
              {m.templates_fits()}
            </Button>
          ) : (
            // Not simply disabled: the explanation has to be reachable by touch and keyboard.
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"
                    className="px-3 font-normal text-muted-foreground shadow-none max-md:h-11 max-md:rounded-lg pointer-coarse:h-11"
                  />
                }
              >
                {m.templates_fits()}
              </PopoverTrigger>
              <PopoverContent align="end" className="gap-3">
                <p>
                  {printer
                    ? m.templates_fits_no_roll({ printer: printer.name })
                    : m.templates_fits_no_printer()}
                </p>
                <Link
                  to="/printers"
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'pointer-coarse:h-11',
                  )}
                >
                  {m.templates_go_printers()}
                </Link>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>

      <CategoryChips value={category} onValueChange={setCategory} />
      {isFiltered && rollName && !isRollUnmatched && (
        <output className="text-[13px] text-muted-foreground">
          {m.templates_fits_active({ size: rollName })}
        </output>
      )}

      {isRollUnmatched && rollName ? (
        <PageMessage
          title={m.templates_none_for_roll({ size: rollName })}
          body={m.templates_none_for_roll_body()}
        >
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => setOnlyFitting(false)}>
              {m.templates_fits_off()}
            </Button>
            <Button disabled={isDisabled} onClick={createDefault}>
              {m.templates_blank_for_roll()}
            </Button>
          </div>
        </PageMessage>
      ) : templates.length === 0 ? (
        <PageMessage title={m.templates_none()} body={m.templates_none_body()}>
          <Button
            variant="outline"
            onClick={() => {
              setSearch('')
              setOnlyFitting(false)
              setCategory(undefined)
            }}
          >
            {m.templates_reset()}
          </Button>
        </PageMessage>
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-3.5 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] md:gap-5">
          {templates.map((template) => (
            <li key={template.id} className="min-w-0">
              <TemplateCard
                template={template}
                variant="full"
                disabled={isDisabled}
                onClick={() => createFromTemplate(template)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
