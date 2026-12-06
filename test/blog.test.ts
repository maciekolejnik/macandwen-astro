import { describe, expect, it } from 'vitest';
import type { APIContext } from 'astro';
import { onRequest } from '../src/middleware';
import { POST } from '../src/pages/api/blog/index';
import { DELETE, PATCH } from '../src/pages/api/blog/[id]';
import {
  BlogPostForbiddenError,
  createBlogPost,
  getBlogPostBySlug,
  listBlogPosts,
  normaliseBlogPostInput,
  updateBlogPost,
  type BlogPostInput,
} from '../src/lib/db/blog';
import { createTip } from '../src/lib/db/tips';
import { BASE_URL, signedInUser } from './helpers';

function aPost(overrides: Partial<BlogPostInput> = {}): BlogPostInput {
  return {
    title: 'Bernia Ridge',
    body: 'A long **scramble**.',
    featuredImage: 'https://media.macandwen.com/images/posts/bernia.webp',
    publishedOn: '2020-11-03',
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
  const url = new URL('/api/blog', BASE_URL);
  const request = new Request(url, { method, headers, body: JSON.stringify(body ?? {}) });
  const context = { url, request, params, locals: {} as App.Locals };

  await onRequest(context as unknown as APIContext, async () => Response.json(null));
  const response = await handler(context as unknown as APIContext);

  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('blog: who sees what', () => {
  it('shows drafts to admins only, newest first', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const user = await signedInUser();
    await createBlogPost(admin, aPost({ title: 'Old', publishedOn: '2020-01-01' }));
    await createBlogPost(admin, aPost({ title: 'New', publishedOn: '2022-01-01' }));
    const draft = await createBlogPost(admin, aPost({ title: 'Draft', status: 'draft', publishedOn: '2023-01-01' }));

    expect((await listBlogPosts(admin)).map((p) => p.title)).toEqual(['Draft', 'New', 'Old']);
    expect((await listBlogPosts(user)).map((p) => p.title)).toEqual(['New', 'Old']);
    expect((await listBlogPosts(null, { limit: 1 })).map((p) => p.title)).toEqual(['New']);
    expect(await getBlogPostBySlug(draft.slug, user)).toBeNull();
  });
});

describe('blog: writing', () => {
  it('refuses a non-admin', async () => {
    const user = await signedInUser();
    await expect(createBlogPost(user, aPost())).rejects.toBeInstanceOf(BlogPostForbiddenError);
  });

  it('keeps the activity date apart from the publication date, and both optional bits empty', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const { id, slug } = await createBlogPost(admin, aPost({ activityDate: '2020-09-11', summary: '  ' }));

    const post = await getBlogPostBySlug(slug, admin);
    expect([post?.activityDate, post?.publishedOn, post?.summary]).toEqual(['2020-09-11', '2020-11-03', null]);

    await updateBlogPost(admin, id, aPost({ activityDate: '' }));
    expect((await getBlogPostBySlug(slug, admin))?.activityDate).toBeNull();
  });

  it('keeps an optional thumbnail, and rejects a bad one', async () => {
    const admin = await signedInUser({ role: 'admin' });
    const { id, slug } = await createBlogPost(admin, aPost({ thumbnailImage: '/media/thumb.webp' }));
    expect((await listBlogPosts(admin))[0]?.thumbnailImage).toBe('/media/thumb.webp');

    await updateBlogPost(admin, id, aPost({ thumbnailImage: '' }));
    expect((await getBlogPostBySlug(slug, admin))?.thumbnailImage).toBeNull();
    expect(() => normaliseBlogPostInput(aPost({ thumbnailImage: 'ftp://x' }))).toThrow('The thumbnail must be');
  });

  it('shares tags with tips', async () => {
    const admin = await signedInUser({ role: 'admin' });
    await createTip(admin, { title: 'Rope', summary: 'A skinny 50m.', reviewedOn: '2026-01-01', tags: ['Scrambling'] });
    const { slug } = await createBlogPost(admin, aPost({ tags: ['scrambling'] }));

    expect((await getBlogPostBySlug(slug, admin))?.tags).toEqual([{ slug: 'scrambling', label: 'Scrambling' }]);
    expect((await listBlogPosts(null, { tag: 'scrambling' })).map((p) => p.slug)).toEqual([slug]);
  });

  it.each([
    [{ featuredImage: '' }, 'A cover photo is required'],
    [{ publishedOn: '' }, 'The publication date must be a date'],
    [{ activityDate: '2020-02-30' }, 'The activity date must be a date'],
  ])('rejects %o', (overrides, message) => {
    expect(() => normaliseBlogPostInput(aPost(overrides))).toThrow(message);
  });
});

describe('blog: API', () => {
  it('answers 401 signed out, 403 for a non-admin and 201 for an admin', async () => {
    const user = await signedInUser();
    const admin = await signedInUser({ role: 'admin' });

    expect((await call(POST, { method: 'POST', body: aPost() })).status).toBe(401);
    expect((await call(POST, { method: 'POST', body: aPost(), cookie: user.headers.cookie })).status).toBe(403);

    const created = await call(POST, { method: 'POST', body: aPost(), cookie: admin.headers.cookie });
    expect(created.status).toBe(201);
    const params = { id: created.body.id as string };

    const patched = await call(PATCH, { method: 'PATCH', body: aPost(), cookie: user.headers.cookie, params });
    expect(patched.status).toBe(403);
    expect((await call(DELETE, { method: 'DELETE', cookie: admin.headers.cookie, params })).status).toBe(200);
  });
});
