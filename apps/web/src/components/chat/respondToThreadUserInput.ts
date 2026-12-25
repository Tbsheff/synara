import type { ApprovalRequestId, ProviderUserInputAnswers, ThreadId } from "@synara/contracts";

import { newCommandId } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import {
  buildThreadSubscribeInput,
  clearThreadDetailResumeCursor,
} from "../../threadDetailResumeCursors";

export async function respondToThreadUserInput(input: {
  readonly threadId: ThreadId;
  readonly requestId: ApprovalRequestId;
  readonly answers: ProviderUserInputAnswers;
  readonly lifecycleGeneration?: string | undefined;
}): Promise<void> {
  const api = readNativeApi();
  if (!api) throw new Error("Synara is not connected.");
  const { threadId, requestId, answers, lifecycleGeneration } = input;
  await api.orchestration.dispatchCommand({
    type: "thread.user-input.respond",
    commandId: newCommandId(),
    threadId,
    requestId,
    answers,
    ...(lifecycleGeneration !== undefined ? { lifecycleGeneration } : {}),
    createdAt: new Date().toISOString(),
  });
  clearThreadDetailResumeCursor(threadId);
  await api.orchestration.subscribeThread(buildThreadSubscribeInput(threadId));
}
