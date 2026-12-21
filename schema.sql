-- Bootstrap in a dedicated empty database using a migration owner.
-- Database login(s) used at runtime must be able to SET ROLE nexus_client.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='nexus_client') THEN
    CREATE ROLE nexus_client NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

CREATE TABLE organizations (
  id text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE people (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login text UNIQUE NOT NULL,
  display_box text NOT NULL,
  password_hash text,
  oidc_id text UNIQUE,
  otp_box text,
  otp_step bigint NOT NULL DEFAULT -1,
  email_alert boolean NOT NULL DEFAULT false,
  sms_alert boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  CHECK (password_hash IS NOT NULL OR oidc_id IS NOT NULL)
);
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  uid integer NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  issued bigint NOT NULL,
  touched bigint NOT NULL,
  strong boolean NOT NULL DEFAULT false,
  pending_box text
);
CREATE INDEX sessions_account ON sessions(uid);
CREATE INDEX sessions_expiry ON sessions(touched);
CREATE TABLE sso_flows (digest text PRIMARY KEY, sealed text NOT NULL, expires bigint NOT NULL);
CREATE TABLE members (
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  role text NOT NULL CHECK(role IN ('manager','employee')),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(office,uid)
);
CREATE INDEX by_member ON members(uid,office) WHERE active;
CREATE TABLE connections (
  office text NOT NULL REFERENCES organizations(id),
  uid integer NOT NULL REFERENCES people(id),
  PRIMARY KEY(office,uid)
);
CREATE TABLE invites (
  digest text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  role text NOT NULL CHECK(role IN ('manager','employee','customer')),
  recipient integer NOT NULL REFERENCES people(id),
  issuer integer REFERENCES people(id),
  expires bigint NOT NULL,
  used bigint
);
CREATE TABLE bookings (
  id text PRIMARY KEY,
  office text NOT NULL REFERENCES organizations(id),
  customer integer NOT NULL REFERENCES people(id),
  assignee integer,
  slot bigint NOT NULL,
  active boolean NOT NULL,
  payload text NOT NULL,
  FOREIGN KEY(office,assignee) REFERENCES members(office,uid),
  FOREIGN KEY(office,customer) REFERENCES connections(office,uid)
);
CREATE UNIQUE INDEX provider_slot ON bookings(office,slot) WHERE active;
CREATE UNIQUE INDEX personal_slot ON bookings(customer,slot) WHERE active;
CREATE INDEX by_worker ON bookings(office,assignee);
CREATE INDEX by_customer ON bookings(customer);
CREATE TABLE reminders (
  id text PRIMARY KEY, uid integer NOT NULL REFERENCES people(id), payload text NOT NULL
);
CREATE INDEX by_recipient ON reminders(uid);
CREATE TABLE activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  office text REFERENCES organizations(id), customer integer REFERENCES people(id),
  actor integer REFERENCES people(id), kind text NOT NULL,
  stamp bigint NOT NULL, result text NOT NULL, payload text NOT NULL
);
CREATE INDEX org_activity ON activity(office,id DESC);
CREATE INDEX client_activity ON activity(customer,id DESC);
CREATE TABLE security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, stamp timestamptz NOT NULL DEFAULT now(),
  uid integer, event text NOT NULL, office text, success boolean NOT NULL
);

CREATE FUNCTION nexus_uid() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('nexus.uid',true),'')::integer
$$;
CREATE FUNCTION nexus_org() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('nexus.office',true),'')
$$;
CREATE FUNCTION nexus_can_read(org text, client integer, worker integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN nexus_org() IS NULL THEN client=nexus_uid()
    ELSE org=nexus_org() AND EXISTS (
      SELECT 1 FROM members m WHERE m.office=org AND m.uid=nexus_uid()
      AND m.active AND (m.role='manager' OR m.uid=worker)
    ) END
$$;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY booking_access ON bookings USING (nexus_can_read(office,customer,assignee))
  WITH CHECK (nexus_can_read(office,customer,assignee));
ALTER TABLE activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity FORCE ROW LEVEL SECURITY;
CREATE POLICY history_access ON activity FOR SELECT USING (nexus_can_read(office,customer,actor));
CREATE POLICY record_activity ON activity FOR INSERT WITH CHECK (
  (actor=nexus_uid() OR actor IS NULL) AND (office=nexus_org() OR (nexus_org() IS NULL AND customer=nexus_uid()))
);
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY reminder_access ON reminders USING (uid=nexus_uid() AND nexus_org() IS NULL)
  WITH CHECK (uid=nexus_uid() AND nexus_org() IS NULL);
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE connections FORCE ROW LEVEL SECURITY;
CREATE POLICY own_connections ON connections USING (uid=nexus_uid() AND nexus_org() IS NULL)
  WITH CHECK (uid=nexus_uid() AND nexus_org() IS NULL);

-- The calendar exposes times to connected customers, never booking IDs or names.
CREATE TABLE occupied (
  office text NOT NULL REFERENCES organizations(id), slot bigint NOT NULL,
  PRIMARY KEY(office,slot)
);
ALTER TABLE occupied ENABLE ROW LEVEL SECURITY;
ALTER TABLE occupied FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_access ON occupied USING (
  (nexus_org() IS NULL AND EXISTS (SELECT 1 FROM connections c WHERE c.office=occupied.office))
  OR (nexus_org()=office AND EXISTS (SELECT 1 FROM members m WHERE m.office=occupied.office AND m.uid=nexus_uid() AND m.active))
);
GRANT USAGE ON SCHEMA public TO nexus_client;
GRANT SELECT, INSERT, UPDATE ON bookings, people, members, invites, organizations TO nexus_client;
GRANT SELECT, INSERT, DELETE, UPDATE ON reminders, sessions, sso_flows TO nexus_client;
GRANT SELECT, INSERT ON activity, connections TO nexus_client;
GRANT SELECT, INSERT, DELETE ON occupied TO nexus_client;
GRANT INSERT ON security_events TO nexus_client;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO nexus_client;
CREATE TABLE key_check (id boolean PRIMARY KEY CHECK (id), sentinel text NOT NULL);
GRANT SELECT, INSERT ON key_check TO nexus_client;
CREATE TABLE nexus_version (version integer PRIMARY KEY);
INSERT INTO nexus_version VALUES (1);
