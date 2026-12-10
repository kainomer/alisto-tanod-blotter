// Custom error classes. Controllers and services `throw` these; the
// error-handling middleware turns them into clean JSON responses.

export class AppError extends Error {
  constructor(message, status = 500, details) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    if (details) this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Some fields are invalid', details) {
    super(message, 400, details);
  }
}

export class AuthError extends AppError {
  constructor(message = 'Please log in first') {
    super(message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Your role is not allowed to do this') {
    super(message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(what = 'Record') {
    super(`${what} not found`, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message) {
    super(message, 409);
  }
}

export class ExternalServiceError extends AppError {
  constructor(message = 'An outside service is not responding. Please try again later.') {
    super(message, 502);
  }
}
