import type { MessageId, ThreadId } from "@synara/contracts";
import { useCallback, useEffect, useRef } from "react";

import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

export const THREAD_HISTORY_SCROLL_PAGE_SIZE = 80;
const THREAD_HISTORY_BULK_PAGE_SIZE = 250;
const MAX_BACKFILL_PAGES_PER_OPERATION = 60;

const inFlightPageLoadByThreadId = new Map<ThreadId, Promise<boolean>>();

async function fetchAndPrependOlderPage(
  threadId: ThreadId,
  messageLimit: number,
): Promise<boolean> {
  const existing = inFlightPageLoadByThreadId.get(threadId);
  if (existing) {
    return existing;
  }

  const windowState = useStore.getState().threadHistoryWindowById?.[threadId];
  if (!windowState?.hasOlderMessages || !windowState.oldestMessageCursor) {
    return false;
  }

  const getThreadHistoryPage = readNativeApi()?.orchestration.getThreadHistoryPage;
  if (!getThreadHistoryPage) {
    return false;
  }

  const cursor = windowState.oldestMessageCursor;
  const loadPromise = getThreadHistoryPage({
    threadId,
    before: cursor,
    messageLimit,
  })
    .then((page) => {
      if (!page) {
        return false;
      }
      const currentCursor =
        useStore.getState().threadHistoryWindowById?.[threadId]?.oldestMessageCursor;
      if (
        !currentCursor ||
        currentCursor.messageId !== cursor.messageId ||
        currentCursor.createdAt !== cursor.createdAt ||
        currentCursor.sequence !== cursor.sequence
      ) {
        return false;
      }
      useStore.getState().prependThreadHistoryPage(page);
      return page.messages.length > 0;
    })
    .catch(() => false)
    .finally(() => {
      if (inFlightPageLoadByThreadId.get(threadId) === loadPromise) {
        inFlightPageLoadByThreadId.delete(threadId);
      }
    });

  inFlightPageLoadByThreadId.set(threadId, loadPromise);
  return loadPromise;
}

export async function loadOlderThreadHistoryPage(
  threadId: ThreadId,
  messageLimit = THREAD_HISTORY_SCROLL_PAGE_SIZE,
): Promise<boolean> {
  return fetchAndPrependOlderPage(threadId, messageLimit);
}

export async function loadThreadHistoryUntilMessage(
  threadId: ThreadId,
  messageId: MessageId,
): Promise<boolean> {
  for (let pageCount = 0; pageCount < MAX_BACKFILL_PAGES_PER_OPERATION; pageCount += 1) {
    if (useStore.getState().messageByThreadId?.[threadId]?.[messageId] !== undefined) {
      return true;
    }
    const windowState = useStore.getState().threadHistoryWindowById?.[threadId];
    if (!windowState?.hasOlderMessages || !windowState.oldestMessageCursor) {
      return false;
    }
    const loaded = await fetchAndPrependOlderPage(threadId, THREAD_HISTORY_BULK_PAGE_SIZE);
    if (!loaded) {
      return useStore.getState().messageByThreadId?.[threadId]?.[messageId] !== undefined;
    }
  }
  return useStore.getState().messageByThreadId?.[threadId]?.[messageId] !== undefined;
}

export async function loadAllOlderThreadHistory(
  threadId: ThreadId,
  isCancelled: () => boolean,
): Promise<void> {
  for (let pageCount = 0; pageCount < MAX_BACKFILL_PAGES_PER_OPERATION; pageCount += 1) {
    if (isCancelled()) return;
    const windowState = useStore.getState().threadHistoryWindowById?.[threadId];
    if (!windowState?.hasOlderMessages || !windowState.oldestMessageCursor) {
      return;
    }
    const loaded = await fetchAndPrependOlderPage(threadId, THREAD_HISTORY_BULK_PAGE_SIZE);
    if (!loaded) {
      return;
    }
  }
}

export function useThreadHistoryBackfill(threadId: ThreadId | null) {
  const hasOlderMessages = useStore((state) =>
    threadId ? state.threadHistoryWindowById?.[threadId]?.hasOlderMessages === true : false,
  );
  const activeThreadIdRef = useRef<ThreadId | null>(threadId);
  useEffect(() => {
    activeThreadIdRef.current = threadId;
  }, [threadId]);

  const onLoadOlderMessages = useCallback(() => {
    if (!threadId) return;
    void loadOlderThreadHistoryPage(threadId);
  }, [threadId]);

  const loadUntilMessage = useCallback(
    (messageId: MessageId): Promise<boolean> => {
      if (!threadId) return Promise.resolve(false);
      return loadThreadHistoryUntilMessage(threadId, messageId);
    },
    [threadId],
  );

  const loadAllOlderHistory = useCallback((): Promise<void> => {
    if (!threadId) return Promise.resolve();
    return loadAllOlderThreadHistory(threadId, () => activeThreadIdRef.current !== threadId);
  }, [threadId]);

  return {
    hasOlderMessages,
    onLoadOlderMessages,
    loadUntilMessage,
    loadAllOlderHistory,
  };
}
