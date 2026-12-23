CREATE TABLE nexus_agent_configs (
  office text NOT NULL REFERENCES organizations(id),
  agent_id text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  instructions text NOT NULL DEFAULT '',
  languages text NOT NULL DEFAULT '["en"]',
  knowledge_sources text NOT NULL DEFAULT '[]',
  usage_limit integer NOT NULL DEFAULT 100 CHECK(usage_limit BETWEEN 1 AND 100000),
  cost_limit_usd numeric(10,2) NOT NULL DEFAULT 25 CHECK(cost_limit_usd BETWEEN 0 AND 100000),
  human_escalation boolean NOT NULL DEFAULT true,
  updated_at bigint NOT NULL,
  PRIMARY KEY(office,agent_id)
);

ALTER TABLE nexus_agent_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_agent_configs FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_agent_configs_manager ON nexus_agent_configs
  USING(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_configs.office AND m.active AND m.role='manager'
  ))
  WITH CHECK(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_agent_configs.office AND m.active AND m.role='manager'
  ));
GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_agent_configs TO nexus_client;
INSERT INTO nexus_version VALUES(7);
