import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Mail } from "lucide-react";
import { api, buildUrl } from "@shared/routes";
import { projectRequest } from "./use-collaborators";
import "./sharing.css";

const inbox = api.workspaces.invitations;

export function ProjectInvitations({ userId }: { userId: string }) {
  const [, navigate] = useLocation();
  const client = useQueryClient();
  const key = [inbox.path, userId];
  const invites = useQuery({
    queryKey: key,
    queryFn: async () =>
      inbox.responses[200].parse(await projectRequest(inbox.path)),
    staleTime: 0,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const reply = useMutation({
    mutationFn: async ({
      id,
      decision,
    }: {
      id: string;
      decision: "accept" | "decline";
      workspaceId: string;
    }) => {
      await projectRequest(
        buildUrl(api.workspaces.replyInvitation.path, { invitationId: id }),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision }),
        },
      );
    },
    onSuccess: (_, action) => {
      if (action.decision === "accept") {
        void client.invalidateQueries({ queryKey: [api.workspaces.list.path] });
        navigate("/workspace/" + encodeURIComponent(action.workspaceId));
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  if (!invites.data?.invitations.length && !invites.isError && !reply.error)
    return null;
  return (
    <section className="paper project-inbox" aria-label="Project invitations">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Mail size={16} />
        Project invitations
      </h2>
      {invites.isError && (
        <p role="alert">
          Couldn’t load invitations.{" "}
          <button className="underline" onClick={() => void invites.refetch()}>
            Retry
          </button>
        </p>
      )}
      {invites.data?.invitations.map(
        ({ id, title, workspaceId, owner, permission, expiresAt }) => (
          <div key={id} className="flex flex-wrap items-center gap-3 pt-3">
            <div className="min-w-0 flex-1 basis-52">
              <p>
                <strong>{owner}</strong> invited you to <strong>{title}</strong>
                .
              </p>
              <p className="mt-1 text-xs ws-muted">
                {permission === "edit" ? "Can edit" : "View only"} · Expires{" "}
                {new Date(expiresAt).toLocaleDateString()}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                className="btn"
                disabled={reply.isPending}
                onClick={() =>
                  reply.mutate({ id, workspaceId, decision: "decline" })
                }
              >
                Decline
              </button>
              <button
                className="btn btn--primary"
                disabled={reply.isPending}
                onClick={() =>
                  reply.mutate({ id, workspaceId, decision: "accept" })
                }
              >
                Accept and open
              </button>
            </div>
          </div>
        ),
      )}
      {reply.error && (
        <p role="alert" className="mt-2">
          {reply.error.message}{" "}
          <button className="underline" onClick={() => reply.reset()}>
            Dismiss
          </button>
        </p>
      )}
    </section>
  );
}
