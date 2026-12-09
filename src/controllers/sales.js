import { asyncHandler } from '../utils/asyncHandler.js';

export function createSalesController({ salesService }) {
  return {
    checkout: asyncHandler(async (req, res) => {
      const result = await salesService.checkout({
        profile: req.auth.profile,
        body: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.status(result.replayed ? 200 : 201).json({ data: result.sale });
    }),

    list: asyncHandler(async (req, res) => {
      const result = await salesService.list({
        profile: req.auth.profile,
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

    get: asyncHandler(async (req, res) => {
      const sale = await salesService.get({
        profile: req.auth.profile,
        id: req.validated.params.id,
      });
      res.json({ data: sale });
    }),

    voidSale: asyncHandler(async (req, res) => {
      const result = await salesService.voidSale({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: result.sale });
    }),
  };
}
