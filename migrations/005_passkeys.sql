CREATE TABLE nexus_passkeys (
  credential_id text PRIMARY KEY,
  uid integer NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text NOT NULL DEFAULT '[]',
  created_at bigint NOT NULL,
  last_used bigint
);
ALTER TABLE sessions ADD COLUMN stepup_at bigint;
CREATE INDEX nexus_passkeys_account ON nexus_passkeys(uid);

CREATE TABLE nexus_passkey_challenges (
  session_digest text NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
  uid integer NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK(purpose IN ('register','authenticate')),
  challenge text NOT NULL,
  expires bigint NOT NULL,
  PRIMARY KEY(session_digest,purpose)
);

ALTER TABLE nexus_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_passkeys FORCE ROW LEVEL SECURITY;
CREATE POLICY passkey_owner ON nexus_passkeys
  USING(uid=nexus_uid()) WITH CHECK(uid=nexus_uid());
ALTER TABLE nexus_passkey_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_passkey_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY passkey_challenge_owner ON nexus_passkey_challenges
  USING(uid=nexus_uid()) WITH CHECK(uid=nexus_uid());

GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_passkeys,nexus_passkey_challenges TO nexus_client;
INSERT INTO nexus_version VALUES(5);
