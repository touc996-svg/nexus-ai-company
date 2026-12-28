-- Legacy rows are retained until the application seals them with the existing vault.
-- NOT VALID permits migration of historical plaintext but blocks all new plaintext writes.
ALTER TABLE nexus_memories ADD COLUMN content_box text;
ALTER TABLE nexus_memories ADD CONSTRAINT nexus_memory_encrypted
 CHECK (content_box IS NOT NULL AND content = '') NOT VALID;
CREATE INDEX nexus_memory_legacy ON nexus_memories(id) WHERE content_box IS NULL;
INSERT INTO nexus_version VALUES(32);
