-- Byrgi base schema. PostgreSQL is the only state store in the MVP:
-- projects, servers, services, releases, deployments, jobs, secrets, audit.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE projects (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,38}$'),
    name        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE environments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        text NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,20}$'),
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_id, name)
);

CREATE TABLE join_tokens (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash  text NOT NULL UNIQUE,        -- sha256 of the token; the raw token is shown once
    name        text NOT NULL,               -- name the new server will get
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE servers (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name          text NOT NULL UNIQUE,
    status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','online','offline')),
    capabilities  jsonb NOT NULL DEFAULT '{}'::jsonb,
    agent_version text NOT NULL DEFAULT '',
    last_seen_at  timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE services (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    environment_id  uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    server_id       uuid NOT NULL REFERENCES servers(id),   -- the user picks the server
    name            text NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,38}$'),
    kind            text NOT NULL CHECK (kind IN ('app','model')),
    driver          text NOT NULL,                           -- app | model.vllm
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (environment_id, name)
);

-- Releases are immutable snapshots of a service's spec.
CREATE TABLE releases (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    service_id  uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    version     int  NOT NULL,
    spec        jsonb NOT NULL,          -- secret values are references, never plaintext
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (service_id, version)
);

CREATE TABLE deployments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id      uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
    service_id      uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    server_id       uuid NOT NULL REFERENCES servers(id),
    phase           text NOT NULL DEFAULT 'queued',
    message         text NOT NULL DEFAULT '',
    failure_reason  text NOT NULL DEFAULT '',
    progress        double precision NOT NULL DEFAULT 0,
    container_id    text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deployments_service_idx ON deployments (service_id, created_at DESC);

CREATE TABLE deployment_events (
    id             bigserial PRIMARY KEY,
    deployment_id  uuid NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
    phase          text NOT NULL,
    message        text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- Job queue: claimed with SELECT ... FOR UPDATE SKIP LOCKED.
CREATE TABLE jobs (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    server_id      uuid NOT NULL REFERENCES servers(id),
    kind           text NOT NULL CHECK (kind IN ('deploy','stop')),
    deployment_id  uuid NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
    status         text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','done','failed')),
    attempts       int  NOT NULL DEFAULT 0,
    last_error     text NOT NULL DEFAULT '',
    sent_at        timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_pending_idx ON jobs (server_id, created_at) WHERE status = 'queued';

-- Secrets are AES-256-GCM encrypted with the master key (BYRGI_MASTER_KEY).
CREATE TABLE secrets (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    environment_id  uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    name            text NOT NULL CHECK (name ~ '^[A-Z_][A-Z0-9_]*$'),
    ciphertext      bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (environment_id, name)
);

-- Model metadata captured at deploy time (license gate, size, checksums).
CREATE TABLE models (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hf_repo             text NOT NULL,
    revision            text NOT NULL,
    license             text NOT NULL DEFAULT '',
    gated               boolean NOT NULL DEFAULT false,
    weights_bytes       bigint NOT NULL DEFAULT 0,
    est_vram_bytes      bigint NOT NULL DEFAULT 0,
    license_acked_at    timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (hf_repo, revision)
);

CREATE TABLE audit_log (
    id          bigserial PRIMARY KEY,
    actor       text NOT NULL,
    action      text NOT NULL,
    target      text NOT NULL DEFAULT '',
    details     jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
