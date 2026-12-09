import { z } from 'zod';
import { isValidDateString } from '../utils/date.js';

export const uuidSchema = z.string().uuid();

export const dateSchema = z
  .string()
  .refine(isValidDateString, 'Tanggal harus berformat YYYY-MM-DD dan valid');

export const positiveMoneySchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const nonNegativeMoneySchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const positiveIntegerSchema = z.number().int().positive().max(1000000);

export const paginationShape = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const idParamsSchema = z.object({ id: uuidSchema }).strict();

export const booleanQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');
