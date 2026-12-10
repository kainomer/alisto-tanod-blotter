// Simple in-memory rate limiter (custom middleware) for the login and register
// endpoints, to slow down password guessing.
import { AppError } from '../utils/errors.js';

export function rateLimit({ windowMs = 15 * 60 * 1000, max = 10, message = 'Too many attempts. Please wait a few minutes and try again.' } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return next(new AppError(message, 429));
    }
    next();
  };
}
