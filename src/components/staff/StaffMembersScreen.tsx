import { useEffect, useState } from "react";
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
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  Users,
} from "lucide-react-native";
import {
  getStaffMemberDirectory,
} from "../../data/staffMembers";
import type { StaffMemberDirectoryItem } from "../../data/staffMembersParser";
import { StaffMemberDetailScreen } from "./StaffMemberDetailScreen";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";

const PAGE_SIZE = 25;
const FILTERS = ["all", "active", "suspended"] as const;
type MemberStatusFilter = (typeof FILTERS)[number];

function formatDate(value: string | null): string {
  if (!value) return "No recorded activity";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function MemberRow({
  member,
  onPress,
}: {
  member: StaffMemberDirectoryItem;
  onPress: () => void;
}) {
  const suspended = member.accountStatus === "suspended";
  return (
    <Pressable
      accessibilityLabel={`View ${member.displayName}, ${member.accountStatus}`}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.memberRow}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {member.displayName.trim().slice(0, 1).toLocaleUpperCase("en-ZA") ||
            "V"}
        </Text>
      </View>
      <View style={styles.memberInfo}>
        <Text style={styles.memberName} numberOfLines={1}>
          {member.displayName}
        </Text>
        <Text style={styles.memberMeta}>
          Joined {formatDate(member.createdAt)}
        </Text>
        <Text style={styles.memberMeta}>
          Last active {formatDate(member.lastActiveAt)}
        </Text>
      </View>
      <View
        style={[
          styles.statusBadge,
          suspended && styles.suspendedBadge,
        ]}
      >
        <Text
          style={[
            styles.statusText,
            suspended && styles.suspendedText,
          ]}
        >
          {member.accountStatus}
        </Text>
      </View>
    </Pressable>
  );
}

export function StaffMembersScreen({ onBack }: { onBack: () => void }) {
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [draftSearch, setDraftSearch] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<MemberStatusFilter>("all");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    members: StaffMemberDirectoryItem[];
    total: number;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getStaffMemberDirectory({
      page,
      pageSize: PAGE_SIZE,
      search,
      accountStatus: status,
      sortDirection,
    })
      .then((directory) => {
        if (active) {
          setResult({
            members: directory.members,
            total: directory.total,
          });
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setResult(null);
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Member directory could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, refreshKey, search, sortDirection, status]);

  const pageCount = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));
  const firstItem = result?.total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const lastItem = Math.min(page * PAGE_SIZE, result?.total ?? 0);

  if (selectedMemberId) {
    return (
      <StaffMemberDetailScreen
        memberId={selectedMemberId}
        onBack={() => setSelectedMemberId(null)}
      />
    );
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
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={styles.backButton}
        >
          <ArrowLeft color={COLORS.muted} size={17} />
          <Text style={styles.backText}>Overview</Text>
        </Pressable>

        <Text style={styles.eyebrow}>MEMBER MANAGEMENT</Text>
        <Text style={styles.title}>All Members</Text>
        <Text style={styles.subtitle}>
          Search and review member accounts. Support and staff accounts are
          excluded; sensitive details remain protected by staff permissions.
        </Text>

        <View style={styles.searchBox}>
          <Search color={COLORS.muted} size={17} />
          <TextInput
            accessibilityLabel="Search members by name or member ID"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={100}
            onChangeText={setDraftSearch}
            onSubmitEditing={() => {
              setSearch(draftSearch.trim());
              setPage(1);
            }}
            placeholder="Search name or member ID"
            placeholderTextColor={COLORS.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={draftSearch}
          />
          <Pressable
            accessibilityLabel="Apply member search"
            accessibilityRole="button"
            onPress={() => {
              setSearch(draftSearch.trim());
              setPage(1);
            }}
            style={styles.searchButton}
          >
            <Text style={styles.searchButtonText}>Search</Text>
          </Pressable>
        </View>

        <View style={styles.filters}>
          {FILTERS.map((filter) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: status === filter }}
              key={filter}
              onPress={() => {
                setStatus(filter);
                setPage(1);
              }}
              style={[
                styles.filterButton,
                status === filter && styles.filterButtonSelected,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  status === filter && styles.filterTextSelected,
                ]}
              >
                {filter === "all"
                  ? "All"
                  : filter === "active"
                    ? "Active"
                    : "Suspended"}
              </Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityLabel={`Sort by registration, currently ${sortDirection === "desc" ? "newest first" : "oldest first"}`}
            accessibilityRole="button"
            onPress={() =>
              setSortDirection((direction) =>
                direction === "desc" ? "asc" : "desc",
              )
            }
            style={styles.sortButton}
          >
            <Text style={styles.sortText}>
              {sortDirection === "desc" ? "Newest" : "Oldest"}
            </Text>
          </Pressable>
        </View>

        <View style={styles.resultsHeading}>
          <View style={styles.resultsTitleRow}>
            <Users color={COLORS.accent} size={17} />
            <Text style={styles.resultsTitle}>All Members</Text>
          </View>
          <Text style={styles.resultsCount}>
            {loading
              ? "Updating…"
              : `${firstItem.toLocaleString("en-ZA")}–${lastItem.toLocaleString("en-ZA")} of ${(result?.total ?? 0).toLocaleString("en-ZA")}`}
          </Text>
        </View>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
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

        {!error && loading && !result ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={COLORS.accent} size="large" />
            <Text style={styles.emptyText}>Loading member records…</Text>
          </View>
        ) : null}

        {!error && !loading && result?.members.length === 0 ? (
          <View style={styles.emptyCard}>
            <Users color={COLORS.muted} size={24} />
            <Text style={styles.emptyTitle}>No members found</Text>
            <Text style={styles.emptyText}>
              Try a different name or account status.
            </Text>
          </View>
        ) : null}

        {result?.members.length ? (
          <View style={styles.memberList}>
            {result.members.map((member) => (
              <MemberRow
                key={member.userId}
                member={member}
                onPress={() => setSelectedMemberId(member.userId)}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.pagination}>
          <Pressable
            accessibilityLabel="Previous member page"
            accessibilityRole="button"
            disabled={page <= 1 || loading}
            onPress={() => setPage((current) => Math.max(1, current - 1))}
            style={[styles.pageButton, (page <= 1 || loading) && styles.disabled]}
          >
            <ChevronLeft color={COLORS.muted} size={19} />
          </Pressable>
          <Text style={styles.pageText}>
            Page {page} of {pageCount}
          </Text>
          <Pressable
            accessibilityLabel="Next member page"
            accessibilityRole="button"
            disabled={page >= pageCount || loading}
            onPress={() =>
              setPage((current) => Math.min(pageCount, current + 1))
            }
            style={[
              styles.pageButton,
              (page >= pageCount || loading) && styles.disabled,
            ]}
          >
            <ChevronRight color={COLORS.muted} size={19} />
          </Pressable>
        </View>
      </ScrollView>
    </View>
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
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 24,
  },
  backText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.8,
  },
  title: {
    color: COLORS.text,
    fontSize: 30,
    fontWeight: "700",
    marginTop: 7,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 6,
  },
  searchBox: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: 14,
    borderWidth: 1,
    gap: 9,
    marginTop: 20,
    paddingLeft: 12,
    paddingRight: 5,
  },
  searchInput: {
    color: COLORS.text,
    flex: 1,
    fontSize: 12,
    paddingVertical: 10,
  },
  searchButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchButtonText: {
    color: COLORS.background,
    fontSize: 11,
    fontWeight: "700",
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  filterButton: {
    minHeight: 44,
    justifyContent: "center",
    borderColor: COLORS.border,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterButtonSelected: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterText: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "600",
  },
  filterTextSelected: {
    color: COLORS.background,
  },
  sortButton: {
    marginLeft: "auto",
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  sortText: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: "700",
  },
  resultsHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 25,
    marginBottom: 11,
  },
  resultsTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resultsTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "700",
  },
  resultsCount: {
    color: COLORS.muted,
    fontSize: 10,
  },
  memberList: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: STAFF_LAYOUT.cardRadius,
    borderWidth: 1,
    overflow: "hidden",
  },
  memberRow: {
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    borderBottomColor: COLORS.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: COLORS.cardRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: COLORS.accent,
    fontSize: 15,
    fontWeight: "700",
  },
  memberInfo: {
    flex: 1,
    minWidth: 0,
  },
  memberName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "700",
  },
  memberMeta: {
    color: COLORS.muted,
    fontSize: 9,
    marginTop: 4,
  },
  statusBadge: {
    backgroundColor: "rgba(166, 229, 192, 0.12)",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  suspendedBadge: {
    backgroundColor: "rgba(240, 165, 181, 0.14)",
  },
  statusText: {
    color: COLORS.active,
    fontSize: 9,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  suspendedText: {
    color: COLORS.suspended,
  },
  loadingCard: {
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 28,
  },
  emptyCard: {
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 28,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 12,
  },
  emptyText: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 9,
    textAlign: "center",
  },
  errorCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.suspended,
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
  },
  errorText: {
    color: COLORS.text,
    fontSize: 12,
    lineHeight: 18,
  },
  retryButton: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.accent,
    borderRadius: 9,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  retryText: {
    color: COLORS.background,
    fontSize: 11,
    fontWeight: "700",
  },
  pagination: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    marginTop: 14,
  },
  pageButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderRadius: 12,
    borderWidth: 1,
  },
  disabled: {
    opacity: 0.4,
  },
  pageText: {
    color: COLORS.muted,
    fontSize: 11,
  },
});
