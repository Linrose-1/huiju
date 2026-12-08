ALTER TABLE `community_membership_applications`
  ADD COLUMN `mode` enum('free','paid') NOT NULL DEFAULT 'paid',
  MODIFY COLUMN `proof_mime_type` enum('image/png','image/jpeg') NULL,
  MODIFY COLUMN `proof` mediumblob NULL,
  DROP INDEX `membership_applications_pending_idx`,
  ADD INDEX `membership_applications_pending_mode_idx` (`community_id`,`status`,`mode`,`created_at`,`id`);
