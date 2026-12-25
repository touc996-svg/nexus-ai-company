CREATE POLICY nexus_agent_grants_revocation_guard
ON nexus_agent_grants
AS RESTRICTIVE
FOR UPDATE
TO nexus_client
USING (revoked_at IS NULL)
WITH CHECK (revoked_at IS NOT NULL);

INSERT INTO nexus_version VALUES(18);
