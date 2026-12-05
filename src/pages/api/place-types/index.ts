import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../lib/api';
import { isAdmin, PlacesValidationError } from '../../../lib/db/places';
import { createType, PlaceTypeForbiddenError } from '../../../lib/db/place-types';
import { parseTypeCreateBody } from '../../../lib/place-types-payload';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to manage types');

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  if (!isAdmin(locals.user)) return error(403, 'Only an admin can manage types');

  const parsed = parseTypeCreateBody(body);
  if ('message' in parsed) return error(400, parsed.message);

  try {
    return json(await createType(locals.user, parsed.input), 201);
  } catch (cause) {
    if (cause instanceof PlaceTypeForbiddenError) return error(403, cause.message);
    if (cause instanceof PlacesValidationError) return error(400, cause.message);
    throw cause;
  }
};
