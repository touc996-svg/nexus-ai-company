ALTER TABLE sessions ADD COLUMN remembered boolean NOT NULL DEFAULT false;
INSERT INTO nexus_version VALUES(25);
