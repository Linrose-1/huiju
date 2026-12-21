CREATE TABLE `member_titles` (
	`community_id` varchar(32) NOT NULL,
	`member_id` char(36) NOT NULL,
	`title_ids` json NOT NULL,
	`revision` char(36) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `member_titles_community_id_member_id_pk` PRIMARY KEY(`community_id`,`member_id`)
);
--> statement-breakpoint
CREATE TABLE `favorite_offices` (
	`member_id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	CONSTRAINT `favorite_offices_member_id` PRIMARY KEY(`member_id`)
);
--> statement-breakpoint
CREATE TABLE `title_rules` (
	`community_id` varchar(32) NOT NULL,
	`short_name` varchar(32) NOT NULL DEFAULT '',
	`automatic` boolean NOT NULL DEFAULT true,
	`default_id` char(36),
	`scope` enum('public','platform','registered','private') NOT NULL DEFAULT 'registered',
	`circle` boolean NOT NULL DEFAULT true,
	`version` int NOT NULL DEFAULT 1,
	CONSTRAINT `title_rules_community_id` PRIMARY KEY(`community_id`)
);
--> statement-breakpoint
CREATE TABLE `office_titles` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`name` varchar(48) NOT NULL,
	`sort` int NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `office_titles_id` PRIMARY KEY(`id`),
	CONSTRAINT `title_name_uq` UNIQUE(`community_id`,`name`)
);
--> statement-breakpoint
ALTER TABLE `member_titles` ADD CONSTRAINT `member_titles_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `member_titles` ADD CONSTRAINT `member_titles_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `favorite_offices` ADD CONSTRAINT `favorite_offices_member_id_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `favorite_offices` ADD CONSTRAINT `favorite_offices_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `title_rules` ADD CONSTRAINT `title_rules_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `title_rules` ADD CONSTRAINT `title_rules_default_id_office_titles_id_fk` FOREIGN KEY (`default_id`) REFERENCES `office_titles`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `office_titles` ADD CONSTRAINT `office_titles_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `member_titles_idx` ON `member_titles` (`member_id`,`community_id`);--> statement-breakpoint
CREATE INDEX `title_sort_idx` ON `office_titles` (`community_id`,`sort`,`id`);--> statement-breakpoint
INSERT INTO office_titles (id,community_id,name,sort) SELECT UUID(),community_id,'会员',100 FROM community_offices;
--> statement-breakpoint
INSERT INTO title_rules (community_id,default_id) SELECT community_id,id FROM office_titles WHERE name='会员';
