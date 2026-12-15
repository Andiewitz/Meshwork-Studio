export interface DatabaseBackupTarget {
  name: "auth" | "workspace" | "team" | "jenkos" | "metrics";
  url: string;
}

export interface DatabaseRestoreTarget extends DatabaseBackupTarget {}

const requiredDatabaseEnvironment = [
  ["auth", "AUTH_DATABASE_URL"],
  ["workspace", "WORKSPACE_DATABASE_URL"],
  ["team", "TEAM_DATABASE_URL"],
  ["metrics", "METRICS_DATABASE_URL"],
] as const;

function validPostgresUrl(value: string, name: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
      throw new Error("unsupported protocol");
    }
    return value;
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL`);
  }
}

/** Return the complete, explicit service database set or throw before backup. */
export function requiredDatabaseTargets(
  env: NodeJS.ProcessEnv,
): DatabaseBackupTarget[] {
  const missing: string[] = requiredDatabaseEnvironment
    .filter(([, key]) => !env[key])
    .map(([, key]) => key);
  const jenkosKey = env.JENKOS_DATABASE_URL
    ? "JENKOS_DATABASE_URL"
    : "AI_DATABASE_URL";
  if (!env[jenkosKey]) missing.push("JENKOS_DATABASE_URL or AI_DATABASE_URL");
  if (missing.length > 0) {
    throw new Error(
      `Refusing incomplete backup; missing ${missing.join(", ")}`,
    );
  }

  const targets: DatabaseBackupTarget[] = requiredDatabaseEnvironment.map(
    ([name, key]) => ({
      name: name as DatabaseBackupTarget["name"],
      url: validPostgresUrl(env[key]!, key),
    }),
  );
  targets.splice(3, 0, {
    name: "jenkos",
    url: validPostgresUrl(env[jenkosKey]!, jenkosKey),
  });
  return targets;
}

/**
 * Decide whether the canvas table backup may use a local DynamoDB endpoint.
 * Managed DynamoDB keeps its production PITR requirement; a local endpoint is
 * accepted only with BACKUP_ALLOW_LOCAL_DYNAMODB=1 and a loopback host so an
 * accidental remote or non-PITR production backup fails closed before capture.
 *
 * @param env process environment
 * @param production true when NODE_ENV is production
 * @returns `{ local: false }` for managed DynamoDB, or the loopback endpoint
 * @throws Error when production lacks the explicit flag or the flag targets a
 * non-loopback/invalid URL
 */
export function requiredCanvasBackupTarget(
  env: NodeJS.ProcessEnv,
  production: boolean,
): { local: boolean; endpoint?: string } {
  const endpoint = env.DYNAMODB_ENDPOINT?.trim();
  if (!endpoint) return { local: false };
  if (!production) return { local: true, endpoint };

  if (env.BACKUP_ALLOW_LOCAL_DYNAMODB !== "1") {
    throw new Error(
      "Production canvas uses local DynamoDB; set BACKUP_ALLOW_LOCAL_DYNAMODB=1 to accept a non-PITR backup",
    );
  }

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("DYNAMODB_ENDPOINT must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("DYNAMODB_ENDPOINT must be a valid URL");
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // URL parsing rejects out-of-range IPv4 hosts before this check.
  const isLoopback =
    host === "localhost" ||
    host === "::1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  if (!isLoopback) {
    throw new Error(
      "BACKUP_ALLOW_LOCAL_DYNAMODB=1 requires a loopback DYNAMODB_ENDPOINT host",
    );
  }
  return { local: true, endpoint };
}

/** Validate a fixed off-host destination without exposing its credentials. */
export function requiredS3Uri(env: NodeJS.ProcessEnv): string {
  const uri = env.BACKUP_S3_URI;
  if (!uri || !/^s3:\/\/[^/\s]+(?:\/[^\s]*)?$/.test(uri)) {
    throw new Error("BACKUP_S3_URI must be an s3://bucket/optional-prefix URI");
  }
  return uri.replace(/\/$/, "");
}

/** Restore targets must be visibly isolated from active service databases. */
export function requiredRestoreDatabaseTargets(
  env: NodeJS.ProcessEnv,
): DatabaseRestoreTarget[] {
  const drillId = env.RESTORE_DRILL_ID;
  if (!drillId || !/^[a-z0-9][a-z0-9_-]{2,30}$/.test(drillId)) {
    throw new Error(
      "RESTORE_DRILL_ID must be 3-31 lowercase letters, digits, underscores, or hyphens",
    );
  }
  const restoreJenkosUrl =
    env.RESTORE_JENKOS_DATABASE_URL || env.RESTORE_AI_DATABASE_URL;
  const sourceTargets = requiredDatabaseTargets(
    Object.fromEntries(
      requiredDatabaseEnvironment
        .map(([name, key]) => [key, env[`RESTORE_${key}`]])
        .concat([["AI_DATABASE_URL", restoreJenkosUrl]]),
    ),
  );
  const requiredMarker = `restore-${drillId}`;
  for (const target of sourceTargets) {
    const database = new URL(target.url).pathname.slice(1).toLowerCase();
    if (!database.includes(requiredMarker)) {
      throw new Error(
        `RESTORE_${target.name.toUpperCase()}_DATABASE_URL must target a database containing ${requiredMarker}`,
      );
    }
  }
  return sourceTargets;
}

export function requiredRestoreCanvasTable(env: NodeJS.ProcessEnv): string {
  const drillId = env.RESTORE_DRILL_ID;
  const table = env.RESTORE_CANVAS_DDB_TABLE;
  if (!table || !drillId || !table.includes(`restore-${drillId}`)) {
    throw new Error(
      "RESTORE_CANVAS_DDB_TABLE must contain restore-RESTORE_DRILL_ID",
    );
  }
  if (table === env.CANVAS_DDB_TABLE) {
    throw new Error(
      "RESTORE_CANVAS_DDB_TABLE must not be the active canvas table",
    );
  }
  return table;
}
