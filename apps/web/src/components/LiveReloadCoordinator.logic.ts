// FILE: LiveReloadCoordinator.logic.ts
// Purpose: Pure presentation helpers for the pending-reload pill and dedicated
//          backend reload confirmation dialog.
// Layer: Root web coordinator logic
// Exports: describePendingReloadPill, describeReloadConfirmationCopy

import type {
  DesktopLiveReloadConfirmationRequest,
  DesktopLiveReloadState,
} from "@synara/contracts";

export interface PendingWebUpdatePillSummary {
  readonly visible: boolean;
  readonly buildId: string | null;
  readonly headline: string;
  readonly detail: string | null;
}

export function describePendingWebUpdatePill(
  state: DesktopLiveReloadState | null,
  dismissedBuildId: string | null,
): PendingWebUpdatePillSummary {
  const webTier = state?.tiers?.web;
  if (!state?.enabled || !webTier?.pendingReload) {
    return {
      visible: false,
      buildId: null,
      headline: "",
      detail: null,
    };
  }
  const buildId = webTier.staticBuildId ?? "pending";
  if (dismissedBuildId === buildId) {
    return {
      visible: false,
      buildId,
      headline: "",
      detail: null,
    };
  }
  const detail = webTier.staticGitSha ? webTier.staticGitSha.slice(0, 7) : null;
  return {
    visible: true,
    buildId,
    headline: "UI update ready",
    detail,
  };
}

export interface PendingReloadPillSummary {
  readonly visible: boolean;
  readonly snapshotKey: string | null;
  readonly headline: string;
  readonly detail: string;
  readonly busy: boolean;
}

export function describePendingReloadPill(
  state: DesktopLiveReloadState | null,
  dismissedSnapshotKey: string | null,
): PendingReloadPillSummary {
  const serverTier = state?.tiers?.server;
  if (!state?.enabled || !serverTier?.pendingReload) {
    return {
      visible: false,
      snapshotKey: null,
      headline: "",
      detail: "",
      busy: false,
    };
  }
  const snapshotKey = serverTier.latestSnapshotDir ?? "pending";
  if (dismissedSnapshotKey === snapshotKey) {
    return {
      visible: false,
      snapshotKey,
      headline: "",
      detail: "",
      busy: false,
    };
  }
  const turns = serverTier.activeTurnCount ?? 0;
  const bg = serverTier.backgroundTaskCount ?? 0;
  const busy = turns > 0 || bg > 0;

  let detail: string;
  if (turns > 0 && bg > 0) {
    detail = `${turns} active ${turns === 1 ? "turn" : "turns"}, ${bg} background ${bg === 1 ? "task" : "tasks"} · auto-reloads when idle`;
  } else if (turns > 0) {
    detail = `${turns} active ${turns === 1 ? "turn" : "turns"} · auto-reloads when idle`;
  } else if (bg > 0) {
    detail = `${bg} background ${bg === 1 ? "task" : "tasks"} · auto-reloads when idle`;
  } else {
    detail = "Threads idle · auto-reloading shortly";
  }

  return {
    visible: true,
    snapshotKey,
    headline: "Server update ready",
    detail,
    busy,
  };
}

export interface ReloadConfirmationCopy {
  readonly title: string;
  readonly description: string;
}

export function describeReloadConfirmationCopy(
  request: DesktopLiveReloadConfirmationRequest,
): ReloadConfirmationCopy {
  const activeTurnCount = request.activeTurnCount ?? 0;
  const backgroundTaskCount = request.backgroundTaskCount ?? 0;
  if (activeTurnCount > 0 && backgroundTaskCount > 0) {
    return {
      title: "Reload backend server now?",
      description: `${activeTurnCount} active ${activeTurnCount === 1 ? "turn" : "turns"} and ${backgroundTaskCount} background ${backgroundTaskCount === 1 ? "task" : "tasks"} are still running. Reloading now interrupts in-flight work; waiting will reload automatically once idle.`,
    };
  }
  if (activeTurnCount > 0) {
    return {
      title: "Reload backend server now?",
      description: `${activeTurnCount} active ${activeTurnCount === 1 ? "turn is" : "turns are"} still running. Reloading now interrupts in-flight work; waiting will reload automatically once idle.`,
    };
  }
  if (backgroundTaskCount > 0) {
    return {
      title: "Reload backend server now?",
      description: `${backgroundTaskCount} background ${backgroundTaskCount === 1 ? "task is" : "tasks are"} still running. Reloading now stops background work; waiting will reload automatically once idle.`,
    };
  }
  return {
    title: "Reload backend server now?",
    description:
      "The backend server could not verify whether turns are running. Reloading now restarts the server process in place.",
  };
}
