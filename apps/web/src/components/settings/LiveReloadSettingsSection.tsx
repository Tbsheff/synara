// FILE: LiveReloadSettingsSection.tsx
// Purpose: Desktop-only Live Reload controls inside Advanced Settings: master toggle,
//          split Tier 1/2a/2b status strip, validated repository picker, auto-start,
//          custom loopback URL/port, watch mode & hibernation, backend reload,
//          Tier 2a prompt override manager, and recent watcher log viewer.
// Layer: Settings UI components
// Exports: LiveReloadSettingsSection

import type {
  DesktopLiveReloadState,
  DesktopLiveReloadUpdateInput,
  DesktopLiveReloadWatchMode,
} from "@synara/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";

import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Select, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { StatusChip, StatusDot } from "~/components/ui/status-chip";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { SETTINGS_CARD_ROW_CLASS_NAME } from "~/settingsPanelStyles";
import {
  formatByteSize,
  HIBERNATION_OPTIONS,
  overallStatusPresentation,
  promptTierPresentation,
  serverTierPresentation,
  validateLoopbackUrlDraft,
  WATCH_MODE_OPTIONS,
  webTierPresentation,
} from "./LiveReloadSettingsSection.logic";
import { SettingsListRow, SettingsSection, SettingsSelectPopup } from "./SettingsPanelPrimitives";

function serverTierSubtitle(state: DesktopLiveReloadState | null): string {
  if (!state) return "Bundled server";
  if (state.tiers.server.pendingReload) {
    const turns = state.tiers.server.activeTurnCount;
    const bg = state.tiers.server.backgroundTaskCount;
    return turns > 0 || bg > 0 ? `Waiting on ${turns} turn(s)` : "Auto-reloading on idle";
  }
  if (state.tiers.server.lastError) return "Fallback / build issue";
  if (state.watchMode === "web-only") return "Web-only mode";
  if (state.tiers.server.lastBuildAt) return "Snapshot synced";
  return "Bundled server";
}

function LiveReloadTierStrip(props: { readonly state: DesktopLiveReloadState | null }) {
  const { state } = props;
  const webTier = webTierPresentation(state?.tiers.web.status ?? "off");
  const promptTier = promptTierPresentation(state);
  const serverTier = serverTierPresentation(state?.tiers.server.status ?? "off");
  const warnings = state?.warnings ?? [];

  return (
    <div className={SETTINGS_CARD_ROW_CLASS_NAME} data-testid="live-reload-tiers">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ui-xs font-medium text-muted-foreground">Tier 1 · Web HMR</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-ui-xs font-medium",
                webTier.badgeClassName,
              )}
            >
              <StatusDot className={webTier.dotClassName} pulse={webTier.pulse ?? false} />
              {webTier.label}
            </span>
          </div>
          <div className="mt-1 truncate font-mono text-ui-xs tabular-nums text-foreground">
            {state?.tiers.web.url ?? "Bundled UI"}
          </div>
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ui-xs font-medium text-muted-foreground">Tier 2a · Prompts</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-ui-xs font-medium",
                promptTier.badgeClassName,
              )}
            >
              <StatusDot className={promptTier.dotClassName} />
              {promptTier.label}
            </span>
          </div>
          <div className="mt-1 truncate text-ui-xs tabular-nums text-muted-foreground">
            {state?.tiers.prompts.status === "active"
              ? `${promptTier.activeCount} of ${promptTier.totalCount} overrides`
              : "Inactive"}
          </div>
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ui-xs font-medium text-muted-foreground">Tier 2b · Server</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-ui-xs font-medium",
                serverTier.badgeClassName,
              )}
            >
              <StatusDot className={serverTier.dotClassName} pulse={serverTier.pulse ?? false} />
              {serverTier.label}
            </span>
          </div>
          <div className="mt-1 truncate text-ui-xs tabular-nums text-muted-foreground">
            {serverTierSubtitle(state)}
          </div>
        </div>
      </div>

      {warnings.length > 0 ? (
        <div className="mt-2.5 space-y-1.5">
          {warnings.map((warning) => (
            <div
              key={warning.code}
              className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-ui-xs text-amber-700 dark:text-amber-300"
            >
              <StatusDot className="mt-1.5 bg-amber-500" />
              <span className="min-w-0 flex-1 leading-snug">{warning.message}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function LiveReloadPromptOverridesDrawer(props: {
  readonly state: DesktopLiveReloadState | null;
  readonly isClearingCache: boolean;
  readonly onOpenFolder: () => void;
  readonly onClearCache: () => void;
  readonly onOpenFile: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const promptTier = promptTierPresentation(props.state);
  const overrides = props.state?.tiers.prompts.activeOverrides ?? [];

  return (
    <div className={SETTINGS_CARD_ROW_CLASS_NAME}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ui font-medium text-foreground"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <DisclosureChevron open={open} />
          <span>Prompt overrides</span>
          <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-ui-xs font-normal tabular-nums text-muted-foreground">
            {promptTier.activeCount}/{promptTier.totalCount}
          </span>
        </button>
        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant="ghost"
            disabled={!props.state?.repoRoot}
            onClick={props.onOpenFolder}
          >
            Open folder
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={!props.state?.enabled || props.isClearingCache}
            onClick={props.onClearCache}
          >
            {props.isClearingCache ? "Clearing…" : "Clear cache"}
          </Button>
        </div>
      </div>
      <DisclosureRegion open={open}>
        <div className="mt-3 space-y-1.5">
          {!props.state?.repoRoot ? (
            <p className="text-ui-xs text-muted-foreground">
              Configure a repository path to manage{" "}
              <code className="font-mono">.synara-dev/prompts/*.md</code> overrides.
            </p>
          ) : (
            overrides.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <StatusDot
                    className={item.exists ? "bg-emerald-500" : "bg-muted-foreground/35"}
                  />
                  <span className="truncate font-mono text-ui-xs text-foreground">
                    {item.key}.md
                  </span>
                  <span className="shrink-0 text-ui-xs tabular-nums text-muted-foreground">
                    {item.exists ? formatByteSize(item.sizeBytes) : "default"}
                  </span>
                </div>
                <Button size="xs" variant="ghost" onClick={() => props.onOpenFile(item.key)}>
                  {item.exists ? "Open" : "Create"}
                </Button>
              </div>
            ))
          )}
        </div>
      </DisclosureRegion>
    </div>
  );
}

function LiveReloadWatcherLogsDrawer(props: {
  readonly logs: DesktopLiveReloadState["recentLogs"];
  readonly onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const errorCount = useMemo(
    () => props.logs.filter((entry) => entry.stream === "stderr").length,
    [props.logs],
  );

  return (
    <div className={SETTINGS_CARD_ROW_CLASS_NAME}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ui font-medium text-foreground"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <DisclosureChevron open={open} />
          <span>Watcher logs</span>
          <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-ui-xs font-normal tabular-nums text-muted-foreground">
            {props.logs.length}
          </span>
          {errorCount > 0 ? (
            <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-ui-xs font-medium tabular-nums text-destructive">
              {errorCount} stderr
            </span>
          ) : null}
        </button>
        <Button
          size="xs"
          variant="ghost"
          disabled={props.logs.length === 0}
          onClick={props.onClear}
        >
          Clear
        </Button>
      </div>
      <DisclosureRegion open={open}>
        <div
          data-testid="live-reload-logs"
          className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-border/70 bg-muted/40 p-2.5 font-mono text-ui-xs tabular-nums"
        >
          {props.logs.length === 0 ? (
            <p className="text-muted-foreground">No watcher output captured yet.</p>
          ) : (
            <div className="space-y-1">
              {props.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={cn(
                    "flex items-start gap-2 break-all leading-snug",
                    entry.stream === "stderr" ? "text-destructive" : "text-foreground/90",
                  )}
                >
                  <span className="shrink-0 text-muted-foreground">[{entry.source}]</span>
                  <span className="min-w-0 flex-1">{entry.line}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </DisclosureRegion>
    </div>
  );
}

function LiveReloadUrlRow(props: {
  readonly state: DesktopLiveReloadState | null;
  readonly isUpdating: boolean;
  readonly urlDraft: string;
  readonly urlError: string | null;
  readonly onUrlDraftChange: (value: string) => void;
  readonly onSave: () => void;
}) {
  const configuredUrl =
    props.state?.configuredWebDevUrl ?? props.state?.webDevUrl ?? "http://localhost:5733";
  const urlDirty = props.urlDraft.trim() !== configuredUrl;

  return (
    <SettingsListRow
      align="start"
      title="Web dev server URL"
      description={
        <div className="space-y-1">
          <span>
            Loopback origin for Vite HMR (auto-picks a free port if occupied by another process).
          </span>
          {props.state?.tiers.web.portAutoPicked && props.state.tiers.web.url ? (
            <span className="block font-mono text-ui-xs text-amber-600 dark:text-amber-400">
              Active session URL: {props.state.tiers.web.url}
            </span>
          ) : null}
          {props.urlError ? (
            <span className="block text-ui-xs text-destructive">{props.urlError}</span>
          ) : null}
        </div>
      }
      actions={
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <Input
            value={props.urlDraft}
            disabled={props.isUpdating || props.state === null}
            aria-label="Web dev server URL"
            placeholder="http://localhost:5733"
            className="h-7 w-full font-mono text-ui-xs sm:w-48"
            onChange={(event) => props.onUrlDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && urlDirty) props.onSave();
            }}
          />
          <Button
            size="xs"
            variant="outline"
            disabled={props.isUpdating || !urlDirty}
            onClick={props.onSave}
          >
            Save
          </Button>
        </div>
      }
    />
  );
}

function LiveReloadScopeRow(props: {
  readonly state: DesktopLiveReloadState | null;
  readonly isUpdating: boolean;
  readonly onApplyUpdate: (input: DesktopLiveReloadUpdateInput) => void;
}) {
  const watchModeValue: DesktopLiveReloadWatchMode = props.state?.watchMode ?? "web-and-server";
  const hibernationValue = String(props.state?.hibernationMinutes ?? 0);
  const watchModeLabel =
    WATCH_MODE_OPTIONS.find((opt) => opt.value === watchModeValue)?.label ?? "Web + Server";
  const hibernationLabel =
    HIBERNATION_OPTIONS.find((opt) => opt.value === hibernationValue)?.label ??
    `${hibernationValue} min`;

  return (
    <SettingsListRow
      title="Watch scope & hibernation"
      description="Switch to Web-only for lighter daily-driver usage, or pause watchers automatically when idle."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={watchModeValue}
            disabled={props.isUpdating || props.state === null}
            onValueChange={(value) => {
              if (value === "web-and-server" || value === "web-only") {
                props.onApplyUpdate({ watchMode: value });
              }
            }}
          >
            <SelectTrigger size="xs" className="w-36" aria-label="Watch scope">
              <SelectValue>{watchModeLabel}</SelectValue>
            </SelectTrigger>
            <SettingsSelectPopup>
              {WATCH_MODE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SettingsSelectPopup>
          </Select>

          <Select
            value={hibernationValue}
            disabled={props.isUpdating || props.state === null}
            onValueChange={(value) => {
              const minutes = Number(value);
              if (Number.isFinite(minutes) && minutes >= 0) {
                props.onApplyUpdate({ hibernationMinutes: minutes });
              }
            }}
          >
            <SelectTrigger size="xs" className="w-32" aria-label="Idle hibernation">
              <SelectValue>{hibernationLabel}</SelectValue>
            </SelectTrigger>
            <SettingsSelectPopup>
              {HIBERNATION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SettingsSelectPopup>
          </Select>
        </div>
      }
    />
  );
}

export function LiveReloadSettingsSection() {
  const liveReloadBridge = window.desktopBridge?.liveReload;
  const [state, setState] = useState<DesktopLiveReloadState | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isReloadingBackend, setIsReloadingBackend] = useState(false);
  const [isClearingPromptCache, setIsClearingPromptCache] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    if (!liveReloadBridge) return;
    let active = true;
    void liveReloadBridge
      .getState()
      .then((initial) => {
        if (!active) return;
        setState(initial);
        setUrlDraft(initial.configuredWebDevUrl ?? initial.webDevUrl);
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
    async (input: DesktopLiveReloadUpdateInput) => {
      if (!liveReloadBridge || isUpdating) return;
      setIsUpdating(true);
      try {
        const next = await liveReloadBridge.updateConfig(input);
        setState(next);
        setUrlDraft(next.configuredWebDevUrl ?? next.webDevUrl);
        setUrlError(null);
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
    const folder = await window.desktopBridge?.pickFolder?.();
    if (folder) await applyUpdate({ repoRoot: folder });
  }, [applyUpdate]);

  const saveWebDevUrl = useCallback(async () => {
    const validated = validateLoopbackUrlDraft(urlDraft);
    if (!validated.ok) {
      setUrlError(validated.reason);
      return;
    }
    setUrlError(null);
    await applyUpdate({ webDevUrl: validated.origin });
  }, [applyUpdate, urlDraft]);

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

  const wakeWatchersNow = useCallback(async () => {
    if (!liveReloadBridge?.wakeWatchers || isUpdating) return;
    setIsUpdating(true);
    try {
      setState(await liveReloadBridge.wakeWatchers());
    } finally {
      setIsUpdating(false);
    }
  }, [isUpdating, liveReloadBridge]);

  const clearPromptCacheNow = useCallback(async () => {
    if (!liveReloadBridge?.clearPromptOverrideCache || isClearingPromptCache) return;
    setIsClearingPromptCache(true);
    try {
      const cleared = await liveReloadBridge.clearPromptOverrideCache();
      toastManager.add({
        type: cleared ? "success" : "info",
        title: cleared ? "Prompt override cache cleared" : "Backend not running",
        description: cleared
          ? "Next turn will re-read .synara-dev/prompts/*.md from disk."
          : "Start or reload the backend before clearing its in-memory cache.",
      });
    } finally {
      setIsClearingPromptCache(false);
    }
  }, [isClearingPromptCache, liveReloadBridge]);

  const refreshState = useCallback(async () => {
    const refreshed = await liveReloadBridge?.getState();
    if (refreshed) setState(refreshed);
  }, [liveReloadBridge]);

  if (!liveReloadBridge) {
    return null;
  }

  const badge = overallStatusPresentation(state?.mode ?? "off", state?.hibernated ?? false);

  return (
    <SettingsSection title="Live Reload" translateTitle={false}>
      <SettingsListRow
        title={
          <span className="inline-flex items-center gap-2">
            <span>Enable Live Reload</span>
            <StatusChip
              variant="pill"
              dotClassName={badge.dotClassName}
              pulse={badge.pulse ?? false}
              className={cn("border", badge.badgeClassName)}
            >
              <span data-testid="live-reload-status">{badge.label}</span>
            </StatusChip>
          </span>
        }
        description="Live-reload Web HMR, prompt overrides, and server snapshots from your local checkout with automatic fallback to the bundled app."
        actions={
          <div className="flex items-center gap-2">
            {state?.hibernated ? (
              <Button
                size="xs"
                variant="outline"
                disabled={isUpdating}
                onClick={() => void wakeWatchersNow()}
              >
                Wake Watchers
              </Button>
            ) : null}
            <Switch
              checked={state?.enabled ?? false}
              disabled={isUpdating || state === null}
              aria-label="Enable Live Reload"
              onCheckedChange={(checked) => void applyUpdate({ enabled: Boolean(checked) })}
            />
          </div>
        }
      />

      <LiveReloadTierStrip state={state} />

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
        title="Auto-start watchers"
        description="Automatically spawn Vite HMR and server tsdown watch inside Synara when Live Reload is enabled."
        actions={
          <Switch
            checked={state?.autoStart ?? false}
            disabled={isUpdating || state === null || !state.enabled}
            aria-label="Auto-start watchers"
            onCheckedChange={(checked) => void applyUpdate({ autoStart: Boolean(checked) })}
          />
        }
      />

      <LiveReloadUrlRow
        state={state}
        isUpdating={isUpdating}
        urlDraft={urlDraft}
        urlError={urlError}
        onUrlDraftChange={(value) => {
          setUrlDraft(value);
          if (urlError) setUrlError(null);
        }}
        onSave={() => void saveWebDevUrl()}
      />

      <LiveReloadScopeRow
        state={state}
        isUpdating={isUpdating}
        onApplyUpdate={(input) => void applyUpdate(input)}
      />

      <SettingsListRow
        title="Backend server"
        description={
          state?.tiers.server.pendingReload
            ? "A newer server snapshot is staged and waiting to apply."
            : "Auto-reloads on idle after rebuilds, or restart immediately without losing open drafts."
        }
        actions={
          <Button
            size="xs"
            variant={state?.tiers.server.pendingReload ? "default" : "outline"}
            disabled={isReloadingBackend}
            onClick={() => void reloadBackendNow()}
          >
            {isReloadingBackend ? "Reloading…" : "Reload Backend Now"}
          </Button>
        }
      />

      <LiveReloadPromptOverridesDrawer
        state={state}
        isClearingCache={isClearingPromptCache}
        onOpenFolder={() => {
          void liveReloadBridge.openPromptOverridesDir?.().then(() => refreshState());
        }}
        onClearCache={() => void clearPromptCacheNow()}
        onOpenFile={(key) => {
          void liveReloadBridge.openPromptOverrideFile?.(key).then(() => refreshState());
        }}
      />

      <LiveReloadWatcherLogsDrawer
        logs={state?.recentLogs ?? []}
        onClear={() => {
          void liveReloadBridge.clearLogs?.().then((next) => {
            if (next) setState(next);
          });
        }}
      />
    </SettingsSection>
  );
}
