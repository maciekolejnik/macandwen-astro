import { TIP_STATUSES, type TipInput, type TipStatus } from './db/tips';

/**
 * Shape-checks a tip request body. Content rules — trimming, limits, URL and
 * date formats — stay in `db/tips.ts`, as they do for places.
 */
export function parseTipBody(
  body: Record<string, unknown>,
): { input: TipInput } | { message: string } {
  for (const key of ['title', 'summary', 'reviewedOn'] as const) {
    if (typeof body[key] !== 'string') return { message: `\`${key}\` must be a string` };
  }
  for (const key of ['body', 'link', 'featuredImage'] as const) {
    const value = body[key];
    if (value !== undefined && value !== null && typeof value !== 'string') {
      return { message: `\`${key}\` must be a string` };
    }
  }
  if (body.status !== undefined && !TIP_STATUSES.includes(body.status as TipStatus)) {
    return { message: '`status` must be "draft" or "published"' };
  }
  const tags = body.tags ?? [];
  if (!Array.isArray(tags) || tags.some((value) => typeof value !== 'string')) {
    return { message: '`tags` must be a list of strings' };
  }

  return {
    input: {
      title: body.title as string,
      summary: body.summary as string,
      body: body.body as string | null | undefined,
      link: body.link as string | null | undefined,
      featuredImage: body.featuredImage as string | null | undefined,
      status: body.status as TipStatus | undefined,
      reviewedOn: body.reviewedOn as string,
      tags: tags as string[],
    },
  };
}
