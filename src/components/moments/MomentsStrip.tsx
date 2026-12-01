import { useEffect, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Plus, Sparkles, UserRound } from "lucide-react-native";
import type { SystemColors } from "../../systemColors";

const MOMENTS_PLUM = "#38263D";
const MOMENTS_IVORY = "#FFF8F1";
const MOMENTS_ROSE = "#D77A90";

export type MomentPreview = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  hasUnseen: boolean;
  momentCount?: number;
};

type Props = {
  colors: SystemColors;
  moments: MomentPreview[];
  ownMoment: MomentPreview | null;
  showHeading?: boolean;
  isLoading: boolean;
  error?: string | null;
  onCreateMoment: () => void;
  onOpenMoment: (moment: MomentPreview) => void;
  onRetry: () => void;
};

export function MomentsStrip({
  colors,
  moments,
  ownMoment,
  showHeading = true,
  isLoading,
  error,
  onCreateMoment,
  onOpenMoment,
  onRetry,
}: Props) {
  const styles = createStyles(colors);
  const showEmptyState = !isLoading && !error && moments.length === 0;

  return (
    <View style={styles.section}>
      {showHeading ? (
        <View style={styles.heading}>
          <View>
            <Text style={styles.title}>Moments</Text>
            <Text style={styles.subtitle}>Share a little of your day</Text>
          </View>
          <View style={styles.expiryBadge}>
            <Sparkles color={MOMENTS_ROSE} size={13} />
            <Text style={styles.expiryText}>24-HOUR MOMENTS</Text>
          </View>
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.items}
      >
        <View style={styles.ownItem}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              ownMoment ? "View your Moments" : "Create your first Moment"
            }
            onPress={() =>
              ownMoment ? onOpenMoment(ownMoment) : onCreateMoment()
            }
            style={({ pressed }) => [
              styles.item,
              pressed && styles.pressed,
            ]}
          >
            <MomentAvatar
              avatarUrl={ownMoment?.avatarUrl ?? null}
              displayName="You"
              isOwn
              hasUnseen={false}
              colors={colors}
              styles={styles}
            />
            <Text numberOfLines={1} style={styles.name}>
              Your Moment
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a Moment"
            onPress={onCreateMoment}
            style={({ pressed }) => [
              styles.addBadge,
              pressed && styles.pressed,
            ]}
          >
            <Plus color={MOMENTS_IVORY} size={15} strokeWidth={2.5} />
          </Pressable>
        </View>

        {isLoading
          ? Array.from({ length: 4 }, (_, index) => (
              <View
                key={`moment-skeleton-${index}`}
                accessibilityLabel="Loading Moments"
                accessibilityRole="progressbar"
                style={styles.item}
              >
                <View style={styles.skeletonAvatar} />
                <View style={styles.skeletonName} />
              </View>
            ))
          : moments.map((moment) => (
              <Pressable
                key={moment.id}
                accessibilityRole="button"
                accessibilityLabel={`${moment.displayName}'s Moment`}
                accessibilityHint="Open Moment"
                onPress={() => onOpenMoment(moment)}
                style={({ pressed }) => [
                  styles.item,
                  pressed && styles.pressed,
                ]}
              >
                <MomentAvatar
                  avatarUrl={moment.avatarUrl}
                  displayName={moment.displayName}
                  hasUnseen={moment.hasUnseen}
                  colors={colors}
                  styles={styles}
                />
                <Text numberOfLines={1} style={styles.name}>
                  {moment.displayName}
                </Text>
              </Pressable>
            ))}

        {error ? (
          <View style={styles.errorState}>
            <Text style={styles.emptyText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={onRetry}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {showEmptyState ? (
          <View accessibilityRole="text" style={styles.emptyState}>
            <Sparkles color={MOMENTS_ROSE} size={17} />
            <Text style={styles.emptyText}>
              Moments from your people will appear here.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function MomentAvatar({
  avatarUrl,
  displayName,
  hasUnseen,
  isOwn = false,
  colors,
  styles,
}: {
  avatarUrl: string | null;
  displayName: string;
  hasUnseen: boolean;
  isOwn?: boolean;
  colors: SystemColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [avatarUrl]);

  return (
    <View
      style={[
        styles.avatarRing,
        {
          borderColor:
            isOwn || hasUnseen ? MOMENTS_ROSE : colors.border,
          borderStyle: isOwn ? "dashed" : "solid",
        },
      ]}
    >
      <View
        style={[
          styles.avatar,
          { backgroundColor: isOwn ? MOMENTS_IVORY : colors.surfaceSecondary },
        ]}
      >
        {avatarUrl && !imageFailed ? (
          <Image
            accessibilityLabel={`${displayName}'s profile picture`}
            source={{ uri: avatarUrl }}
            onError={() => setImageFailed(true)}
            style={styles.avatarImage}
          />
        ) : isOwn ? (
          <UserRound color={MOMENTS_PLUM} size={23} strokeWidth={1.7} />
        ) : (
          <Text style={[styles.initial, { color: colors.textSecondary }]}>
            {displayName.trim().slice(0, 1).toUpperCase()}
          </Text>
        )}
      </View>
    </View>
  );
}

function createStyles(colors: SystemColors) {
  return StyleSheet.create({
    section: {
      paddingTop: 3,
      paddingBottom: 9,
    },
    heading: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      marginBottom: 8,
    },
    title: {
      color: colors.primary,
      fontSize: 16,
      fontWeight: "800",
      letterSpacing: -0.2,
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: 10,
      marginTop: 2,
    },
    expiryBadge: {
      minHeight: 27,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      borderRadius: 14,
      paddingHorizontal: 9,
      backgroundColor: colors.surfaceSecondary,
    },
    expiryText: {
      color: colors.textSecondary,
      fontSize: 9,
      fontWeight: "600",
    },
    items: {
      minHeight: 78,
      alignItems: "flex-start",
      gap: 11,
      paddingHorizontal: 1,
      paddingBottom: 2,
    },
    item: {
      width: 65,
      alignItems: "center",
      gap: 4,
    },
    ownItem: {
      position: "relative",
      width: 65,
    },
    pressed: {
      opacity: 0.75,
    },
    avatarRing: {
      width: 62,
      height: 62,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderRadius: 31,
      padding: 3,
    },
    avatar: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      borderRadius: 26,
    },
    avatarImage: {
      width: "100%",
      height: "100%",
    },
    initial: {
      fontSize: 19,
      fontWeight: "700",
    },
    addBadge: {
      position: "absolute",
      top: 42,
      right: 0,
      width: 21,
      height: 21,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: colors.background,
      borderRadius: 11,
      backgroundColor: MOMENTS_ROSE,
    },
    name: {
      width: "100%",
      color: colors.text,
      fontSize: 9,
      fontWeight: "600",
      textAlign: "center",
    },
    skeletonAvatar: {
      width: 62,
      height: 62,
      borderWidth: 2,
      borderColor: colors.surfaceSecondary,
      borderRadius: 31,
      backgroundColor: colors.surfaceSecondary,
    },
    skeletonName: {
      width: 42,
      height: 7,
      marginTop: 4,
      borderRadius: 4,
      backgroundColor: colors.surfaceSecondary,
    },
    emptyState: {
      width: 196,
      minHeight: 62,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: 15,
      paddingHorizontal: 11,
      backgroundColor: colors.surface,
    },
    errorState: {
      width: 210,
      minHeight: 62,
      justifyContent: "center",
      gap: 4,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.error,
      borderRadius: 15,
      paddingHorizontal: 10,
      backgroundColor: colors.surface,
    },
    retryButton: {
      alignSelf: "flex-start",
      paddingVertical: 2,
    },
    retryText: {
      color: colors.primary,
      fontSize: 10,
      fontWeight: "700",
    },
    emptyText: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 14,
    },
  });
}
