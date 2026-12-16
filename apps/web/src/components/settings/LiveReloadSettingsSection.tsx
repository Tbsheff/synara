// FILE: LiveReloadSettingsSection.tsx
// Purpose: Desktop-only Live Reload controls inside Advanced Settings: enable/disable toggle,
//          repository path picker, live status indicator, and Reload Backend Now button.
// Layer: Settings UI components
// Exports: LiveReloadSettingsSection

import type { DesktopLiveReloadMode, DesktopLiveReloadState } from "@synara/contracts";
import { useCallback, useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { SettingsListRow, SettingsSection } from "./SettingsPanelPrimitives";

function statusPresentation(mode: DesktopLiveReloadMode): {
  readonly label: string;
  readonly dotClassName: string;
  readonly badgeClassName: string;
} {
  switch (mode) {
    case "active":
      return {
        label: "Active",
        dotClassName: "bg-emerald-500",
        badgeClassName:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      };
    case "starting":
      return {
        label: "Starting",
        dotClassName: "bg-amber-500",
        badgeClassName: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
    case "fallback":
      return {
        label: "Fallback to bundle",
        dotClassName: "bg-amber-500",
        badgeClassName: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
    case "off":
      return {
        label: "Off",
        dotClassName: "bg-muted-foreground/50",
        badgeClassName: "border-border bg-muted/50 text-muted-foreground",
      };
  }
}

export function LiveReloadSettingsSection() {
  const liveReloadBridge = window.desktopBridge?.liveReload;
  const [state, setState] = useState<DesktopLiveReloadState | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isReloadingBackend, setIsReloadingBackend] = useState(false);

  useEffect(() => {
    if (!liveReloadBridge) return;
    let active = true;
    void liveReloadBridge
      .getState()
      .then((initial) => {
        if (active) setState(initial);
      })
      .catch(() => undefined);
    const unsubscribe = liveReloadBridge.onState((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [liveReloadBridge]);

  const applyUpdate = useCallback(
    async (input: { readonly enabled?: boolean; readonly repoRoot?: string | null }) => {
      if (!liveReloadBridge || isUpdating) return;
      setIsUpdating(true);
      try {
        const next = await liveReloadBridge.updateConfig(input);
        setState(next);
      } catch (error) {
        toastManager.add({
          type: "error",
          title: "Live Reload update failed",
          description: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setIsUpdating(false);
      }
    },
    [isUpdating, liveReloadBridge],
  );

  const chooseRepoFolder = useCallback(async () => {
    const pickFolder = window.desktopBridge?.pickFolder;
    if (!pickFolder) return;
    const folder = await pickFolder();
    if (!folder) return;
    await applyUpdate({ repoRoot: folder });
  }, [applyUpdate]);

  const reloadBackendNow = useCallback(async () => {
    if (!liveReloadBridge || isReloadingBackend) return;
    setIsReloadingBackend(true);
    try {
      const reloaded = await liveReloadBridge.reloadBackend();
      if (reloaded) {
        toastManager.add({
          type: "success",
          title: "Backend reloaded",
          description: "The local backend server restarted in place.",
        });
      }
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "Backend reload failed",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsReloadingBackend(false);
    }
  }, [isReloadingBackend, liveReloadBridge]);

  if (!liveReloadBridge) {
    return null;
  }

  const badge = statusPresentation(state?.mode ?? "off");

  return (
    <SettingsSection title="Live Reload" translateTitle={false}>
      <SettingsListRow
        title={
          <span className="inline-flex items-center gap-2">
            <span>Enable Live Reload</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-ui-xs font-medium",
                badge.badgeClassName,
              )}
              data-testid="live-reload-status"
            >
              <span className={cn("size-1.5 rounded-full", badge.dotClassName)} />
              {badge.label}
            </span>
          </span>
        }
        description={
          <span>
            Automatically run Vite HMR ({state?.webDevUrl ?? "http://localhost:5733"}) and server
            watch from your local checkout with instant fallback to the bundled app.
          </span>
        }
        actions={
          <Switch
            checked={state?.enabled ?? false}
            disabled={isUpdating || state === null}
            aria-label="Enable Live Reload"
            onCheckedChange={(checked) => {
              void applyUpdate({ enabled: Boolean(checked) });
            }}
          />
        }
      />

      <SettingsListRow
        align="start"
        title="Repository path"
        description={
          <div className="space-y-1">
            <span className="block break-all font-mono text-ui-sm text-foreground">
              {state?.repoRoot ?? "Not configured"}
            </span>
            {state?.lastError ? (
              <span className="block text-ui-sm text-destructive">{state.lastError}</span>
            ) : null}
          </div>
        }
        actions={
          <Button
            size="xs"
            variant="outline"
            disabled={isUpdating}
            onClick={() => void chooseRepoFolder()}
          >
            Choose folder
          </Button>
        }
      />

      <SettingsListRow
        title="Backend server"
        description="Restart the backend process in place without quitting Synara or losing open drafts."
        actions={
          <Button
            size="xs"
            variant="outline"
            disabled={isReloadingBackend}
            onClick={() => void reloadBackendNow()}
          >
            {isReloadingBackend ? "Reloading…" : "Reload Backend Now"}
          </Button>
        }
      />
    </SettingsSection>
  );
}
