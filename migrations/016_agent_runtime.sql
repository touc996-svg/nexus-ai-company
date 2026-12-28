ALTER TABLE nexus_missions
ADD CONSTRAINT nexus_missions_id_office_unique
UNIQUE(id, office);

CREATE TABLE nexus_agent_tasks (
  id text PRIMARY KEY,
  mission_id text NOT NULL,
  office text NOT NULL REFERENCES organizations(id),
  agent_id text NOT NULL,
  task_type text NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK(status IN (
      'pending','running','retrying',
      'completed','failed','cancelled',
      'awaiting_approval'
    )),
  priority integer NOT NULL DEFAULT 5
    CHECK(priority BETWEEN 1 AND 10),
  attempts integer NOT NULL DEFAULT 0
    CHECK(attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3
    CHECK(max_attempts BETWEEN 1 AND 10),
  payload text NOT NULL,
  result text,
  error_code text,
  lease_owner text,
  lease_expires_at bigint,
  available_at bigint NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE(office, idempotency_key),
  UNIQUE(id, mission_id, office),
  FOREIGN KEY(mission_id, office)
    REFERENCES nexus_missions(id, office)
    ON DELETE CASCADE
);

CREATE INDEX nexus_agent_tasks_queue
ON nexus_agent_tasks(
  office, status, available_at, priority DESC
);

CREATE INDEX nexus_agent_tasks_mission
ON nexus_agent_tasks(office, mission_id);

CREATE INDEX nexus_agent_tasks_leases
ON nexus_agent_tasks(office, lease_expires_at)
WHERE status = 'running';

CREATE TABLE nexus_agent_dependencies (
  task_id text NOT NULL,
  depends_on text NOT NULL,
  mission_id text NOT NULL,
  office text NOT NULL,
  PRIMARY KEY(task_id, depends_on),
  CHECK(task_id <> depends_on),
  FOREIGN KEY(task_id, mission_id, office)
    REFERENCES nexus_agent_tasks(id, mission_id, office)
    ON DELETE CASCADE,
  FOREIGN KEY(depends_on, mission_id, office)
    REFERENCES nexus_agent_tasks(id, mission_id, office)
    ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE
ON nexus_agent_tasks TO nexus_client;

GRANT SELECT, INSERT
ON nexus_agent_dependencies TO nexus_client;

ALTER TABLE nexus_agent_tasks
ENABLE ROW LEVEL SECURITY;

ALTER TABLE nexus_agent_tasks
FORCE ROW LEVEL SECURITY;

CREATE POLICY nexus_agent_tasks_access
ON nexus_agent_tasks
USING (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_tasks.office
      AND active AND role = 'manager'
  )
)
WITH CHECK (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_tasks.office
      AND active AND role = 'manager'
  )
);

ALTER TABLE nexus_agent_dependencies
ENABLE ROW LEVEL SECURITY;

ALTER TABLE nexus_agent_dependencies
FORCE ROW LEVEL SECURITY;

CREATE POLICY nexus_agent_dependencies_access
ON nexus_agent_dependencies
USING (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_dependencies.office
      AND active AND role = 'manager'
  )
)
WITH CHECK (
  office = nexus_org()
  AND EXISTS (
    SELECT 1 FROM members
    WHERE uid = nexus_uid()
      AND members.office = nexus_agent_dependencies.office
      AND active AND role = 'manager'
  )
);

INSERT INTO nexus_version VALUES(16);
