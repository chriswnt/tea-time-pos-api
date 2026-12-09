import { asyncHandler } from '../utils/asyncHandler.js';

export function createExpensesController({ expenseService }) {
  return {
    listCategories: asyncHandler(async (req, res) => {
      const data = await expenseService.listCategories({ query: req.validated.query });
      res.json({ data });
    }),

    list: asyncHandler(async (req, res) => {
      const result = await expenseService.list({ query: req.validated.query });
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
      const expense = await expenseService.get({ id: req.validated.params.id });
      res.json({ data: expense });
    }),

    create: asyncHandler(async (req, res) => {
      const expense = await expenseService.create({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.status(201).json({ data: expense });
    }),

    update: asyncHandler(async (req, res) => {
      const expense = await expenseService.update({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data: expense });
    }),

    remove: asyncHandler(async (req, res) => {
      const result = await expenseService.remove({
        profile: req.auth.profile,
        id: req.validated.params.id,
        requestId: req.id,
      });
      res.json({ data: result });
    }),

    post: asyncHandler(async (req, res) => {
      const result = await expenseService.post({
        profile: req.auth.profile,
        id: req.validated.params.id,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: result.expense });
    }),

    reverse: asyncHandler(async (req, res) => {
      const result = await expenseService.reverse({
        profile: req.auth.profile,
        id: req.validated.params.id,
        input: req.validated.body,
        idempotencyKey: req.idempotencyKey,
        requestId: req.id,
      });
      res.json({ data: result.expense });
    }),
  };
}
