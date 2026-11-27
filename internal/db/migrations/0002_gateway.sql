-- Byrgi gateway: LiteLLM gateway, per-project API keys, usage, model management.

-- API keys for the gateway. Each key belongs to one project and may call only
-- that project's models. The raw key is shown once; LiteLLM stores the same
-- sha256 hash, which is how usage rows are attributed to keys.
CREATE TABLE api_keys (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
    prefix           text NOT NULL,              -- first characters, for display
    token_hash       text NOT NULL UNIQUE,       -- sha256 hex of the raw key (= LiteLLM token)
    rpm_limit        int CHECK (rpm_limit > 0),
    tpm_limit        int CHECK (tpm_limit > 0),
    max_parallel     int CHECK (max_parallel > 0),
    max_budget       double precision CHECK (max_budget > 0),
    budget_duration  text NOT NULL DEFAULT '',   -- LiteLLM duration, e.g. 30d; '' = lifetime budget
    expires_at       timestamptz,
    revoked_at       timestamptz,
    models_synced    text NOT NULL DEFAULT '',   -- hash of the model list last pushed to LiteLLM
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_keys_project_idx ON api_keys (project_id) WHERE revoked_at IS NULL;

-- Gateway state per model service, written by the reconciler for the UI.
CREATE TABLE gateway_models (
    service_id   uuid PRIMARY KEY,               -- no FK: rows outlive deleted services until removed from LiteLLM
    model_name   text NOT NULL,                  -- public name, e.g. demo/llm
    status       text NOT NULL CHECK (status IN ('registered','unreachable','error')),
    error        text NOT NULL DEFAULT '',
    updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Request-level usage copied from LiteLLM's spend logs (deduplicated by request id).
CREATE TABLE usage_events (
    request_id         text PRIMARY KEY,
    started_at         timestamptz NOT NULL,
    api_key_hash       text NOT NULL DEFAULT '',
    model              text NOT NULL DEFAULT '',
    status             text NOT NULL DEFAULT 'success',  -- success | failure (rejected: auth, rate limit, upstream error)
    prompt_tokens      bigint NOT NULL DEFAULT 0,
    completion_tokens  bigint NOT NULL DEFAULT 0,
    total_tokens       bigint NOT NULL DEFAULT 0,
    spend              double precision NOT NULL DEFAULT 0
);
CREATE INDEX usage_events_time_idx ON usage_events (started_at);
CREATE INDEX usage_events_key_idx ON usage_events (api_key_hash, started_at);

-- Services are deleted in two steps: marked, stopped on the node, then removed.
ALTER TABLE services ADD COLUMN deleted_at timestamptz;

-- Jobs that are not about a deployment (model cache cleanup).
ALTER TABLE jobs ALTER COLUMN deployment_id DROP NOT NULL;
ALTER TABLE jobs ADD COLUMN payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('deploy','stop','purge_cache'));
ALTER TABLE jobs ADD CONSTRAINT jobs_deployment_check CHECK (kind = 'purge_cache' OR deployment_id IS NOT NULL);
