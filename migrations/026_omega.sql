-- Additive OMEGA workbench. Existing runtime, grants, tools and schemas remain authoritative.
CREATE TABLE nexus_omega_artifacts (
 id uuid PRIMARY KEY,
 office text NOT NULL REFERENCES organizations(id),
 lineage uuid NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 parent_id uuid,
 kind text NOT NULL CHECK(kind IN ('twin','forecast','scenario','schedule','genesis','workflow','agent-package','model-card','dataset','research','policy','decision','experiment','active-review')),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 payload_box text NOT NULL,
 digest text NOT NULL CHECK(length(digest)=64),
 status text NOT NULL CHECK(status IN ('recorded','draft','reviewed','published','revoked')),
 owner_uid integer NOT NULL REFERENCES people(id),
 created_at bigint NOT NULL,
 reviewed_at bigint,
 published_at bigint,
 revoked_at bigint,
 UNIQUE(id,office),
 UNIQUE(office,lineage,revision),
 FOREIGN KEY(parent_id,office) REFERENCES nexus_omega_artifacts(id,office),
 CHECK((revision=1 AND parent_id IS NULL AND lineage=id) OR (revision>1 AND parent_id IS NOT NULL)),
 CHECK((status='revoked')=(revoked_at IS NOT NULL))
);
CREATE INDEX omega_artifacts_list ON nexus_omega_artifacts(office,created_at DESC,id);
CREATE INDEX omega_artifacts_kind ON nexus_omega_artifacts(office,kind,status,created_at DESC);
-- Installation is an atomic single-use link to independently reviewed disabled V3 drafts.
CREATE TABLE nexus_omega_installations (
 artifact_id uuid NOT NULL,
 office text NOT NULL REFERENCES organizations(id),
 owner_uid integer NOT NULL REFERENCES people(id),
 targets_box text NOT NULL,
 created_at bigint NOT NULL,
 PRIMARY KEY(artifact_id,office),
 FOREIGN KEY(artifact_id,office) REFERENCES nexus_omega_artifacts(id,office)
);
CREATE TABLE nexus_omega_benchmarks (
 id uuid PRIMARY KEY,
 office text NOT NULL REFERENCES organizations(id),
 model_id uuid NOT NULL,
 dataset_id uuid NOT NULL,
 owner_uid integer NOT NULL REFERENCES people(id),
 state text NOT NULL CHECK(state IN ('running','completed','failed','expired')),
 created_at bigint NOT NULL,
 updated_at bigint NOT NULL,
 result_box text,
 FOREIGN KEY(model_id,office) REFERENCES nexus_omega_artifacts(id,office),
 FOREIGN KEY(dataset_id,office) REFERENCES nexus_omega_artifacts(id,office)
);
CREATE INDEX omega_benchmarks_office ON nexus_omega_benchmarks(office,model_id,created_at DESC);
CREATE INDEX omega_benchmarks_expiry ON nexus_omega_benchmarks(office,created_at) WHERE state='running';
ALTER TABLE nexus_omega_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_artifacts FORCE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_installations FORCE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_benchmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_benchmarks FORCE ROW LEVEL SECURITY;
CREATE POLICY omega_artifact_manager ON nexus_omega_artifacts
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_artifacts.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_artifacts.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active));
CREATE POLICY omega_installation_manager ON nexus_omega_installations
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_installations.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_installations.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active));
CREATE POLICY omega_benchmark_manager ON nexus_omega_benchmarks
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_benchmarks.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_benchmarks.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active));
CREATE POLICY omega_artifact_revocation ON nexus_omega_artifacts AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
GRANT SELECT,INSERT ON nexus_omega_artifacts,nexus_omega_installations,nexus_omega_benchmarks TO nexus_client;
GRANT UPDATE(status,reviewed_at,published_at,revoked_at) ON nexus_omega_artifacts TO nexus_client;
GRANT UPDATE(state,result_box,updated_at) ON nexus_omega_benchmarks TO nexus_client;
CREATE TABLE nexus_omega_delegations (
 office text NOT NULL REFERENCES organizations(id),
 request_id uuid NOT NULL,
 artifact_id uuid NOT NULL,
 run_id uuid NOT NULL,
 agent_id uuid NOT NULL,
 objective_digest text NOT NULL CHECK(length(objective_digest)=64),
 owner_uid integer NOT NULL REFERENCES people(id),
 created_at bigint NOT NULL,
 PRIMARY KEY(office,request_id), UNIQUE(run_id,office),
 FOREIGN KEY(artifact_id,office) REFERENCES nexus_omega_artifacts(id,office),
 FOREIGN KEY(run_id,office) REFERENCES nexus_custom_runs(id,office),
 FOREIGN KEY(agent_id,office) REFERENCES nexus_custom_agents(id,office)
);
CREATE INDEX omega_delegation_source ON nexus_omega_delegations(office,artifact_id);
ALTER TABLE nexus_omega_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_omega_delegations FORCE ROW LEVEL SECURITY;
CREATE POLICY omega_delegation_manager ON nexus_omega_delegations USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_delegations.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active)) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_omega_delegations.office AND m.uid=nexus_uid() AND m.role='manager' AND m.active));
GRANT SELECT,INSERT ON nexus_omega_delegations TO nexus_client;
INSERT INTO nexus_version VALUES(26);
