import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Check, ChevronLeft, Search, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import VeyraLoader from "../../reusables/VeyraLoader";
import {
  searchMomentAudienceMembers,
  type MomentAudience,
  type MomentAudienceMember,
  type MomentAudienceMode,
} from "../../data/moments";
import type { SystemColors } from "../../systemColors";

const AUDIENCE_OPTIONS: Array<{
  mode: MomentAudienceMode;
  title: string;
  description: string;
}> = [
  {
    mode: "everyone",
    title: "Everyone",
    description: "All eligible VEYRA members, except people you block.",
  },
  {
    mode: "matches",
    title: "My Matches",
    description: "People you are currently matched with.",
  },
  {
    mode: "chosen",
    title: "People I Choose",
    description: "Only the eligible members you select below.",
  },
  {
    mode: "hide_from",
    title: "Hide From",
    description: "Everyone eligible, except the members you select below.",
  },
];

export function MomentAudienceSelector({
  colors,
  initialAudience,
  onCancel,
  onSave,
}: {
  colors: SystemColors;
  initialAudience: MomentAudience;
  onCancel: () => void;
  onSave: (audience: MomentAudience) => Promise<void>;
}) {
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState(initialAudience.mode);
  const [members, setMembers] = useState(initialAudience.members);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MomentAudienceMember[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const normalizedQuery = query.trim();
    setSearchError(null);
    if (normalizedQuery.length < 2) {
      setResults([]);
      setIsSearching(false);
      return () => {
        active = false;
      };
    }

    setResults([]);
    const timer = setTimeout(() => {
      setIsSearching(true);
      void searchMomentAudienceMembers(normalizedQuery)
        .then((membersFound) => {
          if (active) setResults(membersFound);
        })
        .catch((error: unknown) => {
          if (active) {
            setSearchError(
              error instanceof Error
                ? error.message
                : "Member search is unavailable.",
            );
          }
        })
        .finally(() => {
          if (active) setIsSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const toggleMember = (member: MomentAudienceMember) => {
    setMembers((current) => {
      if (current.some((item) => item.userId === member.userId)) {
        return current.filter((item) => item.userId !== member.userId);
      }
      if (current.length >= 100) return current;
      return [...current, member];
    });
  };

  const save = async () => {
    if (isSaving || (mode === "chosen" && members.length === 0)) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSave({
        mode,
        members: mode === "chosen" || mode === "hide_from" ? members : [],
      });
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "The audience could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const canChooseMembers = mode === "chosen" || mode === "hide_from";

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.root}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Moment"
          onPress={onCancel}
          style={styles.headerButton}
        >
          <ChevronLeft color={colors.text} size={22} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Moment audience</Text>
          <Text style={styles.subtitle}>Choose who can view this Moment</Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        {AUDIENCE_OPTIONS.map((option) => (
          <Pressable
            key={option.mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: mode === option.mode }}
            onPress={() => setMode(option.mode)}
            style={[
              styles.option,
              mode === option.mode && styles.optionSelected,
            ]}
          >
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>{option.title}</Text>
              <Text style={styles.optionDescription}>
                {option.description}
              </Text>
            </View>
            <View
              style={[
                styles.radio,
                mode === option.mode && styles.radioSelected,
              ]}
            >
              {mode === option.mode ? (
                <View style={styles.radioDot} />
              ) : null}
            </View>
          </Pressable>
        ))}

        {canChooseMembers ? (
          <View style={styles.memberPicker}>
            <View style={styles.memberHeading}>
              <Text style={styles.sectionTitle}>
                {mode === "chosen" ? "People who can see it" : "People to hide it from"}
              </Text>
              <Text style={styles.memberCount}>{members.length}/100</Text>
            </View>
            {members.length ? (
              <View style={styles.selectedMembers}>
                {members.map((member) => (
                  <Pressable
                    key={member.userId}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${member.displayName}`}
                    onPress={() => toggleMember(member)}
                    style={styles.memberChip}
                  >
                    <Text numberOfLines={1} style={styles.memberChipText}>
                      {member.displayName}
                    </Text>
                    <X color={colors.textSecondary} size={14} />
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View style={styles.searchBox}>
              <Search color={colors.textSecondary} size={18} />
              <TextInput
                accessibilityLabel="Search VEYRA members"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={100}
                onChangeText={setQuery}
                placeholder="Search by name"
                placeholderTextColor={colors.textMuted}
                value={query}
                style={styles.searchInput}
              />
              {query ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear member search"
                  onPress={() => setQuery("")}
                  style={styles.clearSearch}
                >
                  <X color={colors.textSecondary} size={17} />
                </Pressable>
              ) : null}
            </View>

            {searchError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {searchError}
              </Text>
            ) : null}
            {isSearching ? (
              <View style={styles.searchStatus}>
                <VeyraLoader
                  label="Searching VEYRA members"
                  size={18}
                  imageWidth={14}
                  imageHeight={14}
                  imageMarginBottom={0}
                  loaderShown={false}
                />
              </View>
            ) : null}
            {!isSearching &&
            !searchError &&
            query.trim().length >= 2 &&
            results.length === 0 ? (
              <Text style={styles.emptyText}>No eligible members found.</Text>
            ) : null}
            {results.map((member) => {
              const isSelected = members.some(
                (selected) => selected.userId === member.userId,
              );
              return (
                <Pressable
                  key={member.userId}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSelected }}
                  disabled={!isSelected && members.length >= 100}
                  onPress={() => toggleMember(member)}
                  style={styles.resultRow}
                >
                  <Text style={styles.resultName}>{member.displayName}</Text>
                  <View
                    style={[
                      styles.checkbox,
                      isSelected && styles.checkboxSelected,
                    ]}
                  >
                    {isSelected ? (
                      <Check color={colors.textInverse} size={14} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {mode === "hide_from" && members.length === 0 ? (
              <Text style={styles.note}>
                With no exclusions, this Moment is visible to all eligible
                members.
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, 14) },
        ]}
      >
        {saveError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {saveError}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: isSaving || (mode === "chosen" && members.length === 0),
          }}
          disabled={isSaving || (mode === "chosen" && members.length === 0)}
          onPress={() => void save()}
          style={[
            styles.saveButton,
            (isSaving || (mode === "chosen" && members.length === 0)) &&
              styles.saveButtonDisabled,
          ]}
        >
          {isSaving ? (
            <VeyraLoader
              size={18}
              imageWidth={14}
              imageHeight={14}
              imageMarginBottom={0}
              loaderShown={false}
            />
          ) : (
            <Text style={styles.saveButtonText}>Save audience</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: SystemColors) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      minHeight: 76,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 21,
      backgroundColor: colors.surface,
    },
    headerCopy: {
      flex: 1,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: "700",
    },
    subtitle: {
      marginTop: 3,
      color: colors.textSecondary,
      fontSize: 11,
    },
    headerSpacer: {
      width: 42,
    },
    content: {
      gap: 10,
      padding: 16,
      paddingBottom: 24,
    },
    option: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      backgroundColor: colors.surface,
    },
    optionSelected: {
      borderColor: colors.primary,
    },
    optionCopy: {
      flex: 1,
      gap: 4,
    },
    optionTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "700",
    },
    optionDescription: {
      color: colors.textSecondary,
      fontSize: 11,
      lineHeight: 15,
    },
    radio: {
      width: 20,
      height: 20,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      borderColor: colors.textMuted,
      borderRadius: 10,
    },
    radioSelected: {
      borderColor: colors.primary,
    },
    radioDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.primary,
    },
    memberPicker: {
      gap: 10,
      marginTop: 6,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      backgroundColor: colors.surface,
    },
    memberHeading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: "700",
    },
    memberCount: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    selectedMembers: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 7,
    },
    memberChip: {
      maxWidth: "100%",
      minHeight: 32,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      borderRadius: 16,
      backgroundColor: colors.surfaceSecondary,
    },
    memberChipText: {
      maxWidth: 180,
      color: colors.text,
      fontSize: 11,
    },
    searchBox: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      paddingHorizontal: 11,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      backgroundColor: colors.inputBackground,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 9,
      color: colors.text,
      fontSize: 13,
    },
    clearSearch: {
      width: 28,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
    },
    resultRow: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    resultName: {
      flex: 1,
      color: colors.text,
      fontSize: 13,
    },
    checkbox: {
      width: 20,
      height: 20,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.textMuted,
      borderRadius: 6,
    },
    checkboxSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.primary,
    },
    searchStatus: {
      padding: 12,
    },
    emptyText: {
      paddingVertical: 8,
      color: colors.textSecondary,
      fontSize: 12,
      textAlign: "center",
    },
    note: {
      color: colors.textSecondary,
      fontSize: 11,
      lineHeight: 16,
    },
    errorText: {
      color: colors.error,
      fontSize: 12,
      lineHeight: 17,
    },
    footer: {
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      backgroundColor: colors.background,
    },
    saveButton: {
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: colors.primary,
    },
    saveButtonDisabled: {
      opacity: 0.55,
    },
    saveButtonText: {
      color: colors.textInverse,
      fontSize: 14,
      fontWeight: "700",
    },
  });
}
