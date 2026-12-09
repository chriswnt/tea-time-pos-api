import { z } from 'zod';
import { dateSchema, uuidSchema } from './common.js';

const rangeShape = {
  from: dateSchema.optional(),
  to: dateSchema.optional(),
};

export const dashboardQuerySchema = z.object(rangeShape).strict();

export const salesReportQuerySchema = z
  .object({
    ...rangeShape,
    payment_method: z.enum(['CASH', 'QRIS', 'TRANSFER']).optional(),
  })
  .strict();

export const profitLossQuerySchema = z.object(rangeShape).strict();

export const cashFlowQuerySchema = z
  .object({
    ...rangeShape,
    account_id: uuidSchema.optional(),
  })
  .strict();

export const capitalReportQuerySchema = z
  .object({
    ...rangeShape,
    member_id: uuidSchema.optional(),
  })
  .strict();

export const exportReportQuerySchema = z
  .object({
    format: z.literal('csv'),
    report: z.enum(['sales', 'profit-loss', 'cash-flow', 'capital']),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    payment_method: z.enum(['CASH', 'QRIS', 'TRANSFER']).optional(),
    account_id: uuidSchema.optional(),
    member_id: uuidSchema.optional(),
  })
  .strict();
