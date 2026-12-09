import { Router } from 'express';
import { createFinanceController } from '../../controllers/finance.js';
import { requireIdempotencyKey } from '../../middlewares/idempotency.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createFinanceService } from '../../services/finance.js';
import {
  createCapitalSchema,
  createMemberSchema,
  listCapitalQuerySchema,
  listCashAccountsQuerySchema,
  listCashMovementsQuerySchema,
  listMembersQuerySchema,
} from '../../validators/finance.js';

export function createFinanceRouter({ db, authenticate, limits }) {
  const router = Router();
  const controller = createFinanceController({
    financeService: createFinanceService({ db }),
  });

  router.get(
    '/members',
    authenticate,
    requirePermission('members:read'),
    validate({ query: listMembersQuerySchema }),
    controller.listMembers,
  );

  router.post(
    '/members',
    authenticate,
    requirePermission('members:write'),
    validate({ body: createMemberSchema }),
    controller.createMember,
  );

  router.get(
    '/capital',
    authenticate,
    requirePermission('capital:read'),
    validate({ query: listCapitalQuerySchema }),
    controller.listCapital,
  );

  router.post(
    '/capital',
    authenticate,
    requirePermission('capital:write'),
    limits.write,
    requireIdempotencyKey,
    validate({ body: createCapitalSchema }),
    controller.createCapital,
  );

  router.get(
    '/cash/accounts',
    authenticate,
    requirePermission('cash:read'),
    validate({ query: listCashAccountsQuerySchema }),
    controller.listCashAccounts,
  );

  router.get(
    '/cash/movements',
    authenticate,
    requirePermission('cash:read'),
    validate({ query: listCashMovementsQuerySchema }),
    controller.listCashMovements,
  );

  return router;
}
