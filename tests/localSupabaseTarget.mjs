import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const isolatedProjectId = "veyra-phase2-isolated";
const isolatedProjectWorkdir = "/tmp/veyra-phase2-isolated";

export function resolveLocalSupabaseTarget({
  defaultContainer,
  defaultApiUrl,
  requireApiUrl = false,
}) {
  const requestedWorkdir = process.env.VEYRA_SUPABASE_WORKDIR;
  const requestedContainer = process.env.VEYRA_TEST_DB_CONTAINER;
  const requestedApiUrl = process.env.VEYRA_TEST_API_URL;
  const isolatedRequested = Boolean(
    requestedWorkdir || requestedContainer || requestedApiUrl,
  );

  if (!isolatedRequested) {
    return {
      apiUrl: defaultApiUrl,
      container: defaultContainer,
      isolated: false,
      workdir: null,
    };
  }

  assert.ok(
    requestedWorkdir,
    "VEYRA_SUPABASE_WORKDIR is required for an isolated target.",
  );
  assert.ok(
    requestedContainer,
    "VEYRA_TEST_DB_CONTAINER is required for an isolated target.",
  );

  const workdir = realpathSync(requestedWorkdir);
  assert.equal(
    workdir,
    isolatedProjectWorkdir,
    "The isolated project must use /tmp/veyra-phase2-isolated.",
  );
  const configPath = path.join(workdir, "supabase", "config.toml");
  const config = readFileSync(configPath, "utf8");
  const projectId = config.match(/^project_id\s*=\s*"([^"]+)"\s*$/m)?.[1];
  assert.equal(
    projectId,
    isolatedProjectId,
    "The selected Supabase workdir is not the isolated Phase 2 project.",
  );

  let inApiSection = false;
  let apiPort;
  for (const line of config.split(/\r?\n/)) {
    const section = line.match(/^\s*\[([^\]]+)\]\s*$/)?.[1];
    if (section) {
      inApiSection = section === "api";
      continue;
    }
    if (inApiSection) {
      apiPort = line.match(/^\s*port\s*=\s*(\d+)\s*$/)?.[1] ?? apiPort;
    }
  }
  assert.equal(apiPort, "55321", "The isolated API port must be 55321.");
  const inspection = spawnSync(
    "docker",
    [
      "inspect",
      "--format",
      '{{.Name}}|{{index .Config.Labels "com.supabase.cli.project"}}|{{index .Config.Labels "com.supabase.cli.workdir"}}|{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
      requestedContainer,
    ],
    { encoding: "utf8" },
  );
  assert.equal(
    inspection.status,
    0,
    "The requested isolated database container could not be verified.",
  );
  const [containerName, containerProject, containerWorkdir, dataVolume] =
    inspection.stdout.trim().split("|");
  assert.ok(
    containerName?.startsWith("/supabase_db_"),
    "The requested container is not a Supabase database container.",
  );
  assert.equal(
    containerProject,
    isolatedProjectId,
    "The requested database container belongs to a different project.",
  );
  assert.ok(
    containerWorkdir,
    "The requested database container has no Supabase workdir label.",
  );
  assert.equal(
    realpathSync(containerWorkdir),
    workdir,
    "The requested database container belongs to a different project directory.",
  );
  assert.ok(
    dataVolume && dataVolume !== "supabase_db_veyra",
    "The isolated database must not use the existing VEYRA database volume.",
  );

  const volumeInspection = spawnSync(
    "docker",
    [
      "volume",
      "inspect",
      "--format",
      '{{.Name}}|{{index .Labels "com.docker.compose.project"}}',
      dataVolume,
    ],
    { encoding: "utf8" },
  );
  assert.equal(
    volumeInspection.status,
    0,
    "The isolated database volume could not be verified.",
  );
  const [volumeName, volumeProject] = volumeInspection.stdout.trim().split("|");
  assert.equal(volumeName, dataVolume);
  assert.equal(
    volumeProject,
    isolatedProjectId,
    "The requested database volume belongs to a different project.",
  );

  if (requestedApiUrl) {
    assert.equal(
      requestedApiUrl,
      `http://127.0.0.1:${apiPort}`,
      "The requested API URL does not match the isolated project's API port.",
    );
    const apiContainers = spawnSync(
      "docker",
      [
        "ps",
        "--filter",
        `label=com.supabase.cli.project=${isolatedProjectId}`,
        "--format",
        '{{.Names}}|{{.Ports}}|{{.Label "com.supabase.cli.workdir"}}',
      ],
      { encoding: "utf8" },
    );
    assert.equal(
      apiContainers.status,
      0,
      "The isolated API container could not be verified.",
    );
    const matchingApiContainers = apiContainers.stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .filter((line) => {
        const [name, ports, apiWorkdir] = line.split("|");
        return (
          name.startsWith("supabase_kong_") &&
          ports.includes(`${apiPort}->8000/tcp`) &&
          apiWorkdir === workdir
        );
      });
    assert.equal(
      matchingApiContainers.length,
      1,
      "The requested API URL is not served by the isolated project's API container.",
    );
  } else if (requireApiUrl) {
    assert.fail("VEYRA_TEST_API_URL is required for an isolated Edge test.");
  }

  return {
    apiUrl: requestedApiUrl ?? defaultApiUrl,
    container: requestedContainer,
    isolated: true,
    workdir,
  };
}
