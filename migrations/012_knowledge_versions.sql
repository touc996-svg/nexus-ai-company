ALTER TABLE knowledge ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version > 0);

CREATE TABLE nexus_knowledge_versions (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  source_id text NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK(version > 0),
  title text NOT NULL,
  audience text NOT NULL CHECK(audience IN ('customer','staff')),
  payload text NOT NULL,
  created_by integer NOT NULL REFERENCES people(id),
  created_at bigint NOT NULL,
  UNIQUE(source_id,version)
);
CREATE INDEX nexus_knowledge_versions_office ON nexus_knowledge_versions(office,source_id,version DESC);

CREATE TABLE nexus_knowledge_chunks (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  source_id text NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK(version > 0),
  chunk_index integer NOT NULL CHECK(chunk_index >= 0),
  audience text NOT NULL CHECK(audience IN ('customer','staff')),
  payload text NOT NULL,
  created_at bigint NOT NULL,
  UNIQUE(source_id,version,chunk_index)
);
CREATE INDEX nexus_knowledge_chunks_office ON nexus_knowledge_chunks(office,source_id,version,chunk_index);

GRANT SELECT,INSERT ON nexus_knowledge_versions TO nexus_client;
GRANT SELECT,INSERT,DELETE ON nexus_knowledge_chunks TO nexus_client;
ALTER TABLE nexus_knowledge_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_knowledge_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_knowledge_versions_access ON nexus_knowledge_versions
  USING (office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_knowledge_versions.office
      AND active AND role='manager'
  ))
  WITH CHECK (office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_knowledge_versions.office
      AND active AND role='manager'
  ));
ALTER TABLE nexus_knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_knowledge_chunks FORCE ROW LEVEL SECURITY;
CREATE POLICY nexus_knowledge_chunks_access ON nexus_knowledge_chunks
  USING (office=nexus_org() AND (
    EXISTS(SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_knowledge_chunks.office AND active)
    OR (audience='customer' AND EXISTS(
      SELECT 1 FROM connections WHERE uid=nexus_uid() AND connections.office=nexus_knowledge_chunks.office
    ))
  ))
  WITH CHECK (office=nexus_org() AND EXISTS(
    SELECT 1 FROM members WHERE uid=nexus_uid() AND members.office=nexus_knowledge_chunks.office
      AND active AND role='manager'
  ));

INSERT INTO nexus_version VALUES(12);
