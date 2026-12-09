import { Router } from 'express';
import { createInventoryController } from '../../controllers/inventory.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createInventoryService } from '../../services/inventory.js';
import {
  inventoryAdjustmentSchema,
  inventoryListQuerySchema,
  inventoryMovementsQuerySchema,
} from '../../validators/inventory.js';

export function createInventoryRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createInventoryController({
    inventoryService: createInventoryService({ db }),
  });

  router.get(
    '/inventory',
    authenticate,
    requireAnyPermission('inventory:read', 'inventory:availability'),
    validate({ query: inventoryListQuerySchema }),
    controller.list,
  );

  router.get(
    '/inventory/movements',
    authenticate,
    requirePermission('inventory:read'),
    validate({ query: inventoryMovementsQuerySchema }),
    controller.movements,
  );

  router.post(
    '/inventory/adjustments',
    authenticate,
    requirePermission('inventory:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ body: inventoryAdjustmentSchema }),
    controller.adjust,
  );

  return router;
}
