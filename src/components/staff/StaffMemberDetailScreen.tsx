import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ArrowLeft, ShieldAlert, Users } from "lucide-react-native";
import {
  applyStaffMemberAccountAction,
  getStaffMemberDetails,
} from "../../data/staffMembers";
import { hasMyStaffPermission } from "../../data/staffAccess";
import type { StaffMemberDetails } from "../../data/staffMembersParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

function formatDate(value: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Member details could not be loaded.";
}

function DetailValue({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailValue}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailText}>{value || "Not provided"}</Text>
    </View>
  );
}

export function StaffMemberDetailScreen({
  memberId,
  onBack,
}: {
  memberId: string;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<StaffMemberDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [canSuspend, setCanSuspend] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [accountAction, setAccountAction] = useState<
    "suspend" | "reinstate" | null
  >(null);
  const [reason, setReason] = useState("");
  const [savingAction, setSavingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getStaffMemberDetails(memberId));
    } catch (loadError: unknown) {
      setDetail(null);
      setError(getErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails, refreshKey]);

  useEffect(() => {
    let active = true;
    void hasMyStaffPermission("users.suspend")
      .then((permitted) => {
        if (active) setCanSuspend(permitted);
      })
      .catch((loadError: unknown) => {
        if (active) setPermissionError(getErrorMessage(loadError));
      });
    return () => {
      active = false;
    };
  }, []);

  const submitAccountAction = async () => {
    if (!accountAction || savingAction) return;
    setSavingAction(true);
    setActionError(null);
    try {
      await applyStaffMemberAccountAction({
        action: accountAction,
        memberId,
        reason,
      });
      setNotice(
        accountAction === "suspend"
          ? "Member account suspended."
          : "Member account reinstated.",
      );
      setAccountAction(null);
      setReason("");
      setRefreshKey((key) => key + 1);
    } catch (actionRequestError: unknown) {
      setActionError(getErrorMessage(actionRequestError));
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            colors={[COLORS.accent]}
            onRefresh={() => setRefreshKey((key) => key + 1)}
            refreshing={loading}
            tintColor={COLORS.accent}
          />
        }
      >
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={styles.backButton}
        >
          <ArrowLeft color={COLORS.muted} size={17} />
          <Text style={styles.backText}>Members</Text>
        </Pressable>

        {loading && !detail ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} size="large" />
            <Text style={styles.mutedText}>Loading member details…</Text>
          </View>
        ) : error ? (
          <View accessibilityRole="alert" style={styles.stateCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.secondaryButton}
            >
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        ) : detail ? (
          <>
            <Text style={styles.eyebrow}>MEMBER RECORD</Text>
            <View style={styles.titleRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {detail.member.displayName.trim().slice(0, 1).toLocaleUpperCase("en-ZA") ||
                    "V"}
                </Text>
              </View>
              <View style={styles.titleInfo}>
                <Text style={styles.title}>{detail.member.displayName}</Text>
                <Text style={styles.mutedText}>
                  {detail.member.accountStatus} · Joined{" "}
                  {formatDate(detail.member.createdAt)}
                </Text>
              </View>
            </View>

            {notice ? (
              <Text accessibilityRole="status" style={styles.notice}>
                {notice}
              </Text>
            ) : null}
            {permissionError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {permissionError} Account actions are unavailable.
              </Text>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Account</Text>
              <DetailValue label="Email" value={detail.member.email ?? "Not available"} />
              <DetailValue
                label="Last active"
                value={formatDate(detail.member.lastActiveAt)}
              />
              <DetailValue
                label="Location"
                value={
                  [detail.member.city, detail.member.province, detail.member.country]
                    .filter(Boolean)
                    .join(", ") || "Not provided"
                }
              />
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Profile</Text>
              <DetailValue label="Bio" value={detail.profile.bio ?? "Not provided"} />
              <DetailValue
                label="Interests"
                value={detail.profile.interests.join(", ") || "Not provided"}
              />
              <DetailValue
                label="Intentions"
                value={detail.profile.intentions.join(", ") || "Not provided"}
              />
            </View>

            <View style={styles.card}>
              <View style={styles.sectionHeading}>
                <Users color={COLORS.accent} size={17} />
                <Text style={styles.sectionTitle}>Dating activity</Text>
              </View>
              {Object.entries(detail.activity).map(([key, count]) => (
                <DetailValue
                  key={key}
                  label={key.replaceAll("_", " ")}
                  value={count.toLocaleString("en-ZA")}
                />
              ))}
            </View>

            {detail.verification ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Verification</Text>
                <DetailValue
                  label="Photo"
                  value={detail.verification.photoStatus}
                />
                <DetailValue
                  label="Identity"
                  value={detail.verification.identityStatus}
                />
              </View>
            ) : null}

            <View style={styles.card}>
              <View style={styles.sectionHeading}>
                <ShieldAlert color={COLORS.accent} size={17} />
                <Text style={styles.sectionTitle}>Safety</Text>
              </View>
              <DetailValue
                label="Blocks"
                value={detail.safety.blockCount.toLocaleString("en-ZA")}
              />
              {detail.safety.reports?.map((report) => (
                <View key={report.id} style={styles.report}>
                  <Text style={styles.reportTitle}>
                    {report.priority} · {report.status}
                  </Text>
                  <Text style={styles.reportReason}>{report.reason}</Text>
                  <Text style={styles.mutedText}>{formatDate(report.createdAt)}</Text>
                </View>
              ))}
              {detail.safety.reports === null ? (
                <Text style={styles.mutedText}>
                  Report details require moderation permission.
                </Text>
              ) : null}
            </View>

            {canSuspend ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setAccountAction(
                    detail.member.accountStatus === "suspended"
                      ? "reinstate"
                      : "suspend",
                  )
                }
                style={styles.dangerButton}
              >
                <Text style={styles.dangerButtonText}>
                  {detail.member.accountStatus === "suspended"
                    ? "Reinstate member"
                    : "Suspend member"}
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!savingAction) setAccountAction(null);
        }}
        transparent
        visible={accountAction !== null}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {accountAction === "suspend" ? "Suspend member?" : "Reinstate member?"}
            </Text>
            <Text style={styles.mutedText}>
              This action is recorded in the staff audit log. Provide a reason
              (10–1,000 characters) before confirming.
            </Text>
            <TextInput
              accessibilityLabel="Reason for account action"
              editable={!savingAction}
              maxLength={1000}
              multiline
              onChangeText={setReason}
              placeholder="Explain why this action is required"
              placeholderTextColor={COLORS.muted}
              style={styles.reasonInput}
              value={reason}
            />
            <Text style={styles.characterCount}>
              {reason.trim().length}/1000 characters · minimum 10
            </Text>
            {actionError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {actionError}
              </Text>
            ) : null}
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={savingAction}
                onPress={() => setAccountAction(null)}
                style={styles.cancelButton}
              >
                <Text style={styles.buttonText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={savingAction || reason.trim().length < 10}
                onPress={() => void submitAccountAction()}
                style={[
                  styles.dangerButton,
                  (savingAction || reason.trim().length < 10) && styles.disabled,
                ]}
              >
                {savingAction ? (
                  <ActivityIndicator color={COLORS.text} size="small" />
                ) : (
                  <Text style={styles.dangerButtonText}>
                    Confirm {accountAction}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: {
    width: "100%",
    maxWidth: STAFF_LAYOUT.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: STAFF_LAYOUT.pagePadding,
    paddingTop: 16,
    paddingBottom: STAFF_LAYOUT.pageBottomPadding,
  },
  backButton: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 24 },
  backText: { color: COLORS.muted, fontSize: 12, fontWeight: "600" },
  eyebrow: { color: COLORS.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1.8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  titleInfo: { flex: 1 },
  title: { color: COLORS.text, fontSize: 29, fontWeight: "700" },
  avatar: {
    width: 48, height: 48, borderRadius: 16, backgroundColor: COLORS.cardRaised,
    alignItems: "center", justifyContent: "center",
  },
  avatarText: { color: COLORS.accent, fontSize: 18, fontWeight: "700" },
  card: {
    backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1, gap: 12, marginTop: 12, padding: 16,
  },
  sectionHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: "700" },
  detailValue: { gap: 4 },
  detailLabel: { color: COLORS.muted, fontSize: 10, textTransform: "capitalize" },
  detailText: { color: COLORS.text, fontSize: 12, lineHeight: 18 },
  mutedText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  stateCard: {
    alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16,
    gap: 12, padding: 24,
  },
  errorText: { color: COLORS.alert, fontSize: 12, lineHeight: 18 },
  notice: { color: "#A6E5C0", fontSize: 12, marginBottom: 12 },
  secondaryButton: {
    backgroundColor: COLORS.accent, borderRadius: 10, paddingHorizontal: 14,
    paddingVertical: 9, minHeight: 44, alignItems: "center", justifyContent: "center",
  },
  buttonText: { color: COLORS.background, fontSize: 11, fontWeight: "700" },
  report: { borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, gap: 5, paddingTop: 10 },
  reportTitle: { color: COLORS.text, fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
  reportReason: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  dangerButton: {
    alignItems: "center", backgroundColor: "#713F50", borderRadius: 12,
    justifyContent: "center", marginTop: 18, minHeight: 44, paddingHorizontal: 14,
  },
  dangerButtonText: { color: "#FFE6EC", fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.45 },
  modalBackdrop: {
    flex: 1, alignItems: "center", backgroundColor: "rgba(10, 10, 20, 0.75)",
    justifyContent: "center", padding: 20,
  },
  modalCard: {
    width: "100%", maxWidth: 440, backgroundColor: COLORS.card,
    borderColor: COLORS.border, borderRadius: 18, borderWidth: 1, gap: 12, padding: 18,
  },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: "700" },
  reasonInput: {
    minHeight: 110, backgroundColor: COLORS.background, borderColor: COLORS.border,
    borderRadius: 12, borderWidth: 1, color: COLORS.text, fontSize: 12,
    padding: 12, textAlignVertical: "top",
  },
  characterCount: { color: COLORS.muted, fontSize: 10 },
  modalActions: { flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 4 },
  cancelButton: {
    alignItems: "center", backgroundColor: COLORS.cardRaised, borderRadius: 10,
    justifyContent: "center", minHeight: 44, paddingHorizontal: 14,
  },
});
