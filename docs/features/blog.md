# Blog

Trip reports and longer write-ups. The blog is the oldest part of the site, and
the main thing visitors come for.

Status: **Built, in D1.** Posts were Markdown files in `src/content/blog`,
prerendered at build time. They moved into the database, following
[tips](./tips.md), so that writing a post needs a browser rather than a PR, and
so posts can share the site's one tag vocabulary.

## Model

`blog_post`, in `src/lib/db/schema.ts`, with tags in `blog_post_tag`. Posts get
their own tables rather than sharing one with tips, so either can grow columns
of its own. Rendering, tags, field rules (`src/lib/db/fields.ts`) and the
editor's parts are shared.

| Column | |
| --- | --- |
| `slug` | Derived from the title once and then frozen, so links survive a retitle. `-2`, `-3` on a clash; `new` is reserved. Imported posts keep their file names. |
| `title` | Required. |
| `summary` | Optional — most imported posts have none. |
| `body` | Markdown, rendered on request. Never stored as HTML, so it exports as the file it came from. |
| `featured_image` | Required. The hero on the post. An absolute URL, or a `/media/…` path for a local upload. |
| `thumbnail_image` | Optional. A different, usually tighter photo for the lists; the cover is used without one. Imported from the old `small_image`. |
| `status` | `draft` or `published`. Drafts are visible to admins only, and are a 404 to anybody else. |
| `published_on` | The date shown and sorted on. Set by hand, so an import keeps its date and fixing a typo does not move a post. |
| `activity_date` | Optional: when the trip happened. Often weeks before the write-up, so it is kept apart. Shown as "trip on …" when it differs from `published_on`. |

## Pages and API

- `/blog` and `/blog/[slug]` are rendered on request. `/blog?tag=` filters by tag; tag chips go to the shared
  `/tags/[slug]` page (`docs/features/tags.md`). Post cards (`BlogPostCard.astro`)
  show tag chips; the title link is stretched over the card so the chips can be
  links too, as on tip cards.
- `/blog/new` and `/blog/[slug]/edit` are the editor (`BlogPostForm.astro`), for
  admins. Anybody else gets a 404.
- `POST /api/blog`, `PATCH` and `DELETE /api/blog/[id]`. 401 signed out, 403 for
  a non-admin. The data layer (`src/lib/db/blog.ts`) re-checks the role itself.
- The homepage stays prerendered. Its recent posts are a server island
  (`RecentPosts.astro`), like the map, and only show published posts, even to
  an admin.

Every admin can edit every post. There is no ownership rule.

## Rendering

Bodies go through `src/lib/markdown.ts`, shared with tips. It is sanitised, and
iframes survive only from the hosts in `EMBED_HOSTS` (YouTube and Strava). There
are no `<script>`s, so Strava's script embed — a placeholder `div` plus
`embed.js` — cannot work. The import rewrote those as the iframe `embed.js`
would have produced: `https://strava-embeds.com/activity/<id>?style=…&token=…`.
The older iframe, `www.strava.com/activities/<id>/embed/<hash>`, is retired
(Strava answers 403 and forbids framing), so the import pointed those at the
same address too.

## The import

`scripts/import-blog-posts.mjs` read the Markdown files and wrote
`migrations/0017_import_blog_posts.sql`, one `INSERT` per post, because D1
refuses a single statement over 100 KB. Ids are derived from the slug, so
re-running the script gives the same file. Production receives the posts through
CI's migrate job, like any migration.

- `date` became `activity_date`, and `publishdate` became `published_on`. A post
  with only `date` uses it for both. A post with only `publishdate` has no
  activity date.
- Two Hugo shortcodes, left over from an older version of the site that
  Astro printed as text, were converted: `{{< youtube … >}}` to a YouTube
  iframe and `{{<ref "….md">}}` to a `/blog/…` link. The script refuses any
  other shortcode.
- All imported posts are published, with no author and no tags.

The Markdown files were deleted in the same change. The script stays as a record
of how the data was made; it has nothing to read any more.

## Tests

`test/blog.test.ts` covers:

- who sees drafts, ordering and the limit
- admin-only writes
- the two dates kept apart, and clearing the optional ones
- tags shared with tips
- validation
- the API's 401/403/201

## Future deliverables

- **Export**: an admin route that downloads every post and tip as Markdown with
  frontmatter rebuilt from the columns.
