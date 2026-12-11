import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Inbox,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  StickyNote,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { getMyStaffRoleCodes, hasMyStaffPermission } from "../../data/staffAccess";
import {
  addStaffSupportTicketNote,
  assignStaffSupportTicket,
  escalateStaffSupportTicket,
  getStaffSupportAgents,
  getStaffSupportDashboard,
  getStaffSupportTicketDetail,
  getStaffSupportTicketQueue,
  sendStaffSupportReply,
  updateStaffSupportTicket,
  type SupportQueueFilters,
} from "../../data/staffSupport";
import type {
  SupportAgent,
  SupportDashboard,
  SupportTicketCategory,
  SupportTicketDetail,
  SupportTicketPriority,
  SupportTicketRow,
  SupportTicketStatus,
  SupportTicketView,
} from "../../data/staffSupportParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 20;
const PRESETS = [7, 30, 90] as const;
const VIEW_OPTIONS: { label: string; value: SupportTicketView }[] = [
  { label: "All", value: "all" },
  { label: "Unassigned", value: "unassigned" },
  { label: "Mine", value: "mine" },
  { label: "Open", value: "open" },
  { label: "Pending", value: "pending" },
  { label: "Escalated", value: "escalated" },
  { label: "Resolved", value: "resolved" },
  { label: "Closed", value: "closed" },
];
const STATUSES: (SupportTicketStatus | "all")[] = [
  "all",
  "open",
  "pending",
  "resolved",
  "closed",
];
const CATEGORIES: (SupportTicketCategory | "all")[] = [
  "all",
  "account",
  "technical",
  "safety",
  "verification",
  "other",
];
const PRIORITIES: (SupportTicketPriority | "all")[] = [
  "all",
  "urgent",
  "high",
  "normal",
  "low",
];

type DashboardRange = { from: string; to: string };
type QueueFiltersDraft = Omit<SupportQueueFilters, "limit" | "offset">;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Support could not be loaded. Please try again.";
}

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

function makeDashboardRange(days: number): DashboardRange {
  const to = getSouthAfricaDate();
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: from.toISOString().slice(0, 10), to };
}

function initialQueueFilters(): QueueFiltersDraft {
  return {
    view: "all",
    status: "all",
    category: "all",
    priority: "all",
    assigneeId: "",
    from: "",
    to: "",
    search: "",
    sortBy: "updated",
    sortDirection: "desc",
  };
}

function label(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(timestamp);
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return "No data";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = Math.round(minutes % 60);
  if (hours < 24) return `${hours}h ${remainingMinutes}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function MetricCard({
  label: title,
  value,
  icon: Icon,
  note,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  note?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Icon color={COLORS.accent} size={17} />
      </View>
      <Text style={styles.metricLabel}>{title}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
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

function FieldLabel({ children }: { children: string }) {
  return <Text style={styles.fieldLabel}>{children}</Text>;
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
          style={[
            styles.chip,
            selected === option.value && styles.chipSelected,
          ]}
        >
          <Text
            style={[
              styles.chipText,
              selected === option.value && styles.chipTextSelected,
            ]}
          >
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
  retry,
}: {
  title: string;
  message: string;
  retry: () => void;
}) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorTitle}>{title}</Text>
      <Text style={styles.errorText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={styles.retryButton}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

function SupportTicketCard({
  ticket,
  onPress,
}: {
  ticket: SupportTicketRow;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.ticketCard, pressed && styles.cardPressed]}
    >
      <View style={styles.ticketTopRow}>
        <Text style={styles.ticketRef}>#{ticket.id.slice(0, 8).toUpperCase()}</Text>
        <Text style={styles.ticketDate}>{formatTimestamp(ticket.updatedAt)}</Text>
      </View>
      <Text numberOfLines={2} style={styles.ticketSubject}>{ticket.subject}</Text>
      <Text numberOfLines={1} style={styles.ticketMember}>
        {ticket.memberName} · {ticket.email ?? "Email unavailable"}
      </Text>
      <View style={styles.ticketMetaRow}>
        <Text style={styles.ticketMeta}>{label(ticket.category)}</Text>
        <Text style={[styles.ticketBadge, ticket.priority === "urgent" && styles.urgentBadge]}>
          {label(ticket.priority)}
        </Text>
        <Text style={styles.ticketBadge}>{label(ticket.status)}</Text>
        {ticket.escalatedAt ? <Text style={styles.escalatedBadge}>Escalated</Text> : null}
      </View>
      <View style={styles.ticketBottomRow}>
        <Text style={styles.ticketAssignee}>
          {ticket.assignedStaffName ?? "Unassigned"}
        </Text>
        <Text style={styles.ticketReplies}>
          {ticket.replyCount} {ticket.replyCount === 1 ? "message" : "messages"}
        </Text>
      </View>
    </Pressable>
  );
}

export function StaffSupportScreen({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<"overview" | "tickets">("overview");
  const [dashboardRange, setDashboardRange] = useState(() => makeDashboardRange(30));
  const [dashboardDays, setDashboardDays] = useState<number>(30);
  const [dashboard, setDashboard] = useState<SupportDashboard | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [draftFilters, setDraftFilters] = useState(initialQueueFilters);
  const [appliedFilters, setAppliedFilters] = useState(initialQueueFilters);
  const [page, setPage] = useState(0);
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [ticketTotal, setTicketTotal] = useState(0);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportTicketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [permissionLoading, setPermissionLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [permissionRetryKey, setPermissionRetryKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [statusDraft, setStatusDraft] = useState<SupportTicketStatus>("open");
  const [priorityDraft, setPriorityDraft] = useState<SupportTicketPriority>("normal");
  const [assigneeDraft, setAssigneeDraft] = useState("");
  const [seniorAssigneeDraft, setSeniorAssigneeDraft] = useState("");
  const [escalationReason, setEscalationReason] = useState("");
  const [dateFromDraft, setDateFromDraft] = useState("");
  const [dateToDraft, setDateToDraft] = useState("");
  const [filterError, setFilterError] = useState<string | null>(null);

  const seniorAgents = useMemo(
    () => agents.filter((agent) => agent.isSenior),
    [agents],
  );
  const pageCount = Math.max(1, Math.ceil(ticketTotal / PAGE_SIZE));

  useEffect(() => {
    let active = true;
    setPermissionLoading(true);
    setPermissionError(null);
    void Promise.all([
      hasMyStaffPermission("support.manage"),
      getMyStaffRoleCodes(),
    ])
      .then(([managePermission, roleCodes]) => {
        if (!active) return;
        setCanManage(managePermission);
        setIsSuperAdmin(managePermission && roleCodes.includes("super_admin"));
      })
      .catch((error: unknown) => {
        if (active) setPermissionError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setPermissionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [permissionRetryKey]);

  useEffect(() => {
    let active = true;
    setAgentsLoading(true);
    setAgentsError(null);
    void getStaffSupportAgents()
      .then((result) => {
        if (active) setAgents(result.agents);
      })
      .catch((error: unknown) => {
        if (active) setAgentsError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setAgentsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (tab !== "overview") return;
    let active = true;
    setDashboardLoading(true);
    setDashboardError(null);
    void getStaffSupportDashboard(dashboardRange)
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
  }, [dashboardRange, refreshKey, tab]);

  useEffect(() => {
    if (tab !== "tickets" || selectedTicketId) return;
    let active = true;
    setQueueLoading(true);
    setQueueError(null);
    void getStaffSupportTicketQueue({
      ...appliedFilters,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    })
      .then((result) => {
        if (!active) return;
        setTickets(result.tickets);
        setTicketTotal(result.total);
      })
      .catch((error: unknown) => {
        if (active) setQueueError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setQueueLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appliedFilters, page, refreshKey, selectedTicketId, tab]);

  useEffect(() => {
    if (tab !== "tickets" || !selectedTicketId) return;
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    setActionError(null);
    void getStaffSupportTicketDetail(selectedTicketId)
      .then((result) => {
        if (!active) return;
        setDetail(result);
        setStatusDraft(result.status);
        setPriorityDraft(result.priority);
        setAssigneeDraft(result.assignedStaffMemberId ?? "");
      })
      .catch((error: unknown) => {
        if (active) setDetailError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, selectedTicketId, tab]);

  function applyDateRange() {
    if (!isValidDate(dateFromDraft) || !isValidDate(dateToDraft)) {
      setDashboardError("Enter valid dates in YYYY-MM-DD format.");
      return;
    }
    if (dateFromDraft > dateToDraft || dateToDraft > getSouthAfricaDate()) {
      setDashboardError("Choose a valid date range ending today or earlier.");
      return;
    }
    setDashboardDays(0);
    setDashboardRange({ from: dateFromDraft, to: dateToDraft });
  }

  function applyQueueFilters() {
    const from = draftFilters.from.trim();
    const to = draftFilters.to.trim();
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      setFilterError("Enter valid dates in YYYY-MM-DD format.");
      return;
    }
    if ((from && from > getSouthAfricaDate()) || (to && to > getSouthAfricaDate())) {
      setFilterError("Choose dates ending today or earlier.");
      return;
    }
    if (from && to && from > to) {
      setFilterError("The start date must be on or before the end date.");
      return;
    }
    setFilterError(null);
    setPage(0);
    setAppliedFilters({ ...draftFilters, from, to });
  }

  function selectView(view: SupportTicketView) {
    const next = { ...draftFilters, view };
    setDraftFilters(next);
    setAppliedFilters(next);
    setPage(0);
    setFilterError(null);
  }

  function changeFilter<K extends keyof QueueFiltersDraft>(
    key: K,
    value: QueueFiltersDraft[K],
  ) {
    setDraftFilters((current) => ({ ...current, [key]: value }));
  }

  async function runAction(action: () => Promise<void>, success?: () => void) {
    setSaving(true);
    setActionError(null);
    try {
      await action();
      success?.();
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  function refreshCurrent() {
    setRefreshKey((key) => key + 1);
  }

  function openTicket(ticketId: string) {
    setDetail(null);
    setSelectedTicketId(ticketId);
  }

  function closeTicketDetail() {
    setSelectedTicketId(null);
    setDetail(null);
    setActionError(null);
    setRefreshKey((key) => key + 1);
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            colors={[COLORS.accent]}
            onRefresh={refreshCurrent}
            refreshing={dashboardLoading || queueLoading || detailLoading}
            tintColor={COLORS.accent}
          />
        }
      >
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <ArrowLeft color={COLORS.muted} size={18} />
            <Text style={styles.backText}>Staff workspace</Text>
          </Pressable>
          <View style={styles.headerLine}>
            <View>
              <Text style={styles.eyebrow}>STAFF · CUSTOMER CARE</Text>
              <Text style={styles.pageTitle}>
                {selectedTicketId ? "Support ticket" : "Support"}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Refresh support"
              accessibilityRole="button"
              onPress={refreshCurrent}
              style={styles.refreshButton}
            >
              <RefreshCw color={COLORS.accent} size={17} />
            </Pressable>
          </View>
          {!selectedTicketId ? (
            <View style={styles.tabs}>
              {(["overview", "tickets"] as const).map((value) => {
                const current = tab === value;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: current }}
                    key={value}
                    onPress={() => setTab(value)}
                    style={[styles.tab, current && styles.tabSelected]}
                  >
                    {value === "overview" ? (
                      <BarChart3 color={current ? COLORS.background : COLORS.muted} size={15} />
                    ) : (
                      <Inbox color={current ? COLORS.background : COLORS.muted} size={15} />
                    )}
                    <Text style={[styles.tabText, current && styles.tabTextSelected]}>
                      {value === "overview" ? "Overview" : "Tickets"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        {permissionError ? (
          <ErrorCard
            message={permissionError}
            retry={() => setPermissionRetryKey((key) => key + 1)}
            title="Staff permissions could not be verified"
          />
        ) : null}

        {selectedTicketId ? (
          <TicketDetailView
            agents={agents}
            agentsError={agentsError}
            agentsLoading={agentsLoading}
            assigneeDraft={assigneeDraft}
            canManage={canManage}
            detail={detail}
            detailError={detailError}
            detailLoading={detailLoading}
            escalationReason={escalationReason}
            internalNote={internalNote}
            isSuperAdmin={isSuperAdmin}
            onAddNote={() => {
              if (!detail) return;
              void runAction(
                () => addStaffSupportTicketNote(detail.id, internalNote),
                () => setInternalNote(""),
              );
            }}
            onAssign={() => {
              if (!detail) return;
              void runAction(() =>
                assignStaffSupportTicket(detail.id, assigneeDraft || null),
              );
            }}
            onBack={closeTicketDetail}
            onEscalate={() => {
              if (!detail || !seniorAssigneeDraft) return;
              void runAction(
                () => escalateStaffSupportTicket({
                  ticketId: detail.id,
                  reason: escalationReason,
                  seniorAssigneeId: seniorAssigneeDraft,
                }),
                () => {
                  setEscalationReason("");
                  setSeniorAssigneeDraft("");
                },
              );
            }}
            onInternalNoteChange={setInternalNote}
            onPriorityChange={setPriorityDraft}
            onRefresh={refreshCurrent}
            onReply={() => {
              if (!detail) return;
              void runAction(
                () => sendStaffSupportReply(detail.id, reply),
                () => setReply(""),
              );
            }}
            onReplyChange={setReply}
            onSaveControls={() => {
              if (!detail) return;
              void runAction(() =>
                updateStaffSupportTicket({
                  ticketId: detail.id,
                  status: statusDraft,
                  priority: priorityDraft,
                }),
              );
            }}
            onSeniorAssigneeChange={setSeniorAssigneeDraft}
            onStatusChange={setStatusDraft}
            onEscalationReasonChange={setEscalationReason}
            onAssigneeChange={setAssigneeDraft}
            priorityDraft={priorityDraft}
            reply={reply}
            saving={saving || permissionLoading}
            selectedSeniorAssignee={seniorAssigneeDraft}
            statusDraft={statusDraft}
            actionError={actionError}
          />
        ) : tab === "overview" ? (
          <SupportOverview
            dashboard={dashboard}
            dashboardDays={dashboardDays}
            dashboardError={dashboardError}
            dashboardLoading={dashboardLoading}
            dashboardRange={dashboardRange}
            onApplyDateRange={applyDateRange}
            onDateFromChange={setDateFromDraft}
            onDateToChange={setDateToDraft}
            onPreset={(days) => {
              setDashboardDays(days);
              const nextRange = makeDashboardRange(days);
              setDashboardRange(nextRange);
              setDateFromDraft(nextRange.from);
              setDateToDraft(nextRange.to);
            }}
            onRetry={refreshCurrent}
            dateFrom={dateFromDraft}
            dateTo={dateToDraft}
          />
        ) : (
          <SupportQueue
            agents={agents}
            agentsError={agentsError}
            draftFilters={draftFilters}
            filterError={filterError}
            loading={queueLoading}
            onApplyFilters={applyQueueFilters}
            onChangeFilter={changeFilter}
            onOpenTicket={openTicket}
            onPageChange={setPage}
            onSelectView={selectView}
            page={page}
            pageCount={pageCount}
            tickets={tickets}
            total={ticketTotal}
            error={queueError}
            onRetry={refreshCurrent}
          />
        )}
      </ScrollView>
    </View>
  );
}

function SupportOverview({
  dashboard,
  dashboardDays,
  dashboardError,
  dashboardLoading,
  dashboardRange,
  onApplyDateRange,
  onDateFromChange,
  onDateToChange,
  onPreset,
  onRetry,
  dateFrom,
  dateTo,
}: {
  dashboard: SupportDashboard | null;
  dashboardDays: number;
  dashboardError: string | null;
  dashboardLoading: boolean;
  dashboardRange: DashboardRange;
  onApplyDateRange: () => void;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onPreset: (days: number) => void;
  onRetry: () => void;
  dateFrom: string;
  dateTo: string;
}) {
  useEffect(() => {
    onDateFromChange(dashboardRange.from);
    onDateToChange(dashboardRange.to);
  }, [dashboardRange, onDateFromChange, onDateToChange]);

  return (
    <View>
      <Text style={styles.introText}>
        Support workload, response performance, and agent activity.
      </Text>
      <View style={styles.panel}>
        <View style={styles.panelHeading}>
          <Text style={styles.panelLabel}>REPORTING PERIOD</Text>
          {dashboardLoading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
        </View>
        <View style={styles.presetRow}>
          {PRESETS.map((days) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: dashboardDays === days }}
              key={days}
              onPress={() => onPreset(days)}
              style={[styles.presetButton, dashboardDays === days && styles.presetSelected]}
            >
              <Text style={[styles.presetText, dashboardDays === days && styles.presetTextSelected]}>
                {days} days
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.dateFields}>
          <View style={styles.dateField}>
            <FieldLabel>From (YYYY-MM-DD)</FieldLabel>
            <TextInput
              autoCapitalize="none"
              onChangeText={onDateFromChange}
              placeholder="2026-01-01"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={dateFrom}
            />
          </View>
          <View style={styles.dateField}>
            <FieldLabel>To (YYYY-MM-DD)</FieldLabel>
            <TextInput
              autoCapitalize="none"
              onChangeText={onDateToChange}
              placeholder="2026-01-31"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={dateTo}
            />
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={onApplyDateRange} style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>Apply date range</Text>
        </Pressable>
        <Text style={styles.helperText}>
          {dashboardRange.from} to {dashboardRange.to} · South African time
        </Text>
      </View>

      {dashboardError ? (
        <ErrorCard
          message={dashboardError}
          retry={onRetry}
          title="Support metrics could not be loaded"
        />
      ) : null}
      {!dashboard && dashboardLoading ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.loadingText}>Loading support metrics…</Text>
        </View>
      ) : null}
      {dashboard ? (
        <>
          <View style={styles.updatedRow}>
            <Text style={styles.helperText}>Updated {formatTimestamp(dashboard.generatedAt)}</Text>
            <Text style={styles.helperText}>From existing support records</Text>
          </View>
          <SectionTitle title="Ticket workload" subtitle="Current ticket status and urgency." />
          <View style={styles.metricGrid}>
            <MetricCard icon={Inbox} label="Total tickets" value={dashboard.tickets.total.toLocaleString("en-ZA")} />
            <MetricCard icon={MessageCircle} label="Open" value={dashboard.tickets.open.toLocaleString("en-ZA")} />
            <MetricCard icon={Clock3} label="Pending" value={dashboard.tickets.pending.toLocaleString("en-ZA")} />
            <MetricCard icon={Check} label="Resolved" value={dashboard.tickets.resolved.toLocaleString("en-ZA")} />
            <MetricCard icon={AlertTriangle} label="Escalated" value={dashboard.tickets.escalated.toLocaleString("en-ZA")} />
            <MetricCard icon={ArrowUpRight} label="Urgent open" value={dashboard.tickets.urgentOpen.toLocaleString("en-ZA")} />
            <MetricCard icon={Inbox} label="Received today" value={dashboard.tickets.receivedToday.toLocaleString("en-ZA")} />
            <MetricCard
              icon={Clock3}
              label="Overdue"
              value={dashboard.tickets.overdue === null ? "Not configured" : dashboard.tickets.overdue.toLocaleString("en-ZA")}
              note={dashboard.tickets.overdue === null ? "No support SLA is configured." : undefined}
            />
          </View>

          <SectionTitle title="Response performance" />
          <View style={styles.twoColumnRow}>
            <MetricCard icon={Clock3} label="Average first response" value={formatDuration(dashboard.averageFirstResponseMinutes)} />
            <MetricCard icon={Check} label="Average resolution" value={formatDuration(dashboard.averageResolutionMinutes)} />
          </View>
          <Text style={styles.helperText}>
            Based on recorded staff replies and resolved status events. No SLA or overdue-ticket data is configured.
          </Text>

          <SectionTitle title="Tickets by category" />
          <BreakdownCard
            rows={dashboard.categoryBreakdown.map((row) => ({
              label: label(row.category),
              count: row.count,
            }))}
          />
          <SectionTitle title="Tickets by priority" />
          <BreakdownCard
            rows={dashboard.priorityBreakdown.map((row) => ({
              label: label(row.priority),
              count: row.count,
            }))}
          />
          <SectionTitle title="Agent workload" />
          <View style={styles.panel}>
            {dashboard.agentWorkload.length ? dashboard.agentWorkload.map((agent) => (
              <View key={agent.agentId} style={styles.agentWorkloadRow}>
                <Text numberOfLines={1} style={styles.agentName}>{agent.agentName}</Text>
                <Text style={styles.agentWorkloadCount}>{agent.openCount} active</Text>
              </View>
            )) : (
              <Text style={styles.emptyText}>No active staff have support-agent permission.</Text>
            )}
          </View>
        </>
      ) : null}
    </View>
  );
}

function BreakdownCard({ rows }: { rows: { label: string; count: number }[] }) {
  return (
    <View style={styles.panel}>
      {rows.length ? rows.map((row) => (
        <View key={row.label} style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{row.label}</Text>
          <Text style={styles.breakdownCount}>{row.count.toLocaleString("en-ZA")}</Text>
        </View>
      )) : <Text style={styles.emptyText}>No tickets in this range.</Text>}
    </View>
  );
}

function SupportQueue({
  agents,
  agentsError,
  draftFilters,
  filterError,
  loading,
  onApplyFilters,
  onChangeFilter,
  onOpenTicket,
  onPageChange,
  onSelectView,
  page,
  pageCount,
  tickets,
  total,
  error,
  onRetry,
}: {
  agents: SupportAgent[];
  agentsError: string | null;
  draftFilters: QueueFiltersDraft;
  filterError: string | null;
  loading: boolean;
  onApplyFilters: () => void;
  onChangeFilter: <K extends keyof QueueFiltersDraft>(
    key: K,
    value: QueueFiltersDraft[K],
  ) => void;
  onOpenTicket: (id: string) => void;
  onPageChange: (page: number) => void;
  onSelectView: (view: SupportTicketView) => void;
  page: number;
  pageCount: number;
  tickets: SupportTicketRow[];
  total: number;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <View>
      <Text style={styles.introText}>
        Review conversations and manage tickets using the existing support workflow.
      </Text>
      <View style={styles.panel}>
        <View style={styles.panelHeading}>
          <Text style={styles.panelLabel}>SAVED VIEWS</Text>
          {loading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
        </View>
        <FilterChips
          options={VIEW_OPTIONS}
          selected={draftFilters.view}
          onSelect={onSelectView}
        />

        <FieldLabel>Search tickets</FieldLabel>
        <View style={styles.searchRow}>
          <Search color={COLORS.muted} size={17} />
          <TextInput
            autoCapitalize="none"
            maxLength={120}
            onChangeText={(value) => onChangeFilter("search", value)}
            onSubmitEditing={onApplyFilters}
            placeholder="Ticket ID, subject, member, or email"
            placeholderTextColor={COLORS.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={draftFilters.search}
          />
        </View>

        <View style={styles.filterGroup}>
          <FieldLabel>Status</FieldLabel>
          <FilterChips
            options={STATUSES.map((value) => ({ label: label(value), value }))}
            selected={draftFilters.status}
            onSelect={(value) => onChangeFilter("status", value)}
          />
        </View>
        <View style={styles.filterGroup}>
          <FieldLabel>Category</FieldLabel>
          <FilterChips
            options={CATEGORIES.map((value) => ({ label: label(value), value }))}
            selected={draftFilters.category}
            onSelect={(value) => onChangeFilter("category", value)}
          />
        </View>
        <View style={styles.filterGroup}>
          <FieldLabel>Priority</FieldLabel>
          <FilterChips
            options={PRIORITIES.map((value) => ({ label: label(value), value }))}
            selected={draftFilters.priority}
            onSelect={(value) => onChangeFilter("priority", value)}
          />
        </View>

        <FieldLabel>Assigned staff member</FieldLabel>
        {agentsError ? (
          <Text style={styles.errorText}>{agentsError}</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {[{ id: "", name: "All staff" }, ...agents].map((agent) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: draftFilters.assigneeId === agent.id }}
                  key={agent.id || "all"}
                  onPress={() => onChangeFilter("assigneeId", agent.id)}
                  style={[
                    styles.chip,
                    draftFilters.assigneeId === agent.id && styles.chipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      draftFilters.assigneeId === agent.id && styles.chipTextSelected,
                    ]}
                  >
                    {agent.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        )}

        <View style={styles.dateFields}>
          <View style={styles.dateField}>
            <FieldLabel>From (YYYY-MM-DD)</FieldLabel>
            <TextInput
              autoCapitalize="none"
              onChangeText={(value) => onChangeFilter("from", value)}
              placeholder="Optional"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={draftFilters.from}
            />
          </View>
          <View style={styles.dateField}>
            <FieldLabel>To (YYYY-MM-DD)</FieldLabel>
            <TextInput
              autoCapitalize="none"
              onChangeText={(value) => onChangeFilter("to", value)}
              placeholder="Optional"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={draftFilters.to}
            />
          </View>
        </View>
        <FieldLabel>Sort by</FieldLabel>
        <FilterChips
          options={[
            { label: "Recently updated", value: "updated" },
            { label: "Newest", value: "newest" },
            { label: "Oldest", value: "oldest" },
            { label: "Priority", value: "priority" },
          ]}
          selected={draftFilters.sortBy}
          onSelect={(value) => onChangeFilter("sortBy", value)}
        />
        {filterError ? <Text accessibilityRole="alert" style={styles.errorText}>{filterError}</Text> : null}
        <Pressable accessibilityRole="button" onPress={onApplyFilters} style={styles.primaryButton}>
          <Search color={COLORS.background} size={15} />
          <Text style={styles.primaryButtonText}>Apply filters</Text>
        </Pressable>
        <Text style={styles.helperText}>
          Showing {tickets.length ? page * PAGE_SIZE + 1 : 0}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total} tickets
        </Text>
      </View>

      {error ? (
        <ErrorCard message={error} retry={onRetry} title="Ticket queue could not be loaded" />
      ) : null}
      {loading && !tickets.length ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.loadingText}>Loading ticket queue…</Text>
        </View>
      ) : tickets.length ? (
        <>
          <View style={styles.ticketList}>
            {tickets.map((ticket) => (
              <SupportTicketCard
                key={ticket.id}
                onPress={() => onOpenTicket(ticket.id)}
                ticket={ticket}
              />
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
          <Inbox color={COLORS.muted} size={25} />
          <Text style={styles.emptyTitle}>No tickets match</Text>
          <Text style={styles.emptyText}>Try another saved view or adjust the filters.</Text>
        </View>
      ) : null}
    </View>
  );
}

function TicketDetailView({
  agents,
  agentsError,
  agentsLoading,
  assigneeDraft,
  canManage,
  detail,
  detailError,
  detailLoading,
  escalationReason,
  internalNote,
  isSuperAdmin,
  onAddNote,
  onAssign,
  onBack,
  onEscalate,
  onInternalNoteChange,
  onPriorityChange,
  onRefresh,
  onReply,
  onReplyChange,
  onSaveControls,
  onSeniorAssigneeChange,
  onStatusChange,
  onEscalationReasonChange,
  onAssigneeChange,
  priorityDraft,
  reply,
  saving,
  selectedSeniorAssignee,
  statusDraft,
  actionError,
}: {
  agents: SupportAgent[];
  agentsError: string | null;
  agentsLoading: boolean;
  assigneeDraft: string;
  canManage: boolean;
  detail: SupportTicketDetail | null;
  detailError: string | null;
  detailLoading: boolean;
  escalationReason: string;
  internalNote: string;
  isSuperAdmin: boolean;
  onAddNote: () => void;
  onAssign: () => void;
  onBack: () => void;
  onEscalate: () => void;
  onInternalNoteChange: (value: string) => void;
  onPriorityChange: (value: SupportTicketPriority) => void;
  onRefresh: () => void;
  onReply: () => void;
  onReplyChange: (value: string) => void;
  onSaveControls: () => void;
  onSeniorAssigneeChange: (value: string) => void;
  onStatusChange: (value: SupportTicketStatus) => void;
  onEscalationReasonChange: (value: string) => void;
  onAssigneeChange: (value: string) => void;
  priorityDraft: SupportTicketPriority;
  reply: string;
  saving: boolean;
  selectedSeniorAssignee: string;
  statusDraft: SupportTicketStatus;
  actionError: string | null;
}) {
  const statusOptions: SupportTicketStatus[] = ["open", "pending", "resolved", "closed"];
  const priorityOptions: SupportTicketPriority[] = ["urgent", "high", "normal", "low"];
  const seniorAgents = agents.filter((agent) => agent.isSenior);

  return (
    <View style={styles.detailWrap}>
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
        <ArrowLeft color={COLORS.muted} size={17} />
        <Text style={styles.backText}>Ticket inbox</Text>
      </Pressable>
      {detailError ? (
        <ErrorCard message={detailError} retry={onRefresh} title="Ticket could not be loaded" />
      ) : null}
      {detailLoading && !detail ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.loadingText}>Loading conversation…</Text>
        </View>
      ) : null}
      {detail ? (
        <>
          <View style={styles.panel}>
            <View style={styles.detailHeadingRow}>
              <View style={styles.detailHeading}>
                <Text style={styles.ticketRef}>Ticket #{detail.id.slice(0, 8).toUpperCase()}</Text>
                <Text style={styles.detailSubject}>{detail.subject}</Text>
                <Text style={styles.helperText}>
                  {label(detail.category)} · Submitted {formatTimestamp(detail.createdAt)}
                </Text>
              </View>
              <Pressable accessibilityLabel="Refresh ticket" accessibilityRole="button" onPress={onRefresh} style={styles.refreshButton}>
                <RefreshCw color={COLORS.accent} size={16} />
              </Pressable>
            </View>
            <View style={styles.ticketMetaRow}>
              <Text style={styles.ticketBadge}>{label(detail.status)}</Text>
              <Text style={[styles.ticketBadge, detail.priority === "urgent" && styles.urgentBadge]}>
                {label(detail.priority)} priority
              </Text>
              {detail.escalatedAt ? <Text style={styles.escalatedBadge}>Escalated</Text> : null}
            </View>
            <View style={styles.detailInfoGrid}>
              <DetailInfo label="Member" value={detail.memberName} subvalue={detail.email ?? "Email unavailable"} />
              <DetailInfo label="Assigned agent" value={detail.assignedStaffName ?? "Unassigned"} />
              <DetailInfo label="Last update" value={formatTimestamp(detail.updatedAt)} />
              <DetailInfo label="Last response" value={formatTimestamp(detail.lastResponseAt)} />
            </View>
          </View>

          {actionError ? <Text accessibilityRole="alert" style={styles.actionError}>{actionError}</Text> : null}
          <View style={styles.panel}>
            <View style={styles.panelHeading}>
              <MessageCircle color={COLORS.accent} size={17} />
              <Text style={styles.panelTitle}>Member conversation</Text>
            </View>
            <MessageCard
              body={detail.message}
              createdAt={detail.createdAt}
              senderName={`${detail.memberName} · Initial request`}
              staff={false}
            />
            {detail.messages.map((message) => (
              <MessageCard
                key={message.id}
                body={message.body}
                createdAt={message.createdAt}
                senderName={message.senderName}
                staff={message.sender === "staff"}
              />
            ))}
            {canManage && detail.status !== "closed" ? (
              <View style={styles.formSection}>
                <FieldLabel>Reply to member</FieldLabel>
                <TextInput
                  maxLength={4000}
                  multiline
                  onChangeText={onReplyChange}
                  placeholder="Write a customer-facing response…"
                  placeholderTextColor={COLORS.muted}
                  style={[styles.input, styles.multilineInput]}
                  value={reply}
                />
                <View style={styles.formFooter}>
                  <Text style={styles.helperText}>This reply is visible to the member.</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving || !reply.trim()}
                    onPress={onReply}
                    style={[styles.primaryButton, (saving || !reply.trim()) && styles.disabled]}
                  >
                    {saving ? <ActivityIndicator color={COLORS.background} size="small" /> : <Send color={COLORS.background} size={15} />}
                    <Text style={styles.primaryButtonText}>Send reply</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>

          {canManage ? (
            <View style={[styles.panel, styles.notesPanel]}>
              <View style={styles.panelHeading}>
                <StickyNote color={COLORS.accent} size={17} />
                <Text style={styles.panelTitle}>Internal staff notes</Text>
              </View>
              <Text style={styles.helperText}>Private to authorized support staff. Never sent to the member.</Text>
              <TextInput
                maxLength={4000}
                multiline
                onChangeText={onInternalNoteChange}
                placeholder="Add investigation context or handover notes…"
                placeholderTextColor={COLORS.muted}
                style={[styles.input, styles.multilineInput]}
                value={internalNote}
              />
              <Pressable
                accessibilityRole="button"
                disabled={saving || !internalNote.trim()}
                onPress={onAddNote}
                style={[styles.secondaryButton, (saving || !internalNote.trim()) && styles.disabled]}
              >
                {saving ? <ActivityIndicator color={COLORS.accent} size="small" /> : <Check color={COLORS.accent} size={15} />}
                <Text style={styles.secondaryButtonText}>Save private note</Text>
              </Pressable>
              {detail.internalNotes === null ? (
                <Text style={styles.helperText}>You do not have permission to view internal notes.</Text>
              ) : detail.internalNotes.length ? detail.internalNotes.map((note) => (
                <View key={note.id} style={styles.noteCard}>
                  <Text style={styles.noteAuthor}>{note.authorName} · {formatTimestamp(note.createdAt)}</Text>
                  <Text style={styles.messageBody}>{note.note}</Text>
                </View>
              )) : <Text style={styles.emptyText}>No internal notes yet.</Text>}
            </View>
          ) : null}

          {isSuperAdmin ? (
            <>
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Ticket controls</Text>
                <FieldLabel>Status</FieldLabel>
                <FilterChips
                  options={statusOptions.map((value) => ({ label: label(value), value }))}
                  selected={statusDraft}
                  onSelect={onStatusChange}
                />
                <FieldLabel>Priority</FieldLabel>
                <FilterChips
                  options={priorityOptions.map((value) => ({ label: label(value), value }))}
                  selected={priorityDraft}
                  onSelect={onPriorityChange}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || (statusDraft === detail.status && priorityDraft === detail.priority)}
                  onPress={onSaveControls}
                  style={[
                    styles.primaryButton,
                    (saving || (statusDraft === detail.status && priorityDraft === detail.priority)) && styles.disabled,
                  ]}
                >
                  <Check color={COLORS.background} size={15} />
                  <Text style={styles.primaryButtonText}>Save ticket changes</Text>
                </Pressable>
                <Text style={styles.helperText}>Available status values reflect the existing database schema.</Text>
              </View>

              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Assignment</Text>
                <Text style={styles.helperText}>Only active staff with support management permission can be assigned.</Text>
                {agentsError ? <Text style={styles.errorText}>{agentsError}</Text> : null}
                {agentsLoading ? <ActivityIndicator color={COLORS.accent} /> : null}
                <FilterChips
                  options={[
                    { label: "Unassigned", value: "" },
                    ...agents.map((agent) => ({
                      label: `${agent.name} · ${agent.workload}`,
                      value: agent.id,
                    })),
                  ]}
                  selected={assigneeDraft}
                  onSelect={onAssigneeChange}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || assigneeDraft === (detail.assignedStaffMemberId ?? "")}
                  onPress={onAssign}
                  style={[
                    styles.secondaryButton,
                    (saving || assigneeDraft === (detail.assignedStaffMemberId ?? "")) && styles.disabled,
                  ]}
                >
                  <Check color={COLORS.accent} size={15} />
                  <Text style={styles.secondaryButtonText}>Save assignment</Text>
                </Pressable>
              </View>

              <View style={styles.panel}>
                <View style={styles.panelHeading}>
                  <ShieldAlert color={COLORS.alert} size={17} />
                  <Text style={styles.panelTitle}>Escalate to administrator</Text>
                </View>
                {seniorAgents.length ? (
                  <>
                    <FilterChips
                      options={[
                        { label: "Choose administrator", value: "" },
                        ...seniorAgents.map((agent) => ({ label: agent.name, value: agent.id })),
                      ]}
                      selected={selectedSeniorAssignee}
                      onSelect={onSeniorAssigneeChange}
                    />
                    <TextInput
                      maxLength={2000}
                      multiline
                      onChangeText={onEscalationReasonChange}
                      placeholder="Reason for escalation (5–2,000 characters)"
                      placeholderTextColor={COLORS.muted}
                      style={[styles.input, styles.multilineInput]}
                      value={escalationReason}
                    />
                    <Pressable
                      accessibilityRole="button"
                      disabled={saving || !selectedSeniorAssignee || escalationReason.trim().length < 5 || detail.status === "resolved" || detail.status === "closed" || Boolean(detail.escalatedAt)}
                      onPress={onEscalate}
                      style={[
                        styles.dangerButton,
                        (saving || !selectedSeniorAssignee || escalationReason.trim().length < 5 || detail.status === "resolved" || detail.status === "closed" || Boolean(detail.escalatedAt)) && styles.disabled,
                      ]}
                    >
                      <ArrowUpRight color={COLORS.alert} size={16} />
                      <Text style={styles.dangerButtonText}>Escalate ticket</Text>
                    </Pressable>
                  </>
                ) : (
                  <Text style={styles.emptyText}>No active administrator with support permissions is available.</Text>
                )}
              </View>
            </>
          ) : null}

          <View style={styles.panel}>
            <View style={styles.panelHeading}>
              <Clock3 color={COLORS.accent} size={17} />
              <Text style={styles.panelTitle}>Ticket history</Text>
            </View>
            {detail.events.length ? detail.events.map((event) => (
              <View key={event.id} style={styles.eventRow}>
                <Text style={styles.eventTitle}>{label(event.action)}</Text>
                <Text style={styles.helperText}>{event.actorName} · {formatTimestamp(event.createdAt)}</Text>
                {event.oldStatus !== event.newStatus && event.newStatus ? (
                  <Text style={styles.eventDetail}>Status: {event.oldStatus ? label(event.oldStatus) : "—"} → {label(event.newStatus)}</Text>
                ) : null}
                {event.oldPriority !== event.newPriority && event.newPriority ? (
                  <Text style={styles.eventDetail}>Priority: {event.oldPriority ? label(event.oldPriority) : "—"} → {label(event.newPriority)}</Text>
                ) : null}
                {typeof event.details.reason === "string" ? (
                  <Text style={styles.eventDetail}>{event.details.reason}</Text>
                ) : null}
              </View>
            )) : <Text style={styles.emptyText}>No ticket history is recorded.</Text>}
          </View>
        </>
      ) : null}
    </View>
  );
}

function MessageCard({
  body,
  createdAt,
  senderName,
  staff,
}: {
  body: string;
  createdAt: string;
  senderName: string;
  staff: boolean;
}) {
  return (
    <View style={[styles.messageCard, staff && styles.staffMessageCard]}>
      <View style={styles.messageTopRow}>
        <Text style={[styles.messageSender, staff && styles.staffMessageSender]}>{senderName}</Text>
        <Text style={styles.messageTime}>{formatTimestamp(createdAt)}</Text>
      </View>
      <Text style={styles.messageBody}>{body}</Text>
    </View>
  );
}

function DetailInfo({
  label: title,
  value,
  subvalue,
}: {
  label: string;
  value: string;
  subvalue?: string;
}) {
  return (
    <View style={styles.detailInfo}>
      <Text style={styles.detailInfoLabel}>{title}</Text>
      <Text style={styles.detailInfoValue}>{value}</Text>
      {subvalue ? <Text style={styles.detailInfoSubvalue}>{subvalue}</Text> : null}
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
  header: { marginBottom: 18 },
  backButton: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 6 },
  backText: { color: COLORS.muted, fontSize: 12, fontWeight: "600" },
  headerLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  eyebrow: { color: COLORS.accent, fontSize: 9, fontWeight: "800", letterSpacing: 1.8 },
  pageTitle: { color: COLORS.text, fontSize: 27, fontWeight: "700", letterSpacing: -0.5, marginTop: 5 },
  refreshButton: { width: 40, height: 40, borderRadius: 13, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", gap: 8, marginTop: 18 },
  tab: { flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  tabSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  tabText: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  tabTextSelected: { color: COLORS.background },
  introText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginBottom: 16 },
  panel: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 17, padding: 14, marginBottom: 12 },
  panelHeading: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 13 },
  panelLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.4 },
  panelTitle: { color: COLORS.text, fontSize: 14, fontWeight: "700", flex: 1 },
  presetRow: { flexDirection: "row", gap: 7, marginBottom: 12 },
  presetButton: { borderWidth: 1, borderColor: COLORS.border, paddingVertical: 8, paddingHorizontal: 11, borderRadius: 9 },
  presetSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  presetText: { color: COLORS.muted, fontSize: 11, fontWeight: "600" },
  presetTextSelected: { color: COLORS.background },
  dateFields: { flexDirection: "row", gap: 8, marginTop: 11 },
  dateField: { flex: 1 },
  fieldLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "600", marginBottom: 6, marginTop: 9 },
  input: { minHeight: 42, borderRadius: 10, borderColor: COLORS.border, borderWidth: 1, color: COLORS.text, backgroundColor: COLORS.background, paddingHorizontal: 11, paddingVertical: 9, fontSize: 12 },
  multilineInput: { minHeight: 94, textAlignVertical: "top", marginTop: 8 },
  secondaryButton: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12, marginTop: 10 },
  secondaryButtonText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  primaryButton: { minHeight: 46, borderRadius: 11, backgroundColor: COLORS.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 14, marginTop: 12 },
  primaryButtonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
  dangerButton: { minHeight: 46, borderRadius: 11, borderWidth: 1, borderColor: COLORS.alert, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 },
  dangerButtonText: { color: COLORS.alert, fontSize: 11, fontWeight: "700" },
  helperText: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 7 },
  updatedRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", marginBottom: 5 },
  sectionTitleWrap: { marginTop: 18, marginBottom: 9 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: "700" },
  sectionSubtitle: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  metricCard: { flexGrow: 1, flexBasis: "46%", minWidth: 145, minHeight: 112, backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 15, padding: 12, marginBottom: 9 },
  metricIcon: { width: 29, height: 29, borderRadius: 9, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  metricLabel: { color: COLORS.muted, fontSize: 10, marginTop: 9 },
  metricValue: { color: COLORS.text, fontSize: 20, fontWeight: "700", marginTop: 3 },
  metricNote: { color: COLORS.muted, fontSize: 9, lineHeight: 13, marginTop: 4 },
  twoColumnRow: { flexDirection: "row", justifyContent: "space-between" },
  breakdownRow: { minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth },
  breakdownLabel: { color: COLORS.muted, fontSize: 11 },
  breakdownCount: { color: COLORS.text, fontWeight: "700", fontSize: 12 },
  agentWorkloadRow: { minHeight: 39, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth },
  agentName: { color: COLORS.text, flex: 1, fontSize: 11, fontWeight: "600" },
  agentWorkloadCount: { color: COLORS.muted, fontSize: 10, fontWeight: "600" },
  chipRow: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 3 },
  chip: { minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, paddingHorizontal: 10 },
  chipSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipText: { color: COLORS.muted, fontSize: 10, fontWeight: "600" },
  chipTextSelected: { color: COLORS.background, fontWeight: "800" },
  filterGroup: { marginTop: 5 },
  searchRow: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 12, paddingVertical: 8 },
  ticketList: { gap: 9, marginTop: 2 },
  ticketCard: { backgroundColor: COLORS.card, borderColor: COLORS.border, borderWidth: 1, borderRadius: 15, padding: 13 },
  cardPressed: { opacity: 0.75 },
  ticketTopRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  ticketRef: { color: COLORS.accent, fontSize: 9, fontWeight: "800", letterSpacing: 0.7 },
  ticketDate: { color: COLORS.muted, fontSize: 9 },
  ticketSubject: { color: COLORS.text, fontSize: 13, fontWeight: "700", lineHeight: 18, marginTop: 8 },
  ticketMember: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  ticketMetaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 10 },
  ticketMeta: { color: COLORS.muted, fontSize: 10, marginRight: 2 },
  ticketBadge: { overflow: "hidden", borderRadius: 7, backgroundColor: COLORS.cardRaised, color: COLORS.muted, fontSize: 9, fontWeight: "700", paddingHorizontal: 7, paddingVertical: 4 },
  urgentBadge: { backgroundColor: "#57394F", color: COLORS.alert },
  escalatedBadge: { overflow: "hidden", borderRadius: 7, backgroundColor: "#514531", color: COLORS.amber, fontSize: 9, fontWeight: "700", paddingHorizontal: 7, paddingVertical: 4 },
  ticketBottomRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9, marginTop: 10 },
  ticketAssignee: { color: COLORS.muted, fontSize: 10 },
  ticketReplies: { color: COLORS.muted, fontSize: 9 },
  pagination: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginVertical: 14 },
  paginationButton: { width: 36, height: 36, borderRadius: 10, backgroundColor: COLORS.cardRaised, alignItems: "center", justifyContent: "center" },
  paginationText: { color: COLORS.muted, fontSize: 11, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  emptyCard: { alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 24, marginTop: 8 },
  emptyTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700", marginTop: 10 },
  emptyText: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  loadingCard: { alignItems: "center", backgroundColor: COLORS.card, borderRadius: 16, padding: 26, marginTop: 10 },
  loadingText: { color: COLORS.muted, fontSize: 11, marginTop: 11 },
  errorCard: { backgroundColor: COLORS.card, borderColor: COLORS.alert, borderWidth: 1, borderRadius: 15, padding: 14, marginBottom: 12 },
  errorTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700" },
  errorText: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
  retryButton: { alignSelf: "flex-start", backgroundColor: COLORS.accent, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, marginTop: 10 },
  retryText: { color: COLORS.background, fontSize: 10, fontWeight: "700" },
  detailWrap: { paddingBottom: 20 },
  detailHeadingRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  detailHeading: { flex: 1 },
  detailSubject: { color: COLORS.text, fontSize: 18, fontWeight: "700", lineHeight: 24, marginTop: 7 },
  detailInfoGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 14, borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 8 },
  detailInfo: { width: "50%", paddingVertical: 7, paddingRight: 7 },
  detailInfoLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "700", textTransform: "uppercase" },
  detailInfoValue: { color: COLORS.text, fontSize: 11, marginTop: 4 },
  detailInfoSubvalue: { color: COLORS.muted, fontSize: 9, marginTop: 3 },
  messageCard: { backgroundColor: COLORS.background, borderRadius: 12, padding: 12, marginTop: 9 },
  staffMessageCard: { borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.cardRaised, marginLeft: 10 },
  messageTopRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6 },
  messageSender: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  staffMessageSender: { color: COLORS.accent },
  messageTime: { color: COLORS.muted, fontSize: 9 },
  messageBody: { color: COLORS.text, fontSize: 11, lineHeight: 17, marginTop: 8 },
  formSection: { borderTopColor: COLORS.border, borderTopWidth: 1, marginTop: 14, paddingTop: 8 },
  formFooter: { alignItems: "flex-end", gap: 4 },
  notesPanel: { borderColor: "#6A5D91" },
  noteCard: { borderRadius: 10, backgroundColor: COLORS.cardRaised, padding: 10, marginTop: 10 },
  noteAuthor: { color: COLORS.muted, fontSize: 9, fontWeight: "600" },
  eventRow: { borderLeftWidth: 1, borderLeftColor: COLORS.border, paddingLeft: 11, paddingBottom: 12, marginLeft: 4, marginTop: 4 },
  eventTitle: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  eventDetail: { color: COLORS.muted, fontSize: 10, lineHeight: 14, marginTop: 4 },
  actionError: { color: COLORS.alert, fontSize: 11, lineHeight: 16, marginBottom: 10 },
});
