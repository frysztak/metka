import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { LabelDefinition } from '@/lib/label/schema'
import { labelShapes } from '@/lib/label/schema'

// All timestamps are Unix epoch milliseconds, all ids come from `createId`.

export const folders = sqliteTable('folders', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
})

export const labels = sqliteTable(
  'labels',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    /** Serialized `LabelDocument`. Read it with `parseDocumentJson`, which upgrades old versions. */
    document: text('document').notNull(),
    /** Counts changes of the document; detects concurrent edits. */
    revision: integer('revision').notNull().default(1),
    // Copied from the document, so that lists do not have to parse it.
    shape: text('shape', { enum: labelShapes }).notNull(),
    width: real('width').notNull(),
    height: real('height').notNull(),
    createdAt: integer('created_at').notNull(),
    /** Last change of the document or the name. */
    updatedAt: integer('updated_at').notNull(),
    lastPrintedAt: integer('last_printed_at'),
  },
  (table) => [
    index('labels_updated_at_idx').on(table.updatedAt),
    index('labels_folder_id_idx').on(table.folderId, table.updatedAt),
  ],
)

/** Label sizes the user has defined in addition to `labelSizePresets`. */
export const labelSizes = sqliteTable('label_sizes', {
  id: text('id').primaryKey(),
  name: text('name'),
  label: text('label', { mode: 'json' }).$type<LabelDefinition>().notNull(),
  createdAt: integer('created_at').notNull(),
})

/** Media loaded in a printer. */
export type Roll = Pick<LabelDefinition, 'shape' | 'width' | 'height' | 'mediaType'>

/** `system` prints through the browser's print dialog, `virtual` is the simulated printer. */
export const transportKinds = ['bluetooth', 'usb', 'system', 'virtual'] as const
export const printSpeeds = ['slow', 'normal', 'fast'] as const
export const headAlignments = ['none', 'left', 'center', 'right'] as const

export const printers = sqliteTable(
  'printers',
  {
    id: text('id').primaryKey(),
    /** `PrinterDriver.id` of `src/lib/printing`; `null` for system printers. */
    driverId: text('driver_id'),
    /** `DriverConfig` of configurable drivers. */
    driverConfig: text('driver_config', { mode: 'json' }).$type<{
      headWidthDots?: number
      dpi?: number
    }>(),
    transport: text('transport', { enum: transportKinds }).notNull(),
    /** Shown to the user, editable. */
    name: text('name').notNull(),
    /** Made from the model, so it follows the model until the user types another one. */
    nameIsAuto: integer('name_is_auto', { mode: 'boolean' }).notNull().default(false),
    /** Name the device reports; recognises the printer in another browser. */
    deviceName: text('device_name'),
    /** Web Bluetooth `device.id`s. Every browser assigns its own to the same printer. */
    bluetoothIds: text('bluetooth_ids', { mode: 'json' }).$type<string[]>().notNull(),
    usbVendorId: integer('usb_vendor_id'),
    usbProductId: integer('usb_product_id'),
    usbSerialNumber: text('usb_serial_number'),
    /** Last used settings; `null` means the driver's default. */
    roll: text('roll', { mode: 'json' }).$type<Roll>(),
    density: integer('density'),
    speed: text('speed', { enum: printSpeeds }),
    /** Where the roll sits under the print head. */
    headAlignment: text('head_alignment', { enum: headAlignments }),
    offsetXMm: real('offset_x_mm'),
    /** Along the feed. */
    offsetYMm: real('offset_y_mm'),
    /** Neither pause nor warn when the printer reports an open cover or missing labels. */
    ignoreStatus: integer('ignore_status', { mode: 'boolean' }).notNull().default(false),
    /** For printers that lose data; `null` means the driver's value. */
    bleChunkSize: integer('ble_chunk_size'),
    bleChunkDelayMs: integer('ble_chunk_delay_ms'),
    copyDelayMs: integer('copy_delay_ms'),
    /** After the connection broke inside a label, complete that before printing anything else. */
    finishInterrupted: integer('finish_interrupted', { mode: 'boolean' }).notNull().default(true),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    lastConnectedAt: integer('last_connected_at'),
  },
  (table) => [
    // At most one default printer.
    uniqueIndex('printers_default_idx')
      .on(table.isDefault)
      .where(sql`${table.isDefault} = 1`),
  ],
)

/** App-wide preferences, see `src/lib/settings.ts`. `value` is JSON. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
})
