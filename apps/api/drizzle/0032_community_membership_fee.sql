CREATE TABLE `community_admin_grants` (
	`community_id` varchar(32) NOT NULL,
	`admin_account_id` char(36) NOT NULL,
	`can_manage_membership` boolean NOT NULL DEFAULT false,
	CONSTRAINT `community_admin_grants_community_id_admin_account_id_pk` PRIMARY KEY(`community_id`,`admin_account_id`)
);
--> statement-breakpoint
CREATE TABLE `community_membership_fees` (
	`community_id` varchar(32) NOT NULL,
	`mode` enum('free','paid') NOT NULL,
	`amount_cents` int unsigned,
	`offline_instructions` varchar(1000),
	`payment_qr_file` varchar(64),
	`updated_by` char(36) NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `community_membership_fees_community_id` PRIMARY KEY(`community_id`)
);
--> statement-breakpoint
ALTER TABLE `community_admin_grants` ADD CONSTRAINT `community_admin_grants_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_admin_grants` ADD CONSTRAINT `community_admin_grants_admin_account_id_admin_accounts_id_fk` FOREIGN KEY (`admin_account_id`) REFERENCES `admin_accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_fees` ADD CONSTRAINT `community_membership_fees_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_fees` ADD CONSTRAINT `community_membership_fees_updated_by_admin_accounts_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `admin_accounts`(`id`) ON DELETE no action ON UPDATE no action;