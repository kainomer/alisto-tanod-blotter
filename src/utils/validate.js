// Small schema validator used by every POST/PUT/PATCH. It returns only the
// fields named in the schema, so extra fields a client sends (for example
// "role": "captain" on the register form) are dropped, never saved.
import { ValidationError } from './errors.js';
import { isValidDate, isValidMonth, normalizeDateTime } from './dates.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Philippine mobile numbers: 09XXXXXXXXX or +639XXXXXXXXX
const PH_MOBILE_RE = /^(09|\+639)\d{9}$/;

function checkValue(rule, value, label) {
  switch (rule.type) {
    case 'string': {
      if (typeof value !== 'string') return [`${label} must be text`];
      if (rule.min && value.length < rule.min) return [`${label} must be at least ${rule.min} characters`];
      if (rule.max && value.length > rule.max) return [`${label} must be at most ${rule.max} characters`];
      if (rule.pattern && !rule.pattern.test(value)) return [rule.patternMessage ?? `${label} has an invalid format`];
      return [null, value];
    }
    case 'int': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isInteger(n)) return [`${label} must be a whole number`];
      if (rule.min !== undefined && n < rule.min) return [`${label} must be at least ${rule.min}`];
      if (rule.max !== undefined && n > rule.max) return [`${label} must be at most ${rule.max}`];
      return [null, n];
    }
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return [`${label} must be a number`];
      if (rule.min !== undefined && n < rule.min) return [`${label} must be at least ${rule.min}`];
      if (rule.max !== undefined && n > rule.max) return [`${label} must be at most ${rule.max}`];
      return [null, n];
    }
    case 'enum':
      return rule.values.includes(value)
        ? [null, value]
        : [`${label} must be one of: ${rule.values.join(', ')}`];
    case 'date':
      return isValidDate(value) ? [null, value] : [`${label} must be a valid date (YYYY-MM-DD)`];
    case 'month':
      return isValidMonth(value) ? [null, value] : [`${label} must be a valid month (YYYY-MM)`];
    case 'datetime': {
      const norm = normalizeDateTime(value);
      return norm ? [null, norm] : [`${label} must be a valid date and time`];
    }
    case 'email':
      return typeof value === 'string' && EMAIL_RE.test(value) && value.length <= 120
        ? [null, value.toLowerCase()]
        : [`${label} must be a valid email address`];
    case 'phone': {
      const cleaned = String(value).replace(/[\s-]/g, '');
      return PH_MOBILE_RE.test(cleaned)
        ? [null, cleaned]
        : [`${label} must be a PH mobile number like 09171234567`];
    }
    case 'boolean':
      if (typeof value === 'boolean') return [null, value];
      if (value === 'true' || value === 'false') return [null, value === 'true'];
      return [`${label} must be true or false`];
    case 'array': {
      if (!Array.isArray(value)) return [`${label} must be a list`];
      if (rule.minItems && value.length < rule.minItems) return [`${label} needs at least ${rule.minItems} item(s)`];
      if (rule.maxItems && value.length > rule.maxItems) return [`${label} can have at most ${rule.maxItems} items`];
      return [null, value];
    }
    default:
      return [null, value];
  }
}

/**
 * Validate `input` against `schema`.
 * Each rule: { type, required, label, min, max, values, pattern, nullable, default, custom }.
 * @returns {{ data: object, errors: {field: string, message: string}[] }}
 */
export function validate(schema, input = {}) {
  const data = {};
  const errors = [];
  const source = input && typeof input === 'object' ? input : {};

  for (const [field, rule] of Object.entries(schema)) {
    const label = rule.label ?? field;
    let value = source[field];
    if (typeof value === 'string' && rule.trim !== false) value = value.trim();
    const empty = value === undefined || value === null || value === '';

    if (empty) {
      if (rule.required) errors.push({ field, message: `${label} is required` });
      else if ('default' in rule) data[field] = rule.default;
      else data[field] = null;
      continue;
    }

    const [message, clean] = checkValue(rule, value, label);
    if (message) {
      errors.push({ field, message });
      continue;
    }
    if (rule.custom) {
      const customMessage = rule.custom(clean, source);
      if (customMessage) {
        errors.push({ field, message: customMessage });
        continue;
      }
    }
    data[field] = clean;
  }
  return { data, errors };
}

/** Validate and throw a ValidationError (400) when anything is wrong. */
export function assertValid(schema, input) {
  const { data, errors } = validate(schema, input);
  if (errors.length > 0) throw new ValidationError(errors[0].message, errors);
  return data;
}

/** Parse a positive integer id from a route parameter or throw 400. */
export function parseId(value, label = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new ValidationError(`Invalid ${label}`);
  return n;
}
