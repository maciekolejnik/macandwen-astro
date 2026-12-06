import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST } from '../src/pages/api/tips/index';
import { PATCH } from '../src/pages/api/tips/[id]';
import { POST as PREVIEW } from '../src/pages/api/markdown-preview';
import { create } from '../src/lib/db/places';
import {
  createTip,
  deleteTip,
  getTipBySlug,
  listTips,
  normaliseTipInput,
  TipForbiddenError,
  updateTip,
  type TipInput,
} from '../src/lib/db/tips';
import { renderMarkdown } from '../src/lib/markdown';
import { BASE_URL, signedInUser } from './helpers';

function aTip(overrides: Partial<TipInput> = {}): TipInput {
  return {
    title: 'Organic Maps',
    summary: 'Offline maps that show the paths.',
    body: 'Works **offline**.',
    reviewedOn: '2026-11-01',
    status: 'published',
    ...overrides,
  };
}

type Handler = (context: APIContext) => Promise<Response> | Response;

async function call(handler: Handler, { method, body, cookie, params = {} }: {
  method: string;
  body?: unknown;
  cookie?: string;
  params?: Record<string, string>;
}) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (cookie) headers.set('cookie', cookie);
  const url = new URL('/api/tips', BASE_URL);
  const request = new Request(url, { method, headers, body: JSON.stringify(body ?? {}) });
  const context = { url, request, params, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () => Response.json(null));
  const response = await handler(context as unknown as APIContext);

  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('tips: who sees what', () => {
  it('shows drafts to admins only, in the list and by slug', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const user = await signedInUser();
    await createTip(admin, aTip({ title: 'Published one' }));
    const draft = await createTip(admin, aTip({ title: 'Draft one', status: 'draft' }));

    expect((await listTips(admin)).map((t) => t.title)).toEqual(['Draft one', 'Published one']);
    expect((await listTips(user)).map((t) => t.title)).toEqual(['Published one']);
    expect((await listTips(null)).map((t) => t.title)).toEqual(['Published one']);

    expect(await getTipBySlug(draft.slug, admin)).not.toBeNull();
    expect(await getTipBySlug(draft.slug, user)).toBeNull();
    expect(await getTipBySlug(draft.slug, null)).toBeNull();
  });

  it('lists the most recently reviewed first, and filters by tag', async () => {
    const admin = await signedInUser({ role: 'admin' });
    await createTip(admin, aTip({ title: 'Old', reviewedOn: '2025-01-01', tags: ['App'] }));
    await createTip(admin, aTip({ title: 'New', reviewedOn: '2026-06-01' }));

    expect((await listTips(null)).map((t) => t.title)).toEqual(['New', 'Old']);
    expect((await listTips(null, { tag: 'app' })).map((t) => t.title)).toEqual(['Old']);
  });
});

describe('tips: writing', () => {
  it('refuses a non-admin', async () => {
    const user = await signedInUser();
    await expect(createTip(user, aTip())).rejects.toBeInstanceOf(TipForbiddenError);
  });

  it('freezes the slug, suffixes a clash, and keeps the slug through a retitle', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const first = await createTip(admin, aTip());
    const second = await createTip(admin, aTip());
    expect([first.slug, second.slug]).toEqual(['organic-maps', 'organic-maps-2']);

    const updated = await updateTip(admin, first.id, aTip({ title: 'Organic Maps (Android)' }));
    expect(updated?.slug).toBe('organic-maps');
    expect((await getTipBySlug('organic-maps', admin))?.title).toBe('Organic Maps (Android)');
  });

  it('shares tags with places, where the first spelling wins', async () => {
    const admin = await signedInUser({ role: 'admin' });
    await create(admin, { name: 'Lake', location: { typeId: 'loc_lake' }, tags: ['Dog friendly'] } as never);

    const { slug, id } = await createTip(admin, aTip({ tags: ['dog-FRIENDLY', 'Offline'] }));
    expect((await getTipBySlug(slug, admin))?.tags).toEqual([
      { slug: 'dog-friendly', label: 'Dog friendly' },
      { slug: 'offline', label: 'Offline' },
    ]);

    // An update replaces the set; a delete takes its links with it.
    await updateTip(admin, id, aTip({ tags: ['Offline'] }));
    expect((await getTipBySlug(slug, admin))?.tags.map((t) => t.slug)).toEqual(['offline']);
    expect(await deleteTip(admin, id)).toBe(true);
    const links = await env.DB.prepare('SELECT count(*) AS n FROM tip_tag').first<{ n: number }>();
    expect(links?.n).toBe(0);
  });

  it.each([
    [{ summary: '  ' }, 'A summary is required'],
    [{ link: 'javascript:alert(1)' }, 'The link must be a web address'],
    [{ featuredImage: '//evil.example/x.png' }, 'The image must be a web address'],
    [{ reviewedOn: '2026-02-30' }, 'The reviewed date must be a date'],
  ])('rejects %o', (overrides, message) => {
    expect(() => normaliseTipInput(aTip(overrides))).toThrow(message);
  });

  it('accepts an upload path on this site as the image', () => {
    expect(normaliseTipInput(aTip({ featuredImage: '/media/images/places/a.webp' })).featuredImage)
      .toBe('/media/images/places/a.webp');
  });
});

describe('tips: API', () => {
  it('answers 401 signed out, 403 for a non-admin and 201 for an admin', async () => {
    const user = await signedInUser();
    const admin = await signedInUser({ role: 'admin' });

    expect((await call(POST, { method: 'POST', body: aTip() })).status).toBe(401);
    expect((await call(POST, { method: 'POST', body: aTip(), cookie: user.headers.cookie })).status).toBe(403);

    const created = await call(POST, { method: 'POST', body: aTip(), cookie: admin.headers.cookie });
    expect(created.status).toBe(201);

    const patched = await call(PATCH, {
      method: 'PATCH',
      body: aTip({ title: 'Renamed' }),
      cookie: user.headers.cookie,
      params: { id: created.body.id as string },
    });
    expect(patched.status).toBe(403);
  });

  it('only renders a preview for an admin', async () => {
    const user = await signedInUser();
    const admin = await signedInUser({ role: 'admin' });
    const body = { markdown: '# Hi' };

    expect((await call(PREVIEW, { method: 'POST', body, cookie: user.headers.cookie })).status).toBe(403);
    const ok = await call(PREVIEW, { method: 'POST', body, cookie: admin.headers.cookie });
    expect(ok.body.html).toContain('<h1>Hi</h1>');
  });
});

describe('markdown', () => {
  it('drops scripts and event handlers', async () => {
    const html = await renderMarkdown('<script>alert(1)</script>\n\n<img src="x.png" onerror="alert(1)">');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).toContain('<img src="x.png">');
  });

  it('keeps embeds from allowed hosts only, and lazy-loads them', async () => {
    const youtube = await renderMarkdown('<iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>');
    expect(youtube).toContain('src="https://www.youtube.com/embed/abc"');
    expect(youtube).toContain('loading="lazy"');

    const other = await renderMarkdown('<iframe src="https://evil.example/embed"></iframe>');
    expect(other).not.toContain('<iframe');
  });
});
