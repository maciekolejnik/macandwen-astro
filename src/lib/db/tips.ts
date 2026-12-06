import { and, desc, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from './client';
import { tag, tip, tipTag } from './schema';
import { isAdmin, type Viewer } from './places';
import { slugify } from '../places-constants';
import { normaliseTags, parseTags, type Tag } from '../tags';

/**
 * Tips, stored in D1 and written by admins in the site. See
 * docs/features/tips.md.
 *
 * Every admin edits every tip: these are the site's own recommendations, not
 * one person's entries, so there is no ownership rule like a place's. Every
 * write takes the viewer and checks the role itself, so a route that forgets
 * to is still refused.
 */

export type TipStatus = 'draft' | 'published';
export const TIP_STATUSES: readonly TipStatus[] = ['draft', 'published'];

export const TIP_TITLE_MAX_LENGTH = 120;
export const TIP_SUMMARY_MAX_LENGTH = 300;
export const TIP_BODY_MAX_LENGTH = 100_000;
export const TIP_URL_MAX_LENGTH = 2000;

export type TipSummary = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  link: string | null;
  featuredImage: string | null;
  status: TipStatus;
  reviewedOn: string;
  tags: Tag[];
};

export type Tip = TipSummary & { body: string };

export type TipInput = {
  title: string;
  summary: string;
  body?: string | null;
  link?: string | null;
  featuredImage?: string | null;
  status?: TipStatus;
  reviewedOn: string;
  tags?: string[];
};

/** Safe to show a visitor, and answered with 400. */
export class TipValidationError extends Error {
  readonly name = 'TipValidationError';
}

/** Not an admin. Distinct from validation so a route can answer 403. */
export class TipForbiddenError extends Error {
  readonly name = 'TipForbiddenError';
}

function invalid(message: string): never {
  throw new TipValidationError(message);
}

function requireAdmin(viewer: Viewer) {
  if (!isAdmin(viewer)) throw new TipForbiddenError('Only an admin can write tips');
}

/* -------------------------------------------------------------- validation */

function required(value: string, max: number, what: string): string {
  const trimmed = value.trim();
  if (!trimmed) invalid(`${what} is required`);
  if (trimmed.length > max) invalid(`${what} must be ${max} characters or fewer`);
  return trimmed;
}

/**
 * An absolute http(s) URL, or — for an image — a path on this site, which is
 * what an upload is in development, where the bucket has no domain.
 */
function url(value: string | null | undefined, what: string, allowPath: boolean): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  if (trimmed.length > TIP_URL_MAX_LENGTH) invalid(`${what} is too long`);
  if (allowPath && trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    // Falls through to the same message as a wrong protocol.
  }
  invalid(`${what} must be a web address starting with https://`);
}

function isoDate(value: string): string {
  const trimmed = value.trim();
  const date = new Date(`${trimmed}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== trimmed) {
    invalid('The reviewed date must be a date like 2026-12-06');
  }
  return trimmed;
}

export function normaliseTipInput(input: TipInput) {
  const status = input.status ?? 'draft';
  if (!TIP_STATUSES.includes(status)) invalid('A tip is a draft or published');

  const body = (input.body ?? '').replace(/\r\n/g, '\n');
  if (body.length > TIP_BODY_MAX_LENGTH) {
    invalid(`The text must be ${TIP_BODY_MAX_LENGTH.toLocaleString('en-GB')} characters or fewer`);
  }

  return {
    title: required(input.title, TIP_TITLE_MAX_LENGTH, 'A title'),
    summary: required(input.summary, TIP_SUMMARY_MAX_LENGTH, 'A summary'),
    body,
    link: url(input.link, 'The link', false),
    featuredImage: url(input.featuredImage, 'The image', true),
    status,
    reviewedOn: isoDate(input.reviewedOn),
    tags: normaliseTags(input.tags, invalid),
  };
}

/* ------------------------------------------------------------------- reads */

const tagsJson = sql<string>`(
  select json_group_array(json_object('slug', ${tag.slug}, 'label', ${tag.label}))
  from ${tipTag} join ${tag} on ${tag.slug} = ${tipTag.tagSlug}
  where ${tipTag.tipId} = ${tip.id}
)`;

const summaryColumns = {
  id: tip.id,
  slug: tip.slug,
  title: tip.title,
  summary: tip.summary,
  link: tip.link,
  featuredImage: tip.featuredImage,
  status: tip.status,
  reviewedOn: tip.reviewedOn,
  tags: tagsJson,
};

/** Drafts are an admin's business; to anybody else they do not exist. */
function visibleTo(viewer: Viewer): SQL | undefined {
  return isAdmin(viewer) ? undefined : eq(tip.status, 'published');
}

function toSummary<T extends { status: string; tags: string }>(row: T) {
  return { ...row, status: row.status as TipStatus, tags: parseTags(row.tags) };
}

/** Most recently reviewed first — the freshest claim is the most trustworthy. */
export async function listTips(
  viewer: Viewer,
  { tag: tagSlug }: { tag?: string | null } = {},
): Promise<TipSummary[]> {
  const tagged = tagSlug
    ? sql`exists (select 1 from ${tipTag} where ${tipTag.tipId} = ${tip.id} and ${tipTag.tagSlug} = ${tagSlug})`
    : undefined;

  const rows = await getDb()
    .select(summaryColumns)
    .from(tip)
    .where(and(visibleTo(viewer), tagged))
    .orderBy(desc(tip.reviewedOn), asc(tip.title));

  return rows.map(toSummary);
}

export async function getTipBySlug(slug: string, viewer: Viewer): Promise<Tip | null> {
  const [row] = await getDb()
    .select({ ...summaryColumns, body: tip.body })
    .from(tip)
    .where(and(eq(tip.slug, slug), visibleTo(viewer)));

  return row ? toSummary(row) : null;
}

/** Tags on tips the viewer can see, for the editor's suggestions. */
export async function listTipTags(viewer: Viewer): Promise<Tag[]> {
  return getDb()
    .selectDistinct({ slug: tag.slug, label: tag.label })
    .from(tipTag)
    .innerJoin(tag, eq(tag.slug, tipTag.tagSlug))
    .innerJoin(tip, eq(tip.id, tipTag.tipId))
    .where(visibleTo(viewer))
    .orderBy(sql`${tag.label} collate nocase`);
}

/* ------------------------------------------------------------------ writes */

// Pages under /tips/ that a tip's URL would otherwise be shadowed by.
const RESERVED_SLUGS = ['new'];

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);

  const existing = await getDb()
    .select({ slug: tip.slug })
    .from(tip)
    .where(or(eq(tip.slug, base), sql`${tip.slug} like ${`${base}-%`}`));
  const taken = new Set([...existing.map((row) => row.slug), ...RESERVED_SLUGS]);

  if (!taken.has(base)) return base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }

  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

function tagStatements(id: string, tags: Tag[]) {
  const db = getDb();
  if (!tags.length) return [];

  // A tag that already exists keeps its label, so "dog friendly" on a tip
  // lands on the "Dog friendly" a place introduced.
  return [
    db.insert(tag).values(tags).onConflictDoNothing(),
    db.insert(tipTag).values(tags.map(({ slug }) => ({ tipId: id, tagSlug: slug }))),
  ];
}

export async function createTip(
  viewer: Viewer,
  input: TipInput,
): Promise<{ id: string; slug: string }> {
  requireAdmin(viewer);
  const { tags, ...values } = normaliseTipInput(input);

  const id = crypto.randomUUID();
  const slug = await uniqueSlug(values.title);
  const db = getDb();

  const insert = db.insert(tip).values({ id, slug, authorId: viewer!.id, ...values });
  // D1 has no interactive transactions; `batch` is the atomic equivalent.
  await db.batch([insert, ...tagStatements(id, tags)]);

  return { id, slug };
}

/** The slug stays put, so a retitled tip keeps its links. */
export async function updateTip(
  viewer: Viewer,
  id: string,
  input: TipInput,
): Promise<{ id: string; slug: string } | null> {
  requireAdmin(viewer);
  const { tags, ...values } = normaliseTipInput(input);
  const db = getDb();

  const [existing] = await db.select({ slug: tip.slug }).from(tip).where(eq(tip.id, id));
  if (!existing) return null;

  await db.batch([
    db.update(tip).set(values).where(eq(tip.id, id)),
    db.delete(tipTag).where(eq(tipTag.tipId, id)),
    ...tagStatements(id, tags),
  ]);

  return { id, slug: existing.slug };
}

export async function deleteTip(viewer: Viewer, id: string): Promise<boolean> {
  requireAdmin(viewer);

  const deleted = await getDb().delete(tip).where(eq(tip.id, id)).returning({ id: tip.id });

  return deleted.length > 0;
}
