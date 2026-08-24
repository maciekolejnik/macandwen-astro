/**
 * Turns a trip's flat list of dated events into the day-by-day shape the page
 * renders. Pure, and kept out of the template so it can be tested without a
 * request — the same split as `places-view.ts`.
 */

import type { TripDetail, TripEventSummary } from './db/trips';
import { addDays, datesBetween, daysBetween, eventLastDay } from './trips-constants';

export type TimelineDay = {
  date: string;
  /** 1-based, for the "Day 3" label. */
  number: number;
  /** Events that begin today, in the order they were saved. */
  events: TripEventSummary[];
  /** Stays that began earlier and still cover today — the campsite you are on
   * a second night at, which should not be repeated as a new arrival. */
  continuing: TripEventSummary[];
};

/**
 * A trip spanning years is a typo, and rendering every day of it would hang
 * the page. Well past any real trip, so nothing honest is ever truncated.
 */
export const MAX_TIMELINE_DAYS = 400;

export type Timeline = {
  days: TimelineDay[];
  /** True when the range was cut short by `MAX_TIMELINE_DAYS`. */
  truncated: boolean;
};

/**
 * The span to draw: the trip's own dates and its events together, so an event
 * outside the stated dates still appears rather than being silently dropped,
 * and a trip with dates but no events still shows its empty days.
 */
export function timelineRange(trip: {
  startDate: string | null;
  endDate: string | null;
  events: TripEventSummary[];
}): { start: string; end: string } | null {
  const starts = trip.events.map((event) => event.startDate);
  const ends = trip.events.map((event) => eventLastDay(event));

  if (trip.startDate) starts.push(trip.startDate);
  if (trip.endDate) ends.push(trip.endDate);
  // A trip dated at one end only still has a span of one day.
  if (trip.startDate) ends.push(trip.startDate);
  if (trip.endDate) starts.push(trip.endDate);

  if (starts.length === 0 || ends.length === 0) return null;

  // ISO dates sort as text, which is the whole reason they are stored that way.
  return {
    start: starts.reduce((a, b) => (a < b ? a : b)),
    end: ends.reduce((a, b) => (a > b ? a : b)),
  };
}

export function buildTimeline(trip: {
  startDate: string | null;
  endDate: string | null;
  events: TripEventSummary[];
}): Timeline {
  const range = timelineRange(trip);
  if (!range) return { days: [], truncated: false };

  const span = daysBetween(range.start, range.end) + 1;
  const truncated = span > MAX_TIMELINE_DAYS;
  const end = truncated ? addDays(range.start, MAX_TIMELINE_DAYS - 1) : range.end;

  const days = datesBetween(range.start, end).map((date, index) => ({
    date,
    number: index + 1,
    events: trip.events.filter((event) => event.startDate === date),
    // A stay is listed again on every day it covers, up to and including the
    // morning it ends: "still at the campsite" is what a timeline should say.
    continuing: trip.events.filter(
      (event) =>
        event.startDate < date &&
        event.endDate !== null &&
        date <= event.endDate,
    ),
  }));

  return { days, truncated };
}

/** "4 of 11 packed", or null when there is nothing to pack. */
export function packedLabel(trip: Pick<TripDetail, 'itemCount' | 'packedCount'>) {
  if (trip.itemCount === 0) return null;

  return `${trip.packedCount} of ${trip.itemCount} packed`;
}
