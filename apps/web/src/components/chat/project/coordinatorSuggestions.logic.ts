import { MessageId, type ProjectId, type ThreadId } from "@synara/contracts";

import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";

export const COORDINATOR_SUGGESTION_CHIPS = [
  "Connect repositories",
  "Add a goal",
  "Write instructions",
] as const;

export type CoordinatorSuggestionChip = (typeof COORDINATOR_SUGGESTION_CHIPS)[number];

const COORDINATOR_SUGGESTION_SECTIONS: Record<CoordinatorSuggestionChip, GroupSettingsSection> = {
  "Connect repositories": "environment",
  "Add a goal": "general",
  "Write instructions": "memory",
};

export function coordinatorSuggestionSection(label: string): GroupSettingsSection {
  return COORDINATOR_SUGGESTION_SECTIONS[label as CoordinatorSuggestionChip] ?? "general";
}

export function visibleCoordinatorSuggestionChips(input: {
  readonly hasGoal: boolean | undefined;
  readonly instructionsConfigured: boolean | undefined;
  readonly linkedProjectCount: number;
}): readonly CoordinatorSuggestionChip[] {
  return COORDINATOR_SUGGESTION_CHIPS.filter((chip) => {
    if (chip === "Add a goal") return input.hasGoal !== true;
    if (chip === "Write instructions") return input.instructionsConfigured !== true;
    if (chip === "Connect repositories") return input.linkedProjectCount === 0;
    return true;
  });
}

export function isFirstHub(input: {
  readonly projectId: ProjectId | null | undefined;
  readonly hubs: Iterable<{ readonly projectId: ProjectId; readonly configured: boolean }>;
  readonly loaded: boolean;
  readonly mateProjectIds: ReadonlySet<ProjectId> | null;
}): boolean {
  const { mateProjectIds } = input;
  if (!input.loaded || mateProjectIds === null) return false;
  const configured = [...input.hubs].filter(
    (hub) => hub.configured && !mateProjectIds.has(hub.projectId),
  );
  return configured.length === 1 && configured[0]!.projectId === input.projectId;
}

export function recommendSetupMessageId(threadId: ThreadId): MessageId {
  return MessageId.makeUnsafe(`hub-recommend-setup:${threadId}`);
}

export function shouldShowCoordinatorSuggestions(input: {
  readonly isCoordinatorThread: boolean;
  readonly messages: ReadonlyArray<{ readonly role: string }>;
}): boolean {
  if (!input.isCoordinatorThread) {
    return false;
  }
  let userCount = 0;
  let assistantCount = 0;
  for (const message of input.messages) {
    if (message.role === "user") userCount += 1;
    if (message.role === "assistant") assistantCount += 1;
  }
  return userCount === 0 && assistantCount === 1;
}
