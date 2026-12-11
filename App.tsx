import { AppState } from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Vibration,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { User } from "@supabase/supabase-js";
import { randomUUID } from "expo-crypto";
import {
  BadgeCheck,
  Bell,
  ChevronLeft,
  ChevronRight,
  Compass,
  EllipsisVertical,
  ExternalLink,
  Heart,
  HeartHandshake,
  LockKeyhole,
  MessageCircle,
  RefreshCw,
  Sparkles,
  UserRound,
  Video,
  Eye,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { AuthScreen } from "./src/auth/AuthScreen";
import { StaffWorkspaceScreen } from "./src/components/staff/StaffWorkspaceScreen";
import { StaffSecurityGate } from "./src/components/staff/StaffSecurityGate";
import {
  type AuthFormMode,
  createEmailAccount,
  createLocalTestStaffAccount,
  localStaffSignupEnabled,
  resendSignupConfirmation,
  sendPasswordReset,
  signInWithAppleToken,
  signInWithEmail,
  signInWithGoogleIdToken,
  signOutFromAuth,
} from "./src/auth/auth";
import { supabaseAuth, supabaseClient } from "./src/lib/supabaseClient";
import {
  getAppReleases,
  getUnseenAppReleaseCount,
  markAppReleasesSeen,
} from "./src/data/appReleases";
import type { AppReleaseUpdate } from "./src/data/appReleases";
import { OnboardingFlow } from "./src/auth/OnboardingFlow";
import { IdentityVerifiedBadge } from "./src/components/IdentityVerifiedBadge";
import { ChatScreen } from "./src/components/chat/ChatScreen";
import {
  clearSessionLockedMessagesCache,
  getChatFeed,
  removeChatCache,
} from "./src/data/chat";
import { VideoDiscoveryScreen } from "./src/components/video/VideoDiscoveryScreen";
import { ChemistryScreen } from "./src/components/chemistry/ChemistryScreen";
import { ProfileScreen } from "./src/components/profile/ProfileScreen";
import { SubscriptionUpgradePrompt } from "./src/components/profile/SubscriptionUpgradePrompt";
import { ProfilePhotoGallery } from "./src/components/ProfilePhotoGallery";
import VeyraImage from "./src/reusables/VeyraImage";
import { getDatingProfile, saveDatingProfile } from "./src/data/datingProfile";
import { getMyAppRoute } from "./src/data/staffAccess";
import {
  getNextOnboardingStep,
  isAdultBirthday,
  removeLocalDatingProfile,
  type LocalDatingProfile,
} from "./src/data/localProfile";
import {
  getDailyFiveFeed,
  getExploreFeed,
  getLikesFeed,
  getProfileVisitors,
  recordProfileView,
  respondToProfileVisitor,
  respondToReceivedLike,
  replaceDailyFiveRecommendation,
  saveDailyFiveDecision,
  saveExploreDecision,
  type CompatibilityBreakdown,
  type DailyFiveFeed,
  type DiscoveryAction,
  type DiscoveryPerson,
  type ExploreEmptyReason,
  type ExploreFeed,
  type LikesFeed,
  type LikeRecord,
  type ProfileVisitorRecord,
} from "./src/data/dailyDiscovery";
import type { DailyFiveReplacementSummary } from "./src/data/dailyFiveReplacementResponse";
import { removePrivacySettingsCache } from "./src/asyncStore/profileStore/privacySettingsStore";
import { removeNotificationSettingsCache } from "./src/asyncStore/profileStore/notificationSettingsStore";
import {
  removeLikesTabCache,
} from "./src/asyncStore/likesTabStore";
import {
  addMemberNotificationDeepLinkListener,
  addMemberNotificationReceivedListener,
  addMemberNotificationResponseListener,
  clearPushNotificationRegistrationCache,
  getMemberNotifications,
  getUnreadMemberNotificationCount,
  markAllMemberNotificationsRead,
  markMemberNotificationRead,
  openMemberNotificationLink,
  registerPushNotifications,
  removePushNotificationRegistration,
  type MemberNotification,
} from "./src/data/memberNotifications";
import { removeVerificationDataCache } from "./src/asyncStore/profileStore/verificationSettingsStore";
import {
  blockUser,
  getPrivacyData,
  hideProfile,
  reportAndBlockProfile,
  type SafetyReportReason,
} from "./src/data/privacySettings";
import { recordMemberActivity } from "./src/data/support";
import { startAppPresence, useOnlineStatuses } from "./src/data/onlinePresence";
import { getVideoDiscoveryStatus } from "./src/data/videoDiscovery";
import {
  SubscriptionEntitlementsProvider,
  useSubscriptionEntitlements,
} from "./src/data/SubscriptionEntitlementsProvider";
import {
  createReplacementUsageRefreshCoordinator,
  type ReplacementUsageRefreshState,
} from "./src/data/replacementUsageRefresh";
import type { OnboardingStep } from "./src/data/localProfile";
import {
  brandColors,
  systemColors,
  type SystemColors,
} from "./src/systemColors";
import VeyraLoader from "./src/reusables/VeyraLoader";

type Tab = "discover" | "video" | "likes" | "chats" | "profile";
type DiscoveryMode = "daily" | "explore";
type LikesSection = "likes" | "matches" | "visitors";
type LikeDirection = "received" | "sent";
type VisitorFilter = "all" | "new" | "recent";
type NotificationFilter = "all" | "unread" | "read";
type Person = DiscoveryPerson;
type SwipeAction = DiscoveryAction;

const SAFETY_REPORT_REASONS: {
  value: SafetyReportReason;
  label: string;
}[] = [
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "spam", label: "Spam or scam" },
  { value: "fake_profile", label: "Fake profile" },
  { value: "other", label: "Something else" },
];

const COMPATIBILITY_DIMENSIONS: {
  key: keyof Omit<CompatibilityBreakdown, "version">;
  label: string;
  weight: number;
}[] = [
  {
    key: "relationshipIntentions",
    label: "Relationship intentions",
    weight: 25,
  },
  { key: "coreValues", label: "Core values", weight: 25 },
  { key: "lifestyle", label: "Lifestyle", weight: 15 },
  { key: "datingDNA", label: "Dating DNA", weight: 15 },
  { key: "sharedInterests", label: "Shared interests", weight: 10 },
  { key: "communication", label: "Communication", weight: 10 },
];

const ACCENT = brandColors.accent;
const MUTED = "#B8B9D2";

type AuthStage =
  | "loading"
  | "signed-out"
  | "onboarding"
  | "discover"
  | "staff"
  | "staff-restricted"
  | "error";

function notificationDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) =>
    parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function nextJohannesburgMidnight(date: Date): Date {
  const [year, month, day] = notificationDateKey(date).split("-").map(Number);
  const targetLocalTime = Date.UTC(year, month - 1, day + 1);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const offsetAt = (instant: Date) => {
    const parts = formatter.formatToParts(instant);
    const part = (type: string) =>
      Number(parts.find((value) => value.type === type)?.value ?? 0);
    const localTime = Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour"),
      part("minute"),
      part("second"),
    );
    return localTime - Math.floor(instant.getTime() / 1000) * 1000;
  };

  let midnight = new Date(targetLocalTime - offsetAt(date));
  midnight = new Date(targetLocalTime - offsetAt(midnight));
  return midnight;
}

function notificationDateGroup(createdAt: string): string {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return "EARLIER";

  const today = notificationDateKey(new Date());
  const yesterdayDate = new Date(`${today}T12:00:00Z`);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const dateKey = notificationDateKey(date);
  if (dateKey === today) return "TODAY";
  if (dateKey === notificationDateKey(yesterdayDate)) return "YESTERDAY";
  return "EARLIER";
}

function notificationTimeLabel(createdAt: string): string {
  const timestamp = new Date(createdAt).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";

  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - timestamp) / 60_000),
  );

  if (elapsedMinutes < 1) return "Just now";
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} minute${elapsedMinutes === 1 ? "" : "s"} ago`;
  }
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    return `${elapsedHours} hour${elapsedHours === 1 ? "" : "s"} ago`;
  }
  if (notificationDateGroup(createdAt) === "YESTERDAY") return "Yesterday";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(timestamp));
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SubscriptionEntitlementsProvider>
        <AppContent />
      </SubscriptionEntitlementsProvider>
    </SafeAreaProvider>
  );
}

function AppContent() {
  const { setAuthenticatedUser, refreshEntitlements } =
    useSubscriptionEntitlements();
  const [stage, setStage] = useState<AuthStage>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [localProfile, setLocalProfile] = useState<LocalDatingProfile | null>(
    null,
  );
  const [authError, setAuthError] = useState("");
  const [authErrorTitle, setAuthErrorTitle] = useState(
    "We couldn’t load your profile",
  );
  const [sessionNotice, setSessionNotice] = useState("");
  const authLoadAttempt = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const loadAuthenticatedUser = useCallback(
    async (currentUser: User) => {
      const attempt = ++authLoadAttempt.current;
      activeUserId.current = currentUser.id;
      clearSessionLockedMessagesCache();
      setUser(currentUser);
      setLocalProfile(null);
      setAuthError("");
      setAuthErrorTitle("We couldn’t verify your access");
      setSessionNotice("");
      setStage("loading");
      setAuthenticatedUser(null);
      try {
        const appRoute = await getMyAppRoute();
        if (
          attempt !== authLoadAttempt.current ||
          activeUserId.current !== currentUser.id
        ) {
          return;
        }
        if (appRoute === "staff") {
          setStage("staff");
          return;
        }
        if (appRoute === "restricted") {
          setStage("staff-restricted");
          return;
        }

        setAuthenticatedUser(currentUser.id);
        setAuthErrorTitle("We couldn’t load your profile");
        const loadedProfile = await getDatingProfile(currentUser.id);
        const signupBirthday = currentUser.user_metadata?.birthday;
        const profile =
          !loadedProfile.profile.birthday &&
          typeof signupBirthday === "string" &&
          isAdultBirthday(signupBirthday)
            ? {
                ...loadedProfile,
                profile: {
                  ...loadedProfile.profile,
                  birthday: signupBirthday,
                },
              }
            : loadedProfile;
        if (
          attempt !== authLoadAttempt.current ||
          activeUserId.current !== currentUser.id
        ) {
          return;
        }
        setLocalProfile(profile);
        setStage(
          getNextOnboardingStep(profile) === "complete"
            ? "discover"
            : "onboarding",
        );
      } catch (error) {
        if (
          attempt !== authLoadAttempt.current ||
          activeUserId.current !== currentUser.id
        ) {
          return;
        }
        setAuthError(
          error instanceof Error
            ? error.message
            : "Could not load your profile.",
        );
        setStage("error");
      }
    },
    [setAuthenticatedUser],
  );

  useEffect(() => {
    if (!supabaseAuth) {
      authLoadAttempt.current += 1;
      activeUserId.current = null;
      setAuthenticatedUser(null);
      setUser(null);
      setStage("signed-out");
      return;
    }

    const {
      data: { subscription },
    } = supabaseAuth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      if (session?.user) {
        const previousUserId = activeUserId.current;
        if (previousUserId && previousUserId !== session.user.id) {
          void removeLikesTabCache(previousUserId).catch(
            (cacheError: unknown) => {
              console.error(
                "Could not clear the previous account's Likes cache.",
                cacheError,
              );
            },
          );
        }
        setSessionNotice("");
        void loadAuthenticatedUser(session.user);
        return;
      }
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_OUT") return;
      const signedOutUserId = activeUserId.current;
      if (signedOutUserId) {
        void removeLikesTabCache(signedOutUserId).catch(
          (cacheError: unknown) => {
            console.error(
              "Could not clear the signed-out Likes cache.",
              cacheError,
            );
          },
        );
      }
      clearSessionLockedMessagesCache();
      authLoadAttempt.current += 1;
      activeUserId.current = null;
      setAuthenticatedUser(null);
      setUser(null);
      setLocalProfile(null);
      setAuthError("");
      setStage("signed-out");
    });
    return () => subscription.unsubscribe();
  }, [loadAuthenticatedUser, setAuthenticatedUser]);

  useEffect(() => {
    if (!user || (stage !== "onboarding" && stage !== "discover")) return;
    void refreshEntitlements().catch((error: unknown) => {
      console.error("Could not refresh subscription entitlements.", error);
    });
  }, [refreshEntitlements, stage, user?.id]);

  useEffect(() => {
    const client = supabaseClient;
    if (!client) return;

    void client.auth.startAutoRefresh();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void client.auth.startAutoRefresh();
        if (
          activeUserId.current &&
          stage === "onboarding"
        ) {
          void refreshEntitlements().catch((error: unknown) => {
            console.error(
              "Could not refresh subscription entitlements on resume.",
              error,
            );
          });
        }
      } else {
        clearSessionLockedMessagesCache();
        void client.auth.stopAutoRefresh();
      }
    });
    return () => {
      subscription.remove();
      void client.auth.stopAutoRefresh();
    };
  }, [refreshEntitlements, stage]);

  useEffect(() => {
    if (!user || (stage !== "onboarding" && stage !== "discover")) return;
    const recordActivity = () => {
      void recordMemberActivity().catch((error: unknown) => {
        console.error("Could not record member activity.", error);
      });
    };

    if (AppState.currentState === "active") recordActivity();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") recordActivity();
    });

    return () => subscription.remove();
  }, [stage, user]);

  const handleEmail = useCallback(
    async (
      email: string,
      password: string,
      mode: AuthFormMode,
      birthday: string | null,
    ) => {
      if (mode === "sign-up") {
        if (!birthday) throw new Error("Choose your birthday to sign up.");
        return createEmailAccount(email, password, birthday);
      }
      await signInWithEmail(email, password);
    },
    [],
  );
  const handleLocalStaffSignup = useCallback(
    async (email: string, password: string, fullName: string) => {
      const currentUser = await createLocalTestStaffAccount(
        email,
        password,
        fullName,
      );
      await loadAuthenticatedUser(currentUser);
    },
    [loadAuthenticatedUser],
  );
  const handleGoogle = useCallback(async (idToken: string) => {
    await signInWithGoogleIdToken(idToken);
  }, []);
  const handleApple = useCallback(
    async (identityToken: string, rawNonce: string) => {
      await signInWithAppleToken(identityToken, rawNonce);
    },
    [],
  );
  const handleResetPassword = useCallback(async (email: string) => {
    await sendPasswordReset(email);
  }, []);
  const handleResendConfirmation = useCallback(async (email: string) => {
    await resendSignupConfirmation(email);
  }, []);
  const handleStaffSignOut = useCallback(async () => {
    let auditNotice = "";
    if (supabaseClient) {
      try {
        const { error: auditError } = await supabaseClient.rpc(
          "record_staff_auth_event",
          { p_action: "staff.logout" },
        );
        if (auditError) {
          auditNotice =
            "You were signed out, but the security history could not record the sign-out.";
        }
      } catch {
        auditNotice =
          "You were signed out, but the security history could not record the sign-out.";
      }
    }

    try {
      await signOutFromAuth();
      if (auditNotice) setSessionNotice(auditNotice);
    } catch (signOutError) {
      setAuthErrorTitle("Could not sign out");
      setAuthError(
        signOutError instanceof Error
          ? signOutError.message
          : "Your session could not be signed out.",
      );
      setStage("error");
    }
  }, []);
  const handleSaveProfile = useCallback(
    async (profile: LocalDatingProfile) => {
      if (!user) throw new Error("Sign in again to save your profile.");
      const savedProfile = await saveDatingProfile(user.id, profile);
      setLocalProfile(savedProfile);
      return savedProfile;
    },
    [user],
  );

  if (stage === "loading") return <LoadingScreen />;

  if (stage === "signed-out") {
    return (
      <AuthScreen
        notice={sessionNotice}
        localStaffSignupEnabled={localStaffSignupEnabled}
        onGoogle={handleGoogle}
        onApple={handleApple}
        onLocalStaffSignup={handleLocalStaffSignup}
        onEmail={handleEmail}
        onResetPassword={handleResetPassword}
        onResendConfirmation={handleResendConfirmation}
      />
    );
  }

  if (stage === "error" && user) {
    return (
      <StartupErrorScreen
        title={authErrorTitle}
        message={authError}
        onRetry={() => void loadAuthenticatedUser(user)}
        onSignOut={() => void signOutFromAuth()}
      />
    );
  }

  if (stage === "staff" || stage === "staff-restricted") {
    if (stage === "staff-restricted") {
      return (
        <StaffWorkspaceScreen
          accessUnavailable
          onSignOut={() => void signOutFromAuth()}
        />
      );
    }
    return (
      <StaffSecurityGate onSignOut={() => void handleStaffSignOut()}>
        <StaffWorkspaceScreen
          accessUnavailable={false}
          onSignOut={() => void handleStaffSignOut()}
        />
      </StaffSecurityGate>
    );
  }

  if (stage === "onboarding" && user && localProfile) {
    return (
      <OnboardingFlow
        initialProfile={localProfile}
        onSave={handleSaveProfile}
        onComplete={() => setStage("discover")}
        onAgeRestricted={async () => {
          setSessionNotice(
            "VEYRA is for adults 18 and older. You’ve been signed out.",
          );
          if (!supabaseAuth) {
            throw new Error(
              "Authentication is unavailable; we couldn’t sign you out.",
            );
          }
          const { error: signOutError } = await supabaseAuth.signOut({
            scope: "local",
          });
          if (signOutError) {
            throw new Error(`Could not sign out: ${signOutError.message}`);
          }
        }}
      />
    );
  }

  if (stage === "discover" && user) {
    return (
      <DiscoveryApp
        localProfile={localProfile}
        userId={user.id}
        userEmail={user.email ?? null}
        onSaveProfile={handleSaveProfile}
        onSignOut={() => void signOutFromAuth()}
        onSessionExpired={async () => {
          setSessionNotice(
            "Your session has expired. You’ve been signed out. Please log in again.",
          );
          if (!supabaseAuth) {
            setAuthError(
              "Could not sign out because authentication is unavailable.",
            );
            return;
          }
          const { error: signOutError } = await supabaseAuth.signOut({
            scope: "local",
          });
          if (signOutError) {
            setAuthError(
              `Your session expired, but sign-out failed: ${signOutError.message}`,
            );
            throw signOutError;
          }
        }}
        onAccountDeleted={async () => {
          let localCleanupError: unknown;
          try {
            await Promise.all([
              removeLocalDatingProfile(user.id),
              removeChatCache(user.id),
              removePrivacySettingsCache(user.id),
              removeNotificationSettingsCache(user.id),
              removeLikesTabCache(user.id),
              clearPushNotificationRegistrationCache(user.id),
              removeVerificationDataCache(user.id),
            ]);
          } catch (error) {
            localCleanupError = error;
          }

          if (!supabaseAuth) {
            throw new Error(
              "Your account was deleted, but local sign-out is unavailable.",
            );
          }
          const { error: signOutError } = await supabaseAuth.signOut({
            scope: "local",
          });
          if (localCleanupError) {
            throw new Error(
              "Your account was deleted, but its local profile cache could not be removed.",
              {
                cause: localCleanupError,
              },
            );
          }
          if (signOutError) {
            throw new Error(
              `Your account was deleted, but local sign-out failed: ${signOutError.message}`,
            );
          }
        }}
      />
    );
  }

  return <LoadingScreen />;
}

function DiscoveryApp({
  localProfile,
  userId,
  userEmail,
  onSaveProfile,
  onSignOut,
  onSessionExpired,
  onAccountDeleted,
}: {
  localProfile: LocalDatingProfile | null;
  userId: string;
  userEmail: string | null;
  onSaveProfile: (profile: LocalDatingProfile) => Promise<LocalDatingProfile>;
  onSignOut: () => void;
  onSessionExpired: () => Promise<void>;
  onAccountDeleted: () => Promise<void>;
}) {
  const {
    entitlements,
    loading: isLoadingEntitlements,
    error: entitlementsError,
    hasFeature,
    getLimit,
    canUse,
    refreshEntitlements,
  } = useSubscriptionEntitlements();
  const { width } = useWindowDimensions();
  const isDark = true;
  const profileColors = systemColors[isDark ? "dark" : "light"];
  const styles = createStyles(profileColors);
  const [activeTab, setActiveTab] = useState<Tab>("discover");
  const [unseenReleaseCount, setUnseenReleaseCount] = useState(0);
  const releaseBadgeRequestRef = useRef(0);
  const [isVideoCallActive, setIsVideoCallActive] = useState(false);
  const [pendingChatPersonId, setPendingChatPersonId] = useState<string | null>(
    null,
  );
  const [pendingChemistryMatchId, setPendingChemistryMatchId] = useState<
    string | null
  >(null);
  const [isChemistryOpen, setIsChemistryOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setUnseenReleaseCount(0);

    const refreshReleaseBadge = async () => {
      const requestId = ++releaseBadgeRequestRef.current;
      try {
        const releases = await getAppReleases();
        const count = await getUnseenAppReleaseCount(userId, releases);
        if (active && requestId === releaseBadgeRequestRef.current) {
          setUnseenReleaseCount(count);
        }
      } catch (error) {
        console.error("Could not refresh the app release badge.", error);
      }
    };

    void refreshReleaseBadge();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshReleaseBadge();
    });
    return () => {
      active = false;
      releaseBadgeRequestRef.current += 1;
      subscription.remove();
    };
  }, [userId]);

  const handleReleaseUpdatesViewed = useCallback(
    async (releases: AppReleaseUpdate[]) => {
      const requestId = ++releaseBadgeRequestRef.current;
      try {
        await markAppReleasesSeen(userId, releases);
        if (requestId === releaseBadgeRequestRef.current) {
          setUnseenReleaseCount(0);
        }
      } catch (error) {
        console.error("Could not mark app releases as viewed.", error);
      }
    },
    [userId],
  );
  useEffect(() => {
    if (activeTab !== "chats" && isChemistryOpen) {
      setIsChemistryOpen(false);
      setPendingChemistryMatchId(null);
    }
  }, [activeTab, isChemistryOpen]);
  const [profilePanelToOpen, setProfilePanelToOpen] = useState<
    "privacy" | null
  >(null);
  const [subscriptionPlansRequest, setSubscriptionPlansRequest] = useState(0);
  const openSubscriptionPlans = useCallback(() => {
    setActiveTab("profile");
    setSubscriptionPlansRequest((request) => request + 1);
  }, []);
  const [isNotificationInboxVisible, setIsNotificationInboxVisible] =
    useState(false);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [selectedNotificationId, setSelectedNotificationId] = useState<
    string | null
  >(null);
  const [notificationFilter, setNotificationFilter] =
    useState<NotificationFilter>("all");
  const [memberNotifications, setMemberNotifications] = useState<
    MemberNotification[]
  >([]);
  const [notificationError, setNotificationError] = useState("");
  const [pushSetupMessage, setPushSetupMessage] = useState("");
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [isMarkingAllNotificationsRead, setIsMarkingAllNotificationsRead] =
    useState(false);
  const [notificationRefreshKey, setNotificationRefreshKey] = useState(0);
  const [unreadCountRefreshKey, setUnreadCountRefreshKey] = useState(0);
  const [chatUnreadRefreshKey, setChatUnreadRefreshKey] = useState(0);
  const filteredNotifications = useMemo(
    () =>
      memberNotifications.filter((notification) => {
        if (notificationFilter === "unread")
          return notification.read_at === null;
        if (notificationFilter === "read") return notification.read_at !== null;
        return true;
      }),
    [memberNotifications, notificationFilter],
  );
  const [discoveryMode, setDiscoveryMode] = useState<DiscoveryMode>("daily");
  const [dailyFeed, setDailyFeed] = useState<DailyFiveFeed | null>(null);
  const [exploreFeed, setExploreFeed] = useState<ExploreFeed | null>(null);
  const [likesFeed, setLikesFeed] = useState<LikesFeed | null>(null);
  const [likesSection, setLikesSection] = useState<LikesSection>("likes");
  const [likeDirection, setLikeDirection] = useState<LikeDirection>("received");
  const [matchActivity, setMatchActivity] = useState<{
    newMatchIds: Set<string>;
    unreadMatchIds: Set<string>;
  }>({ newMatchIds: new Set(), unreadMatchIds: new Set() });
  const [matchActivityError, setMatchActivityError] = useState("");
  const [profileVisitors, setProfileVisitors] = useState<
    ProfileVisitorRecord[]
  >([]);
  const [hasOlderVisitorHistory, setHasOlderVisitorHistory] = useState(false);
  const visitorHistoryDays = getLimit("profile.visitor_history_days");
  const canUseUnlimitedExplore = canUse("discovery.explore.likes_mode");
  const canSendPriorityLike = hasFeature("discovery.priority_likes");
  const incomingLikesEntitled = hasFeature("likes.incoming");
  const dailyFiveReplacementUsage =
    entitlements?.usage?.["daily5.replacements_per_day"];
  const [replacementUsageSnapshot, setReplacementUsageSnapshot] = useState<
    (DailyFiveReplacementSummary & { userId: string }) | null
  >(null);
  const [
    replacementUsageRefreshState,
    setReplacementUsageRefreshState,
  ] = useState<ReplacementUsageRefreshState>("ready");
  const replacementUsageRefreshCoordinator = useMemo(
    () =>
      createReplacementUsageRefreshCoordinator(
        setReplacementUsageRefreshState,
        (error) => {
          console.error(
            "Could not refresh Daily 5 replacement entitlements.",
            error,
          );
        },
      ),
    [],
  );
  const isRefreshingReplacementUsage =
    replacementUsageRefreshState === "refreshing";
  const isReplacementUsageUnavailable =
    replacementUsageRefreshState === "unavailable";
  const replacementSnapshotRemaining =
    replacementUsageSnapshot?.userId === userId &&
      replacementUsageSnapshot.usagePeriod === notificationDateKey(new Date())
      ? replacementUsageSnapshot.remaining
      : null;
  const canReplaceDailyFive =
    !isRefreshingReplacementUsage &&
    !isReplacementUsageUnavailable &&
    canUse("daily5.replacements_per_day") &&
    (replacementSnapshotRemaining === null ||
      replacementSnapshotRemaining > 0);
  const dailyFiveReplacementCreditsRemaining =
    isRefreshingReplacementUsage || isReplacementUsageUnavailable
    ? null
    : replacementSnapshotRemaining ??
      (dailyFiveReplacementUsage?.limit === null ||
          dailyFiveReplacementUsage?.limit === undefined
        ? getLimit("daily5.replacements_per_day")
        : Math.max(
            0,
            dailyFiveReplacementUsage.limit - dailyFiveReplacementUsage.used,
          ));
  const profileVisitorsRef = useRef(profileVisitors);
  profileVisitorsRef.current = profileVisitors;
  const lastAccessSnapshot = useRef<{
    incomingLikes: boolean | null;
    visitorHistoryDays: number | null;
  }>({ incomingLikes: null, visitorHistoryDays: null });
  useEffect(() => {
    const previous = lastAccessSnapshot.current;
    if (previous.incomingLikes === true && !incomingLikesEntitled) {
      setLikesFeed((feed) =>
        feed
          ? { ...feed, incoming: [], incomingAccess: false }
          : feed,
      );
    }
    if (
      previous.visitorHistoryDays !== null &&
      visitorHistoryDays !== null &&
      previous.visitorHistoryDays !== visitorHistoryDays
    ) {
      profileVisitorsRef.current = [];
      setProfileVisitors([]);
      setHasOlderVisitorHistory(false);
    }
    lastAccessSnapshot.current = {
      incomingLikes: entitlements ? incomingLikesEntitled : null,
      visitorHistoryDays: entitlements ? visitorHistoryDays : null,
    };
  }, [
    entitlements,
    incomingLikesEntitled,
    visitorHistoryDays,
  ]);
  const [visitorFilter, setVisitorFilter] = useState<VisitorFilter>("all");
  const [likesError, setLikesError] = useState("");
  const [likesMessage, setLikesMessage] = useState("");
  const [isLoadingLikes, setIsLoadingLikes] = useState(false);
  const [isLoadingVisitors, setIsLoadingVisitors] = useState(false);
  const [isRespondingToLike, setIsRespondingToLike] = useState(false);
  const [likedBackUserIds, setLikedBackUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedLikeProfile, setSelectedLikeProfile] = useState<{
    person: Person;
    canRespond: boolean;
    source?: DiscoveryMode;
  } | null>(null);
  const [isLoadingDailyFive, setIsLoadingDailyFive] = useState(true);
  const [isLoadingExplore, setIsLoadingExplore] = useState(false);
  const [dailyFiveError, setDailyFiveError] = useState("");
  const [exploreError, setExploreError] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [isReplacingDailyFive, setIsReplacingDailyFive] = useState(false);
  const [safetyPrompt, setSafetyPrompt] = useState<
    "menu" | "hide" | "block" | "report" | null
  >(null);
  const [safetyReportReason, setSafetyReportReason] =
    useState<SafetyReportReason>("inappropriate");
  const [safetyError, setSafetyError] = useState("");
  const [safetyNotice, setSafetyNotice] = useState("");
  const [isUpdatingSafety, setIsUpdatingSafety] = useState(false);
  const [compatibilityPerson, setCompatibilityPerson] = useState<Person | null>(
    null,
  );
  const [feedback, setFeedback] = useState("");
  const [failedDiscoveryImageId, setFailedDiscoveryImageId] = useState<
    string | null
  >(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [superLikeTargetId, setSuperLikeTargetId] = useState<string | null>(
    null,
  );
  const [likedYouTargetId, setLikedYouTargetId] = useState<string | null>(null);
  const [likedYouBadgePersonId, setLikedYouBadgePersonId] = useState<
    string | null
  >(null);
  const [presenceError, setPresenceError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const [editingStep, setEditingStep] = useState<Exclude<
    OnboardingStep,
    "complete"
  > | null>(null);
  const swipeX = useRef(new Animated.Value(0)).current;
  const swipeY = useRef(new Animated.Value(0)).current;
  const cardEntranceProgress = useRef(new Animated.Value(1)).current;
  const superLikeProgress = useRef(new Animated.Value(0)).current;
  const superLikePulseActive = useRef(false);
  const likedYouProgress = useRef(new Animated.Value(0)).current;
  const likedYouBadgeProgress = useRef(new Animated.Value(0)).current;
  const animatedLikedYouIds = useRef(new Set<string>());
  const likesLoadAttempt = useRef(0);
  const likesLoadInFlight = useRef<Promise<void> | null>(null);
  const visitorsLoadAttempt = useRef(0);
  const visitorsLoadInFlight = useRef<Promise<void> | null>(null);
  const optimisticSentLikes = useRef(new Map<string, LikeRecord>());
  const hasLoadedDailyFive = useRef(false);
  const dailyFiveLoadPromise = useRef<Promise<void> | null>(null);
  const dailyFiveLoadAttempt = useRef(0);
  const lastObservedJohannesburgDate = useRef(notificationDateKey(new Date()));
  const dailyReplacementRequestIds = useRef(new Map<string, string>());
  const dailyFeedExpiresAt = useRef<string | null>(null);
  const exploreLoadAttempt = useRef(0);
  const decisionInFlight = useRef(false);
  const pendingDecisionIds = useRef(new Set<string>());
  const activeDiscoveryUserId = useRef(userId);
  const locallyDismissedDailyIds = useRef(new Set<string>());
  const locallyDismissedExploreIds = useRef(new Set<string>());
  const dailyCycleExpiresAt = useRef<string | null>(null);
  const isDailyCycleExpired =
    dailyFeed !== null && Date.parse(dailyFeed.expiresAt) <= clock;
  const isDailyFeedExpired = discoveryMode === "daily" && isDailyCycleExpired;
  const isExploreUnlocked =
    dailyFeed !== null &&
    !isDailyCycleExpired &&
    (dailyFeed.selectedCount === 0 ||
      dailyFeed.exploredCount >= dailyFeed.selectedCount);
  const currentPerson =
    discoveryMode === "daily"
      ? (dailyFeed?.recommendations[0] ?? null)
      : isExploreUnlocked
        ? (exploreFeed?.profiles[0] ?? null)
        : null;
  const sharedInterests = useMemo(() => {
    const viewerInterests = new Set(
      (localProfile?.profile.interests ?? [])
        .map((interest) => interest.trim().toLocaleLowerCase())
        .filter(Boolean),
    );
    return (currentPerson?.interests ?? []).filter((interest) =>
      viewerInterests.has(interest.trim().toLocaleLowerCase()),
    );
  }, [currentPerson?.interests, localProfile?.profile.interests]);
  const isExploreLocationUnavailable =
    localProfile?.location.latitude == null ||
    localProfile.location.longitude == null;
  const exploreEmptyReason: ExploreEmptyReason = isExploreLocationUnavailable
    ? "location_unavailable"
    : (exploreFeed?.emptyReason ??
      (exploreFeed?.remainingDecisions === 0
        ? "decisions_exhausted"
        : "new_profiles_unavailable"));
  const canShowCurrentPhoto = Boolean(
    currentPerson?.image && failedDiscoveryImageId !== currentPerson.id,
  );
  const incomingLikes = likesFeed?.incoming ?? [];
  const sentLikes = likesFeed?.sent ?? [];
  const orderedMatches = [...(likesFeed?.matches ?? [])].sort((left, right) => {
    const leftIsNew = matchActivity.newMatchIds.has(left.id);
    const rightIsNew = matchActivity.newMatchIds.has(right.id);
    if (leftIsNew !== rightIsNew) return leftIsNew ? -1 : 1;
    const leftHasUnread = matchActivity.unreadMatchIds.has(left.id);
    const rightHasUnread = matchActivity.unreadMatchIds.has(right.id);
    if (leftHasUnread !== rightHasUnread) return leftHasUnread ? -1 : 1;
    return Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt);
  });
  const filteredProfileVisitors = profileVisitors
    .filter((visitor) => {
      if (visitorFilter === "new") return isNewVisitor(visitor.firstViewedAt);
      if (visitorFilter === "recent") return isRecentVisitor(visitor.viewedAt);
      return true;
    })
    .sort(
      (left, right) => Date.parse(right.viewedAt) - Date.parse(left.viewedAt),
    );
  useEffect(() => {
    void removeLikesTabCache(userId).catch((error: unknown) => {
      console.error("Could not clear old Likes and visitor caches.", error);
    });
    setReplacementUsageSnapshot(null);
    activeDiscoveryUserId.current = userId;
    replacementUsageRefreshCoordinator.invalidate();
    lastObservedJohannesburgDate.current = notificationDateKey(new Date());
  }, [replacementUsageRefreshCoordinator, userId]);
  const currentPersonAlreadyLiked =
    currentPerson !== null &&
    (likedBackUserIds.has(currentPerson.id) ||
      sentLikes.some((like) => like.person.id === currentPerson.id));
  const currentPersonLikedYou =
    currentPerson !== null &&
    incomingLikes.some((like) => like.person.id === currentPerson.id);

  useEffect(() => {
    const personId = currentPerson?.id;
    if (!personId || !currentPersonLikedYou) {
      setLikedYouTargetId(null);
      setLikedYouBadgePersonId(null);
      return;
    }
    if (animatedLikedYouIds.current.has(personId)) {
      setLikedYouBadgePersonId(personId);
      return;
    }

    setLikedYouBadgePersonId(null);
    setLikedYouTargetId(personId);
    likedYouProgress.setValue(0);
    let badgeAnimation: Animated.CompositeAnimation | null = null;
    const animation = Animated.timing(likedYouProgress, {
      toValue: 1,
      duration: 3200,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) {
        animatedLikedYouIds.current.add(personId);
        setLikedYouTargetId((targetId) =>
          targetId === personId ? null : targetId,
        );
        setLikedYouBadgePersonId(personId);
        likedYouBadgeProgress.setValue(0);
        badgeAnimation = Animated.timing(likedYouBadgeProgress, {
          toValue: 1,
          duration: 450,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        });
        badgeAnimation.start();
      }
    });

    return () => {
      animation.stop();
      badgeAnimation?.stop();
    };
  }, [
    currentPerson?.id,
    currentPersonLikedYou,
    likedYouBadgeProgress,
    likedYouProgress,
  ]);
  const presenceTargetIds = useMemo(
    () =>
      [
        ...(dailyFeed?.recommendations.map((person) => person.id) ?? []),
        ...(dailyFeed?.likes.map((person) => person.id) ?? []),
        ...(exploreFeed?.profiles.map((person) => person.id) ?? []),
        ...(likesFeed?.incoming.map((like) => like.person.id) ?? []),
        ...(likesFeed?.sent.map((like) => like.person.id) ?? []),
        ...(likesFeed?.matches.map((match) => match.person.id) ?? []),
        selectedLikeProfile?.person.id,
        currentPerson?.id,
      ].filter((id): id is string => Boolean(id)),
    [
      currentPerson?.id,
      dailyFeed,
      exploreFeed,
      likesFeed,
      selectedLikeProfile?.person.id,
    ],
  );
  const { onlineUserIds, error: onlineStatusError } = useOnlineStatuses(
    userId,
    presenceTargetIds,
  );

  useEffect(
    () =>
      startAppPresence(userId, (error) =>
        setPresenceError(error?.message ?? ""),
      ),
    [userId],
  );

  const loadDailyFive = useCallback((force = false): Promise<void> => {
    const activeLoad = dailyFiveLoadPromise.current;
    if (activeLoad) {
      return force
        ? activeLoad.then(() => loadDailyFive(false))
        : activeLoad;
    }

    const attempt = ++dailyFiveLoadAttempt.current;
    if (
      !hasLoadedDailyFive.current ||
      (dailyFeedExpiresAt.current !== null &&
        Date.parse(dailyFeedExpiresAt.current) <= Date.now())
    ) {
      setIsLoadingDailyFive(true);
    }
    setDailyFiveError("");
    const request = (async () => {
      try {
        const feed = await getDailyFiveFeed();
        if (attempt !== dailyFiveLoadAttempt.current) return;
        if (Date.parse(feed.expiresAt) <= Date.now()) {
          throw new Error(
            "The server returned an expired Daily 5 set. Try again, and confirm the Daily 5 renewal migration is applied if this continues.",
          );
        }
        if (
          dailyCycleExpiresAt.current !== null &&
          dailyCycleExpiresAt.current !== feed.expiresAt
        ) {
          locallyDismissedDailyIds.current.clear();
        }
        dailyCycleExpiresAt.current = feed.expiresAt;
        dailyFeedExpiresAt.current = feed.expiresAt;
        setDailyFeed({
          ...feed,
          recommendations: feed.recommendations.filter(
            (person) => !locallyDismissedDailyIds.current.has(person.id),
          ),
        });
        hasLoadedDailyFive.current = true;
      } catch (error) {
        if (attempt === dailyFiveLoadAttempt.current) {
          setDailyFiveError(
            error instanceof Error ? error.message : "Could not load Daily 5.",
          );
        }
      } finally {
        if (attempt === dailyFiveLoadAttempt.current) {
          setIsLoadingDailyFive(false);
        }
      }
    })();
    const trackedRequest = request.finally(() => {
      if (attempt === dailyFiveLoadAttempt.current) {
        dailyFiveLoadPromise.current = null;
      }
    });
    dailyFiveLoadPromise.current = trackedRequest;
    return trackedRequest;
  }, []);

  const refreshDailyFiveAndEntitlements = useCallback(
    async (dateChanged = false) => {
      const currentDate = notificationDateKey(new Date());
      if (dateChanged) {
        setReplacementUsageSnapshot((snapshot) =>
          snapshot?.usagePeriod === currentDate ? snapshot : null
        );
      }

      const refreshAttempt = async (): Promise<boolean> => {
        const refreshDate = notificationDateKey(new Date());
        const refreshUserId = userId;
        const [feedResult, entitlementsResult] = await Promise.allSettled([
          loadDailyFive(true),
          refreshEntitlements(),
        ]);

        if (feedResult.status === "rejected") {
          console.error(
            "Could not refresh Daily 5 during the entitlement refresh.",
            feedResult.reason,
          );
        }
        if (refreshUserId !== activeDiscoveryUserId.current) return false;
        if (entitlementsResult.status === "rejected") {
          throw entitlementsResult.reason;
        }
        if (entitlementsResult.value === null) return false;

        const latestDate = notificationDateKey(new Date());
        if (latestDate !== refreshDate) {
          setReplacementUsageSnapshot((snapshot) =>
            snapshot?.usagePeriod === latestDate ? snapshot : null
          );
          void replacementUsageRefreshCoordinator.run(refreshAttempt);
          return false;
        }

        return true;
      };

      await replacementUsageRefreshCoordinator.run(refreshAttempt);
    },
    [
      loadDailyFive,
      refreshEntitlements,
      replacementUsageRefreshCoordinator,
      userId,
    ],
  );

  const loadLikes = useCallback(async () => {
    if (likesLoadInFlight.current) {
      await likesLoadInFlight.current;
      return;
    }

    const attempt = ++likesLoadAttempt.current;
    setIsLoadingLikes(true);
    setLikesFeed(null);
    const request = (async () => {
      try {
        setLikesError("");
        const feed = await getLikesFeed();
        if (attempt !== likesLoadAttempt.current) return;
        const serverSentIds = new Set(feed.sent.map((like) => like.person.id));
        for (const id of serverSentIds) optimisticSentLikes.current.delete(id);
        const optimisticSent = Array.from(optimisticSentLikes.current.values());
        const updatedFeed = {
          ...feed,
          sent: [
            ...optimisticSent.filter(
              (like) => !serverSentIds.has(like.person.id),
            ),
            ...feed.sent,
          ],
        };
        setLikesFeed(updatedFeed);
      } catch (error) {
        if (attempt === likesLoadAttempt.current) {
          setLikesError(
            error instanceof Error ? error.message : "Could not load Likes.",
          );
        }
      } finally {
        if (attempt === likesLoadAttempt.current) setIsLoadingLikes(false);
      }
    })();
    likesLoadInFlight.current = request;
    try {
      await request;
    } finally {
      if (likesLoadInFlight.current === request) {
        likesLoadInFlight.current = null;
      }
    }
  }, []);

  const loadProfileVisitors = useCallback(async () => {
    if (visitorsLoadInFlight.current) {
      await visitorsLoadInFlight.current;
      return;
    }

    const attempt = ++visitorsLoadAttempt.current;
    const request = (async () => {
      try {
        profileVisitorsRef.current = [];
        setProfileVisitors([]);
        setHasOlderVisitorHistory(false);
        setIsLoadingVisitors(true);
        setLikesError("");
        const visitorFeed = await getProfileVisitors();
        if (attempt === visitorsLoadAttempt.current) {
          profileVisitorsRef.current = visitorFeed.visitors;
          setProfileVisitors(visitorFeed.visitors);
          setHasOlderVisitorHistory(visitorFeed.hasOlderHistory);
        }
      } catch (error) {
        if (attempt === visitorsLoadAttempt.current) {
          setLikesError(
            error instanceof Error
              ? error.message
              : "Could not load profile visitors.",
          );
        }
      } finally {
        if (attempt === visitorsLoadAttempt.current) {
          setIsLoadingVisitors(false);
        }
      }
    })();
    visitorsLoadInFlight.current = request;
    try {
      await request;
    } finally {
      if (visitorsLoadInFlight.current === request) {
        visitorsLoadInFlight.current = null;
      }
    }
  }, []);

  const loadMatchActivity = useCallback(async () => {
    setMatchActivityError("");
    try {
      const feed = await getChatFeed();
      setMatchActivity({
        newMatchIds: new Set(feed.newMatches.map((match) => match.matchId)),
        unreadMatchIds: new Set(
          feed.conversations
            .filter((conversation) => conversation.unreadCount > 0)
            .map((conversation) => conversation.matchId),
        ),
      });
    } catch (error) {
      setMatchActivityError(
        error instanceof Error
          ? error.message
          : "Could not load match conversation activity.",
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getChatFeed()
      .then((feed) => {
        if (!active) return;
        setUnreadChatCount(
          feed.conversations.reduce(
            (total, conversation) =>
              total +
              (conversation.archivedAt === null ? conversation.unreadCount : 0),
            0,
          ),
        );
      })
      .catch((loadError: unknown) => {
        if (active) {
          console.error("Could not load unread chat count.", loadError);
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, chatUnreadRefreshKey, userId]);

  const decideProfileVisitor = useCallback(
    async (visitorId: string, action: "like" | "pass") => {
      if (isRespondingToLike) return;
      setIsRespondingToLike(true);
      setLikesError("");
      setLikesMessage("");
      try {
        const result = await respondToProfileVisitor(visitorId, action);
        visitorsLoadAttempt.current += 1;
        setIsLoadingVisitors(false);
        const updatedVisitors = profileVisitorsRef.current.filter(
          (visitor) => visitor.id !== visitorId,
        );
        profileVisitorsRef.current = updatedVisitors;
        setProfileVisitors(updatedVisitors);
        if (action === "like") {
          setLikesMessage(
            result.matched
              ? "It’s a match! You can message them in Chats."
              : "Like sent. Your interest is on its way.",
          );
          await loadLikes();
        } else {
          setLikesMessage("Visitor passed.");
        }
      } catch (error) {
        setLikesError(
          error instanceof Error
            ? error.message
            : "Could not save your visitor response.",
        );
      } finally {
        setIsRespondingToLike(false);
      }
    },
    [isRespondingToLike, loadLikes, userId],
  );

  const loadExplore = useCallback(async () => {
    const attempt = ++exploreLoadAttempt.current;
    if (!isExploreUnlocked) {
      setIsLoadingExplore(false);
      return;
    }
    setIsLoadingExplore(true);
    setExploreError("");
    try {
      const { settings } = await getPrivacyData(userId);
      const feed = await getExploreFeed(settings.discoveryRadiusKm, null);
      if (attempt === exploreLoadAttempt.current) {
        setExploreFeed({
          ...feed,
          profiles: feed.profiles.filter(
            (person) => !locallyDismissedExploreIds.current.has(person.id),
          ),
        });
      }
    } catch (error) {
      if (attempt === exploreLoadAttempt.current) {
        setExploreError(
          error instanceof Error ? error.message : "Could not load Explore.",
        );
      }
    } finally {
      if (attempt === exploreLoadAttempt.current) {
        setIsLoadingExplore(false);
      }
    }
  }, [isExploreUnlocked, userId]);

  const retryExplore = useCallback(() => {
    setIsLoadingExplore(true);
    void loadExplore();
  }, [loadExplore]);
  const retryExploreAccess = useCallback(async () => {
    try {
      await refreshEntitlements();
    } catch (error) {
      console.error("Could not refresh Explore access.", error);
    } finally {
      retryExplore();
    }
  }, [refreshEntitlements, retryExplore]);

  useEffect(() => {
    setFailedDiscoveryImageId(null);
  }, [currentPerson?.id, currentPerson?.image]);

  useEffect(() => {
    if (!currentPerson || reduceMotion) {
      cardEntranceProgress.setValue(1);
      return;
    }
    cardEntranceProgress.setValue(0.97);
    const animation = Animated.spring(cardEntranceProgress, {
      toValue: 1,
      speed: 18,
      bounciness: 2,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [cardEntranceProgress, currentPerson?.id, reduceMotion]);

  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch((error: unknown) => {
        console.warn("Could not read the reduced-motion preference.", error);
      });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    void loadDailyFive();
  }, [loadDailyFive, userId]);

  useEffect(() => {
    const handleNotificationLink = (linkUrl: string | null) => {
      setSelectedNotificationId(null);
      setIsNotificationInboxVisible(true);
      if (linkUrl) {
        void openMemberNotificationLink(linkUrl).catch((openError: unknown) => {
          setPushSetupMessage(
            openError instanceof Error
              ? openError.message
              : "Could not open the notification link.",
          );
        });
      }
    };
    const subscription = addMemberNotificationResponseListener((linkUrl) => {
      handleNotificationLink(linkUrl);
    });
    const deepLinkSubscription = addMemberNotificationDeepLinkListener(
      handleNotificationLink,
    );
    const receivedSubscription = addMemberNotificationReceivedListener(() => {
      setUnreadCountRefreshKey((current) => current + 1);
      setChatUnreadRefreshKey((current) => current + 1);
    });
    return () => {
      subscription.remove();
      deepLinkSubscription.remove();
      receivedSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (
      !userId ||
      activeTab === "video" ||
      activeTab === "chats" ||
      isNotificationInboxVisible ||
      isVideoCallActive
    ) {
      return;
    }
    let active = true;
    let inFlight = false;
    const checkIncomingVideoInvitation = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const status = await getVideoDiscoveryStatus();
        if (!active || status.state !== "pending_acceptance") return;
        if (status.source === "match") {
          setActiveTab("chats");
        } else if (
          status.source === "discovery" &&
          status.myAccepted !== true
        ) {
          setActiveTab("video");
        }
      } catch (error) {
        console.error("Could not check for incoming video invitations.", error);
      } finally {
        inFlight = false;
      }
    };
    void checkIncomingVideoInvitation();
    const interval = setInterval(
      () => void checkIncomingVideoInvitation(),
      5_000,
    );
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeTab, isNotificationInboxVisible, isVideoCallActive, userId]);

  useEffect(() => {
    let active = true;
    setIsLoadingNotifications(true);
    setNotificationError("");
    void getMemberNotifications()
      .then(async (notifications) => {
        if (!active) return;
        setMemberNotifications(notifications);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setNotificationError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load notifications.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingNotifications(false);
      });
    return () => {
      active = false;
    };
  }, [isNotificationInboxVisible, notificationRefreshKey, userId]);

  async function openNotificationDetail(
    notification: MemberNotification,
  ): Promise<void> {
    setSelectedNotificationId(notification.id);
    setNotificationError("");
    if (notification.read_at !== null) return;

    try {
      await markMemberNotificationRead(notification.id);
      const readAt = new Date().toISOString();
      setMemberNotifications((current) =>
        current.map((currentNotification) =>
          currentNotification.id === notification.id
            ? { ...currentNotification, read_at: readAt }
            : currentNotification,
        ),
      );
      setUnreadNotificationCount((current) => Math.max(0, current - 1));
    } catch (markError) {
      setNotificationError(
        markError instanceof Error
          ? markError.message
          : "Could not mark this notification as read.",
      );
    }
  }

  async function markAllNotificationsRead(): Promise<void> {
    if (isMarkingAllNotificationsRead || unreadNotificationCount === 0) return;
    setIsMarkingAllNotificationsRead(true);
    setNotificationError("");
    try {
      await markAllMemberNotificationsRead();
      const readAt = new Date().toISOString();
      setMemberNotifications((current) =>
        current.map((notification) =>
          notification.read_at === null
            ? { ...notification, read_at: readAt }
            : notification,
        ),
      );
      setUnreadNotificationCount(0);
    } catch (markError) {
      setNotificationError(
        markError instanceof Error
          ? markError.message
          : "Could not mark all notifications as read.",
      );
    } finally {
      setIsMarkingAllNotificationsRead(false);
    }
  }

  useEffect(() => {
    if (isNotificationInboxVisible) return;
    let active = true;
    void getUnreadMemberNotificationCount()
      .then((count) => {
        if (active) setUnreadNotificationCount(count);
      })
      .catch((countError: unknown) => {
        if (active) {
          setNotificationError(
            countError instanceof Error
              ? countError.message
              : "Could not load unread notification count.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isNotificationInboxVisible, unreadCountRefreshKey, userId]);

  useEffect(() => {
    if (!isNotificationInboxVisible) return;
    let active = true;
    void registerPushNotifications(userId)
      .then((status) => {
        if (!active) return;
        setPushSetupMessage(
          status === "unsupported"
            ? "Push alerts are unavailable on web, in Expo Go, or on this device. In-app notifications are still available."
            : status === "permission-denied"
              ? "Push permission is off for VEYRA on this device. In-app notifications are still available."
              : status === "disabled"
                ? "Push alerts are disabled in your notification preferences. In-app notifications are still available."
                : "",
        );
      })
      .catch((setupError: unknown) => {
        if (active) {
          setPushSetupMessage(
            setupError instanceof Error
              ? setupError.message
              : "Push notifications could not be set up on this device.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isNotificationInboxVisible, userId]);

  useEffect(() => {
    let active = true;
    void registerPushNotifications(userId, false).catch(
      (setupError: unknown) => {
        if (!active) return;
        setPushSetupMessage(
          setupError instanceof Error
            ? setupError.message
            : "Push notifications could not be set up on this device.",
        );
        console.error(
          "Could not refresh this device's push registration.",
          setupError,
        );
      },
    );
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setClock(Date.now());
        setUnreadCountRefreshKey((current) => current + 1);
        setChatUnreadRefreshKey((current) => current + 1);
        const currentDate = notificationDateKey(new Date());
        const dateChanged =
          lastObservedJohannesburgDate.current !== currentDate;
        lastObservedJohannesburgDate.current = currentDate;
        void refreshDailyFiveAndEntitlements(dateChanged);
        if (activeTab === "likes") {
          void loadLikes();
          void loadProfileVisitors();
        } else if (activeTab === "discover") {
          void loadLikes();
        }
        if (discoveryMode === "explore") void loadExplore();
      }
    });
    return () => subscription.remove();
  }, [
    activeTab,
    discoveryMode,
    loadExplore,
    loadLikes,
    loadProfileVisitors,
    refreshDailyFiveAndEntitlements,
  ]);

  useEffect(() => {
    if (activeTab === "discover" && hasLoadedDailyFive.current) {
      if (discoveryMode === "daily") void loadDailyFive();
    }
    if (activeTab === "discover" && discoveryMode === "explore") {
      void loadExplore();
    }
    if (activeTab === "likes") {
      void loadLikes();
      void loadProfileVisitors();
    }
  }, [
    activeTab,
    discoveryMode,
    loadDailyFive,
    loadExplore,
    loadLikes,
    loadProfileVisitors,
  ]);

  useEffect(() => {
    if (activeTab === "discover" && !likesFeed) void loadLikes();
  }, [activeTab, likesFeed, loadLikes]);

  useEffect(() => {
    if (activeTab === "likes" && likesSection === "matches") {
      void loadMatchActivity();
    }
  }, [activeTab, likesSection, loadMatchActivity]);

  useEffect(() => {
    if (activeTab === "profile") setProfilePanelToOpen(null);
  }, [activeTab]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const scheduleNextJohannesburgMidnight = () => {
      const now = new Date();
      const nextMidnight = nextJohannesburgMidnight(now);
      timer = setTimeout(() => {
        if (!active) return;
        setClock(Date.now());
        if (AppState.currentState === "active") {
          const currentDate = notificationDateKey(new Date());
          const dateChanged =
            lastObservedJohannesburgDate.current !== currentDate;
          lastObservedJohannesburgDate.current = currentDate;
          if (dateChanged) {
            void refreshDailyFiveAndEntitlements(true);
          }
        }
        scheduleNextJohannesburgMidnight();
      }, Math.max(0, nextMidnight.getTime() - now.getTime() + 100));
    };

    scheduleNextJohannesburgMidnight();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refreshDailyFiveAndEntitlements]);

  useEffect(() => {
    if (!dailyFeed) return;
    const delay = Math.max(
      Date.parse(dailyFeed.expiresAt) - Date.now() + 500,
      0,
    );
    const timer = setTimeout(
      () => void refreshDailyFiveAndEntitlements(),
      delay,
    );
    return () => clearTimeout(timer);
  }, [dailyFeed, refreshDailyFiveAndEntitlements]);

  useEffect(() => {
    if (!dailyFeed) return;
    const remaining = Date.parse(dailyFeed.expiresAt) - clock;
    const timer = setTimeout(
      () => setClock(Date.now()),
      remaining <= 60_000 ? 1_000 : 30_000,
    );
    return () => clearTimeout(timer);
  }, [clock, dailyFeed]);

  const nextRefreshText = useMemo(() => {
    if (!dailyFeed) return "";
    const remaining = Math.max(0, Date.parse(dailyFeed.expiresAt) - clock);
    if (remaining < 60_000) {
      return `New connections in ${Math.ceil(remaining / 1_000)}s`;
    }
    const totalMinutes = Math.floor(remaining / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) return `New connections in ${minutes}m`;
    return `New connections in ${hours}h ${minutes}m`;
  }, [clock, dailyFeed]);

  const nextExploreResetText = useMemo(() => {
    if (!exploreFeed) return "";
    const remaining = Math.max(0, Date.parse(exploreFeed.resetAt) - clock);
    if (remaining < 60_000) {
      return `Resets in ${Math.ceil(remaining / 1_000)}s`;
    }
    const totalMinutes = Math.ceil(remaining / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours > 0
      ? `Resets in ${hours}h ${minutes}m`
      : `Resets in ${minutes}m`;
  }, [clock, exploreFeed]);

  const navigateToTab = (tab: Tab) => {
    setIsNotificationInboxVisible(false);
    setActiveTab(tab);
  };

  useEffect(() => {
    if (
      activeTab !== "discover" ||
      discoveryMode !== "explore" ||
      !exploreFeed
    ) {
      return;
    }

    const resetAt = Date.parse(exploreFeed.resetAt);
    const untilReset = resetAt - Date.now();
    const delay =
      untilReset <= 0
        ? 30_000
        : Math.min(untilReset + 500, untilReset <= 60_000 ? 1_000 : 30_000);
    const timer = setTimeout(() => {
      const now = Date.now();
      setClock(now);
      if (now >= resetAt) void loadExplore();
    }, delay);
    return () => clearTimeout(timer);
  }, [activeTab, clock, discoveryMode, exploreFeed, loadExplore]);

  useEffect(() => {
    if (discoveryMode === "explore" && !isExploreUnlocked) {
      setDiscoveryMode("daily");
    }
  }, [discoveryMode, isExploreUnlocked]);

  const finishSwipe = useCallback(
    (action: SwipeAction) => {
      const person = currentPerson;
      const mode = discoveryMode;
      const recommendationId = person?.recommendationId;
      if (
        !person ||
        person.outOfRadius ||
        currentPersonAlreadyLiked ||
        (mode === "daily" && isDailyFeedExpired) ||
        (mode === "explore" && !isExploreUnlocked) ||
        (mode === "daily" && !recommendationId) ||
        (action === "priority_like" && !canSendPriorityLike) ||
        decisionInFlight.current ||
        pendingDecisionIds.current.has(person.id)
      ) {
        return;
      }

      const optimisticSentLike: LikeRecord | null =
        action === "pass"
          ? null
          : {
              id: `local-${person.id}`,
              person,
              createdAt: new Date().toISOString(),
              status: "pending",
              priority: action === "priority_like",
            };
      const exploreProfilesRemaining = exploreFeed?.profiles.length ?? 0;
      if (optimisticSentLike) {
        setLikesSection("likes");
        setLikeDirection("sent");
        optimisticSentLikes.current.set(person.id, optimisticSentLike);
        setLikesFeed((feed) => ({
          incomingAccess: feed?.incomingAccess ?? false,
          incoming: feed?.incoming ?? [],
          sent: [
            optimisticSentLike,
            ...(feed?.sent ?? []).filter(
              (like) => like.person.id !== person.id,
            ),
          ],
          matches: feed?.matches ?? [],
        }));
      }

      decisionInFlight.current = true;
      pendingDecisionIds.current.add(person.id);
      (mode === "daily"
        ? locallyDismissedDailyIds.current
        : locallyDismissedExploreIds.current
      ).add(person.id);
      setIsSavingDecision(true);
      setDecisionError("");
      setSafetyNotice("");
      setFeedback("SENDING YOUR DECISION…");

      if (Platform.OS === "android" || Platform.OS === "ios") {
        Vibration.vibrate(10);
      }

      const completeSwipe = () => {
        if (mode === "daily") {
          setDailyFeed((feed) =>
            feed
              ? {
                  ...feed,
                  recommendations: feed.recommendations.filter(
                    (candidate) => candidate.id !== person.id,
                  ),
                }
              : feed,
          );
        } else {
          setExploreFeed((feed) =>
            feed
              ? {
                  ...feed,
                  profiles: feed.profiles.filter(
                    (candidate) => candidate.id !== person.id,
                  ),
                }
              : feed,
          );
        }
        setFeedback(
          action === "pass"
            ? ""
            : action === "priority_like"
              ? "PRIORITY LIKE SENT"
              : action === "like"
                ? "LIKE SENT"
                : "",
        );
      };

      if (reduceMotion) {
        swipeX.setValue(0);
        swipeY.setValue(0);
        completeSwipe();
      } else {
        Animated.timing(swipeX, {
          toValue: action === "pass" ? -width - 100 : width + 100,
          duration: 220,
          useNativeDriver: true,
        }).start(() => {
          swipeX.setValue(0);
          swipeY.setValue(0);
          completeSwipe();
        });
      }

      void (async () => {
        try {
          if (mode === "daily" && recommendationId) {
            await saveDailyFiveDecision(recommendationId, action);
            setDailyFeed((feed) =>
              feed
                ? {
                    ...feed,
                    exploredCount: Math.min(
                      feed.selectedCount,
                      feed.exploredCount + 1,
                    ),
                  }
                : feed,
            );
          } else {
            const { settings } = await getPrivacyData(userId);
            const remainingDecisions = await saveExploreDecision(
              person.id,
              action,
              settings.discoveryRadiusKm,
              null,
            );
            setExploreFeed((feed) => {
              if (!feed) return feed;
              return {
                ...feed,
                remainingDecisions,
                emptyReason:
                  remainingDecisions === 0 && feed.profiles.length === 0
                    ? "decisions_exhausted"
                    : feed.emptyReason,
              };
            });
            if (remainingDecisions === null && exploreProfilesRemaining <= 1) {
              void loadExplore();
            }
          }
          if (action !== "pass") void loadLikes();
        } catch (error) {
          if (optimisticSentLike) {
            optimisticSentLikes.current.delete(person.id);
            setLikesFeed((feed) =>
              feed
                ? {
                    ...feed,
                    sent: feed.sent.filter(
                      (like) => like.id !== optimisticSentLike.id,
                    ),
                  }
                : feed,
            );
          }
          const message =
            error instanceof Error
              ? error.message
              : "Could not save your decision. Please try again.";
          if (optimisticSentLike) setLikesError(message);
          (mode === "daily"
            ? locallyDismissedDailyIds.current
            : locallyDismissedExploreIds.current
          ).delete(person.id);
          setDecisionError(message);
          if (mode === "daily") {
            setDailyFeed((feed) =>
              feed &&
              !feed.recommendations.some(
                (candidate) => candidate.id === person.id,
              )
                ? {
                    ...feed,
                    recommendations: [...feed.recommendations, person],
                  }
                : feed,
            );
          } else {
            await loadExplore();
          }
        } finally {
          decisionInFlight.current = false;
          pendingDecisionIds.current.delete(person.id);
          setIsSavingDecision(pendingDecisionIds.current.size > 0);
        }
      })();
    },
    [
      currentPerson,
      currentPersonAlreadyLiked,
      canSendPriorityLike,
      discoveryMode,
      exploreFeed,
      isDailyFeedExpired,
      isExploreUnlocked,
      loadExplore,
      loadLikes,
      reduceMotion,
      swipeX,
      swipeY,
      userId,
      width,
    ],
  );

  const handleDailyFiveReplacement = useCallback(async () => {
    const recommendationId = currentPerson?.recommendationId;
    if (
      !recommendationId ||
      !canReplaceDailyFive ||
      isDailyFeedExpired ||
      isReplacingDailyFive
    ) {
      return;
    }

    const requestId =
      dailyReplacementRequestIds.current.get(recommendationId) ??
      randomUUID();
    dailyReplacementRequestIds.current.set(recommendationId, requestId);
    setIsReplacingDailyFive(true);
    setDecisionError("");
    try {
      const result = await replaceDailyFiveRecommendation(
        recommendationId,
        requestId,
      );
      setReplacementUsageSnapshot({ ...result, userId });
      if (result.feed) {
        setDailyFeed(result.feed);
        dailyReplacementRequestIds.current.delete(recommendationId);
      } else {
        setDecisionError(
          "Replacement saved. Daily 5 could not be refreshed; retry to recover safely.",
        );
        try {
          const feed = await getDailyFiveFeed();
          setDailyFeed(feed);
          dailyReplacementRequestIds.current.delete(recommendationId);
          setDecisionError("");
        } catch (recoveryError) {
          console.error(
            "The committed Daily 5 replacement feed could not be recovered.",
            recoveryError,
          );
        }
      }
      try {
        await refreshEntitlements();
        setReplacementUsageSnapshot(null);
      } catch (refreshError) {
        console.error(
          "Could not refresh replacement entitlement usage after success.",
          refreshError,
        );
        setDecisionError((currentError) =>
          currentError ||
          "Replacement succeeded; the credit display will refresh when online.",
        );
      }
    } catch (error) {
      setDecisionError(
        error instanceof Error
          ? error.message
          : "Could not replace this Daily 5 profile.",
      );
    } finally {
      setIsReplacingDailyFive(false);
    }
  }, [
    canReplaceDailyFive,
    currentPerson?.recommendationId,
    isDailyFeedExpired,
    isReplacingDailyFive,
    refreshEntitlements,
    userId,
  ]);

  const handleSuperLike = useCallback(() => {
    const target = currentPerson;
    const targetMode = discoveryMode;
    if (
      !target ||
      target.outOfRadius ||
      currentPersonAlreadyLiked ||
      (targetMode === "daily" && isDailyFeedExpired) ||
      (targetMode === "explore" && !isExploreUnlocked) ||
      (targetMode === "daily" && !target.recommendationId) ||
      decisionInFlight.current ||
      pendingDecisionIds.current.has(target.id) ||
      superLikePulseActive.current
    ) {
      return;
    }

    if (reduceMotion) {
      finishSwipe("superlike");
      return;
    }

    superLikePulseActive.current = true;
    decisionInFlight.current = true;
    setSuperLikeTargetId(target.id);
    superLikeProgress.setValue(0);
    requestAnimationFrame(() => {
      Animated.timing(superLikeProgress, {
        toValue: 1,
        duration: 3200,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        superLikePulseActive.current = false;
        decisionInFlight.current = false;
        setSuperLikeTargetId(null);
        if (
          finished &&
          currentPerson?.id === target.id &&
          discoveryMode === targetMode
        ) {
          finishSwipe("superlike");
        }
      });
    });
  }, [
    currentPerson,
    currentPersonAlreadyLiked,
    discoveryMode,
    finishSwipe,
    isDailyFeedExpired,
    isExploreUnlocked,
    reduceMotion,
    superLikeProgress,
  ]);

  const decideReceivedLike = useCallback(
    async (action: "like" | "pass", senderId?: string) => {
      const selected = selectedLikeProfile;
      const targetId = senderId ?? selected?.person.id;
      if (
        (!senderId && !selected?.canRespond) ||
        !targetId ||
        isRespondingToLike
      ) {
        return;
      }
      setIsRespondingToLike(true);
      setLikesError("");
      setLikesMessage("");
      try {
        const result = await respondToReceivedLike(targetId, action);
        if (action === "like") {
          setLikedBackUserIds((userIds) => new Set(userIds).add(targetId));
          if (
            dailyFeed?.recommendations.some((person) => person.id === targetId)
          ) {
            setDailyFeed((feed) =>
              feed
                ? {
                    ...feed,
                    exploredCount: Math.min(
                      feed.selectedCount,
                      feed.exploredCount + 1,
                    ),
                  }
                : feed,
            );
          }
        }
        if (selected?.person.id === targetId) setSelectedLikeProfile(null);
        setLikesMessage(
          action === "pass"
            ? "Like passed. They won’t be notified."
            : result.matched
              ? "It’s a match! You can find them in Matches."
              : "Like sent. Your interest is on its way.",
        );
        await loadLikes();
      } catch (error) {
        setLikesError(
          error instanceof Error
            ? error.message
            : "Could not save your response. Please try again.",
        );
      } finally {
        setIsRespondingToLike(false);
      }
    },
    [dailyFeed, isRespondingToLike, loadLikes, selectedLikeProfile],
  );

  const updateSafetyList = useCallback(async () => {
    if (
      !currentPerson ||
      (safetyPrompt !== "hide" &&
        safetyPrompt !== "block" &&
        safetyPrompt !== "report")
    ) {
      return;
    }

    setIsUpdatingSafety(true);
    setSafetyError("");
    try {
      if (safetyPrompt === "hide") {
        await hideProfile(userId, currentPerson.id);
      } else if (safetyPrompt === "report") {
        await reportAndBlockProfile(
          userId,
          currentPerson.id,
          safetyReportReason,
        );
        setSafetyNotice(
          "Report submitted. This member is blocked and removed from Discovery.",
        );
      } else {
        await blockUser(userId, currentPerson.id);
      }
      setSafetyPrompt(null);
      if (discoveryMode === "daily") {
        await loadDailyFive();
      } else {
        await loadExplore();
      }
    } catch (error) {
      setSafetyError(
        error instanceof Error
          ? error.message
          : "Could not update your safety settings.",
      );
    } finally {
      setIsUpdatingSafety(false);
    }
  }, [
    currentPerson,
    discoveryMode,
    loadDailyFive,
    loadExplore,
    safetyReportReason,
    safetyPrompt,
    userId,
  ]);

  const panResponder = useMemo(() => {
    const shouldCaptureSwipe = (
      _event: unknown,
      gesture: { dx: number; dy: number },
    ) =>
      !currentPerson?.outOfRadius &&
      !currentPersonAlreadyLiked &&
      !decisionInFlight.current &&
      Math.abs(gesture.dx) > 8 &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy);

    return PanResponder.create({
      onMoveShouldSetPanResponder: shouldCaptureSwipe,
      onMoveShouldSetPanResponderCapture: shouldCaptureSwipe,
      onPanResponderMove: (_event, gesture) => {
        if (reduceMotion) return;
        swipeX.setValue(gesture.dx);
        swipeY.setValue(gesture.dy * 0.18);
      },
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dx > 100) {
          finishSwipe("like");
        } else if (gesture.dx < -100) {
          finishSwipe("pass");
        } else {
          if (reduceMotion) {
            swipeX.setValue(0);
            swipeY.setValue(0);
          } else {
            Animated.parallel([
              Animated.spring(swipeX, { toValue: 0, useNativeDriver: true }),
              Animated.spring(swipeY, { toValue: 0, useNativeDriver: true }),
            ]).start();
          }
        }
      },
      onPanResponderTerminate: () => {
        if (reduceMotion) {
          swipeX.setValue(0);
          swipeY.setValue(0);
        } else {
          Animated.parallel([
            Animated.spring(swipeX, { toValue: 0, useNativeDriver: true }),
            Animated.spring(swipeY, { toValue: 0, useNativeDriver: true }),
          ]).start();
        }
      },
    });
  }, [
    currentPerson?.id,
    currentPersonAlreadyLiked,
    currentPerson?.outOfRadius,
    finishSwipe,
    reduceMotion,
    width,
  ]);

  const rotation = swipeX.interpolate({
    inputRange: [-width, 0, width],
    outputRange: ["-12deg", "0deg", "12deg"],
    extrapolate: "clamp",
  });
  const likeSwipeOpacity = swipeX.interpolate({
    inputRange: [0, 100],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const passSwipeOpacity = swipeX.interpolate({
    inputRange: [-100, 0],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const profileDetailsPhotos = selectedLikeProfile
    ? selectedLikeProfile.person.photos?.length
      ? selectedLikeProfile.person.photos
      : selectedLikeProfile.person.image
        ? [selectedLikeProfile.person.image]
        : []
    : [];

  useEffect(() => {
    const targetUserId = selectedLikeProfile?.person.id;
    if (!targetUserId || targetUserId === userId) return;
    void recordProfileView(targetUserId).catch((error: unknown) => {
      setLikesError(
        error instanceof Error
          ? error.message
          : "Could not record this profile visit.",
      );
    });
  }, [selectedLikeProfile?.person.id, userId]);

  if (editingStep && localProfile) {
    return (
      <OnboardingFlow
        initialProfile={localProfile}
        initialStep={editingStep}
        onSave={onSaveProfile}
        onComplete={() => setEditingStep(null)}
        onCancel={() => setEditingStep(null)}
      />
    );
  }

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        (activeTab === "profile" || activeTab === "discover") && {
          backgroundColor: profileColors.background,
        },
      ]}
    >
      <StatusBar style={isVideoCallActive || isDark ? "light" : "dark"} />
      <View
        style={[
          styles.app,
          isVideoCallActive && { paddingHorizontal: 0 },
          (activeTab === "profile" || activeTab === "discover") && {
            backgroundColor: profileColors.background,
          },
        ]}
      >
        {activeTab !== "profile" &&
        !isChemistryOpen &&
        !isVideoCallActive &&
        !isNotificationInboxVisible ? (
          <View style={styles.header}>
            <Image
              accessible
              accessibilityLabel="VEYRA"
              resizeMode="contain"
              source={require("./assets/VeyraLogo.png")}
              style={styles.logoImage}
            />
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  unreadNotificationCount > 0
                    ? `Open notifications, ${unreadNotificationCount} unread`
                    : "Open notifications"
                }
                onPress={() => {
                  setIsNotificationInboxVisible(true);
                }}
                style={({ pressed }) => [
                  styles.notificationButton,
                  activeTab === "discover" && {
                    backgroundColor: profileColors.surface,
                    borderColor: profileColors.border,
                  },
                  pressed && styles.headerButtonPressed,
                ]}
              >
                <Bell
                  color={
                    activeTab === "discover"
                      ? profileColors.primary
                      : activeTab === "video"
                        ? ACCENT
                        : ACCENT
                  }
                  size={17}
                  strokeWidth={1.9}
                />
                {unreadNotificationCount > 0 ? (
                  <View
                    accessibilityLabel={`${unreadNotificationCount} unread notifications`}
                    style={[
                      styles.notificationUnreadBadge,
                      (activeTab === "discover" || activeTab === "video") && {
                        backgroundColor: ACCENT,
                      },
                    ]}
                  >
                    <Text style={styles.notificationUnreadBadgeText}>
                      {unreadNotificationCount > 99
                        ? "99+"
                        : unreadNotificationCount}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={styles.content}>
          {activeTab === "discover" && (
            <View style={styles.discoverScreen}>
              <View style={styles.discoveryIntro}>
                <View style={styles.discoveryIntroCopy}>
                  <Text
                    style={[
                      styles.discoveryEyebrow,
                      { color: profileColors.textSecondary },
                    ]}
                  >
                    DISCOVER
                  </Text>
                  <Text
                    style={[
                      styles.discoveryHeading,
                      { color: profileColors.primary },
                    ]}
                  >
                    Meet with intention
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.discoveryModes,
                  { backgroundColor: profileColors.surfaceSecondary },
                ]}
              >
                {(["daily", "explore"] as const).map((mode) => (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: discoveryMode === mode,
                      disabled: mode === "explore" && !isExploreUnlocked,
                    }}
                    disabled={mode === "explore" && !isExploreUnlocked}
                    onPress={() => {
                      if (mode === "explore" && !isExploreUnlocked) return;
                      setDiscoveryMode(mode);
                    }}
                    style={[
                      styles.discoveryModeButton,
                      mode === "explore" &&
                        !isExploreUnlocked &&
                        styles.discoveryModeButtonLocked,
                      discoveryMode === mode && {
                        backgroundColor: profileColors.primary,
                      },
                    ]}
                  >
                    {mode === "explore" && !isExploreUnlocked ? (
                      <LockKeyhole
                        color={profileColors.textSecondary}
                        size={12}
                        strokeWidth={2}
                      />
                    ) : null}
                    <Text
                      style={[
                        styles.discoveryModeText,
                        {
                          color:
                            discoveryMode === mode
                              ? profileColors.textInverse
                              : profileColors.textSecondary,
                        },
                      ]}
                    >
                      {mode === "daily" ? "Daily 5" : "Explore"}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {safetyNotice ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.safetyNotice}
                >
                  {safetyNotice}
                </Text>
              ) : null}
              {!isExploreUnlocked ? (
                <Text
                  style={[
                    styles.discoveryModeLockedHint,
                    { color: profileColors.textSecondary },
                  ]}
                >
                  {!dailyFeed || isDailyCycleExpired
                    ? "A fresh Daily 5 is loading. Explore unlocks after you complete it."
                    : "Complete today’s Daily 5 to unlock Explore."}
                </Text>
              ) : null}
              <View style={styles.sectionHeading}>
                <View>
                  <Text style={styles.eyebrow}>
                    {discoveryMode === "daily" ? "YOUR DAILY 5" : "EXPLORE"}
                  </Text>
                  <Text
                    style={[
                      styles.discoverySectionTitle,
                      { color: profileColors.textSecondary },
                    ]}
                  >
                    {discoveryMode === "daily"
                      ? "A little spark?"
                      : "Find a connection"}
                  </Text>
                </View>
                <View style={styles.dailyMeta}>
                  <View
                    style={[
                      styles.dailyCount,
                      { backgroundColor: profileColors.surfaceSecondary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dailyCountText,
                        { color: profileColors.primary },
                      ]}
                    >
                      {discoveryMode === "daily"
                        ? dailyFeed
                          ? `${dailyFeed.exploredCount} of ${dailyFeed.selectedCount} explored`
                          : "Loading"
                        : exploreFeed
                          ? exploreFeed.unlimitedDecisions
                            ? "Unlimited Explore decisions"
                            : `${exploreFeed.remainingDecisions} decisions left`
                          : "Loading"}
                    </Text>
                  </View>
                  {discoveryMode === "daily" && dailyFeed ? (
                    <Text
                      style={[
                        styles.countdownText,
                        { color: profileColors.textSecondary },
                      ]}
                    >
                      {nextRefreshText}
                    </Text>
                  ) : discoveryMode === "explore" && exploreFeed ? (
                    <Text
                      style={[
                        styles.countdownText,
                        { color: profileColors.textSecondary },
                      ]}
                    >
                      {nextExploreResetText}
                    </Text>
                  ) : null}
                </View>
              </View>
              {isDailyFeedExpired ? (
                <View style={styles.dailyRefreshNotice}>
                  {dailyFiveError && (
                    <>
                      <Text
                        accessibilityRole="alert"
                        style={styles.dailyRefreshError}
                      >
                        {dailyFiveError}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void loadDailyFive()}
                        style={styles.dailyRefreshButton}
                      >
                        <Text style={styles.dailyRefreshButtonText}>
                          Try again
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              ) : null}
              {discoveryMode === "explore" && currentPerson && exploreError ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {exploreError}
                </Text>
              ) : null}
              {(
                discoveryMode === "daily"
                  ? isLoadingDailyFive
                  : isLoadingExplore
              ) ? (
                <View style={styles.discoveryMessage}>
                  <VeyraLoader
                    size={30}
                    label={
                      discoveryMode === "daily"
                        ? dailyFeed
                          ? "Refreshing your Daily 5…"
                          : "Preparing your Daily 5…"
                        : "Finding people nearby…"
                    }
                    imageWidth={48}
                    imageHeight={48}
                    imageMarginBottom={2}
                    loaderShown={false}
                  />
                </View>
              ) : !currentPerson &&
                (discoveryMode === "daily" ? dailyFiveError : exploreError) ? (
                <View style={styles.discoveryMessage}>
                  <Text accessibilityRole="alert" style={styles.errorMessage}>
                    {discoveryMode === "daily" ? dailyFiveError : exploreError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      discoveryMode === "daily"
                        ? void loadDailyFive()
                        : retryExplore()
                    }
                    style={[styles.emptyButton, { backgroundColor: ACCENT }]}
                  >
                    <Text
                      style={[styles.emptyButtonText, { color: "#252642" }]}
                    >
                      Try again
                    </Text>
                  </Pressable>
                </View>
              ) : currentPerson ? (
                <>
                  {decisionError ? (
                    <Text accessibilityRole="alert" style={styles.errorMessage}>
                      {decisionError}
                    </Text>
                  ) : null}
                  <Animated.View
                    {...panResponder.panHandlers}
                    style={[
                      styles.profileCard,
                      {
                        transform: [
                          { translateX: swipeX },
                          { translateY: swipeY },
                          { rotate: rotation },
                          { scale: cardEntranceProgress },
                        ],
                      },
                    ]}
                  >
                    <VeyraImage
                      accessibilityLabel={`${currentPerson.name}${currentPerson.age === null ? "" : `, ${currentPerson.age}`}`}
                      source={
                        canShowCurrentPhoto && currentPerson.image
                          ? { uri: currentPerson.image }
                          : undefined
                      }
                      onError={() => {
                        setFailedDiscoveryImageId(currentPerson.id);
                      }}
                      resizeMode="cover"
                      style={styles.profileImage}
                      imageStyle={styles.profileImageCorners}
                    >
                      {!canShowCurrentPhoto ? (
                        <View
                          pointerEvents="none"
                          style={[
                            StyleSheet.absoluteFill,
                            styles.photoPlaceholder,
                          ]}
                        >
                          <Text style={styles.photoPlaceholderMark}>V</Text>
                          <Text style={styles.photoPlaceholderLabel}>
                            PHOTO NOT ADDED
                          </Text>
                        </View>
                      ) : null}
                      <View style={styles.imageShade} />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`View ${currentPerson.name}'s full profile`}
                        onPress={() =>
                          setSelectedLikeProfile({
                            person: currentPerson,
                            canRespond: false,
                            source: discoveryMode,
                          })
                        }
                        style={StyleSheet.absoluteFill}
                      />
                      <View style={styles.cardTopContent}>
                        <View style={styles.cardTopRow}>
                          <View style={styles.intentBadge}>
                            <Text style={styles.intentText} numberOfLines={1}>
                              {currentPerson.intentions[0]?.toUpperCase() ??
                                "OPEN TO A CONNECTION"}
                            </Text>
                          </View>
                          <View style={styles.cardTopActions}>
                            {currentPerson.city ||
                            currentPerson.distanceKm !== null ||
                            currentPerson.outOfRadius ? (
                              <View style={styles.distanceBadge}>
                                <InfiniteMarquee
                                  style={styles.distanceText}
                                  text={[
                                    currentPerson.city,
                                    currentPerson.outOfRadius
                                      ? "OUT OF RADIUS"
                                      : currentPerson.distanceKm === null
                                        ? null
                                        : `${currentPerson.distanceKm} km away`,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                />
                              </View>
                            ) : null}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Safety options for ${currentPerson.name}`}
                              onPress={() => {
                                setSafetyError("");
                                setSafetyNotice("");
                                setSafetyPrompt("menu");
                              }}
                              style={styles.safetyMenuButton}
                            >
                              <EllipsisVertical
                                color={ACCENT}
                                size={18}
                                strokeWidth={2.5}
                              />
                            </Pressable>
                          </View>
                        </View>
                        {sharedInterests.length > 0 ||
                        currentPerson.compatibilityScore !== null ? (
                          <View style={styles.cardMetaRow}>
                            {sharedInterests.length > 0 ? (
                              <View style={styles.cardSharedContent}>
                                <Text style={styles.cardDetailEyebrow}>
                                  IN COMMON
                                </Text>
                                <View style={styles.interestRow}>
                                  {sharedInterests
                                    .slice(0, 2)
                                    .map((interest) => (
                                      <View
                                        key={interest}
                                        style={styles.interestPill}
                                      >
                                        <Text style={styles.interestText}>
                                          {interest}
                                        </Text>
                                      </View>
                                    ))}
                                  {sharedInterests.length > 2 ? (
                                    <Text style={styles.moreSharedInterests}>
                                      +{sharedInterests.length - 2}
                                    </Text>
                                  ) : null}
                                </View>
                              </View>
                            ) : null}
                            {currentPerson.compatibilityScore !== null ? (
                              <View style={styles.compatibilityPill}>
                                <Text style={styles.compatibilityScore}>
                                  {currentPerson.compatibilityScore}%
                                </Text>
                                <View>
                                  <Text style={styles.compatibilityTitle}>
                                    YOUR CHEMISTRY
                                  </Text>
                                  <Text style={styles.compatibilitySubtitle}>
                                    Based on your profiles
                                  </Text>
                                </View>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.profileInfo}>
                        <View style={styles.nameLine}>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={styles.nameText}
                          >
                            {currentPerson.name}
                            {currentPerson.age === null
                              ? ""
                              : `, ${currentPerson.age}`}
                          </Text>
                          {onlineUserIds.has(currentPerson.id) ? (
                            <View
                              accessibilityLabel={`${currentPerson.name} is online`}
                              style={[
                                styles.onlinePresence,
                                {
                                  borderColor: `${profileColors.success}66`,
                                  backgroundColor: profileColors.surface,
                                },
                              ]}
                            >
                              <View
                                style={[
                                  styles.onlinePresenceDot,
                                  {
                                    backgroundColor: profileColors.success,
                                  },
                                ]}
                              />
                              <Text
                                style={[
                                  styles.onlinePresenceText,
                                  { color: profileColors.success },
                                ]}
                              >
                                Online
                              </Text>
                            </View>
                          ) : null}
                          {currentPerson.identityVerified ? (
                            <IdentityVerifiedBadge
                              colors={profileColors}
                              compact
                            />
                          ) : null}
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`View ${currentPerson.name}'s details`}
                          onPress={() =>
                            setSelectedLikeProfile({
                              person: currentPerson,
                              canRespond: false,
                              source: discoveryMode,
                            })
                          }
                          style={styles.viewDetailsButton}
                        >
                          <Eye color={ACCENT} size={17} />
                          <Text style={styles.viewDetailsText}>
                            View profile
                          </Text>
                        </Pressable>
                      </View>
                    </VeyraImage>
                    {currentPersonLikedYou &&
                    likedYouBadgePersonId === currentPerson.id ? (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.likedBackBadge,
                          {
                            opacity: likedYouBadgeProgress,
                            transform: [
                              {
                                translateY: likedYouBadgeProgress.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [-8, 0],
                                }),
                              },
                              {
                                scale: likedYouBadgeProgress.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [0.92, 1],
                                }),
                              },
                            ],
                          },
                        ]}
                      >
                        <HeartHandshake
                          color={ACCENT}
                          size={16}
                          strokeWidth={2.2}
                        />
                        <Text style={styles.likedBackBadgeText}>
                          {getLikesYouText(currentPerson.gender)}
                        </Text>
                      </Animated.View>
                    ) : currentPersonAlreadyLiked ? (
                      <View pointerEvents="none" style={styles.likedBackBadge}>
                        <Text style={styles.likedBackBadgeIcon}>♥</Text>
                        <Text style={styles.likedBackBadgeText}>
                          YOU LIKED BACK
                        </Text>
                      </View>
                    ) : null}
                    {superLikeTargetId === currentPerson.id ? (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.superLikeBurst,
                          {
                            opacity: superLikeProgress.interpolate({
                              inputRange: [0, 0.1, 0.76, 1],
                              outputRange: [0, 1, 1, 0],
                            }),
                            transform: [
                              {
                                scale: superLikeProgress.interpolate({
                                  inputRange: [0, 0.18, 0.72, 1],
                                  outputRange: [0.45, 1.08, 1.02, 1.42],
                                }),
                              },
                              {
                                rotate: superLikeProgress.interpolate({
                                  inputRange: [0, 0.2, 1],
                                  outputRange: ["-8deg", "0deg", "7deg"],
                                }),
                              },
                            ],
                          },
                        ]}
                      >
                        <View style={styles.superLikeBurstIcon}>
                          <Sparkles
                            color={ACCENT}
                            size={42}
                            strokeWidth={2.2}
                          />
                        </View>
                        <Text style={styles.superLikeBurstLabel}>
                          SUPER LIKE
                        </Text>
                      </Animated.View>
                    ) : null}
                    {likedYouTargetId === currentPerson.id ? (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.superLikeBurst,
                          {
                            opacity: likedYouProgress.interpolate({
                              inputRange: [0, 0.1, 0.76, 1],
                              outputRange: [0, 1, 1, 0],
                            }),
                            transform: [
                              {
                                scale: likedYouProgress.interpolate({
                                  inputRange: [0, 0.18, 0.72, 1],
                                  outputRange: [0.45, 1.08, 1.02, 1.42],
                                }),
                              },
                              {
                                rotate: likedYouProgress.interpolate({
                                  inputRange: [0, 0.2, 1],
                                  outputRange: ["-8deg", "0deg", "7deg"],
                                }),
                              },
                            ],
                          },
                        ]}
                      >
                        <View style={styles.superLikeBurstIcon}>
                          <HeartHandshake
                            color={ACCENT}
                            size={42}
                            strokeWidth={2.2}
                          />
                        </View>
                        <Text style={styles.superLikeBurstLabel}>
                          {getLikesYouText(currentPerson.gender)}
                        </Text>
                      </Animated.View>
                    ) : null}
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.swipeFeedbackBadge,
                        styles.swipeLikeBadge,
                        {
                          opacity: likeSwipeOpacity,
                          transform: [
                            { rotate: "-12deg" },
                            {
                              scale: swipeX.interpolate({
                                inputRange: [0, 100],
                                outputRange: [0.75, 1],
                                extrapolate: "clamp",
                              }),
                            },
                          ],
                        },
                      ]}
                    >
                      <Text style={styles.swipeFeedbackIcon}>♥</Text>
                      <Text style={styles.swipeFeedbackLabel}>LIKE</Text>
                    </Animated.View>
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.swipeFeedbackBadge,
                        styles.swipePassBadge,
                        {
                          opacity: passSwipeOpacity,
                          transform: [
                            { rotate: "12deg" },
                            {
                              scale: swipeX.interpolate({
                                inputRange: [-100, 0],
                                outputRange: [1, 0.75],
                                extrapolate: "clamp",
                              }),
                            },
                          ],
                        },
                      ]}
                    >
                      <Text
                        style={[styles.swipeFeedbackIcon, styles.swipePassIcon]}
                      >
                        ×
                      </Text>
                      <Text style={styles.swipeFeedbackLabel}>PASS</Text>
                    </Animated.View>
                  </Animated.View>

                  <View style={styles.actionsArea}>
                    {currentPersonAlreadyLiked ? (
                      <View style={styles.likedBackNotice}>
                        <Text style={styles.likedBackNoticeText}>
                          You’ve liked this person back. No more action needed.
                        </Text>
                      </View>
                    ) : null}
                    <Text
                      accessibilityRole={decisionError ? "alert" : undefined}
                      style={styles.feedback}
                      numberOfLines={1}
                    >
                      {isSavingDecision
                        ? "SAVING YOUR DECISION…"
                        : feedback || "TAKE YOUR TIME. GO WITH YOUR GUT."}
                    </Text>
                    {!currentPersonAlreadyLiked ? (
                      <View style={styles.actionRow}>
                        <ActionButton
                          accessibilityLabel="Pass on this profile"
                          label="×"
                          kind="pass"
                          disabled={isSavingDecision}
                          onPress={() => void finishSwipe("pass")}
                        />
                        <ActionButton
                          accessibilityLabel="Send a super like"
                          label="✦"
                          kind="spark"
                          disabled={isSavingDecision}
                          onPress={handleSuperLike}
                        />
                        <ActionButton
                          accessibilityLabel={
                            currentPersonLikedYou
                              ? "Like back this profile"
                              : "Like this profile"
                          }
                          label="♥"
                          kind="like"
                          icon={
                            currentPersonLikedYou ? HeartHandshake : undefined
                          }
                          disabled={isSavingDecision}
                          onPress={() => void finishSwipe("like")}
                        />
                      </View>
                    ) : null}
                    {discoveryMode === "daily" &&
                    (canReplaceDailyFive ||
                      isRefreshingReplacementUsage ||
                      isReplacementUsageUnavailable) &&
                    !currentPersonAlreadyLiked ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Replace this Daily 5 profile"
                        accessibilityState={{
                          disabled:
                            isSavingDecision ||
                            isReplacingDailyFive ||
                            isRefreshingReplacementUsage ||
                            isReplacementUsageUnavailable,
                        }}
                        disabled={
                          isSavingDecision ||
                          isReplacingDailyFive ||
                          isRefreshingReplacementUsage ||
                          isReplacementUsageUnavailable ||
                          isDailyFeedExpired
                        }
                        onPress={() => void handleDailyFiveReplacement()}
                        style={({ pressed }) => [
                          styles.dailyFiveReplaceButton,
                          pressed && styles.pressed,
                          (isSavingDecision ||
                            isReplacingDailyFive ||
                            isRefreshingReplacementUsage ||
                            isReplacementUsageUnavailable) &&
                            styles.disabled,
                        ]}
                      >
                        <Text style={styles.dailyFiveReplaceText}>
                          {isRefreshingReplacementUsage
                            ? "Refreshing credits…"
                            : isReplacementUsageUnavailable
                              ? "Credits unavailable · resume to retry"
                              : isReplacingDailyFive
                                ? "Replacing…"
                                : `Replace profile · ${dailyFiveReplacementCreditsRemaining ?? 0} left`}
                        </Text>
                      </Pressable>
                    ) : null}
                    {canSendPriorityLike && !currentPersonAlreadyLiked ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Send Priority Like to ${currentPerson.name}`}
                        accessibilityState={{ disabled: isSavingDecision }}
                        disabled={isSavingDecision}
                        onPress={() => void finishSwipe("priority_like")}
                        style={({ pressed }) => [
                          styles.priorityLikeButton,
                          pressed && styles.pressed,
                          isSavingDecision && styles.disabled,
                        ]}
                      >
                        <Sparkles color="#F6D795" size={15} strokeWidth={2.2} />
                        <Text style={styles.priorityLikeText}>Priority Like</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </>
              ) : discoveryMode === "daily" ? (
                <View style={styles.discoveryMessage}>
                  <Text style={[styles.emptySymbol, { color: ACCENT }]}>✦</Text>
                  <Text style={styles.emptyTitle}>
                    {dailyFeed?.selectedCount === 0
                      ? "A little quiet today."
                      : "You’ve explored today’s set"}
                  </Text>
                  <Text style={styles.emptyMessage}>
                    {dailyFeed?.selectedCount === 0
                      ? `We’re preparing your next curated connections. ${nextRefreshText}.`
                      : `Your next five arrive when this timer ends. ${nextRefreshText}.`}
                  </Text>
                  <View style={styles.exploreInvitation}>
                    <Text style={styles.exploreInvitationTitle}>
                      There are more people to discover.
                    </Text>
                    <Text style={styles.emptyMessage}>
                      Browse eligible members nearby while you wait.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!isExploreUnlocked}
                      onPress={() => {
                        if (isExploreUnlocked) setDiscoveryMode("explore");
                      }}
                      style={[styles.emptyButton, { backgroundColor: ACCENT }]}
                    >
                      <Text
                        style={[styles.emptyButtonText, { color: "#252642" }]}
                      >
                        Explore people →
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <ScrollView
                  style={styles.exploreEmptyScroll}
                  contentContainerStyle={styles.exploreEmptyScrollContent}
                  showsVerticalScrollIndicator={false}
                >
                  <View style={styles.exploreEmptyCard}>
                    <View style={styles.emptyIcon}>
                      {exploreEmptyReason === "location_unavailable" ? (
                        <Compass color={ACCENT} size={28} />
                      ) : (
                        <Sparkles color={ACCENT} size={26} />
                      )}
                    </View>
                    <Text style={styles.emptyTitle}>
                      {exploreEmptyReason === "decisions_exhausted"
                        ? "That’s your Explore limit for today."
                        : exploreEmptyReason === "location_unavailable"
                          ? "Your location is unavailable."
                          : exploreEmptyReason === "outside_radius" ||
                              exploreEmptyReason === "no_filter_matches"
                            ? "No profiles are available right now."
                            : "New profiles are temporarily unavailable."}
                    </Text>
                    <Text style={styles.emptyMessage}>
                      {exploreEmptyReason === "decisions_exhausted"
                        ? `Your ${exploreFeed?.dailyLimit ?? 20} daily Explore decisions reset ${nextExploreResetText}.`
                        : exploreEmptyReason === "location_unavailable"
                          ? "Explore uses the location saved to your dating profile. Add or update it to discover nearby people."
                          : "We’ll show you more people as soon as eligible profiles are available."}
                    </Text>
                    {exploreEmptyReason === "decisions_exhausted" &&
                    (isLoadingEntitlements || entitlementsError) ? (
                      <Text style={styles.emptyMessage}>
                        Subscription access is being verified. Try refreshing
                        Explore shortly.
                      </Text>
                    ) : exploreEmptyReason === "decisions_exhausted" &&
                      canUseUnlimitedExplore ? (
                      <Text style={styles.emptyMessage}>
                        Your Explore access is updating. Refresh the feed to
                        sync your entitlement.
                      </Text>
                    ) : exploreEmptyReason === "decisions_exhausted" ? (
                      <SubscriptionUpgradePrompt
                        colors={profileColors}
                        title="Keep exploring"
                        message="Your daily Explore decisions are used. Review available plans for fair-use unlimited Explore access."
                        onViewPlans={openSubscriptionPlans}
                      />
                    ) : null}
                    {exploreEmptyReason === "location_unavailable" ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEditingStep("profile")}
                        style={styles.emptyButton}
                      >
                        <Text
                          style={[styles.emptyButtonText, { color: "#252642" }]}
                        >
                          Update my location
                        </Text>
                      </Pressable>
                    ) : exploreEmptyReason === "decisions_exhausted" &&
                      (isLoadingEntitlements ||
                        Boolean(entitlementsError) ||
                        canUseUnlimitedExplore) ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void retryExploreAccess()}
                        style={styles.emptyButton}
                      >
                        <Text
                          style={[styles.emptyButtonText, { color: "#252642" }]}
                        >
                          Refresh Explore access
                        </Text>
                      </Pressable>
                    ) : exploreEmptyReason === "decisions_exhausted" ? null : (
                      <Pressable
                        accessibilityRole="button"
                        onPress={retryExplore}
                        style={styles.emptyButton}
                      >
                        <Text
                          style={[styles.emptyButtonText, { color: "#252642" }]}
                        >
                          Try again
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </ScrollView>
              )}
            </View>
          )}

          <Modal
            animationType="fade"
            transparent
            visible={safetyPrompt !== null}
            onRequestClose={() => {
              if (!isUpdatingSafety) setSafetyPrompt(null);
            }}
          >
            <View style={styles.safetyModalBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close safety options"
                disabled={isUpdatingSafety}
                onPress={() => setSafetyPrompt(null)}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.safetyModal}>
                <View style={styles.safetyModalHeader}>
                  <View style={styles.safetyModalIcon}>
                    <UserRound color={ACCENT} size={20} />
                  </View>
                  <View style={styles.safetyModalHeaderCopy}>
                    <Text style={styles.safetyModalEyebrow}>SAFETY CENTER</Text>
                    <Text style={styles.safetyModalTitle}>
                      {safetyPrompt === "menu"
                        ? "Manage this profile"
                        : safetyPrompt === "hide"
                          ? "Hide this profile?"
                          : safetyPrompt === "report"
                            ? "Report and block this member?"
                            : "Block this member?"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close safety options"
                    disabled={isUpdatingSafety}
                    onPress={() => setSafetyPrompt(null)}
                    style={styles.safetyModalClose}
                  >
                    <X color="#CDD3FF" size={18} />
                  </Pressable>
                </View>
                <Text style={styles.safetyModalCopy}>
                  {safetyPrompt === "menu"
                    ? "Choose how to handle this profile. Reports are private."
                    : safetyPrompt === "hide"
                      ? "They’ll be removed from your recommendations. Hiding won’t affect existing likes or send a notification."
                      : safetyPrompt === "report"
                        ? "Your report is private and will be reviewed by VEYRA safety staff. This member will also be blocked and removed from both accounts’ recommendations. They won’t be notified."
                        : "They’ll be removed from Discovery, and neither account will receive new recommendations of the other. No notification is sent."}
                </Text>
                {safetyPrompt === "menu" ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSafetyError("");
                        setSafetyPrompt("hide");
                      }}
                      style={styles.safetyOption}
                    >
                      <Text style={styles.safetyOptionTitle}>
                        Hide from Discovery
                      </Text>
                      <Text style={styles.safetyOptionCopy}>
                        You can restore this profile later.
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSafetyError("");
                        setSafetyPrompt("block");
                      }}
                      style={styles.safetyOption}
                    >
                      <Text style={styles.safetyOptionTitle}>Block member</Text>
                      <Text style={styles.safetyOptionCopy}>
                        Exclude both accounts from Discovery.
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSafetyReportReason("inappropriate");
                        setSafetyError("");
                        setSafetyPrompt("report");
                      }}
                      style={styles.safetyOption}
                    >
                      <Text style={styles.safetyOptionTitle}>
                        Report and block member
                      </Text>
                      <Text style={styles.safetyOptionCopy}>
                        Send a private report to VEYRA safety staff.
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    {safetyPrompt === "report" ? (
                      <ScrollView
                        style={styles.safetyReasonList}
                        showsVerticalScrollIndicator={false}
                      >
                        {SAFETY_REPORT_REASONS.map((reason) => (
                          <Pressable
                            key={reason.value}
                            accessibilityRole="button"
                            accessibilityState={{
                              selected: safetyReportReason === reason.value,
                            }}
                            disabled={isUpdatingSafety}
                            onPress={() => setSafetyReportReason(reason.value)}
                            style={styles.safetyReasonOption}
                          >
                            <Text style={styles.safetyReasonIndicator}>
                              {safetyReportReason === reason.value ? "●" : "○"}
                            </Text>
                            <Text style={styles.safetyOptionTitle}>
                              {reason.label}
                            </Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    ) : null}
                    {safetyError ? (
                      <Text
                        accessibilityRole="alert"
                        style={styles.errorMessage}
                      >
                        {safetyError}
                      </Text>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      disabled={isUpdatingSafety}
                      onPress={() => void updateSafetyList()}
                      style={[
                        styles.safetyConfirmButton,
                        isUpdatingSafety && styles.disabled,
                      ]}
                    >
                      <Text style={styles.safetyConfirmText}>
                        {isUpdatingSafety
                          ? "Saving…"
                          : safetyPrompt === "hide"
                            ? "Hide profile"
                            : safetyPrompt === "report"
                              ? "Report and block"
                              : "Block member"}
                      </Text>
                    </Pressable>
                  </>
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={isUpdatingSafety}
                  onPress={() =>
                    setSafetyPrompt(safetyPrompt === "menu" ? null : "menu")
                  }
                  style={styles.safetyCancelButton}
                >
                  <Text style={styles.safetyCancelText}>
                    {safetyPrompt === "menu" ? "Close" : "Back"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </Modal>

          <Modal
            animationType="slide"
            transparent
            visible={selectedLikeProfile !== null}
            onRequestClose={() => setSelectedLikeProfile(null)}
          >
            <View style={styles.profileDetailsBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close profile details"
                onPress={() => setSelectedLikeProfile(null)}
                style={StyleSheet.absoluteFill}
              />
              {selectedLikeProfile ? (
                <View style={styles.profileDetailsSheet}>
                  <View style={styles.profileDetailsTopBar}>
                    <View style={styles.profileDetailsHandle} />
                    <Text style={styles.profileDetailsTopTitle}>
                      {selectedLikeProfile.source === "daily"
                        ? "DAILY 5 PROFILE"
                        : selectedLikeProfile.source === "explore"
                          ? "EXPLORE PROFILE"
                          : "PROFILE DETAILS"}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close profile details"
                      onPress={() => setSelectedLikeProfile(null)}
                      style={styles.profileDetailsClose}
                    >
                      <X color="#F2F1FF" size={18} />
                    </Pressable>
                  </View>
                  <ScrollView
                    contentContainerStyle={styles.likeProfileContent}
                    showsVerticalScrollIndicator={false}
                  >
                    <ProfilePhotoGallery
                      photos={profileDetailsPhotos}
                      height={370}
                      accentColor={ACCENT}
                      surfaceColor="#33272C"
                      borderColor="#454665"
                      textColor="#F2F1FF"
                      placeholder={
                        <View style={styles.profileDetailsPhotoPlaceholder}>
                          <Text style={styles.profileDetailsPlaceholderMark}>
                            V
                          </Text>
                          <Text style={styles.profileDetailsPlaceholderLabel}>
                            PHOTO NOT ADDED
                          </Text>
                        </View>
                      }
                    />

                    <View style={styles.profileDetailsHeroCopy}>
                      {selectedLikeProfile.canRespond ? (
                        <Text style={styles.profileDetailsEyebrow}>
                          {getLikesYouText(selectedLikeProfile.person.gender)}
                        </Text>
                      ) : null}
                      <View style={styles.profileDetailsNameRow}>
                        <Text style={styles.profileDetailsName}>
                          {selectedLikeProfile.person.name}
                          {selectedLikeProfile.person.age === null
                            ? ""
                            : `, ${selectedLikeProfile.person.age}`}
                        </Text>
                        {onlineUserIds.has(selectedLikeProfile.person.id) ? (
                          <View
                            accessibilityLabel={`${selectedLikeProfile.person.name} is online`}
                            style={styles.onlinePresence}
                          >
                            <View style={styles.onlinePresenceDot} />
                            <Text style={styles.onlinePresenceText}>
                              Online
                            </Text>
                          </View>
                        ) : null}
                        {selectedLikeProfile.person.identityVerified ? (
                          <IdentityVerifiedBadge
                            colors={profileColors}
                            compact
                          />
                        ) : null}
                      </View>
                      {selectedLikeProfile.person.city ||
                      selectedLikeProfile.person.distanceKm !== null ? (
                        <Text style={styles.profileDetailsLocation}>
                          {[
                            selectedLikeProfile.person.city,
                            selectedLikeProfile.person.distanceKm === null
                              ? null
                              : `${selectedLikeProfile.person.distanceKm} km away`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.profileDetailsBody}>
                      {selectedLikeProfile.person.occupation ? (
                        <View style={styles.profileDetailsSection}>
                          <Text style={styles.likeProfileLabel}>WORKS AS</Text>
                          <Text style={styles.profileDetailsOccupation}>
                            {selectedLikeProfile.person.occupation}
                          </Text>
                        </View>
                      ) : null}
                      {selectedLikeProfile.person.bio ? (
                        <View style={styles.profileDetailsSection}>
                          <Text style={styles.likeProfileLabel}>ABOUT</Text>
                          <Text style={styles.profileDetailsBio}>
                            {selectedLikeProfile.person.bio}
                          </Text>
                        </View>
                      ) : null}
                      {selectedLikeProfile.person.interests.length ? (
                        <View style={styles.profileDetailsSection}>
                          <Text style={styles.likeProfileLabel}>INTERESTS</Text>
                          <View style={styles.profileDetailsChips}>
                            {selectedLikeProfile.person.interests.map(
                              (interest) => (
                                <View
                                  key={interest}
                                  style={styles.profileDetailsChip}
                                >
                                  <Text style={styles.profileDetailsChipText}>
                                    {interest}
                                  </Text>
                                </View>
                              ),
                            )}
                          </View>
                        </View>
                      ) : null}
                      {selectedLikeProfile.person.intentions.length ? (
                        <View style={styles.profileDetailsSection}>
                          <Text style={styles.likeProfileLabel}>
                            LOOKING FOR
                          </Text>
                          <View style={styles.profileDetailsChips}>
                            {selectedLikeProfile.person.intentions.map(
                              (intention) => (
                                <View
                                  key={intention}
                                  style={styles.profileDetailsChip}
                                >
                                  <Text style={styles.profileDetailsChipText}>
                                    {intention}
                                  </Text>
                                </View>
                              ),
                            )}
                          </View>
                        </View>
                      ) : null}
                      {selectedLikeProfile.person.compatibilityScore !==
                      null ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={
                            !selectedLikeProfile.person.compatibilityBreakdown
                          }
                          onPress={() => {
                            setCompatibilityPerson(selectedLikeProfile.person);
                            setSelectedLikeProfile(null);
                          }}
                          style={styles.likeProfileCompatibility}
                        >
                          <View style={styles.profileDetailsCompatibilityCopy}>
                            <Text
                              style={styles.profileDetailsCompatibilityLabel}
                            >
                              YOUR CHEMISTRY
                            </Text>
                            <Text style={styles.likeProfileCompatibilityScore}>
                              {selectedLikeProfile.person.compatibilityScore}%
                              match
                            </Text>
                          </View>
                          <Text style={styles.profileDetailsCompatibilityArrow}>
                            ›
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </ScrollView>
                  <View style={styles.profileDetailsFooter}>
                    {selectedLikeProfile.canRespond ? (
                      <View style={styles.receivedLikeActions}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isRespondingToLike}
                          onPress={() => void decideReceivedLike("pass")}
                          style={[
                            styles.receivedLikePass,
                            isRespondingToLike && styles.disabled,
                          ]}
                        >
                          <Text style={styles.receivedLikePassText}>Pass</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isRespondingToLike}
                          onPress={() => void decideReceivedLike("like")}
                          style={[
                            styles.receivedLikeBack,
                            isRespondingToLike && styles.disabled,
                          ]}
                        >
                          <Text style={styles.receivedLikeBackText}>
                            {isRespondingToLike ? "Saving…" : "Like back"}
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setSelectedLikeProfile(null)}
                        style={styles.profileDetailsDoneButton}
                      >
                        <Text style={styles.profileDetailsDoneText}>Done</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ) : null}
            </View>
          </Modal>

          <Modal
            animationType="slide"
            transparent
            visible={compatibilityPerson !== null}
            onRequestClose={() => setCompatibilityPerson(null)}
          >
            <View style={styles.compatibilityBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close compatibility breakdown"
                onPress={() => setCompatibilityPerson(null)}
                style={StyleSheet.absoluteFill}
              />
              {compatibilityPerson?.compatibilityBreakdown ? (
                <View style={styles.compatibilityModal}>
                  <View style={styles.compatibilityHeader}>
                    <Text style={styles.compatibilityModalEyebrow}>
                      A CLOSER LOOK
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close compatibility breakdown"
                      onPress={() => setCompatibilityPerson(null)}
                      style={styles.compatibilityClose}
                    >
                      <X color="#CDD3FF" size={18} />
                    </Pressable>
                  </View>
                  <Text style={styles.compatibilityModalTitle}>
                    Why you might connect
                  </Text>
                  <View style={styles.compatibilitySummary}>
                    <Text style={styles.compatibilitySummaryScore}>
                      {compatibilityPerson.compatibilityScore}%
                    </Text>
                    <Text style={styles.compatibilitySummaryLabel}>
                      {getAlignmentLabel(
                        compatibilityPerson.compatibilityScore ?? 0,
                      )}
                    </Text>
                  </View>
                  <Text style={styles.compatibilityDisclaimer}>
                    This estimates profile alignment, not the likelihood of
                    relationship success.
                  </Text>
                  {compatibilityPerson.compatibilityConfidence !== null ? (
                    <Text style={styles.compatibilityConfidence}>
                      Based on {compatibilityPerson.compatibilityConfidence}% of
                      the weighted profile signals. Missing answers don't count
                      against either of you.
                    </Text>
                  ) : null}
                  <ScrollView
                    style={styles.compatibilityDimensions}
                    contentContainerStyle={
                      styles.compatibilityDimensionsContent
                    }
                  >
                    {COMPATIBILITY_DIMENSIONS.map((dimension) => {
                      const score =
                        compatibilityPerson.compatibilityBreakdown?.[
                          dimension.key
                        ] ?? null;
                      return (
                        <View
                          key={dimension.key}
                          style={styles.compatibilityDimension}
                        >
                          <View style={styles.compatibilityDimensionCopy}>
                            <Text style={styles.compatibilityDimensionName}>
                              {dimension.label}
                            </Text>
                            <Text style={styles.compatibilityDimensionWeight}>
                              {dimension.weight}% weight
                            </Text>
                          </View>
                          <Text style={styles.compatibilityDimensionScore}>
                            {score === null
                              ? "Not enough shared information"
                              : `${getAlignmentLabel(score)} · ${score}%`}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setCompatibilityPerson(null)}
                    style={styles.safetyCancelButton}
                  >
                    <Text style={styles.safetyCancelText}>Close</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </Modal>

          {activeTab === "likes" && (
            <View style={styles.secondaryScreen}>
              <Text style={[styles.heading, { color: profileColors.primary }]}>
                Your connections
              </Text>
              <Text style={styles.likesSubtitle}>
                Interest, connections and people discovering you.
              </Text>
              <View style={styles.likesSections}>
                {(
                  [
                    ["likes", "Likes"],
                    ["matches", "Matches"],
                    ["visitors", "Visitors"],
                  ] as const
                ).map(([section, label]) => (
                  <Pressable
                    key={section}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: likesSection === section }}
                    onPress={() => {
                      setLikesSection(section);
                    }}
                    style={[
                      styles.likesSectionButton,
                      likesSection === section &&
                        styles.likesSectionButtonActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.likesSectionText,
                        likesSection === section &&
                          styles.likesSectionTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {likesSection === "visitors" ? (
                <View style={styles.visitorControls}>
                  <View style={styles.visitorFilterTabs}>
                    {(
                      [
                        ["all", "All"],
                        ["new", "New"],
                        ["recent", "Recent"],
                      ] as const
                    ).map(([filter, label]) => (
                      <Pressable
                        key={filter}
                        accessibilityRole="tab"
                        accessibilityState={{
                          selected: visitorFilter === filter,
                        }}
                        onPress={() => setVisitorFilter(filter)}
                        style={[
                          styles.visitorFilterButton,
                          visitorFilter === filter &&
                            styles.visitorFilterButtonActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.visitorFilterText,
                            visitorFilter === filter &&
                              styles.visitorFilterTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setProfilePanelToOpen("privacy");
                      setActiveTab("profile");
                    }}
                    style={styles.visitorPrivacyButton}
                  >
                    <LockKeyhole size={14} color={ACCENT} />
                    <Text style={styles.visitorPrivacyText}>Privacy</Text>
                  </Pressable>
                </View>
              ) : null}
              {likesSection === "visitors" && hasOlderVisitorHistory ? (
                <SubscriptionUpgradePrompt
                  colors={profileColors}
                  title="More visitor history"
                  message={
                    visitorHistoryDays === null
                      ? "Older visitor records are retained, but they are outside your current history window. Review available plans for longer history access."
                      : `Older visitor records are retained beyond your ${visitorHistoryDays}-day history window. Review available plans for longer history access.`
                  }
                  onViewPlans={openSubscriptionPlans}
                />
              ) : null}
              {likesMessage ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={styles.likesMessage}
                >
                  {likesMessage}
                </Text>
              ) : null}
              {likesError ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {likesError}
                </Text>
              ) : null}
              {entitlementsError && !entitlements ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {entitlementsError}
                </Text>
              ) : null}
              {likesSection === "matches" && matchActivityError ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {matchActivityError}
                </Text>
              ) : null}
              {likesFeed || likesSection !== "likes" ? (
                <View style={styles.likesSectionHeader}>
                  <Text style={styles.likesSectionHeading}>
                    {likesSection === "likes"
                      ? likeDirection === "received"
                        ? "People interested in you"
                        : "People you’ve liked"
                      : likesSection === "matches"
                        ? "Your matches"
                        : "Recent visitors"}
                  </Text>
                  {likesSection === "likes" ? (
                    <View style={styles.likesDirectionTabs}>
                      {(
                        [
                          [
                            "received",
                            `Received${incomingLikes.length ? ` ${incomingLikes.length}` : ""}`,
                          ],
                          [
                            "sent",
                            `Sent${sentLikes.length ? ` ${sentLikes.length}` : ""}`,
                          ],
                        ] as const
                      ).map(([direction, label]) => (
                        <Pressable
                          key={direction}
                          accessibilityRole="tab"
                          accessibilityState={{
                            selected: likeDirection === direction,
                          }}
                          onPress={() => {
                            setLikeDirection(direction);
                            if (direction === "sent") void loadLikes();
                          }}
                          style={[
                            styles.likesDirectionButton,
                            likeDirection === direction &&
                              styles.likesDirectionButtonActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.likesDirectionText,
                              likeDirection === direction &&
                                styles.likesDirectionTextActive,
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
              {(
                likesSection === "visitors"
                  ? isLoadingVisitors && filteredProfileVisitors.length === 0
                  : isLoadingLikes && !likesFeed
              ) ||
              (likesSection === "likes" &&
                likeDirection === "received" &&
                isLoadingEntitlements &&
                !likesFeed) ? (
                <View style={styles.likesLoading}>
                  <VeyraLoader
                    size={30}
                    imageWidth={48}
                    imageHeight={48}
                    imageMarginBottom={8}
                    loaderShown={false}
                  />
                </View>
              ) : (
                <ScrollView
                  style={styles.likesScroll}
                  contentContainerStyle={styles.likesList}
                  showsVerticalScrollIndicator={false}
                >
                  {likesSection === "likes" &&
                  likeDirection === "received" &&
                  (likesFeed?.incomingAccess === false ||
                    (entitlements !== null &&
                      !hasFeature("likes.incoming"))) ? (
                    <SubscriptionUpgradePrompt
                      colors={profileColors}
                      title="See who liked you"
                      message="Plus unlocks your incoming Likes list. Your existing matches and messaging remain available."
                      onViewPlans={openSubscriptionPlans}
                    />
                  ) : likesSection === "likes" &&
                  likeDirection === "received" &&
                  incomingLikes.length > 0 ? (
                    <View style={styles.likeListRows}>
                      {incomingLikes.map((like) => (
                        <LikeListRow
                          key={like.id}
                          person={like.person}
                          status="received"
                          priority={like.priority}
                          dateLabel={formatLikeDate(like.createdAt)}
                          actions={[
                            {
                              label: "Pass",
                              accessibilityLabel: `Pass on ${like.person.name}`,
                              icon: X,
                              onPress: () =>
                                void decideReceivedLike("pass", like.person.id),
                              disabled: isRespondingToLike,
                            },
                            {
                              label: "Like back",
                              accessibilityLabel: `Like back ${like.person.name}`,
                              icon: HeartHandshake,
                              onPress: () =>
                                void decideReceivedLike("like", like.person.id),
                              disabled: isRespondingToLike,
                              primary: true,
                            },
                          ]}
                          onPress={() =>
                            setSelectedLikeProfile({
                              person: like.person,
                              canRespond: true,
                            })
                          }
                        />
                      ))}
                    </View>
                  ) : likesSection === "likes" &&
                    likeDirection === "sent" &&
                    likesFeed?.sent.length ? (
                    <View style={styles.likeListRows}>
                      {likesFeed.sent.map((like) => (
                        <LikeListRow
                          key={like.id}
                          person={like.person}
                          status={
                            like.status === "matched" ? "matched" : "sent"
                          }
                          dateLabel={formatLikeDate(like.createdAt)}
                          onPress={() =>
                            setSelectedLikeProfile({
                              person: like.person,
                              canRespond: false,
                            })
                          }
                        />
                      ))}
                    </View>
                  ) : likesSection === "matches" && orderedMatches.length ? (
                    <View style={styles.profileTilesGrid}>
                      {orderedMatches.map((match) => (
                        <View key={match.id} style={styles.profileTileColumn}>
                          <ProfileTile
                            person={match.person}
                            activityBadge={
                              matchActivity.unreadMatchIds.has(match.id)
                                ? "Unread"
                                : matchActivity.newMatchIds.has(match.id)
                                  ? "New"
                                  : undefined
                            }
                            detail={
                              matchActivity.unreadMatchIds.has(match.id)
                                ? "Unread messages"
                                : matchActivity.newMatchIds.has(match.id)
                                  ? "New connection"
                                  : isMatchInactive(match.lastActivityAt)
                                    ? "No activity in 30 days"
                                    : formatRelativeTime(
                                        match.lastActivityAt,
                                        "Active",
                                      )
                            }
                            actions={[
                              {
                                label: matchActivity.unreadMatchIds.has(
                                  match.id,
                                )
                                  ? `Read message from ${match.person.name}`
                                  : `Message ${match.person.name}`,
                                icon: MessageCircle,
                                onPress: () => {
                                  setPendingChatPersonId(match.person.id);
                                  setActiveTab("chats");
                                },
                                primary: true,
                              },
                            ]}
                            onPress={() =>
                              setSelectedLikeProfile({
                                person: match.person,
                                canRespond: false,
                              })
                            }
                          />
                        </View>
                      ))}
                    </View>
                  ) : likesSection === "visitors" &&
                    filteredProfileVisitors.length ? (
                    <View style={styles.profileTilesGrid}>
                      {filteredProfileVisitors.map((visitor) => {
                        const visitorLikedYou = incomingLikes.some(
                          (like) => like.person.id === visitor.person.id,
                        );
                        return (
                          <View
                            key={visitor.id}
                            style={styles.profileTileColumn}
                          >
                            <ProfileTile
                              person={visitor.person}
                              firstNameOnly
                              location={visitor.person.city}
                              compatibility={visitor.person.compatibilityScore}
                              detail={
                                visitorLikedYou
                                  ? `${getLikedYouPastText(visitor.person.gender)} · ${formatRelativeTime(visitor.viewedAt)}`
                                  : formatRelativeTime(visitor.viewedAt)
                              }
                              actions={
                                visitor.hasActiveMatch
                                  ? [
                                      {
                                        label: `Message ${visitor.person.name}`,
                                        icon: MessageCircle,
                                        onPress: () => {
                                          setPendingChatPersonId(
                                            visitor.person.id,
                                          );
                                          setActiveTab("chats");
                                        },
                                        primary: true,
                                      },
                                    ]
                                  : [
                                      {
                                        label: `Pass on ${visitor.person.name}`,
                                        icon: X,
                                        onPress: () =>
                                          void decideProfileVisitor(
                                            visitor.id,
                                            "pass",
                                          ),
                                        disabled: isRespondingToLike,
                                      },
                                      {
                                        label: `Like back ${visitor.person.name}`,
                                        icon: HeartHandshake,
                                        onPress: () =>
                                          void decideProfileVisitor(
                                            visitor.id,
                                            "like",
                                          ),
                                        disabled: isRespondingToLike,
                                        primary: true,
                                      },
                                    ]
                              }
                              onPress={() =>
                                setSelectedLikeProfile({
                                  person: visitor.person,
                                  canRespond: false,
                                })
                              }
                            />
                          </View>
                        );
                      })}
                    </View>
                  ) : likesSection === "visitors" ? (
                    likesError ? null : (
                      <EmptyState
                        symbol="◉"
                        title={
                          profileVisitors.length
                            ? "No visitors in this filter"
                            : "No profile visitors yet"
                        }
                        message={
                          profileVisitors.length
                            ? "Try another visitor filter."
                            : "When someone opens your profile, they’ll show up here."
                        }
                        onPress={() => setActiveTab("discover")}
                        buttonText="Meet someone"
                      />
                    )
                  ) : likesSection === "likes" &&
                    likeDirection === "received" &&
                    incomingLikes.length === 0 ? (
                    <EmptyState
                      symbol="♡"
                      title="No likes just yet"
                      message="When someone likes your profile, you can get to know them here."
                      onPress={() => setActiveTab("discover")}
                      buttonText="Meet someone"
                    />
                  ) : likesSection === "likes" &&
                    likeDirection === "sent" &&
                    !likesFeed?.sent.length ? (
                    <EmptyState
                      symbol="↑"
                      title="Your sent likes will appear here"
                      message="Like someone in Daily 5 or Explore to keep track of your interest."
                      onPress={() => setActiveTab("discover")}
                      buttonText="Meet someone"
                    />
                  ) : likesSection === "matches" && !orderedMatches.length ? (
                    <EmptyState
                      symbol="✦"
                      title="Your mutual matches will appear here"
                      message="When you and someone like each other, you’ll find your connection here."
                      onPress={() => setActiveTab("discover")}
                      buttonText="Meet someone"
                    />
                  ) : null}
                </ScrollView>
              )}
            </View>
          )}

          {activeTab === "video" && (
            <VideoDiscoveryScreen
              userId={userId}
              colors={profileColors}
              onCallActive={setIsVideoCallActive}
              onOpenMatchedChat={(matchedUserId) => {
                setPendingChatPersonId(matchedUserId);
                setActiveTab("chats");
              }}
            />
          )}

          {activeTab === "chats" && (
            <>
              <View
                style={[
                  styles.chatScreenContainer,
                  isChemistryOpen && styles.hiddenScreen,
                ]}
              >
                <ChatScreen
                  userId={userId}
                  colors={profileColors}
                  onUnreadCountChange={setUnreadChatCount}
                  onSessionExpired={onSessionExpired}
                  onCallActive={setIsVideoCallActive}
                  initialPersonId={pendingChatPersonId}
                  onInitialConversationOpened={() =>
                    setPendingChatPersonId(null)
                  }
                  onOpenChemistry={(matchId) => {
                    setPendingChemistryMatchId(matchId);
                    setIsChemistryOpen(true);
                  }}
                />
              </View>
              {isChemistryOpen ? (
                <ChemistryScreen
                  userId={userId}
                  localProfile={localProfile}
                  colors={profileColors}
                  initialMatchId={pendingChemistryMatchId}
                  onInitialMatchSelected={() =>
                    setPendingChemistryMatchId(null)
                  }
                  onClose={() => {
                    setIsChemistryOpen(false);
                    setPendingChemistryMatchId(null);
                  }}
                />
              ) : null}
            </>
          )}

          {activeTab === "profile" && (
            <ProfileScreen
              profile={localProfile}
              userId={userId}
              userEmail={userEmail}
              initialPanel={profilePanelToOpen}
              openSubscriptionPlansRequest={subscriptionPlansRequest}
              onReleaseUpdatesViewed={handleReleaseUpdatesViewed}
              onEditProfile={(step) => setEditingStep(step ?? "profile")}
              onSignOut={() => {
                void removePushNotificationRegistration(userId)
                  .then(onSignOut)
                  .catch((removeError: unknown) => {
                    setPushSetupMessage(
                      removeError instanceof Error
                        ? removeError.message
                        : "Could not remove this device's push registration.",
                    );
                  });
              }}
              onAccountDeleted={onAccountDeleted}
            />
          )}
        </View>

        {isNotificationInboxVisible ? (
          <View style={styles.notificationPage}>
            <View style={styles.notificationPageHeader}>
              <View style={styles.notificationHeaderTopline}>
                <View style={styles.notificationHeaderCopy}>
                  <Text style={styles.notificationModalTitle}>
                    Notifications
                  </Text>
                  <Text style={styles.notificationHeaderEyebrow}>
                    UPDATES, ALL IN ONE PLACE
                  </Text>
                </View>
                <View style={styles.notificationHeaderActions}>
                  {unreadNotificationCount > 0 ? (
                    <View style={styles.notificationUnreadPill}>
                      <Text style={styles.notificationUnreadPillText}>
                        {unreadNotificationCount} unread
                      </Text>
                    </View>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Refresh notifications"
                    disabled={isLoadingNotifications}
                    onPress={() =>
                      setNotificationRefreshKey((current) => current + 1)
                    }
                    style={styles.notificationCloseButton}
                  >
                    {isLoadingNotifications ? (
                      <VeyraLoader
                        size={8}
                        imageWidth={20}
                        imageHeight={20}
                        imageMarginBottom={0}
                        loaderShown={false}
                      />
                    ) : (
                      <RefreshCw color="#F2F1FF" size={16} />
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      selectedNotificationId
                        ? "Back to notifications"
                        : "Close notifications"
                    }
                    onPress={() => {
                      if (selectedNotificationId) {
                        setSelectedNotificationId(null);
                      } else {
                        setSelectedNotificationId(null);
                        setIsNotificationInboxVisible(false);
                      }
                    }}
                    style={styles.notificationCloseButton}
                  >
                    {selectedNotificationId ? (
                      <ChevronLeft color="#F2F1FF" size={18} />
                    ) : (
                      <X color="#F2F1FF" size={18} />
                    )}
                  </Pressable>
                </View>
              </View>
              {!selectedNotificationId ? (
                <View style={styles.notificationFilterBar}>
                  {(
                    [
                      ["all", "All"],
                      ["unread", "Unread"],
                      ["read", "Read"],
                    ] as const
                  ).map(([filter, label]) => {
                    const selected = notificationFilter === filter;
                    return (
                      <Pressable
                        key={filter}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => setNotificationFilter(filter)}
                        style={[
                          styles.notificationFilterChip,
                          selected && styles.notificationFilterChipSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.notificationFilterChipText,
                            selected &&
                              styles.notificationFilterChipTextSelected,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {unreadNotificationCount > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={isMarkingAllNotificationsRead}
                      onPress={() => void markAllNotificationsRead()}
                      style={styles.notificationMarkAllButton}
                    >
                      {isMarkingAllNotificationsRead ? (
                        <VeyraLoader
                          size="small"
                          imageWidth={20}
                          imageHeight={20}
                          imageMarginBottom={0}
                          loaderShown={false}
                        />
                      ) : (
                        <Text style={styles.notificationMarkAllText}>
                          Read all
                        </Text>
                      )}
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
            <ScrollView
              contentContainerStyle={styles.notificationList}
              keyboardShouldPersistTaps="handled"
            >
              {notificationError ? (
                <View style={styles.notificationNotice}>
                  <Text style={styles.notificationNoticeText}>
                    {notificationError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setNotificationRefreshKey((current) => current + 1)
                    }
                  >
                    <Text style={styles.notificationRetry}>Try again</Text>
                  </Pressable>
                </View>
              ) : null}
              {pushSetupMessage ? (
                <Text
                  accessibilityRole="alert"
                  style={styles.notificationPushNote}
                >
                  {pushSetupMessage}
                </Text>
              ) : null}
              {isLoadingNotifications ? (
                <View
                  accessibilityRole="progressbar"
                  style={styles.notificationEmptyState}
                >
                  <VeyraLoader
                    size={30}
                    imageWidth={48}
                    imageHeight={48}
                    imageMarginBottom={8}
                    loaderShown={false}
                  />
                  <Text style={styles.notificationEmptyCopy}>
                    Loading notifications…
                  </Text>
                </View>
              ) : selectedNotificationId ? (
                (() => {
                  const notification = memberNotifications.find(
                    (item) => item.id === selectedNotificationId,
                  );
                  if (!notification) return null;
                  return (
                    <View style={styles.notificationDetail}>
                      <View style={styles.notificationDetailTopline}>
                        <View style={styles.notificationSenderAvatar}>
                          <Bell color={ACCENT} size={19} />
                        </View>
                        <View style={styles.notificationDetailSender}>
                          <Text style={styles.notificationDetailFromLabel}>
                            FROM
                          </Text>
                          <Text style={styles.notificationDetailFrom}>
                            {notification.from_name}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.notificationReadState,
                            notification.read_at === null
                              ? styles.notificationUnreadState
                              : styles.notificationReadStateMuted,
                          ]}
                        >
                          <View
                            accessibilityLabel={
                              notification.read_at === null ? "Unread" : "Read"
                            }
                            style={[
                              styles.notificationStatusDot,
                              notification.read_at === null
                                ? styles.notificationUnreadDot
                                : styles.notificationReadDot,
                            ]}
                          />
                          <Text style={styles.notificationReadStateText}>
                            {notification.read_at === null ? "New" : "Read"}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.notificationDetailDivider} />
                      <Text style={styles.notificationDetailTitle}>
                        {notification.title}
                      </Text>
                      <Text style={styles.notificationDetailDate}>
                        {new Intl.DateTimeFormat("en-ZA", {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: "Africa/Johannesburg",
                        }).format(new Date(notification.created_at))}
                      </Text>
                      <Text style={styles.notificationDetailBody}>
                        {notification.body}
                      </Text>
                      {notification.link_url ? (
                        <Pressable
                          accessibilityRole="link"
                          accessibilityLabel={`Open link: ${notification.link_url}`}
                          onPress={() => {
                            const linkUrl = notification.link_url;
                            if (!linkUrl) return;
                            void openMemberNotificationLink(linkUrl).catch(
                              (openError: unknown) => {
                                setNotificationError(
                                  openError instanceof Error
                                    ? openError.message
                                    : "Could not open this notification link.",
                                );
                              },
                            );
                          }}
                          style={styles.notificationDetailLink}
                        >
                          <ExternalLink color={ACCENT} size={14} />
                          <Text style={styles.notificationDetailLinkText}>
                            Open link
                          </Text>
                          <ChevronRight color={ACCENT} size={16} />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })()
              ) : filteredNotifications.length ? (
                filteredNotifications.map((notification, index) => {
                  const group = notificationDateGroup(notification.created_at);
                  const previousGroup =
                    index > 0
                      ? notificationDateGroup(
                          filteredNotifications[index - 1].created_at,
                        )
                      : null;
                  return (
                    <Fragment key={notification.id}>
                      {group !== previousGroup ? (
                        <Text style={styles.notificationDateGroup}>
                          {group}
                        </Text>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${notification.read_at === null ? "Unread" : "Read"} notification: ${notification.title}`}
                        accessibilityHint="Opens the notification"
                        onPress={() =>
                          void openNotificationDetail(notification)
                        }
                        style={({ pressed }) => [
                          styles.notificationCard,
                          pressed && styles.notificationCardPressed,
                        ]}
                      >
                        <View style={styles.notificationCardIcon}>
                          <Bell color="#A25A78" size={19} />
                        </View>
                        <View style={styles.notificationCardContent}>
                          <View style={styles.notificationCardHeading}>
                            <Text
                              numberOfLines={2}
                              style={styles.notificationCardTitle}
                            >
                              {notification.title}
                            </Text>
                            {notification.read_at === null ? (
                              <View style={styles.notificationNewPill}>
                                <Text style={styles.notificationNewPillText}>
                                  New
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text
                            numberOfLines={2}
                            style={styles.notificationCardBody}
                          >
                            {notification.body}
                          </Text>
                          <Text style={styles.notificationCardDate}>
                            {notificationTimeLabel(notification.created_at)} ·{" "}
                            {notification.from_name}
                          </Text>
                        </View>
                      </Pressable>
                    </Fragment>
                  );
                })
              ) : !notificationError ? (
                <View style={styles.notificationEmptyState}>
                  <View style={styles.notificationEmptyIcon}>
                    <Bell color={ACCENT} size={22} />
                  </View>
                  <Text style={styles.notificationEmptyTitle}>
                    You’re all caught up
                  </Text>
                  <Text style={styles.notificationEmptyCopy}>
                    {notificationFilter === "unread"
                      ? "You have no unread notifications."
                      : notificationFilter === "read"
                        ? "Read notifications will appear here."
                        : "New updates from VEYRA Support will appear here."}
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        ) : null}

        {!isVideoCallActive && !isChemistryOpen ? (
          <View
            style={[
              styles.tabBar,
              (activeTab === "profile" || activeTab === "discover") && {
                backgroundColor: profileColors.tabBar,
                borderTopColor: profileColors.border,
              },
            ]}
          >
            <TabButton
              label="Discover"
              icon={Compass}
              active={activeTab === "discover"}
              activeColor={ACCENT}
              onPress={() => navigateToTab("discover")}
              themeColors={
                activeTab === "profile" || activeTab === "discover"
                  ? profileColors
                  : undefined
              }
            />
            <TabButton
              label="Video"
              icon={Video}
              active={activeTab === "video"}
              activeColor={ACCENT}
              onPress={() => navigateToTab("video")}
              themeColors={
                activeTab === "profile" || activeTab === "discover"
                  ? profileColors
                  : undefined
              }
            />
            <TabButton
              label="Likes"
              icon={Heart}
              active={activeTab === "likes"}
              activeColor={ACCENT}
              onPress={() => navigateToTab("likes")}
              count={incomingLikes.length}
              themeColors={
                activeTab === "profile" || activeTab === "discover"
                  ? profileColors
                  : undefined
              }
            />
            <TabButton
              label="Chats"
              icon={MessageCircle}
              active={activeTab === "chats"}
              activeColor={ACCENT}
              onPress={() => navigateToTab("chats")}
              count={unreadChatCount}
              themeColors={
                activeTab === "profile" || activeTab === "discover"
                  ? profileColors
                  : undefined
              }
            />
            <TabButton
              label="Profile"
              icon={UserRound}
              active={activeTab === "profile"}
              activeColor={ACCENT}
              onPress={() => navigateToTab("profile")}
              count={unseenReleaseCount}
              countLabel={
                unseenReleaseCount === 1
                  ? "new release"
                  : "new release updates"
              }
              themeColors={
                activeTab === "profile" || activeTab === "discover"
                  ? profileColors
                  : undefined
              }
            />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function LoadingScreen() {
  return (
    <SafeAreaView style={gateStyles.screen}>
      <View style={gateStyles.centered}>
        <VeyraLoader
          size={30}
          imageWidth={48}
          imageHeight={48}
          imageMarginBottom={8}
          loaderShown={false}
        />
      </View>
    </SafeAreaView>
  );
}

function StartupErrorScreen({
  title,
  message,
  onRetry,
  onSignOut,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <SafeAreaView style={gateStyles.screen}>
      <View style={gateStyles.centered}>
        <Text style={gateStyles.wordmark}>VEYRA</Text>
        <Text style={gateStyles.errorTitle}>{title}</Text>
        <Text style={gateStyles.errorMessage}>{message}</Text>
        <Pressable onPress={onRetry} style={gateStyles.retryButton}>
          <Text style={gateStyles.retryText}>Try again</Text>
        </Pressable>
        <Pressable onPress={onSignOut} style={gateStyles.signOutButton}>
          <Text style={gateStyles.signOutText}>Sign out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function ActionButton({
  accessibilityLabel,
  label,
  kind,
  icon: Icon,
  disabled = false,
  onPress,
}: {
  accessibilityLabel: string;
  label: string;
  kind: "pass" | "spark" | "like";
  icon?: LucideIcon;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        styles[`${kind}Button`],
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {Icon ? (
        <Icon color="#252642" size={25} strokeWidth={2.2} />
      ) : (
        <Text style={[styles.actionSymbol, styles[`${kind}Symbol`]]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function TabButton({
  label,
  icon: Icon,
  active,
  onPress,
  count,
  countLabel,
  activeColor,
  themeColors,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  onPress: () => void;
  count?: number;
  countLabel?: string;
  activeColor?: string;
  themeColors?: SystemColors;
}) {
  const iconColor = themeColors
    ? active
      ? (activeColor ?? ACCENT)
      : themeColors.textMuted
    : active
      ? (activeColor ?? ACCENT)
      : "#796D72";

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        count && countLabel ? `${label}, ${count} ${countLabel}` : label
      }
      onPress={onPress}
      style={styles.tab}
    >
      <View
        style={[styles.tabSymbolWrap, active && styles.tabSymbolWrapActive]}
      >
        <Icon color={iconColor} size={21} strokeWidth={active ? 2.25 : 1.8} />
        {!!count && (
          <View
            style={[
              styles.tabCount,
              {
                backgroundColor: iconColor,
              },
            ]}
          >
            <Text
              style={[
                styles.tabCountText,
                {
                  color: "#ffffff",
                },
              ]}
            >
              {count > 9 ? "9+" : count}
            </Text>
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[
          styles.tabLabel,
          active && styles.tabLabelActive,
          themeColors && {
            color: active ? (activeColor ?? ACCENT) : themeColors.textMuted,
          },
          active && activeColor ? { color: activeColor } : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function InfiniteMarquee({
  text,
  style,
}: {
  text: string;
  style: React.ComponentProps<typeof Text>["style"];
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const [viewportWidth, setViewportWidth] = useState(0);
  const [textWidth, setTextWidth] = useState(0);
  const gap = 24;

  useEffect(() => {
    translateX.stopAnimation();
    translateX.setValue(0);

    if (textWidth <= viewportWidth || textWidth === 0 || viewportWidth === 0) {
      return;
    }

    const distance = textWidth + gap;
    const animation = Animated.loop(
      Animated.timing(translateX, {
        toValue: -distance,
        duration: Math.max(4000, distance * 40),
        useNativeDriver: true,
      }),
    );
    animation.start();

    return () => animation.stop();
  }, [gap, text, textWidth, translateX, viewportWidth]);

  return (
    <View
      onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
      style={styles.marqueeViewport}
    >
      <Animated.View
        style={[styles.marqueeTrack, { transform: [{ translateX }] }]}
      >
        <Text
          numberOfLines={1}
          onLayout={(event) => setTextWidth(event.nativeEvent.layout.width)}
          style={[style, styles.marqueeText]}
        >
          {text}
        </Text>
        <View style={{ width: gap }} />
        <Text numberOfLines={1} style={[style, styles.marqueeText]}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

function PersonRow({
  person,
  detail,
  colors,
  identityVerified,
}: {
  person: Person;
  detail: string;
  colors: SystemColors;
  identityVerified: boolean;
}) {
  return (
    <View style={styles.personRow}>
      {person.image ? (
        <VeyraImage
          source={{ uri: person.image }}
          style={styles.personAvatar}
        />
      ) : (
        <View style={styles.personAvatar} />
      )}
      <View style={styles.personRowCopy}>
        <View style={styles.personRowNameLine}>
          <Text style={styles.personRowName}>
            {person.name}
            {person.age === null ? "" : `, ${person.age}`}
          </Text>
          {identityVerified ? (
            <IdentityVerifiedBadge colors={colors} compact />
          ) : null}
        </View>
        <Text style={styles.personRowDetail}>{detail}</Text>
      </View>
      <Text style={styles.personRowArrow}>›</Text>
    </View>
  );
}

function ProfileTile({
  person,
  detail,
  firstNameOnly = false,
  activityBadge,
  location,
  compatibility,
  actions = [],
  onPress,
}: {
  person: Person;
  detail: string;
  firstNameOnly?: boolean;
  activityBadge?: string;
  location?: string | null;
  compatibility?: number | null;
  actions?: {
    label: string;
    icon: LucideIcon;
    onPress: () => void;
    disabled?: boolean;
    primary?: boolean;
  }[];
  onPress: () => void;
}) {
  const content = (
    <View style={styles.profileTileContent}>
      {activityBadge ? (
        <View style={styles.matchActivityBadge}>
          <View style={styles.matchActivityDot} />
          <Text style={styles.matchActivityText}>{activityBadge}</Text>
        </View>
      ) : null}
      {isNewUser(person.accountCreatedAt) ? (
        <View
          style={[
            styles.profileTileNewBadge,
            activityBadge && styles.profileTileNewBadgeWithActivity,
          ]}
        >
          <Text style={styles.profileTileNewText}>New</Text>
        </View>
      ) : null}
      <View style={styles.profileTileBottom}>
        <View style={styles.profileTileNameLine}>
          <Text numberOfLines={1} style={styles.profileTileName}>
            {firstNameOnly ? getFirstName(person.name) : person.name}
            {person.age === null ? "" : `, ${person.age}`}
          </Text>
          {person.identityVerified ? (
            <BadgeCheck
              accessibilityLabel="Identity verified"
              color="#58B8F4"
              size={14}
            />
          ) : null}
        </View>
        {detail ? (
          <Text numberOfLines={1} style={styles.profileTileDetail}>
            {detail}
          </Text>
        ) : null}
        {location ? (
          <Text numberOfLines={1} style={styles.profileTileDetail}>
            {location}
          </Text>
        ) : null}
        {typeof compatibility === "number" ? (
          <Text numberOfLines={1} style={styles.profileTileCompatibility}>
            {compatibility}% compatible
          </Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={styles.profileTile}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View ${person.name}'s profile${isNewUser(person.accountCreatedAt) ? ", new user" : ""}`}
        onPress={onPress}
        style={styles.profileTilePressable}
      >
        {person.image ? (
          <VeyraImage
            source={{ uri: person.image }}
            resizeMode="cover"
            style={styles.profileTileImage}
            imageStyle={styles.profileTileImageBorder}
          >
            {content}
          </VeyraImage>
        ) : (
          <View
            style={[
              styles.profileTileImage,
              styles.profileTileImagePlaceholder,
            ]}
          >
            {content}
          </View>
        )}
      </Pressable>
      {actions.length ? (
        <View style={styles.profileTileActionOverlay}>
          {actions.map(
            ({ label, icon: Icon, onPress: onAction, disabled, primary }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                disabled={disabled}
                onPress={onAction}
                style={[
                  styles.profileTileActionButton,
                  primary && styles.profileTileActionButtonPrimary,
                  disabled && styles.disabled,
                ]}
              >
                <Icon
                  color={primary ? "#252642" : "#F2F1FF"}
                  fill={primary && Icon === Heart ? "#252642" : "transparent"}
                  size={18}
                  strokeWidth={2.2}
                />
              </Pressable>
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}

function LikeListRow({
  person,
  status,
  priority = false,
  dateLabel,
  actions = [],
  onPress,
}: {
  person: Person;
  status: "received" | "sent" | "matched";
  priority?: boolean;
  dateLabel: string;
  actions?: {
    label: string;
    accessibilityLabel: string;
    icon: LucideIcon;
    onPress: () => void;
    disabled?: boolean;
    primary?: boolean;
  }[];
  onPress: () => void;
}) {
  const locationDetail = [
    person.city,
    person.distanceKm === null ? null : `${person.distanceKm} km away`,
  ]
    .filter(Boolean)
    .join(" · ");
  const StatusIcon = priority
    ? Sparkles
    : status === "matched"
      ? HeartHandshake
      : Heart;
  const statusLabel =
    priority
      ? "Priority Like"
      : status === "received"
        ? "Liked you"
      : status === "matched"
        ? "It's a match"
        : "You liked";

  return (
    <View style={styles.likeListCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View ${person.name}'s profile, ${statusLabel}`}
        onPress={onPress}
        style={styles.likeListProfile}
      >
        <View style={styles.likeListHeader}>
          <View
            style={[
              styles.likeListStatus,
              status === "matched" && styles.likeListStatusMatched,
            ]}
          >
            <StatusIcon
              color={
                priority
                  ? "#F6D795"
                  : status === "matched"
                    ? "#8DE8B2"
                    : "#F2A5B6"
              }
              fill={
                priority || status === "matched"
                  ? "transparent"
                  : "#F2A5B6"
              }
              size={13}
              strokeWidth={2.2}
            />
            <Text
              style={[
                styles.likeListStatusText,
                status === "matched" && styles.likeListStatusTextMatched,
              ]}
            >
              {statusLabel}
            </Text>
          </View>
          <Text style={styles.likeListDate}>{dateLabel}</Text>
        </View>
        <View style={styles.likeListIdentity}>
          {person.image ? (
            <VeyraImage
              source={{ uri: person.image }}
              resizeMode="cover"
              style={styles.likeListAvatar}
              loaderSize={14}
              loaderImageSize={14}
            />
          ) : (
            <View
              style={[styles.likeListAvatar, styles.likeListAvatarPlaceholder]}
            >
              <UserRound color="#AAAAC4" size={22} />
            </View>
          )}
          <View style={styles.likeListCopy}>
            <View style={styles.likeListNameLine}>
              <Text numberOfLines={1} style={styles.likeListName}>
                {person.name}
                {person.age === null ? "" : `, ${person.age}`}
              </Text>
              {person.identityVerified ? (
                <BadgeCheck
                  accessibilityLabel="Identity verified"
                  color="#58B8F4"
                  size={15}
                />
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={styles.likeListMeta}
              ellipsizeMode="tail"
            >
              {locationDetail || "Open profile"}
            </Text>
          </View>
          <View style={styles.likeListChevron}>
            <ChevronRight color="#C4BCD0" size={17} />
          </View>
        </View>
      </Pressable>
      {actions.length ? (
        <View style={styles.likeListActions}>
          {actions.map(
            ({
              label,
              accessibilityLabel,
              icon: Icon,
              onPress: onAction,
              disabled,
              primary,
            }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                disabled={disabled}
                onPress={onAction}
                style={({ pressed }) => [
                  styles.likeListActionButton,
                  primary && styles.likeListActionButtonPrimary,
                  pressed && styles.likeListActionPressed,
                  disabled && styles.disabled,
                ]}
              >
                <Icon
                  color={primary ? "#252642" : "#F2F1FF"}
                  size={15}
                  strokeWidth={2.2}
                />
                <Text
                  style={[
                    styles.likeListActionText,
                    primary && styles.likeListActionTextPrimary,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}

function EmptyState({
  symbol,
  title,
  message,
  buttonText,
  onPress,
}: {
  symbol: string;
  title: string;
  message: string;
  buttonText: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <Text style={styles.emptySymbol}>{symbol}</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      <Pressable onPress={onPress} style={styles.emptyButton}>
        <Text style={styles.emptyButtonText}>{buttonText}</Text>
      </Pressable>
    </View>
  );
}

function getAlignmentLabel(score: number): string {
  if (score >= 90) return "Excellent alignment";
  if (score >= 75) return "Very strong alignment";
  if (score >= 60) return "Good alignment";
  return "Some alignment";
}

function formatLikeDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function isNewUser(createdAt?: string): boolean {
  if (!createdAt) return false;
  const accountCreated = Date.parse(createdAt);
  if (Number.isNaN(accountCreated)) return false;
  const hoursSinceCreation = (Date.now() - accountCreated) / (1000 * 60 * 60);
  return hoursSinceCreation >= 0 && hoursSinceCreation <= 24;
}

function getFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

function getLikedYouPastText(gender?: string | null): string {
  const normalizedGender = gender?.trim().toLowerCase();
  if (normalizedGender === "man") return "He liked you";
  if (normalizedGender === "woman") return "She liked you";
  return "They liked you";
}

function getLikesYouText(gender?: string | null): string {
  const normalizedGender = gender?.trim().toLowerCase();
  if (normalizedGender === "man") return "He likes you";
  if (normalizedGender === "woman") return "She likes you";
  return "They like you";
}

function isNewVisitor(firstViewedAt: string): boolean {
  const firstViewed = Date.parse(firstViewedAt);
  const hoursSinceFirstVisit = (Date.now() - firstViewed) / (1000 * 60 * 60);
  return (
    !Number.isNaN(firstViewed) &&
    hoursSinceFirstVisit >= 0 &&
    hoursSinceFirstVisit <= 24
  );
}

function isRecentVisitor(viewedAt: string): boolean {
  const lastViewed = Date.parse(viewedAt);
  const hoursSinceLastVisit = (Date.now() - lastViewed) / (1000 * 60 * 60);
  return (
    !Number.isNaN(lastViewed) &&
    hoursSinceLastVisit >= 0 &&
    hoursSinceLastVisit <= 24
  );
}

function isMatchInactive(lastActivityAt: string): boolean {
  const lastActivity = Date.parse(lastActivityAt);
  return (
    Number.isFinite(lastActivity) &&
    Date.now() - lastActivity >= 30 * 24 * 60 * 60 * 1000
  );
}

function formatRelativeTime(value: string, subject = "Viewed"): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return `${subject} recently`;
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return `${subject} just now`;
  if (minutes < 60) {
    return `${subject} ${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${subject} ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  const days = Math.floor(hours / 24);
  return `${subject} ${days} ${days === 1 ? "day" : "days"} ago`;
}

function createStyles(colors: SystemColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: "#20213A",
    },
    app: {
      flex: 1,
      paddingHorizontal: 20,
    },
    chatScreenContainer: {
      flex: 1,
    },
    hiddenScreen: {
      display: "none",
    },
    header: {
      height: 58,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    headerActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    notificationButton: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      borderWidth: 1,
      borderColor: "#454665",
      backgroundColor: "#2B2C49",
    },
    notificationUnreadBadge: {
      position: "absolute",
      top: -4,
      right: -5,
      minWidth: 17,
      height: 17,
      paddingHorizontal: 4,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: "#2B2C49",
      backgroundColor: ACCENT,
    },
    notificationUnreadBadgeText: {
      color: "#FFFFFF",
      fontSize: 9,
      fontWeight: "700",
      lineHeight: 11,
    },
    headerButtonPressed: {
      opacity: 0.72,
    },
    logoImage: {
      width: 100,
      height: 56,
    },
    discoveryWordmark: {
      fontSize: 17,
      fontWeight: "800",
      letterSpacing: 3.2,
    },
    notificationPage: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 61,
      left: 0,
      flex: 1,
      backgroundColor: "#20213A",
    },
    notificationPageHeader: {
      minHeight: 112,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 10,
      gap: 10,
      backgroundColor: "#2B2C49",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "#454665",
    },
    notificationHeaderTopline: {
      minHeight: 38,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    notificationHeaderCopy: {
      flex: 1,
    },
    notificationHeaderEyebrow: {
      color: "#B7A9F2",
      fontSize: 9,
      fontWeight: "600",
      letterSpacing: 0.6,
      marginTop: 4,
    },
    notificationModalTitle: {
      color: "#F2F1FF",
      fontSize: 19,
      fontWeight: "700",
    },
    notificationHeaderActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    notificationCloseButton: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
    },
    notificationFilterBar: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    notificationMarkAllButton: {
      minHeight: 32,
      marginLeft: "auto",
      paddingHorizontal: 8,
      alignItems: "center",
      justifyContent: "center",
    },
    notificationMarkAllText: {
      color: "#B7A9F2",
      fontSize: 11,
      fontWeight: "700",
    },
    notificationFilterChip: {
      minHeight: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      backgroundColor: "#454665",
      paddingHorizontal: 13,
    },
    notificationFilterChipSelected: {
      backgroundColor: "#CDD3FF",
    },
    notificationFilterChipText: {
      color: "#F2F1FF",
      fontSize: 11,
      fontWeight: "500",
    },
    notificationFilterChipTextSelected: {
      color: "#252642",
      fontWeight: "700",
    },
    notificationEmptyState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    notificationList: {
      flexGrow: 1,
      paddingHorizontal: 14,
      paddingTop: 12,
      paddingBottom: 28,
    },
    notificationDateGroup: {
      color: "#B8B9D2",
      fontSize: 11,
      fontWeight: "700",
      marginTop: 5,
      marginBottom: 3,
    },
    notificationUnreadPill: {
      flexDirection: "row",
      alignItems: "center",
      borderRadius: 16,
      backgroundColor: "#1E3A2C",
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    notificationUnreadPillText: {
      color: "#86D7A7",
      fontSize: 9,
      fontWeight: "700",
    },
    notificationNotice: {
      borderRadius: 12,
      backgroundColor: "#363753",
      padding: 14,
    },
    notificationNoticeText: {
      color: "#F2F1FF",
      fontSize: 12,
      lineHeight: 18,
    },
    notificationRetry: {
      color: ACCENT,
      fontSize: 12,
      fontWeight: "700",
      marginTop: 8,
    },
    notificationPushNote: {
      color: "#B8B9D2",
      fontSize: 11,
      lineHeight: 17,
      paddingHorizontal: 2,
    },
    notificationCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 11,
      paddingVertical: 16,
    },
    notificationCardPressed: {
      opacity: 0.72,
    },
    notificationCardIcon: {
      width: 46,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: "#3B3C5C",
    },
    notificationCardContent: {
      flex: 1,
      minWidth: 0,
    },
    notificationCardHeading: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 8,
    },
    notificationCardTitle: {
      flex: 1,
      color: "#F2F1FF",
      fontSize: 14,
      fontWeight: "700",
      lineHeight: 19,
    },
    notificationNewPill: {
      borderRadius: 12,
      backgroundColor: "#D9F0E2",
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    notificationNewPillText: {
      color: "#257449",
      fontSize: 10,
      fontWeight: "700",
    },
    notificationStatusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    notificationUnreadDot: {
      backgroundColor: "#43866A",
    },
    notificationReadDot: {
      backgroundColor: "#B8B9D2",
    },
    notificationDetail: {
      flex: 1,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: "#454665",
      backgroundColor: "#2B2C49",
      padding: 20,
    },
    notificationDetailTopline: {
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
    },
    notificationSenderAvatar: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: "#3B3C5C",
    },
    notificationDetailSender: {
      flex: 1,
      gap: 3,
    },
    notificationDetailFromLabel: {
      color: "#B8B9D2",
      fontSize: 8,
      fontWeight: "800",
      letterSpacing: 1.3,
    },
    notificationDetailFrom: {
      color: "#F2F1FF",
      fontSize: 12,
      fontWeight: "700",
    },
    notificationReadState: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      borderRadius: 12,
      paddingHorizontal: 8,
      paddingVertical: 5,
    },
    notificationUnreadState: {
      backgroundColor: "#D9F0E2",
    },
    notificationReadStateMuted: {
      backgroundColor: "#363753",
    },
    notificationReadStateText: {
      color: "#B8B9D2",
      fontSize: 9,
      fontWeight: "700",
    },
    notificationDetailDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: "#454665",
      marginTop: 18,
      marginBottom: 18,
    },
    notificationDetailTitle: {
      color: "#F2F1FF",
      fontSize: 21,
      fontWeight: "700",
      lineHeight: 28,
      letterSpacing: -0.3,
    },
    notificationDetailDate: {
      color: "#B8B9D2",
      fontSize: 11,
      marginTop: 7,
    },
    notificationDetailBody: {
      color: "#B8B9D2",
      fontSize: 14,
      lineHeight: 24,
      marginTop: 22,
    },
    notificationDetailLink: {
      minHeight: 46,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      borderRadius: 13,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: "#B7A9F2",
      backgroundColor: "#2B2C49",
      marginTop: 24,
      paddingHorizontal: 13,
    },
    notificationDetailLinkText: {
      flex: 1,
      color: "#B7A9F2",
      fontSize: 12,
      fontWeight: "700",
    },
    notificationCardBody: {
      color: "#B8B9D2",
      fontSize: 11,
      lineHeight: 17,
      marginTop: 5,
    },
    notificationCardDate: {
      color: "#8E91B0",
      fontSize: 9,
      marginTop: 5,
    },
    notificationEmptyIcon: {
      width: 54,
      height: 54,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 27,
      backgroundColor: "#3B3C5C",
    },
    notificationEmptyTitle: {
      color: "#F2F1FF",
      fontSize: 15,
      fontWeight: "700",
      marginTop: 14,
    },
    notificationEmptyCopy: {
      color: "#B8B9D2",
      fontSize: 12,
      lineHeight: 18,
      textAlign: "center",
      marginTop: 6,
    },
    content: {
      flex: 1,
      minHeight: 0,
    },
    discoverScreen: {
      flex: 1,
      minHeight: 0,
    },
    discoveryIntro: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    discoveryIntroCopy: {
      flex: 1,
    },
    discoveryEyebrow: {
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.8,
      marginBottom: 4,
    },
    discoveryModes: {
      flexDirection: "row",
      padding: 3,
      marginBottom: 4,
      borderRadius: 18,
    },
    discoveryModeButton: {
      flex: 1,
      minHeight: 38,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      borderRadius: 15,
    },
    discoveryModeButtonLocked: {
      opacity: 0.72,
    },
    discoveryModeText: {
      fontSize: 11,
      fontWeight: "700",
    },
    discoveryModeLockedHint: {
      marginBottom: 8,
      fontSize: 11,
      lineHeight: 16,
      textAlign: "center",
    },
    sectionHeading: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    dailyMeta: {
      alignItems: "flex-end",
      gap: 5,
    },
    eyebrow: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 5,
    },
    discoveryHeading: {
      fontSize: 25,
      fontWeight: "700",
      letterSpacing: -0.55,
    },
    discoverySectionTitle: {
      fontSize: 12,
      fontWeight: "500",
      letterSpacing: 0.1,
    },
    heading: {
      color: "#F2F1FF",
      fontSize: 25,
      fontWeight: "700",
      letterSpacing: -0.5,
    },
    dailyCount: {
      borderRadius: 14,
      paddingHorizontal: 11,
      paddingVertical: 7,
      backgroundColor: "#363753",
    },
    dailyCountText: {
      color: "#CDD3FF",
      fontSize: 10,
      fontWeight: "600",
    },
    countdownText: {
      color: "#B8B9D2",
      fontSize: 9,
      fontWeight: "600",
    },
    exploreInvitation: {
      width: "100%",
      alignItems: "center",
      paddingTop: 20,
      marginTop: 26,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#454665",
    },
    exploreInvitationTitle: {
      color: "#F2F1FF",
      fontSize: 14,
      fontWeight: "700",
      textAlign: "center",
    },
    discoveryMessage: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    dailyRefreshNotice: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginTop: 10,
      borderRadius: 12,
      backgroundColor: "#363753",
    },
    dailyRefreshText: {
      color: "#CDD3FF",
      fontSize: 11,
      fontWeight: "600",
    },
    dailyRefreshError: {
      flex: 1,
      color: "#F0A7A3",
      fontSize: 10,
      lineHeight: 15,
    },
    dailyRefreshButton: {
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    dailyRefreshButtonText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "700",
    },
    errorMessage: {
      color: "#F0A7A3",
      fontSize: 12,
      lineHeight: 18,
      textAlign: "center",
      marginBottom: 10,
    },
    profileCard: {
      flex: 1,
      minHeight: 300,
      borderRadius: 25,
      backgroundColor: "#363753",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.28,
      shadowRadius: 18,
      elevation: 8,
    },
    swipeFeedbackBadge: {
      position: "absolute",
      top: 24,
      minWidth: 86,
      minHeight: 72,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderRadius: 16,
      backgroundColor: "rgba(33, 27, 30, 0.82)",
      zIndex: 5,
    },
    superLikeBurst: {
      position: "absolute",
      top: "38%",
      left: 0,
      right: 0,
      alignItems: "center",
      zIndex: 8,
    },
    superLikeBurstIcon: {
      width: 82,
      height: 82,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(233, 139, 120, 0.65)",
      borderRadius: 41,
      backgroundColor: "rgba(33, 27, 30, 0.92)",
    },
    superLikeBurstLabel: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "800",
      letterSpacing: 1.8,
      marginTop: 10,
      textShadowColor: ACCENT,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 8,
    },
    swipeLikeBadge: {
      left: 22,
      borderColor: ACCENT,
    },
    swipePassBadge: {
      right: 22,
      borderColor: "#FFFFFF",
    },
    likedBackBadge: {
      position: "absolute",
      top: 76,
      left: 18,
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: ACCENT,
      borderRadius: 18,
      backgroundColor: "rgba(33, 27, 30, 0.9)",
      zIndex: 6,
    },
    likedBackBadgeIcon: {
      color: ACCENT,
      fontSize: 14,
      fontWeight: "800",
    },
    likedBackBadgeText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.8,
    },
    likedBackNotice: {
      minHeight: 34,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    likedBackNoticeText: {
      color: "#B8B9D2",
      fontSize: 11,
      fontWeight: "600",
      textAlign: "center",
    },
    swipeFeedbackIcon: {
      color: ACCENT,
      fontSize: 28,
      lineHeight: 31,
      fontWeight: "800",
    },
    swipePassIcon: {
      color: "#FFFFFF",
    },
    swipeFeedbackLabel: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.2,
    },
    profileImage: {
      flex: 1,
      justifyContent: "space-between",
      overflow: "hidden",
      borderRadius: 25,
      backgroundColor: "#454665",
    },
    profileImageCorners: {
      borderRadius: 25,
    },
    photoPlaceholder: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#454665",
    },
    photoPlaceholderMark: {
      color: "#B7A9F2",
      fontSize: 64,
      fontWeight: "300",
      letterSpacing: 4,
    },
    photoPlaceholderLabel: {
      color: "#B8B9D2",
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 2,
    },
    photoLoadingIndicator: {
      marginBottom: 10,
    },
    imageShade: {
      ...StyleSheet.absoluteFill,
      backgroundColor: "rgba(20, 13, 16, 0.12)",
    },
    cardTopRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 6,
    },
    cardTopContent: {
      gap: 9,
      paddingHorizontal: 12,
      paddingTop: 14,
    },
    cardTopActions: {
      maxWidth: "58%",
      flexShrink: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    intentBadge: {
      flex: 1,
      minWidth: 0,
      minHeight: 30,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 10,
      borderRadius: 15,
      backgroundColor: "rgba(28, 22, 24, 0.68)",
    },
    intentText: {
      color: "#F2F1FF",
      fontSize: 8,
      fontWeight: "700",
      letterSpacing: 1,
    },
    distanceBadge: {
      flexShrink: 1,
      maxWidth: 110,
      minHeight: 30,
      justifyContent: "center",
      paddingHorizontal: 10,
      borderRadius: 15,
      backgroundColor: "rgba(28, 22, 24, 0.68)",
    },
    distanceText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "600",
      flexShrink: 1,
    },
    marqueeViewport: {
      width: "100%",
      overflow: "hidden",
    },
    marqueeTrack: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
    },
    marqueeText: {
      flexShrink: 0,
    },
    safetyMenuButton: {
      flexShrink: 0,
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 16,
    },
    profileInfo: {
      gap: 12,
      paddingHorizontal: 17,
      paddingVertical: 15,
      borderTopWidth: 1,
      borderTopColor: "rgba(255, 248, 244, 0.14)",
      backgroundColor: "rgba(20, 13, 16, 0.76)",
    },
    cardMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    cardSharedContent: {
      flex: 1,
      minWidth: 0,
    },
    cardDetailEyebrow: {
      color: "#D8C6CC",
      fontSize: 8,
      fontWeight: "800",
      letterSpacing: 1.4,
    },
    moreSharedInterests: {
      alignSelf: "center",
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "700",
      marginBottom: 3,
    },
    viewDetailsButton: {
      alignSelf: "flex-start",
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 13,
      borderWidth: 1,
      borderColor: "rgba(183, 169, 242, 0.8)",
      borderRadius: 20,
      backgroundColor: "rgba(28, 22, 24, 0.78)",
    },
    viewDetailsText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "700",
    },
    compatibilityPill: {
      alignSelf: "flex-start",
      maxWidth: "58%",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 16,
      backgroundColor: "rgba(255, 248, 244, 0.16)",
    },
    compatibilityScore: {
      color: "#DFF2E6",
      fontSize: 16,
      fontWeight: "800",
    },
    compatibilityTitle: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "700",
    },
    compatibilitySubtitle: {
      color: "#C9DCCF",
      fontSize: 9,
      marginTop: 2,
    },
    compatibilityUnavailable: {
      color: "#B8B9D2",
      fontSize: 10,
      marginTop: 8,
    },
    compatibilityArrow: {
      color: "#F2F1FF",
      fontSize: 20,
    },
    nameLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minWidth: 0,
    },
    onlinePresence: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 4,
      minHeight: 23,
      borderWidth: 1,
      borderRadius: 999,
    },
    onlinePresenceDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    onlinePresenceText: {
      fontSize: 9,
      lineHeight: 12,
      fontWeight: "700",
    },
    nameText: {
      color: ACCENT,
      flexShrink: 1,
      minWidth: 0,
      fontSize: 26,
      fontWeight: "700",
      letterSpacing: -0.35,
    },
    occupationText: {
      color: "#CDD3FF",
      fontSize: 13,
      fontWeight: "600",
      marginTop: 2,
    },
    bioText: {
      color: "#F4EBE8",
      fontSize: 13,
      lineHeight: 19,
      marginTop: 12,
      maxWidth: 290,
    },
    interestRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      marginTop: 6,
    },
    interestPill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      marginRight: 6,
      marginBottom: 3,
      borderRadius: 13,
      backgroundColor: "rgba(255, 248, 244, 0.16)",
    },
    interestText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "600",
    },
    photoCount: {
      position: "absolute",
      top: 24,
      alignSelf: "center",
      flexDirection: "row",
    },
    photoDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      marginHorizontal: 3,
      backgroundColor: "rgba(255, 248, 244, 0.52)",
    },
    photoDotActive: {
      width: 16,
      backgroundColor: "#F2F1FF",
    },
    actionsArea: {
      alignItems: "center",
      paddingTop: 12,
      paddingBottom: 10,
    },
    feedback: {
      height: 15,
      color: "#978A8E",
      fontSize: 8,
      fontWeight: "700",
      letterSpacing: 1.6,
    },
    actionRow: {
      width: 236,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 8,
    },
    dailyFiveReplaceButton: {
      minHeight: 34,
      justifyContent: "center",
      paddingHorizontal: 13,
      marginTop: 9,
      borderWidth: 1,
      borderColor: "rgba(255, 248, 244, 0.18)",
      borderRadius: 18,
      backgroundColor: "rgba(255, 248, 244, 0.06)",
    },
    dailyFiveReplaceText: {
      color: "#F2F1FF",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 0.2,
    },
    priorityLikeButton: {
      minHeight: 34,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 13,
      marginTop: 8,
      borderWidth: 1,
      borderColor: "#8C7044",
      borderRadius: 18,
      backgroundColor: "rgba(246, 215, 149, 0.12)",
    },
    priorityLikeText: {
      color: "#F6D795",
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.35,
    },
    actionButton: {
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 40,
    },
    passButton: {
      width: 54,
      height: 54,
      borderWidth: 1,
      borderColor: "#4B3C41",
      backgroundColor: "#241D20",
    },
    sparkButton: {
      width: 46,
      height: 46,
      borderWidth: 1,
      borderColor: "#60433E",
      backgroundColor: "#2B2021",
    },
    likeButton: {
      width: 62,
      height: 62,
      backgroundColor: ACCENT,
      shadowColor: ACCENT,
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.24,
      shadowRadius: 9,
      elevation: 5,
    },
    pressed: {
      opacity: 0.72,
      transform: [{ scale: 0.94 }],
    },
    disabled: {
      opacity: 0.55,
    },
    safetyModalBackdrop: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
      backgroundColor: "rgba(0, 0, 0, 0.62)",
    },
    compatibilityBackdrop: {
      flex: 1,
      justifyContent: "flex-end",
      paddingHorizontal: 12,
      paddingBottom: 12,
      backgroundColor: "rgba(0, 0, 0, 0.68)",
    },
    profileDetailsBackdrop: {
      flex: 1,
      alignItems: "center",
      justifyContent: "flex-end",
      backgroundColor: "rgba(0, 0, 0, 0.68)",
    },
    safetyModal: {
      width: "100%",
      maxWidth: 420,
      maxHeight: "90%",
      padding: 24,
      borderWidth: 1,
      borderColor: "#493A3F",
      borderRadius: 26,
      backgroundColor: "#2B2C49",
      elevation: 12,
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.22,
      shadowRadius: 24,
    },
    safetyModalHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    safetyModalIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: "#383953",
    },
    safetyModalHeaderCopy: {
      flex: 1,
      gap: 4,
    },
    safetyModalEyebrow: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1.1,
    },
    safetyModalClose: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      backgroundColor: "#383953",
    },
    safetyModalTitle: {
      color: "#F2F1FF",
      fontSize: 18,
      fontWeight: "700",
    },
    safetyModalCopy: {
      color: MUTED,
      fontSize: 12,
      lineHeight: 18,
      marginTop: 8,
      marginBottom: 14,
    },
    safetyOption: {
      paddingVertical: 13,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#493A3F",
    },
    safetyOptionTitle: {
      color: "#F2F1FF",
      fontSize: 14,
      fontWeight: "700",
    },
    safetyOptionCopy: {
      color: MUTED,
      fontSize: 11,
      marginTop: 4,
    },
    safetyReasonList: {
      maxHeight: 240,
      marginBottom: 8,
    },
    safetyReasonOption: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#493A3F",
    },
    safetyReasonIndicator: {
      width: 18,
      color: ACCENT,
      fontSize: 14,
      textAlign: "center",
    },
    safetyNotice: {
      marginBottom: 8,
      color: "#B9E4C1",
      fontSize: 11,
      lineHeight: 16,
      textAlign: "center",
    },
    safetyConfirmButton: {
      alignItems: "center",
      paddingVertical: 13,
      borderRadius: 18,
      backgroundColor: ACCENT,
    },
    safetyConfirmText: {
      color: "#252642",
      fontSize: 13,
      fontWeight: "700",
    },
    safetyCancelButton: {
      alignItems: "center",
      paddingVertical: 12,
      marginTop: 5,
    },
    safetyCancelText: {
      color: "#CDD3FF",
      fontSize: 12,
      fontWeight: "600",
    },
    compatibilityModal: {
      width: "100%",
      maxWidth: 460,
      maxHeight: "86%",
      alignSelf: "center",
      padding: 22,
      borderWidth: 1,
      borderColor: "#493A3F",
      borderRadius: 26,
      backgroundColor: "#2B2C49",
      elevation: 14,
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.24,
      shadowRadius: 26,
    },
    compatibilityHeader: {
      minHeight: 34,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    compatibilityClose: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 17,
      backgroundColor: "#383953",
    },
    profileDetailsSheet: {
      width: "100%",
      maxWidth: 540,
      height: "94%",
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "#454665",
      borderBottomWidth: 0,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      backgroundColor: "#2B2C49",
    },
    profileDetailsTopBar: {
      height: 54,
      alignItems: "center",
      justifyContent: "flex-end",
      paddingBottom: 8,
    },
    profileDetailsHandle: {
      position: "absolute",
      top: 8,
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: "#64668A",
    },
    profileDetailsTopTitle: {
      color: "#B8B9D2",
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1.8,
    },
    profileDetailsClose: {
      position: "absolute",
      top: 14,
      right: 18,
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(255, 248, 244, 0.18)",
      borderRadius: 17,
      backgroundColor: "#34282D",
    },
    profileDetailsHeroCopy: {
      padding: 15,
      marginTop: 12,
      borderWidth: 1,
      borderColor: "rgba(255, 248, 244, 0.18)",
      borderRadius: 20,
      backgroundColor: "rgba(20, 13, 16, 0.76)",
    },
    profileDetailsEyebrow: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1.6,
      marginBottom: 5,
    },
    profileDetailsNameRow: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 8,
    },
    profileDetailsName: {
      color: "#F2F1FF",
      fontSize: 27,
      fontWeight: "800",
      letterSpacing: -0.7,
      flexShrink: 1,
    },
    profileDetailsLocation: {
      color: "#B8B9D2",
      fontSize: 12,
      fontWeight: "500",
      marginTop: 7,
    },
    profileDetailsPhotoPlaceholder: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#363753",
    },
    profileDetailsPlaceholderMark: {
      color: "#B7A9F2",
      fontSize: 72,
      fontWeight: "300",
      letterSpacing: 5,
    },
    profileDetailsPlaceholderLabel: {
      color: "#B8B9D2",
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.8,
    },
    profileDetailsBody: {
      paddingHorizontal: 2,
      paddingTop: 2,
      paddingBottom: 22,
    },
    likeProfileContent: {
      paddingHorizontal: 18,
      paddingBottom: 24,
    },
    likeProfileLabel: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.5,
      marginBottom: 2,
    },
    likeProfileCompatibility: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 15,
      marginTop: 18,
      borderWidth: 1,
      borderColor: "#60433E",
      borderRadius: 18,
      backgroundColor: "#302327",
    },
    likeProfileCompatibilityScore: {
      color: "#F2F1FF",
      fontSize: 16,
      fontWeight: "800",
      marginTop: 3,
    },
    profileDetailsSection: {
      padding: 15,
      marginTop: 12,
      gap: 8,
      borderWidth: 1,
      borderColor: "#3E3036",
      borderRadius: 18,
      backgroundColor: "#292126",
    },
    profileDetailsOccupation: {
      color: "#F2F1FF",
      fontSize: 15,
      fontWeight: "600",
    },
    profileDetailsBio: {
      color: "#E3D8D8",
      fontSize: 13,
      lineHeight: 20,
    },
    profileDetailsChips: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    profileDetailsChip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderWidth: 1,
      borderColor: "#454665",
      borderRadius: 16,
      backgroundColor: "#30262A",
    },
    profileDetailsChipText: {
      color: "#F1E5E1",
      fontSize: 11,
      fontWeight: "600",
    },
    profileDetailsCompatibilityCopy: {
      flex: 1,
    },
    profileDetailsCompatibilityLabel: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1.3,
    },
    profileDetailsCompatibilityArrow: {
      color: "#F2F1FF",
      fontSize: 25,
      marginLeft: 10,
    },
    profileDetailsFooter: {
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 20,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#493A3F",
      backgroundColor: "#2B2C49",
    },
    profileDetailsDoneButton: {
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 24,
      backgroundColor: ACCENT,
    },
    profileDetailsDoneText: {
      color: "#252642",
      fontSize: 14,
      fontWeight: "800",
    },
    receivedLikeActions: {
      flexDirection: "row",
      gap: 10,
      marginTop: 14,
    },
    receivedLikePass: {
      flex: 1,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#454665",
      borderRadius: 22,
    },
    receivedLikePassText: {
      color: "#CDD3FF",
      fontSize: 13,
      fontWeight: "700",
    },
    receivedLikeBack: {
      flex: 1,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 22,
      backgroundColor: ACCENT,
    },
    receivedLikeBackText: {
      color: "#252642",
      fontSize: 13,
      fontWeight: "700",
    },
    compatibilityModalEyebrow: {
      color: ACCENT,
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.8,
    },
    compatibilityModalTitle: {
      color: "#F2F1FF",
      fontSize: 21,
      fontWeight: "700",
      marginTop: 5,
    },
    compatibilitySummary: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 10,
      marginTop: 15,
    },
    compatibilitySummaryScore: {
      color: "#DFF2E6",
      fontSize: 34,
      fontWeight: "800",
    },
    compatibilitySummaryLabel: {
      color: "#C9DCCF",
      fontSize: 12,
      fontWeight: "600",
    },
    compatibilityDisclaimer: {
      color: MUTED,
      fontSize: 11,
      lineHeight: 16,
      marginTop: 2,
    },
    compatibilityConfidence: {
      color: "#D6C8CE",
      fontSize: 10,
      lineHeight: 15,
      marginTop: 8,
    },
    compatibilityDimensions: {
      flexGrow: 0,
      marginTop: 13,
    },
    compatibilityDimensionsContent: {
      paddingBottom: 2,
    },
    compatibilityDimension: {
      paddingVertical: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#493A3F",
    },
    compatibilityDimensionCopy: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 8,
    },
    compatibilityDimensionName: {
      color: "#F2F1FF",
      fontSize: 12,
      fontWeight: "600",
    },
    compatibilityDimensionWeight: {
      color: MUTED,
      fontSize: 10,
    },
    compatibilityDimensionScore: {
      color: "#D6C8CE",
      fontSize: 10,
      marginTop: 4,
    },
    actionSymbol: {
      fontWeight: "500",
      textAlign: "center",
    },
    passSymbol: {
      color: "#D5B8B1",
      fontSize: 31,
      lineHeight: 34,
    },
    sparkSymbol: {
      color: ACCENT,
      fontSize: 20,
    },
    likeSymbol: {
      color: "#252642",
      fontSize: 25,
      marginTop: 2,
    },
    tabBar: {
      height: 68,
      flexDirection: "row",
      justifyContent: "space-around",
      alignItems: "center",
      paddingHorizontal: 6,
      paddingBottom: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#342B2F",
    },
    tab: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      minHeight: 52,
    },
    tabSymbolWrap: {
      height: 30,
      minWidth: 42,
      borderRadius: 15,
      alignItems: "center",
      justifyContent: "center",
    },
    tabSymbolWrapActive: {
      backgroundColor: "rgba(221, 168, 184, 0.13)",
    },
    tabLabel: {
      maxWidth: "100%",
      color: "#83777B",
      fontSize: 9,
      fontWeight: "500",
      marginTop: 2,
      textAlign: "center",
    },
    tabLabelActive: {
      color: ACCENT,
      fontWeight: "700",
    },
    tabCount: {
      position: "absolute",
      top: 1,
      right: 4,
      minWidth: 14,
      height: 14,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
      backgroundColor: ACCENT,
    },
    tabCountText: {
      color: "#252642",
      fontSize: 8,
      fontWeight: "800",
    },
    secondaryScreen: {
      flex: 1,
      paddingTop: 16,
    },
    likesSubtitle: {
      color: MUTED,
      fontSize: 12,
      lineHeight: 18,
      marginTop: 5,
    },
    likesSections: {
      flexDirection: "row",
      gap: 6,
      padding: 4,
      marginTop: 16,
      borderRadius: 18,
      backgroundColor: "#363753",
    },
    likesSectionButton: {
      flex: 1,
      minHeight: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 14,
    },
    likesSectionButtonActive: {
      backgroundColor: ACCENT,
    },
    likesSectionText: {
      color: MUTED,
      fontSize: 11,
      fontWeight: "700",
    },
    likesSectionTextActive: {
      color: "#252642",
    },
    likesDirectionTabs: {
      flexDirection: "row",
      flexShrink: 0,
      gap: 5,
    },
    likesDirectionButton: {
      minHeight: 27,
      justifyContent: "center",
      paddingHorizontal: 9,
      borderRadius: 14,
      backgroundColor: "#363753",
    },
    likesDirectionButtonActive: {
      backgroundColor: "#49383D",
    },
    likesDirectionText: {
      color: MUTED,
      fontSize: 10,
      fontWeight: "700",
    },
    likesDirectionTextActive: {
      color: "#F2F1FF",
    },
    visitorFilterTabs: {
      flexDirection: "row",
      gap: 6,
    },
    visitorFilterButton: {
      minHeight: 28,
      justifyContent: "center",
      paddingHorizontal: 11,
      borderRadius: 14,
      backgroundColor: "#363753",
    },
    visitorFilterButtonActive: {
      backgroundColor: "#49383D",
    },
    visitorFilterText: {
      color: MUTED,
      fontSize: 10,
      fontWeight: "700",
    },
    visitorFilterTextActive: {
      color: "#F2F1FF",
    },
    visitorControls: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      marginTop: 10,
    },
    visitorPrivacyButton: {
      minHeight: 30,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 10,
      borderRadius: 15,
      backgroundColor: "#363753",
    },
    visitorPrivacyText: {
      color: ACCENT,
      fontSize: 10,
      fontWeight: "700",
    },
    matchActivityBadge: {
      position: "absolute",
      top: 8,
      left: 8,
      zIndex: 2,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 12,
      backgroundColor: "#063E24",
    },
    matchActivityDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: "#29D678",
    },
    matchActivityText: {
      color: "#29D678",
      fontSize: 9,
      fontWeight: "800",
    },
    likesList: {
      flexGrow: 1,
      paddingTop: 12,
      paddingBottom: 24,
    },
    likesScroll: {
      flex: 1,
    },
    likeListRows: {
      gap: 12,
    },
    likeListCard: {
      paddingHorizontal: 14,
      paddingTop: 13,
      paddingBottom: 12,
      borderWidth: 1,
      borderColor: "rgba(213, 192, 207, 0.16)",
      borderRadius: 21,
      backgroundColor: "#292A46",
    },
    likeListProfile: {
      gap: 13,
    },
    likeListHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    likeListStatus: {
      minHeight: 25,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 9,
      borderWidth: 1,
      borderColor: "rgba(242, 165, 182, 0.2)",
      borderRadius: 13,
      backgroundColor: "rgba(242, 165, 182, 0.1)",
    },
    likeListStatusMatched: {
      borderColor: "rgba(141, 232, 178, 0.2)",
      backgroundColor: "rgba(141, 232, 178, 0.1)",
    },
    likeListStatusText: {
      color: "#F2A5B6",
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 0.1,
    },
    likeListStatusTextMatched: {
      color: "#8DE8B2",
    },
    likeListDate: {
      color: "#AAAAC4",
      fontSize: 10,
      fontWeight: "500",
    },
    likeListIdentity: {
      minHeight: 62,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    likeListAvatar: {
      width: 60,
      height: 60,
      borderRadius: 19,
      borderWidth: 1,
      borderColor: "rgba(242, 241, 255, 0.14)",
      backgroundColor: "#3A3034",
    },
    likeListAvatarPlaceholder: {
      alignItems: "center",
      justifyContent: "center",
    },
    likeListCopy: {
      flex: 1,
      gap: 5,
    },
    likeListNameLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    likeListName: {
      flexShrink: 1,
      color: "#F2F1FF",
      fontSize: 15,
      fontWeight: "700",
    },
    likeListMeta: {
      color: "#B7B6CC",
      fontSize: 11,
      fontWeight: "500",
    },
    likeListChevron: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: "rgba(255, 255, 255, 0.06)",
    },
    likeListActions: {
      flexDirection: "row",
      gap: 9,
      marginTop: 13,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "rgba(213, 192, 207, 0.13)",
    },
    likeListActionButton: {
      flex: 1,
      minHeight: 39,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      paddingHorizontal: 10,
      borderWidth: 1,
      borderColor: "rgba(213, 192, 207, 0.2)",
      borderRadius: 14,
      backgroundColor: "rgba(255, 255, 255, 0.035)",
    },
    likeListActionButtonPrimary: {
      borderColor: ACCENT,
      backgroundColor: ACCENT,
    },
    likeListActionPressed: {
      opacity: 0.78,
      transform: [{ scale: 0.98 }],
    },
    likeListActionText: {
      color: "#D8D5E4",
      fontSize: 12,
      fontWeight: "700",
    },
    likeListActionTextPrimary: {
      color: "#252642",
    },
    profileTilesGrid: {
      flexDirection: "column",
      flexGrow: 1,
      gap: 14,
    },
    profileTileColumn: {
      width: "100%",
    },
    profileTile: {
      width: "100%",
      aspectRatio: 0.72,
      overflow: "hidden",
      borderRadius: 16,
      backgroundColor: "#3A3034",
      position: "relative",
    },
    profileTileImage: {
      flex: 1,
    },
    profileTilePressable: {
      flex: 1,
    },
    profileTileImageBorder: {
      borderRadius: 16,
    },
    profileTileImagePlaceholder: {
      backgroundColor: "#3A3034",
    },
    profileTileContent: {
      flex: 1,
      justifyContent: "flex-end",
      padding: 8,
    },
    profileTileNewBadge: {
      position: "absolute",
      top: 8,
      left: 8,
      zIndex: 1,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 10,
      backgroundColor: ACCENT,
    },
    profileTileNewBadgeWithActivity: {
      left: undefined,
      right: 8,
    },
    profileTileNewText: {
      color: "#252642",
      fontSize: 10,
      fontWeight: "800",
    },
    profileTileBottom: {
      marginHorizontal: -8,
      marginBottom: -8,
      paddingHorizontal: 8,
      paddingTop: 16,
      paddingBottom: 8,
      backgroundColor: "rgba(18, 14, 16, 0.72)",
    },
    profileTileNameLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    profileTileName: {
      flexShrink: 1,
      color: "#F2F1FF",
      fontSize: 12,
      fontWeight: "800",
    },
    profileTileDetail: {
      color: "#E2DADD",
      fontSize: 9,
      marginTop: 3,
    },
    profileTileCompatibility: {
      color: "#F4B19F",
      fontSize: 9,
      fontWeight: "700",
      marginTop: 3,
    },
    profileTileActionOverlay: {
      position: "absolute",
      right: 8,
      bottom: 8,
      alignItems: "center",
      flexDirection: "row",
      gap: 8,
    },
    profileTileActionButton: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(255, 248, 244, 0.45)",
      borderRadius: 16,
      backgroundColor: "rgba(18, 14, 16, 0.82)",
    },
    profileTileActionButtonPrimary: {
      borderColor: ACCENT,
      backgroundColor: ACCENT,
    },
    likesSectionHeader: {
      minHeight: 36,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      marginTop: 8,
    },
    likesSectionHeading: {
      flexShrink: 1,
      color: "#F2F1FF",
      fontSize: 13,
      fontWeight: "700",
    },
    likesNewCount: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 12,
      backgroundColor: "#063E24",
    },
    likesNewCountText: {
      color: "#29D678",
      fontSize: 10,
      fontWeight: "700",
    },
    receivedLikeCard: {
      padding: 12,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: "#493A3F",
      borderRadius: 18,
      backgroundColor: "#2B2C49",
    },
    receivedLikeProfile: {
      flexDirection: "row",
      alignItems: "center",
    },
    receivedLikeAvatar: {
      width: 70,
      height: 82,
      borderRadius: 13,
      backgroundColor: "#3A3034",
    },
    receivedLikeBio: {
      color: "#B8B9D2",
      fontSize: 10,
      lineHeight: 14,
      marginTop: 4,
    },
    likesLoading: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    likesMessage: {
      color: "#DFF2E6",
      fontSize: 12,
      lineHeight: 18,
      marginTop: 10,
    },
    chemistryCard: {
      padding: 20,
      borderWidth: 1,
      borderColor: "#493A3F",
      borderRadius: 20,
      backgroundColor: "#2B2C49",
      marginTop: 24,
    },
    chemistrySpark: {
      color: ACCENT,
      fontSize: 24,
    },
    chemistryTitle: {
      color: "#F2F1FF",
      fontSize: 17,
      fontWeight: "700",
      marginTop: 13,
    },
    chemistryCopy: {
      color: MUTED,
      fontSize: 12,
      lineHeight: 18,
      marginTop: 8,
    },
    chemistryDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: "#493A3F",
      marginVertical: 18,
    },
    chemistryLabel: {
      color: "#B7A6F2",
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 1.4,
      marginTop: 12,
    },
    chemistryValue: {
      color: "#F5EDEA",
      fontSize: 13,
      lineHeight: 19,
      marginTop: 6,
    },
    peopleList: {
      paddingTop: 24,
    },
    personRow: {
      minHeight: 76,
      flexDirection: "row",
      alignItems: "center",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "#3A3034",
    },
    personAvatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: "#3A3034",
    },
    personRowCopy: {
      flex: 1,
      marginLeft: 13,
    },
    personRowName: {
      color: "#F2F1FF",
      fontSize: 15,
      fontWeight: "700",
    },
    personRowNameLine: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 6,
    },
    personRowDetail: {
      color: MUTED,
      fontSize: 11,
      marginTop: 4,
    },
    personRowArrow: {
      color: "#9A898F",
      fontSize: 27,
      paddingHorizontal: 8,
    },
    emptyState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 25,
      paddingBottom: 48,
    },
    emptyIcon: {
      width: 74,
      height: 74,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 37,
      backgroundColor: "#363753",
    },
    emptySymbol: {
      color: ACCENT,
      fontSize: 34,
    },
    emptyTitle: {
      color: "#F2F1FF",
      fontSize: 20,
      fontWeight: "700",
      marginTop: 20,
      textAlign: "center",
    },
    emptyMessage: {
      color: MUTED,
      fontSize: 13,
      lineHeight: 20,
      textAlign: "center",
      marginTop: 9,
      maxWidth: 290,
    },
    emptyButton: {
      minHeight: 44,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: 22,
      marginTop: 22,
      backgroundColor: ACCENT,
    },
    exploreEmptyCard: {
      width: "100%",
      maxWidth: 460,
      alignItems: "center",
      paddingHorizontal: 22,
      paddingVertical: 24,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 28,
    },
    exploreEmptyScroll: {
      flex: 1,
    },
    exploreEmptyScrollContent: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
      paddingVertical: 12,
    },
    emptyButtonText: {
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "700",
    },
  });
}

const styles = createStyles(systemColors.dark);

const gateStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#20213A",
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  wordmark: {
    color: "#F2F1FF",
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 4.5,
    marginBottom: 22,
  },
  errorTitle: {
    color: "#F2F1FF",
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 20,
  },
  errorMessage: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 9,
  },
  retryButton: {
    minWidth: 140,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 18,
    marginTop: 22,
    backgroundColor: ACCENT,
  },
  retryText: {
    color: "#252642",
    fontSize: 12,
    fontWeight: "700",
  },
  signOutButton: {
    padding: 12,
    marginTop: 5,
  },
  signOutText: {
    color: "#BDAEB3",
    fontSize: 12,
  },
});
