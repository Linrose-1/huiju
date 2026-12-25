ALTER TABLE `community_membership_applications`
  MODIFY COLUMN `status` enum('pending_review','approved','rejected') NOT NULL DEFAULT 'pending_review',
  ADD COLUMN `rejection_reason` varchar(500);
