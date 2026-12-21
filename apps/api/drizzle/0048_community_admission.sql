CREATE TABLE `group_invites` (
	`scene` char(25) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`inviter_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `group_invites_scene` PRIMARY KEY(`scene`),
	CONSTRAINT `group_invite_person_uq` UNIQUE(`community_id`,`inviter_id`)
);
--> statement-breakpoint
CREATE TABLE `group_join_requests` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`inviter_id` char(36),
	`state` enum('pending','approved','rejected') NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`decided_at` datetime(3),
	`reviewer_id` char(36),
	CONSTRAINT `group_join_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `group_join_sources` (
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`inviter_id` char(36),
	`first_joined_at` datetime(3) NOT NULL,
	CONSTRAINT `group_join_sources_community_id_member_id_pk` PRIMARY KEY(`community_id`,`member_id`)
);
--> statement-breakpoint
ALTER TABLE `group_invites` ADD CONSTRAINT `group_invites_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_invites` ADD CONSTRAINT `group_invites_inviter_id_members_id_fk` FOREIGN KEY (`inviter_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_requests` ADD CONSTRAINT `group_join_requests_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_requests` ADD CONSTRAINT `group_join_requests_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_requests` ADD CONSTRAINT `group_join_requests_inviter_id_members_id_fk` FOREIGN KEY (`inviter_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_requests` ADD CONSTRAINT `group_join_requests_reviewer_id_members_id_fk` FOREIGN KEY (`reviewer_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_sources` ADD CONSTRAINT `group_join_sources_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_sources` ADD CONSTRAINT `group_join_sources_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_join_sources` ADD CONSTRAINT `group_join_sources_inviter_id_members_id_fk` FOREIGN KEY (`inviter_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `admission_inbox_idx` ON `group_join_requests` (`community_id`,`state`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `admission_applicant_idx` ON `group_join_requests` (`community_id`,`member_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `admission_mine_idx` ON `group_join_requests` (`member_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `group_inviter_idx` ON `group_join_sources` (`community_id`,`inviter_id`);