import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  validateChronologicalOrder,
  validateMigrationFiles,
} from "../scripts/validateMigrations.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const validatorSource = path.join(projectRoot, "scripts", "validateMigrations.mjs");
const migrationsDirectory = "supabase/migrations";
const baseMigration = "20261208182000_base.sql";
const baseMigrationContent = "select 1;\n";
const baselinePath = "20261208182000_relationship_grants.sql";
const baselineContent = "select 1;\n";

function files(...entries) {
  return new Map(entries.map(([name, content]) => [name, Buffer.from(content)]));
}

function cleanBase() {
  return files([baselinePath, baselineContent]);
}

function validNewMigration() {
  return [
    "20261208183000_add_feature.sql",
    "create table public.feature (id uuid primary key);\n",
  ];
}

function isolatedEnvironment(home) {
  return {
    PATH: process.env.PATH ?? "",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function runGit(repository, args) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: isolatedEnvironment(repository),
  }).trim();
}

async function writeRepositoryFile(repository, relativePath, content) {
  const filePath = path.join(repository, ...relativePath.split("/"));
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
}

async function createGitFixture(t, initialFiles = [[baseMigration, baseMigrationContent]]) {
  const temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), "veyra-migration-validator-"),
  );
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));

  const repository = path.join(temporaryDirectory, "repository");
  await mkdir(repository);
  const environment = isolatedEnvironment(repository);
  execFileSync("git", ["-C", repository, "init", "--quiet", "-b", "main"], {
    env: environment,
  });
  runGit(repository, ["config", "user.name", "Migration Validator Tests"]);
  runGit(repository, ["config", "user.email", "migration-validator@example.invalid"]);

  const validatorPath = path.join(repository, "scripts", "validateMigrations.mjs");
  await mkdir(path.dirname(validatorPath), { recursive: true });
  await copyFile(validatorSource, validatorPath);
  for (const [pathname, content] of initialFiles) {
    await writeRepositoryFile(repository, `${migrationsDirectory}/${pathname}`, content);
  }

  runGit(repository, ["add", "--all"]);
  runGit(repository, ["commit", "--quiet", "-m", "base"]);

  return {
    baseSha: runGit(repository, ["rev-parse", "HEAD"]),
    repository,
    validatorPath,
  };
}

function runValidator(fixture, args = []) {
  return spawnSync(process.execPath, [fixture.validatorPath, ...args], {
    cwd: fixture.repository,
    encoding: "utf8",
    env: isolatedEnvironment(fixture.repository),
  });
}

function runAgainstBase(fixture) {
  return runValidator(fixture, ["--base", fixture.baseSha]);
}

async function removeRepositoryFile(repository, relativePath) {
  await rm(path.join(repository, ...relativePath.split("/")));
}

test("accepts a valid migration later than the target branch", () => {
  const base = cleanBase();
  const current = new Map(base);
  const [name, content] = validNewMigration();
  current.set(name, Buffer.from(content));

  const result = validateMigrationFiles(current, base);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("rejects a valid timestamp that is not later than the target branch", () => {
  const base = cleanBase();
  const current = new Map(base);
  current.set("20261208181000_backdated.sql", Buffer.from("select 1;"));

  const result = validateMigrationFiles(current, base);
  assert.ok(
    result.errors.some((error) => error.includes("must be later than target branch version")),
  );
});

test("rejects duplicate migration versions", () => {
  const base = cleanBase();
  const current = new Map(base);
  current.set("20261208183000_first.sql", Buffer.from("select 1;"));
  current.set("20261208183000_second.sql", Buffer.from("select 2;"));

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("duplicate migration version")));
});

test("rejects malformed filenames and invalid timestamps", () => {
  const base = cleanBase();
  const current = new Map(base);
  current.set("not_a_migration.sql", Buffer.from("select 1;"));
  current.set("20261301120000_bad_date.sql", Buffer.from("select 1;"));

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("not_a_migration.sql")));
  assert.ok(
    result.errors.some((error) => error.includes("not a valid calendar date and time")),
  );
});

test("rejects a newly introduced zero-byte migration", () => {
  const base = cleanBase();
  const current = new Map(base);
  current.set("20261208183000_empty.sql", Buffer.alloc(0));

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("migration file must not be empty")));
});

test("rejects versions that are not in chronological filename order", () => {
  const errors = validateChronologicalOrder([
    "20261208183000_later.sql",
    "20261208182000_earlier.sql",
  ]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /earlier than/);
});

test("rejects modifications and deletions of target-branch migration files", () => {
  const base = files(
    [baselinePath, baselineContent],
    ["20261208181000_older.sql", "select 0;\n"],
  );
  const current = files(
    [baselinePath, "select 2;\n"],
    ["20261208183000_add_feature.sql", "select 1;\n"],
  );

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("historical migration file was modified")));
  assert.ok(result.errors.some((error) => error.includes("historical migration file was deleted")));
});

test("reports the two unchanged baseline anomalies without hiding them", () => {
  const emptyMigration = "20261203040000_discovery_distance_visibility.sql";
  const base = files(
    [baselinePath, baselineContent],
    [emptyMigration, ""],
    ["schema.sql", ""],
  );
  const result = validateMigrationFiles(new Map(base), base);

  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 2);
  assert.ok(result.warnings.some((warning) => warning.includes(emptyMigration)));
  assert.ok(result.warnings.some((warning) => warning.includes("schema.sql")));
});

test("does not baseline-exempt an anomaly newly introduced against the target", () => {
  const base = cleanBase();
  const current = new Map(base);
  current.set("schema.sql", Buffer.alloc(0));

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("filename must match")));
  assert.ok(result.errors.some((error) => error.includes("non-migration SQL files")));
});

test("reports unchanged invalid timestamp versions and rejects new ones", () => {
  const invalidTimestamp = "20261120240000_fix_chat_presence_authorization.sql";
  const base = files(
    [baselinePath, baselineContent],
    [invalidTimestamp, "select 1;\n"],
  );
  const unchanged = validateMigrationFiles(new Map(base), base);

  assert.deepEqual(unchanged.errors, []);
  assert.ok(
    unchanged.warnings.some((warning) => warning.includes("invalid timestamp fields")),
  );

  const added = new Map(cleanBase());
  added.set(invalidTimestamp, Buffer.from("select 1;\n"));
  const introduced = validateMigrationFiles(added, cleanBase());
  assert.ok(
    introduced.errors.some((error) => error.includes("not a valid calendar date and time")),
  );
});

test("does not baseline-exempt a changed historical anomaly", () => {
  const anomaly = "20261203040000_discovery_distance_visibility.sql";
  const base = files([baselinePath, baselineContent], [anomaly, ""]);
  const current = new Map(base);
  current.set(anomaly, Buffer.from("select 1;\n"));

  const result = validateMigrationFiles(current, base);
  assert.ok(result.errors.some((error) => error.includes("historical migration file was modified")));
  assert.equal(result.warnings.length, 0);
});

test("CLI accepts a valid new migration against a real Git base commit", async (t) => {
  const fixture = await createGitFixture(t);
  const [pathname, content] = validNewMigration();
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/${pathname}`,
    content,
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Static migration validation passed/);
});

test("CLI rejects a modified migration from the real Git base commit", async (t) => {
  const fixture = await createGitFixture(t);
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/${baseMigration}`,
    "select 2;\n",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /historical migration file was modified/);
});

test("CLI rejects a deleted migration from the real Git base commit", async (t) => {
  const fixture = await createGitFixture(t);
  await removeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/${baseMigration}`,
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /historical migration file was deleted/);
});

test("CLI rejects a new migration with a duplicate timestamp", async (t) => {
  const fixture = await createGitFixture(t);
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/20261208182000_another_migration.sql`,
    "select 2;\n",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /duplicate migration version 20261208182000/);
});

test("CLI rejects a new migration with an invalid calendar timestamp", async (t) => {
  const fixture = await createGitFixture(t);
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/20261232183000_invalid_date.sql`,
    "select 2;\n",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not a valid calendar date and time/);
});

test("CLI accepts timestamp gaps between real Git versions", async (t) => {
  const fixture = await createGitFixture(t);
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/20270101000000_after_gap.sql`,
    "select 2;\n",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Static migration validation passed/);
});

test("CLI reports an unchanged baseline anomaly as a warning", async (t) => {
  const fixture = await createGitFixture(t, [
    [baseMigration, baseMigrationContent],
    ["schema.sql", ""],
  ]);

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /WARN:.*schema\.sql.*known baseline anomaly/);
});

test("CLI does not preserve a baseline anomaly exemption after editing it", async (t) => {
  const fixture = await createGitFixture(t, [
    [baseMigration, baseMigrationContent],
    ["schema.sql", ""],
  ]);
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/schema.sql`,
    "select 2;\n",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /schema\.sql: historical migration file was modified/);
  assert.doesNotMatch(result.stderr, /WARN:.*schema\.sql/);
});

test("CLI does not preserve a baseline anomaly exemption after deleting it", async (t) => {
  const fixture = await createGitFixture(t, [
    [baseMigration, baseMigrationContent],
    ["schema.sql", ""],
  ]);
  await removeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/schema.sql`,
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /schema\.sql: historical migration file was deleted/);
  assert.doesNotMatch(result.stderr, /WARN:.*schema\.sql/);
});

test("CLI does not preserve a baseline anomaly exemption after renaming it", async (t) => {
  const fixture = await createGitFixture(t, [
    [baseMigration, baseMigrationContent],
    ["schema.sql", ""],
  ]);
  await removeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/schema.sql`,
  );
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/renamed_schema.sql`,
    "",
  );

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /schema\.sql: historical migration file was deleted/);
  assert.match(result.stderr, /renamed_schema\.sql: filename must match/);
  assert.doesNotMatch(result.stderr, /WARN:.*schema\.sql/);
});

test("CLI exits nonzero when no base ref is supplied", async (t) => {
  const fixture = await createGitFixture(t);

  const result = runValidator(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing target-branch base/);
});

test("CLI exits nonzero when the supplied base ref is unavailable", async (t) => {
  const fixture = await createGitFixture(t);

  const result = runValidator(fixture, ["--base", "refs/heads/not-a-real-base"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fatal: Needed a single revision/);
});

test("CLI safely handles Git paths with spaces and shell metacharacters", async (t) => {
  const fixtureDirectory = await mkdtemp(
    path.join(os.tmpdir(), "veyra-migration-path-test-"),
  );
  t.after(() => rm(fixtureDirectory, { recursive: true, force: true }));

  const repository = path.join(fixtureDirectory, "repository");
  await mkdir(repository);
  const environment = isolatedEnvironment(repository);
  execFileSync("git", ["-C", repository, "init", "--quiet", "-b", "main"], {
    env: environment,
  });
  runGit(repository, ["config", "user.name", "Migration Validator Tests"]);
  runGit(repository, ["config", "user.email", "migration-validator@example.invalid"]);
  const validatorPath = path.join(repository, "scripts", "validateMigrations.mjs");
  await mkdir(path.dirname(validatorPath), { recursive: true });
  await copyFile(validatorSource, validatorPath);

  const unusualPath = "20261208181000_name with spaces;$(touch marker).sql";
  await writeRepositoryFile(
    repository,
    `${migrationsDirectory}/${unusualPath}`,
    "select 1;\n",
  );
  runGit(repository, ["add", "--all"]);
  runGit(repository, ["commit", "--quiet", "-m", "base"]);
  const fixture = {
    baseSha: runGit(repository, ["rev-parse", "HEAD"]),
    repository,
    validatorPath,
  };

  const result = runAgainstBase(fixture);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(unusualPath), result.stderr);
  assert.doesNotMatch(result.stderr, /historical migration file was deleted/);
  assert.equal(existsSync(path.join(repository, "marker")), false);
});

test("CLI validates real Git changes against the selected base commit", async (t) => {
  const fixture = await createGitFixture(t);
  const [pathname, content] = validNewMigration();
  await writeRepositoryFile(
    fixture.repository,
    `${migrationsDirectory}/${pathname}`,
    content,
  );
  runGit(fixture.repository, ["add", "--all"]);
  runGit(fixture.repository, ["commit", "--quiet", "-m", "add migration"]);

  const changedPaths = runGit(fixture.repository, [
    "diff",
    "--name-status",
    fixture.baseSha,
    "HEAD",
    "--",
    migrationsDirectory,
  ]);
  assert.equal(changedPaths, `A\t${migrationsDirectory}/${pathname}`);

  const result = runValidator(fixture, ["--base", fixture.baseSha]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Static migration validation passed/);
});

test("workflow selects the pull-request base SHA and push before SHA", async () => {
  const workflow = await readFile(
    path.join(projectRoot, ".github", "workflows", "validate-main.yml"),
    "utf8",
  );

  assert.match(
    workflow,
    /MIGRATION_BASE_REF: \$\{\{ github\.event_name == 'pull_request' && github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}/,
  );
});
