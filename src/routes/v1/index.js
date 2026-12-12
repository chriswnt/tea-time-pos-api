import { createUsersRouter } from './users.js';
import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ErrorCodes } from '../../errors/codes.js';
import { createAuthMiddleware } from '../../middlewares/auth.js';
import { serializeProfile } from '../../serializers/profile.js';
import { createProductsRouter } from './products.js';
import { createIngredientsRouter } from './ingredients.js';
import { createRecipesRouter } from './recipes.js';
import { createSalesRouter } from './sales.js';
import { createSettingsRouter } from './settings.js';
import { createExpensesRouter } from './expenses.js';
import { createReportsRouter } from './reports.js';
import { createInventoryRouter } from './inventory.js';
import { createPurchasesRouter } from './purchases.js';
import { createProductionRouter } from './production.js';
import { createFinanceRouter } from './finance.js';
import { createAttachmentsRouter } from './attachments.js';

export function createV1Router({ config, db, verifier, limits, storage }) {
  const router = Router();
  const authenticate = createAuthMiddleware({ db, verifier });

  router.get(
    '/health',
    asyncHandler(async (req, res) => {
      try {
        await db.healthCheck();
      } catch (error) {
        req.log?.error({ err: error }, 'Health check failed');
        return res.status(503).json({
          error: {
            code: ErrorCodes.SERVICE_UNAVAILABLE,
            message: 'Database tidak siap',
            details: [],
          },
        });
      }

      return res.json({
        data: {
          status: 'ok',
          database: 'ok',
          timezone: config.businessTimezone,
          timestamp: new Date().toISOString(),
        },
      });
    }),
  );

  router.get('/me', authenticate, (req, res) => {
    res.json({
      data: serializeProfile(req.auth.profile, {
        permissions: req.auth.permissions,
        email: req.auth.tokenPayload.email,
      }),
    });
  });

  router.use(createUsersRouter({ db, authenticate, limits }));
  router.use(createProductsRouter({ db, authenticate }));
  router.use(createIngredientsRouter({ db, authenticate }));
  router.use(createRecipesRouter({ db, authenticate }));
  router.use(createSalesRouter({ db, authenticate, limits }));
  router.use(createSettingsRouter({ db, authenticate }));
  router.use(createExpensesRouter({ db, authenticate, limits }));
  router.use(createReportsRouter({ db, authenticate }));
  router.use(createInventoryRouter({ db, authenticate, limits }));
  router.use(createPurchasesRouter({ db, authenticate, limits }));
  router.use(createProductionRouter({ db, authenticate, limits }));
  router.use(createFinanceRouter({ db, authenticate, limits }));
  router.use(
    createAttachmentsRouter({ db, authenticate, storage, config }),
  );

  return router;
}
