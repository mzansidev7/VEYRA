import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as WebBrowser from "expo-web-browser";
import { Check, ChevronLeft, Crown, Sparkles, X } from "lucide-react-native";
import { brandColors, type SystemColors } from "../../systemColors";
import {
  getMySubscriptionEntitlements,
  getSubscriptionPlans,
  type SubscriptionEntitlements,
  type SubscriptionPlan,
} from "../../data/subscriptionPlans";
import {
  getSubscriptionCheckoutStatus,
  initializeSubscriptionCheckout,
  scheduleSubscriptionCancellation,
  type SubscriptionCheckout,
} from "../../data/subscriptionPayments";
import { ProfileMenuItem } from "./ProfileControls";
import type { ProfileStyles } from "./ProfileScreen";

const PROFILE_ACCENT = brandColors.accent;
const CHECKOUT_RETURN_URL = "veyra://subscription-return";

WebBrowser.maybeCompleteAuthSession();

type PlanDetails = {
  tagline: string;
  features: string[];
};

const PLAN_DETAILS: Record<SubscriptionPlan["tier"], PlanDetails> = {
  free: {
    tagline: "Start meaningful connections",
    features: [
      "Create and customise your profile with photos and a voice intro",
      "Complete Dating DNA and set dating preferences",
      "Daily 5 recommendations and limited Explore likes",
      "Receive likes, view matches and message your matches",
      "Identity verification and a verified profile badge",
      "Basic Chemistry insights and Video Discovery with fair-use limits",
      "Online status, chat attachments and read receipts",
      "Profile visitors, with a proposed 30-day history",
      "Block and report users; manage privacy and visibility",
    ],
  },
  plus: {
    tagline: "Discover more possibilities",
    features: [
      "Everything in Free",
      "See who likes you",
      "5 additional daily likes",
      "Rewind your last pass",
      "Advanced discovery filters and more profile discovery",
      "Full compatibility breakdown",
      "Proposed 90-day visitor history",
    ],
  },
  premium: {
    tagline: "Everything in Plus, with more ways to connect",
    features: [
      "Everything in Plus",
      "Fair-use unlimited Explore likes",
      "10 Daily 5 replacements or refreshes",
      "Priority profile exposure",
      "Advanced Chemistry insights",
      "Proposed 180-day visitor history",
      "Incognito browsing and more visibility controls",
      "Additional Video Discovery opportunities",
    ],
  },
  elite: {
    tagline: "The complete VEYRA experience",
    features: [
      "Everything in Premium",
      "Priority Likes",
      "3 profile boosts per month",
      "Advanced profile performance insights",
      "Proposed 365-day visitor history",
      "Premium discovery filters and more Daily 5 refreshes",
      "Enhanced visibility controls and exclusive profile badges",
    ],
  },
};

export function SubscriptionPlans({
  colors,
  styles: profileStyles,
}: {
  colors: SystemColors;
  styles: ProfileStyles;
}) {
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [visible, setVisible] = useState(false);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [membership, setMembership] =
    useState<SubscriptionEntitlements | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<SubscriptionCheckout | null>(null);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkingPlanSlug, setCheckingPlanSlug] = useState<string | null>(null);
  const [isCheckingPayment, setIsCheckingPayment] = useState(false);
  const [isConfirmingCancellation, setIsConfirmingCancellation] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancellationMessage, setCancellationMessage] = useState<string | null>(
    null,
  );
  const [cancellationError, setCancellationError] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [nextPlans, nextMembership] = await Promise.all([
        getSubscriptionPlans(),
        getMySubscriptionEntitlements(),
      ]);
      setPlans(nextPlans);
      setMembership(nextMembership);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Subscription plans could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) void loadPlans();
  }, [loadPlans, visible]);

  const checkPaymentStatus = useCallback(async (reference: string) => {
    setIsCheckingPayment(true);
    setCheckoutError(null);
    try {
      const currentCheckout = await getSubscriptionCheckoutStatus(reference);
      setCheckout(currentCheckout);
      if (currentCheckout.status === "succeeded") {
        if (currentCheckout.requiresReview) {
          setCheckoutMessage(
            `Payment was received but membership needs support review. Contact VEYRA Support with reference ${reference}.`,
          );
          return;
        }
        const nextMembership = await getMySubscriptionEntitlements();
        setMembership(nextMembership);
        setCheckoutMessage(
          nextMembership.hasPaidAccess
            ? `Payment confirmed. ${nextMembership.planName} is now active.`
            : "Paystack confirmed your payment. Membership is updating; check again shortly.",
        );
      } else if (currentCheckout.status === "failed") {
        setCheckoutMessage("Paystack could not complete this payment. You can try again.");
      } else if (currentCheckout.status === "cancelled") {
        setCheckoutMessage("This checkout expired. Start a new checkout to try again.");
      } else {
        setCheckoutMessage(
          "Payment is still awaiting Paystack confirmation. Your membership will update only after confirmation.",
        );
      }
    } catch (cause) {
      setCheckoutError(
        cause instanceof Error
          ? cause.message
          : "Payment status could not be checked.",
      );
    } finally {
      setIsCheckingPayment(false);
    }
  }, []);

  const startCheckout = useCallback(async (plan: SubscriptionPlan) => {
    setCheckingPlanSlug(plan.slug);
    setCheckoutError(null);
    setCheckoutMessage(null);
    try {
      const nextCheckout = await initializeSubscriptionCheckout(plan.slug);
      const checkoutForPlan = {
        ...nextCheckout,
        planName: nextCheckout.planName ?? plan.name,
      };
      setCheckout(checkoutForPlan);

      if (checkoutForPlan.status !== "pending") {
        await checkPaymentStatus(checkoutForPlan.reference);
        return;
      }
      if (!checkoutForPlan.checkoutUrl) {
        setCheckoutMessage(
          "Your checkout is being prepared or is already pending. Check payment status shortly.",
        );
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(
        checkoutForPlan.checkoutUrl,
        CHECKOUT_RETURN_URL,
      );
      if (result.type === "success") {
        await checkPaymentStatus(checkoutForPlan.reference);
      } else {
        setCheckoutMessage(
          "Checkout is still pending. Return here and check status after completing or closing the payment page.",
        );
      }
    } catch (cause) {
      setCheckoutError(
        cause instanceof Error
          ? cause.message
          : "Paystack checkout could not be opened.",
      );
    } finally {
      setCheckingPlanSlug(null);
    }
  }, [checkPaymentStatus]);

  const reopenCheckout = useCallback(async (currentCheckout: SubscriptionCheckout) => {
    if (!currentCheckout.checkoutUrl) return;
    try {
      const result = await WebBrowser.openAuthSessionAsync(
        currentCheckout.checkoutUrl,
        CHECKOUT_RETURN_URL,
      );
      if (result.type === "success") {
        await checkPaymentStatus(currentCheckout.reference);
      }
    } catch (cause) {
      setCheckoutError(
        cause instanceof Error
          ? cause.message
          : "Paystack checkout could not be opened.",
      );
    }
  }, [checkPaymentStatus]);

  const cancelRenewal = useCallback(async () => {
    setIsCancelling(true);
    setCancellationError(null);
    setCancellationMessage(null);
    try {
      const currentPeriodEnd = await scheduleSubscriptionCancellation();
      const nextMembership = await getMySubscriptionEntitlements();
      setMembership(nextMembership);
      setIsConfirmingCancellation(false);
      setCancellationMessage(
        `Renewal is cancelled. Your paid access remains available until ${new Date(
          currentPeriodEnd,
        ).toLocaleDateString()}.`,
      );
    } catch (cause) {
      setCancellationError(
        cause instanceof Error
          ? cause.message
          : "Subscription renewal could not be cancelled.",
      );
    } finally {
      setIsCancelling(false);
    }
  }, []);

  return (
    <>
      <View style={styles.buttonContainer}>
        <ProfileMenuItem
          icon={Sparkles}
          title="VEYRA plans"
          subtitle="Explore Free, Plus, Premium and Elite"
          colors={colors}
          styles={profileStyles}
          onPress={() => setVisible(true)}
          isLast
        />
      </View>
      <Modal
        visible={visible}
        animationType="slide"
        onRequestClose={() => setVisible(false)}
      >
        <View style={styles.modal}>
          <View style={styles.modalHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close plans"
              onPress={() => setVisible(false)}
              style={styles.closeButton}
            >
              <ChevronLeft color={colors.text} size={21} />
            </Pressable>
            <Text style={styles.modalTitle}>VEYRA plans</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close plans"
              onPress={() => setVisible(false)}
              style={styles.closeButton}
            >
              <X color={colors.textSecondary} size={18} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.modalContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.heading}>
              <View style={styles.headingIcon}>
                <Sparkles color={PROFILE_ACCENT} size={17} />
              </View>
              <View style={styles.headingCopy}>
                <Text style={styles.title}>Choose how you want to discover</Text>
                <Text style={styles.subtitle}>
                  Find the plan that fits your journey
                </Text>
              </View>
            </View>
            <Text style={styles.notice}>
              Payments are in Test Mode. Paid membership activates only after
              Paystack confirms payment; plan-based feature limits are not
              active yet.
            </Text>
            {checkoutMessage ? (
              <View style={styles.checkoutNotice}>
                <Text style={styles.checkoutMessage}>{checkoutMessage}</Text>
                {checkout?.status === "pending" ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isCheckingPayment}
                    onPress={() => void checkPaymentStatus(checkout.reference)}
                    style={styles.checkoutAction}
                  >
                    {isCheckingPayment ? (
                      <ActivityIndicator color={PROFILE_ACCENT} size="small" />
                    ) : (
                      <Text style={styles.checkoutActionText}>
                        Check payment status
                      </Text>
                    )}
                  </Pressable>
                ) : null}
                {checkout?.status === "pending" && checkout.checkoutUrl ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void reopenCheckout(checkout)}
                    style={styles.checkoutAction}
                  >
                    <Text style={styles.checkoutActionText}>
                      Reopen secure checkout
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {checkoutError ? (
              <Text style={styles.checkoutError}>{checkoutError}</Text>
            ) : null}
            {!isLoading && !error && membership ? (
              <View style={styles.membershipCard}>
                <Text style={styles.membershipLabel}>CURRENT MEMBERSHIP</Text>
                <Text style={styles.membershipName}>
                  {membership.planName} · {membership.status.replace(/_/g, " ")}
                </Text>
                {membership.billingInterval !== "free" ? (
                  <Text style={styles.membershipDetails}>
                    {membership.billingInterval === "annually"
                      ? "Annual"
                      : "Monthly"}
                    {membership.currentPeriodEnd
                      ? ` · Period ends ${new Date(
                          membership.currentPeriodEnd,
                        ).toLocaleDateString()}`
                      : ""}
                  </Text>
                ) : null}
                {membership.hasPaidAccess &&
                  (membership.cancelAtPeriodEnd ||
                    membership.status === "cancelled")
                  ? (
                    <Text style={styles.cancellationCopy}>
                      Renewal is cancelled. Paid access remains available until
                      {" "}
                      {membership.currentPeriodEnd
                        ? new Date(
                            membership.currentPeriodEnd,
                          ).toLocaleDateString()
                        : "the end of the current period"}.
                    </Text>
                  )
                  : null}
                {membership.hasPaidAccess &&
                  (membership.status === "active" ||
                    membership.status === "past_due") &&
                  !membership.cancelAtPeriodEnd &&
                  !isConfirmingCancellation
                  ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={isCancelling}
                      onPress={() => setIsConfirmingCancellation(true)}
                      style={styles.cancellationAction}
                    >
                      {isCancelling ? (
                        <ActivityIndicator color={colors.error} size="small" />
                      ) : (
                        <Text style={styles.cancellationActionText}>
                          Cancel renewal
                        </Text>
                      )}
                    </Pressable>
                  )
                  : null}
                {isConfirmingCancellation ? (
                  <View style={styles.cancellationConfirm}>
                    <Text style={styles.cancellationCopy}>
                      Your paid access will continue through the current period.
                      No further renewal will be requested.
                    </Text>
                    <View style={styles.cancellationButtons}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={isCancelling}
                        onPress={() => setIsConfirmingCancellation(false)}
                        style={styles.checkoutAction}
                      >
                        <Text style={styles.checkoutActionText}>
                          Keep membership
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={isCancelling}
                        onPress={() => void cancelRenewal()}
                        style={styles.cancellationConfirmAction}
                      >
                        <Text style={styles.cancellationConfirmText}>
                          Confirm cancellation
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
                {cancellationMessage ? (
                  <Text style={styles.cancellationCopy}>
                    {cancellationMessage}
                  </Text>
                ) : null}
                {cancellationError ? (
                  <Text style={styles.checkoutError}>{cancellationError}</Text>
                ) : null}
              </View>
            ) : null}
            {isLoading ? (
              <View style={styles.loading}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.stateText}>Loading plans…</Text>
              </View>
            ) : error ? (
              <View style={styles.errorState}>
                <Text style={styles.stateText}>{error}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void loadPlans()}
                  style={styles.retryButton}
                >
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            ) : plans.length === 0 ? (
              <Text style={styles.stateText}>No plans are currently available.</Text>
            ) : plans.map((plan) => (
              <View
                key={plan.slug}
                style={[
                  styles.planCard,
                  plan.slug === "premium_monthly" ? styles.popularCard : null,
                ]}
              >
                {plan.slug === "premium_monthly" ? (
                  <View
                    style={[
                      styles.popularBadge,
                      { backgroundColor: PROFILE_ACCENT },
                    ]}
                  >
                    <Crown color="#1D1720" size={11} />
                    <Text style={styles.popularBadgeText}>POPULAR</Text>
                  </View>
                ) : null}
                <Text style={styles.planName}>{plan.name.toUpperCase()}</Text>
                <View style={styles.priceLine}>
                  <Text style={styles.price}>{formatPlanPrice(plan)}</Text>
                  <Text style={styles.pricePeriod}>
                    {plan.billingInterval === "monthly"
                      ? "/ month"
                      : plan.billingInterval === "annually"
                        ? "/ year"
                        : "forever"}
                  </Text>
                </View>
                <Text style={styles.description}>{plan.description}</Text>
                <Text style={styles.tagline}>
                  {PLAN_DETAILS[plan.tier].tagline}
                </Text>
                <View style={styles.divider} />
                {PLAN_DETAILS[plan.tier].features.map((feature) => (
                  <View key={feature} style={styles.feature}>
                    <Check
                      color={colors.success}
                      size={14}
                      strokeWidth={2.5}
                    />
                    <Text style={styles.featureText}>{feature}</Text>
                  </View>
                ))}
                {plan.tier !== "free" ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      isLoading ||
                      membership === null ||
                      membership.hasPaidAccess ||
                      checkingPlanSlug !== null ||
                      (checkout?.status === "pending" &&
                        checkout.planName !== plan.name)
                    }
                    onPress={() => void startCheckout(plan)}
                    style={[
                      styles.checkoutButton,
                      (membership?.hasPaidAccess ||
                        (checkout?.status === "pending" &&
                          checkout.planName !== plan.name))
                        ? styles.checkoutButtonDisabled
                        : null,
                    ]}
                  >
                    {checkingPlanSlug === plan.slug ? (
                      <ActivityIndicator color="#1D1720" size="small" />
                    ) : (
                      <Text style={styles.checkoutButtonText}>
                        {membership?.hasPaidAccess
                          ? membership.planSlug === plan.slug
                            ? "Current membership"
                            : "Paid membership active"
                          : checkout?.status === "pending" &&
                              checkout.planName === plan.name
                            ? "Continue checkout"
                            : checkout?.status === "pending"
                              ? "Another checkout is pending"
                              : "Continue to secure checkout"}
                      </Text>
                    )}
                  </Pressable>
                ) : null}
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const createStyles = (colors: SystemColors) =>
  StyleSheet.create({
    buttonContainer: {
      paddingHorizontal: 9,
      borderRadius: 14,
      marginTop: 18,
      backgroundColor: colors.card,
    },
    heading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    headingIcon: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 11,
      backgroundColor: colors.surfaceSecondary,
    },
    headingCopy: {
      flex: 1,
    },
    title: {
      color: colors.text,
      fontSize: 15,
      fontWeight: "700",
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: 10,
      marginTop: 2,
    },
    notice: {
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 15,
      marginTop: 9,
      marginBottom: 10,
    },
    checkoutNotice: {
      padding: 12,
      borderRadius: 12,
      marginBottom: 12,
      backgroundColor: colors.surfaceSecondary,
      gap: 8,
    },
    checkoutMessage: {
      color: colors.text,
      fontSize: 11,
      lineHeight: 16,
    },
    checkoutError: {
      color: colors.error,
      fontSize: 11,
      lineHeight: 16,
      marginBottom: 10,
    },
    checkoutAction: {
      alignSelf: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: colors.card,
    },
    checkoutActionText: {
      color: PROFILE_ACCENT,
      fontSize: 10,
      fontWeight: "700",
    },
    checkoutButton: {
      minHeight: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 13,
      marginTop: 10,
      backgroundColor: PROFILE_ACCENT,
    },
    checkoutButtonDisabled: {
      opacity: 0.55,
    },
    checkoutButtonText: {
      color: "#1D1720",
      fontSize: 11,
      fontWeight: "800",
    },
    membershipCard: {
      padding: 12,
      borderRadius: 12,
      marginBottom: 12,
      backgroundColor: colors.surfaceSecondary,
    },
    membershipLabel: {
      color: colors.textSecondary,
      fontSize: 9,
      fontWeight: "700",
      letterSpacing: 0.7,
    },
    membershipName: {
      color: colors.text,
      fontSize: 13,
      fontWeight: "700",
      marginTop: 4,
      textTransform: "capitalize",
    },
    membershipDetails: {
      color: colors.textSecondary,
      fontSize: 10,
      marginTop: 3,
    },
    cancellationCopy: {
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 15,
      marginTop: 8,
    },
    cancellationAction: {
      alignSelf: "flex-start",
      minHeight: 32,
      justifyContent: "center",
      paddingHorizontal: 10,
      marginTop: 8,
      borderRadius: 9,
      backgroundColor: colors.card,
    },
    cancellationActionText: {
      color: colors.error,
      fontSize: 10,
      fontWeight: "700",
    },
    cancellationConfirm: {
      gap: 8,
      marginTop: 8,
    },
    cancellationButtons: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    cancellationConfirmAction: {
      alignSelf: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: colors.error,
    },
    cancellationConfirmText: {
      color: colors.card,
      fontSize: 10,
      fontWeight: "700",
    },
    modal: {
      flex: 1,
      backgroundColor: colors.background,
    },
    modalHeader: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    closeButton: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 20,
      backgroundColor: colors.surfaceSecondary,
    },
    modalTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: "700",
    },
    modalContent: {
      padding: 18,
      paddingBottom: 36,
    },
    loading: {
      minHeight: 100,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    stateText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 18,
      textAlign: "center",
    },
    errorState: {
      alignItems: "center",
      gap: 8,
      paddingVertical: 22,
    },
    retryButton: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 16,
      backgroundColor: colors.surfaceSecondary,
    },
    retryText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: "700",
    },
    planCard: {
      padding: 14,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 12,
      backgroundColor: colors.card,
    },
    popularCard: {
      borderColor: PROFILE_ACCENT,
    },
    popularBadge: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 10,
      marginBottom: 8,
      backgroundColor: PROFILE_ACCENT,
    },
    popularBadgeText: {
      color: "#1D1720",
      fontSize: 8,
      fontWeight: "800",
      letterSpacing: 0.6,
    },
    planName: {
      color: colors.text,
      fontSize: 12,
      fontWeight: "800",
      letterSpacing: 0.8,
    },
    priceLine: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 4,
      marginTop: 5,
    },
    price: {
      color: colors.text,
      fontSize: 24,
      fontWeight: "800",
      letterSpacing: -0.5,
    },
    pricePeriod: {
      color: colors.textSecondary,
      fontSize: 10,
    },
    tagline: {
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 15,
      marginTop: 3,
      minHeight: 30,
    },
    description: {
      color: colors.textSecondary,
      fontSize: 11,
      lineHeight: 16,
      marginTop: 4,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      marginVertical: 9,
      backgroundColor: colors.divider,
    },
    feature: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 7,
      marginBottom: 8,
    },
    featureText: {
      flex: 1,
      color: colors.text,
      fontSize: 10,
      lineHeight: 15,
    },
  });

function formatPlanPrice(plan: SubscriptionPlan): string {
  if (plan.amountCents === 0) return "R0";
  const rands = plan.amountCents / 100;
  return `R${new Intl.NumberFormat("en-ZA", {
    maximumFractionDigits: 2,
  }).format(rands)}`;
}
