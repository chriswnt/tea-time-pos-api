import { z } from 'zod';
import Decimal from 'decimal.js';
import { booleanQuerySchema, paginationShape } from './common.js';

function validDecimalString(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value === 'string') {
    return /^\d+(\.\d{1,6})?$/.test(value.trim());
  }
  return false;
}

const positiveDecimal = z
  .union([z.number(), z.string().trim().min(1)])
  .refine(validDecimalString, 'Harus berupa angka desimal yang valid')
  .transform((value) => new Decimal(value).toFixed(6))
  .refine((value) => new Decimal(value).gt(0), 'Harus lebih dari 0');

const nonNegativeDecimal = z
  .union([z.number(), z.string().trim().min(1)])
  .refine(validDecimalString, 'Harus berupa angka desimal yang valid')
  .transform((value) => new Decimal(value).toFixed(6))
  .refine((value) => new Decimal(value).gte(0), 'Tidak boleh negatif');

const baseIngredientFields = {
  name: z.string().trim().min(1).max(120),
  type: z.enum(['RAW', 'PACKAGING']),
  base_unit: z.enum(['g', 'ml', 'pcs']),
  purchase_price: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  package_qty: positiveDecimal,
  package_unit: z.string().trim().min(1).max(20),
  conversion_factor: positiveDecimal.nullable().optional(),
  low_stock_threshold: nonNegativeDecimal.nullable().optional(),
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
    package_qty: positiveDecimal.optional(),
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
