import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../../lib/api';
import { addMember, removeMember, TripsValidationError } from '../../../../lib/db/trips';
import { isMemberRole } from '../../../../lib/trips-constants';

export const prerender = false;

const NOT_FOUND = 'Trip not found';

/**
 * Sharing. `role` is 'editor' for somebody who came along and may write, or
 * 'viewer' for a read-only share. Owner only — see `canManage`.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to share a trip');

  const tripId = params.id;
  if (!tripId) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  const { email, role } = body;
  if (typeof email !== 'string') return error(400, 'An email address is needed');
  if (!isMemberRole(role)) return error(400, 'Unknown role');

  try {
    const members = await addMember(tripId, locals.user, email, role);
    if (!members) return error(404, NOT_FOUND);

    return json({ members }, 201);
  } catch (cause) {
    if (cause instanceof TripsValidationError) return error(400, cause.message);
    throw cause;
  }
};

/** The owner removing somebody, or anybody leaving a trip themselves. */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to change a trip');

  const tripId = params.id;
  if (!tripId) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  const { userId } = body;
  if (typeof userId !== 'string') return error(400, 'Which person?');

  try {
    const members = await removeMember(tripId, locals.user, userId);
    if (!members) return error(404, NOT_FOUND);

    return json({ members });
  } catch (cause) {
    if (cause instanceof TripsValidationError) return error(400, cause.message);
    throw cause;
  }
};
