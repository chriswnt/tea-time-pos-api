import { z } from 'zod';
import { booleanQuerySchema, paginationShape, positiveMoneySchema } from './common.js';

const imageUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), 'URL gambar harus http(s)');

const baseProductFields = {
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().min(1).max(64).nullable().optional(),
  selling_price: positiveMoneySchema,
  size_ml: z.number().int().positive().max(100000).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  image_url: imageUrlSchema.nullable().optional(),
  is_active: z.boolean().optional(),
  inventory_enabled: z.boolean().optional(),
};

export const createProductSchema = z.object(baseProductFields).strict();

export const updateProductSchema = z
  .object({
    name: baseProductFields.name.optional(),
    sku: baseProductFields.sku,
    selling_price: baseProductFields.selling_price.optional(),
    size_ml: baseProductFields.size_ml,
    description: baseProductFields.description,
    image_url: baseProductFields.image_url,
    is_active: baseProductFields.is_active,
    inventory_enabled: baseProductFields.inventory_enabled,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Minimal satu field harus diisi',
  });

export const listProductsQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    is_active: booleanQuerySchema.optional(),
    ...paginationShape,
  })
  .strict();
