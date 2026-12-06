-- Tips move from Markdown files into D1, so an admin can write one in the
-- site. Tags share the `tag` vocabulary with places. See docs/features/tips.md.

CREATE TABLE `tip` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`link` text,
	`featured_image` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`reviewed_on` text NOT NULL,
	`author_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tip_slug_unique` ON `tip` (`slug`);--> statement-breakpoint
CREATE INDEX `tip_status_reviewedOn_idx` ON `tip` (`status`,`reviewed_on`);--> statement-breakpoint
CREATE TABLE `tip_tag` (
	`tip_id` text NOT NULL,
	`tag_slug` text NOT NULL,
	PRIMARY KEY(`tip_id`, `tag_slug`),
	FOREIGN KEY (`tip_id`) REFERENCES `tip`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_slug`) REFERENCES `tag`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tip_tag_tagSlug_idx` ON `tip_tag` (`tag_slug`);