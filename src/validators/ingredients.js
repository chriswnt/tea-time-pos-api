import { z } from 'zod';
import {
  booleanQuerySchema,
  nonNegativeDecimalSchema,
  paginationShape,
  positiveDecimalSchema,
} from './common.js';

const baseIngredientFields = {
  name: z.string().trim().min(1).max(120),
  type: z.enum(['RAW', 'PACKAGING']),
  base_unit: z.enum(['g', 'ml', 'pcs']),
  purchase_price: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  package_qty: positiveDecimalSchema,
  package_unit: z.string().trim().min(1).max(20),
  conversion_factor: positiveDecimalSchema.nullable().optional(),
  low_stock_threshold: nonNegativeDecimalSchema.nullable().optional(),
  is_free: z.boolean().optional(),
  is_active: z.boolean().optional(),
};

export const createIngredientSchema = z.object(baseIngredientFields).strict();

export const updateIngredientSchema = z
  .object({
    name: baseIngredientFields.name.optional(),
    type: baseIngredientFields.type.optional(),
    base_unit: baseIngredientFields.base_unit.optional(),
    purchase_price: baseIngredientFields.purchase_price.optional(),
    package_qty: positiveDecimalSchema.optional(),
    package_unit: baseIngredientFields.package_unit.optional(),
    conversion_factor: baseIngredientFields.conversion_factor,
    low_stock_threshold: baseIngredientFields.low_stock_threshold,
    is_free: baseIngredientFields.is_free,
    is_active: baseIngredientFields.is_active,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const listIngredientsQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    type: z.enum(['RAW', 'PACKAGING']).optional(),
    is_active: booleanQuerySchema.optional(),
    ...paginationShape,
  })
  .strict();
