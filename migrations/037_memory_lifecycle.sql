-- Owner-scoped deletion for completed historical local voice turns, still forced RLS.
GRANT DELETE ON nexus_voice_turns TO nexus_client;
CREATE POLICY voice_turn_delete_closed ON nexus_voice_turns AS RESTRICTIVE FOR DELETE USING (status <> 'working' AND EXISTS (SELECT 1 FROM nexus_voice_sessions s WHERE s.id=nexus_voice_turns.session_id AND s.office=nexus_voice_turns.office AND s.uid=nexus_voice_turns.uid AND s.status <> 'connected'));
CREATE INDEX nexus_memory_expiry_owner ON nexus_memories(office,uid,expires_at);
INSERT INTO nexus_version VALUES(37);
