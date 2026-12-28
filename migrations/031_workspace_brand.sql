-- Extend the allowed artifact types for reviewed workspace appearance; retain all existing data, grants and RLS.
ALTER TABLE nexus_omega_artifacts DROP CONSTRAINT nexus_omega_artifacts_kind_check;
ALTER TABLE nexus_omega_artifacts ADD CONSTRAINT nexus_omega_artifacts_kind_check
 CHECK(kind IN ('twin','forecast','scenario','schedule','genesis','workflow','agent-package','model-card','dataset','research','policy','decision','experiment','active-review','analysis','brand'));
INSERT INTO nexus_version VALUES(31);
