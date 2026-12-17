// FILE: LiveReloadCoordinator.tsx
// Purpose: Renders the non-blocking pending-reload pill when a Live Reload server
//          snapshot is waiting on active threads, plus the dedicated backend reload
//          confirmation dialog (separate from Quit Synara).
// Layer: Root web coordinator
// Exports: LiveReloadCoordinator

import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type {
  DesktopLiveReloadConfirmationRequest,
  DesktopLiveReloadState,
} from "@synara/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

import { ThreadRunningSpinner } from "~/components/ThreadRunningSpinner";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogPortal,
  AlertDialogViewport,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { commandDialogPopupClassName } from "~/components/ui/command";
import { StatusDot } from "~/components/ui/status-chip";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { settleAttempt } from "~/lib/settle";
import {
  describePendingReloadPill,
  describePendingWebUpdatePill,
  describeReloadConfirmationCopy,
  type PendingReloadPillSummary,
  type PendingWebUpdatePillSummary,
} from "./LiveReloadCoordinator.logic";

const uiFont = "font-[family-name:var(--font-ui-family)]";
const BODY_CLASS =
  "relative rounded-t-[calc(var(--radius-2xl)-1px)] border-b border-[color:var(--color-border-light)] bg-[var(--color-background-surface-under)] px-4 pt-3 pb-3.5";
const FOOTER_CLASS = "relative flex items-center gap-2 px-3 py-2";

function LiveReloadWebUpdatePill(props: {
  readonly pill: PendingWebUpdatePillSummary;
  readonly reloading: boolean;
  readonly onReload: () => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="live-reload-web-update-pill"
      className={cn(
        uiFont,
        "flex max-w-[360px] items-center gap-2 rounded-full border border-border bg-popover/95 py-1.5 pr-1.5 pl-3 shadow-md backdrop-blur-md",
      )}
    >
      <StatusDot pulse className="bg-emerald-500" />
      <span className="truncate text-ui-sm font-medium text-foreground">{props.pill.headline}</span>
      {props.pill.detail ? (
        <span className="shrink-0 font-mono text-ui-xs tabular-nums text-muted-foreground">
          {props.pill.detail}
        </span>
      ) : null}
      <span aria-hidden="true" className="text-ui-xs text-muted-foreground">
        ·
      </span>
      <Button
        size="xs"
        variant="default"
        className="rounded-full"
        disabled={props.reloading}
        onClick={props.onReload}
      >
        {props.reloading ? "Reloading…" : "Reload"}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        className="rounded-full"
        aria-label="Dismiss UI update notice"
        onClick={props.onDismiss}
      >
        Hide
      </Button>
    </div>
  );
}

function LiveReloadServerPendingPill(props: {
  readonly pill: PendingReloadPillSummary;
  readonly reloading: boolean;
  readonly onReload: () => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="live-reload-pending-pill"
      className={cn(
        uiFont,
        "flex max-w-[360px] items-center gap-2.5 rounded-xl border border-border bg-popover/95 px-3 py-2 shadow-md backdrop-blur-md",
      )}
    >
      <StatusDot
        pulse={!props.pill.busy}
        className={props.pill.busy ? "bg-amber-500" : "bg-emerald-500"}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-ui-sm font-medium text-foreground">{props.pill.headline}</div>
        <div className="truncate text-ui-xs tabular-nums text-muted-foreground">
          {props.pill.detail}
        </div>
      </div>
      <Button size="xs" variant="outline" disabled={props.reloading} onClick={props.onReload}>
        {props.reloading ? "Reloading…" : "Reload Now"}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-label="Dismiss pending reload notice"
        onClick={props.onDismiss}
      >
        Hide
      </Button>
    </div>
  );
}

export function LiveReloadCoordinator() {
  const liveReloadBridge = window.desktopBridge?.liveReload;
  const [state, setState] = useState<DesktopLiveReloadState | null>(null);
  const [dismissedSnapshotKey, setDismissedSnapshotKey] = useState<string | null>(null);
  const [dismissedWebBuildId, setDismissedWebBuildId] = useState<string | null>(null);
  const [reloadingNow, setReloadingNow] = useState(false);
  const [reloadingWeb, setReloadingWeb] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<DesktopLiveReloadConfirmationRequest | null>(
    null,
  );
  const reloadButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!liveReloadBridge) return;
    let active = true;
    void liveReloadBridge
      .getState?.()
      ?.then((initial) => {
        if (active && initial) setState(initial);
      })
      .catch(() => undefined);
    const unsubState = liveReloadBridge.onState?.((next) => {
      if (active && next) setState(next);
    });
    const unsubConfirm = liveReloadBridge.onReloadConfirmationRequest?.((request) => {
      if (active && request) setConfirmRequest(request);
    });
    return () => {
      active = false;
      unsubState?.();
      unsubConfirm?.();
    };
  }, [liveReloadBridge]);

  const replyConfirmation = useCallback(
    (action: "reload" | "wait-idle" | "cancel") => {
      if (!confirmRequest) return;
      const requestId = confirmRequest.requestId;
      setConfirmRequest(null);
      liveReloadBridge?.replyReloadConfirmation?.({ requestId, action });
    },
    [confirmRequest, liveReloadBridge],
  );

  const handleReloadWebUi = useCallback(async () => {
    if (reloadingWeb) return;
    setReloadingWeb(true);
    await settleAttempt(
      async () => {
        const reloaded = await liveReloadBridge?.reloadWebUi?.();
        if (!reloaded) {
          window.location.reload();
        }
      },
      () => {
        window.location.reload();
      },
      () => {
        setReloadingWeb(false);
      },
    );
  }, [liveReloadBridge, reloadingWeb]);

  const handleReloadNowFromPill = useCallback(async () => {
    if (!liveReloadBridge?.reloadBackend || reloadingNow) return;
    setReloadingNow(true);
    await settleAttempt(
      async () => {
        const reloaded = await liveReloadBridge.reloadBackend();
        if (reloaded) {
          toastManager.add({
            type: "success",
            title: "Backend reloaded",
            description: "The local backend server restarted with the latest snapshot.",
          });
        }
      },
      (error) => {
        toastManager.add({
          type: "error",
          title: "Backend reload failed",
          description: error instanceof Error ? error.message : String(error),
        });
      },
      () => {
        setReloadingNow(false);
      },
    );
  }, [liveReloadBridge, reloadingNow]);

  if (!liveReloadBridge) {
    return null;
  }

  const webPill = describePendingWebUpdatePill(state, dismissedWebBuildId);
  const pill = describePendingReloadPill(state, dismissedSnapshotKey);
  const confirmCopy = confirmRequest ? describeReloadConfirmationCopy(confirmRequest) : null;
  const confirmActiveThreads = Array.isArray(confirmRequest?.activeThreads)
    ? confirmRequest.activeThreads
    : [];

  return (
    <>
      {webPill.visible || pill.visible ? (
        <div className="fixed right-4 bottom-4 z-[220] flex flex-col items-end gap-2">
          {webPill.visible ? (
            <LiveReloadWebUpdatePill
              pill={webPill}
              reloading={reloadingWeb}
              onReload={() => void handleReloadWebUi()}
              onDismiss={() => setDismissedWebBuildId(webPill.buildId)}
            />
          ) : null}
          {pill.visible ? (
            <LiveReloadServerPendingPill
              pill={pill}
              reloading={reloadingNow}
              onReload={() => void handleReloadNowFromPill()}
              onDismiss={() => setDismissedSnapshotKey(pill.snapshotKey)}
            />
          ) : null}
        </div>
      ) : null}

      <AlertDialog
        open={confirmRequest !== null}
        onOpenChange={(open) => {
          if (!open) replyConfirmation("cancel");
        }}
      >
        <AlertDialogPortal>
          <AlertDialogBackdrop />
          <AlertDialogViewport>
            <AlertDialogPrimitive.Popup
              initialFocus={reloadButtonRef}
              className={cn(
                commandDialogPopupClassName,
                uiFont,
                "w-[500px] max-w-[calc(100vw-2rem)] max-h-full text-ui before:shadow-none dark:before:shadow-none",
              )}
            >
              {confirmRequest && confirmCopy ? (
                <>
                  <div className={BODY_CLASS}>
                    <AlertDialogPrimitive.Title
                      className={cn(uiFont, "m-0 text-ui-lg font-medium leading-5")}
                    >
                      {confirmCopy.title}
                    </AlertDialogPrimitive.Title>
                    <AlertDialogPrimitive.Description
                      className={cn(
                        uiFont,
                        "m-0 mt-1 text-ui font-normal leading-5 text-muted-foreground",
                      )}
                    >
                      {confirmCopy.description}
                    </AlertDialogPrimitive.Description>
                    {confirmActiveThreads.length > 0 ? (
                      <ul className="m-0 mt-3 flex max-h-[35vh] list-none flex-col gap-2 overflow-y-auto p-0">
                        {confirmActiveThreads.map((thread) => (
                          <li key={thread.id} className="flex min-w-0 items-center gap-2.5">
                            <ThreadRunningSpinner />
                            <span className="truncate text-ui text-foreground">{thread.title}</span>
                            {thread.backgroundOnly ? (
                              <span className="shrink-0 text-ui-xs text-muted-foreground">
                                background
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className={FOOTER_CLASS}>
                    <Button
                      size="sm"
                      variant="outline"
                      className={uiFont}
                      onClick={() => replyConfirmation("wait-idle")}
                    >
                      Wait Until Idle
                    </Button>
                    <div className="ml-auto flex items-center gap-2">
                      <AlertDialogClose
                        render={<Button variant="ghost" size="sm" className={uiFont} />}
                      >
                        Cancel
                      </AlertDialogClose>
                      <Button
                        ref={reloadButtonRef}
                        variant="default"
                        size="sm"
                        className={uiFont}
                        onClick={() => replyConfirmation("reload")}
                      >
                        Reload Now
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </AlertDialogPrimitive.Popup>
          </AlertDialogViewport>
        </AlertDialogPortal>
      </AlertDialog>
    </>
  );
}
