import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST } from '../src/pages/api/trips/index';
import { DELETE, PATCH } from '../src/pages/api/trips/[id]';
import {
  DELETE as REMOVE_ITEM,
  PATCH as TICK_ITEM,
  POST as ADD_ITEMS,
} from '../src/pages/api/trips/[id]/packing';
import {
  DELETE as REMOVE_MEMBER,
  POST as ADD_MEMBER,
} from '../src/pages/api/trips/[id]/members';
import {
  addMember,
  create,
  getById,
  importableLists,
} from '../src/lib/db/trips';
import { create as createPlace } from '../src/lib/db/places';
import { create as createList } from '../src/lib/db/packing-lists';
import { BASE_URL, signedInUser } from './helpers';

type Handler = (context: APIContext) => Promise<Response> | Response;

/**
 * The same harness as `places-api.test.ts`: Astro's real context needs a dev
 * server, so this assembles what the routes read and fills `locals` by running
 * the actual middleware over the actual cookie — authentication is exercised
 * rather than assumed.
 */
async function call(
  handler: Handler,
  {
    path,
    method,
    body,
    cookie,
    params = {},
  }: {
    path: string;
    method: string;
    body?: unknown;
    cookie?: string;
    params?: Record<string, string>;
  },
) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const url = new URL(path, BASE_URL);
  const request = new Request(url, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });

  const context = { url, request, params, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () =>
    Response.json(null),
  );

  const response = await handler(context as unknown as APIContext);

  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

describe('POST /api/trips', () => {
  it('creates a trip and answers with where it went', async () => {
    const user = await signedInUser();
    const place = await createPlace(user, {
      name: 'Salt del Sallent',
      location: { typeId: 'loc_lake' },
    });

    const { status, body } = await call(POST, {
      path: '/api/trips',
      method: 'POST',
      cookie: user.headers.cookie,
      body: {
        title: 'Pyrenees, June',
        startDate: '2025-06-12',
        endDate: '2025-06-15',
        events: [
          {
            kind: 'stay',
            title: 'Camping Vall de Núria',
            startDate: '2025-06-12',
            endDate: '2025-06-15',
          },
          { kind: 'activity', entryId: place.id, startDate: '2025-06-13' },
        ],
        packing: { items: ['Tent', { text: 'Stove' }] },
      },
    });

    expect(status).toBe(201);
    expect(body.slug).toBe('pyrenees-june');

    const trip = await getById(body.id as string, user);
    expect(trip!.events).toHaveLength(2);
    expect(trip!.packing.map((item) => item.text)).toEqual(['Tent', 'Stove']);
  });

  it('turns a signed-out visitor away', async () => {
    const { status } = await call(POST, {
      path: '/api/trips',
      method: 'POST',
      body: { title: 'Pyrenees' },
    });

    expect(status).toBe(401);
  });

  it('refuses a body that is not JSON', async () => {
    const user = await signedInUser();
    const url = new URL('/api/trips', BASE_URL);
    const request = new Request(url, {
      method: 'POST',
      headers: { cookie: user.headers.cookie, 'content-type': 'text/plain' },
      body: '{"title":"Pyrenees"}',
    });
    const context = { url, request, params: {}, locals: {} as App.Locals };
    await onRequest(context as unknown as APIContext, async () =>
      Response.json(null),
    );

    const response = await POST(context as unknown as APIContext);
    expect(response.status).toBe(400);
  });

  it('answers 400 for a trip the database refuses', async () => {
    const user = await signedInUser();

    const { status, body } = await call(POST, {
      path: '/api/trips',
      method: 'POST',
      cookie: user.headers.cookie,
      body: { title: 'Trip', startDate: '2025-06-15', endDate: '2025-06-12' },
    });

    expect(status).toBe(400);
    expect(body.error).toMatch(/cannot end before it starts/);
  });

  it('refuses a timeline entry with no date', async () => {
    const user = await signedInUser();

    const { status, body } = await call(POST, {
      path: '/api/trips',
      method: 'POST',
      cookie: user.headers.cookie,
      body: { title: 'Trip', events: [{ kind: 'activity', title: 'Walk' }] },
    });

    expect(status).toBe(400);
    expect(body.error).toMatch(/date/);
  });
});

describe('PATCH and DELETE /api/trips/:id', () => {
  it('edits a trip the viewer may write to', async () => {
    const owner = await signedInUser();
    const editor = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    await addMember(id, owner, editor.email, 'editor');

    const { status } = await call(PATCH, {
      path: `/api/trips/${id}`,
      method: 'PATCH',
      cookie: editor.headers.cookie,
      params: { id },
      body: {
        title: 'Pyrenees, June',
        events: [{ kind: 'note', title: 'Rained', startDate: '2025-06-12' }],
      },
    });

    expect(status).toBe(200);
    expect((await getById(id, owner))!.title).toBe('Pyrenees, June');
  });

  it('answers a read-only sharer exactly as it answers a stranger', async () => {
    const owner = await signedInUser();
    const viewer = await signedInUser();
    const stranger = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    await addMember(id, owner, viewer.email, 'viewer');

    const body = { title: 'Changed' };
    const asViewer = await call(PATCH, {
      path: `/api/trips/${id}`,
      method: 'PATCH',
      cookie: viewer.headers.cookie,
      params: { id },
      body,
    });
    const asStranger = await call(PATCH, {
      path: `/api/trips/${id}`,
      method: 'PATCH',
      cookie: stranger.headers.cookie,
      params: { id },
      body,
    });

    expect(asViewer).toEqual(asStranger);
    expect(asViewer.status).toBe(404);
    expect((await getById(id, owner))!.title).toBe('Pyrenees');
  });

  it('lets only the owner delete', async () => {
    const owner = await signedInUser();
    const editor = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    await addMember(id, owner, editor.email, 'editor');

    const refused = await call(DELETE, {
      path: `/api/trips/${id}`,
      method: 'DELETE',
      cookie: editor.headers.cookie,
      params: { id },
    });
    expect(refused.status).toBe(404);

    const allowed = await call(DELETE, {
      path: `/api/trips/${id}`,
      method: 'DELETE',
      cookie: owner.headers.cookie,
      params: { id },
    });
    expect(allowed.status).toBe(200);
    expect(await getById(id, owner)).toBeNull();
  });
});

describe('/api/trips/:id/packing', () => {
  it('imports a list with its options answered', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      options: [{ id: 'cook', label: 'Cooking', defaultOn: false }],
      items: [{ text: 'Boots' }, { text: 'Stove', optionIds: ['cook'] }],
    });
    const [list] = await importableLists(owner);

    const added = await call(ADD_ITEMS, {
      path: `/api/trips/${id}/packing`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { lists: [{ id: listId, optionIds: [list.options[0].id] }] },
    });

    expect(added.status).toBe(201);
    const packing = added.body.packing as { text: string }[];
    expect(packing.map((item) => item.text)).toEqual(['Boots', 'Stove']);
  });

  it('refuses an option id that is not text', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const response = await call(ADD_ITEMS, {
      path: `/api/trips/${id}/packing`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { lists: [{ id: 'whatever', optionIds: [7] }] },
    });

    expect(response.status).toBe(400);
  });

  it('adds, ticks and removes items', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const added = await call(ADD_ITEMS, {
      path: `/api/trips/${id}/packing`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { items: ['Tent', 'Stove'] },
    });

    expect(added.status).toBe(201);
    const packing = added.body.packing as { id: string; text: string }[];
    expect(packing.map((item) => item.text)).toEqual(['Tent', 'Stove']);

    const ticked = await call(TICK_ITEM, {
      path: `/api/trips/${id}/packing`,
      method: 'PATCH',
      cookie: owner.headers.cookie,
      params: { id },
      body: { itemId: packing[0].id, packed: true },
    });
    expect(ticked.status).toBe(200);

    const removed = await call(REMOVE_ITEM, {
      path: `/api/trips/${id}/packing`,
      method: 'DELETE',
      cookie: owner.headers.cookie,
      params: { id },
      body: { itemId: packing[1].id },
    });
    expect(removed.status).toBe(200);

    const trip = await getById(id, owner);
    expect(trip!.packing).toHaveLength(1);
    expect(trip!.packing[0].packed).toBe(true);
  });

  it('will not let a read-only sharer touch the list', async () => {
    const owner = await signedInUser();
    const viewer = await signedInUser();
    const { id } = await create(owner, {
      title: 'Pyrenees',
      packing: { items: ['Tent'] },
    });

    await addMember(id, owner, viewer.email, 'viewer');

    const [tent] = (await getById(id, owner))!.packing;

    const added = await call(ADD_ITEMS, {
      path: `/api/trips/${id}/packing`,
      method: 'POST',
      cookie: viewer.headers.cookie,
      params: { id },
      body: { items: ['Stove'] },
    });
    const ticked = await call(TICK_ITEM, {
      path: `/api/trips/${id}/packing`,
      method: 'PATCH',
      cookie: viewer.headers.cookie,
      params: { id },
      body: { itemId: tent.id, packed: true },
    });

    expect(added.status).toBe(404);
    expect(ticked.status).toBe(404);
    expect((await getById(id, owner))!.packing[0].packed).toBe(false);
  });

  it('refuses a tick that says nothing about what to tick', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const { status } = await call(TICK_ITEM, {
      path: `/api/trips/${id}/packing`,
      method: 'PATCH',
      cookie: owner.headers.cookie,
      params: { id },
      body: { itemId: 'anything', packed: 'yes' },
    });

    expect(status).toBe(400);
  });
});

describe('/api/trips/:id/members', () => {
  it('shares a trip, and shares it read-only', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const { status, body } = await call(ADD_MEMBER, {
      path: `/api/trips/${id}/members`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { email: friend.email, role: 'viewer' },
    });

    expect(status).toBe(201);
    const members = body.members as { userId: string; role: string }[];
    expect(members.map((member) => member.role)).toEqual(['owner', 'viewer']);
    expect((await getById(id, friend))!.canEdit).toBe(false);
  });

  it('refuses an unknown role', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const { status } = await call(ADD_MEMBER, {
      path: `/api/trips/${id}/members`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { email: friend.email, role: 'owner' },
    });

    expect(status).toBe(400);
  });

  it('says plainly when there is no such account', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    const { status, body } = await call(ADD_MEMBER, {
      path: `/api/trips/${id}/members`,
      method: 'POST',
      cookie: owner.headers.cookie,
      params: { id },
      body: { email: 'nobody@example.com', role: 'viewer' },
    });

    expect(status).toBe(400);
    expect(body.error).toMatch(/No account/);
  });

  it('lets nobody but the owner share', async () => {
    const owner = await signedInUser();
    const editor = await signedInUser();
    const stranger = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    await addMember(id, owner, editor.email, 'editor');

    const { status } = await call(ADD_MEMBER, {
      path: `/api/trips/${id}/members`,
      method: 'POST',
      cookie: editor.headers.cookie,
      params: { id },
      body: { email: stranger.email, role: 'viewer' },
    });

    expect(status).toBe(404);
  });

  it('lets somebody leave a trip themselves', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, { title: 'Pyrenees' });

    await addMember(id, owner, friend.email, 'editor');

    const { status } = await call(REMOVE_MEMBER, {
      path: `/api/trips/${id}/members`,
      method: 'DELETE',
      cookie: friend.headers.cookie,
      params: { id },
      body: { userId: friend.id },
    });

    expect(status).toBe(200);
    expect(await getById(id, friend)).toBeNull();
  });
});
