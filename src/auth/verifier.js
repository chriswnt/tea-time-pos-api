import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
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

  const secret = config.supabaseJwtSecret
    ? new TextEncoder().encode(config.supabaseJwtSecret)
    : null;
  const jwks = config.supabaseUrl
    ? createRemoteJWKSet(
        new URL(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`),
      )
    : null;

  return {
    async verify(token) {
      try {
        const { alg } = decodeProtectedHeader(token);
        const legacy = alg === 'HS256' && secret;
        const asymmetric =
          jwks && ['RS256', 'ES256', 'EdDSA'].includes(alg);
        if (!legacy && !asymmetric) throw unauthenticated();
        const { payload } = await jwtVerify(token, legacy ? secret : jwks, {
          issuer: config.supabaseJwtIssuer,
          audience: config.supabaseJwtAudience,
          algorithms: [alg],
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
