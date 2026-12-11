import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Crypto from "expo-crypto";
import {
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  Users,
  X,
  type LucideIcon,
} from "lucide-react-native";
import {
  createRedeemCodeBatch,
  getBillingIssues,
  getRedeemCodeBatches,
  getRevenueReport,
  getSubscriberDetail,
  getSubscribers,
  getSubscriptionOverview,
  getSubscriptionPayments,
  getSubscriptionPlans,
  revokeRedeemCode,
  revokeRedeemCodeBatch,
  type RedeemCodeBatch,
  type RedeemCodeCampaignType,
  type RedeemCodePlanTier,
} from "../../data/staffSubscriptions";
import type {
  BillingIssue,
  BillingIssuesPage,
  PaymentRow,
  RevenueReport,
  SubscriberDetail,
  SubscriberRow,
  SubscriptionOverview,
  SubscriptionPage,
  SubscriptionPlan,
} from "../../data/staffSubscriptionsParser";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 20;
const TABS = [
  { label: "Overview", value: "overview" },
  { label: "Plans", value: "plans" },
  { label: "Subscribers", value: "subscribers" },
  { label: "Payments", value: "payments" },
  { label: "Revenue", value: "revenue" },
  { label: "Billing issues", value: "issues" },
] as const;
const TIERS = ["all", "free", "plus", "premium", "elite"] as const;
const SUBSCRIBER_STATUSES = [
  "all",
  "active",
  "cancelled",
  "expired",
  "pending",
] as const;
const BILLING_INTERVALS = ["all", "monthly", "annually"] as const;
const PAYMENT_STATUSES = [
  "all",
  "succeeded",
  "failed",
  "pending",
  "abandoned",
  "refunded",
] as const;
const ISSUE_TYPES = [
  ["all", "All issues"],
  ["failed", "Failed"],
  ["abandoned", "Abandoned"],
  ["long_pending", "Long pending"],
  ["expired_subscription", "Expired"],
  ["subscription_sync", "Sync issue"],
] as const;
const CAMPAIGN_TYPES: { label: string; value: RedeemCodeCampaignType }[] = [
  { label: "Promotional", value: "promotional" },
  { label: "Influencer", value: "influencer" },
  { label: "Partnership", value: "partnership" },
  { label: "Giveaway", value: "giveaway" },
  { label: "Gift", value: "gift" },
  { label: "Compensation", value: "compensation" },
];
const PLAN_TIERS: { label: string; value: RedeemCodePlanTier }[] = [
  { label: "Plus", value: "plus" },
  { label: "Premium", value: "premium" },
  { label: "Elite", value: "elite" },
];

type Tab = (typeof TABS)[number]["value"] | "redeem";

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Subscription data could not be loaded. Please try again.";
}

function formatLabel(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatMoney(cents: number, currency = "ZAR"): string {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function recordString(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null;
  return typeof value[key] === "string" ? value[key] : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function MetricCard({
  label,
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
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

function FilterChips<T extends string | number>({
  options,
  selected,
  onSelect,
}: {
  options: readonly T[] | readonly { label: string; value: T }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <ScrollView
      contentContainerStyle={styles.chipRow}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {options.map((option) => {
        const simpleValue = typeof option === "string" || typeof option === "number";
        const value = simpleValue ? option : option.value;
        const label = simpleValue ? formatLabel(String(option)) : option.label;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: selected === value }}
            key={value}
            onPress={() => onSelect(value)}
            style={[styles.chip, selected === value && styles.chipSelected]}
          >
            <Text
              style={[
                styles.chipText,
                selected === value && styles.chipTextSelected,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function DataCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.dataCard}>
      <Text style={styles.cardTitle}>{title}</Text>
      {subtitle ? <Text style={styles.cardSubtitle}>{subtitle}</Text> : null}
      {children}
    </View>
  );
}

function EmptyState({ children }: { children: string }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.emptyText}>{children}</Text>
    </View>
  );
}

function SearchBox({
  value,
  onChangeText,
  onSubmit,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <View style={styles.searchRow}>
      <Search color={COLORS.muted} size={17} />
      <TextInput
        accessibilityLabel="Search subscriptions"
        autoCapitalize="none"
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder="Search name or ID"
        placeholderTextColor={COLORS.muted}
        returnKeyType="search"
        style={styles.searchInput}
        value={value}
      />
      <Pressable accessibilityRole="button" onPress={onSubmit} style={styles.smallButton}>
        <Text style={styles.smallButtonText}>Search</Text>
      </Pressable>
    </View>
  );
}

function PageControls({
  page,
  pageSize,
  total,
  onPageChange,
  disabled,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled: boolean;
}) {
  const first = total === 0 ? 0 : page * pageSize + 1;
  const last = Math.min((page + 1) * pageSize, total);
  return (
    <View style={styles.pageControls}>
      <Text style={styles.smallMutedText}>
        {first}–{last} of {total.toLocaleString("en-ZA")}
      </Text>
      <View style={styles.pageButtons}>
        <Pressable
          accessibilityRole="button"
          disabled={page === 0 || disabled}
          onPress={() => onPageChange(page - 1)}
          style={[styles.smallButton, (page === 0 || disabled) && styles.disabledButton]}
        >
          <Text style={styles.smallButtonText}>Previous</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={last >= total || disabled}
          onPress={() => onPageChange(page + 1)}
          style={[styles.smallButton, (last >= total || disabled) && styles.disabledButton]}
        >
          <Text style={styles.smallButtonText}>Next</Text>
        </Pressable>
      </View>
    </View>
  );
}

function StatusPill({ value }: { value: string }) {
  const success = value === "active" || value === "succeeded" || value === "redeemed";
  const warning = value === "pending" || value === "long_pending";
  return (
    <View
      style={[
        styles.statusPill,
        success && styles.statusSuccess,
        warning && styles.statusWarning,
      ]}
    >
      <Text
        style={[
          styles.statusText,
          success && styles.statusSuccessText,
          warning && styles.statusWarningText,
        ]}
      >
        {formatLabel(value)}
      </Text>
    </View>
  );
}

export function StaffSubscriptionsScreen({
  canManage,
  onBack,
}: {
  canManage: boolean;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<SubscriptionOverview | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [subscribers, setSubscribers] =
    useState<SubscriptionPage<SubscriberRow> | null>(null);
  const [payments, setPayments] =
    useState<SubscriptionPage<PaymentRow> | null>(null);
  const [revenue, setRevenue] = useState<RevenueReport | null>(null);
  const [issues, setIssues] = useState<BillingIssuesPage | null>(null);
  const [batches, setBatches] = useState<RedeemCodeBatch[]>([]);
  const [page, setPage] = useState(0);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<(typeof TIERS)[number]>("all");
  const [subscriberStatus, setSubscriberStatus] =
    useState<(typeof SUBSCRIBER_STATUSES)[number]>("all");
  const [interval, setInterval] =
    useState<(typeof BILLING_INTERVALS)[number]>("all");
  const [paymentStatus, setPaymentStatus] =
    useState<(typeof PAYMENT_STATUSES)[number]>("all");
  const [issueType, setIssueType] = useState<string>("all");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SubscriberDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [manageError, setManageError] = useState<string | null>(null);
  const [manageNotice, setManageNotice] = useState<string | null>(null);
  const [createdCodes, setCreatedCodes] = useState<string[]>([]);
  const [planTier, setPlanTier] = useState<RedeemCodePlanTier>("premium");
  const [durationMonths, setDurationMonths] = useState(1);
  const [campaignType, setCampaignType] =
    useState<RedeemCodeCampaignType>("promotional");
  const [batchLabel, setBatchLabel] = useState("");
  const [quantity, setQuantity] = useState("10");
  const [expiresOn, setExpiresOn] = useState("");
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "redeem" && !canManage) {
      setTab("overview");
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    const load = async () => {
      switch (tab) {
        case "overview":
          setOverview(await getSubscriptionOverview());
          break;
        case "plans":
          setPlans(await getSubscriptionPlans());
          break;
        case "subscribers":
          setSubscribers(await getSubscribers({
            search,
            tier: tier === "all" ? "" : tier,
            status: subscriberStatus === "all" ? "" : subscriberStatus,
            billingInterval: interval === "all" ? "" : interval,
            page,
            pageSize: PAGE_SIZE,
          }));
          break;
        case "payments":
          setPayments(await getSubscriptionPayments({
            search,
            status: paymentStatus === "all" ? "" : paymentStatus,
            page,
            pageSize: PAGE_SIZE,
          }));
          break;
        case "revenue":
          setRevenue(await getRevenueReport());
          break;
        case "issues":
          setIssues(await getBillingIssues({
            search,
            type: issueType === "all" ? "" : issueType,
            page,
            pageSize: PAGE_SIZE,
          }));
          break;
        case "redeem":
          setBatches(await getRedeemCodeBatches());
          break;
      }
    };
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
  }, [
    canManage,
    interval,
    issueType,
    page,
    paymentStatus,
    refreshKey,
    search,
    subscriberStatus,
    tab,
    tier,
  ]);

  const availableTabs = useMemo<{ label: string; value: Tab }[]>(
    () => canManage
      ? [...TABS, { label: "Redeem Codes", value: "redeem" }]
      : TABS.map((item) => ({ label: item.label, value: item.value })),
    [canManage],
  );

  async function openSubscriber(userId: string) {
    setSelectedUserId(userId);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      setDetail(await getSubscriberDetail(userId));
    } catch (requestError) {
      setDetailError(getErrorMessage(requestError));
    } finally {
      setDetailLoading(false);
    }
  }

  function applySearch() {
    setPage(0);
    setSearch(searchDraft.trim());
  }

  async function createBatch() {
    setManageError(null);
    setManageNotice(null);
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      setManageError("Choose a quantity between 1 and 500.");
      return;
    }
    if (
      !Number.isInteger(durationMonths) ||
      durationMonths < 1 ||
      durationMonths > 36
    ) {
      setManageError("Choose a membership duration between 1 and 36 months.");
      return;
    }
    if (expiresOn) {
      const expiry = new Date(`${expiresOn}T23:59:59`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
        Number.isNaN(expiry.getTime()) ||
        expiry.getTime() <= Date.now()
      ) {
        setManageError("The expiry date must be a valid future date.");
        return;
      }
    }
    setCreatingBatch(true);
    setCreatedCodes([]);
    try {
      const result = await createRedeemCodeBatch({
        planTier,
        durationMonths,
        campaignType,
        label: batchLabel,
        expiresOn,
        quantity: count,
      });
      setCreatedCodes(result.codes);
      setBatchLabel("");
      setExpiresOn("");
      setManageNotice(
        `${result.codes.length} single-use codes created. Save the full codes now; they will not be available again.`,
      );
      setRefreshKey((key) => key + 1);
    } catch (requestError) {
      setManageError(getErrorMessage(requestError));
    } finally {
      setCreatingBatch(false);
    }
  }

  async function copyCodes() {
    try {
      await Clipboard.setStringAsync(createdCodes.join("\n"));
      setManageNotice("Redeem codes copied to the clipboard.");
    } catch (clipboardError) {
      setManageError(getErrorMessage(clipboardError));
    }
  }

  function confirmRevoke(id: string, isBatch: boolean) {
    Alert.alert(
      isBatch ? "Deactivate unused codes?" : "Deactivate this code?",
      isBatch
        ? "Unused codes in this batch will no longer be redeemable. Redeemed codes are unaffected."
        : "This code will no longer be redeemable.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Deactivate",
          style: "destructive",
          onPress: () => void revokeCode(id, isBatch),
        },
      ],
    );
  }

  async function revokeCode(id: string, isBatch: boolean) {
    setRevokingId(id);
    setManageError(null);
    setManageNotice(null);
    try {
      const changed = isBatch
        ? await revokeRedeemCodeBatch(id)
        : (await revokeRedeemCode(id)) ? 1 : 0;
      if (changed === 0) {
        setManageError("That code or batch is no longer active.");
        return;
      }
      setManageNotice(
        isBatch
          ? `${changed} unused code${changed === 1 ? "" : "s"} deactivated.`
          : "Redeem code deactivated.",
      );
      setRefreshKey((key) => key + 1);
    } catch (requestError) {
      setManageError(getErrorMessage(requestError));
    } finally {
      setRevokingId(null);
    }
  }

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
              <CircleDollarSign color={COLORS.accent} size={19} />
            </View>
            <View style={styles.titleText}>
              <Text style={styles.eyebrow}>STAFF WORKSPACE</Text>
              <Text style={styles.pageTitle}>Subscriptions</Text>
            </View>
            {loading ? <ActivityIndicator color={COLORS.accent} size="small" /> : null}
            <Pressable
              accessibilityLabel="Refresh subscription data"
              accessibilityRole="button"
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.refreshButton}
            >
              <RefreshCw color={COLORS.muted} size={17} />
            </Pressable>
          </View>
          <Text style={styles.bodyText}>
            Read-only subscription, billing, and revenue views. Payment status,
            refunds, and subscription access are not changed here.
          </Text>
        </View>

        <FilterChips<Tab>
          onSelect={(value) => {
            setTab(value);
            setPage(0);
            setError(null);
          }}
          options={availableTabs}
          selected={tab}
        />

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>This view could not be loaded</Text>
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

        {tab === "overview" && overview ? <OverviewView overview={overview} /> : null}
        {tab === "plans" ? <PlansView plans={plans} /> : null}
        {tab === "subscribers" ? (
          <SubscribersView
            onOpen={openSubscriber}
            onPageChange={setPage}
            onSearch={applySearch}
            onSubscriberStatusChange={(value) => {
              setSubscriberStatus(value);
              setPage(0);
            }}
            onTierChange={(value) => {
              setTier(value);
              setPage(0);
            }}
            onIntervalChange={(value) => {
              setInterval(value);
              setPage(0);
            }}
            page={page}
            result={subscribers}
            searchDraft={searchDraft}
            setSearchDraft={setSearchDraft}
            status={subscriberStatus}
            tier={tier}
            interval={interval}
            loading={loading}
          />
        ) : null}
        {tab === "payments" ? (
          <PaymentsView
            onPageChange={setPage}
            onSearch={applySearch}
            onStatusChange={(value) => {
              setPaymentStatus(value);
              setPage(0);
            }}
            page={page}
            result={payments}
            searchDraft={searchDraft}
            setSearchDraft={setSearchDraft}
            status={paymentStatus}
            loading={loading}
          />
        ) : null}
        {tab === "revenue" && revenue ? <RevenueView revenue={revenue} /> : null}
        {tab === "issues" ? (
          <IssuesView
            onPageChange={setPage}
            onSearch={applySearch}
            onTypeChange={(value) => {
              setIssueType(value);
              setPage(0);
            }}
            page={page}
            result={issues}
            searchDraft={searchDraft}
            setSearchDraft={setSearchDraft}
            type={issueType}
            loading={loading}
          />
        ) : null}
        {tab === "redeem" ? (
          <RedeemCodesView
            batches={batches}
            batchLabel={batchLabel}
            campaignType={campaignType}
            createdCodes={createdCodes}
            creatingBatch={creatingBatch}
            durationMonths={durationMonths}
            error={manageError}
            expiresOn={expiresOn}
            notice={manageNotice}
            onBatchLabelChange={setBatchLabel}
            onCampaignTypeChange={setCampaignType}
            onCopyCodes={() => void copyCodes()}
            onCreate={() => void createBatch()}
            onDurationChange={setDurationMonths}
            onExpiryChange={setExpiresOn}
            onPlanTierChange={setPlanTier}
            onQuantityChange={setQuantity}
            onRefresh={() => setRefreshKey((key) => key + 1)}
            onRevoke={(id, isBatch) => confirmRevoke(id, isBatch)}
            planTier={planTier}
            quantity={quantity}
            revokingId={revokingId}
            loading={loading}
          />
        ) : null}
      </ScrollView>

      <SubscriberModal
        detail={detail}
        error={detailError}
        loading={detailLoading}
        onClose={() => {
          setSelectedUserId(null);
          setDetail(null);
          setDetailError(null);
        }}
        onRetry={() => {
          if (selectedUserId) void openSubscriber(selectedUserId);
        }}
        visible={selectedUserId !== null}
      />
    </View>
  );
}

function OverviewView({ overview }: { overview: SubscriptionOverview }) {
  const metricItems: { label: string; value: string; icon: LucideIcon }[] = [
    { label: "Registered subscribers", value: overview.totalSubscribers.toLocaleString("en-ZA"), icon: Users },
    { label: "Active Free", value: overview.activeByTier.free.toLocaleString("en-ZA"), icon: Users },
    { label: "Active Plus", value: overview.activeByTier.plus.toLocaleString("en-ZA"), icon: CircleDollarSign },
    { label: "Active Premium", value: overview.activeByTier.premium.toLocaleString("en-ZA"), icon: CircleDollarSign },
    { label: "Active Elite", value: overview.activeByTier.elite.toLocaleString("en-ZA"), icon: CircleDollarSign },
    { label: "Monthly memberships", value: overview.activeMonthly.toLocaleString("en-ZA"), icon: CalendarDays },
    { label: "Annual memberships", value: overview.activeAnnual.toLocaleString("en-ZA"), icon: CalendarDays },
    { label: "Successful payments", value: overview.payments.succeeded.toLocaleString("en-ZA"), icon: CreditCard },
    { label: "Verified collected", value: formatMoney(overview.revenue.verifiedCollectedCents), icon: CircleDollarSign },
    { label: "Current month revenue", value: formatMoney(overview.revenue.currentMonthCents), icon: CalendarDays },
    { label: "MRR estimate", value: formatMoney(overview.revenue.mrrCents), icon: CircleDollarSign },
    { label: "ARR estimate", value: formatMoney(overview.revenue.arrCents), icon: CircleDollarSign },
  ];
  return (
    <View style={styles.section}>
      <View style={styles.metricGrid}>
        {metricItems.map((item) => <MetricCard key={item.label} {...item} />)}
      </View>
      <DataCard
        title="Payment status"
        subtitle={`${overview.payments.verifiedSucceeded} succeeded payments verified by Paystack`}
      >
        <View style={styles.detailRows}>
          <DetailRow label="Failed" value={overview.payments.failed.toLocaleString("en-ZA")} />
          <DetailRow label="Pending" value={overview.payments.pending.toLocaleString("en-ZA")} />
          <DetailRow label="Abandoned" value={overview.payments.abandoned.toLocaleString("en-ZA")} />
          <DetailRow label="Refunded" value={overview.payments.refunded.toLocaleString("en-ZA")} />
          <DetailRow label="Partially refunded" value={overview.payments.partiallyRefunded.toLocaleString("en-ZA")} />
        </View>
      </DataCard>
      {!overview.revenue.netCollectedAvailable ? (
        <NoticeCard
          icon={ShieldAlert}
          text="Refund amounts are not stored authoritatively, so net collected revenue is unavailable. Revenue figures show gross verified payments."
        />
      ) : null}
      <Text style={styles.footerNote}>
        Updated {formatTimestamp(overview.generatedAt)} ·{" "}
        {overview.revenue.refundsAvailable ? "Refund data available" : "Refund data unavailable"}
      </Text>
    </View>
  );
}

function PlansView({ plans }: { plans: SubscriptionPlan[] }) {
  return (
    <View style={styles.section}>
      <SectionTitle
        title="Plan catalogue"
        subtitle="Read-only plan data; Paystack secret credentials are not returned."
      />
      {!plans.length ? <EmptyState>No plans are configured.</EmptyState> : null}
      {plans.map((plan) => (
        <View key={plan.id} style={styles.dataCard}>
          <View style={styles.cardHeadingRow}>
            <View style={styles.cardHeadingText}>
              <Text style={styles.cardTitle}>{plan.name}</Text>
              <Text style={styles.cardSubtitle}>
                {formatLabel(plan.tier)} · {formatLabel(plan.billingInterval)}
              </Text>
            </View>
            <StatusPill value={plan.isActive ? "active" : "inactive"} />
          </View>
          <Text style={styles.planPrice}>{formatMoney(plan.amountCents, plan.currency)}</Text>
          <DetailRow label="Currency" value={plan.currency} />
          <DetailRow label="Paystack plan code" value={plan.paystackPlanCode ?? "—"} />
        </View>
      ))}
    </View>
  );
}

function SubscribersView({
  result,
  searchDraft,
  setSearchDraft,
  onSearch,
  tier,
  status,
  interval,
  onTierChange,
  onSubscriberStatusChange,
  onIntervalChange,
  page,
  onPageChange,
  onOpen,
  loading,
}: {
  result: SubscriptionPage<SubscriberRow> | null;
  searchDraft: string;
  setSearchDraft: (value: string) => void;
  onSearch: () => void;
  tier: (typeof TIERS)[number];
  status: (typeof SUBSCRIBER_STATUSES)[number];
  interval: (typeof BILLING_INTERVALS)[number];
  onTierChange: (value: (typeof TIERS)[number]) => void;
  onSubscriberStatusChange: (value: (typeof SUBSCRIBER_STATUSES)[number]) => void;
  onIntervalChange: (value: (typeof BILLING_INTERVALS)[number]) => void;
  page: number;
  onPageChange: (page: number) => void;
  onOpen: (userId: string) => void;
  loading: boolean;
}) {
  return (
    <View style={styles.section}>
      <SearchBox onChangeText={setSearchDraft} onSubmit={onSearch} value={searchDraft} />
      <SectionTitle title="Filter by tier" />
      <FilterChips onSelect={onTierChange} options={TIERS} selected={tier} />
      <SectionTitle title="Filter by status" />
      <FilterChips
        onSelect={onSubscriberStatusChange}
        options={SUBSCRIBER_STATUSES}
        selected={status}
      />
      <SectionTitle title="Billing interval" />
      <FilterChips
        onSelect={onIntervalChange}
        options={BILLING_INTERVALS}
        selected={interval}
      />
      {!result?.rows.length && !loading ? (
        <EmptyState>No subscribers match these filters.</EmptyState>
      ) : null}
      {result?.rows.map((subscriber) => (
        <Pressable
          accessibilityRole="button"
          key={subscriber.userId}
          onPress={() => onOpen(subscriber.userId)}
          style={styles.dataCard}
        >
          <View style={styles.cardHeadingRow}>
            <View style={styles.cardHeadingText}>
              <Text style={styles.cardTitle}>{subscriber.displayName}</Text>
              <Text style={styles.cardSubtitle} numberOfLines={1}>
                {subscriber.userId}
              </Text>
            </View>
            <StatusPill value={subscriber.status} />
          </View>
          <DetailRow label="Plan" value={`${subscriber.planName} · ${formatLabel(subscriber.billingInterval)}`} />
          <DetailRow label="Tier" value={formatLabel(subscriber.tier)} />
          <DetailRow label="Source" value={formatLabel(subscriber.source)} />
          <DetailRow
            label="Period ends"
            value={formatDate(subscriber.currentPeriodEnd)}
          />
          {subscriber.cancelAtPeriodEnd ? (
            <Text style={styles.warningNote}>Cancellation scheduled at period end</Text>
          ) : null}
          {subscriber.latestPayment ? (
            <DetailRow
              label="Latest verified payment"
              value={`${formatMoney(subscriber.latestPayment.amountCents, subscriber.latestPayment.currency)} · ${formatDate(subscriber.latestPayment.completedAt)}`}
            />
          ) : null}
          <Text style={styles.openDetailText}>View subscriber details ›</Text>
        </Pressable>
      ))}
      {result ? (
        <PageControls
          disabled={loading}
          onPageChange={onPageChange}
          page={page}
          pageSize={result.pageSize}
          total={result.total}
        />
      ) : null}
    </View>
  );
}

function PaymentsView({
  result,
  searchDraft,
  setSearchDraft,
  onSearch,
  status,
  onStatusChange,
  page,
  onPageChange,
  loading,
}: {
  result: SubscriptionPage<PaymentRow> | null;
  searchDraft: string;
  setSearchDraft: (value: string) => void;
  onSearch: () => void;
  status: (typeof PAYMENT_STATUSES)[number];
  onStatusChange: (value: (typeof PAYMENT_STATUSES)[number]) => void;
  page: number;
  onPageChange: (page: number) => void;
  loading: boolean;
}) {
  return (
    <View style={styles.section}>
      <SearchBox onChangeText={setSearchDraft} onSubmit={onSearch} value={searchDraft} />
      <FilterChips onSelect={onStatusChange} options={PAYMENT_STATUSES} selected={status} />
      <NoticeCard
        icon={ShieldAlert}
        text="Payment records are read-only. This workspace cannot issue refunds, change payment status, or modify subscription access."
      />
      {!result?.rows.length && !loading ? <EmptyState>No payment records found.</EmptyState> : null}
      {result?.rows.map((payment) => (
        <View key={payment.id} style={styles.dataCard}>
          <View style={styles.cardHeadingRow}>
            <View style={styles.cardHeadingText}>
              <Text style={styles.cardTitle}>{payment.subscriberName}</Text>
              <Text style={styles.cardSubtitle}>{payment.planName}</Text>
            </View>
            <StatusPill value={payment.status} />
          </View>
          <Text style={styles.planPrice}>{formatMoney(payment.amountCents, payment.currency)}</Text>
          <DetailRow label="Reference" value={payment.reference} />
          <DetailRow label="Provider" value={payment.provider} />
          <DetailRow label="Created" value={formatTimestamp(payment.createdAt)} />
          <DetailRow label="Completed" value={formatTimestamp(payment.completedAt)} />
          <DetailRow label="Paystack verified" value={payment.verified ? "Yes" : "No"} />
          {payment.investigation.requiresReview ? (
            <Text style={styles.warningNote}>
              Review required{payment.investigation.cancellationReason
                ? ` · ${formatLabel(payment.investigation.cancellationReason)}`
                : ""}
            </Text>
          ) : null}
        </View>
      ))}
      {result ? (
        <PageControls
          disabled={loading}
          onPageChange={onPageChange}
          page={page}
          pageSize={result.pageSize}
          total={result.total}
        />
      ) : null}
    </View>
  );
}

function RevenueView({ revenue }: { revenue: RevenueReport }) {
  const maximum = Math.max(1, ...revenue.trend.map((month) => month.collectedCents));
  const metrics = [
    ["Verified collected", revenue.verifiedCollectedCents],
    ["Current month", revenue.currentMonthCents],
    ["Monthly plan collections", revenue.monthlyPlanCollectedCents],
    ["Annual plan collections", revenue.annualPlanCollectedCents],
    ["MRR estimate", revenue.mrrCents],
    ["ARR estimate", revenue.arrCents],
  ] as const;
  return (
    <View style={styles.section}>
      <View style={styles.metricGrid}>
        {metrics.map(([label, amount]) => (
          <MetricCard
            icon={CircleDollarSign}
            key={label}
            label={label}
            value={formatMoney(amount)}
          />
        ))}
      </View>
      <DataCard
        title="Verified monthly collections"
        subtitle="Gross Paystack-verified collections grouped by completion month."
      >
        {revenue.trend.map((month) => (
          <View key={month.month} style={styles.trendRow}>
            <Text style={styles.trendMonth}>{month.month}</Text>
            <View style={styles.trendTrack}>
              <View
                style={[
                  styles.trendBar,
                  { width: `${Math.max(month.collectedCents ? 2 : 0, month.collectedCents / maximum * 100)}%` },
                ]}
              />
            </View>
            <Text style={styles.trendValue}>{formatMoney(month.collectedCents)}</Text>
          </View>
        ))}
      </DataCard>
      {!revenue.netCollectedAvailable ? (
        <NoticeCard
          icon={ShieldAlert}
          text="The existing transaction schema does not record authoritative refund amounts. Net revenue is unavailable; this report does not estimate it from status alone."
        />
      ) : null}
    </View>
  );
}

function IssuesView({
  result,
  searchDraft,
  setSearchDraft,
  onSearch,
  type,
  onTypeChange,
  page,
  onPageChange,
  loading,
}: {
  result: BillingIssuesPage | null;
  searchDraft: string;
  setSearchDraft: (value: string) => void;
  onSearch: () => void;
  type: string;
  onTypeChange: (value: string) => void;
  page: number;
  onPageChange: (page: number) => void;
  loading: boolean;
}) {
  return (
    <View style={styles.section}>
      <SearchBox onChangeText={setSearchDraft} onSubmit={onSearch} value={searchDraft} />
      <FilterChips
        onSelect={onTypeChange}
        options={ISSUE_TYPES.map(([value, label]) => ({ value, label }))}
        selected={type}
      />
      {result && !result.paymentVerificationFailuresAvailable ? (
        <NoticeCard
          icon={ShieldAlert}
          text="Payment verification failure history is not available in the existing production ledger."
        />
      ) : null}
      {!result?.rows.length && !loading ? (
        <EmptyState>No recorded billing issues require attention.</EmptyState>
      ) : null}
      {result?.rows.map((issue) => <BillingIssueCard issue={issue} key={`${issue.type}-${issue.id}`} />)}
      {result ? (
        <PageControls
          disabled={loading}
          onPageChange={onPageChange}
          page={page}
          pageSize={result.pageSize}
          total={result.total}
        />
      ) : null}
    </View>
  );
}

function BillingIssueCard({ issue }: { issue: BillingIssue }) {
  return (
    <View style={styles.dataCard}>
      <View style={styles.cardHeadingRow}>
        <View style={styles.cardHeadingText}>
          <Text style={styles.cardTitle}>{formatLabel(issue.type)}</Text>
          <Text style={styles.cardSubtitle}>{issue.subscriberName}</Text>
        </View>
        <StatusPill value={issue.status} />
      </View>
      <DetailRow label="Recorded" value={formatTimestamp(issue.createdAt)} />
      <DetailRow label="Reference" value={issue.reference ?? "—"} />
      <DetailRow
        label="Amount"
        value={typeof issue.amountCents === "number"
          ? formatMoney(issue.amountCents, issue.currency ?? "ZAR")
          : "—"}
      />
      <DetailRow label="Member ID" value={issue.userId} />
      {issue.periodEnd ? <DetailRow label="Period end" value={formatDate(issue.periodEnd)} /> : null}
      {issue.investigation?.cancellationReason ? (
        <Text style={styles.warningNote}>
          {formatLabel(issue.investigation.cancellationReason)}
        </Text>
      ) : null}
    </View>
  );
}

function RedeemCodesView({
  batches,
  batchLabel,
  campaignType,
  createdCodes,
  creatingBatch,
  durationMonths,
  error,
  expiresOn,
  notice,
  onBatchLabelChange,
  onCampaignTypeChange,
  onCopyCodes,
  onCreate,
  onDurationChange,
  onExpiryChange,
  onPlanTierChange,
  onQuantityChange,
  onRefresh,
  onRevoke,
  planTier,
  quantity,
  revokingId,
  loading,
}: {
  batches: RedeemCodeBatch[];
  batchLabel: string;
  campaignType: RedeemCodeCampaignType;
  createdCodes: string[];
  creatingBatch: boolean;
  durationMonths: number;
  error: string | null;
  expiresOn: string;
  notice: string | null;
  onBatchLabelChange: (value: string) => void;
  onCampaignTypeChange: (value: RedeemCodeCampaignType) => void;
  onCopyCodes: () => void;
  onCreate: () => void;
  onDurationChange: (value: number) => void;
  onExpiryChange: (value: string) => void;
  onPlanTierChange: (value: RedeemCodePlanTier) => void;
  onQuantityChange: (value: string) => void;
  onRefresh: () => void;
  onRevoke: (id: string, isBatch: boolean) => void;
  planTier: RedeemCodePlanTier;
  quantity: string;
  revokingId: string | null;
  loading: boolean;
}) {
  return (
    <View style={styles.section}>
      <DataCard
        title="Create a code batch"
        subtitle="Full codes are shown once and only their hashes are stored."
      >
        <Text style={styles.fieldLabel}>Membership plan tier</Text>
        <FilterChips
          onSelect={onPlanTierChange}
          options={PLAN_TIERS}
          selected={planTier}
        />
        <Text style={styles.fieldLabel}>Campaign type</Text>
        <FilterChips
          onSelect={onCampaignTypeChange}
          options={CAMPAIGN_TYPES}
          selected={campaignType}
        />
        <Text style={styles.fieldLabel}>Duration (months)</Text>
        <FilterChips
          onSelect={onDurationChange}
          options={[1, 2, 3, 6, 12, 24, 36].map((value) => ({
            label: `${value} mo`,
            value,
          }))}
          selected={durationMonths}
        />
        <TextInput
          accessibilityLabel="Batch label"
          maxLength={120}
          onChangeText={onBatchLabelChange}
          placeholder="Batch label (optional)"
          placeholderTextColor={COLORS.muted}
          style={styles.textInput}
          value={batchLabel}
        />
        <TextInput
          accessibilityLabel="Code quantity"
          keyboardType="number-pad"
          maxLength={3}
          onChangeText={onQuantityChange}
          placeholder="Quantity (1–500)"
          placeholderTextColor={COLORS.muted}
          style={styles.textInput}
          value={quantity}
        />
        <TextInput
          accessibilityLabel="Expiry date"
          onChangeText={onExpiryChange}
          placeholder="Expiry date, YYYY-MM-DD (optional)"
          placeholderTextColor={COLORS.muted}
          style={styles.textInput}
          value={expiresOn}
        />
        <Pressable
          accessibilityRole="button"
          disabled={creatingBatch}
          onPress={onCreate}
          style={[styles.primaryButton, creatingBatch && styles.disabledButton]}
        >
          {creatingBatch ? (
            <ActivityIndicator color={COLORS.background} size="small" />
          ) : (
            <Ticket color={COLORS.background} size={17} />
          )}
          <Text style={styles.primaryButtonText}>
            {creatingBatch ? "Creating secure codes…" : "Generate redeem codes"}
          </Text>
        </Pressable>
      </DataCard>

      {error ? <InlineNotice danger text={error} /> : null}
      {notice ? <InlineNotice text={notice} /> : null}

      {createdCodes.length ? (
        <DataCard
          title="New codes — save them now"
          subtitle="These full codes cannot be viewed again after leaving this page."
        >
          <Pressable accessibilityRole="button" onPress={onCopyCodes} style={styles.secondaryButton}>
            <ClipboardList color={COLORS.accent} size={17} />
            <Text style={styles.secondaryButtonText}>Copy all codes</Text>
          </Pressable>
          <View style={styles.codeList}>
            {createdCodes.map((code) => (
              <Text key={code} selectable style={styles.codeText}>{code}</Text>
            ))}
          </View>
        </DataCard>
      ) : null}

      <SectionTitle title="Recent batches" />
      <Pressable
        accessibilityRole="button"
        onPress={onRefresh}
        style={styles.secondaryButton}
      >
        <RefreshCw color={COLORS.accent} size={16} />
        <Text style={styles.secondaryButtonText}>Refresh batches</Text>
      </Pressable>
      {!loading && batches.length === 0 ? (
        <EmptyState>No redeem code batches have been created.</EmptyState>
      ) : null}
      {batches.map((batch) => (
        <RedeemBatchCard
          batch={batch}
          key={batch.id}
          onRevoke={onRevoke}
          revokingId={revokingId}
        />
      ))}
    </View>
  );
}

function RedeemBatchCard({
  batch,
  onRevoke,
  revokingId,
}: {
  batch: RedeemCodeBatch;
  onRevoke: (id: string, isBatch: boolean) => void;
  revokingId: string | null;
}) {
  const activeCount = batch.codes.filter((code) => code.status === "active").length;
  const redeemedCount = batch.codes.filter((code) => code.status === "redeemed").length;
  return (
    <View style={styles.dataCard}>
      <View style={styles.cardHeadingRow}>
        <View style={styles.cardHeadingText}>
          <Text style={styles.cardTitle}>{batch.label || "Untitled batch"}</Text>
          <Text style={styles.cardSubtitle}>
            {batch.planName} · {batch.durationMonths} mo · {formatLabel(batch.campaignType)}
          </Text>
        </View>
        <StatusPill value={batch.status} />
      </View>
      <DetailRow label="Created" value={formatTimestamp(batch.createdAt)} />
      <DetailRow label="Redeemed" value={`${redeemedCount}/${batch.codes.length}`} />
      {batch.expiresAt ? <DetailRow label="Expires" value={formatDate(batch.expiresAt)} /> : null}
      {batch.status === "active" && activeCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          disabled={revokingId !== null}
          onPress={() => onRevoke(batch.id, true)}
          style={styles.dangerButton}
        >
          <X color={COLORS.alert} size={15} />
          <Text style={styles.dangerButtonText}>
            {revokingId === batch.id ? "Deactivating…" : `Deactivate ${activeCount} unused`}
          </Text>
        </Pressable>
      ) : null}
      <View style={styles.codeList}>
        {batch.codes.map((code) => (
          <View key={code.id} style={styles.codeRow}>
            <View style={styles.cardHeadingText}>
              <Text style={styles.codeText}>
                VEYRA-•••••-•••••-•••••-{code.suffix}
              </Text>
              <Text style={styles.cardSubtitle}>
                {code.redeemedByName ?? (code.redeemedBy ? "VEYRA member" : "—")}
                {code.redeemedAt ? ` · ${formatDate(code.redeemedAt)}` : ""}
              </Text>
            </View>
            <StatusPill value={code.status} />
            {code.status === "active" && batch.status === "active" ? (
              <Pressable
                accessibilityLabel="Deactivate redeem code"
                accessibilityRole="button"
                disabled={revokingId !== null}
                onPress={() => onRevoke(code.id, false)}
                style={styles.codeRevokeButton}
              >
                <X color={COLORS.alert} size={15} />
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

function SubscriberModal({
  detail,
  error,
  loading,
  onClose,
  onRetry,
  visible,
}: {
  detail: SubscriberDetail | null;
  error: string | null;
  loading: boolean;
  onClose: () => void;
  onRetry: () => void;
  visible: boolean;
}) {
  const subscription = detail?.subscription;
  const plan = subscription?.plan;
  return (
    <Modal animationType="slide" onRequestClose={onClose} visible={visible}>
      <View style={styles.modalScreen}>
        <View style={styles.modalHeader}>
          <View style={styles.cardHeadingText}>
            <Text style={styles.eyebrow}>SUBSCRIBER DETAILS</Text>
            <Text style={styles.modalTitle}>
              {subscription?.displayName ?? "Subscriber"}
            </Text>
          </View>
          <Pressable accessibilityLabel="Close subscriber details" onPress={onClose} style={styles.closeButton}>
            <X color={COLORS.text} size={21} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.modalContent}>
          {loading ? <ActivityIndicator color={COLORS.accent} size="large" /> : null}
          {error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
          {subscription ? (
            <DataCard title="Membership">
              <DetailRow label="Member ID" value={recordString(subscription, "user_id") ?? "—"} />
              <DetailRow label="Plan" value={recordString(plan, "name") ?? "—"} />
              <DetailRow label="Status" value={recordString(subscription, "status") ?? "—"} />
              <DetailRow label="Source" value={recordString(subscription, "source") ?? "—"} />
              <DetailRow label="Period starts" value={formatDate(recordString(subscription, "current_period_start"))} />
              <DetailRow label="Period ends" value={formatDate(recordString(subscription, "current_period_end"))} />
              <DetailRow
                label="Cancellation scheduled"
                value={subscription.cancel_at_period_end === true ? "Yes" : "No"}
              />
            </DataCard>
          ) : null}
          {detail?.payments.length ? (
            <View style={styles.section}>
              <SectionTitle title="Payments" />
              {detail.payments.map((payment) => (
                <View key={payment.id} style={styles.dataCard}>
                  <View style={styles.cardHeadingRow}>
                    <Text style={styles.cardTitle}>{formatMoney(payment.amountCents, payment.currency)}</Text>
                    <StatusPill value={payment.status} />
                  </View>
                  <DetailRow label="Reference" value={payment.reference} />
                  <DetailRow label="Created" value={formatTimestamp(payment.createdAt)} />
                  <DetailRow label="Verified" value={payment.verified ? "Yes" : "No"} />
                </View>
              ))}
            </View>
          ) : null}
          {detail?.redeemedMemberships.length ? (
            <View style={styles.section}>
              <SectionTitle title="Redeemed memberships" />
              {detail.redeemedMemberships.map((membership, index) => {
                const nestedPlan = membership.plan;
                return (
                  <View key={recordString(membership, "id") ?? String(index)} style={styles.dataCard}>
                    <Text style={styles.cardTitle}>{recordString(nestedPlan, "name") ?? "Membership"}</Text>
                    <DetailRow label="Status" value={recordString(membership, "status") ?? "—"} />
                    <DetailRow label="Duration" value={`${String(membership.duration_months ?? "—")} months`} />
                    <DetailRow label="Redeemed" value={formatDate(recordString(membership, "redeemed_at"))} />
                    <DetailRow label="Ends" value={formatDate(recordString(membership, "ends_at"))} />
                  </View>
                );
              })}
            </View>
          ) : null}
          {detail && detail.payments.length === 0 && detail.redeemedMemberships.length === 0 ? (
            <EmptyState>No payment or redeem-code history is recorded.</EmptyState>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue} selectable>{value}</Text>
    </View>
  );
}

function NoticeCard({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <View style={styles.noticeCard}>
      <Icon color={COLORS.amber} size={18} />
      <Text style={styles.noticeText}>{text}</Text>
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
  titleText: { flex: 1 },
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
  section: { gap: 12 },
  sectionTitleWrap: { gap: 4, marginTop: 4 },
  sectionTitle: { color: COLORS.text, fontSize: 15, fontWeight: "700" },
  sectionSubtitle: { color: COLORS.muted, fontSize: 12, lineHeight: 17 },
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
  metricLabel: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  metricValue: { color: COLORS.text, fontSize: 18, fontWeight: "700" },
  metricNote: { color: COLORS.muted, fontSize: 10, lineHeight: 14 },
  dataCard: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    padding: 15,
    gap: 11,
  },
  cardHeadingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardHeadingText: { flex: 1, gap: 3 },
  cardTitle: { color: COLORS.text, fontSize: 14, fontWeight: "700" },
  cardSubtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  planPrice: { color: COLORS.accent, fontSize: 20, fontWeight: "700" },
  detailRows: { gap: 4, marginTop: 5 },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  detailLabel: { color: COLORS.muted, fontSize: 11, flex: 1 },
  detailValue: { color: COLORS.text, fontSize: 11, flex: 1.5, textAlign: "right" },
  statusPill: {
    alignSelf: "flex-start",
    borderRadius: 20,
    backgroundColor: "#3B3C55",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  statusSuccess: { backgroundColor: "#29483F" },
  statusWarning: { backgroundColor: "#53432D" },
  statusText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  statusSuccessText: { color: COLORS.success },
  statusWarningText: { color: COLORS.amber },
  footerNote: { color: COLORS.muted, fontSize: 10 },
  noticeCard: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: "#39364B",
    borderColor: "#69604A",
    borderWidth: 1,
    borderRadius: 13,
    padding: 12,
  },
  noticeText: { color: COLORS.muted, flex: 1, fontSize: 11, lineHeight: 16 },
  warningNote: { color: COLORS.amber, fontSize: 11, fontWeight: "600" },
  openDetailText: { color: COLORS.accent, fontSize: 11, fontWeight: "700", marginTop: 2 },
  emptyState: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 18,
    alignItems: "center",
    backgroundColor: COLORS.card,
  },
  emptyText: { color: COLORS.muted, fontSize: 12, textAlign: "center" },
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
  smallButton: {
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  smallButtonText: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  disabledButton: { opacity: 0.45 },
  pageControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 4,
  },
  smallMutedText: { color: COLORS.muted, fontSize: 10 },
  pageButtons: { flexDirection: "row", gap: 8 },
  errorCard: {
    borderWidth: 1,
    borderColor: "#865260",
    borderRadius: 14,
    backgroundColor: "#3D2B3D",
    padding: 14,
    gap: 8,
  },
  errorTitle: { color: COLORS.alert, fontSize: 13, fontWeight: "700" },
  errorText: { color: COLORS.muted, fontSize: 12, lineHeight: 17 },
  retryButton: { alignSelf: "flex-start", paddingVertical: 4 },
  retryText: { color: COLORS.accent, fontSize: 12, fontWeight: "700" },
  trendRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 },
  trendMonth: { color: COLORS.muted, width: 58, fontSize: 10 },
  trendTrack: { flex: 1, height: 7, backgroundColor: COLORS.cardRaised, borderRadius: 4, overflow: "hidden" },
  trendBar: { height: 7, backgroundColor: COLORS.accent, borderRadius: 4 },
  trendValue: { color: COLORS.text, minWidth: 84, textAlign: "right", fontSize: 10 },
  fieldLabel: { color: COLORS.muted, fontSize: 11, fontWeight: "700", marginTop: 4 },
  textInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    color: COLORS.text,
    fontSize: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.cardRaised,
  },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 3,
  },
  primaryButtonText: { color: COLORS.background, fontSize: 12, fontWeight: "800" },
  secondaryButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  secondaryButtonText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  dangerButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#80505D",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dangerButtonText: { color: COLORS.alert, fontSize: 10, fontWeight: "700" },
  inlineNotice: { backgroundColor: "#2E3D3B", padding: 11, borderRadius: 10 },
  inlineNoticeDanger: { backgroundColor: "#472F3E" },
  inlineNoticeText: { color: COLORS.success, fontSize: 11, lineHeight: 16 },
  inlineNoticeDangerText: { color: COLORS.alert },
  codeList: { gap: 7 },
  codeText: { color: COLORS.text, fontSize: 11, fontFamily: "monospace" },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  codeRevokeButton: { padding: 7 },
  modalScreen: { flex: 1, backgroundColor: COLORS.background },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: "700", marginTop: 3 },
  closeButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  modalContent: { padding: 16, paddingBottom: 36, gap: 14 },
});

