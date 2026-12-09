import { AppError } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import { permissionsForRole } from '../auth/permissions.js';

export function createAuthMiddleware({ db, verifier }) {
  return async function authenticate(req, _res, next) {
    try {
      const header = req.get('authorization');
      if (!header || !header.startsWith('Bearer ')) {
        throw new AppError(401, ErrorCodes.UNAUTHENTICATED, 'Autentikasi diperlukan');
      }
      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new AppError(401, ErrorCodes.UNAUTHENTICATED, 'Autentikasi diperlukan');
      }

      const payload = await verifier.verify(token);
      if (!payload?.sub) {
        throw new AppError(401, ErrorCodes.UNAUTHENTICATED, 'Token autentikasi tidak valid');
      }

      const result = await db.query(
        'SELECT id, email, name, role, active FROM profiles WHERE id = $1',
        [payload.sub],
      );
      const profile = result.rows[0];
      if (!profile) {
        throw new AppError(403, ErrorCodes.FORBIDDEN, 'Profil pengguna tidak ditemukan');
      }
      if (!profile.active) {
        throw new AppError(403, ErrorCodes.ACCOUNT_INACTIVE, 'Akun pengguna tidak aktif');
      }

      req.auth = {
        profile,
        tokenPayload: payload,
        permissions: permissionsForRole(profile.role),
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}
