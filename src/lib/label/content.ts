/** What date and serial elements say on a given day and copy. */
import type { DateElement, DateFormat, DateLocale, SerialElement, TextLikeElement } from './schema'

export interface ContentContext {
  /** Day of printing, for dates without a fixed date. Default: now. */
  now?: Date
  /** 0 for the first copy. Default 0. */
  copyIndex?: number
}

const MONTHS: Record<DateLocale, readonly string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  pl: ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'],
}

export function formatDate(date: Date, format: DateFormat, locale: DateLocale): string {
  const day = String(date.getDate())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const year = String(date.getFullYear()).padStart(4, '0')
  const dd = day.padStart(2, '0')
  const monthName = MONTHS[locale][date.getMonth()] ?? ''
  switch (format) {
    case 'd-mmm-yyyy':
      return `${day} ${monthName} ${year}`
    case 'dd.mm.yyyy':
      return `${dd}.${month}.${year}`
    case 'yyyy-mm-dd':
      return `${year}-${month}-${dd}`
    case 'dd/mm/yyyy':
      return `${dd}/${month}/${year}`
    case 'mm/dd/yyyy':
      return `${month}/${dd}/${year}`
    case 'mmm-yyyy':
      return `${monthName} ${year}`
  }
}

export function getDateValue(element: DateElement, now: Date = new Date()): Date {
  const [year, month, day] = element.date
    ? element.date.split('-').map(Number)
    : [now.getFullYear(), now.getMonth() + 1, now.getDate()]
  // Built from parts, in local time: `new Date('2026-12-20')` would be midnight UTC.
  const date = new Date(2000, 0, 1)
  date.setFullYear(year ?? 2000, (month ?? 1) - 1, (day ?? 1) + element.offsetDays)
  return date
}

export function getSerialValue(element: SerialElement, copyIndex = 0): string {
  // Counting down stops at zero.
  const number = Math.max(0, element.start + element.step * copyIndex)
  return String(number).padStart(element.digits, '0')
}

/** The text an element prints. */
export function resolveText(element: TextLikeElement, context: ContentContext = {}): string {
  switch (element.type) {
    case 'text':
      return element.content
    case 'date': {
      const date = getDateValue(element, context.now)
      return element.prefix + formatDate(date, element.format, element.locale) + element.suffix
    }
    case 'serial':
      return element.prefix + getSerialValue(element, context.copyIndex) + element.suffix
  }
}
