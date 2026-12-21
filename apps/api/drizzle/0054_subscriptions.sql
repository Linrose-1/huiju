CREATE TABLE `plan_catalogs` (
	`version` int NOT NULL,
	`settings` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plan_catalogs_version` PRIMARY KEY(`version`)
);
--> statement-breakpoint
CREATE TABLE `plan_orders` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`account_id` char(36) NOT NULL,
	`term_id` char(36),
	`quote` json NOT NULL,
	`state` enum('pending','closed','paid','free') NOT NULL,
	`received` int,
	`receipt` varchar(80),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plan_orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `plan_receipt_uq` UNIQUE(`receipt`)
);
--> statement-breakpoint
CREATE TABLE `plan_terms` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`tier` int NOT NULL,
	`name` varchar(32) NOT NULL,
	`months` int NOT NULL,
	`base` int NOT NULL,
	`extra` int NOT NULL,
	`starts` char(10) NOT NULL,
	`paid_end` char(10),
	`ends` char(10) NOT NULL,
	CONSTRAINT `plan_terms_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `plan_orders` ADD CONSTRAINT `plan_orders_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_orders` ADD CONSTRAINT `plan_orders_term_id_plan_terms_id_fk` FOREIGN KEY (`term_id`) REFERENCES `plan_terms`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_terms` ADD CONSTRAINT `plan_terms_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `plan_order_idx` ON `plan_orders` (`community_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `plan_term_idx` ON `plan_terms` (`community_id`,`starts`,`ends`);