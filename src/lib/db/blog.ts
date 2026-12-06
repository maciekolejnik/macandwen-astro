import { and, asc, desc, eq, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from './client';
import { blogPost, blogPostTag, tag } from './schema';
import { isAdmin, type Viewer } from './places';
import { isoDate, optionalUrl, requiredText, URL_MAX_LENGTH } from './fields';
import { slugify } from '../places-constants';
import { normaliseTags, parseTags, type Tag } from '../tags';

/**
 * Blog posts, stored in D1 and written by admins in the site. See
 * docs/features/blog.md.
 *
 * The same rules as tips: every admin edits every post, and every write takes
 * the viewer and checks the role itself, so a route that forgets to is still
 * refused.
 */

export type BlogPostStatus = 'draft' | 'published';
export const BLOG_POST_STATUSES: readonly BlogPostStatus[] = ['draft', 'published'];

export const BLOG_TITLE_MAX_LENGTH = 160;
export const BLOG_SUMMARY_MAX_LENGTH = 400;
export const BLOG_BODY_MAX_LENGTH = 200_000;
export const BLOG_URL_MAX_LENGTH = URL_MAX_LENGTH;

export type BlogPostSummary = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  featuredImage: string;
  thumbnailImage: string | null;
  status: BlogPostStatus;
  activityDate: string | null;
  publishedOn: string;
  tags: Tag[];
};

export type BlogPost = BlogPostSummary & { body: string };

export type BlogPostInput = {
  title: string;
  summary?: string | null;
  body?: string | null;
  featuredImage: string;
  thumbnailImage?: string | null;
  status?: BlogPostStatus;
  activityDate?: string | null;
  publishedOn: string;
  tags?: string[];
};

/** Safe to show a visitor, and answered with 400. */
export class BlogPostValidationError extends Error {
  readonly name = 'BlogPostValidationError';
}

/** Not an admin. Distinct from validation so a route can answer 403. */
export class BlogPostForbiddenError extends Error {
  readonly name = 'BlogPostForbiddenError';
}

function invalid(message: string): never {
  throw new BlogPostValidationError(message);
}

function requireAdmin(viewer: Viewer) {
  if (!isAdmin(viewer)) throw new BlogPostForbiddenError('Only an admin can write blog posts');
}

/* -------------------------------------------------------------- validation */

export function normaliseBlogPostInput(input: BlogPostInput) {
  const status = input.status ?? 'draft';
  if (!BLOG_POST_STATUSES.includes(status)) invalid('A post is a draft or published');

  const body = (input.body ?? '').replace(/\r\n/g, '\n');
  if (body.length > BLOG_BODY_MAX_LENGTH) {
    invalid(`The text must be ${BLOG_BODY_MAX_LENGTH.toLocaleString('en-GB')} characters or fewer`);
  }

  const summary = input.summary?.trim() ?? '';
  if (summary.length > BLOG_SUMMARY_MAX_LENGTH) {
    invalid(`A summary must be ${BLOG_SUMMARY_MAX_LENGTH} characters or fewer`);
  }

  const featuredImage = optionalUrl(input.featuredImage, 'The cover photo', true, invalid);
  if (!featuredImage) invalid('A cover photo is required');

  const activityDate = input.activityDate?.trim()
    ? isoDate(input.activityDate, 'The activity date', invalid)
    : null;

  return {
    title: requiredText(input.title, BLOG_TITLE_MAX_LENGTH, 'A title', invalid),
    summary: summary || null,
    body,
    featuredImage,
    thumbnailImage: optionalUrl(input.thumbnailImage, 'The thumbnail', true, invalid),
    status,
    activityDate,
    publishedOn: isoDate(input.publishedOn, 'The publication date', invalid),
    tags: normaliseTags(input.tags, invalid),
  };
}

/* ------------------------------------------------------------------- reads */

const tagsJson = sql<string>`(
  select json_group_array(json_object('slug', ${tag.slug}, 'label', ${tag.label}))
  from ${blogPostTag} join ${tag} on ${tag.slug} = ${blogPostTag.tagSlug}
  where ${blogPostTag.postId} = ${blogPost.id}
)`;

const summaryColumns = {
  id: blogPost.id,
  slug: blogPost.slug,
  title: blogPost.title,
  summary: blogPost.summary,
  featuredImage: blogPost.featuredImage,
  thumbnailImage: blogPost.thumbnailImage,
  status: blogPost.status,
  activityDate: blogPost.activityDate,
  publishedOn: blogPost.publishedOn,
  tags: tagsJson,
};

/** Drafts are an admin's business; to anybody else they do not exist. */
function visibleTo(viewer: Viewer): SQL | undefined {
  return isAdmin(viewer) ? undefined : eq(blogPost.status, 'published');
}

function toSummary<T extends { status: string; tags: string }>(row: T) {
  return { ...row, status: row.status as BlogPostStatus, tags: parseTags(row.tags) };
}

/** Newest first. */
export async function listBlogPosts(
  viewer: Viewer,
  { tag: tagSlug, limit }: { tag?: string | null; limit?: number } = {},
): Promise<BlogPostSummary[]> {
  const tagged = tagSlug
    ? sql`exists (select 1 from ${blogPostTag} where ${blogPostTag.postId} = ${blogPost.id} and ${blogPostTag.tagSlug} = ${tagSlug})`
    : undefined;

  const query = getDb()
    .select(summaryColumns)
    .from(blogPost)
    .where(and(visibleTo(viewer), tagged))
    .orderBy(desc(blogPost.publishedOn), asc(blogPost.title));

  const rows = await (limit ? query.limit(limit) : query);
  return rows.map(toSummary);
}

export async function getBlogPostBySlug(slug: string, viewer: Viewer): Promise<BlogPost | null> {
  const [row] = await getDb()
    .select({ ...summaryColumns, body: blogPost.body })
    .from(blogPost)
    .where(and(eq(blogPost.slug, slug), visibleTo(viewer)));

  return row ? toSummary(row) : null;
}

/** Tags on posts the viewer can see, for the editor's suggestions. */
export async function listBlogPostTags(viewer: Viewer): Promise<Tag[]> {
  return getDb()
    .selectDistinct({ slug: tag.slug, label: tag.label })
    .from(blogPostTag)
    .innerJoin(tag, eq(tag.slug, blogPostTag.tagSlug))
    .innerJoin(blogPost, eq(blogPost.id, blogPostTag.postId))
    .where(visibleTo(viewer))
    .orderBy(sql`${tag.label} collate nocase`);
}

/* ------------------------------------------------------------------ writes */

// Pages under /blog/ that a post's URL would otherwise be shadowed by.
const RESERVED_SLUGS = ['new'];

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);

  const existing = await getDb()
    .select({ slug: blogPost.slug })
    .from(blogPost)
    .where(or(eq(blogPost.slug, base), sql`${blogPost.slug} like ${`${base}-%`}`));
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

  // An existing tag keeps its label, so places, tips and posts share one.
  return [
    db.insert(tag).values(tags).onConflictDoNothing(),
    db.insert(blogPostTag).values(tags.map(({ slug }) => ({ postId: id, tagSlug: slug }))),
  ];
}

export async function createBlogPost(
  viewer: Viewer,
  input: BlogPostInput,
): Promise<{ id: string; slug: string }> {
  requireAdmin(viewer);
  const { tags, ...values } = normaliseBlogPostInput(input);

  const id = crypto.randomUUID();
  const slug = await uniqueSlug(values.title);
  const db = getDb();

  const insert = db.insert(blogPost).values({ id, slug, authorId: viewer!.id, ...values });
  // D1 has no interactive transactions; `batch` is the atomic equivalent.
  await db.batch([insert, ...tagStatements(id, tags)]);

  return { id, slug };
}

/** The slug stays put, so a retitled post keeps its links. */
export async function updateBlogPost(
  viewer: Viewer,
  id: string,
  input: BlogPostInput,
): Promise<{ id: string; slug: string } | null> {
  requireAdmin(viewer);
  const { tags, ...values } = normaliseBlogPostInput(input);
  const db = getDb();

  const [existing] = await db
    .select({ slug: blogPost.slug })
    .from(blogPost)
    .where(eq(blogPost.id, id));
  if (!existing) return null;

  await db.batch([
    db.update(blogPost).set(values).where(eq(blogPost.id, id)),
    db.delete(blogPostTag).where(eq(blogPostTag.postId, id)),
    ...tagStatements(id, tags),
  ]);

  return { id, slug: existing.slug };
}

export async function deleteBlogPost(viewer: Viewer, id: string): Promise<boolean> {
  requireAdmin(viewer);

  const deleted = await getDb()
    .delete(blogPost)
    .where(eq(blogPost.id, id))
    .returning({ id: blogPost.id });

  return deleted.length > 0;
}
