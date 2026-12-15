import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it.each([0, 1])(
  "reports readiness result from SSH (exit %i)",
  async (result) => {
    const root = await mkdtemp("/tmp/start-command-");
    const bin = `${root}/bin`;
    await mkdir(bin);
    await writeFile(`${root}/key`, "test");
    await writeFile(
      `${bin}/ssh`,
      `#!/bin/bash
case "$*" in
  *"echo ready"*) exit 0 ;;
  *"REMOTE_APP_DIR"*) echo /test/app; exit 0 ;;
  *"bash -s /test/app"*) cat >/dev/null; echo start >> "$TEST_LOG"; exit 0 ;;
  *"bash -s"*) cat >/dev/null; echo readiness >> "$TEST_LOG"; exit "$TEST_RESULT" ;;
  *) echo "unexpected ssh invocation" >&2; exit 2 ;;
esac
`,
      { mode: 0o755 },
    );
    const command = promisify(execFile)("bash", ["scripts/start.sh"], {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        MESHWORK_SSH_KEY: `${root}/key`,
        MESHWORK_DOMAIN: "example.test",
        MESHWORK_EC2_INSTANCE_ID: "",
        TEST_LOG: `${root}/calls`,
        TEST_RESULT: String(result),
        NO_COLOR: "1",
      },
    });
    if (result === 0) {
      expect((await command).stdout).toContain(
        "Release readiness checks passed",
      );
    } else {
      await expect(command).rejects.toMatchObject({ code: 1 });
    }
    expect(await readFile(`${root}/calls`, "utf8")).toBe("start\nreadiness\n");
  },
);

it("rejects build upload because deploy.sh owns deployments", async () => {
  await expect(
    promisify(execFile)("bash", ["scripts/start.sh", "--push"]),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("deploy.sh"),
  });
});
