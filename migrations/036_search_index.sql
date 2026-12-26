-- Derived, encrypted search vectors; source knowledge remains authoritative.
CREATE TABLE nexus_search_vectors (
 id text PRIMARY KEY,
 office text NOT NULL REFERENCES organizations(id),
 source_id text NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK(version>0),
 chunk_index integer NOT NULL CHECK(chunk_index>=0),
 model text NOT NULL CHECK(length(model) BETWEEN 1 AND 120),
 vector_box text NOT NULL,
 created_at bigint NOT NULL,
 UNIQUE(source_id,version,chunk_index,model)
);
CREATE INDEX nexus_search_vectors_scope ON nexus_search_vectors(office,model,source_id,version);
ALTER TABLE nexus_search_vectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_search_vectors FORCE ROW LEVEL SECURITY;
-- Knowledge visibility is enforced again by the source's existing RLS policy.
CREATE POLICY search_vectors_read ON nexus_search_vectors FOR SELECT USING(
 office=nexus_org() AND EXISTS(SELECT 1 FROM knowledge k WHERE k.id=source_id AND k.office=nexus_search_vectors.office
   AND (k.version=nexus_search_vectors.version OR EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_search_vectors.office AND m.uid=nexus_uid() AND m.active AND m.role='manager')))
);
CREATE POLICY search_vectors_insert ON nexus_search_vectors FOR INSERT WITH CHECK(
 office=nexus_org() AND EXISTS(SELECT 1 FROM knowledge k WHERE k.id=source_id AND k.office=nexus_search_vectors.office AND k.version=nexus_search_vectors.version)
 AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_search_vectors.office AND m.uid=nexus_uid() AND m.active AND m.role='manager')
);
CREATE POLICY search_vectors_delete ON nexus_search_vectors FOR DELETE USING(
 office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_search_vectors.office AND m.uid=nexus_uid() AND m.active AND m.role='manager')
);
GRANT SELECT,INSERT,DELETE ON nexus_search_vectors TO nexus_client;
INSERT INTO nexus_version VALUES(36);
