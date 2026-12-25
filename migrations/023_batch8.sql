ALTER TABLE nexus_custom_agents ADD COLUMN published_id uuid;
ALTER TABLE nexus_custom_agents ADD COLUMN revoked_at bigint;
ALTER TABLE nexus_custom_agents ADD CONSTRAINT custom_agent_office_unique UNIQUE(id,office);
CREATE TABLE nexus_custom_versions (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), agent_id uuid NOT NULL,
 payload text NOT NULL, created_at bigint NOT NULL, approved_at bigint,
 FOREIGN KEY(agent_id,office) REFERENCES nexus_custom_agents(id,office), UNIQUE(id,agent_id,office)
);
ALTER TABLE nexus_custom_agents ADD FOREIGN KEY(published_id,id,office) REFERENCES nexus_custom_versions(id,agent_id,office);
CREATE TABLE nexus_departments (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), department text NOT NULL,
 agent_id uuid NOT NULL, enabled boolean NOT NULL DEFAULT false, revoked_at bigint,
 call_limit integer NOT NULL CHECK(call_limit>0), cost_limit numeric(12,2) NOT NULL CHECK(cost_limit>=0),
 interval_ms bigint, next_at bigint, objective_box text,
 owner_uid integer NOT NULL REFERENCES people(id), updated_at bigint NOT NULL,
 UNIQUE(office,department), FOREIGN KEY(agent_id,office) REFERENCES nexus_custom_agents(id,office)
);
CREATE TABLE nexus_a2a_peers (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), agent_id uuid NOT NULL,
 owner_uid integer NOT NULL REFERENCES people(id), name text NOT NULL, endpoint text,
 credential_box text, token_hash text, expires_at bigint NOT NULL, revoked_at bigint,
 created_at bigint NOT NULL, UNIQUE(id,office), FOREIGN KEY(agent_id,office) REFERENCES nexus_custom_agents(id,office)
);
CREATE TABLE nexus_custom_runs (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), agent_id uuid NOT NULL,
 version_id uuid NOT NULL, owner_uid integer NOT NULL REFERENCES people(id), peer_id uuid,
 department text, message_id text NOT NULL, input_box text NOT NULL, result_box text,
 status text NOT NULL CHECK(status IN ('submitted','working','completed','failed','canceled')),
 created_at bigint NOT NULL, updated_at bigint NOT NULL, deadline bigint, error_code text,
 UNIQUE(office,agent_id,message_id), FOREIGN KEY(version_id,agent_id,office) REFERENCES nexus_custom_versions(id,agent_id,office),
 FOREIGN KEY(peer_id,office) REFERENCES nexus_a2a_peers(id,office)
);
CREATE INDEX custom_runs_queue ON nexus_custom_runs(office,status,created_at);
CREATE TABLE nexus_connectors (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), provider text NOT NULL,
 endpoint text NOT NULL, resource text NOT NULL, credential_box text NOT NULL, webhook_box text, owner_uid integer NOT NULL REFERENCES people(id), write_enabled boolean NOT NULL DEFAULT false,
 expires_at bigint NOT NULL, revoked_at bigint, status text NOT NULL DEFAULT 'unverified',
 snapshot_box text, updated_at bigint NOT NULL, UNIQUE(id,office)
);
CREATE TABLE nexus_connector_actions (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), connector_id uuid NOT NULL,
 action_key text NOT NULL, input_box text NOT NULL, result_box text,
 status text NOT NULL CHECK(status IN ('pending','executing','completed','unknown','rejected')),
 created_at bigint NOT NULL, updated_at bigint NOT NULL, UNIQUE(office,connector_id,action_key),
 FOREIGN KEY(connector_id,office) REFERENCES nexus_connectors(id,office)
);
ALTER TABLE nexus_custom_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_custom_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_custom_versions_manager ON nexus_custom_versions USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_versions.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_versions.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_custom_versions TO nexus_client;
ALTER TABLE nexus_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_departments FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_departments_manager ON nexus_departments USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_departments.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_departments.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_departments TO nexus_client;
ALTER TABLE nexus_a2a_peers ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_a2a_peers FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_a2a_peers_manager ON nexus_a2a_peers USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_a2a_peers.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_a2a_peers.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_a2a_peers TO nexus_client;
ALTER TABLE nexus_custom_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_custom_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_custom_runs_manager ON nexus_custom_runs USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_runs.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_runs.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_custom_runs TO nexus_client;
ALTER TABLE nexus_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_connectors FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_connectors_manager ON nexus_connectors USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connectors.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connectors.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_connectors TO nexus_client;
ALTER TABLE nexus_connector_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_connector_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_connector_actions_manager ON nexus_connector_actions USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connector_actions.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connector_actions.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_connector_actions TO nexus_client;
CREATE POLICY nexus_custom_agents_immutable_revoke ON nexus_custom_agents AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE POLICY nexus_departments_immutable_revoke ON nexus_departments AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE POLICY nexus_a2a_peers_immutable_revoke ON nexus_a2a_peers AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE POLICY nexus_connectors_immutable_revoke ON nexus_connectors AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE TABLE nexus_a2a_dispatches (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), peer_id uuid NOT NULL,
 request_key text NOT NULL, request_hash text NOT NULL, status text NOT NULL CHECK(status IN ('executing','completed','unknown')),
 result_box text, created_at bigint NOT NULL, UNIQUE(office,peer_id,request_key),
 FOREIGN KEY(peer_id,office) REFERENCES nexus_a2a_peers(id,office)
);
ALTER TABLE nexus_a2a_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_a2a_dispatches FORCE ROW LEVEL SECURITY;
CREATE POLICY a2a_dispatch_manager ON nexus_a2a_dispatches USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_a2a_dispatches.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_a2a_dispatches.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_a2a_dispatches TO nexus_client;
CREATE TABLE nexus_connector_receipts (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), connector_id uuid NOT NULL,
 event_hash text NOT NULL, created_at bigint NOT NULL, UNIQUE(office,connector_id,event_hash),
 FOREIGN KEY(connector_id,office) REFERENCES nexus_connectors(id,office)
);
ALTER TABLE nexus_connector_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_connector_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY connector_receipt_manager ON nexus_connector_receipts USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connector_receipts.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_connector_receipts.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT ON nexus_connector_receipts TO nexus_client;
CREATE TABLE nexus_voice_turns (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), uid integer NOT NULL REFERENCES people(id),
 session_id text NOT NULL REFERENCES nexus_voice_sessions(id), input_box text NOT NULL, result_box text,
 status text NOT NULL CHECK(status IN ('working','completed','interrupted','failed')),
 first_token_ms integer, elapsed_ms integer, created_at bigint NOT NULL
);
CREATE INDEX voice_turns_history ON nexus_voice_turns(office,uid,session_id,created_at);
ALTER TABLE nexus_voice_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_voice_turns FORCE ROW LEVEL SECURITY;
CREATE POLICY voice_turn_owner ON nexus_voice_turns USING(office=nexus_org() AND uid=nexus_uid()) WITH CHECK(office=nexus_org() AND uid=nexus_uid());
GRANT SELECT,INSERT,UPDATE ON nexus_voice_turns TO nexus_client;
INSERT INTO nexus_version VALUES(23);
