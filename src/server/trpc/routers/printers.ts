import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { createId } from '@/lib/id'
import { labelDefinitionSchema, nameSchema } from '@/lib/label'
import { DRIVER_CONFIG_LIMITS, TUNING_LIMITS } from '@/lib/printing/limits'
import { headAlignments, printers, printSpeeds, transportKinds } from '@/server/db/schema'
import { notFound, orNotFound } from '../errors'
import { publicProcedure, router } from '../init'
import { byId, idSchema } from '../inputs'

const usbId = z.int().min(0).max(0xffff)

const intWithin = ({ min, max }: { min: number; max: number }) => z.int().min(min).max(max)

const driverIdSchema = z.string().min(1).max(100)
const driverConfigSchema = z.object({
  headWidthDots: intWithin(DRIVER_CONFIG_LIMITS.headWidthDots).optional(),
  dpi: intWithin(DRIVER_CONFIG_LIMITS.dpi).optional(),
})

/** What identifies the device and how to talk to it. Omitted properties keep their value. */
const deviceInput = z.object({
  driverId: driverIdSchema.nullable(),
  driverConfig: driverConfigSchema.nullable().optional(),
  transport: z.enum(transportKinds),
  name: nameSchema,
  deviceName: z.string().max(200).nullable().optional(),
  bluetoothId: z.string().min(1).max(500).nullable().optional(),
  usbVendorId: usbId.nullable().optional(),
  usbProductId: usbId.nullable().optional(),
  usbSerialNumber: z.string().max(200).nullable().optional(),
})

/** Omitted properties keep their value. */
const settingsInput = z.object({
  /** The model, when the user corrects it. */
  driverId: driverIdSchema.optional(),
  driverConfig: driverConfigSchema.nullable().optional(),
  roll: labelDefinitionSchema
    .pick({ shape: true, width: true, height: true, mediaType: true })
    .nullable()
    .optional(),
  density: z.int().min(0).max(1000).nullable().optional(),
  speed: z.enum(printSpeeds).nullable().optional(),
  headAlignment: z.enum(headAlignments).nullable().optional(),
  offsetXMm: z.number().min(-100).max(100).nullable().optional(),
  ignoreStatus: z.boolean().optional(),
  bleChunkSize: intWithin(TUNING_LIMITS.chunkSize).nullable().optional(),
  bleChunkDelayMs: intWithin(TUNING_LIMITS.chunkDelayMs).nullable().optional(),
  copyDelayMs: intWithin(TUNING_LIMITS.copyDelayMs).nullable().optional(),
})

type Printer = typeof printers.$inferSelect
type Device = z.infer<typeof deviceInput>

/** Remember this many browsers per printer. */
const MAX_BLUETOOTH_IDS = 20

/** The saved printer that is the same device, or `undefined` for a new one. */
function findPrinter(saved: readonly Printer[], device: Device): Printer | undefined {
  const candidates = saved.filter((printer) => printer.transport === device.transport)
  const { bluetoothId, deviceName } = device
  if (device.transport === 'usb') {
    return candidates.find(
      (printer) =>
        printer.usbVendorId === (device.usbVendorId ?? null) &&
        printer.usbProductId === (device.usbProductId ?? null) &&
        printer.usbSerialNumber === (device.usbSerialNumber ?? null),
    )
  }
  // There is only one simulated printer.
  if (device.transport === 'virtual') return candidates[0]
  if (device.transport === 'system') {
    return candidates.find((printer) => printer.name === device.name)
  }
  return (
    candidates.find((printer) => bluetoothId && printer.bluetoothIds.includes(bluetoothId)) ??
    // Known from another browser, which has a different id for it.
    candidates.find((printer) => deviceName && printer.deviceName === deviceName)
  )
}

export const printersRouter = router({
  /** Default printer first, then the most recently used. */
  list: publicProcedure.query(({ ctx }) =>
    ctx.db
      .select()
      .from(printers)
      .orderBy(desc(printers.isDefault), desc(printers.lastConnectedAt), printers.createdAt)
      .all(),
  ),

  /**
   * Call after every successful connection. Recognises a printer that is already saved: by `id` if
   * given, else by its Bluetooth id, its USB ids, or its Bluetooth name (every browser has its own
   * ids). A recognised printer keeps its name and settings. `separate` always adds a new one, for a
   * second printer with the same name. The first printer becomes the default.
   */
  upsert: publicProcedure
    .input(deviceInput.extend({ id: idSchema.optional(), separate: z.boolean().default(false) }))
    .mutation(({ ctx, input }) =>
      ctx.db.transaction((tx) => {
        const { id, separate, bluetoothId, name, ...device } = input
        const saved = tx.select().from(printers).all()
        const existing = id
          ? saved.find((printer) => printer.id === id)
          : separate
            ? undefined
            : findPrinter(saved, input)
        if (id && !existing) throw notFound('Printer')
        const lastConnectedAt = Date.now()
        if (existing) {
          const others = existing.bluetoothIds.filter((value) => value !== bluetoothId)
          const bluetoothIds = [...(bluetoothId ? [bluetoothId] : []), ...others]
          return tx
            .update(printers)
            .set({
              ...device,
              bluetoothIds: bluetoothIds.slice(0, MAX_BLUETOOTH_IDS),
              lastConnectedAt,
            })
            .where(eq(printers.id, existing.id))
            .returning()
            .get()
        }
        return tx
          .insert(printers)
          .values({
            ...device,
            id: createId(),
            name,
            bluetoothIds: bluetoothId ? [bluetoothId] : [],
            isDefault: !saved.some((printer) => printer.isDefault),
            createdAt: lastConnectedAt,
            lastConnectedAt,
          })
          .returning()
          .get()
      }),
    ),

  rename: publicProcedure
    .input(byId.extend({ name: nameSchema }))
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db
          .update(printers)
          .set({ name: input.name })
          .where(eq(printers.id, input.id))
          .returning()
          .get(),
        'Printer',
      ),
    ),

  setDefault: publicProcedure.input(byId).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      tx.update(printers).set({ isDefault: false }).where(eq(printers.isDefault, true)).run()
      // Throwing rolls back, so the previous default stays.
      return orNotFound(
        tx
          .update(printers)
          .set({ isDefault: true })
          .where(eq(printers.id, input.id))
          .returning()
          .get(),
        'Printer',
      )
    }),
  ),

  /** Remembers model, roll and print settings. Omitted ones stay, `null` resets to the default. */
  updateSettings: publicProcedure
    .input(byId.extend(settingsInput.shape))
    .mutation(({ ctx, input: { id, ...values } }) => {
      const row = Object.values(values).some((value) => value !== undefined)
        ? ctx.db.update(printers).set(values).where(eq(printers.id, id)).returning().get()
        : ctx.db.select().from(printers).where(eq(printers.id, id)).get()
      return orNotFound(row, 'Printer')
    }),

  /** If it was the default, the most recently used of the others takes over. */
  delete: publicProcedure.input(byId).mutation(({ ctx, input }) =>
    ctx.db.transaction((tx) => {
      const deleted = orNotFound(
        tx.delete(printers).where(eq(printers.id, input.id)).returning().get(),
        'Printer',
      )
      if (deleted.isDefault) {
        const next = tx.select().from(printers).orderBy(desc(printers.lastConnectedAt)).get()
        if (next) {
          tx.update(printers).set({ isDefault: true }).where(eq(printers.id, next.id)).run()
        }
      }
      return { id: deleted.id }
    }),
  ),
})
