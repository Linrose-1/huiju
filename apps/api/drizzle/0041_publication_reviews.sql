CREATE TABLE `publication_reviews` (
	`id` char(36) NOT NULL,
	`member_id` char(36) NOT NULL,
	`kind` enum('activity','circle') NOT NULL,
	`target_id` char(36) NOT NULL,
	`request_key` char(36) NOT NULL,
	`title` varchar(200) NOT NULL,
	`references` json NOT NULL,
	`payload` json NOT NULL,
	`state` enum('pending','published','needs_replacement','failed') NOT NULL,
	`rejected_indices` json NOT NULL,
	`message` varchar(200),
	`lease` char(36),
	`scheduled_at` datetime(3) NOT NULL,
	`deadline` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `publication_reviews_id` PRIMARY KEY(`id`),
	CONSTRAINT `publication_reviews_request_uq` UNIQUE(`member_id`,`kind`,`request_key`),
	CONSTRAINT `publication_reviews_target_uq` UNIQUE(`member_id`,`kind`,`target_id`)
);
--> statement-breakpoint
CREATE INDEX `publication_reviews_owner_idx` ON `publication_reviews` (`member_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `publication_reviews_due_idx` ON `publication_reviews` (`state`,`scheduled_at`);