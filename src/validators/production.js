import { z } from 'zod';
import {
  dateSchema,
  positiveDecimalSchema,
  uuidSchema,
} from './common.js';

const productionItemSchema = z
  .object({
    ingredient_id: uuidSchema,
    qty_used: positiveDecimalSchema,
    unit: z.string().trim().min(1).max(20),
  })
  .strict();

const producedAtSchema = z
  .string()
  .datetime({ offset: true })
  .optional();

export const createProductionSchema = z
  .object({
    product_id: uuidSchema,
    recipe_id: uuidSchema,
    target_qty: z.number().int().positive().max(100000),
    items: z.array(productionItemSchema).min(1).max(100).optional(),
    qty_good: z.number().int().min(0).max(100000).optional(),
    qty_waste: z.number().int().min(0).max(100000).optional(),
    produced_at: producedAtSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const updateProductionSchema = z
  .object({
    target_qty: z.number().int().positive().max(100000).optional(),
    items: z.array(productionItemSchema).min(1).max(100).optional(),
    qty_good: z.number().int().min(0).max(100000).optional(),
    qty_waste: z.number().int().min(0).max(100000).optional(),
    produced_at: producedAtSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const listProductionQuerySchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    status: z.enum(['DRAFT', 'POSTED']).optional(),
    product_id: uuidSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const postProductionSchema = z
  .object({
    confirmation: z.boolean().optional(),
  })
  .strict();
