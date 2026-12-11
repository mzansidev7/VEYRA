import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Easing,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { LinearGradient } from "expo-linear-gradient";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { Eye, EyeOff } from "lucide-react-native";
import type { AuthFormMode, EmailSignupResult } from "./auth";
import { BirthdayField } from "./BirthdayField";
import { isAdultBirthday } from "../data/localProfile";
import { brandColors, systemColors } from "../systemColors";
import VeyraLoader from "../reusables/VeyraLoader";
import VeyraImage from "../reusables/VeyraImage";
import { FloatingLoveParticles } from "./FloatingLoveParticles";

WebBrowser.maybeCompleteAuthSession();

const SCREEN_WIDTH = Dimensions.get("window").width;
type ScreenAuthMode = AuthFormMode | "local-staff-sign-up";

type Props = {
  error?: string;
  notice?: string;
  localStaffSignupEnabled: boolean;
  onGoogle: (idToken: string) => Promise<void>;
  onApple: (identityToken: string, rawNonce: string) => Promise<void>;
  onLocalStaffSignup: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<void>;
  onEmail: (
    email: string,
    password: string,
    mode: AuthFormMode,
    birthday: string | null,
  ) => Promise<EmailSignupResult>;
  onResetPassword: (email: string) => Promise<void>;
  onResendConfirmation: (email: string) => Promise<void>;
};

export function AuthScreen({
  error: externalError,
  notice: externalNotice,
  localStaffSignupEnabled,
  onGoogle,
  onApple,
  onLocalStaffSignup,
  onEmail,
  onResetPassword,
  onResendConfirmation,
}: Props) {
  const { height: windowHeight } = useWindowDimensions();
  const [mode, setMode] = useState<ScreenAuthMode>("sign-in");
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [birthday, setBirthday] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canResendConfirmation, setCanResendConfirmation] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [landingReady, setLandingReady] = useState(false);
  const processingResponse = useRef(false);
  const entranceStarted = useRef(false);
  const backgroundOpacity = useRef(new Animated.Value(0)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.94)).current;
  const logoGlowOpacity = useRef(new Animated.Value(0)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const taglineTranslateY = useRef(new Animated.Value(10)).current;
  const actionsOpacity = useRef(new Animated.Value(0)).current;
  const actionsTranslateY = useRef(new Animated.Value(12)).current;
  const signupShimmerX = useRef(new Animated.Value(-90)).current;
  const eyebrowPulseProgress = useRef(new Animated.Value(0)).current;
  const signupScale = useRef(new Animated.Value(1)).current;
  const entranceAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const ambientAnimation = useRef<Animated.CompositeAnimation | null>(null);

  const [googleRequest, googleResponse, promptGoogle] =
    Google.useIdTokenAuthRequest(
      {
        iosClientId:
          process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ??
          "not-configured.apps.googleusercontent.com",
        androidClientId:
          process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ??
          "not-configured.apps.googleusercontent.com",
        webClientId:
          process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ??
          "not-configured.apps.googleusercontent.com",
        selectAccount: true,
      },
      { scheme: "veyra" },
    );

  const googleAvailable =
    Platform.OS === "ios"
      ? Boolean(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID)
      : Platform.OS === "android"
        ? Boolean(process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID)
        : Boolean(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);

  useEffect(() => {
    let active = true;
    let reducedMotionEnabled = false;
    let entranceComplete = false;

    const stopAmbient = () => {
      ambientAnimation.current?.stop();
      ambientAnimation.current = null;
    };

    const startAmbient = () => {
      if (reducedMotionEnabled || ambientAnimation.current) return;
      const useNativeDriver = Platform.OS !== "web";
      const logoBreathing = Animated.loop(
        Animated.sequence([
          Animated.timing(logoScale, {
            toValue: 1.012,
            duration: 2800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
          Animated.timing(logoScale, {
            toValue: 1,
            duration: 2800,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
        ]),
      );
      const glowBreathing = Animated.loop(
        Animated.sequence([
          Animated.timing(logoGlowOpacity, {
            toValue: 0.74,
            duration: 3100,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
          Animated.timing(logoGlowOpacity, {
            toValue: 0.48,
            duration: 3100,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
        ]),
      );
      const signupHighlight = Animated.loop(
        Animated.sequence([
          Animated.delay(6500),
          Animated.timing(signupShimmerX, {
            toValue: SCREEN_WIDTH + 90,
            duration: 1150,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver,
          }),
          Animated.timing(signupShimmerX, {
            toValue: -90,
            duration: 1,
            useNativeDriver,
          }),
        ]),
      );
      const eyebrowPulse = Animated.loop(
        Animated.sequence([
          Animated.timing(eyebrowPulseProgress, {
            toValue: 1,
            duration: 1600,
            easing: Easing.linear,
            useNativeDriver,
          }),
          Animated.timing(eyebrowPulseProgress, {
            toValue: 0,
            duration: 1600,
            easing: Easing.linear,
            useNativeDriver,
          }),
        ]),
        { iterations: -1, resetBeforeIteration: false },
      );
      ambientAnimation.current = Animated.parallel([
        logoBreathing,
        glowBreathing,
        signupHighlight,
        eyebrowPulse,
      ]);
      ambientAnimation.current.start();
    };

    const finishEntranceImmediately = () => {
      entranceAnimation.current?.stop();
      entranceAnimation.current = null;
      stopAmbient();
      backgroundOpacity.setValue(1);
      logoOpacity.setValue(1);
      logoScale.setValue(1);
      logoGlowOpacity.setValue(0.58);
      taglineOpacity.setValue(1);
      taglineTranslateY.setValue(0);
      actionsOpacity.setValue(1);
      actionsTranslateY.setValue(0);
      signupShimmerX.setValue(-90);
      eyebrowPulseProgress.setValue(0);
      entranceComplete = true;
      entranceStarted.current = true;
      setLandingReady(true);
    };

    const startEntrance = () => {
      if (entranceStarted.current) {
        if (entranceComplete) startAmbient();
        return;
      }
      entranceStarted.current = true;
      const useNativeDriver = Platform.OS !== "web";
      const entrance = Animated.sequence([
        Animated.timing(backgroundOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.out(Easing.quad),
          useNativeDriver,
        }),
        Animated.parallel([
          Animated.timing(logoOpacity, {
            toValue: 1,
            duration: 560,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
          Animated.timing(logoScale, {
            toValue: 1,
            duration: 620,
            easing: Easing.out(Easing.back(1.05)),
            useNativeDriver,
          }),
          Animated.timing(logoGlowOpacity, {
            toValue: 0.58,
            duration: 740,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
        ]),
        Animated.parallel([
          Animated.timing(taglineOpacity, {
            toValue: 1,
            duration: 520,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
          Animated.timing(taglineTranslateY, {
            toValue: 0,
            duration: 520,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
        ]),
        Animated.parallel([
          Animated.timing(actionsOpacity, {
            toValue: 1,
            duration: 480,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
          Animated.timing(actionsTranslateY, {
            toValue: 0,
            duration: 480,
            easing: Easing.out(Easing.quad),
            useNativeDriver,
          }),
        ]),
      ]);
      entranceAnimation.current = entrance;
      entrance.start(({ finished }) => {
        if (!active || !finished) return;
        entranceAnimation.current = null;
        entranceComplete = true;
        setLandingReady(true);
        startAmbient();
      });
    };

    const applyMotionPreference = (enabled: boolean) => {
      if (!active) return;
      reducedMotionEnabled = enabled;
      setReduceMotion(enabled);
      if (enabled) {
        finishEntranceImmediately();
      } else {
        startEntrance();
      }
    };

    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      applyMotionPreference,
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(applyMotionPreference)
      .catch(() => applyMotionPreference(false));

    return () => {
      active = false;
      subscription.remove();
      entranceAnimation.current?.stop();
      stopAmbient();
      backgroundOpacity.stopAnimation();
      logoOpacity.stopAnimation();
      logoScale.stopAnimation();
      logoGlowOpacity.stopAnimation();
      taglineOpacity.stopAnimation();
      taglineTranslateY.stopAnimation();
      actionsOpacity.stopAnimation();
      actionsTranslateY.stopAnimation();
      signupShimmerX.stopAnimation();
      eyebrowPulseProgress.stopAnimation();
    };
  }, [
    actionsOpacity,
    actionsTranslateY,
    backgroundOpacity,
    logoGlowOpacity,
    logoOpacity,
    logoScale,
    signupShimmerX,
    eyebrowPulseProgress,
    taglineOpacity,
    taglineTranslateY,
  ]);

  useEffect(() => {
    if (googleRequest) {
      console.log("VEYRA GOOGLE OAUTH:", {
        clientId: googleRequest.clientId,
        redirectUri: googleRequest.redirectUri,
        responseType: googleRequest.responseType,
      });
    }
  }, [googleRequest]);

  useEffect(() => {
    let active = true;
    AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (active) setAppleAvailable(available);
      })
      .catch(() => {
        if (active) setAppleAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (googleResponse?.type !== "success" || processingResponse.current) {
      return;
    }

    const idToken = googleResponse.params.id_token;
    if (!idToken) {
      setError("Google sign-in did not return an ID token. Please try again.");
      return;
    }

    processingResponse.current = true;
    setIsBusy(true);
    setError("");
    onGoogle(idToken)
      .catch((cause: unknown) => setError(toMessage(cause)))
      .finally(() => {
        processingResponse.current = false;
        setIsBusy(false);
      });
  }, [googleResponse, onGoogle]);

  const run = async (action: () => Promise<EmailSignupResult>) => {
    setIsBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await action();
      if (result === "confirmation-required") {
        setNotice(
          "Account created. Check your email to confirm it, then log in.",
        );
        setCanResendConfirmation(true);
      }
    } catch (cause) {
      setError(toMessage(cause));
      setCanResendConfirmation(isEmailNotConfirmed(cause));
    } finally {
      setIsBusy(false);
    }
  };

  const submitEmail = () => {
    if (!email.trim() || !password) {
      setError("Enter your email and password to continue.");
      return;
    }
    if (mode === "local-staff-sign-up") {
      if (!fullName.trim() || fullName.trim().length > 120) {
        setError("Enter a name of 1 to 120 characters.");
        return;
      }
      if (password.length < 8) {
        setError("Choose a password with at least 8 characters.");
        return;
      }
      void run(() => onLocalStaffSignup(email.trim(), password, fullName));
      return;
    }
    if (mode === "sign-up" && !isAdultBirthday(birthday)) {
      setError(
        "VEYRA is for adults 18 and older. Choose a birthday showing that you’re at least 18.",
      );
      return;
    }
    if (mode === "sign-up" && password.length < 8) {
      setError("Choose a password with at least 8 characters.");
      return;
    }
    void run(() =>
      onEmail(
        email.trim(),
        password,
        mode,
        mode === "sign-up" ? birthday : null,
      ),
    );
  };

  const sendPasswordReset = () => {
    if (!email.trim()) {
      setError("Enter your email address and we’ll send you a reset link.");
      return;
    }
    void run(async () => {
      await onResetPassword(email.trim());
      setNotice(
        "If an account exists for that email, a reset link is on its way.",
      );
    });
  };

  const resendConfirmation = () => {
    if (!email.trim()) {
      setError("Enter your email address so we can resend the confirmation.");
      return;
    }
    void run(async () => {
      await onResendConfirmation(email.trim());
      setNotice("If an account needs confirmation, a new email is on its way.");
      setCanResendConfirmation(true);
    });
  };

  const continueWithApple = () => {
    void run(async () => {
      const rawNonce = Array.from(Crypto.getRandomBytes(32))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      const hashedNonce = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        rawNonce,
      );
      const result = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        ],
        nonce: hashedNonce,
      });
      if (!result.identityToken) {
        throw new Error("Apple sign-in did not return an identity token.");
      }
      await onApple(result.identityToken, rawNonce);
    });
  };

  const showError = error || externalError;
  const compactLanding = windowHeight < 760;
  const appVersion = Constants.expoConfig?.version ?? "1.0.0";
  const eyebrowDotOpacity = eyebrowPulseProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 0.98],
  });
  const eyebrowDotScale = eyebrowPulseProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.88, 1.14],
  });
  const eyebrowOtherDotOpacity = eyebrowPulseProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.98, 0.55],
  });
  const eyebrowOtherDotScale = eyebrowPulseProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1.14, 0.88],
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.background,
          { height: windowHeight, opacity: backgroundOpacity },
        ]}
      >
        <VeyraImage
          source={{
            uri: "https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=1200&q=88",
          }}
          resizeMode="cover"
          style={styles.backgroundImage}
        >
          <View
            style={[styles.photoShade, showEmailForm && styles.photoShadeForm]}
          />
          {!showEmailForm ? (
            <LinearGradient
              colors={[
                "rgba(10, 8, 8, 0)",
                "rgba(10, 8, 8, 0.58)",
                "rgba(10, 8, 8, 0)",
              ]}
              locations={[0, 0.48, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.topFade}
            />
          ) : null}

          <LinearGradient
            colors={[
              "rgba(247, 240, 240, 0)",
              "rgba(72, 2, 162, 0.9)",
              brandColors.magenta,
            ]}
            locations={[0, 0.48, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.bottomGlow}
          />
        </VeyraImage>
      </Animated.View>
      <FloatingLoveParticles
        animate={landingReady && !reduceMotion && !showEmailForm}
        visible={landingReady && !showEmailForm}
      />

      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={
            showEmailForm
              ? styles.formContent
              : [
                  styles.landingContent,
                  {
                    paddingTop: compactLanding
                      ? Math.max(54, windowHeight * 0.09)
                      : Math.min(140, windowHeight * 0.16),
                    paddingHorizontal: SCREEN_WIDTH < 360 ? 22 : 30,
                  },
                ]
          }
          keyboardShouldPersistTaps="handled"
        >
          {showEmailForm ? (
            <>
              <View style={styles.formTop}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setShowEmailForm(false);
                    setError("");
                    setNotice("");
                  }}
                  style={styles.backButton}
                >
                  <Text style={styles.backText}>‹ Back</Text>
                </Pressable>
                <Image
                  accessibilityLabel="VEYRA"
                  accessible
                  resizeMode="contain"
                  source={require("../../assets/VeyraLogo.png")}
                  style={styles.formLogo}
                />
              </View>
              <View style={styles.formHero}>
                <Text style={styles.eyebrow}>MEET WITH INTENTION</Text>
                <Text style={styles.formTitle}>
                  {mode === "local-staff-sign-up"
                    ? "Create a local staff test account."
                    : mode === "sign-up"
                      ? "Your story starts here."
                      : "Welcome back."}
                </Text>
                <Text style={styles.formSubtitle}>
                  {mode === "local-staff-sign-up"
                    ? "This one-time local bootstrap creates the first staff account."
                    : mode === "sign-up"
                      ? "Create your account. Your next chapter is waiting."
                      : "Sign in to pick up where your story left off."}
                </Text>
              </View>
              <View style={styles.form}>
                {mode === "local-staff-sign-up" ? (
                  <>
                    <Text style={styles.inputLabel}>FULL NAME</Text>
                    <TextInput
                      accessibilityLabel="Full name"
                      autoCapitalize="words"
                      autoComplete="name"
                      maxLength={120}
                      onChangeText={setFullName}
                      placeholder="Your name"
                      placeholderTextColor="#C3B7B8"
                      style={styles.input}
                      value={fullName}
                    />
                    <Text style={styles.localStaffNotice}>
                      Local Supabase only. The first staff account receives the
                      Super Admin role; subsequent signups cannot bootstrap
                      staff access.
                    </Text>
                  </>
                ) : null}
                <Text style={styles.inputLabel}>EMAIL ADDRESS</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  onChangeText={(value) => {
                    setEmail(value);
                    setCanResendConfirmation(false);
                  }}
                  placeholder="you@example.com"
                  placeholderTextColor="#C3B7B8"
                  style={styles.input}
                  value={email}
                />
                <Text style={styles.inputLabel}>PASSWORD</Text>
                <View style={styles.passwordInput}>
                  <TextInput
                    accessibilityLabel="Password"
                    autoCapitalize="none"
                    autoComplete={
                      mode === "sign-in" ? "current-password" : "new-password"
                    }
                    onChangeText={setPassword}
                    onSubmitEditing={submitEmail}
                    placeholder="At least 8 characters"
                    placeholderTextColor="#C3B7B8"
                    secureTextEntry={!showPassword}
                    style={styles.passwordTextInput}
                    value={password}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPassword ? "Hide password" : "Show password"
                    }
                    accessibilityState={{ selected: showPassword }}
                    onPress={() => setShowPassword((visible) => !visible)}
                    style={styles.passwordVisibilityButton}
                  >
                    {showPassword ? (
                      <EyeOff color="#E8D8D6" size={19} />
                    ) : (
                      <Eye color="#E8D8D6" size={19} />
                    )}
                  </Pressable>
                </View>
                {mode === "sign-up" ? (
                  <>
                    <BirthdayField
                      value={birthday}
                      onChange={setBirthday}
                      colors={systemColors.dark}
                    />
                    <Text style={styles.ageRequirement}>
                      VEYRA is an adults-only dating platform. You must be 18 or
                      older to create an account.
                    </Text>
                  </>
                ) : null}
                {mode === "sign-in" ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={sendPasswordReset}
                    style={styles.forgotButton}
                  >
                    <Text style={styles.forgotText}>Forgot password?</Text>
                  </Pressable>
                ) : null}
                <PrimaryButton
                  disabled={isBusy}
                  label={
                    mode === "local-staff-sign-up"
                      ? "Create local staff account"
                      : mode === "sign-up"
                        ? "Sign Up"
                        : "Login with Email"
                  }
                  loading={isBusy}
                  onPress={submitEmail}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMode(mode === "sign-in" ? "sign-up" : "sign-in");
                    setError("");
                    setNotice("");
                  }}
                  style={styles.switchMode}
                >
                  <Text style={styles.switchModeText}>
                    {mode === "sign-in"
                      ? "You don't have an account? "
                      : "Already have an account? "}
                    <Text style={styles.switchModeAccent}>
                      {mode === "sign-in" ? "Sign Up" : "Login"}
                    </Text>
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.landingHeroGroup}>
                <Animated.View
                  style={[
                    styles.landingHero,
                    { opacity: logoOpacity, transform: [{ scale: logoScale }] },
                  ]}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.logoGlow, { opacity: logoGlowOpacity }]}
                  />
                  <View
                    style={[
                      styles.heroEyebrow,
                      compactLanding && styles.compactHeroEyebrow,
                    ]}
                  >
                    <Animated.View
                      style={[
                        styles.heroEyebrowDot,
                        {
                          opacity: eyebrowDotOpacity,
                          transform: [{ scale: eyebrowDotScale }],
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.welcomeText,
                        compactLanding && styles.compactWelcomeText,
                      ]}
                    >
                      A MORE INTENTIONAL WAY TO MEET
                    </Text>
                    <Animated.View
                      style={[
                        styles.heroEyebrowDot,
                        {
                          opacity: eyebrowOtherDotOpacity,
                          transform: [{ scale: eyebrowOtherDotScale }],
                        },
                      ]}
                    />
                  </View>
                  <Image
                    accessibilityLabel="VEYRA"
                    accessible
                    resizeMode="contain"
                    source={require("../../assets/VeyraLogo.png")}
                    style={[
                      styles.welcomeLogo,
                      compactLanding && styles.compactWelcomeLogo,
                    ]}
                  />
                  <View style={styles.heroAccent} />
                </Animated.View>
                <Animated.Text
                  style={[
                    styles.tagline,
                    compactLanding && styles.compactTagline,
                    {
                      opacity: taglineOpacity,
                      transform: [{ translateY: taglineTranslateY }],
                    },
                  ]}
                >
                  For lives already built.
                </Animated.Text>
              </View>

              <Animated.View
                pointerEvents={landingReady ? "box-none" : "none"}
                style={[
                  styles.landingActions,
                  compactLanding && styles.compactLandingActions,
                  {
                    opacity: actionsOpacity,
                    transform: [{ translateY: actionsTranslateY }],
                  },
                ]}
              >
                {/* <PrimaryButton
                  disabled={isBusy}
                  label="Login with Google"
                  loading={isBusy}
                  onPress={() => {
                    if (!googleAvailable) {
                      setError(
                        "Add this platform’s Google OAuth client ID to .env to enable Google sign-in.",
                      );
                      return;
                    }
                    if (!googleRequest) {
                      setError(
                        "Google sign-in is still loading. Please try again.",
                      );
                      return;
                    }
                    void run(async () => {
                      const result = await promptGoogle();
                      if (result.type === "error") {
                        throw new Error(
                          result.params.error_description ||
                            "Google sign-in could not be completed.",
                        );
                      }
                    });
                  }}
                  leading={<Text style={styles.googleMark}>G</Text>}
                /> */}
                {Platform.OS === "ios" && appleAvailable ? (
                  <SecondaryButton
                    disabled={isBusy || !landingReady}
                    label="Login with Apple Account"
                    reducedMotion={reduceMotion}
                    onPress={continueWithApple}
                    leading={<Text style={styles.appleMark}></Text>}
                  />
                ) : null}
                <SecondaryButton
                  disabled={isBusy || !landingReady}
                  label="Login with Email"
                  reducedMotion={reduceMotion}
                  onPress={() => {
                    setMode("sign-in");
                    setShowEmailForm(true);
                    setError("");
                    setNotice("");
                  }}
                  leading={null}
                />
              </Animated.View>

              <Animated.View
                pointerEvents={landingReady ? "box-none" : "none"}
                style={[
                  styles.landingFooter,
                  {
                    opacity: actionsOpacity,
                    transform: [{ translateY: actionsTranslateY }],
                  },
                ]}
              >
                <Text
                  style={[
                    styles.adultsOnlyNotice,
                    compactLanding && styles.compactAdultsOnlyNotice,
                  ]}
                >
                  18+ ONLY · A DATING PLATFORM FOR ADULTS
                </Text>
                <Text
                  style={[
                    styles.signupPrompt,
                    compactLanding && styles.compactSignupPrompt,
                  ]}
                >
                  You don't have an account?
                </Text>
                <Animated.View
                  style={[
                    styles.signupScaleWrapper,
                    { transform: [{ scale: signupScale }] },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    disabled={!landingReady || isBusy}
                    onPressIn={() =>
                      animatePressScale(signupScale, 0.98, reduceMotion)
                    }
                    onPressOut={() =>
                      animatePressScale(signupScale, 1, reduceMotion)
                    }
                    onPress={() => {
                      setMode("sign-up");
                      setShowEmailForm(true);
                      setError("");
                      setNotice("");
                    }}
                    style={({ pressed }) => [
                      styles.signupButton,
                      pressed && styles.buttonPressed,
                      (!landingReady || isBusy) && styles.disabledButton,
                    ]}
                  >
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.signupHighlight,
                        { transform: [{ translateX: signupShimmerX }] },
                      ]}
                    >
                      <LinearGradient
                        colors={[
                          "rgba(255,255,255,0)",
                          "rgba(255,255,255,0.27)",
                          "rgba(221,168,184,0)",
                        ]}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.signupHighlightBeam}
                      />
                    </Animated.View>
                    <Text style={styles.signupText}>Sign Up</Text>
                  </Pressable>
                </Animated.View>
                {localStaffSignupEnabled ? (
                  <SecondaryButton
                    disabled={isBusy || !landingReady}
                    label="Staff test signup (local only)"
                    reducedMotion={reduceMotion}
                    onPress={() => {
                      setMode("local-staff-sign-up");
                      setShowEmailForm(true);
                      setError("");
                      setNotice("");
                    }}
                    leading={null}
                  />
                ) : null}
                <Text
                  style={[styles.terms, compactLanding && styles.compactTerms]}
                >
                  By clicking Login, you agree with our{" "}
                  <Text style={styles.termsAccent}>Terms</Text>.{"\n"}
                  Learn how we process your data in our{" "}
                  <Text style={styles.termsAccent}>Privacy Policy</Text>
                  {"\nand "}
                  <Text style={styles.termsAccent}>Cookies Policy</Text>.
                </Text>
                <Text style={styles.productLabel}>A product of</Text>
                <View
                  accessibilityLabel={`A product of Mzansi Digital, version ${appVersion}`}
                  accessible
                  style={[
                    styles.productAttribution,
                    compactLanding && styles.compactProductAttribution,
                  ]}
                >
                  <Image
                    accessibilityLabel="Mzansi Digital"
                    accessible
                    resizeMode="contain"
                    source={require("../../assets/Mzansi-Digital-Logo.png")}
                    style={styles.productLogo}
                  />
                </View>
                <Text style={styles.versionLabel}>Version {appVersion}</Text>
              </Animated.View>
            </>
          )}

          {showError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {showError}
            </Text>
          ) : null}
          {notice || externalNotice ? (
            <Text style={styles.notice}>{notice || externalNotice}</Text>
          ) : null}
          {canResendConfirmation ? (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={resendConfirmation}
              style={({ pressed }) => [
                styles.resendConfirmation,
                (pressed || isBusy) && styles.resendConfirmationPressed,
              ]}
            >
              <Text style={styles.resendConfirmationText}>
                Resend confirmation email
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PrimaryButton({
  disabled,
  label,
  loading,
  onPress,
}: {
  disabled: boolean;
  label: string;
  loading: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.signupButton,
        disabled && styles.disabledButton,
        pressed && styles.pressed,
      ]}
    >
      {loading ? (
        <VeyraLoader
          size={12}
          imageWidth={16}
          imageHeight={16}
          imageMarginBottom={0}
          loaderShown={false}
        />
      ) : (
        <Text style={styles.signupText}>{label}</Text>
      )}
    </Pressable>
  );
}

function SecondaryButton({
  disabled,
  label,
  onPress,
  leading,
  reducedMotion,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
  leading: ReactNode;
  reducedMotion: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPressIn={() => animatePressScale(scale, 0.98, reducedMotion)}
        onPressOut={() => animatePressScale(scale, 1, reducedMotion)}
        onPress={onPress}
        style={({ pressed }) => [
          styles.loginButton,
          disabled && styles.disabledButton,
          pressed && styles.buttonPressed,
        ]}
      >
        <View style={styles.buttonContents}>
          <View style={styles.buttonIcon}>{leading}</View>
          <Text style={styles.loginButtonText}>{label}</Text>
          <View style={styles.buttonIcon} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

function animatePressScale(
  value: Animated.Value,
  toValue: number,
  reducedMotion: boolean,
) {
  if (reducedMotion) {
    value.setValue(1);
    return;
  }
  Animated.spring(value, {
    toValue,
    stiffness: 360,
    damping: 24,
    mass: 0.45,
    useNativeDriver: Platform.OS !== "web",
  }).start();
}

function toMessage(error: unknown): string {
  if (!(error instanceof Error))
    return "Something went wrong. Please try again.";
  if (
    error.message.includes("DEVELOPER_ERROR") ||
    ("code" in error && error.code === "10")
  ) {
    return "Google Sign-In could not be completed. Check the Google provider and OAuth client settings in Supabase.";
  }
  const message = error.message.toLowerCase();
  if (
    message.includes("email not confirmed") ||
    message.includes("email_not_confirmed")
  ) {
    return "Please confirm your email before logging in. Check your inbox or resend the confirmation email below.";
  }
  if (
    message.includes("invalid login credentials") ||
    message.includes("auth/invalid-credential")
  ) {
    return "That email or password doesn’t look right.";
  }
  if (
    message.includes("already exists") ||
    message.includes("user already registered") ||
    message.includes("auth/email-already-in-use")
  ) {
    return "An account already uses this email. Sign in with your existing method.";
  }
  if (
    message.includes("weak password") ||
    message.includes("password should be") ||
    message.includes("auth/weak-password")
  ) {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("auth/network-request-failed")
  ) {
    return "Unable to connect. Check your internet connection and try again.";
  }
  if (
    message.includes("too many requests") ||
    message.includes("rate limit") ||
    message.includes("auth/too-many-requests")
  ) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  return error.message || "Something went wrong. Please try again.";
}

function isEmailNotConfirmed(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const message = "message" in error ? String(error.message).toLowerCase() : "";
  const code = "code" in error ? String(error.code).toLowerCase() : "";
  return (
    code === "email_not_confirmed" ||
    message.includes("email not confirmed") ||
    message.includes("email_not_confirmed")
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#181210",
  },
  background: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 0,
  },
  backgroundImage: {
    ...StyleSheet.absoluteFill,
  },
  photoShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(10, 8, 8, 0.26)",
  },
  photoShadeForm: {
    backgroundColor: "rgba(10, 8, 8, 0.38)",
  },
  topFade: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "38%",
  },
  bottomGlow: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "43%",
  },
  keyboard: {
    flex: 1,
    position: "relative",
    zIndex: 2,
  },
  landingContent: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingHorizontal: 30,
    paddingTop: 140,
    paddingBottom: 30,
  },
  landingHero: {
    alignItems: "center",
    position: "relative",
  },
  landingHeroGroup: {
    alignItems: "center",
  },
  logoGlow: {
    position: "absolute",
    top: 37,
    width: 286,
    height: 94,
    borderRadius: 999,
    backgroundColor: "rgba(201,188,229,0.07)",
    shadowColor: "#DDA8B8",
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 10,
  },
  heroEyebrow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginBottom: 12,
  },
  compactHeroEyebrow: {
    gap: 6,
    marginBottom: 10,
  },
  heroEyebrowDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: brandColors.magenta,
  },
  welcomeText: {
    color: "#F7C3DD",
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 2.4,
  },
  compactWelcomeText: {
    fontSize: 8,
    letterSpacing: 1.6,
  },
  welcomeLogo: {
    width: 260,
    height: 150,
    alignSelf: "center",
  },
  compactWelcomeLogo: {
    width: 228,
    height: 132,
  },
  heroAccent: {
    width: 34,
    height: 3,
    borderRadius: 2,
    backgroundColor: brandColors.magenta,
    marginTop: 6,
  },
  tagline: {
    color: "#FFF4F0",
    fontSize: 15,
    fontWeight: "500",
    letterSpacing: 0.2,
    marginTop: 13,
    marginBottom: 28,
  },
  compactTagline: {
    marginTop: 9,
    marginBottom: 12,
  },
  landingActions: {
    gap: 9,
    marginBottom: 26,
  },
  compactLandingActions: {
    marginBottom: 10,
  },
  loginButton: {
    minHeight: 54,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 28,
    backgroundColor: "#FFFEFD",
  },
  buttonContents: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  buttonIcon: {
    width: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  loginButtonText: {
    color: "#181719",
    fontSize: 14,
    fontWeight: "700",
  },
  googleMark: {
    color: "#4285F4",
    fontSize: 20,
    fontWeight: "800",
  },
  appleMark: {
    color: "#111111",
    fontSize: 20,
    fontWeight: "800",
  },
  pressed: {
    opacity: 0.78,
  },
  disabledButton: {
    opacity: 0.55,
  },
  landingFooter: {
    alignItems: "center",
  },
  adultsOnlyNotice: {
    color: "#F2DFDC",
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.2,
    marginBottom: 14,
    alignItems: "center",
    textAlign: "center",
  },
  compactAdultsOnlyNotice: {
    marginBottom: 8,
  },
  signupPrompt: {
    color: "#F6E8E5",
    fontSize: 12,
    marginBottom: 10,
  },
  compactSignupPrompt: {
    marginBottom: 6,
  },
  signupButton: {
    position: "relative",
    overflow: "hidden",
    minHeight: 54,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: brandColors.magenta,
    borderRadius: 28,
    backgroundColor: "rgba(72,2,162,0.18)",
  },
  signupScaleWrapper: {
    alignSelf: "stretch",
  },
  signupHighlight: {
    position: "absolute",
    top: -24,
    bottom: -24,
    left: 0,
    width: 58,
    zIndex: 1,
  },
  signupHighlightBeam: {
    width: 58,
    height: "100%",
    transform: [{ rotate: "18deg" }],
  },
  signupText: {
    color: "#FFFDFC",
    fontSize: 15,
    fontWeight: "700",
    zIndex: 2,
  },
  buttonPressed: {
    opacity: 0.94,
  },
  terms: {
    color: "#FFF4F0",
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 34,
  },
  compactTerms: {
    fontSize: 11,
    lineHeight: 17,
    marginTop: 16,
  },
  productAttribution: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 5,
  },
  compactProductAttribution: {
    // marginTop: 16,
  },
  productLabel: {
    color: "#F2DFDC",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 24,
  },
  productLogo: {
    width: 132,
    height: 38,
    padding: 4,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  versionLabel: {
    color: "#F2DFDC",
    fontSize: 10,
    opacity: 0.85,
    textAlign: "center",
    marginTop: 6,
  },
  termsAccent: {
    color: "#FFFFFF",
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  formContent: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 30,
  },
  formTop: {
    width: "100%",
    maxWidth: 520,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    alignSelf: "center",
  },
  backButton: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  backText: {
    color: "#F2F1FF",
    fontSize: 13,
    fontWeight: "600",
  },
  formLogo: {
    width: 82,
    height: 48,
  },
  formHero: {
    width: "100%",
    maxWidth: 520,
    marginTop: 34,
    marginBottom: 22,
    alignSelf: "center",
  },
  eyebrow: {
    color: "#FF8ABC",
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.8,
    marginBottom: 9,
  },
  formTitle: {
    color: "#F2F1FF",
    fontSize: 31,
    lineHeight: 38,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  formSubtitle: {
    color: "#F0DFDC",
    fontSize: 13,
    lineHeight: 20,
    marginTop: 9,
  },
  form: {
    width: "100%",
    maxWidth: 520,
    gap: 11,
    alignSelf: "center",
    padding: 22,
    borderWidth: 1,
    borderColor: "rgba(247,195,221,0.2)",
    borderRadius: 24,
    backgroundColor: "rgba(27, 24, 43, 0.84)",
  },
  inputLabel: {
    color: "#E8D8D6",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
    marginTop: 2,
  },
  input: {
    minHeight: 54,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.23)",
    borderRadius: 14,
    color: "#F2F1FF",
    backgroundColor: "rgba(255,255,255,0.07)",
    fontSize: 14,
  },
  passwordInput: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.23)",
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  passwordTextInput: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 15,
    color: "#F2F1FF",
    fontSize: 14,
  },
  passwordVisibilityButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  forgotButton: {
    alignSelf: "flex-end",
    paddingVertical: 5,
  },
  forgotText: {
    color: "#FF8ABC",
    fontSize: 11,
    fontWeight: "600",
  },
  switchMode: {
    alignItems: "center",
    paddingVertical: 10,
  },
  switchModeText: {
    color: "#F1E2DF",
    fontSize: 11,
  },
  switchModeAccent: {
    color: "#FFFDFC",
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  error: {
    color: "#FFE5DE",
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 12,
    paddingHorizontal: 8,
  },
  notice: {
    color: "#DDF0DF",
    fontSize: 12,
    lineHeight: 18,
  },
  ageRequirement: {
    color: "#F2DFDC",
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 12,
    paddingHorizontal: 8,
  },
  localStaffNotice: {
    color: "#F2DFDC",
    fontSize: 11,
    lineHeight: 16,
    paddingHorizontal: 2,
  },
  resendConfirmation: {
    alignSelf: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 4,
  },
  resendConfirmationPressed: {
    opacity: 0.7,
  },
  resendConfirmationText: {
    color: "#FF8ABC",
    fontSize: 12,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
});
