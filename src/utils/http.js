// fetch() wrapper for outside APIs: timeout, status checks and friendly errors.
import { ExternalServiceError } from './errors.js';

export const DEFAULT_TIMEOUT_MS = 5000;

/**
 * GET a URL and parse JSON. Throws ExternalServiceError (502) with a message a
 * resident or tanod can understand, never a raw stack trace.
 */
export async function fetchJson(url, { timeout = DEFAULT_TIMEOUT_MS, headers = {}, serviceName = 'The outside service' } = {}) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new ExternalServiceError(
      timedOut ? `${serviceName} took too long to answer. Please try again.` : `${serviceName} could not be reached. Please try again later.`,
    );
  }
  if (response.status === 429) {
    throw new ExternalServiceError(`${serviceName} is busy (too many requests). Please wait a moment and try again.`);
  }
  if (!response.ok) {
    throw new ExternalServiceError(`${serviceName} returned an error (HTTP ${response.status}). Please try again later.`);
  }
  try {
    return await response.json();
  } catch {
    throw new ExternalServiceError(`${serviceName} sent a reply we could not read.`);
  }
}
