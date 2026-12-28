-- Isolated synthetic customer access, resource allocation, and financial journals.
ALTER TABLE nexus_industry_people ADD COLUMN account_uid integer REFERENCES people(id);
CREATE UNIQUE INDEX industry_self_profile ON nexus_industry_people(office,account_uid) WHERE account_uid IS NOT NULL;
ALTER TABLE nexus_industry_people ADD CHECK(account_uid IS NULL OR kind='customer');
CREATE POLICY industry_customer_profile ON nexus_industry_people FOR SELECT USING(office=nexus_org() AND account_uid=nexus_uid());
CREATE POLICY industry_customer_enroll ON nexus_industry_people FOR INSERT WITH CHECK(office=nexus_org() AND account_uid=nexus_uid() AND kind='customer' AND EXISTS(SELECT 1 FROM nexus_industry_sites s WHERE s.office=nexus_org() AND s.published AND s.synthetic));
CREATE POLICY industry_customer_operations ON nexus_industry_operations USING(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_people p WHERE p.office=nexus_org() AND p.id=profile_id AND p.account_uid=nexus_uid())) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_people p WHERE p.office=nexus_org() AND p.id=profile_id AND p.account_uid=nexus_uid()));
CREATE POLICY industry_customer_events ON nexus_industry_events FOR SELECT USING(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id));
CREATE POLICY industry_customer_event_write ON nexus_industry_events FOR INSERT WITH CHECK(office=nexus_org() AND actor=nexus_uid() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id));
CREATE TABLE nexus_industry_slots(
 office text NOT NULL REFERENCES nexus_industry_sites(office), operation_id text PRIMARY KEY REFERENCES nexus_industry_operations(id),
 resource text NOT NULL, start_min bigint NOT NULL, end_min bigint NOT NULL CHECK(end_min>start_min)
);
-- The DDL transaction locks the table and restores FORCE before any runtime access.
ALTER TABLE nexus_industry_operations NO FORCE ROW LEVEL SECURITY;
INSERT INTO nexus_industry_slots SELECT office,id,resource,start_min,end_min FROM nexus_industry_operations WHERE kind='reservation' AND state='confirmed';
ALTER TABLE nexus_industry_operations FORCE ROW LEVEL SECURITY;
CREATE INDEX industry_allocation_window ON nexus_industry_slots(office,resource,start_min,end_min);
ALTER TABLE nexus_industry_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_slots FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_allocation_read ON nexus_industry_slots FOR SELECT USING(office=nexus_org() AND (EXISTS(SELECT 1 FROM nexus_industry_people p WHERE p.office=nexus_org() AND p.account_uid=nexus_uid()) OR EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_org() AND m.uid=nexus_uid() AND m.active AND m.role='manager')));
CREATE POLICY industry_allocation_write ON nexus_industry_slots FOR ALL USING(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id)) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id AND o.state='confirmed'));
GRANT SELECT,INSERT,UPDATE,DELETE ON nexus_industry_slots TO nexus_client;
CREATE FUNCTION nexus_industry_sync_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='reservation' AND NEW.state='confirmed' THEN
 INSERT INTO nexus_industry_slots VALUES(NEW.office,NEW.id,NEW.resource,NEW.start_min,NEW.end_min)
 ON CONFLICT(operation_id) DO UPDATE SET resource=EXCLUDED.resource,start_min=EXCLUDED.start_min,end_min=EXCLUDED.end_min;
 ELSE DELETE FROM nexus_industry_slots WHERE office=NEW.office AND operation_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER industry_allocation_sync AFTER INSERT OR UPDATE OF state,start_min,end_min ON nexus_industry_operations FOR EACH ROW EXECUTE FUNCTION nexus_industry_sync_allocation();
CREATE TABLE nexus_industry_journal(
 office text NOT NULL REFERENCES nexus_industry_sites(office), operation_id text NOT NULL REFERENCES nexus_industry_operations(id),
 entry_id text NOT NULL, kind text NOT NULL CHECK(kind IN('invoice','payment','credit','refund')),
 cents bigint NOT NULL CHECK(cents>=0 AND cents<=1000000000), actor integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL,
 PRIMARY KEY(office,entry_id)
);
CREATE INDEX industry_journal_scope ON nexus_industry_journal(office,operation_id);
CREATE TABLE nexus_industry_requests(
 office text NOT NULL REFERENCES nexus_industry_sites(office), id text NOT NULL, profile_id text NOT NULL,
 operation_id text REFERENCES nexus_industry_operations(id), kind text NOT NULL CHECK(kind IN('refund','support','interview','onboarding')),
 category text NOT NULL, cents bigint NOT NULL DEFAULT 0 CHECK(cents BETWEEN 0 AND 1000000000),
 state text NOT NULL CHECK(state IN('pending','approved','rejected','resolved')), actor integer NOT NULL REFERENCES people(id),
 created_at bigint NOT NULL, updated_at bigint NOT NULL, PRIMARY KEY(office,id),
 FOREIGN KEY(office,profile_id) REFERENCES nexus_industry_people(office,id)
);
ALTER TABLE nexus_industry_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_journal FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_journal_access ON nexus_industry_journal FOR SELECT USING(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id));
CREATE POLICY industry_journal_append ON nexus_industry_journal FOR INSERT WITH CHECK(office=nexus_org() AND actor=nexus_uid() AND EXISTS(SELECT 1 FROM nexus_industry_operations o WHERE o.office=nexus_org() AND o.id=operation_id));
ALTER TABLE nexus_industry_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_industry_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY industry_request_read ON nexus_industry_requests FOR SELECT USING(office=nexus_org() AND EXISTS(SELECT 1 FROM nexus_industry_people p WHERE p.office=nexus_org() AND p.id=profile_id));
CREATE POLICY industry_request_insert ON nexus_industry_requests FOR INSERT WITH CHECK(office=nexus_org() AND actor=nexus_uid() AND state='pending' AND EXISTS(SELECT 1 FROM nexus_industry_people p WHERE p.office=nexus_org() AND p.id=profile_id));
CREATE POLICY industry_request_manage ON nexus_industry_requests FOR UPDATE USING(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_org() AND m.uid=nexus_uid() AND m.active AND m.role='manager')) WITH CHECK(office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.office=nexus_org() AND m.uid=nexus_uid() AND m.active AND m.role='manager'));
GRANT SELECT,INSERT ON nexus_industry_journal TO nexus_client;
GRANT SELECT,INSERT,UPDATE ON nexus_industry_requests TO nexus_client;
INSERT INTO nexus_version VALUES(34);
