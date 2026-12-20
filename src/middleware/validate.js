// Validation middleware: checks req.body or req.query against a schema and
// stores the cleaned values on req.valid, or passes a 400 error to the handler.
import { assertValid } from '../utils/validate.js';

export function validateBody(schema) {
  return (req, _res, next) => {
    try {
      req.valid = assertValid(schema, req.body);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function validateQuery(schema) {
  return (req, _res, next) => {
    try {
      req.validQuery = assertValid(schema, req.query);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Mutating API calls must send JSON. Together with SameSite cookies this blocks cross-site form posts. */
export function requireJson(req, res, next) {
  const mutating = ['POST', 'PUT', 'PATCH'].includes(req.method);
  // An empty body (Content-Length: 0, e.g. POST /api/auth/logout) is fine.
  // Otherwise req.is() returns false when the body is not JSON.
  const emptyBody = req.headers['content-length'] === '0';
  // File uploads send the file itself (an image or PDF) instead of JSON.
  const uploadPath =
    (req.method === 'POST' && /\/incidents\/\d+\/attachments$/.test(req.path)) ||
    (req.method === 'PUT' && /\/residents\/\d+\/id-photo$/.test(req.path));
  const fileUpload = uploadPath && req.is(['image/*', 'application/pdf', 'application/octet-stream']);
  if (mutating && !emptyBody && !fileUpload && req.is('application/json') === false) {
    return res.status(415).json({ error: 'Send the request body as JSON (Content-Type: application/json)' });
  }
  next();
}
