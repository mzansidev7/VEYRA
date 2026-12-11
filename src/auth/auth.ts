import type { User } from "@supabase/supabase-js";
import {
  supabaseAuth,
  supabaseClient,
  supabaseEnvironment,
} from "../lib/supabaseClient";

export type AuthUser = User;
export type AuthFormMode = "sign-in" | "sign-up";
export type EmailSignupResult = "confirmation-required" | void;

export const localStaffSignupEnabled =
  __DEV__ && supabaseEnvironment === "local";

function requireAuth() {
  if (!supabaseAuth) {
    throw new Error(
      "Supabase Auth is not configured. Set the public Supabase URL and anon key in the client environment.",
    );
  }
  return supabaseAuth;
}

export async function createEmailAccount(
  email: string,
  password: string,
  birthday: string,
): Promise<EmailSignupResult> {
  const { data, error } = await requireAuth().signUp({
    email: email.trim(),
    password,
    options: { data: { birthday } },
  });
  if (error) throw error;
  if (!data.session) return "confirmation-required";
}

export async function createLocalTestStaffAccount(
  email: string,
  password: string,
  fullName: string,
): Promise<AuthUser> {
  if (!localStaffSignupEnabled) {
    throw new Error("Local staff test signup is not available in this build.");
  }
  if (!supabaseClient) {
    throw new Error(
      "Supabase is not configured. Set the public Supabase URL and anon key in the client environment.",
    );
  }
  const cleanName = fullName.trim();
  if (cleanName.length < 1 || cleanName.length > 120) {
    throw new Error("Enter a name of 1 to 120 characters.");
  }

  const auth = requireAuth();
  const { data, error } = await auth.signUp({
    email: email.trim(),
    password,
    options: { data: { full_name: cleanName } },
  });
  if (error) throw error;
  if (!data.user || !data.session) {
    throw new Error(
      "Local staff test signup requires local email confirmation to be disabled.",
    );
  }

  const { error: bootstrapError } = await supabaseClient.rpc(
    "bootstrap_first_local_staff_admin",
  );
  if (bootstrapError) {
    throw new Error(
      `Local staff test access could not be created: ${bootstrapError.message}`,
    );
  }
  return data.user;
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<void> {
  const { error } = await requireAuth().signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
}

export async function signInWithGoogleIdToken(idToken: string): Promise<void> {
  const { error } = await requireAuth().signInWithIdToken({
    provider: "google",
    token: idToken,
  });
  if (error) throw error;
}

export async function signInWithAppleToken(
  identityToken: string,
  rawNonce: string,
): Promise<void> {
  const { error } = await requireAuth().signInWithIdToken({
    provider: "apple",
    token: identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await requireAuth().resetPasswordForEmail(email.trim());
  if (error) throw error;
}

export async function resendSignupConfirmation(email: string): Promise<void> {
  const { error } = await requireAuth().resend({
    type: "signup",
    email: email.trim(),
  });
  if (error) throw error;
}

export async function signOutFromAuth(): Promise<void> {
  const { error } = await requireAuth().signOut();
  if (error) throw error;
}
