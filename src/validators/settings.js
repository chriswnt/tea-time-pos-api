import { z } from 'zod';
import { isValidDateString } from '../utils/date.js';

const paymentMethodEnum = z.enum(['CASH', 'QRIS', 'TRANSFER']);

const patchFields = {
  brand_name: z.string().trim().min(1).max(120).optional(),
  brand_address: z.string().trim().max(300).nullable().optional(),
  brand_phone: z.string().trim().max(40).nullable().optional(),
  ktm_discount_per_unit: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  ktm_enabled: z.boolean().optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: value }).format(new Date());
        return true;
      } catch {
        return false;
      }
    }, 'Timezone tidak dikenal')
    .optional(),
  inventory_mode: z.enum(['DISABLED', 'ENABLED']).optional(),
  costing_method: z.enum(['STANDARD', 'ACTUAL']).optional(),
  payment_methods: z
    .array(paymentMethodEnum)
    .min(1)
    .max(3)
    .refine((value) => new Set(value).size === value.length, 'Metode tidak boleh duplikat')
    .optional(),
  receipt_footer: z.string().trim().max(500).nullable().optional(),
  expected_revision: z.number().int().positive().optional(),
};

export const updateSettingsSchema = z
  .object(patchFields)
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== 'expected_revision'),
    { message: 'Minimal satu setting harus diisi' },
  );

export const listExpenseCategoriesQuerySchema = z
  .object({
    is_active: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  })
  .strict();

const expenseFields = {
  category_id: z.string().uuid(),
  description: z.string().trim().min(1).max(300),
  amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  date: z.string().refine(isValidDateString, 'Tanggal tidak valid'),
  account_id: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
};

export const createExpenseSchema = z.object(expenseFields).strict();

export const updateExpenseSchema = z
  .object({
    category_id: expenseFields.category_id.optional(),
    description: expenseFields.description.optional(),
    amount: expenseFields.amount.optional(),
    date: expenseFields.date.optional(),
    account_id: expenseFields.account_id,
    notes: expenseFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const listExpensesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    from: z.string().refine(isValidDateString, 'Tanggal tidak valid').optional(),
    to: z.string().refine(isValidDateString, 'Tanggal tidak valid').optional(),
    status: z.enum(['DRAFT', 'POSTED', 'REVERSED']).optional(),
    category_id: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const postExpenseSchema = z
  .object({
    confirmation: z.boolean().optional(),
  })
  .strict();

export const reverseExpenseSchema = z
  .object({
    reason: z.string().trim().min(1).max(500),
    date: z.string().refine(isValidDateString, 'Tanggal tidak valid').optional(),
    confirmation: z.boolean().optional(),
  })
  .strict();
