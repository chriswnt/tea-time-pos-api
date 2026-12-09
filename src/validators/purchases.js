import { z } from 'zod';
import {
  dateSchema,
  positiveDecimalSchema,
  uuidSchema,
} from './common.js';

const purchaseItemSchema = z
  .object({
    ingredient_id: uuidSchema,
    qty: positiveDecimalSchema,
    unit: z.string().trim().min(1).max(20),
    unit_price: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export const createPurchaseSchema = z
  .object({
    supplier: z.string().trim().min(1).max(200),
    date: dateSchema,
    items: z.array(purchaseItemSchema).min(1).max(100),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const updatePurchaseSchema = z
  .object({
    supplier: z.string().trim().min(1).max(200).optional(),
    date: dateSchema.optional(),
    items: z.array(purchaseItemSchema).min(1).max(100).optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const listPurchasesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    receipt_status: z.enum(['DRAFT', 'PENDING', 'RECEIVED', 'CANCELLED']).optional(),
    payment_status: z.enum(['UNPAID', 'PAID', 'PARTIAL']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const receivePurchaseSchema = z
  .object({
    date: dateSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const purchasePaymentSchema = z
  .object({
    account_id: uuidSchema,
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    date: dateSchema,
    reference: z.string().trim().max(200).nullable().optional(),
  })
  .strict();
