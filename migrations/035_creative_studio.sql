-- Private, tenant-managed, bounded local creative jobs and durable assets.
CREATE TABLE nexus_creative_jobs (
 id text PRIMARY KEY,
 office text NOT NULL REFERENCES organizations(id),
 owner_uid integer NOT NULL REFERENCES people(id),
 request_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('poster','storyboard','video','imageEdit','videoEdit','report')),
 status text NOT NULL CHECK(status IN ('queued','running','completed','failed','cancelled')),
 input_box text NOT NULL,
 result_box text,
 mime text,
 byte_count integer CHECK(byte_count BETWEEN 0 AND 2097152),
 created_at bigint NOT NULL,
 updated_at bigint NOT NULL,
 run_token text,
 error text,
 UNIQUE(office,owner_uid,request_id)
);
CREATE INDEX nexus_creative_jobs_scope ON nexus_creative_jobs(office,created_at DESC);
ALTER TABLE nexus_creative_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_creative_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY creative_manager ON nexus_creative_jobs USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_creative_jobs.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_creative_jobs.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_creative_jobs TO nexus_client;
INSERT INTO nexus_version VALUES(35);
