import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useOnlineStatus } from "./useOnlineStatus";
import {
  backendHealthPollMs,
  getBackendDeployment,
  getBackendHealth,
  isBackendUnavailable,
  type BackendDeploymentInfo,
  type BackendHealthState,
} from "../lib/api/backendHealth";
import { isMockMode } from "../lib/api/streamsService";

interface BackendHealthContextValue {
  health: BackendHealthState;
  deployment: BackendDeploymentInfo | null;
  isUnavailable: boolean;
  refresh: () => void;
}

const defaultState: BackendHealthState = { status: "ok" };

const BackendHealthContext = createContext<BackendHealthContextValue>({
  health: defaultState,
  deployment: null,
  isUnavailable: false,
  refresh: () => {},
});

export function BackendHealthProvider({ children }: { children: ReactNode }) {
  const isOnline = useOnlineStatus();
  const [health, setHealth] = useState<BackendHealthState>(defaultState);
  const [deployment, setDeployment] = useState<BackendDeploymentInfo | null>(null);
  const healthRef = useRef(health);
  healthRef.current = health;
  const mockMode = isMockMode();

  const refresh = useCallback(() => {
    setTick((t) => t + 1);
  }, []);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (mockMode) {
      setHealth({ status: "ok" });
      return;
    }
    if (!isOnline) {
      setHealth({ status: "unavailable", phase: "unknown", message: "offline" });
      return;
    }

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const schedule = (ms: number) => {
      if (disposed) return;
      timer = setTimeout(run, ms);
    };

    const run = async () => {
      if (disposed) return;
      if (document.visibilityState === "hidden") {
        schedule(backendHealthPollMs(healthRef.current));
        return;
      }
      try {
        const next = await getBackendHealth(controller.signal);
        if (disposed) return;
        setHealth(next);
        schedule(backendHealthPollMs(next));
      } catch (err) {
        if (disposed) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setHealth({ status: "unavailable", phase: "unknown" });
        schedule(5000);
      }
    };

    void run();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void run();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      controller.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isOnline, tick, mockMode]);

  useEffect(() => {
    if (mockMode || !isOnline) {
      setDeployment(null);
      return;
    }
    const controller = new AbortController();
    getBackendDeployment(controller.signal)
      .then((d) => {
        if (!controller.signal.aborted) setDeployment(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isOnline, mockMode]);

  const value = useMemo<BackendHealthContextValue>(
    () => ({
      health,
      deployment,
      isUnavailable: isBackendUnavailable(health),
      refresh,
    }),
    [health, deployment, refresh],
  );

  return createElement(BackendHealthContext.Provider, { value }, children);
}

export function useBackendHealth(): BackendHealthContextValue {
  return useContext(BackendHealthContext);
}
