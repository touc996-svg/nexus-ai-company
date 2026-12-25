CREATE TABLE nexus_custom_agents (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id),
 payload text NOT NULL, enabled boolean NOT NULL DEFAULT false, created_at bigint NOT NULL
);
CREATE INDEX nexus_custom_agents_office ON nexus_custom_agents(office,created_at DESC);
ALTER TABLE nexus_custom_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_custom_agents FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_custom_agents_manager ON nexus_custom_agents
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_agents.office AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_custom_agents.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_custom_agents TO nexus_client;
INSERT INTO nexus_version VALUES(21);
