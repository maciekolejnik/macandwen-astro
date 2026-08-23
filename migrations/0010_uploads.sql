-- What each person has put in the bucket.
--
-- R2 can say what an object costs but not who wrote it, and asking it that
-- question means listing a prefix and summing on every upload — a request that
-- gets slower with every photo taken. A row per object answers "how much has
-- this person stored" with one indexed `sum`, which is the question a quota
-- actually asks.
--
-- Keyed by the object key rather than a synthetic id, because that is what
-- makes the two stores reconcilable: every row names an object, and a future
-- sweep can list the prefix and delete whatever has no row here without
-- needing a second identifier to join on.
--
-- Deliberately *not* linked to `entry_photo`. An upload exists before the
-- entry it belongs to does — the editor sends the file while the entry is
-- still being written — so a foreign key would have nothing to point at at the
-- moment it is needed most, and the quota must count the photo either way. The
-- price of that is that an upload nobody ever saved still counts against its
-- owner, which is honest: it is really in the bucket.
--
-- Cascades with the user, and the objects go with it: see the `beforeDelete`
-- hook on account deletion, which empties the bucket before the rows vanish
-- and take the record of what to empty with them.

CREATE TABLE `upload` (
	`key` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
	`bytes` integer NOT NULL,
	`content_type` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `upload_userId_idx` ON `upload` (`user_id`);
