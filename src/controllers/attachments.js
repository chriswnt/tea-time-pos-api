import { asyncHandler } from '../utils/asyncHandler.js';

export function createAttachmentsController({ attachmentService }) {
  return {
    upload: asyncHandler(async (req, res) => {
      const attachment = await attachmentService.upload({
        profile: req.auth.profile,
        input: req.validated.body,
        file: req.file,
        requestId: req.id,
      });
      res.status(201).json({ data: attachment });
    }),

    signedUrl: asyncHandler(async (req, res) => {
      const result = await attachmentService.signedUrl({
        profile: req.auth.profile,
        id: req.validated.params.id,
      });
      res.json({ data: result });
    }),
  };
}
