import { asyncHandler } from '../utils/asyncHandler.js';

export function createProductionController({ productionService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const result = await productionService.list({ query: req.validated.query });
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
      const batch = await productionService.get({ id: req.validated.params.id });
      res.json({ data: batch });
    }),

    create: asyncHandler(async (req, res) => {
      const batch = await productionService.create({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: batch });
    }),

    update: asyncHandler(async (req, res) => {
      const batch = await productionService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: batch });
    }),

    post: asyncHandler(async (req, res) => {
      const batch = await productionService.post({
        profile: req.auth.profile,
        id: req.validated.params.id,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: batch });
    }),
  };
}
