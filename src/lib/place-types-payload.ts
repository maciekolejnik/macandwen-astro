import {
  TYPE_KINDS,
  type PlaceTypeCreate,
  type PlaceTypeUpdate,
  type TypeKind,
} from './db/place-types';

/**
 * Shape-checks a type request body. Content rules — trimming, limits, the
 * colour format — stay in `db/place-types.ts`, as they do for places.
 */

type Parsed<T> = { input: T } | { message: string };

function optionalString(value: unknown): string | null | undefined | 'bad' {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return typeof value === 'string' ? value : 'bad';
}

function optionalInteger(value: unknown): number | null | undefined | 'bad' {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const parsed = typeof value === 'string' ? Number(value.trim()) : value;
  return typeof parsed === 'number' && Number.isInteger(parsed) ? parsed : 'bad';
}

function sharedFields(body: Record<string, unknown>):
  | { message: string }
  | { fields: { description?: string | null; icon?: string | null; colour?: string | null }; position: number | null | undefined } {
  const fields = {
    description: optionalString(body.description),
    icon: optionalString(body.icon),
    colour: optionalString(body.colour),
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value === 'bad') return { message: `\`${key}\` must be a string` };
  }

  const position = optionalInteger(body.position);
  if (position === 'bad') return { message: '`position` must be a whole number' };

  return {
    fields: fields as { description?: string | null; icon?: string | null; colour?: string | null },
    position,
  };
}

export function parseTypeCreateBody(body: Record<string, unknown>): Parsed<PlaceTypeCreate> {
  if (!TYPE_KINDS.includes(body.kind as TypeKind)) {
    return { message: '`kind` must be "location" or "activity"' };
  }
  if (typeof body.label !== 'string') return { message: '`label` must be a string' };

  const slug = optionalString(body.slug);
  if (slug === 'bad') return { message: '`slug` must be a string' };

  const shared = sharedFields(body);
  if ('message' in shared) return { message: shared.message };

  return {
    input: {
      kind: body.kind as TypeKind,
      label: body.label,
      slug,
      ...shared.fields,
      position: shared.position,
    },
  };
}

export function parseTypeUpdateBody(body: Record<string, unknown>): Parsed<PlaceTypeUpdate> {
  if ('kind' in body || 'slug' in body) {
    return { message: 'A type’s kind and slug cannot change' };
  }
  if (body.label !== undefined && typeof body.label !== 'string') {
    return { message: '`label` must be a string' };
  }
  if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
    return { message: '`isActive` must be true or false' };
  }

  const shared = sharedFields(body);
  if ('message' in shared) return { message: shared.message };
  if (shared.position === null) return { message: '`position` must be a whole number' };

  return {
    input: {
      label: body.label as string | undefined,
      ...shared.fields,
      position: shared.position,
      isActive: body.isActive as boolean | undefined,
    },
  };
}
