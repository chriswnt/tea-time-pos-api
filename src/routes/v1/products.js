import { Router } from 'express';
import { createProductsController } from '../../controllers/products.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createProductsService } from '../../services/products.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  updateProductSchema,
} from '../../validators/products.js';

export function createProductsRouter({ db, authenticate }) {
  const router = Router();
  const controller = createProductsController({
    productService: createProductsService({ db }),
  });

  router.get(
    '/products',
    authenticate,
    requirePermission('products:read'),
    validate({ query: listProductsQuerySchema }),
    controller.list,
  );

  router.post(
    '/products',
    authenticate,
    requirePermission('products:write'),
    validate({ body: createProductSchema }),
    controller.create,
  );

  router.get(
    '/products/:id',
    authenticate,
    requirePermission('products:read'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.patch(
    '/products/:id',
    authenticate,
    requirePermission('products:write'),
    validate({ params: idParamsSchema, body: updateProductSchema }),
    controller.update,
  );

  router.delete(
    '/products/:id',
    authenticate,
    requirePermission('products:write'),
    validate({ params: idParamsSchema }),
    controller.remove,
  );

  return router;
}
