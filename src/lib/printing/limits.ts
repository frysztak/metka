/** Ranges of user-supplied values, shared with the server's validation. */
export const DRIVER_CONFIG_LIMITS = {
  headWidthDots: { min: 8, max: 4096 },
  dpi: { min: 100, max: 1200 },
} as const

export const TUNING_LIMITS = {
  /** 20 always fits into a packet; 512 is the longest value of a Bluetooth characteristic. */
  chunkSize: { min: 20, max: 512 },
  chunkDelayMs: { min: 0, max: 500 },
  copyDelayMs: { min: 0, max: 10_000 },
} as const

/** Along the feed, either way: enough for a printer that misjudges the gap, not for a wrong label size. */
export const MAX_OFFSET_Y_MM = 10

/** Of one job: more than fit on any roll these printers take. Mostly protects from typing errors. */
export const MAX_COPIES = 500
