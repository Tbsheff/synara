import {
  OrchestrationSettleTurnDispatchInput,
  MessageId,
  type NativeApi,
  type ThreadId,
} from "@synara/contracts";
import { Schema } from "effect";

import type { ComposerThreadDraftState } from "../composerDraftDomain";
import { flushComposerDraftStorage, useComposerDraftStore } from "../composerDraftStore";
import { useStore } from "../store";
import { getThreadFromState } from "../threadDerivation";
import { executionKey } from "./hosts/executionContext";
import { executionSessionStorage, executionStorage } from "./hosts/executionStorage";
import { isRequestOutcomeUnknown } from "./requestOutcome";

type ClientThreadTurnStartCommand = typeof OrchestrationSettleTurnDispatchInput.Type.command;

type PendingComposerTurn = {
  readonly command: ClientThreadTurnStartCommand;
  readonly queuedTurnId?: string | undefined;
  readonly restoredDraft?: string | undefined;
  readonly dispatchInProgress?: boolean | undefined;
  readonly writerTabId?: string | undefined;
  readonly dispatchLeaseExpiresAt?: number | undefined;
};

export const COMPOSER_TURN_UNCERTAIN =
  "Message delivery could not be checked. Reconnect and check the conversation before sending again.";

const WRITER_TAB_ID_STORAGE_KEY = "synara:composer-turn-settlement:tab-id";
const DISPATCH_LEASE_MS = 15_000;
const DISPATCH_LEASE_HEARTBEAT_MS = 5_000;
let fallbackWriterTabId: string | null = null;

function generateWriterTabId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  return randomUuid ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getWriterTabId(): string {
  try {
    const existing = executionSessionStorage.getItem(WRITER_TAB_ID_STORAGE_KEY);
    if (existing) return existing;
    const next = generateWriterTabId();
    executionSessionStorage.setItem(WRITER_TAB_ID_STORAGE_KEY, next);
    return next;
  } catch {
    fallbackWriterTabId ??= generateWriterTabId();
    return fallbackWriterTabId;
  }
}

function isLiveOtherWriter(pending: PendingComposerTurn): boolean {
  if (pending.queuedTurnId === undefined || !pending.dispatchInProgress) return false;
  if (pending.writerTabId !== undefined && pending.writerTabId === getWriterTabId()) {
    return false;
  }
  if (pending.dispatchLeaseExpiresAt === undefined) {
    return false;
  }
  return Date.now() < pending.dispatchLeaseExpiresAt;
}

const decodePendingComposerTurn = Schema.decodeUnknownSync(
  Schema.Struct({
    command: OrchestrationSettleTurnDispatchInput.fields.command,
    queuedTurnId: Schema.optional(Schema.String),
    restoredDraft: Schema.optional(Schema.String),
    dispatchInProgress: Schema.optional(Schema.Boolean),
    writerTabId: Schema.optional(Schema.String),
    dispatchLeaseExpiresAt: Schema.optional(Schema.Finite),
  }),
);
class ComposerTurnOwnershipError extends Error {
  constructor() {
    super(COMPOSER_TURN_UNCERTAIN);
  }
}

export function composerTurnMayHaveBeenSent(error: unknown): boolean {
  return (
    error instanceof ComposerTurnOwnershipError ||
    isRequestOutcomeUnknown(error, { requireSent: true })
  );
}

const activeClaims = new Set<string>();
const storageKey = (threadId: ThreadId) =>
  `synara:composer-turn-settlement:${encodeURIComponent(threadId)}`;
const acceptedQueuePrefix = (threadId: ThreadId) => `${storageKey(threadId)}:accepted:`;
const acceptedQueueKey = (threadId: ThreadId, queuedTurnId: string) =>
  `${acceptedQueuePrefix(threadId)}${encodeURIComponent(queuedTurnId)}`;

async function claimComposerTurn<A>(
  threadId: ThreadId,
  run: (hasSharedLock: boolean) => Promise<A>,
): Promise<A> {
  const key = executionKey(storageKey(threadId));
  if (activeClaims.has(key)) throw new ComposerTurnOwnershipError();
  activeClaims.add(key);
  try {
    // Web Locks need a secure context; plain HTTP LAN clients still coordinate locally and must leave a live writer in another window alone.
    const locks = globalThis.navigator?.locks;
    if (!locks) return await run(false);
    return await locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new ComposerTurnOwnershipError();
      return run(true);
    });
  } finally {
    activeClaims.delete(key);
  }
}

function readPendingComposerTurn(
  threadId: ThreadId,
  messageId?: MessageId,
): PendingComposerTurn | null {
  try {
    for (const storage of [executionStorage, executionSessionStorage]) {
      const stored = storage.getItem(storageKey(threadId));
      if (stored === null) continue;
      const pending = decodePendingComposerTurn(JSON.parse(stored));
      if (pending.command.threadId !== threadId) throw new ComposerTurnOwnershipError();
      if (messageId === undefined || pending.command.message.messageId === messageId)
        return pending;
    }
    return null;
  } catch {
    throw new ComposerTurnOwnershipError();
  }
}

function writePendingComposerTurn(
  threadId: ThreadId,
  pending: PendingComposerTurn,
  remove = false,
) {
  const storage = pending.queuedTurnId !== undefined ? executionStorage : executionSessionStorage;
  const key = storageKey(threadId);
  if (remove) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify(pending));
}

function hasAcceptedMessage(threadId: ThreadId, messageId: MessageId): boolean {
  const thread = getThreadFromState(useStore.getState(), threadId);
  return (
    thread?.claudeCacheReview?.messageId === messageId ||
    (thread?.messages.some((message) => message.role === "user" && message.id === messageId) ??
      false)
  );
}

function draftSignature(draft: ComposerThreadDraftState): string {
  return JSON.stringify([
    draft.prompt,
    [...new Set([...draft.images, ...draft.persistedAttachments].map(({ id }) => id))].toSorted(),
    draft.files.map(({ id }) => id),
    draft.assistantSelections,
    draft.browserAnnotations,
    draft.terminalContexts,
    draft.fileComments,
    draft.pastedTexts,
    draft.pullRequestContexts,
    draft.skills,
    draft.mentions,
  ]);
}

export function hasUnsettledComposerTurn(threadId: ThreadId): boolean {
  try {
    return readPendingComposerTurn(threadId) !== null;
  } catch {
    // Unreadable delivery state is not proof that a retry is safe.
    return true;
  }
}

export function needsPendingComposerTurnSettlement(
  threadId: ThreadId,
  queuedTurnId?: string,
): boolean {
  if (activeClaims.has(executionKey(storageKey(threadId)))) {
    return true;
  }
  if (queuedTurnId !== undefined) {
    try {
      if (executionStorage.getItem(acceptedQueueKey(threadId, queuedTurnId)) !== null) {
        return true;
      }
    } catch {
      return true;
    }
  }
  return hasUnsettledComposerTurn(threadId);
}

export function ownsUnsettledComposerTurn(threadId: ThreadId, messageId: MessageId): boolean {
  try {
    return readPendingComposerTurn(threadId, messageId) !== null;
  } catch {
    return false;
  }
}

export function rememberRestoredComposerTurn(threadId: ThreadId, messageId: MessageId) {
  try {
    const pending = readPendingComposerTurn(threadId, messageId);
    const draft = useComposerDraftStore.getState().draftsByThreadId[threadId];
    if (
      pending?.queuedTurnId === undefined &&
      pending?.command.message.messageId === messageId &&
      draft
    ) {
      writePendingComposerTurn(threadId, { ...pending, restoredDraft: draftSignature(draft) });
    }
  } catch {}
}

function commitAcceptedComposerTurn(threadId: ThreadId, pending: PendingComposerTurn) {
  const { command, queuedTurnId, restoredDraft } = pending;
  const draftStore = useComposerDraftStore.getState();
  const draft = draftStore.draftsByThreadId[threadId];
  try {
    let mutatedDraft = false;
    if (queuedTurnId !== undefined) {
      // A second window may still hold an earlier snapshot of this queue item.
      executionStorage.setItem(acceptedQueueKey(threadId, queuedTurnId), command.message.messageId);
      draftStore.removeQueuedTurn(threadId, queuedTurnId);
      mutatedDraft = true;
    } else if (draft && restoredDraft === draftSignature(draft)) {
      draftStore.clearComposerContent(threadId);
      mutatedDraft = true;
    }
    if (mutatedDraft) {
      flushComposerDraftStorage();
    }
    writePendingComposerTurn(threadId, pending, true);
  } catch {}
}

export function dispatchOwnedComposerTurn(
  api: NativeApi,
  command: ClientThreadTurnStartCommand,
  queuedTurnId?: string,
) {
  const { threadId, message } = command;
  return claimComposerTurn(threadId, async (hasSharedLock) => {
    if (
      readPendingComposerTurn(threadId) ||
      (queuedTurnId !== undefined &&
        executionStorage.getItem(acceptedQueueKey(threadId, queuedTurnId)))
    ) {
      throw new ComposerTurnOwnershipError();
    }
    const writerTabId = queuedTurnId !== undefined ? getWriterTabId() : undefined;
    let pending: PendingComposerTurn = {
      command,
      queuedTurnId,
      dispatchInProgress: true,
      ...(writerTabId !== undefined
        ? { writerTabId, dispatchLeaseExpiresAt: Date.now() + DISPATCH_LEASE_MS }
        : {}),
    };
    writePendingComposerTurn(threadId, pending);
    const leaseHeartbeat =
      !hasSharedLock && queuedTurnId !== undefined
        ? setInterval(() => {
            try {
              pending = { ...pending, dispatchLeaseExpiresAt: Date.now() + DISPATCH_LEASE_MS };
              writePendingComposerTurn(threadId, pending);
            } catch {}
          }, DISPATCH_LEASE_HEARTBEAT_MS)
        : null;
    if (leaseHeartbeat && typeof leaseHeartbeat === "object" && "unref" in leaseHeartbeat) {
      (leaseHeartbeat as { unref: () => void }).unref();
    }
    try {
      await api.orchestration.dispatchCommand(command);
    } catch (error) {
      if (!hasAcceptedMessage(threadId, message.messageId)) {
        if (!isRequestOutcomeUnknown(error, { requireSent: true })) {
          writePendingComposerTurn(threadId, pending, true);
        } else {
          try {
            writePendingComposerTurn(threadId, {
              ...pending,
              dispatchInProgress: false,
              dispatchLeaseExpiresAt: undefined,
            });
          } catch {}
        }
        throw error;
      }
    } finally {
      if (leaseHeartbeat !== null) {
        clearInterval(leaseHeartbeat);
      }
    }
    commitAcceptedComposerTurn(threadId, pending);
  });
}

type ComposerTurnSettlement =
  | { status: "none" | "rejected" | "unknown" }
  | { status: "accepted"; queuedTurnId: string | undefined; messageId: MessageId };

export async function settlePendingComposerTurn(
  api: NativeApi,
  threadId: ThreadId,
  queuedTurnId?: string,
): Promise<ComposerTurnSettlement> {
  try {
    return await claimComposerTurn(threadId, async (hasSharedLock) => {
      if (queuedTurnId !== undefined) {
        const receipt = executionStorage.getItem(acceptedQueueKey(threadId, queuedTurnId));
        if (receipt !== null) {
          useComposerDraftStore.getState().removeQueuedTurn(threadId, queuedTurnId);
          flushComposerDraftStorage();
          return { status: "accepted", queuedTurnId, messageId: MessageId.makeUnsafe(receipt) };
        }
      }
      const pending = readPendingComposerTurn(threadId);
      if (!pending) return { status: "none" };
      const { command } = pending;
      if (!hasAcceptedMessage(threadId, command.message.messageId)) {
        if (!hasSharedLock && isLiveOtherWriter(pending)) {
          return { status: "unknown" };
        }
        const result = await api.orchestration.settleTurnDispatch?.({ command });
        if (!result) return { status: "unknown" };
        if (result.status === "rejected") {
          writePendingComposerTurn(threadId, pending, true);
          return { status: "rejected" };
        }
      }
      commitAcceptedComposerTurn(threadId, pending);
      return {
        status: "accepted",
        queuedTurnId: pending.queuedTurnId,
        messageId: command.message.messageId,
      };
    });
  } catch {
    return { status: "unknown" };
  }
}

export async function clearDeletedThreadComposerTurnSettlement(threadId: ThreadId): Promise<void> {
  try {
    await claimComposerTurn(threadId, async () => {
      const key = storageKey(threadId);
      const prefix = acceptedQueuePrefix(threadId);
      executionStorage.removeItem(key);
      executionSessionStorage.removeItem(key);
      for (let index = executionStorage.length - 1; index >= 0; index--) {
        const storedKey = executionStorage.key(index);
        if (storedKey?.startsWith(prefix)) executionStorage.removeItem(storedKey);
      }
    });
  } catch {}
}
