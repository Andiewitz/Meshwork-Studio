import { CONTAINER_TYPES } from "./node-registry";
import { nodePresentation, sketchCategory } from "./node-presentation";

// Browsing groups are independent of the categories in saved documents.
export function catalogGroup(type: string) {
  if (type.startsWith("k8s-")) return "Kubernetes";
  if (type.startsWith("workflow-")) return "Workflow";
  if (type.startsWith("data-") && type !== "data-warehouse")
    return "Data pipeline";
  if (CONTAINER_TYPES.has(type)) return "Boundaries";
  if (sketchCategory(type) === "security") return "Security";
  if (
    [
      "monitoring",
      "grafana",
      "prometheus",
      "datadog",
      "metrics-store",
      "trace-store",
      "log-store",
    ].includes(type)
  )
    return "Observability";
  if (
    [
      "ci-pipeline",
      "github_actions",
      "gitlab",
      "jenkins",
      "argocd",
      "container-registry",
    ].includes(type)
  )
    return "Build & deploy";
  switch (nodePresentation(type).layer) {
    case "edge":
      return "Networking";
    case "data":
      return "Data stores";
    case "async":
      return "Events & jobs";
    case "external":
      return "Integrations";
    default:
      return "Apps & services";
  }
}
