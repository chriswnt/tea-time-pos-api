export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expected = true;
  }
}

export const errors = {
  invalidRequest(message = 'Permintaan tidak valid', details = []) {
    return new AppError(400, 'INVALID_REQUEST', message, details);
  },
  invalidDate(message = 'Tanggal tidak valid', details = []) {
    return new AppError(400, 'INVALID_DATE', message, details);
  },
  unauthenticated(message = 'Autentikasi diperlukan') {
    return new AppError(401, 'UNAUTHENTICATED', message);
  },
  forbidden(message = 'Anda tidak memiliki izin untuk aksi ini') {
    return new AppError(403, 'FORBIDDEN', message);
  },
  notFound(message = 'Data tidak ditemukan') {
    return new AppError(404, 'NOT_FOUND', message);
  },
  conflict(code, message, details = []) {
    return new AppError(409, code, message, details);
  },
  unprocessable(code, message, details = []) {
    return new AppError(422, code, message, details);
  },
  serviceUnavailable(message = 'Layanan sedang tidak tersedia') {
    return new AppError(503, 'SERVICE_UNAVAILABLE', message);
  },
};
