import { Router } from 'express';
import { createRecipesController } from '../../controllers/recipes.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createRecipesService } from '../../services/recipes.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  approveRecipeSchema,
  createRecipeSchema,
  updateRecipeSchema,
} from '../../validators/recipes.js';

export function createRecipesRouter({ db, authenticate }) {
  const router = Router();
  const controller = createRecipesController({
    recipeService: createRecipesService({ db }),
  });

  router.get(
    '/products/:id/recipes',
    authenticate,
    requirePermission('recipes:read'),
    validate({ params: idParamsSchema }),
    controller.list,
  );

  router.post(
    '/products/:id/recipes',
    authenticate,
    requirePermission('recipes:write'),
    validate({ params: idParamsSchema, body: createRecipeSchema }),
    controller.create,
  );

  router.get(
    '/products/:id/cost-history',
    authenticate,
    requirePermission('recipes:read'),
    validate({ params: idParamsSchema }),
    controller.costHistory,
  );

  router.patch(
    '/recipes/:id',
    authenticate,
    requirePermission('recipes:write'),
    validate({ params: idParamsSchema, body: updateRecipeSchema }),
    controller.update,
  );

  router.post(
    '/recipes/:id/calculate',
    authenticate,
    requireAnyPermission('recipes:read', 'recipes:write'),
    validate({ params: idParamsSchema }),
    controller.calculate,
  );

  router.post(
    '/recipes/:id/approve',
    authenticate,
    requirePermission('recipes:write'),
    validate({ params: idParamsSchema, body: approveRecipeSchema }),
    controller.approve,
  );

  return router;
}
