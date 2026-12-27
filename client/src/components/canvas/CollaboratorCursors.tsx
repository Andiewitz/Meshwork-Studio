import React, { useEffect, useRef, useState } from "react";
import { ViewportPortal } from "@xyflow/react";
import type { PresenceUser } from "@/hooks/use-presence";

// ─── Cursor SVG ──────────────────────────────────────────────────────

function CursorArrow({ color }: { color: string }) {
  return (
    <svg
      width="16"
      height="20"
      viewBox="0 0 16 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ filter: `drop-shadow(0 2px 4px rgba(0,0,0,0.5))` }}
    >
      <path
        d="M1 1L6.5 18L9 10L16 8L1 1Z"
        fill={color}
        stroke="rgba(0,0,0,0.3)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ─── Single Collaborator Cursor ──────────────────────────────────────
// Uses flow coordinates directly. Rendered inside <ViewportPortal>,
// which places elements in the SAME transform layer as nodes.

interface CollaboratorCursorProps {
  user: PresenceUser;
}

function CollaboratorCursor({ user }: CollaboratorCursorProps) {
  const [pos, setPos] = useState(user.cursor ?? { x: 0, y: 0 });
  const targetRef = useRef(user.cursor ?? { x: 0, y: 0 });
  const animFrameRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (user.cursor) {
      targetRef.current = user.cursor;
    }
  }, [user.cursor]);

  useEffect(() => {
    const lerp = () => {
      setPos((prev) => {
        const dx = targetRef.current.x - prev.x;
        const dy = targetRef.current.y - prev.y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return targetRef.current;
        return { x: prev.x + dx * 0.4, y: prev.y + dy * 0.4 };
      });
      animFrameRef.current = requestAnimationFrame(lerp);
    };
    animFrameRef.current = requestAnimationFrame(lerp);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  if (!user.cursor) return null;

  return (
    <div
      className="pointer-events-none"
      data-collaborator-cursor={user.userId}
      style={{
        position: "absolute",
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        zIndex: 9999,
        willChange: "transform",
      }}
    >
      <CursorArrow color={user.color} />
      <div
        className="absolute left-4 top-4 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap shadow-lg"
        style={{ backgroundColor: user.color, color: "#000" }}
      >
        {user.name}
      </div>
    </div>
  );
}

// ─── Cursors Container ───────────────────────────────────────────────
// Uses <ViewportPortal> to render directly in the viewport transform
// layer — the EXACT same DOM layer as nodes. This guarantees
// pixel-perfect accuracy because the same CSS transform applies.

interface CollaboratorCursorsProps {
  collaborators: PresenceUser[];
}

export function CollaboratorCursors({
  collaborators,
}: CollaboratorCursorsProps) {
  if (collaborators.length === 0) return null;

  return (
    <ViewportPortal>
      {collaborators.map((user) => (
        <CollaboratorCursor key={user.userId} user={user} />
      ))}
    </ViewportPortal>
  );
}

// ─── Presence Indicator (Toolbar) ────────────────────────────────────

interface PresenceIndicatorProps {
  collaborators: PresenceUser[];
  isConnected: boolean;
}

export function PresenceIndicator({
  collaborators,
  isConnected,
}: PresenceIndicatorProps) {
  if (!isConnected && collaborators.length === 0) return null;

  return (
    <div className="paper flex items-center gap-1.5 px-3 py-1.5 rounded-full">
      <div
        className={`w-1.5 h-1.5 rounded-full ${
          isConnected
            ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]"
            : "bg-red-400"
        }`}
      />
      <div className="flex -space-x-1.5">
        {collaborators.slice(0, 5).map((user) => (
          <div
            key={user.userId}
            className="w-5 h-5 rounded-full border-2 flex items-center justify-center text-[8px] font-bold"
            style={{
              borderColor: user.color,
              backgroundColor: `${user.color}20`,
              color: user.color,
            }}
            title={user.name}
          >
            {user.name.charAt(0).toUpperCase()}
          </div>
        ))}
      </div>
      {collaborators.length > 5 && (
        <span className="text-[10px] text-white/40 font-bold">
          +{collaborators.length - 5}
        </span>
      )}
      <span className="text-[10px] text-white/30 font-bold uppercase tracking-widest ml-1">
        Live
      </span>
    </div>
  );
}
