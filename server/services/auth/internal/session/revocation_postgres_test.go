package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func TestRevocationIgnoresStaleCachedSession(t *testing.T) {
	url, redisURL := os.Getenv("AUTH_TEST_DATABASE_URL"), os.Getenv("REPLAY_TEST_REDIS_URL")
	if url == "" || redisURL == "" {
		t.Skip("disposable PostgreSQL and Redis required")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("session_revoke_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE") }()
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema + ",public"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	_, err = pool.Exec(ctx, `CREATE TABLE users(id text primary key,is_active boolean); CREATE TABLE auth_sessions(id_hash text primary key,user_id text,created_at timestamptz,last_seen_at timestamptz,expires_at timestamptz,absolute_expires_at timestamptz,revoked_at timestamptz,user_agent text,ip_hash text); INSERT INTO users VALUES ('u',true)`)
	if err != nil {
		t.Fatal(err)
	}
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	defer rdb.Close()
	store := NewStore(pool, rdb, time.Hour, time.Hour, time.Hour)
	rec, raw, err := store.Create(ctx, CreateInput{UserID: "u"})
	if err != nil {
		t.Fatal(err)
	}
	defer rdb.Del(ctx, "sess:"+rec.IDHash)
	stale, err := json.Marshal(rec)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Revoke(ctx, raw); err != nil {
		t.Fatal(err)
	}
	// A validation that read before revocation can have its Redis write delayed.
	if err = rdb.Set(ctx, "sess:"+rec.IDHash, stale, time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Validate(ctx, raw); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("revoked session accepted: %v", err)
	}
}
