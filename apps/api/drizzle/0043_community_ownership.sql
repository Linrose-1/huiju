ALTER TABLE `activities` ADD `visibility` enum('members','registered','platform') DEFAULT 'members' NOT NULL;--> statement-breakpoint
ALTER TABLE `circle_posts` ADD `community_id` varchar(32);--> statement-breakpoint
ALTER TABLE `circle_posts` ADD `visibility` enum('members','registered','platform');--> statement-breakpoint
ALTER TABLE `communities` ADD `operating_mode` enum('private','open') DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `community_members` ADD `join_confirmed_at` datetime(3);--> statement-breakpoint
ALTER TABLE `circle_posts` ADD CONSTRAINT `circle_posts_community_id_communities_id_fk` FOREIGN KEY (`community_id`) REFERENCES `communities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `circle_posts_community_idx` ON `circle_posts` (`community_id`,`moderation`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `community_registered_idx` ON `community_members` (`community_id`,`is_registered`);--> statement-breakpoint
-- Only the original public community keeps its existing publication model.
UPDATE `communities` SET `operating_mode` = 'open' WHERE `id` = 'xuejia';
--> statement-breakpoint
UPDATE `activities` SET `visibility` = 'platform' WHERE `community_id` = 'xuejia';
