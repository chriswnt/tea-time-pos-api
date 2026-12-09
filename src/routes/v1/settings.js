import { Router } from 'express';
import { createSettingsController } from '../../controllers/settings.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createSettingsService } from '../../services/settings.js';
import { updateSettingsSchema } from '../../validators/settings.js';

export function createSettingsRouter({ db, authenticate }) {
  const router = Router();
  const controller = createSettingsController({
    settingsService: createSettingsService({ db }),
  });

  router.get(
    '/settings',
    authenticate,
    requirePermission('settings:read'),
    controller.get,
  );

  router.patch(
    '/settings',
    authenticate,
    requirePermission('settings:write'),
    validate({ body: updateSettingsSchema }),
    controller.update,
  );

  return router;
}
