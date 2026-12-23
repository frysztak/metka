import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { createId } from '@/lib/id'
import { labelDefinitionSchema, nameSchema } from '@/lib/label'
import { labelSizes } from '@/server/db/schema'
import { orNotFound } from '../errors'
import { publicProcedure, router } from '../init'
import { byId } from '../inputs'

const sizeInput = z.object({
  name: nameSchema.nullable().default(null),
  label: labelDefinitionSchema,
})

/** Label sizes defined by the user. The built-in ones are `labelSizePresets`. */
export const sizesRouter = router({
  list: publicProcedure.query(({ ctx }) =>
    ctx.db.select().from(labelSizes).orderBy(labelSizes.createdAt).all(),
  ),
  create: publicProcedure.input(sizeInput).mutation(({ ctx, input }) =>
    ctx.db
      .insert(labelSizes)
      .values({ id: createId(), ...input, createdAt: Date.now() })
      .returning()
      .get(),
  ),
  update: publicProcedure
    .input(byId.extend(sizeInput.shape))
    .mutation(({ ctx, input: { id, ...values } }) =>
      orNotFound(
        ctx.db.update(labelSizes).set(values).where(eq(labelSizes.id, id)).returning().get(),
        'Label size',
      ),
    ),
  delete: publicProcedure
    .input(byId)
    .mutation(({ ctx, input }) =>
      orNotFound(
        ctx.db
          .delete(labelSizes)
          .where(eq(labelSizes.id, input.id))
          .returning({ id: labelSizes.id })
          .get(),
        'Label size',
      ),
    ),
})
