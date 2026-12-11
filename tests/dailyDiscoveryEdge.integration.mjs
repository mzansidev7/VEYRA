import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolveLocalSupabaseTarget } from "./localSupabaseTarget.mjs";

const supabaseTarget = resolveLocalSupabaseTarget({
  defaultContainer: "supabase_db_veyra",
  defaultApiUrl: "http://127.0.0.1:54321",
  requireApiUrl: true,
});
const { container } = supabaseTarget;
const functionUrl = `${supabaseTarget.apiUrl}/functions/v1/daily-discovery`;
const restUrl = `${supabaseTarget.apiUrl}/rest/v1`;
const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const firstFixtureId = 7001;
const lastFixtureId = 7040;
const fixtureEmailPrefix = `phase4-edge-${randomUUID()}`;
const resultTable = `phase4_edge_test_results_${randomUUID().replaceAll("-", "")}`;
const uuid = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const fixtureEmail = (userNumber) =>
  `${fixtureEmailPrefix}-${userNumber}@local.test`;

function localConfig() {
  const isolatedStatusEnv = { ...process.env };
  delete isolatedStatusEnv.SUPABASE_STACK;
  const status = supabaseTarget.isolated
    ? spawnSync(
        path.join(repositoryRoot, "node_modules", ".bin", "supabase"),
        [
          "status",
          "-o",
          "env",
          "--workdir",
          supabaseTarget.workdir,
        ],
        { encoding: "utf8", env: isolatedStatusEnv },
      )
    : spawnSync(
        "npx",
        ["--no-install", "supabase", "status", "-o", "env"],
        { encoding: "utf8" },
      );
  assert.equal(status.status, 0, status.stderr);
  const values = new Map(
    status.stdout.split("\n").flatMap((line) => {
      const match = line.match(/^([A-Z_]+)=(.*)$/);
      if (!match) return [];
      return [[match[1], match[2].replace(/^"|"$/g, "")]];
    }),
  );
  const config = {
    apiUrl: values.get("API_URL"),
    anonKey: values.get("ANON_KEY"),
    serviceRoleKey: values.get("SERVICE_ROLE_KEY"),
  };
  assert.ok(config.apiUrl && config.anonKey && config.serviceRoleKey);
  assert.match(config.apiUrl, /^http:\/\/127\.0\.0\.1:/);
  if (supabaseTarget.isolated) {
    assert.equal(
      config.apiUrl,
      supabaseTarget.apiUrl,
      "Supabase CLI status did not resolve the isolated project's API.",
    );
  }
  return config;
}

function sql(sqlText, { allowFailure = false } = {}) {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    { input: sqlText, encoding: "utf8" },
  );
  if (!allowFailure) assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function query(sqlText) {
  const result = spawnSync(
    "docker",
    ["exec", container, "psql", "-U", "postgres", "-d", "postgres", "-Atc", sqlText],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixtureSql() {
  return `
begin;
insert into public.dating_profiles (user_id, profile, latitude, longitude)
select
  users.id,
  jsonb_build_object(
    'profile', jsonb_build_object(
      'nickname', 'Phase 4 Edge ' || users.user_number,
      'gender', case when users.user_number % 2 = 0 then 'man' else 'woman' end,
      'birthday', '1990-01-01',
      'photos', '[]'::jsonb
    ),
    'preferences', jsonb_build_object(
      'minAge', 18,
      'maxAge', 99,
      'genders', jsonb_build_array('Men', 'Women')
    )
  ),
  -26.2,
  28.0 + (users.user_number % 2) * 0.01
from (
  select id, (substr(id::text, 25, 12))::integer as user_number
  from auth.users
  where id between
    '00000000-0000-4000-8000-${String(firstFixtureId).padStart(12, "0")}'::uuid
    and '00000000-0000-4000-8000-${String(lastFixtureId).padStart(12, "0")}'::uuid
) as users;

insert into public.user_privacy_settings (
  user_id,
  discovery_radius_km,
  profile_visibility_radius_km
)
select id, 0, 0
from auth.users
where id between
  '00000000-0000-4000-8000-${String(firstFixtureId).padStart(12, "0")}'::uuid
  and '00000000-0000-4000-8000-${String(lastFixtureId).padStart(12, "0")}'::uuid
on conflict (user_id) do update
set discovery_radius_km = excluded.discovery_radius_km,
    profile_visibility_radius_km = excluded.profile_visibility_radius_km;

update public.subscriptions
set plan_id = (select id from public.plans where slug = 'plus_monthly'),
    status = 'active',
    current_period_start = now() - interval '30 days',
    current_period_end = now() + interval '30 days',
    source = 'paystack'
where user_id = '${uuid(7002)}';

update public.subscriptions
set plan_id = (select id from public.plans where slug = 'premium_monthly'),
    status = 'active',
    current_period_start = now() - interval '30 days',
    current_period_end = now() + interval '30 days',
    source = 'paystack'
where user_id = '${uuid(7003)}';

update public.subscriptions
set plan_id = (select id from public.plans where slug = 'elite_monthly'),
    status = 'active',
    current_period_start = now() - interval '30 days',
    current_period_end = now() + interval '30 days',
    source = 'paystack'
where user_id = '${uuid(7004)}';

insert into public.likes (sender_id, receiver_id, status)
values
  ('${uuid(7005)}', '${uuid(7001)}', 'pending'),
  ('${uuid(7006)}', '${uuid(7002)}', 'pending'),
  ('${uuid(7005)}', '${uuid(7004)}', 'pending');

insert into public.discovery_actions (
  user_id, target_user_id, action, source, created_at
)
select
  '${uuid(7010)}',
  ('00000000-0000-4000-8000-' || lpad(target_number::text, 12, '0'))::uuid,
  'pass',
  'explore',
  date_trunc('day', now() at time zone 'Africa/Johannesburg')
    at time zone 'Africa/Johannesburg' + interval '1 hour'
from generate_series(7020, 7038) as target_number;

create table public.${resultTable} (
  request_id text primary key,
  outcome text not null
);
commit;
`;
}

function cleanupSql() {
  return `
begin;
drop table if exists public.${resultTable};
delete from auth.users
where id between
  '00000000-0000-4000-8000-${String(firstFixtureId).padStart(12, "0")}'::uuid
  and '00000000-0000-4000-8000-${String(lastFixtureId).padStart(12, "0")}'::uuid
  and email like '${fixtureEmailPrefix}-%@local.test';
commit;
`;
}

async function signIn(config, userNumber) {
  const response = await fetch(
    `${config.apiUrl}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: {
        apikey: config.anonKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        email: fixtureEmail(userNumber),
        password: "Phase4EdgePass123!",
      }),
    },
  );
  const data = await response.json();
  assert.equal(response.status, 200, "Local test sign-in failed.");
  assert.equal(data.user?.id, uuid(userNumber));
  return data.access_token;
}

async function createUsers(config) {
  for (let userNumber = firstFixtureId; userNumber <= lastFixtureId; userNumber++) {
    const response = await fetch(`${config.apiUrl}/auth/v1/admin/users`, {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: uuid(userNumber),
        email: fixtureEmail(userNumber),
        password: "Phase4EdgePass123!",
        email_confirm: true,
      }),
    });
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify({
      userNumber,
      message: data.msg || data.message || data.error,
    }));
    assert.equal(data.id, uuid(userNumber));
  }
}

async function postJson(url, { apikey, token, body }) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

function startPsql(input) {
  const process = spawn(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  process.stdin.end(input);
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    process.stdout.setEncoding("utf8").on("data", (chunk) => stdout += chunk);
    process.stderr.setEncoding("utf8").on("data", (chunk) => stderr += chunk);
    process.on("error", reject);
    process.on("close", (code) => {
      if (code !== 0) reject(new Error(stderr || stdout));
      else resolve(stdout);
    });
  });
}

async function main() {
  const config = localConfig();
  let fixturesCreated = false;
  try {
    assert.equal(
      query(`select count(*) from auth.users where
        (id between '${uuid(firstFixtureId)}'::uuid and '${uuid(lastFixtureId)}'::uuid)
        or email like '${fixtureEmailPrefix}-%@local.test'`),
      "0",
      "refusing to overwrite pre-existing local test accounts",
    );
    assert.equal(
      query(`select to_regclass('public.${resultTable}') is null`),
      "t",
      "refusing to overwrite pre-existing integration results",
    );
    fixturesCreated = true;
    await createUsers(config);
    sql(fixtureSql());

    const freeToken = await signIn(config, 7001);
    const plusToken = await signIn(config, 7002);

    for (const radiusKm of [6, 501, -5, 1]) {
      const invalidRadiusFeed = await postJson(`${functionUrl}`, {
        apikey: config.anonKey,
        token: freeToken,
        body: {
          operation: "explore-feed",
          timezone: "Africa/Johannesburg",
          radiusKm,
        },
      });
      assert.equal(invalidRadiusFeed.status, 400);
    }
    console.log("PASS: Explore Edge rejects all tested invalid radii.");

    const staleRadiusFeed = await postJson(`${functionUrl}`, {
      apikey: config.anonKey,
      token: freeToken,
      body: {
        operation: "explore-feed",
        timezone: "Africa/Johannesburg",
        radiusKm: 5,
      },
    });
    assert.equal(staleRadiusFeed.status, 409);
    console.log("PASS: Explore Edge verifies the request against canonical saved radius.");

    for (const radiusKm of [5, 15, 30, 500]) {
      query(`update public.user_privacy_settings
        set discovery_radius_km = ${radiusKm}
        where user_id = '${uuid(7001)}'`);
      const validRadiusFeed = await postJson(`${functionUrl}`, {
        apikey: config.anonKey,
        token: freeToken,
        body: {
          operation: "explore-feed",
          timezone: "Africa/Johannesburg",
          radiusKm,
        },
      });
      assert.equal(validRadiusFeed.status, 200, JSON.stringify(validRadiusFeed.data));
    }

    query(`update public.user_privacy_settings
      set discovery_radius_km = 0
      where user_id = '${uuid(7001)}'`);
    const anywhereFeed = await postJson(`${functionUrl}`, {
      apikey: config.anonKey,
      token: freeToken,
      body: {
        operation: "explore-feed",
        timezone: "Africa/Johannesburg",
        radiusKm: 0,
      },
    });
    assert.equal(anywhereFeed.status, 200, JSON.stringify(anywhereFeed.data));
    const rpcAnywhereFeed = JSON.parse(query(
      `select public.get_explore_feed_with_fallback(
        '${uuid(7001)}',
        'Africa/Johannesburg',
        0,
        null
      )::text`,
    ));
    assert.deepEqual(
      anywhereFeed.data.profiles
        .map((profile) => profile.candidate_id)
        .sort(),
      rpcAnywhereFeed.profiles
        .map((profile) => profile.candidate_id)
        .sort(),
    );
    console.log("PASS: Explore Edge Anywhere results match the fallback RPC candidate set.");

    const freeFeed = await postJson(`${functionUrl}`, {
      apikey: config.anonKey,
      token: freeToken,
      body: { operation: "likes-feed", user_id: uuid(7002) },
    });
    assert.equal(freeFeed.status, 200, JSON.stringify(freeFeed.data));
    assert.equal(freeFeed.data.incoming_access, false);
    assert.deepEqual(freeFeed.data.incoming, []);
    console.log("PASS: Free Edge Likes feed denies incoming Likes (200, empty list).");

    const plusFeed = await postJson(`${functionUrl}`, {
      apikey: config.anonKey,
      token: plusToken,
      body: { operation: "likes-feed", user_id: uuid(7004) },
    });
    assert.equal(plusFeed.status, 200);
    assert.equal(plusFeed.data.incoming_access, true);
    assert.ok(plusFeed.data.incoming.some((item) => item.candidate_id === uuid(7006)));
    assert.ok(plusFeed.data.incoming.every((item) => item.candidate_id !== uuid(7005)));
    console.log("PASS: Plus Edge Likes feed returns only the authenticated user's incoming Likes.");

    const deniedDecision = await postJson(`${functionUrl}`, {
      apikey: config.anonKey,
      token: freeToken,
      body: {
        operation: "received-like-decision",
        user_id: uuid(7002),
        senderId: uuid(7005),
        action: "pass",
      },
    });
    assert.equal(deniedDecision.status, 403);
    assert.match(deniedDecision.data.error, /Plus or a higher membership/);
    console.log("PASS: Free incoming-Like decision is denied by Edge with HTTP 403.");

    const directRpc = await postJson(`${restUrl}/rpc/get_likes_feed`, {
      apikey: config.anonKey,
      token: plusToken,
      body: { p_user_id: uuid(7004), p_timezone: "Africa/Johannesburg" },
    });
    assert.notEqual(directRpc.status, 200);
    assert.ok(directRpc.status === 401 || directRpc.status === 403 || directRpc.status === 404);
    console.log(`PASS: authenticated direct RPC access is blocked (HTTP ${directRpc.status}).`);

    const missingAuth = await fetch(functionUrl, {
      method: "POST",
      headers: { apikey: config.anonKey, "content-type": "application/json" },
      body: JSON.stringify({ operation: "likes-feed" }),
    });
    assert.equal(missingAuth.status, 401);
    console.log("PASS: unauthenticated Edge request is rejected (HTTP 401).");

    const requestSql = (requestId, targetId) => `
begin;
do $test$
declare
  v_outcome text;
begin
  begin
    perform public.record_explore_action(
      '${uuid(7010)}',
      '${uuid(targetId)}',
      'pass',
      'Pacific/Auckland',
      50,
      null
    );
    v_outcome := 'allowed';
  exception when others then
    v_outcome := sqlerrm;
  end;
  insert into public.${resultTable}(request_id, outcome)
  values ('${requestId}', v_outcome);
end;
$test$;
commit;
`;
    const concurrencyResults = await Promise.all([
      startPsql(requestSql("concurrent-a", 7039)),
      startPsql(requestSql("concurrent-b", 7040)),
    ]);
    assert.equal(concurrencyResults.length, 2);

    const summary = spawnSync(
      "docker",
      [
        "exec",
        container,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-Atc",
        `select count(*) filter (where outcome = 'allowed') || '|' || count(*) filter (where outcome like '%Explore limit%') from public.${resultTable}`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(summary.status, 0, summary.stderr);
    assert.equal(summary.stdout.trim(), "1|1");
    console.log("PASS: two concurrent Free Explore decisions at the cap produce one success and one denial.");
  } finally {
    if (fixturesCreated) sql(cleanupSql());
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
