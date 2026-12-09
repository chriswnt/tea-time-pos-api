import { Router } from 'express';
import { createIngredientsController } from '../../controllers/ingredients.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createIngredientsService } from '../../services/ingredients.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  createIngredientSchema,
  listIngredientsQuerySchema,
  updateIngredientSchema,
} from '../../validators/ingredients.js';

export function createIngredientsRouter({ db, authenticate }) {
  const router = Router();
  const controller = createIngredientsController({
    ingredientService: createIngredientsService({ db }),
  });

  router.get(
    '/ingredients',
    authenticate,
    requirePermission('ingredients:read'),
    validate({ query: listIngredientsQuerySchema }),
    controller.list,
  );

  router.post(
    '/ingredients',
    authenticate,
    requirePermission('ingredients:write'),
    validate({ body: createIngredientSchema }),
    controller.create,
  );

  router.get(
    '/ingredients/:id',
    authenticate,
    requirePermission('ingredients:read'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.patch(
    '/ingredients/:id',
    authenticate,
    requirePermission('ingredients:write'),
    validate({ params: idParamsSchema, body: updateIngredientSchema }),
    controller.update,
  );

  router.delete(
    '/ingredients/:id',
    authenticate,
    requirePermission('ingredients:write'),
    validate({ params: idParamsSchema }),
    controller.remove,
  );

  return router;
}
