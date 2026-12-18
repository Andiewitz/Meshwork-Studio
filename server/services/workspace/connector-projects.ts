import { eq, or, and, desc } from "drizzle-orm";
import { db } from "./db/connection";
import { workspaces as w, workspaceCollaborators as c } from "./db/schema";
export async function connectorProjects(user: string) {
  const rows = await db
    .select({
      id: w.id,
      title: w.title,
      owner: w.userId,
      permission: c.permission,
    })
    .from(w)
    .leftJoin(c, and(eq(c.workspaceId, w.id), eq(c.userId, user)))
    .where(
      and(
        eq(w.canvasCopyStatus, "ready"),
        or(eq(w.userId, user), eq(c.userId, user)),
      ),
    )
    .orderBy(desc(w.updatedAt));
  return rows.map(({ id, title, owner, permission }) => ({
    id,
    title,
    editable: owner === user || permission === "edit",
  }));
}

// Keep a new workspace invisible until the initial diagram is durable.
export async function createConnectorProject(
  id: string,
  userId: string,
  title: string,
  save: () => Promise<number>,
) {
  return db.transaction(async (tx) => {
    await tx.insert(w).values({ id, title, userId, type: "system" });
    return save();
  });
}
