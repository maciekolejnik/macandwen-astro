# Tips

A section for the things we recommend: apps we actually use, gear that earned
its place in the bag, products worth the money, the way our setup is put
together. Less "here is what we did on Saturday" than the blog, less structured
than places — a small pile of opinions with enough shape to be browsable.

This document is the design and the plan. It is written before the code, so
everything below is a decision with its reasoning attached rather than a
description of what exists.

Status: **Scoping.** Nothing has been built. Open questions are collected in
[Decisions needed](#decisions-needed).

## The shape of the problem

A tip is not a uniform record. "Komoot for route planning" wants a link, a
platform list and a price. "Our camper kitchen setup" wants photos and three
paragraphs. "Merino base layers" wants a brand, a size note and a verdict. Any
schema wide enough to hold all three is mostly null columns, and any schema
narrow enough to be honest excludes the next tip we want to write.

That is the argument for **content files, not a database table** — which matches
your instinct. It is worth stating why explicitly, because packing lists and
places both went the other way:

| | Blog / **Tips** | Packing lists, places |
| --- | --- | --- |
| Who writes it | Us, in an editor, in Markdown | Users, in a form, in the browser |
| Shape | Freeform prose, per-item extras | Fixed fields, queried and filtered |
| Needs a session | No — fully prerendered | Yes — owner, visibility, edits |
| Cost of a new field | Add to the Zod schema, backfill nothing | Migration, API, form, tests |

Tips are authored by us and read by everyone. Nothing about them needs a row.
So: **a `tips` content collection alongside `blog`, one Markdown file per tip,
prerendered.** No `DB` binding, no auth, no API routes, no migrations.

The escape hatch, if tips ever become user-submitted or need ratings from
signed-in visitors, is the same one the blog would use: keep the Markdown as the
content and add a table only for the interactive part. Nothing here forecloses
that.

## The model

### One collection, a rich but optional frontmatter schema

```ts
const tips = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/tips' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    category: z.enum([...]),          // see decisions
    tags: z.array(z.string()).default([]),
    verdict: z.enum(['love-it', 'good', 'mixed']).optional(),
    link: z.url().optional(),          // the app / product's own site
    price: z.string().optional(),      // free text: "Free", "£4/mo", "~€120"
    platforms: z.array(z.string()).default([]),
    featured_image: z.url().optional(),
    small_image: z.url().optional(),
    updated: z.string().optional(),    // tips age; this is the date that matters
    featured: z.boolean().default(false),
  }),
});
```

Two things this buys us. **The optional fields are the per-tip variation** — an
app tip fills in `link`, `price` and `platforms`; a setup write-up fills in none
of them and leans on the prose. And **`updated` rather than `publishdate`**,
because a recommendation is a live claim: what matters is when we last stood
behind it, not when we first wrote it. Ordering by `updated` also gives us a
free reason to revisit stale entries.

`category` is an enum rather than free text so the index can group reliably and
a typo fails the build. `tags` stay free-form for everything the enum is too
coarse for.

### Routes

- `/tips` — the index: grouped or filtered by category, cards showing title,
  summary, category badge, verdict and image if present.
- `/tips/[slug]` — one tip: prose, plus a small facts panel built from whichever
  optional fields are set (link, price, platforms, verdict, last updated).
- Possibly `/tips/category/[category]` — only if the index gets long enough to
  need it. Not in the first release.

All prerendered — no `export const prerender = false` anywhere in this feature.

### Where it lives in the site

A fourth nav item after Blog, Packing lists, Places. The name in the nav is a
decision below; the route is `/tips` either way, since a URL is a handle, not a
title.

## Scope for the first release

1. The `tips` collection and its schema in `src/content.config.ts`.
2. Six to ten real tips written as Markdown, enough to prove the schema against
   genuinely different content (one app, one product, one setup write-up at
   minimum).
3. `/tips` index with category grouping and a `TipCard` component.
4. `/tips/[slug]` detail page with the facts panel.
5. Nav entry, and a link from the homepage if it fits.

Deliberately **not** in the first release: search, tag pages, per-category
routes, cross-links from tips to places or blog posts, affiliate links, comments
or ratings. Each is an addition rather than a rewrite.

## Testing

The existing suite covers the auth layer only, and runs in workerd against D1.
Tips touch neither, so the meaningful check is `npm run build` — a bad
frontmatter field is a build failure, which is most of the safety net a content
collection needs. `npx astro check` covers the types.

## Decisions needed

1. **The name.** "Tips" is broad and a bit thin. Alternatives: **Recommends**,
   **Kit**, **What we use**, **Gear & apps**, **Favourites**. My preference is
   **"What we use"** as the nav label with `/tips` as the route — it says
   exactly what the section is and is hard to mistake for travel advice.
2. **The categories.** Proposed starting enum: `apps`, `gear`, `home`,
   `travel`, `outdoors`. Do you want `books`/`media`? Should `home` and `travel`
   be separate, given a camper setup is arguably both?
3. **Whether a tip is one product or a themed list.** Two workable shapes: one
   file = one recommendation ("Komoot"), or one file = a themed roundup ("Five
   apps we use for trips"). The schema above assumes the first; roundups can
   still exist as prose but their frontmatter facts panel would be empty. Pick
   one as the default so the index looks consistent.
4. **Images.** Blog posts use absolute `featured_image` URLs from an external
   host. Do tips follow the same convention, use `public/`, or go image-free
   with a category icon instead? Image-free is fastest and probably fine for an
   app recommendation.
5. **The verdict field.** Is a three-way `love-it | good | mixed` useful, or is
   everything here implicitly a recommendation and the field just noise? A
   related question: do we ever write about something we *don't* recommend?
6. **Attribution.** Do individual tips say whether it's Mac's or Wen's
   recommendation, or does the site speak with one voice?
7. **Homepage placement.** Should featured tips surface on `/`, or is the nav
   entry enough for the first release?
