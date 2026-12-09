import { asyncHandler } from '../utils/asyncHandler.js';

export function createRecipesController({ recipeService }) {
  return {
    list: asyncHandler(async (req, res) => {
      const result = await recipeService.listForProduct({
        productId: req.validated.params.id,
      });
      res.json({
        data: result.recipes,
        meta: { product_id: result.productId, active_hpp: result.activeHpp },
      });
    }),

    create: asyncHandler(async (req, res) => {
      const recipe = await recipeService.create({
        profile: req.auth.profile,
        productId: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: recipe });
    }),

    update: asyncHandler(async (req, res) => {
      const recipe = await recipeService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: recipe });
    }),

    calculate: asyncHandler(async (req, res) => {
      const calculation = await recipeService.calculate({
        id: req.validated.params.id,
      });
      res.json({ data: calculation });
    }),

    approve: asyncHandler(async (req, res) => {
      const result = await recipeService.approve({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: result });
    }),

    costHistory: asyncHandler(async (req, res) => {
      const result = await recipeService.costHistory({
        productId: req.validated.params.id,
      });
      res.json({
        data: result.history,
        meta: { product_id: result.productId, active_hpp: result.activeHpp },
      });
    }),
  };
}
