CREATE TABLE nexus_marketing_campaigns (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id),
 payload text NOT NULL, created_at bigint NOT NULL, updated_at bigint NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE INDEX nexus_marketing_office ON nexus_marketing_campaigns(office,updated_at DESC,id);
ALTER TABLE nexus_marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_marketing_campaigns FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_marketing_manager ON nexus_marketing_campaigns
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_marketing_campaigns.office AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_marketing_campaigns.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_marketing_campaigns TO nexus_client;
INSERT INTO nexus_version VALUES(20);
