import { useCallback, useEffect, useRef, useState } from "react";

import {
  callRemoteAccess,
  remoteAccessErrorMessage,
  type RemoteHostState,
} from "~/lib/hosts/remoteAccess";
import { startVisibleInterval } from "~/lib/visibleInterval";

const POLL_INTERVAL_MS = 3_000;

export function useRemoteHostState(): {
  readonly state: RemoteHostState | null;
  readonly loadError: string | null;
  readonly refresh: () => Promise<void>;
} {
  const [state, setState] = useState<RemoteHostState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mounted = useRef(true);
  // Monotonic request generation: a slow poll must not overwrite a newer answer.
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await callRemoteAccess({ operation: "list" });
      if (!mounted.current || current !== sequence.current) return;
      if (next.kind === "host-state") {
        setState(next);
        setLoadError(null);
      }
    } catch (cause) {
      if (mounted.current && current === sequence.current)
        setLoadError(remoteAccessErrorMessage(cause, "Remote access is unavailable."));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const stop = startVisibleInterval(
      () => {
        void refresh();
      },
      POLL_INTERVAL_MS,
      { unfocusedIntervalMs: 15_000 },
    );
    return () => {
      mounted.current = false;
      stop();
    };
  }, [refresh]);

  return { state, loadError, refresh };
}
