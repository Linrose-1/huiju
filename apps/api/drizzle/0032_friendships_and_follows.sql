CREATE TABLE IF NOT EXISTS `member_follows` (
	`follower_member_id` char(36) NOT NULL,
	`target_member_id` char(36) NOT NULL,
	CONSTRAINT `member_follows_follower_member_id_target_member_id_pk` PRIMARY KEY(`follower_member_id`,`target_member_id`),
	KEY `member_follows_target_idx` (`target_member_id`),
	CONSTRAINT `member_follows_follower_member_id_members_id_fk` FOREIGN KEY (`follower_member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action,
	CONSTRAINT `member_follows_target_member_id_members_id_fk` FOREIGN KEY (`target_member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `member_friend_card_visibilities` (
	`member_id` char(36) NOT NULL,
	`fields` json NOT NULL,
	CONSTRAINT `member_friend_card_visibilities_member_id` PRIMARY KEY(`member_id`),
	CONSTRAINT `member_friend_card_visibilities_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `member_friend_requests` (
	`id` char(36) NOT NULL,
	`pair_low` char(36) NOT NULL,
	`pair_high` char(36) NOT NULL,
	`requester_member_id` char(36) NOT NULL,
	`recipient_member_id` char(36) NOT NULL,
	`status` enum('pending','accepted','declined') NOT NULL DEFAULT 'pending',
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `member_friend_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `member_friend_requests_pair_uq` UNIQUE(`pair_low`,`pair_high`),
	KEY `member_friend_requests_inbox_idx` (`recipient_member_id`,`status`,`read_at`,`created_at`),
	CONSTRAINT `member_friend_requests_requester_member_id_members_id_fk` FOREIGN KEY (`requester_member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action,
	CONSTRAINT `member_friend_requests_recipient_member_id_members_id_fk` FOREIGN KEY (`recipient_member_id`) REFERENCES `members`(`id`) ON DELETE cascade ON UPDATE no action
);
