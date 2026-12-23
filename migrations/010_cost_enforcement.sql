ALTER TABLE nexus_cost_usage ALTER COLUMN input_tokens DROP NOT NULL;
ALTER TABLE nexus_cost_usage ALTER COLUMN output_tokens DROP NOT NULL;
CREATE TABLE nexus_cost_reservations (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  model text NOT NULL,
  month_start bigint NOT NULL,
  estimated_cost_usd numeric(12,8) NOT NULL CHECK(estimated_cost_usd >= 0),
  status text NOT NULL CHECK(status IN ('reserved','unknown','settled','released')),
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE INDEX nexus_cost_reservations_month ON nexus_cost_reservations(office,month_start,status);
GRANT SELECT,INSERT,UPDATE ON nexus_cost_reservations TO nexus_client;
ALTER TABLE nexus_cost_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_cost_reservations FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_cost_reservations_manager ON nexus_cost_reservations
  USING(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_cost_reservations.office AND m.active AND m.role='manager'
  ))
  WITH CHECK(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_cost_reservations.office AND m.active AND m.role='manager'
  ));
INSERT INTO nexus_version VALUES(10);
