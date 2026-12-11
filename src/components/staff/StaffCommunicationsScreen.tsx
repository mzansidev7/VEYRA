import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Crypto from "expo-crypto";
import {
  Archive,
  Bell,
  ChartNoAxesCombined,
  Copy,
  Plus,
  RefreshCw,
  Send,
  X,
} from "lucide-react-native";
import {
  getStaffAppReleases,
  publishStaffAppRelease,
  type StaffAppRelease,
} from "../../data/staffAppReleases";
import {
  archiveNotificationTemplate,
  cancelNotificationCampaign,
  createNotificationCampaign,
  duplicateNotificationCampaign,
  estimateNotificationAudience,
  getNotificationCampaignDashboard,
  getNotificationCampaignMetrics,
  getNotificationCampaigns,
  getNotificationTemplates,
  saveNotificationTemplate,
  type NotificationAudienceEstimate,
  type NotificationCampaignDashboard,
  type NotificationCampaignInput,
  type NotificationCampaignMetrics,
  type NotificationCampaignStatus,
  type NotificationCampaignSummary,
  type NotificationCampaignType,
  type NotificationTemplate,
} from "../../data/staffCommunications";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "campaigns", label: "Campaigns" },
  { value: "scheduled", label: "Scheduled" },
  { value: "templates", label: "Templates" },
  { value: "reports", label: "Reports" },
  { value: "releases", label: "Release updates" },
] as const;
type Tab = (typeof TABS)[number]["value"];
type CampaignMode = "now" | "scheduled";

const INITIAL_CAMPAIGN: NotificationCampaignInput = {
  name: "",
  title: "",
  body: "",
  campaignType: "announcement",
  audience: {
    filters: {
      accountStatus: "all",
      verificationStatus: "all",
      activity: "all",
    },
  },
  includeInApp: true,
  includePush: true,
  platforms: ["android", "ios"],
};

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-ZA").format(value);
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function formatLabel(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusColor(status: NotificationCampaignStatus): string {
  if (status === "sent") return COLORS.success;
  if (status === "failed" || status === "partial") return COLORS.alert;
  if (status === "scheduled" || status === "queued" || status === "dispatching") {
    return COLORS.amber;
  }
  return COLORS.muted;
}

function MetricCard({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{formatCount(value)}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

function CampaignCard({
  campaign,
  permissions,
  busy,
  onCancel,
  onDuplicate,
  onReport,
}: {
  campaign: NotificationCampaignSummary;
  permissions: ReadonlySet<string>;
  busy: boolean;
  onCancel: () => void;
  onDuplicate: () => void;
  onReport: () => void;
}) {
  return (
    <View style={styles.campaignCard}>
      <View style={styles.campaignTopRow}>
        <Text style={styles.campaignStatus}>{formatLabel(campaign.status)}</Text>
        <Text style={[styles.statusDot, { color: statusColor(campaign.status) }]}>●</Text>
      </View>
      <Text style={styles.campaignName}>{campaign.name}</Text>
      <Text style={styles.campaignTitle}>{campaign.title}</Text>
      <Text style={styles.campaignMeta}>
        {formatLabel(campaign.campaignType)} · {formatCount(campaign.eligibleRecipients)} eligible
        {" · "}{formatCount(campaign.audienceSize)} matched
      </Text>
      <Text style={styles.campaignMeta}>
        {campaign.status === "scheduled"
          ? `Scheduled ${formatDate(campaign.scheduledFor)}`
          : `Created ${formatDate(campaign.createdAt)}`}
      </Text>
      <View style={styles.buttonRow}>
        {permissions.has("notifications.cancel") &&
        (campaign.status === "scheduled" || campaign.status === "queued") ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onCancel}
            style={styles.smallButton}
          >
            <X color={COLORS.accent} size={14} />
            <Text style={styles.smallButtonText}>Cancel</Text>
          </Pressable>
        ) : null}
        {permissions.has("notifications.create") ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onDuplicate}
            style={styles.smallButton}
          >
            <Copy color={COLORS.accent} size={14} />
            <Text style={styles.smallButtonText}>Duplicate</Text>
          </Pressable>
        ) : null}
        {permissions.has("notifications.view_reports") ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onReport}
            style={styles.smallButton}
          >
            <ChartNoAxesCombined color={COLORS.accent} size={14} />
            <Text style={styles.smallButtonText}>Report</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function StaffCommunicationsScreen({
  permissions,
  onBack,
}: {
  permissions: ReadonlySet<string>;
  onBack: () => void;
}) {
  const canView = permissions.has("notifications.view");
  const canCreate = permissions.has("notifications.create");
  const canSend = permissions.has("notifications.send");
  const canSchedule = permissions.has("notifications.schedule");
  const canManageTemplates = permissions.has("notifications.manage_templates");
  const canViewReports = permissions.has("notifications.view_reports");
  const canPublishRelease = canSend && canCreate;
  const [tab, setTab] = useState<Tab>("overview");
  const [dashboard, setDashboard] = useState<NotificationCampaignDashboard | null>(null);
  const [campaigns, setCampaigns] = useState<NotificationCampaignSummary[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [releases, setReleases] = useState<StaffAppRelease[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [metrics, setMetrics] = useState<NotificationCampaignMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [campaign, setCampaign] = useState<NotificationCampaignInput>(INITIAL_CAMPAIGN);
  const [scheduledFor, setScheduledFor] = useState("");
  const [estimate, setEstimate] = useState<NotificationAudienceEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [pendingMode, setPendingMode] = useState<CampaignMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [releaseVersion, setReleaseVersion] = useState("");
  const [releaseDescription, setReleaseDescription] = useState("");
  const [releaseDownloadUrl, setReleaseDownloadUrl] = useState("");
  const [releaseEstimate, setReleaseEstimate] = useState<NotificationAudienceEstimate | null>(null);
  const [pendingRelease, setPendingRelease] = useState(false);
  const [publishingRelease, setPublishingRelease] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === "overview" && canView) {
        setDashboard(await getNotificationCampaignDashboard());
      } else if (tab === "campaigns" && canView) {
        setCampaigns(await getNotificationCampaigns());
      } else if (tab === "scheduled" && (canSchedule || canView)) {
        setCampaigns(await getNotificationCampaigns("scheduled"));
      } else if (tab === "templates" && (canView || canCreate || canManageTemplates)) {
        setTemplates(await getNotificationTemplates());
      } else if (tab === "reports" && canViewReports && selectedCampaignId) {
        setMetrics(await getNotificationCampaignMetrics(selectedCampaignId));
      } else if (tab === "releases" && canSend) {
        setReleases(await getStaffAppReleases());
      }
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Communications data could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    canCreate,
    canManageTemplates,
    canSchedule,
    canView,
    canViewReports,
    canSend,
    selectedCampaignId,
    tab,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const refresh = () => {
    setNotice(null);
    setRefreshKey((key) => key + 1);
  };

  const startCampaign = (source?: NotificationTemplate) => {
    setCampaign(
      source
        ? {
            ...INITIAL_CAMPAIGN,
            name: source.name,
            title: source.title,
            body: source.body,
            campaignType: source.campaignType,
          }
        : INITIAL_CAMPAIGN,
    );
    setEstimate(null);
    setScheduledFor("");
    setPendingMode(null);
    setError(null);
    setNotice(null);
    setComposerOpen(true);
  };

  const updateCampaign = (update: (current: NotificationCampaignInput) => NotificationCampaignInput) => {
    setCampaign(update);
    setEstimate(null);
    setError(null);
    setNotice(null);
  };

  const estimateAudience = async () => {
    if (!campaign.includeInApp && !campaign.includePush) {
      setError("Choose at least one delivery channel.");
      return;
    }
    if (campaign.includePush && campaign.platforms.length === 0) {
      setError("Choose at least one push platform.");
      return;
    }
    setEstimating(true);
    setError(null);
    setNotice(null);
    try {
      setEstimate(await estimateNotificationAudience(campaign));
    } catch (estimateError) {
      setError(
        estimateError instanceof Error
          ? estimateError.message
          : "The campaign audience could not be estimated.",
      );
      setEstimate(null);
    } finally {
      setEstimating(false);
    }
  };

  const queueCampaign = async () => {
    if (!pendingMode || !estimate || saving) return;
    if (pendingMode === "now" && !canSend) {
      setError("Your role cannot send campaigns immediately.");
      return;
    }
    if (pendingMode === "scheduled" && !canSchedule) {
      setError("Your role cannot schedule campaigns.");
      return;
    }
    let normalizedSchedule: string | undefined;
    if (pendingMode === "scheduled") {
      const date = new Date(scheduledFor);
      if (!scheduledFor || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
        setPendingMode(null);
        setError("Enter a future date and time for the scheduled campaign.");
        return;
      }
      normalizedSchedule = date.toISOString();
    }

    setSaving(true);
    setError(null);
    try {
      const result = await createNotificationCampaign(campaign, {
        mode: pendingMode,
        confirmed: true,
        idempotencyKey: Crypto.randomUUID(),
        ...(normalizedSchedule ? { scheduledFor: normalizedSchedule } : {}),
      });
      setNotice(
        pendingMode === "now"
          ? `Campaign queued: ${result.name}.`
          : `Campaign scheduled: ${result.name}.`,
      );
      setPendingMode(null);
      setComposerOpen(false);
      setCampaign(INITIAL_CAMPAIGN);
      setEstimate(null);
      setRefreshKey((key) => key + 1);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The campaign could not be queued.",
      );
      setPendingMode(null);
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async () => {
    if (!canCreate || saving) return;
    if (!campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim()) {
      setError("Enter a campaign name, notification title, and message.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await createNotificationCampaign(campaign, {
        mode: "draft",
        confirmed: false,
        idempotencyKey: Crypto.randomUUID(),
      });
      setNotice(`Draft saved: ${result.name}.`);
      setComposerOpen(false);
      setCampaign(INITIAL_CAMPAIGN);
      setEstimate(null);
      setRefreshKey((key) => key + 1);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "The draft could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async () => {
    if (!canManageTemplates || saving) return;
    if (!campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim()) {
      setError("Enter a template name, notification title, and message.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveNotificationTemplate({
        name: campaign.name,
        title: campaign.title,
        body: campaign.body,
        campaignType: campaign.campaignType,
      });
      setNotice("Notification template saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The notification template could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  const cancelCampaign = async (item: NotificationCampaignSummary) => {
    setBusyId(item.id);
    setError(null);
    try {
      await cancelNotificationCampaign(item.id);
      setNotice(`Campaign cancelled: ${item.name}.`);
      setRefreshKey((key) => key + 1);
    } catch (cancelError) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : "The campaign could not be cancelled.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const duplicateCampaign = async (item: NotificationCampaignSummary) => {
    setBusyId(item.id);
    setError(null);
    try {
      const duplicate = await duplicateNotificationCampaign(item.id);
      setNotice(`Draft created: ${duplicate.name}.`);
      setRefreshKey((key) => key + 1);
    } catch (duplicateError) {
      setError(
        duplicateError instanceof Error
          ? duplicateError.message
          : "The campaign could not be duplicated.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const viewReport = (item: NotificationCampaignSummary) => {
    setSelectedCampaignId(item.id);
    setMetrics(null);
    setTab("reports");
  };

  const archiveTemplate = async (item: NotificationTemplate) => {
    if (!canManageTemplates) return;
    setBusyId(item.id);
    setError(null);
    try {
      await archiveNotificationTemplate(item.id);
      setNotice(`Template archived: ${item.name}.`);
      setRefreshKey((key) => key + 1);
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "The template could not be archived.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const estimateReleaseAudience = async () => {
    if (!canPublishRelease) return;
    if (!releaseVersion.trim() || !releaseDescription.trim()) {
      setError("Enter a release version and release notes.");
      return;
    }
    if (releaseDownloadUrl.trim()) {
      try {
        const url = new URL(releaseDownloadUrl.trim());
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
          throw new Error();
        }
      } catch {
        setError("Enter a valid HTTPS download link or leave it empty.");
        return;
      }
    }

    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const estimateResult = await estimateNotificationAudience({
        name: `VEYRA version ${releaseVersion.trim()} release`,
        title: `VEYRA version ${releaseVersion.trim()} release`,
        body: `See what’s new in VEYRA version ${releaseVersion.trim()}.`,
        campaignType: "announcement",
        audience: {
          filters: {
            accountStatus: "all",
            verificationStatus: "all",
            activity: "all",
          },
        },
        includeInApp: true,
        includePush: true,
        platforms: ["android", "ios"],
      });
      if (estimateResult.matchedAudience === 0 || estimateResult.eligibleRecipients === 0) {
        throw new Error("No members are currently eligible for this release notification.");
      }
      setReleaseEstimate(estimateResult);
      setPendingRelease(true);
    } catch (estimateError) {
      setReleaseEstimate(null);
      setError(
        estimateError instanceof Error
          ? estimateError.message
          : "Release audience could not be estimated.",
      );
    } finally {
      setLoading(false);
    }
  };

  const confirmPublishRelease = async () => {
    if (!releaseEstimate || !canPublishRelease || publishingRelease) return;
    setPublishingRelease(true);
    setError(null);
    setNotice(null);
    try {
      const release = await publishStaffAppRelease({
        version: releaseVersion.trim(),
        description: releaseDescription.trim(),
        downloadUrl: releaseDownloadUrl.trim() || null,
      });
      setReleases((current) => [
        release,
        ...current.filter((item) => item.id !== release.id),
      ]);
      const notificationInput: NotificationCampaignInput = {
        name: `VEYRA version ${release.version} release`,
        title: `VEYRA version ${release.version} release`,
        body: `See what’s new in VEYRA version ${release.version}.`,
        campaignType: "announcement",
        audience: {
          filters: {
            accountStatus: "all",
            verificationStatus: "all",
            activity: "all",
          },
        },
        includeInApp: true,
        includePush: true,
        platforms: ["android", "ios"],
      };
      try {
        const queued = await createNotificationCampaign(notificationInput, {
          mode: "now",
          confirmed: true,
          idempotencyKey: Crypto.randomUUID(),
        });
        setNotice(
          `Version ${release.version} published. Its notification is ${queued.status} for ${formatCount(queued.eligibleRecipients)} eligible members.`,
        );
      } catch (notificationError) {
        setError(
          `Version ${release.version} was published, but its notification could not be queued: ${
            notificationError instanceof Error
              ? notificationError.message
              : "Unknown notification error."
          }`,
        );
      }
      setReleaseVersion("");
      setReleaseDescription("");
      setReleaseDownloadUrl("");
      setReleaseEstimate(null);
      setRefreshKey((key) => key + 1);
    } catch (publishError) {
      setError(
        publishError instanceof Error
          ? publishError.message
          : "The app release could not be published.",
      );
    } finally {
      setPendingRelease(false);
      setPublishingRelease(false);
    }
  };

  const recentCampaigns =
    tab === "overview" ? dashboard?.recent ?? [] : campaigns;
  const showCampaignList =
    tab === "campaigns" || tab === "scheduled" || tab === "overview";

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹ Staff workspace</Text>
        </Pressable>
        <View style={styles.headerRow}>
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>COMMUNICATIONS</Text>
            <Text style={styles.title}>Notification centre</Text>
            <Text style={styles.subtitle}>
              Manage campaign drafts, scheduled messages, and delivery reports.
            </Text>
          </View>
          {canCreate || (tab === "templates" && canManageTemplates) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => startCampaign()}
              style={styles.primaryButton}
            >
              <Plus color={COLORS.background} size={16} />
              <Text style={styles.primaryButtonText}>
                {canCreate ? "New" : "New template"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          contentContainerStyle={styles.tabRow}
          showsHorizontalScrollIndicator={false}
        >
          {TABS.filter((item) => {
            if (item.value === "overview" || item.value === "campaigns") return canView;
            if (item.value === "scheduled") return canSchedule || canView;
            if (item.value === "templates") return canView || canCreate || canManageTemplates;
            if (item.value === "reports") return canViewReports;
            return canSend;
          }).map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: tab === item.value }}
              key={item.value}
              onPress={() => {
                setTab(item.value);
                setError(null);
                setNotice(null);
              }}
              style={[styles.tab, tab === item.value && styles.tabSelected]}
            >
              <Text style={[styles.tabText, tab === item.value && styles.tabTextSelected]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={refresh}
            style={styles.secondaryButton}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.accent} size="small" />
            ) : (
              <RefreshCw color={COLORS.accent} size={15} />
            )}
            <Text style={styles.secondaryButtonText}>Refresh</Text>
          </Pressable>
        </View>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Communications operation failed</Text>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {notice ? (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.stateText}>Loading communications…</Text>
          </View>
        ) : null}

        {tab === "overview" && canView && dashboard ? (
          <>
            <View style={styles.metricGrid}>
              <MetricCard label="Campaigns" value={dashboard.campaignsTotal} />
              <MetricCard label="Scheduled" value={dashboard.scheduledCampaigns} />
              <MetricCard label="Running" value={dashboard.runningCampaigns} />
              <MetricCard
                label="Provider accepted"
                value={dashboard.providerAcceptances}
                note="Provider acceptance is not proof the member saw it."
              />
              <MetricCard label="Receipt successes" value={dashboard.receiptSuccesses} />
              <MetricCard label="Failed attempts" value={dashboard.failedAttempts} />
              <MetricCard label="Pending attempts" value={dashboard.pendingAttempts} />
            </View>
            <Text style={styles.sectionTitle}>Recent campaigns</Text>
          </>
        ) : null}

        {showCampaignList && (canView || (tab === "scheduled" && canSchedule)) ? (
          recentCampaigns.length ? (
            recentCampaigns.map((item) => (
              <CampaignCard
                key={item.id}
                busy={busyId === item.id}
                campaign={item}
                onCancel={() => void cancelCampaign(item)}
                onDuplicate={() => void duplicateCampaign(item)}
                onReport={() => viewReport(item)}
                permissions={permissions}
              />
            ))
          ) : !loading ? (
            <View style={styles.stateCard}>
              <Bell color={COLORS.muted} size={20} />
              <Text style={styles.stateTitle}>No campaigns found</Text>
              <Text style={styles.stateText}>Campaigns will appear here after they are created.</Text>
            </View>
          ) : null
        ) : null}

        {tab === "templates" ? (
          templates.length ? (
            templates.map((item) => (
              <View key={item.id} style={styles.campaignCard}>
                <Text style={styles.campaignName}>{item.name}</Text>
                <Text style={styles.campaignTitle}>{item.title}</Text>
                <Text style={styles.campaignMeta}>
                  {formatLabel(item.campaignType)} · {item.archivedAt ? "Archived" : "Active"}
                </Text>
                <View style={styles.buttonRow}>
                  {canCreate ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => startCampaign(item)}
                      style={styles.smallButton}
                    >
                      <Copy color={COLORS.accent} size={14} />
                      <Text style={styles.smallButtonText}>Use template</Text>
                    </Pressable>
                  ) : null}
                  {canManageTemplates && !item.archivedAt ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyId === item.id}
                      onPress={() => void archiveTemplate(item)}
                      style={styles.smallButton}
                    >
                      <Archive color={COLORS.accent} size={14} />
                      <Text style={styles.smallButtonText}>Archive</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))
          ) : !loading ? (
            <View style={styles.stateCard}>
              <Text style={styles.stateTitle}>No notification templates</Text>
              <Text style={styles.stateText}>
                Save a template from the campaign composer to reuse it later.
              </Text>
            </View>
          ) : null
        ) : null}

        {tab === "reports" ? (
          <>
            <Text style={styles.sectionTitle}>Campaign delivery report</Text>
            {selectedCampaignId ? (
              <View style={styles.panel}>
                <Text style={styles.campaignMeta}>Campaign ID: {selectedCampaignId}</Text>
                {metrics ? (
                  <View style={styles.metricGrid}>
                    <MetricCard label="In-app created" value={metrics.inAppCreated} />
                    <MetricCard label="In-app failed" value={metrics.inAppFailed} />
                    <MetricCard label="Push pending" value={metrics.pushPending} />
                    <MetricCard label="Push accepted" value={metrics.pushAccepted} />
                    <MetricCard label="Receipt success" value={metrics.pushReceiptOk} />
                    <MetricCard label="Failed push" value={metrics.pushFailed} />
                    <MetricCard label="Skipped push" value={metrics.pushSkipped} />
                    <MetricCard label="Push attempts" value={metrics.pushAttempts} />
                  </View>
                ) : (
                  <Text style={styles.stateText}>
                    {loading ? "Loading report…" : "Select a campaign from its Report action."}
                  </Text>
                )}
              </View>
            ) : (
              <View style={styles.stateCard}>
                <Text style={styles.stateText}>
                  Open Campaigns and select Report on a campaign to inspect delivery metrics.
                </Text>
              </View>
            )}
          </>
        ) : null}

        {tab === "releases" ? (
          <>
            {canPublishRelease ? (
              <View style={styles.panel}>
                <Text style={styles.sectionTitle}>Publish a release update</Text>
                <Text style={styles.campaignMeta}>
                  Publishing sends a matching in-app and push campaign. Estimate the audience first.
                  Media uploads are managed in the web support portal.
                </Text>
                <Text style={styles.fieldLabel}>Version</Text>
                <TextInput
                  onChangeText={(value) => {
                    setReleaseVersion(value);
                    setReleaseEstimate(null);
                  }}
                  placeholder="e.g. 1.4.0"
                  placeholderTextColor={COLORS.muted}
                  style={styles.input}
                  value={releaseVersion}
                />
                <Text style={styles.fieldLabel}>Release notes</Text>
                <TextInput
                  multiline
                  onChangeText={(value) => {
                    setReleaseDescription(value);
                    setReleaseEstimate(null);
                  }}
                  placeholder="Describe what changed"
                  placeholderTextColor={COLORS.muted}
                  style={[styles.input, styles.messageInput]}
                  value={releaseDescription}
                />
                <Text style={styles.fieldLabel}>Optional HTTPS download link</Text>
                <TextInput
                  autoCapitalize="none"
                  onChangeText={(value) => {
                    setReleaseDownloadUrl(value);
                    setReleaseEstimate(null);
                  }}
                  placeholder="https://..."
                  placeholderTextColor={COLORS.muted}
                  style={styles.input}
                  value={releaseDownloadUrl}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={
                    loading ||
                    !releaseVersion.trim() ||
                    !releaseDescription.trim() ||
                    !releaseVersion.trim() ||
                    !canPublishRelease
                  }
                  onPress={() => void estimateReleaseAudience()}
                  style={[
                    styles.dispatchButton,
                    (loading || !releaseVersion.trim() || !releaseDescription.trim()) &&
                      styles.disabled,
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator color={COLORS.background} size="small" />
                  ) : (
                    <ChartNoAxesCombined color={COLORS.background} size={15} />
                  )}
                  <Text style={styles.dispatchButtonText}>
                    {loading ? "Estimating…" : "Estimate and review"}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.stateCard}>
                <Text style={styles.stateText}>
                  Publishing release updates requires campaign creation and send permissions.
                </Text>
              </View>
            )}
            <Text style={styles.sectionTitle}>Published updates</Text>
            {releases.length ? (
              releases.map((release) => (
                <View key={release.id} style={styles.campaignCard}>
                  <Text style={styles.campaignName}>Version {release.version}</Text>
                  <Text style={styles.campaignMeta}>
                    Published {formatDate(release.publishedAt)}
                  </Text>
                  <Text style={styles.releaseDescription}>{release.description}</Text>
                  <Text style={styles.campaignMeta}>
                    {release.downloadUrl ? "Download link available" : "No download link"}
                    {" · "}{release.mediaCount} media items
                  </Text>
                </View>
              ))
            ) : !loading ? (
              <View style={styles.stateCard}>
                <Text style={styles.stateText}>No published app updates were found.</Text>
              </View>
            ) : null}
          </>
        ) : null}

        {!canView && !canCreate && !canSend && !canSchedule &&
        !canManageTemplates && !canViewReports ? (
          <View style={styles.stateCard}>
            <Text style={styles.stateText}>
              Your staff role does not include a communications permission.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <Modal
        animationType="slide"
        onRequestClose={() => {
          if (!saving) setComposerOpen(false);
        }}
        transparent
        visible={composerOpen}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>COMMUNICATIONS</Text>
                <Text style={styles.modalTitle}>Create campaign</Text>
              </View>
              <Pressable
                accessibilityLabel="Close campaign composer"
                accessibilityRole="button"
                disabled={saving}
                onPress={() => setComposerOpen(false)}
                style={styles.closeButton}
              >
                <X color={COLORS.text} size={18} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.formContent}>
              <Text style={styles.fieldLabel}>Campaign name</Text>
              <TextInput
                onChangeText={(name) => updateCampaign((current) => ({ ...current, name }))}
                placeholder="Internal campaign name"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={campaign.name}
              />
              <Text style={styles.fieldLabel}>Notification title</Text>
              <TextInput
                onChangeText={(title) => updateCampaign((current) => ({ ...current, title }))}
                placeholder="Shown to members"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={campaign.title}
              />
              <Text style={styles.fieldLabel}>Message</Text>
              <TextInput
                multiline
                onChangeText={(body) => updateCampaign((current) => ({ ...current, body }))}
                placeholder="Write the notification"
                placeholderTextColor={COLORS.muted}
                style={[styles.input, styles.messageInput]}
                value={campaign.body}
              />
              <Text style={styles.fieldLabel}>Campaign type</Text>
              <View style={styles.buttonRow}>
                {(["announcement", "promotion"] as const).map((value) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: campaign.campaignType === value }}
                    key={value}
                    onPress={() =>
                      updateCampaign((current) => ({ ...current, campaignType: value }))
                    }
                    style={[
                      styles.choiceButton,
                      campaign.campaignType === value && styles.choiceButtonSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.choiceText,
                        campaign.campaignType === value && styles.choiceTextSelected,
                      ]}
                    >
                      {formatLabel(value)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Audience activity</Text>
              <View style={styles.buttonRow}>
                {([
                  ["all", "All"],
                  ["active_30d", "Active 30d"],
                  ["inactive_30d", "Inactive 30d"],
                ] as const).map(([value, label]) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: campaign.audience.filters.activity === value }}
                    key={value}
                    onPress={() =>
                      updateCampaign((current) => ({
                        ...current,
                        audience: {
                          filters: { ...current.audience.filters, activity: value },
                        },
                      }))
                    }
                    style={[
                      styles.choiceButton,
                      campaign.audience.filters.activity === value && styles.choiceButtonSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.choiceText,
                        campaign.audience.filters.activity === value && styles.choiceTextSelected,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Delivery channels</Text>
              <View style={styles.buttonRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: campaign.includeInApp }}
                  onPress={() =>
                    updateCampaign((current) => ({
                      ...current,
                      includeInApp: !current.includeInApp,
                    }))
                  }
                  style={[
                    styles.choiceButton,
                    campaign.includeInApp && styles.choiceButtonSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      campaign.includeInApp && styles.choiceTextSelected,
                    ]}
                  >
                    In-app
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: campaign.includePush }}
                  onPress={() =>
                    updateCampaign((current) => ({
                      ...current,
                      includePush: !current.includePush,
                    }))
                  }
                  style={[
                    styles.choiceButton,
                    campaign.includePush && styles.choiceButtonSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      campaign.includePush && styles.choiceTextSelected,
                    ]}
                  >
                    Push
                  </Text>
                </Pressable>
              </View>
              {campaign.includePush ? (
                <>
                  <Text style={styles.fieldLabel}>Push platforms</Text>
                  <View style={styles.buttonRow}>
                    {(["android", "ios"] as const).map((platform) => {
                      const selected = campaign.platforms.includes(platform);
                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          key={platform}
                          onPress={() =>
                            updateCampaign((current) => ({
                              ...current,
                              platforms: selected
                                ? current.platforms.filter((item) => item !== platform)
                                : [...current.platforms, platform],
                            }))
                          }
                          style={[styles.choiceButton, selected && styles.choiceButtonSelected]}
                        >
                          <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>
                            {formatLabel(platform)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}
              {canSchedule ? (
                <>
                  <Text style={styles.fieldLabel}>Schedule date and time (local)</Text>
                  <TextInput
                    onChangeText={setScheduledFor}
                    placeholder="YYYY-MM-DDTHH:mm"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                    value={scheduledFor}
                  />
                </>
              ) : null}
              {error ? (
                <View accessibilityRole="alert" style={styles.errorCard}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}
              {estimate ? (
                <View style={styles.estimateCard}>
                  <Text style={styles.estimateTitle}>Audience estimate</Text>
                  <Text style={styles.estimateText}>
                    {formatCount(estimate.matchedAudience)} matched ·{" "}
                    {formatCount(estimate.eligibleRecipients)} eligible ·{" "}
                    {formatCount(estimate.eligibleDevices)} push devices
                  </Text>
                </View>
              ) : null}
              <View style={styles.buttonRow}>
                {canCreate ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => void saveDraft()}
                    style={styles.secondaryButton}
                  >
                    <Text style={styles.secondaryButtonText}>Save draft</Text>
                  </Pressable>
                ) : null}
                {(canSend || canSchedule) ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={estimating || saving}
                    onPress={() => void estimateAudience()}
                    style={styles.secondaryButton}
                  >
                    {estimating ? (
                      <ActivityIndicator color={COLORS.accent} size="small" />
                    ) : (
                      <ChartNoAxesCombined color={COLORS.accent} size={14} />
                    )}
                    <Text style={styles.secondaryButtonText}>
                      {estimating ? "Estimating…" : "Estimate"}
                    </Text>
                  </Pressable>
                ) : null}
                {canManageTemplates ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => void saveTemplate()}
                    style={styles.secondaryButton}
                  >
                    <Text style={styles.secondaryButtonText}>Save template</Text>
                  </Pressable>
                ) : null}
              </View>
              {canSend ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={!estimate || saving || !campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim()}
                  onPress={() => setPendingMode("now")}
                  style={[
                    styles.dispatchButton,
                    (!estimate || saving || !campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim()) &&
                      styles.disabled,
                  ]}
                >
                  <Send color={COLORS.background} size={15} />
                  <Text style={styles.dispatchButtonText}>Queue campaign now</Text>
                </Pressable>
              ) : null}
              {canSchedule ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={!estimate || saving || !campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim() || !scheduledFor}
                  onPress={() => setPendingMode("scheduled")}
                  style={[
                    styles.dispatchButton,
                    (!estimate || saving || !campaign.name.trim() || !campaign.title.trim() || !campaign.body.trim() || !scheduledFor) &&
                      styles.disabled,
                  ]}
                >
                  <Bell color={COLORS.background} size={15} />
                  <Text style={styles.dispatchButtonText}>Schedule campaign</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
        <Modal
          animationType="fade"
          onRequestClose={() => setPendingMode(null)}
          transparent
          visible={pendingMode !== null}
        >
          <View style={styles.confirmBackdrop}>
            <View style={styles.confirmCard}>
              <Text style={styles.modalTitle}>
                {pendingMode === "now" ? "Queue this campaign?" : "Schedule this campaign?"}
              </Text>
              <Text style={styles.confirmText}>
                {pendingMode === "now"
                  ? `This will queue a notification for ${formatCount(estimate?.eligibleRecipients ?? 0)} eligible members.`
                  : `This will schedule the notification for ${scheduledFor}.`}
              </Text>
              <View style={styles.buttonRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => setPendingMode(null)}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Review again</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void queueCampaign()}
                  style={styles.confirmButton}
                >
                  {saving ? (
                    <ActivityIndicator color={COLORS.background} size="small" />
                  ) : (
                    <Send color={COLORS.background} size={14} />
                  )}
                  <Text style={styles.confirmButtonText}>
                    {saving ? "Working…" : "Confirm"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </Modal>
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!publishingRelease) setPendingRelease(false);
        }}
        transparent
        visible={pendingRelease}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.modalTitle}>Publish this release update?</Text>
            <Text style={styles.confirmText}>
              Version {releaseVersion} will be visible in the app, and a notification will be queued
              for {formatCount(releaseEstimate?.eligibleRecipients ?? 0)} eligible members.
            </Text>
            <View style={styles.buttonRow}>
              <Pressable
                accessibilityRole="button"
                disabled={publishingRelease}
                onPress={() => setPendingRelease(false)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>Review again</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={publishingRelease}
                onPress={() => void confirmPublishRelease()}
                style={styles.confirmButton}
              >
                {publishingRelease ? (
                  <ActivityIndicator color={COLORS.background} size="small" />
                ) : (
                  <Send color={COLORS.background} size={14} />
                )}
                <Text style={styles.confirmButtonText}>
                  {publishingRelease ? "Publishing…" : "Confirm publish"}
                </Text>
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
    gap: 13,
  },
  backButton: { alignSelf: "flex-start", paddingVertical: 8, paddingRight: 12 },
  backText: { color: COLORS.accent, fontSize: 13, fontWeight: "700" },
  headerRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  headingCopy: { flex: 1, gap: 5 },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 29, fontWeight: "800" },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryButtonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
  tabRow: { gap: 7, paddingVertical: 3 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  tabSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  tabText: { color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  tabTextSelected: { color: COLORS.background },
  actionRow: { flexDirection: "row", gap: 8 },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  metricCard: {
    flexGrow: 1,
    flexBasis: "42%",
    minWidth: 145,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    padding: 12,
    gap: 6,
  },
  metricLabel: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  metricValue: { color: COLORS.text, fontSize: 19, fontWeight: "800" },
  metricNote: { color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  sectionTitle: { color: COLORS.text, fontSize: 15, fontWeight: "800", marginTop: 4 },
  campaignCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 13,
    gap: 7,
  },
  campaignTopRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  campaignStatus: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.6 },
  statusDot: { fontSize: 10 },
  campaignName: { color: COLORS.text, fontSize: 14, fontWeight: "800" },
  campaignTitle: { color: COLORS.accent, fontSize: 12, fontWeight: "700" },
  campaignMeta: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 4 },
  smallButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  smallButtonText: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  panel: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 13,
    gap: 10,
  },
  stateCard: {
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    gap: 8,
  },
  stateTitle: { color: COLORS.text, fontSize: 13, fontWeight: "800" },
  stateText: { color: COLORS.muted, fontSize: 11, textAlign: "center", lineHeight: 16 },
  errorCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.alert,
    borderWidth: 1,
    borderRadius: 13,
    padding: 12,
    gap: 5,
  },
  errorTitle: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  errorText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  noticeCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.success,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  noticeText: { color: COLORS.success, fontSize: 11, fontWeight: "700" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(10,10,20,0.7)" },
  modalCard: {
    maxHeight: "92%",
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderColor: COLORS.border,
    borderWidth: 1,
    paddingHorizontal: 17,
    paddingTop: 15,
    paddingBottom: 24,
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 12 },
  modalEyebrow: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  modalTitle: { color: COLORS.text, fontSize: 17, fontWeight: "800", marginTop: 3 },
  closeButton: { backgroundColor: COLORS.cardRaised, borderRadius: 10, padding: 8 },
  formContent: { gap: 8, paddingBottom: 18 },
  fieldLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "800", marginTop: 6 },
  input: {
    minHeight: 42,
    color: COLORS.text,
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12,
  },
  releaseDescription: { color: COLORS.text, fontSize: 11, lineHeight: 17 },
  messageInput: { minHeight: 86, textAlignVertical: "top" },
  choiceButton: {
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  choiceButtonSelected: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  choiceText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  choiceTextSelected: { color: COLORS.background },
  estimateCard: { backgroundColor: COLORS.cardRaised, borderRadius: 11, padding: 11, gap: 4 },
  estimateTitle: { color: COLORS.text, fontSize: 11, fontWeight: "800" },
  estimateText: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  dispatchButton: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dispatchButtonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
  disabled: { opacity: 0.4 },
  confirmBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(10,10,20,0.78)",
    padding: 20,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 17,
    gap: 11,
  },
  confirmText: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  confirmButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  confirmButtonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
});
