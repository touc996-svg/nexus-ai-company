CREATE TABLE nexus_crm_leads (
  id uuid PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  payload text NOT NULL,
  stage text NOT NULL CHECK(stage IN ('new','qualified','proposal','won','lost')),
  value_cents integer NOT NULL CHECK(value_cents BETWEEN 0 AND 1000000000),
  score integer NOT NULL CHECK(score BETWEEN 0 AND 100),
  revision integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE INDEX nexus_crm_leads_office ON nexus_crm_leads(office,updated_at DESC,id);
ALTER TABLE nexus_crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_crm_leads FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_crm_manager ON nexus_crm_leads
 USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_crm_leads.office AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_crm_leads.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_crm_leads TO nexus_client;
INSERT INTO nexus_version VALUES(19);
