BEGIN;
CREATE SCHEMA IF NOT EXISTS connector;
CREATE TABLE IF NOT EXISTS connector.clients (
 id text PRIMARY KEY, metadata jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS connector.requests (
 digest text PRIMARY KEY, client_id text REFERENCES connector.clients, params jsonb NOT NULL,
 expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE TABLE IF NOT EXISTS connector.grants (
 id uuid PRIMARY KEY, owner_id text NOT NULL, client_id text REFERENCES connector.clients,
 assistant text NOT NULL, projects jsonb NOT NULL DEFAULT '{}', allow_create boolean NOT NULL DEFAULT false,
 last_used timestamptz, revoked boolean NOT NULL DEFAULT false, version int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS connector_owner ON connector.grants(owner_id);
CREATE TABLE IF NOT EXISTS connector.tokens (
 digest text PRIMARY KEY, grant_id uuid NOT NULL REFERENCES connector.grants, kind text NOT NULL,
 expires timestamptz NOT NULL, params jsonb, spent boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS connector_token_grant ON connector.tokens(grant_id);
CREATE TABLE IF NOT EXISTS connector.changes (
 id uuid PRIMARY KEY, grant_id uuid REFERENCES connector.grants, project text NOT NULL,
 request_key text NOT NULL, fingerprint text NOT NULL, action text NOT NULL, status text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), before_doc jsonb, after_doc jsonb, revision integer,
 UNIQUE(grant_id,request_key)
);
CREATE INDEX IF NOT EXISTS connector_history ON connector.changes(grant_id, created DESC);
ALTER TABLE connector.grants ADD COLUMN IF NOT EXISTS evidence text[] NOT NULL DEFAULT '{}';
ALTER TABLE connector.grants ADD COLUMN IF NOT EXISTS artifacts jsonb NOT NULL DEFAULT '{}';
COMMIT;
ALTER TABLE connector.changes ADD COLUMN IF NOT EXISTS grant_version int;
