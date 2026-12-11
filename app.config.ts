import type { ConfigContext, ExpoConfig } from "expo/config";
import { resolveSupabaseEnvironment } from "./src/lib/supabaseEnvironment";

export default ({ config }: ConfigContext): ExpoConfig => {
  const supabase = resolveSupabaseEnvironment(
    process.env.VEYRA_ENVIRONMENT,
    process.env,
  );

  return {
    ...config,
    name: config.name ?? "VEYRA",
    slug: config.slug ?? "veyra",
    extra: {
      ...config.extra,
      veyraSupabase: supabase,
    },
  };
};
