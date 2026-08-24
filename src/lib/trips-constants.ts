/**
 * Kept apart from `db/trips.ts` so the browser can import them without pulling
 * in Drizzle and the D1 binding along with them — the same split as
 * `packing-list-limits.ts`.
 */

export const TITLE_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 2000;
export const NOTE_MAX_LENGTH = 1000;
export const EVENT_TITLE_MAX_LENGTH = 160;
export const ITEM_MAX_LENGTH = 200;

/**
 * Ceilings, not targets. A trip past any of these is a mistake or an abuse
 * rather than a holiday, and every one of them is a bound on a single D1
 * statement's worth of rows.
 */
export const MAX_ITEMS = 500;
export const MAX_EVENTS = 500;
/** A stay is nights, not months; anything longer is a typo in a year. */
export const MAX_EVENT_NIGHTS = 90;

/**
 * How the timeline draws a row.
 *
 * `stay` is the only one that spans days — a band across its nights, with the
 * rest sitting on the days it covers. The others are points, and are separate
 * kinds only so the timeline can badge them: travel days and bare notes read
 * differently from a thing you went and did.
 */
export const EVENT_KINDS = ['stay', 'activity', 'travel', 'note'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  stay: 'Stay',
  activity: 'Activity',
  travel: 'Travel',
  note: 'Note',
};

export const EVENT_KIND_ICONS: Record<EventKind, string> = {
  stay: '🏕️',
  activity: '🥾',
  travel: '🚗',
  note: '📝',
};

export function isEventKind(value: unknown): value is EventKind {
  return EVENT_KINDS.includes(value as EventKind);
}

/**
 * What somebody other than the owner may do. `editor` is the person who came
 * along and writes the trip up with you; `viewer` is the read-only share.
 *
 * The owner is not a role: they are `trip.user_id`, and cannot be demoted.
 */
export const MEMBER_ROLES = ['editor', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export function isMemberRole(value: unknown): value is MemberRole {
  return MEMBER_ROLES.includes(value as MemberRole);
}

/** What a viewer is allowed to be, including the owner. */
export type TripRole = MemberRole | 'owner';

/**
 * Dates are ISO days throughout the feature — see `trip.start_date`. Validated
 * by round-tripping rather than by the regex alone, so 2025-02-31 is refused
 * instead of quietly becoming March.
 */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && toIsoDate(date) === value;
}

/** The UTC day of a `Date`, as `YYYY-MM-DD`. */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `date` shifted by whole days, kept in UTC so no time zone can round it. */
export function addDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);

  return toIsoDate(shifted);
}

/** Whole days from `from` to `to`, negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);

  return Math.round((end - start) / 86_400_000);
}

/**
 * Every day from `from` to `to` inclusive. The timeline is built from this
 * rather than from the events themselves, so a day nobody wrote anything on
 * still appears — a gap in a trip is information.
 */
export function datesBetween(from: string, to: string): string[] {
  const span = daysBetween(from, to);
  if (span < 0) return [];

  return Array.from({ length: span + 1 }, (_, index) => addDays(from, index));
}

/**
 * The last day an event occupies. A stay ends on the morning you leave, so its
 * final *night* is the day before `endDate` — but it still belongs on the
 * timeline's checkout day, which is what this returns.
 */
export function eventLastDay(event: {
  startDate: string;
  endDate: string | null;
}): string {
  return event.endDate && daysBetween(event.startDate, event.endDate) > 0
    ? event.endDate
    : event.startDate;
}

/** "3 nights", "1 night", or null for a single-day event. */
export function nightsLabel(event: {
  startDate: string;
  endDate: string | null;
}): string | null {
  if (!event.endDate) return null;

  const nights = daysBetween(event.startDate, event.endDate);
  if (nights <= 0) return null;

  return `${nights} ${nights === 1 ? 'night' : 'nights'}`;
}

/**
 * "12–15 June 2025", collapsing whatever the two ends share. A trip inside one
 * month should not say the month twice.
 */
export function formatDateRange(
  start: string | null,
  end: string | null,
): string | null {
  if (!start) return end ? formatDate(end) : null;
  if (!end || end === start) return formatDate(start);

  const from = new Date(`${start}T00:00:00Z`);
  const to = new Date(`${end}T00:00:00Z`);
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();

  const head = sameMonth
    ? String(from.getUTCDate())
    : formatDate(start, { year: !sameYear });

  return `${head} – ${formatDate(end)}`;
}

export function formatDate(
  value: string,
  options: { year?: boolean } = {},
): string {
  const { year = true } = options;

  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

/** Weekday and day, for the heading on each day of the timeline. */
export function formatDayHeading(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

/**
 * Photos, per trip and per timeline entry.
 *
 * A trip is a whole holiday, so its gallery is allowed to be a gallery; one
 * day of it is a moment, and thirty pictures of the same waterfall is a
 * camera roll rather than a timeline. The per-trip ceiling counts the gallery
 * and every entry's photos together, since it exists to keep one trip from
 * becoming somebody's photo album and the total is what costs storage.
 */
export const MAX_PHOTOS_PER_EVENT = 12;
export const MAX_PHOTOS_PER_TRIP = 200;
