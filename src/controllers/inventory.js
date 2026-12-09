import { asyncHandler } from '../utils/asyncHandler.js';

export function createInventoryController({ inventoryService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const result = await inventoryService.list({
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

    movements: asyncHandler(async (req, res) => {
      const result = await inventoryService.movements({ query: req.validated.query });
      res.json({
        data: result.items,
        meta: {
          page: req.validated.query.page,
          limit: req.validated.query.limit,
          total: result.total,
        },
      });
    }),

    adjust: asyncHandler(async (req, res) => {
      const result = await inventoryService.adjust({
        profile: req.auth.profile,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({
        data: { movement: result.movement, balance: result.balance },
      });
    }),
  };
}
