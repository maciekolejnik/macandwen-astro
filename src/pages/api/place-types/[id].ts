import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../lib/api';
import { isAdmin, PlacesValidationError } from '../../../lib/db/places';
import {
  deleteType,
  PlaceTypeForbiddenError,
  updateType,
} from '../../../lib/db/place-types';
import { parseTypeUpdateBody } from '../../../lib/place-types-payload';

export const prerender = false;

const NOT_FOUND = 'Type not found';
const FORBIDDEN = 'Only an admin can manage types';

function failure(cause: unknown): Response {
  if (cause instanceof PlaceTypeForbiddenError) return error(403, cause.message);
  if (cause instanceof PlacesValidationError) return error(400, cause.message);
  throw cause;
}

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to manage types');

  const id = params.id;
  if (!id) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  // Refused before the payload is read, so a non-admin learns nothing from it.
  if (!isAdmin(locals.user)) return error(403, FORBIDDEN);

  const parsed = parseTypeUpdateBody(body);
  if ('message' in parsed) return error(400, parsed.message);

  try {
    const updated = await updateType(locals.user, id, parsed.input);
    if (!updated) return error(404, NOT_FOUND);

    return json({ id });
  } catch (cause) {
    return failure(cause);
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  if (!locals.user) return error(401, 'Sign in to manage types');

  const id = params.id;
  if (!id) return error(404, NOT_FOUND);

  try {
    const deleted = await deleteType(locals.user, id);
    if (!deleted) return error(404, NOT_FOUND);

    return json({ id });
  } catch (cause) {
    return failure(cause);
  }
};
