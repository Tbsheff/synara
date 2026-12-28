import type { ComponentProps, CSSProperties } from "react";

import { t } from "~/i18n";
import { cn } from "~/lib/utils";
import type { ContextWindowMeter } from "../chat/ContextWindowMeter";
import {
  CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
  CHAT_SURFACE_HEADER_HEIGHT_CLASS,
  CHAT_SURFACE_HEADER_PADDING_X_CLASS,
} from "../chat/chatHeaderControls";

const PANE_MOVE_GRIP_HEADER_CLASS_NAME = "relative px-3";

type ContextWindowMeterProps = ComponentProps<typeof ContextWindowMeter>;

export function isHubComposerSingleRowEligible(input: {
  readonly blocked: readonly boolean[];
  readonly answeringQuestion: boolean;
  readonly attachmentCounts: readonly number[];
}): boolean {
  if (input.blocked.some(Boolean)) return false;
  return input.answeringQuestion || input.attachmentCounts.every((count) => count === 0);
}

export function isHubTranscriptUnderHeader(input: {
  readonly hasHubHeader: boolean;
  readonly headerHidden: boolean | undefined;
  readonly threadError: string | null | undefined;
  readonly openAgentActivityId: string | null;
  readonly providerBannerEnabled: boolean;
  readonly providerStatus: string | undefined;
}): boolean {
  const showsProviderBanner =
    input.providerBannerEnabled &&
    input.providerStatus !== undefined &&
    input.providerStatus !== "ready";
  return (
    input.hasHubHeader &&
    !input.headerHidden &&
    !input.threadError &&
    input.openAgentActivityId === null &&
    !showsProviderBanner
  );
}

export function resolveContextWindowMeterProps(input: {
  readonly usage: ContextWindowMeterProps["usage"] | null;
  readonly sessionProvider: string | undefined;
  readonly selectedProvider: string;
  readonly isServerThread: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly compactAction: NonNullable<ContextWindowMeterProps["compactAction"]>;
  readonly cumulativeCostUsd: number | null | undefined;
  readonly activeWindowLabel: string | null | undefined;
  readonly pendingWindowLabel: string | null | undefined;
}): ContextWindowMeterProps | null {
  if (!input.usage) return null;
  const showClaudeCache = input.sessionProvider === "claudeAgent";
  const canCompact =
    input.selectedProvider === "claudeAgent" && showClaudeCache && input.isServerThread;
  return {
    usage: input.usage,
    showClaudeCache,
    onOpenChange: input.onOpenChange,
    cumulativeCostUsd: input.cumulativeCostUsd,
    activeWindowLabel: input.activeWindowLabel,
    pendingWindowLabel: input.pendingWindowLabel,
    ...(canCompact ? { compactAction: input.compactAction } : {}),
  };
}

export function resolveComposerSurfaceAttributes(input: {
  readonly isHub: boolean;
  readonly isHubRow: boolean;
  readonly statusInBar: boolean;
  readonly menuOpen: boolean;
  readonly prompt: string;
}) {
  const showsFilterHint = input.isHub && input.menuOpen && input.prompt === "/";
  const tray = input.statusInBar || input.isHub ? undefined : "";
  return {
    form: {
      "data-composer-tray-host": tray,
      "data-hub-composer-form": input.isHub ? "" : undefined,
    },
    shell: {
      "data-composer-tray": tray,
      "data-hub-composer": input.isHub ? (input.isHubRow ? "row" : "block") : undefined,
    },
    editor: {
      "data-hub-composer-editor": input.isHub ? "" : undefined,
      "data-filter-hint": showsFilterHint ? "" : undefined,
      style: showsFilterHint
        ? ({
            "--hub-filter-hint": JSON.stringify(t("workspace:hubComposerTypeToFilter")),
          } as CSSProperties)
        : undefined,
    },
  };
}

export function chatViewHeaderClassName(input: {
  readonly isHub: boolean;
  readonly isEditorRail: boolean;
  readonly isPane: boolean;
  readonly isSingleSurface: boolean;
  readonly isDesktop: boolean;
}): string {
  const { isHub, isEditorRail, isPane } = input;
  return cn(
    isHub ? "hub-header px-2 pb-px" : CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
    isHub && !isPane && input.isSingleSurface && "hub-header-window",
    !isEditorRail &&
      !isHub &&
      (isPane ? PANE_MOVE_GRIP_HEADER_CLASS_NAME : CHAT_SURFACE_HEADER_PADDING_X_CLASS),
    "flex items-center",
    isEditorRail ? "h-10" : isHub ? null : CHAT_SURFACE_HEADER_HEIGHT_CLASS,
    input.isDesktop && !isPane && "drag-region",
  );
}
