CREATE TABLE `office_board_days` (
	`community_id` varchar(32) NOT NULL,
	`day` char(10) NOT NULL,
	`counts` json NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `office_board_days_community_id_day_pk` PRIMARY KEY(`community_id`,`day`)
);
--> statement-breakpoint
CREATE TABLE `attendance_history` (
	`id` char(36) NOT NULL,
	`registration_id` char(36) NOT NULL,
	`registered_at` datetime(3) NOT NULL,
	`attended_at` datetime(3) NOT NULL,
	`marked_by` char(36) NOT NULL,
	`archived_at` datetime(3) NOT NULL,
	CONSTRAINT `attendance_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `office_board_days` ADD CONSTRAINT `office_board_days_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance_history` ADD CONSTRAINT `attendance_history_registration_id_registrations_id_fk` FOREIGN KEY (`registration_id`) REFERENCES `registrations`(`id`) ON DELETE cascade ON UPDATE no action;