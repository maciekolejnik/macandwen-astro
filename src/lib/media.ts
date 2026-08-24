import { env } from 'cloudflare:workers';
import { eq, inArray, sql } from 'drizzle-orm';
import { getDb } from './db/client';
import { upload } from './db/schema';
import { MAX_UPLOAD_BYTES_PER_USER } from './places-constants';

/**
 * The bucket behind `media.macandwen.com`, and the rules for putting things
 * in it. Kept apart from `db/places.ts` because an object's life is not a
 * row's life: `entry_photo` cascades and R2 does not, so every place that
 * drops a photo has to say so here.
 */

/** Where uploaded photos live. `images/posts/<slug>/…` is the bucket's
 * existing convention for the blog; places get their own prefix beside it. */
export const UPLOAD_PREFIX = 'images/places/';

/**
 * Pictures of us, shown across the top of the About page. Curated rather than
 * uploaded: whatever is sitting under this prefix is what appears, in key
 * order, so changing the carousel is a matter of putting files in the bucket
 * and nothing else — no migration, no deploy, no admin screen for a thing that
 * gets touched twice a year.
 */
export const ABOUT_PREFIX = 'images/about/';

/** Prefixes the site will hand back over HTTP. Only relevant in development,
 * where there is no domain in front of the bucket — see `pages/media`. */
export const READABLE_PREFIXES = [UPLOAD_PREFIX, ABOUT_PREFIX];

/**
 * Every image under `ABOUT_PREFIX`, oldest key first.
 *
 * R2 lists in lexicographic order and hands back at most a thousand keys, both
 * of which are fine here: a handful of photos named however we felt like it,
 * and a stable order that a numeric prefix can steer if we ever care which
 * comes first. A folder that does not exist lists as empty rather than
 * failing, which is exactly the behaviour the carousel wants.
 */
export async function aboutPhotos(): Promise<string[]> {
  const listed = await bucket().list({ prefix: ABOUT_PREFIX });

  return listed.objects
    .filter((object) => object.size > 0)
    .map((object) => publicUrl(object.key));
}

/**
 * What a browser may send. Narrower than "any image" on purpose: these are the
 * formats every target browser can both decode and display, so an object in
 * the bucket is always one that renders. HEIC is the notable exclusion —
 * Safari decodes it and desktop Chrome does not, so storing one would make a
 * photo that some visitors simply cannot see. The editor converts to WebP
 * before uploading anyway; this is the backstop, not the mechanism.
 */
export const ALLOWED_UPLOAD_TYPES: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
};

/**
 * Ten megabytes, which is roughly thirty times what the editor's resize
 * produces. It is not a quality limit — it is the ceiling that stops a session
 * cookie from being a way to fill a bucket, so it is deliberately generous
 * enough that no honest photo ever meets it.
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function bucket(): R2Bucket {
  return env.MEDIA;
}

/**
 * The URL an uploaded key is served from.
 *
 * In production that is the public bucket domain, and the absolute URL is what
 * gets stored, so a photo is a URL like any pasted one and nothing downstream
 * needs to know which of the two it was. Locally the bucket is a Miniflare
 * simulation with nothing serving it, so `MEDIA_BASE_URL` is left empty and
 * the site serves its own uploads from `/media/…` instead. Both are honest
 * URLs for the environment that wrote them.
 */
export function mediaBase(): string {
  const configured = env.MEDIA_BASE_URL?.replace(/\/+$/, '');
  if (configured) return configured;

  // No domain in front of the bucket, so the site serves its own uploads.
  // Absolute rather than a `/media/…` path, because `entry_photo.url` is an
  // absolute URL everywhere else and a photo that is sometimes relative would
  // mean every reader — validation, the editor, a share card — learning about
  // the difference. The site's own origin is the one already configured.
  return `${env.BETTER_AUTH_URL.replace(/\/+$/, '')}/media`;
}

export function publicUrl(key: string): string {
  return `${mediaBase()}/${key}`;
}

/**
 * The key a URL of ours points at, or null when it points somewhere else.
 *
 * Deletion is driven by this: an entry's photo may be an upload or a link
 * somebody pasted, and only the former is ours to remove. Anything outside
 * `UPLOAD_PREFIX` answers null too, so a URL on the media domain that belongs
 * to a blog post is never deleted by editing a place.
 */
export function keyForUrl(url: string): string | null {
  const base = mediaBase();
  if (!url.startsWith(`${base}/`)) return null;

  const key = url.slice(base.length + 1);
  if (!key.startsWith(UPLOAD_PREFIX)) return null;
  // A key that climbs out of the prefix is not one we wrote.
  if (key.includes('..')) return null;

  return key;
}

/** How many bytes this person already has in the bucket. Summed from `upload`
 * rather than listed from R2: a listing gets slower with every photo, and this
 * is asked on every single one. */
export async function usedBytes(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${upload.bytes}), 0)` })
    .from(upload)
    .where(eq(upload.userId, userId));

  return row?.total ?? 0;
}

export type Quota = { used: number; limit: number; remaining: number };

export async function quotaFor(userId: string): Promise<Quota> {
  const used = await usedBytes(userId);

  return {
    used,
    limit: MAX_UPLOAD_BYTES_PER_USER,
    remaining: Math.max(0, MAX_UPLOAD_BYTES_PER_USER - used),
  };
}

/**
 * Stores a photo and answers with the URL it will be served from.
 *
 * The name is random rather than derived from the file's: two people
 * uploading `IMG_1234.jpg` must not collide, and a guessable key on a public
 * bucket is a way to read something before its entry is published. The entry
 * id is deliberately *not* in the path — a photo is uploaded while the entry
 * is still being written and has no id yet, and inventing one here would mean
 * moving objects on save for a tidiness nobody sees.
 */
export async function storeUpload(
  userId: string,
  body: ArrayBuffer,
  contentType: string,
): Promise<string> {
  const extension = ALLOWED_UPLOAD_TYPES[contentType];
  // The owner is in the key as well as in the row. The row is what the quota
  // reads, but a bucket is browsed by prefix, so being able to see whose
  // objects these are without a database to hand is worth the longer key —
  // and it gives a future sweep somewhere obvious to start.
  const key = `${UPLOAD_PREFIX}${userId}/${crypto.randomUUID()}.${extension}`;

  await bucket().put(key, body, {
    httpMetadata: {
      contentType,
      // The key is unique to the bytes it was written with and nothing ever
      // overwrites it, so it can be cached until the heat death of the CDN.
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  // Written after the object, so a row never claims storage that does not
  // exist. The other order would overcharge someone for a failed upload,
  // which is the worse of the two ways to be wrong.
  await getDb().insert(upload).values({
    key,
    userId,
    bytes: body.byteLength,
    contentType,
  });

  return publicUrl(key);
}

/**
 * Deletes the objects behind `urls`, skipping any still referenced.
 *
 * Called when photos are replaced or an entry is deleted, since the row going
 * away leaves the object behind. `stillReferenced` is asked rather than
 * assumed because the same URL can legitimately appear on two entries — a
 * pasted copy, or the same photo added twice — and deleting on the first
 * removal would break the other one.
 *
 * Failures are swallowed: an object that outlives its row costs a fraction of
 * a cent, and a save that fails because a delete did would cost the person
 * their edit. That asymmetry is the whole argument.
 */
export async function releaseUploads(
  urls: string[],
  stillReferenced: (urls: string[]) => Promise<Set<string>>,
): Promise<void> {
  const ours = new Map<string, string>();
  for (const url of urls) {
    const key = keyForUrl(url);
    if (key) ours.set(url, key);
  }
  if (ours.size === 0) return;

  const keep = await stillReferenced([...ours.keys()]);
  const keys = [...ours.entries()]
    .filter(([url]) => !keep.has(url))
    .map(([, key]) => key);

  if (keys.length === 0) return;

  await forget(keys);
}

/**
 * Removes objects and the rows that account for them, so deleting a photo
 * gives the storage back.
 *
 * Failures are swallowed: an object that outlives its row costs a fraction of
 * a cent, and a save that fails because a delete did would cost the person
 * their edit. That asymmetry is the whole argument. The row goes either way —
 * charging someone for an object we tried and failed to delete would be the
 * one outcome with a victim.
 */
async function forget(keys: string[]): Promise<void> {
  try {
    await bucket().delete(keys);
  } catch {
    // See above: an orphan is cheaper than a lost edit.
  }

  await getDb().delete(upload).where(inArray(upload.key, keys));
}

/**
 * Empties the bucket of everything one person uploaded.
 *
 * Called while their account is being deleted, and necessarily *before* it:
 * `upload` cascades with the user, so a moment later the only record of which
 * objects were theirs is gone, and the bucket would keep them forever.
 */
export async function releaseAllFor(userId: string): Promise<void> {
  const rows = await getDb()
    .select({ key: upload.key })
    .from(upload)
    .where(eq(upload.userId, userId));

  if (rows.length === 0) return;

  await forget(rows.map((row) => row.key));
}
