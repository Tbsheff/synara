import type { ProjectAgentSummary } from "@synara/contracts";
import { useMemo } from "react";

import type { ChatMessage } from "~/types";
import type { GroupSettingsSection } from "../chat/group/groupSettingsDialog.logic";
import {
  coordinatorGreetingMessageId,
  visibleCoordinatorSuggestionChips,
} from "../chat/project/coordinatorSuggestions.logic";
import { CoordinatorSuggestions } from "../chat/project/CoordinatorSuggestions";
import type { HubConversationStart } from "./HubConversationStart";

export function useHubConversationStart(input: {
  readonly enabled: boolean;
  readonly isFirstConversation: boolean;
  readonly summary: ProjectAgentSummary | null | undefined;
  readonly hasOlderMessages: boolean;
  readonly messages: readonly ChatMessage[];
  readonly onOpenSettings: (section: GroupSettingsSection | undefined) => void;
  readonly onRecommendSetup: () => Promise<void>;
}): HubConversationStart | null {
  const { enabled, summary, onOpenSettings, onRecommendSetup } = input;
  const hasGoal = summary?.hasGoal;
  const instructionsConfigured = summary?.instructionsConfigured;
  const linkedProjectCount = summary?.linkedProjectIds?.length ?? 0;
  const messageId = coordinatorGreetingMessageId({
    hasOlderMessages: input.hasOlderMessages,
    messages: input.messages,
  });
  const canRecommendSetup =
    input.isFirstConversation &&
    !summary?.pausedAt &&
    !input.messages.some((message) => message.role === "user");

  return useMemo(() => {
    if (!enabled) return null;
    const chips = visibleCoordinatorSuggestionChips({
      hasGoal,
      instructionsConfigured,
      linkedProjectCount,
    });
    return {
      messageId,
      actions:
        canRecommendSetup || chips.length > 0 ? (
          <CoordinatorSuggestions
            chips={chips}
            onOpenSettings={onOpenSettings}
            onRecommendSetup={canRecommendSetup ? onRecommendSetup : undefined}
          />
        ) : null,
    };
  }, [
    canRecommendSetup,
    enabled,
    hasGoal,
    instructionsConfigured,
    linkedProjectCount,
    messageId,
    onOpenSettings,
    onRecommendSetup,
  ]);
}
