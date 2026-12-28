-- Retire the old factor without discarding encrypted historical records.
ALTER TABLE people RENAME COLUMN otp_box TO retired_factor_box;
ALTER TABLE people RENAME COLUMN otp_step TO retired_factor_counter;
ALTER TABLE sessions RENAME COLUMN pending_box TO retired_pending_box;
ALTER TABLE sessions RENAME COLUMN pending_at TO retired_pending_at;
ALTER TABLE people ADD COLUMN protected_login boolean NOT NULL DEFAULT false;
UPDATE people SET protected_login=true WHERE retired_factor_box IS NOT NULL;
-- Existing password-only/partial sessions must not become fully authenticated.
-- Alternative proof (verified contact, passkey, recovery credential) is required.
DELETE FROM sessions WHERE uid IN (SELECT id FROM people WHERE protected_login) AND NOT strong;
ALTER TABLE recovery_codes ADD COLUMN expires bigint;
INSERT INTO nexus_version VALUES(29);
