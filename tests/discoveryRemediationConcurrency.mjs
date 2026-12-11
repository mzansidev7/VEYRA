import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { resolveLocalSupabaseTarget } from "./localSupabaseTarget.mjs";

const { container } = resolveLocalSupabaseTarget({
  defaultContainer: "supabase_db_veyra",
  defaultApiUrl: "http://127.0.0.1:54321",
});
const firstUserNumber = 1;
const lastUserNumber = 60;
const runId = randomUUID();
const fixtureNumbers = Array.from(
  { length: lastUserNumber - firstUserNumber + 1 },
  (_, index) => firstUserNumber + index,
);
const fixtureUserIds = new Map(
  fixtureNumbers.map((number) => [number, randomUUID()]),
);
const fixtureIdArray = fixtureNumbers
  .map((number) => `'${fixtureUserIds.get(number)}'::uuid`)
  .join(", ");
const userId = (number) => {
  const id = fixtureUserIds.get(number);
  if (!id) throw new Error("A concurrency test user ID was not allocated.");
  return id;
};
const activeSqlChildren = new Set();
let interrupted = false;
let signalExitCode = 0;

function handleSignal(signal) {
  if (interrupted) return;
  interrupted = true;
  signalExitCode = signal === "SIGINT" ? 130 : 143;
  for (const child of activeSqlChildren) {
    child.kill(signal);
  }
}

process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);

function runSql(sql, cleanup = false) {
  if (interrupted && !cleanup) {
    return Promise.reject(new Error("Concurrency test interrupted."));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-v",
        "VERBOSITY=verbose",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-At",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    activeSqlChildren.add(child);
    let stdout = "";
    let stderr = "";
    let stdinError;
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      activeSqlChildren.delete(child);
      reject(error);
    });
    child.on("close", (code) => {
      activeSqlChildren.delete(child);
      if (stdinError) {
        reject(stdinError);
      } else {
        resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });
    child.stdin.on("error", (error) => {
      stdinError = error;
    });
    child.stdin.end(sql);
  });
}

function fixtureSql() {
  const firstUser = userId(firstUserNumber);
  const emailPrefix = `remediation-${runId}`;
  const userValues = fixtureNumbers
    .map(
      (number) =>
        `('${userId(number)}'::uuid, ${number}, '${emailPrefix}-${number}@local.test')`,
    )
    .join(",\n");
  const targetValues = fixtureNumbers
    .slice(1, 30)
    .map((number) => `('${userId(number)}'::uuid)`)
    .join(",\n");
  return `
begin;

do $guard$
begin
  if exists (
    select 1 from auth.users
    where id = any(array[${fixtureIdArray}]::uuid[])
      or email like '${emailPrefix}-%@local.test'
  ) then
    raise exception 'Unique remediation concurrency fixtures already exist.';
  end if;
end;
$guard$;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
  created_at, updated_at
)
select fixture.user_id, 'authenticated', 'authenticated', fixture.email, '',
  now(), '{}'::jsonb, '{}'::jsonb, false, false, now(), now()
from (values
${userValues}
) as fixture(user_id, user_number, email);

insert into public.dating_profiles (user_id, profile, latitude, longitude)
select fixture.user_id,
  jsonb_build_object(
    'profile', jsonb_build_object(
      'nickname', 'Remediation ' || fixture.user_number,
      'gender', case when fixture.user_number = ${firstUserNumber}
        then 'man' else 'woman' end,
      'birthday', '1990-01-01',
      'city', 'Test City',
      'photos', jsonb_build_array(fixture.user_id::text || '/profile.jpg'),
      'interests', '[]'::jsonb
    ),
    'preferences', jsonb_build_object(
      'minAge', 18,
      'maxAge', 99,
      'genders', case when fixture.user_number = ${firstUserNumber}
        then jsonb_build_array('Women')
        else jsonb_build_array('Men') end
    ),
    'intentions', jsonb_build_array('relationship')
  ),
  -26.2041,
  28.0473
from (values
${userValues}
) as fixture(user_id, user_number, email);

insert into public.user_privacy_settings (user_id)
select id from auth.users
where id = any(array[${fixtureIdArray}]::uuid[]);

update public.subscriptions
set plan_id = (select id from public.plans where slug = 'premium_monthly'),
  status = 'active',
  current_period_start = now() - interval '1 day',
  current_period_end = now() + interval '30 days'
where user_id = '${firstUser}'::uuid;

do $subscription_guard$
begin
  if not exists (
    select 1 from public.subscriptions
    where user_id = '${firstUser}'::uuid
      and plan_id = (select id from public.plans where slug = 'premium_monthly')
      and status = 'active'
      and current_period_end > now()
  ) then
    raise exception 'Premium test subscription was not created by the auth trigger.';
  end if;
end;
$subscription_guard$;

insert into public.discovery_actions (
  user_id, target_user_id, action, source, created_at
)
select
  '${firstUser}'::uuid,
  target.target_user_id,
  'pass',
  'explore',
  clock_timestamp()
from (values ${targetValues}) as target(target_user_id);

commit;
`;
}

function fixtureCollisionCheckSql() {
  return `
select count(*)
from auth.users
where id = any(array[${fixtureIdArray}]::uuid[])
  or email like 'remediation-${runId}-%@local.test';
`;
}

function fixtureCleanupSql() {
  return `
delete from auth.users
where id = any(array[${fixtureIdArray}]::uuid[])
  and email like 'remediation-${runId}-%@local.test';
`;
}

async function main() {
  let cleanupRequired = false;
  try {
    const collisionCheck = await runSql(fixtureCollisionCheckSql());
    assert.equal(collisionCheck.code, 0, collisionCheck.stderr);
    assert.equal(collisionCheck.stdout, "0", "Fixture IDs must be unused.");
    cleanupRequired = true;
    const setup = await runSql(fixtureSql());
    assert.equal(setup.code, 0, setup.stderr || setup.stdout);

    const targetA = userId(firstUserNumber + 30);
    const targetB = userId(firstUserNumber + 31);
    const actionResults = await Promise.allSettled([
      runSql(
        `select public.record_explore_action('${userId(firstUserNumber)}', '${targetA}', 'pass', 'Africa/Johannesburg', 50, null);`,
      ),
      runSql(
        `select public.record_explore_action('${userId(firstUserNumber)}', '${targetB}', 'pass', 'Africa/Johannesburg', 50, null);`,
      ),
    ]);
    assert.ok(
      actionResults.every((result) => result.status === "fulfilled"),
      JSON.stringify(actionResults),
    );
    const concurrentActions = actionResults.map((result) => result.value);
    assert.equal(
      concurrentActions.filter((result) => result.code === 0).length,
      1,
      JSON.stringify(concurrentActions),
    );
    assert.equal(
      concurrentActions.filter(
        (result) => result.stderr.includes("P4290"),
      ).length,
      1,
      JSON.stringify(concurrentActions),
    );
    const actionCount = await runSql(
      `select count(*) from public.discovery_actions where user_id = '${userId(firstUserNumber)}' and source = 'explore' and created_at > clock_timestamp() - interval '60 seconds';`,
    );
    assert.equal(actionCount.stdout, "30");
    console.log(
      "PASS: concurrent Explore actions at the rolling cap produce one success and one P4290 rejection.",
    );

    const dailyFeed = await runSql(
      `select public.get_daily_five_feed('${userId(firstUserNumber)}', 'Africa/Johannesburg')->>'selected_count';`,
    );
    assert.equal(dailyFeed.code, 0, dailyFeed.stderr);
    async function runReplacementRace(
      planSlug,
      startingUsage,
      limit,
      requestBase,
      expectedRequestCount,
    ) {
      const planUpdate = await runSql(
        `update public.subscriptions set plan_id = (select id from public.plans where slug = '${planSlug}'), status = 'active', current_period_start = now() - interval '1 day', current_period_end = now() + interval '30 days' where user_id = '${userId(firstUserNumber)}';`,
      );
      assert.equal(planUpdate.code, 0, planUpdate.stderr);
      const usageSetup = await runSql(
        `insert into public.subscription_entitlement_usage (user_id, feature_key, period_start, used) values ('${userId(firstUserNumber)}', 'daily5.replacements_per_day', (clock_timestamp() at time zone 'Africa/Johannesburg')::date, ${startingUsage}) on conflict (user_id, feature_key, period_start) do update set used = excluded.used;`,
      );
      assert.equal(usageSetup.code, 0, usageSetup.stderr);
      const recommendations = await runSql(
        `select recommendation.id from public.daily_recommendations as recommendation join public.daily_recommendation_sets as recommendation_set on recommendation_set.id = recommendation.set_id where recommendation.user_id = '${userId(firstUserNumber)}' and recommendation.status = 'pending' and recommendation_set.expires_at > clock_timestamp() order by recommendation.position limit 2;`,
      );
      assert.equal(recommendations.code, 0, recommendations.stderr);
      const recommendationIds = recommendations.stdout.split("\n");
      assert.equal(recommendationIds.length, 2, "Two pending Daily 5 profiles are required.");
      assert.notEqual(recommendationIds[0], recommendationIds[1]);

      const requestA =
        `80000000-0000-4000-8000-${String(requestBase).padStart(12, "0")}`;
      const requestB =
        `80000000-0000-4000-8000-${String(requestBase + 1).padStart(12, "0")}`;
      const replacementResults = await Promise.allSettled([
        runSql(
          `select public.replace_daily_five_recommendation('${userId(firstUserNumber)}', '${recommendationIds[0]}', '${requestA}');`,
        ),
        runSql(
          `select public.replace_daily_five_recommendation('${userId(firstUserNumber)}', '${recommendationIds[1]}', '${requestB}');`,
        ),
      ]);
      assert.ok(
        replacementResults.every((result) => result.status === "fulfilled"),
        JSON.stringify(replacementResults),
      );
      const concurrentReplacements = replacementResults.map(
        (result) => result.value,
      );
      assert.equal(
        concurrentReplacements.filter((result) => result.code === 0).length,
        1,
        JSON.stringify(concurrentReplacements),
      );
      assert.equal(
        concurrentReplacements.filter(
          (result) =>
            result.code !== 0 && result.stderr.includes("P0001"),
        ).length,
        1,
        JSON.stringify(concurrentReplacements),
      );
      const replacementUsage = await runSql(
        `select used from public.subscription_entitlement_usage where user_id = '${userId(firstUserNumber)}' and feature_key = 'daily5.replacements_per_day' and period_start = (clock_timestamp() at time zone 'Africa/Johannesburg')::date;`,
      );
      assert.equal(replacementUsage.stdout, String(limit));
      const requestsAfterRace = await runSql(
        `select count(*) from public.daily_five_replacement_requests where user_id = '${userId(firstUserNumber)}';`,
      );
      assert.equal(requestsAfterRace.stdout, String(expectedRequestCount));
    }

    await runReplacementRace("premium_monthly", 9, 10, 9201, 1);
    console.log(
      "PASS: concurrent Premium replacements at 9 credits for different profiles allow exactly one success.",
    );

    await runReplacementRace("elite_monthly", 19, 20, 9301, 2);
    console.log(
      "PASS: concurrent Elite replacements at 19 credits for different profiles allow exactly one success.",
    );
  } finally {
    if (cleanupRequired) {
      const cleanup = await runSql(fixtureCleanupSql(), true);
      assert.equal(cleanup.code, 0, cleanup.stderr || cleanup.stdout);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = signalExitCode || 1;
});
