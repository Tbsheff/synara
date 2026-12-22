import type { ProviderRuntimeEvent, RuntimeEventRawSource } from "@synara/contracts";
import { Stream } from "effect";

export const PROVIDER_RUNTIME_TEXT_BATCH_WINDOW_MS = 40;
export const PROVIDER_RUNTIME_TEXT_BATCH_MAX_BYTES = 32 * 1024;
export const PROVIDER_RUNTIME_TEXT_BATCH_MAX_EVENTS = 256;

type TextEvent = Extract<ProviderRuntimeEvent, { readonly type: "content.delta" }>;

const EVENT_KEYS = new Set([
  "type",
  "eventId",
  "provider",
  "providerInstanceId",
  "threadId",
  "createdAt",
  "turnId",
  "parentTurnId",
  "itemId",
  "requestId",
  "lifecycleGeneration",
  "providerRefs",
  "raw",
  "payload",
]);
const PAYLOAD_KEYS = new Set(["streamKind", "delta", "contentIndex", "summaryIndex"]);
const REF_KEYS = new Set([
  "providerThreadId",
  "providerParentThreadId",
  "providerTurnId",
  "parentProviderTurnId",
  "providerItemId",
  "providerRequestId",
]);
const RAW_KEYS = new Set(["source", "method", "messageType", "payload"]);
const knownKeys = (value: object, allowed: ReadonlySet<string>) => {
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key) && !allowed.has(key)) {
      return false;
    }
  }
  return true;
};
const emptyPlainRecord = (value: unknown) => {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) && Reflect.ownKeys(value).length === 0
  );
};

const BATCHABLE_STREAM_KINDS = new Set([
  "assistant_text",
  "reasoning_text",
  "reasoning_summary_text",
  "command_output",
  "file_change_output",
]);

const STRIP_RAW_PAYLOAD_STREAM_KINDS = new Set([
  "assistant_text",
  "reasoning_summary_text",
  "command_output",
  "file_change_output",
]);

export function isBatchableAssistantText(event: ProviderRuntimeEvent): event is TextEvent {
  return (
    event.type === "content.delta" &&
    BATCHABLE_STREAM_KINDS.has(event.payload.streamKind) &&
    event.turnId !== undefined &&
    knownKeys(event, EVENT_KEYS) &&
    knownKeys(event.payload, PAYLOAD_KEYS) &&
    (event.providerRefs === undefined || knownKeys(event.providerRefs, REF_KEYS)) &&
    (event.raw === undefined ||
      (knownKeys(event.raw, RAW_KEYS) && emptyPlainRecord(event.raw.payload)))
  );
}

export function freshMappedRuntimeEvents(
  stream: Stream.Stream<ProviderRuntimeEvent>,
  diagnosticSource: RuntimeEventRawSource,
) {
  return {
    runtimeEventDelivery: "fresh-ids-once" as const,
    streamEvents: Stream.map(stream, (event) => {
      if (
        event.type !== "content.delta" ||
        !STRIP_RAW_PAYLOAD_STREAM_KINDS.has(event.payload.streamKind) ||
        event.raw?.source !== diagnosticSource
      )
        return event;
      const mapped = { ...event, raw: { ...event.raw, payload: {} } };
      return isBatchableAssistantText(mapped) ? mapped : event;
    }),
  };
}

function sameProviderRefs(
  firstRefs: TextEvent["providerRefs"],
  nextRefs: TextEvent["providerRefs"],
): boolean {
  if (firstRefs === nextRefs) return true;
  if (!firstRefs || !nextRefs) return false;
  return (
    firstRefs.providerThreadId === nextRefs.providerThreadId &&
    firstRefs.providerParentThreadId === nextRefs.providerParentThreadId &&
    firstRefs.providerTurnId === nextRefs.providerTurnId &&
    firstRefs.parentProviderTurnId === nextRefs.parentProviderTurnId &&
    firstRefs.providerItemId === nextRefs.providerItemId &&
    firstRefs.providerRequestId === nextRefs.providerRequestId
  );
}

function sameRawEnvelope(firstRaw: TextEvent["raw"], nextRaw: TextEvent["raw"]): boolean {
  if (firstRaw === nextRaw) return true;
  if (!firstRaw || !nextRaw) return false;
  return (
    firstRaw.source === nextRaw.source &&
    firstRaw.method === nextRaw.method &&
    firstRaw.messageType === nextRaw.messageType
  );
}

export function compatibleAssistantText(
  first: TextEvent,
  next: ProviderRuntimeEvent,
): next is TextEvent {
  if (!isBatchableAssistantText(next) || first.eventId === next.eventId) return false;
  return (
    first.provider === next.provider &&
    first.providerInstanceId === next.providerInstanceId &&
    first.threadId === next.threadId &&
    first.turnId === next.turnId &&
    first.parentTurnId === next.parentTurnId &&
    first.itemId === next.itemId &&
    first.requestId === next.requestId &&
    first.lifecycleGeneration === next.lifecycleGeneration &&
    first.payload.contentIndex === next.payload.contentIndex &&
    first.payload.summaryIndex === next.payload.summaryIndex &&
    sameProviderRefs(first.providerRefs, next.providerRefs) &&
    sameRawEnvelope(first.raw, next.raw)
  );
}
