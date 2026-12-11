export type SupabaseEnvironment = "local" | "testing" | "production";

export type SupabaseEnvironmentConfig = {
  environment: SupabaseEnvironment;
  projectRef: string | null;
  url: string;
  anonKey: string;
};

export function resolveSupabaseEnvironment(
  environmentValue: string | undefined,
  variables: Record<string, string | undefined>,
): SupabaseEnvironmentConfig;

export function validateSupabaseEnvironment(
  environmentValue: unknown,
  urlValue: unknown,
  anonKeyValue: unknown,
): SupabaseEnvironmentConfig;
