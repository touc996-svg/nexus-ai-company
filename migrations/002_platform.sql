ALTER TABLE organizations ADD COLUMN catalog jsonb;
DROP POLICY own_connections ON connections;
CREATE POLICY own_connections ON connections USING (uid=nexus_uid())
 WITH CHECK (uid=nexus_uid() AND nexus_org() IS NULL);
CREATE TABLE knowledge (
 id text PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), title text NOT NULL,
 audience text NOT NULL CHECK (audience IN ('customer','staff')), payload text NOT NULL,
 updated bigint NOT NULL
);
CREATE TABLE handoffs (
 id text PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), uid integer NOT NULL REFERENCES people(id),
 payload text NOT NULL, state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','closed')), created bigint NOT NULL
);
CREATE TABLE contacts (
 uid integer NOT NULL REFERENCES people(id), channel text NOT NULL CHECK(channel IN ('email','sms','push')),
 payload text NOT NULL, address_hash text NOT NULL, verified boolean NOT NULL DEFAULT false,
 consent boolean NOT NULL DEFAULT false, call_consent boolean NOT NULL DEFAULT false,
 challenge text, expires bigint, attempts integer NOT NULL DEFAULT 0,
 PRIMARY KEY(uid,channel)
);
CREATE TABLE outbox (
 id text PRIMARY KEY, uid integer NOT NULL REFERENCES people(id), office text REFERENCES organizations(id),
 channel text NOT NULL, payload text NOT NULL, state text NOT NULL DEFAULT 'pending',
 due bigint NOT NULL, attempts integer NOT NULL DEFAULT 0, locked bigint, provider_id text, error text,
 dedupe text UNIQUE NOT NULL
);
CREATE INDEX pending_delivery ON outbox(state,due);
CREATE TABLE integration_links (
 office text NOT NULL REFERENCES organizations(id), uid integer NOT NULL REFERENCES people(id),
 kind text NOT NULL CHECK (kind IN ('fhir','insurance')), remote_id text NOT NULL,
 PRIMARY KEY(office,uid,kind)
);
CREATE TABLE recovery_codes (uid integer NOT NULL REFERENCES people(id), digest text PRIMARY KEY);
CREATE TABLE phone_sessions (digest text PRIMARY KEY, uid integer NOT NULL REFERENCES people(id), office text NOT NULL REFERENCES organizations(id), expires bigint NOT NULL, call_id text UNIQUE);
CREATE TABLE callback_receipts (id text PRIMARY KEY, payload text, expires bigint NOT NULL);
GRANT SELECT,INSERT,UPDATE,DELETE ON knowledge,handoffs,contacts,outbox,integration_links,recovery_codes,phone_sessions,callback_receipts TO nexus_client;
ALTER TABLE knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge FORCE ROW LEVEL SECURITY;
CREATE POLICY knowledge_access ON knowledge USING (
 office=nexus_org() AND (EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=knowledge.office AND active)
 OR (audience='customer' AND EXISTS(SELECT 1 FROM connections WHERE uid=nexus_uid() AND connections.office=knowledge.office))))
 WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=knowledge.office AND active AND role='manager'));
ALTER TABLE handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE handoffs FORCE ROW LEVEL SECURITY;
CREATE POLICY handoff_access ON handoffs USING (uid=nexus_uid() OR (office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=handoffs.office AND active AND role='manager')))
 WITH CHECK (uid=nexus_uid() OR (office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=handoffs.office AND active AND role='manager')));
ALTER TABLE integration_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_links FORCE ROW LEVEL SECURITY;
CREATE POLICY integration_access ON integration_links USING (office=nexus_org() AND (uid=nexus_uid() OR EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=integration_links.office AND active AND role='manager')))
 WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=integration_links.office AND active AND role='manager'));
INSERT INTO nexus_version VALUES(2);
