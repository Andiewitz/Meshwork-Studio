import { modelName } from "@shared/ai-catalog";

export function GeminiFallbackNotice({ model }: { model?: string }) {
  if (!model) return null;
  return (
    <p
      className="assistant-fallback"
      title="The main Gemini model was rate limited."
    >
      Fell back to {modelName(model)}
    </p>
  );
}
