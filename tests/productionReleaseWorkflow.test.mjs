import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const workflowPath = path.join(
  projectRoot,
  ".github",
  "workflows",
  "release-production.yml",
);

test("production release is manual, exact-commit validated, and approval gated", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const scripts = JSON.parse(
    await readFile(path.join(projectRoot, "package.json"), "utf8"),
  ).scripts;

  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s+(push|pull_request):/m);
  assert.match(workflow, /GITHUB_REF.*refs\/heads\/production/);
  assert.match(workflow, /CANDIDATE_SHA.*GITHUB_SHA/);
  assert.match(workflow, /needs:\s+validate/);
  assert.match(workflow, /environment:\n\s+name:\s+production/);
  assert.match(workflow, /node --experimental-strip-types --test tests\/\*\.test\.mjs/);
  assert.match(workflow, /npm audit --audit-level=high/);
  assert.match(workflow, /npm run validate:migrations -- --base/);
  assert.match(workflow, /npx tsc --noEmit/);
  assert.match(
    workflow,
    /eas-cli@28\.2\.0 build --platform all --profile production --non-interactive/,
  );
  assert.match(workflow, /EXPO_TOKEN: \$\{\{ secrets\.EXPO_TOKEN \}\}/);
  assert.doesNotMatch(workflow, /\beas submit\b|\bsupabase (?:db|functions)\b/);

  for (const [name, command] of Object.entries(scripts)) {
    assert.doesNotMatch(
      command,
      /\beas build\b.*--profile production/,
      `${name} must not provide an ungated production build`,
    );
  }
});

test("no EAS workflow can provide an alternate production build path", async () => {
  const workflowDirectory = path.join(projectRoot, ".eas", "workflows");
  let filenames = [];

  try {
    filenames = await readdir(workflowDirectory);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  for (const filename of filenames.filter((name) => /\.(yml|yaml)$/.test(name))) {
    const contents = await readFile(path.join(workflowDirectory, filename), "utf8");
    assert.doesNotMatch(
      contents,
      /profile:\s*production/,
      `${filename} must not build production outside the protected GitHub workflow`,
    );
  }
});
