import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { it, expect } from "vitest";

it("does not activate staged files while a backup owns the lock", async () => {
  const root = await mkdtemp("/tmp/deploy-lock-");
  const target = root + "/live",
    stage = root + "/stage";
  await mkdir(target);
  await mkdir(stage + "/dist", { recursive: true });
  await mkdir(stage + "/scripts", { recursive: true });
  await mkdir(stage + "/server/services/auth", { recursive: true });
  await writeFile(target + "/sentinel", "old");
  await writeFile(stage + "/sentinel", "new");
  for (const file of [
    "dist/index.cjs",
    "scripts/deploy-remote.sh",
    "scripts/check-release.sh",
    "server/services/auth/meshwork-auth",
  ])
    await writeFile(stage + "/" + file, "fixture");
  const holder = spawn(
    "flock",
    ["-x", target + "/.backup.lock", "sh", "-c", "echo ready; sleep 10"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  try {
    await once(holder.stdout!, "data");
    await expect(
      promisify(execFile)("bash", [
        "scripts/activate-release.sh",
        target,
        stage,
      ]),
    ).rejects.toMatchObject({ code: 1 });
    expect(await readFile(target + "/sentinel", "utf8")).toBe("old");
  } finally {
    holder.kill();
  }
});

it("keeps the lock through activation and checks both services", async () => {
  const root = await mkdtemp("/tmp/deploy-activation-");
  const target = root + "/live",
    stage = root + "/stage",
    bin = root + "/bin";
  await mkdir(target + "/dist", { recursive: true });
  await mkdir(stage + "/dist", { recursive: true });
  await mkdir(stage + "/scripts", { recursive: true });
  await mkdir(stage + "/server/services/auth", { recursive: true });
  await mkdir(bin);
  await writeFile(target + "/dist/index.cjs", "old");
  await writeFile(target + "/package.json", "{}");
  await writeFile(target + "/package-lock.json", "{}");
  await writeFile(target + "/.env", "");
  await writeFile(target + "/meshwork-auth", "old-auth");
  await writeFile(stage + "/dist/index.cjs", "new");
  await writeFile(stage + "/server/services/auth/meshwork-auth", "new-auth");
  for (const name of ["deploy-remote.sh", "check-release.sh"])
    await writeFile(
      stage + "/scripts/" + name,
      await readFile("scripts/" + name),
    );
  await writeFile(bin + "/npm", "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await writeFile(
    bin + "/pm2",
    '#!/bin/sh\nif flock -n "$TEST_LOCK" true; then exit 77; fi\nexit 0\n',
    { mode: 0o755 },
  );
  await writeFile(
    bin + "/curl",
    `#!/bin/sh\ncase "$*" in */providers) echo '{"cognito":false}';; *) echo '{"status":"ready"}';; esac\n`,
    { mode: 0o755 },
  );
  await promisify(execFile)(
    "bash",
    ["scripts/activate-release.sh", target, stage],
    {
      env: {
        ...process.env,
        PATH: bin + ":" + process.env.PATH,
        TEST_LOCK: target + "/.backup.lock",
      },
    },
  );
  expect(await readFile(target + "/dist/index.cjs", "utf8")).toBe("new");
  expect(await readFile(target + "/meshwork-auth.old", "utf8")).toBe(
    "old-auth",
  );
  expect(
    (await readFile(target + "/previous-release.tar.gz")).length,
  ).toBeGreaterThan(0);
});
