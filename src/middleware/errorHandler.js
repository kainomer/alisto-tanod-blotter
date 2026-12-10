// 404 handler for unknown API routes and the single error-handling middleware.
// Every error leaves the server in the same JSON shape: { "error": "message" }
// plus "details" (field errors) when there are any.
import path from 'node:path';
import { ROOT, config } from '../config.js';
import { AppError, NotFoundError } from '../utils/errors.js';

export function apiNotFound(req, _res, next) {
  next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl}`));
}

export function pageNotFound(req, res) {
  res.status(404).sendFile(path.join(ROOT, 'public', '404.html'));
}

// Express knows this is an error handler because it has 4 parameters.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err instanceof AppError ? err.status : err.status || err.statusCode || 500;
  let message = err.message;

  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large';
  } else if (/UNIQUE constraint failed/.test(err.message)) {
    status = 409;
    message = 'A record with the same unique value already exists';
  } else if (/constraint failed/.test(err.message)) {
    status = 400;
    message = 'The data breaks a database rule (check related records)';
  }

  if (status >= 500) {
    // Expected outside-service failures get one line; real bugs get the full stack.
    if (err instanceof AppError) console.warn(`[warn] ${req.method} ${req.originalUrl} -> ${status}: ${err.message}`);
    else console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    // Never leak internals (SQL, stack traces) to the browser in production.
    if (!(err instanceof AppError) && config.isProduction) message = 'Something went wrong on our side. Please try again.';
  }

  if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
  const body = { error: message || 'Unexpected error' };
  if (err.details) body.details = err.details;
  res.status(status).json(body);
}
