ALTER TABLE `community_offices` ADD `policy_version` int DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `community_offices` ADD `circle_name` varchar(6);--> statement-breakpoint
ALTER TABLE `community_offices` ADD `join_choice` enum('default','free','review','invitation') DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE `community_offices` ADD `invite_choice` enum('default','admins','registered','members') DEFAULT 'default' NOT NULL;