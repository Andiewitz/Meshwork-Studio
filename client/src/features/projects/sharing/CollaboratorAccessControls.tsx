import type { Collaborator } from "./use-collaborators";

type AccessAction =
  | { method: "PATCH"; userId: string; data: { permission: "view" | "edit" } }
  | { method: "DELETE"; userId: string };
interface Props {
  member: Collaborator;
  pending: boolean;
  compact?: boolean;
  onChange: (action: AccessAction) => void;
}

/** The same controls are used in the member popover and sharing dialog. */
export function CollaboratorAccessControls({
  member,
  pending,
  compact = false,
  onChange,
}: Props) {
  const name =
    member.profile?.name || member.profile?.email || "Unavailable account";
  const id = `${compact ? "member-access" : "access"}-${member.userId}`;
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        Access for {name}
      </label>
      <select
        id={id}
        value={member.permission}
        disabled={pending}
        onChange={(event) =>
          onChange({
            method: "PATCH",
            userId: member.userId,
            data: { permission: event.target.value as "view" | "edit" },
          })
        }
        className={
          compact
            ? "max-w-[88px] rounded-lg border ws-border ws-raised-surface px-1.5 py-1.5 text-xs ws-ink disabled:opacity-50"
            : "h-9 rounded-md border ws-border ws-raised-surface px-2 text-xs ws-ink disabled:opacity-50"
        }
      >
        <option value="view">Can view</option>
        <option value="edit">Can edit</option>
      </select>
      <button
        type="button"
        disabled={pending}
        aria-label={`Remove ${name}`}
        onClick={() => {
          if (window.confirm(`Remove ${name} from this project?`))
            onChange({ method: "DELETE", userId: member.userId });
        }}
        className={
          compact
            ? "rounded-lg px-1 py-2 text-xs ws-muted hover:text-red-500 disabled:opacity-50"
            : "rounded-md px-2 py-2 text-xs ws-muted ws-hover-surface ws-hover-ink disabled:opacity-50"
        }
      >
        Remove
      </button>
    </>
  );
}
