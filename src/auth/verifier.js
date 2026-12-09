import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AppError } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';

function unauthenticated() {
  return new AppError(401, ErrorCodes.UNAUTHENTICATED, 'Token autentikasi tidak valid');
}

function servicesUnavailable() {
  return new AppError(
    503,
    ErrorCodes.SERVICE_UNAVAILABLE,
    'Layanan autentikasi belum dikonfigurasi',
  );
}

export function createSupabaseVerifier(config) {
  if (!config.supabaseUrl && !config.supabaseJwtSecret) {
    return {
      async verify() {
        throw servicesUnavailable();
      },
    };
  }

  if (config.supabaseJwtSecret) {
    const secret = new TextEncoder().encode(config.supabaseJwtSecret);
    return {
      async verify(token) {
        try {
          const { payload } = await jwtVerify(token, secret, {
            issuer: config.supabaseJwtIssuer,
            audience: config.supabaseJwtAudience,
            algorithms: ['HS256'],
            clockTolerance: 5,
          });
          return payload;
        } catch (error) {
          if (error?.code === 'ERR_JWT_EXPIRED') {
            throw new AppError(401, ErrorCodes.TOKEN_EXPIRED, 'Sesi telah berakhir');
          }
          throw unauthenticated();
        }
      },
    };
  }

  const jwks = createRemoteJWKSet(
    new URL(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`),
  );

  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer: config.supabaseJwtIssuer,
          audience: config.supabaseJwtAudience,
          algorithms: ['RS256', 'ES256', 'EdDSA'],
          clockTolerance: 5,
        });
        return payload;
      } catch (error) {
        if (error?.code === 'ERR_JWT_EXPIRED') {
          throw new AppError(401, ErrorCodes.TOKEN_EXPIRED, 'Sesi telah berakhir');
        }
        throw unauthenticated();
      }
    },
  };
}
