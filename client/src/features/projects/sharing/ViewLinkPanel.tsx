import { z } from "zod";
import { useEffect, useState } from "react";
import { Link2, Copy, Check } from "lucide-react";
import { secureFetch } from "@/lib/secure-fetch";

export function ViewLinkPanel({ workspaceId }: { workspaceId: string }) {
  const path =
    "/api/v1/workspaces/" + encodeURIComponent(workspaceId) + "/view-link";
  const [hours, setHours] = useState(24);
  const [expires, setExpires] = useState<number | null>();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setMessage("");
    void secureFetch(path)
      .then(async (r) => {
        if (!r.ok) throw Error();
        const result = z
          .object({ expiresAt: z.number().nullable() })
          .parse(await r.json());
        if (live) setExpires(result.expiresAt);
      })
      .catch(() => {
        if (live) setMessage("Could not check link status.");
      });
    return () => {
      live = false;
    };
  }, [path, refresh]);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(
      () => {
        setExpires(null);
        setUrl("");
        setMessage("Link expired.");
      },
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  async function change(revoke = false) {
    setBusy(true);
    setMessage("");
    setCopied(false);
    try {
      const r = await secureFetch(path, {
        method: revoke ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours }),
      });
      if (!r.ok) throw Error();
      const result = revoke
        ? null
        : z
            .object({
              expiresAt: z.number(),
              token: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
            })
            .parse(await r.json());
      setUrl(result ? location.origin + "/s#" + result.token : "");
      setExpires(result?.expiresAt ?? null);
      if (revoke) setMessage("Link revoked.");
    } catch {
      setMessage(
        "Could not confirm this change. Refresh to check link status.",
      );
      setUrl("");
      setExpires(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-5 border-b ws-border pb-5 text-sm">
      <h3 className="flex items-center gap-2 font-semibold">
        <Link2 size={16} /> View-only link
      </h3>
      <p className="my-2 text-xs leading-relaxed ws-muted">
        Anyone with the link can view the latest saved diagram and labels
        without signing in. Notes and nested diagrams stay private.
      </p>
      {expires && (
        <p className="mb-2 text-xs">
          Expires {new Date(expires).toLocaleString()}. Replacing it disables
          the previous link.
        </p>
      )}
      {url && (
        <div className="my-2 flex gap-2">
          <input
            aria-label="View-only URL"
            className="sketch-select h-10 min-w-0 flex-1"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                setMessage("Select the URL to copy it manually.");
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="sketch-select h-10"
          aria-label="Link expires in"
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
        >
          <option value="1">1 hour</option>
          <option value="24">24 hours</option>
          <option value="168">7 days</option>
        </select>
        <button
          className="btn btn--primary h-10"
          disabled={busy || expires === undefined}
          onClick={() => void change()}
        >
          {expires ? "Replace link" : "Create link"}
        </button>
        {expires && (
          <button
            className="btn h-10"
            disabled={busy}
            onClick={() => void change(true)}
          >
            Revoke
          </button>
        )}
      </div>
      {url && (
        <p className="mt-2 text-xs ws-muted">
          Copy this URL before closing. Only its fingerprint is saved.
        </p>
      )}
      {message && (
        <p role="status" className="mt-2 text-xs">
          {message}{" "}
          {expires === undefined && (
            <button
              className="underline"
              onClick={() => setRefresh(refresh + 1)}
            >
              Refresh
            </button>
          )}
        </p>
      )}
    </section>
  );
}
