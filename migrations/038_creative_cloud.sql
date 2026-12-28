-- Preserve existing assets and RLS; add opt-in cloud job kinds.
ALTER TABLE nexus_creative_jobs DROP CONSTRAINT nexus_creative_jobs_kind_check;
ALTER TABLE nexus_creative_jobs ADD CONSTRAINT nexus_creative_jobs_kind_check CHECK(kind IN ('poster','storyboard','video','imageEdit','videoEdit','report','aiImage','aiVideo'));
INSERT INTO nexus_version VALUES(38);
