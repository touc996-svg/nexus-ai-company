-- Account-global pre-authentication data, separate from mutable notification contacts.
-- The application role already authenticates people/sessions globally. These tables
-- contain keyed lookup tags and purpose-bound ciphertext, never plaintext destinations/codes.
CREATE TABLE nexus_auth_contacts (
  uid integer PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK(channel IN ('email','sms')),
  lookup text UNIQUE NOT NULL CHECK(length(lookup)=64),
  address_box text NOT NULL,
  verified_at bigint NOT NULL
);
CREATE TABLE nexus_auth_challenges (
  lookup text PRIMARY KEY CHECK(length(lookup)=64),
  id text UNIQUE NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('register','login','recover','bind','stepup')),
  channel text NOT NULL CHECK(channel IN ('email','sms')),
  uid integer REFERENCES people(id) ON DELETE CASCADE,
  session_digest text,
  code_tag text NOT NULL CHECK(length(code_tag)=64),
  issued bigint NOT NULL,
  expires bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  window_start bigint NOT NULL,
  send_count integer NOT NULL CHECK(send_count BETWEEN 1 AND 5),
  state text NOT NULL CHECK(state IN ('pending','sent','failed','used'))
);
CREATE INDEX nexus_auth_challenges_expiry ON nexus_auth_challenges(window_start);
ALTER TABLE sessions ADD COLUMN contact_authenticated boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD COLUMN device_id text;
ALTER TABLE sessions ADD COLUMN pending_at bigint;
UPDATE sessions SET pending_at=issued WHERE pending_box IS NOT NULL;
UPDATE sessions SET device_id=md5(digest);
CREATE UNIQUE INDEX nexus_sessions_device ON sessions(device_id) WHERE device_id IS NOT NULL;
GRANT SELECT,INSERT ON nexus_auth_contacts TO nexus_client;
GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_auth_challenges TO nexus_client;
INSERT INTO nexus_version VALUES(27);
