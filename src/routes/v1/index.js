import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ErrorCodes } from '../../errors/codes.js';

export function createV1Router({ config, db }) {
  const router = Router();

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

  return router;
}
