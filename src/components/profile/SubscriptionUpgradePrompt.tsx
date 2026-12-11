import { Crown, Sparkles } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { brandColors, type SystemColors } from "../../systemColors";

export function SubscriptionUpgradePrompt({
  colors,
  title,
  message,
  onViewPlans,
}: {
  colors: SystemColors;
  title: string;
  message: string;
  onViewPlans: () => void;
}) {
  const styles = createStyles(colors);
  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <Crown size={18} color={brandColors.accent} />
        <Sparkles size={13} color={brandColors.accent} />
      </View>
      <Text style={styles.eyebrow}>MORE WAYS TO CONNECT</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={onViewPlans}
        style={styles.button}
      >
        <Text style={styles.buttonText}>View available plans</Text>
      </Pressable>
    </View>
  );
}

function createStyles(colors: SystemColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderColor: `${brandColors.accent}55`,
      borderRadius: 22,
      borderWidth: 1,
      marginBottom: 18,
      padding: 18,
    },
    icon: {
      alignItems: "center",
      backgroundColor: `${brandColors.accent}20`,
      borderRadius: 13,
      flexDirection: "row",
      gap: 4,
      height: 38,
      justifyContent: "center",
      marginBottom: 13,
      width: 48,
    },
    eyebrow: {
      color: colors.textSecondary,
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.2,
      marginBottom: 6,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: "800",
      marginBottom: 7,
    },
    message: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      marginBottom: 15,
    },
    button: {
      alignItems: "center",
      alignSelf: "flex-start",
      backgroundColor: colors.primary,
      borderRadius: 14,
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 16,
    },
    buttonText: {
      color: colors.textInverse,
      fontSize: 13,
      fontWeight: "800",
    },
  });
}
