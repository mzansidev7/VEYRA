import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Activity,
  BadgeCheck,
  Bell,
  ChartNoAxesCombined,
  CircleDollarSign,
  Flag,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react-native";
import {
  getStaffDashboardMetrics,
  type StaffDashboardDateRange,
} from "../../data/staffDashboard";
import { getMyStaffAccess } from "../../data/staffSystem";
import type { StaffDashboardMetrics } from "../../data/staffDashboardParser";
import { StaffMembersScreen } from "./StaffMembersScreen";
import { StaffSafetyScreen } from "./StaffSafetyScreen";
import { StaffSupportScreen } from "./StaffSupportScreen";
import { StaffActivityScreen } from "./StaffActivityScreen";
import { StaffSubscriptionsScreen } from "./StaffSubscriptionsScreen";
import { StaffVerificationScreen } from "./StaffVerificationScreen";
import { StaffCommunicationsScreen } from "./StaffCommunicationsScreen";
import { StaffAnalyticsScreen } from "./StaffAnalyticsScreen";
import { StaffAdministrationScreen } from "./StaffAdministrationScreen";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PRESETS = [7, 30, 90] as const;

type StaffSection =
  | "overview"
  | "members"
  | "safety"
  | "support"
  | "activity"
  | "subscriptions"
  | "verification"
  | "communications"
  | "analytics"
  | "system";

const STAFF_MENU_ITEMS: {
  label: string;
  icon: LucideIcon;
  section: StaffSection | null;
}[] = [
  { label: "Overview", icon: LayoutDashboard, section: "overview" },
  { label: "All Members", icon: Users, section: "members" },
  { label: "Safety", icon: ShieldCheck, section: "safety" },
  { label: "Support", icon: MessageCircle, section: "support" },
  { label: "Dating Activity", icon: Heart, section: "activity" },
  { label: "Subscriptions", icon: CircleDollarSign, section: "subscriptions" },
  { label: "Verification", icon: BadgeCheck, section: "verification" },
  { label: "Communications", icon: Bell, section: "communications" },
  { label: "Analytics", icon: ChartNoAxesCombined, section: "analytics" },
  { label: "System", icon: Settings, section: "system" },
];

function getSouthAfricaDate(): string {
  const parts = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) =>
    parts.find((value) => value.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) {
    throw new Error("Unable to determine today’s date in South Africa.");
  }
  return `${year}-${month}-${day}`;
}

function makeRange(days: number): StaffDashboardDateRange {
  const to = getSouthAfricaDate();
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: from.toISOString().slice(0, 10), to };
}

function formatNumber(value: number | null): string {
  return value === null ? "Restricted" : value.toLocaleString("en-ZA");
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "The overview could not be loaded. Please try again.";
}

function getActivityIcon(kind: StaffDashboardMetrics["recent_activity"][number]["kind"]): LucideIcon {
  if (kind === "registration") return UserPlus;
  if (kind === "report") return Flag;
  if (kind === "support") return MessageCircle;
  if (kind === "verification") return ShieldAlert;
  return Activity;
}

function MetricCard({
  label,
  value,
  description,
  icon: Icon,
}: {
  label: string;
  value: number | null;
  description: string;
  icon: LucideIcon;
}) {
  const restricted = value === null;
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Icon color={COLORS.accent} size={18} strokeWidth={2} />
      </View>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, restricted && styles.restrictedValue]}>
        {formatNumber(value)}
      </Text>
      <Text style={styles.metricDescription}>
        {restricted ? "Requires additional staff permission." : description}
      </Text>
    </View>
  );
}

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export function StaffWorkspaceScreen({
  accessUnavailable,
  onSignOut,
}: {
  accessUnavailable: boolean;
  onSignOut: () => void;
}) {
  const [dateRange, setDateRange] = useState(() => makeRange(30));
  const [selectedDays, setSelectedDays] = useState<number>(30);
  const [refreshKey, setRefreshKey] = useState(0);
  const [metrics, setMetrics] = useState<StaffDashboardMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [section, setSection] = useState<StaffSection>("overview");
  const [canViewMembers, setCanViewMembers] = useState(false);
  const [canViewSafety, setCanViewSafety] = useState(false);
  const [canViewSupport, setCanViewSupport] = useState(false);
  const [canViewDatingActivity, setCanViewDatingActivity] = useState(false);
  const [canViewActivityRecords, setCanViewActivityRecords] = useState(false);
  const [canViewSubscriptions, setCanViewSubscriptions] = useState(false);
  const [canManageSubscriptions, setCanManageSubscriptions] = useState(false);
  const [canViewVerification, setCanViewVerification] = useState(false);
  const [canManageVerification, setCanManageVerification] = useState(false);
  const [canViewVerificationEvidence, setCanViewVerificationEvidence] =
    useState(false);
  const [sectionPermissions, setSectionPermissions] =
    useState<ReadonlySet<string>>(new Set());
  const [canViewAuditLogs, setCanViewAuditLogs] = useState(false);
  const [canManageSystem, setCanManageSystem] = useState(false);
  const [canManageStaff, setCanManageStaff] = useState(false);
  const [canManageRoles, setCanManageRoles] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [permissionRetryKey, setPermissionRetryKey] = useState(0);

  useEffect(() => {
    if (accessUnavailable) return;

    let active = true;
    setLoading(true);
    setError(null);
    void getStaffDashboardMetrics(dateRange)
      .then((result) => {
        if (active) setMetrics(result);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [accessUnavailable, dateRange, refreshKey]);

  useEffect(() => {
    if (accessUnavailable) return;

    let active = true;
    setCanViewMembers(false);
    setCanViewSafety(false);
    setCanViewSupport(false);
    setCanViewDatingActivity(false);
    setCanViewActivityRecords(false);
    setCanViewSubscriptions(false);
    setCanManageSubscriptions(false);
    setCanViewVerification(false);
    setCanManageVerification(false);
    setCanViewVerificationEvidence(false);
    setSectionPermissions(new Set());
    setCanViewAuditLogs(false);
    setCanManageSystem(false);
    setCanManageStaff(false);
    setCanManageRoles(false);
    setPermissionError(null);
    void getMyStaffAccess()
      .then(({ permissions }) => {
        if (active) {
          const granted = new Set(permissions);
          setCanViewMembers(granted.has("users.view"));
          setCanViewSafety(granted.has("moderation.view"));
          setCanViewSupport(granted.has("support.view"));
          setCanViewDatingActivity(granted.has("analytics.view"));
          setCanViewActivityRecords(granted.has("users.view"));
          setCanViewSubscriptions(granted.has("subscriptions.view"));
          setCanManageSubscriptions(granted.has("subscriptions.manage"));
          setCanViewVerification(granted.has("verification.view"));
          setCanManageVerification(granted.has("verification.manage"));
          setCanViewVerificationEvidence(granted.has("verification.view_evidence"));
          setSectionPermissions(granted);
          setCanViewAuditLogs(granted.has("audit_logs.view"));
          setCanManageSystem(granted.has("system.manage"));
          setCanManageStaff(granted.has("staff.manage"));
          setCanManageRoles(granted.has("roles.manage"));
        }
      })
      .catch((permissionLoadError: unknown) => {
        if (active) {
          setPermissionError(getErrorMessage(permissionLoadError));
        }
      });

    return () => {
      active = false;
    };
  }, [accessUnavailable, permissionRetryKey]);

  if (accessUnavailable) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.restrictedContainer}>
          <Text style={styles.wordmark}>VEYRA</Text>
          <Text style={styles.pageTitle}>Staff access unavailable</Text>
          <Text style={styles.bodyText}>
            This account does not currently have active staff access. Contact
            an administrator if you believe this is a mistake.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onSignOut}
            style={styles.signOutButton}
          >
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const canViewCommunications = [
    "notifications.view",
    "notifications.create",
    "notifications.send",
    "notifications.schedule",
    "notifications.manage_templates",
    "notifications.view_reports",
  ].some((permission) =>
    sectionPermissions.has(permission),
  );
  const canViewAnalytics = sectionPermissions.has("analytics.view");
  const canViewSystem = true;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.workspace}>
        {section === "overview" ? (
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
          <View style={styles.topBar}>
            <View style={styles.brand}>
              <Heart color={COLORS.accent} fill={COLORS.accent} size={18} />
              <Text style={styles.wordmark}>VEYRA</Text>
              <Text style={styles.staffLabel}>STAFF</Text>
            </View>
          </View>

          <Text style={styles.eyebrow}>OVERVIEW</Text>
          <Text style={styles.pageTitle}>A clearer view of VEYRA.</Text>
          <Text style={styles.bodyText}>
            Live platform aggregates from the existing VEYRA database.
          </Text>

          <View style={styles.periodPanel}>
            <View style={styles.periodHeading}>
              <Text style={styles.periodLabel}>ANALYTICS PERIOD</Text>
              {loading ? (
                <ActivityIndicator color={COLORS.accent} size="small" />
              ) : null}
            </View>
            <View style={styles.presetRow}>
              {PRESETS.map((days) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedDays === days }}
                  key={days}
                  onPress={() => {
                    setSelectedDays(days);
                    setDateRange(makeRange(days));
                  }}
                  style={[
                    styles.presetButton,
                    selectedDays === days && styles.presetButtonSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetText,
                      selectedDays === days && styles.presetTextSelected,
                    ]}
                  >
                    {days} days
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.periodDetail}>
              {dateRange.from} to {dateRange.to} · South African time
            </Text>
          </View>

          {error ? (
            <View accessibilityRole="alert" style={styles.errorCard}>
              <Text style={styles.errorTitle}>Overview could not be loaded</Text>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRefreshKey((key) => key + 1)}
                style={styles.retryButton}
              >
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}

          {!metrics && loading ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator color={COLORS.accent} size="large" />
              <Text style={styles.loadingText}>Loading live overview…</Text>
            </View>
          ) : null}

          {metrics ? (
            <>
              <View style={styles.updatedRow}>
                <Text style={styles.updatedText}>
                  Updated {formatTimestamp(metrics.generated_at)}
                </Text>
                <Text style={styles.updatedText}>Aggregated data only</Text>
              </View>

              <SectionHeading
                title="Platform at a glance"
                subtitle="Member accounts only; support and staff accounts are excluded."
              />
              <View style={styles.metricGrid}>
                <MetricCard
                  description="Non-staff registered accounts."
                  icon={Users}
                  label="All Members"
                  value={metrics.overview.total_members}
                />
                <MetricCard
                  description="Registrations since midnight."
                  icon={UserPlus}
                  label="New today"
                  value={metrics.overview.registrations_today}
                />
                <MetricCard
                  description="Accounts not currently suspended."
                  icon={Activity}
                  label="Active accounts"
                  value={metrics.overview.active_accounts}
                />
                <MetricCard
                  description="Distinct members active today."
                  icon={Activity}
                  label="Daily active members"
                  value={metrics.member_activity.daily_active_members}
                />
                <MetricCard
                  description="Reports awaiting review."
                  icon={Flag}
                  label="Pending reports"
                  value={metrics.moderation.pending_reports}
                />
                <MetricCard
                  description="Tickets awaiting an agent."
                  icon={MessageCircle}
                  label="Open support tickets"
                  value={metrics.support.open_tickets}
                />
              </View>

              <SectionHeading
                title="Engagement"
                subtitle={`${selectedDays}-day activity totals.`}
              />
              <View style={styles.metricGrid}>
                <MetricCard
                  description="Like records created in this period."
                  icon={Heart}
                  label="Likes"
                  value={metrics.engagement.likes}
                />
                <MetricCard
                  description="Match records created in this period."
                  icon={Users}
                  label="Matches"
                  value={metrics.engagement.matches}
                />
                <MetricCard
                  description="Messages sent in this period."
                  icon={MessageCircle}
                  label="Messages"
                  value={metrics.engagement.messages}
                />
                <MetricCard
                  description="Video Discovery sessions created."
                  icon={Video}
                  label="Video sessions"
                  value={metrics.engagement.video_discovery_sessions}
                />
              </View>

              <SectionHeading title="Recent platform activity" />
              <View style={styles.activityCard}>
                {metrics.recent_activity.length ? (
                  metrics.recent_activity.slice(0, 6).map((event, index) => {
                    const Icon = getActivityIcon(event.kind);
                    return (
                      <View
                        key={`${event.kind}-${event.occurred_at}-${index}`}
                        style={styles.activityRow}
                      >
                        <View style={styles.activityIcon}>
                          <Icon color={COLORS.muted} size={16} />
                        </View>
                        <Text style={styles.activityLabel} numberOfLines={2}>
                          {event.label}
                        </Text>
                        <Text style={styles.activityTime}>
                          {formatTimestamp(event.occurred_at)}
                        </Text>
                      </View>
                    );
                  })
                ) : (
                  <Text style={styles.emptyActivity}>
                    No recent platform activity to show.
                  </Text>
                )}
              </View>
            </>
          ) : null}
          </ScrollView>
        ) : section === "members" ? (
          <StaffMembersScreen onBack={() => setSection("overview")} />
        ) : section === "safety" ? (
          <StaffSafetyScreen onBack={() => setSection("overview")} />
        ) : section === "activity" ? (
          <StaffActivityScreen
            canViewRecords={canViewActivityRecords}
            onBack={() => setSection("overview")}
          />
        ) : section === "subscriptions" ? (
          <StaffSubscriptionsScreen
            canManage={canManageSubscriptions}
            onBack={() => setSection("overview")}
          />
        ) : section === "verification" ? (
          <StaffVerificationScreen
            canManage={canManageVerification}
            canViewEvidence={canViewVerificationEvidence}
            onBack={() => setSection("overview")}
          />
        ) : section === "communications" ? (
          <StaffCommunicationsScreen
            onBack={() => setSection("overview")}
            permissions={sectionPermissions}
          />
        ) : section === "analytics" ? (
          <StaffAnalyticsScreen
            onBack={() => setSection("overview")}
            permissions={sectionPermissions}
          />
        ) : section === "system" ? (
          <StaffAdministrationScreen
            canManageRoles={canManageRoles}
            canManageStaff={canManageStaff}
            canManageSystem={canManageSystem}
            canViewAudit={canViewAuditLogs}
            canOpenSupport={canViewSupport}
            onOpenSupport={() => setSection("support")}
            onBack={() => setSection("overview")}
          />
        ) : section === "support" ? (
          <StaffSupportScreen onBack={() => setSection("overview")} />
        ) : null}

        <Pressable
          accessibilityLabel={menuOpen ? "Close staff menu" : "Open staff menu"}
          accessibilityRole="button"
          onPress={() => setMenuOpen((isOpen) => !isOpen)}
          style={styles.menuButton}
        >
          <Menu color={COLORS.background} size={25} strokeWidth={2.5} />
        </Pressable>

        <Modal
          animationType="fade"
          onRequestClose={() => setMenuOpen(false)}
          transparent
          visible={menuOpen}
        >
          <View style={styles.menuOverlay}>
            <Pressable
              accessibilityLabel="Close staff menu"
              accessibilityRole="button"
              onPress={() => setMenuOpen(false)}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.menuPanel}>
              <View style={styles.menuHeader}>
                <View>
                  <Text style={styles.menuEyebrow}>VEYRA STAFF</Text>
                  <Text style={styles.menuTitle}>Workspace</Text>
                </View>
                <Pressable
                  accessibilityLabel="Close staff menu"
                  accessibilityRole="button"
                  onPress={() => setMenuOpen(false)}
                  style={styles.closeMenuButton}
                >
                  <X color={COLORS.muted} size={19} />
                </Pressable>
              </View>
              {permissionError ? (
                <View style={styles.menuPermissionError}>
                  <Text style={styles.menuPermissionErrorText}>
                    We couldn’t verify your section access.
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setPermissionRetryKey((key) => key + 1)
                    }
                  >
                    <Text style={styles.menuPermissionRetry}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}
              <ScrollView
                contentContainerStyle={styles.menuList}
                showsVerticalScrollIndicator={false}
              >
                {STAFF_MENU_ITEMS.filter(
                  ({ label }) =>
                    (label !== "All Members" || canViewMembers) &&
                    (label !== "Safety" || canViewSafety) &&
                    (label !== "Support" || canViewSupport) &&
                    (label !== "Dating Activity" || canViewDatingActivity) &&
                    (label !== "Subscriptions" || canViewSubscriptions) &&
                    (label !== "Verification" || canViewVerification) &&
                    (label !== "Communications" || canViewCommunications) &&
                    (label !== "Analytics" || canViewAnalytics) &&
                    (label !== "System" || canViewSystem),
                ).map(({ label, icon: Icon, section: targetSection }) => {
                  const available =
                    targetSection !== null &&
                    (targetSection !== "members" || canViewMembers) &&
                    (targetSection !== "safety" || canViewSafety) &&
                    (targetSection !== "support" || canViewSupport) &&
                    (targetSection !== "activity" || canViewDatingActivity) &&
                    (targetSection !== "subscriptions" || canViewSubscriptions) &&
                    (targetSection !== "verification" || canViewVerification) &&
                    (targetSection !== "communications" || canViewCommunications) &&
                    (targetSection !== "analytics" || canViewAnalytics) &&
                    (targetSection !== "system" || canViewSystem);
                  const current = section === targetSection;
                  return (
                    <Pressable
                      accessibilityLabel={
                        available ? label : `${label}, coming soon`
                      }
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: !available,
                        selected: current,
                      }}
                      disabled={!available}
                      key={label}
                      onPress={() => {
                        if (!targetSection) return;
                        setSection(targetSection);
                        setMenuOpen(false);
                      }}
                      style={[
                        styles.menuItem,
                        current && styles.menuItemCurrent,
                        !available && styles.menuItemUnavailable,
                      ]}
                    >
                      <Icon
                        color={current ? COLORS.accent : COLORS.muted}
                        size={18}
                      />
                      <Text
                        style={[
                          styles.menuItemLabel,
                          !available && styles.menuItemLabelUnavailable,
                        ]}
                      >
                        {label}
                      </Text>
                      <Text style={styles.menuItemStatus}>
                        {current ? "Current" : available ? "Open" : "Soon"}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={styles.menuFooter}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  style={styles.menuSignOut}
                >
                  <LogOut color={COLORS.alert} size={18} />
                  <Text style={styles.menuSignOutText}>Sign out</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    width: "100%",
    maxWidth: STAFF_LAYOUT.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: STAFF_LAYOUT.pagePadding,
    paddingTop: 16,
    paddingBottom: STAFF_LAYOUT.pageBottomPadding,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 28,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  wordmark: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 2.8,
  },
  staffLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.6,
    marginLeft: 2,
  },
  workspace: {
    flex: 1,
  },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 2,
  },
  pageTitle: {
    color: COLORS.text,
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.8,
    lineHeight: 34,
    marginTop: 8,
  },
  bodyText: {
    color: COLORS.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
  periodPanel: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    marginTop: 22,
    padding: 14,
  },
  periodHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  periodLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  presetRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  presetButton: {
    borderColor: COLORS.border,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  presetButtonSelected: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  presetText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  presetTextSelected: {
    color: COLORS.background,
  },
  periodDetail: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 11,
  },
  updatedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 15,
    marginBottom: 20,
  },
  updatedText: {
    color: COLORS.muted,
    fontSize: 10,
  },
  sectionHeading: {
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: "700",
  },
  sectionSubtitle: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 4,
  },
  metricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  metricCard: {
    flexGrow: 1,
    flexBasis: "46%",
    minWidth: 145,
    minHeight: 156,
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    marginBottom: 10,
    padding: 14,
  },
  metricIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: COLORS.cardRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  metricLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 12,
  },
  metricValue: {
    color: COLORS.text,
    fontSize: 23,
    fontWeight: "700",
    letterSpacing: -0.4,
    marginTop: 4,
  },
  restrictedValue: {
    color: COLORS.alert,
    fontSize: 15,
  },
  metricDescription: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 5,
  },
  activityCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: 17,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  activityRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    borderBottomColor: COLORS.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
    paddingVertical: 10,
  },
  activityIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: COLORS.cardRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  activityLabel: {
    color: COLORS.text,
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
  },
  activityTime: {
    color: COLORS.muted,
    fontSize: 9,
    textAlign: "right",
    maxWidth: 78,
  },
  emptyActivity: {
    color: COLORS.muted,
    fontSize: 12,
    paddingVertical: 22,
    textAlign: "center",
  },
  loadingCard: {
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderRadius: 18,
    marginTop: 22,
    padding: 28,
  },
  loadingText: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 12,
  },
  errorCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.alert,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 18,
    padding: 16,
  },
  errorTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "700",
  },
  errorText: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 7,
  },
  retryButton: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  retryText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: "700",
  },
  restrictedContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  signOutButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 14,
    marginTop: 22,
    minWidth: 140,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: "center",
  },
  signOutText: {
    color: COLORS.background,
    fontSize: 13,
    fontWeight: "700",
  },
  menuButton: {
    position: "absolute",
    right: 20,
    bottom: 20,
    width: 62,
    height: 62,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 31,
    backgroundColor: COLORS.accent,
    elevation: 7,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: "rgba(7, 8, 17, 0.72)",
  },
  menuPanel: {
    position: "absolute",
    right: 12,
    bottom: 92,
    width: 360,
    maxWidth: "94%",
    maxHeight: "82%",
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: 26,
    borderWidth: 1,
    overflow: "hidden",
  },
  menuHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  menuEyebrow: {
    color: COLORS.accent,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.8,
  },
  menuTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: "700",
    marginTop: 4,
  },
  closeMenuButton: {
    width: 42,
    height: 42,
    borderRadius: 11,
    backgroundColor: COLORS.cardRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  menuList: {
    padding: 10,
  },
  menuPermissionError: {
    backgroundColor: COLORS.cardRaised,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  menuPermissionErrorText: {
    color: COLORS.muted,
    flex: 1,
    fontSize: 10,
    lineHeight: 15,
  },
  menuPermissionRetry: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
  },
  menuItem: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    gap: 12,
    paddingHorizontal: 11,
    marginVertical: 2,
  },
  menuItemCurrent: {
    backgroundColor: COLORS.cardRaised,
  },
  menuItemUnavailable: {
    opacity: 0.68,
  },
  menuItemLabel: {
    color: COLORS.text,
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
  },
  menuItemLabelUnavailable: {
    color: COLORS.muted,
    fontWeight: "500",
  },
  menuItemStatus: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "600",
  },
  menuFooter: {
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    padding: 10,
  },
  menuSignOut: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    gap: 12,
    paddingHorizontal: 11,
  },
  menuSignOutText: {
    color: COLORS.alert,
    fontSize: 13,
    fontWeight: "700",
  },
});
