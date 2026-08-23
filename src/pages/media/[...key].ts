import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { READABLE_PREFIXES } from '../../lib/media';

export const prerender = false;

/**
 * Serves an uploaded photo out of the bucket.
 *
 * In production nothing reaches this: the bucket is public at
 * `media.macandwen.com`, so stored URLs point straight at the CDN and never at
 * the Worker. It exists for local development, where the bucket is a
 * Miniflare simulation with no domain in front of it — without this an upload
 * would succeed and then render as a broken image, which is exactly the part
 * of the flow worth being able to see.
 *
 * Scoped to the prefixes this site writes or curates, so it can only ever
 * hand back those rather than being a general reader for the whole bucket.
 */
export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? '';
  const readable = READABLE_PREFIXES.some((prefix) => key.startsWith(prefix));
  if (!readable || key.includes('..')) {
    return new Response('Not found', { status: 404 });
  }

  const object = await env.MEDIA.get(key);
  if (!object) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);

  return new Response(object.body, { headers });
};
