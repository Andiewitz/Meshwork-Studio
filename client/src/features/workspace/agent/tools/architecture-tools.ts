import { z } from "zod";
import type { Node, Edge } from "@xyflow/react";
import { secureFetch } from "@/lib/secure-fetch";
import { agentSelection, GEMINI_FALLBACK_HEADER } from "@shared/ai-catalog";

export const askQuestionsTool = {
  type: "function" as const,
  function: {
    name: "ask_questions",
    description:
      "Pause before editing and ask one to three decisions that materially affect the topology. Each question must offer 2–4 concise alternatives. The user can also type a custom answer.",
    parameters: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              question: { type: "string" },
              options: { type: "array", items: { type: "string" } },
            },
            required: ["question", "options"],
          },
        },
      },
      required: ["questions"],
    },
  },
};
export const questions = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(300),
        options: z
          .array(z.string().trim().min(1).max(160))
          .min(2)
          .max(4)
          .refine((values) => new Set(values).size === values.length),
      }),
    )
    .min(1)
    .max(3),
});
export type Questions = z.infer<typeof questions>["questions"];

export async function searchArchitecture(
  query: string,
  model: string,
  signal?: AbortSignal,
) {
  const selection = agentSelection(model);
  if (selection.provider && selection.provider !== "gemini")
    throw Error(
      "Select Gemini or Application default in chat options to use web search.",
    );
  const res = await secureFetch("/api/v1/ai/chat", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...selection,
      provider: "gemini",
      webSearch: true,
      messages: [{ role: "user", content: query }],
    }),
  });
  const data: unknown = await res.json();
  if (!res.ok)
    throw Error(
      z.object({ message: z.string() }).safeParse(data).data?.message ??
        "Search failed. Try again.",
    );
  const result = z
    .object({
      choices: z.array(
        z.object({
          message: z.object({
            content: z.string(),
            sources: z
              .array(
                z.object({
                  url: z.url({ protocol: /^https$/ }),
                  title: z.string(),
                }),
              )
              .default([]),
            searchEntry: z.string().optional(),
          }),
        }),
      ),
    })
    .safeParse(data);
  const message = result.data?.choices[0]?.message;
  if (!message?.content)
    throw Error("Gemini returned no answer. Try a more specific question.");
  const sources = message.sources;
  return {
    message: {
      id: crypto.randomUUID(),
      role: "assistant" as const,
      fallbackModel: res.headers?.get(GEMINI_FALLBACK_HEADER) ?? undefined,
      content:
        (sources.length
          ? ""
          : "No web sources returned. This answer is unverified.\n\n") +
        message.content,
      sources,
      searchEntry: message.searchEntry,
    },
  };
}

// Evidence a user can check locally, including when no provider is configured.
export function inspectDiagram(nodes: Node[], edges: Edge[]) {
  if (!nodes.length)
    return "The canvas is empty. Add a component or start with an example to review its connections.";
  const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
  const groups = new Set(nodes.map((n) => n.parentId));
  const lone = nodes.filter((n) => !connected.has(n.id) && !groups.has(n.id));
  const unnamed = edges.filter(
    (e) =>
      ![e.label, e.data?.label].some(
        (value) => typeof value === "string" && value.trim(),
      ),
  );
  const label = (n: Node) =>
    (typeof n.data.label === "string"
      ? n.data.label
      : (n.type ?? "Component")
    ).slice(0, 64);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const node of nodes) {
    const name = label(node);
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  const repeated = [...duplicates];
  return [
    `**Canvas check** · ${nodes.length} components · ${edges.length} connections`,
    lone.length
      ? `Unconnected (${lone.length}) · ` +
        lone.slice(0, 5).map(label).join(", ") +
        ". Check whether they belong in this flow."
      : "",
    unnamed.length
      ? `${unnamed.length} unlabeled connections. Name the protocol, operation or event.`
      : "",
    repeated.length
      ? "Repeated names: " +
        repeated.slice(0, 5).join(", ") +
        ". Add a domain or role to distinguish them."
      : "",
    !lone.length && !unnamed.length && !repeated.length
      ? "All components are connected or grouped, names are unique and every arrow has a label. Verify the failure paths and retry behavior next."
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
