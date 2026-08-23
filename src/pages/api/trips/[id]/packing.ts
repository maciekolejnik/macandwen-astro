import type { APIRoute } from 'astro';
import { error, json, readJsonObject } from '../../../../lib/api';
import {
  addPackingItems,
  removePackingItem,
  setPacked,
  TripsValidationError,
} from '../../../../lib/db/trips';
import { parsePackingBody } from '../../../../lib/trips-payload';

export const prerender = false;

const NOT_FOUND = 'Trip not found';

/**
 * Packing is its own route rather than part of the trip's PATCH, because these
 * rows carry tick state: a wholesale replace on every edit would untick a list
 * somebody is halfway through — see `db/trips.ts`.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to edit a trip');

  const tripId = params.id;
  if (!tripId) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  const input = parsePackingBody(body);
  if (typeof input === 'string') return error(400, input);

  try {
    const packing = await addPackingItems(tripId, locals.user, input);
    if (!packing) return error(404, NOT_FOUND);

    return json({ packing }, 201);
  } catch (cause) {
    if (cause instanceof TripsValidationError) return error(400, cause.message);
    throw cause;
  }
};

/** Ticking one item off. */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to edit a trip');

  const tripId = params.id;
  if (!tripId) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  const { itemId, packed } = body;
  if (typeof itemId !== 'string') return error(400, 'Which item?');
  if (typeof packed !== 'boolean') return error(400, 'Packed must be true or false');

  const updated = await setPacked(tripId, itemId, locals.user, packed);
  if (!updated) return error(404, 'Item not found');

  return json({ itemId, packed });
};

export const DELETE: APIRoute = async ({ params, request, locals }) => {
  if (!locals.user) return error(401, 'Sign in to edit a trip');

  const tripId = params.id;
  if (!tripId) return error(404, NOT_FOUND);

  const body = await readJsonObject(request);
  if (!body) return error(400, 'Expected a JSON object');

  const { itemId } = body;
  if (typeof itemId !== 'string') return error(400, 'Which item?');

  const removed = await removePackingItem(tripId, itemId, locals.user);
  if (!removed) return error(404, 'Item not found');

  return json({ itemId });
};
