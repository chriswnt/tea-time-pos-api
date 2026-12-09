import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pinoHttp from 'pino-http';
import { requestId } from './middlewares/requestId.js';
import { createRateLimiters } from './middlewares/rateLimit.js';
import { notFound } from './middlewares/notFound.js';
import { createErrorHandler } from './errors/handler.js';
import { createV1Router } from './routes/v1/index.js';

export function createApp({ config, db, verifier, storage = null, logger }) {
  const app = express();
  app.disable('x-powered-by');

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: {
        ignore: (req) => req.url === '/api/v1/health',
      },
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      serializers: {
        req(req) {
          return { id: req.id, method: req.method, url: req.url };
        },
        res(res) {
          return { statusCode: res.statusCode };
        },
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.corsOrigins.length === 0 || config.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'Idempotency-Key',
        'X-Request-ID',
        'Accept',
      ],
      exposedHeaders: ['X-Request-ID'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  const limits = createRateLimiters(config);
  app.use(limits.global);

  app.use('/api/v1', createV1Router({ config, db, verifier, storage, limits }));

  app.use(notFound);
  app.use(createErrorHandler());

  return app;
}
