import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

it.each(["staging", "production"])(
  "activates the %s artifact under the backup lock",
  (environment) => {
    const workflow = parse(
      readFileSync(".github/workflows/deploy-" + environment + ".yml", "utf8"),
    );
    const steps = workflow.jobs.deploy.steps;
    const transfer = steps.find((step: { name: string }) =>
      step.name?.startsWith("Transfer Artifacts"),
    );
    const activate = steps.find(
      (step: { name: string }) =>
        step.name === "Activate staged release under the backup lock",
    );
    expect(transfer.with.source.split(",")).toEqual(
      expect.arrayContaining([
        "scripts/check-release.sh",
        "scripts/activate-release.sh",
      ]),
    );
    expect(transfer.with.target).toContain("meshwork-staged-");
    expect(activate.with.script).toContain(
      'bash "$STAGED/scripts/activate-release.sh" "$TARGET" "$STAGED"',
    );
    const script = readFileSync("scripts/activate-release.sh", "utf8");
    expect(script.indexOf("flock -n 9")).toBeLessThan(script.indexOf("cp -a"));
    expect(script.indexOf("pm2 restart meshwork-auth")).toBeLessThan(
      script.indexOf("bash scripts/check-release.sh"),
    );
  },
);

it.each(["staging", "production"])(
  "only deploys %s after a successful push from this repository",
  (environment) => {
    const workflow = parse(
      readFileSync(`.github/workflows/deploy-${environment}.yml`, "utf8"),
    );
    const condition: string = workflow.jobs.deploy.if;
    expect(condition).toContain("github.event.workflow_run.event == 'push'");
    expect(condition).toContain(
      "github.event.workflow_run.conclusion == 'success'",
    );
    expect(condition).toContain(
      "github.event.workflow_run.head_repository.full_name == github.repository",
    );
    expect(condition).toContain(
      `github.event.workflow_run.head_branch == '${environment === "production" ? "main" : "develop"}'`,
    );
    expect(workflow.jobs.deploy.steps[0].with.ref).toBe(
      "${{ github.event.workflow_run.head_sha }}",
    );
  },
);
