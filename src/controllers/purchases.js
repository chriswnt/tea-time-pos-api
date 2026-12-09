import { asyncHandler } from '../utils/asyncHandler.js';

export function createPurchasesController({ purchaseService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const result = await purchaseService.list({ query: req.validated.query });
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
      const purchase = await purchaseService.get({ id: req.validated.params.id });
      res.json({ data: purchase });
    }),

    create: asyncHandler(async (req, res) => {
      const purchase = await purchaseService.create({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: purchase });
    }),

    update: asyncHandler(async (req, res) => {
      const purchase = await purchaseService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: purchase });
    }),

    receive: asyncHandler(async (req, res) => {
      const purchase = await purchaseService.receive({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: purchase });
    }),

    pay: asyncHandler(async (req, res) => {
      const purchase = await purchaseService.pay({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: purchase });
    }),
  };
}
