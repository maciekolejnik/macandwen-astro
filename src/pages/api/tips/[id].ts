import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../lib/api';
import { isAdmin } from '../../../lib/db/places';
import {
  deleteTip,
  TipForbiddenError,
  TipValidationError,
  updateTip,
} from '../../../lib/db/tips';
import { parseTipBody } from '../../../lib/tips-payload';

export const prerender = false;

const NOT_FOUND = 'Tip not found';

function failure(cause: unknown): Response {
  if (cause instanceof TipForbiddenError) return error(403, cause.message);
  if (cause instanceof TipValidationError) return error(400, cause.message);
  throw cause;
}

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to write tips');

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  // Refused before the payload is read, so a non-admin learns nothing from it.
  if (!isAdmin(locals.user)) return error(403, 'Only an admin can write tips');

  const parsed = parseTipBody(body);
  if ('message' in parsed) return error(400, parsed.message);

  try {
    const updated = await updateTip(locals.user, params.id!, parsed.input);
    return updated ? json(updated) : error(404, NOT_FOUND);
  } catch (cause) {
    return failure(cause);
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  if (!locals.user) return error(401, 'Sign in to write tips');

  try {
    const deleted = await deleteTip(locals.user, params.id!);
    return deleted ? json({ id: params.id }) : error(404, NOT_FOUND);
  } catch (cause) {
    return failure(cause);
  }
};
