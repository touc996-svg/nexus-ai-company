-- Billing is opt-in for existing tenants. Payment and OAuth credentials never appear in public projections.
CREATE TABLE nexus_billing_accounts (
 office text PRIMARY KEY REFERENCES organizations(id),
 owner_uid integer NOT NULL REFERENCES people(id), customer_id text UNIQUE, subscription_id text UNIQUE,
 plan text NOT NULL DEFAULT 'free' CHECK(plan IN ('free','starter','professional','enterprise')),
 status text NOT NULL DEFAULT 'free', period_end bigint, updated_at bigint NOT NULL
);
CREATE TABLE nexus_billing_checkouts (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), owner_uid integer NOT NULL REFERENCES people(id),
 plan text NOT NULL CHECK(plan IN ('starter','professional','enterprise')), price_id text NOT NULL,
 session_id text UNIQUE, state text NOT NULL CHECK(state IN ('creating','open','completed','unknown','expired')),
 created_at bigint NOT NULL, updated_at bigint NOT NULL
);
CREATE UNIQUE INDEX billing_checkout_active ON nexus_billing_checkouts(office) WHERE state IN ('creating','open','unknown');
CREATE TABLE nexus_billing_events (
 id text PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), event_type text NOT NULL,
 created_at bigint NOT NULL
);
CREATE TABLE nexus_billing_invoices (
 id text PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), currency text NOT NULL,
 amount_due bigint NOT NULL CHECK(amount_due>=0), amount_paid bigint NOT NULL CHECK(amount_paid>=0),
 status text NOT NULL, updated_at bigint NOT NULL
);
CREATE TABLE nexus_plan_usage (
 office text NOT NULL REFERENCES organizations(id), month_start bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('model','connector','voice','delegation','mcp')), units integer NOT NULL CHECK(units>=0),
 PRIMARY KEY(office,month_start,kind)
);
CREATE TABLE nexus_oauth_flows (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), owner_uid integer NOT NULL REFERENCES people(id),
 provider text NOT NULL, resource text NOT NULL, state_hash text NOT NULL UNIQUE, verifier_box text NOT NULL,
 expires_at bigint NOT NULL, used_at bigint
);
ALTER TABLE nexus_connectors ADD COLUMN refresh_box text;
ALTER TABLE nexus_connectors ADD COLUMN oauth_provider text;
ALTER TABLE nexus_connectors ADD COLUMN refresh_state text NOT NULL DEFAULT 'ready' CHECK(refresh_state IN ('ready','refreshing','reconnect'));
CREATE TABLE nexus_agent_connector_grants (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), agent_id uuid NOT NULL, connector_id uuid NOT NULL,
 department text NOT NULL DEFAULT '', allow_read boolean NOT NULL, allow_draft boolean NOT NULL,
 draft_box text, owner_uid integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL, revoked_at bigint,
 FOREIGN KEY(agent_id,office) REFERENCES nexus_custom_agents(id,office),
 FOREIGN KEY(connector_id,office) REFERENCES nexus_connectors(id,office)
);
CREATE UNIQUE INDEX active_agent_connector_grant ON nexus_agent_connector_grants(office,agent_id,connector_id,department) WHERE revoked_at IS NULL;
CREATE TABLE nexus_department_links (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), source text NOT NULL, target text NOT NULL,
 owner_uid integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL, revoked_at bigint,
 UNIQUE(id,office), CHECK(source<>target), FOREIGN KEY(office,source) REFERENCES nexus_departments(office,department),
 FOREIGN KEY(office,target) REFERENCES nexus_departments(office,department)
);
CREATE UNIQUE INDEX active_department_link ON nexus_department_links(office,source,target) WHERE revoked_at IS NULL;
ALTER TABLE nexus_custom_runs ADD COLUMN collaboration_depth integer NOT NULL DEFAULT 0 CHECK(collaboration_depth BETWEEN 0 AND 3);
ALTER TABLE nexus_custom_runs ADD UNIQUE(id,office);
ALTER TABLE nexus_custom_runs ADD COLUMN parent_run_id uuid;
ALTER TABLE nexus_custom_runs ADD FOREIGN KEY(parent_run_id,office) REFERENCES nexus_custom_runs(id,office);
ALTER TABLE nexus_custom_runs ADD COLUMN department_link_id uuid;
ALTER TABLE nexus_custom_runs ADD FOREIGN KEY(department_link_id,office) REFERENCES nexus_department_links(id,office);
CREATE INDEX custom_runs_owner_queue ON nexus_custom_runs(office,owner_uid,status,created_at);
CREATE INDEX custom_runs_expiry ON nexus_custom_runs(office,deadline) WHERE status='working';
ALTER TABLE nexus_voice_sessions ADD UNIQUE(id,office,uid);
CREATE TABLE nexus_voice_actions (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), uid integer NOT NULL REFERENCES people(id),
 session_id text NOT NULL, action_box text NOT NULL, result_box text,
 status text NOT NULL CHECK(status IN ('pending','completed','rejected')), created_at bigint NOT NULL,
 expires_at bigint NOT NULL, FOREIGN KEY(session_id,office,uid) REFERENCES nexus_voice_sessions(id,office,uid)
);
ALTER TABLE nexus_voice_turns ADD COLUMN transcription_ms integer;
ALTER TABLE nexus_voice_turns ADD COLUMN first_audio_ms integer;
ALTER TABLE nexus_billing_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_billing_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_billing_accounts_manager ON nexus_billing_accounts USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_accounts.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_accounts.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_billing_accounts TO nexus_client;
ALTER TABLE nexus_billing_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_billing_checkouts FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_billing_checkouts_manager ON nexus_billing_checkouts USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_checkouts.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_checkouts.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_billing_checkouts TO nexus_client;
ALTER TABLE nexus_billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_billing_events FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_billing_events_manager ON nexus_billing_events USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_events.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_events.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_billing_events TO nexus_client;
ALTER TABLE nexus_billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_billing_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_billing_invoices_manager ON nexus_billing_invoices USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_invoices.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_billing_invoices.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_billing_invoices TO nexus_client;
ALTER TABLE nexus_plan_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_plan_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_plan_usage_manager ON nexus_plan_usage USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_plan_usage.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_plan_usage.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_plan_usage TO nexus_client;
ALTER TABLE nexus_oauth_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_oauth_flows FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_oauth_flows_manager ON nexus_oauth_flows USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_oauth_flows.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_oauth_flows.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_oauth_flows TO nexus_client;
ALTER TABLE nexus_agent_connector_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_agent_connector_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_agent_connector_grants_manager ON nexus_agent_connector_grants USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_connector_grants.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_connector_grants.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_agent_connector_grants TO nexus_client;
ALTER TABLE nexus_department_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_department_links FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_department_links_manager ON nexus_department_links USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_department_links.office AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_department_links.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_department_links TO nexus_client;
CREATE POLICY nexus_agent_connector_grants_immutable_revoke ON nexus_agent_connector_grants AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE POLICY nexus_department_links_immutable_revoke ON nexus_department_links AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
ALTER TABLE nexus_voice_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_voice_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY voice_action_owner ON nexus_voice_actions USING(office=nexus_org() AND uid=nexus_uid()) WITH CHECK(office=nexus_org() AND uid=nexus_uid());
GRANT SELECT,INSERT,UPDATE ON nexus_voice_actions TO nexus_client;
INSERT INTO nexus_version VALUES(24);
