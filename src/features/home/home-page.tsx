import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { PlusIcon, SearchIcon, TagIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { PageHeader } from '@/components/layout/page-header'
import { PageMessage } from '@/components/layout/page-message'
import { useIsOffline } from '@/components/layout/server-connection'
import { Button, buttonVariants } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useAppActions } from '@/features/command/app-actions-context'
import { CategoryChips } from '@/features/templates/category-chips'
import { filterTemplates } from '@/features/templates/filter-templates'
import { TemplateCard } from '@/features/templates/template-card'
import type { TemplateCategory } from '@/lib/label/templates'
import { matchesSearch } from '@/lib/text'
import { trpc } from '@/lib/trpc'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { BlankSizes } from './blank-sizes'
import { useCreateLabel } from './create-label'
import { ALL_LABELS, filterByFolder, UNFILED } from './folder-filter'
import { FolderChips } from './folder-nav'
import { FolderMenu } from './folder-dialogs'
import type { LabelSummary } from './label-card'
import { cardGrid, LabelGrid, SortMenu } from './label-list'
import { sortLabels, useLabelSort } from './label-sort'
import { PrinterCard } from './printer-card'

/** On the start page; the rest is behind "See all". */
const RECENT_COUNT = 8
/** Shown in the strip as long as no category is chosen, one from each of the common ones. */
const FEATURED_TEMPLATES = ['moving-box', 'return-address', 'price-tag', 'file-folder']

const route = getRouteApi('/_app/')

export function HomePage() {
  const { folder } = route.useSearch()
  return folder === undefined ? <StartPage /> : <FolderPage key={folder} folder={folder} />
}

function StartPage() {
  const labels = useQuery(trpc.labels.list.queryOptions())
  const [sort, setSort] = useLabelSort()
  const [category, setCategory] = useState<TemplateCategory>()
  // Phones only. Larger screens have the search in the header.
  const [search, setSearch] = useState('')
  const query = search.trim()

  return (
    <div className="flex flex-col gap-4 md:gap-9">
      <div className="contents md:flex md:flex-col md:gap-3">
        <PageHeader
          title={m.nav_labels()}
          mobileTitle={m.nav_labels_short()}
          mobileLink="settings"
        />
        <div className="hidden flex-col gap-3 md:flex">
          <h2 className="text-sm font-medium text-muted-foreground">{m.home_start_blank()}</h2>
          <BlankSizes />
        </div>
      </div>

      <div className="flex flex-col gap-4 md:hidden">
        <PrinterCard />
        <InputGroup className="h-11 rounded-lg shadow-none">
          <InputGroupAddon className="pl-3">
            <SearchIcon className="size-4.5" strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.search_placeholder()}
            aria-label={m.search_placeholder()}
            className="text-base"
          />
        </InputGroup>
        <CategoryChips value={category} onValueChange={setCategory} />
      </div>

      {labels.data ? (
        <RecentLabels labels={labels.data} query={query} sort={sort} onSortChange={setSort} />
      ) : (
        <LabelsPlaceholder isError={labels.isError} onRetry={() => void labels.refetch()} />
      )}

      {!query && (
        <section className="flex flex-col gap-2.5 md:hidden">
          <h2 className="text-base font-semibold">{m.home_start_blank()}</h2>
          <BlankSizes />
        </section>
      )}

      <TemplateStrip category={category} onCategoryChange={setCategory} query={query} />
    </div>
  )
}

interface RecentLabelsProps {
  labels: readonly LabelSummary[]
  query: string
  sort: ReturnType<typeof useLabelSort>[0]
  onSortChange: ReturnType<typeof useLabelSort>[1]
}

function RecentLabels({ labels, query, sort, onSortChange }: RecentLabelsProps) {
  const { pickFile } = useAppActions()
  const isOffline = useIsOffline()
  if (labels.length === 0) return query ? null : <NoLabels />

  if (query) {
    const found = labels.filter((label) => matchesSearch(label.name, query))
    if (found.length === 0) return null
    return (
      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">{m.home_labels()}</h2>
        <LabelGrid labels={sortLabels(found, sort)} />
      </section>
    )
  }

  const sorted = sortLabels(labels, sort).slice(0, RECENT_COUNT)
  return (
    <section className="flex flex-col gap-2.5 md:gap-3">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">
          {sort === 'updated' ? m.home_recent() : m.home_labels()}
        </h2>
        <Link
          to="/"
          search={{ folder: ALL_LABELS }}
          className={cn(
            'rounded-sm px-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:px-2 md:text-[13px]',
            labels.length <= RECENT_COUNT && 'md:hidden',
          )}
        >
          {m.home_see_all()}
        </Link>
        <Button
          variant="outline"
          className="h-8 px-2.5 text-[13px] font-normal shadow-none max-md:hidden"
          disabled={isOffline}
          onClick={pickFile}
        >
          {m.home_open_file()}
        </Button>
        <SortMenu value={sort} onValueChange={onSortChange} className="max-md:hidden" />
      </div>
      <LabelGrid labels={sorted} isPreview />
    </section>
  )
}

/** The design's empty state. */
function NoLabels() {
  const { createDefault, isDisabled } = useCreateLabel()
  const { pickFile } = useAppActions()
  return (
    <section
      aria-label={m.nav_labels()}
      className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border-strong px-6 py-8 text-center md:py-12"
    >
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted">
        <TagIcon className="size-6.5" strokeWidth={1.75} />
      </span>
      <div className="flex max-w-105 flex-col gap-1.5">
        <h2 className="text-lg font-semibold">{m.home_empty_title()}</h2>
        <p className="text-sm/normal text-pretty text-muted-foreground">
          <span className="max-md:hidden">{m.home_empty_hint()}</span>
          <span className="md:hidden">{m.home_empty_hint_mobile()}</span>
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button className="h-9.5 px-4" disabled={isDisabled} onClick={createDefault}>
          <PlusIcon />
          {m.action_new_label()}
        </Button>
        <Button
          variant="outline"
          className="h-9.5 px-4 shadow-none"
          disabled={isDisabled}
          onClick={pickFile}
        >
          {m.home_open_file()}
        </Button>
      </div>
    </section>
  )
}

function LabelsPlaceholder({ isError, onRetry }: { isError: boolean; onRetry: () => void }) {
  if (isError) {
    return (
      <PageMessage title={m.home_load_failed()} body={m.home_load_failed_body()}>
        <Button variant="outline" onClick={onRetry}>
          {m.action_retry()}
        </Button>
      </PageMessage>
    )
  }
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <Skeleton className="h-8 w-28" />
      <div className={cn(cardGrid, 'max-md:[&>div:nth-child(n+3)]:hidden')}>
        {[1, 2, 3, 4].map((key) => (
          <div key={key} className="flex flex-col gap-2.5">
            <Skeleton className="aspect-5/3 rounded-lg md:aspect-video" />
            <Skeleton className="h-9 w-3/5" />
          </div>
        ))}
      </div>
    </div>
  )
}

interface TemplateStripProps {
  category: TemplateCategory | undefined
  onCategoryChange: (category: TemplateCategory | undefined) => void
  query: string
}

function TemplateStrip({ category, onCategoryChange, query }: TemplateStripProps) {
  const { createFromTemplate, isDisabled } = useCreateLabel()
  const matching = filterTemplates({ category, search: query })
  const templates =
    category || query
      ? matching
      : FEATURED_TEMPLATES.flatMap((id) => matching.filter((template) => template.id === id))

  return (
    <section className="flex flex-col gap-2.5 md:gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{m.nav_templates()}</h2>
        <Link
          to="/templates"
          search={category ? { category } : {}}
          className="rounded-sm px-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[13px]"
        >
          {m.home_see_all()}
        </Link>
      </div>
      <div className="max-md:hidden">
        <CategoryChips value={category} onValueChange={onCategoryChange} />
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{m.templates_none()}</p>
      ) : (
        <ul className={cardGrid}>
          {templates.map((template) => (
            <li key={template.id} className="min-w-0">
              <TemplateCard
                template={template}
                variant="compact"
                disabled={isDisabled}
                onClick={() => createFromTemplate(template)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** All labels, or those of one folder. */
function FolderPage({ folder }: { folder: string }) {
  const labels = useQuery(trpc.labels.list.queryOptions())
  const folders = useQuery(trpc.folders.list.queryOptions())
  const navigate = route.useNavigate()
  const [sort, setSort] = useLabelSort()
  const { createDefault, isDisabled } = useCreateLabel()
  const isFixed = folder === ALL_LABELS || folder === UNFILED
  const current = folders.data?.folders.find((row) => row.id === folder)

  if (!isFixed && folders.data && !current) {
    return (
      <PageMessage title={m.home_folder_missing()}>
        <Link
          to="/"
          search={{ folder: ALL_LABELS }}
          className={buttonVariants({ variant: 'outline' })}
        >
          {m.home_show_all()}
        </Link>
      </PageMessage>
    )
  }

  const title =
    folder === ALL_LABELS
      ? m.home_all_labels()
      : folder === UNFILED
        ? m.home_no_folder()
        : (current?.name ?? '')
  const shown = labels.data && sortLabels(filterByFolder(labels.data, folder), sort)

  let content: ReactNode
  if (!shown) {
    content = <LabelsPlaceholder isError={labels.isError} onRetry={() => void labels.refetch()} />
  } else if (shown.length > 0) {
    content = <LabelGrid labels={shown} />
  } else if (isFixed) {
    content = <NoLabels />
  } else {
    content = (
      <PageMessage title={m.home_folder_empty_title()} body={m.home_folder_empty_body()}>
        <Button disabled={isDisabled} onClick={createDefault}>
          <PlusIcon />
          {m.action_new_label()}
        </Button>
      </PageMessage>
    )
  }

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 max-w-full max-md:flex-1">
          <PageHeader title={title} mobileLink="back">
            {current && (
              <FolderMenu
                folder={current}
                className="max-md:size-11"
                onDeleted={() => void navigate({ search: {}, replace: true })}
              />
            )}
          </PageHeader>
        </div>
        <SortMenu value={sort} onValueChange={setSort} className="max-md:-mt-3 max-md:h-9" />
      </div>
      <FolderChips folder={folder} />
      {content}
    </div>
  )
}
