import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { createId } from '@/lib/id'
import { labelDefinitionSchema, nameSchema } from '@/lib/label'
import { DRIVER_CONFIG_LIMITS, MAX_OFFSET_Y_MM, TUNING_LIMITS } from '@/lib/printing/limits'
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

const rollSchema = labelDefinitionSchema.pick({
  shape: true,
  width: true,
  height: true,
  mediaType: true,
})

/** Omitted properties keep their value. */
const settingsInput = z.object({
  /** The model, when the user corrects it. */
  driverId: driverIdSchema.optional(),
  driverConfig: driverConfigSchema.nullable().optional(),
  roll: rollSchema.nullable().optional(),
  density: z.int().min(0).max(1000).nullable().optional(),
  speed: z.enum(printSpeeds).nullable().optional(),
  headAlignment: z.enum(headAlignments).nullable().optional(),
  offsetXMm: z.number().min(-100).max(100).nullable().optional(),
  offsetYMm: z.number().min(-MAX_OFFSET_Y_MM).max(MAX_OFFSET_Y_MM).nullable().optional(),
  ignoreStatus: z.boolean().optional(),
  bleChunkSize: intWithin(TUNING_LIMITS.chunkSize).nullable().optional(),
  bleChunkDelayMs: intWithin(TUNING_LIMITS.chunkDelayMs).nullable().optional(),
  finishInterrupted: z.boolean().optional(),
  copyDelayMs: intWithin(TUNING_LIMITS.copyDelayMs).nullable().optional(),
})

/** `Phomemo M220 2` if there already is a `Phomemo M220`. */
function getFreeName(name: string, taken: readonly { name: string }[]): string {
  const isTaken = (value: string) => taken.some((printer) => printer.name === value)
  let free = name
  for (let number = 2; isTaken(free); number++) free = `${name} ${number}`
  return free
}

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
  // There is only one simulated printer, and one dialog of the browser, which asks for the actual printer.
  if (device.transport === 'virtual' || device.transport === 'system') return candidates[0]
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
   * second printer with the same name. A new printer gets a number if its name is taken. The first one
   * becomes the default. `roll` is only for a new printer.
   */
  upsert: publicProcedure
    .input(
      deviceInput.extend({
        id: idSchema.optional(),
        separate: z.boolean().default(false),
        roll: rollSchema.optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      ctx.db.transaction((tx) => {
        const { id, separate, bluetoothId, name, roll, ...device } = input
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
            roll,
            id: createId(),
            name: getFreeName(name, saved),
            nameIsAuto: true,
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
          .set({ name: input.name, nameIsAuto: false })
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

  /**
   * Remembers model, roll and print settings. Omitted ones stay, `null` resets to the default. With
   * another model, pass its name as well: a name the user has not changed follows it.
   */
  updateSettings: publicProcedure
    .input(byId.extend({ ...settingsInput.shape, modelName: nameSchema.optional() }))
    .mutation(({ ctx, input: { id, modelName, ...values } }) =>
      ctx.db.transaction((tx) => {
        const saved = tx.select().from(printers).all()
        const printer = orNotFound(
          saved.find((row) => row.id === id),
          'Printer',
        )
        const others = saved.filter((row) => row.id !== id)
        const changes = {
          ...values,
          ...(modelName && printer.nameIsAuto && { name: getFreeName(modelName, others) }),
        }
        if (Object.values(changes).every((value) => value === undefined)) return printer
        return orNotFound(
          tx.update(printers).set(changes).where(eq(printers.id, id)).returning().get(),
          'Printer',
        )
      }),
    ),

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
