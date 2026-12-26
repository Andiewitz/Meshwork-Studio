import type { Migration } from "@server/lib/migrate";

// user_id is a plain column: users are owned by the Go auth service.

export const MIGRATIONS: Migration[] = [
  {
    version: "0001_core",
    up: `
      CREATE TABLE IF NOT EXISTS user_api_keys (
        id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(128) NOT NULL,
        provider VARCHAR(32) NOT NULL,
        encrypted_key TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        key_hint VARCHAR(10),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS IDX_user_api_keys_user_id ON user_api_keys (user_id);
      CREATE INDEX IF NOT EXISTS IDX_user_api_keys_provider ON user_api_keys (provider);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_api_keys_one_active_per_provider
        ON user_api_keys (user_id, provider)
        WHERE is_active = TRUE;
    `,
  },
  {
    version: "0002_jenkos_conversations_memories",
    up: `
      CREATE TABLE IF NOT EXISTS conversations (
        id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(128) NOT NULL,
        workspace_id VARCHAR(128),
        scope VARCHAR(32) NOT NULL DEFAULT 'workspace',
        title TEXT NOT NULL DEFAULT 'New Conversation',
        context JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS IDX_conversations_user_id ON conversations (user_id);
      CREATE INDEX IF NOT EXISTS IDX_conversations_workspace_id ON conversations (workspace_id);
      CREATE INDEX IF NOT EXISTS IDX_conversations_scope ON conversations (scope);
      CREATE INDEX IF NOT EXISTS IDX_conversations_updated_at ON conversations (updated_at);

      CREATE TABLE IF NOT EXISTS messages (
        id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id VARCHAR(128) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        tool_calls JSONB,
        tool_results JSONB,
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS IDX_messages_conversation_id ON messages (conversation_id);
      CREATE INDEX IF NOT EXISTS IDX_messages_created_at ON messages (created_at);

      CREATE TABLE IF NOT EXISTS memories (
        id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(128) NOT NULL,
        workspace_id VARCHAR(128),
        scope VARCHAR(32) NOT NULL DEFAULT 'global',
        category VARCHAR(64) NOT NULL DEFAULT 'fact',
        key VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        tags JSONB DEFAULT '[]'::jsonb,
        confidence REAL DEFAULT 1.0,
        source_message_id VARCHAR(128),
        last_recalled_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS IDX_memories_user_id ON memories (user_id);
      CREATE INDEX IF NOT EXISTS IDX_memories_workspace_id ON memories (workspace_id);
      CREATE INDEX IF NOT EXISTS IDX_memories_scope ON memories (scope);
      CREATE INDEX IF NOT EXISTS IDX_memories_category ON memories (category);
      CREATE INDEX IF NOT EXISTS IDX_memories_key ON memories (key);
    `,
  },
  {
    version: "0030_message_history",
    up: `
 UPDATE messages SET created_at=TIMESTAMP '1970-01-01' WHERE created_at IS NULL;
 ALTER TABLE messages ALTER COLUMN created_at SET NOT NULL;
 CREATE INDEX IF NOT EXISTS message_history_page ON messages(conversation_id,created_at DESC,id DESC);
`,
  },
  {
    version: "0031_project_evidence",
    up: `
      CREATE TABLE cleo_sources (
        workspace_id text NOT NULL, id text NOT NULL, owner_id text NOT NULL,
        revision text NOT NULL, origin text NOT NULL, path text NOT NULL, digest text NOT NULL,
        parser integer NOT NULL, published_at timestamptz NOT NULL DEFAULT now(),
        revoked boolean NOT NULL DEFAULT false, generation boolean NOT NULL DEFAULT false,
        embedding boolean NOT NULL DEFAULT false,
        PRIMARY KEY(workspace_id,id)
      );
      CREATE INDEX cleo_sources_owner ON cleo_sources(owner_id);
      CREATE TABLE cleo_revisions (
        workspace_id text NOT NULL, source_id text NOT NULL, revision text NOT NULL,
        digest text NOT NULL, PRIMARY KEY(workspace_id,source_id,revision),
        FOREIGN KEY(workspace_id,source_id) REFERENCES cleo_sources ON DELETE CASCADE
      );
      CREATE TABLE cleo_chunks (
        workspace_id text NOT NULL, source_id text NOT NULL, revision text NOT NULL,
        id text NOT NULL, heading text NOT NULL, first_line int NOT NULL, last_line int NOT NULL,
        excerpt text NOT NULL, identifiers text[] NOT NULL,
        document tsvector GENERATED ALWAYS AS (to_tsvector('simple', heading || ' ' || excerpt)) STORED,
        PRIMARY KEY(workspace_id,id),
        FOREIGN KEY(workspace_id,source_id,revision) REFERENCES cleo_revisions ON DELETE CASCADE
      );
      CREATE INDEX cleo_chunks_search ON cleo_chunks USING gin(document);
      CREATE INDEX cleo_chunks_symbols ON cleo_chunks USING gin(identifiers);
      CREATE INDEX cleo_chunks_source ON cleo_chunks(workspace_id,source_id,revision);
    `,
  },
];
