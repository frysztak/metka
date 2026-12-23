import type { BleSupport, Bytes, PrinterEvent, PrinterStatus, StatusParser } from '../types'
import { bleUuid } from '../util'
import { bytes, US } from './commands'

/*
 * GATT layout and pacing. phomemo-tools only covers Bluetooth Classic (RFCOMM), so none of
 * this comes from it. Sources, all in agreement:
 *  - transcriptionstream/phomymo src/web/{ble,constants}.js (user-confirmed on an M220, issue 14)
 *  - mkuhlmann/pyphomemo protocol.py (M110)
 *  - s04/phomemo PROTOCOL.md (observed on an M02 Pro: ff02 write/write-without-response, ff03 notify)
 *  - odensc/phomemo-d30-web-bluetooth ("seems to work best with 128 bytes")
 */
export const PHOMEMO_BLE: BleSupport = {
  profiles: [
    {
      service: bleUuid(0xff00),
      writeCharacteristic: bleUuid(0xff02),
      notifyCharacteristic: bleUuid(0xff03),
    },
    // UNVERIFIED: alternative services phomymo tries for other Phomemo models.
    { service: bleUuid(0xffe0) },
    { service: bleUuid(0xae30) },
    { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455' },
  ],
  chunkSize: 128,
  chunkDelayMs: 20,
}

/*
 * Status queries `1F 11 nn` (s04/phomemo PROTOCOL.md, phomymo ble.js QUERY_COMMANDS).
 *
 * DANGER: never send `1F 11 nn` with an unknown nn, and nothing above 0x14 in particular: probing
 * higher opcodes is reported to have bricked an M02X (s04/phomemo PROTOCOL.md, sgrankin/phomemo).
 * This is why the "label" query (0x19) from phomymo is deliberately not used.
 */
export const PHOMEMO_QUERY = { firmware: 0x07, battery: 0x08, paper: 0x11, cover: 0x12 } as const

export const PHOMEMO_STATUS_QUERIES: readonly Bytes[] = Object.values(PHOMEMO_QUERY).map((query) =>
  bytes(US, 0x11, query),
)

/** Frame types after the `1A` marker. */
const FRAME = {
  temperature: 0x03,
  battery: 0x04,
  cover: 0x05,
  paper: 0x06,
  firmware: 0x07,
  serial: 0x08,
  power: 0x09,
  job: 0x0b,
  label: 0x0c,
  done: 0x0f,
  /** Not a Phomemo frame: only VirtualTransport sends it, to simulate label size detection. */
  virtualLabel: 0xfe,
} as const

/** Payload sizes; `firmware` and `serial` run to the end of the notification. */
const PAYLOAD: Readonly<Record<number, number>> = {
  [FRAME.temperature]: 1,
  [FRAME.battery]: 1,
  [FRAME.cover]: 1,
  [FRAME.paper]: 1,
  [FRAME.power]: 1,
  [FRAME.job]: 1,
  [FRAME.label]: 1,
  [FRAME.done]: 1,
  [FRAME.virtualLabel]: 4,
}

/** phomymo waits this long after a copy, also after the printer has reported it as printed (app.js). */
export const PHOMEMO_COPY_DELAY_MS = 500

/** Steps some printers send instead of a percentage when the battery is low: phomymo ble.js. */
const COARSE_BATTERY: Readonly<Record<number, number>> = { 0xa1: 10, 0xa2: 5, 0xa3: 3, 0xa4: 0 }
const SAME_ANSWER_MS = 1000

function statusEvent(status: PrinterStatus): PrinterEvent {
  return { type: 'status', status }
}

/**
 * Parses notifications (ff03) of the Phomemo family.
 *
 * Observed on an M02 Pro (s04/phomemo) and in agreement with kchromik/phomemo-t02-flutter:
 *   1A 03 A8/A9 temperature ok/too hot · 1A 05 98/99 cover closed/open · 1A 06 89/88 paper present/out
 *   1A 04 nn battery percent, or a step from COARSE_BATTERY · 1A 07 a b c firmware · 1A 0B B8 job cancelled · 1A 0F 0C page printed
 *   01 nn flow-control credit · 02 nn 00 packet limit (both skipped: writes are paced by time)
 *
 * UNVERIFIED on the M220. phomymo reads the cover values the other way round (98 = open), hence
 * `reports.coverVerified`: an open cover alone does not stop a job. PrintJob.resume() and
 * `PrintRequest.ignoreStatus` override a wrong reading.
 */
export function createPhomemoStatusParser(options: { virtualFrames?: boolean } = {}): StatusParser {
  let pending: number[] = []
  let serialPending = false
  let exactBatteryAt = Number.NEGATIVE_INFINITY

  const readBattery = (value: number): PrinterEvent | null => {
    if (value <= 100) {
      exactBatteryAt = Date.now()
      return statusEvent({ batteryPercent: value })
    }
    const batteryPercent = COARSE_BATTERY[value]
    // An M02 Pro at a normal level sends A1 right after its percentage (s04/phomemo).
    if (batteryPercent === undefined || Date.now() - exactBatteryAt < SAME_ANSWER_MS) return null
    return statusEvent({ batteryPercent })
  }

  const readFrame = (type: number, payload: readonly number[]): PrinterEvent | null => {
    const value = payload[0] ?? 0
    switch (type) {
      case FRAME.temperature:
        return value === 0xa8 || value === 0xa9 ? statusEvent({ overheated: value === 0xa9 }) : null
      case FRAME.battery:
        return readBattery(value)
      case FRAME.cover:
        return value === 0x98 || value === 0x99 ? statusEvent({ coverOpen: value === 0x99 }) : null
      case FRAME.paper:
        return value === 0x88 || value === 0x89 ? statusEvent({ paperOut: value === 0x88 }) : null
      case FRAME.job:
        return value === 0xb8 ? { type: 'print-cancelled' } : null
      case FRAME.done:
        return value === 0x0c ? { type: 'print-complete' } : null
      case FRAME.virtualLabel: {
        if (!options.virtualFrames) return null
        const [wLow = 0, wHigh = 0, hLow = 0, hHigh = 0] = payload
        const widthMm = (wLow | (wHigh << 8)) / 10
        const heightMm = (hLow | (hHigh << 8)) / 10
        return statusEvent({
          loadedLabel: widthMm > 0 && heightMm > 0 ? { widthMm, heightMm } : undefined,
        })
      }
      default:
        return null
    }
  }

  return {
    push(data) {
      // phomemo-tools README 4.5: the serial number follows its `1A 08` marker, possibly in a separate packet.
      if (serialPending && data[0] !== 0x1a) {
        serialPending = false
        if (data.length > 0 && data.every((byte) => byte >= 0x20 && byte < 0x7f)) {
          return [{ type: 'status', status: { serial: String.fromCharCode(...data) } }]
        }
      }
      serialPending = false
      const buffer = [...pending, ...data]
      pending = []
      const events: PrinterEvent[] = []
      let i = 0
      while (i < buffer.length) {
        const first = buffer[i]
        if (first === 0x01 || first === 0x02) {
          i += 2
          if (first === 0x02 && buffer[i] === 0x00) i++
          continue
        }
        if (first !== 0x1a) {
          i++
          continue
        }
        const type = buffer[i + 1]
        if (type === undefined) {
          pending = buffer.slice(i)
          break
        }
        if (type === FRAME.firmware) {
          const version = buffer.slice(i + 2, i + 5)
          if (version.length > 0)
            events.push({ type: 'status', status: { firmware: version.join('.') } })
          i += 2 + version.length
          continue
        }
        if (type === FRAME.serial) {
          const serial = buffer.slice(i + 2)
          if (serial.length > 0)
            events.push({ type: 'status', status: { serial: String.fromCharCode(...serial) } })
          else serialPending = true
          break
        }
        const size = PAYLOAD[type]
        if (size === undefined) {
          i += 2
          continue
        }
        if (i + 2 + size > buffer.length) {
          pending = buffer.slice(i)
          break
        }
        const event = readFrame(type, buffer.slice(i + 2, i + 2 + size))
        if (event) events.push(event)
        i += 2 + size
      }
      return events
    },
  }
}
