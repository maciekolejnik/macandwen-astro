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
