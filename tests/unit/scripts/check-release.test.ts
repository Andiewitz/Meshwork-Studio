import { it, expect } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
it("requires both readiness responses and ingress provider JSON", async () => {
  const bin = await mkdtemp("/tmp/meshwork-probe-");
  await writeFile(
    bin + "/curl",
    `#!/bin/bash
case "$*" in
 */readyz) [[ "$FAILURE" != auth ]] || exit 7;;
 */providers) if [[ "$FAILURE" == ingress ]];then echo html;else echo '{"cognito":false}';fi;exit 0;;
esac
echo '{"status":"ready"}'
`,
    { mode: 0o700 },
  );
  const check = (FAILURE: string) =>
    promisify(execFile)("bash", ["scripts/check-release.sh"], {
      env: {
        ...process.env,
        PATH: bin + ":" + process.env.PATH,
        RELEASE_ATTEMPTS: "1",
        FAILURE,
      },
    });
  await expect(check("auth")).rejects.toMatchObject({ code: 1 });
  await expect(check("ingress")).rejects.toMatchObject({ code: 1 });
  expect((await check("")).stdout).toContain("ready");
}, 15000);
