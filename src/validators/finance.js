import { z } from 'zod';
import { booleanQuerySchema, dateSchema, paginationShape, uuidSchema } from './common.js';

export const listMembersQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    is_active: booleanQuerySchema.optional(),
    ...paginationShape,
  })
  .strict();

export const createMemberSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    is_active: z.boolean().optional(),
  })
  .strict();

const periodSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'allocation_period harus berformat YYYY-MM');

export const listCapitalQuerySchema = z
  .object({
    member_id: uuidSchema.optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    allocation_period: periodSchema.optional(),
    ...paginationShape,
  })
  .strict();

export const createCapitalSchema = z
  .object({
    member_id: uuidSchema,
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    contribution_date: dateSchema,
    allocation_period: periodSchema,
    account_id: uuidSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const listCashAccountsQuerySchema = z
  .object({
    is_active: booleanQuerySchema.optional(),
  })
  .strict();

export const listCashMovementsQuerySchema = z
  .object({
    account_id: uuidSchema.optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    source_type: z.string().trim().min(1).max(50).optional(),
    ...paginationShape,
  })
  .strict();
