CREATE TABLE nexus_feedback (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  prompt text NOT NULL,
  response text NOT NULL,
  rating smallint NOT NULL CHECK(rating IN (-1,1)),
  rationale text NOT NULL DEFAULT '',
  created_at bigint NOT NULL
);
CREATE INDEX nexus_feedback_office ON nexus_feedback(office,created_at DESC);

CREATE TABLE nexus_datasets (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  created_by integer NOT NULL REFERENCES people(id),
  created_at bigint NOT NULL
);
CREATE TABLE nexus_dataset_cases (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  dataset_id text NOT NULL REFERENCES nexus_datasets(id) ON DELETE CASCADE,
  payload text NOT NULL,
  created_at bigint NOT NULL
);
CREATE TABLE nexus_prompt_versions (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  version integer NOT NULL,
  instructions text NOT NULL,
  status text NOT NULL CHECK(status IN ('draft','evaluated','active','archived','rejected')),
  score numeric(6,5),
  created_by integer NOT NULL REFERENCES people(id),
  approved_by integer REFERENCES people(id),
  created_at bigint NOT NULL,
  promoted_at bigint,
  UNIQUE(office,version)
);
CREATE TABLE nexus_evaluation_runs (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  dataset_id text NOT NULL REFERENCES nexus_datasets(id),
  prompt_version_id text NOT NULL REFERENCES nexus_prompt_versions(id),
  status text NOT NULL CHECK(status IN ('running','passed','failed')),
  score numeric(6,5) NOT NULL,
  result text NOT NULL,
  created_by integer NOT NULL REFERENCES people(id),
  created_at bigint NOT NULL
);

CREATE TABLE nexus_workflows (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  trigger_type text NOT NULL CHECK(trigger_type IN ('manual','booking.created','booking.cancelled','scheduled')),
  conditions text NOT NULL DEFAULT '{}',
  action_type text NOT NULL CHECK(action_type IN ('create_review_task')),
  action_config text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  schedule_at bigint,
  created_by integer NOT NULL REFERENCES people(id),
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE TABLE nexus_workflow_runs (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  workflow_id text NOT NULL REFERENCES nexus_workflows(id),
  trigger_type text NOT NULL,
  status text NOT NULL CHECK(status IN ('completed','failed','skipped')),
  details text NOT NULL,
  started_at bigint NOT NULL,
  completed_at bigint NOT NULL
);
CREATE TABLE nexus_automation_tasks (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  workflow_id text NOT NULL REFERENCES nexus_workflows(id),
  run_id text NOT NULL REFERENCES nexus_workflow_runs(id),
  booking_id text,
  title text NOT NULL,
  status text NOT NULL CHECK(status IN ('awaiting_approval','approved','completed','cancelled')),
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE INDEX nexus_workflows_due ON nexus_workflows(active,trigger_type,schedule_at);
CREATE INDEX nexus_workflow_runs_office ON nexus_workflow_runs(office,started_at DESC);
CREATE INDEX nexus_automation_tasks_office ON nexus_automation_tasks(office,status,created_at DESC);

CREATE TABLE nexus_tenant_budgets (
  office text PRIMARY KEY REFERENCES organizations(id),
  monthly_limit_usd numeric(10,2) NOT NULL CHECK(monthly_limit_usd BETWEEN 0 AND 10000000),
  updated_by integer NOT NULL REFERENCES people(id),
  updated_at bigint NOT NULL
);
ALTER TABLE nexus_tenant_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_tenant_budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_tenant_budgets_manager ON nexus_tenant_budgets
  USING(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_tenant_budgets.office AND m.active AND m.role='manager'
  ))
  WITH CHECK(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_tenant_budgets.office AND m.active AND m.role='manager'
  ));

CREATE TABLE nexus_learning_private (
  office text NOT NULL REFERENCES organizations(id),
  setting text NOT NULL,
  value text NOT NULL,
  updated_by integer NOT NULL REFERENCES people(id),
  updated_at bigint NOT NULL,
  PRIMARY KEY(office,setting)
);
GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_feedback,nexus_datasets,nexus_dataset_cases,nexus_prompt_versions,nexus_evaluation_runs,
  nexus_workflows,nexus_workflow_runs,nexus_automation_tasks,nexus_tenant_budgets,nexus_learning_private TO nexus_client;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nexus_feedback','nexus_datasets','nexus_dataset_cases','nexus_prompt_versions',
    'nexus_evaluation_runs','nexus_workflows','nexus_workflow_runs','nexus_automation_tasks','nexus_learning_private']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON %I USING (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=%I.office AND m.active AND m.role=''manager'')) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=%I.office AND m.active AND m.role=''manager''))',t||'_manager',t,t,t);
  END LOOP;
END $$;

INSERT INTO nexus_version VALUES(8);
