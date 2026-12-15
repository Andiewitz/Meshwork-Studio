import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { it, expect, vi } from "vitest";
import { MIGRATIONS } from "@services/metrics/db/migrations";
it("distinguishes legacy counts, uneven rates and weighted hourly totals", async () => {
  const connectionString = process.env.MIGRATION_TEST_DATABASE_URL;
  if (!connectionString) throw Error("Disposable database required");
  const schema = "metrics_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({
    connectionString,
    options: "-c search_path=" + schema,
  });
  await pool.query("CREATE SCHEMA " + schema);
  try {
    for (const migration of MIGRATIONS) await pool.query(migration.up);
    vi.doMock("@services/metrics/db/connection", () => ({ pool }));
    const { insertSnapshot, getMetricsHistory, getMetricsSummary } =
      await import("@services/metrics/db/storage");
    const sample = {
      totalRequests: 60,
      requestRate: 60,
      avgDurationMs: 10,
      memoryMb: 0,
      cpuSeconds: 0,
      eventLoopLagMs: 0,
      wsConnections: 0,
      wsRooms: 0,
      aiRequests: 3,
      totalUsers: null,
      newUsersToday: null,
      activeUsers24h: null,
      loginsToday: null,
      totalWorkspaces: null,
      totalTeams: null,
    };
    await insertSnapshot({ ...sample, sampleSeconds: 30 });
    expect((await getMetricsHistory(1))[0]).toMatchObject({
      requestsPerSecond: 2,
      aiPerSecond: 0.1,
    });
    expect((await getMetricsSummary()).requestsLastHour).toBe(60);
    await insertSnapshot({ ...sample, sampleSeconds: 15, avgDurationMs: 30 });
    expect((await getMetricsSummary()).avgDurationLastHour).toBe(20);
    await insertSnapshot(sample);
    expect(
      (await getMetricsHistory(3)).map((r) => r.requestsPerSecond),
    ).toEqual([2, 4, null]);
  } finally {
    vi.doUnmock("@services/metrics/db/connection");
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
    await pool.end();
  }
});
