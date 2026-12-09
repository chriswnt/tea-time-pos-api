import { asyncHandler } from '../utils/asyncHandler.js';

export function createFinanceController({ financeService }) {
  return {
    listMembers: asyncHandler(async (req, res) => {
      const result = await financeService.listMembers({ query: req.validated.query });
      res.json({
        data: result.items,
        meta: {
          page: req.validated.query.page,
          limit: req.validated.query.limit,
          total: result.total,
        },
      });
    }),

    createMember: asyncHandler(async (req, res) => {
      const member = await financeService.createMember({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: member });
    }),

    listCapital: asyncHandler(async (req, res) => {
      const result = await financeService.listCapital({ query: req.validated.query });
      res.json({
        data: result.items,
        meta: {
          page: req.validated.query.page,
          limit: req.validated.query.limit,
          total: result.total,
        },
      });
    }),

    createCapital: asyncHandler(async (req, res) => {
      const result = await financeService.createCapital({
        profile: req.auth.profile,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.status(result.replayed ? 200 : 201).json({ data: result.contribution });
    }),

    listCashAccounts: asyncHandler(async (req, res) => {
      const data = await financeService.listCashAccounts({
        query: req.validated.query,
      });
      res.json({ data });
    }),

    listCashMovements: asyncHandler(async (req, res) => {
      const result = await financeService.listCashMovements({
        query: req.validated.query,
      });
      res.json({
        data: result.items,
        meta: {
          page: req.validated.query.page,
          limit: req.validated.query.limit,
          total: result.total,
        },
      });
    }),
  };
}
