ALTER TABLE `community_membership_applications`
  ADD COLUMN `is_current` boolean DEFAULT true,
  ADD CONSTRAINT `membership_applications_current_uq` UNIQUE (`community_id`, `member_id`, `is_current`),
  DROP INDEX `membership_applications_community_member_uq`;
--> statement-breakpoint
UPDATE `community_membership_applications` AS a
LEFT JOIN `community_members` AS m
  ON m.community_id = a.community_id AND m.member_id = a.member_id
SET a.is_current = NULL
WHERE a.status = 'approved' AND (m.is_registered = 0 OR m.member_id IS NULL);
