ALTER TABLE nexus_telemetry ADD COLUMN sequence bigserial;
GRANT USAGE,SELECT ON SEQUENCE nexus_telemetry_sequence_seq TO nexus_client;
CREATE TABLE nexus_otel_export_cursors (
  office text PRIMARY KEY REFERENCES organizations(id),
  last_sequence bigint NOT NULL,
  updated_at bigint NOT NULL
);
GRANT SELECT,INSERT,UPDATE ON nexus_otel_export_cursors TO nexus_client;
ALTER TABLE nexus_otel_export_cursors ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_otel_export_cursors FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_otel_export_cursors_manager ON nexus_otel_export_cursors
  USING(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_otel_export_cursors.office AND m.active AND m.role='manager'
  ))
  WITH CHECK(office=nexus_org() AND EXISTS(
    SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_otel_export_cursors.office AND m.active AND m.role='manager'
  ));
INSERT INTO nexus_version VALUES(11);
