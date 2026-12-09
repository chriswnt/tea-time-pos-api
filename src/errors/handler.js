import { ZodError } from 'zod';
import { AppError } from './AppError.js';
import { ErrorCodes } from './codes.js';

function mapDatabaseError(error) {
  if (!error || typeof error.code !== 'string') {
    return null;
  }

  if (error.code === '23505') {
    if (error.constraint === 'products_sku_key') {
      return new AppError(409, ErrorCodes.DUPLICATE_SKU, 'SKU sudah digunakan');
    }
    return new AppError(409, ErrorCodes.DUPLICATE, 'Data sudah ada');
  }

  if (error.code === '23503') {
    return new AppError(
      409,
      ErrorCodes.REFERENCE_CONFLICT,
      'Data masih direferensikan oleh catatan lain',
    );
  }

  if (error.code === '23514') {
    return new AppError(
      422,
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Nilai tidak memenuhi aturan bisnis',
    );
  }

  if (error.code === '22P02' || error.code === '22007' || error.code === '22008') {
    return new AppError(400, ErrorCodes.INVALID_REQUEST, 'Format data tidak valid');
  }

  if (error.code === '23502') {
    return new AppError(422, ErrorCodes.INVALID_REQUEST, 'Field wajib tidak boleh kosong');
  }

  if (error.code === '40001' || error.code === '40P01') {
    return new AppError(
      503,
      ErrorCodes.SERVICE_UNAVAILABLE,
      'Terjadi konflik data sementara, silakan coba lagi',
    );
  }

  return null;
}

export function createErrorHandler() {
  return function errorHandler(error, req, res, _next) {
    let knownError = error;

    if (!(knownError instanceof AppError)) {
      if (knownError instanceof ZodError) {
        knownError = new AppError(
          400,
          ErrorCodes.INVALID_REQUEST,
          'Permintaan tidak valid',
          knownError.issues.map((issue) => ({
            field: issue.path.join('.'),
            code: issue.code,
            message: issue.message,
          })),
        );
      } else if (knownError?.type === 'entity.parse.failed') {
        knownError = new AppError(400, ErrorCodes.INVALID_JSON, 'Body JSON tidak valid');
      } else if (knownError?.type === 'entity.too.large') {
        knownError = new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, 'Ukuran permintaan terlalu besar');
      } else if (knownError?.name === 'MulterError') {
        knownError =
          knownError.code === 'LIMIT_FILE_SIZE'
            ? new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, 'Ukuran file terlalu besar')
            : new AppError(400, ErrorCodes.INVALID_REQUEST, 'Upload file tidak valid');
      } else {
        knownError = mapDatabaseError(knownError);
      }
    }

    if (knownError instanceof AppError) {
      if (knownError.status >= 500) {
        req.log?.error({ err: error }, 'Request failed with server error');
      }
      return res.status(knownError.status).json({
        error: {
          code: knownError.code,
          message: knownError.message,
          details: knownError.details ?? [],
        },
      });
    }

    req.log?.error({ err: error }, 'Unhandled request error');
    return res.status(500).json({
      error: {
        code: ErrorCodes.INTERNAL_ERROR,
        message: 'Terjadi kesalahan internal',
        details: [],
      },
    });
  };
}
