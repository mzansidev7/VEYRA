import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import Constants from "expo-constants";
import { validateSupabaseEnvironment } from "./supabaseEnvironment";

const configuredSupabase = Constants.expoConfig?.extra?.veyraSupabase as
  | {
      environment?: unknown;
      url?: unknown;
      anonKey?: unknown;
    }
  | undefined;

if (!configuredSupabase) {
  throw new Error(
    "VEYRA Supabase configuration is missing. Start or build the app with an explicit local, testing, or production environment.",
  );
}

const resolvedSupabase = validateSupabaseEnvironment(
  configuredSupabase.environment,
  configuredSupabase.url,
  configuredSupabase.anonKey,
);

export const supabaseEnvironment = resolvedSupabase.environment;
export const supabaseProjectRef = resolvedSupabase.projectRef;
export const supabaseEnvironmentInfo = {
  environment: supabaseEnvironment,
  projectRef: supabaseProjectRef,
};
export const supabaseUrl = resolvedSupabase.url;
export const supabaseAnonKey = resolvedSupabase.anonKey;

export const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: false,
    persistSession: true,
    storage: AsyncStorage,
  },
});

export const supabaseAuth = supabaseClient.auth;
