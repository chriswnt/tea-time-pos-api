import { Router } from 'express';
import { createSalesController } from '../../controllers/sales.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createSalesService } from '../../services/sales.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  checkoutSchema,
  listSalesQuerySchema,
  voidSaleSchema,
} from '../../validators/sales.js';

export function createSalesRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createSalesController({
    salesService: createSalesService({ db }),
  });

  router.post(
    '/sales/checkout',
    authenticate,
    requirePermission('sales:create'),
    limits.checkout,
    requireIdempotencyKey,
    validate({ body: checkoutSchema }),
    controller.checkout,
  );

  router.get(
    '/sales',
    authenticate,
    requireAnyPermission('sales:read:own', 'sales:read:all'),
    validate({ query: listSalesQuerySchema }),
    controller.list,
  );

  router.get(
    '/sales/:id',
    authenticate,
    requireAnyPermission('sales:read:own', 'sales:read:all'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.post(
    '/sales/:id/void',
    authenticate,
    requirePermission('sales:void'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: voidSaleSchema }),
    controller.voidSale,
  );

  return router;
}
