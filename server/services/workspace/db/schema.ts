import {
  pgTable,
  text,
  serial,
  timestamp,
  integer,
  jsonb,
  boolean,
  index,
  primaryKey,
  uuid,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { sql } from "drizzle-orm";
import {
  type UpsertWorkspaceCollaborator,
  type WorkspaceCollaboratorPermission,
  workspaceCollaboratorPermissionSchema,
} from "@shared/schema/workspace-contract";

import crypto from "node:crypto";

export const collections = pgTable(
  "collections",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    userId: text("user_id"),
    parentId: integer("parent_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => ({
    userParentIdx: index("IDX_collections_user_parent").on(
      table.userId,
      table.parentId,
    ),
  }),
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title").notNull(),
    type: text("type").notNull().default("system"),
    icon: text("icon").default("box"),
    isFavorite: boolean("is_favorite").default(false),
    userId: text("user_id"),
    collectionId: integer("collection_id").references(() => collections.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
    description: text("description"),
    author: text("author"),
    aiContext: text("ai_context"),
    groups: jsonb("groups")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`),
    tags: jsonb("tags")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`),
    canvasCopyStatus: text("canvas_copy_status")
      .$type<"ready" | "copying" | "failed">()
      .notNull()
      .default("ready"),
    canvasCopySourceId: text("canvas_copy_source_id"),
  },
  (table) => ({
    userCollectionCreatedIdx: index(
      "IDX_workspaces_user_collection_created",
    ).on(table.userId, table.collectionId, table.createdAt.desc()),
    collectionIdx: index("IDX_workspaces_collection_id").on(table.collectionId),
  }),
);

// A pending invitation is deliberately separate from all access checks.
export const invitations = pgTable(
  "workspace_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    addedBy: text("added_by").notNull(),
    permission: text("permission")
      .$type<WorkspaceCollaboratorPermission>()
      .notNull()
      .default("view"),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '7 days'`),
  },
  (table) => [
    unique().on(table.workspaceId, table.userId),
    index("workspace_invitation_recipient").on(table.userId, table.expiresAt),
  ],
);

/**
 * Explicit, workspace-scoped grants. The owner remains workspaces.user_id and
 * is deliberately never represented in this table.
 */
export const workspaceCollaborators = pgTable(
  "workspace_collaborators",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    permission: text("permission")
      .$type<WorkspaceCollaboratorPermission>()
      .notNull()
      .default("view"),
    addedBy: text("added_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.userId] }),
    userIdIdx: index("IDX_workspace_collaborators_user_id").on(table.userId),
  }),
);

/**
 * Events which have been committed alongside a workspace mutation but have
 * not yet been applied to a dependent service (currently the canvas store).
 * Keeping this in workspace_db makes the originating mutation and its cleanup
 * request atomic without attempting an unsafe cross-database transaction.
 */
export const workspaceOutboxEvents = pgTable("workspace_outbox_events", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").notNull(),
  attempts: integer("attempts").notNull().default(0),
  availableAt: timestamp("available_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  claimToken: uuid("claim_token"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  deadLetteredAt: timestamp("dead_lettered_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertCollectionSchema = createInsertSchema(collections).omit({
  id: true,
  createdAt: true,
});

const titleRegex = /^[a-zA-Z0-9\-_\s]+$/;
const hasEmojiRegex =
  /(?:[\u2700-\u27bf]|(?:\ud83c[\udde6-\uddff]){2}|[\ud800-\udbff][\udc00-\udfff]|[\u0023-\u0039]\ufe0f?\u20e3|[\u3297\u3299][\ufe0f]?|[\u303d\u3030\u2b55\u2b50\u2b1c\u2b1b\u23f3\u23f0\u231b\u231a\u21aa\u2199\u2198\u2197\u2196\u2195\u2194\u2139\u2122\u2049\u203c\u3030]|[\u2600-\u26FF][\ufe0f]?|[\u2700-\u27BF][\ufe0f]?)/;

export const insertWorkspaceSchema = createInsertSchema(workspaces, {
  title: z
    .preprocess(
      (val) => {
        if (val === undefined || val === null) return "Untitled";
        if (typeof val === "string" && val.trim() === "") return "Untitled";
        return val;
      },
      z
        .string()
        .max(16, "Title must be 16 characters or less")
        .refine((val) => !hasEmojiRegex.test(val), {
          message: "Title cannot contain emojis",
        })
        .refine((val) => titleRegex.test(val), {
          message:
            "Title can only contain letters, numbers, spaces, hyphens, and underscores",
        }),
    )
    .default("Untitled"),
  groups: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
}).omit({
  id: true,
  createdAt: true,
  canvasCopyStatus: true,
  canvasCopySourceId: true,
});

export const insertWorkspaceCollaboratorSchema = createInsertSchema(
  workspaceCollaborators,
  {
    permission: workspaceCollaboratorPermissionSchema,
  },
).omit({ createdAt: true, updatedAt: true });

export type Collection = typeof collections.$inferSelect;
export type InsertCollection = z.infer<typeof insertCollectionSchema>;
export type Workspace = typeof workspaces.$inferSelect;
export type InsertWorkspace = z.infer<typeof insertWorkspaceSchema>;
export type WorkspaceCollaborator = typeof workspaceCollaborators.$inferSelect;
export type InsertWorkspaceCollaborator = UpsertWorkspaceCollaborator;

export type CreateWorkspaceRequest = InsertWorkspace;
export type UpdateWorkspaceRequest = Partial<InsertWorkspace>;
export type WorkspaceResponse = Workspace;
