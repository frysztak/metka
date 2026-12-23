/** Midnight in UTC of the local calendar day, so that daylight saving does not change differences. */
const toDay = (timestamp: number) => {
  const date = new Date(timestamp)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
}

/**
 * `today`, `yesterday`, `3 days ago`, `last week`, `2 months ago`, in the given language.
 * Null if the timestamp is not a date, which a file from elsewhere can cause.
 */
export function formatRelativeDay(timestamp: number, now: number, locale: string): string | null {
  const day = toDay(timestamp)
  if (Number.isNaN(day)) return null
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  // Clocks of two devices may differ a little; nothing was edited tomorrow.
  // Not negative: the label may have been edited after `now` was taken.
  const days = Math.max(0, toDay(now) - day)
  if (days < 7) return format.format(-days, 'day')
  if (days < 30) return format.format(-Math.floor(days / 7), 'week')
  if (days < 365) return format.format(-Math.floor(days / 30), 'month')
  return format.format(-Math.floor(days / 365), 'year')
}
