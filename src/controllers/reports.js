import { asyncHandler } from '../utils/asyncHandler.js';

export function createReportsController({ reportsService }) {
  return {
    dashboard: asyncHandler(async (req, res) => {
      const data = await reportsService.dashboard({
        profile: req.auth.profile,
        query: req.validated.query,
      });
      res.json({ data });
    }),

    sales: asyncHandler(async (req, res) => {
      const data = await reportsService.salesReport({ query: req.validated.query });
      res.json({ data });
    }),

    profitLoss: asyncHandler(async (req, res) => {
      const data = await reportsService.profitLoss({ query: req.validated.query });
      res.json({ data });
    }),

    cashFlow: asyncHandler(async (req, res) => {
      const data = await reportsService.cashFlow({ query: req.validated.query });
      res.json({ data });
    }),

    capital: asyncHandler(async (req, res) => {
      const data = await reportsService.capital({ query: req.validated.query });
      res.json({ data });
    }),

    exportCsv: asyncHandler(async (req, res) => {
      const result = await reportsService.exportCsv({ query: req.validated.query });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.csv);
    }),
  };
}
