import { z } from 'zod';
import {
  booleanQuerySchema,
  dateSchema,
  nonNegativeDecimalSchema,
  paginationShape,
  uuidSchema,
} from './common.js';

export const inventoryListQuerySchema = z
  .object({
    type: z.enum(['INGREDIENT', 'PRODUCT']).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    low_stock: booleanQuerySchema.optional(),
    ...paginationShape,
  })
  .strict();

export const inventoryMovementsQuerySchema = z
  .object({
    item_type: z.enum(['INGREDIENT', 'PRODUCT']).optional(),
    item_id: uuidSchema.optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    type: z
      .enum([
        'OPENING',
        'PURCHASE_RECEIPT',
        'PRODUCTION_INPUT',
        'PRODUCTION_OUTPUT',
        'SALE',
        'RETURN',
        'DAMAGE',
        'ADJUSTMENT',
      ])
      .optional(),
    ...paginationShape,
  })
  .strict();

export const inventoryAdjustmentSchema = z
  .object({
    item_type: z.enum(['INGREDIENT', 'PRODUCT']),
    item_id: uuidSchema,
    actual_qty: nonNegativeDecimalSchema,
    expected_qty: nonNegativeDecimalSchema.optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
