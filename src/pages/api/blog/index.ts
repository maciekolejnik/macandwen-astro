import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../lib/api';
import { isAdmin } from '../../../lib/db/places';
import { createBlogPost, BlogPostForbiddenError, BlogPostValidationError } from '../../../lib/db/blog';
import { parseBlogPostBody } from '../../../lib/blog-payload';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to write blog posts');

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  if (!isAdmin(locals.user)) return error(403, 'Only an admin can write blog posts');

  const parsed = parseBlogPostBody(body);
  if ('message' in parsed) return error(400, parsed.message);

  try {
    return json(await createBlogPost(locals.user, parsed.input), 201);
  } catch (cause) {
    if (cause instanceof BlogPostForbiddenError) return error(403, cause.message);
    if (cause instanceof BlogPostValidationError) return error(400, cause.message);
    throw cause;
  }
};
