import { asyncHandler } from '../utils/asyncHandler.js';

export function createIngredientsController({ ingredientService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { items, total } = await ingredientService.list({ query: req.validated.query });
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
      const ingredient = await ingredientService.get({ id: req.validated.params.id });
      res.json({ data: ingredient });
    }),

    create: asyncHandler(async (req, res) => {
      const ingredient = await ingredientService.create({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: ingredient });
    }),

    update: asyncHandler(async (req, res) => {
      const ingredient = await ingredientService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: ingredient });
    }),

    remove: asyncHandler(async (req, res) => {
      const result = await ingredientService.remove({
        profile: req.auth.profile,
        id: req.validated.params.id,
        requestId: req.id,
      });
      res.json({ data: result });
    }),
  };
}
