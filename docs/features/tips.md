# Tips

A section for the things we recommend: apps we use, gear that earned its place
in the bag, products worth the money, the way our setup is put together. Less
"here is what we did on Saturday" than the blog, less structured than places — a
small pile of opinions with enough shape to be browsable.

Status: **Built, in D1.** Tips started as a Markdown content collection and moved
into the database before the first real one was written, so that writing a tip
needs a browser rather than a PR. The blog is to follow the same path. Everything
under [Future deliverables](#future-deliverables) remains outstanding.

**The guiding constraint is that we do not yet know what a tip looks like.** We
have an idea of the first few and no idea of the tenth. So the design below is
deliberately thin: the smallest thing that can hold real content, chosen so that
every likely next step is an addition rather than a rewrite.

## Why a table, not files

The first version was a `tips` content collection — one Markdown file per tip,
prerendered, no database. That was right for a section written by us and read by
everyone, and it stopped being right for two reasons:

- **Publishing needed a PR.** Writing a tip should be something either of us can
  do from a phone, not a commit, a review and a deploy.
- **Tags are a shared vocabulary.** Places keep theirs in D1, keyed by slug, so
  that "Dog friendly" on a place and on a tip are the same tag. Frontmatter tags
  could only match by convention.

The body stays **Markdown**, stored as text and rendered on request. It is never
converted to HTML in the database, so a tip exports as the same file it would
have been.

Tips and blog posts get **separate tables** rather than one `post` table with a
`kind` column. They share most of their shape today, but they are expected to
diverge — a tip has a link and a review date, a post has an activity date and
will likely link to a trip — and separate tables let each change without the
other. What they genuinely share is code, not rows: the Markdown renderer
(`src/lib/markdown.ts`), tag normalisation (`src/lib/tags.ts`) and the tag input.

## The model

```ts
tip     (id, slug, title, summary, body, link, featured_image,
         status, reviewed_on, author_id, created_at, updated_at)
tip_tag (tip_id → tip, tag_slug → tag)
```

Decisions packed into that:

**Tags, not categories.** A category enum forces a taxonomy to be invented
before the content exists, and the first tip that is both "app" and "travel"
breaks it. Tags cost nothing and the ones that recur will tell us what the
categories should have been. `tip_tag` points at the same `tag` table as
`entry_tag`, and an existing tag's label wins, so typing "dog-FRIENDLY" lands on
the "Dog friendly" a place introduced.

**`reviewed_on`, set by hand and required.** A recommendation is a live claim —
what matters is when we last stood behind it, not when we first wrote it. It is
deliberately *not* the row's modification time: fixing a typo is not a
re-endorsement. The index sorts on it, and a stale date is a visible prompt to
revisit.

**Draft or published.** A draft is visible to admins only, in the list (with a
badge) and on its page; to anybody else it does not exist, and its URL answers
404. That doubles as the preview: an admin sees the page exactly as it will be.

**Any admin edits any tip.** These are the site's recommendations, not one
person's entries, so unlike a place there is no ownership rule. `author_id` is
recorded and set to null if the account goes; the tip stays.

**The slug is derived from the title once and frozen**, like a place's, so a
retitled tip keeps its links. `new` is reserved.

**One image, optional.** It is the hero on the tip and the thumbnail on the list.
The collection had a separate `small_image`; nothing needed it.

**No verdict field, no type field.** A roundup is a tip with prose and no link; a
single product is a tip with a link. Both render through the same template.

### Rendering

`renderMarkdown` uses the same remark/rehype family as Astro's own content
pipeline (GFM included), so text reads the same whichever side of the move it
is on. Raw HTML is allowed through, then sanitised with GitHub's rules plus
`<iframe>` from an allowlist of hosts (`EMBED_HOSTS`: YouTube and Strava) — only
admins write, but a stolen admin session should not become a stored script on
every visitor's page. Embeds are lazy-loaded.

The editor's preview posts to `/api/markdown-preview`, which runs the same
function, so the preview cannot disagree with the published page.

### Routes

- `/tips` — published tips, most recently reviewed first; admins also see drafts
  and a "Write a tip" button. `?tag=<slug>` filters.
- `/tips/[slug]` — one tip: the rendered body, its link, tags and an Edit link
  for admins.
- `/tips/new`, `/tips/[slug]/edit` — admin only; anybody else gets a 404, as for
  `/places/types`.
- `POST /api/tips`, `PATCH`/`DELETE /api/tips/[id]`, `POST /api/markdown-preview`
  — admin only, each re-checking the role in `src/lib/db/tips.ts` so a route
  that forgets is still refused.

All are server-rendered: they read D1 and the session. Edge caching of published
pages is a possible later step; with a handful of tips it is not worth the
invalidation logic yet.

### The editor

Title, summary, a Markdown body with Write/Preview tabs, link, image, tags, the
reviewed date and a Published checkbox. **Insert photo** uploads through the
same `/api/uploads` route and on-device resize as places, then drops
`![](url)` at the cursor; the image field has its own Upload button. An upload
that ends up unused is not cleaned up — admins have no quota, and the bucket
keeps the object — which is a known gap rather than a decision.

### The index with mixed cards

Because the image is optional, some cards have a picture and some do not. The
index is a **single-column list of compact rows** rather than the blog's
image-led grid: title, summary, tags, date, with a small thumbnail on the left
only when one exists. A row without a thumbnail is a shorter row, not a hole.
The title link is stretched over the card so the tag chips can be links too.

The detail page's hero is conditional for the same reason: with an image the
page opens on the blog's hero over a transparent header, and without one it
opens on a plain heading. Either way the back link sits above the title.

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

## Testing

`test/tips.test.ts` covers who sees drafts, ordering and the tag filter, admin-only
writes, the frozen and de-duplicated slug, tags shared with places, validation
(including `javascript:` links), the API's 401/403/201, and the sanitiser keeping
allowed embeds while dropping scripts, handlers and unknown iframes.

## Future deliverables

- **The blog moves to D1** the same way, in its own `blog_post` table, with an
  import of the existing Markdown files.
- **One tag page** at `/tags/[slug]` across places, tips and posts.
- **Export**: an admin route that downloads every tip and post as Markdown with
  frontmatter.
- **A fixed category enum**, derived from whichever tags actually recur.
- **Cross-links**: a tip pointing at a place, a blog post pointing at a tip.
- **Featured tips on the homepage**, once there are enough to choose between.
- **Search**, if the index outgrows a single scrollable list.
