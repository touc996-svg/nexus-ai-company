CREATE TABLE nexus_agent_usage (
  office text NOT NULL REFERENCES organizations(id),
  agent_id text NOT NULL,
  month_start bigint NOT NULL,
  calls integer NOT NULL CHECK(calls >= 0),
  reserved_usd numeric(12,8) NOT NULL CHECK(reserved_usd >= 0),
  cost_usd numeric(12,8) NOT NULL CHECK(cost_usd >= 0),
  updated_at bigint NOT NULL,
  PRIMARY KEY(office,agent_id,month_start)
);
CREATE INDEX nexus_agent_usage_month ON nexus_agent_usage(office,month_start,agent_id);
GRANT SELECT,INSERT,UPDATE ON nexus_agent_usage TO nexus_client;
ALTER TABLE nexus_agent_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_agent_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_agent_usage_manager ON nexus_agent_usage
  USING(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_usage.office AND m.active AND m.role='manager'
  ))
  WITH CHECK(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_usage.office AND m.active AND m.role='manager'
  ));
INSERT INTO nexus_version VALUES(13);
