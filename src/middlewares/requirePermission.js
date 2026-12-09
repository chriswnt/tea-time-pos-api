import { errors } from '../errors/AppError.js';

export function requirePermission(permission) {
  return function permissionGuard(req, _res, next) {
    const permissions = req.auth?.permissions ?? [];
    if (permissions.includes('*') || permissions.includes(permission)) {
      return next();
    }
    return next(errors.forbidden());
  };
}

export function requireAnyPermission(...required) {
  return function permissionGuard(req, _res, next) {
    const permissions = req.auth?.permissions ?? [];
    if (permissions.includes('*') || required.some((item) => permissions.includes(item))) {
      return next();
    }
    return next(errors.forbidden());
  };
}
