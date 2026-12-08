CREATE TABLE `community_membership_applications` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`amount_cents` int unsigned NOT NULL,
	`proof_mime_type` enum('image/png','image/jpeg') NOT NULL,
	`proof` mediumblob NOT NULL,
	`status` enum('pending_review','approved') NOT NULL DEFAULT 'pending_review',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`approved_by` char(36),
	`approved_at` datetime(3),
	CONSTRAINT `community_membership_applications_id` PRIMARY KEY(`id`),
	CONSTRAINT `membership_applications_community_member_uq` UNIQUE(`community_id`,`member_id`)
);
--> statement-breakpoint
ALTER TABLE `community_membership_applications` ADD CONSTRAINT `community_membership_applications_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_applications` ADD CONSTRAINT `community_membership_applications_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_applications` ADD CONSTRAINT `membership_applications_approved_by_fk` FOREIGN KEY (`approved_by`) REFERENCES `admin_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `membership_applications_pending_idx` ON `community_membership_applications` (`community_id`,`status`,`created_at`,`id`);