import type { MessageId, ThreadId } from "@synara/contracts";
import { useShallow } from "zustand/react/shallow";

import { useStore } from "~/store";

const NO_MESSAGES: readonly MessageId[] = [];

export function useThreadMessageIds(
  threadId: ThreadId | null,
  prefix: string,
): readonly MessageId[] {
  return useStore(
    useShallow((state) =>
      threadId
        ? (state.messageIdsByThreadId?.[threadId] ?? NO_MESSAGES).filter((id) =>
            id.startsWith(prefix),
          )
        : NO_MESSAGES,
    ),
  );
}
