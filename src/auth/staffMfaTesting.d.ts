import type { SupabaseEnvironment } from "../lib/supabaseEnvironment";

export function isMfaTestingIssuer(
  accessToken: string,
  environment: SupabaseEnvironment | undefined,
): boolean;
