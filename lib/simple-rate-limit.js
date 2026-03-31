const buckets = new Map();

function cleanupBucket(bucket, now, windowMs) {
  if (!bucket) return [];
  return bucket.filter((timestamp) => now - timestamp < windowMs);
}

function enforceRateLimit(key, { windowMs, max }) {
  const now = Date.now();
  const existing = cleanupBucket(buckets.get(key), now, windowMs);
  if (existing.length >= max) {
    const retryAfterMs = Math.max(0, windowMs - (now - existing[0]));
    buckets.set(key, existing);
    return {
      allowed: false,
      retryAfterMs,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }
  existing.push(now);
  buckets.set(key, existing);
  return { allowed: true, retryAfterMs: 0, retryAfterSeconds: 0 };
}

function createRateLimitMiddleware({ windowMs, max, keyPrefix, keyFn, message }) {
  return function rateLimitMiddleware(req, res, next) {
    const keyValue = typeof keyFn === 'function' ? keyFn(req) : req.ip;
    const bucketKey = `${keyPrefix}:${String(keyValue || 'anonymous')}`;
    const result = enforceRateLimit(bucketKey, { windowMs, max });
    if (result.allowed) {
      return next();
    }
    res.set('Retry-After', String(result.retryAfterSeconds));
    return res.status(429).json({
      error: message || 'Too many requests',
      retry_after_seconds: result.retryAfterSeconds,
    });
  };
}

module.exports = {
  createRateLimitMiddleware,
  enforceRateLimit,
};
