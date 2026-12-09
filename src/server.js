import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDb } from './config/db.js';
import { createSupabaseVerifier } from './auth/verifier.js';
import { createSupabaseStorage } from './storage/supabaseStorage.js';
import { createApp } from './app.js';

const config = loadConfig();
const logger = createLogger(config);
const db = createDb({ ...config, logger });
const verifier = createSupabaseVerifier(config);
const storage = createSupabaseStorage(config);
const app = createApp({ config, db, verifier, storage, logger });

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'Tea Time POS API listening');
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Graceful shutdown started');

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    try {
      await db.close();
      logger.info('Graceful shutdown complete');
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Failed to close database pool');
      clearTimeout(forceTimer);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
