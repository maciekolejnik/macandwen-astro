/**
 * Field rules shared by the content written in the site — tips and blog
 * posts. Each takes the caller's `invalid`, so a failure is thrown as that
 * module's own validation error and its routes keep answering 400.
 */

export const URL_MAX_LENGTH = 2000;

type Invalid = (message: string) => never;

export function requiredText(value: string, max: number, what: string, invalid: Invalid): string {
  const trimmed = value.trim();
  if (!trimmed) invalid(`${what} is required`);
  if (trimmed.length > max) invalid(`${what} must be ${max} characters or fewer`);
  return trimmed;
}

/**
 * An absolute http(s) URL, or — for an image — a path on this site, which is
 * what an upload is in development, where the bucket has no domain.
 */
export function optionalUrl(
  value: string | null | undefined,
  what: string,
  allowPath: boolean,
  invalid: Invalid,
): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  if (trimmed.length > URL_MAX_LENGTH) invalid(`${what} is too long`);
  if (allowPath && trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    // Falls through to the same message as a wrong protocol.
  }
  invalid(`${what} must be a web address starting with https://`);
}

/** A calendar date, `YYYY-MM-DD`, that exists. */
export function isoDate(value: string, what: string, invalid: Invalid): string {
  const trimmed = value.trim();
  const date = new Date(`${trimmed}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== trimmed) {
    invalid(`${what} must be a date like 2026-12-06`);
  }
  return trimmed;
}
