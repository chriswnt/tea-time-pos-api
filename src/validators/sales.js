import { z } from 'zod';
import { uuidSchema } from './common.js';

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
