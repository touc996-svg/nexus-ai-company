CREATE TABLE nexus_receptionist_events (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  call_ref text NOT NULL,
  event text NOT NULL CHECK(event IN ('started','public_answer','verification_required','paired','private_answer','transfer_requested','unavailable')),
  stamp bigint NOT NULL
);
CREATE INDEX receptionist_recent ON nexus_receptionist_events(office,stamp DESC);
GRANT SELECT,INSERT ON nexus_receptionist_events TO nexus_client;
ALTER TABLE nexus_receptionist_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_receptionist_events FORCE ROW LEVEL SECURITY;
CREATE POLICY receptionist_read ON nexus_receptionist_events FOR SELECT USING(
 office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_receptionist_events.office AND m.uid=nexus_uid() AND m.active AND m.role='manager')
);
CREATE POLICY receptionist_write ON nexus_receptionist_events FOR INSERT WITH CHECK(nexus_uid() IS NULL);
INSERT INTO nexus_version VALUES(14);
