import { asyncHandler } from '../utils/asyncHandler.js';

export function createSettingsController({ settingsService }) {
  return {
    get: asyncHandler(async (req, res) => {
      const data = await settingsService.get({ profile: req.auth.profile });
      res.json({ data });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await settingsService.update({
        profile: req.auth.profile,
        input: req.validated.body,
        requestId: req.id,
      });
      res.json({ data });
    }),
  };
}
