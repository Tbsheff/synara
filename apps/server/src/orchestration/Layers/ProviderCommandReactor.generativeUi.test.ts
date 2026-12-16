import { CommandId, ThreadId } from "@synara/contracts";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { STREAMING_SYNARA_UI_PROMPT } from "../../provider/userSystemPrompt.ts";
import {
  asTurnId,
  useProviderCommandReactorHarness,
  waitFor,
} from "../testing/providerCommandReactorHarness.ts";

describe("ProviderCommandReactor generative UI injection", () => {
  const { createHarness, dispatchHarnessUserTurn, emitHarnessTurnTerminal } =
    useProviderCommandReactorHarness();

  it("injects <synara_generative_ui> on regular turns and preserves it after /compact on Claude", async () => {
    const harness = await createHarness({
      serverSettings: { generativeUiMode: "visual-first" },
      threadModelSelection: { provider: "claudeAgent", model: "claude-sonnet-4-6" },
    });
    const threadId = ThreadId.makeUnsafe("thread-1");
    const now = new Date().toISOString();

    await dispatchHarnessUserTurn(harness, {
      commandId: "cmd-genui-1",
      messageId: "msg-genui-1",
      text: "Compare these approaches",
      createdAt: now,
    });
    await waitFor(() => harness.sendTurn.mock.calls.length === 1);
    const firstInput = harness.sendTurn.mock.calls[0]?.[0]?.input ?? "";
    expect(firstInput).toContain("<synara_generative_ui>");
    expect(firstInput).toContain(STREAMING_SYNARA_UI_PROMPT);
    await emitHarnessTurnTerminal(harness, {
      eventId: "evt-genui-1",
      threadId,
      turnId: asTurnId("turn-1"),
      provider: "claudeAgent",
      type: "completed",
    });

    await dispatchHarnessUserTurn(harness, {
      commandId: "cmd-genui-compact",
      messageId: "msg-genui-compact",
      text: "/compact",
      createdAt: new Date().toISOString(),
    });
    await waitFor(() => harness.sendTurn.mock.calls.length === 2);
    expect(harness.sendTurn.mock.calls[1]?.[0]?.input).toBe("/compact");
    await emitHarnessTurnTerminal(harness, {
      eventId: "evt-genui-2",
      threadId,
      turnId: asTurnId("turn-2"),
      provider: "claudeAgent",
      type: "completed",
    });

    await dispatchHarnessUserTurn(harness, {
      commandId: "cmd-genui-post-compact",
      messageId: "msg-genui-post-compact",
      text: "Summarize the trade-offs now",
      createdAt: new Date().toISOString(),
    });
    await waitFor(() => harness.sendTurn.mock.calls.length === 3);
    const postCompactInput = harness.sendTurn.mock.calls[2]?.[0]?.input ?? "";
    expect(postCompactInput).toContain("<synara_generative_ui>");
    expect(postCompactInput).toContain(STREAMING_SYNARA_UI_PROMPT);
  });

  it("injects <synara_generative_ui> alongside <thread_context> when recovering on a fresh session", async () => {
    const harness = await createHarness({
      serverSettings: { generativeUiMode: "visual-first" },
      threadModelSelection: { provider: "opencode", model: "openai/gpt-5" },
    });
    const threadId = ThreadId.makeUnsafe("thread-1");
    const now = new Date().toISOString();

    await dispatchHarnessUserTurn(harness, {
      commandId: "cmd-genui-seed",
      messageId: "msg-genui-seed",
      text: "Earlier question",
      createdAt: now,
    });
    await waitFor(() => harness.sendTurn.mock.calls.length === 1);
    await Effect.runPromise(harness.clearSessionResumeCursor({ threadId }));
    harness.pendingPriorTranscriptBootstraps.add(threadId);
    await Effect.runPromise(
      harness.engine.dispatch({
        type: "thread.session.set",
        commandId: CommandId.makeUnsafe("cmd-genui-stopped"),
        threadId,
        session: {
          threadId,
          status: "stopped",
          providerName: "opencode",
          runtimeMode: "approval-required",
          activeTurnId: null,
          lastError: null,
          updatedAt: now,
        },
        createdAt: now,
      }),
    );

    await dispatchHarnessUserTurn(harness, {
      commandId: "cmd-genui-recover",
      messageId: "msg-genui-recover",
      text: "Continue with a diagram",
      createdAt: new Date().toISOString(),
    });
    await waitFor(() => harness.sendTurn.mock.calls.length === 2);
    const recoveredInput = harness.sendTurn.mock.calls[1]?.[0]?.input ?? "";
    expect(recoveredInput).toContain("<thread_context>");
    expect(recoveredInput).toContain("<synara_generative_ui>");
    expect(recoveredInput).toContain(STREAMING_SYNARA_UI_PROMPT);
  });

  it("omits <synara_generative_ui> in auto mode and emits opt-out guidance in off mode", async () => {
    const autoHarness = await createHarness({
      serverSettings: { generativeUiMode: "auto" },
    });
    await dispatchHarnessUserTurn(autoHarness, {
      commandId: "cmd-genui-auto",
      messageId: "msg-genui-auto",
      text: "Hello",
      createdAt: new Date().toISOString(),
    });
    await waitFor(() => autoHarness.sendTurn.mock.calls.length === 1);
    expect(autoHarness.sendTurn.mock.calls[0]?.[0]?.input).toBe("Hello");

    const offHarness = await createHarness({
      serverSettings: { generativeUiMode: "off" },
    });
    await dispatchHarnessUserTurn(offHarness, {
      commandId: "cmd-genui-off",
      messageId: "msg-genui-off",
      text: "Hello",
      createdAt: new Date().toISOString(),
    });
    await waitFor(() => offHarness.sendTurn.mock.calls.length === 1);
    expect(offHarness.sendTurn.mock.calls[0]?.[0]?.input).toContain(
      "Do not emit ```synara-ui blocks",
    );
  });
});
