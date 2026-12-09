import { z } from 'zod';
import {
  positiveDecimal3Schema,
  positiveDecimalSchema,
  uuidSchema,
} from './common.js';

const recipeItemSchema = z
  .object({
    ingredient_id: uuidSchema,
    qty: positiveDecimalSchema,
    unit: z.string().trim().min(1).max(20),
  })
  .strict();

export const createRecipeSchema = z
  .object({
    yield_qty: positiveDecimal3Schema,
    items: z.array(recipeItemSchema).min(1).max(100),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const updateRecipeSchema = z
  .object({
    yield_qty: positiveDecimal3Schema.optional(),
    items: z.array(recipeItemSchema).min(1).max(100).optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const approveRecipeSchema = z
  .object({
    expected_revision: z.number().int().positive(),
    proposed_hpp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    expected_fingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/, 'expected_fingerprint tidak valid')
      .optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();
