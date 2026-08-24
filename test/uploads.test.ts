import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST } from '../src/pages/api/uploads';
import { GET as SERVE } from '../src/pages/media/[...key]';
import { create, getById, remove, update } from '../src/lib/db/places';
import {
  ABOUT_PREFIX,
  MAX_UPLOAD_BYTES,
  UPLOAD_PREFIX,
  aboutPhotos,
  keyForUrl,
  usedBytes,
} from '../src/lib/media';
import { MAX_UPLOAD_BYTES_PER_USER } from '../src/lib/places-constants';
import { BASE_URL, signedInUser } from './helpers';

const LAKE = 'loc_lake';

/**
 * The upload route takes a raw body rather than JSON, so this harness is the
 * places one with the content type and blob swapped in. `locals` is filled by
 * the real middleware over the real cookie, so a signed-out upload is refused
 * by the code that actually refuses it.
 */
async function upload(
  body: BodyInit | null,
  {
    cookie,
    contentType = 'image/webp',
    contentLength,
  }: { cookie?: string; contentType?: string; contentLength?: string } = {},
) {
  const headers = new Headers({ 'content-type': contentType });
  if (cookie) headers.set('cookie', cookie);
  if (contentLength) headers.set('content-length', contentLength);

  const url = new URL('/api/uploads', BASE_URL);
  const request = new Request(url, { method: 'POST', headers, body });
  const context = { url, request, params: {}, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () => Response.json(null));

  const response = await POST(context as unknown as APIContext);

  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

function bytes(size: number) {
  return new Uint8Array(size).fill(1);
}

function aPlace(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Estany de Banyoles',
    location: { typeId: LAKE },
    ...overrides,
  } as Parameters<typeof create>[1];
}

describe('POST /api/uploads', () => {
  it('stores the photo and answers with where it is served from', async () => {
    const user = await signedInUser();

    const { status, body } = await upload(bytes(1024), { cookie: user.headers.cookie });

    expect(status).toBe(201);
    const url = body.url as string;
    const key = keyForUrl(url)!;
    // The owner is in the key, so the bucket can be read by prefix without a
    // database to hand.
    expect(key.startsWith(`${UPLOAD_PREFIX}${user.id}/`)).toBe(true);
    // Random, not derived from any filename: two people uploading IMG_1234
    // must not collide, and a guessable key on a public bucket is a way to
    // read a photo before its entry is published.
    expect(key).not.toContain('IMG');

    const object = await env.MEDIA.get(key);
    expect(object).not.toBeNull();
    expect(object!.httpMetadata?.contentType).toBe('image/webp');
    expect(await usedBytes(user.id)).toBe(1024);
  });

  it('turns a signed-out visitor away without writing anything', async () => {
    const { status } = await upload(bytes(64));

    expect(status).toBe(401);
  });

  it('refuses a format that not every browser can display', async () => {
    const user = await signedInUser();

    // HEIC is the one that matters: Safari decodes it, desktop Chrome does
    // not, so storing one makes a photo some visitors simply cannot see.
    const { status } = await upload(bytes(64), {
      cookie: user.headers.cookie,
      contentType: 'image/heic',
    });

    expect(status).toBe(415);
    expect(await usedBytes(user.id)).toBe(0);
  });

  it('refuses an empty body', async () => {
    const user = await signedInUser();

    const { status } = await upload(null, { cookie: user.headers.cookie });

    expect(status).toBe(400);
  });

  it('refuses an oversized photo on the header, before reading it', async () => {
    const user = await signedInUser();

    const { status } = await upload(bytes(64), {
      cookie: user.headers.cookie,
      contentLength: String(MAX_UPLOAD_BYTES + 1),
    });

    expect(status).toBe(413);
    expect(await usedBytes(user.id)).toBe(0);
  });

  it('counts storage per person, and stops at the quota', async () => {
    const user = await signedInUser();
    const other = await signedInUser();

    // Stand-in for a long history of uploads, written straight to the ledger:
    // pushing a hundred megabytes through the route would test the test.
    await env.DB.prepare(
      `INSERT INTO upload (key, user_id, bytes, content_type, created_at)
       VALUES (?, ?, ?, 'image/webp', ?)`,
    )
      .bind(
        `${UPLOAD_PREFIX}${user.id}/history.webp`,
        user.id,
        MAX_UPLOAD_BYTES_PER_USER - 512,
        Date.now(),
      )
      .run();

    const refused = await upload(bytes(1024), { cookie: user.headers.cookie });
    expect(refused.status).toBe(507);
    expect(refused.body.error).toContain('100 MB');

    // What fits is still accepted: the limit is a ceiling, not a shutter.
    const accepted = await upload(bytes(512), { cookie: user.headers.cookie });
    expect(accepted.status).toBe(201);

    // And it is emphatically not a site-wide limit — one heavy account must
    // not squeeze everyone else out.
    const theirs = await upload(bytes(2048), { cookie: other.headers.cookie });
    expect(theirs.status).toBe(201);
    expect(await usedBytes(other.id)).toBe(2048);
  });
});

describe('who the quota applies to', () => {
  it('lets an admin past it', async () => {
    const admin = await signedInUser({ role: 'admin' });
    await env.DB.prepare(
      `INSERT INTO upload (key, user_id, bytes, content_type, created_at)
       VALUES (?, ?, ?, 'image/webp', ?)`,
    )
      .bind(
        `${UPLOAD_PREFIX}${admin.id}/history.webp`,
        admin.id,
        MAX_UPLOAD_BYTES_PER_USER,
        Date.now(),
      )
      .run();

    const { status, body } = await upload(bytes(1024), {
      cookie: admin.headers.cookie,
    });

    expect(status).toBe(201);
    // "How much is left" is not a question their upload has an answer to.
    expect(body.remaining).toBeNull();
  });

  it('still refuses a single oversized upload from an admin', async () => {
    const admin = await signedInUser({ role: 'admin' });

    // That cap is about not streaming half a gigabyte through a Worker, which
    // is as true for an admin as for anyone.
    const { status } = await upload(bytes(64), {
      cookie: admin.headers.cookie,
      contentLength: String(MAX_UPLOAD_BYTES + 1),
    });

    expect(status).toBe(413);
  });
});

describe('what happens to the object when the photo goes', () => {
  it('deletes the object when an edit drops the photo', async () => {
    const user = await signedInUser();
    const { body } = await upload(bytes(256), { cookie: user.headers.cookie });
    const url = body.url as string;
    const key = keyForUrl(url)!;

    const { id } = await create(user, aPlace({ photos: [{ url }] }));
    await update(id, user, aPlace({ photos: [] }));

    expect(await env.MEDIA.get(key)).toBeNull();
    // The storage comes back with it, or the quota would only ever tighten.
    expect(await usedBytes(user.id)).toBe(0);
  });

  it('deletes the objects when the entry goes', async () => {
    const user = await signedInUser();
    const { body } = await upload(bytes(256), { cookie: user.headers.cookie });
    const url = body.url as string;

    const { id } = await create(user, aPlace({ photos: [{ url }] }));
    expect(await remove(id, user)).toBe(true);

    expect(await env.MEDIA.get(keyForUrl(url)!)).toBeNull();
    expect(await usedBytes(user.id)).toBe(0);
  });

  it('keeps an object another entry still points at', async () => {
    const user = await signedInUser();
    const { body } = await upload(bytes(256), { cookie: user.headers.cookie });
    const url = body.url as string;

    // The same photo on two entries — a URL copied from one to the other.
    const first = await create(user, aPlace({ photos: [{ url }] }));
    await create(user, aPlace({ name: 'The same lake', photos: [{ url }] }));

    await remove(first.id, user);

    expect(await env.MEDIA.get(keyForUrl(url)!)).not.toBeNull();
    expect(await usedBytes(user.id)).toBe(256);
  });

  it('leaves a pasted link alone, wherever it points', async () => {
    const user = await signedInUser();
    // A URL on the media domain that this feature did not write — a blog
    // photo. Dropping it from an entry must not delete the blog's picture.
    const pasted = 'https://media.macandwen.com/images/posts/bruges/canal.webp';

    const { id } = await create(user, aPlace({ photos: [{ url: pasted }] }));
    await update(id, user, aPlace({ photos: [] }));

    expect(keyForUrl(pasted)).toBeNull();
    const place = await getById(id, user);
    expect(place?.photos).toHaveLength(0);
  });
});

describe('GET /media/[key]', () => {
  it('serves an uploaded object, and nothing outside the prefix', async () => {
    const user = await signedInUser();
    const { body } = await upload(bytes(128), { cookie: user.headers.cookie });
    const key = keyForUrl(body.url as string)!;

    const served = await SERVE({
      params: { key },
    } as unknown as APIContext);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/webp');

    // The bucket also holds the blog's photos and whatever else; this reads
    // only what places uploaded.
    const elsewhere = await SERVE({
      params: { key: 'images/posts/bruges/canal.webp' },
    } as unknown as APIContext);
    expect(elsewhere.status).toBe(404);

    const climbing = await SERVE({
      params: { key: `${UPLOAD_PREFIX}../../secrets` },
    } as unknown as APIContext);
    expect(climbing.status).toBe(404);
  });
});

describe('the About carousel', () => {
  it('shows whatever is under the prefix, in key order, and copes with none', async () => {
    // A bucket with nothing in it is the state this ships in until somebody
    // puts photos there, so it had better not throw.
    expect(await aboutPhotos()).toEqual([]);

    await env.MEDIA.put(`${ABOUT_PREFIX}02-ridge.webp`, bytes(64));
    await env.MEDIA.put(`${ABOUT_PREFIX}01-lake.webp`, bytes(64));
    // Elsewhere in the bucket, and none of the carousel's business.
    await env.MEDIA.put('images/posts/bruges/canal.webp', bytes(64));

    expect(await aboutPhotos()).toEqual([
      `${BASE_URL}/media/${ABOUT_PREFIX}01-lake.webp`,
      `${BASE_URL}/media/${ABOUT_PREFIX}02-ridge.webp`,
    ]);

    // The same objects are readable in development, where nothing else is
    // serving the bucket.
    const served = await SERVE({
      params: { key: `${ABOUT_PREFIX}01-lake.webp` },
    } as unknown as APIContext);
    expect(served.status).toBe(200);
  });
});
