-- Additive extension: published fictional catalogs and isolated transactional demo operations.
-- Existing bookings, identities, billing and protected records are unchanged.
CREATE TABLE nexus_industry_sites (
 office text PRIMARY KEY REFERENCES organizations(id), owner_uid integer NOT NULL REFERENCES people(id),
 template_id text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 catalog jsonb NOT NULL CHECK(jsonb_typeof(catalog)='object'),
 published boolean NOT NULL DEFAULT false, synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 created_at bigint NOT NULL, UNIQUE(owner_uid,template_id)
);
CREATE TABLE nexus_industry_people (
 office text NOT NULL REFERENCES nexus_industry_sites(office), id text NOT NULL,
 kind text NOT NULL CHECK(kind IN('customer','staff')), label text NOT NULL,
 PRIMARY KEY(office,id)
);
CREATE TABLE nexus_industry_operations (
 id text PRIMARY KEY, office text NOT NULL REFERENCES nexus_industry_sites(office),
 actor integer NOT NULL REFERENCES people(id), profile_id text NOT NULL,
 request_id text NOT NULL, kind text NOT NULL CHECK(kind IN('reservation','membership','application')),
 state text NOT NULL CHECK(state IN('quoted','confirmed','cancelled','submitted','reviewing','withdrawn','frozen')),
 item_id text NOT NULL, resource text, start_min bigint, end_min bigint,
 amount_cents bigint NOT NULL CHECK(amount_cents>=0),
 detail jsonb NOT NULL CHECK(jsonb_typeof(detail)='object'),
 catalog_revision integer NOT NULL, created_at bigint NOT NULL, updated_at bigint NOT NULL,
 FOREIGN KEY(office,profile_id) REFERENCES nexus_industry_people(office,id),
 UNIQUE(office,actor,request_id),
 CHECK((kind='reservation' AND resource IS NOT NULL AND start_min IS NOT NULL AND end_min>start_min)
 OR (kind<>'reservation' AND resource IS NULL AND start_min IS NULL AND end_min IS NULL))
);
CREATE INDEX nexus_industry_allocations ON nexus_industry_operations(office,resource,start_min,end_min) WHERE state='confirmed';
CREATE TABLE nexus_industry_events (
 sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 office text NOT NULL REFERENCES nexus_industry_sites(office), operation_id text NOT NULL REFERENCES nexus_industry_operations(id),
 event text NOT NULL, actor integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL
);
CREATE INDEX nexus_industry_event_scope ON nexus_industry_events(office,sequence);
ALTER TABLE nexus_industry_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_sites FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_public_catalog ON nexus_industry_sites FOR SELECT USING(published AND synthetic);
CREATE POLICY industry_owner_discovery ON nexus_industry_sites FOR SELECT USING(owner_uid=nexus_uid() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_sites.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
CREATE POLICY industry_manage_site ON nexus_industry_sites FOR ALL USING(
 office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_sites.office AND m.uid=nexus_uid() AND m.active AND m.role='manager')
) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_sites.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
ALTER TABLE nexus_industry_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_people FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_people_manager ON nexus_industry_people USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_people.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_people.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
ALTER TABLE nexus_industry_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_operations_manager ON nexus_industry_operations USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_operations.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_operations.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
ALTER TABLE nexus_industry_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_events FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_events_manager ON nexus_industry_events USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_events.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'))
 WITH CHECK(office=nexus_org() AND actor=nexus_uid() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_industry_events.office AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_industry_sites,nexus_industry_operations TO nexus_client;
GRANT SELECT,INSERT ON nexus_industry_people,nexus_industry_events TO nexus_client;
GRANT USAGE,SELECT ON SEQUENCE nexus_industry_events_sequence_seq TO nexus_client;
INSERT INTO nexus_version VALUES(33);
