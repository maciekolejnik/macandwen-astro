/** `2026-12-06` → "6 December 2026". Dates are calendar days, so no time zone. */
export function formatDate(iso: string, month: 'long' | 'short' = 'long'): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    year: 'numeric',
    month,
    day: 'numeric',
    timeZone: 'UTC',
  });
}
