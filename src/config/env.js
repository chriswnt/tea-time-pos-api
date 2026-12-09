import 'dotenv/config';
import { z } from 'zod';

const booleanish = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const optionalNonEmpty = z.string().trim().min(1).optional();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_URL: optionalNonEmpty,
  DATABASE_SSL: z.enum(['auto', 'true', 'false']).default('auto'),
  DATABASE_SSL_VERIFY: z.enum(['true', 'false']).default('true'),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_PUBLISHABLE_KEY: optionalNonEmpty,
  SUPABASE_SERVICE_ROLE_KEY: optionalNonEmpty,
  SUPABASE_JWT_SECRET: optionalNonEmpty,
  SUPABASE_JWT_AUDIENCE: z.string().trim().min(1).default('authenticated'),
  SUPABASE_JWT_ISSUER: optionalNonEmpty,
  BUSINESS_TIMEZONE: z.string().trim().min(1).default('Asia/Jakarta'),
  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY: booleanish.default('false'),
  STORAGE_BUCKET: z.string().trim().min(1).default('attachments'),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(25 * 1024 * 1024)
    .default(5 * 1024 * 1024),
  RATE_LIMIT_DISABLED: booleanish.default('false'),
});

function hostIsLocal(databaseUrl) {
  try {
    const { hostname } = new URL(databaseUrl);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return false;
  }
}

function assertTimezone(timezone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  } catch {
    throw new Error(`Konfigurasi tidak valid: BUSINESS_TIMEZONE "${timezone}" tidak dikenal`);
  }
}

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Konfigurasi environment tidak valid: ${issues}`);
  }

  const raw = parsed.data;
  if (raw.NODE_ENV !== 'test' && !raw.DATABASE_URL) {
    throw new Error('Konfigurasi environment tidak valid: DATABASE_URL wajib diisi');
  }
  if (raw.NODE_ENV === 'production' && !raw.SUPABASE_URL && !raw.SUPABASE_JWT_SECRET) {
    throw new Error(
      'Konfigurasi environment tidak valid: SUPABASE_URL atau SUPABASE_JWT_SECRET wajib diisi di production',
    );
  }

  assertTimezone(raw.BUSINESS_TIMEZONE);

  const hostIsLocalValue = raw.DATABASE_URL ? hostIsLocal(raw.DATABASE_URL) : true;
  const databaseSsl =
    raw.DATABASE_SSL === 'auto' ? !hostIsLocalValue : raw.DATABASE_SSL === 'true';

  return {
    nodeEnv: raw.NODE_ENV,
    port: raw.PORT,
    logLevel: raw.LOG_LEVEL,
    databaseUrl: raw.DATABASE_URL,
    databaseSsl,
    databaseSslVerify: raw.DATABASE_SSL_VERIFY === 'true',
    supabaseUrl: raw.SUPABASE_URL,
    supabasePublishableKey: raw.SUPABASE_PUBLISHABLE_KEY,
    supabaseServiceRoleKey: raw.SUPABASE_SERVICE_ROLE_KEY,
    supabaseJwtSecret: raw.SUPABASE_JWT_SECRET,
    supabaseJwtAudience: raw.SUPABASE_JWT_AUDIENCE,
    supabaseJwtIssuer:
      raw.SUPABASE_JWT_ISSUER ??
      (raw.SUPABASE_URL ? `${raw.SUPABASE_URL.replace(/\/$/, '')}/auth/v1` : undefined),
    businessTimezone: raw.BUSINESS_TIMEZONE,
    corsOrigins: raw.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxy: raw.TRUST_PROXY,
    storageBucket: raw.STORAGE_BUCKET,
    maxUploadBytes: raw.MAX_UPLOAD_BYTES,
    rateLimitDisabled: raw.RATE_LIMIT_DISABLED,
  };
}
