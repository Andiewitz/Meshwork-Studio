import {
  pgTable,
  serial,
  timestamp,
  real,
  doublePrecision,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

export const metricsSnapshots = pgTable(
  "metrics_snapshots",
  {
    id: serial("id").primaryKey(),
    capturedAt: timestamp("captured_at").defaultNow().notNull(),
    totalRequests: real("total_requests").notNull().default(0),
    sampleSeconds: doublePrecision("sample_seconds"),
    requestRate: real("request_rate").notNull().default(0),
    avgDurationMs: real("avg_duration_ms").notNull().default(0),
    memoryMb: real("memory_mb").notNull().default(0),
    cpuSeconds: real("cpu_seconds").notNull().default(0),
    eventLoopLagMs: real("event_loop_lag_ms").notNull().default(0),
    wsConnections: integer("ws_connections").notNull().default(0),
    wsRooms: integer("ws_rooms").notNull().default(0),
    aiRequests: real("ai_requests").notNull().default(0),
    totalUsers: integer("total_users"),
    newUsersToday: integer("new_users_today"),
    activeUsers24h: integer("active_users_24h"),
    loginsToday: integer("logins_today"),
    totalWorkspaces: integer("total_workspaces"),
    totalTeams: integer("total_teams"),
  },
  (table) => [index("IDX_metrics_snapshots_captured_at").on(table.capturedAt)],
);

export const insertMetricsSnapshotSchema = createInsertSchema(
  metricsSnapshots,
).omit({
  id: true,
});

export const selectMetricsSnapshotSchema = createSelectSchema(metricsSnapshots);

export type MetricsSnapshot = typeof metricsSnapshots.$inferSelect;
export type InsertMetricsSnapshot = z.infer<typeof insertMetricsSnapshotSchema>;
