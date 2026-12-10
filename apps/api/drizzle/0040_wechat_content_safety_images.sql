CREATE TABLE `content_safety_images` (
	`id` char(36) NOT NULL,
	`member_id` char(36) NOT NULL,
	`scope` varchar(1) NOT NULL,
	`digest` char(64) NOT NULL,
	`state` enum('submitting','pending','pass','blocked','failed') NOT NULL,
	`attempt` char(64) NOT NULL,
	`trace_id` varchar(128),
	`mime` enum('image/png','image/jpeg') NOT NULL,
	`bytes` mediumblob,
	`expires_at` datetime(3) NOT NULL,
	CONSTRAINT `content_safety_images_id` PRIMARY KEY(`id`),
	CONSTRAINT `content_safety_images_input_uq` UNIQUE(`member_id`,`scope`,`digest`),
	CONSTRAINT `content_safety_images_trace_uq` UNIQUE(`trace_id`),
	CONSTRAINT `content_safety_images_attempt_uq` UNIQUE(`attempt`)
);
--> statement-breakpoint
CREATE INDEX `content_safety_images_state_expiry_idx` ON `content_safety_images` (`state`,`expires_at`);