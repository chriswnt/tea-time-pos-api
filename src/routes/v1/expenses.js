import { Router } from 'express';
import { createExpensesController } from '../../controllers/expenses.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createExpensesService } from '../../services/expenses.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  createExpenseSchema,
  listExpenseCategoriesQuerySchema,
  listExpensesQuerySchema,
  postExpenseSchema,
  reverseExpenseSchema,
  updateExpenseSchema,
} from '../../validators/settings.js';

export function createExpensesRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createExpensesController({
    expenseService: createExpensesService({ db }),
  });

  router.get(
    '/expense-categories',
    authenticate,
    requirePermission('expense-categories:read'),
    validate({ query: listExpenseCategoriesQuerySchema }),
    controller.listCategories,
  );

  router.get(
    '/expenses',
    authenticate,
    requirePermission('expenses:read'),
    validate({ query: listExpensesQuerySchema }),
    controller.list,
  );

  router.post(
    '/expenses',
    authenticate,
    requirePermission('expenses:write'),
    validate({ body: createExpenseSchema }),
    controller.create,
  );

  router.get(
    '/expenses/:id',
    authenticate,
    requirePermission('expenses:read'),
    validate({ params: idParamsSchema }),
    controller.get,
  );

  router.patch(
    '/expenses/:id',
    authenticate,
    requirePermission('expenses:write'),
    validate({ params: idParamsSchema, body: updateExpenseSchema }),
    controller.update,
  );

  router.delete(
    '/expenses/:id',
    authenticate,
    requirePermission('expenses:write'),
    validate({ params: idParamsSchema }),
    controller.remove,
  );

  router.post(
    '/expenses/:id/post',
    authenticate,
    requirePermission('expenses:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: postExpenseSchema }),
    controller.post,
  );

  router.post(
    '/expenses/:id/reverse',
    authenticate,
    requirePermission('expenses:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ params: idParamsSchema, body: reverseExpenseSchema }),
    controller.reverse,
  );

  return router;
}
