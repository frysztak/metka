import { useState } from 'react'
import { getLocale } from '@/paraglide/runtime'

export const labelSorts = ['updated', 'name'] as const
export type LabelSort = (typeof labelSorts)[number]

/** Expects labels as `labels.list` returns them: last edited first. */
export function sortLabels<T extends { name: string }>(
  labels: readonly T[],
  sort: LabelSort,
  locale: string = getLocale(),
): T[] {
  if (sort === 'updated') return [...labels]
  const { compare } = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
  return labels.toSorted((a, b) => compare(a.name, b.name))
}

const STORAGE_KEY = 'metka-label-sort'

/** Remembered on this device. */
export function useLabelSort(): [LabelSort, (sort: LabelSort) => void] {
  const [sort, setSort] = useState<LabelSort>(() =>
    localStorage.getItem(STORAGE_KEY) === 'name' ? 'name' : 'updated',
  )
  return [
    sort,
    (value) => {
      localStorage.setItem(STORAGE_KEY, value)
      setSort(value)
    },
  ]
}
