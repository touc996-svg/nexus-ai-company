CREATE TABLE nexus_mcp_servers (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id),
 name text NOT NULL, transport text NOT NULL CHECK(transport IN ('streamable-http','stdio')),
 endpoint text, command_id text, args text NOT NULL DEFAULT '[]', credentials_box text,
 status text NOT NULL DEFAULT 'unverified' CHECK(status IN ('unverified','connected','error','revoked')),
 created_by integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL, updated_at bigint NOT NULL, revoked_at bigint,
 UNIQUE(id,office), CHECK((transport='streamable-http' AND endpoint IS NOT NULL AND command_id IS NULL) OR
 (transport='stdio' AND endpoint IS NULL AND command_id IS NOT NULL))
);
CREATE TABLE nexus_mcp_tools (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), server_id uuid NOT NULL,
 name text NOT NULL, description text NOT NULL DEFAULT '', input_schema text NOT NULL, output_schema text,
 permission text NOT NULL DEFAULT 'sensitive' CHECK(permission IN ('read','write','sensitive')),
 approved boolean NOT NULL DEFAULT false, allowed_agents text NOT NULL DEFAULT '[]',
 revoked_at bigint, updated_at bigint NOT NULL,
 UNIQUE(id,office), UNIQUE(server_id,name), FOREIGN KEY(server_id,office) REFERENCES nexus_mcp_servers(id,office)
);
CREATE TABLE nexus_mcp_approvals (
 id uuid PRIMARY KEY, office text NOT NULL REFERENCES organizations(id), tool_id uuid NOT NULL,
 arguments_box text NOT NULL, status text NOT NULL CHECK(status IN ('pending','executing','completed','unknown','rejected')),
 requested_by integer NOT NULL REFERENCES people(id), created_at bigint NOT NULL,
 FOREIGN KEY(tool_id,office) REFERENCES nexus_mcp_tools(id,office)
);
CREATE INDEX nexus_mcp_servers_office ON nexus_mcp_servers(office);
CREATE INDEX nexus_mcp_tools_office ON nexus_mcp_tools(office,server_id);
CREATE INDEX nexus_mcp_approvals_office ON nexus_mcp_approvals(office,status);
ALTER TABLE nexus_mcp_servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_mcp_servers FORCE ROW LEVEL SECURITY;
ALTER TABLE nexus_mcp_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_mcp_tools FORCE ROW LEVEL SECURITY;
ALTER TABLE nexus_mcp_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexus_mcp_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY mcp_servers_manager ON nexus_mcp_servers USING (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_servers.office AND m.active AND m.role='manager')) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_servers.office AND m.active AND m.role='manager'));
CREATE POLICY mcp_tools_manager ON nexus_mcp_tools USING (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_tools.office AND m.active AND m.role='manager')) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_tools.office AND m.active AND m.role='manager'));
CREATE POLICY mcp_approvals_manager ON nexus_mcp_approvals USING (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_approvals.office AND m.active AND m.role='manager')) WITH CHECK (office=nexus_org() AND EXISTS(SELECT 1 FROM members m WHERE m.uid=nexus_uid() AND m.office=nexus_mcp_approvals.office AND m.active AND m.role='manager'));
GRANT SELECT,INSERT,UPDATE ON nexus_mcp_servers,nexus_mcp_tools,nexus_mcp_approvals TO nexus_client;
CREATE POLICY mcp_server_revoked_guard ON nexus_mcp_servers AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
CREATE POLICY mcp_tool_revoked_guard ON nexus_mcp_tools AS RESTRICTIVE FOR UPDATE TO nexus_client USING(revoked_at IS NULL) WITH CHECK(true);
INSERT INTO nexus_version VALUES(22);
