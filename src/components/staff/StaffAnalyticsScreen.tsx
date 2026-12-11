import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import {
  BarChart3,
  Clipboard as ClipboardIcon,
  RefreshCw,
} from "lucide-react-native";
import {
  auditStaffActivityExport,
  getStaffActivityDashboard,
} from "../../data/staffActivity";
import type {
  ActivityDashboard,
  ActivityRange,
} from "../../data/staffActivityParser";
import { getStaffDashboardMetrics } from "../../data/staffDashboard";
import type { StaffDashboardMetrics } from "../../data/staffDashboardParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PERIODS = [
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
] as const;

function getSouthAfricaDate(): string {
  const parts = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) {
    throw new Error("Unable to determine today’s date in South Africa.");
  }
  return `${year}-${month}-${day}`;
}

function makeRange(days: number): ActivityRange {
  const to = getSouthAfricaDate();
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: from.toISOString().slice(0, 10), to };
}

function formatNumber(value: number | null): string {
  return value === null ? "—" : new Intl.NumberFormat("en-ZA").format(value);
}

function formatRate(value: number | null): string {
  return value === null ? "—" : `${new Intl.NumberFormat("en-ZA", {
    maximumFractionDigits: 1,
  }).format(value)}%`;
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function makeCsv(data: ActivityDashboard): { csv: string; rowCount: number } {
  const headers = [
    "date",
    "likes_sent",
    "likes_received",
    "matches",
    "profile_visitor_records",
    "video_sessions",
    "active_members",
  ] as const;
  const rows = data.series.map((item) => [
    item.date,
    item.likesSent,
    item.likesReceived,
    item.matches,
    item.profileVisitorRecords,
    item.videoSessions,
    item.activeMembers,
  ]);
  return {
    csv: [
      headers.map(csvCell).join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\n"),
    rowCount: rows.length,
  };
}

function MetricCard({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <BarChart3 color={COLORS.accent} size={17} />
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

export function StaffAnalyticsScreen({
  permissions,
  onBack,
}: {
  permissions: ReadonlySet<string>;
  onBack: () => void;
}) {
  const canView = permissions.has("analytics.view");
  const canExport = permissions.has("activity.export");
  const [selectedDays, setSelectedDays] = useState(30);
  const [range, setRange] = useState(() => makeRange(30));
  const [dashboard, setDashboard] = useState<StaffDashboardMetrics | null>(null);
  const [activity, setActivity] = useState<ActivityDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!canView) {
      setLoading(false);
      setDashboard(null);
      setActivity(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([
      getStaffDashboardMetrics(range),
      getStaffActivityDashboard(range),
    ])
      .then(([dashboardResult, activityResult]) => {
        if (active) {
          setDashboard(dashboardResult);
          setActivity(activityResult);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setDashboard(null);
          setActivity(null);
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Analytics could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [canView, range, refreshKey]);

  const exportReport = async () => {
    if (!activity || !canExport || exporting) return;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const { csv, rowCount } = makeCsv(activity);
      await auditStaffActivityExport(range);
      await Clipboard.setStringAsync(csv);
      setNotice(`Audited CSV copied to clipboard (${formatNumber(rowCount)} daily rows).`);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "Analytics export could not be prepared.",
      );
    } finally {
      setExporting(false);
    }
  };

  const updatePeriod = (days: number) => {
    setSelectedDays(days);
    setRange(makeRange(days));
    setError(null);
    setNotice(null);
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹ Staff workspace</Text>
        </Pressable>
        <Text style={styles.eyebrow}>ANALYTICS & REPORTING</Text>
        <Text style={styles.title}>Platform analytics</Text>
        <Text style={styles.subtitle}>
          Aggregated member and dating activity from the existing VEYRA staff reports.
        </Text>

        <View style={styles.panel}>
          <Text style={styles.panelHeading}>REPORT PERIOD · SOUTH AFRICA TIME</Text>
          <View style={styles.periodRow}>
            {PERIODS.map((period) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedDays === period.days }}
                key={period.days}
                onPress={() => updatePeriod(period.days)}
                style={[
                  styles.periodButton,
                  selectedDays === period.days && styles.periodButtonSelected,
                ]}
              >
                <Text
                  style={[
                    styles.periodText,
                    selectedDays === period.days && styles.periodTextSelected,
                  ]}
                >
                  {period.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.rangeText}>{range.from} to {range.to}</Text>
          <View style={styles.actionRow}>
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.secondaryButton}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.accent} size="small" />
              ) : (
                <RefreshCw color={COLORS.accent} size={16} />
              )}
              <Text style={styles.secondaryButtonText}>Refresh</Text>
            </Pressable>
            {canExport ? (
              <Pressable
                accessibilityRole="button"
                disabled={!activity || exporting}
                onPress={() => void exportReport()}
                style={[styles.secondaryButton, (!activity || exporting) && styles.disabled]}
              >
                {exporting ? (
                  <ActivityIndicator color={COLORS.accent} size="small" />
                ) : (
                  <ClipboardIcon color={COLORS.accent} size={16} />
                )}
                <Text style={styles.secondaryButtonText}>
                  {exporting ? "Preparing…" : "Copy CSV"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {!canView ? (
          <View style={styles.stateCard}>
            <Text style={styles.stateText}>
              Analytics viewing permission is required for these reports.
            </Text>
          </View>
        ) : null}
        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.stateText}>Loading analytics…</Text>
          </View>
        ) : null}
        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Analytics could not be loaded</Text>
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
        {notice ? (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {dashboard && activity ? (
          <>
            <View style={styles.updatedCard}>
              <Text style={styles.updatedText}>
                Updated {new Intl.DateTimeFormat("en-ZA", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Africa/Johannesburg",
                }).format(new Date(activity.generatedAt))}
              </Text>
              <Text style={styles.updatedText}>Aggregated data only · no member message content</Text>
            </View>

            <Text style={styles.sectionTitle}>Platform</Text>
            <View style={styles.metricGrid}>
              <MetricCard
                label="All Members"
                value={formatNumber(dashboard.overview.total_members)}
                note="Support and staff accounts are excluded."
              />
              <MetricCard label="New today" value={formatNumber(dashboard.overview.registrations_today)} />
              <MetricCard label="New this week" value={formatNumber(dashboard.overview.registrations_this_week)} />
              <MetricCard label="New this month" value={formatNumber(dashboard.overview.registrations_this_month)} />
              <MetricCard label="Active accounts" value={formatNumber(dashboard.overview.active_accounts)} />
              <MetricCard label="Verified members" value={formatNumber(dashboard.overview.verified_members)} />
              <MetricCard label="Daily active members" value={formatNumber(dashboard.member_activity.daily_active_members)} />
              <MetricCard label="Monthly active members" value={formatNumber(dashboard.member_activity.monthly_active_members)} />
            </View>

            <Text style={styles.sectionTitle}>Dating activity · selected period</Text>
            <View style={styles.metricGrid}>
              <MetricCard label="Likes sent" value={formatNumber(activity.current.likesSent)} />
              <MetricCard label="Likes received" value={formatNumber(activity.current.likesReceived)} />
              <MetricCard label="Matches" value={formatNumber(activity.current.matches)} />
              <MetricCard label="Active matches" value={formatNumber(activity.current.activeMatches)} />
              <MetricCard label="Active members" value={formatNumber(activity.current.activeMembers)} />
              <MetricCard label="Video sessions" value={formatNumber(activity.current.videoSessions)} />
              <MetricCard label="Video acceptance rate" value={formatRate(activity.current.videoAcceptanceRate)} />
              <MetricCard label="Video connection rate" value={formatRate(activity.current.videoConnectionRate)} />
              <MetricCard label="Profile visits" value={formatNumber(activity.lifetimeVisitors.recordedVisits)} note="Recorded lifetime visits" />
              <MetricCard label="Unique visitor profiles" value={formatNumber(activity.lifetimeVisitors.uniqueVisitorProfiles)} note="Recorded lifetime profiles" />
            </View>

            {activity.series.length ? (
              <View style={styles.panel}>
                <Text style={styles.panelHeading}>DAILY TREND</Text>
                {activity.series.slice(-14).reverse().map((row) => (
                  <View key={row.date} style={styles.dataRow}>
                    <Text style={styles.dataDate}>{row.date}</Text>
                    <Text style={styles.dataText}>
                      {formatNumber(row.likesSent)} likes · {formatNumber(row.matches)} matches ·{" "}
                      {formatNumber(row.videoSessions)} video sessions ·{" "}
                      {formatNumber(row.activeMembers)} active
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

          </>
        ) : null}
      </ScrollView>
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
    gap: 14,
  },
  backButton: { alignSelf: "flex-start", paddingVertical: 8, paddingRight: 12 },
  backText: { color: COLORS.accent, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 29, fontWeight: "800" },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  panel: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  panelHeading: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  periodRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  periodButton: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  periodButtonSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  periodText: { color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  periodTextSelected: { color: COLORS.background },
  rangeText: { color: COLORS.muted, fontSize: 11 },
  actionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  disabled: { opacity: 0.45 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metricCard: {
    flexGrow: 1,
    flexBasis: "46%",
    minWidth: 145,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 13,
    gap: 9,
  },
  metricLabel: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  metricValue: { color: COLORS.text, fontSize: 20, fontWeight: "800" },
  metricNote: { color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  stateCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    alignItems: "center",
    gap: 9,
  },
  stateText: { color: COLORS.muted, fontSize: 12, textAlign: "center" },
  errorCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.alert,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  errorTitle: { color: COLORS.text, fontSize: 14, fontWeight: "800" },
  errorText: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  retryButton: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.cardRaised,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  retryText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  noticeCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.success,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  noticeText: { color: COLORS.success, fontSize: 12, fontWeight: "600" },
  updatedCard: { backgroundColor: COLORS.card, borderRadius: 12, padding: 12, gap: 6 },
  updatedText: { color: COLORS.muted, fontSize: 11 },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: "800", marginTop: 2 },
  dataRow: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 9, gap: 3 },
  dataDate: { color: COLORS.accent, fontSize: 10, fontWeight: "800" },
  dataText: { color: COLORS.text, fontSize: 10, lineHeight: 15 },
});
