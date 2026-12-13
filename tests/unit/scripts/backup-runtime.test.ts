import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("loads AWS runtime settings before stopping any writer", async () => {
  const root = await mkdtemp("/tmp/backup-runtime-");
  await mkdir(root + "/bin");
  await writeFile(
    root + "/bin/node",
    '#!/bin/sh\necho "$*" > "' + root + '/node-called"\nexit 37\n',
    { mode: 0o755 },
  );
  await writeFile(
    root + "/bin/pm2",
    '#!/bin/sh\necho called > "' + root + '/pm2-called"\n',
    { mode: 0o755 },
  );
  await expect(
    promisify(execFile)("bash", ["scripts/offline-backup.sh"], {
      env: {
        ...process.env,
        PATH: root + "/bin:" + process.env.PATH,
        BACKUP_MAINTENANCE_WINDOW: "single-host-pm2",
        AWS_RUNTIME_PARAMETER_PATH: "/meshwork-prod/runtime",
        BACKUP_AWS_ENV_LOADED: "",
      },
    }),
  ).rejects.toMatchObject({ code: 37 });
  expect(await readFile(root + "/node-called", "utf8")).toContain(
    "dist/recovery/with-aws-env.cjs /meshwork-prod/runtime /bin/bash",
  );
  await expect(readFile(root + "/pm2-called")).rejects.toMatchObject({
    code: "ENOENT",
  });
});
