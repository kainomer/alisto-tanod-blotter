// Reference-number generators (built-in crypto for the random part).
import crypto from 'node:crypto';

/** 4 random uppercase hex characters, e.g. "7F3A". */
export function randomSuffix(bytes = 2) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

/**
 * Blotter number: BLT-<year>-<4-digit sequence>-<random>, e.g. BLT-2026-0042-7F3A.
 * The sequence makes it easy to read aloud and file; the random part makes it
 * hard to guess other blotter numbers.
 */
export function blotterNumber(year, sequence, suffix = randomSuffix()) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new RangeError('Invalid year for blotter number');
  if (!Number.isInteger(sequence) || sequence < 1) throw new RangeError('Blotter sequence must start at 1');
  return `BLT-${year}-${String(sequence).padStart(4, '0')}-${suffix}`;
}

const SHIFT_LETTER = { day: 'D', night: 'N', graveyard: 'G' };

/** Patrol shift code: PTL-YYYYMMDD-<D|N|G>-<random>, e.g. PTL-20261205-N-A1B2. */
export function shiftCode(date, shiftType, suffix = randomSuffix()) {
  const letter = SHIFT_LETTER[shiftType];
  if (!letter) throw new RangeError(`Unknown shift type "${shiftType}"`);
  return `PTL-${date.replaceAll('-', '')}-${letter}-${suffix}`;
}
