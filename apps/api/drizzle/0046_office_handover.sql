CREATE TABLE `office_handovers` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`previous_id` char(36) NOT NULL,
	`next_id` char(36) NOT NULL,
	`state` enum('invited','review','accepted','rejected','withdrawn','expired','invalid') NOT NULL,
	`evidence` varchar(500),
	`decision` varchar(300),
	`created_at` datetime(3) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `office_handovers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `office_handovers` ADD CONSTRAINT `office_handovers_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_handovers` ADD CONSTRAINT `office_handovers_previous_id_members_id_fk` FOREIGN KEY (`previous_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_handovers` ADD CONSTRAINT `office_handovers_next_id_members_id_fk` FOREIGN KEY (`next_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `handover_group_idx` ON `office_handovers` (`community_id`,`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `handover_review_idx` ON `office_handovers` (`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `handover_from_idx` ON `office_handovers` (`previous_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `handover_to_idx` ON `office_handovers` (`next_id`,`created_at`);