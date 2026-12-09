import { Router } from 'express';
import { createProductionController } from '../../controllers/production.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createProductionService } from '../../services/production.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  createProductionSchema,
  listProductionQuerySchema,
  postProductionSchema,
  updateProductionSchema,
} from '../../validators/production.js';

export function createProductionRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createProductionController({
    productionService: createProductionService({ db }),
  });

  router.get(
    '/production',
    authenticate,
    requirePermission('production:read'),
    validate({ query: listProductionQuerySchema }),
    controller.list,
  );

  router.post(
    '/production',
    authenticate,
    requirePermission('production:write'),
    validate({ body: createProductionSchema }),
    controller.create,
  );

  router.get(
    '/production/:id',
    authenticate,
    requirePermission('production:read'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.patch(
    '/production/:id',
    authenticate,
    requirePermission('production:write'),
    validate({ params: idParamsSchema, body: updateProductionSchema }),
    controller.update,
  );

  router.post(
    '/production/:id/post',
    authenticate,
    requirePermission('production:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: postProductionSchema }),
    controller.post,
  );

  return router;
}
