-- Tags: a free-form, many-per-entry label from one shared vocabulary. The slug
-- is the key, so case and spacing variants of a label are one tag. See
-- docs/features/places.md.

CREATE TABLE `entry_tag` (
	`entry_id` text NOT NULL,
	`tag_slug` text NOT NULL,
	PRIMARY KEY(`entry_id`, `tag_slug`),
	FOREIGN KEY (`entry_id`) REFERENCES `entry`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_slug`) REFERENCES `tag`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `entry_tag_tagSlug_idx` ON `entry_tag` (`tag_slug`);--> statement-breakpoint
CREATE TABLE `tag` (
	`slug` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
