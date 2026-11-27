-- Byrgi agents: Docker Agent (cagent) agents and the Docker MCP Gateway.

ALTER TABLE services DROP CONSTRAINT services_kind_check;
ALTER TABLE services ADD CONSTRAINT services_kind_check CHECK (kind IN ('app','model','mcp','agent'));

-- One MCP gateway per project environment: its spec is the environment's
-- tool allowlist, and agents in the environment connect to it.
CREATE UNIQUE INDEX services_one_mcp_per_env ON services (environment_id) WHERE kind = 'mcp' AND deleted_at IS NULL;

-- Tool calls land in the audit log; make filtering by action cheap.
CREATE INDEX audit_log_action_idx ON audit_log (action, id DESC);
