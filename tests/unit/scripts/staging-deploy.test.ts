import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

it("transfers the release probe and checks it after both staging services restart", () => {
  const workflow = parse(
    readFileSync(".github/workflows/deploy-staging.yml", "utf8"),
  );
  const steps = workflow.jobs.deploy.steps;
  const transfer = steps.find(
    (step: { name: string }) =>
      step.name === "Transfer Artifacts to Staging EC2",
  );
  const app = steps.find(
    (step: { name: string }) => step.name === "Run Deploy Script via SSH",
  );
  const auth = steps.find(
    (step: { name: string }) =>
      step.name === "Install & Restart Auth Service via SSH",
  );
  expect(transfer.with.source.split(",")).toContain("scripts/check-release.sh");
  expect(app.with.script).toContain(
    "DEFER_RELEASE_CHECK=1 ./scripts/deploy-remote.sh",
  );
  expect(auth.with.script.indexOf("pm2 restart meshwork-auth")).toBeLessThan(
    auth.with.script.indexOf('bash "$TARGET/scripts/check-release.sh"'),
  );
  expect(auth.with.script).toContain('bash "$TARGET/scripts/check-release.sh"');
});
