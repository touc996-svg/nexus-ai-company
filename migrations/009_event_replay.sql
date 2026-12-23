ALTER TABLE nexus_mission_events ADD COLUMN sequence bigserial;
GRANT USAGE,SELECT ON SEQUENCE nexus_mission_events_sequence_seq TO nexus_client;
CREATE UNIQUE INDEX nexus_mission_events_sequence ON nexus_mission_events(mission_id,sequence);
INSERT INTO nexus_version VALUES(9);
