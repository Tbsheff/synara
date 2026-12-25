import { CommandId, type MessageId, type ThreadId } from "@synara/contracts";
import { collectErrorMessages } from "@synara/shared/errorMessages";

import { newCommandId } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { getThreadFromState } from "~/threadDerivation";

const PREVIOUSLY_REJECTED = "Command previously rejected";

export async function sendHubUserMessage(input: {
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly text: string;
}): Promise<void> {
  const { threadId, messageId, text } = input;
  const api = readNativeApi();
  const thread = getThreadFromState(useStore.getState(), threadId);
  if (!api || !thread) throw new Error("The coordinator chat is not connected.");
  if (thread.messages.some((message) => message.id === messageId)) return;
  const dispatch = (commandId: CommandId) =>
    api.orchestration.dispatchCommand({
      type: "thread.turn.start",
      commandId,
      threadId,
      message: { messageId, role: "user", text, attachments: [] },
      dispatchMode: "queue",
      runtimeMode: thread.runtimeMode,
      interactionMode: "default",
      createdAt: new Date().toISOString(),
    });
  try {
    await dispatch(CommandId.makeUnsafe(messageId));
  } catch (error) {
    const latest = await api.orchestration.getThreadDetailSnapshot({ threadId }).catch(() => null);
    if (latest?.thread.messages.some((message) => message.id === messageId)) return;
    if (
      latest &&
      collectErrorMessages(error).some((message) => message.includes(PREVIOUSLY_REJECTED))
    ) {
      await dispatch(newCommandId());
      return;
    }
    throw error;
  }
}
