import { ViewLinkPanel } from "./ViewLinkPanel";
import { CollaboratorAccessControls } from "./CollaboratorAccessControls";
import { useState } from "react";
import { UserPlus, CheckCircle2, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCollaborators,
  type CollaboratorPermission,
} from "./use-collaborators";
import "./sharing.css";

interface Props {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isOwner: boolean;
  ownerName: string;
  projectName?: string;
}
function Person({ name, email }: { name: string; email?: string }) {
  return (
    <div className="share-person">
      <span aria-hidden="true" className="share-initial">
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        <div className="font-medium">{name}</div>
        {email && (
          <div className="text-xs ws-muted" title={email}>
            {email}
          </div>
        )}
      </div>
    </div>
  );
}

export function CollaboratorsDialog({
  workspaceId,
  open,
  onOpenChange,
  isOwner,
  ownerName,
  projectName,
}: Props) {
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<CollaboratorPermission>("view");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const { data, isLoading, isError, refetch, change } = useCollaborators(
    workspaceId,
    open && isOwner,
    open,
  );
  const busy = change.isPending;
  async function perform(action: Parameters<typeof change.mutateAsync>[0]) {
    setError("");
    setStatus("");
    try {
      await change.mutateAsync(action);
      if (action.method === "POST") {
        setEmail("");
        setPermission("view");
        setStatus("Invitation sent. They can accept on Home.");
      } else
        setStatus(
          action.method === "PATCH"
            ? "Access updated."
            : "invitationId" in action
              ? "Invitation canceled."
              : "Project access removed.",
        );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update access.",
      );
    }
  }
  if (!isOwner) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) {
          setError("");
          setStatus("");
          setPermission("view");
          setEmail("");
        }
        onOpenChange(value);
      }}
    >
      <DialogContent className="share-sheet max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {projectName ? `Share “${projectName}”` : "Share project"}
          </DialogTitle>
          <DialogDescription className="text-sm ws-muted">
            Only you can invite people or change their access.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy)
              void perform({
                method: "POST",
                data: { email: email.trim(), permission },
              });
          }}
        >
          <h3>
            <UserPlus size={16} />
            Invite a collaborator
          </h3>
          <div className="share-invite">
            <input
              aria-label="Email address"
              type="email"
              required
              maxLength={320}
              placeholder="Email address"
              autoComplete="off"
              value={email}
              disabled={busy}
              onChange={(event) => {
                setEmail(event.target.value);
                setStatus("");
                setError("");
              }}
              className="sketch-select"
            />
            <select
              aria-label="Access for new collaborator"
              className="sketch-select"
              value={permission}
              disabled={busy}
              onChange={(event) =>
                setPermission(event.target.value === "edit" ? "edit" : "view")
              }
            >
              <option value="view">Can view</option>
              <option value="edit">Can edit</option>
            </select>
            <button
              className="btn btn--primary"
              type="submit"
              disabled={busy || !email.trim()}
            >
              {busy && change.variables.method === "POST"
                ? "Sending…"
                : "Invite"}
            </button>
          </div>
          <p className="mt-2 text-xs leading-relaxed ws-muted">
            {permission === "edit"
              ? "They can change the diagram after accepting. "
              : ""}
            Use a verified Meshwork email. Invites appear on Home for 7 days.
          </p>
        </form>
        {error && (
          <p role="alert" className="text-sm ws-error-text">
            {error}
          </p>
        )}
        {status && (
          <p role="status" className="flex items-center gap-2 text-xs">
            <CheckCircle2 size={15} className="shrink-0" />
            {status}
          </p>
        )}
        {data && data.invitations.length > 0 && (
          <section>
            <h3>Pending invitations</h3>
            <ul>
              {data.invitations.map((invite) => (
                <li key={invite.id} className="share-row">
                  <Person
                    name={invite.profile?.email ?? "Unavailable account"}
                    email={
                      (invite.permission === "edit" ? "Can edit" : "Can view") +
                      " · Expires " +
                      new Date(invite.expiresAt).toLocaleDateString()
                    }
                  />
                  <button
                    type="button"
                    className="btn text-xs"
                    disabled={busy}
                    onClick={() =>
                      void perform({
                        method: "DELETE",
                        invitationId: invite.id,
                      })
                    }
                  >
                    Cancel invite
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3>
            <Users size={16} />
            People with access
          </h3>
          <div className="share-row">
            <Person name={ownerName + " (you)"} />
            <span className="text-xs ws-muted">Owner</span>
          </div>
          {isLoading && (
            <p className="text-xs ws-muted">Loading collaborators…</p>
          )}
          {isError && (
            <p role="alert" className="text-sm ws-error-text">
              Couldn’t load collaborators.{" "}
              <button onClick={() => void refetch()} className="underline">
                Try again
              </button>
            </p>
          )}
          <ul>
            {data?.collaborators.map((member) => (
              <li key={member.userId} className="share-row">
                <Person
                  name={
                    member.profile?.name ??
                    member.profile?.email ??
                    "Unavailable account"
                  }
                  email={member.profile?.email}
                />
                <div className="flex items-center gap-1">
                  <CollaboratorAccessControls
                    member={member}
                    pending={busy}
                    onChange={(action) => void perform(action)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
        <ViewLinkPanel key={workspaceId} workspaceId={workspaceId} />
      </DialogContent>
    </Dialog>
  );
}
