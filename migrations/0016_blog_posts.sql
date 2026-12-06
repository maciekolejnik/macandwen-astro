-- Blog posts move from Markdown files into D1, beside tips but in their own
-- tables. The 21 existing posts arrive in 0017. See docs/features/blog.md.

CREATE TABLE `blog_post` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`body` text DEFAULT '' NOT NULL,
	`featured_image` text NOT NULL,
	`thumbnail_image` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`activity_date` text,
	`published_on` text NOT NULL,
	`author_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `blog_post_slug_unique` ON `blog_post` (`slug`);--> statement-breakpoint
CREATE INDEX `blog_post_status_publishedOn_idx` ON `blog_post` (`status`,`published_on`);--> statement-breakpoint
CREATE TABLE `blog_post_tag` (
	`post_id` text NOT NULL,
	`tag_slug` text NOT NULL,
	PRIMARY KEY(`post_id`, `tag_slug`),
	FOREIGN KEY (`post_id`) REFERENCES `blog_post`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_slug`) REFERENCES `tag`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `blog_post_tag_tagSlug_idx` ON `blog_post_tag` (`tag_slug`);