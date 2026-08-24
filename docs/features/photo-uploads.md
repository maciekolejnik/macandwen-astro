# Photo uploads

A photo on a place used to be a URL somebody pasted, which is fine for a
picture already on `media.macandwen.com` and useless for one still on a phone.
This is the other half: choose a file, and it ends up in the same `url` column.

## The shape of it

| Piece | Where |
| --- | --- |
| Bucket rules, keys, quota accounting | `src/lib/media.ts` |
| The route that takes a file | `src/pages/api/uploads.ts` |
| Serving uploads in local development | `src/pages/media/[...key].ts` |
| HEIC decode, resize, `putPhoto` | `src/lib/photo-upload.ts` |
| The editor: rows, ordering, batch upload, measuring | `src/lib/photo-editor.ts` |
| One row's markup | `src/components/PhotoRow.astro` |
| The ledger | `upload` in `src/lib/db/schema.ts`, migration `0010` |
| Limits | `src/lib/places-constants.ts` |

**The model does not change.** `entry_photo.url` holds an uploaded URL exactly
as it holds a pasted one, and nothing downstream — validation, the card, the
map popup, the share image — knows which it was. Uploading fills the URL field
in; it is not a second kind of photo. That is why this could land after the
editor rather than before it, and why the only new table is a ledger that has
nothing to do with entries.

## Resizing happens on the device

A phone shoots 4000 px wide; the widest this is ever drawn is a full-width hero.
A `<canvas>` resize to 2000 px and `toBlob(…, 'image/webp', 0.82)` turns a 5 MB
photo into roughly 300 KB before it leaves the device — a faster upload as well
as a smaller object, and it means the Worker never handles a large file.

The alternatives were worse: `sharp` is native and does not run on Workers, and
Cloudflare Images is a paid product for a problem this size.

**HEIC is decoded in wasm when the browser will not.** An iPhone shoots HEIC by
default, so it is the most likely photo anyone has, and only Safari can decode
it — Chrome and Firefox have no HEIC support at all and are not adding any.
`createImageBitmap` is the test: if it throws, `heic-to` (libheif compiled to
wasm) is imported dynamically, the file is decoded to a JPEG in software, and
the resize proceeds as normal.

The import is dynamic because the bundle is about 3 MB with the wasm inlined.
Nobody pays for it up front: Safari users and anyone uploading a JPEG never
fetch the chunk. Decoding in software takes a few seconds for a large photo and
runs on the main thread, so the row says what is happening while it does. If
that ever becomes a problem the decode moves to a worker; it is not worth the
plumbing for one photo at a time.

Whatever comes out is still re-encoded to WebP, so nothing HEIC-shaped reaches
the bucket. The server's allowlist (WebP, JPEG, PNG, AVIF) is the backstop for
anything that does not come through the editor.

**The resize is also the measurement.** The canvas knows the dimensions it just
wrote, so `entry_photo.width`/`height` are filled without loading the photo back
— see the photo dimensions section of `places.md` for why those columns exist.

**A batch is uploaded one at a time.** The file input takes a multiple
selection — coming back from a trip with thirty photos and adding them one
click at a time is thirty rounds of the same four gestures — and the first file
fills the row whose Upload button was pressed while the rest each get a row of
their own.

They then upload sequentially, not in parallel. The resize is canvas and wasm
work on the main thread, so twenty concurrent decodes would lock the tab for
the length of the whole batch and finish no sooner; one at a time also lets
each row's status line describe what is actually happening. A file that fails
marks its own row and the batch carries on, because losing twenty-nine good
photos to one corrupt one would be a poor trade. Anything over the per-entry
cap is refused before it is sent rather than at the end of a long upload.

## Who uses it

Places first, trips second, and neither of them owns it.

`attachPhotoEditor` is handed a `<ul>`, a `<template>`, an Add button and a
ceiling, and wires up everything between a file on a phone and a URL in a field.
A place's editor is one instance; a trip runs one for its own gallery and one
for every timeline entry on the page, which is why nothing in there is found by
`id` and why the whole thing is a closure rather than a module of globals.

The measurement cache is the single exception — module-level, shared by every
instance. Putting the same photograph on the trip and on the day it was taken is
the obvious thing to do, and it should cost one `Image.decode` rather than two.

`POST /api/uploads` never learned about any of this. It takes a body, checks the
session, the type, the size and the quota, and answers with a URL; trips reuse
it unchanged.

## Keys

```
images/places/<user id>/<uuid>.webp
```

`images/posts/<slug>/…` is the bucket's existing convention for the blog, so
places get their own prefix beside it.

**Trips upload under that same prefix**, which is now a slight lie in the name.
It stays that way on purpose: `keyForUrl` decides what may be deleted by testing
for this prefix, so renaming it would strand every URL already saved and put
those objects beyond the reach of the release path forever. The prefix is a
storage detail, not a statement about what the photo is of.

**The name is random.** Two people uploading `IMG_1234.jpg` must not collide,
and a guessable key on a public bucket is a way to read a photo before its entry
is published.

**The entry id is not in the path**, which is the one place this departs from
the original sketch. A photo is uploaded while the entry is still being written
and has no id yet; putting one in the key would mean moving objects on save for
a tidiness nobody ever sees. The owner is there instead, so the bucket can be
read by prefix without a database to hand.

## Limits

Every entry belongs to someone and every photo costs storage the site pays for,
so the ceilings are stated rather than left to good manners.

| Limit | Value | Why |
| --- | --- | --- |
| Photos on a place | 20 | Twenty pictures of a lake is already more than anyone scrolls |
| Photos on something to do | 50 | A route is a sequence and the pictures *are* the description — the col, the crux, the hut at the end |
| Photos on a hybrid | 50 | It is an outing with a place in it; the stricter half should not win |
| One upload | 10 MB | Thirty times what the resize produces — the ceiling that stops a session cookie being a way to fill a bucket, not a quality limit |
| Per person, total | 100 MB | Several hundred photos at the size the resize produces |

Every row above except the per-upload cap is waived for admins — see below.

**None of the per-person limits apply to an admin** — not the photo caps and
not the storage quota. They exist to stop one entry becoming somebody's photo
album and to keep the site's storage bill from being any one user's to spend,
and the person who owns the site is not one of the parties they protect anyone
from. The editor drops the caps too, so the Add button never runs out and the
hint does not quote numbers that do not apply.

Two things still hold for an admin: the 10 MB per-upload cap, which is about not
streaming half a gigabyte through a Worker rather than about rationing, and
every correctness rule on a photo — scheme, length, dimensions. The exemption is
from rationing, not from validity. It is also deliberately separate from
`canPublish` in the editor, although both are admin-only today: publishing is
editorial and the caps are about storage, and one flag for both would be wrong
the first time they diverge.

The per-entry caps are enforced in `normaliseInput`, not only in the editor: the
API is a public surface, and this is the limit that stops one entry becoming
somebody's photo album. Raising the activity cap to fifty is also what forced
photo inserts to be chunked — D1 allows 100 bound parameters per statement and a
photo row binds seven, so fifty rows in one insert fails at the driver.

**The quota is per person, not per site.** Storage is the one thing a single
account can spend without limit, and the photos of somebody who has been adding
places for years should not be squeezed by somebody who uploaded a camera roll
last week.

**It is racy, on purpose.** Two uploads in flight read the same total, so a
person can end up slightly over. Serialising them would mean a lock for a
one-person-at-a-time form, and the worst case is a few hundred kilobytes over a
hundred-megabyte line.

## The `upload` ledger

```
key (pk), user_id → user.id (cascade), bytes, content_type, created_at
```

R2 can say what an object costs but not who wrote it, and asking it that
question means listing a prefix and summing — a request that gets slower with
every photo, asked on every upload. A row per object makes the quota one indexed
`sum`.

**Keyed by the object key**, which is what keeps the two stores reconcilable: a
future sweep can list the prefix and delete whatever has no row here, with no
second identifier to join on.

**Not linked to `entry_photo`.** The upload exists before the entry does, so a
foreign key would have nothing to point at at the moment it is most needed. The
price is that an upload nobody ever saved still counts against its owner — which
is honest, because it really is in the bucket.

The row is written *after* the object, so it never claims storage that does not
exist; charging someone for a failed upload is the worse way to be wrong.

## Deleting, which is the actual work

`entry_photo` rows cascade. R2 objects do not, and nothing else is ever going to
notice one was left behind. So every path that drops a photo says so:

| When | What happens |
| --- | --- |
| An edit drops a photo | `update` reads the URLs before the batch replaces them and releases what is gone |
| An entry is deleted | `remove` reads them first, deletes, and only then releases — a refused delete must not take the photos of an entry that is still there |
| An account is deleted | better-auth's `beforeDelete` hook empties the bucket, because `upload` cascades a moment later and takes the record of what to empty with it |

Two rules run through all of it:

- **Only ours.** `keyForUrl` answers null for anything outside `images/places/`,
  so dropping a pasted link — including one on the media domain that belongs to
  a blog post — deletes nothing.
- **Only if unreferenced.** The same URL can sit on two entries, copied from one
  to the other. The database is asked, *after* the rows have gone, whether
  anything still points at it.

Failures are swallowed. An object that outlives its row costs a fraction of a
cent; a save that fails because a delete did costs somebody their edit. The row
goes either way — charging someone for an object we failed to delete is the one
outcome with a victim.

**What this does not catch: abandoned uploads.** Choose a file, then close the
tab, and the object stays with a ledger row against your quota and no entry
pointing at it. That is the accepted cost of uploading on pick rather than on
save, which is what makes the thumbnail appear immediately and the save
instant. It is bounded — it counts against the person who did it, so it cannot
grow without limit — and the fix, when it is wanted, is a scheduled sweep over
the prefix deleting objects whose rows are older than a day and that no
`entry_photo` references. Written down rather than built, because a job that can
delete real photos when its query is wrong should wait until there is a reason
for it.

## Local development

The bucket is public at `media.macandwen.com` in production, so stored URLs
point straight at the CDN and the Worker never serves a photo. Locally the R2
binding is a Miniflare simulation with no domain in front of it, so
`MEDIA_BASE_URL` is left empty in `.dev.vars` and the site serves its own
uploads from `/media/…`, scoped to the upload prefix.

The URL stored is **absolute either way** — the site's own origin stands in for
the bucket domain. A photo that was sometimes relative would mean every reader
learning about the difference, including the validation that insists a photo
link starts with `http`.

## Tests

`test/uploads.test.ts` covers the route (auth, the format allowlist, the size
cap, the per-person quota), the key shape, and every deletion path — including
the two refusals that matter: a pasted link is never deleted, and neither is an
object another entry still points at. `test/delete-user.test.ts` covers the
account-deletion hook, and `test/places.test.ts` the per-kind photo caps.

## The About carousel

`images/about/` is the one prefix in the bucket that nobody uploads to through
the site. Whatever is sitting there — put it in with `wrangler r2 object put` —
is what fades across the top of `/about`, in key order, so a numeric prefix
steers the sequence and adding a photo needs no deploy.

That is what costs `/about` its prerendering: the list is read at request time
rather than baked in. A fair price for one small page, and cheaper than an
admin screen for something touched twice a year. An empty prefix renders no
carousel at all rather than an empty frame.

`READABLE_PREFIXES` is why `/media/[...key]` serves these as well as uploads —
again only in development, where nothing else fronts the bucket.

The rotation is a cross-fade between stacked images every five seconds. It
stops while the tab is hidden, while the pointer is over it, and while focus is
inside it; `prefers-reduced-motion` stops the automatic part, though the dots
still work for anyone who wants to move through by hand.
