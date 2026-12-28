import type {
  HubWorkItem,
  HubWorkProgressStep,
  MessageDispatchOrigin,
  MessageId,
  ThreadId,
} from "@synara/contracts";

const GATEWAY_WAKE_MESSAGE_PREFIX = "gateway-wake:";

export interface HubThreadMessageRef {
  readonly id: MessageId;
  readonly role: "user" | "assistant" | "system";
  readonly dispatchOrigin?: MessageDispatchOrigin | undefined;
  readonly createdAt: string;
}

export interface HubThreadMessageGroup {
  readonly id: MessageId;
  readonly messageIds: readonly MessageId[];
  readonly startedAt: string;
}

export interface HubThreadCoordinatorGroup extends HubThreadMessageGroup {
  readonly sent: readonly string[];
  readonly steps: readonly HubWorkProgressStep[];
}

export function isCoordinatorMessage(message: HubThreadMessageRef): boolean {
  return (
    message.role === "user" &&
    message.dispatchOrigin === "agent" &&
    !message.id.startsWith(GATEWAY_WAKE_MESSAGE_PREFIX)
  );
}

export function groupCoordinatorMessages(
  messages: Iterable<HubThreadMessageRef>,
): HubThreadMessageGroup[] {
  const groups: { id: MessageId; messageIds: MessageId[]; startedAt: string }[] = [];
  let open = false;
  for (const message of messages) {
    if (message.role === "system") continue;
    if (!isCoordinatorMessage(message)) {
      open = false;
      continue;
    }
    if (open) {
      groups.at(-1)!.messageIds.push(message.id);
    } else {
      groups.push({ id: message.id, messageIds: [message.id], startedAt: message.createdAt });
      open = true;
    }
  }
  return groups;
}

export function isDelegatedByCoordinator(input: {
  readonly threadId: ThreadId;
  readonly coordinatorThreadId: ThreadId;
  readonly parentThreadId: ThreadId | null | undefined;
  readonly sourceThreadId: ThreadId | null | undefined;
  readonly workItems: readonly HubWorkItem[];
}): boolean {
  if (input.workItems.some((item) => item.workerThreadId === input.threadId)) return true;
  const creatorId = input.parentThreadId ?? input.sourceThreadId ?? null;
  return creatorId === null || creatorId === input.coordinatorThreadId;
}

function reportOf(item: HubWorkItem): string | null {
  const report =
    item.state === "failed" || item.state === "cancelled"
      ? item.progress?.summary
      : (item.resultSummary ?? item.progress?.summary);
  return report?.trim() || null;
}

export function buildCoordinatorGroups(input: {
  readonly groups: readonly HubThreadMessageGroup[];
  readonly workItems: readonly HubWorkItem[];
  readonly threadId: ThreadId;
}): ReadonlyMap<MessageId, HubThreadCoordinatorGroup> {
  const { groups } = input;
  const items = input.workItems
    .filter((item) => item.workerThreadId === input.threadId)
    .toSorted((left, right) => Date.parse(left.updatedAt) - Date.parse(right.updatedAt));
  const sentByGroupId = new Map<MessageId, string[]>();
  for (const item of items) {
    const report = reportOf(item);
    if (!report) continue;
    const group =
      groups.findLast((entry) => Date.parse(entry.startedAt) <= Date.parse(item.updatedAt)) ??
      groups[0];
    if (!group) continue;
    sentByGroupId.set(group.id, [...new Set([...(sentByGroupId.get(group.id) ?? []), report])]);
  }
  const steps = items.findLast((item) => item.progress?.steps.length)?.progress?.steps ?? [];
  const byMessageId = new Map<MessageId, HubThreadCoordinatorGroup>();
  groups.forEach((group, index) => {
    const entry: HubThreadCoordinatorGroup = {
      ...group,
      sent: sentByGroupId.get(group.id) ?? [],
      steps: index === groups.length - 1 ? steps : [],
    };
    for (const messageId of group.messageIds) byMessageId.set(messageId, entry);
  });
  return byMessageId;
}
