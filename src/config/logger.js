import pino from 'pino';

export function createLogger(config) {
  return pino({
    level: config.logLevel,
    base: { service: 'tea-time-pos-api' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.token',
        '*.access_token',
        '*.password',
        '*.secret',
      ],
      censor: '[REDACTED]',
    },
  });
}
