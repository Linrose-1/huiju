CREATE TABLE `platform_legal_releases` (
	`revision` int unsigned NOT NULL,
	`terms_body` mediumtext NOT NULL,
	`privacy_body` mediumtext NOT NULL,
	`editor_id` char(36) NOT NULL,
	`editor_name` varchar(100) NOT NULL,
	`publisher_id` char(36) NOT NULL,
	`publisher_name` varchar(100) NOT NULL,
	`published_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `platform_legal_releases_revision` PRIMARY KEY(`revision`)
);
--> statement-breakpoint
CREATE TABLE `platform_legal_state` (
	`id` varchar(32) NOT NULL,
	`revision` int unsigned NOT NULL DEFAULT 0,
	`draft` json,
	CONSTRAINT `platform_legal_state_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
INSERT INTO `platform_legal_state` (`id`, `revision`) VALUES ('main', 0);
