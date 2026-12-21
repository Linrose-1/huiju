ALTER TABLE `circle_operations` MODIFY COLUMN `admin_id` char(36);--> statement-breakpoint
ALTER TABLE `community_membership_fees` MODIFY COLUMN `updated_by` char(36);--> statement-breakpoint
ALTER TABLE `feedback_moderation_logs` MODIFY COLUMN `admin_id` char(36);--> statement-breakpoint
ALTER TABLE `circle_operations` ADD `office_member_id` char(36);--> statement-breakpoint
ALTER TABLE `community_membership_applications` ADD `approved_by_member` char(36);--> statement-breakpoint
ALTER TABLE `community_membership_fees` ADD `updated_by_member` char(36);--> statement-breakpoint
ALTER TABLE `feedback_moderation_logs` ADD `office_member_id` char(36);--> statement-breakpoint
ALTER TABLE `circle_operations` ADD CONSTRAINT `circle_operations_office_member_id_members_id_fk` FOREIGN KEY (`office_member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_applications` ADD CONSTRAINT `application_office_approver_fk` FOREIGN KEY (`approved_by_member`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `community_membership_fees` ADD CONSTRAINT `community_membership_fees_updated_by_member_members_id_fk` FOREIGN KEY (`updated_by_member`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `feedback_moderation_logs` ADD CONSTRAINT `feedback_moderation_logs_office_member_id_members_id_fk` FOREIGN KEY (`office_member_id`) REFERENCES `members`(`id`) ON DELETE no action ON UPDATE no action;