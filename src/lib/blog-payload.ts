import { BLOG_POST_STATUSES, type BlogPostInput, type BlogPostStatus } from './db/blog';

/**
 * Shape-checks a blog post request body. Content rules — trimming, limits,
 * URL and date formats — stay in `db/blog.ts`, as they do for tips.
 */
export function parseBlogPostBody(
  body: Record<string, unknown>,
): { input: BlogPostInput } | { message: string } {
  for (const key of ['title', 'featuredImage', 'publishedOn'] as const) {
    if (typeof body[key] !== 'string') return { message: `\`${key}\` must be a string` };
  }
  for (const key of ['summary', 'body', 'thumbnailImage', 'activityDate'] as const) {
    const value = body[key];
    if (value !== undefined && value !== null && typeof value !== 'string') {
      return { message: `\`${key}\` must be a string` };
    }
  }
  if (body.status !== undefined && !BLOG_POST_STATUSES.includes(body.status as BlogPostStatus)) {
    return { message: '`status` must be "draft" or "published"' };
  }
  const tags = body.tags ?? [];
  if (!Array.isArray(tags) || tags.some((value) => typeof value !== 'string')) {
    return { message: '`tags` must be a list of strings' };
  }

  return {
    input: {
      title: body.title as string,
      summary: body.summary as string | null | undefined,
      body: body.body as string | null | undefined,
      featuredImage: body.featuredImage as string,
      thumbnailImage: body.thumbnailImage as string | null | undefined,
      status: body.status as BlogPostStatus | undefined,
      activityDate: body.activityDate as string | null | undefined,
      publishedOn: body.publishedOn as string,
      tags: tags as string[],
    },
  };
}
