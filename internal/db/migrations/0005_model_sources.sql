-- Hosted models (OpenAI, Anthropic, ...) are served by the gateway alone and
-- run on no server, so a service's server is now optional.
ALTER TABLE services ALTER COLUMN server_id DROP NOT NULL;
