import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * The map used to live here and is now `/places` itself.
 *
 * Kept as a redirect rather than deleted because this URL has been shared and
 * bookmarked, and a 301 costs one file. The query string rides along, since
 * the toggle has always carried it and a filtered map should survive the move.
 */
export const GET: APIRoute = ({ url }) =>
  new Response(null, {
    status: 301,
    headers: { location: `/places${url.search}` },
  });
