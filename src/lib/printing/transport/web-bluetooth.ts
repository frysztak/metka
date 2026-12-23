import { errorMessage, errorName, PrintError } from '../errors'
import type { BleProfile, BleSupport } from '../types'
import { abortError, delay, withAbort } from '../util'
import { BaseTransport } from './transport'

export interface WebBluetoothOptions {
  connectAttempts?: number
  retryDelayMs?: number
  /** Pause between connecting and service discovery; some stacks fail without it (phomymo ble.js). */
  settleMs?: number
  /** Overrides of the driver's values, for experiments with real hardware. */
  chunkSize?: number
  chunkDelayMs?: number
}

const BUSY_ATTEMPTS = 5
const BUSY_DELAY_MS = 20

export class WebBluetoothTransport extends BaseTransport {
  readonly kind = 'bluetooth'
  readonly device: BluetoothDevice
  protected readonly chunkSize: number
  protected readonly chunkDelayMs: number
  protected readonly chunkWriteMs = 5
  readonly #profiles: readonly BleProfile[]
  readonly #attempts: number
  readonly #retryDelayMs: number
  readonly #settleMs: number
  #writeCharacteristic: BluetoothRemoteGATTCharacteristic | null = null
  #notifyCharacteristic: BluetoothRemoteGATTCharacteristic | null = null
  #skipNotifications = false
  /** After a write without response failed. */
  #preferResponse = false

  constructor(device: BluetoothDevice, support: BleSupport, options: WebBluetoothOptions = {}) {
    super()
    this.device = device
    this.#profiles = support.profiles
    this.chunkSize = options.chunkSize ?? support.chunkSize
    this.chunkDelayMs = options.chunkDelayMs ?? support.chunkDelayMs
    this.#attempts = options.connectAttempts ?? 3
    this.#retryDelayMs = options.retryDelayMs ?? 500
    this.#settleMs = options.settleMs ?? 100
  }

  get deviceId(): string {
    return this.device.id
  }

  get deviceName(): string {
    return this.device.name ?? ''
  }

  get canReceive(): boolean {
    return this.#notifyCharacteristic !== null
  }

  protected async open(signal: AbortSignal): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.#openOnce(signal)
        break
      } catch (error) {
        await this.close()
        if (signal.aborted) throw abortError(signal)
        if (error instanceof PrintError) throw error
        if (errorName(error) === 'SecurityError') {
          throw new PrintError('permission-denied', errorMessage(error), { cause: error })
        }
        // Right after a print or when just switched on, printers often refuse the first attempt.
        if (attempt >= this.#attempts)
          throw new PrintError('connect-failed', errorMessage(error), { cause: error })
        await delay(this.#retryDelayMs * attempt, signal)
      }
    }
    this.device.addEventListener('gattserverdisconnected', this.#onDisconnected)
    // The link may have dropped before the listener was attached.
    if (!this.device.gatt?.connected)
      throw new PrintError('connect-failed', 'The printer closed the connection')
  }

  async #openOnce(signal: AbortSignal): Promise<void> {
    const { gatt } = this.device
    if (!gatt) throw new PrintError('no-compatible-interface', 'The device has no GATT server')
    const server = await withAbort(gatt.connect(), signal)
    await delay(this.#settleMs, signal)
    const { write, notify } = await withAbort(this.#findCharacteristics(server), signal)
    this.#writeCharacteristic = write
    if (!notify || this.#skipNotifications) return
    try {
      await withAbort(notify.startNotifications(), signal)
      notify.addEventListener('characteristicvaluechanged', this.#onNotification)
      this.#notifyCharacteristic = notify
    } catch (error) {
      if (signal.aborted) throw error
      // Printing works without status reports. On Windows, though, this can kill the link of an
      // unbonded printer (phomymo ble.js): then connect again without notifications.
      await delay(this.#settleMs, signal)
      if (!gatt.connected) {
        this.#skipNotifications = true
        throw error
      }
    }
  }

  async #findCharacteristics(server: BluetoothRemoteGATTServer) {
    for (const profile of this.#profiles) {
      let characteristics: BluetoothRemoteGATTCharacteristic[]
      try {
        const service = await server.getPrimaryService(profile.service)
        characteristics = await service.getCharacteristics()
      } catch (error) {
        if (errorName(error) === 'NotFoundError') continue
        throw error
      }
      const write =
        characteristics.find(({ uuid }) => uuid === profile.writeCharacteristic) ??
        characteristics.find(({ properties }) => properties.writeWithoutResponse) ??
        characteristics.find(({ properties }) => properties.write)
      if (!write) continue
      const notify =
        characteristics.find(({ uuid }) => uuid === profile.notifyCharacteristic) ??
        characteristics.find(({ properties }) => properties.notify)
      return { write, notify: notify ?? null }
    }
    throw new PrintError('no-compatible-interface', 'The device offers no known printing service')
  }

  protected async writeChunk(chunk: Uint8Array<ArrayBuffer>): Promise<void> {
    const characteristic = this.#writeCharacteristic
    if (!characteristic) throw new PrintError('disconnected', 'The printer is not connected')
    const { write, writeWithoutResponse } = characteristic.properties
    const isUnconfirmed = writeWithoutResponse && !(write && this.#preferResponse)
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          if (isUnconfirmed) await characteristic.writeValueWithoutResponse(chunk)
          else await characteristic.writeValueWithResponse(chunk)
          return
        } catch (error) {
          // Chrome refuses a write while another operation is pending; nothing was sent then.
          if (attempt >= BUSY_ATTEMPTS || !/already in progress/i.test(errorMessage(error)))
            throw error
          await delay(BUSY_DELAY_MS)
        }
      }
    } catch (error) {
      // This chunk may have arrived, so it must not be sent again: PrintJob completes the page
      // with blank data. From then on the printer has to acknowledge what it gets.
      this.#preferResponse = true
      if (!this.device.gatt?.connected) {
        this.handleLinkLost()
        throw new PrintError('disconnected', errorMessage(error), { cause: error })
      }
      throw new PrintError('write-failed', errorMessage(error), { cause: error })
    }
  }

  protected async close(): Promise<void> {
    this.device.removeEventListener('gattserverdisconnected', this.#onDisconnected)
    this.#notifyCharacteristic?.removeEventListener(
      'characteristicvaluechanged',
      this.#onNotification,
    )
    this.#notifyCharacteristic = null
    this.#writeCharacteristic = null
    // Also cancels a connection attempt that is still pending.
    this.device.gatt?.disconnect()
  }

  readonly #onDisconnected = (): void => {
    // A late event of an earlier connection must not end the current one.
    if (!this.device.gatt?.connected) this.handleLinkLost()
  }

  readonly #onNotification = (): void => {
    const value = this.#notifyCharacteristic?.value
    if (value)
      this.emitData(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice())
  }
}
