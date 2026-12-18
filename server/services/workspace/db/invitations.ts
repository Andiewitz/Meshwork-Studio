import { and, eq, gt, sql, or, lte, ne } from "drizzle-orm";
import { db } from "./connection";
import {
  invitations,
  workspaces,
  workspaceCollaborators,
  type InsertWorkspaceCollaborator,
} from "./schema";

const live = gt(invitations.expiresAt, sql`now()`);
const sameOwner = and(
  eq(workspaces.id, invitations.workspaceId),
  eq(workspaces.userId, invitations.addedBy),
);

export const projectInvitations = {
  async sent(workspaceId: string, owner: string) {
    return db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.workspaceId, workspaceId),
          eq(invitations.addedBy, owner),
          live,
        ),
      );
  },
  async received(userId: string) {
    return db
      .select({
        id: invitations.id,
        workspaceId: invitations.workspaceId,
        title: workspaces.title,
        addedBy: invitations.addedBy,
        permission: invitations.permission,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .innerJoin(workspaces, sameOwner)
      .where(and(eq(invitations.userId, userId), live))
      .orderBy(invitations.expiresAt);
  },
  async create(input: InsertWorkspaceCollaborator) {
    return db.transaction(async (tx) => {
      // Lock the project before checking grants so a concurrent acceptance
      // cannot leave a second invitation for an existing collaborator.
      const projects = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(
          and(
            eq(workspaces.id, input.workspaceId),
            eq(workspaces.userId, input.addedBy),
          ),
        )
        .for("update");
      if (!projects.length || input.userId === input.addedBy) return;
      const grants = await tx
        .select({ id: workspaceCollaborators.userId })
        .from(workspaceCollaborators)
        .where(
          and(
            eq(workspaceCollaborators.workspaceId, input.workspaceId),
            eq(workspaceCollaborators.userId, input.userId),
          ),
        );
      if (grants.length) return;
      await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.workspaceId, input.workspaceId),
            or(
              lte(invitations.expiresAt, sql`now()`),
              ne(invitations.addedBy, input.addedBy),
            ),
          ),
        );
      const created = await tx
        .insert(invitations)
        .values(input)
        .onConflictDoNothing()
        .returning();
      return created.at(0);
    });
  },
  async cancel(id: string, workspaceId: string, owner: string) {
    const rows = await db
      .delete(invitations)
      .where(
        and(
          eq(invitations.id, id),
          eq(invitations.workspaceId, workspaceId),
          eq(invitations.addedBy, owner),
        ),
      )
      .returning();
    return rows.at(0);
  },
  async reply(id: string, userId: string, decision: "accept" | "decline") {
    return db.transaction(async (tx) => {
      const projects = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .innerJoin(invitations, sameOwner)
        .where(
          and(eq(invitations.id, id), eq(invitations.userId, userId), live),
        )
        .for("update", { of: workspaces });
      const project = projects.at(0);
      if (!project) return;
      // Cancellation, decline and acceptance race for exactly one row.
      const consumed = await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.id, id),
            eq(invitations.userId, userId),
            sql`${invitations.expiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      const invite = consumed.at(0);
      if (!invite) return;
      if (decision === "accept") {
        const { workspaceId, permission, addedBy } = invite;
        await tx
          .insert(workspaceCollaborators)
          .values({ workspaceId, userId, permission, addedBy })
          .onConflictDoNothing();
      }
      return project.id;
    });
  },
};
