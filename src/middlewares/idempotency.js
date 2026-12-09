import { errors } from '../errors/AppError.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function requireIdempotencyKey(req, _res, next) {
  const key = req.get('idempotency-key');
  if (!key) {
    return next(
      errors.invalidRequest('Header Idempotency-Key wajib diisi', [
        { field: 'Idempotency-Key', code: 'REQUIRED', message: 'Gunakan UUID unik' },
      ]),
    );
  }
  if (!UUID_PATTERN.test(key)) {
    return next(
      errors.invalidRequest('Idempotency-Key harus berupa UUID', [
        { field: 'Idempotency-Key', code: 'INVALID_FORMAT', message: 'Gunakan UUID unik' },
      ]),
    );
  }
  req.idempotencyKey = key.toLowerCase();
  return next();
}
