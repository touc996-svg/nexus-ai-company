CREATE TABLE nexus_memories (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  kind text NOT NULL CHECK(kind IN ('short','long','episodic')),
  content text NOT NULL,
  importance integer NOT NULL DEFAULT 0 CHECK(importance BETWEEN 0 AND 100),
  expires_at bigint,
  provenance text,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE INDEX nexus_memories_user ON nexus_memories(office,uid,updated_at DESC);

CREATE TABLE nexus_entities (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  kind text NOT NULL,
  source_id text,
  created_at bigint NOT NULL
);
CREATE TABLE nexus_relationships (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  source_id text NOT NULL REFERENCES nexus_entities(id),
  target_id text NOT NULL REFERENCES nexus_entities(id),
  kind text NOT NULL,
  source_document text,
  created_at bigint NOT NULL
);

CREATE TABLE nexus_telemetry (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  mission_id text,
  agent text,
  type text NOT NULL,
  status text NOT NULL CHECK(status IN ('started','completed','failed')),
  duration_ms integer,
  metadata text NOT NULL,
  created_at bigint NOT NULL
);
CREATE TABLE nexus_cost_usage (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  mission_id text,
  provider text NOT NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd text,
  latency_ms integer,
  created_at bigint NOT NULL
);
CREATE TABLE nexus_evaluations (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  status text NOT NULL CHECK(status IN ('passed','failed','running','queued')),
  payload text NOT NULL,
  created_at bigint NOT NULL
);
CREATE TABLE nexus_tools (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  version text NOT NULL,
  schema text NOT NULL,
  status text NOT NULL CHECK(status IN ('proposed','security_review','sandboxed','approved','rejected','registered')),
  permission text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE TABLE nexus_voice_sessions (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  transport text NOT NULL,
  status text NOT NULL CHECK(status IN ('connected','interrupted','ended','unconfigured')),
  language text NOT NULL,
  started_at bigint NOT NULL,
  ended_at bigint
);
CREATE TABLE nexus_uploads (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  name text NOT NULL,
  mime_type text NOT NULL,
  bytes integer NOT NULL,
  payload text,
  transcript text,
  created_at bigint NOT NULL
);

GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_memories,nexus_entities,nexus_relationships,nexus_telemetry,nexus_cost_usage,nexus_evaluations,nexus_tools,nexus_voice_sessions,nexus_uploads TO nexus_client;

ALTER TABLE nexus_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_memories FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_memories_access ON nexus_memories USING (
  office=nexus_org() AND uid=nexus_uid()
) WITH CHECK (office=nexus_org() AND uid=nexus_uid());

ALTER TABLE nexus_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_entities FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_entities_access ON nexus_entities USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_entities.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_entities.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_relationships FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_relationships_access ON nexus_relationships USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_relationships.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_relationships.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_telemetry FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_telemetry_access ON nexus_telemetry USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_telemetry.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_telemetry.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_cost_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_cost_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_cost_usage_access ON nexus_cost_usage USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_cost_usage.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_cost_usage.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_evaluations FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_evaluations_access ON nexus_evaluations USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_evaluations.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_evaluations.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_tools FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_tools_access ON nexus_tools USING (
  office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_tools.office AND active)
) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_tools.office AND m.active AND m.role='manager'));

ALTER TABLE nexus_voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_voice_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_voice_sessions_access ON nexus_voice_sessions USING (
  office=nexus_org() AND uid=nexus_uid()
) WITH CHECK (office=nexus_org() AND uid=nexus_uid());

ALTER TABLE nexus_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_uploads FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_uploads_access ON nexus_uploads USING (
  office=nexus_org() AND uid=nexus_uid()
) WITH CHECK (office=nexus_org() AND uid=nexus_uid());

INSERT INTO nexus_version VALUES(4);
