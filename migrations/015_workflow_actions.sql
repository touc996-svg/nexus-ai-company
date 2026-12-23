ALTER TABLE nexus_workflows DROP CONSTRAINT nexus_workflows_action_type_check;
ALTER TABLE nexus_workflows ADD CONSTRAINT nexus_workflows_action_type_check CHECK(action_type IN ('create_review_task','operations_snapshot','ai_mission'));
INSERT INTO nexus_version VALUES(15);
