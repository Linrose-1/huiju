CREATE TABLE `office_delegates` (
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`role` enum('operator','assistant') NOT NULL,
	`permissions` json NOT NULL,
	`revision` char(36) NOT NULL,
	`appointed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `office_delegates_community_id_member_id_pk` PRIMARY KEY(`community_id`,`member_id`)
);
--> statement-breakpoint
ALTER TABLE `office_delegates` ADD CONSTRAINT `office_delegates_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_delegates` ADD CONSTRAINT `office_delegates_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `delegate_member_idx` ON `office_delegates` (`member_id`,`community_id`);