-- Pre-authentication WebAuthn challenges contain no account identity or secrets.
-- The browser receives a separate random HttpOnly flow cookie, stored only as
-- its digest here. Existing credentials, accounts, and sessions are untouched.
CREATE TABLE nexus_passkey_logins (
  flow_digest text PRIMARY KEY CHECK(length(flow_digest)=64),
  challenge text NOT NULL,
  expires bigint NOT NULL
);
CREATE INDEX nexus_passkey_logins_expiry ON nexus_passkey_logins(expires);
GRANT SELECT,INSERT,DELETE ON nexus_passkey_logins TO nexus_client;
INSERT INTO nexus_version VALUES(28);
