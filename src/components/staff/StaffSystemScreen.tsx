import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  UserCog,
} from "lucide-react-native";
import {
  getMyStaffAccess,
  getStaffAuditEvents,
  type MyStaffAccess,
  type StaffAuditEvent,
} from "../../data/staffSystem";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function formatLabel(value: string): string {
  return value.replaceAll("_", " ").replace(/\./g, " · ");
}

const AUDIT_PAGE_SIZE = 25;

function AuditEventRow({ event }: { event: StaffAuditEvent }) {
  return (
    <View style={styles.eventRow}>
      <View style={styles.eventCopy}>
        <Text style={styles.eventAction}>{formatLabel(event.action)}</Text>
        <Text style={styles.eventTime}>{formatTimestamp(event.createdAt)}</Text>
      </View>
      {event.targetUserId ? (
        <Text style={styles.eventTarget}>Member-related</Text>
      ) : null}
    </View>
  );
}

function StaffAuditEventsScreen({ onBack }: { onBack: () => void }) {
  const [events, setEvents] = useState<StaffAuditEvent[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getStaffAuditEvents(AUDIT_PAGE_SIZE + 1, page * AUDIT_PAGE_SIZE)
      .then((result) => {
        if (active) {
          setEvents(result.slice(0, AUDIT_PAGE_SIZE));
          setHasMore(result.length > AUDIT_PAGE_SIZE);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setEvents([]);
          setHasMore(false);
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Audit events could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, refreshKey]);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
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
          <ArrowLeft color={COLORS.accent} size={17} />
          <Text style={styles.backText}>System</Text>
        </Pressable>
        <Text style={styles.eyebrow}>SYSTEM</Text>
        <Text style={styles.title}>All audit events</Text>
        <Text style={styles.subtitle}>
          Administrative events, newest first. Access is enforced by the
          existing audit-log policy.
        </Text>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Audit events could not be loaded</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.retryButton}
            >
              <RefreshCw color={COLORS.accent} size={15} />
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading && !events.length ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.stateText}>Loading audit events…</Text>
          </View>
        ) : null}

        {!loading && !error && events.length === 0 ? (
          <View style={styles.panel}>
            <Text style={styles.emptyText}>No audit events are available.</Text>
          </View>
        ) : null}

        {events.length ? (
          <View style={styles.panel}>
            <View style={styles.panelHeading}>
              <ShieldCheck color={COLORS.accent} size={18} />
              <Text style={styles.panelTitle}>
                Events {page * AUDIT_PAGE_SIZE + 1}–
                {page * AUDIT_PAGE_SIZE + events.length}
              </Text>
            </View>
            {events.map((event) => (
              <AuditEventRow event={event} key={event.id} />
            ))}
            <View style={styles.pagination}>
              <Pressable
                accessibilityLabel="Previous audit events page"
                accessibilityRole="button"
                disabled={page === 0 || loading}
                onPress={() => setPage((current) => Math.max(0, current - 1))}
                style={[
                  styles.pageButton,
                  (page === 0 || loading) && styles.disabled,
                ]}
              >
                <ChevronLeft color={COLORS.muted} size={19} />
              </Pressable>
              <Text style={styles.pageText}>Page {page + 1}</Text>
              <Pressable
                accessibilityLabel="Next audit events page"
                accessibilityRole="button"
                disabled={!hasMore || loading}
                onPress={() => setPage((current) => current + 1)}
                style={[
                  styles.pageButton,
                  (!hasMore || loading) && styles.disabled,
                ]}
              >
                <ChevronRight color={COLORS.muted} size={19} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

export function StaffSystemScreen({
  canViewAudit,
  canManageSystem,
  onBack,
}: {
  canViewAudit: boolean;
  canManageSystem: boolean;
  onBack: () => void;
}) {
  const [access, setAccess] = useState<MyStaffAccess | null>(null);
  const [events, setEvents] = useState<StaffAuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showAllAuditEvents, setShowAllAuditEvents] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const results = await Promise.allSettled([
      getMyStaffAccess(),
      canViewAudit ? getStaffAuditEvents() : Promise.resolve([]),
    ]);

    const accessResult = results[0];
    const auditResult = results[1];
    if (accessResult.status === "fulfilled") {
      setAccess(accessResult.value);
    } else {
      setAccess(null);
    }
    if (auditResult.status === "fulfilled") {
      setEvents(auditResult.value);
    } else {
      setEvents([]);
    }

    const failures = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) =>
        result.reason instanceof Error
          ? result.reason.message
          : "System information could not be loaded.",
      );
    if (failures.length) setError(failures.join(" "));
    setLoading(false);
  }, [canViewAudit]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (showAllAuditEvents) {
    return (
      <StaffAuditEventsScreen
        onBack={() => setShowAllAuditEvents(false)}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            onRefresh={() => setRefreshKey((key) => key + 1)}
            refreshing={loading}
            tintColor={COLORS.accent}
          />
        }
      >
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹ Staff workspace</Text>
        </Pressable>
        <Text style={styles.eyebrow}>SYSTEM</Text>
        <Text style={styles.title}>Staff access & audit</Text>
        <Text style={styles.subtitle}>
          Review your assigned access and recent administrative events.
        </Text>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Some system data could not be loaded</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRefreshKey((key) => key + 1)}
              style={styles.retryButton}
            >
              <RefreshCw color={COLORS.accent} size={15} />
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading && !access ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.stateText}>Loading system access…</Text>
          </View>
        ) : null}

        {access ? (
          <>
            <View style={styles.panel}>
              <View style={styles.panelHeading}>
                <UserCog color={COLORS.accent} size={18} />
                <Text style={styles.panelTitle}>Your staff account</Text>
              </View>
              <Text style={styles.accountName}>{access.fullName}</Text>
              <Text style={styles.accountEmail}>{access.email}</Text>
              <Text style={styles.sectionLabel}>Assigned roles</Text>
              {access.roles.length ? (
                <View style={styles.chipRow}>
                  {access.roles.map((role) => (
                    <View key={role.code} style={styles.chip}>
                      <Text style={styles.chipText}>{role.name}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.emptyText}>No active staff roles are assigned.</Text>
              )}
              <Text style={styles.sectionLabel}>Effective permissions</Text>
              {access.permissions.length ? (
                <View style={styles.permissionList}>
                  {access.permissions.map((permission) => (
                    <Text key={permission} style={styles.permissionText}>
                      {formatLabel(permission)}
                    </Text>
                  ))}
                </View>
              ) : (
                <Text style={styles.emptyText}>No effective permissions were returned.</Text>
              )}
            </View>
          </>
        ) : null}

        {canViewAudit ? (
          <View style={styles.panel}>
            <View style={styles.panelHeading}>
              <ShieldCheck color={COLORS.accent} size={18} />
              <Text style={styles.panelTitle}>Recent audit events</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowAllAuditEvents(true)}
                style={styles.viewAllButton}
              >
                <Text style={styles.viewAllText}>View all</Text>
                <ChevronRight color={COLORS.accent} size={16} />
              </Pressable>
            </View>
            <Text style={styles.panelSubtitle}>
              Latest 5 staff events.
            </Text>
            {events.length ? (
              events.map((event) => (
                <AuditEventRow event={event} key={event.id} />
              ))
            ) : (
              <Text style={styles.emptyText}>
                {loading ? "Loading audit events…" : "No audit events are available."}
              </Text>
            )}
          </View>
        ) : null}

        {canManageSystem ? (
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>System settings are read-only</Text>
            <Text style={styles.infoText}>
              The current mobile workspace only provides a read-only system overview.
            </Text>
          </View>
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
    borderRadius: STAFF_LAYOUT.cardRadius,
    padding: 15,
    gap: 10,
  },
  panelHeading: { flexDirection: "row", alignItems: "center", gap: 9 },
  panelTitle: { color: COLORS.text, fontSize: 14, fontWeight: "800" },
  viewAllButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 8,
  },
  viewAllText: { color: COLORS.accent, fontSize: 12, fontWeight: "700" },
  panelSubtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  accountName: { color: COLORS.text, fontSize: 17, fontWeight: "800" },
  accountEmail: { color: COLORS.muted, fontSize: 12 },
  sectionLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginTop: 4,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { backgroundColor: COLORS.cardRaised, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  chipText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  permissionList: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  permissionText: {
    color: COLORS.text,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 10,
  },
  eventRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 11,
  },
  eventCopy: { flex: 1, gap: 3 },
  eventAction: { color: COLORS.text, fontSize: 12, fontWeight: "700" },
  eventTime: { color: COLORS.muted, fontSize: 10 },
  eventTarget: { color: COLORS.muted, fontSize: 9 },
  pagination: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    marginTop: 14,
  },
  pageButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.cardRaised,
    borderColor: COLORS.border,
    borderRadius: 12,
    borderWidth: 1,
  },
  pageText: { color: COLORS.muted, fontSize: 12 },
  disabled: { opacity: 0.4 },
  emptyText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  errorCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.alert,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  errorTitle: { color: COLORS.text, fontSize: 13, fontWeight: "800" },
  errorText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  retryButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.cardRaised,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  retryText: { color: COLORS.accent, fontSize: 11, fontWeight: "700" },
  stateCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    alignItems: "center",
    gap: 9,
  },
  stateText: { color: COLORS.muted, fontSize: 12 },
  infoCard: { backgroundColor: COLORS.cardRaised, borderRadius: 14, padding: 14, gap: 6 },
  infoTitle: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  infoText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
});
