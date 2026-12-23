import { z } from 'zod'
import { unitSystems } from './label/units'

/**
 * Preferences stored on the server, shared by all devices. Theme and language are not here: they
 * belong to a device and must be known before the first request (`theme.ts`, Paraglide's cookie).
 */
export const settingsSchema = z.object({
  units: z.enum(unitSystems),
  /** Connect to the default printer when the app opens. */
  reconnectToLastPrinter: z.boolean(),
  /** Compare the loaded roll with the label before printing. */
  warnOnRollMismatch: z.boolean(),
  onboardingCompleted: z.boolean(),
})

export type Settings = z.infer<typeof settingsSchema>

export const defaultSettings: Settings = {
  units: 'mm',
  reconnectToLastPrinter: true,
  warnOnRollMismatch: true,
  onboardingCompleted: false,
}
