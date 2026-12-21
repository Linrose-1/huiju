CREATE TABLE `office_login_tickets` (
	`scene_hash` char(64) NOT NULL,
	`polling_hash` char(64) NOT NULL,
	`session_id` char(36),
	`member_id` char(36),
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	CONSTRAINT `office_login_tickets_scene_hash` PRIMARY KEY(`scene_hash`),
	CONSTRAINT `ticket_poll_uq` UNIQUE(`polling_hash`)
);
--> statement-breakpoint
CREATE TABLE `office_bindings` (
	`admin_id` char(36) NOT NULL,
	`member_id` char(36) NOT NULL,
	`bound_at` datetime(3) NOT NULL,
	CONSTRAINT `office_bindings_admin_id` PRIMARY KEY(`admin_id`),
	CONSTRAINT `office_bound_member_uq` UNIQUE(`member_id`)
);
--> statement-breakpoint
CREATE TABLE `office_passwords` (
	`member_id` char(36) NOT NULL,
	`password_hash` varchar(256) NOT NULL,
	`failures` int NOT NULL DEFAULT 0,
	`locked_until` datetime(3),
	CONSTRAINT `office_passwords_member_id` PRIMARY KEY(`member_id`)
);
--> statement-breakpoint
CREATE TABLE `office_sessions` (
	`token_hash` char(64) NOT NULL,
	`member_id` char(36) NOT NULL,
	`admin_id` char(36),
	`expires_at` datetime(3) NOT NULL,
	CONSTRAINT `office_sessions_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `office_login_tickets` ADD CONSTRAINT `office_login_tickets_session_id_admin_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `admin_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_login_tickets` ADD CONSTRAINT `office_login_tickets_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_bindings` ADD CONSTRAINT `office_bindings_admin_id_admin_accounts_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admin_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_bindings` ADD CONSTRAINT `office_bindings_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_passwords` ADD CONSTRAINT `office_passwords_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_sessions` ADD CONSTRAINT `office_sessions_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_sessions` ADD CONSTRAINT `office_sessions_admin_id_admin_accounts_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admin_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ticket_expiry_idx` ON `office_login_tickets` (`expires_at`);--> statement-breakpoint
CREATE INDEX `office_session_expiry_idx` ON `office_sessions` (`expires_at`);