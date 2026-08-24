import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST as UPLOAD } from '../src/pages/api/uploads';
import { create, getById, listOwned, remove, update } from '../src/lib/db/trips';
import { create as createPlace } from '../src/lib/db/places';
import { keyForUrl, usedBytes } from '../src/lib/media';
import { MAX_PHOTOS_PER_EVENT } from '../src/lib/trips-constants';
import { BASE_URL, signedInUser } from './helpers';

/**
 * Trip photos share every piece of the upload machinery with a place's — the
 * route, the bucket, the ledger, the release rules — so what is worth testing
 * here is the wiring rather than the machinery: that a photo reaches the right
 * row, that editing a trip does not orphan the objects behind it, and that the
 * two features do not delete each other's photos.
 */
async function upload(cookie: string) {
  const headers = new Headers({ 'content-type': 'image/webp', cookie });
  const url = new URL('/api/uploads', BASE_URL);
  const request = new Request(url, {
    method: 'POST',
    headers,
    body: new Uint8Array(256).fill(1),
  });
  const context = { url, request, params: {}, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () => Response.json(null));
  const response = await UPLOAD(context as unknown as APIContext);
  const body = (await response.json()) as { url?: string };

  return body.url!;
}

describe('photos on a trip', () => {
  it('keeps the gallery and each entry’s photos apart', async () => {
    const owner = await signedInUser();

    const { id } = await create(owner, {
      title: 'Pyrenees',
      photos: [{ url: 'https://example.com/cover.webp', caption: 'The whole lot' }],
      events: [
        {
          kind: 'activity',
          title: 'Waterfall',
          startDate: '2025-06-13',
          photos: [
            { url: 'https://example.com/falls.webp', width: 1600, height: 1200 },
          ],
        },
        { kind: 'note', title: 'Rained', startDate: '2025-06-14' },
      ],
    });

    const trip = await getById(id, owner);
    expect(trip!.photos.map((photo) => photo.url)).toEqual([
      'https://example.com/cover.webp',
    ]);
    expect(trip!.photos[0].caption).toBe('The whole lot');

    expect(trip!.events[0].photos).toHaveLength(1);
    expect(trip!.events[0].photos[0].width).toBe(1600);
    // A day with nothing photographed says so rather than borrowing the trip's.
    expect(trip!.events[1].photos).toEqual([]);
  });

  it('keeps an entry’s photos when the trip around it is edited', async () => {
    const owner = await signedInUser();
    const url = await upload(owner.headers.cookie);

    const { id } = await create(owner, {
      title: 'Pyrenees',
      events: [
        { kind: 'activity', title: 'Waterfall', startDate: '2025-06-13', photos: [{ url }] },
      ],
    });

    const [event] = (await getById(id, owner))!.events;

    // The editor sends the entry back with its id and its photos, which is
    // what the form does — the row is updated rather than replaced.
    await update(id, owner, {
      title: 'Pyrenees, June',
      events: [
        {
          id: event.id,
          kind: 'activity',
          title: 'Waterfall',
          startDate: '2025-06-13',
          photos: [{ url }],
        },
      ],
    });

    const trip = await getById(id, owner);
    expect(trip!.events[0].id).toBe(event.id);
    expect(trip!.events[0].photos.map((photo) => photo.url)).toEqual([url]);
    expect(await env.MEDIA.get(keyForUrl(url)!)).not.toBeNull();
  });

  it('releases the object when an edit drops the photo', async () => {
    const owner = await signedInUser();
    const url = await upload(owner.headers.cookie);
    const key = keyForUrl(url)!;

    const { id } = await create(owner, { title: 'Pyrenees', photos: [{ url }] });
    await update(id, owner, { title: 'Pyrenees', photos: [] });

    expect(await env.MEDIA.get(key)).toBeNull();
    // The storage comes back with it, or the quota would only ever tighten.
    expect(await usedBytes(owner.id)).toBe(0);
  });

  it('releases the objects when the trip goes', async () => {
    const owner = await signedInUser();
    const gallery = await upload(owner.headers.cookie);
    const onEvent = await upload(owner.headers.cookie);

    const { id } = await create(owner, {
      title: 'Pyrenees',
      photos: [{ url: gallery }],
      events: [
        { kind: 'note', title: 'Falls', startDate: '2025-06-13', photos: [{ url: onEvent }] },
      ],
    });

    expect(await remove(id, owner)).toBe(true);

    expect(await env.MEDIA.get(keyForUrl(gallery)!)).toBeNull();
    expect(await env.MEDIA.get(keyForUrl(onEvent)!)).toBeNull();
    expect(await usedBytes(owner.id)).toBe(0);
  });

  it('keeps an object a place still points at', async () => {
    const owner = await signedInUser();
    const url = await upload(owner.headers.cookie);

    // The obvious thing to do with a photo of a waterfall is to put it on the
    // waterfall too. Deleting the trip must not break the place.
    await createPlace(owner, {
      name: 'Salt del Sallent',
      location: { typeId: 'loc_lake' },
      photos: [{ url }],
    });
    const { id } = await create(owner, { title: 'Pyrenees', photos: [{ url }] });

    await remove(id, owner);

    expect(await env.MEDIA.get(keyForUrl(url)!)).not.toBeNull();
    expect(await usedBytes(owner.id)).toBe(256);
  });

  it('never deletes a pasted link', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Pyrenees',
      photos: [{ url: 'https://media.macandwen.com/images/posts/bruges/canal.webp' }],
    });

    // Nothing to assert against the bucket — the point is that this does not
    // throw and does not reach for a key outside the upload prefix.
    expect(await remove(id, owner)).toBe(true);
  });

  it('refuses a photo that is not a link', async () => {
    const owner = await signedInUser();

    await expect(
      create(owner, { title: 'Pyrenees', photos: [{ url: 'javascript:alert(1)' }] }),
    ).rejects.toThrow(/http/);
  });

  it('puts the first gallery photo on the card, and never an entry’s', async () => {
    const owner = await signedInUser();

    await create(owner, {
      title: 'No photos',
      events: [
        {
          kind: 'note',
          title: 'Falls',
          startDate: '2025-06-13',
          photos: [{ url: 'https://example.com/falls.webp' }],
        },
      ],
    });
    await create(owner, {
      title: 'Photographed',
      photos: [
        { url: 'https://example.com/first.webp' },
        { url: 'https://example.com/second.webp' },
      ],
    });

    const trips = await listOwned(owner);
    const byTitle = new Map(trips.map((trip) => [trip.title, trip.coverUrl]));

    expect(byTitle.get('Photographed')).toBe('https://example.com/first.webp');
    // A photo of one afternoon is not what the trip looks like.
    expect(byTitle.get('No photos')).toBeNull();
  });

  it('caps the photos on one timeline entry', async () => {
    const owner = await signedInUser();
    const photos = Array.from({ length: MAX_PHOTOS_PER_EVENT + 1 }, (_, i) => ({
      url: `https://example.com/${i}.webp`,
    }));

    await expect(
      create(owner, {
        title: 'Pyrenees',
        events: [{ kind: 'note', title: 'Falls', startDate: '2025-06-13', photos }],
      }),
    ).rejects.toThrow(/At most/);
  });
});
