import { readFileSync } from "node:fs";
import { searchEvidence, verifyCitations } from "@services/ai/evidence/search";
import { it, expect } from "vitest";
import pg from "pg";
import { MIGRATIONS } from "@services/ai/db/migrations";
import { EvidenceStore, publication } from "@services/ai/evidence/store";

it.skipIf(!process.env.CLEO_TEST_DATABASE_URL)(
  "publishes one revision, isolates projects and purges all text",
  async () => {
    const schema = "eval_" + crypto.randomUUID().replaceAll("-", "");
    const pool = new pg.Pool({
      connectionString: process.env.CLEO_TEST_DATABASE_URL,
      options: "-c search_path=" + schema + ",public",
    });
    try {
      await pool.query("CREATE SCHEMA " + schema);
      for (const migration of MIGRATIONS) await pool.query(migration.up);
      const store = new EvidenceStore(pool);
      const input = publication.parse({
        embedding: true,
        id: "doc",
        origin: "handler",
        path: "save.ts",
        revision: "a",
        expectedRevision: null,
        text: "function saveCanvas(){\npassword = secret\n}\n# Results\n409 stale revision",
      });
      const save = (revision: string, expectedRevision: string | null) =>
        store.publish(
          "studio",
          "owner",
          { ...input, revision, expectedRevision },
          async () => {},
        );
      await Promise.all([save("a", null), save("a", null)]);
      expect(
        (await pool.query("select count(*)::int n from cleo_chunks")).rows[0].n,
      ).toBe(2);
      expect(
        JSON.stringify((await pool.query("select * from cleo_chunks")).rows),
      ).not.toContain("secret");
      expect(await store.grant("other", "doc")).toBeNull();
      const pins = [{ id: "doc", revision: "a", kind: "evidence" as const }];
      const pack = await searchEvidence(store, "studio", pins, "saveCanvas");
      expect(pack.hits[0].first).toBe(1);
      expect(verifyCitations(pack.hits, pack.hits)).toHaveLength(1);
      expect(() =>
        verifyCitations(pack.hits, [{ ...pack.hits[0], revision: "forged" }]),
      ).toThrow();
      expect(
        (await searchEvidence(store, "other", pins, "saveCanvas")).hits,
      ).toHaveLength(0);
      expect(
        (
          await searchEvidence(store, "studio", pins, "saveCanvas", {
            generation: true,
          })
        ).hits,
      ).toHaveLength(0);
      const embedder = {
        model: "fixture-v1",
        embed: async (texts: string[]) =>
          texts.map((t) =>
            Array.from(
              { length: 768 },
              (_, i) => +(i === (/409|stale|collision/.test(t) ? 1 : 0)),
            ),
          ),
      };
      const hybrid = () =>
        searchEvidence(store, "studio", pins, "collision", {
          embedder,
          hybrid: true,
        });
      expect((await hybrid()).mode).toBe("lexical-fallback");
      if (process.env.CLEO_TEST_VECTOR === "1") {
        await pool.query(readFileSync("scripts/cleo-vectors.sql", "utf8"));
        const ranked = await hybrid();
        expect(ranked.mode).toBe("hybrid");
        expect(ranked.hits[0].excerpt).toContain("409");
      }
      const results = await Promise.allSettled([
        save("b", "a"),
        save("c", "a"),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const head = (await store.grant("studio", "doc"))!;
      await expect(save("a", null)).rejects.toThrow();
      await store.revoke("studio", "doc", head.revision);
      expect(await store.grant("studio", "doc")).toBeNull();
      expect((await pool.query("select * from cleo_chunks")).rows).toEqual([]);
      await save("d", head.revision);
      await store.purge(["studio"]);
      expect((await pool.query("select * from cleo_revisions")).rows).toEqual(
        [],
      );
    } finally {
      await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      await pool.end();
    }
  },
);
