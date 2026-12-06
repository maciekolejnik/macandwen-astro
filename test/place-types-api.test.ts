import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST } from '../src/pages/api/place-types/index';
import { DELETE, PATCH } from '../src/pages/api/place-types/[id]';
import { create, listTypes } from '../src/lib/db/places';
import { listAllTypes } from '../src/lib/db/place-types';
import { BASE_URL, signedInUser } from './helpers';

type Handler = (context: APIContext) => Promise<Response> | Response;

/** The same harness as `places-api.test.ts`. */
async function call(
  handler: Handler,
  { method, body, cookie, params = {} }: {
    method: string;
    body?: unknown;
    cookie?: string;
    params?: Record<string, string>;
  },
) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const url = new URL('/api/place-types', BASE_URL);
  const request = new Request(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const context = { url, request, params, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () => Response.json(null));
  const response = await handler(context as unknown as APIContext);

  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

async function typeRow(id: string) {
  return env.DB.prepare('SELECT * FROM entry_type WHERE id = ?').bind(id).first();
}

describe('place type admin', () => {
  it('lets an admin create, edit, deactivate and delete an unused type', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const cookie = admin.headers.cookie;

    const created = await call(POST, {
      method: 'POST',
      cookie,
      body: { kind: 'location', label: 'Massif test', icon: '⛰️', colour: '#44403C' },
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: 'loc_massif_test', slug: 'massif-test' });

    const row = await typeRow('loc_massif_test');
    expect(row).toMatchObject({ kind: 'location', colour: '#44403c', is_active: 1 });
    // Placed before `other`, which always sorts last.
    const all = await listAllTypes(admin);
    const locations = all.filter((t) => t.kind === 'location');
    expect(locations.at(-1)?.slug).toBe('other');

    const params = { id: 'loc_massif_test' };
    const edited = await call(PATCH, {
      method: 'PATCH',
      cookie,
      params,
      body: { label: 'Massif', icon: '', position: 7, description: 'Big rock' },
    });
    expect(edited.status).toBe(200);
    expect(await typeRow('loc_massif_test')).toMatchObject({
      label: 'Massif', icon: null, position: 7, description: 'Big rock', slug: 'massif-test',
    });

    expect((await call(PATCH, { method: 'PATCH', cookie, params, body: { isActive: false } })).status).toBe(200);
    expect((await listTypes('location')).some((t) => t.id === 'loc_massif_test')).toBe(false);
    expect((await listAllTypes(admin)).find((t) => t.id === 'loc_massif_test')?.isActive).toBe(false);

    expect((await call(DELETE, { method: 'DELETE', cookie, params })).status).toBe(200);
    expect(await typeRow('loc_massif_test')).toBeNull();
  });

  it('refuses non-admins and anonymous visitors', async () => {
    const user = await signedInUser();
    const body = { kind: 'activity', label: 'Sneaky' };

    expect((await call(POST, { method: 'POST', body })).status).toBe(401);
    expect((await call(POST, { method: 'POST', body, cookie: user.headers.cookie })).status).toBe(403);
    expect((await call(PATCH, {
      method: 'PATCH', body: { label: 'Walk' }, cookie: user.headers.cookie, params: { id: 'act_hike' },
    })).status).toBe(403);
    expect((await call(DELETE, {
      method: 'DELETE', cookie: user.headers.cookie, params: { id: 'act_other' },
    })).status).toBe(403);
    expect((await call(DELETE, { method: 'DELETE', params: { id: 'act_other' } })).status).toBe(401);

    expect(await typeRow('act_sneaky')).toBeNull();
    expect(await typeRow('act_hike')).toMatchObject({ label: 'Hike' });
    await expect(listAllTypes(user)).rejects.toThrow();
  });

  it('refuses to delete a type in use', async () => {
    const admin = await signedInUser({ role: 'admin' });
    await create(admin, { name: 'A lake', location: { typeId: 'loc_lake' } });

    const { status, body } = await call(DELETE, {
      method: 'DELETE', cookie: admin.headers.cookie, params: { id: 'loc_lake' },
    });
    expect(status).toBe(400);
    expect(body.error).toMatch(/deactivate/);
    expect(await typeRow('loc_lake')).not.toBeNull();
  });

  it('refuses a duplicate slug and bad payloads', async () => {
    const { cookie } = (await signedInUser({ role: 'admin' })).headers;

    const duplicate = await call(POST, { method: 'POST', cookie, body: { kind: 'location', label: 'Lake' } });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error).toMatch(/already/);

    for (const body of [
      { kind: 'thing', label: 'X' },
      { kind: 'location' },
      { kind: 'location', label: '   ' },
      { kind: 'location', label: 'X', colour: 'red' },
      { kind: 'location', label: 'X', position: 'soon' },
    ]) {
      expect((await call(POST, { method: 'POST', cookie, body })).status).toBe(400);
    }

    const params = { id: 'act_hike' };
    expect((await call(PATCH, { method: 'PATCH', cookie, params, body: { slug: 'walk' } })).status).toBe(400);
    expect((await call(PATCH, { method: 'PATCH', cookie, params, body: { isActive: 'no' } })).status).toBe(400);
    expect((await call(PATCH, { method: 'PATCH', cookie, params: { id: 'act_nope' }, body: { label: 'X' } })).status).toBe(404);
  });
});
