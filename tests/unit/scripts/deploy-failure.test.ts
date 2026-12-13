import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { it, expect } from "vitest";

it("stops before restarting the application when NGINX validation fails", async () => {
  const root = await mkdtemp("/tmp/meshwork-deploy-test-");
  await mkdir(root + "/scripts");
  await mkdir(root + "/deploy/nginx", { recursive: true });
  await mkdir(root + "/bin");
  await writeFile(root + "/.env", "");
  await writeFile(
    root + "/scripts/deploy-remote.sh",
    await readFile("scripts/deploy-remote.sh"),
  );
  await writeFile(root + "/deploy/nginx/meshwork.conf.template", "fixture");
  await writeFile(root + "/bin/npm", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await writeFile(
    root + "/bin/sudo",
    '#!/bin/sh\nif [ "$1" = nginx ]; then exit 42; fi\nif [ "$1" = tee ]; then cat >/dev/null; fi\nexit 0\n',
    { mode: 0o755 },
  );
  await writeFile(
    root + "/bin/pm2",
    '#!/bin/sh\necho called >> "' + root + '/pm2-called"\nexit 0\n',
    { mode: 0o755 },
  );
  await expect(
    promisify(execFile)("bash", [root + "/scripts/deploy-remote.sh"], {
      env: {
        ...process.env,
        PATH: root + "/bin:" + process.env.PATH,
        DEFER_RELEASE_CHECK: "1",
      },
    }),
  ).rejects.toMatchObject({ code: 42 });
  await expect(readFile(root + "/pm2-called")).rejects.toMatchObject({
    code: "ENOENT",
  });
});
