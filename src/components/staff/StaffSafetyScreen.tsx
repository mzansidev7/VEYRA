import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flag,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react-native";
import { applyStaffMemberAccountAction } from "../../data/staffMembers";
import {
  addStaffSafetyReportNote,
  assignStaffSafetyReport,
  escalateStaffSafetyReport,
  getStaffModerationAssignees,
  getStaffSafetyBlocks,
  getStaffSafetyOverview,
  getStaffSafetyReportDetail,
  getStaffSafetyReports,
  updateStaffSafetyReport,
} from "../../data/staffSafety";
import type {
  ModerationAssignee,
  SafetyBlock,
  SafetyOverview,
  SafetyReport,
  SafetyReportDetail,
  SafetyReportPriority,
  SafetyReportReason,
  SafetyReportStatus,
} from "../../data/staffSafetyParser";
import { hasMyStaffPermission } from "../../data/staffAccess";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 25;
const PERIODS = [7, 30, 90] as const;
const STATUSES: SafetyReportStatus[] = [
  "pending",
  "in_review",
  "resolved",
  "dismissed",
];
const PRIORITIES: SafetyReportPriority[] = ["low", "normal", "high", "urgent"];
const REASONS: SafetyReportReason[] = [
  "inappropriate",
  "harassment",
  "spam",
  "fake_profile",
  "other",
];

type SafetyTab = "overview" | "reports" | "blocks";
type AccountAction = "suspend" | "reinstate";

function getToday(): string {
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

function makeRange(days: number) {
  const to = getToday();
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: from.toISOString().slice(0, 10), to };
}

function isValidDateInput(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > getToday()) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function formatDate(value: string | null, withTime = false): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" as const } : {}),
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function label(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function messageFrom(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function Metric({
  title,
  value,
  icon: Icon,
}: {
  title: string;
  value: number | null;
  icon: typeof Flag;
}) {
  return (
    <View style={styles.metric}>
      <Icon color={COLORS.accent} size={18} />
      <Text style={styles.metricLabel}>{title}</Text>
      <Text style={styles.metricValue}>
        {value === null ? "Unavailable" : value.toLocaleString("en-ZA")}
      </Text>
    </View>
  );
}

function FilterChips<T extends string>({
  label: groupLabel,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={styles.filterGroup}>
      <Text style={styles.filterLabel}>{groupLabel}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.chipRow}>
          {options.map((option) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: selected === option }}
              key={option}
              onPress={() => onSelect(option)}
              style={[styles.chip, selected === option && styles.chipSelected]}
            >
              <Text
                style={[
                  styles.chipText,
                  selected === option && styles.chipTextSelected,
                ]}
              >
                {option === "all" ? "All" : label(option)}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function ReportRow({
  report,
  onPress,
}: {
  report: SafetyReport;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`Open ${label(report.priority)} priority ${report.contentType} report ${report.id.slice(0, 8)}`}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.reportRow}
    >
      <View style={styles.reportMain}>
        <Text style={styles.reportTitle}>
          {report.reportedMemberName} · {label(report.reason)}
        </Text>
        <Text style={styles.mutedText}>
          {report.contentType === "message" ? "Message" : "Member"} report ·{" "}
          {formatDate(report.createdAt, true)}
        </Text>
        <Text style={styles.mutedText}>
          Reported by {report.reporterName} ·{" "}
          {report.assignedStaffName ?? "Unassigned"}
        </Text>
      </View>
      <View style={styles.badgeStack}>
        <Text style={[styles.badge, report.status === "pending" && styles.warningBadge]}>
          {label(report.status)}
        </Text>
        <Text style={[styles.badge, report.priority === "urgent" && styles.dangerBadge]}>
          {label(report.priority)}
        </Text>
      </View>
    </Pressable>
  );
}

export function StaffSafetyScreen({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<SafetyTab>("overview");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [period, setPeriod] = useState<number>(30);
  const [refreshKey, setRefreshKey] = useState(0);
  const [overview, setOverview] = useState<SafetyOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [canSuspend, setCanSuspend] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      hasMyStaffPermission("moderation.manage"),
      hasMyStaffPermission("users.suspend"),
    ])
      .then(([manage, suspend]) => {
        if (active) {
          setCanManage(manage);
          setCanSuspend(suspend);
          setPermissionError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) setPermissionError(messageFrom(error, "Staff permissions could not be verified."));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const range = makeRange(period);
    setOverviewLoading(true);
    setOverviewError(null);
    void getStaffSafetyOverview(range)
      .then((result) => {
        if (active) setOverview(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setOverview(null);
          setOverviewError(messageFrom(error, "Safety overview could not be loaded."));
        }
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const tabs: { value: SafetyTab; title: string }[] = [
    { value: "overview", title: "Overview" },
    { value: "reports", title: "Reports" },
    { value: "blocks", title: "Blocks" },
  ];

  return (
    <View style={styles.screen}>
      {selectedReportId ? (
        <StaffSafetyReportDetail
          canManage={canManage}
          canSuspend={canSuspend}
          onBack={() => setSelectedReportId(null)}
          onChanged={refresh}
          reportId={selectedReportId}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              colors={[COLORS.accent]}
              onRefresh={refresh}
              refreshing={overviewLoading}
              tintColor={COLORS.accent}
            />
          }
        >
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <ArrowLeft color={COLORS.muted} size={17} />
            <Text style={styles.backText}>Overview</Text>
          </Pressable>
          <Text style={styles.eyebrow}>SAFETY & MODERATION</Text>
          <Text style={styles.title}>Safety</Text>
          <Text style={styles.subtitle}>
            Investigate reports and review member-created blocks. Report evidence
            and moderation actions remain permission-controlled by the server.
          </Text>
          {permissionError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {permissionError}
            </Text>
          ) : null}
          <View style={styles.tabRow}>
            {tabs.map((item) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: tab === item.value }}
                key={item.value}
                onPress={() => setTab(item.value)}
                style={[styles.tabButton, tab === item.value && styles.tabButtonSelected]}
              >
                <Text style={[styles.tabText, tab === item.value && styles.tabTextSelected]}>
                  {item.title}
                </Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityLabel="Refresh safety data"
              accessibilityRole="button"
              onPress={refresh}
              style={styles.iconButton}
            >
              <RefreshCw color={COLORS.accent} size={16} />
            </Pressable>
          </View>

          {tab === "overview" ? (
            <SafetyOverviewPanel
              error={overviewError}
              loading={overviewLoading}
              onPeriodChange={setPeriod}
              onRetry={refresh}
              overview={overview}
              period={period}
              onOpenReports={() => setTab("reports")}
              onOpenReport={(reportId) => {
                setSelectedReportId(reportId);
                setTab("reports");
              }}
            />
          ) : tab === "reports" ? (
            <SafetyReportsPanel
              canManage={canManage}
              onOpenReport={setSelectedReportId}
            />
          ) : (
            <SafetyBlocksPanel />
          )}
        </ScrollView>
      )}
    </View>
  );
}

function SafetyOverviewPanel({
  error,
  loading,
  onPeriodChange,
  onRetry,
  overview,
  period,
  onOpenReports,
  onOpenReport,
}: {
  error: string | null;
  loading: boolean;
  onPeriodChange: (days: number) => void;
  onRetry: () => void;
  overview: SafetyOverview | null;
  period: number;
  onOpenReports: () => void;
  onOpenReport: (reportId: string) => void;
}) {
  return (
    <View>
      <Text style={styles.sectionTitle}>Reporting period</Text>
      <View style={styles.periodRow}>
        {PERIODS.map((days) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: period === days }}
            key={days}
            onPress={() => onPeriodChange(days)}
            style={[styles.chip, period === days && styles.chipSelected]}
          >
            <Text style={[styles.chipText, period === days && styles.chipTextSelected]}>
              {days} days
            </Text>
          </Pressable>
        ))}
      </View>
      {error ? <ErrorCard error={error} onRetry={onRetry} /> : null}
      {loading && !overview ? (
        <LoadingCard label="Loading safety overview…" />
      ) : overview ? (
        <>
          <Text style={styles.rangeText}>
            {overview.dateRange.from} to {overview.dateRange.to} · South African time
          </Text>
          <View style={styles.metricGrid}>
            <Metric icon={Flag} title="Total reports" value={overview.reports.total} />
            <Metric icon={Clock3} title="New reports" value={overview.reports.new} />
            <Metric
              icon={ShieldAlert}
              title="Under investigation"
              value={overview.reports.underInvestigation}
            />
            <Metric
              icon={AlertTriangle}
              title="Escalated"
              value={overview.reports.escalated}
            />
            <Metric
              icon={CheckCircle2}
              title="Resolved"
              value={overview.reports.resolved}
            />
            <Metric
              icon={Users}
              title="Active suspensions"
              value={overview.suspendedAccounts}
            />
          </View>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Report categories</Text>
            {overview.categoryBreakdown.length ? (
              overview.categoryBreakdown.map((item) => (
                <View key={item.category} style={styles.categoryRow}>
                  <Text style={styles.categoryName}>{label(item.category)}</Text>
                  <Text style={styles.categoryCount}>{item.count.toLocaleString("en-ZA")}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.mutedText}>No reports in this period.</Text>
            )}
            <Text style={styles.disclaimer}>
              {overview.activeRestrictionsSupported
                ? "Additional active restriction types are tracked."
                : overview.activeRestrictionsSupported === false
                  ? "Only account suspensions are represented; no separate restriction system exists."
                  : "Separate active restriction counts are unavailable."}
            </Text>
          </View>
          <View style={styles.card}>
            <View style={styles.headingRow}>
              <Text style={styles.sectionTitle}>Recent moderation actions</Text>
              <Pressable accessibilityRole="button" onPress={onOpenReports}>
                <Text style={styles.linkText}>Review queue</Text>
              </Pressable>
            </View>
            {overview.recentActions.length ? overview.recentActions.map((action, index) => (
              <Pressable
                accessibilityRole="button"
                key={`${action.reportId}-${action.createdAt}-${index}`}
                onPress={() => onOpenReport(action.reportId)}
                style={styles.actionRow}
              >
                <View style={styles.flex}>
                  <Text style={styles.reportTitle}>
                    {label(action.action)} · {action.reportedMemberName ?? action.reportId.slice(0, 8)}
                  </Text>
                  <Text style={styles.mutedText}>By {action.actorName}</Text>
                </View>
                <Text style={styles.smallDate}>{formatDate(action.createdAt)}</Text>
              </Pressable>
            )) : (
              <Text style={styles.mutedText}>No staff moderation actions are recorded in this period.</Text>
            )}
          </View>
        </>
      ) : null}
    </View>
  );
}

function SafetyReportsPanel({
  canManage,
  onOpenReport,
}: {
  canManage: boolean;
  onOpenReport: (reportId: string) => void;
}) {
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [contentType, setContentType] = useState<"all" | "member" | "message">("all");
  const [status, setStatus] = useState<"all" | SafetyReportStatus>("all");
  const [priority, setPriority] = useState<"all" | SafetyReportPriority>("all");
  const [reason, setReason] = useState<"all" | SafetyReportReason>("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [assignees, setAssignees] = useState<ModerationAssignee[]>([]);
  const [assigneeError, setAssigneeError] = useState<string | null>(null);
  const [fromDraft, setFromDraft] = useState("");
  const [toDraft, setToDraft] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"newest" | "priority">("newest");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    void getStaffModerationAssignees()
      .then((result) => {
        if (active) {
          setAssignees(result);
          setAssigneeError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setAssigneeError(
            messageFrom(loadError, "Moderator filters could not be loaded."),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [canManage]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getStaffSafetyReports({
      contentType,
      search,
      reason,
      status,
      priority,
      assigneeId:
        assigneeFilter !== "all" && assigneeFilter !== "unassigned"
          ? assigneeFilter
          : "",
      unassignedOnly: assigneeFilter === "unassigned",
      from,
      to,
      sortBy,
      sortDirection,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    })
      .then((result) => {
        if (active) {
          setReports(result.reports);
          setTotal(result.total);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setReports([]);
          setTotal(0);
          setError(messageFrom(loadError, "Reports could not be loaded."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    assigneeFilter,
    contentType,
    from,
    page,
    priority,
    reason,
    refreshKey,
    search,
    sortBy,
    sortDirection,
    status,
    to,
  ]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const applyFilters = () => {
    if (!isValidDateInput(fromDraft) || !isValidDateInput(toDraft)) {
      setDateError("Use valid dates in YYYY-MM-DD format, not later than today.");
      return;
    }
    if (fromDraft && toDraft && fromDraft > toDraft) {
      setDateError("The start date must be on or before the end date.");
      return;
    }
    setDateError(null);
    setSearch(searchDraft.trim());
    setFrom(fromDraft);
    setTo(toDraft);
    setPage(0);
  };
  const selectFilter = <T,>(setValue: (value: T) => void, value: T) => {
    setValue(value);
    setPage(0);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Report queue</Text>
      <View style={styles.searchBox}>
        <Search color={COLORS.muted} size={17} />
        <TextInput
          accessibilityLabel="Search report IDs and member names"
          autoCapitalize="none"
          maxLength={100}
          onChangeText={setSearchDraft}
          onSubmitEditing={applyFilters}
          placeholder="Search report or member"
          placeholderTextColor={COLORS.muted}
          returnKeyType="search"
          style={styles.searchInput}
          value={searchDraft}
        />
        <Pressable accessibilityRole="button" onPress={applyFilters} style={styles.searchButton}>
          <Text style={styles.searchButtonText}>Apply</Text>
        </Pressable>
      </View>
      <FilterChips
        label="Type"
        options={["all", "member", "message"] as const}
        selected={contentType}
        onSelect={(value) => selectFilter(setContentType, value)}
      />
      <FilterChips
        label="Status"
        options={["all", ...STATUSES] as const}
        selected={status}
        onSelect={(value) => selectFilter(setStatus, value)}
      />
      <FilterChips
        label="Priority"
        options={["all", ...PRIORITIES] as const}
        selected={priority}
        onSelect={(value) => selectFilter(setPriority, value)}
      />
      <FilterChips
        label="Reason"
        options={["all", ...REASONS] as const}
        selected={reason}
        onSelect={(value) => selectFilter(setReason, value)}
      />
      {canManage ? (
        <View style={styles.filterGroup}>
          <Text style={styles.filterLabel}>Assigned moderator</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              <OptionButton
                label="All moderators"
                selected={assigneeFilter === "all"}
                onPress={() => selectFilter(setAssigneeFilter, "all")}
              />
              <OptionButton
                label="Unassigned"
                selected={assigneeFilter === "unassigned"}
                onPress={() => selectFilter(setAssigneeFilter, "unassigned")}
              />
              {assignees.map((assignee) => (
                <OptionButton
                  key={assignee.id}
                  label={assignee.name}
                  selected={assigneeFilter === assignee.id}
                  onPress={() => selectFilter(setAssigneeFilter, assignee.id)}
                />
              ))}
            </View>
          </ScrollView>
          {assigneeError ? <Text style={styles.errorText}>{assigneeError}</Text> : null}
        </View>
      ) : null}
      <View style={styles.dateFilters}>
        <TextInput
          accessibilityLabel="Reports from date"
          autoCapitalize="none"
          onChangeText={setFromDraft}
          placeholder="From · YYYY-MM-DD"
          placeholderTextColor={COLORS.muted}
          style={styles.dateInput}
          value={fromDraft}
        />
        <TextInput
          accessibilityLabel="Reports to date"
          autoCapitalize="none"
          onChangeText={setToDraft}
          placeholder="To · YYYY-MM-DD"
          placeholderTextColor={COLORS.muted}
          style={styles.dateInput}
          value={toDraft}
        />
      </View>
      {dateError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>{dateError}</Text>
      ) : null}
      <View style={styles.queueSummary}>
        <Text style={styles.mutedText}>
          {loading ? "Updating reports…" : `${total.toLocaleString("en-ZA")} reports`}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (sortBy === "newest") {
              setSortBy("priority");
              setSortDirection("desc");
            } else {
              setSortBy("newest");
              setSortDirection((value) => value === "desc" ? "asc" : "desc");
            }
            setPage(0);
          }}
        >
          <Text style={styles.linkText}>
            {sortBy === "priority"
              ? "Priority first"
              : sortDirection === "desc"
                ? "Newest first"
                : "Oldest first"}
          </Text>
        </Pressable>
      </View>
      {error ? <ErrorCard error={error} onRetry={() => setRefreshKey((key) => key + 1)} /> : null}
      {loading && !reports.length ? <LoadingCard label="Loading reports…" /> : null}
      {!loading && !error && !reports.length ? (
        <View style={styles.emptyCard}>
          <Flag color={COLORS.muted} size={22} />
          <Text style={styles.reportTitle}>No reports found</Text>
          <Text style={styles.mutedText}>Try changing the status or search filters.</Text>
        </View>
      ) : null}
      {reports.length ? (
        <View style={styles.cardNoPadding}>
          {reports.map((report) => (
            <ReportRow
              key={report.id}
              onPress={() => onOpenReport(report.id)}
              report={report}
            />
          ))}
        </View>
      ) : null}
      <Pagination
        page={page}
        pageCount={pageCount}
        total={total}
        onPage={setPage}
        disabled={loading}
      />
    </View>
  );
}

function SafetyBlocksPanel() {
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [fromDraft, setFromDraft] = useState("");
  const [toDraft, setToDraft] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [blocks, setBlocks] = useState<SafetyBlock[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getStaffSafetyBlocks({
      search,
      from,
      to,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    })
      .then((result) => {
        if (active) {
          setBlocks(result.blocks);
          setTotal(result.total);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setBlocks([]);
          setTotal(0);
          setError(messageFrom(loadError, "Member blocks could not be loaded."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [from, page, refreshKey, search, to]);

  const applySearch = () => {
    if (!isValidDateInput(fromDraft) || !isValidDateInput(toDraft)) {
      setDateError("Use valid dates in YYYY-MM-DD format, not later than today.");
      return;
    }
    if (fromDraft && toDraft && fromDraft > toDraft) {
      setDateError("The start date must be on or before the end date.");
      return;
    }
    setDateError(null);
    setSearch(searchDraft.trim());
    setFrom(fromDraft);
    setTo(toDraft);
    setPage(0);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Member-created blocks</Text>
      <Text style={styles.mutedText}>
        Read-only safety records. Blocks are member controls and cannot be changed here.
      </Text>
      <View style={styles.searchBox}>
        <Search color={COLORS.muted} size={17} />
        <TextInput
          accessibilityLabel="Search block records by member name or ID"
          autoCapitalize="none"
          maxLength={100}
          onChangeText={setSearchDraft}
          onSubmitEditing={applySearch}
          placeholder="Search member name or ID"
          placeholderTextColor={COLORS.muted}
          returnKeyType="search"
          style={styles.searchInput}
          value={searchDraft}
        />
        <Pressable accessibilityRole="button" onPress={applySearch} style={styles.searchButton}>
          <Text style={styles.searchButtonText}>Apply</Text>
        </Pressable>
      </View>
      <View style={styles.dateFilters}>
        <TextInput
          accessibilityLabel="Blocks from date"
          autoCapitalize="none"
          onChangeText={setFromDraft}
          placeholder="From · YYYY-MM-DD"
          placeholderTextColor={COLORS.muted}
          style={styles.dateInput}
          value={fromDraft}
        />
        <TextInput
          accessibilityLabel="Blocks to date"
          autoCapitalize="none"
          onChangeText={setToDraft}
          placeholder="To · YYYY-MM-DD"
          placeholderTextColor={COLORS.muted}
          style={styles.dateInput}
          value={toDraft}
        />
      </View>
      {dateError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>{dateError}</Text>
      ) : null}
      <Text style={styles.queueSummaryText}>
        {loading ? "Updating block records…" : `${total.toLocaleString("en-ZA")} records`}
      </Text>
      {error ? <ErrorCard error={error} onRetry={() => setRefreshKey((key) => key + 1)} /> : null}
      {loading && !blocks.length ? <LoadingCard label="Loading block records…" /> : null}
      {!loading && !error && !blocks.length ? (
        <View style={styles.emptyCard}>
          <ShieldCheck color={COLORS.muted} size={22} />
          <Text style={styles.reportTitle}>No block records found</Text>
        </View>
      ) : null}
      {blocks.length ? (
        <View style={styles.cardNoPadding}>
          {blocks.map((block) => <BlockRow block={block} key={block.id} />)}
        </View>
      ) : null}
      <Pagination
        page={page}
        pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
        total={total}
        onPage={setPage}
        disabled={loading}
      />
    </View>
  );
}

function BlockRow({ block }: { block: SafetyBlock }) {
  return (
    <View style={styles.blockRow}>
      <View style={styles.flex}>
        <Text style={styles.reportTitle}>
          {block.blockerName} blocked {block.blockedName}
        </Text>
        <Text style={styles.mutedText}>
          {block.blockerId.slice(0, 8)} → {block.blockedId.slice(0, 8)}
        </Text>
      </View>
      <Text style={styles.smallDate}>{formatDate(block.createdAt, true)}</Text>
    </View>
  );
}

function Pagination({
  page,
  pageCount,
  total,
  onPage,
  disabled,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
  disabled: boolean;
}) {
  const firstItem = total ? page * PAGE_SIZE + 1 : 0;
  const lastItem = Math.min((page + 1) * PAGE_SIZE, total);
  return (
    <View style={styles.pagination}>
      <Pressable
        accessibilityLabel="Previous page"
        accessibilityRole="button"
        disabled={disabled || page === 0}
        onPress={() => onPage(Math.max(0, page - 1))}
        style={[styles.pageButton, (disabled || page === 0) && styles.disabled]}
      >
        <ChevronLeft color={COLORS.muted} size={18} />
      </Pressable>
      <Text style={styles.mutedText}>
        {firstItem}–{lastItem} · Page {page + 1} of {pageCount}
      </Text>
      <Pressable
        accessibilityLabel="Next page"
        accessibilityRole="button"
        disabled={disabled || page + 1 >= pageCount}
        onPress={() => onPage(Math.min(pageCount - 1, page + 1))}
        style={[styles.pageButton, (disabled || page + 1 >= pageCount) && styles.disabled]}
      >
        <ChevronRight color={COLORS.muted} size={18} />
      </Pressable>
    </View>
  );
}

function StaffSafetyReportDetail({
  canManage,
  canSuspend,
  onBack,
  onChanged,
  reportId,
}: {
  canManage: boolean;
  canSuspend: boolean;
  onBack: () => void;
  onChanged: () => void;
  reportId: string;
}) {
  const [detail, setDetail] = useState<SafetyReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [assignees, setAssignees] = useState<ModerationAssignee[]>([]);
  const [assigneeError, setAssigneeError] = useState<string | null>(null);
  const [status, setStatus] = useState<SafetyReportStatus>("pending");
  const [priority, setPriority] = useState<SafetyReportPriority>("normal");
  const [resolution, setResolution] = useState("");
  const [note, setNote] = useState("");
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [escalationReason, setEscalationReason] = useState("");
  const [seniorAssigneeId, setSeniorAssigneeId] = useState("");
  const [accountAction, setAccountAction] = useState<AccountAction | null>(null);
  const [accountReason, setAccountReason] = useState("");
  const [confirmFinalDecision, setConfirmFinalDecision] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getStaffSafetyReportDetail(reportId);
      setDetail(result);
      setStatus(result.report.status);
      setPriority(result.report.priority);
      setResolution(result.report.resolution ?? "");
    } catch (loadError: unknown) {
      setDetail(null);
      setError(messageFrom(loadError, "Report details could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshKey]);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    void getStaffModerationAssignees()
      .then((result) => {
        if (active) setAssignees(result);
      })
      .catch((assigneeError: unknown) => {
        if (active) {
          setAssigneeError(
            messageFrom(assigneeError, "Moderator assignment options could not be loaded."),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [canManage]);

  const refreshDetail = () => {
    setRefreshKey((key) => key + 1);
    onChanged();
  };
  const saveDecision = async () => {
    if (!detail || saving) return;
    if (
      (status === "resolved" || status === "dismissed") &&
      !resolution.trim()
    ) {
      setError("A resolution reason is required before closing a report.");
      return;
    }
    if (resolution.trim().length > 2000) {
      setError("The resolution reason must be 2,000 characters or fewer.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateStaffSafetyReport({
        reportId,
        status,
        priority,
        resolution: resolution.trim() || undefined,
      });
      setConfirmFinalDecision(false);
      setNotice("Report decision and priority were saved.");
      refreshDetail();
    } catch (saveError: unknown) {
      setError(messageFrom(saveError, "Report changes could not be saved."));
    } finally {
      setSaving(false);
    }
  };
  const assignReport = async (assigneeId: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await assignStaffSafetyReport(reportId, assigneeId);
      setNotice(assigneeId ? "Report assignment updated." : "Report is now unassigned.");
      refreshDetail();
    } catch (saveError: unknown) {
      setError(messageFrom(saveError, "Report assignment could not be updated."));
    } finally {
      setSaving(false);
    }
  };
  const addNote = async () => {
    if (!note.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await addStaffSafetyReportNote(reportId, note);
      setNote("");
      setNotice("Internal investigation note added.");
      refreshDetail();
    } catch (saveError: unknown) {
      setError(messageFrom(saveError, "Internal note could not be saved."));
    } finally {
      setSaving(false);
    }
  };
  const escalateReport = async () => {
    if (!seniorAssigneeId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await escalateStaffSafetyReport({
        reportId,
        reason: escalationReason,
        seniorAssigneeId,
      });
      setEscalationOpen(false);
      setEscalationReason("");
      setNotice("Report escalated and assigned to an administrator.");
      refreshDetail();
    } catch (saveError: unknown) {
      setError(messageFrom(saveError, "Report could not be escalated."));
    } finally {
      setSaving(false);
    }
  };
  const applyAccountAction = async () => {
    if (!detail || !accountAction || saving) return;
    setSaving(true);
    setError(null);
    try {
      await applyStaffMemberAccountAction({
        action: accountAction,
        memberId: detail.report.reportedUserId,
        reason: accountReason,
      });
      setAccountAction(null);
      setAccountReason("");
      setNotice(
        accountAction === "suspend"
          ? "Member account suspended and action audited."
          : "Member account reinstated and action audited.",
      );
      refreshDetail();
    } catch (actionError: unknown) {
      setError(messageFrom(actionError, "Account action could not be completed."));
    } finally {
      setSaving(false);
    }
  };

  const seniorAssignees = useMemo(
    () => assignees.filter((assignee) => assignee.isSenior),
    [assignees],
  );
  const finalStatus = status === "resolved" || status === "dismissed";

  return (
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
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
        <ArrowLeft color={COLORS.muted} size={17} />
        <Text style={styles.backText}>Report queue</Text>
      </Pressable>
      {notice ? <Text accessibilityRole="status" style={styles.notice}>{notice}</Text> : null}
      {error ? <ErrorCard error={error} onRetry={() => setRefreshKey((key) => key + 1)} /> : null}
      {loading && !detail ? (
        <LoadingCard label="Loading report investigation…" />
      ) : detail ? (
        <>
          <Text style={styles.eyebrow}>
            INVESTIGATION · {detail.report.contentType === "message" ? "MESSAGE REPORT" : "MEMBER REPORT"}
          </Text>
          <Text style={styles.title}>Report {detail.report.id.slice(0, 8).toUpperCase()}</Text>
          <Text style={styles.subtitle}>
            {label(detail.report.reason)} · Submitted {formatDate(detail.report.createdAt, true)}
          </Text>
          <View style={styles.card}>
            <Text style={styles.detailHeading}>People and status</Text>
            <DetailLine label="Reporting member" value={detail.report.reporterName} />
            <DetailLine label="Reported member" value={detail.report.reportedMemberName} />
            <DetailLine
              label="Account status"
              value={`${label(detail.report.reportedAccountStatus)}${
                detail.report.reportedBannedUntil
                  ? ` until ${formatDate(detail.report.reportedBannedUntil, true)}`
                  : ""
              }`}
            />
            <DetailLine
              label="Assigned moderator"
              value={detail.report.assignedStaffName ?? "Unassigned"}
            />
            <DetailLine label="Related conversation" value={detail.report.conversationId ?? "Not recorded"} />
            <DetailLine label="Current status" value={label(detail.report.status)} />
            <DetailLine label="Priority" value={label(detail.report.priority)} />
          </View>

          <View style={styles.card}>
            <Text style={styles.detailHeading}>Reported evidence</Text>
            {detail.report.contentType === "message" ? (
              detail.report.reportedMessage ? (
                <View style={styles.evidenceCard}>
                  <Text style={styles.mutedText}>
                    Reported message · {formatDate(detail.report.reportedMessage.createdAt, true)}
                  </Text>
                  <Text style={styles.evidenceText}>{detail.report.reportedMessage.body}</Text>
                </View>
              ) : (
                <Text style={styles.mutedText}>The reported message is no longer available.</Text>
              )
            ) : (
              <Text style={styles.mutedText}>
                This report does not include a linked content attachment.
              </Text>
            )}
            {detail.report.profileEvidence ? (
              <>
                {detail.report.profileEvidence.bio ? (
                  <DetailLine label="Reported member bio" value={detail.report.profileEvidence.bio} />
                ) : null}
                {detail.report.profileEvidence.photos.length ? (
                  <View style={styles.photoGrid}>
                    {detail.report.profileEvidence.photos.map((uri, index) => (
                      <Image
                        accessibilityLabel={`Reported profile photo ${index + 1}`}
                        key={`${uri}-${index}`}
                        source={{ uri }}
                        style={styles.evidenceImage}
                      />
                    ))}
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={styles.disclaimer}>
                Evidence is unavailable or requires moderation management permission.
              </Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.detailHeading}>Investigation history</Text>
            {detail.events.length ? detail.events.map((event) => (
              <View key={event.id} style={styles.historyRow}>
                <Text style={styles.reportTitle}>{label(event.action)}</Text>
                <Text style={styles.mutedText}>
                  {event.actorName} · {formatDate(event.createdAt, true)}
                </Text>
                {typeof event.details.reason === "string" ? (
                  <Text style={styles.mutedText}>{event.details.reason}</Text>
                ) : null}
                {typeof event.details.resolution === "string" ? (
                  <Text style={styles.mutedText}>{event.details.resolution}</Text>
                ) : null}
              </View>
            )) : <Text style={styles.mutedText}>No report history is available.</Text>}
          </View>

          {detail.internalNotes === null ? (
            <View style={styles.card}>
              <Text style={styles.detailHeading}>Internal notes</Text>
              <Text style={styles.mutedText}>
                Internal investigation notes require moderation management permission.
              </Text>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.detailHeading}>Internal notes</Text>
              {detail.internalNotes.map((item) => (
                <View key={item.id} style={styles.historyRow}>
                  <Text style={styles.evidenceText}>{item.note}</Text>
                  <Text style={styles.mutedText}>
                    {item.authorName} · {formatDate(item.createdAt, true)}
                  </Text>
                </View>
              ))}
              {canManage ? (
                <>
                  <TextInput
                    accessibilityLabel="Internal investigation note"
                    maxLength={4000}
                    multiline
                    onChangeText={setNote}
                    placeholder="Add an internal note"
                    placeholderTextColor={COLORS.muted}
                    style={styles.textArea}
                    value={note}
                  />
                  <ActionButton
                    disabled={saving || !note.trim()}
                    label="Add internal note"
                    onPress={() => void addNote()}
                  />
                </>
              ) : null}
            </View>
          )}

          {canManage ? (
            <>
              <View style={styles.card}>
                <Text style={styles.detailHeading}>Case decision</Text>
                <FilterChips
                  label="Status"
                  options={STATUSES}
                  selected={status}
                  onSelect={setStatus}
                />
                <FilterChips
                  label="Priority"
                  options={PRIORITIES}
                  selected={priority}
                  onSelect={setPriority}
                />
                <TextInput
                  accessibilityLabel="Resolution reason or note"
                  maxLength={2000}
                  multiline
                  onChangeText={setResolution}
                  placeholder={finalStatus ? "Final decision reason (required)" : "Resolution note (optional)"}
                  placeholderTextColor={COLORS.muted}
                  style={styles.textArea}
                  value={resolution}
                />
                <ActionButton
                  disabled={
                    saving ||
                    ((status === "resolved" || status === "dismissed") &&
                      !resolution.trim())
                  }
                  label={finalStatus ? "Review final decision" : "Save case decision"}
                  onPress={() => {
                    if (status === "resolved" || status === "dismissed") {
                      setConfirmFinalDecision(true);
                    } else {
                      void saveDecision();
                    }
                  }}
                />
              </View>

              <View style={styles.card}>
                <Text style={styles.detailHeading}>Assignment</Text>
                <View style={styles.chipRow}>
                  <OptionButton
                    label="Unassigned"
                    selected={!detail.report.assignedStaffMemberId}
                    onPress={() => void assignReport(null)}
                  />
                  {assignees.map((assignee) => (
                    <OptionButton
                      key={assignee.id}
                      label={assignee.name}
                      selected={detail.report.assignedStaffMemberId === assignee.id}
                      onPress={() => void assignReport(assignee.id)}
                    />
                  ))}
                </View>
                <ActionButton
                  disabled={
                    saving ||
                    !seniorAssignees.length ||
                    detail.report.status === "resolved" ||
                    detail.report.status === "dismissed"
                  }
                  label="Escalate to administrator"
                  onPress={() => setEscalationOpen(true)}
                />
                {assigneeError ? (
                  <Text accessibilityRole="alert" style={styles.errorText}>
                    {assigneeError}
                  </Text>
                ) : null}
                {!seniorAssignees.length ? (
                  <Text style={styles.mutedText}>No active administrator is available for escalation.</Text>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.card}>
              <Text style={styles.mutedText}>
                Your role can view reports but cannot change case status, assignment,
                priority, escalation, or investigation notes.
              </Text>
            </View>
          )}

          {canSuspend ? (
            <ActionButton
              danger
              disabled={saving}
              label={detail.report.reportedAccountStatus === "suspended"
                ? "Reinstate reported member"
                : "Suspend reported member"}
              onPress={() => setAccountAction(
                detail.report.reportedAccountStatus === "suspended" ? "reinstate" : "suspend",
              )}
            />
          ) : null}
        </>
      ) : null}

      <ActionModal
        visible={confirmFinalDecision}
        title={`${status === "resolved" ? "Resolve" : "Dismiss"} this report?`}
        description="This records a final report decision and its reason in the investigation history."
        busy={saving}
        confirmLabel={status === "resolved" ? "Resolve report" : "Dismiss report"}
        onCancel={() => setConfirmFinalDecision(false)}
        onConfirm={() => void saveDecision()}
      />
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!saving) setEscalationOpen(false);
        }}
        transparent
        visible={escalationOpen}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Escalate report</Text>
            <Text style={styles.mutedText}>
              Escalation sets urgent priority, moves a new report into review, and
              assigns it to an active administrator.
            </Text>
            <TextInput
              accessibilityLabel="Escalation reason"
              maxLength={2000}
              multiline
              onChangeText={setEscalationReason}
              placeholder="Explain why this report needs escalation"
              placeholderTextColor={COLORS.muted}
              style={styles.textArea}
              value={escalationReason}
            />
            <View style={styles.chipRow}>
              {seniorAssignees.map((assignee) => (
                <OptionButton
                  key={assignee.id}
                  label={assignee.name}
                  selected={seniorAssigneeId === assignee.id}
                  onPress={() => setSeniorAssigneeId(assignee.id)}
                />
              ))}
            </View>
            <View style={styles.modalActions}>
              <ActionButton label="Cancel" onPress={() => setEscalationOpen(false)} />
              <ActionButton
                disabled={saving || escalationReason.trim().length < 5 || !seniorAssigneeId}
                label={saving ? "Escalating…" : "Escalate"}
                onPress={() => void escalateReport()}
              />
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!saving) setAccountAction(null);
        }}
        transparent
        visible={accountAction !== null}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {accountAction === "suspend" ? "Suspend reported member?" : "Reinstate reported member?"}
            </Text>
            <Text style={styles.mutedText}>
              The account action is audited. Enter a reason between 10 and 1,000 characters.
            </Text>
            <TextInput
              accessibilityLabel="Reason for account action"
              maxLength={1000}
              multiline
              onChangeText={setAccountReason}
              placeholder="Reason"
              placeholderTextColor={COLORS.muted}
              style={styles.textArea}
              value={accountReason}
            />
            <View style={styles.modalActions}>
              <ActionButton label="Cancel" onPress={() => setAccountAction(null)} />
              <ActionButton
                danger
                disabled={saving || accountReason.trim().length < 10}
                label={saving ? "Saving…" : `Confirm ${accountAction}`}
                onPress={() => void applyAccountAction()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function DetailLine({ label: fieldLabel, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailLine}>
      <Text style={styles.detailLabel}>{fieldLabel}</Text>
      <Text style={styles.detailValue}>{value || "Not recorded"}</Text>
    </View>
  );
}

function OptionButton({
  label: optionLabel,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
        {optionLabel}
      </Text>
    </Pressable>
  );
}

function ActionButton({
  label: buttonLabel,
  onPress,
  disabled = false,
  danger = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        danger && styles.dangerButton,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.actionButtonText, danger && styles.dangerButtonText]}>
        {buttonLabel}
      </Text>
    </Pressable>
  );
}

function ActionModal({
  visible,
  title: modalTitle,
  description,
  busy,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  description: string;
  busy: boolean;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
      transparent
      visible={visible}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{modalTitle}</Text>
          <Text style={styles.mutedText}>{description}</Text>
          <View style={styles.modalActions}>
            <ActionButton disabled={busy} label="Cancel" onPress={onCancel} />
            <ActionButton
              disabled={busy}
              label={busy ? "Saving…" : confirmLabel}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ErrorCard({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorText}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

function LoadingCard({ label: loadingLabel }: { label: string }) {
  return (
    <View style={styles.emptyCard}>
      <ActivityIndicator color={COLORS.accent} />
      <Text style={styles.mutedText}>{loadingLabel}</Text>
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
  backButton: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 20 },
  backText: { color: COLORS.muted, fontSize: 12, fontWeight: "600" },
  eyebrow: { color: COLORS.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1.8 },
  title: { color: COLORS.text, fontSize: 29, fontWeight: "700", marginTop: 7 },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  tabRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 20, marginBottom: 18 },
  tabButton: { minHeight: 44, justifyContent: "center", borderColor: COLORS.border, borderRadius: 18, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 9 },
  tabButtonSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  tabText: { color: COLORS.muted, fontSize: 11, fontWeight: "600" },
  tabTextSelected: { color: COLORS.background },
  iconButton: { marginLeft: "auto", padding: 9 },
  periodRow: { flexDirection: "row", gap: 8, marginTop: 10, marginBottom: 10 },
  rangeText: { color: COLORS.muted, fontSize: 10, marginVertical: 9 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  metric: { flexGrow: 1, flexBasis: "46%", minWidth: 145, backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 15, borderWidth: 1, minHeight: 108, padding: 12 },
  metricLabel: { color: COLORS.muted, fontSize: 10, marginTop: 10 },
  metricValue: { color: COLORS.text, fontSize: 19, fontWeight: "700", marginTop: 4 },
  card: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 16, borderWidth: 1, gap: 12, marginTop: 12, padding: 15 },
  cardNoPadding: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 16, borderWidth: 1, marginTop: 10, overflow: "hidden" },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: "700" },
  detailHeading: { color: COLORS.text, fontSize: 13, fontWeight: "700", marginBottom: 2 },
  categoryRow: { alignItems: "center", borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", justifyContent: "space-between", paddingVertical: 10 },
  categoryName: { color: COLORS.text, fontSize: 11, textTransform: "capitalize" },
  categoryCount: { color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  disclaimer: { borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, color: COLORS.muted, fontSize: 10, lineHeight: 16, paddingTop: 10 },
  headingRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  actionRow: { alignItems: "flex-start", borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 8, justifyContent: "space-between", paddingVertical: 11 },
  flex: { flex: 1, minWidth: 0 },
  linkText: { color: COLORS.accent, fontSize: 10, fontWeight: "700" },
  smallDate: { color: COLORS.muted, fontSize: 9, textAlign: "right" },
  filterGroup: { marginTop: 12 },
  filterLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "700", marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { minHeight: 40, justifyContent: "center", borderColor: COLORS.border, borderRadius: 16, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7 },
  chipSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipText: { color: COLORS.muted, fontSize: 9, fontWeight: "600" },
  chipTextSelected: { color: COLORS.background },
  searchBox: { alignItems: "center", backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 13, borderWidth: 1, flexDirection: "row", gap: 8, marginTop: 12, paddingLeft: 11, paddingRight: 5 },
  searchInput: { color: COLORS.text, flex: 1, fontSize: 11, paddingVertical: 11 },
  searchButton: { backgroundColor: COLORS.accent, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8 },
  searchButtonText: { color: COLORS.background, fontSize: 10, fontWeight: "700" },
  dateFilters: { flexDirection: "row", gap: 8, marginTop: 9 },
  dateInput: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 11, borderWidth: 1, color: COLORS.text, flex: 1, fontSize: 10, paddingHorizontal: 10, paddingVertical: 9 },
  queueSummary: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 18 },
  queueSummaryText: { color: COLORS.muted, fontSize: 10, marginTop: 14 },
  reportRow: { alignItems: "center", borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 8, padding: 12 },
  reportMain: { flex: 1, gap: 4, minWidth: 0 },
  reportTitle: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  mutedText: { color: COLORS.muted, fontSize: 10, lineHeight: 16 },
  badgeStack: { alignItems: "flex-end", gap: 6 },
  badge: { backgroundColor: COLORS.cardRaised, borderRadius: 10, color: COLORS.text, fontSize: 8, overflow: "hidden", paddingHorizontal: 7, paddingVertical: 4, textTransform: "capitalize" },
  warningBadge: { backgroundColor: "#4F4328", color: "#FFE5A1" },
  dangerBadge: { backgroundColor: "#573646", color: "#FFE0E8" },
  emptyCard: { alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16, gap: 10, marginTop: 12, padding: 22 },
  pagination: { alignItems: "center", flexDirection: "row", gap: 16, justifyContent: "center", marginTop: 14 },
  pageButton: { alignItems: "center", backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 11, borderWidth: 1, height: 36, justifyContent: "center", width: 36 },
  disabled: { opacity: 0.4 },
  blockRow: { alignItems: "center", borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 8, padding: 12 },
  notice: { color: COLORS.success, fontSize: 11, marginBottom: 10 },
  errorCard: { backgroundColor: COLORS.card, borderColor: COLORS.alert, borderRadius: 13, borderWidth: 1, gap: 9, marginTop: 12, padding: 12 },
  errorText: { color: COLORS.alert, fontSize: 11, lineHeight: 17 },
  retryText: { color: COLORS.accent, fontSize: 10, fontWeight: "700" },
  detailLine: { gap: 3 },
  detailLabel: { color: COLORS.muted, fontSize: 9, textTransform: "uppercase" },
  detailValue: { color: COLORS.text, fontSize: 11, lineHeight: 17 },
  evidenceCard: { backgroundColor: COLORS.cardRaised, borderRadius: 12, gap: 9, padding: 12 },
  evidenceText: { color: COLORS.text, fontSize: 12, lineHeight: 19 },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  evidenceImage: { aspectRatio: 1, borderRadius: 11, width: "48%" },
  historyRow: { borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, gap: 5, paddingTop: 10 },
  textArea: { backgroundColor: COLORS.background, borderColor: COLORS.border, borderRadius: 11, borderWidth: 1, color: COLORS.text, fontSize: 11, minHeight: 76, padding: 10, textAlignVertical: "top" },
  actionButton: { alignItems: "center", alignSelf: "flex-start", backgroundColor: COLORS.accent, borderRadius: 10, justifyContent: "center", marginTop: 6, minHeight: 38, paddingHorizontal: 13 },
  actionButtonText: { color: COLORS.background, fontSize: 10, fontWeight: "700" },
  dangerButton: { backgroundColor: "#713F50" },
  dangerButtonText: { color: "#FFE6EC" },
  modalBackdrop: { alignItems: "center", backgroundColor: "rgba(10, 10, 20, 0.75)", flex: 1, justifyContent: "center", padding: 18 },
  modalCard: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderRadius: 18, borderWidth: 1, gap: 12, maxWidth: 460, padding: 17, width: "100%" },
  modalTitle: { color: COLORS.text, fontSize: 17, fontWeight: "700" },
  modalActions: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" },
});
