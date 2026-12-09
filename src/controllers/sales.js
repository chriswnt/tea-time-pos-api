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
  };
}
