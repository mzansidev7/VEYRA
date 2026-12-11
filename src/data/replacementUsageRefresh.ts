export type ReplacementUsageRefreshState =
  | "ready"
  | "refreshing"
  | "unavailable";

type RefreshWork = () => Promise<boolean>;

export function createReplacementUsageRefreshCoordinator(
  onStateChange: (state: ReplacementUsageRefreshState) => void,
  onError: (error: unknown) => void,
) {
  let inFlight: Promise<void> | null = null;
  let pendingWork: RefreshWork | null = null;
  let generation = 0;

  const run = (refresh: RefreshWork): Promise<void> => {
    if (inFlight) {
      pendingWork = refresh;
      return inFlight;
    }

    const execute = async () => {
      let work: RefreshWork | null = refresh;
      while (work) {
        pendingWork = null;
        const attempt = ++generation;
        onStateChange("refreshing");

        try {
          const isAuthoritative = await work();
          if (attempt === generation) {
            onStateChange(isAuthoritative ? "ready" : "unavailable");
          }
        } catch (error) {
          if (attempt === generation) {
            onStateChange("unavailable");
            onError(error);
          }
        }

        work = pendingWork;
      }
    };

    const request = execute();
    const trackedRequest = request.finally(() => {
      if (inFlight === trackedRequest) inFlight = null;
    });
    inFlight = trackedRequest;
    return trackedRequest;
  };

  const invalidate = () => {
    generation += 1;
    pendingWork = null;
    onStateChange("ready");
  };

  return { run, invalidate };
}
