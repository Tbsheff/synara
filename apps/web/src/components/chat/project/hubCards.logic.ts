import {
  HUB_SETUP_FENCE,
  HUB_SUGGESTED_THREADS_FENCE,
  HubSetupRecommendations,
  HubSuggestedThreads,
  hubSuggestedThreadTaskKey,
  MessageId,
  type HubWorkItem,
} from "@synara/contracts";
import { Option, Schema } from "effect";

import { hashLabelSeed } from "~/lib/subagentPresentation";

export type HubCardSegment =
  | { readonly kind: "markdown"; readonly text: string }
  | { readonly kind: "pending" }
  | {
      readonly kind: "suggested-threads";
      readonly key: string;
      readonly card: HubSuggestedThreads;
    }
  | {
      readonly kind: "setup";
      readonly key: string;
      readonly card: HubSetupRecommendations;
    };

const decodeSuggestedThreads = Schema.decodeUnknownOption(
  Schema.fromJsonString(HubSuggestedThreads),
);
const decodeSetup = Schema.decodeUnknownOption(Schema.fromJsonString(HubSetupRecommendations));

const FENCE_OPEN = /^(`{3,}|~{3,})\s*([^\s`]*)/;

export function hasHubCardFence(text: string): boolean {
  return text.includes(HUB_SUGGESTED_THREADS_FENCE) || text.includes(HUB_SETUP_FENCE);
}

function decodeCard(fence: string, body: string): HubCardSegment | null {
  const key = hashLabelSeed(`${fence}:${body.trim()}`).toString(36);
  if (fence === HUB_SUGGESTED_THREADS_FENCE) {
    const card = Option.getOrNull(decodeSuggestedThreads(body));
    return card ? { kind: "suggested-threads", key, card } : null;
  }
  const card = Option.getOrNull(decodeSetup(body));
  if (!card || card.repositories.length + card.schedules.length === 0) return null;
  return { kind: "setup", key, card };
}

export function splitHubCardSegments(
  text: string,
  isStreaming: boolean,
): readonly HubCardSegment[] {
  if (!hasHubCardFence(text)) return [{ kind: "markdown", text }];
  const segments: HubCardSegment[] = [];
  let markdown: string[] = [];
  const flush = () => {
    const chunk = markdown.join("\n");
    if (chunk.trim().length > 0) segments.push({ kind: "markdown", text: chunk });
    markdown = [];
  };
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const opened = FENCE_OPEN.exec(lines[index]!);
    if (!opened) {
      markdown.push(lines[index]!);
      continue;
    }
    const marker = opened[1]!;
    const fence = opened[2]!;
    const closing = lines.findIndex((line, at) => {
      const candidate = line.trim();
      return (
        at > index &&
        candidate.length >= marker.length &&
        candidate === marker[0]!.repeat(candidate.length)
      );
    });
    const isHubCard = fence === HUB_SUGGESTED_THREADS_FENCE || fence === HUB_SETUP_FENCE;
    if (closing === -1) {
      if (isHubCard && isStreaming) {
        flush();
        segments.push({ kind: "pending" });
      } else {
        markdown.push(...lines.slice(index));
      }
      break;
    }
    const card = isHubCard ? decodeCard(fence, lines.slice(index + 1, closing).join("\n")) : null;
    if (card) {
      flush();
      segments.push(card);
    } else {
      markdown.push(...lines.slice(index, closing + 1));
    }
    index = closing;
  }
  flush();
  return segments;
}

export function hubStartMessagePrefix(sourceMessageId: MessageId, cardKey: string): string {
  return `hub-start:${sourceMessageId}:${cardKey}:`;
}

export function hubStartMessageId(prefix: string, indexes: readonly number[]): MessageId {
  return MessageId.makeUnsafe(`${prefix}${indexes.join(".")}`);
}

export function startedSuggestions(
  prefix: string,
  messageIds: readonly MessageId[],
): ReadonlyMap<number, { readonly messageId: MessageId; readonly startedCount: number }> {
  const started = new Map<number, { messageId: MessageId; startedCount: number }>();
  for (const messageId of messageIds) {
    if (!messageId.startsWith(prefix)) continue;
    const indexes = messageId.slice(prefix.length).split(".").map(Number);
    for (const index of indexes) {
      if (!started.has(index)) started.set(index, { messageId, startedCount: indexes.length });
    }
  }
  return started;
}

export function workItemForSuggestion(input: {
  readonly workItems: readonly HubWorkItem[];
  readonly start: { readonly messageId: MessageId; readonly startedCount: number } | undefined;
  readonly index: number;
  readonly title: string;
}): HubWorkItem | null {
  const { start } = input;
  if (!start) return null;
  const candidates = input.workItems.filter((item) => item.sourceMessageId === start.messageId);
  const taskKey = hubSuggestedThreadTaskKey(input.index + 1);
  return (
    candidates.find((item) => item.taskKey === taskKey) ??
    candidates.find((item) => item.title === input.title) ??
    (start.startedCount === 1 && candidates.length === 1 ? candidates[0]! : null)
  );
}

export function suggestedThreadLine(
  number: number,
  thread: HubSuggestedThreads["threads"][number],
): string {
  return `${number}. ${thread.title}${thread.repository ? ` (${thread.repository})` : ""}: ${thread.brief}`;
}

export function hubSetupMessagePrefix(sourceMessageId: MessageId, cardKey: string): string {
  return `hub-setup:${sourceMessageId}:${cardKey}:`;
}

export function hubSetupMessageId(prefix: string, scheduleIndexes: readonly number[]): MessageId {
  return MessageId.makeUnsafe(`${prefix}${scheduleIndexes.join(".")}`);
}

export function requestedScheduleIndexes(
  prefix: string,
  messageIds: readonly MessageId[],
): ReadonlySet<number> | null {
  const messageId = messageIds.find((id) => id.startsWith(prefix));
  if (messageId === undefined) return null;
  const suffix = messageId.slice(prefix.length);
  return new Set(suffix.length > 0 ? suffix.split(".").map(Number) : []);
}
