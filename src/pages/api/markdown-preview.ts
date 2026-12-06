import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../lib/api';
import { isAdmin } from '../../lib/db/places';
import { renderMarkdown } from '../../lib/markdown';
import { TIP_BODY_MAX_LENGTH } from '../../lib/db/tips';

export const prerender = false;

/**
 * The editor's preview, rendered by the same code as the published page so
 * what the admin sees is exactly what a visitor will. Admin-only because only
 * admins write, and an open renderer is free compute for anybody.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to preview');
  if (!isAdmin(locals.user)) return error(403, 'Only an admin can preview');

  const body = await readJsonObject(request);
  if (!body || typeof body.markdown !== 'string') return error(400, '`markdown` must be a string');
  if (body.markdown.length > TIP_BODY_MAX_LENGTH) return error(400, 'That is too long to preview');

  return json({ html: await renderMarkdown(body.markdown) });
};
