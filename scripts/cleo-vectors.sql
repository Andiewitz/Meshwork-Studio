-- Optional. Run in the AI database after migration 0031.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS cleo_vectors (
  workspace_id text NOT NULL, id text NOT NULL, model text NOT NULL,
  embedding vector(768) NOT NULL,
  PRIMARY KEY (workspace_id,id,model),
  FOREIGN KEY (workspace_id,id) REFERENCES cleo_chunks ON DELETE CASCADE
);
