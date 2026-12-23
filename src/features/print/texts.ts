/** Translated texts about printers. Call these during render, never at module level. */
import { getSizeName } from '@/lib/label/names'
import type { UnitSystem } from '@/lib/label'
import {
  type DiscoveredPrinter,
  type HeadAlignment,
  isPrintError,
  type MediaType,
  type PauseReason,
  type PrintErrorCode,
  type PrintSpeed,
  type Verification,
} from '@/lib/printing'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import type { SavedPrinter } from './connections'
import type { Roll } from './rolls'
import type { PrinterView } from './use-printers'

const mediaNames: Record<MediaType, () => string> = {
  gap: m.print_media_gap,
  continuous: m.print_media_continuous,
  'black-mark': m.print_media_black_mark,
}
const speedNames: Record<PrintSpeed, () => string> = {
  slow: m.print_speed_slow,
  normal: m.print_speed_normal,
  fast: m.print_speed_fast,
}
const alignmentNames: Record<HeadAlignment, () => string> = {
  left: m.printers_alignment_left,
  center: m.printers_alignment_center,
  right: m.printers_alignment_right,
  none: m.printers_alignment_none,
}
const transportNames: Record<SavedPrinter['transport'], () => string> = {
  bluetooth: () => 'Bluetooth',
  usb: () => 'USB',
  system: m.printers_transport_system,
  virtual: m.printers_transport_virtual,
}
const verificationTexts: Record<Verification, () => string> = {
  'hardware-tested': m.printers_verification_tested,
  'protocol-reference': m.printers_verification_reference,
  unverified: m.printers_verification_unverified,
}

const getProblemText = (problem: PauseReason) =>
  problem === 'cover-open' ? m.printers_sim_cover_open() : m.printers_sim_paper_out()
/** The state of a printer in a few words, the same everywhere. */
export function getPrinterStateText(
  printer: Pick<PrinterView, 'state' | 'problem' | 'isSystem'>,
): string {
  if (printer.problem) return getProblemText(printer.problem)
  if (printer.isSystem) return m.printers_state_system()
  if (printer.state === 'connected') return m.printers_state_connected()
  return printer.state === 'connecting'
    ? m.printers_state_connecting()
    : m.printers_state_disconnected()
}
export const getSpeedName = (speed: PrintSpeed) => speedNames[speed]()
export const getAlignmentName = (alignment: HeadAlignment) => alignmentNames[alignment]()
export const getTransportName = (transport: SavedPrinter['transport']) =>
  transportNames[transport]()
export const getVerificationText = (verification: Verification) => verificationTexts[verification]()

/** `50 × 30 mm, gap` */
export function getRollName(roll: Roll, units: UnitSystem): string {
  return `${getSizeName(roll, units)}, ${mediaNames[roll.mediaType]()}`
}

function isLinux(): boolean {
  return /linux/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent)
}

const errorTexts: Record<PrintErrorCode, () => string> = {
  'unsupported-browser': m.print_error_unsupported_browser,
  'insecure-context': m.print_error_insecure_context,
  'chooser-cancelled': m.print_error_chooser_cancelled,
  'different-device': m.print_error_different_device,
  'permission-denied': m.print_error_permission_denied,
  'connect-failed': m.print_error_connect_failed,
  'interface-busy': m.print_error_interface_busy,
  'no-compatible-interface': m.print_error_no_compatible_interface,
  disconnected: m.print_error_disconnected,
  'write-failed': m.print_error_write_failed,
  aborted: m.print_error_aborted,
  busy: m.print_error_busy,
  'media-mismatch': m.print_mismatch_title,
  'printer-cancelled': m.print_error_printer_cancelled,
  'invalid-job': m.print_error_invalid_job,
}

/** What went wrong and what to do about it. Anything but a PrintError comes from talking to the server. */
export function getErrorText(error: unknown, kind?: DiscoveredPrinter['kind'] | null): string {
  if (!isPrintError(error)) return m.print_error_server()
  if (kind === 'usb') {
    if (error.code === 'connect-failed') return m.print_error_connect_failed_usb()
    if (error.code === 'permission-denied' && isLinux()) return m.print_error_usb_linux_udev()
    if (error.code === 'interface-busy' && isLinux()) return m.print_error_usb_linux_usblp()
  }
  return errorTexts[error.code]()
}

/** Why Bluetooth or USB cannot be used here, or `null` if it can. */
export function getUnsupportedText(
  kind: DiscoveredPrinter['kind'],
  support: { secureContext: boolean; bluetooth: boolean; usb: boolean },
): string | null {
  if (support[kind]) return null
  if (!support.secureContext) return m.print_error_insecure_context()
  if (kind === 'bluetooth' && isLinux() && /chrome\//i.test(navigator.userAgent))
    return m.printers_bluetooth_linux_flag()
  return m.print_error_unsupported_browser()
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000_000],
  ['month', 2_592_000_000],
  ['week', 604_800_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
]

/** `3 days ago`, or `null` within the last minute. */
export function formatTimeAgo(time: number, now = Date.now()): string | null {
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' })
  for (const [unit, length] of UNITS) {
    const count = Math.floor((now - time) / length)
    if (count >= 1) return format.format(-count, unit)
  }
  return null
}
