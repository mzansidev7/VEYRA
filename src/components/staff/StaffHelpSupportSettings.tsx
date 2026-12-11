import { useState } from "react";
import Constants from "expo-constants";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { supabaseClient } from "../../lib/supabaseClient";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

export function StaffHelpSupportSettings({
  canOpenSupport,
  onOpenSupport,
}: {
  canOpenSupport: boolean;
  onOpenSupport: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<string | null>(null);

  async function checkConnection() {
    setChecking(true);
    setConnectionStatus(null);
    try {
      if (!supabaseClient) throw new Error("Supabase is not configured.");
      const { error } = await supabaseClient.auth.getUser();
      if (error) throw error;
      setConnectionStatus("Supabase Auth is reachable.");
    } catch (error: unknown) {
      setConnectionStatus(
        `Supabase Auth connectivity check failed: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    } finally {
      setChecking(false);
    }
  }

  const appVersion =
    Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? "Unavailable";

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Help &amp; Support</Text>
      <Text style={styles.description}>
        Staff resources and ways to get help with the VEYRA workspace.
      </Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Staff documentation</Text>
        <Text style={styles.body}>
          Documentation link is not configured. Contact a system administrator
          for staff guides.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Internal support contacts</Text>
        <Text style={styles.body}>
          Internal support contacts are not configured. Contact a system
          administrator through your organization’s approved channel.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Report a technical issue</Text>
        {canOpenSupport ? (
          <>
            <Text style={styles.body}>
              Open the staff support inbox to review support tickets.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenSupport}
              style={styles.button}
            >
              <Text style={styles.buttonText}>Open staff support inbox</Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.body}>
            Staff support inbox access is not assigned to your account. Contact
            a system administrator to report a technical issue.
          </Text>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>System status</Text>
        <Text style={styles.caption}>
          This checks Supabase Auth connectivity only; it is not a full VEYRA
          service health report.
        </Text>
        {connectionStatus ? (
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {connectionStatus}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={checking}
          onPress={() => void checkConnection()}
          style={[styles.button, checking && styles.disabled]}
        >
          <Text style={styles.buttonText}>
            {checking ? "Checking…" : "Check Supabase connectivity"}
          </Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>App version</Text>
        <Text selectable style={styles.body}>VEYRA {appVersion}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: 12,
    padding: 14,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  title: { color: COLORS.text, fontSize: 15, fontWeight: "800" },
  description: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  section: {
    gap: 7,
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.cardRaised,
  },
  sectionTitle: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  body: { color: COLORS.text, fontSize: 11, lineHeight: 17 },
  caption: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  button: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
  },
  buttonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
  disabled: { opacity: 0.45 },
});
