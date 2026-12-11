import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import * as WebBrowser from "expo-web-browser";
import {
  BadgeCheck,
  Check,
  Clock3,
  FileCheck2,
  FileImage,
  RefreshCw,
  Search,
  ShieldAlert,
  StickyNote,
  Users,
  X,
  type LucideIcon,
} from "lucide-react-native";
import {
  addVerificationInternalNote,
  getVerificationAgents,
  getVerificationDetail,
  getVerificationEvidenceUrl,
  getVerificationOverview,
  getVerificationQueue,
  manageVerificationSubmission,
} from "../../data/staffVerification";
import type {
  VerificationAction,
  VerificationAgent,
  VerificationDetail,
  VerificationEvidence,
  VerificationOverview,
  VerificationQueuePage,
  VerificationQueueStatus,
  VerificationStatus,
  VerificationSubmission,
} from "../../data/staffVerificationParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 20;

const VIEWS = [
  { label: "Overview", value: "overview" },
  { label: "Pending", value: "pending" },
  { label: "Approved", value: "approved" },
  { label: "Rejected", value: "rejected" },
  { label: "Resubmissions", value: "resubmissions" },
  { label: "History", value: "history" },
] as const;

type VerificationView = (typeof VIEWS)[number]["value"];

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Verification data could not be loaded. Please try again.";
}

function formatLabel(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isVerificationView(value: string): value is VerificationView {
  return VIEWS.some((item) => item.value === value);
}

function statusColor(status: VerificationStatus) {
  if (status === "pending") return COLORS.amber;
  if (status === "in_review") return COLORS.accent;
  if (status === "approved") return COLORS.success;
  if (status === "rejected") return COLORS.alert;
  return COLORS.muted;
}

function ChoiceChips({
  options,
  selected,
  onSelect,
}: {
  options: readonly { label: string; value: string }[];
  selected: string;
  onSelect: (value: string) => void;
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

function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function MetricCard({
  label,
  value,
  icon: Icon,
  onPress,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  onPress?: () => void;
}) {
  const content = (
    <>
      <View style={styles.metricIcon}>
        <Icon color={COLORS.accent} size={17} />
      </View>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value.toLocaleString("en-ZA")}</Text>
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.metricCard}>
      {content}
    </Pressable>
  ) : (
    <View style={styles.metricCard}>{content}</View>
  );
}

function StatusPill({ status }: { status: VerificationStatus }) {
  return (
    <View style={[styles.statusPill, { borderColor: `${statusColor(status)}88` }]}>
      <Text style={[styles.statusText, { color: statusColor(status) }]}>
        {formatLabel(status)}
      </Text>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text selectable style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function InlineNotice({ text, danger = false }: { text: string; danger?: boolean }) {
  return (
    <View style={[styles.inlineNotice, danger && styles.inlineNoticeDanger]}>
      <Text style={[styles.inlineNoticeText, danger && styles.inlineNoticeDangerText]}>
        {text}
      </Text>
    </View>
  );
}

export function StaffVerificationScreen({
  canManage,
  canViewEvidence,
  onBack,
}: {
  canManage: boolean;
  canViewEvidence: boolean;
  onBack: () => void;
}) {
  const [view, setView] = useState<VerificationView>("overview");
  const [overview, setOverview] = useState<VerificationOverview | null>(null);
  const [queue, setQueue] = useState<VerificationQueuePage | null>(null);
  const [agents, setAgents] = useState<VerificationAgent[]>([]);
  const [queueAssigneeId, setQueueAssigneeId] = useState("");
  const [detailAssigneeId, setDetailAssigneeId] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VerificationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNotice, setDetailNotice] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [evidenceBusyId, setEvidenceBusyId] = useState<string | null>(null);
  const [signedEvidence, setSignedEvidence] = useState<
    Record<string, { url: string; expiresAt: number }>
  >({});
  const [pendingDecision, setPendingDecision] = useState<
    "approve" | "reject" | "request_resubmission" | null
  >(null);
  const [reason, setReason] = useState("");
  const [noteDraft, setNoteDraft] = useState("");

  const statusFilter: VerificationQueueStatus = useMemo(() => {
    if (view === "pending") return "active";
    if (view === "approved") return "approved";
    if (view === "rejected") return "rejected";
    if (view === "resubmissions") return "resubmission_requested";
    return "all";
  }, [view]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    async function load() {
      if (view === "overview") {
        const result = await getVerificationOverview();
        if (active) setOverview(result);
        return;
      }
      const [queueResult, reviewerList] = await Promise.all([
        getVerificationQueue({
          status: statusFilter,
          search,
          assigneeId: queueAssigneeId,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
        getVerificationAgents(),
      ]);
      if (active) {
        setQueue(queueResult);
        setAgents(reviewerList);
      }
    }
    void load()
      .catch((loadError: unknown) => {
        if (active) setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, queueAssigneeId, refreshKey, search, statusFilter, view]);

  useEffect(() => {
    if (!submissionId) return;
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    async function load(id: string) {
      const result = await getVerificationDetail(id);
      if (active) {
        setDetail(result);
        setDetailAssigneeId(result.submission.assigned_staff_member_id ?? "");
      }
    }
    void load(submissionId)
      .catch((loadError: unknown) => {
        if (active) {
          setDetail(null);
          setDetailError(getErrorMessage(loadError));
        }
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, submissionId]);

  function applySearch() {
    setPage(0);
    setSearch(searchDraft.trim());
  }

  function openDetails(id: string) {
    setReason("");
    setNoteDraft("");
    setDetail(null);
    setDetailError(null);
    setDetailNotice(null);
    setSignedEvidence({});
    setPendingDecision(null);
    setSubmissionId(id);
  }

  function closeDetails() {
    setSubmissionId(null);
    setDetail(null);
    setDetailError(null);
    setDetailNotice(null);
    setSignedEvidence({});
    setPendingDecision(null);
    setReason("");
    setNoteDraft("");
  }

  async function performAction(
    action: VerificationAction,
    actionReason?: string,
    assignedStaffMemberId?: string | null,
  ) {
    if (!submissionId) return;
    if (
      (action === "reject" || action === "request_resubmission") &&
      (!actionReason?.trim() || actionReason.trim().length > 1000)
    ) {
      setDetailError("Enter a member-facing explanation (up to 1,000 characters).");
      return;
    }
    setActionBusy(true);
    setDetailError(null);
    setDetailNotice(null);
    try {
      await manageVerificationSubmission({
        submissionId,
        action,
        reason: actionReason,
        assignedStaffMemberId,
      });
      setDetailNotice("Verification workflow updated.");
      setReason("");
      setRefreshKey((key) => key + 1);
    } catch (actionError) {
      setDetailError(getErrorMessage(actionError));
    } finally {
      setActionBusy(false);
    }
  }

  async function submitInternalNote() {
    if (!submissionId) return;
    if (!noteDraft.trim() || noteDraft.trim().length > 4000) {
      setDetailError("Internal notes must contain 1–4,000 characters.");
      return;
    }
    setActionBusy(true);
    setDetailError(null);
    setDetailNotice(null);
    try {
      await addVerificationInternalNote(submissionId, noteDraft);
      setNoteDraft("");
      setDetailNotice("Private staff note added.");
      setRefreshKey((key) => key + 1);
    } catch (noteError) {
      setDetailError(getErrorMessage(noteError));
    } finally {
      setActionBusy(false);
    }
  }

  async function getEvidenceLink(evidence: VerificationEvidence) {
    if (!submissionId || !canViewEvidence) return;
    setEvidenceBusyId(evidence.id);
    setDetailError(null);
    try {
      const { signedUrl, expiresIn } = await getVerificationEvidenceUrl(
        submissionId,
        evidence.id,
      );
      setSignedEvidence((current) => ({
        ...current,
        [evidence.id]: {
          url: signedUrl,
          expiresAt: Date.now() + expiresIn * 1000,
        },
      }));
    } catch (evidenceError) {
      setDetailError(getErrorMessage(evidenceError));
    } finally {
      setEvidenceBusyId(null);
    }
  }

  async function openEvidence(evidenceId: string) {
    const link = signedEvidence[evidenceId];
    if (!link || link.expiresAt <= Date.now()) {
      setSignedEvidence((current) => {
        const next = { ...current };
        delete next[evidenceId];
        return next;
      });
      setDetailError("This secure evidence link expired. Request a new link.");
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(link.url);
    } catch (openError) {
      setDetailError(getErrorMessage(openError));
    }
  }

  const openCount = queue?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(openCount / PAGE_SIZE));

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
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <Text style={styles.backText}>‹  Staff workspace</Text>
          </Pressable>
          <View style={styles.titleRow}>
            <View style={styles.titleIcon}>
              <BadgeCheck color={COLORS.accent} size={19} />
            </View>
            <View style={styles.titleText}>
              <Text style={styles.eyebrow}>MEMBER VERIFICATION</Text>
              <Text style={styles.pageTitle}>
                {VIEWS.find((item) => item.value === view)?.label ?? "Verification"}
              </Text>
            </View>
            {loading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
            <Pressable
              accessibilityLabel="Refresh verification data"
              accessibilityRole="button"
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.refreshButton}
            >
              <RefreshCw color={COLORS.muted} size={17} />
            </Pressable>
          </View>
          <Text style={styles.bodyText}>
            Review evidence privately, record staff-only notes, and communicate decisions to members.
          </Text>
        </View>

        <ChoiceChips
          onSelect={(value) => {
            if (isVerificationView(value)) setView(value);
            setPage(0);
            setError(null);
          }}
          options={VIEWS}
          selected={view}
        />

        <View style={styles.importantNotice}>
          <ShieldAlert color={COLORS.amber} size={17} />
          <Text style={styles.importantNoticeText}>
            Member evidence upload is not connected yet. The current mobile selfie flow stays on-device, so submissions appear here only after the separate upload integration is implemented.
          </Text>
        </View>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Verification data could not be loaded</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setRefreshKey((key) => key + 1)} style={styles.retryButton}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {view === "overview" && overview ? (
          <OverviewView
            onOpen={openDetails}
            onViewSelect={(nextView) => {
              setView(nextView);
              setPage(0);
              setError(null);
            }}
            overview={overview}
          />
        ) : null}
        {view !== "overview" ? (
          <QueueView
            agents={agents}
            assigneeId={queueAssigneeId}
            loading={loading}
            onAssigneeChange={(value) => {
              setQueueAssigneeId(value);
              setPage(0);
            }}
            onOpen={openDetails}
            onPageChange={setPage}
            onSearch={applySearch}
            page={page}
            queue={queue}
            searchDraft={searchDraft}
            setSearchDraft={setSearchDraft}
            totalPages={totalPages}
            view={view}
          />
        ) : null}
      </ScrollView>

      <VerificationDetailModal
        actionBusy={actionBusy}
        assigneeId={detailAssigneeId}
        canManage={canManage}
        canViewEvidence={canViewEvidence}
        detail={detail}
        detailError={detailError}
        detailLoading={detailLoading}
        detailNotice={detailNotice}
        evidenceBusyId={evidenceBusyId}
        noteDraft={noteDraft}
        onAddNote={() => void submitInternalNote()}
        onAssigneeChange={setDetailAssigneeId}
        onClose={closeDetails}
        onGetEvidenceLink={(evidence) => void getEvidenceLink(evidence)}
        onOpenEvidence={(evidenceId) => void openEvidence(evidenceId)}
        onReasonChange={setReason}
        onRefresh={() => setRefreshKey((key) => key + 1)}
        onRetry={() => setRefreshKey((key) => key + 1)}
        onSubmitAction={(action, actionReason, assignedStaffMemberId) => {
          if (action === "approve" || action === "reject" || action === "request_resubmission") {
            setPendingDecision(action);
            return;
          }
          void performAction(action, actionReason, assignedStaffMemberId);
        }}
        onCancelDecision={() => setPendingDecision(null)}
        onConfirmDecision={() => {
          if (!pendingDecision) return;
          const action = pendingDecision;
          setPendingDecision(null);
          void performAction(
            action,
            action === "approve" ? undefined : reason,
          );
        }}
        onNoteChange={setNoteDraft}
        reason={reason}
        reviewerOptions={agents}
        signedEvidence={signedEvidence}
        pendingDecision={pendingDecision}
        submissionId={submissionId}
      />
    </View>
  );
}

function OverviewView({
  overview,
  onOpen,
  onViewSelect,
}: {
  overview: VerificationOverview;
  onOpen: (id: string) => void;
  onViewSelect: (view: VerificationView) => void;
}) {
  const metrics: { label: string; value: number; icon: LucideIcon; view: VerificationView }[] = [
    { label: "Pending", value: overview.pending, icon: Clock3, view: "pending" },
    { label: "In review", value: overview.in_review, icon: FileCheck2, view: "pending" },
    { label: "Approved", value: overview.approved, icon: BadgeCheck, view: "approved" },
    { label: "Rejected", value: overview.rejected, icon: X, view: "rejected" },
    { label: "Resubmissions", value: overview.resubmissions, icon: RefreshCw, view: "resubmissions" },
  ];
  return (
    <View style={styles.section}>
      <View style={styles.metricGrid}>
        {metrics.map((metric) => (
          <MetricCard
            icon={metric.icon}
            key={metric.label}
            label={metric.label}
            onPress={() => onViewSelect(metric.view)}
            value={metric.value}
          />
        ))}
      </View>
      <View style={styles.summaryGrid}>
        <Card>
          <SectionTitle title="Recent submissions" subtitle={`${overview.total} total submissions`} />
          {overview.recent.length ? overview.recent.map((submission) => (
            <SubmissionCard key={submission.id} onOpen={onOpen} submission={submission} />
          )) : (
            <Text style={styles.emptyText}>No verification submissions have been received yet.</Text>
          )}
        </Card>
        <Card>
          <View style={styles.rowTitle}>
            <Clock3 color={COLORS.accent} size={17} />
            <Text style={styles.cardTitle}>Review performance</Text>
          </View>
          <Text style={styles.averageValue}>
            {overview.average_review_minutes === null
              ? "—"
              : `${overview.average_review_minutes} min`}
          </Text>
          <Text style={styles.cardSubtitle}>Average time to a recorded decision</Text>
          <View style={styles.divider} />
          <Text style={styles.cardTitle}>Open assignments</Text>
          {overview.agent_workload.length ? overview.agent_workload.slice(0, 6).map((agent) => (
            <View key={agent.id} style={styles.workloadRow}>
              <Text style={styles.workloadName} numberOfLines={1}>{agent.name}</Text>
              <Text style={styles.workloadCount}>{agent.open_count}</Text>
            </View>
          )) : <Text style={styles.emptyText}>No active verification reviewers.</Text>}
        </Card>
      </View>
    </View>
  );
}

function SubmissionCard({
  submission,
  onOpen,
}: {
  submission: Pick<
    VerificationSubmission,
    "id" | "user_id" | "verification_type" | "status" | "submitted_at" | "member_name"
  >;
  onOpen: (id: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onOpen(submission.id)}
      style={styles.submissionCard}
    >
      <View style={styles.cardHeadingRow}>
        <View style={styles.titleText}>
          <Text style={styles.cardTitle}>{submission.member_name}</Text>
          <Text style={styles.cardSubtitle}>
            {formatLabel(submission.verification_type)} · {submission.id.slice(0, 8).toUpperCase()}
          </Text>
        </View>
        <StatusPill status={submission.status} />
      </View>
      <Text style={styles.smallMutedText}>Submitted {formatDate(submission.submitted_at)}</Text>
      <Text style={styles.openText}>Open submission ›</Text>
    </Pressable>
  );
}

function QueueView({
  view,
  queue,
  agents,
  assigneeId,
  setSearchDraft,
  searchDraft,
  onSearch,
  onAssigneeChange,
  onPageChange,
  page,
  totalPages,
  loading,
  onOpen,
}: {
  view: Exclude<VerificationView, "overview">;
  queue: VerificationQueuePage | null;
  agents: VerificationAgent[];
  assigneeId: string;
  setSearchDraft: (value: string) => void;
  searchDraft: string;
  onSearch: () => void;
  onAssigneeChange: (value: string) => void;
  onPageChange: (page: number) => void;
  page: number;
  totalPages: number;
  loading: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.searchRow}>
        <Search color={COLORS.muted} size={17} />
        <TextInput
          accessibilityLabel="Search verification members or IDs"
          autoCapitalize="none"
          onChangeText={setSearchDraft}
          onSubmitEditing={onSearch}
          placeholder="Search member or user ID"
          placeholderTextColor={COLORS.muted}
          returnKeyType="search"
          style={styles.searchInput}
          value={searchDraft}
        />
        <Pressable accessibilityRole="button" onPress={onSearch} style={styles.searchButton}>
          <Text style={styles.searchButtonText}>Search</Text>
        </Pressable>
      </View>
      <SectionTitle title="Reviewer" />
      <ChoiceChips
        onSelect={onAssigneeChange}
        options={[
          { label: "All reviewers", value: "" },
          ...agents.map((agent) => ({ label: agent.name, value: agent.id })),
        ]}
        selected={assigneeId}
      />
      <Text style={styles.smallMutedText}>
        {queue?.total ?? 0} submissions · {view === "history" ? "All statuses" : formatLabel(view)}
      </Text>
      {queue?.submissions.length ? (
        queue.submissions.map((submission) => (
          <SubmissionCard
            key={submission.id}
            onOpen={onOpen}
            submission={submission}
          />
        ))
      ) : !loading ? (
        <Card>
          <View style={styles.emptyState}>
            <FileCheck2 color={COLORS.muted} size={26} />
            <Text style={styles.cardTitle}>No submissions found</Text>
            <Text style={styles.emptyText}>
              Try another search or check back when members submit verification.
            </Text>
          </View>
        </Card>
      ) : null}
      {queue ? (
        <View style={styles.pagination}>
          <Text style={styles.smallMutedText}>Page {page + 1} of {totalPages}</Text>
          <View style={styles.paginationButtons}>
            <Pressable
              accessibilityRole="button"
              disabled={page === 0 || loading}
              onPress={() => onPageChange(Math.max(0, page - 1))}
              style={[styles.searchButton, (page === 0 || loading) && styles.disabledButton]}
            >
              <Text style={styles.searchButtonText}>Previous</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={(page + 1) * PAGE_SIZE >= queue.total || loading}
              onPress={() => onPageChange(page + 1)}
              style={[
                styles.searchButton,
                ((page + 1) * PAGE_SIZE >= queue.total || loading) && styles.disabledButton,
              ]}
            >
              <Text style={styles.searchButtonText}>Next</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function VerificationDetailModal({
  submissionId,
  detail,
  detailLoading,
  detailError,
  detailNotice,
  actionBusy,
  evidenceBusyId,
  canManage,
  canViewEvidence,
  reviewerOptions,
  assigneeId,
  reason,
  noteDraft,
  onAssigneeChange,
  onReasonChange,
  onNoteChange,
  onSubmitAction,
  onAddNote,
  onOpenEvidence,
  onGetEvidenceLink,
  signedEvidence,
  pendingDecision,
  onCancelDecision,
  onConfirmDecision,
  onRefresh,
  onRetry,
  onClose,
}: {
  submissionId: string | null;
  detail: VerificationDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  detailNotice: string | null;
  actionBusy: boolean;
  evidenceBusyId: string | null;
  canManage: boolean;
  canViewEvidence: boolean;
  reviewerOptions: VerificationAgent[];
  assigneeId: string;
  reason: string;
  noteDraft: string;
  onAssigneeChange: (value: string) => void;
  onReasonChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onSubmitAction: (
    action: VerificationAction,
    reason?: string,
    assignedStaffMemberId?: string | null,
  ) => void;
  onAddNote: () => void;
  onOpenEvidence: (evidenceId: string) => void;
  onGetEvidenceLink: (evidence: VerificationEvidence) => void;
  signedEvidence: Record<string, { url: string; expiresAt: number }>;
  pendingDecision: "approve" | "reject" | "request_resubmission" | null;
  onCancelDecision: () => void;
  onConfirmDecision: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const submission = detail?.submission;
  const canDecide = canManage &&
    (submission?.status === "pending" || submission?.status === "in_review") &&
    (detail?.evidence.length ?? 0) > 0;
  const reviewerChoices = [
    { label: "Unassigned", value: "" },
    ...reviewerOptions.map((agent) => ({ label: agent.name, value: agent.id })),
  ];

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      visible={submissionId !== null}
    >
      <View style={styles.modalScreen}>
        <View style={styles.modalHeader}>
          <View style={styles.titleText}>
            <Text style={styles.eyebrow}>VERIFICATION SUBMISSION</Text>
            <Text style={styles.modalTitle}>
              {submission ? submission.id.slice(0, 8).toUpperCase() : "Submission"}
            </Text>
          </View>
          {detailLoading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
          <Pressable
            accessibilityLabel="Refresh verification submission"
            accessibilityRole="button"
            disabled={actionBusy}
            onPress={onRefresh}
            style={styles.modalIconButton}
          >
            <RefreshCw color={COLORS.muted} size={17} />
          </Pressable>
          <Pressable accessibilityLabel="Close verification submission" onPress={onClose} style={styles.modalIconButton}>
            <X color={COLORS.text} size={20} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.modalContent}>
          {detailError ? (
            <View accessibilityRole="alert" style={styles.errorCard}>
              <Text style={styles.errorText}>{detailError}</Text>
              <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {detailNotice ? <InlineNotice text={detailNotice} /> : null}
          {detailLoading && !detail ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={COLORS.accent} size="large" />
              <Text style={styles.emptyText}>Loading verification details…</Text>
            </View>
          ) : null}
          {submission ? (
            <>
              <View style={styles.card}>
                <View style={styles.cardHeadingRow}>
                  <View style={styles.titleText}>
                    <Text style={styles.cardTitle}>{submission.member_name}</Text>
                    <Text style={styles.cardSubtitle}>
                      {formatLabel(submission.verification_type)} · Submitted {formatDate(submission.submitted_at)}
                    </Text>
                  </View>
                  <StatusPill status={submission.status} />
                </View>
                <DetailRow label="Member ID" value={submission.user_id} />
              </View>

              <Card>
                <SectionTitle
                  title="Submitted evidence"
                  subtitle="Private files use a signed link that expires after three minutes. Evidence access is audited."
                />
                {detail.evidence.length ? detail.evidence.map((evidence) => (
                  <View key={evidence.id} style={styles.evidenceRow}>
                    <View style={styles.evidenceIcon}>
                      {evidence.content_type === "application/pdf"
                        ? <FileCheck2 color={COLORS.accent} size={17} />
                        : <FileImage color={COLORS.accent} size={17} />}
                    </View>
                    <View style={styles.titleText}>
                      <Text style={styles.cardTitle}>
                        {evidence.content_type.split("/")[1].toUpperCase()} evidence
                      </Text>
                      <Text style={styles.cardSubtitle}>
                        {formatFileSize(evidence.file_size_bytes)} · {formatDate(evidence.created_at)}
                      </Text>
                    </View>
                    {canViewEvidence ? (
                      evidenceBusyId === evidence.id ? (
                        <ActivityIndicator color={COLORS.accent} size="small" />
                      ) : signedEvidence[evidence.id]?.expiresAt &&
                        signedEvidence[evidence.id].expiresAt > Date.now() ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => onOpenEvidence(evidence.id)}
                          style={styles.secondaryButton}
                        >
                          <Text style={styles.secondaryButtonText}>Open securely</Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => onGetEvidenceLink(evidence)}
                          style={styles.secondaryButton}
                        >
                          <Text style={styles.secondaryButtonText}>
                            {signedEvidence[evidence.id] ? "Renew link" : "Get secure link"}
                          </Text>
                        </Pressable>
                      )
                    ) : (
                      <Text style={styles.permissionHint}>Evidence access restricted</Text>
                    )}
                  </View>
                )) : (
                  <Text style={styles.emptyText}>No evidence is attached to this submission.</Text>
                )}
              </Card>

              <Card>
                <SectionTitle title="Member and account" />
                <DetailRow label="Account status" value={formatLabel(submission.account_status)} />
                <DetailRow label="Photo status" value={formatLabel(submission.photo_status ?? "not_started")} />
                <DetailRow label="Identity status" value={formatLabel(submission.identity_status ?? "not_started")} />
                <DetailRow label="Email verified" value={submission.email_verified ? "Yes" : "No"} />
                <DetailRow label="Reviewer" value={submission.assigned_staff_name ?? "Unassigned"} />
                {submission.member_message ? (
                  <View style={styles.memberMessage}>
                    <Text style={styles.memberMessageLabel}>Last message to member</Text>
                    <Text style={styles.memberMessageText}>{submission.member_message}</Text>
                  </View>
                ) : null}
              </Card>

              {canManage ? (
                <Card>
                  <SectionTitle title="Review controls" />
                  {submission.status === "pending" || submission.status === "in_review" ? (
                    <>
                      <Text style={styles.fieldLabel}>Assign reviewer</Text>
                      <ChoiceChips
                        onSelect={onAssigneeChange}
                        options={reviewerChoices}
                        selected={assigneeId}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={actionBusy || assigneeId === (submission.assigned_staff_member_id ?? "")}
                        onPress={() => onSubmitAction("assign", undefined, assigneeId || null)}
                        style={[
                          styles.secondaryButton,
                          (actionBusy || assigneeId === (submission.assigned_staff_member_id ?? "")) && styles.disabledButton,
                        ]}
                      >
                        <Text style={styles.secondaryButtonText}>Save reviewer assignment</Text>
                      </Pressable>
                      {detail.evidence.length === 0 ? (
                        <InlineNotice text="Review decisions are unavailable until evidence is attached." />
                      ) : null}
                      <View style={styles.actionButtonRow}>
                        {submission.status === "pending" ? (
                          <ActionButton
                            disabled={actionBusy || detail.evidence.length === 0}
                            label="Start review"
                            onPress={() => onSubmitAction("start_review")}
                            tone="secondary"
                          />
                        ) : null}
                        <ActionButton
                          disabled={actionBusy || !canDecide}
                          label="Approve"
                          onPress={() => onSubmitAction("approve")}
                          tone="success"
                        />
                      </View>
                      <Text style={styles.fieldLabel}>
                        Member-facing reason for rejection or resubmission
                      </Text>
                      <TextInput
                        accessibilityLabel="Member-facing verification reason"
                        maxLength={1000}
                        multiline
                        onChangeText={onReasonChange}
                        placeholder="Explain what needs attention. This message is visible to the member."
                        placeholderTextColor={COLORS.muted}
                        style={[styles.textInput, styles.multilineInput]}
                        value={reason}
                      />
                      <View style={styles.actionButtonRow}>
                        <ActionButton
                          disabled={actionBusy || !canDecide || !reason.trim()}
                          label="Reject"
                          onPress={() => onSubmitAction("reject", reason)}
                          tone="danger"
                        />
                        <ActionButton
                          disabled={actionBusy || !canDecide || !reason.trim()}
                          label="Request resubmission"
                          onPress={() => onSubmitAction("request_resubmission", reason)}
                          tone="secondary"
                        />
                      </View>
                    </>
                  ) : (
                    <Text style={styles.emptyText}>This submission has reached a final review state.</Text>
                  )}
                </Card>
              ) : null}

              {canManage ? (
                <Card>
                  <SectionTitle
                    title="Internal staff notes"
                    subtitle="Private to authorized staff and never sent to the member."
                  />
                  {detail.internal_notes?.length ? detail.internal_notes.map((item) => (
                    <View key={item.id} style={styles.noteCard}>
                      <Text style={styles.noteText}>{item.note}</Text>
                      <Text style={styles.cardSubtitle}>
                        {item.author_name} · {formatDate(item.created_at)}
                      </Text>
                    </View>
                  )) : <Text style={styles.emptyText}>No internal notes yet.</Text>}
                  <TextInput
                    accessibilityLabel="Add internal verification note"
                    maxLength={4000}
                    multiline
                    onChangeText={onNoteChange}
                    placeholder="Add context for other authorized reviewers…"
                    placeholderTextColor={COLORS.muted}
                    style={[styles.textInput, styles.multilineInput]}
                    value={noteDraft}
                  />
                  <ActionButton
                    disabled={actionBusy || !noteDraft.trim()}
                    label={actionBusy ? "Saving…" : "Add internal note"}
                    onPress={onAddNote}
                    tone="secondary"
                  />
                </Card>
              ) : null}

              <Card>
                <SectionTitle title="Submission history" />
                {detail.events.length ? detail.events.map((event) => (
                  <View key={event.id} style={styles.historyRow}>
                    <Clock3 color={COLORS.muted} size={15} />
                    <View style={styles.titleText}>
                      <Text style={styles.cardTitle}>{formatLabel(event.action)}</Text>
                      <Text style={styles.cardSubtitle}>
                        {event.actor_name} · {formatDate(event.created_at)}
                      </Text>
                      {event.member_message ? (
                        <Text style={styles.historyMessage}>{event.member_message}</Text>
                      ) : null}
                    </View>
                  </View>
                )) : <Text style={styles.emptyText}>No staff actions recorded yet.</Text>}
                {detail.status_history.length ? (
                  <>
                    <View style={styles.divider} />
                    <Text style={styles.cardTitle}>Verification status changes</Text>
                    {detail.status_history.map((item, index) => (
                      <DetailRow
                        key={`${item.changed_at}-${index}`}
                        label={`${formatLabel(item.old_status ?? "not_started")} → ${formatLabel(item.new_status)}`}
                        value={formatDate(item.changed_at)}
                      />
                    ))}
                  </>
                ) : null}
              </Card>

              <Card>
                <SectionTitle title="Previous attempts" />
                {detail.attempts.length > 1 ? detail.attempts.map((attempt) => (
                  <View key={attempt.id} style={styles.attemptRow}>
                    <View style={styles.titleText}>
                      <Text style={styles.cardTitle}>{formatLabel(attempt.status)}</Text>
                      <Text style={styles.cardSubtitle}>{formatDate(attempt.submitted_at)}</Text>
                      {attempt.member_message ? (
                        <Text style={styles.historyMessage}>{attempt.member_message}</Text>
                      ) : null}
                    </View>
                    {attempt.reviewed_at ? (
                      <Text style={styles.smallMutedText}>Reviewed {formatDate(attempt.reviewed_at)}</Text>
                    ) : null}
                  </View>
                )) : <Text style={styles.emptyText}>No previous attempts are recorded.</Text>}
              </Card>
            </>
          ) : null}
        </ScrollView>
        {pendingDecision ? (
          <View style={styles.confirmBackdrop}>
            <View accessibilityRole="alert" style={styles.confirmCard}>
              <Text style={styles.cardTitle}>
                {pendingDecision === "approve"
                  ? "Approve verification?"
                  : pendingDecision === "reject"
                    ? "Reject verification?"
                    : "Request new evidence?"}
              </Text>
              <Text style={styles.cardSubtitle}>
                {pendingDecision === "approve"
                  ? "This records a final approval decision for this submission."
                  : pendingDecision === "reject"
                    ? "The rejection reason will be sent to the member."
                    : "The resubmission request and reason will be sent to the member."}
              </Text>
              <View style={styles.actionButtonRow}>
                <ActionButton
                  disabled={actionBusy}
                  label="Cancel"
                  onPress={onCancelDecision}
                  tone="secondary"
                />
                <ActionButton
                  disabled={actionBusy}
                  label={pendingDecision === "approve" ? "Approve" : "Confirm"}
                  onPress={onConfirmDecision}
                  tone={pendingDecision === "reject" ? "danger" : "success"}
                />
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function ActionButton({
  label,
  onPress,
  disabled,
  tone,
}: {
  label: string;
  onPress: () => void;
  disabled: boolean;
  tone: "secondary" | "success" | "danger";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        tone === "success" && styles.successButton,
        tone === "danger" && styles.dangerButton,
        tone === "secondary" && styles.secondaryActionButton,
        disabled && styles.disabledButton,
      ]}
    >
      {tone === "success" ? <Check color={COLORS.background} size={16} /> : null}
      <Text
        style={[
          styles.actionButtonText,
          tone === "success" && styles.successButtonText,
          tone === "danger" && styles.dangerButtonText,
          tone === "secondary" && styles.secondaryActionText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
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
    gap: 16,
  },
  header: { gap: 12 },
  backButton: { alignSelf: "flex-start", paddingVertical: 5 },
  backText: { color: COLORS.accent, fontSize: 13, fontWeight: "600" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  titleIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: "#383457",
    alignItems: "center",
    justifyContent: "center",
  },
  titleText: { flex: 1, gap: 3 },
  eyebrow: { color: COLORS.accent, fontSize: 10, fontWeight: "700", letterSpacing: 1.4 },
  pageTitle: { color: COLORS.text, fontSize: 28, fontWeight: "700", marginTop: 2 },
  bodyText: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  refreshButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  chipRow: { gap: 8, paddingRight: 8, paddingVertical: 3 },
  chip: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipSelected: { backgroundColor: "#494269", borderColor: COLORS.accent },
  chipText: { color: COLORS.muted, fontSize: 11, fontWeight: "600" },
  chipTextSelected: { color: COLORS.text },
  section: { gap: 12 },
  sectionTitleWrap: { gap: 4, marginBottom: 8 },
  sectionTitle: { color: COLORS.text, fontSize: 15, fontWeight: "700" },
  sectionSubtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  importantNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#39364B",
    borderWidth: 1,
    borderColor: "#69604A",
    borderRadius: 13,
    padding: 12,
  },
  importantNoticeText: { flex: 1, color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metricCard: {
    flexGrow: 1,
    flexBasis: "46%",
    minWidth: 145,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    padding: 14,
    gap: 7,
  },
  metricIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "#3A3858",
    alignItems: "center",
    justifyContent: "center",
  },
  metricLabel: { color: COLORS.muted, fontSize: 11 },
  metricValue: { color: COLORS.text, fontSize: 19, fontWeight: "700" },
  summaryGrid: { gap: 12 },
  card: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    padding: 15,
    gap: 11,
  },
  cardHeadingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardTitle: { color: COLORS.text, fontSize: 13, fontWeight: "700" },
  cardSubtitle: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  rowTitle: { flexDirection: "row", alignItems: "center", gap: 9 },
  averageValue: { color: COLORS.text, fontSize: 29, fontWeight: "700", marginTop: 10 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.border, marginVertical: 3 },
  workloadRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  workloadName: { flex: 1, color: COLORS.muted, fontSize: 11 },
  workloadCount: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  submissionCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    gap: 6,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 18,
    backgroundColor: "#30314F",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  statusText: { fontSize: 10, fontWeight: "700" },
  smallMutedText: { color: COLORS.muted, fontSize: 10 },
  openText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  searchRow: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    backgroundColor: COLORS.card,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 11,
  },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 12, paddingVertical: 10 },
  searchButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  searchButtonText: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  fieldLabel: { color: COLORS.muted, fontSize: 11, fontWeight: "700", marginTop: 3 },
  pagination: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  paginationButtons: { flexDirection: "row", gap: 8 },
  disabledButton: { opacity: 0.45 },
  emptyState: { alignItems: "center", gap: 9, paddingVertical: 22 },
  emptyText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  detailLabel: { color: COLORS.muted, fontSize: 10, flex: 1 },
  detailValue: { color: COLORS.text, fontSize: 10, flex: 1.5, textAlign: "right" },
  errorCard: {
    borderWidth: 1,
    borderColor: "#865260",
    borderRadius: 14,
    backgroundColor: "#3D2B3D",
    padding: 14,
    gap: 8,
  },
  errorTitle: { color: COLORS.alert, fontSize: 13, fontWeight: "700" },
  errorText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  retryButton: { alignSelf: "flex-start", paddingVertical: 4 },
  retryText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  inlineNotice: { backgroundColor: "#2E3D3B", padding: 11, borderRadius: 10 },
  inlineNoticeDanger: { backgroundColor: "#472F3E" },
  inlineNoticeText: { color: COLORS.success, fontSize: 11, lineHeight: 16 },
  inlineNoticeDangerText: { color: COLORS.alert },
  modalScreen: { flex: 1, backgroundColor: COLORS.background },
  modalHeader: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: { color: COLORS.text, fontSize: 17, fontWeight: "700", marginTop: 2 },
  modalIconButton: { width: 36, height: 38, alignItems: "center", justifyContent: "center" },
  modalContent: { padding: 15, paddingBottom: 36, gap: 12 },
  confirmBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 3,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
    backgroundColor: "rgba(10, 10, 22, 0.72)",
  },
  confirmCard: {
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    padding: 18,
    gap: 12,
  },
  loadingState: { alignItems: "center", gap: 12, paddingVertical: 24 },
  evidenceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingVertical: 10,
  },
  evidenceIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "#3A3858",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: { color: COLORS.accent, fontSize: 10, fontWeight: "700" },
  permissionHint: { color: COLORS.muted, fontSize: 9, maxWidth: 90, textAlign: "right" },
  memberMessage: {
    marginTop: 8,
    backgroundColor: "#39364B",
    borderRadius: 11,
    padding: 11,
    gap: 5,
  },
  memberMessageLabel: { color: COLORS.amber, fontSize: 10, fontWeight: "700" },
  memberMessageText: { color: COLORS.text, fontSize: 11, lineHeight: 16 },
  actionButtonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actionButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  actionButtonText: { fontSize: 10, fontWeight: "700" },
  successButton: { backgroundColor: "#548A73" },
  successButtonText: { color: COLORS.background },
  dangerButton: { borderWidth: 1, borderColor: "#80505D" },
  dangerButtonText: { color: COLORS.alert },
  secondaryActionButton: { borderWidth: 1, borderColor: COLORS.border },
  secondaryActionText: { color: COLORS.text },
  textInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    color: COLORS.text,
    fontSize: 11,
    paddingHorizontal: 11,
    paddingVertical: 10,
    backgroundColor: COLORS.cardRaised,
  },
  multilineInput: { minHeight: 75, textAlignVertical: "top" },
  noteCard: {
    gap: 7,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 11,
    padding: 11,
  },
  noteText: { color: COLORS.text, fontSize: 11, lineHeight: 16 },
  historyRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingVertical: 9,
  },
  historyMessage: {
    marginTop: 6,
    color: COLORS.text,
    fontSize: 10,
    lineHeight: 15,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 8,
    padding: 8,
  },
  attemptRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingVertical: 9,
    gap: 6,
  },
});

