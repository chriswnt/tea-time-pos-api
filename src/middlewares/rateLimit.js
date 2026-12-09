import rateLimit from 'express-rate-limit';

function tooManyRequests(_req, res) {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Terlalu banyak permintaan. Coba lagi nanti.',
      details: [],
    },
  });
}

export function createRateLimiters(config) {
  const common = {
    windowMs: 60 * 1000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => config.rateLimitDisabled,
    handler: tooManyRequests,
  };

  return {
    global: rateLimit({ ...common, limit: 300 }),
    write: rateLimit({ ...common, limit: 60 }),
    checkout: rateLimit({ ...common, limit: 30 }),
  };
}
