# Tags

One vocabulary across places, tips and blog posts. A tag lives once in the
`tag` table and is linked through `entry_tag`, `tip_tag` and `blog_post_tag`,
so "Dog friendly" on a place, a tip and a post is the same tag. Normalisation
(`src/lib/tags.ts`) makes "dog-FRIENDLY" land on the existing label.

## Pages

- `/tags/[slug]` lists everything the visitor may see with that tag, in three
  sections: places & activities (a map and cards), tips, then blog posts. Empty
  sections are left out. Rendered on request, since private places and drafts
  depend on the session.
- The label comes from what the visitor can see, not from the `tag` table, so a
  tag used only on hidden things 404s just like a tag that does not exist.
- `/places/tags/[slug]`, the earlier places-only page, 301s here.
- Every tag chip (`TagChips.astro`) links to `/tags/[slug]`. The list pages
  (`/places`, `/tips`, `/blog`) keep their own `?tag=` filters for narrowing
  one kind of thing.
