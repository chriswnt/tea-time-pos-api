export function makeTestConfig(overrides = {}) {
  return {
    nodeEnv: 'test',
    port: 0,
    logLevel: 'silent',
    databaseUrl: null,
    databaseSsl: false,
    databaseSslVerify: false,
    supabaseUrl: undefined,
    supabasePublishableKey: undefined,
    supabaseServiceRoleKey: undefined,
    supabaseJwtSecret: undefined,
    supabaseJwtAudience: 'authenticated',
    supabaseJwtIssuer: 'http://localhost/auth/v1',
    businessTimezone: 'Asia/Jakarta',
    corsOrigins: [],
    trustProxy: false,
    storageBucket: 'attachments',
    maxUploadBytes: 5 * 1024 * 1024,
    rateLimitDisabled: true,
    ...overrides,
  };
}
