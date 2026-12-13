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
