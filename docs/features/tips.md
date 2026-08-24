# Tips

A section for the things we recommend: apps we use, gear that earned its place
in the bag, products worth the money, the way our setup is put together. Less
"here is what we did on Saturday" than the blog, less structured than places — a
small pile of opinions with enough shape to be browsable.

This document is the design and the plan. It is written before the code, so
everything below is a decision with its reasoning attached rather than a
description of what exists.

Status: **Built, and empty.** The collection, both routes and the nav menu have
landed; the section has no content in it yet. Three sample tips were written
while building to check the schema against genuinely different content, and have
since been removed — they were scaffolding, not things we had actually decided
to recommend. Everything under [Future
deliverables](#future-deliverables) remains outstanding.

**The guiding constraint is that we do not yet know what a tip looks like.** We
have an idea of the first few and no idea of the tenth. So the design below is
deliberately thin: the smallest thing that can hold real content, chosen so that
every likely next step is an addition rather than a rewrite. Where a richer
option was tempting, the reason it was deferred is recorded rather than
discarded.

## The shape of the problem

A tip is not a uniform record. "Komoot for route planning" wants a link and a
price. "Our camper kitchen setup" wants photos and three paragraphs. "Merino
base layers" wants a brand and a size note. Any schema wide enough to hold all
three is mostly null columns; any schema narrow enough to be honest excludes the
next tip we want to write.

That is the argument for **content files, not a database table.** It is worth
stating explicitly, because packing lists and places both went the other way:

| | Blog / **Tips** | Packing lists, places |
| --- | --- | --- |
| Who writes it | Us, in an editor, in Markdown | Users, in a form, in the browser |
| Shape | Freeform prose | Fixed fields, queried and filtered |
| Needs a session | No — fully prerendered | Yes — owner, visibility, edits |
| Cost of a new field | Add to the Zod schema | Migration, API, form, tests |

Tips are authored by us and read by everyone. Nothing about them needs a row.
So: **a `tips` content collection alongside `blog`, one Markdown file per tip,
prerendered.** No `DB` binding, no auth, no API routes, no migrations.

The escape hatch, if tips ever become user-submitted or need ratings from
signed-in visitors, is the one the blog would use: keep the Markdown as the
content and add a table only for the interactive part. Nothing here forecloses
that.

## The model

### One collection, a deliberately small schema

```ts
const tips = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/tips' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    tags: z.array(z.string()).default([]),
    link: z.url().optional(),
    featured_image: z.url().optional(),
    small_image: z.url().optional(),
    updated: z.string(),
  }),
});
```

Four decisions are packed into that.

**Tags, not categories.** A category enum forces a taxonomy to be invented
before the content exists, and the first tip that is both "app" and "travel"
breaks it. Tags cost nothing, several can apply at once, and the ones that
actually recur will tell us what the categories should have been. If a fixed
taxonomy earns its place later, deriving it from tags we already use is easy;
un-inventing an enum after writing twenty files is not.

The price of free-form tags is typos — `camper` and `campervan` silently
becoming two things. That is a real cost and the reason to eventually promote
tags to an enum. For now, with one author and a handful of files, a build-time
warning is not worth the code.

**No verdict field.** Everything in this section is a recommendation; a field
that always reads "we like it" is noise. If we ever want to write about
something we *don't* recommend, the prose can say so, and the tag `avoid` costs
nothing.

**`updated`, not `publishdate`, and it is required.** A recommendation is a live
claim — what matters is when we last stood behind it, not when we first wrote
it. Making it required means the index can always sort, and a stale date is a
visible prompt to revisit the entry.

**Images are URLs**, matching the blog's convention exactly, and both are
optional so a tip about an app can exist without hunting for a picture. The
index must therefore look right with a mix of card types — see below.

**Nothing declares whether a tip is one product or a themed roundup.** The
schema does not need to know: a roundup is a file with prose and no `link`, a
single-product tip is a file with a `link`. Both render through the same
template, which is what "keep it flexible" buys.

**One voice.** No author field. The site speaks as "we".

### Routes

- `/tips` — the index: all tips, newest `updated` first, as cards.
- `/tips/[slug]` — one tip: the prose, plus its link and tags.

Both prerendered — no `export const prerender = false` anywhere in this feature.

Deliberately absent: tag pages, search, per-category routes, cross-links to
places or blog posts. Tags render as plain labels in the first release, not
links. Each of those is an addition later.

### The index with mixed cards

Because `featured_image` is optional, some cards have a picture and some do not.
A grid that leaves a grey box where the image would be looks broken. The plan is
a **single-column list of compact rows** rather than the blog's image-led grid:
title, summary, tags, date, with a small thumbnail on the left only when one
exists. A row without a thumbnail is a shorter row, not a hole.

The same problem reaches the detail page, where the blog's full-bleed hero has
nothing to show for an image-free tip. So the hero is conditional: with an image
the page opens on the blog's hero over a transparent header, and without one it
opens on a plain heading and a back link. Two layouts is less code than one
layout with a convincing placeholder.

## Navigation

This is the fourth section, and the nav bar is already at its limit: on a narrow
phone, "Blog · Packing · Places & activities" plus the auth link and the
Instagram icon is a squeeze before "Tips" is added. Adding a fifth item without
addressing this makes every page worse, so the nav change is part of this
feature rather than a follow-up.

**The plan: a hamburger menu below `sm`, the current inline row at `sm` and
above.** The section links collapse into a button that opens a panel; the logo
stays, and the auth link stays visible outside the menu — signing in is the one
action a visitor should never have to open a menu to find.

| Option | Verdict |
| --- | --- |
| **Hamburger below `sm`, inline row above** | Chosen. Conventional, no new dependency, and it keeps growing to six sections cheap. Desktop is untouched, so nothing that works today changes. |
| Horizontally scrolling nav row | No affordance — links off the right edge are invisible, and it degrades further with each section. |
| A "More" dropdown holding the overflow | Requires deciding which two sections are second-class, and the answer changes per visitor. |
| Shorten the labels ("Places", "Tips", …) | Worth doing anyway, but it buys one more item, not a structure. |

Two smaller notes fall out of it. **The section labels are declared once** in
`Layout.astro` and rendered twice, so the nav and the panel cannot drift apart
— which is also what keeps a rename like "Places & activities" → "The Map"
a one-line change. And the panel must work with the transparent header variant
used over hero images, so the open state needs a solid background rather than
inheriting the translucent one. Widths come from `Container`, so the panel lines
up with the nav above it.

The menu is a small amount of client-side JavaScript in `Layout.astro`: a toggle
button, a panel, closing on outside click and on `Escape`, `aria-expanded` on
the button. No island, no framework.

**Not doing:** the panel does not list individual tips or tags. A nav item that
expands into a mini table of contents is a nice idea, but it means the nav reads
content, which pulls a collection query into every page's layout for a section
with under ten entries. `/tips` is one click away and can show everything
properly. Revisit if the section grows past the point where a flat index stops
being browsable.

## Plan

All five steps have landed.

1. The `tips` collection in `src/content.config.ts`.
2. The nav change: hamburger below `sm`, section labels declared once. The
   section links and social icons now live in one array in `Layout.astro` and
   are rendered twice — inline above `sm`, in the panel below it — so a sixth
   section is one edit.
3. `/tips` index and a `TipCard` component.
4. `/tips/[slug]` detail page.
5. Three sample tips, written to be genuinely different from each other — one
   app (`link`, no image), one product (no `link`, no image), one setup
   write-up (image, no `link`) — because that is what tests whether the thin
   schema holds. It did: nothing wanted a field that is not there. They have
   since been deleted, having served their purpose; the first real tip is still
   to be written.

Until then `src/content/tips/` holds only a `.gitkeep`, because the glob loader
warns when its base directory is missing. Astro also warns that the collection
is empty, and `/tips` renders its empty state. Both go away with the first tip;
neither fails the build.

## Testing

The existing suite covers the auth layer only and runs in workerd against D1.
Tips touch neither, so the meaningful check is `npm run build`: bad frontmatter
is a build failure, which is most of the safety net a content collection needs.
`npx astro check` covers the types. The nav change is the part with real
regression risk — it touches every page — so it wants a manual pass at both
breakpoints, over a hero image and over a plain header.

## Future deliverables

Recorded so the choices above read as deferrals rather than omissions.

- **Tags become links**, then tag pages at `/tips/tag/[tag]`.
- **A fixed category enum**, derived from whichever tags actually recur.
- **Cross-links**: a tip pointing at a place, a blog post pointing at a tip.
- **Featured tips on the homepage**, once there are enough to choose between.
- **Search**, if the index outgrows a single scrollable list.
