# Trips

A trip is a packing list and a timeline: what you took, and what you did with
it, day by day. It is the third feature to lean on the other two —
[packing lists](./packing-lists.md) supply the first, and
[places](./places.md) are what the second points at.

Unlike either of them, a trip is **private by default and always**. There is no
`visibility` column anywhere in the feature; the only way somebody else sees a
trip is being put on it.

## The shape of it

| Table | Holds |
| --- | --- |
| `trip` | Title, frozen slug, description, and the two ISO dates |
| `trip_member` | Who else may read it, and whether they may write |
| `trip_packing_item` | The trip's own copy of what to pack, with tick state |
| `trip_event` | One dated row per thing done, planned or stayed in |

### Why the timeline is a flat list

The obvious model is a day with things in it. It is wrong, because a day is not
the unit anything happens in.

Three nights on one campsite is *one* fact, not three. The waterfall on day one
and the via ferrata on day two are two more, and they overlap the campsite
rather than belonging to it. Force that into day-shaped slots and either the
campsite is duplicated across its nights — where renaming it means three edits,
and one of them will be missed — or the days become children of the stay, which
is worse the moment a day trip crosses back to the car.

So `trip_event` is flat, and dated. A row has a `start_date` and, if it spans
nights, an `end_date`:

```
stay      Camping Vall de Núria   12 June → 15 June
activity  Salt del Sallent        12 June
activity  Via ferrata de Centelles 13 June
```

Nothing stops two rows sharing a day, because two things do happen in a day.
Nothing stops two stays overlapping either — the night you arrive somewhere is
often the night you were nominally still booked elsewhere.

`position` orders rows that share a date. A date alone cannot: the waterfall
came before dinner, and neither has a clock time worth inventing.

`src/lib/trips-view.ts` turns that flat list back into days for rendering. Its
`buildTimeline` walks every date in the trip's span and, for each one, collects
the events that *begin* that day and separately the stays that merely *cover*
it. That is why the page says "Camping Vall de Núria" once, on the day you
arrive, and "Still at Camping Vall de Núria" on each day after.

Days with nothing in them are rendered too. A gap in a trip is information.

### Why events point at entries

`trip_event.entry_id` is the whole reason the feature is worth building on top
of Places rather than beside it. An event either refers to a saved location or
activity, carries its own `title`, or both:

- **Entry only** — the event is named after the place, and links to it.
- **Title only** — "drive to the ferry" is worth a row and will never be a
  place.
- **Both** — the title wins, which is how "second look at the waterfall" reads.

The reference is `on delete set null`, not cascade. Deleting a place must not
delete a day of a trip that happened: the title and note still say what was
done, and the link simply goes.

Events may only point at entries the editor can see — public ones, or their own
— which is the same rule as `places.canView`, checked in `assertEntries`.

### Why packing is copied, not referenced

`trip_packing_item` holds text, not a foreign key to `packing_list_item`.

A packing list is a template. The trip's list is a working copy: ticked off,
added to on the way to the airport, pruned when the forecast changes. Those are
different objects with different lifetimes, and sharing rows would mean editing
a template two years later silently rewrote the history of a trip that already
happened.

`source_list_id` remembers where an item came from, so the trip can say "from
Alpine day hike" — `on delete set null`, for the same reason as above.

Importing is additive and repeatable: pull in a list, add a few things by hand,
pull in another. Items append after the highest existing `position`, not after
the count, because a delete leaves a gap and reusing a position would tie the
sort.

### Options are answered at import time

A packing list can carry options — "Cooking", "Wild camping" — and each item is
tagged with none, one or several of them. The list's own rule is that an
untagged item is always shown and a tagged one is shown when *any* of its
options is on; the import applies exactly that rule, once, and then bakes the
result in.

It has to be once rather than ongoing, because the trip owns its copy the
moment it is made: the items get ticked off and edited, so a toggle left live
on the trip would have nothing coherent to switch. Answering the questions is
part of choosing the list, which is also where the answer is actually known.

Two spellings, because a caller usually has nothing to say about options:

```jsonc
{ "listIds": ["…"] }                          // everything on the list
{ "lists": [{ "id": "…" }] }                  // the same thing
{ "lists": [{ "id": "…", "optionIds": [] }] } // only the untagged items
{ "lists": [{ "id": "…", "optionIds": ["…"] }] }
```

Note that an absent `optionIds` and an empty one mean different things: absent
is "no filtering", empty is "nothing optional". The option checkboxes in the UI
start from each option's `defaultOn`, so the common case is one click.

**Packing is not part of the trip's `PATCH`.** The trip editor replaces the
whole timeline on save, which is right for events and wrong for packing: those
rows carry tick state, and a wholesale replace would untick a list somebody is
halfway through. So packing has its own routes, and its own panel on the trip
page, wired live.

## Photos

Two places, one mechanism. A trip has a gallery of its own, and every timeline
entry has its own photos — a trip of pictures with nowhere to put them was the
main thing missing from the first cut.

Rows live in `trip_photo`, which points at a trip always and at an event
sometimes:

```
trip_photo(id, trip_id, event_id, url, caption, width, height, position)
```

One table rather than two because the two are the same thing seen from
different distances, and a single table means one release path, one cap check
and one query when a trip is deleted. `event_id IS NULL` is the trip's own
gallery; the first of those is the cover on the card.

All of the machinery is `docs/features/photo-uploads.md`'s — the route, the
bucket, the ledger, the on-device resize, the quota. Nothing here is new; see
that document for how a file becomes a URL.

Two consequences worth knowing about:

**Timeline entries keep their ids across an edit.** `update` used to delete
every `trip_event` row and write the new ones, which was fine when an event was
its own fields and nothing else. It is not fine when photos hang off the row:
every save would orphan them. So the editor sends each entry's id back, `update`
upserts, and only entries that really went are deleted. An id is honoured only
if it already belongs to *this* trip — otherwise sending someone else's id would
move their entry onto your trip — and a repeated id in one payload is refused.

**A photo can be on a trip and on a place at once**, which is the obvious thing
to do with a picture of a waterfall you visited. So `releaseUploads` is asked
about both tables before an object is deleted; dropping a photo from a trip
leaves the place's copy alone.

## Sharing

Two levels, one table.

| Role | May |
| --- | --- |
| `owner` | Everything, including sharing and deleting. Not stored — it *is* `trip.user_id` |
| `editor` | Read and write the trip, its timeline and its packing |
| `viewer` | Read |

The owner is deliberately not a `trip_member` row. A row can be deleted; an
owner cannot be demoted or removed, and giving them a row invites a state where
a trip has nobody who can manage it. `membersFor` synthesises the owner's entry
when it builds the list.

Every decision goes through four functions in `src/lib/db/trips.ts`:

```ts
roleFor({ ownerId, memberRole }, viewer)  // 'owner' | 'editor' | 'viewer' | null
canView(role)                             // role !== null
canEdit(role)                             // owner or editor
canManage(role)                           // owner alone
```

No page, route or template compares `user_id` itself — the same discipline as
Places, and what makes a change to sharing a change to four functions rather
than a search across the codebase.

`roleOf(tripId, viewer)` is the single-query version every write starts from,
and `viewerRole` folds the membership lookup into the same statement as the
trip, so an access check is never a second round trip.

**Admin is not an exception.** The site's admin is not a member of other
people's holidays, and `roleFor` gives them nothing.

### Adding somebody

By the email they sign in with, because that is the only handle one person has
for another here. Re-adding changes the role rather than failing, which is how a
viewer is promoted to an editor.

An email nobody has signed in with is refused with a message that says so. That
is an existence check on an address, which is normally worth avoiding — but
only the owner can reach it, they are choosing a specific person, and "nothing
happened" would read as a bug.

Anybody may remove *themselves*: leaving a trip needs no permission. Only the
owner may remove anybody else, and nobody may remove the owner.

## Access answers

A trip that does not exist, one shared with somebody else, and one the visitor
may read but not edit are all answered identically — `null` from the read
functions, 404 from the routes. Otherwise the difference between them tells you
which ids are real.

## Files

| Path | Role |
| --- | --- |
| `src/lib/db/trips.ts` | Access, reads, writes, sharing, packing |
| `src/lib/trips-constants.ts` | Limits, kinds, roles and the date helpers |
| `src/lib/trips-view.ts` | `buildTimeline` — the flat list turned into days |
| `src/lib/trips-payload.ts` | Untrusted JSON to `TripInput` |
| `src/pages/trips/` | Index, `new`, `[slug]`, `[slug]/edit` |
| `src/pages/api/trips/` | `index`, `[id]`, `[id]/packing`, `[id]/members` |
| `src/components/Trip*.astro` | Card, form, event row, timeline, packing, members |
| `src/lib/photo-editor.ts` | The shared photo editor, also used by places |
| `test/trip-photos.test.ts` | Photos: where they land, and when they are released |
| `test/trips*.test.ts` | The database layer, the routes and the timeline |

## Dates

ISO days (`2025-06-12`) as `TEXT`, never timestamps. A trip is a range of days;
one you are still planning has no time zone, and one recalled from a photo
should not pretend to a clock. It matches `entry_visit.visited_on`.

Everything in `trips-constants.ts` that touches them works in UTC, so a walk
across a clock change cannot drift a day. ISO dates also sort as text, which is
what lets `timelineRange` find the span with a plain string comparison.

`isIsoDate` validates by round-tripping through `Date` rather than trusting the
regex, so `2025-02-31` is refused instead of quietly becoming March.

## API

All of it requires a session, and answers `{ error }` on failure.

| Route | Does |
| --- | --- |
| `POST /api/trips` | Creates. Takes the timeline and the initial packing together |
| `PATCH /api/trips/:id` | Replaces details and the whole timeline. Editors and owners |
| `DELETE /api/trips/:id` | Owner alone |
| `POST /api/trips/:id/packing` | Appends items and/or copies in whole lists |
| `PATCH /api/trips/:id/packing` | Ticks one item off |
| `DELETE /api/trips/:id/packing` | Removes one item |
| `POST /api/trips/:id/members` | Shares, by email and role. Owner alone |
| `DELETE /api/trips/:id/members` | Removes somebody, or leaves |

## Limits

In `trips-constants.ts`, so the browser can import them without pulling in
Drizzle. 500 packing items, 500 timeline entries, 90 nights on any one entry,
400 days of timeline rendered, 200 photos on a trip and 12 on any one entry.
None of them is a target — each is the point
past which the input is a mistake or an abuse rather than a holiday.

## What was left out

Worth having, deliberately not in the first cut:

- **Lightbox.** A photo on the timeline opens in a tab. A proper viewer with
  keys and swipes is a component, and one the whole site should share.
- **A trip's map.** Every event with an entry has coordinates, so the pins are
  already there; it is a page, not a schema change.
- **Trips on a place's page.** "Which trips did I use this place on" is a
  single query, and `trip_event_entryId_idx` exists to serve it.
- **Times of day.** `position` orders a day well enough, and inventing clock
  times for a holiday is how a timeline stops being written in.
- **Public trips.** The sharing table would carry it, but a trip write-up meant
  for strangers is a blog post, which this site already has.
