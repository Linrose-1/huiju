CREATE TABLE `circle_comments` (
	`id` char(36) NOT NULL,
	`post_id` char(36) NOT NULL,
	`author_member_id` char(36) NOT NULL,
	`parent_id` char(36),
	`request_id` char(36) NOT NULL,
	`body` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `circle_comments_id` PRIMARY KEY(`id`),
	CONSTRAINT `circle_comments_request_uq` UNIQUE(`post_id`,`author_member_id`,`request_id`)
);
--> statement-breakpoint
CREATE TABLE `circle_inbox_items` (
	`id` char(36) NOT NULL,
	`recipient_member_id` char(36) NOT NULL,
	`post_id` char(36) NOT NULL,
	`comment_id` char(36),
	`intent_id` char(36),
	`kind` enum('comment','reply','intent') NOT NULL,
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `circle_inbox_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `circle_comments` ADD CONSTRAINT `circle_comments_post_id_circle_posts_id_fk` FOREIGN KEY (`post_id`) REFERENCES `circle_posts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `circle_comments` ADD CONSTRAINT `circle_comments_author_member_id_members_id_fk` FOREIGN KEY (`author_member_id`) REFERENCES `members`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `circle_inbox_items` ADD CONSTRAINT `circle_inbox_items_post_id_circle_posts_id_fk` FOREIGN KEY (`post_id`) REFERENCES `circle_posts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `circle_inbox_items` ADD CONSTRAINT `circle_inbox_items_comment_id_circle_comments_id_fk` FOREIGN KEY (`comment_id`) REFERENCES `circle_comments`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `circle_inbox_items` ADD CONSTRAINT `circle_inbox_items_intent_id_circle_intents_id_fk` FOREIGN KEY (`intent_id`) REFERENCES `circle_intents`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `circle_comments_post_time_idx` ON `circle_comments` (`post_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `circle_inbox_unread_idx` ON `circle_inbox_items` (`recipient_member_id`,`read_at`,`created_at`,`id`);