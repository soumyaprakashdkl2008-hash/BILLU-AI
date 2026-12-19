// Security middlewares: HTTP security headers (Helmet-style), strict same-origin CORS, and sliding-window rate limits.

export function securityHeadersMiddleware(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' https://fonts.gstatic.com; object-src 'none'; frame-ancestors 'none';"
  );
  next();
}

/** Strict CORS allowing only configured ALLOWED_ORIGIN (or the server's own Host origin). */
export function strictCorsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next(); // Same-origin or non-browser client

  const configured = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const host = req.get('host');
  const ownOrigins = new Set([
    ...configured,
    ...(host ? [`http://${host}`, `https://${host}`] : []),
    'https://billu-ai-henna.vercel.app',
    'https://billu-ai-soumyaprakashdkl2008-hash.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);

  const isLocalDevOrigin =
    process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  if (!ownOrigins.has(origin) && !isLocalDevOrigin) {
    return res.status(403).json({ error: `CORS blocked request from untrusted origin: ${origin}` });
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
}

/** Sliding-window per-IP Express rate limiter. */
export function createRateLimiter({ windowMs = 60_000, max = 120, message = 'Too many requests. Please slow down.' } = {}) {
  const hits = new Map();

  // Periodic cleanup prevents unbounded memory growth on long-running servers.
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length) hits.set(ip, fresh);
      else hits.delete(ip);
    }
  }, windowMs);
  timer.unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(ip) || []).filter((t) => t > cutoff);
    if (recent.length >= max) {
      const retrySec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: message, retryAfterSeconds: retrySec });
    }
    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}
