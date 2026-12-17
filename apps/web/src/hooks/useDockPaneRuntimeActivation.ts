import type { ThreadId } from "@synara/contracts";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  dockPaneActivationKey,
  resolveDockPaneRuntimeMode,
  scheduleDeferredDockPaneHydration,
  type DeferredDockPaneHydrationScheduler,
  type DockPaneRuntimeMode,
} from "~/lib/dockPaneActivation";
import type { RightDockPane, RightDockPaneKind } from "~/rightDockStore.logic";

const browserDockPaneHydrationScheduler: DeferredDockPaneHydrationScheduler = {
  requestFrame: (callback) => window.requestAnimationFrame(callback),
  cancelFrame: (frameId) => window.cancelAnimationFrame(frameId),
  setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimer: (timerId) => window.clearTimeout(timerId),
};

export function useDockPaneRuntimeActivation(input: {
  threadId: ThreadId;
  activePane: RightDockPane | null;
}) {
  const [immediateHydrationKind, setImmediateHydrationKind] = useState<
    RightDockPaneKind | "any" | null
  >(null);
  const [hydratedPaneKey, setHydratedPaneKey] = useState<string | null>(null);
  const activePaneId = input.activePane?.id ?? null;
  const activePaneKind = input.activePane?.kind ?? null;

  const activePaneKey = useMemo(
    () =>
      activePaneId !== null && activePaneKind !== null
        ? dockPaneActivationKey({
            threadId: input.threadId,
            paneId: activePaneId,
            kind: activePaneKind,
          })
        : null,
    [activePaneId, activePaneKind, input.threadId],
  );

  const activePaneRuntimeMode: DockPaneRuntimeMode =
    activePaneKind !== null && activePaneKey !== null
      ? resolveDockPaneRuntimeMode({
          kind: activePaneKind,
          reason:
            immediateHydrationKind === "any" || immediateHydrationKind === activePaneKind
              ? "explicit"
              : "restore",
          hydrated: hydratedPaneKey === activePaneKey,
        })
      : "live";

  // Callbacks read the active pane via a ref so their identity is stable; else each dock tab change re-renders transcript context subscribers.
  const activePaneRef = useRef<{ key: string | null; kind: RightDockPaneKind | null }>({
    key: null,
    kind: null,
  });
  useLayoutEffect(() => {
    activePaneRef.current = {
      key: activePaneKey,
      kind: activePaneKind,
    };
  }, [activePaneKey, activePaneKind]);

  const requestImmediateHydration = useCallback((kind?: RightDockPaneKind) => {
    setImmediateHydrationKind(kind ?? "any");
    const active = activePaneRef.current;
    if (active.key && (!kind || active.kind === kind)) {
      setHydratedPaneKey(active.key);
    }
  }, []);

  const requestActivePaneLive = useCallback(() => {
    const active = activePaneRef.current;
    setImmediateHydrationKind(active.kind ?? "any");
    if (active.key) {
      setHydratedPaneKey(active.key);
    }
  }, []);

  useLayoutEffect(() => {
    if (activePaneKind === null || activePaneKey === null) {
      setImmediateHydrationKind(null);
      setHydratedPaneKey(null);
      return;
    }

    const reason =
      immediateHydrationKind === "any" || immediateHydrationKind === activePaneKind
        ? "explicit"
        : "restore";
    if (reason === "explicit") {
      setImmediateHydrationKind(null);
    }

    const nextRuntimeMode = resolveDockPaneRuntimeMode({
      kind: activePaneKind,
      reason,
      hydrated: hydratedPaneKey === activePaneKey,
    });

    if (nextRuntimeMode === "live") {
      setHydratedPaneKey(activePaneKey);
      return;
    }

    setHydratedPaneKey((current) => (current === activePaneKey ? current : null));
    return scheduleDeferredDockPaneHydration({
      onHydrate: () => setHydratedPaneKey(activePaneKey),
      scheduler: browserDockPaneHydrationScheduler,
    });
  }, [activePaneKey, activePaneKind, hydratedPaneKey, immediateHydrationKind]);

  return {
    activePaneRuntimeMode,
    requestActivePaneLive,
    requestImmediateHydration,
  };
}
