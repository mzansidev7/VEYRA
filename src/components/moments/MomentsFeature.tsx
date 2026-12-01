import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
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
import { VideoView, useVideoPlayer } from "expo-video";
import {
  reportAndBlockProfile,
  type SafetyReportReason,
} from "../../data/privacySettings";
import {
  getMomentsFeed,
  getMomentsForAuthor,
  getMomentReactions,
  getMomentViewers,
  deleteMoment,
  publishMoment,
  recordMomentView,
  setMomentReaction,
  updateMomentAudience,
  type MomentAudience,
  type LocalMomentAsset,
  type Moment,
  type MomentAuthor,
  type MomentReaction,
  type MomentReactionValue,
  type MomentViewerRecord,
} from "../../data/moments";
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

export function MomentsFeature({
  userId,
  colors,
  visible,
  onClose,
  canReplyToAuthor,
  onReplyPrivately,
}: {
  userId: string;
  colors: SystemColors;
  visible: boolean;
  onClose: () => void;
  canReplyToAuthor: (authorId: string) => boolean;
  onReplyPrivately: (authorId: string, message: string) => void;
}) {
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const [authors, setAuthors] = useState<MomentAuthor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [seenAuthors, setSeenAuthors] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<LocalMomentAsset | null>(null);
  const [caption, setCaption] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [viewerAuthor, setViewerAuthor] = useState<MomentPreview | null>(null);
  const [viewerMoments, setViewerMoments] = useState<Moment[]>([]);
  const [isViewerVisible, setIsViewerVisible] = useState(false);
  const [isViewerLoading, setIsViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [isAddMenuVisible, setIsAddMenuVisible] = useState(false);

  const loadFeed = useCallback(async () => {
    setIsLoading(true);
    setFeedError(null);
    try {
      setAuthors(await getMomentsFeed());
    } catch (error) {
      setFeedError(
        error instanceof Error ? error.message : "Moments could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
    const timer = setInterval(() => void loadFeed(), MOMENT_FEED_REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadFeed]);

  const ownMoment = authors.find((author) => author.isOwn) ?? null;
  const moments = authors
    .filter((author) => !author.isOwn)
    .map((author) => ({
      id: author.authorId,
      displayName: author.displayName,
      avatarUrl: author.avatarUrl,
      hasUnseen: !seenAuthors.has(author.authorId),
      momentCount: author.momentCount,
    }));
  const ownPreview = ownMoment
    ? {
        id: ownMoment.authorId,
        displayName: ownMoment.displayName,
        avatarUrl: ownMoment.avatarUrl,
        hasUnseen: false,
        momentCount: ownMoment.momentCount,
      }
    : null;

  const createMoment = useCallback(async () => {
    setPickerError(null);
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPickerError("Allow photo library access to add a Moment.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.8,
        videoMaxDuration: 30,
      });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      const mediaType =
        asset.type === "video" ||
        asset.type === "pairedVideo" ||
        asset.mimeType?.startsWith("video/")
          ? "video"
          : "image";
      setCaption("");
      setPublishError(null);
      setDraft({
        uri: asset.uri,
        mediaType,
        mimeType: asset.mimeType,
      });
    } catch (error) {
      setPickerError(
        error instanceof Error
          ? error.message
          : "Could not open your photos. Please try again.",
      );
    }
  }, []);

  const createTextMoment = useCallback(() => {
    setCaption("");
    setPublishError(null);
    setDraft({ mediaType: "text" });
  }, []);

  const openMoment = useCallback(async (author: MomentPreview) => {
    setViewerAuthor(author);
    setViewerMoments([]);
    setViewerError(null);
    setIsViewerLoading(true);
    setIsViewerVisible(true);
    try {
      const loadedMoments = await getMomentsForAuthor(author.id);
      setViewerMoments(loadedMoments);
      if (loadedMoments[0]?.avatarUrl) {
        setViewerAuthor({ ...author, avatarUrl: loadedMoments[0].avatarUrl });
      }
      setSeenAuthors((current) => new Set(current).add(author.id));
    } catch (error) {
      setViewerError(
        error instanceof Error
          ? error.message
          : "These Moments could not be opened.",
      );
    } finally {
      setIsViewerLoading(false);
    }
  }, []);

  const shareMoment = useCallback(async (audience: MomentAudience) => {
    if (!draft || isPublishing) return;
    setIsPublishing(true);
    setPublishError(null);
    try {
      await publishMoment(draft, caption, audience);
      setDraft(null);
      setCaption("");
      void loadFeed();
    } catch (error) {
      setPublishError(
        error instanceof Error
          ? error.message
          : "Your Moment could not be shared. Please try again.",
      );
    } finally {
      setIsPublishing(false);
    }
  }, [caption, draft, isPublishing, loadFeed]);

  const closeViewer = useCallback(() => {
    setIsViewerVisible(false);
    setViewerMoments([]);
    setViewerAuthor(null);
    setViewerError(null);
  }, []);

  const closeComposer = useCallback(() => {
    if (isPublishing) return;
    setDraft(null);
    setCaption("");
    setPublishError(null);
  }, [isPublishing]);

  const changeMomentAudience = useCallback(
    async (momentId: string, audience: MomentAudience) => {
      await updateMomentAudience(momentId, audience);
      setViewerMoments((current) =>
        current.map((moment) =>
          moment.id === momentId ? { ...moment, audience } : moment,
        ),
      );
    },
    [],
  );

  const recordView = useCallback(async (momentId: string) => {
    await recordMomentView(momentId);
  }, []);

  const removeMoment = useCallback(
    async (momentId: string) => {
      await deleteMoment(momentId);
      if (viewerMoments.length <= 1) closeViewer();
      setViewerMoments((current) =>
        current.filter((moment) => moment.id !== momentId),
      );
      void loadFeed();
    },
    [closeViewer, loadFeed, viewerMoments.length],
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
    if (draft) {
      closeComposer();
      return;
    }
    onClose();
  }, [
    closeComposer,
    closeViewer,
    draft,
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
        <View
          style={[styles.pageHeader, { paddingTop: insets.top + 8 }]}
        >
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
            error={pickerError ?? feedError}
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

        {!draft && !isViewerVisible ? (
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
              style={[
                styles.addActionsDock,
                { bottom: insets.bottom + 18 },
              ]}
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
              colors={colors}
              error={publishError}
              isPublishing={isPublishing}
              onCaptionChange={setCaption}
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
              author={viewerAuthor}
              moments={viewerMoments}
              isLoading={isViewerLoading}
              error={viewerError}
              colors={colors}
              isOwner={Boolean(
                viewerAuthor &&
                  ownPreview &&
                  viewerAuthor.id === ownPreview.id,
              )}
              onClose={closeViewer}
              canReplyToAuthor={canReplyToAuthor}
              onDeleteMoment={removeMoment}
              onRecordView={recordView}
              onReportAuthor={reportMomentAuthor}
              onReplyPrivately={onReplyPrivately}
              onUpdateAudience={changeMomentAudience}
              onRetry={() => {
                if (viewerAuthor) void openMoment(viewerAuthor);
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
  colors,
  error,
  isPublishing,
  onCaptionChange,
  onClose,
  onShare,
}: {
  draft: LocalMomentAsset;
  caption: string;
  colors: SystemColors;
  error: string | null;
  isPublishing: boolean;
  onCaptionChange: (value: string) => void;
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
        <Text style={styles.composerTitle}>Your Moment</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.composerMedia}>
        {draft.mediaType === "text" ? (
          <View style={styles.textMomentPreview}>
            <Text style={styles.textMomentPreviewText}>
              {caption.trim() || "Your words will appear here"}
            </Text>
          </View>
        ) : draft.mediaType === "image" ? (
          <Image
            accessibilityLabel="Moment preview"
            source={{ uri: draft.uri }}
            resizeMode="contain"
            style={styles.media}
          />
        ) : (
          <MomentVideo uri={draft.uri} shouldPlay={false} />
        )}
      </View>

      <View style={[styles.captionPanel, { paddingBottom: insets.bottom + 12 }]}>
        <TextInput
          accessibilityLabel="Moment caption"
          editable={!isPublishing}
          maxLength={MOMENT_CAPTION_LIMIT}
          multiline
          onChangeText={onCaptionChange}
          placeholder={
            draft.mediaType === "text"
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
          <Text style={styles.expiryNote}>
            24 hours · up to 20 active
          </Text>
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
          accessibilityLabel="Share Moment"
          accessibilityState={{ disabled: isPublishing }}
          disabled={isPublishing}
          onPress={() => onShare(audience)}
          style={({ pressed }) => [
            styles.shareButton,
            pressed && !isPublishing && styles.pressed,
          ]}
        >
          {isPublishing ? (
            <ActivityIndicator color={colors.textInverse} size="small" />
          ) : (
            <>
              <Send color={colors.textInverse} size={16} />
              <Text style={styles.shareButtonText}>Share Moment</Text>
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
  author,
  moments,
  isLoading,
  error,
  colors,
  isOwner,
  canReplyToAuthor,
  onClose,
  onDeleteMoment,
  onRecordView,
  onReportAuthor,
  onReplyPrivately,
  onUpdateAudience,
  onRetry,
}: {
  author: MomentPreview | null;
  moments: Moment[];
  isLoading: boolean;
  error: string | null;
  colors: SystemColors;
  isOwner: boolean;
  canReplyToAuthor: (authorId: string) => boolean;
  onClose: () => void;
  onDeleteMoment: (momentId: string) => Promise<void>;
  onRecordView: (momentId: string) => Promise<void>;
  onReportAuthor: (
    authorId: string,
    reason: SafetyReportReason,
  ) => Promise<void>;
  onReplyPrivately: (authorId: string, message: string) => void;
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
  const [isReactionUpdating, setIsReactionUpdating] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const [isViewersVisible, setIsViewersVisible] = useState(false);
  const [viewers, setViewers] = useState<MomentViewerRecord[]>([]);
  const [isViewersLoading, setIsViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState<string | null>(null);
  const progressRef = useRef(0);
  const didAdvanceRef = useRef(false);
  const recordedViewsRef = useRef(new Set<string>());
  const currentMoment = moments[currentIndex] ?? null;
  const momentIds = moments.map((moment) => moment.id).join("|");

  useEffect(() => {
    setCurrentIndex(0);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [momentIds]);

  useEffect(() => {
    setIsAudienceSelectorVisible(false);
    setIsDeleteConfirmationVisible(false);
    setIsActionMenuVisible(false);
    setDeleteError(null);
    setReportError(null);
    setIsPaused(false);
    setReactions([]);
    setReplyDraft("");
    setInteractionError(null);
    setIsViewersVisible(false);
    setViewers([]);
    setViewersError(null);
    progressRef.current = 0;
    didAdvanceRef.current = false;
    setProgress(0);
  }, [currentMoment?.id]);

  useEffect(() => {
    if (!currentMoment || isLoading || isOwner) return;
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
    void getMomentReactions(momentId)
      .then((nextReactions) => {
        if (isCurrent) setReactions(nextReactions);
      })
      .catch((cause: unknown) => {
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
  }, [currentMoment?.id, isLoading, isOwner, onRecordView]);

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

  const navigate = useCallback((nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= moments.length) return;
    setCurrentIndex(nextIndex);
    scrollRef.current?.scrollTo({ x: nextIndex * width, animated: true });
  }, [moments.length, width]);

  const advance = useCallback(() => {
    if (currentIndex < moments.length - 1) {
      navigate(currentIndex + 1);
    } else {
      onClose();
    }
  }, [currentIndex, moments.length, navigate, onClose]);

  const updateProgress = useCallback((value: number) => {
    const next = Math.max(0, Math.min(1, value));
    progressRef.current = next;
    setProgress(next);
  }, []);

  useEffect(() => {
    if (
      !currentMoment ||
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
        progressRef.current +
          MOMENT_PROGRESS_INTERVAL_MS / MOMENT_DISPLAY_MS,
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
    isActionMenuVisible,
    isAudienceSelectorVisible,
    isDeleteConfirmationVisible,
    isPaused,
    updateProgress,
  ]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          gesture.dy > 24 && gesture.dy > Math.abs(gesture.dx) * 1.2,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 100) onClose();
        },
      }),
    [onClose],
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
        error instanceof Error ? error.message : "The Moment could not be deleted.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleReaction = async (reaction: MomentReactionValue) => {
    if (!currentMoment || isOwner || isReactionUpdating) return;
    setIsReactionUpdating(true);
    setInteractionError(null);
    try {
      setReactions(await setMomentReaction(currentMoment.id, reaction));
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

  const openViewers = async () => {
    if (!currentMoment || !isOwner) return;
    setIsViewersVisible(true);
    setIsViewersLoading(true);
    setViewersError(null);
    try {
      setViewers(await getMomentViewers(currentMoment.id));
    } catch (cause) {
      setViewersError(
        cause instanceof Error
          ? cause.message
          : "Moment viewers could not be loaded.",
      );
    } finally {
      setIsViewersLoading(false);
    }
  };

  const submitPrivateReply = () => {
    if (!currentMoment || !replyDraft.trim()) return;
    if (!canReplyToAuthor(currentMoment.authorId)) {
      setInteractionError("Private replies are available only in active chats.");
      return;
    }
    onReplyPrivately(currentMoment.authorId, replyDraft.trim());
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
          setCurrentIndex(
            Math.round(event.nativeEvent.contentOffset.x / width),
          );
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
                <Image
                  accessibilityLabel={`${moment.displayName}'s Moment`}
                  source={{
                    uri: moment.mediaUrl,
                    headers: moment.mediaHeaders ?? undefined,
                  }}
                  resizeMode="contain"
                  style={styles.media}
                />
              ) : moment.mediaUrl ? (
                <MomentVideo
                  uri={moment.mediaUrl}
                  headers={moment.mediaHeaders ?? undefined}
                  shouldPlay={!isPaused && !isActionMenuVisible}
                  onProgress={updateProgress}
                  onEnd={advance}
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
            onPress={() => navigate(currentIndex - 1)}
            style={styles.viewerTapZone}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPaused ? "Resume Moment" : "Pause Moment"}
            onPress={() => setIsPaused((paused) => !paused)}
            style={[styles.viewerTapZone, styles.viewerTapZoneCenter]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next Moment"
            onPress={advance}
            style={styles.viewerTapZone}
          />
        </View>
      ) : null}

      <View
        pointerEvents="box-none"
        style={[
          styles.viewerHeader,
          { paddingTop: insets.top + 8 },
        ]}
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
                    style={[
                      styles.progressFill,
                      { width: `${value * 100}%` },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
        <View style={styles.viewerIdentity}>
          {author?.avatarUrl ? (
            <Image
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
            {currentMoment ? (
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
              bottom: insets.bottom + (isOwner ? 24 : 126),
              paddingBottom: 14,
            },
          ]}
        >
          <Text style={styles.viewerCaptionText}>{currentMoment.caption}</Text>
        </View>
      ) : null}

      {currentMoment && !isOwner ? (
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
                    disabled: isReactionUpdating,
                  }}
                  disabled={isReactionUpdating}
                  key={reaction.value}
                  onPress={() => void handleReaction(reaction.value)}
                  style={[
                    styles.momentReactionButton,
                    savedReaction?.reactedByMe &&
                      styles.momentReactionButtonSelected,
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
          {canReplyToAuthor(currentMoment.authorId) ? (
            <View style={styles.privateReplyRow}>
              <TextInput
                accessibilityLabel="Write a private reply"
                editable={!isReactionUpdating}
                maxLength={2000}
                onChangeText={setReplyDraft}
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
                accessibilityLabel="Continue private reply in Chat"
                disabled={!replyDraft.trim()}
                onPress={submitPrivateReply}
                style={[
                  styles.privateReplyButton,
                  !replyDraft.trim() && styles.privateReplyButtonDisabled,
                ]}
              >
                <MessageCircle color="#FFFFFF" size={18} />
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
        </View>
      ) : null}

      {isLoading || error ? (
        <View style={styles.viewerMessage}>
          {isLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Text accessibilityRole="alert" style={styles.viewerError}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={onRetry}
                style={styles.retryButton}
              >
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </>
          )}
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
            initialAudience={
              currentMoment.audience ?? DEFAULT_MOMENT_AUDIENCE
            }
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
          <View style={[styles.actionMenu, { paddingBottom: insets.bottom + 16 }]}>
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
                      <ActivityIndicator color="#FFFFFF" size="small" />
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
            onPress={() => setIsViewersVisible(false)}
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
            {isViewersLoading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : viewersError ? (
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
                {viewers.map((viewer, index) => (
                  <View
                    key={`${viewer.viewedAt}-${index}`}
                    style={styles.viewerListItem}
                  >
                    {viewer.avatarUrl ? (
                      <Image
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
                  </View>
                ))}
              </ScrollView>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => setIsViewersVisible(false)}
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
                  <ActivityIndicator color="#FFFFFF" size="small" />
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
  shouldPlay = true,
  onProgress,
  onEnd,
}: {
  uri: string;
  headers?: Record<string, string>;
  shouldPlay?: boolean;
  onProgress?: (progress: number) => void;
  onEnd?: () => void;
}) {
  const source = useMemo(() => ({ uri, headers }), [headers, uri]);
  const player = useVideoPlayer(source, (videoPlayer) => {
    videoPlayer.loop = false;
  });
  const onProgressRef = useRef(onProgress);
  const onEndRef = useRef(onEnd);

  useEffect(() => {
    onProgressRef.current = onProgress;
    onEndRef.current = onEnd;
  }, [onEnd, onProgress]);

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

  return (
    <VideoView
      player={player}
      nativeControls={false}
      contentFit="contain"
      style={videoStyles.video}
    />
  );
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

const videoStyles = StyleSheet.create({
  video: {
    width: "100%",
    height: "100%",
    backgroundColor: "#17131B",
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
    headerSpacer: {
      width: 40,
    },
    composerMedia: {
      flex: 1,
      minHeight: 0,
      alignItems: "center",
      justifyContent: "center",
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
      width: "100%",
      height: "100%",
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
    viewerTapZoneCenter: {
      flex: 2,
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
