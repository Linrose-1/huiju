CREATE TABLE `plan_refunds` (
	`id` char(36) NOT NULL,
	`review_id` char(36) NOT NULL,
	`order_id` char(36) NOT NULL,
	`part` json NOT NULL,
	`state` enum('waiting','due','processing','failed','done','zero','cancelled') NOT NULL,
	`request_id` char(36) NOT NULL,
	`poll` datetime(3),
	`receipt` varchar(80),
	`paid_at` varchar(32),
	`alternative` varchar(200),
	`proposer` char(36),
	`reviewer` char(36),
	`note` varchar(200),
	CONSTRAINT `plan_refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `refund_receipt_uq` UNIQUE(`receipt`),
	CONSTRAINT `refund_request_uq` UNIQUE(`request_id`),
	CONSTRAINT `review_order_uq` UNIQUE(`review_id`,`order_id`)
);
--> statement-breakpoint
CREATE TABLE `plan_reviews` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`term_id` char(36),
	`kind` enum('whole','future','restore','unapplied') NOT NULL,
	`state` enum('waiting','approved','denied','withdrawn') NOT NULL,
	`requested` char(10) NOT NULL,
	`reason` varchar(200) NOT NULL,
	`decision` varchar(200),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plan_reviews_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `plan_vouchers` (
	`id` char(36) NOT NULL,
	`community_id` varchar(32) NOT NULL,
	`image` mediumtext NOT NULL,
	CONSTRAINT `plan_vouchers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `plan_orders` ADD `channel` enum('manual','bank','wechat') DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `plan_orders` ADD `payer` varchar(128);--> statement-breakpoint
ALTER TABLE `plan_orders` ADD `issue` varchar(255);--> statement-breakpoint
ALTER TABLE `plan_orders` ADD `poll` datetime(3);--> statement-breakpoint
ALTER TABLE `plan_terms` ADD `phase` enum('live','held','void') DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE `plan_terms` ADD `stopped` char(10);--> statement-breakpoint
ALTER TABLE `plan_terms` ADD `keep_days` int;--> statement-breakpoint
ALTER TABLE `plan_terms` ADD `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `plan_refunds` ADD CONSTRAINT `plan_refunds_review_id_plan_reviews_id_fk` FOREIGN KEY (`review_id`) REFERENCES `plan_reviews`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_refunds` ADD CONSTRAINT `plan_refunds_order_id_plan_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `plan_orders`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_reviews` ADD CONSTRAINT `plan_reviews_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_reviews` ADD CONSTRAINT `plan_reviews_term_id_plan_terms_id_fk` FOREIGN KEY (`term_id`) REFERENCES `plan_terms`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plan_vouchers` ADD CONSTRAINT `plan_vouchers_community_id_community_offices_community_id_fk` FOREIGN KEY (`community_id`) REFERENCES `community_offices`(`community_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `refund_poll_idx` ON `plan_refunds` (`poll`);--> statement-breakpoint
CREATE INDEX `plan_review_idx` ON `plan_reviews` (`community_id`,`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `order_poll_idx` ON `plan_orders` (`poll`);
--> statement-breakpoint
CREATE SQL SECURITY INVOKER VIEW plan_suspended AS
SELECT latest.community_id FROM (
  SELECT t.*, ROW_NUMBER() OVER (PARTITION BY community_id ORDER BY starts DESC, months DESC, created_at DESC, id DESC) AS position_no
  FROM plan_terms t WHERE phase='live' AND starts <= DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR)
) latest
WHERE position_no=1 AND (stopped IS NOT NULL OR
  DATEDIFF(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR), ends) >
    IF(months=0,0,COALESCE((SELECT JSON_EXTRACT(settings,'$.grace') FROM plan_catalogs
      WHERE created_at < DATE_ADD(latest.ends,INTERVAL 16 HOUR) ORDER BY version DESC LIMIT 1),7)));
