import { readFileSync } from 'node:fs';
import tls from 'node:tls';
import pg from 'pg';
import { AppError } from '../errors/AppError.js';

const { Pool } = pg;

const RETRYABLE_CODES = new Set(['40001', '40P01']);

export function isRetryableTransactionError(error) {
  return Boolean(error && RETRYABLE_CODES.has(error.code));
}

function buildPoolOptions(config) {
  const options = {
    connectionString: config.databaseUrl,
    max: config.databasePoolMax ?? 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    application_name: 'tea-time-pos-api',
    statement_timeout: 30000,
    query_timeout: 30000,
  };

  if (config.databaseSsl) {
    options.ssl = { rejectUnauthorized: config.databaseSslVerify !== false };
    if (options.ssl.rejectUnauthorized) {
      const supabaseCa = readFileSync(new URL('../../certs/prod-ca-2021.crt', import.meta.url), 'utf8');
      options.ssl.ca = [...(tls.getCACertificates?.('default') ?? tls.rootCertificates), supabaseCa];
    }
  }

  return options;
}

export function createDb(config) {
  const pool = new Pool(buildPoolOptions(config));

  pool.on('error', (error) => {
    if (config.logger) {
      config.logger.error({ err: error }, 'Unexpected PostgreSQL pool error');
    }
  });

  return {
    pool,
    query: (text, params) => pool.query(text, params),
    async withTransaction(fn, { retries = 2, isolationLevel = 'READ COMMITTED' } = {}) {
      let remainingRetries = retries;
      for (;;) {
        const client = await pool.connect();
        try {
          await client.query(`BEGIN ISOLATION LEVEL ${isolationLevel}`);
          const result = await fn(client);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          try {
            await client.query('ROLLBACK');
          } catch {
            // The connection may already be unusable; release below returns it to the pool.
          }
          if (
            remainingRetries > 0 &&
            isRetryableTransactionError(error) &&
            !(error instanceof AppError)
          ) {
            remainingRetries -= 1;
            continue;
          }
          throw error;
        } finally {
          client.release();
        }
      }
    },
    async healthCheck() {
      await pool.query('SELECT 1');
      return true;
    },
    close: () => pool.end(),
  };
}
