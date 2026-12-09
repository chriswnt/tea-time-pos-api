import { Router } from 'express';
import { createPurchasesController } from '../../controllers/purchases.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createPurchasesService } from '../../services/purchases.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  createPurchaseSchema,
  listPurchasesQuerySchema,
  purchasePaymentSchema,
  receivePurchaseSchema,
  updatePurchaseSchema,
} from '../../validators/purchases.js';

export function createPurchasesRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createPurchasesController({
    purchaseService: createPurchasesService({ db }),
  });

  router.get(
    '/purchases',
    authenticate,
    requirePermission('purchases:read'),
    validate({ query: listPurchasesQuerySchema }),
    controller.list,
  );

  router.post(
    '/purchases',
    authenticate,
    requirePermission('purchases:write'),
    validate({ body: createPurchaseSchema }),
    controller.create,
  );

  router.get(
    '/purchases/:id',
    authenticate,
    requirePermission('purchases:read'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.patch(
    '/purchases/:id',
    authenticate,
    requirePermission('purchases:write'),
    validate({ params: idParamsSchema, body: updatePurchaseSchema }),
    controller.update,
  );

  router.post(
    '/purchases/:id/receive',
    authenticate,
    requirePermission('purchases:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: receivePurchaseSchema }),
    controller.receive,
  );

  router.post(
    '/purchases/:id/payments',
    authenticate,
    requirePermission('purchases:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: purchasePaymentSchema }),
    controller.pay,
  );

  return router;
}
