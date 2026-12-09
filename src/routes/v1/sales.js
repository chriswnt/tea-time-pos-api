import { Router } from 'express';
import { createSalesController } from '../../controllers/sales.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createSalesService } from '../../services/sales.js';
import { checkoutSchema } from '../../validators/sales.js';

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

  return router;
}
