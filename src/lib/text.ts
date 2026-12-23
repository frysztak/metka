/** Lower-cases and removes diacritics, so that "zolw" finds "Żółw". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ł', 'l')
}

/** Whether every word of `query` occurs in `text`, ignoring case and diacritics. */
export function matchesSearch(text: string, query: string): boolean {
  const haystack = foldText(text)
  return foldText(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}
