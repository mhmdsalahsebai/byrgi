-- Environments are managed per project (production is created with the
-- project); API keys can be narrowed to one environment and/or some models.

-- NULL = every environment of the project. Deleting an environment that still
-- has active keys is refused by the API; revoked keys go with it.
ALTER TABLE api_keys ADD COLUMN environment_id uuid REFERENCES environments(id) ON DELETE CASCADE;
-- Public gateway model names (e.g. demo/llm); empty = every model in scope.
ALTER TABLE api_keys ADD COLUMN models text[] NOT NULL DEFAULT '{}';
