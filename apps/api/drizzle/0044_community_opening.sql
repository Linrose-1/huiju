CREATE TABLE `community_chairs` (
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`appointed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `community_chairs_community_id_member_id_pk` PRIMARY KEY(`community_id`,`member_id`)
);
--> statement-breakpoint
CREATE TABLE `community_events` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32),
	`admin_id` char(36),
	`member_id` char(36),
	`action` varchar(48) NOT NULL,
	`details` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `community_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `community_offices` (
	`community_id` varchar(32) NOT NULL,
	`owner_id` char(36) NOT NULL,
	`account_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `community_offices_community_id` PRIMARY KEY(`community_id`),
	CONSTRAINT `office_billing_account_uq` UNIQUE(`account_id`)
);
--> statement-breakpoint
CREATE TABLE `community_opening_settings` (
	`id` int NOT NULL,
	`enabled` boolean NOT NULL DEFAULT false,
	`version` int NOT NULL DEFAULT 0,
	CONSTRAINT `community_opening_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `community_openings` (
	`id` char(36) NOT NULL,
	`applicant_id` char(36) NOT NULL,
	`channel` enum('self','pilot') NOT NULL,
	`name` varchar(64) NOT NULL,
	`contact` varchar(32) NOT NULL,
	`state` enum('pending','rejected','awaiting_payment','active') NOT NULL,
	`reason` varchar(300),
	`community_id` varchar(32),
	`version` int NOT NULL DEFAULT 1,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `community_openings_id` PRIMARY KEY(`id`),
	CONSTRAINT `openings_community_uq` UNIQUE(`community_id`)
);
--> statement-breakpoint
ALTER TABLE `community_chairs` ADD CONSTRAINT `community_chairs_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_chairs` ADD CONSTRAINT `community_chairs_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_events` ADD CONSTRAINT `community_events_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_events` ADD CONSTRAINT `community_events_admin_id_admin_accounts_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admin_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_events` ADD CONSTRAINT `community_events_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_offices` ADD CONSTRAINT `community_offices_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_offices` ADD CONSTRAINT `community_offices_owner_id_members_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_openings` ADD CONSTRAINT `community_openings_applicant_id_members_id_fk` FOREIGN KEY (`applicant_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_openings` ADD CONSTRAINT `community_openings_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `office_events_idx` ON `community_events` (`community_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `openings_applicant_idx` ON `community_openings` (`applicant_id`,`updated_at`,`id`);--> statement-breakpoint
CREATE INDEX `openings_review_idx` ON `community_openings` (`state`,`updated_at`,`id`);--> statement-breakpoint
INSERT INTO `community_opening_settings` (`id`) VALUES (1);
