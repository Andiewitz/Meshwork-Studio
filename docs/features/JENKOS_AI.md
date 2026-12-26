# Cleo AI (reference)

> Status: active · Updated: 2026-10-12 · Context: the AI co-pilot that turns
> plain-English requests into canvas diagrams. Your AI keys are encrypted —
> how: [`../SECURITY.md`](../SECURITY.md#api-key-encryption-byok).

**Cleo** is the embedded cloud-architecture co-pilot inside Meshwork Studio.
Describe what you want in words; it reads the current canvas, remembers past
conversations per workspace, and adds or changes diagram nodes and edges for you.

---

## 🏗️ System Architecture & `jenkos_db`

Cleo owns its own dedicated database (**`jenkos_db`**), isolated under the database-per-service paradigm and accessed via `JENKOS_DATABASE_URL` (with `AI_DATABASE_URL` compatibility).

### Database Schema

1. **`conversations`**:
   - Manages threaded multi-turn chat sessions across scopes (`workspace`, `global`, `meshlabs`, `search`).
   - Fields: `id`, `user_id`, `workspace_id`, `scope`, `title`, `context`, `created_at`, `updated_at`.
2. **`messages`**:
   - Stores user messages, model thoughts, tool calls, and tool execution results.
   - Fields: `id`, `conversation_id`, `role`, `content`, `tool_calls`, `tool_results`, `metadata`, `created_at`.
3. **`memories`**:
   - Long-term architectural decisions, user preferences, system patterns, and cross-feature intelligence.
   - Fields: `id`, `user_id`, `workspace_id`, `scope`, `category`, `key`, `content`, `tags`, `confidence`, `last_recalled_at`.
4. **`user_api_keys`**:
   - AES-256-GCM encrypted BYOK keys for Google Gemini, OpenAI, Anthropic, and OpenRouter.

### Provider Model

Cleo operates on a **dual-tier provider model**:

1. **Free Tier (default):** Every user gets Cleo working out of the box with Gemini / OpenRouter fallbacks.
2. **BYOK Upgrade (optional):** Users can add their own API keys (Anthropic, OpenAI, OpenRouter, Gemini) to unlock different models on their own dollar.

### Provider Resolution

All AI requests flow through a single **resolver** (`resolveProviderForRequest`) that determines which key and provider to use:

```
POST /api/v1/ai/chat  or  POST /api/v1/jenkos/chat
        │
        ▼
resolveProviderForRequest(userId, provider?, model?)
        │
   ┌────┴─────────────────────────┐
   ▼                              ▼
BYOK path                   Free-tier fallback
(user has active key         (no provider specified,
for requested provider)      or provider is default)
   │                              │
   ▼                              ▼
decrypt stored key           read OPENROUTER_API_KEY
from jenkos_db               from environment
   │                              │
   └──────────┬───────────────────┘
              ▼
   dispatch to provider adapter
   (gemini.ts / openai.ts / anthropic.ts / openrouter.ts)
              ▼
       return response
```

**Key design rules:**

- The free-tier fallback **never queries the database** — it works from env alone.
- BYOK failures (bad decrypt, missing key) **never silently fall back** to the free tier. The user gets a specific error.
- The `source` field (`"byok"` or `"fallback"`) is logged with every request for observability.

### Resilience & Rate Limiting

Because external LLMs frequently rate limit or temporarily drop connections, Cleo implements a robust client-side retry mechanism:

- If a request fails (e.g., HTTP 429 Too Many Requests), the AI engine enters a retry loop with **exponential backoff** (e.g., waiting 2s, 4s, 8s).
- During generations, Mosh uses a "pseudo-node" (a visual loading indicator placed spatially on the canvas) to indicate where new architecture will appear, providing immediate feedback while the system retries requests in the background.

Default Rate Limits (per user):

- **BYOK:** 30 requests/min
- **Free tier:** 10 requests/min (tighter cap — app-owned key spending)

---

## 🔐 Security Model (BYOK)

Because users supply their own highly sensitive API keys (which can incur severe financial costs if leaked), Mosh employs a zero-trust, defense-in-depth storage model.

### 1. AES-256-GCM Encryption

API keys are never stored in plaintext. They are encrypted before database insertion using **AES-256-GCM**, an authenticated encryption algorithm.

- **Master Key:** The server requires an `ENCRYPTION_KEY` environment variable (32-byte Base64 string).
- **IV (Initialization Vector):** A cryptographically random 16-byte IV is generated _for every single encryption operation_.
- **Auth Tag:** GCM generates a 16-byte authentication tag ensuring the ciphertext cannot be tampered with.

### 2. Database Schema (`user_api_keys`)

When a key is stored, the database records:

- `encrypted_key`: The ciphertext (Base64)
- `iv`: The random initialization vector used (Base64)
- `auth_tag`: The GCM authentication tag (Base64)
- `key_hint`: Only the last 4 characters of the plaintext key (e.g., `...a1b2`) for UI identification.

A **partial unique index** enforces that at most one active key exists per user+provider:

```sql
CREATE UNIQUE INDEX idx_user_api_keys_one_active_per_provider
ON user_api_keys (user_id, provider) WHERE is_active = true;
```

Key creation uses a **transactional deactivate-then-insert** pattern to prevent race conditions.

### 3. In-Memory Decryption

Keys are decrypted strictly on-the-fly inside the provider resolver.

- The plaintext key exists in Node.js RAM only for the duration of the external HTTP request.
- It is never logged, printed, or returned to the client.

---

## Workspace chat context

[Workspace chat](../../client/src/features/workspace/agent/jenkos-agent.ts) sends the live canvas and current request separately from prior conversation. Selection mode limits the supplied graph to selected items and incident connections with their endpoints. The workspace keeps the visible transcript intact.

[History compaction](../../client/src/features/workspace/agent/compact-history.ts) runs locally before a chat request. Up to 16 prior user and assistant messages totaling at most 16,000 characters pass through unchanged. Above either limit, the client reserves 12,000 characters for recent exchanges and 4,000 for up to four older excerpts. It favors the original request, constraint language and recent user choices. Oversized excerpts retain both ends. Tool results and UI notices are excluded. This is a character budget, so the number of tokens varies with language and content. Restate critical details when a long discussion changes direction.

The diagram uses compact JSON. Above 48,000 characters the client omits positions and shortens long descriptions and data-exchange notes. IDs, parent references, endpoints, connection kinds and labels remain available. The graph can still exceed this threshold. Use selection mode for a focused edit. Optional memories have a separate 4,000-character allowance. Web search sends only the current question.

---

## API Endpoints

### Managing Keys

```http
# Save a key (deactivates any previous key for the same provider)
POST /api/ai/keys
{ "provider": "openai", "apiKey": "sk-..." }

# See what keys are stored (just hints, not actual keys)
GET /api/ai/keys

# Delete one
DELETE /api/ai/keys/:id

# Test a key without saving it
POST /api/ai/keys/test
{ "provider": "openai", "apiKey": "sk-..." }
```

The list endpoint returns something like:

```json
[{ "id": "uuid", "provider": "openai", "keyHint": "...wxyz", "isActive": true }]
```

### Workspace run preflight

`POST /api/v1/jenkos/workspaces/:workspaceId/runs/resolve` checks a proposed run against the signed-in user's current access and the saved canvas. Use the normal session and CSRF headers.

```json
{
  "intent": "explain",
  "baseRevision": 7,
  "selection": { "nodeIds": ["api"], "edgeIds": [] },
  "sources": []
}
```

- Active, verified viewers may use `explain` and `review`. Editors and owners may also use `propose`. No intent applies a change.
- Selection and sources are optional. Include up to eight saved plans as `{ "kind": "plan", "id": "<plan ID>", "revision": "<plan createdAt>" }`. Indexed evidence is disabled until publication checks are available.
- Success returns only workspace ID, revision, intent and source references. The response grants no reusable authority. Each future run or tool must check access again.
- Invalid requests return 400, denied access returns 403, a stale canvas or selection returns 409 and reader outages return 503. This route never invokes a model, searches project content or returns source excerpts. Ordinary chat still uses the existing proxy.

### Making AI Requests

```http
# Free tier (omit provider/model — resolver uses defaults)
POST /api/ai/chat
{
  "messages": [{ "role": "user", "content": "yo" }]
}

# BYOK (specify provider and model)
POST /api/ai/chat
{
  "provider": "anthropic",
  "model": "claude-3-opus",
  "messages": [{ "role": "user", "content": "yo" }],
  "temperature": 0.7,
  "maxTokens": 1000
}

# See available providers and models
GET /api/ai/providers
```

---

## Supported Providers

| Provider   | Key          | Adapter                   | BYOK Required?         |
| ---------- | ------------ | ------------------------- | ---------------------- |
| OpenRouter | `openrouter` | `providers/openrouter.ts` | No (free tier default) |
| OpenAI     | `openai`     | `providers/openai.ts`     | Yes                    |
| Anthropic  | `anthropic`  | `providers/anthropic.ts`  | Yes                    |

---

## Errors

| Code                      | HTTP | What happened                                 | Fix                                                  |
| ------------------------- | ---- | --------------------------------------------- | ---------------------------------------------------- |
| `BYOK_DECRYPT_FAILED`     | 500  | Stored key exists but decryption failed       | Remove and re-add the key                            |
| `NO_ACTIVE_KEY`           | 404  | No stored key for the requested BYOK provider | Add a key in settings, or use the default provider   |
| `FALLBACK_NOT_CONFIGURED` | 503  | `OPENROUTER_API_KEY` env var not set          | Set it in server configuration                       |
| `PROVIDER_ERROR`          | 502  | Upstream provider rejected the request        | Check the provider's status page                     |
| `RATE_LIMIT_EXCEEDED`     | 429  | Too many requests                             | Wait for cooldown, or add BYOK key for higher limits |

## Project research pilot

Apply the normal AI migrations through `0031_project_evidence` and the idempotent connector `schema.sql` on their respective databases. Start with `CLEO_RETRIEVAL=1` on Studio and rebuild with `VITE_CLEO_RETRIEVAL=1`. Only publish reviewed, project-visible excerpts. Redaction is best effort. For semantic ranking install pgvector, run `scripts/cleo-vectors.sql` on the AI database and configure a trusted HTTPS embeddings endpoint and pinned 768-dimensional model. Source and query opt-ins control disclosure to this service.

Enable `CLEO_RUNS` for Gemini and then `CLEO_PROPOSALS` for reviewed additions. Each model turn consumes quota. Enable `CLEO_MCP` on Studio for connector evidence and `CLEO_MCP_PATCHES` on the connector for patch previews and reviewed proposals. Set each to 1 only in the intended environment. Connector evidence also needs an explicit project grant. Clients should retain the exact normalized preview inputs, digest and a stable request key, and check change status after human review.

**Run limits.** The isolated research route pins `gemini-4-helium` and does not fall back to another provider. It uses a 30-second deadline, a maximum of six turns, 12 tool calls and one repair. It stops after the reported or estimated token count exceeds 32,000. This count can include a final billable response that crosses the limit. Do not treat it as a hard spending limit.

**Project files.** Open **Artifacts** directly in Cleo’s toolbar. The file browser works with project research disabled. On phones, use **Browse files** to return to the folder list.

- **root.json** shows the current canvas in Studio’s native export format, including unsaved edits and nested diagrams. Edit the board to update this read-only file. Copy or download it from the reader.
- **Plans**, **Important documents** and **Instructions** hold project files. Use **+** to create one or **Import file** to open a local Markdown, text or JSON file as a draft. Importing JSON here leaves the canvas unchanged. Use **Edit file** to rename or move a file. **Save file** shares the draft with the project. Unsaved drafts live in the open panel and can be lost on reload.
- Open a file to read it. **History** shows versions and pending connector drafts. Under **File options**, choose **Compare versions** to review changes. Instructions are ordinary files. Cleo only receives their contents when you select them for research.

**Storage.** Saving requires `ARTIFACT_S3_BUCKET` and a private bucket that honors conditional writes. Existing plan objects are read as version one. The new JSON archive contains up to 50 versions, 10 pending drafts, 100 request receipts and 4 MB total. New versions invalidate pending drafts based on an older head. The normal plan purge and recovery paths include the archive. Use the current recovery tool for backups containing versioned artifacts.

With project research enabled, choose **Attach to Cleo** to send a saved version with a follow-up. This rechecks access each turn and keeps the pin outside chat summaries. Owners can use **Publish decision** to copy a reviewed head into project search. A promoted decision is search-only by default. Revoke the published source separately to purge the searchable copy. Semantic search never embeds unpromoted artifacts. For MCP set `CLEO_MCP_ARTIFACTS=1` on Studio and grant per-project read or draft access in Settings. Connector proposals require edit access and cannot publish decisions.

To roll back, disable proposals, MCP artifact access and MCP patches first. Reject pending reviews, revoke connector grants and stop runs and retrieval. Disable the client flag and rebuild. Keep existing schemas during rollback. Revoke individual sources to purge searchable content. Rebuild from approved source revisions before reopening access. See the [evaluation record](../../plans/JENKOS-RAG-AND-MCP.md) for remaining release gates.
