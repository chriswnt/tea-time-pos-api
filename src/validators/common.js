import { z } from 'zod';
import Decimal from 'decimal.js';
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

function decimalInputIsValid(value, maxPlaces) {
  try {
    if (typeof value === 'string' && !/^\d+(\.\d+)?$/.test(value.trim())) {
      return false;
    }
    const decimal = new Decimal(value);
    return decimal.isFinite() && decimal.decimalPlaces() <= maxPlaces;
  } catch {
    return false;
  }
}

export function decimalSchema({ positive = false, maxPlaces = 6 } = {}) {
  return z
    .union([z.number(), z.string().trim().min(1)])
    .refine((value) => decimalInputIsValid(value, maxPlaces), {
      message: `Harus berupa angka desimal dengan maksimal ${maxPlaces} angka di belakang koma`,
    })
    .transform((value) => new Decimal(value).toFixed(maxPlaces))
    .refine(
      (value) => (positive ? new Decimal(value).gt(0) : new Decimal(value).gte(0)),
      positive ? 'Harus lebih dari 0' : 'Tidak boleh negatif',
    );
}

export const positiveDecimalSchema = decimalSchema({ positive: true, maxPlaces: 6 });
export const nonNegativeDecimalSchema = decimalSchema({ positive: false, maxPlaces: 6 });
export const positiveDecimal3Schema = decimalSchema({ positive: true, maxPlaces: 3 });
