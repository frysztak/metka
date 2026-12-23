import type { PrinterDriver } from '../types'
import { phomemoM220 } from './phomemo-m'
import { createPhomemoStatusParser } from './phomemo-status'

/**
 * For VirtualTransport: speaks the M220's protocol and can additionally report the loaded label size,
 * so the "different roll loaded" state can be tried out. Never matches a real device.
 */
export const virtualPrinter: PrinterDriver = {
  ...phomemoM220,
  id: 'virtual',
  vendor: 'Metka',
  name: 'Virtual printer',
  models: ['Virtual printer'],
  capabilities: {
    ...phomemoM220.capabilities,
    reports: { ...phomemoM220.capabilities.reports, labelSize: true, coverVerified: true },
  },
  match: { names: [], usb: [] },
  ble: null,
  copyDelayMs: 0,
  usb: null,
  createStatusParser: () => createPhomemoStatusParser({ virtualFrames: true }),
}
