import { asyncHandler } from '../utils/asyncHandler.js';

export function createProductsController({ productService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { items, total } = await productService.list({
        profile: req.auth.profile,
        query: req.validated.query,
      });
      res.json({
        data: items,
        meta: {
          page: req.validated.query.page,
          limit: req.validated.query.limit,
          total,
        },
      });
    }),

    get: asyncHandler(async (req, res) => {
      const product = await productService.get({
        profile: req.auth.profile,
        id: req.validated.params.id,
      });
      res.json({ data: product });
    }),

    create: asyncHandler(async (req, res) => {
      const product = await productService.create({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: product });
    }),

    update: asyncHandler(async (req, res) => {
      const product = await productService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: product });
    }),

    remove: asyncHandler(async (req, res) => {
      const result = await productService.remove({
        profile: req.auth.profile,
        id: req.validated.params.id,
        requestId: req.id,
      });
      res.json({ data: result });
    }),
  };
}
