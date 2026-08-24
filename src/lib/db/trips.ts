import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { getDb } from './client';
import {
  activityDetail,
  entry,
  entryType,
  locationDetail,
  packingList,
  packingListItem,
  entryPhoto,
  packingListItemOption,
  packingListOption,
  trip,
  tripEvent,
  tripMember,
  tripPackingItem,
  tripPhoto,
  user,
} from './schema';
import {
  listFavourites,
  listOwned as listOwnedPackingLists,
} from './packing-lists';
import type { PackingListSummary } from './packing-lists';
import { releaseUploads } from '../media';
import { CAPTION_MAX_LENGTH, slugify, URL_MAX_LENGTH } from '../places-constants';
import {
  DESCRIPTION_MAX_LENGTH,
  EVENT_TITLE_MAX_LENGTH,
  ITEM_MAX_LENGTH,
  MAX_EVENTS,
  MAX_EVENT_NIGHTS,
  MAX_ITEMS,
  MAX_PHOTOS_PER_EVENT,
  MAX_PHOTOS_PER_TRIP,
  NOTE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  daysBetween,
  isEventKind,
  isIsoDate,
  isMemberRole,
} from '../trips-constants';
import type { EventKind, MemberRole, TripRole } from '../trips-constants';

// Defined in their own module so the browser can import them without Drizzle.
export {
  DESCRIPTION_MAX_LENGTH,
  EVENT_TITLE_MAX_LENGTH,
  ITEM_MAX_LENGTH,
  MAX_EVENTS,
  MAX_ITEMS,
  NOTE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from '../trips-constants';

/**
 * Access lives in `roleFor`, `canView` and `canEdit`, and no page, route or
 * template compares `user_id` itself — the same rule as Places, and what makes
 * a future change to sharing a change to three functions.
 */
export type Viewer = { id: string; role?: string | null } | null | undefined;

export type TripEventEntry = {
  id: string;
  slug: string;
  name: string;
  /** 'location' | 'activity' | 'both', from `entry.kind`. */
  kind: string;
  lat: number | null;
  lng: number | null;
  /** The type's emoji, location's preferred over the activity's. */
  icon: string | null;
  typeLabel: string | null;
};

export type TripPhotoSummary = {
  id: string;
  url: string;
  caption: string | null;
  width: number | null;
  height: number | null;
};

export type TripEventSummary = {
  id: string;
  kind: EventKind;
  /** What to render: the event's own title, or the entry's name. */
  title: string;
  /** The stored override, so an editor can show the field as it was saved. */
  ownTitle: string | null;
  note: string | null;
  startDate: string;
  /** Null for a single day. For a stay, the morning you leave. */
  endDate: string | null;
  position: number;
  entry: TripEventEntry | null;
  photos: TripPhotoSummary[];
};

export type TripPackingItemSummary = {
  id: string;
  text: string;
  position: number;
  packed: boolean;
  sourceListId: string | null;
  /** Null when the template has since been deleted, or was never one. */
  sourceListTitle: string | null;
};

export type TripMemberSummary = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  /** 'owner' for the row synthesised from `trip.user_id`. */
  role: TripRole;
  createdAt: Date;
};

export type TripSummary = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  ownerId: string;
  ownerName: string;
  /** How this viewer reaches the trip. Never null: an unreadable trip is not
   * returned at all. */
  role: TripRole;
  isOwn: boolean;
  canEdit: boolean;
  createdAt: Date;
  updatedAt: Date;
  eventCount: number;
  itemCount: number;
  packedCount: number;
  /** People other than the owner. */
  memberCount: number;
  /** The first of the trip's own photos, or null. */
  coverUrl: string | null;
};

export type TripDetail = TripSummary & {
  events: TripEventSummary[];
  packing: TripPackingItemSummary[];
  members: TripMemberSummary[];
  /** Photos of the trip itself. A timeline entry's own photos are on the
   * entry — see `TripEventSummary.photos`. */
  photos: TripPhotoSummary[];
};

export type TripPhotoInput = {
  url: string;
  caption?: string | null;
  width?: number | null;
  height?: number | null;
};

export type TripEventInput = {
  /**
   * The row this entry already is, when the editor is sending back one it was
   * given. Absent for a new entry. Preserved on save rather than replaced, so
   * anything hanging off the entry — its photos — survives an edit; see
   * `update`.
   */
  id?: string | null;
  kind: EventKind;
  entryId?: string | null;
  title?: string | null;
  note?: string | null;
  startDate: string;
  endDate?: string | null;
  photos?: TripPhotoInput[];
};

export type TripPackingInput = {
  /** Free-typed items, in the order they should appear. */
  items?: string[];
  /**
   * Packing lists to copy in whole. Their items are appended in list order,
   * options ignored — the shorthand for "everything on it".
   */
  listIds?: string[];
  /**
   * Lists to copy in with their options answered. An item tagged with no
   * option always comes across; a tagged one comes only if one of its options
   * is in `optionIds`, which is the same rule the packing list itself uses.
   */
  lists?: { id: string; optionIds?: string[] }[];
};

export type TripInput = {
  title: string;
  description?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  events?: TripEventInput[];
  /** Photos of the trip itself, replaced wholesale on save like the timeline. */
  photos?: TripPhotoInput[];
  /** Only honoured on create; afterwards packing is edited on its own routes,
   * because those rows carry tick state a wholesale replace would lose. */
  packing?: TripPackingInput;
};

type BatchStatement = Parameters<ReturnType<typeof getDb>['batch']>[0][number];

/**
 * Distinguishable from a genuine failure so callers can answer 400 rather than
 * 500, and so the message is safe to show a visitor — every one is written for
 * them to read.
 */
export class TripsValidationError extends Error {
  readonly name = 'TripsValidationError';
}

function invalid(message: string): never {
  throw new TripsValidationError(message);
}

/* ------------------------------------------------------------------ access */

/**
 * A trip is private. There is no public setting anywhere in the feature, so
 * the only ways in are owning it and being on it.
 */
export function roleFor(
  subject: { ownerId: string; memberRole?: string | null },
  viewer: Viewer,
): TripRole | null {
  if (!viewer?.id) return null;
  if (subject.ownerId === viewer.id) return 'owner';

  return isMemberRole(subject.memberRole) ? subject.memberRole : null;
}

export function canView(role: TripRole | null): boolean {
  return role !== null;
}

/**
 * Owners and editors write; viewers do not. Admin is not an exception: the
 * site's admin is not a member of other people's holidays.
 */
export function canEdit(role: TripRole | null): boolean {
  return role === 'owner' || role === 'editor';
}

/** Sharing, renaming and deleting the trip itself are the owner's alone. */
export function canManage(role: TripRole | null): boolean {
  return role === 'owner';
}

/* ------------------------------------------------------------------- reads */

const eventCount = sql<number>`(
  select count(*) from ${tripEvent} where ${tripEvent.tripId} = ${trip.id}
)`;

const itemCount = sql<number>`(
  select count(*) from ${tripPackingItem}
  where ${tripPackingItem.tripId} = ${trip.id}
)`;

const packedCount = sql<number>`(
  select count(*) from ${tripPackingItem}
  where ${tripPackingItem.tripId} = ${trip.id}
    and ${tripPackingItem.packed} = 1
)`;

const memberCount = sql<number>`(
  select count(*) from ${tripMember} where ${tripMember.tripId} = ${trip.id}
)`;

/**
 * The first of the trip's own photos, for the card on the index. A subquery
 * beside the counts rather than a join, so listing trips stays one round trip
 * and a trip with no photos still comes back.
 *
 * Deliberately only the gallery: a card showing a photo of one afternoon,
 * picked by whichever entry happened to sort first, would be a strange thing
 * to look at.
 */
const coverUrl = sql<string | null>`(
  select ${tripPhoto.url} from ${tripPhoto}
  where ${tripPhoto.tripId} = ${trip.id} and ${tripPhoto.eventId} is null
  order by ${tripPhoto.position} asc limit 1
)`;

/**
 * The viewer's membership, folded into the same query as the trip so an access
 * check is never a second round trip. Null for the owner, who has no row.
 */
function viewerRole(viewerId: string | undefined) {
  if (!viewerId) return sql<string | null>`null`;

  return sql<string | null>`(
    select ${tripMember.role} from ${tripMember}
    where ${tripMember.tripId} = ${trip.id}
      and ${tripMember.userId} = ${viewerId}
  )`;
}

function summarySelection(viewerId: string | undefined) {
  return {
    id: trip.id,
    slug: trip.slug,
    title: trip.title,
    description: trip.description,
    startDate: trip.startDate,
    endDate: trip.endDate,
    ownerId: trip.userId,
    ownerName: user.name,
    memberRole: viewerRole(viewerId),
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
    eventCount,
    itemCount,
    packedCount,
    memberCount,
    coverUrl,
  };
}

type SummaryRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  ownerId: string;
  ownerName: string;
  memberRole: string | null;
  createdAt: Date;
  updatedAt: Date;
  eventCount: number;
  itemCount: number;
  packedCount: number;
  memberCount: number;
  coverUrl: string | null;
};

/** Returns null when the viewer may not see the trip at all. */
function toSummary(row: SummaryRow, viewer: Viewer): TripSummary | null {
  const role = roleFor(row, viewer);
  if (!canView(role)) return null;

  const { memberRole: _memberRole, ...rest } = row;

  return {
    ...rest,
    role: role!,
    isOwn: role === 'owner',
    canEdit: canEdit(role),
    // D1 hands back counts as numbers already, but a subquery's type is only
    // as good as the annotation above it.
    eventCount: Number(row.eventCount),
    itemCount: Number(row.itemCount),
    packedCount: Number(row.packedCount),
    memberCount: Number(row.memberCount),
  };
}

function summaryQuery(viewerId: string | undefined) {
  return getDb()
    .select(summarySelection(viewerId))
    .from(trip)
    .innerJoin(user, eq(user.id, trip.userId));
}

/**
 * Newest first by when the trip happens, falling back to when it was written
 * down — a trip with no dates yet is being planned, and belongs at the top.
 */
function tripOrder() {
  return [desc(sql`coalesce(${trip.startDate}, '9999-12-31')`), desc(trip.createdAt)];
}

/** Trips the viewer owns, newest first. */
export async function listOwned(viewer: Viewer): Promise<TripSummary[]> {
  if (!viewer?.id) return [];

  const rows = await summaryQuery(viewer.id)
    .where(eq(trip.userId, viewer.id))
    .orderBy(...tripOrder());

  return rows
    .map((row) => toSummary(row as SummaryRow, viewer))
    .filter((summary): summary is TripSummary => summary !== null);
}

/** Trips somebody else has put the viewer on, whether to edit or only to read. */
export async function listShared(viewer: Viewer): Promise<TripSummary[]> {
  if (!viewer?.id) return [];

  const rows = await summaryQuery(viewer.id)
    .innerJoin(
      tripMember,
      and(eq(tripMember.tripId, trip.id), eq(tripMember.userId, viewer.id)),
    )
    .orderBy(...tripOrder());

  return rows
    .map((row) => toSummary(row as SummaryRow, viewer))
    .filter((summary): summary is TripSummary => summary !== null);
}

async function findSummary(
  where: ReturnType<typeof eq>,
  viewer: Viewer,
): Promise<TripSummary | null> {
  const [row] = await summaryQuery(viewer?.id).where(where).limit(1);
  if (!row) return null;

  // Missing and forbidden answer identically, so ids cannot be probed.
  return toSummary(row as SummaryRow, viewer);
}

export function getSummaryById(
  id: string,
  viewer: Viewer,
): Promise<TripSummary | null> {
  return findSummary(eq(trip.id, id), viewer);
}

export function getSummaryBySlug(
  slug: string,
  viewer: Viewer,
): Promise<TripSummary | null> {
  return findSummary(eq(trip.slug, slug), viewer);
}

const locationType = alias(entryType, 'trip_location_type');
const activityType = alias(entryType, 'trip_activity_type');

/**
 * Every photo on a trip, the gallery and the timeline's alike, grouped by what
 * they hang off. One query rather than one per entry: a trip with a photo on
 * each of thirty days would otherwise be thirty round trips to render a page.
 */
export async function photosFor(tripId: string): Promise<{
  gallery: TripPhotoSummary[];
  byEvent: Map<string, TripPhotoSummary[]>;
}> {
  const rows = await getDb()
    .select({
      id: tripPhoto.id,
      eventId: tripPhoto.eventId,
      url: tripPhoto.url,
      caption: tripPhoto.caption,
      width: tripPhoto.width,
      height: tripPhoto.height,
    })
    .from(tripPhoto)
    .where(eq(tripPhoto.tripId, tripId))
    .orderBy(asc(tripPhoto.position));

  const gallery: TripPhotoSummary[] = [];
  const byEvent = new Map<string, TripPhotoSummary[]>();

  for (const row of rows) {
    const photo = {
      id: row.id,
      url: row.url,
      caption: row.caption,
      width: row.width,
      height: row.height,
    };

    if (!row.eventId) {
      gallery.push(photo);
      continue;
    }

    const bucket = byEvent.get(row.eventId);
    if (bucket) bucket.push(photo);
    else byEvent.set(row.eventId, [photo]);
  }

  return { gallery, byEvent };
}

export async function eventsFor(tripId: string): Promise<TripEventSummary[]> {
  const photos = await photosFor(tripId);
  const rows = await getDb()
    .select({
      id: tripEvent.id,
      kind: tripEvent.kind,
      title: tripEvent.title,
      note: tripEvent.note,
      startDate: tripEvent.startDate,
      endDate: tripEvent.endDate,
      position: tripEvent.position,
      entryId: entry.id,
      entrySlug: entry.slug,
      entryName: entry.name,
      entryKind: entry.kind,
      lat: entry.lat,
      lng: entry.lng,
      locationIcon: locationType.icon,
      locationLabel: locationType.label,
      activityIcon: activityType.icon,
      activityLabel: activityType.label,
    })
    .from(tripEvent)
    .leftJoin(entry, eq(entry.id, tripEvent.entryId))
    .leftJoin(locationDetail, eq(locationDetail.entryId, entry.id))
    .leftJoin(locationType, eq(locationType.id, locationDetail.typeId))
    .leftJoin(activityDetail, eq(activityDetail.entryId, entry.id))
    .leftJoin(activityType, eq(activityType.id, activityDetail.typeId))
    .where(eq(tripEvent.tripId, tripId))
    .orderBy(asc(tripEvent.startDate), asc(tripEvent.position));

  return rows.map((row) => ({
    id: row.id,
    kind: (isEventKind(row.kind) ? row.kind : 'note') as EventKind,
    // An entry the event points at is the better name; the override wins when
    // there is one, which is how "second night at the same campsite" reads.
    title: row.title ?? row.entryName ?? 'Untitled',
    ownTitle: row.title,
    note: row.note,
    startDate: row.startDate,
    endDate: row.endDate,
    position: row.position,
    entry: row.entryId
      ? {
          id: row.entryId,
          slug: row.entrySlug!,
          name: row.entryName!,
          kind: row.entryKind!,
          lat: row.lat,
          lng: row.lng,
          icon: row.locationIcon ?? row.activityIcon ?? null,
          typeLabel: row.locationLabel ?? row.activityLabel ?? null,
        }
      : null,
    photos: photos.byEvent.get(row.id) ?? [],
  }));
}

export async function packingFor(
  tripId: string,
): Promise<TripPackingItemSummary[]> {
  const rows = await getDb()
    .select({
      id: tripPackingItem.id,
      text: tripPackingItem.text,
      position: tripPackingItem.position,
      packed: tripPackingItem.packed,
      sourceListId: tripPackingItem.sourceListId,
      sourceListTitle: packingList.title,
    })
    .from(tripPackingItem)
    .leftJoin(packingList, eq(packingList.id, tripPackingItem.sourceListId))
    .where(eq(tripPackingItem.tripId, tripId))
    .orderBy(asc(tripPackingItem.position));

  return rows.map((row) => ({ ...row, packed: Boolean(row.packed) }));
}

/**
 * Everyone on the trip, owner first. The owner is synthesised from
 * `trip.user_id` rather than stored, so the list is complete without a row
 * that could be deleted out from under them.
 */
export async function membersFor(
  tripId: string,
  ownerId: string,
): Promise<TripMemberSummary[]> {
  const db = getDb();

  const [owner, rows] = await Promise.all([
    db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
      })
      .from(user)
      .where(eq(user.id, ownerId))
      .limit(1),
    db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: tripMember.role,
        createdAt: tripMember.createdAt,
      })
      .from(tripMember)
      .innerJoin(user, eq(user.id, tripMember.userId))
      .where(eq(tripMember.tripId, tripId))
      .orderBy(asc(tripMember.createdAt)),
  ]);

  const members: TripMemberSummary[] = rows.map((row) => ({
    ...row,
    role: (isMemberRole(row.role) ? row.role : 'viewer') as TripRole,
  }));

  return owner[0]
    ? [{ ...owner[0], role: 'owner', createdAt: new Date(0) }, ...members]
    : members;
}

async function detailFor(summary: TripSummary): Promise<TripDetail> {
  const [events, packing, members, photos] = await Promise.all([
    eventsFor(summary.id),
    packingFor(summary.id),
    membersFor(summary.id, summary.ownerId),
    photosFor(summary.id),
  ]);

  return { ...summary, events, packing, members, photos: photos.gallery };
}

export async function getById(
  id: string,
  viewer: Viewer,
): Promise<TripDetail | null> {
  const summary = await getSummaryById(id, viewer);
  return summary ? detailFor(summary) : null;
}

export async function getBySlug(
  slug: string,
  viewer: Viewer,
): Promise<TripDetail | null> {
  const summary = await getSummaryBySlug(slug, viewer);
  return summary ? detailFor(summary) : null;
}

/* -------------------------------------------------------------- validation */

function trimmedOrNull(
  value: string | null | undefined,
  max: number,
  label: string,
): string | null {
  if (value === null || value === undefined) return null;

  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) invalid(`${label} is too long`);

  return trimmed;
}

function isoDateOrNull(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (!isIsoDate(value)) invalid(`${label} is not a valid date`);

  return value;
}

type NormalisedPhoto = {
  url: string;
  caption: string | null;
  width: number | null;
  height: number | null;
};

/**
 * Photos are validated exactly as a place's are — same ceilings on the link
 * and the caption, same insistence on a scheme — because they are the same
 * column holding the same two kinds of thing, an upload and a pasted link.
 */
function normalisePhotos(
  input: TripPhotoInput[] | undefined,
  limit: number,
  tooMany: string,
): NormalisedPhoto[] {
  const photos = (input ?? [])
    .map((photo) => ({
      url: photo.url?.trim() ?? '',
      caption: trimmedOrNull(photo.caption, CAPTION_MAX_LENGTH, 'A caption'),
      width: positiveIntOrNull(photo.width),
      height: positiveIntOrNull(photo.height),
    }))
    // A blank row is somebody who added one and changed their mind, not an
    // error worth refusing the save over.
    .filter((photo) => photo.url.length > 0);

  if (photos.length > limit) invalid(tooMany);

  for (const photo of photos) {
    if (photo.url.length > URL_MAX_LENGTH) invalid('That photo link is too long');
    if (!/^https?:\/\//i.test(photo.url)) {
      invalid('Photo links must start with http:// or https://');
    }
  }

  return photos;
}

/** Half a pair reserves the wrong box, so a size is both numbers or neither. */
function positiveIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);

  return rounded > 0 ? rounded : null;
}

type NormalisedEvent = {
  id: string | null;
  kind: EventKind;
  entryId: string | null;
  title: string | null;
  note: string | null;
  startDate: string;
  endDate: string | null;
  photos: NormalisedPhoto[];
};

function normaliseEvents(input: TripEventInput[] | undefined): NormalisedEvent[] {
  const events = input ?? [];
  if (events.length > MAX_EVENTS) {
    invalid(`A trip cannot have more than ${MAX_EVENTS} timeline entries`);
  }

  return events.map((event) => {
    if (!isEventKind(event.kind)) invalid('Unknown timeline entry type');
    if (!isIsoDate(event.startDate)) invalid('Every timeline entry needs a date');

    const endDate = isoDateOrNull(event.endDate, 'The end date');
    if (endDate) {
      const nights = daysBetween(event.startDate, endDate);
      if (nights < 0) invalid('A timeline entry cannot end before it starts');
      if (nights > MAX_EVENT_NIGHTS) {
        invalid(`A single timeline entry cannot span more than ${MAX_EVENT_NIGHTS} nights`);
      }
    }

    const title = trimmedOrNull(event.title, EVENT_TITLE_MAX_LENGTH, 'A title');
    const entryId = event.entryId?.trim() || null;

    // A row that names nothing and points at nothing is a blank line in the
    // editor, but it reached here as a saved entry, so say so plainly.
    if (!title && !entryId) {
      invalid('Every timeline entry needs a place or a title');
    }

    return {
      id: event.id?.trim() || null,
      kind: event.kind,
      entryId,
      title,
      note: trimmedOrNull(event.note, NOTE_MAX_LENGTH, 'A note'),
      startDate: event.startDate,
      // A stay that ends the day it starts is a day, not a night.
      endDate: endDate && daysBetween(event.startDate, endDate) > 0 ? endDate : null,
      photos: normalisePhotos(
        event.photos,
        MAX_PHOTOS_PER_EVENT,
        `At most ${MAX_PHOTOS_PER_EVENT} photos on one timeline entry`,
      ),
    };
  });
}

type NormalisedInput = {
  title: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  events: NormalisedEvent[];
  photos: NormalisedPhoto[];
};

export function normaliseInput(input: TripInput): NormalisedInput {
  const title = input.title?.trim() ?? '';
  if (!title) invalid('A trip needs a title');
  if (title.length > TITLE_MAX_LENGTH) invalid('The title is too long');

  const startDate = isoDateOrNull(input.startDate, 'The start date');
  const endDate = isoDateOrNull(input.endDate, 'The end date');

  if (startDate && endDate && daysBetween(startDate, endDate) < 0) {
    invalid('The trip cannot end before it starts');
  }

  const events = normaliseEvents(input.events);
  const photos = normalisePhotos(
    input.photos,
    MAX_PHOTOS_PER_TRIP,
    `A trip cannot have more than ${MAX_PHOTOS_PER_TRIP} photos`,
  );

  // Counted together, because the ceiling is about what one trip costs in
  // storage and the gallery and the timeline spend from the same purse.
  const total = photos.length + events.reduce((sum, e) => sum + e.photos.length, 0);
  if (total > MAX_PHOTOS_PER_TRIP) {
    invalid(`A trip cannot have more than ${MAX_PHOTOS_PER_TRIP} photos`);
  }

  return {
    title,
    description: trimmedOrNull(
      input.description,
      DESCRIPTION_MAX_LENGTH,
      'The description',
    ),
    startDate,
    endDate,
    events,
    photos,
  };
}

/**
 * Refuses an event pointing at an entry the editor cannot see, which is both
 * the access rule and a guard against a stale id from a deleted place.
 *
 * Matches `places.canView`: public entries, plus the viewer's own.
 */
async function assertEntries(events: NormalisedEvent[], viewer: Viewer) {
  const ids = [...new Set(events.map((event) => event.entryId).filter(Boolean))] as string[];
  if (ids.length === 0) return;

  const visible = viewer?.id
    ? or(eq(entry.visibility, 'public'), eq(entry.userId, viewer.id))
    : eq(entry.visibility, 'public');

  const found = await getDb()
    .select({ id: entry.id })
    .from(entry)
    .where(and(inArray(entry.id, ids), visible));

  if (found.length !== ids.length) {
    invalid('A timeline entry points at a place that no longer exists');
  }
}

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);

  const existing = await getDb()
    .select({ slug: trip.slug })
    .from(trip)
    .where(or(eq(trip.slug, base), sql`${trip.slug} like ${`${base}-%`}`));
  const taken = new Set(existing.map((row) => row.slug));

  if (!taken.has(base)) return base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }

  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

/* ------------------------------------------------------------------ writes */

/**
 * D1 caps a statement at 100 bound variables, and a multi-row insert binds one
 * per column per row — the same ceiling and the same reasoning as
 * `db/packing-lists.ts`.
 *
 * The size is derived from the width rather than written down, because a
 * hand-picked number silently goes over the cap the next time a column is
 * added to the table, and only for inserts long enough to reach a second row's
 * worth of overflow.
 */
const MAX_BOUND_VARIABLES = 100;

const rowsPerInsert = (columns: number) =>
  Math.max(1, Math.floor(MAX_BOUND_VARIABLES / columns));

// id, tripId, entryId, title, note, kind, startDate, endDate, position.
const EVENTS_PER_INSERT = rowsPerInsert(9);
// id, tripId, text, sourceListId, position, packed.
const ITEMS_PER_INSERT = rowsPerInsert(6);

/** Same cap, read side: an `in (...)` binds one variable per id. */
const IDS_PER_QUERY = 90;

// id, tripId, eventId, url, caption, position, width, height.
const PHOTOS_PER_INSERT = rowsPerInsert(8);

function chunked<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));

  return chunks;
}

/**
 * Rows for the timeline, keyed by the ids the caller decided on.
 *
 * Upserted rather than inserted, because `update` reuses the id of an entry
 * that was already there — see the note on preserving them. On create nothing
 * conflicts and this is a plain insert.
 */
function eventStatements(
  tripId: string,
  events: (NormalisedEvent & { rowId: string })[],
) {
  const db = getDb();

  return chunked(
    events.map((event, index) => ({
      id: event.rowId,
      tripId,
      entryId: event.entryId,
      title: event.title,
      note: event.note,
      kind: event.kind,
      startDate: event.startDate,
      endDate: event.endDate,
      // The order the editor sent them in, which is the order within a day.
      position: index,
    })),
    EVENTS_PER_INSERT,
  ).map((chunk) =>
    db
      .insert(tripEvent)
      .values(chunk)
      .onConflictDoUpdate({
        target: tripEvent.id,
        set: {
          entryId: sql`excluded.entry_id`,
          title: sql`excluded.title`,
          note: sql`excluded.note`,
          kind: sql`excluded.kind`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          position: sql`excluded.position`,
        },
      }),
  );
}

/**
 * Every photo the save is storing: the trip's own gallery first, then each
 * timeline entry's, pointed at the row id that entry ended up with.
 *
 * `position` is global rather than per event, which costs nothing — the reads
 * group by `event_id` anyway — and keeps one counter instead of two.
 */
function photoStatements(
  tripId: string,
  gallery: NormalisedPhoto[],
  events: (NormalisedEvent & { rowId: string })[],
) {
  const db = getDb();
  const rows = [
    ...gallery.map((photo) => ({ photo, eventId: null as string | null })),
    ...events.flatMap((event) =>
      event.photos.map((photo) => ({ photo, eventId: event.rowId })),
    ),
  ].map((row, index) => ({
    id: crypto.randomUUID(),
    tripId,
    eventId: row.eventId,
    url: row.photo.url,
    caption: row.photo.caption,
    position: index,
    width: row.photo.width,
    height: row.photo.height,
  }));

  return chunked(rows, PHOTOS_PER_INSERT).map((chunk) =>
    db.insert(tripPhoto).values(chunk),
  );
}

/** The URLs a trip's photos point at, for deciding what to release. */
function photoUrlsOf(tripId: string): Promise<string[]> {
  return getDb()
    .select({ url: tripPhoto.url })
    .from(tripPhoto)
    .where(eq(tripPhoto.tripId, tripId))
    .then((rows) => rows.map((row) => row.url));
}

/**
 * Which of these URLs something still points at, asked *after* the rows have
 * gone so the answer counts only survivors.
 *
 * Both tables are asked, because the same upload can sit on a trip and on a
 * place — the obvious thing to do with a photo of a waterfall is to put it on
 * the waterfall too — and releasing it when the trip drops it would quietly
 * break the place.
 */
async function referencedUrls(urls: string[]): Promise<Set<string>> {
  if (urls.length === 0) return new Set();

  const db = getDb();
  const found = new Set<string>();

  for (const chunk of chunked(urls, IDS_PER_QUERY)) {
    const [onTrips, onPlaces] = await Promise.all([
      db
        .select({ url: tripPhoto.url })
        .from(tripPhoto)
        .where(inArray(tripPhoto.url, chunk)),
      db
        .select({ url: entryPhoto.url })
        .from(entryPhoto)
        .where(inArray(entryPhoto.url, chunk)),
    ]);

    for (const row of [...onTrips, ...onPlaces]) found.add(row.url);
  }

  return found;
}

/**
 * Decides which rows an edit keeps and which are new.
 *
 * An id is honoured only if it is already an entry of *this* trip. Anything
 * else — an id from another trip, one that has been deleted, the same id twice
 * — becomes a new row instead of being trusted, because the upsert that
 * follows would otherwise move somebody else's timeline entry onto this trip.
 */
function assignEventIds(
  events: NormalisedEvent[],
  known: Set<string>,
): (NormalisedEvent & { rowId: string })[] {
  const used = new Set<string>();

  return events.map((event) => {
    const reusable = event.id && known.has(event.id) && !used.has(event.id);
    const rowId = reusable ? event.id! : crypto.randomUUID();
    used.add(rowId);

    return { ...event, rowId };
  });
}

function packingStatements(
  tripId: string,
  rows: { text: string; sourceListId: string | null }[],
  startPosition: number,
) {
  const db = getDb();

  return chunked(
    rows.map((row, index) => ({
      id: crypto.randomUUID(),
      tripId,
      text: row.text,
      sourceListId: row.sourceListId,
      position: startPosition + index,
      packed: false,
    })),
    ITEMS_PER_INSERT,
  ).map((chunk) => db.insert(tripPackingItem).values(chunk));
}

async function runBatch(statements: BatchStatement[]) {
  if (statements.length === 0) return;

  // Always through `batch`, even for one statement: a Drizzle builder is only
  // thenable, so awaiting the array element directly does not type as a
  // promise, and D1 charges nothing for a batch of one.
  await getDb().batch(statements as [BatchStatement, ...BatchStatement[]]);
}

/**
 * The rows a packing import contributes: free-typed items first, then the
 * chosen lists in the order they were picked.
 *
 * Templates are copied, never referenced — see `trip_packing_item`. Only lists
 * the viewer may read are copied, and one they cannot see is refused rather
 * than silently skipped, so a mistyped id is not a half-imported list.
 *
 * A list's options are answered at import time. `listIds` takes everything;
 * `lists` gives an explicit set of chosen options per list, and an untagged
 * item still comes across either way — the "always packed" rule of the list
 * editor, applied once and then baked in, because the trip owns its copy
 * afterwards and the toggles have nothing left to switch.
 */
async function packingRows(
  input: TripPackingInput | undefined,
  viewer: Viewer,
): Promise<{ text: string; sourceListId: string | null }[]> {
  const rows: { text: string; sourceListId: string | null }[] = [];

  for (const raw of input?.items ?? []) {
    const text = raw.trim();
    if (!text) continue;
    if (text.length > ITEM_MAX_LENGTH) invalid('A packing item is too long');

    rows.push({ text, sourceListId: null });
  }

  // Both spellings collapse to one shape: a null choice means "no filtering",
  // which is what a bare id has always meant.
  const chosen = new Map<string, Set<string> | null>();
  for (const id of input?.listIds ?? []) {
    if (id) chosen.set(id, null);
  }
  for (const entry of input?.lists ?? []) {
    if (!entry?.id) continue;
    // A list named both ways keeps the wider of the two answers.
    if (chosen.get(entry.id) === null && chosen.has(entry.id)) continue;
    chosen.set(entry.id, entry.optionIds ? new Set(entry.optionIds) : null);
  }

  const listIds = [...chosen.keys()];
  if (listIds.length > 0) {
    const db = getDb();
    const lists = await db
      .select({ id: packingList.id })
      .from(packingList)
      .where(
        and(
          inArray(packingList.id, listIds),
          viewer?.id
            ? or(eq(packingList.isPublic, true), eq(packingList.userId, viewer.id))
            : eq(packingList.isPublic, true),
        ),
      );

    if (lists.length !== listIds.length) {
      invalid('One of those packing lists is not available');
    }

    const [items, taggings] = await Promise.all([
      db
        .select({
          id: packingListItem.id,
          listId: packingListItem.listId,
          text: packingListItem.text,
          position: packingListItem.position,
        })
        .from(packingListItem)
        .where(inArray(packingListItem.listId, listIds)),
      db
        .select({
          itemId: packingListItemOption.itemId,
          optionId: packingListItemOption.optionId,
        })
        .from(packingListItemOption)
        .innerJoin(
          packingListItem,
          eq(packingListItem.id, packingListItemOption.itemId),
        )
        .where(inArray(packingListItem.listId, listIds)),
    ]);

    const optionsOf = new Map<string, string[]>();
    for (const tag of taggings) {
      const bucket = optionsOf.get(tag.itemId);
      if (bucket) bucket.push(tag.optionId);
      else optionsOf.set(tag.itemId, [tag.optionId]);
    }

    // Grouped rather than ordered in SQL, so the lists come out in the order
    // they were chosen instead of whatever their ids sort to.
    const byList = new Map<string, typeof items>();
    for (const item of items) {
      const bucket = byList.get(item.listId);
      if (bucket) bucket.push(item);
      else byList.set(item.listId, [item]);
    }

    for (const [listId, wanted] of chosen) {
      const bucket = (byList.get(listId) ?? []).sort(
        (left, right) => left.position - right.position,
      );

      for (const item of bucket) {
        const tags = optionsOf.get(item.id);
        // Untagged is unconditional; tagged needs one of its options chosen.
        const include =
          wanted === null ||
          tags === undefined ||
          tags.some((optionId) => wanted.has(optionId));

        if (include) rows.push({ text: item.text, sourceListId: listId });
      }
    }
  }

  if (rows.length > MAX_ITEMS) {
    invalid(`A trip cannot have more than ${MAX_ITEMS} packing items`);
  }

  return rows;
}

export async function create(
  viewer: Viewer,
  input: TripInput,
): Promise<{ id: string; slug: string }> {
  if (!viewer?.id) invalid('Sign in to add a trip');

  const normalised = normaliseInput(input);
  await assertEntries(normalised.events, viewer);
  const packing = await packingRows(input.packing, viewer);

  const id = crypto.randomUUID();
  const slug = await uniqueSlug(normalised.title);
  const db = getDb();

  const insertTrip = db.insert(trip).values({
    id,
    slug,
    userId: viewer.id,
    title: normalised.title,
    description: normalised.description,
    startDate: normalised.startDate,
    endDate: normalised.endDate,
  });

  // D1 has no interactive transactions; `batch` is the atomic equivalent.
  const eventRows = assignEventIds(normalised.events, new Set());

  await runBatch([
    insertTrip,
    ...eventStatements(id, eventRows),
    ...packingStatements(id, packing, 0),
    ...photoStatements(id, normalised.photos, eventRows),
  ] as BatchStatement[]);

  return { id, slug };
}

/**
 * Replaces the trip's details and its whole timeline, matching an editor that
 * submits both together. Packing is deliberately untouched: those rows carry
 * tick state, and are edited through `addPackingItems` and friends.
 *
 * Returns false when the trip is missing or the viewer may not edit it, which
 * are indistinguishable from outside. The slug is not recomputed.
 */
export async function update(
  id: string,
  viewer: Viewer,
  input: TripInput,
): Promise<boolean> {
  const role = await roleOf(id, viewer);
  if (!canEdit(role)) return false;

  const normalised = normaliseInput(input);
  await assertEntries(normalised.events, viewer);

  const db = getDb();

  /*
   * The timeline is replaced on every save, but the rows are not.
   *
   * Deleting them all and re-inserting was simpler and was fine while an event
   * was only its own columns. It stopped being fine the moment photos hung off
   * one: a new id every save would orphan every photo on the trip each time
   * the title was corrected. So an entry the editor sends back with its id
   * keeps that id, entries without one are new, and whatever is no longer
   * mentioned is deleted — which takes its photos with it, correctly.
   */
  const existing = await db
    .select({ id: tripEvent.id })
    .from(tripEvent)
    .where(eq(tripEvent.tripId, id));

  const rows = assignEventIds(
    normalised.events,
    new Set(existing.map((row) => row.id)),
  );

  const kept = new Set(rows.map((row) => row.rowId));
  const dropped = existing.map((row) => row.id).filter((rowId) => !kept.has(rowId));

  // Deleted by id rather than "everything not in this list": the ids are
  // already here, and `not in (…)` would bind one variable per kept row.
  const deletions = chunked(dropped, IDS_PER_QUERY).map((chunk) =>
    db.delete(tripEvent).where(inArray(tripEvent.id, chunk)),
  );

  // Read before the batch replaces them, so what the save drops can be
  // released afterwards.
  const before = await photoUrlsOf(id);

  await runBatch([
    db
      .update(trip)
      .set({
        title: normalised.title,
        description: normalised.description,
        startDate: normalised.startDate,
        endDate: normalised.endDate,
        updatedAt: new Date(),
      })
      .where(eq(trip.id, id)),
    ...deletions,
    ...eventStatements(id, rows),
    // Photos are replaced wholesale like the timeline: they carry no state of
    // their own, unlike a packing item's tick, so there is nothing to lose.
    db.delete(tripPhoto).where(eq(tripPhoto.tripId, id)),
    ...photoStatements(id, normalised.photos, rows),
  ] as BatchStatement[]);

  const keptUrls = new Set([
    ...normalised.photos.map((photo) => photo.url),
    ...rows.flatMap((row) => row.photos.map((photo) => photo.url)),
  ]);

  await releaseUploads(
    before.filter((url) => !keptUrls.has(url)),
    referencedUrls,
  );

  return true;
}

/** Only the owner may delete a trip: an editor came along, they do not own it. */
export async function remove(id: string, viewer: Viewer): Promise<boolean> {
  if (!viewer?.id) return false;

  const photos = await photoUrlsOf(id);

  const result = await getDb()
    .delete(trip)
    .where(and(eq(trip.id, id), eq(trip.userId, viewer.id)))
    .returning({ id: trip.id });

  if (result.length === 0) return false;

  // The rows went with the trip, by cascade. Their objects have to be asked to
  // go, and only after the delete actually happened — a refused delete must
  // not take the photos of a trip that is still there.
  await releaseUploads(photos, referencedUrls);

  return true;
}

/**
 * The viewer's role on one trip, in a single query. Every write below starts
 * here rather than re-reading the whole trip.
 */
export async function roleOf(
  tripId: string,
  viewer: Viewer,
): Promise<TripRole | null> {
  if (!viewer?.id) return null;

  const [row] = await getDb()
    .select({ ownerId: trip.userId, memberRole: viewerRole(viewer.id) })
    .from(trip)
    .where(eq(trip.id, tripId))
    .limit(1);

  return row ? roleFor(row as { ownerId: string; memberRole: string | null }, viewer) : null;
}

/* ----------------------------------------------------------------- packing */

/**
 * Appends to the trip's list — typed items, imported lists, or both. Returns
 * the list as it now stands, so a client can repaint without a second read.
 */
export async function addPackingItems(
  tripId: string,
  viewer: Viewer,
  input: TripPackingInput,
): Promise<TripPackingItemSummary[] | null> {
  const role = await roleOf(tripId, viewer);
  if (!canEdit(role)) return null;

  const rows = await packingRows(input, viewer);
  if (rows.length === 0) return packingFor(tripId);

  const [{ existing = 0, next = 0 } = {}] = await getDb()
    .select({
      existing: sql<number>`count(*)`,
      // Appending after the highest position, not after the count: a delete
      // leaves a gap, and reusing a position would tie the sort.
      next: sql<number>`coalesce(max(${tripPackingItem.position}), -1) + 1`,
    })
    .from(tripPackingItem)
    .where(eq(tripPackingItem.tripId, tripId));

  if (Number(existing) + rows.length > MAX_ITEMS) {
    invalid(`A trip cannot have more than ${MAX_ITEMS} packing items`);
  }

  await runBatch(packingStatements(tripId, rows, Number(next)) as BatchStatement[]);

  return packingFor(tripId);
}

/** Ticking off is the one write a trip gets while it is happening. */
export async function setPacked(
  tripId: string,
  itemId: string,
  viewer: Viewer,
  packed: boolean,
): Promise<boolean> {
  const role = await roleOf(tripId, viewer);
  if (!canEdit(role)) return false;

  const result = await getDb()
    .update(tripPackingItem)
    .set({ packed })
    .where(and(eq(tripPackingItem.id, itemId), eq(tripPackingItem.tripId, tripId)))
    .returning({ id: tripPackingItem.id });

  return result.length > 0;
}

export async function removePackingItem(
  tripId: string,
  itemId: string,
  viewer: Viewer,
): Promise<boolean> {
  const role = await roleOf(tripId, viewer);
  if (!canEdit(role)) return false;

  const result = await getDb()
    .delete(tripPackingItem)
    .where(and(eq(tripPackingItem.id, itemId), eq(tripPackingItem.tripId, tripId)))
    .returning({ id: tripPackingItem.id });

  return result.length > 0;
}

/* ----------------------------------------------------------------- sharing */

/**
 * Adds somebody by the email they signed in with, since that is the only
 * handle one person has for another here. Only the owner may share.
 *
 * Re-adding somebody changes their role rather than failing, which is how a
 * viewer is promoted to an editor.
 */
export async function addMember(
  tripId: string,
  viewer: Viewer,
  email: string,
  role: MemberRole,
): Promise<TripMemberSummary[] | null> {
  const viewerRoleOnTrip = await roleOf(tripId, viewer);
  if (!canManage(viewerRoleOnTrip)) return null;
  if (!isMemberRole(role)) invalid('Unknown role');

  const address = email.trim().toLowerCase();
  if (!address) invalid('An email address is needed');

  const db = getDb();
  const [invitee] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(sql`lower(${user.email})`, address))
    .limit(1);

  // Deliberately explicit: the owner is choosing a person, and "nothing
  // happened" would read as a bug. Nobody but the owner can reach this, so it
  // tells them nothing about accounts they could not already guess at.
  if (!invitee) invalid('No account here uses that email address');
  if (invitee.id === viewer!.id) invalid('You already own this trip');

  await db
    .insert(tripMember)
    .values({ tripId, userId: invitee.id, role, invitedBy: viewer!.id })
    .onConflictDoUpdate({
      target: [tripMember.tripId, tripMember.userId],
      set: { role },
    });

  return membersFor(tripId, viewer!.id);
}

/**
 * Removing yourself is allowed without being the owner: leaving a trip you
 * were added to needs no permission.
 */
export async function removeMember(
  tripId: string,
  viewer: Viewer,
  userId: string,
): Promise<TripMemberSummary[] | null> {
  if (!viewer?.id) return null;

  const [row] = await getDb()
    .select({ ownerId: trip.userId })
    .from(trip)
    .where(eq(trip.id, tripId))
    .limit(1);

  if (!row) return null;
  if (row.ownerId !== viewer.id && userId !== viewer.id) return null;
  if (userId === row.ownerId) invalid('The owner cannot be removed from a trip');

  await getDb()
    .delete(tripMember)
    .where(and(eq(tripMember.tripId, tripId), eq(tripMember.userId, userId)));

  // Somebody who just removed themselves cannot read the trip any more, so
  // there is nothing honest to hand back.
  return row.ownerId === viewer.id ? membersFor(tripId, row.ownerId) : [];
}

/**
 * The packing lists a trip can be built from: the viewer's own, plus the public
 * ones they have saved. Both pages that offer an import ask for this, so the
 * choice is the same in the editor and on the trip itself.
 */
/**
 * A list offered for import, with its options so they can be answered before
 * the copy is made. `itemCount` counts everything on the list, options aside,
 * which is why the picker shows the options rather than a total.
 */
export type ImportableList = PackingListSummary & {
  options: { id: string; label: string; defaultOn: boolean }[];
};

export async function importableLists(viewer: Viewer): Promise<ImportableList[]> {
  if (!viewer?.id) return [];

  const [own, favourites] = await Promise.all([
    listOwnedPackingLists(viewer.id),
    listFavourites(viewer.id),
  ]);

  // A list can be both owned and favourited, and should be offered once.
  const seen = new Set(own.map((list) => list.id));
  const lists = [...own, ...favourites.filter((list) => !seen.has(list.id))];
  if (lists.length === 0) return [];

  const ids = lists.map((list) => list.id);
  const db = getDb();
  const batches = await Promise.all(
    chunked(ids, IDS_PER_QUERY).map((chunk) =>
      db
        .select({
          listId: packingListOption.listId,
          id: packingListOption.id,
          label: packingListOption.label,
          defaultOn: packingListOption.defaultOn,
        })
        .from(packingListOption)
        .where(inArray(packingListOption.listId, chunk))
        .orderBy(asc(packingListOption.position)),
    ),
  );

  const byList = new Map<string, ImportableList['options']>();
  for (const row of batches.flat()) {
    const option = { id: row.id, label: row.label, defaultOn: row.defaultOn };
    const bucket = byList.get(row.listId);
    if (bucket) bucket.push(option);
    else byList.set(row.listId, [option]);
  }

  return lists.map((list) => ({ ...list, options: byList.get(list.id) ?? [] }));
}
