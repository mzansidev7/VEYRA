export type SupabaseEnvironment = "development" | "production";

export type SupabaseEnvironmentConfig = {
  environment: SupabaseEnvironment;
  projectRef: string;
  url: string;
  anonKey: string;
};

export function validateSupabaseBuildEnvironment(
  environmentValue: string | undefined,
  buildProfile: string | undefined,
): void;

export function resolveSupabaseEnvironment(
  environmentValue: string | undefined,
  variables: Record<string, string | undefined>,
): SupabaseEnvironmentConfig;

export function validateSupabaseEnvironment(
  environmentValue: unknown,
  urlValue: unknown,
  anonKeyValue: unknown,
): SupabaseEnvironmentConfig;
