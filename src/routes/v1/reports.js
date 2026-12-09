import { Router } from 'express';
import { createReportsController } from '../../controllers/reports.js';
import { requireAnyPermission, requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createReportsService } from '../../services/reports.js';
import {
  capitalReportQuerySchema,
  cashFlowQuerySchema,
  dashboardQuerySchema,
  exportReportQuerySchema,
  profitLossQuerySchema,
  salesReportQuerySchema,
} from '../../validators/reports.js';

export function createReportsRouter({ db, authenticate }) {
  const router = Router();
  const controller = createReportsController({
    reportsService: createReportsService({ db }),
  });

  router.get(
    '/dashboard',
    authenticate,
    requireAnyPermission('dashboard:read:own', 'dashboard:read:all'),
    validate({ query: dashboardQuerySchema }),
    controller.dashboard,
  );

  router.get(
    '/reports/sales',
    authenticate,
    requirePermission('reports:read'),
    validate({ query: salesReportQuerySchema }),
    controller.sales,
  );

  router.get(
    '/reports/profit-loss',
    authenticate,
    requirePermission('reports:read'),
    validate({ query: profitLossQuerySchema }),
    controller.profitLoss,
  );

  router.get(
    '/reports/cash-flow',
    authenticate,
    requirePermission('reports:read'),
    validate({ query: cashFlowQuerySchema }),
    controller.cashFlow,
  );

  router.get(
    '/reports/capital',
    authenticate,
    requirePermission('reports:read'),
    validate({ query: capitalReportQuerySchema }),
    controller.capital,
  );

  router.get(
    '/reports/export',
    authenticate,
    requirePermission('reports:read'),
    validate({ query: exportReportQuerySchema }),
    controller.exportCsv,
  );

  return router;
}
