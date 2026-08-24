CREATE TABLE `trip_photo` (
	`id` text PRIMARY KEY NOT NULL,
	`trip_id` text NOT NULL,
	`event_id` text,
	`url` text NOT NULL,
	`caption` text,
	`position` integer NOT NULL,
	`width` integer,
	`height` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `trip_event`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `trip_photo_tripId_position_idx` ON `trip_photo` (`trip_id`,`position`);--> statement-breakpoint
CREATE INDEX `trip_photo_eventId_position_idx` ON `trip_photo` (`event_id`,`position`);
