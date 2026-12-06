// Shared by every kind of tagged thing, so one label means one tag across the
// whole site.

export const TAG_MAX_LENGTH = 40;
export const MAX_TAGS = 15;

/**
 * What makes two tags the same tag: case, accents, spacing and punctuation
 * are ignored, so "Natural park" and "natural-Park" share one key. Unlike
 * `slugify` there is no fallback — a label of nothing but punctuation is not a
 * tag, and an empty key says so.
 */
export function tagSlug(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export type Tag = { slug: string; label: string };

/**
 * Trims, collapses inner whitespace and merges labels that differ only in
 * case, accents or punctuation — the first spelling wins within one save, and
 * an existing tag's label wins over both, since that row is only inserted if
 * it is new.
 *
 * `fail` is the caller's own validation error, so a place and a tip each
 * answer in their own terms.
 */
export function normaliseTags(
  labels: string[] | undefined,
  fail: (message: string) => never,
): Tag[] {
  const seen = new Map<string, Tag>();

  for (const raw of labels ?? []) {
    const label = raw.trim().replace(/\s+/g, ' ');
    const slug = tagSlug(label);
    if (!slug) continue;
    if (label.length > TAG_MAX_LENGTH) {
      fail(`A tag must be ${TAG_MAX_LENGTH} characters or fewer`);
    }
    if (!seen.has(slug)) seen.set(slug, { slug, label });
  }

  if (seen.size > MAX_TAGS) fail(`At most ${MAX_TAGS} tags`);

  return [...seen.values()];
}

/** Reads a `json_group_array` of tags, alphabetically. */
export function parseTags(raw: string | null): Tag[] {
  const tags = JSON.parse(raw ?? '[]') as Tag[];

  return tags.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
  );
}
