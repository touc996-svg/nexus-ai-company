CREATE TABLE nexus_agent_grants (
  mission_id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  granted_by integer NOT NULL REFERENCES people(id),
  granted_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  revoked_at bigint,
  CHECK (expires_at > granted_at),
  CHECK (expires_at <= granted_at + 86400000),
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at),
  FOREIGN KEY (mission_id, office)
    REFERENCES nexus_missions(id, office)
    ON DELETE CASCADE
);

CREATE INDEX nexus_agent_grants_active
ON nexus_agent_grants(office, expires_at)
WHERE revoked_at IS NULL;

GRANT SELECT, INSERT ON nexus_agent_grants TO nexus_client;
GRANT UPDATE (revoked_at) ON nexus_agent_grants TO nexus_client;

ALTER TABLE nexus_agent_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_agent_grants FORCE ROW LEVEL SECURITY;

CREATE POLICY nexus_agent_grants_access
ON nexus_agent_grants
USING (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_grants.office
      AND active
      AND role = 'manager'
  )
)
WITH CHECK (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_grants.office
      AND active
      AND role = 'manager'
  )
);


CREATE POLICY nexus_agent_grants_insert_guard
ON nexus_agent_grants
AS RESTRICTIVE
FOR INSERT
TO nexus_client
WITH CHECK (
  granted_by = nexus_uid()
  AND revoked_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM nexus_missions m
    WHERE m.id = nexus_agent_grants.mission_id
      AND m.office = nexus_agent_grants.office
      AND m.created_by = nexus_uid()
      AND m.status = 'queued'
  )
);

INSERT INTO nexus_version VALUES(17);
