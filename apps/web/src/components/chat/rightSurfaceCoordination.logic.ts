import type { ThreadId } from "@synara/contracts";

import type { ChatAuxiliarySurface } from "./auxiliary/auxiliaryPanel.logic";

export type SingleChatRightSurface =
  | "right-dock"
  | "hub-worker"
  | "hub-panel"
  | "environment"
  | "library"
  | null;

export const RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX = 380;
export const RIGHT_DOCK_OVERLAY_SHELL_MIN_WIDTH_PX = 860;

export function resolveActiveSingleChatRightSurface(input: {
  readonly rightDockOpen: boolean;
  readonly hasHubCoordinator: boolean;
  readonly activeHubWorkerThreadId: ThreadId | null;
  readonly hubPanelClosed: boolean;
  readonly chatAuxiliarySurface?: "environment" | "library" | null;
}): SingleChatRightSurface {
  if (input.rightDockOpen) {
    return "right-dock";
  }
  if (input.chatAuxiliarySurface === "environment" || input.chatAuxiliarySurface === "library") {
    return input.chatAuxiliarySurface;
  }
  if (!input.hasHubCoordinator) {
    return null;
  }
  if (input.activeHubWorkerThreadId !== null) {
    return "hub-worker";
  }
  if (!input.hubPanelClosed) {
    return "hub-panel";
  }
  return null;
}

export function resolveEffectiveChatAuxiliarySurface(input: {
  readonly rightDockOpen: boolean;
  readonly externalProjectPanelManaged: boolean;
  readonly externalProjectPanelOpen: boolean;
  readonly projectPanelEnabled: boolean;
  readonly environmentPanelVisible: boolean;
  readonly auxiliarySurface: ChatAuxiliarySurface | null;
}): ChatAuxiliarySurface | null {
  if (input.rightDockOpen) {
    return null;
  }
  if (input.externalProjectPanelManaged && input.externalProjectPanelOpen) {
    return null;
  }
  if (input.auxiliarySurface === "library") {
    return input.projectPanelEnabled ? "library" : null;
  }
  if (input.auxiliarySurface === "project") {
    return !input.externalProjectPanelManaged && input.projectPanelEnabled ? "project" : null;
  }
  if (input.environmentPanelVisible) {
    return "environment";
  }
  return null;
}

export function resolveRightDockWidthPx(input: {
  readonly shellWidthPx: number;
  readonly minWidthPx: number;
  readonly openWidthFraction: number;
  readonly preferredWidthPx?: number | undefined;
  readonly acceptedStoredWidthPx?: number | null | undefined;
  readonly minChatWidthPx?: number | undefined;
}): number {
  const shellWidth = Math.max(0, Math.round(input.shellWidthPx));
  const minWidth = Math.max(0, Math.round(input.minWidthPx));
  if (shellWidth === 0) {
    return minWidth;
  }
  const minChatWidth = Math.max(
    0,
    Math.round(input.minChatWidthPx ?? RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX),
  );
  const maxWidth =
    shellWidth > minChatWidth ? shellWidth - minChatWidth : Math.round(shellWidth * 0.5);
  const effectiveMinWidth = Math.min(minWidth, maxWidth);
  const desiredWidth =
    input.acceptedStoredWidthPx != null
      ? Math.round(input.acceptedStoredWidthPx)
      : input.preferredWidthPx !== undefined
        ? Math.round(input.preferredWidthPx)
        : Math.round(shellWidth * input.openWidthFraction);
  return Math.max(effectiveMinWidth, Math.min(maxWidth, desiredWidth));
}

export function resolveResponsiveSidebarWidthPx(input: {
  readonly targetWidthPx: number;
  readonly minWidthPx: number;
  readonly maxWidthPx: number;
  readonly acceptsWidth: (candidateWidthPx: number) => boolean;
}): number {
  const min = Math.max(0, Math.round(input.minWidthPx));
  const boundedMax = Number.isFinite(input.maxWidthPx)
    ? Math.min(input.targetWidthPx, input.maxWidthPx)
    : input.targetWidthPx;
  const max = Math.max(min, Math.round(boundedMax));
  if (input.acceptsWidth(max)) {
    return max;
  }
  if (!input.acceptsWidth(min)) {
    return min;
  }
  let lo = min;
  let hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (input.acceptsWidth(mid)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}
