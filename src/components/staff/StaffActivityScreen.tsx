import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Eye,
  Heart,
  RefreshCw,
  Search,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react-native";
import { hasMyStaffPermission } from "../../data/staffAccess";
import {
  auditStaffActivityExport,
  getStaffActivityDashboard,
  getStaffActivityQueue,
} from "../../data/staffActivity";
import type {
  ActivityDashboard,
  ActivityDashboardSeries,
  ActivityKind,
  ActivityQueueRow,
  ActivityRange,
} from "../../data/staffActivityParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 25;
const DASHBOARD_PRESETS = [
  { value: "today", label: "Today", days: 1 },
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
  { value: "90d", label: "90 days", days: 90 },
] as const;
type DashboardPreset = (typeof DASHBOARD_PRESETS)[number]["value"] | "custom";
type TrendKey =
  | "likesSent"
  | "matches"
  | "profileVisitorRecords"
  | "videoSessions"
  | "activeMembers";
type RecordFilters = {
  view: string;
  search: string;
  from: string;
  to: string;
  sortBy: "newest" | "oldest" | "updated";
};

const RECORD_KINDS: { value: ActivityKind; label: string; icon: LucideIcon }[] = [
  { value: "likes", label: "Likes", icon: Heart },
  { value: "matches", label: "Matches", icon: Users },
  { value: "visitors", label: "Profile visitors", icon: Eye },
  { value: "video", label: "Video Discovery", icon: Video },
];

const RECORD_VIEWS: Record<ActivityKind, { value: string; label: string }[]> = {
  likes: [
    { value: "all", label: "All Likes" },
    { value: "recent", label: "Recent Likes" },
    { value: "pending", label: "Pending" },
    { value: "matched", label: "Matched" },
    { value: "passed", label: "Passed" },
  ],
  matches: [
    { value: "all", label: "All Matches" },
    { value: "recent", label: "Recent Matches" },
    { value: "active", label: "Active Matches" },
    { value: "unmatched", label: "Unmatched Matches" },
  ],
  visitors: [
    { value: "all", label: "All Visible Records" },
    { value: "recent", label: "Recent Visitors (7 days)" },
  ],
  video: [
    { value: "all", label: "All Sessions" },
    { value: "pending_acceptance", label: "Waiting for Acceptance" },
    { value: "accepted", label: "Accepted" },
    { value: "connected", label: "Connected" },
    { value: "completed", label: "Completed" },
    { value: "declined", label: "Declined" },
    { value: "not_connected", label: "Not Connected" },
    { value: "cancelled", label: "Cancelled" },
    { value: "expired", label: "Expired" },
  ],
};

const RECORD_INFO: Record<ActivityKind, { title: string; description: string }> = {
  likes: {
    title: "Likes",
    description: "Recorded like direction, status, and timestamp. Likes are read-only for staff.",
  },
  matches: {
    title: "Matches",
    description: "Match metadata and latest activity only. Conversation content is not shown.",
  },
  visitors: {
    title: "Profile visitors",
    description: "Only visitor records permitted by Incognito, visitor history, block, and hidden-profile settings.",
  },
  video: {
    title: "Video Discovery",
    description: "Session metadata only. Calls, audio, video streams, and credentials are never exposed.",
  },
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Dating activity could not be loaded. Please try again.";
}

function localDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function initialRange(days: number): ActivityRange {
  const to = localDate();
  return { from: shiftDate(to, -(days - 1)), to };
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-ZA");
}

function formatDate(value: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function shortId(value: string): string {
  return value.length > 14 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

function label(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "Not recorded";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

function comparePeriods(current: number, previous: number): string {
  const difference = current - previous;
  if (difference === 0) return `No change from previous period (${formatNumber(previous)}).`;
  const change = difference > 0 ? `+${formatNumber(difference)}` : formatNumber(difference);
  const percent = previous > 0
    ? ` (${Math.round((difference / previous) * 100)}%)`
    : " (no previous activity)";
  return `${change}${percent} vs previous equal-length period.`;
}

function MetricCard({
  icon: Icon,
  label: title,
  value,
  note,
  comparison,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  note: string;
  comparison?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricTop}>
        <View style={styles.metricIcon}><Icon color={COLORS.accent} size={17} /></View>
      </View>
      <Text style={styles.metricLabel}>{title}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricNote}>{note}</Text>
      {comparison ? <Text style={styles.metricComparison}>{comparison}</Text> : null}
    </View>
  );
}

function SectionTitle({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.sectionTitleWrap}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

function FilterChips<T extends string>({
  options,
  selected,
  onSelect,
}: {
  options: { label: string; value: T }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <ScrollView
      contentContainerStyle={styles.chipRow}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {options.map((option) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: selected === option.value }}
          key={option.value}
          onPress={() => onSelect(option.value)}
          style={[styles.chip, selected === option.value && styles.chipSelected]}
        >
          <Text style={[styles.chipText, selected === option.value && styles.chipTextSelected]}>
            {option.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function ErrorCard({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorTitle}>{title}</Text>
      <Text style={styles.errorText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

export function StaffActivityScreen({
  canViewRecords,
  onBack,
}: {
  canViewRecords: boolean;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<"overview" | "records">("overview");
  const [preset, setPreset] = useState<DashboardPreset>("30d");
  const [range, setRange] = useState<ActivityRange>(() => initialRange(30));
  const [fromDraft, setFromDraft] = useState(range.from);
  const [toDraft, setToDraft] = useState(range.to);
  const [dashboard, setDashboard] = useState<ActivityDashboard | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [exportPermission, setExportPermission] = useState(false);
  const [exportPermissionError, setExportPermissionError] = useState<string | null>(null);
  const [exportPermissionRetryKey, setExportPermissionRetryKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [recordKind, setRecordKind] = useState<ActivityKind>("likes");
  const [draftFilters, setDraftFilters] = useState<RecordFilters>({
    view: "all",
    search: "",
    from: "",
    to: "",
    sortBy: "newest",
  });
  const [appliedFilters, setAppliedFilters] = useState<RecordFilters>({
    view: "all",
    search: "",
    from: "",
    to: "",
    sortBy: "newest",
  });
  const [rows, setRows] = useState<ActivityQueueRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    let active = true;
    void hasMyStaffPermission("activity.export")
      .then((allowed) => {
        if (active) setExportPermission(allowed);
      })
      .catch((error: unknown) => {
        if (active) setExportPermissionError(getErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [exportPermissionRetryKey]);

  useEffect(() => {
    if (tab !== "overview") return;
    let active = true;
    setDashboardLoading(true);
    setDashboardError(null);
    void getStaffActivityDashboard(range)
      .then((result) => {
        if (active) setDashboard(result);
      })
      .catch((error: unknown) => {
        if (active) setDashboardError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setDashboardLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range, refreshKey, tab]);

  useEffect(() => {
    if (tab !== "records" || !canViewRecords) return;
    let active = true;
    setRecordsLoading(true);
    setRecordsError(null);
    void getStaffActivityQueue({
      kind: recordKind,
      view: appliedFilters.view,
      from: appliedFilters.from,
      to: appliedFilters.to,
      search: appliedFilters.search,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      sortBy: appliedFilters.sortBy,
    })
      .then((result) => {
        if (!active) return;
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setRecordsError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setRecordsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appliedFilters, canViewRecords, page, recordKind, refreshKey, tab]);

  function choosePreset(value: DashboardPreset) {
    setPreset(value);
    if (value === "custom") return;
    const days = DASHBOARD_PRESETS.find((item) => item.value === value)?.days;
    if (days) {
      const next = initialRange(days);
      setRange(next);
      setFromDraft(next.from);
      setToDraft(next.to);
    }
  }

  function applyCustomRange() {
    if (!isValidDate(fromDraft) || !isValidDate(toDraft)) {
      setDashboardError("Enter valid dates in YYYY-MM-DD format.");
      return;
    }
    if (fromDraft > toDraft || toDraft > localDate()) {
      setDashboardError("Choose a valid date range ending today or earlier.");
      return;
    }
    const days = Math.round(
      (new Date(`${toDraft}T00:00:00Z`).getTime() -
        new Date(`${fromDraft}T00:00:00Z`).getTime()) /
        86_400_000,
    ) + 1;
    if (days > 365) {
      setDashboardError("The maximum activity report range is 365 days.");
      return;
    }
    setPreset("custom");
    setRange({ from: fromDraft, to: toDraft });
  }

  function updateRecordFilters(update: Partial<RecordFilters>) {
    setDraftFilters((current) => ({ ...current, ...update }));
  }

  function applyRecordFilters() {
    const from = draftFilters.from.trim();
    const to = draftFilters.to.trim();
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      setRecordsError("Enter valid dates in YYYY-MM-DD format.");
      return;
    }
    if ((from && from > localDate()) || (to && to > localDate())) {
      setRecordsError("Choose dates ending today or earlier.");
      return;
    }
    if (from && to && from > to) {
      setRecordsError("The start date must be on or before the end date.");
      return;
    }
    setRecordsError(null);
    setPage(0);
    setAppliedFilters({ ...draftFilters, from, to, search: draftFilters.search.trim() });
  }

  function selectRecordView(view: string) {
    setDraftFilters((current) => ({ ...current, view }));
    setAppliedFilters((current) => ({ ...current, view }));
    setPage(0);
  }

  function selectRecordKind(kind: ActivityKind) {
    setRecordKind(kind);
    setPage(0);
    setDraftFilters({
      view: "all",
      search: "",
      from: "",
      to: "",
      sortBy: "newest",
    });
    setAppliedFilters({
      view: "all",
      search: "",
      from: "",
      to: "",
      sortBy: "newest",
    });
  }

  function resetRecordFilters() {
    const next: RecordFilters = {
      view: "all",
      search: "",
      from: "",
      to: "",
      sortBy: "newest",
    };
    setDraftFilters(next);
    setAppliedFilters(next);
    setPage(0);
    setRecordsError(null);
  }

  async function exportCsv() {
    if (!dashboard || !exportPermission || exporting || dashboardLoading) return;
    setExporting(true);
    setExportError(null);
    try {
      await auditStaffActivityExport(range);
      const header = [
        "Date",
        "Likes created",
        "Matches created",
        "Visitor records updated",
        "Video sessions created",
        "Daily active members",
      ];
      const rows = dashboard.series.map((point) => [
        point.date,
        point.likesSent,
        point.matches,
        point.profileVisitorRecords,
        point.videoSessions,
        point.activeMembers,
      ]);
      const csv = [header, ...rows]
        .map((row) => row.map(csvCell).join(","))
        .join("\r\n");
      const fileName = `veyra-activity-${range.from}-to-${range.to}.csv`;
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(
          new Blob([csv], { type: "text/csv;charset=utf-8" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: fileName, message: csv });
      }
    } catch (error) {
      setExportError(getErrorMessage(error));
    } finally {
      setExporting(false);
    }
  }

  function refresh() {
    setRefreshKey((key) => key + 1);
    setExportPermissionRetryKey((key) => key + 1);
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            colors={[COLORS.accent]}
            onRefresh={refresh}
            refreshing={dashboardLoading || recordsLoading}
            tintColor={COLORS.accent}
          />
        }
      >
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <ArrowLeft color={COLORS.muted} size={18} />
            <Text style={styles.backText}>Staff workspace</Text>
          </Pressable>
          <View style={styles.headingRow}>
            <View style={styles.headingCopy}>
              <Text style={styles.eyebrow}>ENGAGEMENT</Text>
              <Text style={styles.pageTitle}>Dating Activity</Text>
              <Text style={styles.introText}>
                Aggregate engagement trends and privacy-filtered activity records.
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Refresh dating activity"
              accessibilityRole="button"
              onPress={refresh}
              style={styles.refreshButton}
            >
              <RefreshCw color={COLORS.accent} size={17} />
            </Pressable>
          </View>
          <View style={styles.tabs}>
            {(["overview", "records"] as const).map((value) => {
              const selected = tab === value;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={value}
                  onPress={() => setTab(value)}
                  style={[styles.tab, selected && styles.tabSelected]}
                >
                  {value === "overview" ? (
                    <BarChart3 color={selected ? COLORS.background : COLORS.muted} size={15} />
                  ) : (
                    <Activity color={selected ? COLORS.background : COLORS.muted} size={15} />
                  )}
                  <Text style={[styles.tabText, selected && styles.tabTextSelected]}>
                    {value === "overview" ? "Overview" : "Records"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {tab === "overview" ? (
          <ActivityOverview
            dashboard={dashboard}
            dashboardError={dashboardError}
            dashboardLoading={dashboardLoading}
            exportError={exportError ?? exportPermissionError}
            exporting={exporting}
            exportPermission={exportPermission}
            from={fromDraft}
            onApplyCustomRange={applyCustomRange}
            onExport={() => void exportCsv()}
            onFromChange={setFromDraft}
            onPreset={choosePreset}
            onRetry={refresh}
            onToChange={setToDraft}
            preset={preset}
            range={range}
            to={toDraft}
          />
        ) : canViewRecords ? (
          <ActivityRecords
            draftFilters={draftFilters}
            error={recordsError}
            kind={recordKind}
            loading={recordsLoading}
            onApply={applyRecordFilters}
            onChangeFilters={updateRecordFilters}
            onKindChange={selectRecordKind}
            onPageChange={setPage}
            onReset={resetRecordFilters}
            onRetry={refresh}
            onViewChange={selectRecordView}
            page={page}
            pageCount={pageCount}
            rows={rows}
            total={total}
          />
        ) : (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Activity records are restricted</Text>
            <Text style={styles.bodyText}>
              Your staff role can view aggregated activity but does not have permission to view member records.
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function ActivityOverview({
  dashboard,
  dashboardError,
  dashboardLoading,
  exportError,
  exporting,
  exportPermission,
  from,
  onApplyCustomRange,
  onExport,
  onFromChange,
  onPreset,
  onRetry,
  onToChange,
  preset,
  range,
  to,
}: {
  dashboard: ActivityDashboard | null;
  dashboardError: string | null;
  dashboardLoading: boolean;
  exportError: string | null;
  exporting: boolean;
  exportPermission: boolean;
  from: string;
  onApplyCustomRange: () => void;
  onExport: () => void;
  onFromChange: (value: string) => void;
  onPreset: (value: DashboardPreset) => void;
  onRetry: () => void;
  onToChange: (value: string) => void;
  preset: DashboardPreset;
  range: ActivityRange;
  to: string;
}) {
  return (
    <View>
      {exportPermission ? (
        <Pressable
          accessibilityRole="button"
          disabled={!dashboard || dashboardLoading || exporting}
          onPress={onExport}
          style={[
            styles.exportButton,
            (!dashboard || dashboardLoading || exporting) && styles.disabled,
          ]}
        >
          {exporting ? (
            <ActivityIndicator color={COLORS.text} size="small" />
          ) : (
            <Download color={COLORS.text} size={16} />
          )}
          <Text style={styles.exportButtonText}>
            {exporting ? "Preparing export…" : "Export aggregate CSV"}
          </Text>
        </Pressable>
      ) : null}
      {exportError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>{exportError}</Text>
      ) : null}

      <View style={styles.panel}>
        <View style={styles.panelHeading}>
          <Text style={styles.panelLabel}>REPORTING PERIOD</Text>
          {dashboardLoading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
        </View>
        <FilterChips
          options={[
            ...DASHBOARD_PRESETS.map(({ value, label: title }) => ({
              value,
              label: title,
            })),
            { value: "custom" as const, label: "Custom" },
          ]}
          selected={preset}
          onSelect={onPreset}
        />
        <View style={styles.dateFields}>
          <View style={styles.dateField}>
            <Text style={styles.fieldLabel}>From (YYYY-MM-DD)</Text>
            <TextInput
              autoCapitalize="none"
              onChangeText={(value) => {
                onFromChange(value);
                onPreset("custom");
              }}
              placeholder="2026-01-01"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={from}
            />
          </View>
          <View style={styles.dateField}>
            <Text style={styles.fieldLabel}>To (YYYY-MM-DD)</Text>
            <TextInput
              autoCapitalize="none"
              onChangeText={(value) => {
                onToChange(value);
                onPreset("custom");
              }}
              placeholder="2026-01-31"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={to}
            />
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={onApplyCustomRange} style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>Apply custom range</Text>
        </Pressable>
        <Text style={styles.helperText}>
          {range.from} to {range.to} · South African time · Maximum 365 days
        </Text>
      </View>

      {dashboardError ? (
        <ErrorCard
          message={dashboardError}
          onRetry={onRetry}
          title="Dating activity could not be loaded"
        />
      ) : null}
      {!dashboard && dashboardLoading ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.loadingText}>Loading activity…</Text>
        </View>
      ) : null}
      {dashboard ? (
        <>
          <View style={styles.updatedRow}>
            <Text style={styles.helperText}>Updated {formatDate(dashboard.generatedAt)}</Text>
            <Text style={styles.helperText}>Aggregate records only</Text>
          </View>
          <View style={styles.metricGrid}>
            <MetricCard
              comparison={comparePeriods(dashboard.current.likesSent, dashboard.previous.likesSent)}
              icon={Heart}
              label="Likes sent"
              note="Like records created in selected period."
              value={formatNumber(dashboard.current.likesSent)}
            />
            <MetricCard
              comparison={comparePeriods(dashboard.current.likesReceived, dashboard.previous.likesReceived)}
              icon={Heart}
              label="Likes received"
              note="Each like has one sender and one recipient."
              value={formatNumber(dashboard.current.likesReceived)}
            />
            <MetricCard
              comparison={comparePeriods(dashboard.current.matches, dashboard.previous.matches)}
              icon={Users}
              label="Matches created"
              note={`${formatNumber(dashboard.current.activeMatches)} are currently active.`}
              value={formatNumber(dashboard.current.matches)}
            />
            <MetricCard
              icon={Heart}
              label="New likes today"
              note="South African local calendar day."
              value={formatNumber(dashboard.today.newLikes)}
            />
            <MetricCard
              icon={Users}
              label="New matches today"
              note="South African local calendar day."
              value={formatNumber(dashboard.today.newMatches)}
            />
            <MetricCard
              icon={Eye}
              label="Recorded profile visits"
              note="Lifetime sum under current privacy filters."
              value={formatNumber(dashboard.lifetimeVisitors.recordedVisits)}
            />
            <MetricCard
              icon={Eye}
              label="Unique visitor profiles"
              note="Lifetime visible visitor/profile records."
              value={formatNumber(dashboard.lifetimeVisitors.uniqueVisitorProfiles)}
            />
            <MetricCard
              comparison={comparePeriods(dashboard.current.videoSessions, dashboard.previous.videoSessions)}
              icon={Video}
              label="Video sessions"
              note={`${formatNumber(dashboard.current.videoCompleted)} connected sessions ended.`}
              value={formatNumber(dashboard.current.videoSessions)}
            />
            <MetricCard
              comparison={comparePeriods(dashboard.current.videoConnected, dashboard.previous.videoConnected)}
              icon={Video}
              label="Connected sessions"
              note={dashboard.current.videoConnectionRate === null
                ? "Connection rate unavailable."
                : `${dashboard.current.videoConnectionRate}% of accepted sessions connected.`}
              value={formatNumber(dashboard.current.videoConnected)}
            />
            <MetricCard
              icon={Video}
              label="Acceptance rate"
              note={dashboard.current.videoAcceptanceRate === null
                ? "No accepted/declined invitations recorded."
                : "Accepted / (accepted + declined)."}
              value={dashboard.current.videoAcceptanceRate === null
                ? "—"
                : `${dashboard.current.videoAcceptanceRate}%`}
            />
            <MetricCard
              comparison={comparePeriods(dashboard.current.videoCompleted, dashboard.previous.videoCompleted)}
              icon={Clock3}
              label="Average completed session"
              note={dashboard.current.averageVideoDurationSeconds === null
                ? "No completed connected sessions."
                : "Connected to ended timestamp."}
              value={formatDuration(dashboard.current.averageVideoDurationSeconds)}
            />
            <MetricCard
              icon={Activity}
              label="Active members"
              note="Distinct accounts with an activity-day record."
              value={formatNumber(dashboard.current.activeMembers)}
            />
          </View>
          <SectionTitle
            title="Activity trends"
            subtitle="Daily counts in the selected date range."
          />
          <TrendChart
            metric="likesSent"
            series={dashboard.series}
            subtitle="Likes created by local calendar date."
            title="Likes over time"
          />
          <TrendChart
            metric="matches"
            series={dashboard.series}
            subtitle="Matches created by local calendar date."
            title="Matches over time"
          />
          <TrendChart
            metric="profileVisitorRecords"
            series={dashboard.series}
            subtitle="Rows last updated each day; repeat visits are not individually timestamped."
            title="Profile visitor records"
          />
          <TrendChart
            metric="videoSessions"
            series={dashboard.series}
            subtitle="Video Discovery records created each day."
            title="Video Discovery sessions"
          />
          <TrendChart
            metric="activeMembers"
            series={dashboard.series}
            subtitle="Distinct accounts with an activity-day record for each local date."
            title="Daily active members"
          />
          <Text style={styles.disclaimer}>
            Period metrics compare with the previous equal-length period. Profile visits are lifetime sums of stored visit counters; the trend shows rows last updated per day, not every visit. No cohort retention or technical video failure rate is inferred.
          </Text>
        </>
      ) : null}
    </View>
  );
}

function TrendChart({
  metric,
  series,
  subtitle,
  title,
}: {
  metric: TrendKey;
  series: ActivityDashboardSeries[];
  subtitle: string;
  title: string;
}) {
  const maximum = Math.max(...series.map((point) => point[metric]), 0);
  const labelStep = Math.max(1, Math.ceil(series.length / 12));
  return (
    <View style={styles.chartCard}>
      <Text style={styles.chartTitle}>{title}</Text>
      <Text style={styles.chartSubtitle}>{subtitle}</Text>
      {maximum > 0 ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chartBars}>
              {series.map((point, index) => {
                const value = point[metric];
                const height = Math.max((value / maximum) * 100, value > 0 ? 3 : 0);
                const showDate = index === 0 || index === series.length - 1 || index % labelStep === 0;
                return (
                  <View
                    accessibilityLabel={`${point.date}: ${formatNumber(value)}`}
                    key={point.date}
                    style={styles.chartPoint}
                  >
                    <Text style={styles.chartValue}>{value > 0 ? formatNumber(value) : ""}</Text>
                    <View style={styles.chartBarTrack}>
                      <View style={[styles.chartBar, { height: `${height}%` }]} />
                    </View>
                    <Text style={styles.chartDate}>{showDate ? point.date.slice(5) : ""}</Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>
          <Text style={styles.chartPeak}>Peak per day: {formatNumber(maximum)}</Text>
        </>
      ) : (
        <Text style={styles.chartEmpty}>No recorded activity in this date range.</Text>
      )}
    </View>
  );
}

function ActivityRecords({
  draftFilters,
  error,
  kind,
  loading,
  onApply,
  onChangeFilters,
  onKindChange,
  onPageChange,
  onReset,
  onRetry,
  onViewChange,
  page,
  pageCount,
  rows,
  total,
}: {
  draftFilters: RecordFilters;
  error: string | null;
  kind: ActivityKind;
  loading: boolean;
  onApply: () => void;
  onChangeFilters: (update: Partial<RecordFilters>) => void;
  onKindChange: (kind: ActivityKind) => void;
  onPageChange: (page: number) => void;
  onReset: () => void;
  onRetry: () => void;
  onViewChange: (view: string) => void;
  page: number;
  pageCount: number;
  rows: ActivityQueueRow[];
  total: number;
}) {
  const recordOptions = RECORD_VIEWS[kind];
  return (
    <View>
      <Text style={styles.introText}>
        Read-only activity details. No chat messages, media, or call credentials are exposed.
      </Text>
      <FilterChips
        options={RECORD_KINDS.map(({ value, label: title }) => ({
          value,
          label: title,
        }))}
        selected={kind}
        onSelect={onKindChange}
      />
      <View style={styles.panel}>
        <Text style={styles.panelLabel}>{RECORD_INFO[kind].title.toUpperCase()} VIEWS</Text>
        <FilterChips
          options={recordOptions}
          selected={draftFilters.view}
          onSelect={onViewChange}
        />
        <View style={styles.searchRow}>
          <Search color={COLORS.muted} size={17} />
          <TextInput
            autoCapitalize="none"
            maxLength={120}
            onChangeText={(search) => onChangeFilters({ search })}
            onSubmitEditing={onApply}
            placeholder="Search name or record/member ID"
            placeholderTextColor={COLORS.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={draftFilters.search}
          />
        </View>
        <View style={styles.dateFields}>
          <View style={styles.dateField}>
            <Text style={styles.fieldLabel}>From (YYYY-MM-DD)</Text>
            <TextInput
              autoCapitalize="none"
              onChangeText={(from) => onChangeFilters({ from })}
              placeholder="Optional"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={draftFilters.from}
            />
          </View>
          <View style={styles.dateField}>
            <Text style={styles.fieldLabel}>To (YYYY-MM-DD)</Text>
            <TextInput
              autoCapitalize="none"
              onChangeText={(to) => onChangeFilters({ to })}
              placeholder="Optional"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={draftFilters.to}
            />
          </View>
        </View>
        <Text style={styles.fieldLabel}>Sort</Text>
        <FilterChips
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "updated", label: "Last updated" },
          ]}
          selected={draftFilters.sortBy}
          onSelect={(sortBy) => onChangeFilters({ sortBy })}
        />
        <View style={styles.filterActions}>
          <Pressable accessibilityRole="button" onPress={onApply} style={styles.primaryButton}>
            <Search color={COLORS.background} size={14} />
            <Text style={styles.primaryButtonText}>Apply filters</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onReset} style={styles.resetButton}>
            <Text style={styles.resetButtonText}>Reset</Text>
          </Pressable>
        </View>
        <Text style={styles.helperText}>
          Showing {rows.length ? page * PAGE_SIZE + 1 : 0}–{Math.min((page + 1) * PAGE_SIZE, total)} of {formatNumber(total)}
        </Text>
      </View>
      <Text style={styles.recordDescription}>{RECORD_INFO[kind].description}</Text>
      {error ? (
        <ErrorCard
          message={error}
          onRetry={onRetry}
          title={`${RECORD_INFO[kind].title} could not be loaded`}
        />
      ) : null}
      {loading && !rows.length ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.loadingText}>Loading records…</Text>
        </View>
      ) : rows.length ? (
        <>
          <View style={styles.recordList}>
            {rows.map((row) => (
              <ActivityRecordCard key={`${kind}-${row.id}`} kind={kind} row={row} />
            ))}
          </View>
          <View style={styles.pagination}>
            <Pressable
              accessibilityLabel="Previous page"
              accessibilityRole="button"
              disabled={page === 0 || loading}
              onPress={() => onPageChange(page - 1)}
              style={[styles.paginationButton, (page === 0 || loading) && styles.disabled]}
            >
              <ChevronLeft color={COLORS.text} size={18} />
            </Pressable>
            <Text style={styles.paginationText}>Page {page + 1} of {pageCount}</Text>
            <Pressable
              accessibilityLabel="Next page"
              accessibilityRole="button"
              disabled={page + 1 >= pageCount || loading}
              onPress={() => onPageChange(page + 1)}
              style={[styles.paginationButton, (page + 1 >= pageCount || loading) && styles.disabled]}
            >
              <ChevronRight color={COLORS.text} size={18} />
            </Pressable>
          </View>
        </>
      ) : !loading && !error ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No activity records found</Text>
          <Text style={styles.emptyText}>Try changing the search, view, or date range.</Text>
        </View>
      ) : null}
    </View>
  );
}

function ActivityRecordCard({
  kind,
  row,
}: {
  kind: ActivityKind;
  row: ActivityQueueRow;
}) {
  const firstLabel = kind === "likes"
    ? "Sender"
    : kind === "visitors"
      ? "Visitor"
      : "Member one";
  const secondLabel = kind === "likes"
    ? "Recipient"
    : kind === "visitors"
      ? "Profile viewed"
      : "Member two";
  const dateLabel = kind === "visitors" ? "Last viewed" : "Created";

  return (
    <View style={styles.recordCard}>
      <View style={styles.recordHeader}>
        <Text style={styles.recordId}>ID {shortId(row.id)}</Text>
        <StatusBadge status={row.status} />
      </View>
      <View style={styles.recordMembers}>
        <MemberSummary
          id={row.firstUserId}
          label={firstLabel}
          name={row.firstUserName}
        />
        <MemberSummary
          id={row.secondUserId}
          label={secondLabel}
          name={row.secondUserName}
        />
      </View>
      <View style={styles.recordFooter}>
        <View style={styles.recordMeta}>
          <Text style={styles.recordMetaLabel}>{dateLabel}</Text>
          <Text style={styles.recordMetaValue}>
            {formatDate(kind === "visitors" ? row.updatedAt : row.createdAt)}
          </Text>
          {kind === "visitors" ? (
            <Text style={styles.recordMetaSub}>First viewed: {formatDate(row.firstViewedAt)}</Text>
          ) : null}
          {kind === "matches" ? (
            <Text style={styles.recordMetaSub}>Last activity: {formatDate(row.updatedAt)}</Text>
          ) : null}
          {kind === "visitors" ? (
            <Text style={styles.recordMetaSub}>{row.visitCount ?? 0} recorded visits</Text>
          ) : null}
          {kind === "video" ? (
            <>
              <Text style={styles.recordMetaSub}>
                Duration: {row.durationSeconds === null ? "Not connected" : formatDuration(row.durationSeconds)}
              </Text>
              {row.endReason ? <Text style={styles.recordMetaSub}>End reason: {label(row.endReason)}</Text> : null}
              {row.connectedAt ? <Text style={styles.recordMetaSub}>Connected: {formatDate(row.connectedAt)}</Text> : null}
              {row.endedAt ? <Text style={styles.recordMetaSub}>Ended: {formatDate(row.endedAt)}</Text> : null}
            </>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function MemberSummary({
  id,
  label: title,
  name,
}: {
  id: string;
  label: string;
  name: string;
}) {
  return (
    <View style={styles.memberSummary}>
      <Text style={styles.memberRole}>{title}</Text>
      <Text numberOfLines={1} style={styles.memberName}>{name}</Text>
      <Text selectable style={styles.memberId}>{shortId(id)}</Text>
    </View>
  );
}

function StatusBadge({ status }: { status: string }) {
  const positive = status === "active" || status === "connected" || status === "matched";
  const muted = status === "declined" || status === "unmatched" || status === "passed";
  return (
    <View style={[
      styles.statusBadge,
      positive && styles.positiveBadge,
      muted && styles.mutedBadge,
    ]}>
      <Text style={[
        styles.statusText,
        positive && styles.positiveStatusText,
        muted && styles.mutedStatusText,
      ]}>
        {label(status)}
      </Text>
    </View>
  );
}

function csvCell(value: string | number): string {
  return `"${String(value).replaceAll('"', '""')}"`;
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
  header: { marginBottom: 15 },
  backButton: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 6 },
  backText: { color: COLORS.muted, fontSize: 12, fontWeight: "600" },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 12 },
  headingCopy: { flex: 1 },
  eyebrow: { color: COLORS.accent, fontSize: 9, fontWeight: "800", letterSpacing: 1.8 },
  pageTitle: { color: COLORS.text, fontSize: 27, fontWeight: "700", letterSpacing: -0.5, marginTop: 5 },
  introText: { color: COLORS.muted, fontSize: 11, lineHeight: 17, marginTop: 6, marginBottom: 12 },
  refreshButton: { width: 40, height: 40, borderRadius: 13, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", gap: 8, marginTop: 5 },
  tab: { flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  tabSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  tabText: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  tabTextSelected: { color: COLORS.background },
  exportButton: { minHeight: 46, borderRadius: 11, backgroundColor: COLORS.cardRaised, borderWidth: 1, borderColor: COLORS.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 11 },
  exportButtonText: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  panel: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 17, padding: 14, marginBottom: 12 },
  panelHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  panelLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.4 },
  panelTitle: { color: COLORS.text, fontSize: 14, fontWeight: "700" },
  chipRow: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 4 },
  chip: { minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, paddingHorizontal: 10 },
  chipSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipText: { color: COLORS.muted, fontSize: 10, fontWeight: "600" },
  chipTextSelected: { color: COLORS.background, fontWeight: "800" },
  dateFields: { flexDirection: "row", gap: 8, marginTop: 8 },
  dateField: { flex: 1 },
  fieldLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "600", marginBottom: 6, marginTop: 9 },
  input: { minHeight: 41, borderRadius: 10, borderColor: COLORS.border, borderWidth: 1, color: COLORS.text, backgroundColor: COLORS.background, paddingHorizontal: 10, paddingVertical: 8, fontSize: 11 },
  secondaryButton: { minHeight: 39, borderRadius: 10, borderWidth: 1, borderColor: COLORS.accent, alignItems: "center", justifyContent: "center", marginTop: 10 },
  secondaryButtonText: { color: COLORS.accent, fontSize: 10, fontWeight: "700" },
  helperText: { color: COLORS.muted, fontSize: 9, lineHeight: 14, marginTop: 7 },
  updatedRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", marginBottom: 4 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  metricCard: { flexGrow: 1, flexBasis: "46%", minWidth: 145, minHeight: 140, backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 15, padding: 12, marginBottom: 9 },
  metricTop: { flexDirection: "row", justifyContent: "space-between" },
  metricIcon: { width: 29, height: 29, borderRadius: 9, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  metricLabel: { color: COLORS.muted, fontSize: 10, marginTop: 9 },
  metricValue: { color: COLORS.text, fontSize: 20, fontWeight: "700", marginTop: 3 },
  metricNote: { color: COLORS.muted, fontSize: 9, lineHeight: 13, marginTop: 4 },
  metricComparison: { color: COLORS.accent, fontSize: 8, lineHeight: 12, marginTop: 4 },
  sectionTitleWrap: { marginTop: 17, marginBottom: 9 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: "700" },
  sectionSubtitle: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  chartCard: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 15, padding: 13, marginBottom: 9 },
  chartTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700" },
  chartSubtitle: { color: COLORS.muted, fontSize: 9, lineHeight: 14, marginTop: 4 },
  chartBars: { height: 150, flexDirection: "row", alignItems: "flex-end", borderBottomColor: COLORS.border, borderBottomWidth: 1, paddingTop: 12, marginTop: 12 },
  chartPoint: { width: 22, height: "100%", alignItems: "center", justifyContent: "flex-end", marginHorizontal: 1 },
  chartValue: { color: COLORS.muted, fontSize: 7, minHeight: 10 },
  chartBarTrack: { width: 12, height: 100, alignItems: "center", justifyContent: "flex-end" },
  chartBar: { width: "100%", borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: COLORS.accent },
  chartDate: { color: COLORS.muted, fontSize: 7, height: 13, marginTop: 4 },
  chartPeak: { color: COLORS.muted, fontSize: 9, textAlign: "right", marginTop: 7 },
  chartEmpty: { color: COLORS.muted, fontSize: 10, textAlign: "center", paddingVertical: 24 },
  disclaimer: { color: COLORS.muted, fontSize: 9, lineHeight: 14, marginTop: 7 },
  errorCard: { backgroundColor: COLORS.card, borderColor: COLORS.alert, borderWidth: 1, borderRadius: 15, padding: 14, marginBottom: 12 },
  errorTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700" },
  errorText: { color: COLORS.alert, fontSize: 10, lineHeight: 15, marginTop: 5 },
  retryButton: { alignSelf: "flex-start", backgroundColor: COLORS.accent, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, marginTop: 10 },
  retryText: { color: COLORS.background, fontSize: 10, fontWeight: "700" },
  loadingCard: { alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16, padding: 26, marginTop: 10 },
  loadingText: { color: COLORS.muted, fontSize: 11, marginTop: 11 },
  bodyText: { color: COLORS.muted, fontSize: 11, lineHeight: 17, marginTop: 7 },
  recordDescription: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginBottom: 10 },
  searchRow: { minHeight: 41, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background, paddingHorizontal: 10, marginTop: 12 },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 11, paddingVertical: 8 },
  filterActions: { flexDirection: "row", gap: 8, alignItems: "center" },
  primaryButton: { flex: 1, minHeight: 40, borderRadius: 10, backgroundColor: COLORS.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 10 },
  primaryButtonText: { color: COLORS.background, fontSize: 10, fontWeight: "800" },
  resetButton: { minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 13, marginTop: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border },
  resetButtonText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  recordList: { gap: 9, marginTop: 2 },
  recordCard: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 15, padding: 13 },
  recordHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  recordId: { color: COLORS.accent, fontSize: 9, fontWeight: "700" },
  statusBadge: { backgroundColor: COLORS.cardRaised, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  statusText: { color: COLORS.accent, fontSize: 9, fontWeight: "700" },
  positiveBadge: { backgroundColor: "#2E4A43" },
  positiveStatusText: { color: COLORS.success },
  mutedBadge: { backgroundColor: COLORS.cardRaised },
  mutedStatusText: { color: COLORS.muted },
  recordMembers: { flexDirection: "row", gap: 10, marginTop: 13 },
  memberSummary: { flex: 1, minWidth: 0 },
  memberRole: { color: COLORS.muted, fontSize: 8, fontWeight: "700", textTransform: "uppercase" },
  memberName: { color: COLORS.text, fontSize: 11, fontWeight: "700", marginTop: 4 },
  memberId: { color: COLORS.muted, fontSize: 8, marginTop: 3 },
  recordFooter: { borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 11, paddingTop: 8 },
  recordMeta: { gap: 3 },
  recordMetaLabel: { color: COLORS.muted, fontSize: 8, fontWeight: "700", textTransform: "uppercase" },
  recordMetaValue: { color: COLORS.text, fontSize: 10, marginTop: 3 },
  recordMetaSub: { color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  pagination: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginVertical: 14 },
  paginationButton: { width: 36, height: 36, borderRadius: 10, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  paginationText: { color: COLORS.muted, fontSize: 11, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  emptyCard: { alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 24, marginTop: 8 },
  emptyTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700" },
  emptyText: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 8, textAlign: "center" },
});
