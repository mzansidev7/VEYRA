import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS_PATH = "supabase/migrations";
const CANONICAL_FILENAME = /^(\d{14})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
// These exact paths warn only when their bytes are unchanged from the target branch.
const BASELINE_ANOMALIES = new Map([
  ["20261203040000_discovery_distance_visibility.sql", {
    description: "empty timestamped migration",
    empty: true,
  }],
  ["20261120240000_fix_chat_presence_authorization.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261120250000_live_online_visibility_updates.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261120260000_prevent_duplicate_chemistry_sessions.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261120270000_chemistry_question_groups.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261201006000_subscription_plans_catalog.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261201007000_subscription_membership_foundation.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261201008000_paystack_checkout.sql", {
    description: "invalid timestamp fields",
  }],
  ["20261201009000_paystack_subscription_lifecycle.sql", {
    description: "invalid timestamp fields",
  }],
  ["schema.sql", { description: "empty, non-migration SQL file", empty: true }],
]);

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");

function bytes(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value);
}

function sameBytes(left, right) {
  return left !== undefined && right !== undefined && bytes(left).equals(bytes(right));
}

function migrationFilename(pathname) {
  const match = CANONICAL_FILENAME.exec(pathname);
  if (!match) return null;

  const version = match[1];
  const year = Number(version.slice(0, 4));
  const month = Number(version.slice(4, 6));
  const day = Number(version.slice(6, 8));
  const hour = Number(version.slice(8, 10));
  const minute = Number(version.slice(10, 12));
  const second = Number(version.slice(12, 14));
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);

  const timestampIsValid =
    year > 0 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second;

  return { version, timestampIsValid };
}

export function validateChronologicalOrder(migrationPaths) {
  const errors = [];
  let previous = null;

  for (const pathname of migrationPaths) {
    const parsed = migrationFilename(pathname);
    if (!parsed) continue;

    if (previous && parsed.version < previous.version) {
      errors.push(
        `${MIGRATIONS_PATH}/${pathname}: timestamp ${parsed.version} is earlier than ${previous.version} in filename order`,
      );
    }

    previous = { path: pathname, version: parsed.version };
  }

  return errors;
}

export function validateMigrationFiles(currentFiles, baseFiles) {
  const errors = [];
  const warnings = [];
  const parsedFiles = [];
  const versions = new Map();

  for (const [pathname, content] of currentFiles) {
    const fileLabel = `${MIGRATIONS_PATH}/${pathname}`;
    const parsed = migrationFilename(pathname);
    const knownAnomaly = BASELINE_ANOMALIES.get(pathname);
    const isUnchangedBaselineAnomaly =
      knownAnomaly &&
      sameBytes(content, baseFiles.get(pathname)) &&
      (knownAnomaly.empty === undefined ||
        (bytes(content).length === 0) === knownAnomaly.empty);

    if (isUnchangedBaselineAnomaly) {
      warnings.push(
        `${fileLabel}: known baseline anomaly (${knownAnomaly.description}); unchanged from the target branch and reported, not exempted if added or modified`,
      );
    }

    if (!parsed) {
      if (!isUnchangedBaselineAnomaly) {
        errors.push(
          `${fileLabel}: filename must match YYYYMMDDHHMMSS_descriptive_slug.sql`,
        );
        if (pathname.toLowerCase().endsWith(".sql")) {
          errors.push(
            `${fileLabel}: non-migration SQL files are not allowed in ${MIGRATIONS_PATH}`,
          );
        }
      }
      continue;
    }

    if (!parsed.timestampIsValid && !isUnchangedBaselineAnomaly) {
      errors.push(
        `${fileLabel}: timestamp ${parsed.version} is not a valid calendar date and time`,
      );
    }

    const duplicate = versions.get(parsed.version);
    if (duplicate) {
      errors.push(
        `${fileLabel}: duplicate migration version ${parsed.version}; also used by ${MIGRATIONS_PATH}/${duplicate}`,
      );
    } else {
      versions.set(parsed.version, pathname);
    }
    parsedFiles.push({ path: pathname, version: parsed.version });

    if (bytes(content).length === 0 && !isUnchangedBaselineAnomaly) {
      errors.push(`${fileLabel}: migration file must not be empty`);
    }
  }

  errors.push(
    ...validateChronologicalOrder(
      parsedFiles
        .map(({ path: pathname }) => pathname)
        .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
    ),
  );

  for (const [pathname, baseContent] of baseFiles) {
    const currentContent = currentFiles.get(pathname);
    if (currentContent === undefined) {
      errors.push(
        `${MIGRATIONS_PATH}/${pathname}: historical migration file was deleted; add a new migration instead`,
      );
    } else if (!sameBytes(currentContent, baseContent)) {
      errors.push(
        `${MIGRATIONS_PATH}/${pathname}: historical migration file was modified; preserve it and add a new migration instead`,
      );
    }
  }

  const baseVersions = [...baseFiles.keys()]
    .map(migrationFilename)
    .filter(Boolean)
    .map((parsed) => parsed.version);
  const latestBaseVersion = baseVersions.sort().at(-1);

  for (const [pathname] of currentFiles) {
    if (baseFiles.has(pathname)) continue;

    const parsed = migrationFilename(pathname);
    if (
      parsed?.timestampIsValid &&
      latestBaseVersion &&
      parsed.version <= latestBaseVersion
    ) {
      errors.push(
        `${MIGRATIONS_PATH}/${pathname}: new migration version ${parsed.version} must be later than target branch version ${latestBaseVersion}`,
      );
    }
  }

  return { errors, warnings };
}

function git(args, options = {}) {
  return execFileSync("git", ["-C", repositoryRoot, ...args], options);
}

async function collectCurrentFiles(directory, relativeDirectory = "") {
  const files = new Map();
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectCurrentFiles(absolutePath, relativePath);
      for (const [pathname, content] of nested) files.set(pathname, content);
    } else if (entry.isFile()) {
      files.set(relativePath, await readFile(absolutePath));
    } else {
      throw new Error(
        `${MIGRATIONS_PATH}/${relativePath}: unsupported filesystem entry; expected a regular migration file`,
      );
    }
  }

  return new Map(
    [...files].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}

function collectBaseFiles(baseRef) {
  const baseCommit = git(
    ["rev-parse", "--verify", `${baseRef}^{commit}`],
    { encoding: "utf8" },
  ).trim();
  const output = git([
    "ls-tree",
    "-r",
    "-z",
    "--name-only",
    baseCommit,
    "--",
    MIGRATIONS_PATH,
  ]);
  const paths = output
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((pathname) => pathname.slice(`${MIGRATIONS_PATH}/`.length));
  const files = new Map();

  for (const pathname of paths) {
    files.set(
      pathname,
      git(["show", `${baseCommit}:${MIGRATIONS_PATH}/${pathname}`]),
    );
  }

  return files;
}

function baseRefArgument(args) {
  const index = args.indexOf("--base");
  return index >= 0 ? args[index + 1] : process.env.MIGRATION_BASE_REF;
}

async function main() {
  const baseRef = baseRefArgument(process.argv.slice(2));
  if (!baseRef) {
    throw new Error(
      "Missing target-branch base. Pass --base <commit-or-ref> or set MIGRATION_BASE_REF.",
    );
  }

  const migrationDirectory = path.join(repositoryRoot, MIGRATIONS_PATH);
  const currentFiles = await collectCurrentFiles(migrationDirectory);
  const baseFiles = collectBaseFiles(baseRef);
  const { errors, warnings } = validateMigrationFiles(currentFiles, baseFiles);

  for (const warning of warnings) console.warn(`WARN: ${warning}`);
  for (const error of errors) console.error(`ERROR: ${error}`);

  if (errors.length > 0) {
    throw new Error(
      `Static migration validation failed with ${errors.length} error(s) and ${warnings.length} baseline warning(s).`,
    );
  }

  const anomalyLabel = warnings.length === 1 ? "anomaly" : "anomalies";
  console.log(
    `Static migration validation passed with ${warnings.length} unchanged baseline ${anomalyLabel} reported.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
