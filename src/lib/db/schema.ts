import { relations, sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  primaryKey,
  real,
  unique,
} from "drizzle-orm/sqlite-core";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .default(false)
    .notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  role: text("role").default("user").notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  packingLists: many(packingList),
  packingListFavourites: many(packingListFavourite),
  entries: many(entry),
  entryVisits: many(entryVisit),
  trips: many(trip),
  tripMemberships: many(tripMember),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

/*
 * Application tables. Everything above is owned by better-auth and regenerated
 * by its CLI; keep app tables below that line so a regeneration is easy to diff.
 */

export const packingList = sqliteTable(
  "packing_list",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    isPublic: integer("is_public", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("packing_list_userId_idx").on(table.userId),
    // Serves the public listing, which always filters on `is_public` and falls
    // back to recency when two lists have the same number of favourites.
    index("packing_list_public_createdAt_idx").on(table.isPublic, table.createdAt),
  ],
);

export const packingListItem = sqliteTable(
  "packing_list_item",
  {
    id: text("id").primaryKey(),
    listId: text("list_id")
      .notNull()
      .references(() => packingList.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    // Explicit ordering: SQLite gives no row-order guarantee without it.
    position: integer("position").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("packing_list_item_listId_position_idx").on(table.listId, table.position),
  ],
);

export const packingListFavourite = sqliteTable(
  "packing_list_favourite",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    listId: text("list_id")
      .notNull()
      .references(() => packingList.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    // One favourite per user per list, and the natural lookup key for
    // "which of these lists has this user favourited".
    primaryKey({
      name: "packing_list_favourite_pk",
      columns: [table.userId, table.listId],
    }),
    // Counting favourites per list is the sort key of the public listing.
    index("packing_list_favourite_listId_idx").on(table.listId),
  ],
);

/**
 * A named yes/no choice within one list — "Cooking", "Wild camping" — that
 * decides whether the items tagged with it are shown. Independent rather than
 * a set of whole-list variants, so three questions describe eight trips
 * without eight copies of the tent.
 */
export const packingListOption = sqliteTable(
  "packing_list_option",
  {
    id: text("id").primaryKey(),
    listId: text("list_id")
      .notNull()
      .references(() => packingList.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    position: integer("position").notNull(),
    // Where the toggle starts for a visitor who has never touched it.
    defaultOn: integer("default_on", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("packing_list_option_listId_position_idx").on(
      table.listId,
      table.position,
    ),
  ],
);

/**
 * Which options an item belongs to. An item with no rows here is always shown;
 * one with several is shown when *any* of them is on.
 */
export const packingListItemOption = sqliteTable(
  "packing_list_item_option",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => packingListItem.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => packingListOption.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({
      name: "packing_list_item_option_pk",
      columns: [table.itemId, table.optionId],
    }),
    // Reading everything tagged with an option, for the reverse direction.
    index("packing_list_item_option_optionId_idx").on(table.optionId),
  ],
);

export const packingListRelations = relations(packingList, ({ one, many }) => ({
  owner: one(user, {
    fields: [packingList.userId],
    references: [user.id],
  }),
  items: many(packingListItem),
  options: many(packingListOption),
  favourites: many(packingListFavourite),
}));

export const packingListOptionRelations = relations(
  packingListOption,
  ({ one, many }) => ({
    list: one(packingList, {
      fields: [packingListOption.listId],
      references: [packingList.id],
    }),
    items: many(packingListItemOption),
  }),
);

export const packingListItemOptionRelations = relations(
  packingListItemOption,
  ({ one }) => ({
    item: one(packingListItem, {
      fields: [packingListItemOption.itemId],
      references: [packingListItem.id],
    }),
    option: one(packingListOption, {
      fields: [packingListItemOption.optionId],
      references: [packingListOption.id],
    }),
  }),
);

export const packingListItemRelations = relations(packingListItem, ({ one }) => ({
  list: one(packingList, {
    fields: [packingListItem.listId],
    references: [packingList.id],
  }),
}));

export const packingListFavouriteRelations = relations(
  packingListFavourite,
  ({ one }) => ({
    user: one(user, {
      fields: [packingListFavourite.userId],
      references: [user.id],
    }),
    list: one(packingList, {
      fields: [packingListFavourite.listId],
      references: [packingList.id],
    }),
  }),
);

/*
 * Places: locations and activities. See docs/features/places.md.
 *
 * One `entry` row per thing, with `location_detail` and `activity_detail` each
 * optional — an entry may have both, which is how a wild swimming spot is one
 * row rather than a lake and a swim that duplicate each other.
 */

export const entryType = sqliteTable(
  "entry_type",
  {
    id: text("id").primaryKey(),
    // Strictly 'location' | 'activity'. Scopes the vocabulary, and is a
    // different thing from `entry.kind`, which may also be 'both'.
    kind: text("kind").notNull(),
    slug: text("slug").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    // An emoji, and nullable on purpose: some types have no honest one. The UI
    // never renders it alone, so a missing icon costs nothing.
    icon: text("icon"),
    colour: text("colour"),
    position: integer("position").default(0).notNull(),
    isActive: integer("is_active", { mode: "boolean" })
      .default(true)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    unique("entry_type_kind_slug_unq").on(table.kind, table.slug),
    index("entry_type_kind_position_idx").on(table.kind, table.position),
  ],
);

export const entry = sqliteTable(
  "entry",
  {
    id: text("id").primaryKey(),
    // Derived from which detail rows exist: 'location' | 'activity' | 'both'.
    // A cache of the detail tables, rewritten on every save so a listing can
    // filter and badge without joining both of them.
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    // Derived from the name once and then frozen: a shared link should keep
    // working after a rename.
    slug: text("slug").notNull().unique(),
    description: text("description"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    visibility: text("visibility").default("private").notNull(),
    // The representative point: the pin, and what distance is measured from.
    lat: real("lat"),
    lng: real("lng"),
    // How literally to read that point: 'point' | 'area' | 'region'.
    extent: text("extent").default("point").notNull(),
    bboxMinLat: real("bbox_min_lat"),
    bboxMinLng: real("bbox_min_lng"),
    bboxMaxLat: real("bbox_max_lat"),
    bboxMaxLng: real("bbox_max_lng"),
    // How to reach that point: "toll road", "20 min walk in", "gate is
    // usually shut, park on the verge". It sits here rather than on
    // `location_detail` because it describes the point above it, and an
    // activity has a way in as much as a place does.
    access: text("access"),
    mapsUrl: text("maps_url"),
    rating: integer("rating"),
    // Bitmask: spring 1, summer 2, autumn 4, winter 8. 0 means any time, and
    // needs no special case in a filter: `seasons = 0 or seasons & ? != 0`.
    seasons: integer("seasons").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("entry_userId_idx").on(table.userId),
    // Serves the public listing, which always filters on visibility and orders
    // by recency.
    index("entry_visibility_createdAt_idx").on(table.visibility, table.createdAt),
    // Prefilters the map's bounding box.
    index("entry_lat_lng_idx").on(table.lat, table.lng),
  ],
);

export const locationDetail = sqliteTable("location_detail", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => entry.id, { onDelete: "cascade" }),
  typeId: text("type_id")
    .notNull()
    .references(() => entryType.id),
  // Free-form extras, stored as JSON text, rendered as a key/value list and
  // never queried in SQL — anything in here that wants filtering has earned a
  // column. It sits beside the type, because that is what decides which extras
  // a thing has: a hybrid's lake facts and swim facts are different sets.
  attributes: text("attributes"),
});

export const activityDetail = sqliteTable("activity_detail", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => entry.id, { onDelete: "cascade" }),
  typeId: text("type_id")
    .notNull()
    .references(() => entryType.id),
  // 'easy' | 'moderate' | 'difficult' | null for unknown.
  difficulty: text("difficulty"),
  // 'short' | 'half_day' | 'full_day' | 'multi_day' | null. Stored rather than
  // derived on read, so a filter can use an index.
  durationBucket: text("duration_bucket"),
  durationMinutes: integer("duration_minutes"),
  // Tri-state: 1 yes, 0 no, null not marked. "Unknown" and "not for small
  // children" are different answers.
  familyFriendly: integer("family_friendly", { mode: "boolean" }),
  distanceM: integer("distance_m"),
  ascentM: integer("ascent_m"),
  // See `locationDetail.attributes`.
  attributes: text("attributes"),
});

export const entryLink = sqliteTable(
  "entry_link",
  {
    id: text("id").primaryKey(),
    fromEntryId: text("from_entry_id")
      .notNull()
      .references(() => entry.id, { onDelete: "cascade" }),
    toEntryId: text("to_entry_id")
      .notNull()
      .references(() => entry.id, { onDelete: "cascade" }),
    // A fixed vocabulary, not free text: two people writing "parking" and
    // "park at" would stop the graph answering questions.
    relation: text("relation").notNull(),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    unique("entry_link_unq").on(
      table.fromEntryId,
      table.toEntryId,
      table.relation,
    ),
    index("entry_link_from_idx").on(table.fromEntryId),
    // Links are read from both ends: symmetric relations union the two
    // directions, and an asymmetric one still shows on the far entry.
    index("entry_link_to_idx").on(table.toEntryId),
  ],
);

export const entryPhoto = sqliteTable(
  "entry_photo",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => entry.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    caption: text("caption"),
    position: integer("position").notNull(),
    /** The photo's natural size, measured in the editor, so the page can
     * reserve the right box before the image loads. Nullable: a URL that
     * fails to load, and every row written before this existed, has none. */
    width: integer("width"),
    height: integer("height"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("entry_photo_entryId_position_idx").on(table.entryId, table.position),
  ],
);

export const entryVisit = sqliteTable(
  "entry_visit",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => entry.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // An ISO date, not a timestamp: a visit is a day, and one recalled from
    // memory should not pretend to a time zone.
    visitedOn: text("visited_on").notNull(),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    unique("entry_visit_unq").on(table.entryId, table.userId, table.visitedOn),
    index("entry_visit_entryId_idx").on(table.entryId),
    index("entry_visit_userId_idx").on(table.userId),
  ],
);

/**
 * Free-form labels, many per entry, from one vocabulary shared by everybody —
 * see docs/features/places.md. The slug is the identity: "Natural park",
 * "natural park" and "Natural-Park" are one tag, and the label is however it
 * was first written.
 */
export const tag = sqliteTable("tag", {
  slug: text("slug").primaryKey(),
  label: text("label").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

export const entryTag = sqliteTable(
  "entry_tag",
  {
    entryId: text("entry_id")
      .notNull()
      .references(() => entry.id, { onDelete: "cascade" }),
    tagSlug: text("tag_slug")
      .notNull()
      .references(() => tag.slug, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.tagSlug] }),
    // The tag page and the filter read from this end.
    index("entry_tag_tagSlug_idx").on(table.tagSlug),
  ],
);

export const entryRelations = relations(entry, ({ one, many }) => ({
  owner: one(user, {
    fields: [entry.userId],
    references: [user.id],
  }),
  location: one(locationDetail, {
    fields: [entry.id],
    references: [locationDetail.entryId],
  }),
  activity: one(activityDetail, {
    fields: [entry.id],
    references: [activityDetail.entryId],
  }),
  photos: many(entryPhoto),
  visits: many(entryVisit),
}));

export const locationDetailRelations = relations(locationDetail, ({ one }) => ({
  entry: one(entry, {
    fields: [locationDetail.entryId],
    references: [entry.id],
  }),
  type: one(entryType, {
    fields: [locationDetail.typeId],
    references: [entryType.id],
  }),
}));

export const activityDetailRelations = relations(activityDetail, ({ one }) => ({
  entry: one(entry, {
    fields: [activityDetail.entryId],
    references: [entry.id],
  }),
  type: one(entryType, {
    fields: [activityDetail.typeId],
    references: [entryType.id],
  }),
}));

/**
 * One row per object in the bucket, so a person's storage is a `sum` rather
 * than a listing of R2. Not tied to `entry_photo`: the file is uploaded while
 * the entry is still being written, and counts against its owner from that
 * moment whether or not the entry is ever saved.
 */
export const upload = sqliteTable(
  "upload",
  {
    /** The R2 key, which is also what makes rows and objects reconcilable. */
    key: text("key").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    bytes: integer("bytes").notNull(),
    contentType: text("content_type").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("upload_userId_idx").on(table.userId)],
);

export const uploadRelations = relations(upload, ({ one }) => ({
  user: one(user, {
    fields: [upload.userId],
    references: [user.id],
  }),
}));

export const entryPhotoRelations = relations(entryPhoto, ({ one }) => ({
  entry: one(entry, {
    fields: [entryPhoto.entryId],
    references: [entry.id],
  }),
}));

export const entryVisitRelations = relations(entryVisit, ({ one }) => ({
  entry: one(entry, {
    fields: [entryVisit.entryId],
    references: [entry.id],
  }),
  user: one(user, {
    fields: [entryVisit.userId],
    references: [user.id],
  }),
}));

/*
 * Trips: a packing list and a timeline, shared with the people who came along.
 * See docs/features/trips.md.
 */

export const trip = sqliteTable(
  "trip",
  {
    id: text("id").primaryKey(),
    // The creator. Kept out of `trip_member` on purpose: an owner cannot be
    // demoted or removed, so there is nothing about them worth a row that
    // could be deleted.
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Derived from the title once and then frozen, like `entry.slug`, so a
    // link shared with the people on the trip survives a rename.
    slug: text("slug").notNull().unique(),
    description: text("description"),
    // ISO dates, not timestamps: a trip is a range of days, and the one you
    // are still planning has no time zone. Nullable, because "next spring,
    // somewhere in the Pyrenees" is a trip worth starting.
    startDate: text("start_date"),
    endDate: text("end_date"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("trip_userId_startDate_idx").on(table.userId, table.startDate),
  ],
);

/**
 * Who else can see a trip, and whether they can change it. There is no
 * `visibility` column anywhere in the feature: a trip is private, and this
 * table is the whole of sharing.
 *
 * `role` is 'editor' — came along, may write — or 'viewer', which is the
 * read-only share. The owner is never in here; see `trip.userId`.
 */
export const tripMember = sqliteTable(
  "trip_member",
  {
    tripId: text("trip_id")
      .notNull()
      .references(() => trip.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    // Who added them, for a members list that can say so. Nullable because the
    // inviter's account may go before the trip does.
    invitedBy: text("invited_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    // One role per person per trip, and the lookup that every access check
    // makes: "is this viewer on this trip".
    primaryKey({ name: "trip_member_pk", columns: [table.tripId, table.userId] }),
    // The other direction: the trips shared with one person, which is half of
    // their index page.
    index("trip_member_userId_idx").on(table.userId),
  ],
);

/**
 * The trip's own copy of what to pack. Items are copied out of a packing list
 * rather than referenced, because the trip's list is ticked off, added to and
 * pruned while the template stays as it was — and because a template edited
 * two years later must not rewrite the history of a trip that already happened.
 */
export const tripPackingItem = sqliteTable(
  "trip_packing_item",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trip.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    position: integer("position").notNull(),
    packed: integer("packed", { mode: "boolean" }).default(false).notNull(),
    // Which template it came from, for a "from Alpine day hike" label and so
    // the same list is not imported twice by accident. Null for a hand-typed
    // item, and set null rather than cascaded: deleting the template must not
    // take items off a trip's list.
    sourceListId: text("source_list_id").references(() => packingList.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    index("trip_packing_item_tripId_position_idx").on(
      table.tripId,
      table.position,
    ),
  ],
);

/**
 * One thing that happened, or is meant to happen, on the trip.
 *
 * Deliberately a flat list of dated rows rather than a day-by-day structure,
 * because a day is not the unit: three nights on one campsite is a single row
 * spanning them, and the waterfall on day one and the via ferrata on day two
 * are rows of their own that overlap it. Nothing stops two events sharing a
 * day, and nothing has to be an "itinerary slot".
 *
 * `entryId` is what ties the timeline to Places: an event either points at a
 * location or activity in the entries table, or carries its own `title`, or
 * both — a named stop that is also a place on the map.
 */
export const tripEvent = sqliteTable(
  "trip_event",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trip.id, { onDelete: "cascade" }),
    // The location or activity this refers to. Set null rather than cascaded,
    // so deleting a place leaves the trip's day intact — `title` and `note`
    // still say what was done.
    entryId: text("entry_id").references(() => entry.id, {
      onDelete: "set null",
    }),
    // Overrides the entry's name, or stands alone when there is no entry:
    // "drive to the ferry" is worth a row and will never be a place.
    title: text("title"),
    note: text("note"),
    // 'stay' | 'activity' | 'travel' | 'note'. Decides how the timeline draws
    // it: a stay is a band across its nights, the rest are points on a day.
    kind: text("kind").notNull(),
    // ISO dates. `end_date` null means a single day; a stay sets it to the
    // morning you leave, so three nights is start + 3.
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    // Orders events that share a day, since a date alone cannot: the waterfall
    // came before dinner, and neither has a clock time worth inventing.
    position: integer("position").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    // The timeline's own ordering, and the only way it is ever read.
    index("trip_event_tripId_startDate_position_idx").on(
      table.tripId,
      table.startDate,
      table.position,
    ),
    // The reverse question: "which trips did I use this place on", which is
    // what puts a trip list on a place's page later.
    index("trip_event_entryId_idx").on(table.entryId),
  ],
);

/**
 * A photo on a trip, or on one entry of its timeline.
 *
 * One table for both, because they are the same thing photographed at
 * different grain: `event_id` null is a photo of the trip, and set is a photo
 * of that day's waterfall. Two tables would duplicate every column and every
 * bit of upload plumbing to express a difference that is one nullable column.
 *
 * `url` holds an uploaded photo and a pasted link alike — the same decision as
 * `entry_photo`, and the reason uploading needed no new column when it landed.
 * See docs/features/photo-uploads.md.
 */
export const tripPhoto = sqliteTable(
  "trip_photo",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trip.id, { onDelete: "cascade" }),
    // Cascades with the event, since a photo of a day that is gone has
    // nothing left to illustrate. Kept alongside `trip_id` rather than being
    // reached through the event, so the trip's whole gallery is one query.
    eventId: text("event_id").references(() => tripEvent.id, {
      onDelete: "cascade",
    }),
    url: text("url").notNull(),
    caption: text("caption"),
    position: integer("position").notNull(),
    /** Measured by the editor as it resizes, so the page can reserve the right
     * box before the image loads. Nullable for a pasted URL that failed to
     * load — the same pair, and the same reasoning, as `entry_photo`. */
    width: integer("width"),
    height: integer("height"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [
    // The gallery, and the per-event lookup, are both this index.
    index("trip_photo_tripId_position_idx").on(table.tripId, table.position),
    index("trip_photo_eventId_position_idx").on(table.eventId, table.position),
  ],
);

export const tripRelations = relations(trip, ({ one, many }) => ({
  owner: one(user, {
    fields: [trip.userId],
    references: [user.id],
  }),
  members: many(tripMember),
  packingItems: many(tripPackingItem),
  events: many(tripEvent),
  photos: many(tripPhoto),
}));

export const tripPhotoRelations = relations(tripPhoto, ({ one }) => ({
  trip: one(trip, {
    fields: [tripPhoto.tripId],
    references: [trip.id],
  }),
  event: one(tripEvent, {
    fields: [tripPhoto.eventId],
    references: [tripEvent.id],
  }),
}));

export const tripMemberRelations = relations(tripMember, ({ one }) => ({
  trip: one(trip, {
    fields: [tripMember.tripId],
    references: [trip.id],
  }),
  user: one(user, {
    fields: [tripMember.userId],
    references: [user.id],
  }),
}));

export const tripPackingItemRelations = relations(
  tripPackingItem,
  ({ one }) => ({
    trip: one(trip, {
      fields: [tripPackingItem.tripId],
      references: [trip.id],
    }),
    sourceList: one(packingList, {
      fields: [tripPackingItem.sourceListId],
      references: [packingList.id],
    }),
  }),
);

export const tripEventRelations = relations(tripEvent, ({ one, many }) => ({
  trip: one(trip, {
    fields: [tripEvent.tripId],
    references: [trip.id],
  }),
  entry: one(entry, {
    fields: [tripEvent.entryId],
    references: [entry.id],
  }),
  photos: many(tripPhoto),
}));

/**
 * Recommendations — apps, gear, setups. Written by admins in the site rather
 * than as Markdown files, so publishing one needs no PR. See
 * docs/features/tips.md.
 */
export const tip = sqliteTable(
  "tip",
  {
    id: text("id").primaryKey(),
    // Derived from the title once and then frozen, like a place's.
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    // Markdown, rendered on request. Never stored as HTML, so it exports as
    // the same file it would have been.
    body: text("body").default("").notNull(),
    link: text("link"),
    featuredImage: text("featured_image"),
    // 'draft' | 'published'. A draft is seen by admins only.
    status: text("status").default("draft").notNull(),
    // The date we last stood behind it, set by hand: fixing a typo is not a
    // re-endorsement, so this is not the row's modification time.
    reviewedOn: text("reviewed_on").notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("tip_status_reviewedOn_idx").on(table.status, table.reviewedOn)],
);

export const tipTag = sqliteTable(
  "tip_tag",
  {
    tipId: text("tip_id")
      .notNull()
      .references(() => tip.id, { onDelete: "cascade" }),
    tagSlug: text("tag_slug")
      .notNull()
      .references(() => tag.slug, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.tipId, table.tagSlug] }),
    index("tip_tag_tagSlug_idx").on(table.tagSlug),
  ],
);

/**
 * Blog posts. Kept apart from tips so either can grow its own columns; they
 * share rendering, tags and the editor's parts. See docs/features/blog.md.
 */
export const blogPost = sqliteTable(
  "blog_post",
  {
    id: text("id").primaryKey(),
    // Derived from the title once and then frozen, so links keep working.
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    summary: text("summary"),
    // Markdown, rendered on request, so it exports as the file it came from.
    body: text("body").default("").notNull(),
    featuredImage: text("featured_image").notNull(),
    // A different, usually tighter photo for the lists. The cover is used
    // when there is none.
    thumbnailImage: text("thumbnail_image"),
    // 'draft' | 'published'. A draft is seen by admins only.
    status: text("status").default("draft").notNull(),
    // When the trip or walk happened, if the post is about one. Often weeks
    // before it was written up, so it is not the publication date.
    activityDate: text("activity_date"),
    // The date shown and sorted on. Set by hand, so an imported post keeps
    // its original date and a correction does not bump a post to the top.
    publishedOn: text("published_on").notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("blog_post_status_publishedOn_idx").on(table.status, table.publishedOn)],
);

export const blogPostTag = sqliteTable(
  "blog_post_tag",
  {
    postId: text("post_id")
      .notNull()
      .references(() => blogPost.id, { onDelete: "cascade" }),
    tagSlug: text("tag_slug")
      .notNull()
      .references(() => tag.slug, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.tagSlug] }),
    index("blog_post_tag_tagSlug_idx").on(table.tagSlug),
  ],
);
