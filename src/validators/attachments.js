import { z } from 'zod';
import { uuidSchema } from './common.js';

export const attachmentBodySchema = z
  .object({
    owner_entity: z.enum([
      'EXPENSE',
      'PURCHASE',
      'PRODUCTION',
      'CAPITAL_CONTRIBUTION',
      'SALE',
    ]),
    owner_id: uuidSchema,
  })
  .strict();
