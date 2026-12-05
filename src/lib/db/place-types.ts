import { asc, eq, sql } from 'drizzle-orm';
import { getDb } from './client';
import { activityDetail, entryType, locationDetail } from './schema';
import { isAdmin, PlacesValidationError, type Viewer } from './places';
import { slugify } from '../places-constants';

/**
 * Admin management of the `entry_type` vocabulary. A sibling of `places.ts`
 * rather than part of it, because nothing here is about an entry — only about
 * the list an entry picks from. See docs/features/places.md.
 *
 * Every write takes the viewer and checks the role itself, so a route that
 * forgets to is still refused.
 */

export type TypeKind = 'location' | 'activity';
export const TYPE_KINDS: readonly TypeKind[] = ['location', 'activity'];

export const TYPE_LABEL_MAX_LENGTH = 60;
export const TYPE_SLUG_MAX_LENGTH = 60;
export const TYPE_DESCRIPTION_MAX_LENGTH = 500;
export const TYPE_ICON_MAX_LENGTH = 16;

export type AdminPlaceType = {
  id: string;
  kind: TypeKind;
  slug: string;
  label: string;
  description: string | null;
  icon: string | null;
  colour: string | null;
  position: number;
  isActive: boolean;
  usage: number;
};

export type PlaceTypeCreate = {
  kind: TypeKind;
  label: string;
  slug?: string | null;
  description?: string | null;
  icon?: string | null;
  colour?: string | null;
  position?: number | null;
};

export type PlaceTypeUpdate = {
  label?: string;
  description?: string | null;
  icon?: string | null;
  colour?: string | null;
  position?: number;
  isActive?: boolean;
};

/** Not an admin. Distinct from validation so a route can answer 403. */
export class PlaceTypeForbiddenError extends Error {
  readonly name = 'PlaceTypeForbiddenError';
}

function invalid(message: string): never {
  throw new PlacesValidationError(message);
}

function requireAdmin(viewer: Viewer) {
  if (!isAdmin(viewer)) {
    throw new PlaceTypeForbiddenError('Only an admin can manage types');
  }
}

const ID_PREFIX: Record<TypeKind, string> = { location: 'loc', activity: 'act' };

/* ---------------------------------------------------------------- normalise */

function cleanLabel(value: string): string {
  const label = value.trim();
  if (!label) invalid('A type needs a label');
  if (label.length > TYPE_LABEL_MAX_LENGTH) {
    invalid(`A label is at most ${TYPE_LABEL_MAX_LENGTH} characters`);
  }
  return label;
}

function cleanOptional(
  value: string | null | undefined,
  max: number,
  what: string,
): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  if (trimmed.length > max) invalid(`${what} is at most ${max} characters`);
  return trimmed;
}

function cleanColour(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const colour = value?.trim().toLowerCase() ?? '';
  if (!colour) return null;
  if (!/^#[0-9a-f]{6}$/.test(colour)) invalid('A colour is a hex value like #0369a1');
  return colour;
}

function cleanPosition(value: number | null | undefined): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > 100_000) {
    invalid('A position is a whole number from 0');
  }
  return value;
}

/* -------------------------------------------------------------------- reads */

const usage = sql<number>`(
  (select count(*) from ${locationDetail} where ${locationDetail.typeId} = ${entryType.id})
  + (select count(*) from ${activityDetail} where ${activityDetail.typeId} = ${entryType.id})
)`;

/** Every type, retired ones included, with how many entries use each. */
export async function listAllTypes(viewer: Viewer): Promise<AdminPlaceType[]> {
  requireAdmin(viewer);

  const rows = await getDb()
    .select({
      id: entryType.id,
      kind: entryType.kind,
      slug: entryType.slug,
      label: entryType.label,
      description: entryType.description,
      icon: entryType.icon,
      colour: entryType.colour,
      position: entryType.position,
      isActive: entryType.isActive,
      usage,
    })
    .from(entryType)
    .orderBy(asc(entryType.kind), asc(entryType.position), asc(entryType.label));

  return rows.map((row) => ({ ...row, kind: row.kind as TypeKind, usage: Number(row.usage) }));
}

async function usageOf(id: string): Promise<number | null> {
  const [row] = await getDb()
    .select({ usage })
    .from(entryType)
    .where(eq(entryType.id, id));

  return row ? Number(row.usage) : null;
}

/* ------------------------------------------------------------------- writes */

/**
 * The id follows the seeds — `loc_` or `act_` and the slug with underscores —
 * so a type added here reads the same as one added in a migration. A clash
 * with an older id (the seeds abbreviate some) takes a numeric suffix.
 */
export async function createType(
  viewer: Viewer,
  input: PlaceTypeCreate,
): Promise<{ id: string; slug: string }> {
  requireAdmin(viewer);

  if (!TYPE_KINDS.includes(input.kind)) invalid('A type is a location or an activity');
  const label = cleanLabel(input.label);
  const slug = slugify(input.slug?.trim() || label).slice(0, TYPE_SLUG_MAX_LENGTH);
  const description = cleanOptional(input.description, TYPE_DESCRIPTION_MAX_LENGTH, 'A description');
  const icon = cleanOptional(input.icon, TYPE_ICON_MAX_LENGTH, 'An icon');
  const colour = cleanColour(input.colour);

  const db = getDb();
  const existing = await db
    .select({ id: entryType.id, kind: entryType.kind, slug: entryType.slug, position: entryType.position })
    .from(entryType);

  if (existing.some((row) => row.kind === input.kind && row.slug === slug)) {
    invalid(`There is already a ${input.kind} type with the slug "${slug}"`);
  }

  // Unplaced, it goes after everything of its kind — but before `other`,
  // which always sorts last.
  const sameKind = existing.filter((row) => row.kind === input.kind && row.slug !== 'other');
  const position =
    cleanPosition(input.position) ??
    Math.max(0, ...sameKind.map((row) => row.position)) + 10;

  const ids = new Set(existing.map((row) => row.id));
  const base = `${ID_PREFIX[input.kind]}_${slug.replace(/-/g, '_')}`;
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}_${n}`;

  await db.insert(entryType).values({
    id,
    kind: input.kind,
    slug,
    label,
    description: description ?? null,
    icon: icon ?? null,
    colour: colour ?? null,
    position,
    isActive: true,
  });

  return { id, slug };
}

/** Kind and slug are not editable: the slug is in URLs and filters. */
export async function updateType(
  viewer: Viewer,
  id: string,
  input: PlaceTypeUpdate,
): Promise<boolean> {
  requireAdmin(viewer);

  const values: Partial<typeof entryType.$inferInsert> = {};
  if (input.label !== undefined) values.label = cleanLabel(input.label);
  const description = cleanOptional(input.description, TYPE_DESCRIPTION_MAX_LENGTH, 'A description');
  if (description !== undefined) values.description = description;
  const icon = cleanOptional(input.icon, TYPE_ICON_MAX_LENGTH, 'An icon');
  if (icon !== undefined) values.icon = icon;
  const colour = cleanColour(input.colour);
  if (colour !== undefined) values.colour = colour;
  const position = cleanPosition(input.position);
  if (position !== undefined) values.position = position;
  if (input.isActive !== undefined) values.isActive = input.isActive;

  const db = getDb();
  if (Object.keys(values).length === 0) {
    const [row] = await db.select({ id: entryType.id }).from(entryType).where(eq(entryType.id, id));
    return Boolean(row);
  }

  const updated = await db
    .update(entryType)
    .set(values)
    .where(eq(entryType.id, id))
    .returning({ id: entryType.id });

  return updated.length > 0;
}

/**
 * Only an unused type can go; one in use is retired with `isActive` instead,
 * so no entry is left pointing at nothing.
 */
export async function deleteType(viewer: Viewer, id: string): Promise<boolean> {
  requireAdmin(viewer);

  const count = await usageOf(id);
  if (count === null) return false;
  if (count > 0) {
    invalid(
      `This type is used by ${count} ${count === 1 ? 'entry' : 'entries'}; deactivate it instead`,
    );
  }

  await getDb().delete(entryType).where(eq(entryType.id, id));

  return true;
}
