ALTER TABLE `registration_questions`
  ADD COLUMN `common_field` enum('name','company','position') NULL,
  ADD CONSTRAINT `registration_questions_activity_common_field_uq` UNIQUE (`activity_id`,`common_field`),
  ADD CONSTRAINT `registration_questions_common_field_short_text_ck` CHECK (`common_field` IS NULL OR `type` = 'short_text');
