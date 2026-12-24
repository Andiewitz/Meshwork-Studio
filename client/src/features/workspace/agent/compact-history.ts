import type { JenkosAgentMessage } from "./jenkos-agent";

// Character budgets avoid a tokenizer or another model call. The live graph
// and the current request are separate and never compete with chat history.
const RECENT_CHARS = 12_000;
const EARLIER_CHARS = 4_000;
const MAX_MESSAGES = 16;

interface HistoryEntry {
  role: "user" | "assistant";
  content: string;
}

function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text;
  const marker = " […] ";
  const half = Math.floor((limit - marker.length) / 2);
  return text.slice(0, half).trimEnd() + marker + text.slice(-half).trimStart();
}

function earlierExcerpts(older: HistoryEntry[]): HistoryEntry[] {
  // Keep the original goal, then explicit constraints and recent user choices.
  // Preserve chronology and roles so old advice cannot become user instructions.
  const chosen = new Set<HistoryEntry>();
  const users = older.filter((entry) => entry.role === "user");
  if (users.length) chosen.add(users[0]);
  const constraints =
    /\b(must|never|only|avoid|require|without|instead|budget|do not|don't)\b/i;
  for (const entry of users.reverse()) {
    if (chosen.size < 3 && constraints.test(entry.content)) chosen.add(entry);
  }
  for (const entry of users) {
    if (chosen.size < 4) chosen.add(entry);
  }
  for (let i = older.length - 1; i >= 0 && chosen.size < 4; i--)
    chosen.add(older[i]);
  const prefix = "[Earlier excerpt] ";
  const limit = Math.floor(EARLIER_CHARS / chosen.size) - prefix.length;
  return older
    .filter((entry) => chosen.has(entry))
    .map(({ role, content }) => ({
      role,
      content: prefix + excerpt(content, limit),
    }));
}

export function compactHistory(history: JenkosAgentMessage[]) {
  const entries: HistoryEntry[] = [];
  for (const message of history) {
    if (
      message.id === "init" ||
      (message.role !== "user" && message.role !== "assistant")
    )
      continue;
    // Never replay tool payloads, stale graph snapshots or UI metadata.
    const questions = (message.questions ?? []).map(
      (q) => q.question + " " + q.options.join(" / "),
    );
    entries.push({
      role: message.role,
      content: [message.content, ...questions].join("\n"),
    });
  }

  const size = entries.reduce((sum, m) => sum + m.content.length, 0);
  if (entries.length <= MAX_MESSAGES && size <= RECENT_CHARS + EARLIER_CHARS)
    return { messages: entries, compacted: false };

  let start = entries.length;
  let remaining = RECENT_CHARS;
  // Keep the latest exchange even if a single pasted file exceeds the budget.
  while (start > 0) {
    let next = start - 1;
    if (
      entries[next].role === "assistant" &&
      entries[next - 1]?.role === "user"
    )
      next--;
    const turn = entries.slice(next, start);
    if (start === entries.length) {
      for (const entry of turn)
        entry.content = excerpt(
          entry.content,
          Math.floor(RECENT_CHARS / turn.length),
        );
    }
    const cost = turn.reduce((sum, m) => sum + m.content.length, 0);
    if (cost > remaining || entries.length - next > MAX_MESSAGES - 4) break;
    remaining -= cost;
    start = next;
  }
  const older = start ? earlierExcerpts(entries.slice(0, start)) : [];
  return { messages: [...older, ...entries.slice(start)], compacted: true };
}
