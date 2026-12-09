import { z } from 'zod';
import { dateSchema, paginationShape, uuidSchema } from './common.js';

const safeMoney = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const checkoutItemSchema = z
  .object({
    product_id: uuidSchema,
    qty: z.number().int().positive().max(1000),
  })
  .strict();

export const checkoutSchema = z
  .object({
    items: z.array(checkoutItemSchema).min(1).max(100),
    ktm: z.boolean(),
    payment_method: z.enum(['CASH', 'QRIS', 'TRANSFER']),
    amount_received: safeMoney.optional(),
    payment_confirmed: z.boolean().optional(),
    expected_total: safeMoney,
  })
  .strict();

export const listSalesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    status: z.enum(['POSTED', 'VOID']).optional(),
    payment_method: z.enum(['CASH', 'QRIS', 'TRANSFER']).optional(),
    cashier_id: uuidSchema.optional(),
    ...paginationShape,
  })
  .strict();

const returnItemSchema = z
  .object({
    sale_item_id: uuidSchema,
    qty_good_returned: z.number().int().min(0).max(1000),
  })
  .strict();

export const voidSaleSchema = z
  .object({
    reason: z.string().trim().min(1).max(500),
    return_items: z.array(returnItemSchema).max(100).optional(),
    refund_confirmed: z.boolean(),
    refund_account_id: uuidSchema.optional(),
  })
  .strict();
