import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  MAX_TIMELINE_DAYS,
  packedLabel,
  timelineRange,
} from '../src/lib/trips-view';
import type { TripEventSummary } from '../src/lib/db/trips';

function anEvent(overrides: Partial<TripEventSummary>): TripEventSummary {
  return {
    id: crypto.randomUUID(),
    kind: 'activity',
    title: 'Something',
    ownTitle: 'Something',
    note: null,
    startDate: '2025-06-12',
    endDate: null,
    position: 0,
    entry: null,
    photos: [],
    ...overrides,
  };
}

describe('timelineRange', () => {
  it('covers the trip dates and the events together', () => {
    expect(
      timelineRange({
        startDate: '2025-06-12',
        endDate: '2025-06-14',
        events: [anEvent({ startDate: '2025-06-16' })],
      }),
    ).toEqual({ start: '2025-06-12', end: '2025-06-16' });
  });

  it('stretches to an event that starts before the trip was said to', () => {
    expect(
      timelineRange({
        startDate: '2025-06-12',
        endDate: '2025-06-14',
        events: [anEvent({ startDate: '2025-06-10' })],
      }),
    ).toEqual({ start: '2025-06-10', end: '2025-06-14' });
  });

  it('covers every night of a stay', () => {
    expect(
      timelineRange({
        startDate: null,
        endDate: null,
        events: [anEvent({ startDate: '2025-06-12', endDate: '2025-06-15' })],
      }),
    ).toEqual({ start: '2025-06-12', end: '2025-06-15' });
  });

  it('gives a one-day span to a trip dated at one end only', () => {
    expect(timelineRange({ startDate: '2025-06-12', endDate: null, events: [] })).toEqual(
      { start: '2025-06-12', end: '2025-06-12' },
    );
  });

  it('has no range at all for a trip with neither dates nor events', () => {
    expect(timelineRange({ startDate: null, endDate: null, events: [] })).toBeNull();
  });
});

describe('buildTimeline', () => {
  it('gives every day of the trip a numbered slot, empty ones included', () => {
    const timeline = buildTimeline({
      startDate: '2025-06-12',
      endDate: '2025-06-14',
      events: [anEvent({ title: 'Waterfall', startDate: '2025-06-12' })],
    });

    expect(timeline.days.map((day) => day.date)).toEqual([
      '2025-06-12',
      '2025-06-13',
      '2025-06-14',
    ]);
    expect(timeline.days.map((day) => day.number)).toEqual([1, 2, 3]);
    expect(timeline.days[1].events).toHaveLength(0);
  });

  it('puts everything done on one day on that day', () => {
    const timeline = buildTimeline({
      startDate: '2025-06-12',
      endDate: '2025-06-12',
      events: [
        anEvent({ title: 'Waterfall', startDate: '2025-06-12', position: 0 }),
        anEvent({ title: 'Via ferrata', startDate: '2025-06-12', position: 1 }),
      ],
    });

    expect(timeline.days).toHaveLength(1);
    expect(timeline.days[0].events.map((event) => event.title)).toEqual([
      'Waterfall',
      'Via ferrata',
    ]);
  });

  it('carries a stay across its nights without repeating the arrival', () => {
    const timeline = buildTimeline({
      startDate: '2025-06-12',
      endDate: '2025-06-15',
      events: [
        anEvent({
          kind: 'stay',
          title: 'Campsite',
          startDate: '2025-06-12',
          endDate: '2025-06-15',
        }),
        anEvent({ title: 'Waterfall', startDate: '2025-06-12' }),
        anEvent({ title: 'Via ferrata', startDate: '2025-06-13' }),
      ],
    });

    const [first, second, third, fourth] = timeline.days;

    expect(first.events.map((event) => event.title)).toEqual([
      'Campsite',
      'Waterfall',
    ]);
    expect(first.continuing).toHaveLength(0);

    expect(second.events.map((event) => event.title)).toEqual(['Via ferrata']);
    expect(second.continuing.map((event) => event.title)).toEqual(['Campsite']);

    expect(third.continuing).toHaveLength(1);
    // The morning you leave is still a day the stay covers.
    expect(fourth.continuing.map((event) => event.title)).toEqual(['Campsite']);
  });

  it('lets two stays overlap, because they do', () => {
    const timeline = buildTimeline({
      startDate: null,
      endDate: null,
      events: [
        anEvent({
          kind: 'stay',
          title: 'Campsite',
          startDate: '2025-06-12',
          endDate: '2025-06-14',
        }),
        anEvent({
          kind: 'stay',
          title: 'Refuge',
          startDate: '2025-06-13',
          endDate: '2025-06-15',
        }),
      ],
    });

    expect(timeline.days[1].continuing.map((event) => event.title)).toEqual([
      'Campsite',
    ]);
    expect(timeline.days[1].events.map((event) => event.title)).toEqual(['Refuge']);
  });

  it('refuses to render a range that could only be a typo', () => {
    const timeline = buildTimeline({
      startDate: '2025-06-12',
      endDate: '2125-06-12',
      events: [],
    });

    expect(timeline.truncated).toBe(true);
    expect(timeline.days).toHaveLength(MAX_TIMELINE_DAYS);
  });

  it('has nothing to draw for an empty trip', () => {
    expect(buildTimeline({ startDate: null, endDate: null, events: [] })).toEqual({
      days: [],
      truncated: false,
    });
  });
});

describe('packedLabel', () => {
  it('counts what is packed, and says nothing when there is nothing', () => {
    expect(packedLabel({ itemCount: 11, packedCount: 4 })).toBe('4 of 11 packed');
    expect(packedLabel({ itemCount: 0, packedCount: 0 })).toBeNull();
  });
});
