CREATE TABLE `trip` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`description` text,
	`start_date` text,
	`end_date` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trip_slug_unique` ON `trip` (`slug`);--> statement-breakpoint
CREATE INDEX `trip_userId_startDate_idx` ON `trip` (`user_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `trip_event` (
	`id` text PRIMARY KEY NOT NULL,
	`trip_id` text NOT NULL,
	`entry_id` text,
	`title` text,
	`note` text,
	`kind` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`position` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entry_id`) REFERENCES `entry`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trip_event_tripId_startDate_position_idx` ON `trip_event` (`trip_id`,`start_date`,`position`);--> statement-breakpoint
CREATE INDEX `trip_event_entryId_idx` ON `trip_event` (`entry_id`);--> statement-breakpoint
CREATE TABLE `trip_member` (
	`trip_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`invited_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`trip_id`, `user_id`),
	FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trip_member_userId_idx` ON `trip_member` (`user_id`);--> statement-breakpoint
CREATE TABLE `trip_packing_item` (
	`id` text PRIMARY KEY NOT NULL,
	`trip_id` text NOT NULL,
	`text` text NOT NULL,
	`position` integer NOT NULL,
	`packed` integer DEFAULT false NOT NULL,
	`source_list_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_list_id`) REFERENCES `packing_list`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trip_packing_item_tripId_position_idx` ON `trip_packing_item` (`trip_id`,`position`);