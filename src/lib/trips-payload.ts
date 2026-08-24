/**
 * Turns an untrusted JSON body into a `TripInput`, or into a message to show
 * the sender. Shape only: what a trip may *contain* is `db/trips.ts`'s job, so
 * the same rules apply however the input arrives.
 */

import type {
  TripEventInput,
  TripInput,
  TripPackingInput,
  TripPhotoInput,
} from './db/trips';
import { MAX_EVENTS, MAX_ITEMS, isEventKind } from './trips-constants';

type Parsed = { input: TripInput } | { message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Distinguishes "not sent" from "sent as empty", which mean different things. */
function optionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;

  return typeof value === 'string' ? value : undefined;
}

/**
 * Photos are lenient about the numbers and strict about the link: a width that
 * arrives as a string is simply not a measurement, which the row survives
 * without, while a URL is the whole point of the row.
 */
function parsePhotos(value: unknown): TripPhotoInput[] | string {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return 'Photos must be a list';

  const photos: TripPhotoInput[] = [];

  for (const raw of value) {
    if (!isObject(raw)) return 'Each photo must be an object';
    if (typeof raw.url !== 'string') return 'Each photo needs a link';

    const caption = optionalString(raw.caption);
    photos.push({
      url: raw.url,
      ...(caption !== undefined ? { caption } : {}),
      width: typeof raw.width === 'number' ? raw.width : null,
      height: typeof raw.height === 'number' ? raw.height : null,
    });
  }

  return photos;
}

function parseEvents(value: unknown): TripEventInput[] | string {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return 'Timeline must be a list';
  if (value.length > MAX_EVENTS) return `A trip cannot have more than ${MAX_EVENTS} timeline entries`;

  const events: TripEventInput[] = [];

  for (const raw of value) {
    if (!isObject(raw)) return 'Each timeline entry must be an object';
    if (!isEventKind(raw.kind)) return 'Unknown timeline entry type';
    if (typeof raw.startDate !== 'string') return 'Every timeline entry needs a date';

    const id = optionalString(raw.id);
    const entryId = optionalString(raw.entryId);
    const title = optionalString(raw.title);
    const note = optionalString(raw.note);
    const endDate = optionalString(raw.endDate);

    const photos = parsePhotos(raw.photos);
    if (typeof photos === 'string') return photos;

    events.push({
      photos,
      kind: raw.kind,
      startDate: raw.startDate,
      ...(id !== undefined ? { id } : {}),
      ...(endDate !== undefined ? { endDate } : {}),
      ...(entryId !== undefined ? { entryId } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(note !== undefined ? { note } : {}),
    });
  }

  return events;
}

export function parsePackingBody(value: unknown): TripPackingInput | string {
  if (value === undefined || value === null) return {};
  if (!isObject(value)) return 'Packing must be an object';

  const items: string[] = [];
  if (value.items !== undefined && value.items !== null) {
    if (!Array.isArray(value.items)) return 'Packing items must be a list';
    if (value.items.length > MAX_ITEMS) {
      return `A trip cannot have more than ${MAX_ITEMS} packing items`;
    }

    for (const item of value.items) {
      // An object with a `text` is what the packing list editor sends, and a
      // bare string is what everything else does. Both are meant.
      const text = typeof item === 'string' ? item : isObject(item) ? item.text : null;
      if (typeof text !== 'string') return 'Each packing item must be text';

      items.push(text);
    }
  }

  const listIds: string[] = [];
  if (value.listIds !== undefined && value.listIds !== null) {
    if (!Array.isArray(value.listIds)) return 'Packing lists must be a list of ids';

    for (const id of value.listIds) {
      if (typeof id !== 'string') return 'Each packing list id must be text';
      listIds.push(id);
    }
  }

  // The longer spelling, which answers each list's options. Omitting
  // `optionIds` is not the same as sending none: absent means "take
  // everything", empty means "only the items that are always packed".
  const lists: { id: string; optionIds?: string[] }[] = [];
  if (value.lists !== undefined && value.lists !== null) {
    if (!Array.isArray(value.lists)) return 'Packing lists must be a list';

    for (const entry of value.lists) {
      if (!isObject(entry)) return 'Each packing list must be an object';
      if (typeof entry.id !== 'string') return 'Each packing list id must be text';

      if (entry.optionIds === undefined || entry.optionIds === null) {
        lists.push({ id: entry.id });
        continue;
      }

      if (!Array.isArray(entry.optionIds)) return 'Packing options must be a list of ids';
      for (const optionId of entry.optionIds) {
        if (typeof optionId !== 'string') return 'Each packing option id must be text';
      }

      lists.push({ id: entry.id, optionIds: entry.optionIds as string[] });
    }
  }

  return { items, listIds, lists };
}

export function parseTripBody(body: Record<string, unknown>): Parsed {
  if (typeof body.title !== 'string') return { message: 'A trip needs a title' };

  const events = parseEvents(body.events);
  if (typeof events === 'string') return { message: events };

  const packing = parsePackingBody(body.packing);
  if (typeof packing === 'string') return { message: packing };

  const photos = parsePhotos(body.photos);
  if (typeof photos === 'string') return { message: photos };

  return {
    input: {
      title: body.title,
      description: optionalString(body.description),
      startDate: optionalString(body.startDate),
      endDate: optionalString(body.endDate),
      events,
      packing,
      photos,
    },
  };
}
