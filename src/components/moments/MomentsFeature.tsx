import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  ChevronLeft,
  Eye,
  MessageCircle,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Send,
  Trash2,
  Type,
  Users,
  ImagePlus,
  X,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import VeyraImage from "../../reusables/VeyraImage";
import { VideoView, useVideoPlayer } from "expo-video";
import {
  reportAndBlockProfile,
  type SafetyReportReason,
} from "../../data/privacySettings";
import {
  getCachedMomentsFeed,
  getMomentsFeed,
  getMomentsFeedMemoryCache,
  getMomentsForAuthor,
  getMomentReactions,
  getMomentViewers,
  deleteMoment,
  getCachedMomentMediaUri,
  getCachedMomentMediaMemoryUri,
  getCachedMomentsForAuthor,
  getCachedMomentsForAuthorMemory,
  getCachedMomentViewers,
  getCachedMomentViewersMemory,
  publishMoment,
  preloadMomentMediaCache,
  preloadMomentPreviewsCache,
  preloadMomentViewersCache,
  recordMomentView,
  saveMomentsFeedCache,
  saveMomentsForAuthorCache,
  saveMomentViewersCache,
  setMomentReaction,
  subscribeToMomentChanges,
  updateMomentAudience,
  type MomentAudience,
  type LocalMomentAsset,
  type Moment,
  type MomentAuthor,
  type MomentReaction,
  type MomentReactionValue,
  type MomentViewerRecord,
} from "../../data/moments";
import type { ChatMomentReply } from "../../data/chat";
import VeyraLoader from "../../reusables/VeyraLoader";
import type { SystemColors } from "../../systemColors";
import { MomentsStrip, type MomentPreview } from "./MomentsStrip";
import { MomentAudienceSelector } from "./MomentAudienceSelector";

const MOMENT_CAPTION_LIMIT = 500;
const MOMENT_FEED_REFRESH_MS = 4 * 60 * 1000;
const MOMENT_DISPLAY_MS = 7000;
const MOMENT_PROGRESS_INTERVAL_MS = 100;
const REPORT_REASONS: { value: SafetyReportReason; label: string }[] = [
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "spam", label: "Spam" },
  { value: "fake_profile", label: "Fake profile" },
  { value: "other", label: "Something else" },
];
const MOMENT_REACTIONS: {
  value: MomentReactionValue;
  emoji: string;
  label: string;
}[] = [
  { value: "heart", emoji: "❤️", label: "Heart" },
  { value: "laugh", emoji: "😂", label: "Laugh" },
  { value: "wow", emoji: "😮", label: "Wow" },
  { value: "celebrate", emoji: "🎉", label: "Celebrate" },
  { value: "support", emoji: "🙌", label: "Support" },
];
const DEFAULT_MOMENT_AUDIENCE: MomentAudience = {
  mode: "matches",
  members: [],
};

function getInitialMomentIndex(
  author: Pick<MomentPreview, "id" | "viewedStatuses">,
  userId: string,
): number {
  if (author.id === userId) return 0;
  const firstUnviewedIndex = author.viewedStatuses.findIndex(
    (viewed) => !viewed,
  );
  return firstUnviewedIndex < 0 ? 0 : firstUnviewedIndex;
}

type MomentDraft = {
  asset: LocalMomentAsset;
  caption: string;
};

export function MomentsFeature({
  userId,
  colors,
  visible,
  onClose,
  initialAuthor,
  canReplyToAuthor,
  onReplyPrivately,
}: {
  userId: string;
  colors: SystemColors;
  visible: boolean;
  onClose: () => void;
  initialAuthor?: MomentPreview | null;
  canReplyToAuthor: (authorId: string) => boolean;
  onReplyPrivately: (
    authorId: string,
    message: string,
    momentReply: ChatMomentReply,
  ) => Promise<void>;
}) {
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const initialCachedFeed = getMomentsFeedMemoryCache(userId);
  const [authors, setAuthors] = useState<MomentAuthor[]>(
    initialCachedFeed ?? [],
  );
  const [isLoading, setIsLoading] = useState(initialCachedFeed === null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [realtimeRefreshVersion, setRealtimeRefreshVersion] = useState(0);
  const [reactionRefreshVersion, setReactionRefreshVersion] = useState(0);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<MomentDraft[]>([]);
  const [activeDraftIndex, setActiveDraftIndex] = useState(0);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [viewerAuthor, setViewerAuthor] = useState<MomentPreview | null>(null);
  const [viewerMoments, setViewerMoments] = useState<Moment[]>([]);
  const [viewerStartIndex, setViewerStartIndex] = useState(0);
  const [isViewerAuthorized, setIsViewerAuthorized] = useState(false);
  const [isViewerVisible, setIsViewerVisible] = useState(false);
  const [isViewerLoading, setIsViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [isAddMenuVisible, setIsAddMenuVisible] = useState(false);
  const feedGeneration = useRef(0);
  const feedRequestId = useRef(0);
  const hasFeedData = useRef(initialCachedFeed !== null);
  const authorsRef = useRef(initialCachedFeed ?? []);
  const hasFreshFeedResponse = useRef(false);
  const viewerRequestId = useRef(0);
  const viewerAuthorRef = useRef<MomentPreview | null>(null);
  const lastAvatarRefreshAt = useRef(Date.now() - MOMENT_FEED_REFRESH_MS);
  const initialAuthorOpened = useRef<string | null>(null);
  const realtimeRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const reactionRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const loadFeed = useCallback(
    async (background = false, generation = feedGeneration.current) => {
      const requestId = ++feedRequestId.current;
      if (!background && !hasFeedData.current) setIsLoading(true);
      if (!background) setFeedError(null);
      try {
        const nextAuthors = await getMomentsFeed();
        if (
          generation !== feedGeneration.current ||
          requestId !== feedRequestId.current
        )
          return;
        const currentAuthors = authorsRef.current;
        const sameFeed = haveSameMomentAuthors(currentAuthors, nextAuthors);
        const avatarsChanged = currentAuthors.some(
          (author, index) => author.avatarUrl !== nextAuthors[index]?.avatarUrl,
        );
        const hasNewAvatar = nextAuthors.some(
          (author, index) =>
            currentAuthors[index]?.avatarUrl === null && author.avatarUrl,
        );
        if (
          !sameFeed ||
          (avatarsChanged &&
            (hasNewAvatar ||
              Date.now() - lastAvatarRefreshAt.current >=
                MOMENT_FEED_REFRESH_MS))
        ) {
          lastAvatarRefreshAt.current = Date.now();
          authorsRef.current = nextAuthors;
          setAuthors(nextAuthors);
        }
        hasFeedData.current = true;
        hasFreshFeedResponse.current = true;
        setFeedError(null);
        void preloadMomentPreviewsCache(userId, nextAuthors);
        try {
          await saveMomentsFeedCache(userId, nextAuthors);
        } catch (cacheError) {
          console.error("Could not save Moments for quick access.", cacheError);
          setFeedError(
            cacheError instanceof Error
              ? `Moments loaded, but could not be cached: ${cacheError.message}`
              : "Moments loaded, but could not be cached.",
          );
        }
      } catch (error) {
        if (
          generation === feedGeneration.current &&
          requestId === feedRequestId.current
        ) {
          setFeedError(
            hasFeedData.current
              ? `Could not refresh Moments. Showing saved Moments. ${
                  error instanceof Error ? error.message : ""
                }`.trim()
              : error instanceof Error
                ? error.message
                : "Moments could not be loaded.",
          );
        }
      } finally {
        if (
          generation === feedGeneration.current &&
          requestId === feedRequestId.current
        )
          setIsLoading(false);
      }
    },
    [userId],
  );

  const refreshOpenViewer = useCallback(async () => {
    const author = viewerAuthorRef.current;
    if (!author) return;
    try {
      const refreshedMoments = await getMomentsForAuthor(author.id);
      if (viewerAuthorRef.current?.id !== author.id) return;
      setViewerMoments((currentMoments) =>
        reconcileMoments(currentMoments, refreshedMoments),
      );
      setIsViewerAuthorized(true);
      setViewerError(null);
      void saveMomentsForAuthorCache(userId, author.id, refreshedMoments).catch(
        (cacheError: unknown) => {
          console.error("Could not save refreshed Moments.", cacheError);
        },
      );
    } catch (error) {
      if (viewerAuthorRef.current?.id !== author.id) return;
      setIsViewerAuthorized(false);
      setViewerError(
        error instanceof Error
          ? error.message
          : "These Moments are no longer available.",
      );
    }
  }, [userId]);

  useEffect(() => {
    const generation = ++feedGeneration.current;
    let active = true;
    const cachedFeed = getMomentsFeedMemoryCache(userId);
    hasFeedData.current = cachedFeed !== null;
    hasFreshFeedResponse.current = false;
    viewerRequestId.current += 1;
    viewerAuthorRef.current = null;
    authorsRef.current = cachedFeed ?? [];
    setAuthors(cachedFeed ?? []);
    setFeedError(null);
    setIsLoading(cachedFeed === null);
    setIsViewerVisible(false);
    setViewerMoments([]);
    setViewerAuthor(null);
    setViewerError(null);
    void getCachedMomentsFeed(userId)
      .then((cachedAuthors) => {
        if (
          !active ||
          generation !== feedGeneration.current ||
          hasFreshFeedResponse.current ||
          !cachedAuthors
        ) {
          return;
        }
        authorsRef.current = cachedAuthors;
        setAuthors(cachedAuthors);
        hasFeedData.current = true;
        setIsLoading(false);
        void preloadMomentPreviewsCache(userId, cachedAuthors);
      })
      .catch((cacheError: unknown) => {
        if (!active || generation !== feedGeneration.current) return;
        console.error("Could not read the saved Moments feed.", cacheError);
        setFeedError(
          cacheError instanceof Error
            ? `Saved Moments could not be read: ${cacheError.message}`
            : "Saved Moments could not be read.",
        );
      });
    void loadFeed(true, generation);
    const timer = setInterval(
      () => void loadFeed(true, generation),
      MOMENT_FEED_REFRESH_MS,
    );
    return () => {
      active = false;
      clearInterval(timer);
      if (feedGeneration.current === generation) feedGeneration.current += 1;
    };
  }, [loadFeed, userId]);

  useEffect(() => {
    if (!visible) return;
    const unsubscribe = subscribeToMomentChanges(
      (table) => {
        setRealtimeError(null);
        if (table === "moment_reactions") {
          if (reactionRefreshTimer.current) {
            clearTimeout(reactionRefreshTimer.current);
          }
          reactionRefreshTimer.current = setTimeout(() => {
            reactionRefreshTimer.current = null;
            setRealtimeRefreshVersion((version) => version + 1);
            setReactionRefreshVersion((version) => version + 1);
          }, 200);
          return;
        }
        setRealtimeRefreshVersion((version) => version + 1);
        if (table === undefined) {
          setReactionRefreshVersion((version) => version + 1);
        }
        if (realtimeRefreshTimer.current) {
          clearTimeout(realtimeRefreshTimer.current);
        }
        realtimeRefreshTimer.current = setTimeout(() => {
          realtimeRefreshTimer.current = null;
          void loadFeed(true);
          void refreshOpenViewer();
        }, 250);
      },
      (error) => {
        console.error("Moments realtime updates are unavailable.", error);
        setRealtimeError(
          "Live updates are temporarily unavailable. Moments will still refresh periodically.",
        );
      },
    );
    return () => {
      unsubscribe();
      if (realtimeRefreshTimer.current) {
        clearTimeout(realtimeRefreshTimer.current);
        realtimeRefreshTimer.current = null;
      }
      if (reactionRefreshTimer.current) {
        clearTimeout(reactionRefreshTimer.current);
        reactionRefreshTimer.current = null;
      }
    };
  }, [loadFeed, refreshOpenViewer, visible]);

  const ownMoment = useMemo(
    () => authors.find((author) => author.isOwn) ?? null,
    [authors],
  );
  const moments = useMemo(
    () =>
      authors
        .filter((author) => !author.isOwn)
        .sort((left, right) => {
          const leftRead = left.viewedStatuses.every(Boolean);
          const rightRead = right.viewedStatuses.every(Boolean);
          if (leftRead !== rightRead) return leftRead ? 1 : -1;
          return (
            Date.parse(right.latestMomentAt) - Date.parse(left.latestMomentAt)
          );
        })
        .map((author) => ({
          id: author.authorId,
          displayName: author.displayName,
          avatarUrl: author.avatarUrl,
          momentCount: author.momentCount,
          viewedStatuses: author.viewedStatuses,
        })),
    [authors],
  );
  const ownPreview = useMemo(
    () =>
      ownMoment
        ? {
            id: ownMoment.authorId,
            displayName: ownMoment.displayName,
            avatarUrl: ownMoment.avatarUrl,
            momentCount: ownMoment.momentCount,
            viewedStatuses: ownMoment.viewedStatuses,
          }
        : null,
    [ownMoment],
  );
  const momentSequence = useMemo(
    () => (ownPreview ? [ownPreview, ...moments] : moments),
    [moments, ownPreview],
  );
  const viewerAuthorIndex = momentSequence.findIndex(
    (moment) => moment.id === viewerAuthor?.id,
  );
  const draft = drafts[activeDraftIndex] ?? null;
  const caption = draft?.caption ?? "";
  const updateActiveCaption = useCallback(
    (value: string) => {
      setDrafts((current) =>
        current.map((item, index) =>
          index === activeDraftIndex ? { ...item, caption: value } : item,
        ),
      );
    },
    [activeDraftIndex],
  );

  const createMoment = useCallback(async () => {
    setPickerError(null);
    if ((ownMoment?.momentCount ?? 0) >= 20) {
      setPickerError("You can share up to 20 Moments in a 24-hour period.");
      return;
    }
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPickerError("Allow photo library access to add a Moment.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        selectionLimit: 20 - (ownMoment?.momentCount ?? 0),
        quality: 0.8,
        videoMaxDuration: 30,
      });
      if (result.canceled || result.assets.length === 0) return;

      const nextDrafts = result.assets.map((asset) => {
        const mediaType =
          asset.type === "video" ||
          asset.type === "pairedVideo" ||
          asset.mimeType?.startsWith("video/")
            ? "video"
            : "image";
        return {
          asset: {
            uri: asset.uri,
            mediaType,
            mimeType: asset.mimeType,
          } satisfies LocalMomentAsset,
          caption: "",
        };
      });
      setDrafts(nextDrafts);
      setActiveDraftIndex(0);
      setPublishError(null);
    } catch (error) {
      setPickerError(
        error instanceof Error
          ? error.message
          : "Could not open your photos. Please try again.",
      );
    }
  }, [ownMoment?.momentCount]);

  const createTextMoment = useCallback(() => {
    setDrafts([{ asset: { mediaType: "text" }, caption: "" }]);
    setActiveDraftIndex(0);
    setPublishError(null);
  }, []);

  const openMoment = useCallback(
    async (author: MomentPreview, startAtIndex?: number) => {
      const initialIndex =
        startAtIndex ?? getInitialMomentIndex(author, userId);
      const requestId = ++viewerRequestId.current;
      const isCurrentRequest = () => viewerRequestId.current === requestId;
      let hasFreshResponse = false;
      const warmBoundaryMedia = (momentsToWarm: Moment[]) => {
        const currentIndex = Math.min(
          Math.max(0, initialIndex),
          Math.max(0, momentsToWarm.length - 1),
        );
        const start = Math.max(0, currentIndex - 1);
        const end = Math.min(momentsToWarm.length, currentIndex + 2);
        void preloadMomentMediaCache(
          userId,
          momentsToWarm.slice(start, end),
        ).catch((cacheError: unknown) => {
          console.error("Could not preload adjacent Moment media.", cacheError);
        });
      };
      setViewerStartIndex(initialIndex);
      setIsViewerAuthorized(false);
      setViewerAuthor(author);
      viewerAuthorRef.current = author;
      const memoryCachedMoments = getCachedMomentsForAuthorMemory(
        userId,
        author.id,
      );
      setViewerMoments(memoryCachedMoments ?? []);
      setViewerError(null);
      setIsViewerLoading(memoryCachedMoments === null);
      setIsViewerVisible(true);
      if (memoryCachedMoments) warmBoundaryMedia(memoryCachedMoments);
      void getCachedMomentsForAuthor(userId, author.id)
        .then((cachedMoments) => {
          if (!cachedMoments || !isCurrentRequest() || hasFreshResponse) {
            return;
          }
          setViewerMoments(cachedMoments);
          setIsViewerLoading(false);
          warmBoundaryMedia(cachedMoments);
        })
        .catch((cacheError: unknown) => {
          console.error(
            "Could not read cached Moments for this author.",
            cacheError,
          );
        });
      try {
        const loadedMoments = await getMomentsForAuthor(author.id);
        if (!isCurrentRequest()) return;
        hasFreshResponse = true;
        setIsViewerAuthorized(true);
        setViewerMoments(loadedMoments);
        setIsViewerLoading(false);
        if (loadedMoments[0]?.avatarUrl) {
          setViewerAuthor({ ...author, avatarUrl: loadedMoments[0].avatarUrl });
        }
        warmBoundaryMedia(loadedMoments);
        if (author.id === userId) {
          void preloadMomentViewersCache(userId, loadedMoments).catch(
            (cacheError: unknown) => {
              console.error(
                "Could not preload your Moment viewers.",
                cacheError,
              );
            },
          );
        }
        if (loadedMoments.length === 0) {
          setViewerError("These Moments are no longer available.");
        }
        try {
          await saveMomentsForAuthorCache(userId, author.id, loadedMoments);
        } catch (cacheError) {
          console.error("Could not cache opened Moments.", cacheError);
          setViewerError(
            cacheError instanceof Error
              ? `Moments loaded, but could not be cached: ${cacheError.message}`
              : "Moments loaded, but could not be cached.",
          );
        }
      } catch (error) {
        if (!isCurrentRequest()) return;
        console.error("Could not refresh opened Moments.", error);
        setViewerError(
          error instanceof Error
            ? error.message
            : "These Moments could not be opened.",
        );
      } finally {
        if (isCurrentRequest()) setIsViewerLoading(false);
      }
    },
    [userId],
  );

  const navigateToAdjacentAuthor = useCallback(
    (direction: 1 | -1) => {
      const currentIndex = momentSequence.findIndex(
        (moment) => moment.id === viewerAuthorRef.current?.id,
      );
      if (currentIndex < 0) return false;
      const nextAuthor = momentSequence[currentIndex + direction];
      if (!nextAuthor) return false;
      void openMoment(nextAuthor, getInitialMomentIndex(nextAuthor, userId));
      return true;
    },
    [momentSequence, openMoment, userId],
  );

  useEffect(() => {
    if (!visible || viewerAuthorIndex < 0) return;
    const adjacentTargets = [
      viewerAuthorIndex > 0
        ? {
            author: momentSequence[viewerAuthorIndex - 1],
          }
        : null,
      viewerAuthorIndex < momentSequence.length - 1
        ? {
            author: momentSequence[viewerAuthorIndex + 1],
          }
        : null,
    ].filter((target): target is { author: MomentPreview } => target !== null);
    if (adjacentTargets.length === 0) return;
    const adjacentAuthors = adjacentTargets
      .map((target) =>
        authors.find((author) => author.authorId === target.author.id),
      )
      .filter((author): author is MomentAuthor => author !== undefined);
    if (adjacentAuthors.length === 0) return;

    let active = true;
    const preloadAdjacentMoments = async () => {
      await preloadMomentPreviewsCache(userId, adjacentAuthors);
      const cachedAuthors = await Promise.all(
        adjacentTargets.map(async (target) => ({
          target,
          moments: await getCachedMomentsForAuthor(userId, target.author.id),
        })),
      );
      if (!active) return;
      await Promise.all(
        cachedAuthors.map(async ({ target, moments: cachedMoments }) => {
          if (!cachedMoments?.length) return;
          const edgeIndex = Math.min(
            getInitialMomentIndex(target.author, userId),
            cachedMoments.length - 1,
          );
          const start = Math.max(0, edgeIndex - 1);
          const end = Math.min(cachedMoments.length, edgeIndex + 2);
          await preloadMomentMediaCache(
            userId,
            cachedMoments.slice(start, end),
          );
        }),
      );
    };
    void preloadAdjacentMoments().catch((cacheError: unknown) => {
      console.error("Could not preload adjacent authors' Moments.", cacheError);
    });
    return () => {
      active = false;
    };
  }, [authors, momentSequence, userId, viewerAuthorIndex, visible]);

  useEffect(() => {
    if (!visible || !initialAuthor) return;
    const requestKey = `${initialAuthor.id}:${initialAuthor.momentCount}`;
    if (initialAuthorOpened.current === requestKey) return;
    initialAuthorOpened.current = requestKey;
    void openMoment(initialAuthor);
  }, [initialAuthor, openMoment, visible]);

  const shareMoment = useCallback(
    async (audience: MomentAudience) => {
      if (drafts.length === 0 || isPublishing) return;
      setIsPublishing(true);
      setPublishError(null);
      let publishedCount = 0;
      try {
        for (const draft of drafts) {
          try {
            await publishMoment(draft.asset, draft.caption, audience);
            publishedCount += 1;
          } catch (error) {
            setDrafts(drafts.slice(publishedCount));
            setActiveDraftIndex(0);
            setPublishError(
              publishedCount > 0
                ? `Shared ${publishedCount} of ${drafts.length} Moments. The remaining attachments were not shared: ${
                    error instanceof Error ? error.message : "Please try again."
                  }`
                : error instanceof Error
                  ? error.message
                  : "Your Moments could not be shared. Please try again.",
            );
            void loadFeed();
            return;
          }
        }
        setDrafts([]);
        setActiveDraftIndex(0);
        void loadFeed();
      } finally {
        setIsPublishing(false);
      }
    },
    [drafts, isPublishing, loadFeed],
  );

  const closeViewer = useCallback(() => {
    viewerRequestId.current += 1;
    viewerAuthorRef.current = null;
    setViewerStartIndex(0);
    setIsViewerAuthorized(false);
    setIsViewerVisible(false);
    setViewerMoments([]);
    setViewerAuthor(null);
    setViewerError(null);
  }, []);

  const closeComposer = useCallback(() => {
    if (isPublishing) return;
    setDrafts([]);
    setActiveDraftIndex(0);
    setPublishError(null);
  }, [isPublishing]);

  const changeMomentAudience = useCallback(
    async (momentId: string, audience: MomentAudience) => {
      await updateMomentAudience(momentId, audience);
      const updated = viewerMoments.map((moment) =>
        moment.id === momentId ? { ...moment, audience } : moment,
      );
      setViewerMoments(updated);
      if (viewerAuthor) {
        void saveMomentsForAuthorCache(userId, viewerAuthor.id, updated).catch(
          (cacheError: unknown) => {
            console.error(
              "Could not update the saved Moments cache.",
              cacheError,
            );
            setViewerError(
              cacheError instanceof Error
                ? `Audience updated, but could not be cached: ${cacheError.message}`
                : "Audience updated, but could not be cached.",
            );
          },
        );
      }
    },
    [userId, viewerAuthor, viewerMoments],
  );

  const recordView = useCallback(
    async (momentId: string) => {
      await recordMomentView(momentId);
      if (!viewerAuthor || viewerAuthor.id === userId) return;
      const viewedIndex = viewerMoments.findIndex(
        (moment) => moment.id === momentId,
      );
      if (viewedIndex < 0) return;
      const nextAuthors = authors.map((author) =>
        author.authorId === viewerAuthor.id
          ? {
              ...author,
              viewedStatuses: author.viewedStatuses.map((viewed, index) =>
                index === viewedIndex ? true : viewed,
              ),
            }
          : author,
      );
      authorsRef.current = nextAuthors;
      setAuthors(nextAuthors);
      void saveMomentsFeedCache(userId, nextAuthors).catch(
        (cacheError: unknown) => {
          console.error("Could not update the saved Moments feed.", cacheError);
          setFeedError(
            cacheError instanceof Error
              ? `View recorded, but could not update saved Moments: ${cacheError.message}`
              : "View recorded, but could not update saved Moments.",
          );
        },
      );
    },
    [authors, userId, viewerAuthor, viewerMoments],
  );

  const removeMoment = useCallback(
    async (momentId: string) => {
      await deleteMoment(momentId);
      if (viewerMoments.length <= 1) closeViewer();
      setViewerMoments((current) =>
        current.filter((moment) => moment.id !== momentId),
      );
      if (viewerAuthor) {
        const remainingMoments = viewerMoments.filter(
          (moment) => moment.id !== momentId,
        );
        void saveMomentsForAuthorCache(
          userId,
          viewerAuthor.id,
          remainingMoments,
        ).catch((cacheError: unknown) => {
          console.error(
            "Could not update the saved Moments cache.",
            cacheError,
          );
          setViewerError(
            cacheError instanceof Error
              ? `Moment deleted, but could not update saved Moments: ${cacheError.message}`
              : "Moment deleted, but could not update saved Moments.",
          );
        });
      }
      void loadFeed();
    },
    [closeViewer, loadFeed, userId, viewerAuthor, viewerMoments],
  );

  const reportMomentAuthor = useCallback(
    async (authorId: string, reason: SafetyReportReason) => {
      await reportAndBlockProfile(userId, authorId, reason);
      closeViewer();
      void loadFeed();
    },
    [closeViewer, loadFeed, userId],
  );

  const handleRequestClose = useCallback(() => {
    if (isAddMenuVisible) {
      setIsAddMenuVisible(false);
      return;
    }
    if (isViewerVisible) {
      closeViewer();
      return;
    }
    if (drafts.length > 0) {
      closeComposer();
      return;
    }
    onClose();
  }, [
    closeComposer,
    closeViewer,
    drafts.length,
    isAddMenuVisible,
    isViewerVisible,
    onClose,
  ]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={handleRequestClose}
      statusBarTranslucent
    >
      <View style={styles.pageRoot}>
        <View style={[styles.pageHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to chats"
            onPress={onClose}
            style={styles.pageBackButton}
          >
            <ChevronLeft color={colors.primary} size={23} />
          </Pressable>
          <View style={styles.pageHeaderCopy}>
            <Text style={styles.pageTitle}>Moments</Text>
            <Text style={styles.pageSubtitle}>
              Share little glimpses with the people you choose
            </Text>
          </View>
          <View style={styles.pageHeaderSpacer} />
        </View>

        <View style={[styles.pageContent, { paddingBottom: insets.bottom }]}>
          <MomentsStrip
            colors={colors}
            moments={moments}
            ownMoment={ownPreview}
            showHeading={false}
            isLoading={isLoading && authors.length === 0}
            error={pickerError ?? feedError ?? realtimeError}
            onCreateMoment={() => void createMoment()}
            onOpenMoment={(author) => void openMoment(author)}
            onRetry={() => {
              if (pickerError) {
                void createMoment();
              } else {
                void loadFeed();
              }
            }}
          />
        </View>

        {drafts.length === 0 && !isViewerVisible ? (
          <View pointerEvents="box-none" style={styles.addActionsLayer}>
            {isAddMenuVisible ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close add Moment options"
                onPress={() => setIsAddMenuVisible(false)}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            <View
              style={[styles.addActionsDock, { bottom: insets.bottom + 18 }]}
            >
              {isAddMenuVisible ? (
                <View style={styles.addActionsMenu}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setIsAddMenuVisible(false);
                      createTextMoment();
                    }}
                    style={styles.addActionButton}
                  >
                    <Type color={colors.primary} size={19} />
                    <Text style={styles.addActionText}>Add text</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setIsAddMenuVisible(false);
                      void createMoment();
                    }}
                    style={styles.addActionButton}
                  >
                    <ImagePlus color={colors.primary} size={19} />
                    <Text style={styles.addActionText}>Add files</Text>
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  isAddMenuVisible ? "Close add Moment options" : "Add a Moment"
                }
                accessibilityState={{ expanded: isAddMenuVisible }}
                onPress={() => setIsAddMenuVisible((open) => !open)}
                style={({ pressed }) => [
                  styles.addMomentButton,
                  pressed && styles.pressed,
                ]}
              >
                {isAddMenuVisible ? (
                  <X color="#FFFFFF" size={24} />
                ) : (
                  <Plus color="#FFFFFF" size={26} />
                )}
              </Pressable>
            </View>
          </View>
        ) : null}

        {draft ? (
          <View style={styles.fullscreenOverlay}>
            <MomentComposer
              draft={draft}
              caption={caption}
              activeDraftIndex={activeDraftIndex}
              draftCount={drafts.length}
              colors={colors}
              error={publishError}
              isPublishing={isPublishing}
              onCaptionChange={updateActiveCaption}
              onSelectDraft={setActiveDraftIndex}
              onClose={closeComposer}
              onShare={(audience) => void shareMoment(audience)}
            />
          </View>
        ) : null}

        {isViewerVisible ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={styles.fullscreenOverlay}
          >
            <MomentViewer
              userId={userId}
              author={viewerAuthor}
              moments={viewerMoments}
              isLoading={isViewerLoading}
              error={viewerError}
              colors={colors}
              isOwner={Boolean(
                viewerAuthor && ownPreview && viewerAuthor.id === ownPreview.id,
              )}
              isAuthorized={isViewerAuthorized}
              realtimeRefreshVersion={realtimeRefreshVersion}
              reactionRefreshVersion={reactionRefreshVersion}
              startAtIndex={viewerStartIndex}
              hasPreviousAuthor={viewerAuthorIndex > 0}
              hasNextAuthor={
                viewerAuthorIndex >= 0 &&
                viewerAuthorIndex < momentSequence.length - 1
              }
              onNavigateAuthor={navigateToAdjacentAuthor}
              onClose={closeViewer}
              canReplyToAuthor={canReplyToAuthor}
              onDeleteMoment={removeMoment}
              onRecordView={recordView}
              onReportAuthor={reportMomentAuthor}
              onReplyPrivately={onReplyPrivately}
              onUpdateAudience={changeMomentAudience}
              onRetry={() => {
                if (viewerAuthor) {
                  void openMoment(viewerAuthor, viewerStartIndex);
                }
              }}
            />
          </KeyboardAvoidingView>
        ) : null}
      </View>
    </Modal>
  );
}

function MomentComposer({
  draft,
  caption,
  activeDraftIndex,
  draftCount,
  colors,
  error,
  isPublishing,
  onCaptionChange,
  onSelectDraft,
  onClose,
  onShare,
}: {
  draft: MomentDraft;
  caption: string;
  activeDraftIndex: number;
  draftCount: number;
  colors: SystemColors;
  error: string | null;
  isPublishing: boolean;
  onCaptionChange: (value: string) => void;
  onSelectDraft: (index: number) => void;
  onClose: () => void;
  onShare: (audience: MomentAudience) => void;
}) {
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const [audience, setAudience] = useState(DEFAULT_MOMENT_AUDIENCE);
  const [isAudienceSelectorVisible, setIsAudienceSelectorVisible] =
    useState(false);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.composerRoot}
    >
      <View style={[styles.composerHeader, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Discard Moment"
          disabled={isPublishing}
          onPress={onClose}
          style={styles.iconButton}
        >
          <X color={colors.text} size={22} />
        </Pressable>
        <View style={styles.draftNavigation}>
          <Text style={styles.composerTitle}>
            {draftCount > 1
              ? `Moment ${activeDraftIndex + 1} of ${draftCount}`
              : "Your Moment"}
          </Text>
        </View>
      </View>

      <View style={styles.composerMedia}>
        {draft.asset.mediaType === "text" ? (
          <View style={styles.textMomentPreview}>
            <Text style={styles.textMomentPreviewText}>
              {caption.trim() || "Your words will appear here"}
            </Text>
          </View>
        ) : draft.asset.mediaType === "image" ? (
          <VeyraImage
            accessibilityLabel="Moment preview"
            source={{ uri: draft.asset.uri }}
            resizeMode="contain"
            style={styles.media}
          />
        ) : (
          <MomentVideo uri={draft.asset.uri} shouldPlay={false} />
        )}
        {draftCount > 1 ? (
          <View pointerEvents="box-none" style={styles.composerTapNavigation}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous attachment"
              accessibilityState={{
                disabled: activeDraftIndex === 0 || isPublishing,
              }}
              disabled={activeDraftIndex === 0 || isPublishing}
              onPress={() => onSelectDraft(activeDraftIndex - 1)}
              style={styles.composerTapZone}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next attachment"
              accessibilityState={{
                disabled: activeDraftIndex >= draftCount - 1 || isPublishing,
              }}
              disabled={activeDraftIndex >= draftCount - 1 || isPublishing}
              onPress={() => onSelectDraft(activeDraftIndex + 1)}
              style={styles.composerTapZone}
            />
          </View>
        ) : null}
      </View>

      <View
        style={[styles.captionPanel, { paddingBottom: insets.bottom + 12 }]}
      >
        <TextInput
          accessibilityLabel="Moment caption"
          editable={!isPublishing}
          maxLength={MOMENT_CAPTION_LIMIT}
          multiline
          onChangeText={onCaptionChange}
          placeholder={
            draft.asset.mediaType === "text"
              ? "Write a text Moment..."
              : "Add a little context..."
          }
          placeholderTextColor={colors.textMuted}
          value={caption}
          style={styles.captionInput}
        />
        <View style={styles.captionFooter}>
          <Text style={styles.characterCount}>
            {caption.length}/{MOMENT_CAPTION_LIMIT}
          </Text>
          <Text style={styles.expiryNote}>24 hours · up to 20 active</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Moment audience: ${getAudienceLabel(audience)}`}
          disabled={isPublishing}
          onPress={() => setIsAudienceSelectorVisible(true)}
          style={styles.audienceButton}
        >
          <Users color={colors.primary} size={17} />
          <Text numberOfLines={1} style={styles.audienceButtonText}>
            {getAudienceLabel(audience)}
          </Text>
          <Text style={styles.audienceChangeText}>Change</Text>
        </Pressable>
        {error ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            draftCount > 1 ? `Share ${draftCount} Moments` : "Share Moment"
          }
          accessibilityState={{ disabled: isPublishing }}
          disabled={isPublishing}
          onPress={() => onShare(audience)}
          style={({ pressed }) => [
            styles.shareButton,
            pressed && !isPublishing && styles.pressed,
          ]}
        >
          {isPublishing ? (
            <VeyraLoader
              size={12}
              imageWidth={16}
              imageHeight={16}
              imageMarginBottom={0}
              loaderShown={false}
            />
          ) : (
            <>
              <Send color={colors.textInverse} size={16} />
              <Text style={styles.shareButtonText}>
                {draftCount > 1
                  ? `Share ${draftCount} Moments`
                  : "Share Moment"}
              </Text>
            </>
          )}
        </Pressable>
      </View>
      {isAudienceSelectorVisible ? (
        <View style={styles.fullscreenOverlay}>
          <MomentAudienceSelector
            colors={colors}
            initialAudience={audience}
            onCancel={() => setIsAudienceSelectorVisible(false)}
            onSave={async (nextAudience) => {
              setAudience(nextAudience);
              setIsAudienceSelectorVisible(false);
            }}
          />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function MomentViewer({
  userId,
  author,
  moments,
  isLoading,
  error,
  colors,
  isOwner,
  isAuthorized,
  realtimeRefreshVersion,
  reactionRefreshVersion,
  startAtIndex,
  hasPreviousAuthor,
  hasNextAuthor,
  onNavigateAuthor,
  canReplyToAuthor,
  onClose,
  onDeleteMoment,
  onRecordView,
  onReportAuthor,
  onReplyPrivately,
  onUpdateAudience,
  onRetry,
}: {
  userId: string;
  author: MomentPreview | null;
  moments: Moment[];
  isLoading: boolean;
  error: string | null;
  colors: SystemColors;
  isOwner: boolean;
  isAuthorized: boolean;
  realtimeRefreshVersion: number;
  reactionRefreshVersion: number;
  startAtIndex: number;
  hasPreviousAuthor: boolean;
  hasNextAuthor: boolean;
  onNavigateAuthor: (direction: 1 | -1) => boolean;
  canReplyToAuthor: (authorId: string) => boolean;
  onClose: () => void;
  onDeleteMoment: (momentId: string) => Promise<void>;
  onRecordView: (momentId: string) => Promise<void>;
  onReportAuthor: (
    authorId: string,
    reason: SafetyReportReason,
  ) => Promise<void>;
  onReplyPrivately: (
    authorId: string,
    message: string,
    momentReply: ChatMomentReply,
  ) => Promise<void>;
  onUpdateAudience: (
    momentId: string,
    audience: MomentAudience,
  ) => Promise<void>;
  onRetry: () => void;
}) {
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isAudienceSelectorVisible, setIsAudienceSelectorVisible] =
    useState(false);
  const [isDeleteConfirmationVisible, setIsDeleteConfirmationVisible] =
    useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isActionMenuVisible, setIsActionMenuVisible] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reactions, setReactions] = useState<MomentReaction[]>([]);
  const [floatingReaction, setFloatingReaction] = useState<string | null>(null);
  const [isReactionUpdating, setIsReactionUpdating] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [isSendingPrivateReply, setIsSendingPrivateReply] = useState(false);
  const [privateReplySent, setPrivateReplySent] = useState(false);
  const privateReplyInFlight = useRef(false);
  const [isViewersVisible, setIsViewersVisible] = useState(false);
  const [viewers, setViewers] = useState<MomentViewerRecord[]>([]);
  const [isViewersLoading, setIsViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState<string | null>(null);
  const resumeAfterViewersRef = useRef(false);
  const viewersRequestId = useRef(0);
  const viewersRef = useRef(viewers);
  const viewersAvatarRefreshAtRef = useRef(0);
  const realtimeRefreshVersionRef = useRef(realtimeRefreshVersion);
  const reactionSnapshotRef = useRef<{
    momentId: string;
    counts: Map<MomentReactionValue, number>;
  } | null>(null);
  const reducedMotionRef = useRef(true);
  const floatingReactionProgress = useRef(new Animated.Value(0)).current;
  const [readyMomentId, setReadyMomentId] = useState<string | null>(null);
  const [loadErrorMomentId, setLoadErrorMomentId] = useState<string | null>(
    null,
  );
  const progressRef = useRef(0);
  const didAdvanceRef = useRef(false);
  const recordedViewsRef = useRef(new Set<string>());
  const currentMoment = moments[currentIndex] ?? null;
  const canLoadMomentReactions = Boolean(
    currentMoment && !isLoading && (isOwner || isAuthorized),
  );
  const totalReactionCount = useMemo(
    () => reactions.reduce((total, reaction) => total + reaction.count, 0),
    [reactions],
  );
  const reactionPreview = useMemo(
    () =>
      reactions
        .filter((reaction) => reaction.count > 0)
        .sort(
          (left, right) =>
            right.count - left.count ||
            MOMENT_REACTIONS.findIndex(
              (reaction) => reaction.value === left.value,
            ) -
              MOMENT_REACTIONS.findIndex(
                (reaction) => reaction.value === right.value,
              ),
        )
        .slice(0, 3)
        .flatMap((reaction) => {
          const definition = MOMENT_REACTIONS.find(
            (item) => item.value === reaction.value,
          );
          return definition ? [{ ...definition, count: reaction.count }] : [];
        }),
    [reactions],
  );
  const hasReactionPreview =
    isOwner &&
    currentMoment !== null &&
    reactionSnapshotRef.current?.momentId === currentMoment.id &&
    totalReactionCount > 0;
  const floatingReactionOpacity = floatingReactionProgress.interpolate({
    inputRange: [0, 0.16, 1],
    outputRange: [0, 1, 0],
  });
  const floatingReactionTranslateY = floatingReactionProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [8, -28],
  });
  const isCurrentMomentReady =
    currentMoment?.mediaType === "text" ||
    (currentMoment !== null && readyMomentId === currentMoment.id);
  const currentMomentLoadFailed =
    currentMoment !== null && loadErrorMomentId === currentMoment.id;
  const canInteractWithCurrentMoment = Boolean(currentMoment && isAuthorized);
  const momentIds = moments.map((moment) => moment.id).join("|");
  const currentMomentId = useRef<string | null>(null);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const viewedAuthorId = useRef(author?.id ?? null);
  const markCurrentMomentReady = useCallback(() => {
    if (!currentMoment) return;
    setReadyMomentId(currentMoment.id);
    setLoadErrorMomentId(null);
  }, [currentMoment?.id]);
  const markCurrentMomentLoadFailed = useCallback(() => {
    if (currentMoment) setLoadErrorMomentId(currentMoment.id);
  }, [currentMoment?.id]);
  const animateIncomingReaction = useCallback(
    (value: MomentReactionValue) => {
      if (reducedMotionRef.current) return;
      const emoji = MOMENT_REACTIONS.find(
        (reaction) => reaction.value === value,
      )?.emoji;
      if (!emoji) return;
      floatingReactionProgress.stopAnimation();
      floatingReactionProgress.setValue(0);
      setFloatingReaction(emoji);
      Animated.timing(floatingReactionProgress, {
        toValue: 1,
        duration: 720,
        easing: Easing.out(Easing.quad),
        useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (finished) setFloatingReaction(null);
      });
    },
    [floatingReactionProgress],
  );
  const applyMomentReactions = useCallback(
    (momentId: string, nextReactions: MomentReaction[]) => {
      const previous = reactionSnapshotRef.current;
      if (isOwner && previous?.momentId === momentId) {
        const increased = nextReactions
          .map((reaction) => ({
            ...reaction,
            increase:
              reaction.count - (previous.counts.get(reaction.value) ?? 0),
          }))
          .filter((reaction) => reaction.increase > 0)
          .sort((left, right) => right.increase - left.increase);
        if (increased[0]) animateIncomingReaction(increased[0].value);
      }
      reactionSnapshotRef.current = {
        momentId,
        counts: new Map(
          nextReactions.map((reaction) => [
            reaction.value,
            reaction.count,
          ]),
        ),
      };
      setReactions(nextReactions);
    },
    [animateIncomingReaction, isOwner],
  );

  useEffect(() => {
    let active = true;
    const updateReducedMotion = (isReducedMotion: boolean) => {
      reducedMotionRef.current = isReducedMotion;
      if (isReducedMotion) {
        floatingReactionProgress.stopAnimation();
        setFloatingReaction(null);
      }
    };
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((isReducedMotion) => {
        if (active) updateReducedMotion(isReducedMotion);
      })
      .catch((error: unknown) => {
        console.error("Could not read the reduced-motion setting.", error);
      });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      updateReducedMotion,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, [floatingReactionProgress]);

  const refreshMomentViewers = useCallback(
    async (
      momentId: string,
      expiresAt: string,
      requestId: number,
      onFreshResponse?: () => void,
    ) => {
      try {
        const freshViewers = await getMomentViewers(momentId);
        if (viewersRequestId.current !== requestId) return;
        onFreshResponse?.();
        const shouldRefreshAvatarUrls =
          Date.now() - viewersAvatarRefreshAtRef.current >=
          MOMENT_FEED_REFRESH_MS;
        const nextViewers = shouldRefreshAvatarUrls
          ? freshViewers
          : preserveMomentViewerAvatarUrls(viewersRef.current, freshViewers);
        if (shouldRefreshAvatarUrls) {
          viewersAvatarRefreshAtRef.current = Date.now();
        }
        viewersRef.current = nextViewers;
        setViewers(nextViewers);
        setViewersError(null);
        try {
          await saveMomentViewersCache(
            userId,
            momentId,
            expiresAt,
            nextViewers,
          );
        } catch (cacheError) {
          console.error("Could not cache Moment viewers.", cacheError);
        }
      } catch (error) {
        if (viewersRequestId.current !== requestId) return;
        setViewersError(
          error instanceof Error
            ? error.message
            : "Moment viewers could not be loaded.",
        );
      } finally {
        if (viewersRequestId.current === requestId) {
          setIsViewersLoading(false);
        }
      }
    },
    [userId],
  );

  useLayoutEffect(() => {
    if (viewedAuthorId.current === (author?.id ?? null)) return;
    viewedAuthorId.current = author?.id ?? null;
    currentMomentId.current = null;
    const nextIndex =
      moments.length > 0 ? Math.min(startAtIndex, moments.length - 1) : 0;
    currentMomentId.current = moments[nextIndex]?.id ?? null;
    currentIndexRef.current = nextIndex;
    setCurrentIndex(nextIndex);
    scrollRef.current?.scrollTo({ x: nextIndex * width, animated: false });
  }, [author?.id, momentIds, startAtIndex, width]);

  useLayoutEffect(() => {
    const previousMomentIndex = currentMomentId.current
      ? moments.findIndex((moment) => moment.id === currentMomentId.current)
      : -1;
    const nextIndex =
      previousMomentIndex >= 0
        ? previousMomentIndex
        : moments.length > 0
          ? Math.min(startAtIndex, moments.length - 1)
          : 0;
    currentMomentId.current = moments[nextIndex]?.id ?? null;
    if (nextIndex !== currentIndexRef.current) setCurrentIndex(nextIndex);
    scrollRef.current?.scrollTo({ x: nextIndex * width, animated: false });
  }, [momentIds, startAtIndex, width]);

  useEffect(() => {
    const adjacentMoments = [
      moments[currentIndex - 1],
      moments[currentIndex + 1],
    ].filter((moment): moment is Moment => Boolean(moment));
    if (adjacentMoments.length === 0) return;
    void preloadMomentMediaCache(userId, adjacentMoments).catch(
      (cacheError: unknown) => {
        console.error("Could not preload adjacent Moment media.", cacheError);
      },
    );
  }, [currentIndex, momentIds, moments, userId]);

  useEffect(() => {
    setIsAudienceSelectorVisible(false);
    setIsDeleteConfirmationVisible(false);
    setIsActionMenuVisible(false);
    setDeleteError(null);
    setReportError(null);
    setIsPaused(false);
    setReactions([]);
    reactionSnapshotRef.current = null;
    floatingReactionProgress.stopAnimation();
    floatingReactionProgress.setValue(0);
    setFloatingReaction(null);
    setReplyDraft("");
    setPrivateReplySent(false);
    setInteractionError(null);
    viewersRequestId.current += 1;
    setIsViewersVisible(false);
    viewersRef.current = [];
    setViewers([]);
    viewersAvatarRefreshAtRef.current = 0;
    setViewersError(null);
    progressRef.current = 0;
    didAdvanceRef.current = false;
    setProgress(0);
  }, [currentMoment?.id, floatingReactionProgress]);

  useEffect(() => {
    if (realtimeRefreshVersionRef.current === realtimeRefreshVersion) return;
    realtimeRefreshVersionRef.current = realtimeRefreshVersion;
    if (!isViewersVisible || !isOwner || !currentMoment) return;
    const requestId = ++viewersRequestId.current;
    void refreshMomentViewers(
      currentMoment.id,
      currentMoment.expiresAt,
      requestId,
    );
  }, [
    currentMoment?.expiresAt,
    currentMoment?.id,
    isOwner,
    isViewersVisible,
    realtimeRefreshVersion,
    refreshMomentViewers,
  ]);

  useEffect(() => {
    if (!currentMoment || isLoading || isOwner || !isAuthorized) return;
    let isCurrent = true;
    const momentId = currentMoment.id;
    if (!recordedViewsRef.current.has(momentId)) {
      recordedViewsRef.current.add(momentId);
      void onRecordView(momentId).catch((cause: unknown) => {
        recordedViewsRef.current.delete(momentId);
        if (isCurrent) {
          setInteractionError(
            cause instanceof Error
              ? cause.message
              : "This Moment view could not be recorded.",
          );
        }
      });
    }
    return () => {
      isCurrent = false;
    };
  }, [currentMoment?.id, isAuthorized, isLoading, isOwner, onRecordView]);

  useEffect(() => {
    if (!currentMoment || !canLoadMomentReactions) return;
    let isCurrent = true;
    const momentId = currentMoment.id;
    void getMomentReactions(momentId)
      .then((nextReactions) => {
        if (isCurrent) applyMomentReactions(momentId, nextReactions);
      })
      .catch((cause: unknown) => {
        console.error("Could not load Moment reactions.", cause);
        if (isCurrent) {
          setInteractionError(
            cause instanceof Error
              ? cause.message
              : "Moment reactions could not be loaded.",
          );
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [
    applyMomentReactions,
    canLoadMomentReactions,
    currentMoment?.id,
    reactionRefreshVersion,
  ]);

  useEffect(() => {
    if (!currentMoment) return;
    const expiresIn = Date.parse(currentMoment.expiresAt) - Date.now();
    if (expiresIn <= 0) {
      onClose();
      return;
    }
    const timer = setTimeout(onClose, expiresIn);
    return () => clearTimeout(timer);
  }, [currentMoment, onClose]);

  const navigate = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0) {
        onNavigateAuthor(-1);
        return;
      }
      if (nextIndex >= moments.length) {
        if (!onNavigateAuthor(1)) onClose();
        return;
      }
      setReadyMomentId(null);
      setLoadErrorMomentId(null);
      currentMomentId.current = moments[nextIndex]?.id ?? null;
      currentIndexRef.current = nextIndex;
      setCurrentIndex(nextIndex);
      scrollRef.current?.scrollTo({ x: nextIndex * width, animated: true });
    },
    [moments, onClose, onNavigateAuthor, width],
  );

  const advance = useCallback(() => {
    if (currentIndex < moments.length - 1) {
      navigate(currentIndex + 1);
    } else if (!onNavigateAuthor(1)) {
      onClose();
    }
  }, [currentIndex, moments.length, navigate, onClose, onNavigateAuthor]);

  const updateProgress = useCallback((value: number) => {
    const next = Math.max(0, Math.min(1, value));
    progressRef.current = next;
    setProgress(next);
  }, []);

  useEffect(() => {
    if (
      !currentMoment ||
      !isCurrentMomentReady ||
      currentMoment.mediaType === "video" ||
      isPaused ||
      isActionMenuVisible ||
      isAudienceSelectorVisible ||
      isDeleteConfirmationVisible
    ) {
      return;
    }

    const timer = setInterval(() => {
      const next = Math.min(
        1,
        progressRef.current + MOMENT_PROGRESS_INTERVAL_MS / MOMENT_DISPLAY_MS,
      );
      updateProgress(next);
      if (next >= 1 && !didAdvanceRef.current) {
        didAdvanceRef.current = true;
        advance();
      }
    }, MOMENT_PROGRESS_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [
    advance,
    currentMoment,
    isCurrentMomentReady,
    isActionMenuVisible,
    isAudienceSelectorVisible,
    isDeleteConfirmationVisible,
    isPaused,
    updateProgress,
  ]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dx) > 24 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          gesture.dy > 24 && gesture.dy > Math.abs(gesture.dx) * 1.2,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 100) onClose();
          else if (
            Math.abs(gesture.dx) > 80 &&
            Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2
          ) {
            navigate(currentIndex + (gesture.dx < 0 ? 1 : -1));
          }
        },
      }),
    [currentIndex, navigate, onClose],
  );

  const confirmDelete = async () => {
    if (!currentMoment || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteMoment(currentMoment.id);
      setIsDeleteConfirmationVisible(false);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "The Moment could not be deleted.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleReaction = async (reaction: MomentReactionValue) => {
    if (!currentMoment || isOwner || !isAuthorized || isReactionUpdating)
      return;
    setIsReactionUpdating(true);
    setInteractionError(null);
    try {
      applyMomentReactions(
        currentMoment.id,
        await setMomentReaction(currentMoment.id, reaction),
      );
    } catch (cause) {
      setInteractionError(
        cause instanceof Error
          ? cause.message
          : "Your Moment reaction could not be saved.",
      );
    } finally {
      setIsReactionUpdating(false);
    }
  };

  const openViewers = () => {
    if (!currentMoment || !isOwner) return;
    const requestId = ++viewersRequestId.current;
    const cachedViewers = getCachedMomentViewersMemory(
      userId,
      currentMoment.id,
      currentMoment.expiresAt,
    );
    viewersRef.current = cachedViewers ?? [];
    viewersAvatarRefreshAtRef.current = 0;
    let hasFreshResponse = false;
    resumeAfterViewersRef.current = !isPaused;
    setIsPaused(true);
    setIsViewersVisible(true);
    setViewers(cachedViewers ?? []);
    setIsViewersLoading(cachedViewers === null);
    setViewersError(null);
    void getCachedMomentViewers(
      userId,
      currentMoment.id,
      currentMoment.expiresAt,
    )
      .then((savedViewers) => {
        if (
          viewersRequestId.current !== requestId ||
          hasFreshResponse ||
          savedViewers === null
        ) {
          return;
        }
        viewersRef.current = savedViewers;
        setViewers(savedViewers);
        setIsViewersLoading(false);
      })
      .catch((cacheError: unknown) => {
        console.error("Could not read cached Moment viewers.", cacheError);
      });
    void refreshMomentViewers(
      currentMoment.id,
      currentMoment.expiresAt,
      requestId,
      () => {
        hasFreshResponse = true;
      },
    );
  };

  const closeViewers = () => {
    viewersRequestId.current += 1;
    setIsViewersVisible(false);
    if (resumeAfterViewersRef.current) setIsPaused(false);
    resumeAfterViewersRef.current = false;
  };

  const submitPrivateReply = async () => {
    if (!currentMoment || !replyDraft.trim()) return;
    if (privateReplyInFlight.current) return;
    if (!isAuthorized) {
      setInteractionError("This Moment is still being verified.");
      return;
    }
    if (!canReplyToAuthor(currentMoment.authorId)) {
      setInteractionError(
        "Private replies are available only in active chats.",
      );
      return;
    }
    const replyingMomentId = currentMoment.id;
    privateReplyInFlight.current = true;
    setIsSendingPrivateReply(true);
    setPrivateReplySent(false);
    setInteractionError(null);
    try {
      await onReplyPrivately(currentMoment.authorId, replyDraft.trim(), {
        momentId: replyingMomentId,
        authorId: currentMoment.authorId,
        mediaType: currentMoment.mediaType,
        caption: currentMoment.caption,
        expiresAt: currentMoment.expiresAt,
      });
      if (currentMomentId.current === replyingMomentId) {
        setReplyDraft("");
        setPrivateReplySent(true);
        setIsPaused(false);
      }
    } catch (error) {
      if (currentMomentId.current === replyingMomentId) {
        setInteractionError(
          error instanceof Error
            ? error.message
            : "Your reply could not be sent. Please try again.",
        );
      }
    } finally {
      privateReplyInFlight.current = false;
      setIsSendingPrivateReply(false);
    }
  };

  return (
    <View style={styles.viewerRoot} {...panResponder.panHandlers}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        scrollEnabled={moments.length > 1}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(event) => {
          const nextIndex = Math.round(
            event.nativeEvent.contentOffset.x / width,
          );
          if (nextIndex !== currentIndex) {
            setReadyMomentId(null);
            setLoadErrorMomentId(null);
          }
          currentMomentId.current = moments[nextIndex]?.id ?? null;
          currentIndexRef.current = nextIndex;
          setCurrentIndex(nextIndex);
        }}
        style={styles.viewerPager}
      >
        {moments.map((moment, index) => (
          <View key={moment.id} style={{ width, height }}>
            {index === currentIndex ? (
              moment.mediaType === "text" ? (
                <View style={styles.textMomentViewer}>
                  <Text style={styles.textMomentViewerText}>
                    {moment.caption}
                  </Text>
                </View>
              ) : moment.mediaType === "image" && moment.mediaUrl ? (
                <MomentImage
                  accessibilityLabel={`${moment.displayName}'s Moment`}
                  uri={moment.mediaUrl}
                  headers={moment.mediaHeaders ?? undefined}
                  userId={userId}
                  moment={moment}
                  style={styles.media}
                  onLoad={markCurrentMomentReady}
                  onError={markCurrentMomentLoadFailed}
                />
              ) : moment.mediaUrl ? (
                <MomentVideo
                  uri={moment.mediaUrl}
                  headers={moment.mediaHeaders ?? undefined}
                  userId={userId}
                  moment={moment}
                  shouldPlay={
                    isCurrentMomentReady && !isPaused && !isActionMenuVisible
                  }
                  onProgress={updateProgress}
                  onEnd={advance}
                  onReady={markCurrentMomentReady}
                  onError={markCurrentMomentLoadFailed}
                />
              ) : null
            ) : null}
          </View>
        ))}
      </ScrollView>

      {currentMoment && !isActionMenuVisible && !isAudienceSelectorVisible ? (
        <View pointerEvents="box-none" style={styles.viewerTapZones}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous Moment"
            accessibilityState={{
              disabled: currentIndex === 0 && !hasPreviousAuthor,
            }}
            disabled={currentIndex === 0 && !hasPreviousAuthor}
            onPress={() => navigate(currentIndex - 1)}
            style={styles.viewerTapZone}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              currentIndex === moments.length - 1 && !hasNextAuthor
                ? "Close Moments"
                : "Next Moment"
            }
            onPress={advance}
            style={styles.viewerTapZone}
          />
        </View>
      ) : null}

      <View
        pointerEvents="box-none"
        style={[styles.viewerHeader, { paddingTop: insets.top + 8 }]}
      >
        {moments.length > 0 ? (
          <View style={styles.progressRow}>
            {moments.map((moment, index) => {
              const value =
                index < currentIndex
                  ? 1
                  : index === currentIndex
                    ? progress
                    : 0;
              return (
                <View key={moment.id} style={styles.progressTrack}>
                  <View
                    style={[styles.progressFill, { width: `${value * 100}%` }]}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
        <View style={styles.viewerIdentity}>
          {author?.avatarUrl ? (
            <VeyraImage
              accessibilityLabel={`${author.displayName}'s profile picture`}
              source={{ uri: author.avatarUrl }}
              style={styles.viewerAvatar}
            />
          ) : null}
          <View style={styles.viewerAuthorCopy}>
            <Text style={styles.viewerAuthor}>
              {currentMoment?.displayName ?? author?.displayName ?? "Moments"}
            </Text>
            <Text style={styles.viewerExpiry}>
              {currentMoment
                ? formatElapsed(currentMoment.createdAt)
                : "Only eligible members can view"}
            </Text>
            {isOwner && currentMoment?.audience ? (
              <Text numberOfLines={1} style={styles.viewerAudience}>
                {getAudienceLabel(currentMoment.audience)}
              </Text>
            ) : null}
          </View>
          <View style={styles.viewerActions}>
            {isOwner && currentMoment ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Viewers"
                onPress={() => void openViewers()}
                style={styles.iconButton}
              >
                <Eye color="#FFFFFF" size={19} />
              </Pressable>
            ) : null}
            {currentMoment && (isOwner || isAuthorized) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isPaused ? "Resume Moment" : "Pause Moment"}
                onPress={() => setIsPaused((paused) => !paused)}
                style={styles.iconButton}
              >
                {isPaused ? (
                  <Play color="#FFFFFF" size={18} />
                ) : (
                  <Pause color="#FFFFFF" size={18} />
                )}
              </Pressable>
            ) : null}
            {currentMoment ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Moment actions"
                onPress={() => setIsActionMenuVisible(true)}
                style={styles.iconButton}
              >
                <MoreVertical color="#FFFFFF" size={21} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Moment viewer"
              onPress={onClose}
              style={styles.iconButton}
            >
              <X color="#FFFFFF" size={22} />
            </Pressable>
          </View>
        </View>
      </View>

      {currentMoment?.mediaType !== "text" && currentMoment?.caption ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.viewerCaption,
            {
              bottom:
                insets.bottom +
                (isOwner ? (hasReactionPreview ? 80 : 24) : 126),
              paddingBottom: 14,
            },
          ]}
        >
          <Text style={styles.viewerCaptionText}>{currentMoment.caption}</Text>
        </View>
      ) : null}

      {hasReactionPreview ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${totalReactionCount} reactions. Top reactions: ${reactionPreview
            .map((reaction) => reaction.label)
            .join(", ")}. Open viewers.`}
          accessibilityHint="Open Moment viewers"
          onPress={() => void openViewers()}
          style={[
            styles.momentReactionPreview,
            { bottom: insets.bottom + 18 },
          ]}
        >
          {reactionPreview.map((reaction) => (
            <Text
              key={reaction.value}
              style={styles.momentReactionPreviewEmoji}
            >
              {reaction.emoji}
            </Text>
          ))}
          <Text style={styles.momentReactionPreviewCount}>
            {totalReactionCount}
          </Text>
        </Pressable>
      ) : null}

      {isOwner && floatingReaction ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.floatingReactionPreview,
            {
              bottom: insets.bottom + 74,
              opacity: floatingReactionOpacity,
              transform: [{ translateY: floatingReactionTranslateY }],
            },
          ]}
        >
          <Text style={styles.floatingReactionEmoji}>{floatingReaction}</Text>
        </Animated.View>
      ) : null}

      {author && !isOwner ? (
        <View
          style={[
            styles.viewerInteractionBar,
            { paddingBottom: insets.bottom + 12 },
          ]}
        >
          <View style={styles.momentReactions}>
            {MOMENT_REACTIONS.map((reaction) => {
              const savedReaction = reactions.find(
                (item) => item.value === reaction.value,
              );
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${reaction.label}${savedReaction ? `, ${savedReaction.count} reactions` : ""}`}
                  accessibilityState={{
                    selected: savedReaction?.reactedByMe ?? false,
                    disabled:
                      !canInteractWithCurrentMoment || isReactionUpdating,
                  }}
                  disabled={
                    !canInteractWithCurrentMoment || isReactionUpdating
                  }
                  key={reaction.value}
                  onPress={() => void handleReaction(reaction.value)}
                  style={[
                    styles.momentReactionButton,
                    savedReaction?.reactedByMe &&
                      styles.momentReactionButtonSelected,
                    !canInteractWithCurrentMoment &&
                      styles.momentInteractionDisabled,
                  ]}
                >
                  <Text style={styles.momentReactionEmoji}>
                    {reaction.emoji}
                  </Text>
                  {savedReaction ? (
                    <Text style={styles.momentReactionCount}>
                      {savedReaction.count}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          {canReplyToAuthor(author.id) ? (
            <View style={styles.privateReplyRow}>
              <TextInput
                accessibilityLabel="Write a private reply"
                editable={
                  canInteractWithCurrentMoment &&
                  !isReactionUpdating &&
                  !isSendingPrivateReply
                }
                maxLength={2000}
                onChangeText={(text) => {
                  setReplyDraft(text);
                  setPrivateReplySent(false);
                  setInteractionError(null);
                }}
                onFocus={() => setIsPaused(true)}
                onSubmitEditing={submitPrivateReply}
                placeholder="Reply privately in Chat..."
                placeholderTextColor="#C4B9C9"
                returnKeyType="send"
                value={replyDraft}
                style={styles.privateReplyInput}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send private reply"
                disabled={
                  !replyDraft.trim() ||
                  !canInteractWithCurrentMoment ||
                  isSendingPrivateReply
                }
                onPress={() => void submitPrivateReply()}
                style={[
                  styles.privateReplyButton,
                  (!replyDraft.trim() ||
                    !canInteractWithCurrentMoment ||
                    isSendingPrivateReply) &&
                    styles.privateReplyButtonDisabled,
                ]}
              >
                {isSendingPrivateReply ? (
                  <VeyraLoader
                    size={12}
                    imageWidth={16}
                    imageHeight={16}
                    imageMarginBottom={0}
                    loaderShown={false}
                  />
                ) : (
                  <MessageCircle color="#FFFFFF" size={18} />
                )}
              </Pressable>
            </View>
          ) : (
            <Text style={styles.privateReplyUnavailable}>
              Private replies are available only in active chats.
            </Text>
          )}
          {interactionError ? (
            <Text accessibilityRole="alert" style={styles.interactionError}>
              {interactionError}
            </Text>
          ) : null}
          {privateReplySent ? (
            <Text accessibilityRole="text" style={styles.interactionSuccess}>
              Reply sent in Messages.
            </Text>
          ) : null}
        </View>
      ) : null}

      {isLoading ||
      (error && moments.length === 0) ||
      (currentMoment && !isCurrentMomentReady && !currentMomentLoadFailed) ? (
        <View style={styles.viewerMessage}>
          {isLoading ||
          (currentMoment &&
            !isCurrentMomentReady &&
            !currentMomentLoadFailed) ? (
            <VeyraLoader
              size="small"
              imageWidth={56}
              imageHeight={56}
              imageMarginBottom={0}
              loaderShown={false}
              label="Loading Moment"
            />
          ) : (
            <>
              <Text accessibilityRole="alert" style={styles.viewerError}>
                {currentMomentLoadFailed
                  ? "This Moment could not be loaded."
                  : error}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={currentMomentLoadFailed ? onClose : onRetry}
                style={styles.retryButton}
              >
                <Text style={styles.retryText}>
                  {currentMomentLoadFailed ? "Close" : "Try again"}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}
      {error && moments.length > 0 ? (
        <View pointerEvents="none" style={styles.viewerRefreshNotice}>
          <Text accessibilityRole="alert" style={styles.viewerError}>
            {error}
          </Text>
        </View>
      ) : null}

      {deleteError ? (
        <View style={styles.deleteError}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {deleteError}
          </Text>
        </View>
      ) : null}

      {isAudienceSelectorVisible && currentMoment ? (
        <View style={styles.fullscreenOverlay}>
          <MomentAudienceSelector
            colors={colors}
            initialAudience={currentMoment.audience ?? DEFAULT_MOMENT_AUDIENCE}
            onCancel={() => setIsAudienceSelectorVisible(false)}
            onSave={async (audience) => {
              await onUpdateAudience(currentMoment.id, audience);
              setIsAudienceSelectorVisible(false);
            }}
          />
        </View>
      ) : null}

      {isActionMenuVisible && currentMoment ? (
        <View style={styles.actionMenuOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Moment actions"
            onPress={() => setIsActionMenuVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[styles.actionMenu, { paddingBottom: insets.bottom + 16 }]}
          >
            <View style={styles.actionMenuHandle} />
            <Text style={styles.actionMenuTitle}>Moment actions</Text>
            {isOwner ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIsActionMenuVisible(false);
                    setIsAudienceSelectorVisible(true);
                  }}
                  style={styles.actionMenuButton}
                >
                  <Users color="#FFFFFF" size={18} />
                  <Text style={styles.actionMenuButtonText}>
                    Change audience
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIsActionMenuVisible(false);
                    setIsDeleteConfirmationVisible(true);
                  }}
                  style={styles.actionMenuButton}
                >
                  <Trash2 color="#F4A6A9" size={18} />
                  <Text style={styles.actionMenuDestructiveText}>
                    Delete Moment
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.actionMenuHint}>
                  Reporting also blocks this creator.
                </Text>
                {REPORT_REASONS.map((reason) => (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isReporting}
                    key={reason.value}
                    onPress={async () => {
                      setIsReporting(true);
                      setReportError(null);
                      try {
                        await onReportAuthor(
                          currentMoment.authorId,
                          reason.value,
                        );
                      } catch (reportFailure) {
                        setReportError(
                          reportFailure instanceof Error
                            ? reportFailure.message
                            : "The report could not be submitted.",
                        );
                      } finally {
                        setIsReporting(false);
                      }
                    }}
                    style={styles.actionMenuButton}
                  >
                    {isReporting ? (
                      <VeyraLoader
                        size={12}
                        imageWidth={16}
                        imageHeight={16}
                        imageMarginBottom={0}
                        loaderShown={false}
                      />
                    ) : null}
                    <Text style={styles.actionMenuButtonText}>
                      {reason.label}
                    </Text>
                  </Pressable>
                ))}
                {reportError ? (
                  <Text accessibilityRole="alert" style={styles.errorText}>
                    {reportError}
                  </Text>
                ) : null}
              </>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => setIsActionMenuVisible(false)}
              style={styles.actionMenuCancel}
            >
              <Text style={styles.actionMenuCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isViewersVisible && currentMoment ? (
        <View style={styles.viewerListOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close viewer list"
            onPress={closeViewers}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.viewerListPanel,
              { paddingBottom: insets.bottom + 16 },
            ]}
          >
            <View style={styles.actionMenuHandle} />
            <Text style={styles.actionMenuTitle}>Moment viewers</Text>
            {viewersError && viewers.length > 0 ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                Could not refresh viewers: {viewersError}
              </Text>
            ) : null}
            {viewers.length === 0 && isViewersLoading ? (
              <VeyraLoader
                size={12}
                imageWidth={16}
                imageHeight={16}
                imageMarginBottom={0}
                loaderShown={false}
              />
            ) : viewers.length === 0 && viewersError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {viewersError}
              </Text>
            ) : viewers.length === 0 ? (
              <Text style={styles.actionMenuHint}>
                No one has viewed this Moment yet.
              </Text>
            ) : (
              <ScrollView
                style={styles.viewerList}
                contentContainerStyle={styles.viewerListContent}
              >
                {viewers.map((viewer, index) => {
                  const reaction = MOMENT_REACTIONS.find(
                    (item) => item.value === viewer.reaction,
                  );
                  return (
                    <View
                      key={`${viewer.viewedAt}-${index}`}
                      style={styles.viewerListItem}
                    >
                      {viewer.avatarUrl ? (
                        <VeyraImage
                          accessibilityLabel={`${viewer.displayName}'s profile picture`}
                          source={{ uri: viewer.avatarUrl }}
                          style={styles.viewerListAvatar}
                        />
                      ) : (
                        <View style={styles.viewerListAvatarFallback}>
                          <Text style={styles.viewerListInitial}>
                            {viewer.displayName.slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <Text numberOfLines={1} style={styles.viewerListName}>
                        {viewer.displayName}
                      </Text>
                      <Text style={styles.viewerListTime}>
                        {formatElapsed(viewer.viewedAt)}
                      </Text>
                      {reaction ? (
                        <Text
                          accessibilityLabel={`${reaction.label} reaction`}
                          style={styles.viewerListReaction}
                        >
                          {reaction.emoji}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={closeViewers}
              style={styles.actionMenuCancel}
            >
              <Text style={styles.actionMenuCancelText}>Close</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isDeleteConfirmationVisible && currentMoment ? (
        <View style={styles.deleteConfirmOverlay}>
          <View style={styles.deleteConfirmPanel}>
            <Text style={styles.deleteConfirmTitle}>Delete this Moment?</Text>
            <Text style={styles.deleteConfirmText}>
              It will no longer be available to anyone.
            </Text>
            <View style={styles.deleteConfirmActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDeleting}
                onPress={() => setIsDeleteConfirmationVisible(false)}
                style={styles.deleteCancelButton}
              >
                <Text style={styles.deleteCancelText}>Keep Moment</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isDeleting }}
                disabled={isDeleting}
                onPress={() => void confirmDelete()}
                style={styles.deleteConfirmButton}
              >
                {isDeleting ? (
                  <VeyraLoader
                    size={12}
                    imageWidth={16}
                    imageHeight={16}
                    imageMarginBottom={0}
                    loaderShown={false}
                  />
                ) : (
                  <Text style={styles.deleteConfirmButtonText}>Delete</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function MomentVideo({
  uri,
  headers,
  userId,
  moment,
  shouldPlay = true,
  onProgress,
  onEnd,
  onReady,
  onError,
}: {
  uri: string;
  headers?: Record<string, string>;
  userId?: string;
  moment?: Pick<Moment, "id" | "mediaType" | "expiresAt">;
  shouldPlay?: boolean;
  onProgress?: (progress: number) => void;
  onEnd?: () => void;
  onReady?: () => void;
  onError?: () => void;
}) {
  const { uri: mediaUri, error } = useAuthorizedMediaUri(
    uri,
    headers,
    userId,
    moment,
  );
  const source = useMemo(
    () => (mediaUri ? { uri: mediaUri } : null),
    [mediaUri],
  );
  const player = useVideoPlayer(source, (videoPlayer) => {
    videoPlayer.loop = false;
  });
  const onProgressRef = useRef(onProgress);
  const onEndRef = useRef(onEnd);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onProgressRef.current = onProgress;
    onEndRef.current = onEnd;
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
  }, [onEnd, onError, onProgress, onReady]);

  useEffect(() => {
    if (shouldPlay) {
      player.play();
    } else {
      player.pause();
    }
  }, [player, shouldPlay]);

  useEffect(() => {
    player.timeUpdateEventInterval = 0.1;
    const timeSubscription = player.addListener("timeUpdate", (event) => {
      if (player.duration > 0) {
        onProgressRef.current?.(event.currentTime / player.duration);
      }
    });
    const endSubscription = player.addListener("playToEnd", () => {
      onEndRef.current?.();
    });
    return () => {
      timeSubscription.remove();
      endSubscription.remove();
    };
  }, [player]);

  useEffect(() => {
    if (error) {
      onErrorRef.current?.();
      return;
    }
    if (!mediaUri) return;
    const handleStatus = (status: string) => {
      if (status === "readyToPlay") onReadyRef.current?.();
      if (status === "error") onErrorRef.current?.();
    };
    handleStatus(player.status);
    const statusSubscription = player.addListener(
      "statusChange",
      ({ status }) => handleStatus(status),
    );
    return () => statusSubscription.remove();
  }, [error, mediaUri, player]);

  return (
    <View style={videoStyles.video}>
      {mediaUri ? (
        <VideoView
          player={player}
          nativeControls={false}
          contentFit="contain"
          style={StyleSheet.absoluteFill}
        />
      ) : error ? (
        <Text style={videoStyles.error}>This Moment video could not load.</Text>
      ) : (
        <VeyraLoader
          size="small"
          imageWidth={48}
          imageHeight={48}
          imageMarginBottom={0}
          loaderShown={false}
          label="Loading Moment"
        />
      )}
    </View>
  );
}

function MomentImage({
  uri,
  headers,
  userId,
  moment,
  style,
  accessibilityLabel,
  onLoad,
  onError,
}: {
  uri: string;
  headers?: Record<string, string>;
  userId: string;
  moment: Pick<Moment, "id" | "mediaType" | "expiresAt">;
  style: ReturnType<typeof createStyles>["media"];
  accessibilityLabel: string;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const { uri: mediaUri, error } = useAuthorizedMediaUri(
    uri,
    headers,
    userId,
    moment,
  );
  useEffect(() => {
    if (error) onError?.();
  }, [error, onError]);
  if (!mediaUri) {
    return (
      <View style={[style, videoStyles.mediaPlaceholder]}>
        {error ? (
          <Text style={videoStyles.error}>
            This Moment image could not load.
          </Text>
        ) : (
          <VeyraLoader
            size="small"
            imageWidth={48}
            imageHeight={48}
            imageMarginBottom={0}
            loaderShown={false}
            label="Loading Moment"
          />
        )}
      </View>
    );
  }
  return (
    <VeyraImage
      accessibilityLabel={accessibilityLabel}
      source={{
        uri: mediaUri,
        headers: Platform.OS === "web" ? undefined : headers,
      }}
      resizeMode="contain"
      style={style}
      onLoad={onLoad}
      onError={onError}
    />
  );
}

function useAuthorizedMediaUri(
  uri: string,
  headers?: Record<string, string>,
  userId?: string,
  moment?: Pick<Moment, "id" | "mediaType" | "expiresAt">,
): { uri: string | null; error: boolean } {
  const [mediaUri, setMediaUri] = useState<string | null>(() =>
    headers && userId && moment
      ? getCachedMomentMediaMemoryUri(userId, moment.id)
      : uri,
  );
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!headers || !userId || !moment) {
      setMediaUri(uri);
      setError(false);
      return;
    }

    let cancelled = false;
    setMediaUri(getCachedMomentMediaMemoryUri(userId, moment.id));
    setError(false);

    void getCachedMomentMediaUri(userId, moment, uri, headers)
      .then((cachedUri) => {
        if (!cancelled) setMediaUri(cachedUri);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [headers, moment, uri, userId]);

  return { uri: mediaUri, error };
}

function formatElapsed(value: string): string {
  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(value)) / 60000),
  );
  if (elapsedMinutes < 1) return "Just now";
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  return `${Math.floor(elapsedHours / 24)}d ago`;
}

function getAudienceLabel(audience: MomentAudience): string {
  switch (audience.mode) {
    case "everyone":
      return "Everyone";
    case "matches":
      return "My Matches";
    case "chosen":
      return `People I Choose (${audience.members.length})`;
    case "hide_from":
      return audience.members.length
        ? `Everyone except ${audience.members.length}`
        : "Everyone";
  }
}

function haveSameMomentAuthors(
  current: MomentAuthor[],
  next: MomentAuthor[],
): boolean {
  return (
    current.length === next.length &&
    current.every((author, index) => {
      const candidate = next[index];
      return (
        candidate !== undefined &&
        author.authorId === candidate.authorId &&
        author.displayName === candidate.displayName &&
        author.isOwn === candidate.isOwn &&
        author.momentCount === candidate.momentCount &&
        author.latestMomentAt === candidate.latestMomentAt &&
        author.viewedStatuses.length === candidate.viewedStatuses.length &&
        author.viewedStatuses.every(
          (status, statusIndex) =>
            status === candidate.viewedStatuses[statusIndex],
        )
      );
    })
  );
}

function preserveMomentViewerAvatarUrls(
  current: MomentViewerRecord[],
  next: MomentViewerRecord[],
): MomentViewerRecord[] {
  const currentByViewer = new Map(
    current.map((viewer) => [
      JSON.stringify([viewer.displayName, viewer.viewedAt]),
      viewer,
    ]),
  );
  return next.map((viewer) => {
    const previous = currentByViewer.get(
      JSON.stringify([viewer.displayName, viewer.viewedAt]),
    );
    if (!previous?.avatarUrl || !viewer.avatarUrl) return viewer;
    const previousPhoto = previous.avatarUrl.split("?")[0];
    const nextPhoto = viewer.avatarUrl.split("?")[0];
    return previousPhoto === nextPhoto
      ? { ...viewer, avatarUrl: previous.avatarUrl }
      : viewer;
  });
}

function reconcileMoments(current: Moment[], next: Moment[]): Moment[] {
  const currentById = new Map(current.map((moment) => [moment.id, moment]));
  const unchanged =
    current.length === next.length &&
    current.every(
      (moment, index) =>
        next[index] !== undefined && haveSameMomentContent(moment, next[index]),
    );
  if (unchanged) return current;

  return next.map((moment) => {
    const previous = currentById.get(moment.id);
    return previous && haveSameMomentContent(previous, moment)
      ? previous
      : moment;
  });
}

function haveSameMomentContent(left: Moment, right: Moment): boolean {
  const audiencesMatch =
    left.audience?.mode === right.audience?.mode &&
    (left.audience?.members.length ?? 0) ===
      (right.audience?.members.length ?? 0) &&
    (left.audience?.members ?? []).every(
      (member, index) =>
        member.userId === right.audience?.members[index]?.userId &&
        member.displayName === right.audience?.members[index]?.displayName,
    );
  return (
    left.id === right.id &&
    left.authorId === right.authorId &&
    left.displayName === right.displayName &&
    left.mediaType === right.mediaType &&
    left.caption === right.caption &&
    left.createdAt === right.createdAt &&
    left.expiresAt === right.expiresAt &&
    audiencesMatch
  );
}

const videoStyles = StyleSheet.create({
  video: {
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    width: "100%",
    backgroundColor: "#17131B",
  },
  mediaPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
  },
  error: {
    color: "#FFFFFF",
    fontSize: 14,
    textAlign: "center",
  },
});

function createStyles(colors: SystemColors) {
  return StyleSheet.create({
    pageRoot: {
      flex: 1,
      backgroundColor: colors.background,
    },
    pageHeader: {
      minHeight: 76,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    pageBackButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 21,
      backgroundColor: colors.surface,
    },
    pageHeaderCopy: {
      flex: 1,
    },
    pageTitle: {
      color: colors.text,
      fontSize: 20,
      fontWeight: "700",
    },
    pageSubtitle: {
      marginTop: 3,
      color: colors.textSecondary,
      fontSize: 11,
    },
    pageHeaderSpacer: {
      width: 42,
    },
    pageContent: {
      flex: 1,
      paddingTop: 10,
    },
    addActionsLayer: {
      ...StyleSheet.absoluteFill,
      zIndex: 3,
      elevation: 3,
    },
    addActionsDock: {
      position: "absolute",
      right: 20,
      alignItems: "flex-end",
      gap: 12,
    },
    addActionsMenu: {
      minWidth: 168,
      gap: 3,
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 18,
      backgroundColor: colors.surface,
      shadowColor: "#17131B",
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.22,
      shadowRadius: 12,
      elevation: 7,
    },
    addActionButton: {
      minHeight: 46,
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
      paddingHorizontal: 11,
      borderRadius: 12,
    },
    addActionText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: "600",
    },
    addMomentButton: {
      width: 58,
      height: 58,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 29,
      backgroundColor: colors.primary,
      shadowColor: "#17131B",
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.3,
      shadowRadius: 10,
      elevation: 8,
    },
    fullscreenOverlay: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 2,
      elevation: 2,
      backgroundColor: "#17131B",
    },
    composerRoot: {
      flex: 1,
      backgroundColor: "#17131B",
    },
    composerHeader: {
      minHeight: 65,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
    },
    iconButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 20,
      backgroundColor: "rgba(255,255,255,0.12)",
    },
    composerTitle: {
      color: "#FFFFFF",
      fontSize: 16,
      fontWeight: "700",
    },
    draftNavigation: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    composerMedia: {
      flex: 1,
      minHeight: 0,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
    },
    composerTapNavigation: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      flexDirection: "row",
      zIndex: 1,
    },
    composerTapZone: {
      flex: 1,
    },
    textMomentPreview: {
      flex: 1,
      width: "100%",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 32,
      backgroundColor: "#35273A",
    },
    textMomentPreviewText: {
      color: "#FFFFFF",
      fontSize: 25,
      fontWeight: "600",
      lineHeight: 35,
      textAlign: "center",
    },
    media: {
      flex: 1,
      width: "100%",
      backgroundColor: "#17131B",
    },
    captionPanel: {
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 13,
      backgroundColor: "#211B25",
    },
    captionInput: {
      minHeight: 48,
      maxHeight: 110,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: "rgba(255,255,255,0.2)",
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingTop: 12,
      paddingBottom: 10,
      color: "#FFFFFF",
      fontSize: 14,
      textAlignVertical: "top",
    },
    captionFooter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    audienceButton: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 11,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: "rgba(255,255,255,0.2)",
      borderRadius: 12,
      backgroundColor: "rgba(255,255,255,0.06)",
    },
    audienceButtonText: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "600",
    },
    audienceChangeText: {
      color: "#F6DCE5",
      fontSize: 11,
      fontWeight: "700",
    },
    characterCount: {
      color: "#BEB4C5",
      fontSize: 10,
    },
    expiryNote: {
      flex: 1,
      color: "#D8C8D4",
      fontSize: 10,
      textAlign: "right",
    },
    errorText: {
      color: "#F4A6A9",
      fontSize: 12,
      lineHeight: 17,
    },
    shareButton: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      borderRadius: 16,
      backgroundColor: "#D77A90",
    },
    shareButtonText: {
      color: colors.textInverse,
      fontSize: 14,
      fontWeight: "700",
    },
    pressed: {
      opacity: 0.76,
    },
    viewerRoot: {
      flex: 1,
      backgroundColor: "#17131B",
    },
    viewerPager: {
      flex: 1,
    },
    viewerTapZones: {
      ...StyleSheet.absoluteFill,
      flexDirection: "row",
      zIndex: 1,
    },
    viewerTapZone: {
      flex: 1,
    },
    viewerHeader: {
      position: "absolute",
      zIndex: 2,
      top: 0,
      left: 0,
      right: 0,
      gap: 11,
      paddingHorizontal: 15,
      paddingBottom: 13,
      backgroundColor: "rgba(23,19,27,0.68)",
    },
    progressRow: {
      flexDirection: "row",
      gap: 4,
    },
    progressTrack: {
      flex: 1,
      height: 3,
      borderRadius: 2,
      backgroundColor: "rgba(255,255,255,0.38)",
      overflow: "hidden",
    },
    progressFill: {
      height: "100%",
      backgroundColor: "#F6DCE5",
    },
    textMomentViewer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 36,
      backgroundColor: "#35273A",
    },
    textMomentViewerText: {
      color: "#FFFFFF",
      fontSize: 28,
      fontWeight: "600",
      lineHeight: 39,
      textAlign: "center",
    },
    viewerIdentity: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    viewerActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    viewerAvatar: {
      width: 34,
      height: 34,
      borderRadius: 17,
    },
    viewerAuthorCopy: {
      flex: 1,
    },
    viewerAuthor: {
      color: "#FFFFFF",
      fontSize: 13,
      fontWeight: "700",
    },
    viewerExpiry: {
      color: "#E2D9E3",
      fontSize: 10,
      marginTop: 2,
    },
    viewerAudience: {
      color: "#F6DCE5",
      fontSize: 10,
      marginTop: 2,
    },
    viewerCaption: {
      position: "absolute",
      zIndex: 2,
      right: 0,
      left: 0,
      paddingHorizontal: 20,
      paddingTop: 38,
      backgroundColor: "rgba(23,19,27,0.76)",
    },
    viewerCaptionText: {
      color: "#FFFFFF",
      fontSize: 15,
      lineHeight: 21,
      textAlign: "center",
    },
    momentReactionPreview: {
      position: "absolute",
      zIndex: 4,
      left: 16,
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: "rgba(215,122,144,0.6)",
      borderRadius: 22,
      backgroundColor: "rgba(23,19,27,0.88)",
      shadowColor: "#000000",
      shadowOpacity: 0.22,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
      elevation: 5,
    },
    momentReactionPreviewEmoji: {
      fontSize: 17,
    },
    momentReactionPreviewCount: {
      color: "#FFF8F0",
      fontSize: 13,
      fontWeight: "700",
      marginLeft: 2,
    },
    floatingReactionPreview: {
      position: "absolute",
      zIndex: 5,
      left: 42,
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(215,122,144,0.6)",
      borderRadius: 20,
      backgroundColor: "rgba(23,19,27,0.84)",
    },
    floatingReactionEmoji: {
      fontSize: 20,
    },
    viewerInteractionBar: {
      position: "absolute",
      zIndex: 2,
      right: 0,
      bottom: 0,
      left: 0,
      gap: 9,
      paddingHorizontal: 14,
      paddingTop: 10,
      backgroundColor: "rgba(23,19,27,0.84)",
    },
    momentReactions: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 6,
    },
    momentReactionButton: {
      minWidth: 42,
      minHeight: 38,
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      paddingHorizontal: 4,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.18)",
      borderRadius: 19,
      backgroundColor: "rgba(255,255,255,0.08)",
    },
    momentReactionButtonSelected: {
      borderColor: "#F6DCE5",
      backgroundColor: "rgba(246,220,229,0.2)",
    },
    momentInteractionDisabled: {
      opacity: 0.5,
    },
    momentReactionEmoji: {
      fontSize: 17,
    },
    momentReactionCount: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "700",
    },
    privateReplyRow: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingLeft: 14,
      paddingRight: 4,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.24)",
      borderRadius: 22,
      backgroundColor: "rgba(255,255,255,0.08)",
    },
    privateReplyInput: {
      flex: 1,
      minHeight: 40,
      paddingVertical: 8,
      color: "#FFFFFF",
      fontSize: 13,
    },
    privateReplyButton: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 17,
      backgroundColor: "#D77A90",
    },
    privateReplyButtonDisabled: {
      opacity: 0.5,
    },
    privateReplyUnavailable: {
      color: "#E2D9E3",
      fontSize: 11,
      textAlign: "center",
    },
    interactionError: {
      color: "#F4A6A9",
      fontSize: 11,
      textAlign: "center",
    },
    interactionSuccess: {
      color: "#B8E8C8",
      fontSize: 11,
      textAlign: "center",
    },
    viewerMessage: {
      position: "absolute",
      top: "45%",
      left: 24,
      right: 24,
      alignItems: "center",
      gap: 10,
      padding: 18,
      borderRadius: 18,
      backgroundColor: "rgba(23,19,27,0.9)",
    },
    viewerRefreshNotice: {
      position: "absolute",
      top: 76,
      left: 20,
      right: 20,
      alignItems: "center",
      padding: 10,
      borderRadius: 12,
      backgroundColor: "rgba(23,19,27,0.82)",
    },
    deleteError: {
      position: "absolute",
      right: 24,
      bottom: 80,
      left: 24,
      alignItems: "center",
      padding: 12,
      borderRadius: 14,
      backgroundColor: "rgba(23,19,27,0.92)",
    },
    actionMenuOverlay: {
      ...StyleSheet.absoluteFill,
      justifyContent: "flex-end",
      backgroundColor: "rgba(10,8,13,0.58)",
      zIndex: 6,
      elevation: 6,
    },
    actionMenu: {
      gap: 5,
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      backgroundColor: "#2A2330",
    },
    actionMenuHandle: {
      alignSelf: "center",
      width: 38,
      height: 4,
      marginBottom: 6,
      borderRadius: 2,
      backgroundColor: "rgba(255,255,255,0.34)",
    },
    actionMenuTitle: {
      marginBottom: 4,
      color: "#FFFFFF",
      fontSize: 16,
      fontWeight: "700",
    },
    actionMenuHint: {
      marginBottom: 4,
      color: "#D8C8D4",
      fontSize: 12,
    },
    actionMenuButton: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 8,
    },
    actionMenuButtonText: {
      color: "#FFFFFF",
      fontSize: 13,
      fontWeight: "600",
    },
    actionMenuDestructiveText: {
      color: "#F4A6A9",
      fontSize: 13,
      fontWeight: "600",
    },
    actionMenuCancel: {
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
      borderRadius: 14,
      backgroundColor: "rgba(255,255,255,0.1)",
    },
    actionMenuCancelText: {
      color: "#FFFFFF",
      fontSize: 13,
      fontWeight: "700",
    },
    viewerListOverlay: {
      ...StyleSheet.absoluteFill,
      zIndex: 7,
      elevation: 7,
      justifyContent: "flex-end",
      backgroundColor: "rgba(10,8,13,0.58)",
    },
    viewerListPanel: {
      maxHeight: "72%",
      gap: 10,
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      backgroundColor: "#2A2330",
    },
    viewerList: {
      flexGrow: 0,
    },
    viewerListContent: {
      gap: 8,
      paddingVertical: 4,
    },
    viewerListItem: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    viewerListAvatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
    },
    viewerListAvatarFallback: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      backgroundColor: "rgba(255,255,255,0.14)",
    },
    viewerListInitial: {
      color: "#FFFFFF",
      fontSize: 14,
      fontWeight: "700",
    },
    viewerListName: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: 13,
      fontWeight: "600",
    },
    viewerListTime: {
      color: "#D8C8D4",
      fontSize: 10,
    },
    viewerListReaction: {
      fontSize: 17,
    },
    deleteConfirmOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
      backgroundColor: "rgba(10,8,13,0.76)",
      zIndex: 5,
      elevation: 5,
    },
    deleteConfirmPanel: {
      width: "100%",
      maxWidth: 360,
      gap: 10,
      padding: 20,
      borderRadius: 20,
      backgroundColor: "#2A2330",
    },
    deleteConfirmTitle: {
      color: "#FFFFFF",
      fontSize: 17,
      fontWeight: "700",
    },
    deleteConfirmText: {
      color: "#D8C8D4",
      fontSize: 13,
      lineHeight: 19,
    },
    deleteConfirmActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 10,
      marginTop: 8,
    },
    deleteCancelButton: {
      minHeight: 42,
      justifyContent: "center",
      paddingHorizontal: 13,
      borderRadius: 12,
      backgroundColor: "rgba(255,255,255,0.1)",
    },
    deleteCancelText: {
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "600",
    },
    deleteConfirmButton: {
      minWidth: 88,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 13,
      borderRadius: 12,
      backgroundColor: "#C85E6D",
    },
    deleteConfirmButtonText: {
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "700",
    },
    viewerError: {
      color: "#FFFFFF",
      fontSize: 13,
      lineHeight: 18,
      textAlign: "center",
    },
    retryButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    retryText: {
      color: "#F6DCE5",
      fontSize: 12,
      fontWeight: "700",
    },
  });
}
