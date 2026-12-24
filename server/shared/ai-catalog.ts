export const aiCatalog = [
  {
    id: "gemini",
    name: "Google Gemini",
    models: ["gemini-4-helium"],
    tools: true,
    requiresByok: false,
    isDefault: true,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    models: ["openrouter/free"],
    tools: true,
    requiresByok: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    models: ["gpt-4o-mini", "gpt-4", "gpt-4-turbo", "gpt-3.5-turbo"],
    tools: true,
    requiresByok: true,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    models: ["claude-3-5-haiku-20241022", "claude-3-5-sonnet", "claude-3-opus"],
    tools: false,
    requiresByok: true,
  },
];
export const GEMINI_FALLBACK_HEADER = "X-Meshwork-Gemini-Fallback";

export const modelName = (model: string) =>
  model
    .replace("gemini-", "Gemini ")
    .replace("-flash", " Flash")
    .replace("-lite", " Lite")
    .replace("-helium", " Helium");
export const agentChoices = [
  { id: "default", name: "Application default" },
  ...aiCatalog
    .filter((p) => p.tools)
    .flatMap((p) =>
      p.models.flatMap((model) => [
        ...(!p.requiresByok
          ? [{ id: model, name: modelName(model) + " · application" }]
          : []),
        { id: "byok:" + model, name: modelName(model) + " · personal key" },
      ]),
    ),
];
export function agentSelection(choice: string) {
  if (choice === "default") return { funding: "app" };
  const personal = choice.startsWith("byok:");
  const model = personal ? choice.slice(5) : choice;
  const selected = aiCatalog.find((p) => p.tools && p.models.includes(model));
  if (!selected || (!personal && selected.requiresByok))
    throw Error("Choose a supported model and funding source.");
  return { provider: selected.id, model, funding: personal ? "byok" : "app" };
}
