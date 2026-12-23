ALTER TABLE people ADD COLUMN disabled boolean NOT NULL DEFAULT false;
INSERT INTO nexus_version VALUES(6);
