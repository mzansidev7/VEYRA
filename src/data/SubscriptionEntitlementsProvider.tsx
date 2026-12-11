import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabaseClient } from "../lib/supabaseClient";
import {
  getMySubscriptionEntitlements,
  type SubscriptionEntitlements,
} from "./subscriptionPlans";
import {
  canUseEntitlement,
  getEntitlementLimit,
  hasEntitlementFeature,
} from "./entitlementAccess";

type SubscriptionEntitlementsContextValue = {
  authenticatedUserId: string | null;
  entitlements: SubscriptionEntitlements | null;
  loading: boolean;
  error: string | null;
  setAuthenticatedUser: (userId: string | null) => void;
  clear: () => void;
  refreshEntitlements: () => Promise<SubscriptionEntitlements | null>;
  hasFeature: (featureKey: string) => boolean;
  getLimit: (limitKey: string) => number | null;
  canUse: (featureKey: string) => boolean;
};

const SubscriptionEntitlementsContext =
  createContext<SubscriptionEntitlementsContextValue | null>(null);

export function SubscriptionEntitlementsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [authenticatedUserId, setAuthenticatedUserIdState] = useState<
    string | null
  >(null);
  const [entitlements, setEntitlements] =
    useState<SubscriptionEntitlements | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeUserId = useRef<string | null>(null);
  const requestVersion = useRef(0);
  const latestEntitlements = useRef<SubscriptionEntitlements | null>(null);
  const latestSuccessfulVersion = useRef(0);
  const inFlightRefresh = useRef<{
    userId: string;
    version: number;
    promise: Promise<SubscriptionEntitlements | null>;
  } | null>(null);

  const setAuthenticatedUser = useCallback((userId: string | null) => {
    if (activeUserId.current === userId) return;
    activeUserId.current = userId;
    requestVersion.current += 1;
    latestEntitlements.current = null;
    latestSuccessfulVersion.current = 0;
    setAuthenticatedUserIdState(userId);
    setEntitlements(null);
    setLoading(userId !== null);
    setError(null);
  }, []);

  const clear = useCallback(() => {
    setAuthenticatedUser(null);
  }, [setAuthenticatedUser]);

  const refreshEntitlements = useCallback(async () => {
    if (!supabaseClient) {
      const message = "Subscription membership is not configured.";
      setError(message);
      setLoading(false);
      throw new Error(message);
    }

    let sessionData: Awaited<
      ReturnType<typeof supabaseClient.auth.getUser>
    >["data"];
    try {
      const session = await supabaseClient.auth.getUser();
      if (session.error) {
        throw new Error(
          `Could not verify the signed-in user: ${session.error.message}`,
        );
      }
      sessionData = session.data;
    } catch (cause) {
      setLoading(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not verify the signed-in user.",
      );
      throw cause;
    }

    const userId = sessionData.user?.id ?? null;
    if (!userId) {
      setAuthenticatedUser(null);
      return null;
    }
    if (activeUserId.current !== userId) setAuthenticatedUser(userId);

    const activeRefresh = inFlightRefresh.current;
    if (
      activeRefresh?.userId === userId &&
      activeRefresh.version === requestVersion.current
    ) {
      return activeRefresh.promise;
    }

    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    const request = (async () => {
      try {
        const nextEntitlements = await getMySubscriptionEntitlements();
        const { data: verifiedSession, error: verifiedSessionError } =
          await supabaseClient.auth.getUser();
        if (verifiedSessionError) {
          throw new Error(
            `Could not verify the signed-in user: ${verifiedSessionError.message}`,
          );
        }
        if (
          version !== requestVersion.current ||
          activeUserId.current !== userId
        ) {
          return null;
        }
        if (verifiedSession.user?.id !== userId) {
          setAuthenticatedUser(verifiedSession.user?.id ?? null);
          return null;
        }
        latestEntitlements.current = nextEntitlements;
        latestSuccessfulVersion.current = version;
        setEntitlements(nextEntitlements);
        setLoading(false);
        return nextEntitlements;
      } catch (cause) {
        if (
          version !== requestVersion.current ||
          activeUserId.current !== userId
        ) {
          if (
            activeUserId.current === userId &&
            latestSuccessfulVersion.current > version
          ) {
            return latestEntitlements.current;
          }
          return null;
        }

        setLoading(false);
        setError(
          cause instanceof Error
            ? cause.message
            : "Subscription membership could not be loaded.",
        );
        throw cause;
      }
    })();
    const trackedRequest = request.finally(() => {
      if (inFlightRefresh.current?.promise === trackedRequest) {
        inFlightRefresh.current = null;
      }
    });
    inFlightRefresh.current = { userId, version, promise: trackedRequest };
    return trackedRequest;
  }, [setAuthenticatedUser]);

  const hasFeature = useCallback(
    (featureKey: string) =>
      hasEntitlementFeature(entitlements, featureKey),
    [entitlements],
  );
  const getLimit = useCallback(
    (limitKey: string) => getEntitlementLimit(entitlements, limitKey),
    [entitlements],
  );
  const canUse = useCallback(
    (featureKey: string) => canUseEntitlement(entitlements, featureKey),
    [entitlements],
  );

  const value = useMemo(
    () => ({
      authenticatedUserId,
      entitlements,
      loading,
      error,
      setAuthenticatedUser,
      clear,
      refreshEntitlements,
      hasFeature,
      getLimit,
      canUse,
    }),
    [
      authenticatedUserId,
      entitlements,
      loading,
      error,
      setAuthenticatedUser,
      clear,
      refreshEntitlements,
      hasFeature,
      getLimit,
      canUse,
    ],
  );

  return (
    <SubscriptionEntitlementsContext.Provider value={value}>
      {children}
    </SubscriptionEntitlementsContext.Provider>
  );
}

export function useSubscriptionEntitlements() {
  const value = useContext(SubscriptionEntitlementsContext);
  if (!value) {
    throw new Error(
      "useSubscriptionEntitlements must be used within its provider.",
    );
  }
  return value;
}
