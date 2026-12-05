/**
 * The vocabulary and limits of the places feature, in a module the browser can
 * import without pulling in Drizzle and the D1 binding — the same reason
 * `packing-list-limits.ts` exists.
 */

export const NAME_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 4000;
export const ACCESS_MAX_LENGTH = 500;
export const NOTE_MAX_LENGTH = 500;
export const CAPTION_MAX_LENGTH = 200;
export const URL_MAX_LENGTH = 2000;
/**
 * How many photos an entry may carry, by what it is.
 *
 * A place is a place: twenty pictures of a lake is already more than anyone
 * scrolls. A route is a sequence, and the pictures *are* the description —
 * the col, the crux, the hut at the end — so an activity gets more room. A
 * hybrid is both, and takes the larger of the two rather than the stricter:
 * "swimming in Lake Banyoles" is an outing with a walk in it, and refusing its
 * photos because it is also a place would be the wrong half winning.
 *
 * These are anti-abuse limits as much as editorial ones. Every entry belongs
 * to someone, and every photo costs storage the site pays for, so the ceiling
 * is stated rather than left to good manners.
 */
export const MAX_PHOTOS_LOCATION = 20;
export const MAX_PHOTOS_ACTIVITY = 50;

export function maxPhotosFor(kind: Kind): number {
  return kind === 'location' ? MAX_PHOTOS_LOCATION : MAX_PHOTOS_ACTIVITY;
}

/** The most any one person may keep in the bucket, across every entry they
 * have. Generous at the size the resize produces — roughly 300 KB a photo, so
 * several hundred of them — and low enough that one account cannot quietly
 * become the site's hosting bill. */
export const MAX_UPLOAD_BYTES_PER_USER = 100 * 1024 * 1024;

/** How that reads in a message, since bytes mean nothing to a person. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${bytes} bytes`;
}

/**
 * Free-form extras: "cable length", "via ferrata grade", "wetsuit". Deliberately
 * unconstrained in vocabulary — that is the point of them — but bounded in size,
 * because they arrive from a form, are stored as JSON in one column and are
 * rendered back out on the detail page.
 */
export const ATTRIBUTE_KEY_MAX_LENGTH = 40;
export const ATTRIBUTE_VALUE_MAX_LENGTH = 200;
export const MAX_ATTRIBUTES = 20;

export const TAG_MAX_LENGTH = 40;
export const MAX_TAGS = 15;

/**
 * What makes two tags the same tag: case, accents, spacing and punctuation
 * are ignored, so "Natural park" and "natural-Park" share one key. Unlike
 * `slugify` there is no fallback — a label of nothing but punctuation is not a
 * tag, and an empty key says so.
 */
export function tagSlug(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * A sanity ceiling on a measured photo, not a limit on what may be uploaded:
 * the numbers arrive from a browser and are written to the database, so an
 * absurd pair is treated as no measurement at all. Comfortably above any
 * camera worth pointing at something.
 */
export const MAX_PHOTO_DIMENSION = 30000;

export const KINDS = ['location', 'activity', 'both'] as const;
export type Kind = (typeof KINDS)[number];

/** The two vocabularies of `entry_type`. An entry's kind may also be 'both'. */
export const TYPE_KINDS = ['location', 'activity'] as const;
export type TypeKind = (typeof TYPE_KINDS)[number];

export const VISIBILITIES = ['private', 'public'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const EXTENTS = ['point', 'area', 'region'] as const;
export type Extent = (typeof EXTENTS)[number];

export const DIFFICULTIES = ['easy', 'moderate', 'difficult'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DURATION_BUCKETS = [
  'short',
  'half_day',
  'full_day',
  'multi_day',
] as const;
export type DurationBucket = (typeof DURATION_BUCKETS)[number];

export const DURATION_LABELS: Record<DurationBucket, string> = {
  short: 'A couple of hours',
  half_day: 'Half a day',
  full_day: 'A full day',
  multi_day: 'More than a day',
};

/**
 * Minutes are optional decoration; the bucket is what gets stored, filtered
 * and indexed. Deriving at write time is what keeps the two from disagreeing.
 */
export function bucketForMinutes(minutes: number): DurationBucket {
  if (minutes < 180) return 'short';
  if (minutes < 360) return 'half_day';
  if (minutes < 720) return 'full_day';
  return 'multi_day';
}

export const MIN_RATING = 1;
export const MAX_RATING = 5;

/**
 * Stars are the input, but these are what a star *means*. Writing them down is
 * the whole point: an uncalibrated five-point scale collapses into "everything
 * I bothered to save is a four", and the middle of it dies. Naming each step
 * makes picking one a judgement rather than a mood, and gives the star row
 * something to say to a screen reader.
 */
export const RATING_LABELS: Record<number, string> = {
  1: 'Not worth it',
  2: 'Fine, nothing special',
  3: 'Good, worth going',
  4: 'Excellent, would go back',
  5: 'Must see',
};

export const RATINGS = [1, 2, 3, 4, 5] as const;

export const SEASONS = {
  spring: 1,
  summer: 2,
  autumn: 4,
  winter: 8,
} as const;
export type Season = keyof typeof SEASONS;

/** 0 means "any time", so an unrestricted entry is never excluded by a filter. */
export const ANY_SEASON = 0;
export const ALL_SEASONS = 15;

export function seasonsToMask(seasons: readonly Season[]): number {
  return seasons.reduce((mask, season) => mask | SEASONS[season], 0);
}

export function maskToSeasons(mask: number): Season[] {
  return (Object.keys(SEASONS) as Season[]).filter(
    (season) => (mask & SEASONS[season]) !== 0,
  );
}

/**
 * Relations are a fixed vocabulary rather than free text: "parking" and
 * "park at" written by two people would stop the graph answering questions.
 * Adding one is a code change, unlike adding a type — types are vocabulary,
 * relations are structure that queries and copy depend on.
 *
 * `symmetric` relations mean the same thing read from either end, so a query
 * unions both directions; the rest read differently and carry a second label.
 */
export const RELATIONS = {
  starts_at: { label: 'Starts at', inverse: 'Starting point for', symmetric: false },
  parks_at: { label: 'Park at', inverse: 'Parking for', symmetric: false },
  passes_through: { label: 'Passes through', inverse: 'On the way of', symmetric: false },
  ends_at: { label: 'Ends at', inverse: 'Finishing point for', symmetric: false },
  inside: { label: 'Inside', inverse: 'Contains', symmetric: false },
  near: { label: 'Near', inverse: 'Near', symmetric: true },
  related: { label: 'See also', inverse: 'See also', symmetric: true },
} as const;

export type Relation = keyof typeof RELATIONS;

export const RELATION_NAMES = Object.keys(RELATIONS) as Relation[];

export function isRelation(value: string): value is Relation {
  return Object.hasOwn(RELATIONS, value);
}

/**
 * Slugs are derived once and then frozen, so a shared link keeps working after
 * a rename. Accents are stripped rather than dropped, so "Banyoles" and
 * "Bañolas" both produce something readable.
 */
export function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');

  // A name of nothing but punctuation still needs an addressable slug.
  return base || 'place';
}

/** Accepts "42.1, 2.7" — what copying a pin out of Google Maps gives you. */
export function parseCoordinates(
  value: string,
): { lat: number; lng: number } | null {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!isValidLatitude(lat) || !isValidLongitude(lng)) return null;

  return { lat, lng };
}

export function isValidLatitude(lat: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lng: number): boolean {
  return Number.isFinite(lng) && lng >= -180 && lng <= 180;
}
