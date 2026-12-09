import { Router } from 'express';
import multer from 'multer';
import { createAttachmentsController } from '../../controllers/attachments.js';
import { requirePermission } from '../../middlewares/requirePermission.js';
import { validate } from '../../middlewares/validate.js';
import { createAttachmentsService } from '../../services/attachments.js';
import { idParamsSchema } from '../../validators/common.js';
import { attachmentBodySchema } from '../../validators/attachments.js';

export function createAttachmentsRouter({ db, authenticate, storage, config }) {
  const router = Router();
  const controller = createAttachmentsController({
    attachmentService: createAttachmentsService({ db, storage }),
  });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes, files: 1 },
  });

  router.post(
    '/attachments',
    authenticate,
    requirePermission('attachments:write'),
    upload.single('file'),
    validate({ body: attachmentBodySchema }),
    controller.upload,
  );

  router.get(
    '/attachments/:id/url',
    authenticate,
    requirePermission('attachments:read'),
    validate({ params: idParamsSchema }),
    controller.signedUrl,
  );

  return router;
}
