import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, it } from "vitest";

async function fixture() {
  const root = await mkdtemp("/tmp/start-lock-");
  const target = `${root}/target`,
    stage = `${target}/.start-stage.test`,
    bin = `${root}/bin`;
  await mkdir(`${target}/dist`, { recursive: true });
  await mkdir(stage);
  await mkdir(bin);
  await writeFile(`${target}/dist/index.cjs`, "old");
  await writeFile(`${stage}/index.cjs`, "new");
  const script = await readFile("scripts/start.sh", "utf8");
  const remote = script
    .split("<<'REMOTE_START'\n")[1]
    ?.split("\nREMOTE_START")[0];
  if (!remote) throw new Error("remote start block missing");
  const file = `${root}/remote.sh`;
  await writeFile(file, remote);
  await writeFile(`${bin}/systemctl`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await writeFile(
    `${bin}/sudo`,
    '#!/bin/sh\nif [ "$1" = docker ]; then echo "$5"; fi\nexit 0\n',
    { mode: 0o755 },
  );
  await writeFile(
    `${bin}/pm2`,
    '#!/bin/sh\nif flock -n "$TEST_LOCK" true; then exit 77; fi\nprintf "%s\\n" "$*" >> "$TEST_LOG"\n',
    { mode: 0o755 },
  );
  const options = {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      TEST_LOCK: `${target}/.backup.lock`,
      TEST_LOG: `${root}/calls`,
    },
  };
  return { target, stage, file, options };
}

it.each([true, false])(
  "refuses to swap or restart during a backup (upload: %s)",
  async (upload) => {
    const { target, stage, file, options } = await fixture();
    const holder = spawn(
      "flock",
      ["-x", `${target}/.backup.lock`, "sh", "-c", "echo ready; sleep 10"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    try {
      await once(holder.stdout, "data");
      await expect(
        promisify(execFile)(
          "bash",
          [file, target, upload ? stage : "-"],
          options,
        ),
      ).rejects.toMatchObject({ code: 1 });
      expect(await readFile(`${target}/dist/index.cjs`, "utf8")).toBe("old");
      await expect(readFile(options.env.TEST_LOG)).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      holder.kill();
    }
  },
);

it("holds the backup lock from swapping the build through service restarts", async () => {
  const { target, stage, file, options } = await fixture();
  await promisify(execFile)("bash", [file, target, stage], options);
  expect(await readFile(`${target}/dist/index.cjs`, "utf8")).toBe("new");
  expect(await readFile(`${target}/dist.old/index.cjs`, "utf8")).toBe("old");
  expect(await readFile(options.env.TEST_LOG, "utf8")).toContain(
    "restart meshwork-auth",
  );
});

it("fails when a required PM2 process cannot be restarted", async () => {
  const { target, file, options } = await fixture();
  const bin = options.env.PATH.split(":")[0];
  await writeFile(
    `${bin}/pm2`,
    '#!/bin/sh\n[ "$1" = restart ] && exit 42\nexit 0\n',
    { mode: 0o755 },
  );
  await expect(
    promisify(execFile)("bash", [file, target, "-"], options),
  ).rejects.toMatchObject({ code: 42 });
});

it("fails when a required PM2 process is not registered", async () => {
  const { target, file, options } = await fixture();
  const bin = options.env.PATH.split(":")[0];
  await writeFile(`${bin}/pm2`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await expect(
    promisify(execFile)("bash", [file, target, "-"], options),
  ).rejects.toMatchObject({ code: 1 });
});
