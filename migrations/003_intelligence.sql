CREATE TABLE nexus_missions (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  created_by integer NOT NULL REFERENCES people(id),
  objective text NOT NULL,
  status text NOT NULL CHECK(status IN (
    'queued','planning','researching','analyzing','evaluating',
    'awaiting_approval','writing','completed','failed','cancelled'
  )),
  iteration integer NOT NULL DEFAULT 0,
  max_iterations integer NOT NULL DEFAULT 5,
  payload text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);

CREATE TABLE nexus_mission_events (
  id text PRIMARY KEY,
  mission_id text NOT NULL REFERENCES nexus_missions(id) ON DELETE CASCADE,
  office text NOT NULL REFERENCES organizations(id),
  agent text NOT NULL,
  type text NOT NULL,
  status text NOT NULL CHECK(status IN ('started','completed','failed')),
  started_at bigint NOT NULL,
  completed_at bigint,
  metadata text NOT NULL
);

CREATE INDEX nexus_missions_office ON nexus_missions(office,updated_at DESC);
CREATE INDEX nexus_events_mission ON nexus_mission_events(mission_id,started_at);

GRANT SELECT,INSERT,UPDATE ON nexus_missions,nexus_mission_events TO nexus_client;

ALTER TABLE nexus_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_missions FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_missions_access ON nexus_missions USING (
  office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_missions.office
    AND active AND role='manager'
  )
) WITH CHECK (
  office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_missions.office
    AND active AND role='manager'
  )
);

ALTER TABLE nexus_mission_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_mission_events FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_events_access ON nexus_mission_events USING (
  office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_mission_events.office
    AND active AND role='manager'
  )
) WITH CHECK (
  office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_mission_events.office
    AND active AND role='manager'
  )
);

INSERT INTO nexus_version VALUES(3);
